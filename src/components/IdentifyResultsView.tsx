import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Share2,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ConfidenceLabel, DiseaseSeverity, IdentificationPayload } from '../types.ts';
import { AuthImage } from './AuthImage.tsx';

interface IdentifyResultsViewProps {
  result: IdentificationPayload;
  onBack: () => void;
  onRetake: () => void;
  onSavePlant: (input: {
    identification_id: string;
    nickname: string;
    location: string;
    notes: string;
  }) => Promise<void>;
}

type ResultTab = 'about' | 'care' | 'health';

function confidenceStyle(label: ConfidenceLabel): string {
  if (label === 'High') return 'text-[#1F5E3B]';
  if (label === 'Medium') return 'text-[#8A5A10]';
  return 'text-[#9E2A2B]';
}

function severityStyle(severity: DiseaseSeverity): { text: string; bg: string; label: string } {
  switch (severity) {
    case 'none':
      return { text: 'text-[#1F5E3B]', bg: 'bg-[#EBF5EE]', label: 'No obvious disease' };
    case 'mild':
      return { text: 'text-[#8A5A10]', bg: 'bg-[#FDF4E3]', label: 'Mild' };
    case 'moderate':
      return { text: 'text-[#8A5A10]', bg: 'bg-[#FDF4E3]', label: 'Moderate' };
    case 'severe':
      return { text: 'text-[#9E2A2B]', bg: 'bg-[#FCEAEA]', label: 'Severe' };
    default:
      return { text: 'text-[#4F5A52]', bg: 'bg-[#EFF2EC]', label: 'Uncertain' };
  }
}

function toShortBullets(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
}

