import net from 'net';
import type {
  DiseaseAssessmentResult,
  DiseaseSeverity,
  IdentificationPayload,
  IssueCategory,
  PlantAlternativeMatch,
  PlantCareSummary,
  PlantOrgan,
  SupportedLanguage,
} from '../../src/types.ts';
import { scoreToConfidenceLabel, scoreToPercent } from './plantnet.ts';

const LOW_CONFIDENCE_THRESHOLD = 0.22;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local') || lower === '169.254.169.254') {
    return true;
  }
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
  }
  if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

export function validateExternalWebhookUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Make.com webhook URL must use HTTPS.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('Webhook target host is not permitted.');
  }
  return parsed;
}

export function getServerMakeWebhookUrl(): string {
  const url = process.env.MAKE_IDENTIFY_WEBHOOK_URL?.trim();
  if (!url) {
    throw new Error('MAKE_IDENTIFY_WEBHOOK_URL is not configured on the server.');
  }
  return url;
}

export interface MakeWebhookImageInput {
  url: string;
  organ: PlantOrgan;
}

interface RawMatchLike {
  score?: number;
  confidence?: number;
  confidence_percent?: number;
  scientificNameWithoutAuthor?: string;
  scientific_name?: string;
  scientificName?: string;
  scientificNameAuthorship?: string;
  scientific_authorship?: string;
  commonNames?: string[] | string;
  common_names?: string[] | string;
  family?: string | { scientificNameWithoutAuthor?: string };
  genus?: string | { scientificNameWithoutAuthor?: string };
  species?: {
    scientificNameWithoutAuthor?: string;
    scientificNameAuthorship?: string;
    commonNames?: string[] | string;
    genus?: string | { scientificNameWithoutAuthor?: string };
    family?: string | { scientificNameWithoutAuthor?: string };
  };
  images?: Array<{ url?: { m?: string; s?: string } }>;
}

interface MakeWebhookRawReply {
  error?: string | { message?: string; code?: string };
  identification?:
    | RawMatchLike[]
    | {
        results?: RawMatchLike[];
        matches?: RawMatchLike[];
      };
  details?: {
    description?: string;
    local_names?: string[] | string;
    local_names_source?: string;
    care?: Partial<PlantCareSummary> & {
      light?: string;
      water?: string;
      soil?: string;
      temperature?: string;
      toxicity?: string;
      is_toxic?: boolean;
      toxicity_targets?: string[] | string;
    };
  };
  health?: {
    likely_issue?: string;
    issue_category?: string;
    confidence?: number | string;
    severity?: string;
    visible_symptoms?: string[] | string;
    possible_causes?: string[] | string;
    immediate_actions?: string[] | string;
    prevention?: string[] | string;
    needs_expert_review?: boolean | string;
    image_sufficient?: boolean | string;
  };
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
      .filter(Boolean);
  }
  if (value && typeof value === 'object') {
    const out: string[] = [];
    for (const val of Object.values(value as Record<string, unknown>)) {
      out.push(...toStringList(val));
    }
    return out;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.includes('\n')) {
      return trimmed.split('\n').map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
    }
    if (trimmed.includes(',')) {
      return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [trimmed];
  }
  return [];
}

function extractNamePart(val: string | { scientificNameWithoutAuthor?: string } | undefined): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  return (val.scientificNameWithoutAuthor || '').trim();
}

function normalizeMatchItem(raw: RawMatchLike): PlantAlternativeMatch {
  const sp = raw.species || {};
  const rawScore =
    typeof raw.score === 'number'
      ? raw.score
      : typeof raw.confidence_percent === 'number'
      ? raw.confidence_percent
      : typeof raw.confidence === 'number'
      ? raw.confidence
      : 0;

  const score = rawScore > 1 ? Math.min(1, rawScore / 100) : Math.max(0, rawScore);
  const scientificName =
    sp.scientificNameWithoutAuthor ||
    raw.scientificNameWithoutAuthor ||
    raw.scientific_name ||
    raw.scientificName ||
    'Unknown species';

  const authorship =
    sp.scientificNameAuthorship ||
    raw.scientificNameAuthorship ||
    raw.scientific_authorship ||
    '';

  const commonNames = toStringList(sp.commonNames ?? raw.commonNames ?? raw.common_names);
  const family = extractNamePart(sp.family ?? raw.family) || 'Unknown';
  const genus = extractNamePart(sp.genus ?? raw.genus) || 'Unknown';

  return {
    scientific_name: scientificName,
    scientific_authorship: authorship,
    common_names: commonNames,
    family,
    genus,
    score,
    confidence_percent: scoreToPercent(score),
    confidence_label: scoreToConfidenceLabel(score),
    related_images: (raw.images || [])
      .map((img) => img.url?.m || img.url?.s)
      .filter((u): u is string => Boolean(u))
      .slice(0, 3),
  };
}

