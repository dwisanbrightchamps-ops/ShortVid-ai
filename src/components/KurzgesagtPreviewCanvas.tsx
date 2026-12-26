import {useEffect, useRef, useState} from 'react';
import type {CharacterGesture, KurzgesagtConfig} from '../types/studio';
import {drawKurzgesagtPuppet} from '../utils/kurzgesagtRenderer';

interface KurzgesagtPreviewCanvasProps {
  rig: KurzgesagtConfig;
  isSpeaking?: boolean;
  emotionStyle?: string;
  compact?: boolean;
}

const PREVIEW_GESTURES: Array<{value: CharacterGesture; label: string}> = [
  {value: 'wave', label: 'Sapa'},
  {value: 'explain', label: 'Jelaskan'},
  {value: 'point', label: 'Tunjuk'},
  {value: 'cheer', label: 'Sorak'},
  {value: 'shrug', label: 'Bingung'},
  {value: 'panic', label: 'Panik'},
];

export function KurzgesagtPreviewCanvas({
  rig,
  isSpeaking = false,
  emotionStyle,
  compact = false,
}: KurzgesagtPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [previewGesture, setPreviewGesture] = useState<CharacterGesture>('wave');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let isIntersecting = true;
    let isPageVisible = document.visibilityState !== 'hidden';
    let cachedGrad: CanvasGradient | null = null;
    let cachedW = 0;
    let cachedH = 0;
    const startTs = performance.now();

    const stars = [
      [44, 52, 2.0],
      [270, 68, 1.6],
      [66, 146, 1.4],
      [258, 198, 1.8],
      [34, 290, 1.4],
      [282, 316, 1.6],
    ];

    const getBgGrad = () => {
      if (!cachedGrad || cachedW !== canvas.width || cachedH !== canvas.height) {
        cachedW = canvas.width;
        cachedH = canvas.height;
        cachedGrad = ctx.createRadialGradient(
          cachedW / 2,
          cachedH * 0.45,
          18,
          cachedW / 2,
          cachedH * 0.5,
          cachedW * 0.72,
        );
        cachedGrad.addColorStop(0, 'rgba(99, 102, 241, 0.22)');
        cachedGrad.addColorStop(0.65, 'rgba(20, 23, 28, 0.85)');
        cachedGrad.addColorStop(1, '#0E1115');
      }
      return cachedGrad;
    };

    const drawSingleFrame = (now: number) => {
      const timeSec = (now - startTs) / 1000;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = getBgGrad();
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      stars.forEach(([sx, sy, sr], idx) => {
        const pulse = 0.45 + Math.sin(timeSec * 2.2 + idx * 1.7) * 0.45;
        ctx.globalAlpha = pulse;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      const syntheticRms = isSpeaking
        ? Math.max(
            0.12,
            Math.min(
              0.88,
              0.42 + 0.35 * Math.sin(timeSec * 14.5) + 0.16 * Math.sin(timeSec * 23),
            ),
          )
        : 0;

      drawKurzgesagtPuppet(ctx, {
        rig,
        timeSec,
        gesture: previewGesture,
        emotionStyle:
          emotionStyle ||
          (previewGesture === 'panic' ? 'shocked' : isSpeaking ? 'happy' : 'neutral'),
        isSpeaking,
        rmsAmplitude: syntheticRms,
        anchorX: canvas.width / 2,
        baseY: 368,
        targetHeight: 332,
        showSpeakerLabel: false,
        dimmed: false,
      });
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const drawLoop = (now: number) => {
      drawSingleFrame(now);
      if (isIntersecting && isPageVisible) {
        rafId = window.requestAnimationFrame(drawLoop);
      } else {
        rafId = null;
      }
    };

    const syncLoop = () => {
      if (isIntersecting && isPageVisible) {
        if (rafId === null) {
          rafId = window.requestAnimationFrame(drawLoop);
        }
      } else {
        stopLoop();
      }
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isIntersecting = entries[0]?.isIntersecting ?? true;
              syncLoop();
            },
            {threshold: 0.05},
          )
        : null;
    observer?.observe(canvas);

    const handleVisibility = () => {
      isPageVisible = document.visibilityState !== 'hidden';
      syncLoop();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    drawSingleFrame(startTs);
    syncLoop();

    return () => {
      stopLoop();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [rig, previewGesture, isSpeaking, emotionStyle]);

  if (compact) {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-xl bg-[#0E1115]">
        <canvas
          ref={canvasRef}
          width={320}
          height={400}
          className="block h-full w-full object-contain"
          aria-label="Pratinjau animasi Kurzgesagt Avatar"
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative mx-auto flex aspect-[4/5] h-[220px] items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E1115]">
        <canvas
          ref={canvasRef}
          width={320}
          height={400}
          className="block h-full w-full"
          aria-label="Pratinjau animasi Kurzgesagt Avatar"
        />
      </div>

      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Tes gestur puppet">
        {PREVIEW_GESTURES.map((g) => {
          const active = previewGesture === g.value;
          return (
            <button
              key={g.value}
              type="button"
              onClick={() => setPreviewGesture(g.value)}
              aria-pressed={active}
              className={`rounded-lg px-2 py-1.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#6366F1] text-white'
                  : 'bg-[#0E1115] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              {g.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
