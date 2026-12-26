import {useEffect, useRef, useState, type ChangeEvent, type DragEvent} from 'react';
import {
  Upload,
  Trash2,
  Volume2,
  Square,
  Loader2,
  UserRound,
  ImageOff,
  SlidersHorizontal,
  X,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  AnimationMode,
  Character,
  DisplayShape,
  GeminiVoiceName,
  KurzgesagtAccessory,
  KurzgesagtArchetype,
  KurzgesagtConfig,
  KurzgesagtFacialHair,
  KurzgesagtHairStyle,
  KurzgesagtOutfitStyle,
} from '../types/studio';
import {DISPLAY_SHAPE_OPTIONS, GEMINI_VOICE_PRESETS} from '../data/voices';
import {buildCharacterIntroText} from '../utils/ttsClient';
import {
  KURZGESAGT_ACCESSORIES,
  KURZGESAGT_ARCHETYPES,
  KURZGESAGT_FACIAL_HAIR,
  KURZGESAGT_HAIR_STYLES,
  KURZGESAGT_OUTFIT_STYLES,
  createPresetKurzgesagtConfig,
  normalizeKurzgesagtConfig,
} from '../utils/kurzgesagtRenderer';
import {KurzgesagtPreviewCanvas} from './KurzgesagtPreviewCanvas';
import {WayangPreviewCanvas} from './WayangPreviewCanvas';
import {
  isWayangSvgMarkup,
  parseWayangSvgRig,
  sanitizeWayangSvgForStorage,
} from '../utils/wayangSvgRig';
import {sanitizeSvgMarkup, svgToDataUrl} from '../utils/svgHelper';