function inferToxicity(toxicityText: string, explicitFlag?: boolean): boolean {
  if (typeof explicitFlag === 'boolean') return explicitFlag;
  const lower = toxicityText.toLowerCase();
  if (!lower) return false;
  if (lower.includes('non-toxic') || lower.includes('nontoxic') || lower.includes('not toxic')) {
    return false;
  }
  return (
    lower.includes('toxic') ||
    lower.includes('poison') ||
    lower.includes('irritant') ||
    lower.includes('oxalate') ||
    lower.includes('harmful')
  );
}

function normalizeSeverity(val: unknown): DiseaseSeverity {
  const s = String(val || '').toLowerCase().trim();
  if (s === 'none' || s === 'healthy') return 'none';
  if (s === 'mild' || s === 'low') return 'mild';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'severe' || s === 'high') return 'severe';
  return 'unknown';
}

function normalizeCategory(val: unknown, likelyIssue: string): IssueCategory {
  const s = String(val || '').toLowerCase().trim();
  const allowed: Set<IssueCategory> = new Set([
    'disease',
    'pest_damage',
    'nutrient_deficiency',
    'environmental_stress',
    'normal_ageing',
    'healthy',
    'insufficient_image',
  ]);
  if (allowed.has(s as IssueCategory)) return s as IssueCategory;
  const issueLower = likelyIssue.toLowerCase();
  if (issueLower.includes('no obvious disease') || issueLower.includes('healthy')) return 'healthy';
  if (issueLower.includes('insufficient')) return 'insufficient_image';
  if (issueLower.includes('pest') || issueLower.includes('insect') || issueLower.includes('mite')) return 'pest_damage';
  if (issueLower.includes('deficien')) return 'nutrient_deficiency';
  if (issueLower.includes('stress') || issueLower.includes('water') || issueLower.includes('sun')) {
    return 'environmental_stress';
  }
  return 'disease';
}

