export type PlantOrgan = 'leaf' | 'flower' | 'fruit' | 'bark' | 'habit' | 'auto';

export type SupportedLanguage = 'en' | 'fr' | 'es' | 'pt';

export type ConfidenceLabel = 'High' | 'Medium' | 'Low';

export type IssueCategory =
  | 'disease'
  | 'pest_damage'
  | 'nutrient_deficiency'
  | 'environmental_stress'
  | 'normal_ageing'
  | 'healthy'
  | 'insufficient_image';

export type DiseaseSeverity = 'none' | 'mild' | 'moderate' | 'severe' | 'unknown';

export interface PlantAlternativeMatch {
  scientific_name: string;
  scientific_authorship: string;
  common_names: string[];
  family: string;
  genus: string;
  score: number; // 0..1
  confidence_percent: number; // 0..100
  confidence_label: ConfidenceLabel;
  related_images?: string[];
}

export interface PlantCareSummary {
  light: string;
  water: string;
  soil: string;
  temperature: string;
  toxicity: string;
  is_toxic: boolean;
  toxicity_targets: string[]; // e.g. ["cats", "dogs", "humans"]
}

export interface DiseaseAssessmentResult {
  id?: string;
  likely_issue: string;
  issue_category: IssueCategory;
  confidence: number; // 0..100
  severity: DiseaseSeverity;
  visible_symptoms: string[];
  possible_causes: string[];
  immediate_actions: string[];
  prevention: string[];
  needs_expert_review: boolean;
  image_sufficient: boolean;
}

export interface PrimaryMatchResult {
  scientific_name: string;
  scientific_authorship: string;
  common_names: string[];
  local_names: string[];
  local_names_source: string;
  family: string;
  genus: string;
  score: number; // 0..1
  confidence_percent: number;
  confidence_label: ConfidenceLabel;
  is_low_confidence: boolean;
  low_confidence_message?: string;
  description: string;
}

export interface IdentificationPayload {
  submission_id: string;
  identification_id: string;
  created_at: string;
  language: SupportedLanguage;
  country: string;
  image_urls: string[];
  organs: PlantOrgan[];
  source_engine: 'plantnet' | 'gemini_vision' | 'make_webhook';
  primary_match: PrimaryMatchResult;
  alternatives: PlantAlternativeMatch[];
  care: PlantCareSummary;
  disease: DiseaseAssessmentResult;
  disclaimer: string;
  saved_plant_id?: string | null;
}

export interface HistorySummaryItem {
  identification_id: string;
  submission_id: string;
  created_at: string;
  thumbnail_url: string;
  scientific_name: string;
  common_names: string[];
  confidence_percent: number;
  confidence_label: ConfidenceLabel;
  is_low_confidence: boolean;
  likely_issue: string;
  severity: DiseaseSeverity;
  country: string;
  language: SupportedLanguage;
  saved_plant_id: string | null;
}

export interface SavedPlantItem {
  id: string;
  identification_id: string;
  nickname: string;
  location: string;
  notes: string;
  created_at: string;
  scientific_name: string;
  common_names: string[];
  thumbnail_url: string;
  confidence_percent: number;
  is_toxic: boolean;
  likely_issue: string;
  severity: DiseaseSeverity;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string | null;
  country: string;
  preferred_language: SupportedLanguage;
  is_anonymous: boolean;
  created_at: string;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
  } | null;
}
