import {useRef, useState, type ChangeEvent} from 'react';
import {
  Loader2,
  RefreshCw,
  Upload,
  ArrowRight,
  ArrowLeft,
  Volume2,
  Square,
  Image as ImageIcon,
  Wand2,
} from 'lucide-react';
import type {
  CameraCut,
  CameraMotion,
  CameraShot,
  Character,
  CharacterGesture,
  CharacterPosition,
  DialogueLanguage,
  DialogueLine,
  ProjectStoryboard,
  Scene,
  SitcomMood,
  SitcomPresetId,
  StoryConfig,
  TargetDuration,
  VisualVibe,
} from '../types/studio';
import type {SitcomPresetOption} from '../utils/sitcomSvgHelper';
import {SitcomBgControls} from './SitcomBgControls';
import {StageSlotsControl} from './StageSlotsControl';
import {
  BACKGROUND_MODE_OPTIONS,
  CAMERA_CUT_OPTIONS,
  CAMERA_MOTION_OPTIONS,
  CAMERA_SHOT_OPTIONS,
  DIALOGUE_LANGUAGE_OPTIONS,
  GESTURE_OPTIONS,
  POSITION_LABELS,
  STORY_IDEA_TEMPLATES,
  TARGET_DURATION_OPTIONS,
  VISUAL_VIBE_OPTIONS,
} from '../data/storyPresets';

interface GenerationProgress {
  phase: 'script' | 'backgrounds';
  message: string;
  current: number;
  total: number;
}

interface StoryWorldStageProps {
  characters: Character[];
  config: StoryConfig;
  storyboard: ProjectStoryboard | null;
  isGenerating: boolean;
  progress: GenerationProgress | null;
  isLocalOllama?: boolean;
  ollamaModelName?: string;
  regeneratingSceneIds: string[];
  loadingLineId: string | null;
  playingLineId: string | null;
  onChangeConfig: (patch: Partial<StoryConfig>) => void;
  onGenerate: () => void;
  onCancelGenerate?: () => void;
  onUpdateStoryboardTitle: (title: string) => void;
  onUpdateScene: (sceneId: string, patch: Partial<Scene>) => void;
  onRegenerateSceneBg: (scene: Scene) => void;
  onUploadSceneBg: (sceneId: string, file: File, presetIdOverride?: SitcomPresetId) => void;
  onApplySitcomPreset: (
    sceneId: string,
    presetId: SitcomPresetId,
  ) => Promise<
    | {ok: true; preset: SitcomPresetOption}
    | {ok: false; preset: SitcomPresetOption; reason: string}
  >;
  onUpdateSitcomAppearance: (
    sceneId: string,
    patch: {sitcomMood?: SitcomMood; sitcomShowProps?: boolean},
  ) => void;
  onPreviewLineVoice: (line: DialogueLine, speaker: Character) => void;
  onStopLineVoice: () => void;
  onGoToCast: () => void;
  onGoToTimeline: () => void;
  onUploadError: (message: string) => void;
  onApplyStageSlotsToAllScenes?: (slots: Record<string, CharacterPosition>) => void;
}

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function isAcceptedBackgroundFile(file: File): boolean {
  return ACCEPTED_TYPES.includes(file.type) || /\.(png|jpe?g|webp|svg)$/i.test(file.name);
}

