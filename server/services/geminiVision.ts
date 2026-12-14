import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  DiseaseAssessmentResult,
  PlantCareSummary,
  SupportedLanguage,
} from '../../src/types.ts';
import {
  parsePlantNetResults,
  type ParsedPlantNetOutcome,
  type UploadedImageBuffer,
} from './plantnet.ts';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

async function generateWithRetry<T>(
  fn: (model: string, thinkingLevel: ThinkingLevel) => Promise<T>
): Promise<T> {
  const attempts: Array<{ model: string; thinking: ThinkingLevel; delayAfterMs: number }> = [
    { model: PRIMARY_MODEL, thinking: ThinkingLevel.LOW, delayAfterMs: 800 },
    { model: PRIMARY_MODEL, thinking: ThinkingLevel.LOW, delayAfterMs: 600 },
    { model: FALLBACK_MODEL, thinking: ThinkingLevel.MINIMAL, delayAfterMs: 1000 },
    { model: FALLBACK_MODEL, thinking: ThinkingLevel.MINIMAL, delayAfterMs: 0 },
  ];

  let lastErr: unknown;
  for (const step of attempts) {
    try {
      return await fn(step.model, step.thinking);
    } catch (err) {
      lastErr = err;
      if (step.delayAfterMs > 0 && isTransientError(err)) {
        await sleep(step.delayAfterMs);
        continue;
      }
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function toInlineImageParts(images: UploadedImageBuffer[]) {
  return images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.buffer.toString('base64'),
    },
  }));
}

function parseJsonResponse<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

export async function identifySpeciesWithGeminiFallback(params: {
  images: UploadedImageBuffer[];
  language: SupportedLanguage;
}): Promise<ParsedPlantNetOutcome> {
  const ai = getAiClient();
  const organList = params.images.map((img, i) => `Image ${i + 1}: organ=${img.organ}`).join(', ');

  const response = await generateWithRetry((model, thinkingLevel) =>
    ai.models.generateContent({
      model,
      contents: {
        parts: [
          ...toInlineImageParts(params.images),
          {
            text: `Identify the plant species shown in these images (${organList}). Language for common names: ${params.language}.
When a plant is recognizable, return 3 to 5 plausible candidate species ordered from highest to lowest score so the user can review alternative possibilities.
If the image is NOT a plant, too blurry, or unrecognizable, return an empty results array or scores below 0.15.
Never claim 100% certainty; score must be a realistic probability between 0.0 and 0.96.`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel },
        systemInstruction:
          'You are a botanical taxonomy classifier outputting Pl@ntNet-compatible species candidate JSON. Be conservative with confidence scores when images are blurry, non-plant, or lack diagnostic features.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            results: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  score: { type: Type.NUMBER, description: 'Probability score 0.0 to 0.96' },
                  species: {
                    type: Type.OBJECT,
                    properties: {
                      scientificNameWithoutAuthor: { type: Type.STRING },
                      scientificNameAuthorship: { type: Type.STRING },
                      commonNames: { type: Type.ARRAY, items: { type: Type.STRING } },
                      genus: {
                        type: Type.OBJECT,
                        properties: { scientificNameWithoutAuthor: { type: Type.STRING } },
                        required: ['scientificNameWithoutAuthor'],
                      },
                      family: {
                        type: Type.OBJECT,
                        properties: { scientificNameWithoutAuthor: { type: Type.STRING } },
                        required: ['scientificNameWithoutAuthor'],
                      },
                    },
                    required: [
                      'scientificNameWithoutAuthor',
                      'scientificNameAuthorship',
                      'commonNames',
                      'genus',
                      'family',
                    ],
                  },
                },
                required: ['score', 'species'],
              },
            },
          },
          required: ['results'],
        },
      },
    })
  );

  const parsed = parseJsonResponse<{
    results?: Parameters<typeof parsePlantNetResults>[0];
  }>(response.text, { results: [] });
  return parsePlantNetResults(parsed.results);
}

export interface PlantEnrichmentResult {
  description: string;
  local_names: string[];
  local_names_source: string;
  care: PlantCareSummary;
}

