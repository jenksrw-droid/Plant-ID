import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Camera,
  ChevronDown,
  Clock,
  Droplets,
  Globe,
  Image as ImageIcon,
  Leaf,
  Loader2,
  RefreshCw,
  Smartphone,
  Sprout,
  Trash2,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountModal } from './components/AccountModal.tsx';
import { CameraModal } from './components/CameraModal.tsx';
import { CareGuideView } from './components/CareGuideView.tsx';
import { HistoryListView, SavedGardenView } from './components/GardenAndHistoryViews.tsx';
import { IdentifyResultsView } from './components/IdentifyResultsView.tsx';
import type {
  HistorySummaryItem,
  IdentificationPayload,
  PlantOrgan,
  SavedPlantItem,
  SupportedLanguage,
  UserProfile,
} from './types.ts';
import {
  fetchHistory,
  fetchIdentificationById,
  fetchSavedPlants,
  identifyPlant,
  initSession,
  loginAccount,
  logoutSession,
  registerAccount,
  removeSavedPlant,
  savePlantToGarden,
  updateProfile,
} from './utils/apiClient.ts';
import {
  formatBytes,
  loadSampleImageAsFile,
  processPlantImageFile,
  type ProcessedImageItem,
} from './utils/imageProcessor.ts';

type ActiveTab = 'identify' | 'garden' | 'history' | 'care';

const MAX_IMAGES = 5;

const ORGAN_OPTIONS: Array<{ value: PlantOrgan; label: string }> = [
  { value: 'auto', label: 'Auto detect' },
  { value: 'leaf', label: 'Leaf' },
  { value: 'flower', label: 'Flower' },
  { value: 'fruit', label: 'Fruit' },
  { value: 'bark', label: 'Bark' },
  { value: 'habit', label: 'Whole plant' },
];

const COUNTRY_LIST = [
  'Jamaica',
  'Trinidad and Tobago',
  'Barbados',
  'Bahamas',
  'Saint Lucia',
  'Grenada',
  'Antigua and Barbuda',
  'Saint Vincent and the Grenadines',
  'Dominica',
  'Saint Kitts and Nevis',
  'Belize',
  'Guyana',
  'Haiti',
  'Dominican Republic',
  'Cuba',
  'Puerto Rico',
  'Cayman Islands',
  'Turks and Caicos Islands',
  'United States',
  'United Kingdom',
  'Canada',
  'France',
  'Spain',
  'Portugal',
  'Brazil',
  'Mexico',
  'Australia',
  'India',
  'Nigeria',
  'South Africa',
  'Japan',
  'Germany',
];

const SAMPLE_SPECIMENS: Array<{
  title: string;
  subtitle: string;
  url: string;
  filename: string;
  organ: PlantOrgan;
}> = [
  {
    title: 'Clear leaf sample',
    subtitle: 'Fenestrated green leaf',
    url: '/src/assets/images/sample_monstera_leaf_1796903408535.jpg',
    filename: 'sample_monstera_leaf.jpg',
    organ: 'leaf',
  },
  {
    title: 'Flower sample',
    subtitle: 'Crimson blossom & foliage',
    url: '/src/assets/images/sample_hibiscus_flower_1796903408487.jpg',
    filename: 'sample_hibiscus_flower.jpg',
    organ: 'flower',
  },
  {
    title: 'Diseased leaf sample',
    subtitle: 'Leaf spots & chlorotic halos',
    url: '/src/assets/images/sample_diseased_leaf_1796903408326.jpg',
    filename: 'sample_diseased_leaf.jpg',
    organ: 'leaf',
  },
];

function JamaicaFlagIcon() {
  return (
    <svg
      viewBox="0 0 24 16"
      className="h-3.5 w-5 shrink-0 rounded-[2px] border border-black/10"
      aria-hidden="true"
    >
      <rect width="24" height="16" fill="#009B3A" />
      <polygon points="0,0 10,8 0,16" fill="#111111" />
      <polygon points="24,0 14,8 24,16" fill="#111111" />
      <path d="M0,0 L24,16 M24,0 L0,16" stroke="#FED100" strokeWidth="2.4" />
    </svg>
  );
}

