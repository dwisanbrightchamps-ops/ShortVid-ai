import {useRef, type ChangeEvent} from 'react';
import {Upload, AlertCircle, Layers, Loader2} from 'lucide-react';
import type {Scene, SitcomMood, SitcomPresetId} from '../types/studio';
import {SITCOM_MOOD_OPTIONS} from '../data/storyPresets';
import {
  getSceneSitcomSvgText,
  SITCOM_BACKGROUND_PRESETS,
  type SitcomPresetOption,
} from '../utils/sitcomSvgHelper';

interface SitcomMoodPropsStripProps {
  scene: Scene;
  onChangeMood: (mood: SitcomMood) => void;
  onToggleProps: (showProps: boolean) => void;
}

export function SitcomMoodPropsStrip({
  scene,
  onChangeMood,
  onToggleProps,
}: SitcomMoodPropsStripProps) {
  const mood: SitcomMood = scene.sitcomMood || 'pagi';
  const showProps = scene.sitcomShowProps !== false;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-200">
          <Layers className="h-3 w-3 text-indigo-400" />
          <span>Suasana:</span>
        </span>
        <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#0B0D10]/80 p-0.5 ring-1 ring-white/[0.08]">
          {SITCOM_MOOD_OPTIONS.map((opt) => {
            const active = mood === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeMood(opt.value)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#6366F1] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-[11.5px] font-medium text-zinc-200 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={showProps}
          onChange={(e) => onToggleProps(e.target.checked)}
          className="h-3.5 w-3.5 rounded accent-[#6366F1]"
        />
        <span>Tampilkan Properti / Meja</span>
      </label>
    </div>
  );
}

interface SitcomBgControlsProps {
  scene: Scene;
  isBusy?: boolean;
  loadingPresetId?: SitcomPresetId | null;
  missingPreset?: SitcomPresetOption | null;
  showMoodStrip?: boolean;
  onSelectPreset: (presetId: SitcomPresetId) => void;
  onUploadFile: (file: File, presetIdOverride?: SitcomPresetId) => void;
  onChangeMood: (mood: SitcomMood) => void;
  onToggleProps: (showProps: boolean) => void;
  onUploadError?: (msg: string) => void;
}

const MAX_SVG_BYTES = 5 * 1024 * 1024;

export function SitcomBgControls({
  scene,
  isBusy = false,
  loadingPresetId = null,
  missingPreset = null,
  showMoodStrip = true,
  onSelectPreset,
  onUploadFile,
  onChangeMood,
  onToggleProps,
  onUploadError,
}: SitcomBgControlsProps) {
  const manualSvgInputRef = useRef<HTMLInputElement | null>(null);
  const isSitcomScene = Boolean(getSceneSitcomSvgText(scene));

  const handleManualFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (!isSvg) {
      onUploadError?.('Pilih file latar sitkom berformat .svg.');
      return;
    }
    if (file.size > MAX_SVG_BYTES) {
      onUploadError?.('Ukuran file SVG maksimal 5 MB.');
      return;
    }
    onUploadFile(file, missingPreset?.id);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-[#0E1115]/80 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-400">
          5 Preset Sitkom Overscan (1800×1920)
        </span>
        {isSitcomScene && (
          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
            Sitkom SVG Aktif
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SITCOM_BACKGROUND_PRESETS.map((preset) => {
          const active = scene.sitcomPresetId === preset.id;
          const isLoading = loadingPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={isBusy || Boolean(loadingPresetId)}
              onClick={() => onSelectPreset(preset.id)}
              title={`Muat ${preset.path}`}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                active
                  ? 'border-[#6366F1]/60 bg-[#6366F1]/20 text-indigo-100'
                  : 'border-white/[0.08] bg-[#14171C] text-zinc-300 hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {isLoading && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>{preset.label}</span>
            </button>
          );
        })}
      </div>

      {missingPreset && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-2.5 py-2 text-[11.5px] text-amber-200">
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="leading-snug">
              File <span className="font-mono text-amber-100">{missingPreset.fileName}</span> belum ada di{' '}
              <span className="font-mono text-amber-100">public/backgrounds/</span>.
            </span>
          </div>
          <input
            ref={manualSvgInputRef}
            type="file"
            accept="image/svg+xml,.svg"
            onChange={handleManualFile}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => manualSvgInputRef.current?.click()}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 text-[11px] font-semibold text-amber-100 transition-colors hover:bg-amber-500/30 cursor-pointer"
          >
            <Upload className="h-3 w-3" />
            <span>Upload SVG</span>
          </button>
        </div>
      )}

      {showMoodStrip && isSitcomScene && (
        <SitcomMoodPropsStrip
          scene={scene}
          onChangeMood={onChangeMood}
          onToggleProps={onToggleProps}
        />
      )}
    </div>
  );
}
