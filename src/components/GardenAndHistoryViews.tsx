import { AlertCircle, ArrowRight, Bookmark, Clock, Leaf, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { HistorySummaryItem, SavedPlantItem } from '../types.ts';
import { AuthImage } from './AuthImage.tsx';

interface HistoryListViewProps {
  items: HistorySummaryItem[];
  loading: boolean;
  error?: string | null;
  onOpenIdentification: (id: string) => void;
  onStartIdentify: () => void;
}

export function HistoryListView({
  items,
  loading,
  error,
  onOpenIdentification,
  onStartIdentify,
}: HistoryListViewProps) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-[#DDE3D8] bg-white p-8 text-center text-sm text-[#4F5A52]">
        Loading identification history...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-[#DDE3D8] bg-white p-10 text-center">
        <Clock className="mx-auto h-8 w-8 text-[#1F5E3B]" />
        <h2 className="mt-3 font-display text-xl font-semibold text-[#1A211C]">No identifications yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4F5A52]">
          Capture or upload a plant photo to build your personal botanical and health screening log.
        </p>
        <button
          type="button"
          onClick={onStartIdentify}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1F5E3B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#17472C]"
        >
          <span>Identify a plant</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-2xl font-semibold text-[#1A211C]">Identification History</h2>
        <p className="text-sm text-[#4F5A52] tabular-nums">{items.length} recent records</p>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3 text-xs text-[#9E2A2B]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="divide-y divide-[#DDE3D8] overflow-hidden rounded-2xl border border-[#DDE3D8] bg-white">
        {items.map((item) => (
          <button
            key={item.identification_id}
            type="button"
            onClick={() => onOpenIdentification(item.identification_id)}
            className="flex w-full items-center gap-4 p-4 text-left transition-colors hover:bg-[#F7F8F5] min-h-[72px]"
          >
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#DDE3D8] bg-[#EFF2EC]">
              {item.thumbnail_url ? (
                <AuthImage
                  src={item.thumbnail_url}
                  alt={item.scientific_name}
                  className="h-full w-full object-cover"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center">
                      <Leaf className="h-5 w-5 text-[#1F5E3B]" />
                    </div>
                  }
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Leaf className="h-5 w-5 text-[#1F5E3B]" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold italic text-[#1A211C]">
                {item.scientific_name}
              </p>
              <p className="truncate text-sm text-[#4F5A52]">
                {item.common_names[0] || 'No common name'} · {item.likely_issue}
              </p>
              <p className="mt-1 text-xs text-[#4F5A52] tabular-nums">
                {item.confidence_percent.toFixed(1)}% ({item.confidence_label})
                <span aria-hidden="true"> · </span>
                <span>{new Date(item.created_at).toLocaleDateString()}</span>
                {item.saved_plant_id ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-medium text-[#1F5E3B]">In garden</span>
                  </>
                ) : null}
              </p>
            </div>

            <ArrowRight className="h-4 w-4 shrink-0 text-[#4F5A52]" />
          </button>
        ))}
      </div>
    </div>
  );
}

interface SavedGardenViewProps {
  items: SavedPlantItem[];
  loading: boolean;
  error?: string | null;
  onOpenIdentification: (id: string) => void;
  onDeletePlant: (savedId: string) => Promise<void>;
  onStartIdentify: () => void;
}

export function SavedGardenView({
  items,
  loading,
  error,
  onOpenIdentification,
  onDeletePlant,
  onStartIdentify,
}: SavedGardenViewProps) {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete(savedId: string) {
    if (deletingId) return;
    setDeletingId(savedId);
    setDeleteError(null);
    try {
      await onDeletePlant(savedId);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to remove saved plant.');
    } finally {
      setDeletingId(null);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#DDE3D8] bg-white p-8 text-center text-sm text-[#4F5A52]">
        Loading your saved garden...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-[#DDE3D8] bg-white p-10 text-center">
        <Bookmark className="mx-auto h-8 w-8 text-[#1F5E3B]" />
        <h2 className="mt-3 font-display text-xl font-semibold text-[#1A211C]">Your garden is empty</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4F5A52]">
          After identifying a plant, select "Save to my garden" to store its nickname, location, and care notes here.
        </p>
        <button
          type="button"
          onClick={onStartIdentify}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1F5E3B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#17472C]"
        >
          <span>Identify a plant</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const activeError = deleteError || error;

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-2xl font-semibold text-[#1A211C]">My Garden</h2>
        <p className="text-sm text-[#4F5A52] tabular-nums">{items.length} saved plants</p>
      </div>

      {activeError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3 text-xs text-[#9E2A2B]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{activeError}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((plant) => (
          <article
            key={plant.id}
            className="flex flex-col overflow-hidden rounded-2xl border border-[#DDE3D8] bg-white"
          >
            <button
              type="button"
              onClick={() => onOpenIdentification(plant.identification_id)}
              className="group relative aspect-[4/3] w-full overflow-hidden bg-[#EFF2EC] text-left"
            >
              {plant.thumbnail_url ? (
                <AuthImage
                  src={plant.thumbnail_url}
                  alt={plant.nickname || plant.scientific_name}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center">
                      <Leaf className="h-8 w-8 text-[#1F5E3B]" />
                    </div>
                  }
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Leaf className="h-8 w-8 text-[#1F5E3B]" />
                </div>
              )}
            </button>

            <div className="flex flex-1 flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-[#1A211C]">
                    {plant.nickname || plant.common_names[0] || plant.scientific_name}
                  </h3>
                  <p className="truncate text-sm italic text-[#4F5A52]">{plant.scientific_name}</p>
                </div>
              </div>

              <p className="mt-2 text-xs text-[#4F5A52]">
                {plant.location || 'No location set'} · {plant.likely_issue}
              </p>

              {plant.is_toxic ? (
                <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-[#9E2A2B]">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>Toxic species caution</span>
                </p>
              ) : null}

              {plant.notes ? (
                <p className="mt-2 line-clamp-2 text-sm text-[#253028]">{plant.notes}</p>
              ) : null}

              <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#EAEFE6] pt-4">
                <button
                  type="button"
                  onClick={() => onOpenIdentification(plant.identification_id)}
                  className="min-h-[44px] text-sm font-semibold text-[#1F5E3B] hover:underline"
                >
                  View details
                </button>
                <button
                  type="button"
                  disabled={deletingId === plant.id}
                  onClick={() => handleDelete(plant.id)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#4F5A52] hover:bg-[#FCEAEA] hover:text-[#9E2A2B] disabled:opacity-40"
                  aria-label={`Remove ${plant.nickname || plant.scientific_name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
