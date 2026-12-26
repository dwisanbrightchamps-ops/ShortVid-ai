import {useEffect, useRef, useState} from 'react';
import {Loader2} from 'lucide-react';
import type {CharacterGesture} from '../types/studio';
import {
  getCachedWayangRig,
  preloadWayangRig,
  renderWayangPuppet,
  type WayangParsedRig,
} from '../utils/wayangSvgRig';

interface WayangPreviewCanvasProps {
  svgText: string;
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

export function WayangPreviewCanvas({
  svgText,
  isSpeaking = false,
  emotionStyle,
  compact = false,
}: WayangPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rig, setRig] = useState<WayangParsedRig | null>(() => {
    const c = getCachedWayangRig(svgText);
    return c?.ready ? c : null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const c = getCachedWayangRig(svgText);
    return !c || !c.ready;
  });
  const [previewGesture, setPreviewGesture] = useState<CharacterGesture>('wave');

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedWayangRig(svgText);
    if (cached?.ready) {
      setRig(cached);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    preloadWayangRig(svgText).then((loaded) => {
      if (!cancelled) {
        setRig(loaded);
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [svgText]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !rig) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let isIntersecting = true;
    let isPageVisible = document.visibilityState !== 'hidden';
    let cachedGrad: CanvasGradient | null = null;
    let cachedW = 0;
    let cachedH = 0;
    const startTs = performance.now();

    const getBgGrad = () => {
      if (!cachedGrad || cachedW !== canvas.width || cachedH !== canvas.height) {
        cachedW = canvas.width;
        cachedH = canvas.height;
        cachedGrad = ctx.createRadialGradient(
          cachedW / 2,
          cachedH * 0.48,
          16,
          cachedW / 2,
          cachedH * 0.5,
          cachedW * 0.72,
        );
        cachedGrad.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
        cachedGrad.addColorStop(0.65, 'rgba(20, 23, 28, 0.88)');
        cachedGrad.addColorStop(1, '#0E1115');
      }
      return cachedGrad;
    };

    const drawSingleFrame = (now: number) => {
      const timeSec = (now - startTs) / 1000;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = getBgGrad();
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Simulate speech lip-sync when playing voice OR during 'explain' preview so user sees 3-stage lip-sync live!
      const activeSpeaking = isSpeaking || (!compact && previewGesture === 'explain');
      const syntheticAmp = activeSpeaking
        ? Math.max(
            0.03,
            Math.min(
              0.42,
              0.18 + 0.17 * Math.sin(timeSec * 12.0) + 0.08 * Math.sin(timeSec * 21.5),
            ),
          )
        : 0;

      renderWayangPuppet(ctx, {
        rig,
        timeSec,
        gesture: previewGesture,
        emotionStyle:
          emotionStyle ||
          (previewGesture === 'panic' ? 'kaget shock' : activeSpeaking ? 'happy' : 'neutral'),
        isSpeaking: activeSpeaking,
        rmsAmplitude: syntheticAmp,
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

    // Draw initial frame immediately and kick off loop if visible
    drawSingleFrame(startTs);
    syncLoop();

    return () => {
      stopLoop();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [rig, previewGesture, isSpeaking, emotionStyle, compact]);

  if (compact) {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-xl bg-[#0E1115]">
        <canvas
          ref={canvasRef}
          width={320}
          height={400}
          className="block h-full w-full object-contain"
          aria-label="Pratinjau animasi Wayang SVG Rig"
        />
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0E1115]/80">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          </div>
        )}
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
          aria-label="Pratinjau animasi Wayang SVG Rig"
        />
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0E1115]/80">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Tes gestur wayang">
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
                  ? 'bg-emerald-600 text-white'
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
