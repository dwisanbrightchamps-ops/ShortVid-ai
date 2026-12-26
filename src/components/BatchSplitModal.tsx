import {useEffect, useMemo, useRef, useState} from 'react';
import {
  X,
  Scissors,
  Play,
  Square,
  RefreshCw,
  Check,
  AlertTriangle,
} from 'lucide-react';
import type {CompletedBatchArtifact} from '../utils/ttsQueueManager';
import {
  extractWaveformPeaks,
  sliceAudioBuffer,
  splitAudioBySilence,
} from '../utils/audioSplitter';
import {playAudioBuffer, stopActiveAudio} from '../utils/audioHelper';

interface BatchSplitModalProps {
  artifact: CompletedBatchArtifact;
  onApply: (slices: Array<{itemIndex: number; buffer: AudioBuffer}>) => void;
  onClose: () => void;
}

const SLICE_COLORS = [
  'rgba(139, 92, 246, 0.24)',
  'rgba(34, 211, 238, 0.22)',
  'rgba(250, 204, 21, 0.20)',
  'rgba(163, 230, 53, 0.20)',
  'rgba(244, 114, 182, 0.20)',
];

export function BatchSplitModal({artifact, onApply, onClose}: BatchSplitModalProps) {
  const {group, buffer, model, fallbackUsed} = artifact;
  const totalDuration = buffer.duration;
  const lineCount = group.items.length;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rmsThreshold, setRmsThreshold] = useState(0.015);
  const [minSilenceMs, setMinSilenceMs] = useState(250);
  const [playingSliceIdx, setPlayingSliceIdx] = useState<number | null>(null);

  const lineWeights = useMemo(
    () => group.items.map((it) => Math.max(4, (it.line.text || it.line.displayText).length)),
    [group.items],
  );

  const initialAnalysis = useMemo(
    () =>
      splitAudioBySilence(buffer, lineCount, {
        rmsThreshold: 0.015,
        minSilenceMs: 250,
        lineWeights,
      }),
    [buffer, lineCount, lineWeights],
  );

  const [splitPoints, setSplitPoints] = useState<number[]>(initialAnalysis.splitPointsSec);
  const [usedFallback, setUsedFallback] = useState(initialAnalysis.usedProportionalFallback);
  const [silenceCount, setSilenceCount] = useState(initialAnalysis.detectedSilences.length);

  const peaks = useMemo(() => extractWaveformPeaks(buffer, 180), [buffer]);

  // Draw waveform + slice zones + split marker lines
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#0E1115';
    ctx.fillRect(0, 0, w, h);

    // Draw colored regions per dialogue slice
    const boundaries = [0, ...splitPoints, totalDuration];
    for (let i = 0; i < boundaries.length - 1; i += 1) {
      const x1 = (boundaries[i] / totalDuration) * w;
      const x2 = (boundaries[i + 1] / totalDuration) * w;
      ctx.fillStyle = SLICE_COLORS[i % SLICE_COLORS.length];
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), h);
    }

    // Center axis
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Waveform bars
    const barW = w / peaks.length;
    peaks.forEach((p, idx) => {
      const bh = Math.max(3, p * (h * 0.82));
      const x = idx * barW;
      const y = (h - bh) / 2;
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(x + 0.5, y, Math.max(1, barW - 1.5), bh);
    });

    // Split marker lines & handle badges
    splitPoints.forEach((pt, idx) => {
      const x = (pt / totalDuration) * w;
      ctx.strokeStyle = '#6366F1';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = '#6366F1';
      ctx.beginPath();
      ctx.arc(x, 12, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), x, 12.5);
    });
  }, [peaks, splitPoints, totalDuration]);

  useEffect(() => {
    return () => {
      stopActiveAudio();
    };
  }, []);

  const handleRedetect = () => {
    const res = splitAudioBySilence(buffer, lineCount, {
      rmsThreshold,
      minSilenceMs,
      lineWeights,
    });
    setSplitPoints(res.splitPointsSec);
    setUsedFallback(res.usedProportionalFallback);
    setSilenceCount(res.detectedSilences.length);
  };

  const handlePointChange = (idx: number, rawVal: number) => {
    setSplitPoints((prev) => {
      const copy = [...prev];
      const minAllowed = idx === 0 ? 0.15 : copy[idx - 1] + 0.15;
      const maxAllowed =
        idx === copy.length - 1 ? totalDuration - 0.15 : copy[idx + 1] - 0.15;
      copy[idx] = Number(Math.max(minAllowed, Math.min(maxAllowed, rawVal)).toFixed(2));
      return copy;
    });
  };

  const getSliceRange = (idx: number): [number, number] => {
    const start = idx === 0 ? 0 : splitPoints[idx - 1];
    const end = idx === lineCount - 1 ? totalDuration : splitPoints[idx];
    return [start, Math.max(start + 0.05, end)];
  };

  const handlePlaySlice = async (idx: number) => {
    if (playingSliceIdx === idx) {
      stopActiveAudio();
      setPlayingSliceIdx(null);
      return;
    }
    const [start, end] = getSliceRange(idx);
    const slice = sliceAudioBuffer(buffer, start, end, true);
    setPlayingSliceIdx(idx);
    await playAudioBuffer(slice, () => {
      setPlayingSliceIdx((curr) => (curr === idx ? null : curr));
    });
  };

  const handleConfirm = () => {
    stopActiveAudio();
    const slices = group.items.map((_item, idx) => {
      const [start, end] = getSliceRange(idx);
      return {
        itemIndex: idx,
        buffer: sliceAudioBuffer(buffer, start, end, true),
      };
    });
    onApply(slices);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-split-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14171C] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-6 py-4">
          <div>
            <h2
              id="batch-split-title"
              className="flex items-center gap-2 text-[15.5px] font-semibold text-zinc-100"
            >
              <Scissors className="h-4 w-4 text-[#818CF8]" />
              <span>Potong Audio Batch: {group.label}</span>
            </h2>
            <p className="mt-1 text-[12px] text-zinc-400">
              Total durasi{' '}
              <span className="font-mono text-zinc-200">{totalDuration.toFixed(2)} dtk</span>
              {' · '}model{' '}
              <span className="font-mono text-zinc-300">{model}</span>
              {fallbackUsed ? ' (auto-fallback 429)' : ''}
              {' · '}
              <span>{silenceCount} jeda sunyi terdeteksi</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopActiveAudio();
              onClose();
            }}
            aria-label="Tutup modal pemotong audio"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {usedFallback && lineCount > 1 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-[12px] text-amber-200 ring-1 ring-inset ring-amber-500/20">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                Jeda sunyi yang terdeteksi kurang dari jumlah potongan ({silenceCount}/
                {lineCount - 1}). Geser slider titik potong di bawah bila ada kalimat yang
                terpotong kurang pas.
              </span>
            </div>
          )}

          {/* Waveform Display */}
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E1115] p-2">
            <canvas
              ref={canvasRef}
              width={720}
              height={118}
              className="block h-[118px] w-full rounded-lg"
            />
          </div>

          {/* Silence Detection Tuning Controls */}
          {lineCount > 1 && (
            <div className="grid gap-4 rounded-xl border border-white/[0.06] bg-[#0E1115] p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div>
                <div className="mb-1.5 flex justify-between text-[11.5px] text-zinc-400">
                  <span>Ambang sunyi (RMS)</span>
                  <span className="font-mono text-zinc-200">{rmsThreshold.toFixed(3)}</span>
                </div>
                <input
                  type="range"
                  min={0.005}
                  max={0.06}
                  step={0.001}
                  value={rmsThreshold}
                  onChange={(e) => setRmsThreshold(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded bg-white/10 accent-[#6366F1]"
                />
              </div>
              <div>
                <div className="mb-1.5 flex justify-between text-[11.5px] text-zinc-400">
                  <span>Durasi sunyi minimal</span>
                  <span className="font-mono text-zinc-200">{minSilenceMs} ms</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={600}
                  step={10}
                  value={minSilenceMs}
                  onChange={(e) => setMinSilenceMs(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded bg-white/10 accent-[#6366F1]"
                />
              </div>
              <button
                type="button"
                onClick={handleRedetect}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#14171C] px-3.5 text-[12px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Deteksi Ulang</span>
              </button>
            </div>
          )}

          {/* Individual Split Point Sliders */}
          {splitPoints.length > 0 && (
            <div className="space-y-2">
              <div className="text-[12px] font-medium text-zinc-400">
                Penyesuaian titik potong manual (detik)
              </div>
              {splitPoints.map((pt, idx) => (
                <div
                  key={`split-${idx}`}
                  className="flex items-center gap-3 rounded-xl bg-[#0E1115] px-3.5 py-2.5 ring-1 ring-white/[0.06]"
                >
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#6366F1] font-mono text-[10px] font-semibold text-white">
                    {idx + 1}
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={Math.max(0.2, totalDuration - 0.05)}
                    step={0.02}
                    value={pt}
                    onChange={(e) => handlePointChange(idx, Number(e.target.value))}
                    aria-label={`Titik potong ${idx + 1}`}
                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded bg-white/10 accent-[#6366F1]"
                  />
                  <span className="w-16 text-right font-mono text-[11.5px] tabular-nums text-zinc-200">
                    {pt.toFixed(2)}s
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Preview Slice List */}
          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E1115]">
            {group.items.map((item, idx) => {
              const [start, end] = getSliceRange(idx);
              const isPlaying = playingSliceIdx === idx;
              return (
                <div
                  key={item.line.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-500">
                      <span className="font-sans font-medium text-zinc-200">
                        {item.speaker.name || 'Karakter'}
                      </span>
                      <span>
                        {start.toFixed(2)}s – {end.toFixed(2)}s ({(end - start).toFixed(2)}s)
                      </span>
                    </div>
                    <p className="truncate text-[13px] text-zinc-300">
                      {item.line.displayText || item.line.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePlaySlice(idx)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                      isPlaying
                        ? 'bg-[#6366F1]/20 text-indigo-200 ring-1 ring-[#6366F1]/40'
                        : 'border border-white/[0.08] bg-[#14171C] text-zinc-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    {isPlaying ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        <span>Dengar</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/[0.06] bg-[#14171C] px-6 py-4">
          <button
            type="button"
            onClick={() => {
              stopActiveAudio();
              onClose();
            }}
            className="inline-flex h-10 items-center rounded-xl border border-white/[0.08] bg-[#0E1115] px-4 text-[13px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] cursor-pointer"
          >
            Lewati (Tetap Tersimpan)
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#6366F1] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>Simpan Semua Klip</span>
          </button>
        </div>
      </div>
    </div>
  );
}