interface CharacterCardProps {
  character: Character;
  index: number;
  isLoadingAudio: boolean;
  isPlayingAudio: boolean;
  isGeneratingPuppet?: boolean;
  lastDurationSec?: number;
  onChange: (id: string, patch: Partial<Character>) => void;
  onDelete: (id: string) => void;
  onTestVoice: (character: Character) => void;
  onStopVoice: () => void;
  onGeneratePuppet?: (character: Character) => void;
  onCancelGeneratePuppet?: (characterId: string) => void;
  onUploadError: (message: string) => void;
  onUploadSuccess: (fileName: string) => void;
}

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export function CharacterCard({
  character,
  index,
  isLoadingAudio,
  isPlayingAudio,
  isGeneratingPuppet = false,
  lastDurationSec,
  onChange,
  onDelete,
  onTestVoice,
  onStopVoice,
  onGeneratePuppet,
  onCancelGeneratePuppet,
  onUploadError,
  onUploadSuccess,
}: CharacterCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [confirmingTestVoice, setConfirmingTestVoice] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  useEffect(() => {
    if (!isDetailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDetailOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailOpen]);

  const selectedVoice =
    GEMINI_VOICE_PRESETS.find((v) => v.name === character.voiceName) ||
    GEMINI_VOICE_PRESETS[0];

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const isSvgFile =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

    if (!isSvgFile && !ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      onUploadError('Format file harus PNG, JPG, WebP, atau SVG (Wayang Rig).');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      onUploadError('Ukuran file maksimal 5 MB.');
      return;
    }

    if (isSvgFile) {
      try {
        const svgText = await file.text();
        if (isWayangSvgMarkup(svgText)) {
          const cleanSvg = sanitizeWayangSvgForStorage(svgText);
          if (!cleanSvg) {
            onUploadError('File SVG Wayang Rig tidak valid atau XML rusak.');
            return;
          }
          const parsed = parseWayangSvgRig(cleanSvg);
          if (!parsed || parsed.meta.layerCount === 0) {
            onUploadError('Tidak ditemukan grup layer (<g id="...">) valid di file SVG Wayang.');
            return;
          }
          setImageLoadFailed(false);
          onChange(character.id, {
            avatarDataUrl: svgToDataUrl(cleanSvg),
            avatarFileName: file.name,
            animationMode: 'wayang-svg',
            wayangSvgText: cleanSvg,
            wayangRigMeta: parsed.meta,
          });
          onUploadSuccess(`Wayang Rig Terdeteksi (Sendi & Lip-Sync Aktif) · ${file.name}`);
          return;
        }

        // Ordinary static SVG avatar
        const safeStaticSvg = sanitizeSvgMarkup(svgText, '0 0 400 500', 'xMidYMid meet');
        if (!safeStaticSvg) {
          onUploadError('File SVG tidak valid.');
          return;
        }
        setImageLoadFailed(false);
        onChange(character.id, {
          avatarDataUrl: svgToDataUrl(safeStaticSvg),
          avatarFileName: file.name,
          wayangSvgText: null,
          wayangRigMeta: null,
        });
        onUploadSuccess(file.name);
        return;
      } catch {
        onUploadError('Gagal membaca file SVG.');
        return;
      }
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageLoadFailed(false);
        onChange(character.id, {
          avatarDataUrl: reader.result,
          avatarFileName: file.name,
        });
        onUploadSuccess(file.name);
      }
    };
    reader.onerror = () => {
      onUploadError('Gagal membaca file gambar.');
    };
    reader.readAsDataURL(file);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const showImage = Boolean(character.avatarDataUrl) && !imageLoadFailed;
  const displayName = character.name.trim() || `Karakter ${index + 1}`;
  const defaultPreviewLine = buildCharacterIntroText({
    ...character,
    customTestLine: '',
  });
  const animationMode: AnimationMode = character.animationMode || 'image-rig';
  const isPuppetMode = animationMode === 'kurzgesagt-puppet';
  const isWayangMode = animationMode === 'wayang-svg';
  const hasWayangRig = Boolean(character.wayangSvgText);
  const activePuppetConfig: KurzgesagtConfig = character.puppetRig
    ? normalizeKurzgesagtConfig(character.puppetRig)
    : createPresetKurzgesagtConfig(index);

  const updatePuppetConfig = (patch: Partial<KurzgesagtConfig>) => {
    onChange(character.id, {
      animationMode: 'kurzgesagt-puppet',
      puppetRig: {
        ...activePuppetConfig,
        ...patch,
      },
    });
  };

  return (
    <>
      <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14171C] transition-colors duration-150 hover:border-white/[0.14]">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
          onChange={handleInputChange}
          className="sr-only"
        />

        {/* Top Avatar / Puppet / Wayang Preview Area */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={`relative aspect-[4/3] w-full overflow-hidden border-b border-white/[0.06] transition-colors ${
            isDragOver ? 'bg-indigo-500/15' : 'bg-[#0E1115]'
          }`}
        >
          {isWayangMode && character.wayangSvgText ? (
            <div className="h-full w-full p-2">
              <WayangPreviewCanvas
                svgText={character.wayangSvgText}
                isSpeaking={isPlayingAudio}
                emotionStyle={character.speakingStyle}
                compact
              />
            </div>
          ) : isPuppetMode && character.puppetRig ? (
            <div className="h-full w-full p-2">
              <KurzgesagtPreviewCanvas
                rig={character.puppetRig}
                isSpeaking={isPlayingAudio}
                emotionStyle={character.speakingStyle}
                compact
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Klik atau lepas gambar PNG/JPG/WebP atau SVG Wayang Rig"
              className="group relative flex h-full w-full items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
            >
              {showImage ? (
                <>
                  <img
                    src={character.avatarDataUrl!}
                    alt={`Avatar ${displayName}`}
                    referrerPolicy="no-referrer"
                    onError={() => setImageLoadFailed(true)}
                    className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.02] ${
                      character.displayShape === 'circle'
                        ? 'object-cover object-top scale-90 rounded-full'
                        : 'object-cover object-top'
                    }`}
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center bg-gradient-to-t from-black/75 via-black/30 to-transparent py-2.5 text-[11.5px] font-medium text-zinc-200 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    Ganti foto
                  </span>
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 text-center text-zinc-500">
                  {imageLoadFailed ? (
                    <ImageOff className="h-7 w-7 text-zinc-600" />
                  ) : (
                    <UserRound className="h-8 w-8 text-zinc-600" />
                  )}
                  <span className="text-[12px] text-zinc-400">
                    {imageLoadFailed ? 'Gambar gagal dimuat' : 'Unggah foto karakter'}
                  </span>
                </div>
              )}
            </button>
          )}
        </div>

        {/* Card Body (Strictly Essential Controls) */}
        <div className="flex flex-1 flex-col gap-4 p-5">
          {/* Name & Role */}
          <div className="space-y-1.5">
            <input
              type="text"
              value={character.name}
              onChange={(e) => onChange(character.id, {name: e.target.value})}
              placeholder="Nama karakter"
              aria-label={`Nama karakter ${index + 1}`}
              className="w-full rounded-lg border border-transparent bg-transparent px-0 py-0.5 text-[16px] font-semibold tracking-tight text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.1] focus:bg-[#0E1115] focus:px-2.5 focus:outline-none"
            />
            <p className="line-clamp-1 text-[13px] text-zinc-400">
              {character.personality.trim() || 'Tambahkan sifat & peran lewat Atur Detail'}
            </p>
          </div>

          {/* Compact Animation Mode Segmented Pill */}
          <div
            className={`grid gap-1 rounded-xl bg-[#0E1115] p-1 ${
              hasWayangRig ? 'grid-cols-3' : 'grid-cols-3'
            }`}
            role="group"
            aria-label={`Mode animasi ${displayName}`}
          >
            <button
              type="button"
              onClick={() => onChange(character.id, {animationMode: 'image-rig'})}
              aria-pressed={animationMode === 'image-rig'}
              className={`rounded-lg py-1.5 text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                animationMode === 'image-rig'
                  ? 'bg-white/[0.1] text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Gambar
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(character.id, {animationMode: 'kurzgesagt-puppet'})
              }
              aria-pressed={isPuppetMode}
              className={`rounded-lg py-1.5 text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isPuppetMode
                  ? 'bg-white/[0.1] text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Kurzgesagt
            </button>
            <button
              type="button"
              onClick={() => onChange(character.id, {animationMode: 'wayang-svg'})}
              aria-pressed={isWayangMode}
              className={`rounded-lg py-1.5 text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isWayangMode
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Wayang SVG
            </button>
          </div>

          {isWayangMode && hasWayangRig && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11.5px] font-medium leading-snug text-emerald-200">
              Wayang Rig Terdeteksi (Sendi &amp; Lip-Sync Aktif)
            </div>
          )}

          {isWayangMode && !hasWayangRig && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-500/35 bg-emerald-500/10 px-3 text-[12px] font-medium text-emerald-200 transition-colors hover:bg-emerald-500/20 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload File Wayang .SVG</span>
            </button>
          )}

          {isPuppetMode && !character.puppetRig && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isGeneratingPuppet}
                onClick={() => onGeneratePuppet?.(character)}
                className="flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#6366F1]/15 text-[12.5px] font-medium text-indigo-300 ring-1 ring-inset ring-[#6366F1]/30 transition-colors hover:bg-[#6366F1]/25 disabled:opacity-60 cursor-pointer"
              >
                {isGeneratingPuppet ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Membuat puppet...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Buat Puppet Vektor</span>
                  </>
                )}
              </button>
              {isGeneratingPuppet && onCancelGeneratePuppet && (
                <button
                  type="button"
                  onClick={() => onCancelGeneratePuppet(character.id)}
                  title="Batalkan pembuatan puppet"
                  className="inline-flex h-[38px] items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 text-[12px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          )}

          {/* Voice Picker + Small Test Button */}
          <div className="space-y-2 mt-auto pt-1">
            <div className="flex items-center gap-2">
              <select
                aria-label={`Pilih suara ${displayName}`}
                value={character.voiceName}
                onChange={(e) =>
                  onChange(character.id, {voiceName: e.target.value as GeminiVoiceName})
                }
                className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3 py-2 text-[12.5px] text-zinc-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
              >
                {GEMINI_VOICE_PRESETS.map((preset) => (
                  <option
                    key={preset.name}
                    value={preset.name}
                    className="bg-[#0E1115] text-zinc-100"
                  >
                    {preset.label}
                  </option>
                ))}
              </select>

              {isPlayingAudio ? (
                <button
                  type="button"
                  onClick={onStopVoice}
                  aria-label="Hentikan suara"
                  className="inline-flex h-[38px] items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-[12px] font-medium text-emerald-300 hover:bg-emerald-500/20 shrink-0 cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isLoadingAudio || confirmingTestVoice}
                  onClick={() => setConfirmingTestVoice(true)}
                  title="Tes suara (memakai 1 kuota harian TTS)"
                  className="inline-flex h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3 text-[12px] font-medium text-zinc-200 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  {isLoadingAudio ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  <span>Tes</span>
                </button>
              )}
            </div>

            {confirmingTestVoice && !isPlayingAudio && !isLoadingAudio && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-200">
                <span className="truncate">Pakai 1 kuota harian TTS?</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmingTestVoice(false)}
                    className="rounded-lg px-2 py-1 text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingTestVoice(false);
                      onTestVoice(character);
                    }}
                    className="rounded-lg bg-amber-500/25 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/35 cursor-pointer"
                  >
                    Lanjut
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Progressive Disclosure Footer */}
          <div className="flex items-center justify-between border-t border-white/[0.06] pt-3 text-[12px]">
            <span className="text-zinc-500 tabular-nums truncate">
              {selectedVoice.name}
              {typeof lastDurationSec === 'number'
                ? ` · ${lastDurationSec.toFixed(1)}d`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => setIsDetailOpen(true)}
              className="inline-flex items-center gap-1.5 font-medium text-zinc-300 transition-colors hover:text-indigo-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Atur Detail</span>
            </button>
          </div>
        </div>
      </article>

      {/* Progressive Disclosure Detail Modal */}
      {isDetailOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`char-detail-title-${character.id}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDetailOpen(false);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14171C] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <div>
                <h2
                  id={`char-detail-title-${character.id}`}
                  className="text-[16px] font-semibold text-zinc-100"
                >
                  Detail Karakter: {displayName}
                </h2>
                <p className="text-[12px] text-zinc-400">
                  {selectedVoice.tone} · {selectedVoice.bestFor}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup detail karakter"
                onClick={() => setIsDetailOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Photo & Puppet Preview Controls */}
              <div className="grid gap-4 sm:grid-cols-[170px_minmax(0,1fr)]">
                <div>
                  {isWayangMode && character.wayangSvgText ? (
                    <WayangPreviewCanvas
                      svgText={character.wayangSvgText}
                      isSpeaking={isPlayingAudio}
                      emotionStyle={character.speakingStyle}
                    />
                  ) : isPuppetMode ? (
                    <KurzgesagtPreviewCanvas
                      rig={activePuppetConfig}
                      isSpeaking={isPlayingAudio}
                      emotionStyle={character.speakingStyle}
                    />
                  ) : (
                    <div className="aspect-[4/5] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E1115]">
                      {showImage ? (
                        <img
                          src={character.avatarDataUrl!}
                          alt={`Foto ${displayName}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <UserRound className="h-10 w-10" />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#0E1115] px-3 text-[12.5px] font-medium text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {isWayangMode
                          ? 'Upload / Ganti .SVG'
                          : character.avatarDataUrl
                            ? 'Ganti Foto'
                            : 'Upload Foto'}
                      </span>
                    </button>
                    {(character.avatarDataUrl || character.wayangSvgText) && (
                      <button
                        type="button"
                        onClick={() => {
                          setImageLoadFailed(false);
                          onChange(character.id, {
                            avatarDataUrl: null,
                            avatarFileName: undefined,
                            ...(isWayangMode
                              ? {wayangSvgText: null, wayangRigMeta: null}
                              : {}),
                          });
                        }}
                        className="inline-flex h-9 items-center rounded-xl px-3 text-[12.5px] font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-rose-300 cursor-pointer"
                      >
                        {isWayangMode ? 'Hapus Rig' : 'Hapus Foto'}
                      </button>
                    )}
                  </div>

                  {isWayangMode ? (
                    <div className="space-y-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-[12px] text-emerald-100">
                      {hasWayangRig ? (
                        <>
                          <div className="font-semibold text-emerald-200">
                            Wayang Rig Terdeteksi (Sendi &amp; Lip-Sync Aktif)
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-emerald-100/80">
                            {character.wayangRigMeta?.layerCount || 0} layer aktif ·
                            {character.wayangRigMeta?.hasBlink ? ' Kedip otomatis' : ' Mata statis'} ·
                            {character.wayangRigMeta?.hasLipSync ? ' Lip-sync 3 tahap' : ' Mulut dasar'}
                            {character.wayangRigMeta?.hasFxShock ? ' · FX Kaget' : ''}.
                            Saat berada di sisi kanan video, karakter otomatis dicerminkan menghadap kiri.
                          </p>
                        </>
                      ) : (
                        <p className="text-[11.5px] leading-relaxed text-emerald-100/85">
                          Unggah file <strong>.svg</strong> berformat <code>data-rig=&quot;wayang-v1&quot;</code> (memiliki grup <code>#torso</code>, <code>#head-base</code>, dan pivot <code>data-pivot=&quot;x,y&quot;</code>).
                        </p>
                      )}
                    </div>
                  ) : isPuppetMode ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isGeneratingPuppet}
                          onClick={() => onGeneratePuppet?.(character)}
                          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-[#6366F1] px-3.5 text-[12.5px] font-medium text-white hover:bg-indigo-500 disabled:opacity-60 cursor-pointer"
                        >
                          {isGeneratingPuppet ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isGeneratingPuppet
                              ? 'Membuat...'
                              : character.puppetRig
                                ? 'Buat Ulang Puppet'
                                : 'Buat Puppet Vektor'}
                          </span>
                        </button>
                        {isGeneratingPuppet && onCancelGeneratePuppet && (
                          <button
                            type="button"
                            onClick={() => onCancelGeneratePuppet(character.id)}
                            className="inline-flex min-h-[38px] items-center rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 text-[12.5px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                          >
                            Batal
                          </button>
                        )}
                      </div>
                      <p className="text-[12px] leading-relaxed text-zinc-500">
                        AI menganalisis foto &amp; deskripsi untuk mengisi preset warna, gaya rambut, baju, dan aksesoris secara otomatis. Anda juga bisa mengeditnya manual di bawah ini.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <div className="mb-2 text-[12px] font-medium text-zinc-400">
                        Bentuk tampilan di video
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0E1115] p-1">
                        {DISPLAY_SHAPE_OPTIONS.map((opt) => {
                          const active = character.displayShape === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                onChange(character.id, {
                                  displayShape: opt.value as DisplayShape,
                                })
                              }
                              aria-pressed={active}
                              className={`rounded-lg py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white/[0.12] text-zinc-100'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {opt.label.split(' ')[0]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Manual Parametric Kurzgesagt Appearance Editor */}
              {isPuppetMode && (
                <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#0E1115]/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-zinc-100">
                        Kustomisasi Avatar Kurzgesagt
                      </h3>
                      <p className="text-[11.5px] text-zinc-500">
                        Perubahan langsung tampil di pratinjau tanpa memanggil AI lagi.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-400">
                        Archetype
                      </label>
                      <select
                        value={activePuppetConfig.archetype}
                        onChange={(e) =>
                          updatePuppetConfig({
                            archetype: e.target.value as KurzgesagtArchetype,
                          })
                        }
                        className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-[12.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
                      >
                        {KURZGESAGT_ARCHETYPES.map((opt) => (
                          <option key={opt.value} value={opt.value} className="bg-[#14171C]">
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-zinc-400">
                        Aksesoris
                      </label>
                      <select
                        value={activePuppetConfig.accessory}
                        onChange={(e) =>
                          updatePuppetConfig({
                            accessory: e.target.value as KurzgesagtAccessory,
                          })
                        }
                        className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-[12.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
                      >
                        {KURZGESAGT_ACCESSORIES.map((opt) => (
                          <option key={opt.value} value={opt.value} className="bg-[#14171C]">
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {activePuppetConfig.archetype !== 'bird' &&
                      activePuppetConfig.archetype !== 'robot' && (
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium text-zinc-400">
                            Gaya Rambut / Hijab
                          </label>
                          <select
                            value={activePuppetConfig.hairStyle}
                            onChange={(e) =>
                              updatePuppetConfig({
                                hairStyle: e.target.value as KurzgesagtHairStyle,
                              })
                            }
                            className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-[12.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
                          >
                            {KURZGESAGT_HAIR_STYLES.map((opt) => (
                              <option key={opt.value} value={opt.value} className="bg-[#14171C]">
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                    {activePuppetConfig.archetype !== 'bird' && (
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-zinc-400">
                          Model Baju
                        </label>
                        <select
                          value={activePuppetConfig.outfitStyle}
                          onChange={(e) =>
                            updatePuppetConfig({
                              outfitStyle: e.target.value as KurzgesagtOutfitStyle,
                            })
                          }
                          className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-[12.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
                        >
                          {KURZGESAGT_OUTFIT_STYLES.map((opt) => (
                            <option key={opt.value} value={opt.value} className="bg-[#14171C]">
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {activePuppetConfig.archetype !== 'bird' &&
                      activePuppetConfig.archetype !== 'robot' && (
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium text-zinc-400">
                            Kumis / Jenggot
                          </label>
                          <select
                            value={activePuppetConfig.facialHair}
                            onChange={(e) =>
                              updatePuppetConfig({
                                facialHair: e.target.value as KurzgesagtFacialHair,
                              })
                            }
                            className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-[12.5px] text-zinc-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
                          >
                            {KURZGESAGT_FACIAL_HAIR.map((opt) => (
                              <option key={opt.value} value={opt.value} className="bg-[#14171C]">
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                  </div>

                  {/* Clean Color Pickers */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {(
                      [
                        {
                          key: 'skinColor',
                          label:
                            activePuppetConfig.archetype === 'bird'
                              ? 'Bulu'
                              : activePuppetConfig.archetype === 'robot'
                                ? 'Bodi'
                                : 'Kulit',
                        },
                        {
                          key: 'hairColor',
                          label: activePuppetConfig.archetype === 'bird' ? 'Jambul' : 'Rambut',
                        },
                        {
                          key: 'shirtColor',
                          label: activePuppetConfig.archetype === 'bird' ? 'Perut' : 'Baju',
                        },
                        {key: 'pantsColor', label: 'Celana'},
                        {
                          key: 'accentColor',
                          label: activePuppetConfig.archetype === 'bird' ? 'Paruh' : 'Aksen',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#14171C] px-2.5 py-2 text-[11.5px] text-zinc-300 cursor-pointer hover:border-white/[0.16]"
                      >
                        <input
                          type="color"
                          value={activePuppetConfig[item.key]}
                          onChange={(e) => updatePuppetConfig({[item.key]: e.target.value})}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <span className="truncate">{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Personality */}
              <div>
                <label
                  htmlFor={`detail-trait-${character.id}`}
                  className="mb-1.5 block text-[13px] font-medium text-zinc-200"
                >
                  Sifat &amp; kepribadian
                </label>
                <textarea
                  id={`detail-trait-${character.id}`}
                  rows={3}
                  value={character.personality}
                  onChange={(e) => onChange(character.id, {personality: e.target.value})}
                  placeholder="Misal: Ceria, cerewet, suka bercanda, dan cepat menangkap topik viral."
                  className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Speaking Style */}
              <div>
                <label
                  htmlFor={`detail-style-${character.id}`}
                  className="mb-1.5 block text-[13px] font-medium text-zinc-200"
                >
                  Gaya bicara default
                </label>
                <input
                  id={`detail-style-${character.id}`}
                  type="text"
                  value={character.speakingStyle}
                  onChange={(e) =>
                    onChange(character.id, {speakingStyle: e.target.value})
                  }
                  placeholder="Misal: santai, cepat, penuh semangat"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13.5px] text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Custom Voice Test Sentence */}
              <div>
                <label
                  htmlFor={`detail-line-${character.id}`}
                  className="mb-1.5 block text-[13px] font-medium text-zinc-200"
                >
                  Kalimat tes suara kustom (opsional)
                </label>
                <input
                  id={`detail-line-${character.id}`}
                  type="text"
                  value={character.customTestLine || ''}
                  onChange={(e) =>
                    onChange(character.id, {customTestLine: e.target.value})
                  }
                  placeholder={defaultPreviewLine}
                  maxLength={500}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.08] px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  setIsDetailOpen(false);
                  onDelete(character.id);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-medium text-rose-400 transition-colors hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Hapus Karakter</span>
              </button>
              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                className="min-h-[38px] rounded-xl bg-[#6366F1] px-5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-500 cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
