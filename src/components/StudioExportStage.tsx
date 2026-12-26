import {useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {
  Music,
  Upload,
  Trash2,
  Download,
  Film,
  Loader2,
  AlertTriangle,
  ArrowLeft,
  Square,
  RefreshCw,
  Volume2,
  VolumeX,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import type {
  AiProviderSettings,
  Character,
  ExportResolution,
  ExportSettings,
  PreviewQuality,
  ProjectStoryboard,
  SubtitleHighlightColor,
  SubtitlePosition,
} from '../types/studio';
import {unloadOllamaModel} from '../services/aiProvider';
import {getAudioContext} from '../utils/audioHelper';
import {
  buildComputedTimeline,
  formatTimecode,
  type CachedAudioEntry,
} from '../utils/timelineBuilder';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  renderFrameAtTime,
} from '../utils/videoCanvasRenderer';
import {loadSvgAsImage} from '../utils/svgHelper';
import {preloadWayangRig} from '../utils/wayangSvgRig';
import {
  getSceneSitcomSvgText,
  preloadSitcomLayers,
  type SitcomBakedLayers,
} from '../utils/sitcomSvgHelper';
import {
  EXPORT_FPS,
  EXPORT_RESOLUTION_PRESETS,
  exportVideoFromTimeline,
  formatFileSize,
  pickBestExportCodec,
  type ExportProgress,
  type ExportResult,
} from '../utils/videoExporter';

interface StudioExportStageProps {
  characters: Character[];
  storyboard: ProjectStoryboard | null;
  audioCacheRef: React.MutableRefObject<Map<string, CachedAudioEntry>>;
  audioCacheVersion: number;
  settings: ExportSettings;
  aiSettings: AiProviderSettings;
  onChangeSettings: (patch: Partial<ExportSettings>) => void;
  onChangeAiSettings: (patch: Partial<AiProviderSettings>) => void;
  onGoToTimeline: () => void;
  onGoToStory: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const ACCEPTED_AUDIO_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
];

const SUBTITLE_POSITIONS: Array<{value: SubtitlePosition; label: string}> = [
  {value: 'bottom', label: 'Bawah'},
  {value: 'center', label: 'Tengah'},
  {value: 'top', label: 'Atas'},
];

const HIGHLIGHT_OPTIONS: Array<{
  value: SubtitleHighlightColor;
  label: string;
  dotClass: string;
}> = [
  {value: 'gold', label: 'Kuning Emas', dotClass: 'bg-yellow-400'},
  {value: 'cyan', label: 'Cyan Neon', dotClass: 'bg-cyan-400'},
  {value: 'lime', label: 'Hijau Lime', dotClass: 'bg-lime-400'},
  {value: 'white', label: 'Putih Polos', dotClass: 'bg-zinc-100'},
];

const RESOLUTION_OPTIONS: ExportResolution[] = ['720p', '1080p'];

const PREVIEW_QUALITY_OPTIONS: Array<{value: PreviewQuality; label: string}> = [
  {value: 'low', label: 'Ringan'},
  {value: 'balanced', label: 'Seimbang'},
  {value: 'high', label: 'Tinggi'},
];

export function StudioExportStage({
  characters,
  storyboard,
  audioCacheRef,
  audioCacheVersion,
  settings,
  aiSettings,
  onChangeSettings,
  onChangeAiSettings,
  onGoToTimeline,
  onGoToStory,
  onNotify,
}: StudioExportStageProps) {
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const sitcomLayersRef = useRef<Map<string, SitcomBakedLayers>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);

  const [imageVersion, setImageVersion] = useState(0);
  const [previewTime, setPreviewTime] = useState(0.5);

  // Optional uploaded BGM state
  const [bgmBuffer, setBgmBuffer] = useState<AudioBuffer | null>(null);
  const [bgmFileName, setBgmFileName] = useState<string | null>(null);
  const [isLoadingBgm, setIsLoadingBgm] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [isUnloadingOllama, setIsUnloadingOllama] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);

  const detectedCodec = useMemo(() => pickBestExportCodec(), []);
  const activeResPreset =
    EXPORT_RESOLUTION_PRESETS[settings.exportResolution] ||
    EXPORT_RESOLUTION_PRESETS['720p'];
  const isLowMemoryDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const mem = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
    const narrow = typeof window !== 'undefined' && window.innerWidth < 768;
    return (typeof mem === 'number' && mem <= 4) || narrow;
  }, []);

  const timeline = useMemo(() => {
    void audioCacheVersion;
    return buildComputedTimeline(storyboard, characters, audioCacheRef.current);
  }, [storyboard, characters, audioCacheRef, audioCacheVersion]);

  // Clean up object URL & abort on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (exportResult?.url) {
        URL.revokeObjectURL(exportResult.url);
      }
    };
  }, [exportResult?.url]);

  // Preload images + Kurzgesagt/Wayang puppet rigs + Sitcom layers for live settings preview canvas
  useEffect(() => {
    if (!storyboard) return;
    const urls = new Set<string>();
    const sitcomTasks: Array<{
      sceneId: string;
      svgText: string;
      mood: NonNullable<(typeof storyboard.scenes)[number]['sitcomMood']>;
      showProps: boolean;
    }> = [];
    const activeSitcomSceneIds = new Set<string>();

    storyboard.scenes.forEach((s) => {
      if (s.backgroundUrl) urls.add(s.backgroundUrl);
      const sitcomSvg = getSceneSitcomSvgText(s);
      if (sitcomSvg) {
        activeSitcomSceneIds.add(s.id);
        const mood = s.sitcomMood || 'pagi';
        const showProps = s.sitcomShowProps !== false;
        const current = sitcomLayersRef.current.get(s.id);
        if (
          !current ||
          !current.ready ||
          current.mood !== mood ||
          current.showProps !== showProps
        ) {
          sitcomTasks.push({sceneId: s.id, svgText: sitcomSvg, mood, showProps});
        }
      }
    });

    for (const id of Array.from(sitcomLayersRef.current.keys())) {
      if (!activeSitcomSceneIds.has(id)) {
        sitcomLayersRef.current.delete(id);
      }
    }

    characters.forEach((c) => {
      if (c.avatarDataUrl) urls.add(c.avatarDataUrl);
    });

    let cancelled = false;
    const toLoad = Array.from(urls).filter((u) => !imageMapRef.current.has(u));
    const wayangChars = characters.filter(
      (c) => c.animationMode === 'wayang-svg' && c.wayangSvgText,
    );
    if (toLoad.length === 0 && wayangChars.length === 0 && sitcomTasks.length === 0) {
      return;
    }

    const imagePromises = toLoad.map(async (url) => {
      const img = await loadSvgAsImage(url);
      if (!cancelled) imageMapRef.current.set(url, img);
    });
    const wayangPromises = wayangChars.map((char) =>
      char.wayangSvgText ? preloadWayangRig(char.wayangSvgText) : Promise.resolve(null),
    );
    const sitcomPromises = sitcomTasks.map(async (task) => {
      const baked = await preloadSitcomLayers(
        task.svgText,
        task.mood,
        task.showProps,
        CANVAS_HEIGHT,
      );
      if (!cancelled && baked) {
        sitcomLayersRef.current.set(task.sceneId, baked);
      }
    });

    Promise.allSettled([...imagePromises, ...wayangPromises, ...sitcomPromises]).then(
      () => {
        if (!cancelled) setImageVersion((v) => v + 1);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [storyboard, characters]);

  // Redraw visual customization preview frame immediately when settings change
  useEffect(() => {
    if (!storyboard || isExporting || exportResult) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const safeTime = Math.max(0, Math.min(previewTime, Math.max(0, timeline.totalDuration - 0.1)));
    renderFrameAtTime(ctx, safeTime, {
      timeline,
      storyboard,
      characters,
      imageMap: imageMapRef.current,
      sitcomLayersMap: sitcomLayersRef.current,
      enableParticles: settings.enableParticles,
      previewQuality: settings.previewQuality ?? 'balanced',
      hideSubtitles: Boolean(settings.hideSubtitlesOnExport),
      subtitlePosition: settings.subtitlePosition,
      subtitleHighlight: settings.subtitleHighlight,
      outputWidth: CANVAS_WIDTH,
      outputHeight: CANVAS_HEIGHT,
    });
  }, [storyboard, characters, timeline, settings, previewTime, imageVersion, isExporting, exportResult]);

  const handleUploadBgm = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const extOk = /\.(mp3|wav|ogg)$/i.test(file.name);
    if (!ACCEPTED_AUDIO_TYPES.includes(file.type) && !extOk) {
      onNotify('error', 'Format musik tidak didukung', 'Gunakan file audio MP3, WAV, atau OGG.');
      return;
    }

    setIsLoadingBgm(true);
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = getAudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      setBgmBuffer(decoded);
      setBgmFileName(file.name);
      onNotify(
        'success',
        'BGM berhasil dimuat',
        `${file.name} (${decoded.duration.toFixed(1)} dtk) akan diputar loop otomatis.`,
      );
    } catch {
      onNotify(
        'error',
        'Gagal membaca file BGM',
        'Pastikan file audio tidak rusak dan berformat MP3, WAV, atau OGG.',
      );
    } finally {
      setIsLoadingBgm(false);
    }
  };

  const handleManualUnloadOllama = async () => {
    setIsUnloadingOllama(true);
    const res = await unloadOllamaModel(aiSettings);
    setIsUnloadingOllama(false);
    onNotify(
      res.ok ? 'success' : 'error',
      res.ok ? 'RAM Ollama dilepaskan' : 'Gagal melepas RAM Ollama',
      res.message,
    );
  };

  const handleStartExport = async () => {
    if (!storyboard || isExporting) return;

    // Revoke previous export result URL cleanly
    if (exportResult?.url) {
      URL.revokeObjectURL(exportResult.url);
    }
    setExportResult(null);
    setIsExporting(true);

    // Free ~4–5 GB RAM before MediaRecorder starts when using local Ollama
    if (aiSettings.provider === 'ollama' && aiSettings.autoUnloadOllamaOnExport) {
      const unloadRes = await unloadOllamaModel(aiSettings);
      if (unloadRes.ok) {
        onNotify('info', 'RAM Ollama dikosongkan', unloadRes.message);
      }
    }

    setProgress({
      elapsedSec: 0,
      totalSec: timeline.totalDuration,
      percent: 0,
      remainingSec: timeline.totalDuration,
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await exportVideoFromTimeline({
        storyboard,
        characters,
        timeline,
        settings,
        bgmBuffer,
        mirrorCanvas: mirrorCanvasRef.current,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });

      setExportResult(result);
      onNotify(
        'success',
        'Render video selesai!',
        `${result.fileName} (${formatFileSize(result.sizeBytes)}) siap diputar dan diunduh.`,
      );
    } catch (error) {
      if ((error as {name?: string})?.name === 'AbortError') {
        onNotify('info', 'Render dibatalkan', 'Proses ekspor video dihentikan.');
      } else {
        onNotify(
          'error',
          'Ekspor video gagal',
          error instanceof Error ? error.message : 'Terjadi kesalahan saat merender video.',
        );
      }
    } finally {
      setIsExporting(false);
      setProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortControllerRef.current?.abort();
  };

  const handleDownloadResult = () => {
    if (!exportResult) return;
    const a = document.createElement('a');
    a.href = exportResult.url;
    a.download = exportResult.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!storyboard || storyboard.scenes.length === 0) {
    return (
      <section className="mx-auto max-w-3xl py-10">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-[#14171C] px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08]">
            <Film className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-zinc-100">
            Belum Ada Proyek untuk Diekspor
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
            Buat naskah di tahap Cerita dan siapkan suaranya di Timeline sebelum melakukan
            render video.
          </p>
          <button
            type="button"
            onClick={onGoToStory}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[#6366F1] px-5 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Cerita</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      {/* Page Header */}
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Export Video
        </h1>
        <p className="text-sm text-zinc-400">
          Atur resolusi, subtitle, dan musik latar sebelum merender video 9:16 langsung di
          browser Anda.
        </p>
      </div>

      {/* Focused 2-Column Layout */}
      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        {/* LEFT COLUMN: Export Settings */}
        <aside className="rounded-2xl border border-white/[0.08] bg-[#14171C] p-6 space-y-5">
          {/* Resolution Segmented Selector */}
          <div className="space-y-2">
            <div className="text-[13px] font-medium text-zinc-200">
              Resolusi Video
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#0E1115] p-1 ring-1 ring-white/[0.06]">
              {RESOLUTION_OPTIONS.map((resKey) => {
                const active = (settings.exportResolution || '720p') === resKey;
                const label = resKey === '720p' ? '720p Anti-Lag' : '1080p HD';
                return (
                  <button
                    key={resKey}
                    type="button"
                    disabled={isExporting}
                    aria-pressed={active}
                    onClick={() => onChangeSettings({exportResolution: resKey})}
                    className={`h-9 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#6366F1] text-white'
                        : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-zinc-500">
              720p ({EXPORT_RESOLUTION_PRESETS['720p'].bitrateLabel}) direkomendasikan agar
              video 30–60 detik tetap mulus tanpa lag.
            </p>
            {isLowMemoryDevice && settings.exportResolution === '1080p' && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[11.5px] leading-snug text-amber-200 ring-1 ring-inset ring-amber-500/20">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  Perangkat terdeteksi memori terbatas / layar HP. Disarankan memakai{' '}
                  <strong>720p Anti-Lag</strong> agar render tidak tersendat.
                </span>
              </div>
            )}
          </div>

          {/* Adaptive Preview Performance Mode */}
          <div className="space-y-2 border-t border-white/[0.06] pt-5">
            <div className="text-[13px] font-medium text-zinc-200">
              Mode Performa Preview
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1115] p-1 ring-1 ring-white/[0.06]">
              {PREVIEW_QUALITY_OPTIONS.map((opt) => {
                const active = (settings.previewQuality ?? 'balanced') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isExporting}
                    aria-pressed={active}
                    onClick={() => onChangeSettings({previewQuality: opt.value})}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-white/[0.12] text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11.5px] text-zinc-500">
              Mengatur kepadatan partikel saat editing di laptop/HP (hasil export tetap tajam).
            </p>
          </div>

          {/* Prominent Hide Subtitles Checkbox */}
          <div className="space-y-3 border-t border-white/[0.06] pt-5">
            <label className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E1115] px-4 py-3 cursor-pointer transition-colors hover:border-white/[0.14]">
              <span className="text-[13px] leading-snug text-zinc-100">
                <strong className="font-medium">Sembunyikan Subtitle saat Render</strong>
                <span className="mt-0.5 block text-xs text-zinc-500">
                  Lewati lapisan teks subtitle di pratinjau &amp; file hasil export.
                </span>
              </span>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={Boolean(settings.hideSubtitlesOnExport)}
                onChange={(e) =>
                  onChangeSettings({hideSubtitlesOnExport: e.target.checked})
                }
                className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#6366F1]"
              />
            </label>

            <div
              className={
                settings.hideSubtitlesOnExport
                  ? 'space-y-3 opacity-40 pointer-events-none select-none'
                  : 'space-y-3'
              }
            >
              <div>
                <div className="mb-1.5 text-xs font-medium text-zinc-400">
                  Posisi subtitle
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1115] p-1 ring-1 ring-white/[0.06]">
                  {SUBTITLE_POSITIONS.map((opt) => {
                    const active = settings.subtitlePosition === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isExporting || settings.hideSubtitlesOnExport}
                        onClick={() => onChangeSettings({subtitlePosition: opt.value})}
                        aria-pressed={active}
                        className={`rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-white/[0.12] text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-zinc-400">
                  Warna sorotan kata
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {HIGHLIGHT_OPTIONS.map((opt) => {
                    const active = settings.subtitleHighlight === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isExporting || settings.hideSubtitlesOnExport}
                        onClick={() => onChangeSettings({subtitleHighlight: opt.value})}
                        aria-pressed={active}
                        className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#6366F1]/15 text-zinc-100 ring-1 ring-inset ring-[#6366F1]/40'
                            : 'bg-[#0E1115] text-zinc-400 ring-1 ring-inset ring-white/[0.06] hover:text-zinc-200'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${opt.dotClass}`}
                        />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
              <span className="text-[13px] text-zinc-300">Partikel atmosfer</span>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={settings.enableParticles}
                onChange={(e) => onChangeSettings({enableParticles: e.target.checked})}
                className="h-4 w-4 rounded accent-[#6366F1]"
              />
            </label>
          </div>

          {/* BGM & Audio Mixer */}
          <div className="space-y-4 border-t border-white/[0.06] pt-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-zinc-200">
                  Musik latar (BGM)
                </span>
                {bgmBuffer && (
                  <span className="font-mono text-[11px] tabular-nums text-emerald-400">
                    {bgmBuffer.duration.toFixed(1)}d · loop
                  </span>
                )}
              </div>

              <input
                ref={bgmInputRef}
                type="file"
                accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                onChange={handleUploadBgm}
                className="sr-only"
              />

              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Music className="h-4 w-4 shrink-0 text-zinc-500" />
                  <span className="truncate text-[12.5px] text-zinc-300">
                    {isLoadingBgm
                      ? 'Membaca audio...'
                      : bgmFileName || 'Tanpa musik latar'}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isExporting || isLoadingBgm}
                    onClick={() => bgmInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.08] px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[0.14] disabled:opacity-50 cursor-pointer"
                  >
                    {isLoadingBgm ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Upload className="h-3 w-3" />
                    )}
                    <span>{bgmBuffer ? 'Ganti' : 'Upload'}</span>
                  </button>
                  {bgmBuffer && (
                    <button
                      type="button"
                      disabled={isExporting}
                      aria-label="Hapus musik latar"
                      onClick={() => {
                        setBgmBuffer(null);
                        setBgmFileName(null);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="voice-vol" className="text-zinc-400">
                    Volume suara karakter
                  </label>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {Math.round(settings.voiceVolume * 100)}%
                  </span>
                </div>
                <input
                  id="voice-vol"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  disabled={isExporting}
                  value={settings.voiceVolume}
                  onChange={(e) =>
                    onChangeSettings({voiceVolume: Number(e.target.value)})
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-[#6366F1]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="bgm-vol" className="text-zinc-400">
                    Volume BGM
                  </label>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {Math.round(settings.bgmVolume * 100)}%
                  </span>
                </div>
                <input
                  id="bgm-vol"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  disabled={isExporting}
                  value={settings.bgmVolume}
                  onChange={(e) =>
                    onChangeSettings({bgmVolume: Number(e.target.value)})
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-[#6366F1]"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[12.5px] text-zinc-300">
                  Auto-ducking musik saat dialog
                </span>
                <input
                  type="checkbox"
                  disabled={isExporting}
                  checked={settings.autoDucking}
                  onChange={(e) => onChangeSettings({autoDucking: e.target.checked})}
                  className="h-4 w-4 rounded accent-[#6366F1]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="inline-flex items-center gap-2 text-[12.5px] text-zinc-300">
                  {settings.monitorAudioDuringExport ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#818CF8]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-zinc-500" />
                  )}
                  <span>Dengarkan audio saat merender</span>
                </span>
                <input
                  type="checkbox"
                  disabled={isExporting}
                  checked={settings.monitorAudioDuringExport}
                  onChange={(e) =>
                    onChangeSettings({monitorAudioDuringExport: e.target.checked})
                  }
                  className="h-4 w-4 rounded accent-[#6366F1]"
                />
              </label>
            </div>
          </div>

          {/* Ollama RAM Optimization (shown when Ollama Lokal is active) */}
          {aiSettings.provider === 'ollama' && (
            <div className="space-y-2.5 border-t border-white/[0.06] pt-5">
              <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-200">
                <Cpu className="h-3.5 w-3.5 text-[#818CF8]" />
                <span>Optimasi RAM Ollama (Laptop 16 GB)</span>
              </div>
              <label className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 cursor-pointer">
                <span className="text-xs leading-snug text-zinc-200">
                  <strong className="font-medium text-zinc-100">
                    Kosongkan RAM Ollama saat mulai Export Video
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-zinc-500">
                    Mengirim <span className="font-mono">keep_alive: 0</span> untuk melepas ~4–5 GB RAM sebelum render dimulai.
                  </span>
                </span>
                <input
                  type="checkbox"
                  disabled={isExporting}
                  checked={aiSettings.autoUnloadOllamaOnExport}
                  onChange={(e) =>
                    onChangeAiSettings({autoUnloadOllamaOnExport: e.target.checked})
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#6366F1]"
                />
              </label>
              <button
                type="button"
                disabled={isExporting || isUnloadingOllama}
                onClick={handleManualUnloadOllama}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50 cursor-pointer"
              >
                {isUnloadingOllama ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span>Lepaskan RAM Model Ollama</span>
              </button>
            </div>
          )}

          {timeline.cachedCount < timeline.totalLines && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-xs leading-snug text-amber-200 ring-1 ring-inset ring-amber-500/20">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                {timeline.totalLines - timeline.cachedCount} baris dialog belum memiliki
                audio cache. Lengkapi dulu di Timeline jika ingin semua suara ikut ter-render.
              </span>
            </div>
          )}
        </aside>

        {/* RIGHT COLUMN: Render Action, Progress & Final Video Player */}
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14171C] md:sticky md:top-24">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-zinc-100">
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#818CF8]" />
                  <span>Merender {activeResPreset.shortLabel}...</span>
                </>
              ) : exportResult ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>Video Siap Diunduh</span>
                </>
              ) : (
                <span>Pratinjau &amp; Hasil</span>
              )}
            </div>

            <span className="font-mono text-[11px] tabular-nums text-zinc-500">
              {exportResult
                ? formatFileSize(exportResult.sizeBytes)
                : `${timeline.totalDuration.toFixed(1)}d`}
            </span>
          </div>

          {/* 9:16 Preview / Render Mirror / Output Video */}
          <div className="flex flex-col items-center justify-center bg-[#0E1115] p-5">
            {exportResult ? (
              <div className="aspect-[9/16] w-full max-w-[270px] overflow-hidden rounded-xl bg-black ring-1 ring-white/[0.1]">
                <video
                  src={exportResult.url}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              </div>
            ) : isExporting ? (
              <div className="aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-xl bg-[#0B0D10] ring-1 ring-[#6366F1]/40">
                <canvas
                  ref={mirrorCanvasRef}
                  width={360}
                  height={640}
                  className="block h-full w-full"
                />
              </div>
            ) : (
              <div className="w-full max-w-[260px] space-y-3">
                <div className="aspect-[9/16] w-full overflow-hidden rounded-xl bg-[#0B0D10] ring-1 ring-white/[0.08]">
                  <canvas
                    ref={previewCanvasRef}
                    width={CANVAS_WIDTH}
                    height={CANVAS_HEIGHT}
                    className="block h-full w-full"
                  />
                </div>
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.1, timeline.totalDuration)}
                    step={0.1}
                    value={Math.min(previewTime, timeline.totalDuration)}
                    onChange={(e) => setPreviewTime(Number(e.target.value))}
                    aria-label="Geser frame pratinjau ekspor"
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-[#6366F1]"
                  />
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-zinc-500">
                    <span>{formatTimecode(previewTime)}</span>
                    <span>{formatTimecode(timeline.totalDuration)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Specs + Action Footer */}
          <div className="space-y-4 border-t border-white/[0.06] p-5">
            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 font-mono text-[11.5px] tabular-nums text-zinc-400">
              <span>{activeResPreset.shortLabel}</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>{EXPORT_FPS} FPS</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>{detectedCodec.label}</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>{timeline.cachedCount}/{timeline.totalLines} suara</span>
            </div>

            {isExporting && progress && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-zinc-200">
                    {progress.percent}% selesai
                  </span>
                  <span className="font-mono text-zinc-400">
                    {formatTimecode(progress.elapsedSec)} / {formatTimecode(progress.totalSec)}
                    {' · '}~{Math.ceil(progress.remainingSec)}d
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E1115]">
                  <div
                    className="h-full rounded-full bg-[#6366F1] transition-all duration-150"
                    style={{width: `${progress.percent}%`}}
                  />
                </div>
                <p className="text-[11.5px] leading-snug text-amber-300/90">
                  Biarkan tab ini tetap aktif selama render agar audio dan video tetap sinkron.
                </p>
              </div>
            )}

            {isExporting ? (
              <button
                type="button"
                onClick={handleCancelExport}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/25 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Batalkan Render</span>
              </button>
            ) : exportResult ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleDownloadResult}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-4 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Video</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartExport}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#0E1115] px-4 text-[13px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Render Ulang</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartExport}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-4 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
              >
                <Film className="h-4 w-4" />
                <span>Mulai Render Video</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Consistent Bottom Navigation Bar */}
      <div className="border-t border-white/[0.06] pt-6">
        <button
          type="button"
          onClick={onGoToTimeline}
          disabled={isExporting}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#14171C] px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Timeline</span>
        </button>
      </div>
    </section>
  );
}