function CameraLeafIcon() {
  return (
    <svg
      viewBox="0 0 48 44"
      fill="none"
      className="mx-auto h-11 w-12 text-[#2E5E3E]"
      aria-hidden="true"
    >
      <path
        d="M8 13.5C8 11.8431 9.34315 10.5 11 10.5H15.2L17.4 7.5C17.95 6.75 18.82 6.3 19.75 6.3H28.25C29.18 6.3 30.05 6.75 30.6 7.5L32.8 10.5H37C38.6569 10.5 40 11.8431 40 13.5V30.5C40 32.1569 38.6569 33.5 37 33.5H27.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22.5 33.5H11C9.34315 33.5 8 32.1569 8 30.5V13.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="24" cy="21.5" r="5.5" stroke="currentColor" strokeWidth="2.2" />
      <path
        d="M27.5 37.5C27.5 31.5 32.2 26.8 39 26.5C38.8 33.3 34.2 38.2 27.5 37.5Z"
        fill="#4E8B61"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M27.5 37.5L35 30" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('identify');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [images, setImages] = useState<ProcessedImageItem[]>([]);
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [country, setCountry] = useState<string>('Jamaica');
  const [keepExif, setKeepExif] = useState<boolean>(false);

  const [identifying, setIdentifying] = useState(false);
  const [progressStage, setProgressStage] = useState<string>('');
  const [identifyError, setIdentifyError] = useState<string | null>(null);
  const [scanPageOpen, setScanPageOpen] = useState(false);
  const [currentResult, setCurrentResult] = useState<IdentificationPayload | null>(null);

  const [historyItems, setHistoryItems] = useState<HistorySummaryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [savedPlants, setSavedPlants] = useState<SavedPlantItem[]>([]);
  const [gardenLoading, setGardenLoading] = useState(false);
  const [listActionError, setListActionError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const activeScanTokenRef = useRef(0);
  const imagesRef = useRef<ProcessedImageItem[]>([]);
  const returnTabRef = useRef<'identify' | 'garden' | 'history'>('identify');

  imagesRef.current = images;

  const loadUserLists = useCallback(async () => {
    setHistoryLoading(true);
    setGardenLoading(true);
    try {
      const [hist, garden] = await Promise.all([fetchHistory(1, 30), fetchSavedPlants()]);
      setHistoryItems(hist.items);
      setSavedPlants(garden.items);
    } catch {
      // Quiet unless user opens Garden/History directly
    } finally {
      setHistoryLoading(false);
      setGardenLoading(false);
    }
  }, []);

  const bootstrapSession = useCallback(() => {
    setSessionError(null);
    initSession()
      .then((res) => {
        setUser(res.user);
        setLanguage(res.user.preferred_language || 'en');
        setCountry(res.user.country || 'Jamaica');
        loadUserLists();
      })
      .catch(() => {
        setSessionError('Unable to initialize session. Check your connection and retry.');
      });
  }, [loadUserLists]);

  useEffect(() => {
    bootstrapSession();
  }, [bootstrapSession]);

  useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, []);

  async function addFilesToQueue(fileList: FileList | File[], defaultOrgan: PlantOrgan = 'auto') {
    setIdentifyError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_IMAGES - imagesRef.current.length;
    if (remainingSlots <= 0) {
      setIdentifyError(`You can attach up to ${MAX_IMAGES} images per identification request.`);
      return;
    }

    const slice = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setIdentifyError(`Added ${remainingSlots} image(s); maximum ${MAX_IMAGES} images per request.`);
    }

    const processed: ProcessedImageItem[] = [];
    for (const rawFile of slice) {
      try {
        const item = await processPlantImageFile(rawFile, {
          stripExif: !keepExif,
          organ: defaultOrgan,
        });
        processed.push(item);
      } catch (err) {
        setIdentifyError(err instanceof Error ? err.message : 'Unable to process selected image.');
      }
    }

    if (processed.length > 0) {
      setImages((prev) => {
        const combined = [...prev, ...processed];
        const kept = combined.slice(0, MAX_IMAGES);
        const dropped = combined.slice(MAX_IMAGES);
        dropped.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return kept;
      });
    }
  }

  async function handleSelectSample(sample: (typeof SAMPLE_SPECIMENS)[number]) {
    setIdentifyError(null);
    if (imagesRef.current.length >= MAX_IMAGES) {
      setIdentifyError(`Maximum ${MAX_IMAGES} images already queued. Remove one to add a sample.`);
      return;
    }
    try {
      const item = await loadSampleImageAsFile(sample.url, sample.filename, sample.organ);
      setImages((prev) => {
        if (prev.length >= MAX_IMAGES) {
          URL.revokeObjectURL(item.previewUrl);
          return prev;
        }
        return [...prev, item];
      });
    } catch (err) {
      setIdentifyError(err instanceof Error ? err.message : 'Unable to load sample.');
    }
  }

  function handleRemoveImage(id: string) {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  }

  function handleOrganChange(id: string, organ: PlantOrgan) {
    setImages((prev) => prev.map((img) => (img.id === id ? { ...img, organ } : img)));
  }

  async function handleIdentifySubmit() {
    if (images.length === 0) {
      setIdentifyError('Please capture or upload a photo of your plant first.');
      return;
    }

    returnTabRef.current = 'identify';
    const requestToken = ++activeScanTokenRef.current;
    setScanPageOpen(true);
    setCurrentResult(null);
    setIdentifying(true);
    setIdentifyError(null);
    setProgressStage('Uploading & validating images...');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const stageTimer1 = setTimeout(() => {
      if (activeScanTokenRef.current === requestToken) {
        setProgressStage('Matching species & Jamaican / Caribbean local names...');
      }
    }, 900);
    const stageTimer2 = setTimeout(() => {
      if (activeScanTokenRef.current === requestToken) {
        setProgressStage('Checking care guidance & visible plant health...');
      }
    }, 2400);

    try {
      const result = await identifyPlant({
        images: images.map((img) => ({ file: img.file, organ: img.organ })),
        language,
        country,
      });
      if (activeScanTokenRef.current !== requestToken) return;
      setCurrentResult(result);
      loadUserLists();
    } catch (err) {
      if (activeScanTokenRef.current !== requestToken) return;
      setIdentifyError(
        err instanceof Error ? err.message : 'Identification failed. Please try again.'
      );
    } finally {
      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
      if (activeScanTokenRef.current === requestToken) {
        setIdentifying(false);
        setProgressStage('');
      }
    }
  }

  function handleBackHome(forceIdentify = false) {
    activeScanTokenRef.current++;
    setScanPageOpen(false);
    setIdentifying(false);
    setProgressStage('');
    setIdentifyError(null);
    setListActionError(null);
    setCurrentResult(null);
    const nextTab = forceIdentify ? 'identify' : returnTabRef.current;
    returnTabRef.current = 'identify';
    setActiveTab(nextTab);
  }

  function handleRetake() {
    activeScanTokenRef.current++;
    returnTabRef.current = 'identify';
    setScanPageOpen(false);
    setIdentifying(false);
    setProgressStage('');
    setCurrentResult(null);
    images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setImages([]);
    setIdentifyError(null);
    setListActionError(null);
    setActiveTab('identify');
  }

  async function handleOpenSavedIdentification(
    id: string,
    sourceTab: 'garden' | 'history' = 'identify' as 'garden'
  ) {
    setIdentifyError(null);
    setListActionError(null);
    try {
      const payload = await fetchIdentificationById(id);
      returnTabRef.current = sourceTab;
      setCurrentResult(payload);
      setScanPageOpen(true);
      setActiveTab('identify');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setListActionError(err instanceof Error ? err.message : 'Unable to load identification.');
    }
  }

  async function handleSavePlant(input: {
    identification_id: string;
    nickname: string;
    location: string;
    notes: string;
  }) {
    const saved = await savePlantToGarden(input);
    setCurrentResult((prev) => (prev ? { ...prev, saved_plant_id: saved.id } : prev));
    await loadUserLists();
  }

  async function handleDeleteSavedPlant(savedId: string) {
    await removeSavedPlant(savedId);
    setSavedPlants((prev) => prev.filter((p) => p.id !== savedId));
    setCurrentResult((prev) =>
      prev && prev.saved_plant_id === savedId ? { ...prev, saved_plant_id: null } : prev
    );
    await loadUserLists();
  }

  return (
    <div className="min-h-screen bg-[#F7F8F5] pb-24 text-[#1A211C] md:pb-12">
      {/* Top Bar Contract: Zone 1 Wordmark — Zone 2 4 concise links — Zone 3 1 primary action */}
      <header className="relative z-30 border-b border-[#E5EAE0] bg-white/95 backdrop-blur-md md:sticky md:top-0">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => handleBackHome(true)}
            className="flex items-center gap-1.5 font-display text-2xl font-bold tracking-tight text-[#1A2E22] whitespace-nowrap shrink-0"
          >
            <span>PlantID</span>
            <Leaf className="h-5 w-5 fill-[#3E7A50] text-[#1F5E3B]" aria-hidden="true" />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4F5A52]">
            <button
              type="button"
              onClick={() => handleBackHome(true)}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'identify'
                  ? 'border-[#2D6A45] font-semibold text-[#1A2E22]'
                  : 'border-transparent hover:text-[#1A2E22]'
              }`}
            >
              Identify
            </button>
            <button
              type="button"
              onClick={() => {
                setListActionError(null);
                setActiveTab('garden');
                loadUserLists();
              }}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'garden'
                  ? 'border-[#2D6A45] font-semibold text-[#1A2E22]'
                  : 'border-transparent hover:text-[#1A2E22]'
              }`}
            >
              Garden
            </button>
            <button
              type="button"
              onClick={() => {
                setListActionError(null);
                setActiveTab('history');
                loadUserLists();
              }}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'border-[#2D6A45] font-semibold text-[#1A2E22]'
                  : 'border-transparent hover:text-[#1A2E22]'
              }`}
            >
              History
            </button>
            <button
              type="button"
              onClick={() => {
                setListActionError(null);
                setActiveTab('care');
              }}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'care'
                  ? 'border-[#2D6A45] font-semibold text-[#1A2E22]'
                  : 'border-transparent hover:text-[#1A2E22]'
              }`}
            >
              Care Guide
            </button>
          </nav>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                bootstrapSession();
              } else {
                setAccountOpen(true);
              }
            }}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#CBD4C6] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A2E22] transition-colors hover:bg-[#EFF2EC] whitespace-nowrap shrink-0"
          >
            <User className="h-4 w-4 text-[#2D6A45]" />
            <span className="max-w-[130px] truncate">
              {user && !user.is_anonymous ? user.name : 'Account'}
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3.5 pt-4 sm:px-6 md:pt-6">
        {sessionError ? (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] px-3.5 py-2.5 text-xs text-[#9E2A2B]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{sessionError}</span>
            </div>
            <button
              type="button"
              onClick={bootstrapSession}
              className="min-h-[36px] rounded-lg border border-[#9E2A2B]/30 bg-white px-3 py-1 font-semibold text-[#9E2A2B] hover:bg-[#FCEAEA] whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        ) : null}

        {activeTab === 'identify' ? (
          scanPageOpen ? (
            currentResult ? (
              <IdentifyResultsView
                result={currentResult}
                onBack={() => handleBackHome(false)}
                onRetake={handleRetake}
                onSavePlant={handleSavePlant}
              />
            ) : (
              <div className="mx-auto max-w-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleBackHome(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DDE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A211C] hover:bg-[#EFF2EC]"
                  >
                    <ArrowLeft className="h-4 w-4 text-[#2D6A45]" />
                    <span>Back</span>
                  </button>
                  <span className="text-xs text-[#4F5A52]">
                    {country} · {language.toUpperCase()}
                  </span>
                </div>

                <section className="rounded-3xl border border-[#E2E8DD] bg-white p-4 shadow-[0_8px_28px_rgba(24,42,29,0.06)]">
                  <div className="flex items-center gap-3.5">
                    {images[0]?.previewUrl ? (
                      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[#DDE3D8]">
                        <img
                          src={images[0].previewUrl}
                          alt="Submitted plant photo"
                          className="h-full w-full object-cover"
                        />
                        {images.length > 1 ? (
                          <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            +{images.length - 1}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#4F5A52]">
                        {images.length} photo{images.length === 1 ? '' : 's'} · {country}
                      </p>
                      <h2 className="mt-0.5 font-display text-lg font-bold text-[#1A2E22]">
                        {identifying ? 'Identifying plant...' : 'Identification failed'}
                      </h2>
                    </div>
                  </div>

                  {identifying ? (
                    <div
                      aria-live="polite"
                      className="mt-4 flex items-center gap-3 rounded-xl border border-[#BDD8C6] bg-[#EBF5EE] p-3.5 text-xs font-medium text-[#1F5E3B]"
                    >
                      <Loader2 className="h-5 w-5 animate-spin shrink-0" />
                      <span>{progressStage || 'Analyzing plant photo...'}</span>
                    </div>
                  ) : identifyError ? (
                    <div className="mt-4 space-y-3">
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3.5 text-xs text-[#9E2A2B]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span className="leading-relaxed">{identifyError}</span>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleIdentifySubmit}
                          disabled={images.length === 0}
                          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#2D6A45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#235436] disabled:opacity-45"
                        >
                          <RefreshCw className="h-4 w-4" />
                          <span>Try Again</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBackHome(true)}
                          className="min-h-[44px] rounded-xl border border-[#C9D2C4] bg-white px-4 py-2 text-xs font-semibold text-[#1A2E22] hover:bg-[#EFF2EC]"
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            )
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              {/* Main Column: Botanical Hero Card + Selectors */}
              <div className="space-y-3.5 lg:col-span-7">
                <section className="overflow-hidden rounded-3xl border border-[#E2E8DD] bg-white shadow-[0_8px_28px_rgba(24,42,29,0.06)]">
                  {/* Top Botanical Foliage Header Strip */}
                  <div className="relative overflow-hidden bg-gradient-to-br from-[#F3F6EE] via-[#E9F0E3] to-[#DCE7D7] px-5 pb-5 pt-5 sm:px-6 sm:pb-6 sm:pt-6">
                    {!heroImgFailed ? (
                      <img
                        src="/src/assets/images/hero_tropical_foliage_1797006218246.jpg"
                        alt="Tropical monstera and palm leaves"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right"
                      />
                    ) : null}
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#F4F6EE]/95 via-[#EDF2E6]/75 to-transparent sm:via-[#EDF2E6]/50"
                      aria-hidden="true"
                    />

                    <div className="relative z-10 max-w-[68%] sm:max-w-[66%]">
                      <h1 className="font-display text-[26px] font-bold leading-[1.12] tracking-tight text-[#182B20] sm:text-3xl text-balance">
                        Identify a plant &amp; check leaf health
                      </h1>
                      <p className="mt-2 text-xs leading-relaxed text-[#344339] sm:text-sm">
                        Add a photo for botanical ID, Jamaican &amp; Caribbean names, care guidance, and visible disease screening.
                      </p>
                    </div>
                  </div>

                  {/* Interactive Dropzone & Controls */}
                  <div className="space-y-3 p-4 sm:p-5">
                    {/* Hidden file inputs */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) addFilesToQueue(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <input
                      ref={nativeCameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) addFilesToQueue(e.target.files);
                        e.target.value = '';
                      }}
                    />

                    {images.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#C7D2C3] bg-[#F7F9F5] px-4 py-6 text-center transition-colors hover:border-[#2D6A45]/55 hover:bg-[#F1F5EE]"
                      >
                        <CameraLeafIcon />
                        <span className="mt-2.5 text-sm font-semibold text-[#1A2E22]">
                          Tap to snap or upload a photo
                        </span>
                        <span className="mt-1 max-w-[260px] text-xs leading-relaxed text-[#4F5A52]">
                          Add a photo (JPEG, PNG, WEBP, HEIC up to 10 MB)
                        </span>
                      </button>
                    ) : (
                      <div className="space-y-2 rounded-2xl border-2 border-dashed border-[#B7C8B3] bg-[#F7F9F5] p-2.5">
                        {images.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-2.5 rounded-xl border border-[#DDE3D8] bg-white p-2"
                          >
                            <img
                              src={item.previewUrl}
                              alt={item.label}
                              className="h-12 w-12 shrink-0 rounded-lg border border-[#DDE3D8] object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[#1A2E22]">
                                {item.label}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#4F5A52] tabular-nums">
                                {formatBytes(item.processedBytes)} ·{' '}
                                {item.exifStripped ? 'EXIF removed' : 'EXIF kept'}
                              </p>
                            </div>
                            <select
                              aria-label={`Plant organ for ${item.label}`}
                              value={item.organ}
                              onChange={(e) => handleOrganChange(item.id, e.target.value as PlantOrgan)}
                              className="min-h-[40px] rounded-lg border border-[#C9D2C4] bg-[#F7F8F5] px-2 py-1 text-xs font-medium text-[#1A2E22]"
                            >
                              {ORGAN_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(item.id)}
                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#4F5A52] hover:bg-[#FCEAEA] hover:text-[#9E2A2B]"
                              aria-label={`Remove ${item.label}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Row 1: Live Camera | Device Camera */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setCameraOpen(true)}
                        disabled={identifying || images.length >= MAX_IMAGES}
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#C4D6C3] bg-[#E7F0E6] px-3 text-xs font-semibold text-[#1D3B28] transition-colors hover:bg-[#DCEADB] disabled:opacity-45 whitespace-nowrap sm:text-sm"
                      >
                        <Camera className="h-4 w-4 shrink-0 text-[#2D6A45]" />
                        <span>Live Camera</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => nativeCameraInputRef.current?.click()}
                        disabled={identifying || images.length >= MAX_IMAGES}
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#CED7CA] bg-white px-3 text-xs font-semibold text-[#1D3B28] transition-colors hover:bg-[#F4F7F2] disabled:opacity-45 whitespace-nowrap sm:text-sm"
                      >
                        <Smartphone className="h-4 w-4 shrink-0 text-[#2D6A45]" />
                        <span>Device Camera</span>
                      </button>
                    </div>

                    {/* Row 2: Upload Photos (x/5) */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={identifying || images.length >= MAX_IMAGES}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#CED7CA] bg-white px-4 text-xs font-semibold text-[#1D3B28] transition-colors hover:bg-[#F4F7F2] disabled:opacity-45 whitespace-nowrap sm:text-sm"
                    >
                      <ImageIcon className="h-4 w-4 shrink-0 text-[#2D6A45]" />
                      <span>Upload Photos ({images.length}/{MAX_IMAGES})</span>
                    </button>

                    {/* Row 3: Identify Plant CTA */}
                    <button
                      type="button"
                      onClick={handleIdentifySubmit}
                      disabled={images.length === 0 || identifying}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2D6A45] px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#235436] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                    >
                      <Leaf className="h-4 w-4 shrink-0" />
                      <span>Identify Plant</span>
                    </button>

                    {identifyError ? (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-[#E7C6C6] bg-[#FCEAEA] p-3 text-xs text-[#9E2A2B]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{identifyError}</span>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* Language & Country / Region Selectors Below Card */}
                <div className="grid grid-cols-2 gap-3 px-0.5">
                  <div>
                    <label
                      htmlFor="id-lang"
                      className="block text-xs font-medium text-[#3B4A3F]"
                    >
                      Language:
                    </label>
                    <div className="relative mt-1">
                      <Globe
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2D6A45]"
                        aria-hidden="true"
                      />
                      <select
                        id="id-lang"
                        value={language}
                        onChange={(e) => {
                          const nextLang = e.target.value as SupportedLanguage;
                          setLanguage(nextLang);
                          if (user) {
                            updateProfile({ preferred_language: nextLang })
                              .then((res) => setUser(res.user))
                              .catch(() => {});
                          }
                        }}
                        className="min-h-[44px] w-full appearance-none rounded-xl border border-[#D4DDD0] bg-white pl-9 pr-8 text-xs font-medium text-[#1A2E22] focus:border-[#2D6A45] focus:outline-none sm:text-sm"
                      >
                        <option value="en">English (en)</option>
                        <option value="fr">Français (fr)</option>
                        <option value="es">Español (es)</option>
                        <option value="pt">Português (pt)</option>
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4F5A52]"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="id-country"
                      className="block text-xs font-medium text-[#3B4A3F]"
                    >
                      Country / Region:
                    </label>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                        {country === 'Jamaica' ? (
                          <JamaicaFlagIcon />
                        ) : (
                          <Globe className="h-4 w-4 text-[#2D6A45]" aria-hidden="true" />
                        )}
                      </span>
                      <select
                        id="id-country"
                        value={country}
                        onChange={(e) => {
                          const nextCountry = e.target.value;
                          setCountry(nextCountry);
                          if (user) {
                            updateProfile({ country: nextCountry })
                              .then((res) => setUser(res.user))
                              .catch(() => {});
                          }
                        }}
                        className="min-h-[44px] w-full appearance-none rounded-xl border border-[#D4DDD0] bg-white pl-9 pr-8 text-xs font-medium text-[#1A2E22] focus:border-[#2D6A45] focus:outline-none sm:text-sm"
                      >
                        {COUNTRY_LIST.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4F5A52]"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                </div>

                {/* Unboxed Feature Line & EXIF Opt-In */}
                <div className="space-y-2 pt-0.5 text-center">
                  <p className="text-xs font-medium text-[#3B4A3F]">
                    Botanical ID <span aria-hidden="true">·</span> Jamaican &amp; Caribbean names{' '}
                    <span aria-hidden="true">·</span> Health Screening
                  </p>

                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[11px] text-[#4F5A52]">
                    <input
                      type="checkbox"
                      checked={keepExif}
                      onChange={(e) => setKeepExif(e.target.checked)}
                      className="h-4 w-4 rounded border-[#C9D2C4] accent-[#2D6A45]"
                    />
                    <span>Keep EXIF location metadata (unchecked strips GPS metadata)</span>
                  </label>
                </div>
              </div>

              {/* Right Column on Desktop (stacks neatly below on phone): Tips & Quick Sample Specimens */}
              <aside className="space-y-5 lg:col-span-5">
                <div className="rounded-2xl border border-[#E2E8DD] bg-white p-5">
                  <h2 className="font-display text-lg font-semibold text-[#1A2E22]">
                    Tips for a better photo
                  </h2>
                  <ul className="mt-3 space-y-2 text-sm text-[#4F5A52]">
                    <li>• Keep the leaf, flower, or fruit in sharp focus</li>
                    <li>• Frame one plant specimen at a time</li>
                    <li>• Include both a leaf and a flower or fruit when available</li>
                    <li>• Avoid harsh shadows or heavy backlighting</li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-[#E2E8DD] bg-white p-5">
                  <h2 className="font-display text-lg font-semibold text-[#1A2E22]">
                    Test with sample specimens
                  </h2>
                  <p className="mt-1 text-xs text-[#4F5A52]">
                    Tap any sample below to queue a real plant image and inspect species, Jamaican &amp; Caribbean names, and leaf health.
                  </p>

                  <div className="mt-4 space-y-2.5">
                    {SAMPLE_SPECIMENS.map((sample) => (
                      <button
                        key={sample.filename}
                        type="button"
                        onClick={() => handleSelectSample(sample)}
                        className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-[#DDE3D8] bg-[#F7F8F5] p-2.5 text-left transition-colors hover:bg-[#EFF2EC]"
                      >
                        <img
                          src={sample.url}
                          alt={sample.title}
                          referrerPolicy="no-referrer"
                          className="h-12 w-16 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[#1A2E22]">{sample.title}</p>
                          <p className="text-xs text-[#4F5A52]">
                            {sample.subtitle} · Organ: {sample.organ}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          )
        ) : null}

        {activeTab === 'garden' ? (
          <SavedGardenView
            items={savedPlants}
            loading={gardenLoading}
            error={listActionError}
            onOpenIdentification={(id) => handleOpenSavedIdentification(id, 'garden')}
            onDeletePlant={handleDeleteSavedPlant}
            onStartIdentify={() => handleBackHome(true)}
          />
        ) : null}

        {activeTab === 'history' ? (
          <HistoryListView
            items={historyItems}
            loading={historyLoading}
            error={listActionError}
            onOpenIdentification={(id) => handleOpenSavedIdentification(id, 'history')}
            onStartIdentify={() => handleBackHome(true)}
          />
        ) : null}

        {activeTab === 'care' ? <CareGuideView onStartIdentify={() => handleBackHome(true)} /> : null}
      </main>

      {/* Mobile Bottom Tab Bar (4 destinations matching design) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-4 items-center border-t border-[#E2E8DD] bg-white/95 pb-safe backdrop-blur-md md:hidden"
      >
        <button
          type="button"
          onClick={() => handleBackHome(true)}
          className={`relative flex h-full min-h-[44px] flex-col items-center justify-center ${
            activeTab === 'identify' ? 'text-[#2D6A45]' : 'text-[#4F5A52]'
          }`}
        >
          {activeTab === 'identify' ? (
            <span className="absolute top-0 h-[3px] w-12 rounded-b-full bg-[#2D6A45]" />
          ) : null}
          <Camera className="h-5 w-5" />
          <span className="mt-1 text-[11px] font-medium tracking-tight">Identify</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setListActionError(null);
            setActiveTab('garden');
            loadUserLists();
          }}
          className={`relative flex h-full min-h-[44px] flex-col items-center justify-center ${
            activeTab === 'garden' ? 'text-[#2D6A45]' : 'text-[#4F5A52]'
          }`}
        >
          {activeTab === 'garden' ? (
            <span className="absolute top-0 h-[3px] w-12 rounded-b-full bg-[#2D6A45]" />
          ) : null}
          <Sprout className="h-5 w-5" />
          <span className="mt-1 text-[11px] font-medium tracking-tight">Garden</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setListActionError(null);
            setActiveTab('history');
            loadUserLists();
          }}
          className={`relative flex h-full min-h-[44px] flex-col items-center justify-center ${
            activeTab === 'history' ? 'text-[#2D6A45]' : 'text-[#4F5A52]'
          }`}
        >
          {activeTab === 'history' ? (
            <span className="absolute top-0 h-[3px] w-12 rounded-b-full bg-[#2D6A45]" />
          ) : null}
          <Clock className="h-5 w-5" />
          <span className="mt-1 text-[11px] font-medium tracking-tight">History</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setListActionError(null);
            setActiveTab('care');
          }}
          className={`relative flex h-full min-h-[44px] flex-col items-center justify-center ${
            activeTab === 'care' ? 'text-[#2D6A45]' : 'text-[#4F5A52]'
          }`}
        >
          {activeTab === 'care' ? (
            <span className="absolute top-0 h-[3px] w-12 rounded-b-full bg-[#2D6A45]" />
          ) : null}
          <Droplets className="h-5 w-5" />
          <span className="mt-1 text-[11px] font-medium tracking-tight">Care Guide</span>
        </button>
      </nav>

      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => addFilesToQueue([file], 'auto')}
      />

      {user ? (
        <AccountModal
          open={accountOpen}
          user={user}
          onClose={() => setAccountOpen(false)}
          onUpdateProfile={async (updates) => {
            const res = await updateProfile(updates);
            setUser(res.user);
            setCountry(res.user.country);
            setLanguage(res.user.preferred_language);
          }}
          onRegisterAccount={async (params) => {
            const res = await registerAccount(params);
            setUser(res.user);
            await loadUserLists();
          }}
          onLoginAccount={async (params) => {
            const res = await loginAccount(params);
            setUser(res.user);
            setCountry(res.user.country);
            setLanguage(res.user.preferred_language);
            setCurrentResult(null);
            setScanPageOpen(false);
            setSavedPlants([]);
            setHistoryItems([]);
            await loadUserLists();
          }}
          onLogout={async () => {
            const res = await logoutSession();
            setUser(res.user);
            setCountry(res.user.country);
            setLanguage(res.user.preferred_language);
            setCurrentResult(null);
            setScanPageOpen(false);
            images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
            setImages([]);
            setSavedPlants([]);
            setHistoryItems([]);
            await loadUserLists();
          }}
        />
      ) : null}
    </div>
  );
}