export async function enrichPlantDetails(params: {
  scientificName: string;
  commonNames: string[];
  country: string;
  language: SupportedLanguage;
  isLowConfidence: boolean;
}): Promise<PlantEnrichmentResult> {
  if (params.isLowConfidence || !params.scientificName || params.scientificName === 'Unknown species') {
    return {
      description:
        'Confidence is too low to confirm a botanical profile. Capture a sharper photo showing clear leaf venation, flowers, or fruit against a plain background.',
      local_names: [],
      local_names_source: 'Not assigned due to low identification confidence',
      care: {
        light: 'Depends on confirmed species',
        water: 'Depends on confirmed species',
        soil: 'Depends on confirmed species',
        temperature: 'Depends on confirmed species',
        toxicity: 'Treat as potentially hazardous until positively identified by an expert.',
        is_toxic: false,
        toxicity_targets: [],
      },
    };
  }

  const ai = getAiClient();
  const response = await generateWithRetry((model, thinkingLevel) =>
    ai.models.generateContent({
      model,
      contents: `Provide a concise botanical description, verified Jamaican and Caribbean vernacular/local names (as well as established local names for country="${params.country}" if different) in language="${params.language}", and a care summary for:
Botanical name: ${params.scientificName}
Known common names: ${params.commonNames.join(', ') || 'None listed'}

STRICT RULE ON LOCAL NAMES: Prioritize verified local names used in Jamaica and the wider Caribbean (e.g., traditional Jamaican or Caribbean common/folk names) alongside verified names for "${params.country}". Do NOT invent, guess, or machine-translate names. Only include names genuinely established in botanical or ethnobotanical references. If none are verified, return an empty array for local_names and explain in local_names_source.`,
      config: {
        thinkingConfig: { thinkingLevel },
        systemInstruction:
          'You are a careful Caribbean and international horticultural reference editor. Output concise, factual botanical summaries in the requested language code (' +
          params.language +
          '). Include verified Jamaican and Caribbean local plant names when established, and never fabricate names.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: { type: Type.STRING, description: '2-3 concise sentences describing the plant' },
            local_names: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Verified Jamaican, Caribbean, and selected-country local/vernacular names; empty if uncertain',
            },
            local_names_source: {
              type: Type.STRING,
              description: 'Brief note on Jamaican/Caribbean & regional naming scope or why empty',
            },
            care: {
              type: Type.OBJECT,
              properties: {
                light: { type: Type.STRING },
                water: { type: Type.STRING },
                soil: { type: Type.STRING },
                temperature: { type: Type.STRING },
                toxicity: { type: Type.STRING },
                is_toxic: { type: Type.BOOLEAN },
                toxicity_targets: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['light', 'water', 'soil', 'temperature', 'toxicity', 'is_toxic', 'toxicity_targets'],
            },
          },
          required: ['description', 'local_names', 'local_names_source', 'care'],
        },
      },
    })
  );

  const raw = parseJsonResponse<Partial<PlantEnrichmentResult>>(response.text, {});
  return validatePlantEnrichmentSchema(raw, params.country);
}

function validatePlantEnrichmentSchema(
  input: unknown,
  country: string
): PlantEnrichmentResult {
  const obj = (input && typeof input === 'object' ? input : {}) as Partial<PlantEnrichmentResult>;
  const careObj = (obj.care && typeof obj.care === 'object' ? obj.care : {}) as Partial<PlantCareSummary>;
  const toStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((s) => s.trim()) : [];
  const cleanStr = (val: unknown, fallback: string): string =>
    typeof val === 'string' && val.trim() ? val.trim() : fallback;

  return {
    description: cleanStr(obj.description, ''),
    local_names: toStringArray(obj.local_names),
    local_names_source: cleanStr(
      obj.local_names_source,
      `Jamaican & Caribbean / ${country} botanical references`
    ),
    care: {
      light: cleanStr(careObj.light, 'Bright indirect or filtered sunlight depending on exposure'),
      water: cleanStr(careObj.water, 'Water when top layer of soil feels dry; avoid waterlogging'),
      soil: cleanStr(careObj.soil, 'Well-draining organic potting mix or garden loam'),
      temperature: cleanStr(careObj.temperature, 'Warm frost-free conditions'),
      toxicity: cleanStr(careObj.toxicity, 'Toxicity data not confirmed; treat unknown plants with caution.'),
      is_toxic: typeof careObj.is_toxic === 'boolean' ? careObj.is_toxic : false,
      toxicity_targets: toStringArray(careObj.toxicity_targets),
    },
  };
}

