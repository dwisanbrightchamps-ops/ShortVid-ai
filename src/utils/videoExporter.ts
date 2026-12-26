import type {
  Character,
  ExportResolution,
  ExportSettings,
  ProjectStoryboard,
} from '../types/studio';
import type {ComputedTimeline} from './timelineBuilder';
import {
  drawFallbackVibeGradient,
  renderFrameAtTime,
  type DrawableImage,
} from './videoCanvasRenderer';
import {loadSvgAsImage} from './svgHelper';
import {preloadWayangRig} from './wayangSvgRig';
import {
  getSceneSitcomSvgText,
  preloadSitcomLayers,
  type SitcomBakedLayers,
} from './sitcomSvgHelper';

export const EXPORT_FPS = 30;
export const EXPORT_FRAME_INTERVAL_MS = 1000 / EXPORT_FPS; // ~33.33ms

export interface ExportResolutionPreset {
  value: ExportResolution;
  width: number;
  height: number;
  videoBitrate: number;
  label: string;
  shortLabel: string;
  bitrateLabel: string;
}

export const EXPORT_RESOLUTION_PRESETS: Record<
  ExportResolution,
  ExportResolutionPreset
> = {
  '720p': {
    value: '720p',
    width: 720,
    height: 1280,
    videoBitrate: 2_800_000,
    label: '720x1280 (Cepat & Anti-Lag - Rekomendasi)',
    shortLabel: '720×1280',
    bitrateLabel: '2.8 Mbps',
  },
  '1080p': {
    value: '1080p',
    width: 1080,
    height: 1920,
    videoBitrate: 4_500_000,
    label: '1080x1920 (Full HD)',
    shortLabel: '1080×1920',
    bitrateLabel: '4.5 Mbps',
  },
};

export interface SupportedCodec {
  mimeType: string;
  extension: 'mp4' | 'webm';
  label: string;
}

export interface ExportProgress {
  elapsedSec: number;
  totalSec: number;
  percent: number;
  remainingSec: number;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  fileName: string;
  durationSec: number;
  sizeBytes: number;
  codecLabel: string;
  resolutionLabel: string;
}

const CODEC_CANDIDATES: SupportedCodec[] = [
  {
    // Baseline H.264 has zero B-frame reorder buffer delay, preventing frozen tails in Chromium MP4 muxing
    mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    extension: 'mp4',
    label: 'MP4 (H.264 Baseline / AAC)',
  },
  {
    mimeType: 'video/mp4;codecs=avc1,mp4a.40.2',
    extension: 'mp4',
    label: 'MP4 (H.264 / AAC)',
  },
  {
    mimeType: 'video/mp4',
    extension: 'mp4',
    label: 'MP4',
  },
  {
    // Prefer VP8 over VP9 for software WebM encoding so laptops don't fall behind real-time after 30s+
    mimeType: 'video/webm;codecs=vp8,opus',
    extension: 'webm',
    label: 'WebM (VP8 / Opus)',
  },
  {
    mimeType: 'video/webm;codecs=vp9,opus',
    extension: 'webm',
    label: 'WebM (VP9 / Opus)',
  },
  {
    mimeType: 'video/webm',
    extension: 'webm',
    label: 'WebM',
  },
];

export function pickBestExportCodec(): SupportedCodec {
  if (typeof MediaRecorder === 'undefined') {
    return {
      mimeType: 'video/webm',
      extension: 'webm',
      label: 'WebM',
    };
  }
  for (const candidate of CODEC_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // continue trying fallbacks
    }
  }
  return {
    mimeType: 'video/webm',
    extension: 'webm',
    label: 'WebM (default browser)',
  };
}