export function StoryWorldStage({
  characters,
  config,
  storyboard,
  isGenerating,
  progress,
  isLocalOllama = false,
  ollamaModelName = 'qwen3.5:4b',
  regeneratingSceneIds,
  loadingLineId,
  playingLineId,
  onChangeConfig,
  onGenerate,
  onCancelGenerate,
  onUpdateStoryboardTitle,
  onUpdateScene,
  onRegenerateSceneBg,
  onUploadSceneBg,
  onApplySitcomPreset,
  onUpdateSitcomAppearance,
  onPreviewLineVoice,
  onStopLineVoice,
  onGoToCast,
  onGoToTimeline,
  onUploadError,
  onApplyStageSlotsToAllScenes,
}: StoryWorldStageProps) {
  const modeCUploadRef = useRef<HTMLInputElement | null>(null);
  const sceneUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [expandedPromptSceneIds, setExpandedPromptSceneIds] = useState<
    Record<string, boolean>
  >({});
  const [loadingPresetByScene, setLoadingPresetByScene] = useState<
    Record<string, SitcomPresetId | null>
  >({});
  const [missingPresetByScene, setMissingPresetByScene] = useState<
    Record<string, SitcomPresetOption | null>
  >({});

  const charById = new Map(characters.map((c) => [c.id, c]));

  const handleModeCUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAcceptedBackgroundFile(file)) {
      onUploadError('Format gambar harus PNG, JPG, WebP, atau SVG.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onUploadError('Ukuran gambar maksimal 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChangeConfig({
          uploadedBackgroundDataUrl: reader.result,
          uploadedBackgroundFileName: file.name,
        });
      }
    };
    reader.onerror = () => {
      onUploadError('Gagal membaca file gambar.');
    };
    reader.readAsDataURL(file);
  };

  const handleSceneFileChange = (sceneId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAcceptedBackgroundFile(file)) {
      onUploadError('Format gambar harus PNG, JPG, WebP, atau SVG.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onUploadError('Ukuran gambar maksimal 5 MB.');
      return;
    }
    setMissingPresetByScene((prev) => ({...prev, [sceneId]: null}));
    onUploadSceneBg(sceneId, file);
  };

  const handleSelectSitcomPreset = async (sceneId: string, presetId: SitcomPresetId) => {
    setLoadingPresetByScene((prev) => ({...prev, [sceneId]: presetId}));
    try {
      const res = await onApplySitcomPreset(sceneId, presetId);
      setMissingPresetByScene((prev) => ({
        ...prev,
        [sceneId]: res.ok ? null : res.preset,
      }));
    } finally {
      setLoadingPresetByScene((prev) => ({...prev, [sceneId]: null}));
    }
  };

  const totalLines =
    storyboard?.scenes.reduce((sum, s) => sum + s.lines.length, 0) || 0;

  const progressPercent = progress
    ? progress.phase === 'script'
      ? 22
      : progress.total > 0
        ? Math.min(98, 25 + Math.round((progress.current / progress.total) * 73))
        : 60
    : 0;

  return (
    <section className="mx-auto max-w-5xl space-y-8">
      {/* Stage Heading */}
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-[28px]">
          Cerita &amp; Dunia
        </h1>
        <p className="text-sm text-zinc-400">
          Tuliskan ide cerita, pilih gaya visual, lalu biarkan AI menyusun naskah dan adegan untuk {characters.length} karakter Anda.
        </p>
      </div>

      {/* Balanced 2-Column Concept & Settings Layout */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-stretch">
        {/* LEFT (Main): Story Idea Card */}
        <div className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#14171C] p-6">
          <label
            htmlFor="story-topic"
            className="mb-2 block text-sm font-medium text-zinc-200"
          >
            Ide cerita
          </label>
          <textarea
            id="story-topic"
            rows={7}
            value={config.topic}
            onChange={(e) => onChangeConfig({topic: e.target.value})}
            placeholder="Ceritakan konsep singkat video Anda, debat lucu antar karakter, atau fakta menarik yang ingin dibahas..."
            className="flex-1 w-full resize-none rounded-xl border border-white/[0.08] bg-[#0E1115] px-4 py-3 text-[14px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />

          <div className="mt-5 space-y-2">
            <span className="block text-[12px] font-medium text-zinc-500">
              Contoh ide cepat
            </span>
            <div className="flex flex-wrap gap-2">
              {STORY_IDEA_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      topic: tpl.topic,
                      targetDuration: tpl.duration,
                      visualVibe: tpl.vibe,
                      language: tpl.language,
                    })
                  }
                  className="rounded-xl border border-white/[0.08] bg-[#0E1115] px-3 py-1.5 text-[12.5px] font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-zinc-100 cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT (Settings): Clean Configuration Card */}
        <div className="flex flex-col gap-5 rounded-2xl border border-white/[0.08] bg-[#14171C] p-6">
          {/* Duration Segmented Control */}
          <div>
            <div className="mb-2 text-sm font-medium text-zinc-200">Durasi</div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1115] p-1">
              {TARGET_DURATION_OPTIONS.map((dur) => {
                const active = config.targetDuration === dur;
                return (
                  <button
                    key={dur}
                    type="button"
                    onClick={() =>
                      onChangeConfig({targetDuration: dur as TargetDuration})
                    }
                    aria-pressed={active}
                    className={`rounded-lg py-2 text-[13px] font-medium tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#6366F1] text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {dur}d
                  </button>
                );
              })}
            </div>
          </div>

          {/* Language */}
          <div>
            <label
              htmlFor="story-language"
              className="mb-2 block text-sm font-medium text-zinc-200"
            >
              Bahasa dialog
            </label>
            <select
              id="story-language"
              value={config.language}
              onChange={(e) =>
                onChangeConfig({language: e.target.value as DialogueLanguage})
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              {DIALOGUE_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang} className="bg-[#0E1115] text-zinc-100">
                  {lang}
                </option>
              ))}
            </select>
          </div>

          {/* Visual Vibe */}
          <div>
            <label
              htmlFor="story-vibe"
              className="mb-2 block text-sm font-medium text-zinc-200"
            >
              Gaya visual
            </label>
            <select
              id="story-vibe"
              value={config.visualVibe}
              onChange={(e) =>
                onChangeConfig({visualVibe: e.target.value as VisualVibe})
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              {VISUAL_VIBE_OPTIONS.map((vibe) => (
                <option
                  key={vibe.value}
                  value={vibe.value}
                  className="bg-[#0E1115] text-zinc-100"
                >
                  {vibe.value} — {vibe.description}
                </option>
              ))}
            </select>
          </div>

          {/* Background Mode */}
          <div className="space-y-2.5">
            <div className="text-sm font-medium text-zinc-200">Latar belakang</div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1115] p-1">
              {BACKGROUND_MODE_OPTIONS.map((mode) => {
                const active = config.backgroundMode === mode.value;
                const shortLabel =
                  mode.value === 'auto'
                    ? 'Otomatis'
                    : mode.value === 'single'
                      ? '1 Prompt'
                      : 'Upload';
                return (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => onChangeConfig({backgroundMode: mode.value})}
                    aria-pressed={active}
                    title={mode.subtitle}
                    className={`rounded-lg py-2 text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white/[0.12] text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            {config.backgroundMode === 'single' && (
              <textarea
                rows={2}
                value={config.singleBackgroundPrompt}
                onChange={(e) =>
                  onChangeConfig({singleBackgroundPrompt: e.target.value})
                }
                placeholder="Contoh: Cozy night cafe rooftop with soft city lights..."
                className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
            )}

            {config.backgroundMode === 'upload' && (
              <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#0E1115] p-3">
                <input
                  ref={modeCUploadRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                  onChange={handleModeCUpload}
                  className="sr-only"
                />
                <div className="aspect-[9/16] h-12 shrink-0 overflow-hidden rounded-lg bg-[#14171C]">
                  {config.uploadedBackgroundDataUrl ? (
                    <img
                      src={config.uploadedBackgroundDataUrl}
                      alt="Latar unggahan"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <ImageIcon className="h-4 w-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] text-zinc-300">
                    {config.uploadedBackgroundFileName || 'Belum ada gambar'}
                  </div>
                  <div className="mt-1 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => modeCUploadRef.current?.click()}
                      className="text-[12px] font-medium text-indigo-400 hover:text-indigo-300 cursor-pointer"
                    >
                      {config.uploadedBackgroundDataUrl ? 'Ganti' : 'Pilih gambar'}
                    </button>
                    {config.uploadedBackgroundDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeConfig({
                            uploadedBackgroundDataUrl: null,
                            uploadedBackgroundFileName: undefined,
                          })
                        }
                        className="text-[12px] text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Persistent Stage Blocking Controls */}
      {characters.length > 0 && (
        <StageSlotsControl
          characters={characters}
          stageSlots={storyboard?.stageSlots || config.stageSlots}
          onChangeStageSlots={(nextSlots) => {
            onChangeConfig({stageSlots: nextSlots});
            if (storyboard && onApplyStageSlotsToAllScenes) {
              onApplyStageSlotsToAllScenes(nextSlots);
            }
          }}
          hasStoryboard={Boolean(storyboard)}
          onApplyToAllScenes={
            storyboard && onApplyStageSlotsToAllScenes
              ? () =>
                  onApplyStageSlotsToAllScenes(
                    storyboard.stageSlots || config.stageSlots || {},
                  )
              : undefined
          }
        />
      )}

      {/* Primary CTA Strip Directly Below 2 Columns */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#14171C] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          {characters.length === 0 ? (
            <p className="text-sm text-amber-300">
              Tambahkan minimal 1 karakter di Tahap 1 sebelum membuat naskah.
            </p>
          ) : isGenerating && progress ? (
            <div className="space-y-2" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-medium text-zinc-200">{progress.message}</span>
                <span className="font-mono text-xs tabular-nums text-zinc-400">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E1115]">
                <div
                  className="h-full rounded-full bg-[#6366F1] transition-all duration-300"
                  style={{width: `${progressPercent}%`}}
                />
              </div>
              {isLocalOllama && (
                <p className="text-[11.5px] text-zinc-400">
                  Diproses lokal oleh <span className="font-mono text-zinc-300">{ollamaModelName}</span> (di CPU laptop biasanya ~15–40 dtk per permintaan).
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-zinc-400">
              {storyboard
                ? 'Hasil sudah siap di bawah. Klik lagi bila ingin membuat ulang naskah.'
                : 'Naskah, pembagian adegan, dan latar 9:16 akan dibuat otomatis.'}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isGenerating && onCancelGenerate && (
            <button
              type="button"
              onClick={onCancelGenerate}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-[13.5px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 whitespace-nowrap cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Batal</span>
            </button>
          )}
          <button
            type="button"
            disabled={isGenerating || characters.length === 0}
            onClick={onGenerate}
            className="inline-flex min-h-[46px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-6 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Membuat...</span>
              </>
            ) : (
              <>
                <Wand2 className="h-4 w-4" />
                <span>Buat Naskah &amp; Adegan</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Generated Storyboard Preview */}
      {storyboard && (
        <div className="space-y-5 pt-2">
          <div className="flex flex-col gap-2 border-b border-white/[0.08] pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="storyboard-title"
                className="block text-[12px] font-medium text-zinc-500"
              >
                Judul proyek
              </label>
              <input
                id="storyboard-title"
                type="text"
                value={storyboard.title}
                onChange={(e) => onUpdateStoryboardTitle(e.target.value)}
                className="mt-0.5 w-full rounded-lg border border-transparent bg-transparent px-0 py-0.5 text-[20px] font-semibold tracking-tight text-zinc-100 focus:border-white/[0.1] focus:bg-[#14171C] focus:px-2.5 focus:outline-none"
              />
            </div>
            <p className="text-[13px] text-zinc-400 tabular-nums shrink-0">
              {storyboard.scenes.length} adegan · {totalLines} dialog · {storyboard.targetDuration}d
            </p>
          </div>

          <div className="space-y-4">
            {storyboard.scenes.map((scene, sIdx) => {
              const isRegenerating = regeneratingSceneIds.includes(scene.id);
              const isPromptExpanded = Boolean(expandedPromptSceneIds[scene.id]);
              const sceneNumber = String(sIdx + 1).padStart(2, '0');

              return (
                <article
                  key={scene.id}
                  className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14171C] sm:grid sm:grid-cols-[164px_minmax(0,1fr)]"
                >
                  {/* Thumbnail Column */}
                  <div className="flex flex-col gap-3 border-b border-white/[0.06] bg-[#0E1115]/60 p-4 sm:border-r sm:border-b-0">
                    <div className="relative mx-auto aspect-[9/16] w-full max-w-[130px] overflow-hidden rounded-xl bg-[#0E1115]">
                      {scene.backgroundUrl ? (
                        <img
                          src={scene.backgroundUrl}
                          alt={`Latar adegan ${sceneNumber}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-zinc-600">
                          {isRegenerating || isGenerating ? (
                            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                          ) : (
                            <ImageIcon className="h-5 w-5" />
                          )}
                        </div>
                      )}
                      {isRegenerating && scene.backgroundUrl && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                        </div>
                      )}
                    </div>

                    <input
                      ref={(el) => {
                        sceneUploadRefs.current[scene.id] = el;
                      }}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                      onChange={(e) => handleSceneFileChange(scene.id, e)}
                      className="sr-only"
                    />

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isRegenerating || isGenerating}
                        onClick={() => onRegenerateSceneBg(scene)}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-white/[0.06] text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${isRegenerating ? 'animate-spin' : ''}`}
                        />
                        <span>Ulang</span>
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => sceneUploadRefs.current[scene.id]?.click()}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-white/[0.06] text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Upload</span>
                      </button>
                    </div>
                  </div>

                  {/* Script Column */}
                  <div className="flex flex-col divide-y divide-white/[0.06]">
                    <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[13px]">
                          <span className="font-semibold text-zinc-100 tabular-nums">
                            Adegan {sceneNumber}
                          </span>
                          <span aria-hidden="true" className="text-zinc-600">
                            ·
                          </span>
                          <span className="text-zinc-400">
                            {scene.charactersInScene
                              .map((p) => {
                                const c = charById.get(p.characterId);
                                return `${c?.name || 'Karakter'} (${POSITION_LABELS[p.position]})`;
                              })
                              .join(', ')}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-zinc-500">
                          <span className={isPromptExpanded ? '' : 'line-clamp-1'}>
                            {scene.backgroundPrompt}
                          </span>
                          {scene.backgroundPrompt.length > 90 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPromptSceneIds((prev) => ({
                                  ...prev,
                                  [scene.id]: !prev[scene.id],
                                }))
                              }
                              className="ml-1.5 text-indigo-400 hover:text-indigo-300 cursor-pointer"
                            >
                              {isPromptExpanded ? 'Ringkas' : 'Lihat'}
                            </button>
                          )}
                        </p>
                      </div>

                      <select
                        aria-label={`Kamera adegan ${sceneNumber}`}
                        value={scene.cameraMotion}
                        onChange={(e) =>
                          onUpdateScene(scene.id, {
                            cameraMotion: e.target.value as CameraMotion,
                          })
                        }
                        className="rounded-xl border border-white/[0.08] bg-[#0E1115] px-2.5 py-1.5 text-[12px] text-zinc-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
                      >
                        {CAMERA_MOTION_OPTIONS.map((cam) => (
                          <option
                            key={cam.value}
                            value={cam.value}
                            className="bg-[#0E1115]"
                          >
                            {cam.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="px-5 py-3.5">
                      <SitcomBgControls
                        scene={scene}
                        isBusy={isRegenerating || isGenerating}
                        loadingPresetId={loadingPresetByScene[scene.id] || null}
                        missingPreset={missingPresetByScene[scene.id] || null}
                        onSelectPreset={(presetId) =>
                          void handleSelectSitcomPreset(scene.id, presetId)
                        }
                        onUploadFile={(file, presetIdOverride) => {
                          setMissingPresetByScene((prev) => ({...prev, [scene.id]: null}));
                          onUploadSceneBg(scene.id, file, presetIdOverride);
                        }}
                        onChangeMood={(mood) =>
                          onUpdateSitcomAppearance(scene.id, {sitcomMood: mood})
                        }
                        onToggleProps={(showProps) =>
                          onUpdateSitcomAppearance(scene.id, {sitcomShowProps: showProps})
                        }
                        onUploadError={onUploadError}
                      />
                    </div>

                    <div className="divide-y divide-white/[0.05]">
                      {scene.lines.map((line) => {
                        const speaker =
                          charById.get(line.speakerId) || characters[0];
                        const isLoadingThis = loadingLineId === line.id;
                        const isPlayingThis = playingLineId === line.id;

                        return (
                          <div
                            key={line.id}
                            className="flex items-start justify-between gap-3 px-5 py-3.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                                <span className="font-semibold text-zinc-200">
                                  {speaker?.name || 'Karakter'}
                                </span>
                                <span aria-hidden="true" className="text-zinc-600">
                                  ·
                                </span>
                                <span className="text-zinc-500">{line.emotionStyle}</span>
                                <span aria-hidden="true" className="text-zinc-600">
                                  ·
                                </span>
                                <select
                                  aria-label={`Gestur ${speaker?.name || 'karakter'}`}
                                  value={line.gesture || 'explain'}
                                  onChange={(e) => {
                                    const nextGesture = e.target
                                      .value as CharacterGesture;
                                    onUpdateScene(scene.id, {
                                      lines: scene.lines.map((item) =>
                                        item.id === line.id
                                          ? {...item, gesture: nextGesture}
                                          : item,
                                      ),
                                    });
                                  }}
                                  className="rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 py-0.5 text-[11.5px] text-zinc-300 focus:border-indigo-500 focus:outline-none cursor-pointer"
                                >
                                  {GESTURE_OPTIONS.map((g) => (
                                    <option
                                      key={g.value}
                                      value={g.value}
                                      className="bg-[#0E1115]"
                                    >
                                      {g.label}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label={`Shot kamera ${speaker?.name || 'karakter'}`}
                                  value={line.cameraShot === 'snap-close' ? 'extreme-closeup' : line.cameraShot || 'wide'}
                                  onChange={(e) => {
                                    const nextShot = e.target.value as CameraShot;
                                    onUpdateScene(scene.id, {
                                      lines: scene.lines.map((item) =>
                                        item.id === line.id
                                          ? {...item, cameraShot: nextShot}
                                          : item,
                                      ),
                                    });
                                  }}
                                  className="rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 py-0.5 text-[11.5px] text-zinc-300 focus:border-indigo-500 focus:outline-none cursor-pointer"
                                >
                                  {CAMERA_SHOT_OPTIONS.map((shot) => (
                                    <option
                                      key={shot.value}
                                      value={shot.value}
                                      className="bg-[#0E1115]"
                                    >
                                      {shot.label}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label={`Transisi kamera ${speaker?.name || 'karakter'}`}
                                  value={line.cameraCut || 'whip'}
                                  onChange={(e) => {
                                    const nextCut = e.target.value as CameraCut;
                                    onUpdateScene(scene.id, {
                                      lines: scene.lines.map((item) =>
                                        item.id === line.id
                                          ? {...item, cameraCut: nextCut}
                                          : item,
                                      ),
                                    });
                                  }}
                                  className="rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 py-0.5 text-[11.5px] text-zinc-300 focus:border-indigo-500 focus:outline-none cursor-pointer"
                                >
                                  {CAMERA_CUT_OPTIONS.map((cutOpt) => (
                                    <option
                                      key={cutOpt.value}
                                      value={cutOpt.value}
                                      className="bg-[#0E1115]"
                                    >
                                      {cutOpt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <p className="text-[14px] leading-relaxed text-zinc-200">
                                {line.displayText}
                              </p>
                            </div>

                            {speaker && (
                              <button
                                type="button"
                                disabled={Boolean(loadingLineId && !isLoadingThis)}
                                onClick={() =>
                                  isPlayingThis
                                    ? onStopLineVoice()
                                    : onPreviewLineVoice(line, speaker)
                                }
                                aria-label={
                                  isPlayingThis
                                    ? 'Hentikan suara'
                                    : `Tes suara ${speaker.name}`
                                }
                                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                                  isPlayingThis
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                                } disabled:opacity-40`}
                              >
                                {isLoadingThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : isPlayingThis ? (
                                  <Square className="h-3 w-3 fill-current" />
                                ) : (
                                  <Volume2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Consistent Bottom Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-6">
        <button
          type="button"
          onClick={onGoToCast}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/[0.1] bg-[#14171C] px-4 py-2 text-[13.5px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.06] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 text-zinc-400" />
          <span>Kembali ke Karakter</span>
        </button>

        <button
          type="button"
          onClick={onGoToTimeline}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#6366F1] px-5 py-2 text-[13.5px] font-semibold text-white transition-colors hover:bg-indigo-500 cursor-pointer"
        >
          <span>Lanjut ke Timeline</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