export function IdentifyResultsView({
  result,
  onBack,
  onRetake,
  onSavePlant,
}: IdentifyResultsViewProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('about');
  const [showOtherMatches, setShowOtherMatches] = useState(false);

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [nickname, setNickname] = useState(
    result.primary_match.common_names[0] || result.primary_match.scientific_name
  );
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(Boolean(result.saved_plant_id));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab('about');
    setShowOtherMatches(false);
    setShowSaveForm(false);
    setNickname(result.primary_match.common_names[0] || result.primary_match.scientific_name);
    setLocation('');
    setNotes('');
    setSaveError(null);
  }, [result.identification_id, result.primary_match.common_names, result.primary_match.scientific_name]);

  useEffect(() => {
    setSavedSuccess(Boolean(result.saved_plant_id));
  }, [result.saved_plant_id]);

  const sev = severityStyle(result.disease.severity);
  const displayName =
    result.primary_match.common_names[0] || result.primary_match.scientific_name;
  const aboutBullets = toShortBullets(result.primary_match.description);

  async function handleSaveSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await onSavePlant({
        identification_id: result.identification_id,
        nickname,
        location,
        notes,
      });
      setSavedSuccess(true);
      setShowSaveForm(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save plant.');
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    const headline = result.primary_match.is_low_confidence
      ? 'PlantID Assessment (Low Confidence)'
      : `PlantID: ${result.primary_match.scientific_name} (${result.primary_match.confidence_percent.toFixed(1)}% ${result.primary_match.confidence_label} confidence)`;
    const summaryText = `${headline}
Botanical name: ${result.primary_match.scientific_name}
Common names: ${result.primary_match.common_names.join(', ') || 'None listed'}
Jamaican & Caribbean names: ${result.primary_match.local_names.join(', ') || 'None listed'}
Health: ${result.disease.likely_issue} (${result.disease.severity})
${result.disclaimer}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: headline, text: summaryText });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(summaryText);
      setShareMessage('Copied');
      setTimeout(() => setShareMessage(null), 2400);
    } catch {
      setShareMessage('Unable to copy');
      setTimeout(() => setShareMessage(null), 2400);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {/* Back button & region */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DDE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A211C] hover:bg-[#EFF2EC]"
        >
          <ArrowLeft className="h-4 w-4 text-[#1F5E3B]" />
          <span>Back</span>
        </button>
        <span className="text-xs text-[#4F5A52]">
          {result.country} · {result.language.toUpperCase()}
        </span>
      </div>

      {/* Compact Top Summary Card */}
      <section className="rounded-2xl border border-[#DDE3D8] bg-white p-4">
        <div className="flex items-start gap-3.5">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[#DDE3D8] bg-[#EFF2EC]">
            {result.image_urls[0] ? (
              <AuthImage
                src={result.image_urls[0]}
                alt={displayName}
                className="h-full w-full object-cover"
              />
            ) : null}
            {result.image_urls.length > 1 ? (
              <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                +{result.image_urls.length - 1}
              </span>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-medium text-[#1F5E3B]">
                {result.primary_match.is_low_confidence ? 'Unconfirmed match' : 'Most likely match'}
              </span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${confidenceStyle(
                  result.primary_match.confidence_label
                )}`}
              >
                {result.primary_match.confidence_percent.toFixed(1)}% ·{' '}
                {result.primary_match.confidence_label}
              </span>
            </div>

            <h2 className="mt-0.5 truncate font-display text-lg font-bold leading-snug text-[#1A211C]">
              {displayName}
            </h2>
            <p className="truncate text-xs italic text-[#4F5A52]">
              {result.primary_match.scientific_name}
              {result.primary_match.scientific_authorship
                ? ` ${result.primary_match.scientific_authorship}`
                : ''}
            </p>

            <div className="mt-1.5 text-xs text-[#253028]">
              <span className="font-semibold text-[#4F5A52]">
                Jamaican &amp; Caribbean names:{' '}
              </span>
              {result.primary_match.local_names.length > 0 ? (
                <span>{result.primary_match.local_names.join(', ')}</span>
              ) : (
                <span className="text-[#4F5A52]">None verified for this species</span>
              )}
            </div>
          </div>
        </div>

        {result.primary_match.is_low_confidence ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3 text-xs text-[#9E2A2B]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {result.primary_match.low_confidence_message ||
                'Low confidence — try another photo of the leaf, flower, or fruit'}
            </span>
          </div>
        ) : null}

        {result.care.is_toxic ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3 text-xs text-[#9E2A2B]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Toxicity warning
                {result.care.toxicity_targets.length > 0
                  ? ` (${result.care.toxicity_targets.join(', ')})`
                  : ''}
              </p>
              <p className="mt-0.5 leading-snug text-[#7A2021]">{result.care.toxicity}</p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Compact 3-Tab Switcher: About, Care, Health */}
      <div
        role="tablist"
        aria-label="Plant result sections"
        className="grid grid-cols-3 gap-1 rounded-xl border border-[#DDE3D8] bg-[#EFF2EC] p-1"
      >
        {(['about', 'care', 'health'] as ResultTab[]).map((tab) => {
          const active = activeTab === tab;
          const label = tab === 'about' ? 'About' : tab === 'care' ? 'Care' : 'Health';
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab)}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-[#1F5E3B] shadow-xs'
                  : 'text-[#4F5A52] hover:text-[#1A211C]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Single Active Panel with Concise Bullet Points */}
      <section role="tabpanel" className="rounded-2xl border border-[#DDE3D8] bg-white p-4">
        {activeTab === 'about' ? (
          <div className="space-y-2 text-sm text-[#1A211C]">
            <h3 className="font-display text-base font-semibold text-[#1A211C]">
              Botanical profile
            </h3>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[#253028]">
              <li>
                • <strong>Botanical name:</strong>{' '}
                <span className="italic">{result.primary_match.scientific_name}</span>
              </li>
              <li>
                • <strong>Common names:</strong>{' '}
                {result.primary_match.common_names.join(', ') || 'None listed'}
              </li>
              <li>
                • <strong>Jamaican &amp; Caribbean names:</strong>{' '}
                {result.primary_match.local_names.join(', ') || 'None verified'}
              </li>
              <li>
                • <strong>Family &amp; genus:</strong> {result.primary_match.family} /{' '}
                <span className="italic">{result.primary_match.genus}</span>
              </li>
              {aboutBullets.length > 0 ? (
                aboutBullets.map((line, i) => <li key={i}>• {line}</li>)
              ) : (
                <li>• No description returned for this match.</li>
              )}
            </ul>
          </div>
        ) : null}

        {activeTab === 'care' ? (
          <div className="space-y-2 text-sm text-[#1A211C]">
            <h3 className="font-display text-base font-semibold text-[#1A211C]">
              Care summary
            </h3>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[#253028]">
              <li>
                • <strong>Light:</strong> {result.care.light}
              </li>
              <li>
                • <strong>Water:</strong> {result.care.water}
              </li>
              <li>
                • <strong>Soil:</strong> {result.care.soil}
              </li>
              <li>
                • <strong>Temperature:</strong> {result.care.temperature}
              </li>
              <li>
                • <strong>Toxicity:</strong> {result.care.toxicity}
              </li>
            </ul>
          </div>
        ) : null}

        {activeTab === 'health' ? (
          <div className="space-y-2.5 text-sm text-[#1A211C]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#1A211C]">
                {result.disease.likely_issue}
              </h3>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${sev.bg} ${sev.text}`}
              >
                {sev.label} · {result.disease.confidence}%
              </span>
            </div>

            <ul className="space-y-1.5 text-xs leading-relaxed text-[#253028]">
              <li>
                • <strong>Symptoms:</strong>{' '}
                {result.disease.visible_symptoms.join('; ') || 'None observed'}
              </li>
              <li>
                • <strong>Possible causes:</strong>{' '}
                {result.disease.possible_causes.join('; ') || 'None noted'}
              </li>
              <li>
                • <strong>Actions:</strong>{' '}
                {result.disease.immediate_actions.join('; ') || 'Continue standard care'}
              </li>
              <li>
                • <strong>Prevention:</strong>{' '}
                {result.disease.prevention.join('; ') || 'Maintain airflow and proper drainage'}
              </li>
            </ul>

            {result.disease.needs_expert_review ? (
              <p className="rounded-xl border border-[#E5D7B8] bg-[#FDF4E3] p-2.5 text-xs text-[#6B460B]">
                Consult a local agricultural extension officer or plant specialist for severe or uncertain symptoms.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Other Matches (Collapsible) */}
      {result.alternatives.length > 0 ? (
        <section className="rounded-2xl border border-[#DDE3D8] bg-white">
          <button
            type="button"
            aria-expanded={showOtherMatches}
            onClick={() => setShowOtherMatches((v) => !v)}
            className="flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-[#1A211C]"
          >
            <span>Other matches ({result.alternatives.length})</span>
            {showOtherMatches ? (
              <ChevronUp className="h-4 w-4 text-[#4F5A52]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#4F5A52]" />
            )}
          </button>

          {showOtherMatches ? (
            <div className="divide-y divide-[#EAEFE6] border-t border-[#EAEFE6] px-4">
              {result.alternatives.map((alt, idx) => (
                <div
                  key={`${alt.scientific_name}_${idx}`}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold italic text-[#1A211C]">
                      {alt.scientific_name}
                    </p>
                    <p className="truncate text-[11px] text-[#4F5A52]">
                      {alt.common_names.slice(0, 2).join(' · ') || alt.family}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${confidenceStyle(
                      alt.confidence_label
                    )}`}
                  >
                    {alt.confidence_percent.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Compact Actions Bar */}
      <section className="rounded-2xl border border-[#DDE3D8] bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {savedSuccess ? (
            <div className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#BDD8C6] bg-[#EBF5EE] px-3.5 py-2 text-xs font-semibold text-[#1F5E3B]">
              <Check className="h-4 w-4" />
              <span>Saved</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowSaveForm((s) => !s)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1F5E3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17472C] whitespace-nowrap"
            >
              <Bookmark className="h-4 w-4" />
              <span>Save to garden</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleShare}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C9D2C4] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A211C] hover:bg-[#EFF2EC] whitespace-nowrap"
          >
            <Share2 className="h-4 w-4 text-[#1F5E3B]" />
            <span>{shareMessage || 'Share'}</span>
          </button>

          <button
            type="button"
            onClick={onRetake}
            className="ml-auto flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C9D2C4] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A211C] hover:bg-[#EFF2EC] whitespace-nowrap"
          >
            <Camera className="h-4 w-4 text-[#1F5E3B]" />
            <span>New scan</span>
          </button>
        </div>

        {showSaveForm && !savedSuccess ? (
          <form
            onSubmit={handleSaveSubmit}
            className="mt-3 space-y-2.5 border-t border-[#EAEFE6] pt-3"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Nickname"
                className="min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-[#F7F8F5] px-3 py-2 text-xs text-[#1A211C]"
              />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location (e.g. Back yard)"
                className="min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-[#F7F8F5] px-3 py-2 text-xs text-[#1A211C]"
              />
            </div>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Care or symptom notes..."
              className="w-full rounded-xl border border-[#C9D2C4] bg-[#F7F8F5] px-3 py-2 text-xs text-[#1A211C]"
            />
            {saveError ? <p className="text-xs text-[#9E2A2B]">{saveError}</p> : null}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#1F5E3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17472C] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Confirm save'}
              </button>
              <button
                type="button"
                onClick={() => setShowSaveForm(false)}
                className="min-h-[44px] rounded-xl px-3 py-2 text-xs font-medium text-[#4F5A52] hover:bg-[#EFF2EC]"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </section>

      <p className="rounded-xl border border-[#DDE3D8] bg-[#EFF2EC] p-3 text-[11px] leading-relaxed text-[#4F5A52]">
        <strong className="text-[#1A211C]">Disclaimer:</strong> {result.disclaimer}
      </p>
    </div>
  );
}