export async function identifyViaMakeWebhook(params: {
  images: MakeWebhookImageInput[];
  language: SupportedLanguage;
  country: string;
  localImageUrls: string[];
  submissionId: string;
  identificationId: string;
  diseaseId: string;
  disclaimer: string;
}): Promise<IdentificationPayload> {
  const webhookUrl = getServerMakeWebhookUrl();
  const safeUrl = validateExternalWebhookUrl(webhookUrl);

  const requestBody = {
    images: params.images.map((img) => ({
      url: img.url,
      organ: img.organ || 'auto',
    })),
    language: params.language,
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const secret = process.env.MAKE_WEBHOOK_SECRET?.trim();
  if (secret) {
    headers['x-plantid-signature'] = secret;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);

  let rawText = '';
  let status = 0;

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
    status = res.status;
    rawText = await res.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('The Make identification service timed out. Please try again.');
    }
    throw new Error('Unable to reach the Make identification service.');
  } finally {
    clearTimeout(timeout);
  }

  let parsed: MakeWebhookRawReply;
  try {
    parsed = JSON.parse(rawText) as MakeWebhookRawReply;
  } catch {
    const trimmed = rawText.trim();
    const isHtml = trimmed.startsWith('<') || trimmed.toLowerCase().includes('<!doctype');
    if (status === 502 || status === 504) {
      throw new Error(
        `Make identification service returned temporary gateway error (${status}). Ensure the uploaded photo URL is publicly reachable and your Make scenario handles image download errors cleanly.`
      );
    }
    throw new Error(
      isHtml
        ? `Make identification service returned an unexpected HTML error page (HTTP ${status || 502}).`
        : status >= 400
        ? `Make service returned status ${status}: ${trimmed.slice(0, 140) || 'Unexpected response'}`
        : `Make service returned a non-JSON response: ${trimmed.slice(0, 140) || 'Empty response'}`
    );
  }

  if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
    const errMsg =
      typeof parsed.error === 'string'
        ? parsed.error
        : parsed.error.message || JSON.stringify(parsed.error);
    throw new Error(errMsg);
  }

  if (status >= 400) {
    throw new Error(`Make identification request failed with status ${status}.`);
  }

  const rawList: RawMatchLike[] = Array.isArray(parsed.identification)
    ? parsed.identification
    : Array.isArray(parsed.identification?.results)
    ? parsed.identification.results
    : Array.isArray(parsed.identification?.matches)
    ? parsed.identification.matches
    : [];

  const normalizedMatches = rawList.slice(0, 3).map(normalizeMatchItem);
  const top = normalizedMatches[0] || null;
  const isLowConfidence = !top || top.score < LOW_CONFIDENCE_THRESHOLD;

  const localNames = toStringList(parsed.details?.local_names);
  const rawCare = parsed.details?.care || {};
  const toxicityText = typeof rawCare.toxicity === 'string' ? rawCare.toxicity.trim() : '';

  const care: PlantCareSummary = {
    light: typeof rawCare.light === 'string' && rawCare.light.trim() ? rawCare.light.trim() : 'Not provided',
    water: typeof rawCare.water === 'string' && rawCare.water.trim() ? rawCare.water.trim() : 'Not provided',
    soil: typeof rawCare.soil === 'string' && rawCare.soil.trim() ? rawCare.soil.trim() : 'Not provided',
    temperature:
      typeof rawCare.temperature === 'string' && rawCare.temperature.trim()
        ? rawCare.temperature.trim()
        : 'Not provided',
    toxicity: toxicityText || 'Not provided',
    is_toxic: inferToxicity(toxicityText, rawCare.is_toxic),
    toxicity_targets: toStringList(rawCare.toxicity_targets),
  };

  const rawHealth = parsed.health || {};
  const likelyIssue =
    typeof rawHealth.likely_issue === 'string' && rawHealth.likely_issue.trim()
      ? rawHealth.likely_issue.trim()
      : 'No health assessment returned';

  const rawHealthConf = Number(rawHealth.confidence);
  const healthConfidence = Number.isFinite(rawHealthConf)
    ? Math.max(
        0,
        Math.min(100, Math.round(rawHealthConf > 0 && rawHealthConf <= 1 ? rawHealthConf * 100 : rawHealthConf))
      )
    : 0;

  const disease: DiseaseAssessmentResult = {
    id: params.diseaseId,
    likely_issue: likelyIssue,
    issue_category: normalizeCategory(rawHealth.issue_category, likelyIssue),
    confidence: healthConfidence,
    severity: normalizeSeverity(rawHealth.severity),
    visible_symptoms: toStringList(rawHealth.visible_symptoms),
    possible_causes: toStringList(rawHealth.possible_causes),
    immediate_actions: toStringList(rawHealth.immediate_actions),
    prevention: toStringList(rawHealth.prevention),
    needs_expert_review:
      typeof rawHealth.needs_expert_review === 'boolean'
        ? rawHealth.needs_expert_review
        : String(rawHealth.needs_expert_review).toLowerCase() === 'true',
    image_sufficient:
      typeof rawHealth.image_sufficient === 'boolean'
        ? rawHealth.image_sufficient
        : String(rawHealth.image_sufficient).toLowerCase() !== 'false' &&
          !likelyIssue.toLowerCase().includes('insufficient'),
  };

  const primaryMatch: IdentificationPayload['primary_match'] = {
    scientific_name: isLowConfidence
      ? 'Unconfirmed plant specimen'
      : top?.scientific_name || 'Unconfirmed plant specimen',
    scientific_authorship: isLowConfidence ? '' : top?.scientific_authorship || '',
    common_names: isLowConfidence ? [] : top?.common_names || [],
    local_names: isLowConfidence ? [] : localNames,
    local_names_source:
      typeof parsed.details?.local_names_source === 'string'
        ? parsed.details.local_names_source
        : localNames.length > 0
        ? `Regional names (${params.country})`
        : 'No regional local names returned',
    family: isLowConfidence ? 'Unconfirmed' : top?.family || 'Unknown',
    genus: isLowConfidence ? 'Unconfirmed' : top?.genus || 'Unknown',
    score: top?.score || 0,
    confidence_percent: top?.confidence_percent || 0,
    confidence_label: top?.confidence_label || 'Low',
    is_low_confidence: isLowConfidence,
    low_confidence_message: isLowConfidence
      ? 'Low confidence — try another photo of the leaf, flower, or fruit'
      : undefined,
    description:
      typeof parsed.details?.description === 'string' ? parsed.details.description.trim() : '',
  };

  return {
    submission_id: params.submissionId,
    identification_id: params.identificationId,
    created_at: new Date().toISOString(),
    language: params.language,
    country: params.country,
    image_urls: params.localImageUrls,
    organs: params.images.map((i) => i.organ),
    source_engine: 'make_webhook',
    primary_match: primaryMatch,
    alternatives: normalizedMatches.slice(1, 3),
    care,
    disease,
    disclaimer: params.disclaimer,
    saved_plant_id: null,
  };
}