export const DISEASE_ANALYSIS_SYSTEM_PROMPT = `You are a plant pathology visual screening assistant.
Analyze ONLY visible symptoms in the provided plant photograph(s) for the candidate species.
Strict clinical rules:
1. Base every finding strictly on what is directly visible in the images (lesions, chlorosis, necrosis, powdery residue, webbing, chewing damage, wilting, corking, etc.).
2. Explicitly distinguish between: "disease" (fungal/bacterial/viral), "pest_damage", "nutrient_deficiency", "environmental_stress" (sunburn, frost, overwatering/underwatering), "normal_ageing", "healthy", or "insufficient_image".
3. If the image is blurry, poorly lit, too far away, obstructed, or does not clearly depict plant tissue, set image_sufficient=false, issue_category="insufficient_image", likely_issue="Image insufficient for a reliable disease assessment", severity="unknown", and needs_expert_review=true.
4. NEVER provide pesticide, fungicide, or chemical dosage/mixing instructions.
5. Recommend consulting a local agricultural extension officer or qualified plant professional for severe or uncertain cases.
6. If no disease or stress is visible and image quality is sufficient, return likely_issue="No obvious disease detected", issue_category="healthy", severity="none", and list practical signs to monitor in immediate_actions and prevention.`;

export async function assessPlantDiseaseWithVision(params: {
  images: UploadedImageBuffer[];
  speciesName: string;
  isLowConfidence: boolean;
  language: SupportedLanguage;
}): Promise<DiseaseAssessmentResult> {
  const ai = getAiClient();

  const contextText = `Candidate species: ${params.isLowConfidence ? 'Uncertain / low species confidence' : params.speciesName}.
Respond in language code: ${params.language}.
Inspect the attached ${params.images.length} plant image(s) strictly for visible health issues, pests, nutrient deficiencies, environmental stress, or normal ageing.`;

  const response = await generateWithRetry((model, thinkingLevel) =>
    ai.models.generateContent({
      model,
      contents: {
        parts: [...toInlineImageParts(params.images), { text: contextText }],
      },
      config: {
        thinkingConfig: { thinkingLevel },
        systemInstruction: DISEASE_ANALYSIS_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            likely_issue: { type: Type.STRING },
            issue_category: {
              type: Type.STRING,
              enum: [
                'disease',
                'pest_damage',
                'nutrient_deficiency',
                'environmental_stress',
                'normal_ageing',
                'healthy',
                'insufficient_image',
              ],
            },
            confidence: { type: Type.NUMBER, description: '0 to 100 percentage' },
            severity: {
              type: Type.STRING,
              enum: ['none', 'mild', 'moderate', 'severe', 'unknown'],
            },
            visible_symptoms: { type: Type.ARRAY, items: { type: Type.STRING } },
            possible_causes: { type: Type.ARRAY, items: { type: Type.STRING } },
            immediate_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
            prevention: { type: Type.ARRAY, items: { type: Type.STRING } },
            needs_expert_review: { type: Type.BOOLEAN },
            image_sufficient: { type: Type.BOOLEAN },
          },
          required: [
            'likely_issue',
            'issue_category',
            'confidence',
            'severity',
            'visible_symptoms',
            'possible_causes',
            'immediate_actions',
            'prevention',
            'needs_expert_review',
            'image_sufficient',
          ],
        },
      },
    })
  );

  const raw = parseJsonResponse<DiseaseAssessmentResult>(response.text, {} as DiseaseAssessmentResult);
  return validateDiseaseAssessmentSchema(raw);
}

export function validateDiseaseAssessmentSchema(input: unknown): DiseaseAssessmentResult {
  const obj = (input && typeof input === 'object' ? input : {}) as Partial<DiseaseAssessmentResult>;
  const allowedCategories = new Set([
    'disease',
    'pest_damage',
    'nutrient_deficiency',
    'environmental_stress',
    'normal_ageing',
    'healthy',
    'insufficient_image',
  ]);
  const allowedSeverities = new Set(['none', 'mild', 'moderate', 'severe', 'unknown']);

  const toStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [];

  return {
    likely_issue:
      typeof obj.likely_issue === 'string' && obj.likely_issue.trim()
        ? obj.likely_issue.trim()
        : 'Unable to determine visible plant health status',
    issue_category: allowedCategories.has(String(obj.issue_category))
      ? (obj.issue_category as DiseaseAssessmentResult['issue_category'])
      : 'insufficient_image',
    confidence:
      typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
        ? Math.max(0, Math.min(100, Math.round(obj.confidence)))
        : 0,
    severity: allowedSeverities.has(String(obj.severity))
      ? (obj.severity as DiseaseAssessmentResult['severity'])
      : 'unknown',
    visible_symptoms: toStringArray(obj.visible_symptoms),
    possible_causes: toStringArray(obj.possible_causes),
    immediate_actions: toStringArray(obj.immediate_actions),
    prevention: toStringArray(obj.prevention),
    needs_expert_review: typeof obj.needs_expert_review === 'boolean' ? obj.needs_expert_review : true,
    image_sufficient: typeof obj.image_sufficient === 'boolean' ? obj.image_sufficient : false,
  };
}
