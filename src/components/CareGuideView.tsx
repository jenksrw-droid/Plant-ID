import { ArrowRight, Droplets, ShieldAlert, Sprout, Sun } from 'lucide-react';
import { useState } from 'react';

type GuideCategory = 'all' | 'caribbean_ornamental' | 'caribbean_edible' | 'health_tips';

interface PlantGuideItem {
  id: string;
  commonName: string;
  localNames: string;
  scientificName: string;
  category: Exclude<GuideCategory, 'all'>;
  light: string;
  water: string;
  soil: string;
  toxicityNote?: string;
}

const GUIDE_ITEMS: PlantGuideItem[] = [
  {
    id: 'hibiscus',
    commonName: 'Tropical Hibiscus',
    localNames: 'Shoe Black, Hibiscus (Jamaica & Caribbean)',
    scientificName: 'Hibiscus rosa-sinensis',
    category: 'caribbean_ornamental',
    light: 'Full sun (6+ hours daily) for abundant blooming.',
    water: 'Keep evenly moist in warm weather; avoid waterlogged roots.',
    soil: 'Rich, well-draining loamy soil with organic compost.',
  },
  {
    id: 'aloe',
    commonName: 'Aloe Vera',
    localNames: 'Sinkle Bible (Jamaica), Sempervivum (Caribbean)',
    scientificName: 'Aloe vera',
    category: 'caribbean_edible',
    light: 'Bright sun to light partial shade.',
    water: 'Let soil dry out completely between deep waterings.',
    soil: 'Fast-draining sandy or cactus mix.',
    toxicityNote: 'Gel is widely used topically, while yellow latex sap beneath the rind can irritate pets if ingested.',
  },
  {
    id: 'monstera',
    commonName: 'Swiss Cheese Plant',
    localNames: 'Ceriman (Caribbean), Windowleaf',
    scientificName: 'Monstera deliciosa',
    category: 'caribbean_ornamental',
    light: 'Bright indirect light; protect from harsh midday sun.',
    water: 'Water when top 2 inches of soil feel dry.',
    soil: 'Airy, chunky potting mix with bark and perlite.',
    toxicityNote: 'Contains insoluble calcium oxalates; toxic to cats, dogs, and humans if chewed.',
  },
  {
    id: 'ackee',
    commonName: 'Ackee',
    localNames: 'Ackee (Jamaica), Akee Apple',
    scientificName: 'Blighia sapida',
    category: 'caribbean_edible',
    light: 'Full tropical sun; tolerant of coastal warmth.',
    water: 'Moderate water while establishing; drought-tolerant once mature.',
    soil: 'Deep, fertile, well-drained loam or limestone soil.',
    toxicityNote: 'Unripe fruit, seeds, and husks contain hypoglycin A and are severely toxic; consume only naturally opened ripe arils.',
  },
  {
    id: 'leaf-of-life',
    commonName: 'Leaf of Life',
    localNames: 'Leaf of Life, Wonder of the World (Jamaica & Caribbean)',
    scientificName: 'Kalanchoe pinnata',
    category: 'caribbean_ornamental',
    light: 'Bright sun to light shade.',
    water: 'Low to moderate; allow topsoil to dry between waterings.',
    soil: 'Well-drained rocky or sandy soil.',
    toxicityNote: 'Toxic to pets and livestock if ingested in quantity.',
  },
  {
    id: 'breadfruit',
    commonName: 'Breadfruit',
    localNames: 'Breadfruit, Roast Breadfruit Tree (Caribbean)',
    scientificName: 'Artocarpus altilis',
    category: 'caribbean_edible',
    light: 'Full sun in warm humid climates.',
    water: 'Consistent rainfall or deep weekly watering during dry spells.',
    soil: 'Deep, fertile, well-draining soil rich in mulch.',
  },
];

interface CareGuideViewProps {
  onStartIdentify: () => void;
}

export function CareGuideView({ onStartIdentify }: CareGuideViewProps) {
  const [filter, setFilter] = useState<GuideCategory>('all');

  const visiblePlants =
    filter === 'all' || filter === 'health_tips'
      ? GUIDE_ITEMS
      : GUIDE_ITEMS.filter((item) => item.category === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1A211C]">
            Caribbean &amp; Tropical Care Guide
          </h2>
          <p className="mt-1 text-sm text-[#4F5A52]">
            Quick growing notes, Jamaican &amp; Caribbean plant names, and leaf health checklists.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartIdentify}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D6A45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#235436] whitespace-nowrap"
        >
          <span>Scan a plant</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#DDE3D8] bg-[#EFF2EC] p-1">
        {(
          [
            { id: 'all', label: 'All plants' },
            { id: 'caribbean_ornamental', label: 'Garden & Foliage' },
            { id: 'caribbean_edible', label: 'Tropical & Medicinal' },
            { id: 'health_tips', label: 'Health Checklist' },
          ] as Array<{ id: GuideCategory; label: string }>
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[44px] flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-[#1F5E3B] shadow-xs'
                  : 'text-[#4F5A52] hover:text-[#1A211C]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {filter === 'health_tips' ? (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-[#DDE3D8] bg-white p-5">
            <h3 className="font-display text-lg font-semibold text-[#1A211C]">
              Spotting common leaf symptoms
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#253028]">
              <li>• <strong>Yellowing lower leaves (chlorosis):</strong> Often overwatering, compacted roots, or nitrogen shortage.</li>
              <li>• <strong>Brown spots with yellow halos:</strong> Common sign of fungal or bacterial leaf spot; improve airflow and avoid overhead evening watering.</li>
              <li>• <strong>Curled leaves or sticky residue:</strong> Inspect leaf undersides for aphids, whiteflies, or scale insects.</li>
              <li>• <strong>Crisp brown edges:</strong> Low humidity, wind burn, or irregular watering during dry spells.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-[#DDE3D8] bg-white p-5">
            <h3 className="font-display text-lg font-semibold text-[#1A211C]">
              Photo tips for accurate screening
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#253028]">
              <li>• Take 1 close-up of the affected leaf surface in bright, indirect daylight.</li>
              <li>• Add a second photo of the whole plant or flower/fruit for stronger Pl@ntNet matching.</li>
              <li>• Check the leaf underside if pests or powdery mildew are suspected.</li>
              <li>• Never consume or apply home remedies to unknown wild plants without expert verification.</li>
            </ul>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visiblePlants.map((plant) => (
            <article
              key={plant.id}
              className="flex flex-col rounded-2xl border border-[#DDE3D8] bg-white p-5"
            >
              <div>
                <h3 className="font-display text-lg font-bold text-[#1A211C]">
                  {plant.commonName}
                </h3>
                <p className="text-xs italic text-[#4F5A52]">{plant.scientificName}</p>
                <p className="mt-1.5 text-xs font-medium text-[#1F5E3B]">
                  {plant.localNames}
                </p>
              </div>

              <ul className="mt-4 space-y-2 border-t border-[#EAEFE6] pt-3 text-xs text-[#253028]">
                <li className="flex items-start gap-2">
                  <Sun className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1F5E3B]" />
                  <span>{plant.light}</span>
                </li>
                <li className="flex items-start gap-2">
                  <Droplets className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1F5E3B]" />
                  <span>{plant.water}</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sprout className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1F5E3B]" />
                  <span>{plant.soil}</span>
                </li>
              </ul>

              {plant.toxicityNote ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-2.5 text-[11px] text-[#9E2A2B]">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{plant.toxicityNote}</span>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
