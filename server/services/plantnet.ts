import type { ConfidenceLabel, PlantAlternativeMatch, PlantOrgan, SupportedLanguage } from '../../src/types.ts';

export interface PlantNetSpeciesResult {
  score: number;
  species: {
    scientificNameWithoutAuthor: string;
    scientificNameAuthorship: string;
    commonNames: string[];
    genus: {
      scientificNameWithoutAuthor: string;
    };
    family: {
      scientificNameWithoutAuthor: string;
    };
  };
  images?: Array<{
    url?: {
      m?: string;
      s?: string;
    };
  }>;
}

export interface PlantNetRawResponse {
  query?: {
    project?: string;
    images?: string[];
    organs?: string[];
  };
  language?: string;
  preferedReferential?: string;
  bestMatch?: string;
  results?: PlantNetSpeciesResult[];
}

export const LOW_CONFIDENCE_THRESHOLD = 0.22;

export function scoreToConfidenceLabel(score: number): ConfidenceLabel {
  if (score >= 0.7) return 'High';
  if (score >= 0.35) return 'Medium';
  return 'Low';
}

export function scoreToPercent(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score * 1000) / 10));
}

export interface UploadedImageBuffer {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  organ: PlantOrgan;
}

export interface ParsedPlantNetOutcome {
  primary: PlantAlternativeMatch | null;
  alternatives: PlantAlternativeMatch[];
  isLowConfidence: boolean;
  lowConfidenceMessage?: string;
}

export function parsePlantNetResults(results: PlantNetSpeciesResult[] | undefined): ParsedPlantNetOutcome {
  if (!results || results.length === 0) {
    return {
      primary: null,
      alternatives: [],
      isLowConfidence: true,
      lowConfidenceMessage: 'Low confidence — try another photo of the leaf, flower, or fruit',
    };
  }

  const mapped: PlantAlternativeMatch[] = results.slice(0, 5).map((item) => {
    const score = typeof item.score === 'number' ? item.score : 0;
    return {
      scientific_name: item.species?.scientificNameWithoutAuthor || 'Unknown species',
      scientific_authorship: item.species?.scientificNameAuthorship || '',
      common_names: Array.isArray(item.species?.commonNames) ? item.species.commonNames : [],
      family: item.species?.family?.scientificNameWithoutAuthor || 'Unknown family',
      genus: item.species?.genus?.scientificNameWithoutAuthor || 'Unknown genus',
      score,
      confidence_percent: scoreToPercent(score),
      confidence_label: scoreToConfidenceLabel(score),
      related_images: (item.images || [])
        .map((img) => img.url?.m || img.url?.s)
        .filter((u): u is string => Boolean(u))
        .slice(0, 3),
    };
  });

  const top = mapped[0];
  const isLowConfidence = !top || top.score < LOW_CONFIDENCE_THRESHOLD;

  return {
    primary: top || null,
    alternatives: mapped.slice(1, 5),
    isLowConfidence,
    lowConfidenceMessage: isLowConfidence
      ? 'Low confidence — try another photo of the leaf, flower, or fruit'
      : undefined,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function identifyWithPlantNet(params: {
  images: UploadedImageBuffer[];
  language: SupportedLanguage;
  apiKey: string;
}): Promise<ParsedPlantNetOutcome> {
  const endpoint = new URL('https://my-api.plantnet.org/v2/identify/all');
  endpoint.searchParams.set('api-key', params.apiKey);
  endpoint.searchParams.set('lang', params.language);
  endpoint.searchParams.set('include-related-images', 'true');

  let lastError: Error | null = null;

  // Scenario D: retry once with backoff on timeout, 429, or 5xx
  for (let attempt = 0; attempt < 2; attempt++) {
    const form = new FormData();
    for (const img of params.images) {
      const blob = new Blob([new Uint8Array(img.buffer)], { type: img.mimeType });
      form.append('images', blob, img.filename);
      form.append('organs', img.organ || 'auto');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(endpoint.toString(), {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 404) {
        // Pl@ntNet returns 404 "Species not found" when no plant matches
        return parsePlantNetResults([]);
      }

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Pl@ntNet service temporary status ${res.status}`);
        if (attempt === 0) {
          await sleep(1200);
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`Pl@ntNet request failed (${res.status}): ${bodyText.slice(0, 180)}`);
      }

      const json = (await res.json()) as PlantNetRawResponse;
      return parsePlantNetResults(json.results);
    } catch (err) {
      clearTimeout(timeout);
      lastError = err instanceof Error ? err : new Error('Pl@ntNet network failure');
      if (attempt === 0) {
        await sleep(1200);
        continue;
      }
    }
  }

  throw lastError || new Error('Pl@ntNet identification failed after retry');
}