export function buildExportFileName(title: string, ext: 'mp4' | 'webm'): string {
  const safeSlug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return `${safeSlug || 'shortcast-video'}.${ext}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cloneAudioBufferForContext(
  targetCtx: AudioContext,
  sourceBuffer: AudioBuffer,
): AudioBuffer | null {
  if (!sourceBuffer || sourceBuffer.numberOfChannels <= 0 || sourceBuffer.length <= 0) {
    return null;
  }
  const copy = targetCtx.createBuffer(
    sourceBuffer.numberOfChannels,
    sourceBuffer.length,
    sourceBuffer.sampleRate,
  );
  for (let ch = 0; ch < sourceBuffer.numberOfChannels; ch += 1) {
    copy.copyToChannel(sourceBuffer.getChannelData(ch), ch);
  }
  return copy;
}

/**
 * Creates a lightweight inline Blob Web Worker timer that keeps firing every ~33.3ms
 * without being throttled like requestAnimationFrame after 30s or in background frames.
 */
function createInlineTimerWorker(intervalMs: number): {
  worker: Worker;
  blobUrl: string;
} {
  const code = `
    let timerId = null;
    self.onmessage = function(e) {
      if (e.data === 'start') {
        if (timerId !== null) clearInterval(timerId);
        timerId = setInterval(function() { self.postMessage('tick'); }, ${Math.round(intervalMs * 100) / 100});
      } else if (e.data === 'stop') {
        if (timerId !== null) {
          clearInterval(timerId);
          timerId = null;
        }
      }
    };
  `;
  const blob = new Blob([code], {type: 'application/javascript'});
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);
  return {worker, blobUrl};
}

/**
 * Bakes a regular (non-Sitcom) background proportionally at target height
 * so wide images keep their horizontal overscan wings for Smart Camera panning.
 */
function bakeImageProportionalToCanvas(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
): HTMLCanvasElement {
  const natW = img.naturalWidth || img.width || targetWidth;
  const natH = img.naturalHeight || img.height || targetHeight;
  const scale = Math.max(targetWidth / natW, targetHeight / natH);
  const drawW = Math.min(Math.round(targetWidth * 2.5), Math.max(targetWidth, Math.round(natW * scale)));
  const drawH = Math.min(Math.round(targetHeight * 1.6), Math.max(targetHeight, Math.round(natH * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = drawW;
  canvas.height = drawH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const dx = (drawW - natW * scale) / 2;
    const dy = (drawH - natH * scale) / 2;
    ctx.drawImage(img, dx, dy, natW * scale, natH * scale);
  }
  return canvas;
}

function bakeAvatarToCanvas(img: HTMLImageElement, maxSide = 640): HTMLCanvasElement | HTMLImageElement {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return img;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return img;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

export interface ExportVideoParams {
  storyboard: ProjectStoryboard;
  characters: Character[];
  timeline: ComputedTimeline;
  settings: ExportSettings;
  bgmBuffer?: AudioBuffer | null;
  mirrorCanvas?: HTMLCanvasElement | null;
  signal?: AbortSignal;
  onProgress: (progress: ExportProgress) => void;
}

/**
 * 100% client-side anti-lag video exporter using:
 * - Pre-baked offscreen background & SVG bitmap canvases
 * - Manual frame captureStream(0) + track.requestFrame()
 * - Inline Blob Web Worker ~33.3ms pacing synced to AudioContext.currentTime
 * - MediaRecorder timeslice=1000ms for smooth 30s-60s+ exports
 */
export async function exportVideoFromTimeline(
  params: ExportVideoParams,
): Promise<ExportResult> {
  const {
    storyboard,
    characters,
    timeline,
    settings,
    bgmBuffer,
    mirrorCanvas,
    signal,
    onProgress,
  } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Browser ini belum mendukung perekaman video MediaRecorder. Gunakan Chrome, Edge, atau Safari versi terbaru.',
    );
  }

  // Compute exact total duration from the very last dialogue line AND actual decoded AudioBuffer length
  const lastLineEnd = timeline.lines.reduce((maxEnd, item) => {
    const audioEnd =
      item.audioBuffer && Number.isFinite(item.audioBuffer.duration)
        ? item.startTime + item.audioBuffer.duration
        : item.endTime;
    return Math.max(maxEnd, item.endTime, audioEnd);
  }, 0);
  const totalDuration = Math.max(timeline.totalDuration, lastLineEnd);

  if (totalDuration <= 0.1) {
    throw new Error('Durasi timeline kosong. Tambahkan dialog terlebih dahulu.');
  }

  const resPreset =
    EXPORT_RESOLUTION_PRESETS[settings.exportResolution] ||
    EXPORT_RESOLUTION_PRESETS['720p'];
  const codec = pickBestExportCodec();

  // Track disposable offscreen canvases so memory is released cleanly after export/cancel
  const disposableCanvases: HTMLCanvasElement[] = [];

  // 1. Preload all background & avatar images + Wayang rigs + Sitcom Overscan SVG layers
  const rawImageMap = new Map<string, HTMLImageElement>();
  const avatarDrawableMap = new Map<string, DrawableImage>();
  const bakedBackgroundMap = new Map<string, HTMLCanvasElement>();
  const bakedUrlBgCache = new Map<string, HTMLCanvasElement>();
  const sitcomLayersMap = new Map<string, SitcomBakedLayers>();

  const bgUrls = new Set<string>();
  const sitcomScenes = storyboard.scenes
    .map((scene) => ({scene, svgText: getSceneSitcomSvgText(scene)}))
    .filter((entry): entry is {scene: typeof entry.scene; svgText: string} =>
      Boolean(entry.svgText),
    );
  const sitcomSceneIds = new Set(sitcomScenes.map((e) => e.scene.id));

  storyboard.scenes.forEach((s) => {
    if (s.backgroundUrl && !sitcomSceneIds.has(s.id)) {
      bgUrls.add(s.backgroundUrl);
    }
  });
  const avatarUrls = new Set<string>();
  characters.forEach((c) => {
    if (c.avatarDataUrl) avatarUrls.add(c.avatarDataUrl);
  });
  const allUrls = new Set<string>([...bgUrls, ...avatarUrls]);

  const wayangChars = characters.filter(
    (c) => c.animationMode === 'wayang-svg' && c.wayangSvgText,
  );

  await Promise.allSettled([
    ...Array.from(allUrls).map(async (url) => {
      const img = await loadSvgAsImage(url);
      rawImageMap.set(url, img);
    }),
    ...wayangChars.map((char) =>
      char.wayangSvgText ? preloadWayangRig(char.wayangSvgText) : Promise.resolve(null),
    ),
    ...sitcomScenes.map(async ({scene, svgText}) => {
      const baked = await preloadSitcomLayers(
        svgText,
        scene.sitcomMood || 'pagi',
        scene.sitcomShowProps !== false,
        resPreset.height,
      );
      if (baked) {
        sitcomLayersMap.set(scene.id, baked);
      }
    }),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Render dibatalkan.', 'AbortError');
  }

  // 2. Pre-bake non-Sitcom scene backgrounds proportionally to preserve overscan wings
  let fallbackBgCanvas: HTMLCanvasElement | null = null;
  for (const scene of storyboard.scenes) {
    if (sitcomLayersMap.has(scene.id)) continue;
    const url = scene.backgroundUrl;
    if (url && rawImageMap.has(url)) {
      let baked = bakedUrlBgCache.get(url);
      if (!baked) {
        baked = bakeImageProportionalToCanvas(
          rawImageMap.get(url)!,
          resPreset.width,
          resPreset.height,
        );
        bakedUrlBgCache.set(url, baked);
        disposableCanvases.push(baked);
      }
      bakedBackgroundMap.set(scene.id, baked);
    } else {
      if (!fallbackBgCanvas) {
        fallbackBgCanvas = document.createElement('canvas');
        fallbackBgCanvas.width = resPreset.width;
        fallbackBgCanvas.height = resPreset.height;
        const fctx = fallbackBgCanvas.getContext('2d');
        if (fctx) {
          drawFallbackVibeGradient(
            fctx,
            storyboard.visualVibe,
            resPreset.width,
            resPreset.height,
          );
        }
        disposableCanvases.push(fallbackBgCanvas);
      }
      bakedBackgroundMap.set(scene.id, fallbackBgCanvas);
    }
  }

  // Pre-bake character avatars to compact bitmap canvases so SVG/large photos blit cleanly
  for (const url of avatarUrls) {
    const raw = rawImageMap.get(url);
    if (!raw) continue;
    const baked = bakeAvatarToCanvas(raw, resPreset.value === '720p' ? 512 : 680);
    avatarDrawableMap.set(url, baked);
    if (baked instanceof HTMLCanvasElement) {
      disposableCanvases.push(baked);
    }
  }

  // 3. Create main offscreen render canvas at selected resolution
  const offscreen = document.createElement('canvas');
  offscreen.width = resPreset.width;
  offscreen.height = resPreset.height;
  disposableCanvases.push(offscreen);
  const ctx = offscreen.getContext('2d', {alpha: false});
  if (!ctx) {
    disposableCanvases.forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
    throw new Error('Gagal membuat konteks HTML5 Canvas 2D.');
  }

  const charMap = new Map(characters.map((c) => [c.id, c]));
  const renderOptions = {
    timeline,
    storyboard,
    characters,
    charMap,
    imageMap: avatarDrawableMap,
    bakedBackgroundMap,
    sitcomLayersMap,
    enableParticles: settings.enableParticles,
    previewQuality: 'high' as const,
    hideSubtitles: Boolean(settings.hideSubtitlesOnExport),
    subtitlePosition: settings.subtitlePosition,
    subtitleHighlight: settings.subtitleHighlight,
    outputWidth: resPreset.width,
    outputHeight: resPreset.height,
  };

  // Paint initial frame 0 before starting captureStream
  renderFrameAtTime(ctx, 0, renderOptions);

  const canvasStream = offscreen.captureStream(0);
  let videoStreamTrack = canvasStream.getVideoTracks()[0] as
    | (MediaStreamTrack & {requestFrame?: () => void})
    | undefined;
  const usesManualRequestFrame = typeof videoStreamTrack?.requestFrame === 'function';
  const activeCanvasStream = usesManualRequestFrame
    ? canvasStream
    : (() => {
        canvasStream.getTracks().forEach((t) => t.stop());
        return offscreen.captureStream(EXPORT_FPS);
      })();
  if (!usesManualRequestFrame) {
    videoStreamTrack = activeCanvasStream.getVideoTracks()[0] as
      | (MediaStreamTrack & {requestFrame?: () => void})
      | undefined;
  }

  // 4. Create dedicated AudioContext for clean isolated audio mixing
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
  const exportAudioCtx = new AudioCtx();
  if (exportAudioCtx.state === 'suspended') {
    await exportAudioCtx.resume();
  }

  const dest = exportAudioCtx.createMediaStreamDestination();
  const monitorGain = exportAudioCtx.createGain();
  monitorGain.gain.value = settings.monitorAudioDuringExport ? 1.0 : 0.0;
  monitorGain.connect(exportAudioCtx.destination);

  const masterGain = exportAudioCtx.createGain();
  masterGain.gain.value = 1.0;
  masterGain.connect(dest);
  masterGain.connect(monitorGain);

  const voiceGain = exportAudioCtx.createGain();
  voiceGain.gain.value = Math.max(0, Math.min(1.5, settings.voiceVolume));
  voiceGain.connect(masterGain);

  const activeSources: AudioBufferSourceNode[] = [];

  // 5. Combine video + mixed audio into one MediaStream and initialize MediaRecorder BEFORE scheduling audio
  const combinedStream = new MediaStream([
    ...activeCanvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const chunks: BlobPart[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, {
      mimeType: codec.mimeType,
      videoBitsPerSecond: resPreset.videoBitrate,
      audioBitsPerSecond: 128_000,
    });
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  // 6. Create inline Blob Web Worker timer (~33.3ms) so frame pacing never throttles after 30s
  const {worker, blobUrl: workerBlobUrl} = createInlineTimerWorker(
    EXPORT_FRAME_INTERVAL_MS,
  );

  let flushTimerId: number | null = null;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (flushTimerId !== null) {
      window.clearTimeout(flushTimerId);
      flushTimerId = null;
    }
    try {
      worker.postMessage('stop');
      worker.terminate();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(workerBlobUrl);

    activeSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already ended
      }
    });
    activeCanvasStream.getTracks().forEach((t) => t.stop());
    dest.stream.getTracks().forEach((t) => t.stop());
    void exportAudioCtx.close().catch(() => {});

    bakedBackgroundMap.clear();
    bakedUrlBgCache.clear();
    avatarDrawableMap.clear();
    rawImageMap.clear();
    disposableCanvases.forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
    disposableCanvases.length = 0;
  };

  const scheduleAudioTimeline = (exportStartTime: number) => {
    for (const item of timeline.lines) {
      if (!item.audioBuffer) continue;
      const cloned = cloneAudioBufferForContext(exportAudioCtx, item.audioBuffer);
      if (!cloned) continue;
      const source = exportAudioCtx.createBufferSource();
      source.buffer = cloned;
      source.connect(voiceGain);
      source.start(exportStartTime + item.startTime);
      activeSources.push(source);
    }

    if (bgmBuffer && settings.bgmVolume > 0.001) {
      const clonedBgm = cloneAudioBufferForContext(exportAudioCtx, bgmBuffer);
      if (!clonedBgm) return;
      const bgmDuckGain = exportAudioCtx.createGain();
      const bgmFadeGain = exportAudioCtx.createGain();
      const baseVol = Math.max(0, Math.min(1, settings.bgmVolume));
      const duckVol = Math.max(0.01, baseVol * 0.3);

      bgmDuckGain.gain.setValueAtTime(baseVol, exportStartTime);

      if (settings.autoDucking) {
        const rampSec = 0.12;
        for (const item of timeline.lines) {
          if (!item.audioBuffer) continue;
          const tStart = exportStartTime + item.startTime;
          const tEnd = exportStartTime + item.endTime;
          const preDuck = Math.max(exportStartTime, tStart - rampSec);
          bgmDuckGain.gain.setValueAtTime(baseVol, preDuck);
          bgmDuckGain.gain.linearRampToValueAtTime(duckVol, tStart);
          bgmDuckGain.gain.setValueAtTime(duckVol, tEnd);
          bgmDuckGain.gain.linearRampToValueAtTime(
            baseVol,
            Math.min(exportStartTime + totalDuration, tEnd + rampSec),
          );
        }
      }

      const fadeStart = Math.max(exportStartTime, exportStartTime + totalDuration - 0.5);
      bgmFadeGain.gain.setValueAtTime(1.0, exportStartTime);
      bgmFadeGain.gain.setValueAtTime(1.0, fadeStart);
      bgmFadeGain.gain.linearRampToValueAtTime(0.0001, exportStartTime + totalDuration);

      bgmDuckGain.connect(bgmFadeGain);
      bgmFadeGain.connect(masterGain);

      const bgmSource = exportAudioCtx.createBufferSource();
      bgmSource.buffer = clonedBgm;
      bgmSource.loop = true;
      bgmSource.connect(bgmDuckGain);
      bgmSource.start(exportStartTime);
      bgmSource.stop(exportStartTime + totalDuration + 0.04);
      activeSources.push(bgmSource);
    }
  };

  return await new Promise<ExportResult>((resolve, reject) => {
    let settled = false;
    let isStopping = false;
    let isFlushingTail = false;
    let isDrawing = false;
    let lastFramePushMs = 0;
    let lastMirrorUpdateMs = 0;
    let lastProgressUpdateMs = 0;
    let exportStartTime = 0;
    let perfStartMs = 0;
    const TAIL_HOLD_SEC = 0.28;
    const ENCODER_DRAIN_MS = 220;
    const MIN_TICK_SPACING_MS = EXPORT_FRAME_INTERVAL_MS * 0.72;

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      if (isStopping || settled) return;
      isStopping = true;
      if (flushTimerId !== null) {
        window.clearTimeout(flushTimerId);
        flushTimerId = null;
      }
      try {
        worker.postMessage('stop');
      } catch {
        // ignore
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      finishError(new DOMException('Render video dibatalkan.', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, {once: true});

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      finishError(new Error('MediaRecorder mengalami error saat merekam video.'));
    };

    recorder.onstop = () => {
      signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;

      const finalMime = recorder.mimeType || codec.mimeType;
      const resolvedExt: 'mp4' | 'webm' = finalMime.toLowerCase().includes('mp4')
        ? 'mp4'
        : 'webm';
      const blob = new Blob(chunks, {type: finalMime});
      const url = URL.createObjectURL(blob);
      const fileName = buildExportFileName(storyboard.title, resolvedExt);

      cleanup();
      resolve({
        blob,
        url,
        mimeType: finalMime,
        extension: resolvedExt,
        fileName,
        durationSec: totalDuration,
        sizeBytes: blob.size,
        codecLabel: resolvedExt === 'mp4' ? 'MP4 (H.264)' : 'WebM (VP8/VP9)',
        resolutionLabel: resPreset.shortLabel,
      });
    };

    const mirrorCtx = mirrorCanvas?.getContext('2d') || null;

    const getElapsedSec = (): number => {
      if (exportAudioCtx.state === 'running') {
        return Math.max(0, exportAudioCtx.currentTime - exportStartTime);
      }
      return Math.max(0, (performance.now() - perfStartMs) / 1000);
    };

    const pushCurrentFrame = (force = false) => {
      if (settled || isStopping || isDrawing) return;
      if (signal?.aborted) {
        onAbort();
        return;
      }

      const nowMs = performance.now();
      // Drop bursty queued worker ticks so the video encoder never gets spammed after GC pauses
      if (!force && lastFramePushMs > 0 && nowMs - lastFramePushMs < MIN_TICK_SPACING_MS) {
        return;
      }

      isDrawing = true;
      try {
        const elapsed = getElapsedSec();
        const clampedTime = Math.min(elapsed, totalDuration);

        renderFrameAtTime(ctx, clampedTime, renderOptions);

        // Manually push this completed frame into captureStream(0) video track
        if (usesManualRequestFrame) {
          videoStreamTrack?.requestFrame?.();
        }
        lastFramePushMs = nowMs;

        // Throttle live mirror preview (~5fps) to eliminate excessive GPU readbacks & compositor lag
        if (
          mirrorCtx &&
          mirrorCanvas &&
          (force || nowMs - lastMirrorUpdateMs >= 200 || elapsed >= totalDuration)
        ) {
          lastMirrorUpdateMs = nowMs;
          mirrorCtx.drawImage(offscreen, 0, 0, mirrorCanvas.width, mirrorCanvas.height);
        }

        // Throttle React progress updates (~4fps) so UI reconciliation doesn't stall the encoder
        if (force || nowMs - lastProgressUpdateMs >= 250 || elapsed >= totalDuration) {
          lastProgressUpdateMs = nowMs;
          const pct = Math.min(100, Math.round((clampedTime / totalDuration) * 100));
          onProgress({
            elapsedSec: clampedTime,
            totalSec: totalDuration,
            percent: pct,
            remainingSec: Math.max(0, totalDuration - clampedTime),
          });
        }

        // Two-phase graceful stop: hold final frame for TAIL_HOLD_SEC, flush encoder via requestData(), then drain before stop()
        if (!isFlushingTail && elapsed >= totalDuration + TAIL_HOLD_SEC) {
          isFlushingTail = true;
          isStopping = true;
          try {
            worker.postMessage('stop');
          } catch {
            // ignore
          }
          if (usesManualRequestFrame) {
            videoStreamTrack?.requestFrame?.();
          }
          if (recorder.state === 'recording') {
            try {
              recorder.requestData();
            } catch {
              // ignore if browser doesn't support mid-stream requestData
            }
          }
          flushTimerId = window.setTimeout(() => {
            flushTimerId = null;
            if (settled) return;
            if (recorder.state !== 'inactive') {
              try {
                recorder.stop();
              } catch {
                // ignore
              }
            }
          }, ENCODER_DRAIN_MS);
        }
      } catch (err) {
        finishError(
          err instanceof Error
            ? err
            : new Error('Gagal menggambar frame saat proses render.'),
        );
      } finally {
        isDrawing = false;
      }
    };

    worker.onmessage = () => {
      pushCurrentFrame(false);
    };

    // Start MediaRecorder FIRST with 500ms timeslice so chunks flush smoothly and RAM stays low
    recorder.start(500);

    // Anchor audio timeline right AFTER MediaRecorder initialization so frame 0 & sample 0 start in sync
    const LEAD_IN_SEC = 0.12;
    exportStartTime = exportAudioCtx.currentTime + LEAD_IN_SEC;
    perfStartMs = performance.now() + LEAD_IN_SEC * 1000;
    scheduleAudioTimeline(exportStartTime);

    // Push initial frame immediately so stream starts cleanly with zero blank intro
    pushCurrentFrame(true);
    // Kick off Web Worker pacing loop (~33.3ms per frame)
    worker.postMessage('start');
  });
}
