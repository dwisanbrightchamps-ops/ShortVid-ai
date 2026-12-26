import type {
  CameraCut,
  CameraShot,
  Character,
  CharacterGesture,
  CharacterPosition,
  PreviewQuality,
  ProjectStoryboard,
  SitcomMood,
  SubtitleHighlightColor,
  SubtitlePosition,
  VirtualCameraTarget,
  VisualVibe,
} from '../types/studio';
import {
  getTimelineStateAtTime,
  type ComputedLine,
  type ComputedScene,
  type ComputedTimeline,
} from './timelineBuilder';
import {
  computeAudioRmsAtTime,
  drawKurzgesagtPuppet,
} from './kurzgesagtRenderer';
import {
  getCachedWayangRig,
  parseWayangSvgRig,
  renderWayangPuppet,
} from './wayangSvgRig';
import {
  getCachedSitcomLayers,
  getSceneSitcomSvgText,
  type SitcomBakedLayers,
} from './sitcomSvgHelper';
import {
  clampCameraToStage,
  isSameLocation,
  resolveEffectiveLineCamera,
  resolvePlacementCoords,
  STAGE_CHAR_DEFAULT_SCALE,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from './stageBlocking';

export {STAGE_WIDTH, STAGE_HEIGHT};
export const CANVAS_WIDTH = VIEWPORT_WIDTH;
export const CANVAS_HEIGHT = VIEWPORT_HEIGHT;

export type DrawableImage = HTMLImageElement | HTMLCanvasElement;

export type ViewfinderCornerId = 'nw' | 'ne' | 'sw' | 'se';

export interface CanvasRenderOptions {
  timeline: ComputedTimeline;
  storyboard: ProjectStoryboard;
  characters: Character[];
  charMap?: Map<string, Character>;
  imageMap: Map<string, DrawableImage>;
  bakedBackgroundMap?: Map<string, HTMLCanvasElement>;
  sitcomLayersMap?: Map<string, SitcomBakedLayers>;
  enableParticles?: boolean;
  previewQuality?: PreviewQuality;
  hideSubtitles?: boolean;
  subtitlePosition?: SubtitlePosition;
  subtitleHighlight?: SubtitleHighlightColor;
  outputWidth?: number;
  outputHeight?: number;
}

export interface DirectorWideRenderOptions extends CanvasRenderOptions {
  selectedCharacterId?: string | null;
  hoveredCharacterId?: string | null;
  selectedLineId?: string | null;
  isDraggingCamera?: boolean;
  isDraggingCharacter?: boolean;
  transientCharCoords?: Record<string, {x: number; y: number}> | null;
  transientCamera?: VirtualCameraTarget | null;
}

const scrimGradientCache = new WeakMap<CanvasRenderingContext2D, CanvasGradient>();
const cutoutFadeCache = new WeakMap<
  CanvasRenderingContext2D,
  Map<string, CanvasGradient>
>();

function getScrimGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  let grad = scrimGradientCache.get(ctx);
  if (!grad) {
    grad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    grad.addColorStop(0, 'rgba(9, 9, 11, 0.30)');
    grad.addColorStop(0.32, 'rgba(9, 9, 11, 0.04)');
    grad.addColorStop(0.72, 'rgba(9, 9, 11, 0.18)');
    grad.addColorStop(1, 'rgba(9, 9, 11, 0.72)');
    scrimGradientCache.set(ctx, grad);
  }
  return grad;
}

function getCutoutFadeGradient(
  ctx: CanvasRenderingContext2D,
  topY: number,
  height: number,
): CanvasGradient {
  let map = cutoutFadeCache.get(ctx);
  if (!map) {
    map = new Map();
    cutoutFadeCache.set(ctx, map);
  }
  const key = `${topY.toFixed(1)}:${height.toFixed(1)}`;
  let grad = map.get(key);
  if (!grad) {
    grad = ctx.createLinearGradient(0, topY, 0, topY + height);
    grad.addColorStop(0, 'rgba(9,9,11,0)');
    grad.addColorStop(1, 'rgba(9,9,11,0.78)');
    if (map.size > 16) map.clear();
    map.set(key, grad);
  }
  return grad;
}

function isDrawableReady(img: DrawableImage | undefined): img is DrawableImage {
  if (!img) return false;
  if (img instanceof HTMLCanvasElement) {
    return img.width > 0 && img.height > 0;
  }
  return img.complete && (img.naturalWidth > 0 || img.width > 0);
}

function getDrawableSize(img: DrawableImage): {width: number; height: number} {
  if (img instanceof HTMLCanvasElement) {
    return {width: img.width, height: img.height};
  }
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
  };
}

function easeInOutSine(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

function easeOutExpo(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function easeOutBack(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function computeAspectFillRect(
  img: DrawableImage,
  targetW = STAGE_WIDTH,
  targetH = STAGE_HEIGHT,
): {dx: number; dy: number; drawW: number; drawH: number} | null {
  const {width: imgW, height: imgH} = getDrawableSize(img);
  if (!imgW || !imgH) return null;
  const scale = Math.max(targetW / imgW, targetH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  return {
    dx: (targetW - drawW) / 2,
    dy: (targetH - drawH) / 2,
    drawW,
    drawH,
  };
}

function drawImageAspectFill(
  ctx: CanvasRenderingContext2D,
  img: DrawableImage,
  targetW = STAGE_WIDTH,
  targetH = STAGE_HEIGHT,
  extraOffsetX = 0,
): void {
  const rect = computeAspectFillRect(img, targetW, targetH);
  if (!rect) return;
  ctx.drawImage(img, rect.dx + extraOffsetX, rect.dy, rect.drawW, rect.drawH);
}

export function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: DrawableImage,
  dx: number,
  dy: number,
  dWidth: number,
  dHeight: number,
  anchorY = 0.5,
): void {
  const {width: imgW, height: imgH} = getDrawableSize(img);
  if (!imgW || !imgH) return;

  const imgRatio = imgW / imgH;
  const boxRatio = dWidth / dHeight;

  let sx = 0;
  let sy = 0;
  let sw = imgW;
  let sh = imgH;

  if (imgRatio > boxRatio) {
    sw = imgH * boxRatio;
    sx = (imgW - sw) / 2;
  } else {
    sh = imgW / boxRatio;
    sy = (imgH - sh) * anchorY;
  }

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dWidth, dHeight);
}

export function drawFallbackVibeGradient(
  ctx: CanvasRenderingContext2D,
  vibe: VisualVibe,
  width: number,
  height: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  if (vibe === 'Cozy Pastel') {
    grad.addColorStop(0, '#4c1d45');
    grad.addColorStop(0.55, '#9d5b6f');
    grad.addColorStop(1, '#1e1b2e');
  } else if (vibe === 'Horror Misteri') {
    grad.addColorStop(0, '#020617');
    grad.addColorStop(0.55, '#064e3b');
    grad.addColorStop(1, '#09090b');
  } else if (vibe === 'Minimalist Podcast') {
    grad.addColorStop(0, '#18181b');
    grad.addColorStop(0.55, '#27272a');
    grad.addColorStop(1, '#09090b');
  } else if (vibe === 'Kurzgesagt Flat Cosmos') {
    grad.addColorStop(0, '#0b102f');
    grad.addColorStop(0.55, '#1e1b6b');
    grad.addColorStop(1, '#0f4c81');
  } else {
    grad.addColorStop(0, '#1e1b4b');
    grad.addColorStop(0.55, '#312e81');
    grad.addColorStop(1, '#09090b');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface CameraPose {
  camX: number;
  camY: number;
  zoom: number;
  tiltDeg: number;
  tiltRad: number;
  shakeX: number;
  shakeY: number;
  driftX: number;
  driftY: number;
  shot: CameraShot;
  cut: CameraCut;
  isCustomCamera: boolean;
  letterboxRatio: number; // 0..1 (1 => 9% top & bottom black bars)
  speakerPos: CharacterPosition;
}

const ENERGETIC_EMOTION_REGEX =
  /excit|angry|marah|shock|kaget|surpris|shout|teriak|panik|panic|sarcas|sarkas|fierce|tegas|dramat|heboh|hype|seru|gas/i;

function inferCameraCut(line: ComputedLine | null, shot: CameraShot): CameraCut {
  if (!line) return 'glide';
  const explicit = line.line.virtualCamera?.transition || line.line.cameraCut;
  if (explicit === 'cut' || explicit === 'whip' || explicit === 'glide') {
    return explicit;
  }
  const textLen = (line.line.displayText || line.line.text || '').trim().length;
  const emotion = line.line.emotionStyle || '';
  if (
    shot === 'extreme-closeup' ||
    shot === 'snap-close' ||
    shot === 'shake' ||
    ENERGETIC_EMOTION_REGEX.test(emotion) ||
    (textLen > 0 && textLen <= 38)
  ) {
    return 'cut';
  }
  if (shot === 'wide' || shot === 'dramatic-bars') {
    return 'glide';
  }
  return 'whip';
}

function getSpeakerPositionForLine(
  scene: ComputedScene,
  line: ComputedLine | null,
): CharacterPosition {
  if (!line) return 'center';
  const match = scene.scene.charactersInScene.find(
    (p) => p.characterId === line.line.speakerId,
  );
  return match?.position || 'center';
}

export function resolveCameraPoseAtTime(
  timeline: ComputedTimeline,
  activeScene: ComputedScene,
  activeLine: ComputedLine | null,
  lineProgress: number,
  timeSec: number,
  options?: {includeDrift?: boolean; forceLine?: ComputedLine | null},
): CameraPose {
  const includeDrift = options?.includeDrift !== false;

  // Locate continuous global line; hold previous settled angle across brief gaps!
  let effectiveLine: ComputedLine | null = options?.forceLine || activeLine;
  let holdingGap = false;
  if (!effectiveLine && timeline.lines.length > 0) {
    for (let i = timeline.lines.length - 1; i >= 0; i -= 1) {
      if (timeline.lines[i].startTime <= timeSec) {
        effectiveLine = timeline.lines[i];
        holdingGap = true;
        break;
      }
    }
    if (!effectiveLine) {
      effectiveLine = timeline.lines[0];
      holdingGap = true;
    }
  }

  let shot: CameraShot = 'wide';
  let cut: CameraCut = 'glide';
  let isCustomCamera = false;
  let speakerPos: CharacterPosition = 'center';
  let camX = STAGE_WIDTH / 2;
  let camY = STAGE_HEIGHT / 2;
  let zoom = 1.0;
  let tiltDeg = 0;
  let shakeX = 0;
  let shakeY = 0;
  let letterboxRatio = 0;

  if (effectiveLine) {
    const effectiveScene =
      timeline.scenes[effectiveLine.sceneIndex] || activeScene;
    const resolvedTarget = resolveEffectiveLineCamera(
      effectiveLine.line,
      effectiveScene.scene,
      holdingGap ? 1 : lineProgress,
    );
    shot = resolvedTarget.shotType || effectiveLine.line.cameraShot || 'wide';
    cut = inferCameraCut(effectiveLine, shot);
    isCustomCamera = Boolean(resolvedTarget.isCustomCamera);
    speakerPos = getSpeakerPositionForLine(effectiveScene, effectiveLine);

    if (holdingGap || options?.forceLine) {
      camX = resolvedTarget.camX;
      camY = resolvedTarget.camY;
      zoom = resolvedTarget.zoom;
      tiltDeg = resolvedTarget.tiltDeg;
      letterboxRatio = shot === 'dramatic-bars' ? 1 : 0;
    } else {
      const timeInLine = Math.max(0, timeSec - effectiveLine.startTime);

      // Global continuous camera timeline across ALL scenes
      const prevGlobalLine =
        effectiveLine.globalIndex > 0
          ? timeline.lines[effectiveLine.globalIndex - 1] || null
          : null;
      const prevLineScene = prevGlobalLine
        ? timeline.scenes[prevGlobalLine.sceneIndex] || null
        : null;
      const crossedScene = Boolean(
        prevLineScene && prevLineScene.index !== effectiveScene.index,
      );
      const sameRoomAsPrev =
        !crossedScene ||
        (prevLineScene
          ? isSameLocation(prevLineScene.scene, effectiveScene.scene)
          : false);

      const hasContinuousPrev = Boolean(prevGlobalLine && sameRoomAsPrev);
      const prevResolved =
        hasContinuousPrev && prevGlobalLine && prevLineScene
          ? resolveEffectiveLineCamera(prevGlobalLine.line, prevLineScene.scene, 1)
          : resolvedTarget;
      const prevShot: CameraShot =
        prevResolved.shotType || prevGlobalLine?.line.cameraShot || 'wide';

      if (cut === 'cut' || !hasContinuousPrev) {
        // Instant 0s hard cut straight from previous angle to new target
        camX = resolvedTarget.camX;
        camY = resolvedTarget.camY;
        zoom = resolvedTarget.zoom;
        tiltDeg = resolvedTarget.tiltDeg;
      } else if (cut === 'whip') {
        const rawT = Math.min(1, timeInLine / 0.14);
        const easedT = easeOutBack(rawT);
        camX = lerp(prevResolved.camX, resolvedTarget.camX, easedT);
        camY = lerp(prevResolved.camY, resolvedTarget.camY, easedT);
        zoom = lerp(prevResolved.zoom, resolvedTarget.zoom, Math.min(1.06, easedT));
        tiltDeg = lerp(prevResolved.tiltDeg, resolvedTarget.tiltDeg, easedT);
      } else {
        const rawT = Math.min(1, timeInLine / 0.45);
        const easedT = easeInOutSine(rawT);
        camX = lerp(prevResolved.camX, resolvedTarget.camX, easedT);
        camY = lerp(prevResolved.camY, resolvedTarget.camY, easedT);
        zoom = lerp(prevResolved.zoom, resolvedTarget.zoom, easedT);
        tiltDeg = lerp(prevResolved.tiltDeg, resolvedTarget.tiltDeg, easedT);
      }

      // Beat Zoom Punch (+0.05 in first 0.15s) on hard cuts or energetic lines
      const isEnergetic = ENERGETIC_EMOTION_REGEX.test(
        effectiveLine.line.emotionStyle || '',
      );
      if ((cut === 'cut' || isEnergetic) && timeInLine < 0.15 && !isCustomCamera) {
        const punchT = timeInLine / 0.15;
        const punchCurve = Math.sin(punchT * Math.PI) * (1 - punchT * 0.35);
        zoom += 0.05 * Math.max(0, punchCurve);
      }

      // Impact shake
      if (shot === 'shake') {
        const decay = Math.max(0, 1 - timeInLine / 0.85);
        shakeX = Math.sin(timeSec * 52) * (18 * decay + 2.8);
        shakeY = Math.cos(timeSec * 61) * (13 * decay + 2.0);
      }

      // Cinema Letterbox Bars (~9% top & bottom)
      if (shot === 'dramatic-bars') {
        letterboxRatio =
          hasContinuousPrev && prevShot === 'dramatic-bars'
            ? 1
            : easeOutExpo(Math.min(1, timeInLine / 0.34));
      } else if (hasContinuousPrev && prevShot === 'dramatic-bars') {
        letterboxRatio = Math.max(
          0,
          1 - easeInOutSine(Math.min(1, timeInLine / 0.28)),
        );
      }
    }
  }

  // Organic Handheld Drift (dual sine frequencies, subtle ±0.38°)
  let driftX = 0;
  let driftY = 0;
  let driftRotDeg = 0;
  if (includeDrift && !options?.forceLine) {
    const driftAmp = shot === 'wide' || shot === 'dramatic-bars' ? 1.15 : 0.78;
    driftX =
      (Math.sin(timeSec * 1.15) * 3.4 + Math.sin(timeSec * 2.73 + 1.2) * 1.4) *
      driftAmp;
    driftY =
      (Math.cos(timeSec * 0.89 + 0.7) * 2.4 + Math.sin(timeSec * 2.17 + 2.4) * 1.1) *
      driftAmp;
    driftRotDeg = Math.sin(timeSec * 0.77 + 0.4) * 0.24 + Math.cos(timeSec * 1.83) * 0.1;
  }

  const totalTiltDeg = tiltDeg + driftRotDeg;
  const clamped = clampCameraToStage(camX, camY, zoom, totalTiltDeg);

  // Also ensure screen-space shake + drift never expose black edges
  const rad = (clamped.tiltDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const halfW = (VIEWPORT_WIDTH * absCos + VIEWPORT_HEIGHT * absSin) / (2 * clamped.zoom);
  const halfH = (VIEWPORT_WIDTH * absSin + VIEWPORT_HEIGHT * absCos) / (2 * clamped.zoom);
  const maxSafeOffsetX = Math.max(0, Math.min(clamped.camX - halfW, STAGE_WIDTH - halfW - clamped.camX) * clamped.zoom);
  const maxSafeOffsetY = Math.max(0, Math.min(clamped.camY - halfH, STAGE_HEIGHT - halfH - clamped.camY) * clamped.zoom);

  const clampedShakeX = Math.max(-maxSafeOffsetX, Math.min(maxSafeOffsetX, shakeX + driftX)) - driftX;
  const clampedShakeY = Math.max(-maxSafeOffsetY, Math.min(maxSafeOffsetY, shakeY + driftY)) - driftY;

  return {
    camX: clamped.camX,
    camY: clamped.camY,
    zoom: clamped.zoom,
    tiltDeg: clamped.tiltDeg,
    tiltRad: rad,
    shakeX: includeDrift ? clampedShakeX : 0,
    shakeY: includeDrift ? clampedShakeY : 0,
    driftX: includeDrift ? driftX : 0,
    driftY: includeDrift ? driftY : 0,
    shot,
    cut,
    isCustomCamera,
    letterboxRatio,
    speakerPos,
  };
}

// --- Viewfinder Geometry & Hit-Testing Helpers for Mode Sutradara (Wide) ---
export interface ViewfinderGeometry {
  camX: number;
  camY: number;
  zoom: number;
  tiltDeg: number;
  boxW: number;
  boxH: number;
  corners: Record<ViewfinderCornerId, {x: number; y: number}>;
}

export function getViewfinderGeometry(
  camX: number,
  camY: number,
  zoom: number,
  tiltDeg = 0,
): ViewfinderGeometry {
  const clamped = clampCameraToStage(camX, camY, zoom, tiltDeg);
  const boxW = VIEWPORT_WIDTH / clamped.zoom;
  const boxH = VIEWPORT_HEIGHT / clamped.zoom;
  const halfW = boxW / 2;
  const halfH = boxH / 2;
  const rad = (clamped.tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rot = (lx: number, ly: number) => ({
    x: clamped.camX + lx * cos - ly * sin,
    y: clamped.camY + lx * sin + ly * cos,
  });

  return {
    camX: clamped.camX,
    camY: clamped.camY,
    zoom: clamped.zoom,
    tiltDeg: clamped.tiltDeg,
    boxW,
    boxH,
    corners: {
      nw: rot(-halfW, -halfH),
      ne: rot(halfW, -halfH),
      se: rot(halfW, halfH),
      sw: rot(-halfW, halfH),
    },
  };
}

export function hitTestViewfinderHandle(
  worldX: number,
  worldY: number,
  geo: ViewfinderGeometry,
  radius = 68,
): ViewfinderCornerId | null {
  const ids: ViewfinderCornerId[] = ['nw', 'ne', 'se', 'sw'];
  for (const id of ids) {
    const pt = geo.corners[id];
    const dist = Math.hypot(worldX - pt.x, worldY - pt.y);
    if (dist <= radius) return id;
  }
  return null;
}

export function isPointInViewfinder(
  worldX: number,
  worldY: number,
  geo: ViewfinderGeometry,
): boolean {
  const dx = worldX - geo.camX;
  const dy = worldY - geo.camY;
  const rad = (-geo.tiltDeg * Math.PI) / 180;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= geo.boxW / 2 && Math.abs(ly) <= geo.boxH / 2;
}

export function getCharacterHitBounds(
  x: number,
  y: number,
  scale: number,
): {left: number; right: number; top: number; bottom: number; width: number; height: number} {
  const safeScale = Math.max(0.75, Math.min(1.5, scale || STAGE_CHAR_DEFAULT_SCALE));
  const h = 480 * safeScale;
  const w = 270 * safeScale;
  return {
    left: x - w / 2,
    right: x + w / 2,
    top: y - h,
    bottom: y + 20,
    width: w,
    height: h + 20,
  };
}

// Reusable scratch canvas for Over-The-Shoulder silhouette (zero ctx.filter / shadowBlur!)
let otsScratchCanvas: HTMLCanvasElement | null = null;
let otsScratchCtx: CanvasRenderingContext2D | null = null;

function getOtsScratch(
  targetW = CANVAS_WIDTH,
  targetH = CANVAS_HEIGHT,
): {canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D} | null {
  if (typeof document === 'undefined') return null;
  const w = Math.max(1, Math.round(targetW));
  const h = Math.max(1, Math.round(targetH));
  if (!otsScratchCanvas) {
    otsScratchCanvas = document.createElement('canvas');
  }
  if (otsScratchCanvas.width !== w || otsScratchCanvas.height !== h) {
    otsScratchCanvas.width = w;
    otsScratchCanvas.height = h;
    otsScratchCtx = otsScratchCanvas.getContext('2d');
  }
  if (!otsScratchCtx) {
    otsScratchCtx = otsScratchCanvas.getContext('2d');
  }
  if (!otsScratchCtx) return null;
  return {canvas: otsScratchCanvas, ctx: otsScratchCtx};
}

function getQualityFactor(quality?: PreviewQuality): number {
  if (quality === 'low') return 0.35;
  if (quality === 'high') return 1.0;
  return 0.7;
}

function charPhaseOffset(charId: string): number {
  let h = 2166136261;
  for (let i = 0; i < charId.length; i += 1) {
    h ^= charId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 110; // deterministic 0..~9.09s offset
}

const MOOD_WASH_COLORS: Record<SitcomMood, string> = {
  pagi: 'rgba(255, 245, 214, 0.05)',
  sore: 'rgba(251, 146, 60, 0.09)',
  malam: 'rgba(30, 58, 138, 0.14)',
  hujan: 'rgba(71, 85, 105, 0.12)',
};

// --- Atmospheric Particles across full 1800x1920 Master Stage (strict beginPath/closePath/restore!) ---
function drawAtmosphericParticles(
  ctx: CanvasRenderingContext2D,
  vibe: VisualVibe,
  timeSec: number,
  previewQuality?: PreviewQuality,
): void {
  const qScale = getQualityFactor(previewQuality);
  ctx.save();
  ctx.beginPath();

  if (vibe === 'Neon Cyberpunk' || vibe === 'Horror Misteri') {
    const count = Math.max(8, Math.round((vibe === 'Neon Cyberpunk' ? 54 : 36) * qScale));
    const isCyber = vibe === 'Neon Cyberpunk';
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i += 1) {
      const seed = (i * 9301 + 49297) % 233280;
      const frac = seed / 233280;
      const speed = 520 + (i % 7) * 95;
      const x =
        (((frac * (STAGE_WIDTH + 220) - timeSec * (isCyber ? 90 : 35)) %
          (STAGE_WIDTH + 220)) +
          (STAGE_WIDTH + 220)) %
          (STAGE_WIDTH + 220) -
        110;
      const y = ((i * 197 + timeSec * speed) % (STAGE_HEIGHT + 160)) - 80;
      const len = isCyber ? 36 + (i % 5) * 18 : 22 + (i % 4) * 12;

      ctx.strokeStyle = isCyber
        ? i % 3 === 0
          ? 'rgba(34, 211, 238, 0.28)'
          : 'rgba(167, 139, 250, 0.22)'
        : 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = i % 4 === 0 ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (isCyber ? 10 : 4), y + len);
      ctx.stroke();
      ctx.closePath();
    }
  } else if (vibe === 'Cozy Pastel') {
    const count = Math.max(6, Math.round(30 * qScale));
    for (let i = 0; i < count; i += 1) {
      const baseX = (i * 193) % STAGE_WIDTH;
      const speed = 26 + (i % 6) * 9;
      const driftX = Math.sin(timeSec * 0.7 + i * 1.4) * 32;
      const y =
        STAGE_HEIGHT -
        (((i * 211 + timeSec * speed) % (STAGE_HEIGHT + 180)) - 90);
      const radius = 14 + (i % 5) * 11;
      const alpha = 0.08 + (Math.sin(timeSec * 1.2 + i) * 0.5 + 0.5) * 0.09;
      const rgb =
        i % 3 === 0 ? '253, 230, 138' : i % 3 === 1 ? '251, 207, 232' : '186, 230, 253';
      ctx.fillStyle = `rgba(${rgb}, ${alpha * 0.45})`;
      ctx.beginPath();
      ctx.arc(baseX + driftX, y, radius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(${rgb}, ${alpha * 0.8})`;
      ctx.beginPath();
      ctx.arc(baseX + driftX, y, radius * 0.52, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (vibe === 'Anime Komik') {
    const cx = STAGE_WIDTH / 2;
    const cy = STAGE_HEIGHT * 0.44;
    const count = Math.max(8, Math.round(24 * qScale));
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + Math.floor(timeSec * 10) * 0.06;
      const innerR = 540 + ((i * 37) % 160);
      const outerR = 1280;
      const x1 = cx + Math.cos(angle) * innerR;
      const y1 = cy + Math.sin(angle) * innerR;
      const x2 = cx + Math.cos(angle) * outerR;
      const y2 = cy + Math.sin(angle) * outerR;

      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(56, 189, 248, 0.15)';
      ctx.lineWidth = i % 3 === 0 ? 3.5 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.closePath();
    }
  } else if (vibe === 'Kurzgesagt Flat Cosmos') {
    const starCount = Math.max(16, Math.round(56 * qScale));
    for (let i = 0; i < starCount; i += 1) {
      const seed = (i * 4999 + 13171) % 99991;
      const sx = ((seed * 17) % (STAGE_WIDTH - 60)) + 30;
      const sy = ((i * 227 + 83) % (STAGE_HEIGHT - 120)) + 40;
      const twinkle =
        0.25 + (Math.sin(timeSec * (1.8 + (i % 5) * 0.45) + i * 1.9) * 0.5 + 0.5) * 0.6;
      const r = i % 7 === 0 ? 5.5 : i % 3 === 0 ? 3.5 : 2.1;

      ctx.fillStyle =
        i % 5 === 0
          ? `rgba(103, 232, 249, ${twinkle})`
          : i % 4 === 0
            ? `rgba(253, 224, 71, ${twinkle})`
            : `rgba(241, 245, 249, ${twinkle * 0.85})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }

    const orbits = [
      {cx: 340, cy: 360, rx: 96, ry: 36, tilt: -0.35, speed: 0.55, color: 'rgba(56, 189, 248, 0.22)'},
      {cx: 1460, cy: 520, rx: 112, ry: 40, tilt: 0.42, speed: -0.42, color: 'rgba(251, 191, 36, 0.20)'},
    ];
    orbits.forEach((orb, idx) => {
      ctx.save();
      ctx.translate(orb.cx, orb.cy);
      ctx.rotate(orb.tilt);
      ctx.strokeStyle = orb.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, orb.rx, orb.ry, 0, 0, Math.PI * 2);
      ctx.closePath();
      ctx.stroke();

      const a = timeSec * orb.speed + idx * 2.1;
      const px = Math.cos(a) * orb.rx;
      const py = Math.sin(a) * orb.ry;
      ctx.fillStyle =
        idx === 0 ? 'rgba(103, 232, 249, 0.72)' : 'rgba(253, 224, 71, 0.72)';
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
  } else {
    const moteCount = Math.max(6, Math.round(20 * qScale));
    for (let i = 0; i < moteCount; i += 1) {
      const x =
        (((i * 211 + Math.sin(timeSec * 0.5 + i) * 40) % STAGE_WIDTH) +
          STAGE_WIDTH) %
        STAGE_WIDTH;
      const y =
        (((i * 151 - timeSec * (14 + (i % 4) * 5)) % STAGE_HEIGHT) +
          STAGE_HEIGHT) %
        STAGE_HEIGHT;
      const r = 3 + (i % 3) * 2.5;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.12)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.beginPath();
  ctx.restore();
}

function drawCharacterCard(
  ctx: CanvasRenderingContext2D,
  char: Character,
  avatarImg: DrawableImage | undefined,
  anchorX: number,
  feetY: number,
  charScale: number,
  isSpeaking: boolean,
  timeSec: number,
  flipX = false,
): void {
  ctx.save();

  const speakScale = isSpeaking ? 1.06 : 1.0;
  const bounceY = isSpeaking ? -Math.abs(Math.sin(timeSec * 8.2)) * 16 : 0;
  const cardFactor = charScale * 0.85 * speakScale;
  const centerY = feetY - 245 * cardFactor + bounceY;

  ctx.translate(anchorX, centerY);

  const charLabel = char.name.trim() || 'Karakter';

  const drawPlaceholderFace = (x: number, y: number, w: number, h: number) => {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#312e81');
    grad.addColorStop(1, '#18181b');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#e4e4e7';
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.36)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(charLabel.slice(0, 1).toUpperCase(), x + w / 2, y + h / 2);
  };

  const drawMaybeFlippedCover = (
    img: DrawableImage,
    x: number,
    y: number,
    w: number,
    h: number,
    anchorY: number,
  ) => {
    if (!flipX) {
      drawImageCover(ctx, img, x, y, w, h, anchorY);
      return;
    }
    ctx.save();
    ctx.translate(x + w / 2, 0);
    ctx.scale(-1, 1);
    drawImageCover(ctx, img, -w / 2, y, w, h, anchorY);
    ctx.restore();
  };

  if (char.displayShape === 'circle') {
    const r = 178 * cardFactor;

    ctx.beginPath();
    ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = isSpeaking ? '#22d3ee' : '#3f3f46';
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (isDrawableReady(avatarImg)) {
      drawMaybeFlippedCover(avatarImg, -r, -r, r * 2, r * 2, 0.16);
    } else {
      drawPlaceholderFace(-r, -r, r * 2, r * 2);
    }
    ctx.restore();
  } else if (char.displayShape === 'comic') {
    const w = 340 * cardFactor;
    const h = 440 * cardFactor;
    const x = -w / 2;
    const y = -h / 2 - 10;

    ctx.fillStyle = isSpeaking ? 'rgba(34, 211, 238, 0.92)' : 'rgba(124, 58, 237, 0.62)';
    roundedRectPath(ctx, x + 14, y + 14, w, h, 10);
    ctx.fill();

    roundedRectPath(ctx, x, y, w, h, 10);
    ctx.fillStyle = '#09090b';
    ctx.fill();

    ctx.save();
    roundedRectPath(ctx, x + 6, y + 6, w - 12, h - 12, 6);
    ctx.clip();
    const captionH = 66 * cardFactor;
    if (isDrawableReady(avatarImg)) {
      drawMaybeFlippedCover(avatarImg, x, y, w, h - captionH, 0.14);
    } else {
      drawPlaceholderFace(x, y, w, h - captionH);
    }
    ctx.fillStyle = '#09090b';
    ctx.fillRect(x, y + h - captionH, w, captionH);
    ctx.fillStyle = isSpeaking ? '#facc15' : '#e4e4e7';
    ctx.font = `700 ${Math.round(30 * cardFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(charLabel.slice(0, 16), 0, y + h - captionH / 2 + 2);
    ctx.restore();

    ctx.strokeStyle = isSpeaking ? '#67e8f9' : '#d4d4d8';
    ctx.lineWidth = 8;
    roundedRectPath(ctx, x, y, w, h, 10);
    ctx.stroke();
  } else {
    const w = 360 * cardFactor;
    const h = 500 * cardFactor;
    const x = -w / 2;
    const y = -h / 2 + 20;

    roundedRectPath(ctx, x, y, w, h, 28);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
    ctx.fill();

    ctx.save();
    roundedRectPath(ctx, x, y, w, h, 28);
    ctx.clip();
    if (isDrawableReady(avatarImg)) {
      drawMaybeFlippedCover(avatarImg, x, y, w, h, 0.14);
    } else {
      drawPlaceholderFace(x, y, w, h);
    }
    ctx.fillStyle = getCutoutFadeGradient(ctx, y + h - 110, 110);
    ctx.fillRect(x, y + h - 110, w, 110);
    ctx.restore();

    ctx.strokeStyle = isSpeaking ? '#22d3ee' : 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = isSpeaking ? 6 : 2.5;
    roundedRectPath(ctx, x, y, w, h, 28);
    ctx.stroke();
  }

  ctx.restore();
}

// --- Shared World-Space Master Stage Painter (1800x1920!) ---
interface WorldStageDrawContext {
  scene: ComputedScene;
  activeLine: ComputedLine | null;
  activeSpeakerId: string | null;
  camXForParallax: number;
  timeSec: number;
  options: CanvasRenderOptions;
  targetHeightForSitcom: number;
  transientCharCoords?: Record<string, {x: number; y: number}> | null;
}

function drawStageWorldContents(
  ctx: CanvasRenderingContext2D,
  wctx: WorldStageDrawContext,
): {
  placements: Array<{
    placement: ComputedScene['scene']['charactersInScene'][number];
    char: Character;
    x: number;
    y: number;
    scale: number;
    flipX: boolean;
  }>;
} {
  const {
    scene: activeScene,
    activeLine,
    activeSpeakerId,
    camXForParallax,
    timeSec,
    options,
    targetHeightForSitcom,
  } = wctx;
  const {timeline, storyboard, characters, imageMap, bakedBackgroundMap, enableParticles = true} = options;
  const scene = activeScene.scene;
  const vibe = storyboard.visualVibe;

  // Pre-baked Sitcom Overscan layers (if scene uses a Sitcom SVG)
  const sitcomSvgText = getSceneSitcomSvgText(scene);
  const sitcomLayers = sitcomSvgText
    ? options.sitcomLayersMap?.get(scene.id) ||
      getCachedSitcomLayers(
        sitcomSvgText,
        scene.sitcomMood || 'pagi',
        scene.sitcomShowProps !== false,
        targetHeightForSitcom,
      )
    : null;
  const hasReadySitcomBack = Boolean(
    sitcomLayers &&
      sitcomLayers.ready &&
      isDrawableReady(sitcomLayers.bgBackCanvas),
  );

  const bakedBg = bakedBackgroundMap?.get(scene.id);
  const bgImg = hasReadySitcomBack
    ? sitcomLayers!.bgBackCanvas
    : bakedBg || (scene.backgroundUrl ? imageMap.get(scene.backgroundUrl) : undefined);

  // 1. Background Back Layer (fills 1800x1920 master world proportionally)
  if (isDrawableReady(bgImg)) {
    drawImageAspectFill(ctx, bgImg, STAGE_WIDTH, STAGE_HEIGHT, 0);
  } else {
    drawFallbackVibeGradient(ctx, vibe, STAGE_WIDTH, STAGE_HEIGHT);
  }

  // 2. Atmospheric particles across full 1800x1920 world
  if (enableParticles) {
    drawAtmosphericParticles(ctx, vibe, timeSec, options.previewQuality);
  }

  // 3. Resolve character coordinates + keyframe walk/slide + scene walk-in
  const charMap = options.charMap || new Map(characters.map((c) => [c.id, c]));
  const prevSceneInTimeline =
    activeScene.index > 0 ? timeline.scenes[activeScene.index - 1] || null : null;
  const sameLocationAsPrevScene = Boolean(
    prevSceneInTimeline && isSameLocation(prevSceneInTimeline.scene, scene),
  );
  const prevSceneCharIds = sameLocationAsPrevScene
    ? new Set(prevSceneInTimeline!.scene.charactersInScene.map((p) => p.characterId))
    : null;
  const prevGlobalLine =
    activeLine && activeLine.globalIndex > 0
      ? timeline.lines[activeLine.globalIndex - 1] || null
      : null;
  const prevLineScene = prevGlobalLine
    ? timeline.scenes[prevGlobalLine.sceneIndex] || null
    : null;

  const timeInScene = Math.max(0, timeSec - activeScene.startTime);
  const timeInLine = activeLine ? Math.max(0, timeSec - activeLine.startTime) : 0;
  const WALK_DURATION = 0.55;

  const resolvedEntries = scene.charactersInScene
    .map((placement) => {
      const char = charMap.get(placement.characterId);
      if (!char) return null;
      const override = wctx.transientCharCoords?.[char.id];
      const targetCoords = resolvePlacementCoords(placement, activeLine?.line);
      let drawX = override ? override.x : targetCoords.x;
      let drawY = override ? override.y : targetCoords.y;
      let walkBounceY = 0;

      // Keyframe walk/slide when user moved a character between lines
      if (prevGlobalLine && prevLineScene && isSameLocation(prevLineScene.scene, scene)) {
        const prevPlacement = prevLineScene.scene.charactersInScene.find(
          (p) => p.characterId === char.id,
        );
        if (prevPlacement) {
          const prevCoords = resolvePlacementCoords(prevPlacement, prevGlobalLine.line);
          const dist = Math.hypot(targetCoords.x - prevCoords.x, targetCoords.y - prevCoords.y);
          if (dist > 6 && activeLine && timeInLine < WALK_DURATION) {
            const wt = Math.max(0, Math.min(1, timeInLine / WALK_DURATION));
            const eased = 1 - Math.pow(1 - wt, 3);
            drawX = lerp(prevCoords.x, targetCoords.x, eased);
            drawY = lerp(prevCoords.y, targetCoords.y, eased);
            walkBounceY = -Math.abs(Math.sin(wt * Math.PI * 3.5)) * 18 * (1 - wt);
          }
        }
      }

      // Walk-In animation when character enters mid-story in the same room
      if (prevSceneCharIds && !prevSceneCharIds.has(char.id) && timeInScene < WALK_DURATION) {
        const wt = Math.max(0, Math.min(1, timeInScene / WALK_DURATION));
        const eased = 1 - Math.pow(1 - wt, 3);
        const startOffscreenX = targetCoords.x >= STAGE_WIDTH / 2 ? STAGE_WIDTH + 240 : -240;
        drawX = lerp(startOffscreenX, targetCoords.x, eased);
        walkBounceY = -Math.abs(Math.sin(wt * Math.PI * 3.5)) * 18 * (1 - wt);
      }

      return {
        placement,
        char,
        x: drawX,
        y: drawY + walkBounceY,
        scale: targetCoords.scale,
        flipX: targetCoords.flipX,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  // Depth sort: inactive behind, active speaker on top (and lower y slightly in front)
  const ordered = [...resolvedEntries].sort((a, b) => {
    const aSpeak = a.char.id === activeSpeakerId ? 1 : 0;
    const bSpeak = b.char.id === activeSpeakerId ? 1 : 0;
    if (aSpeak !== bSpeak) return aSpeak - bSpeak;
    return a.y - b.y;
  });

  const activeGesture: CharacterGesture = activeLine?.line.gesture || 'explain';
  const prevSpeakerGesture: CharacterGesture =
    prevGlobalLine?.line.gesture || 'idle';
  const speakerEmotionLower = (activeLine?.line.emotionStyle || '').toLowerCase();
  const isStrongSpeakerHit =
    activeGesture === 'slam' ||
    activeGesture === 'panic' ||
    /angry|marah|shock|kaget|surpris|panic|panik|shout|teriak/.test(speakerEmotionLower);

  ordered.forEach(({char, x, y, scale, flipX}) => {
    const isSpeaking = char.id === activeSpeakerId;
    const lineFlipOverride = Boolean(
      activeLine?.line.flippedCharacterIds?.includes(char.id),
    );
    const effectiveFlipX = flipX !== lineFlipOverride;
    const puppetTargetHeight = Math.round(480 * scale);
    const phaseOffset = charPhaseOffset(char.id);

    if (char.animationMode === 'wayang-svg' && char.wayangSvgText) {
      const wayangRig =
        getCachedWayangRig(char.wayangSvgText) || parseWayangSvgRig(char.wayangSvgText);
      if (wayangRig) {
        const rms = computeAudioRmsAtTime(
          isSpeaking ? activeLine?.audioBuffer : undefined,
          timeInLine,
          isSpeaking,
          timeSec,
        );
        const gestureBlend = Math.min(1, timeInLine / 0.18);
        const prevGestureForChar: CharacterGesture = isSpeaking
          ? prevGlobalLine?.line.speakerId === char.id
            ? prevSpeakerGesture
            : 'idle'
          : 'idle';
        const listenerReaction: 'none' | 'nod' | 'recoil' =
          !isSpeaking && activeSpeakerId
            ? isStrongSpeakerHit
              ? 'recoil'
              : 'nod'
            : 'none';
        renderWayangPuppet(ctx, {
          rig: wayangRig,
          timeSec,
          lineElapsedSec: isSpeaking || listenerReaction === 'recoil' ? timeInLine : 0,
          gesture: isSpeaking ? activeGesture : 'idle',
          prevGesture: prevGestureForChar,
          gestureBlend,
          phaseOffset,
          listenerReaction,
          emotionStyle: isSpeaking ? activeLine?.line.emotionStyle : 'neutral',
          isSpeaking,
          rmsAmplitude: rms,
          anchorX: x,
          baseY: y,
          targetHeight: puppetTargetHeight,
          showSpeakerLabel: false,
          dimmed: false,
          flipX: effectiveFlipX,
        });
        return;
      }
    }

    if (char.animationMode === 'kurzgesagt-puppet' && char.puppetRig) {
      const rms = computeAudioRmsAtTime(
        isSpeaking ? activeLine?.audioBuffer : undefined,
        timeInLine,
        isSpeaking,
        timeSec,
      );
      drawKurzgesagtPuppet(ctx, {
        rig: char.puppetRig,
        timeSec,
        gesture: isSpeaking ? activeLine?.line.gesture || 'explain' : 'idle',
        emotionStyle: isSpeaking ? activeLine?.line.emotionStyle : 'neutral',
        isSpeaking,
        rmsAmplitude: rms,
        anchorX: x,
        baseY: y,
        targetHeight: puppetTargetHeight,
        showSpeakerLabel: false,
        dimmed: false,
        flipX: effectiveFlipX,
      });
    } else {
      const avatarImg = char.avatarDataUrl ? imageMap.get(char.avatarDataUrl) : undefined;
      drawCharacterCard(
        ctx,
        char,
        avatarImg,
        x,
        y,
        scale,
        isSpeaking,
        timeSec,
        effectiveFlipX,
      );
    }
  });

  // 4. Sitcom Foreground Desk/Counter Layer (subtle parallax inside 1800x1920!)
  if (
    hasReadySitcomBack &&
    scene.sitcomShowProps !== false &&
    sitcomLayers?.bgForegroundCanvas &&
    isDrawableReady(sitcomLayers.bgForegroundCanvas)
  ) {
    const parallaxX = (camXForParallax - STAGE_WIDTH / 2) * -0.1;
    drawImageAspectFill(
      ctx,
      sitcomLayers.bgForegroundCanvas,
      STAGE_WIDTH,
      STAGE_HEIGHT,
      parallaxX,
    );
  }

  // 5. Sitcom Atmosphere FX Overlay
  if (
    hasReadySitcomBack &&
    sitcomLayers?.bgAtmosphereCanvas &&
    isDrawableReady(sitcomLayers.bgAtmosphereCanvas)
  ) {
    drawImageAspectFill(
      ctx,
      sitcomLayers.bgAtmosphereCanvas,
      STAGE_WIDTH,
      STAGE_HEIGHT,
      0,
    );
  }

  // 6. Subtle zero-filter mood color wash so characters integrate naturally with room lighting
  if (scene.sitcomMood && MOOD_WASH_COLORS[scene.sitcomMood]) {
    ctx.save();
    ctx.fillStyle = MOOD_WASH_COLORS[scene.sitcomMood];
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    ctx.restore();
  }

  return {placements: ordered};
}

// --- Dynamic TikTok/Reels Subtitles ---
function chunkWords(words: string[], maxPerChunk = 4): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += maxPerChunk) {
    chunks.push(words.slice(i, i + maxPerChunk));
  }
  return chunks;
}

const HIGHLIGHT_COLOR_MAP: Record<SubtitleHighlightColor, {hex: string; glow: string}> = {
  gold: {hex: '#facc15', glow: 'rgba(250, 204, 21, 0.48)'},
  cyan: {hex: '#22d3ee', glow: 'rgba(34, 211, 238, 0.55)'},
  lime: {hex: '#a3e635', glow: 'rgba(163, 230, 53, 0.50)'},
  white: {hex: '#ffffff', glow: 'rgba(255, 255, 255, 0.25)'},
};

function getSubtitleCenterY(position: SubtitlePosition): number {
  if (position === 'top') return 310;
  if (position === 'center') return 980;
  // 80% of 1920px height — crisp lower area below table & above player controls
  return 1536;
}

interface CachedMeasuredWord {
  text: string;
  width: number;
  indexInChunk: number;
}

interface CachedSubtitleChunk {
  lines: CachedMeasuredWord[][];
  lineWidths: number[];
}

interface CachedSubtitleLayout {
  totalWords: number;
  maxChunkWords: number;
  spaceW: number;
  chunks: CachedSubtitleChunk[];
}

const SUBTITLE_FONT = '700 66px "Plus Jakarta Sans", sans-serif';
const SUBTITLE_MAX_WIDTH = 860;
const subtitleLayoutCache = new Map<string, CachedSubtitleLayout>();

function getSubtitleLayout(
  ctx: CanvasRenderingContext2D,
  displayText: string,
): CachedSubtitleLayout | null {
  const existing = subtitleLayoutCache.get(displayText);
  if (existing) return existing;

  const cleaned = displayText.replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!cleaned) return null;

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length === 0) return null;

  const maxChunkWords = words.length <= 5 ? words.length : 4;
  const rawChunks = chunkWords(words, maxChunkWords);
  const spaceW = ctx.measureText(' ').width;

  const chunks: CachedSubtitleChunk[] = rawChunks.map((rawChunk) => {
    const measured: CachedMeasuredWord[] = rawChunk.map((w, idx) => {
      const upper = w.toUpperCase();
      return {
        text: upper,
        width: ctx.measureText(upper).width,
        indexInChunk: idx,
      };
    });

    const lines: CachedMeasuredWord[][] = [];
    const lineWidths: number[] = [];
    let currentLine: CachedMeasuredWord[] = [];
    let currentLineWidth = 0;

    for (const mw of measured) {
      const needed =
        currentLine.length === 0 ? mw.width : currentLineWidth + spaceW + mw.width;
      if (currentLine.length > 0 && needed > SUBTITLE_MAX_WIDTH) {
        lines.push(currentLine);
        lineWidths.push(currentLineWidth);
        currentLine = [mw];
        currentLineWidth = mw.width;
      } else {
        currentLine.push(mw);
        currentLineWidth = needed;
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine);
      lineWidths.push(currentLineWidth);
    }

    return {lines, lineWidths};
  });

  const layout: CachedSubtitleLayout = {
    totalWords: words.length,
    maxChunkWords,
    spaceW,
    chunks,
  };
  if (subtitleLayoutCache.size >= 64) {
    const firstKey = subtitleLayoutCache.keys().next().value;
    if (firstKey !== undefined) subtitleLayoutCache.delete(firstKey);
  }
  subtitleLayoutCache.set(displayText, layout);
  return layout;
}

function drawDynamicSubtitles(
  ctx: CanvasRenderingContext2D,
  displayText: string,
  lineProgress: number,
  vibe: VisualVibe,
  position: SubtitlePosition,
  highlight: SubtitleHighlightColor | undefined,
): void {
  if (!displayText) return;

  const resolvedKey: SubtitleHighlightColor =
    highlight ||
    (vibe === 'Neon Cyberpunk' || vibe === 'Horror Misteri' ? 'cyan' : 'gold');
  const activeStyle = HIGHLIGHT_COLOR_MAP[resolvedKey];

  ctx.save();
  ctx.font = SUBTITLE_FONT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const layout = getSubtitleLayout(ctx, displayText);
  if (!layout || layout.chunks.length === 0) {
    ctx.restore();
    return;
  }

  const clampedProgress = Math.max(0, Math.min(0.999, lineProgress));
  const globalWordIdx = Math.min(
    layout.totalWords - 1,
    Math.floor(clampedProgress * layout.totalWords),
  );
  const chunkIdx = Math.min(
    layout.chunks.length - 1,
    Math.floor(globalWordIdx / layout.maxChunkWords),
  );
  const activeWordInChunk = globalWordIdx - chunkIdx * layout.maxChunkWords;
  const activeChunk = layout.chunks[chunkIdx];
  const {lines, lineWidths} = activeChunk;
  const spaceW = layout.spaceW;

  const lineHeight = 86;
  const centerY = getSubtitleCenterY(position);
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((lineWords, li) => {
    const totalW = lineWidths[li];
    let cursorX = (CANVAS_WIDTH - totalW) / 2;
    const y = startY + li * lineHeight;

    lineWords.forEach((mw) => {
      const isActive = mw.indexInChunk === activeWordInChunk;
      const rw = {text: mw.text, isActive, width: mw.width};
      ctx.save();
      const wordCenterX = cursorX + rw.width / 2;
      if (rw.isActive && resolvedKey !== 'white') {
        ctx.translate(wordCenterX, y);
        ctx.scale(1.09, 1.09);
        ctx.translate(-wordCenterX, -y);
      }

      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = 17;
      ctx.strokeStyle = 'rgba(9, 9, 11, 0.62)';
      ctx.strokeText(rw.text, cursorX, y + 6);

      ctx.lineWidth = 14;
      ctx.strokeStyle = '#09090b';
      ctx.strokeText(rw.text, cursorX, y);

      ctx.fillStyle = rw.isActive ? activeStyle.hex : '#ffffff';
      ctx.fillText(rw.text, cursorX, y);
      ctx.restore();

      cursorX += rw.width + spaceW;
    });
  });

  ctx.restore();
}

/**
 * Renders the 9:16 portrait video output (Stage 3 Preview & Stage 4 Export).
 * Zero ctx.filter and zero shadowBlur inside the render loop!
 */
export function renderFrameAtTime(
  ctx: CanvasRenderingContext2D,
  currentTimeSeconds: number,
  options: CanvasRenderOptions,
): void {
  const {
    timeline,
    storyboard,
    imageMap,
    enableParticles = true,
    hideSubtitles = false,
    subtitlePosition = 'bottom',
    subtitleHighlight,
    outputWidth,
    outputHeight,
  } = options;

  const targetW = outputWidth || ctx.canvas.width || CANVAS_WIDTH;
  const targetH = outputHeight || ctx.canvas.height || CANVAS_HEIGHT;

  ctx.save();
  ctx.clearRect(0, 0, targetW, targetH);

  // Unified logical 1080x1920 scale -> target export resolution
  if (targetW !== CANVAS_WIDTH || targetH !== CANVAS_HEIGHT) {
    ctx.scale(targetW / CANVAS_WIDTH, targetH / CANVAS_HEIGHT);
  }

  const state = getTimelineStateAtTime(timeline, currentTimeSeconds);
  if (!state.activeScene) {
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
    return;
  }

  const {activeScene, activeLine, lineProgress, activeSpeakerId} = state;
  const vibe = storyboard.visualVibe;

  const cam = resolveCameraPoseAtTime(
    timeline,
    activeScene,
    activeLine,
    lineProgress,
    currentTimeSeconds,
    {includeDrift: true},
  );

  // --- Unified World-to-Viewport Transform: translate(canvasW/2, canvasH/2) -> rotate -> scale(zoom) -> translate(-camX, -camY) ---
  ctx.save();
  ctx.translate(
    CANVAS_WIDTH / 2 + cam.shakeX + cam.driftX,
    CANVAS_HEIGHT / 2 + cam.shakeY + cam.driftY,
  );
  if (Math.abs(cam.tiltRad) > 0.0001) {
    ctx.rotate(cam.tiltRad);
  }
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.camX, -cam.camY);

  const {placements} = drawStageWorldContents(ctx, {
    scene: activeScene,
    activeLine,
    activeSpeakerId,
    camXForParallax: cam.camX,
    timeSec: currentTimeSeconds,
    options: {...options, enableParticles},
    targetHeightForSitcom: targetH,
  });

  ctx.restore();

  // Over-The-Shoulder 3D Foreground Partner Silhouette (zero ctx.filter!)
  if (cam.shot === 'over-shoulder' && !cam.isCustomCamera && placements.length >= 2) {
    const partnerEntry =
      placements.find((entry) => entry.char.id !== activeSpeakerId) || null;
    if (partnerEntry) {
      const scratch = getOtsScratch(targetW, targetH);
      const fgChar = partnerEntry.char;
      const fgSide: 'left' | 'right' = cam.speakerPos === 'left' ? 'right' : 'left';
      const fgAnchorX = fgSide === 'right' ? CANVAS_WIDTH - 45 : 45;
      const fgBaseY = 1790;
      const fgTargetHeight = Math.round(480 * partnerEntry.scale * 1.65);
      const fgFlipX = fgSide === 'right';

      if (scratch) {
        const sctx = scratch.ctx;
        const sx = scratch.canvas.width / CANVAS_WIDTH;
        const sy = scratch.canvas.height / CANVAS_HEIGHT;
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.globalCompositeOperation = 'source-over';
        sctx.clearRect(0, 0, scratch.canvas.width, scratch.canvas.height);
        sctx.scale(sx, sy);

        if (fgChar.animationMode === 'wayang-svg' && fgChar.wayangSvgText) {
          const rig =
            getCachedWayangRig(fgChar.wayangSvgText) ||
            parseWayangSvgRig(fgChar.wayangSvgText);
          if (rig) {
            renderWayangPuppet(sctx, {
              rig,
              timeSec: currentTimeSeconds,
              gesture: 'idle',
              phaseOffset: charPhaseOffset(fgChar.id),
              emotionStyle: 'neutral',
              isSpeaking: false,
              rmsAmplitude: 0,
              anchorX: fgAnchorX,
              baseY: fgBaseY,
              targetHeight: fgTargetHeight,
              showSpeakerLabel: false,
              dimmed: false,
              flipX: fgFlipX,
            });
          }
        } else if (fgChar.animationMode === 'kurzgesagt-puppet' && fgChar.puppetRig) {
          drawKurzgesagtPuppet(sctx, {
            rig: fgChar.puppetRig,
            timeSec: currentTimeSeconds,
            gesture: 'idle',
            emotionStyle: 'neutral',
            isSpeaking: false,
            rmsAmplitude: 0,
            anchorX: fgAnchorX,
            baseY: fgBaseY,
            targetHeight: fgTargetHeight,
            showSpeakerLabel: false,
            dimmed: false,
            flipX: fgFlipX,
          });
        } else {
          const avatarImg = fgChar.avatarDataUrl
            ? imageMap.get(fgChar.avatarDataUrl)
            : undefined;
          drawCharacterCard(
            sctx,
            fgChar,
            avatarImg,
            fgAnchorX,
            fgBaseY,
            partnerEntry.scale * 1.65,
            false,
            currentTimeSeconds,
            fgFlipX,
          );
        }

        sctx.globalCompositeOperation = 'source-atop';
        sctx.fillStyle = 'rgba(10, 12, 18, 0.78)';
        sctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        sctx.restore();

        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.drawImage(scratch.canvas, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        ctx.restore();
      }
    }
  }

  // Gentle screen-space readability scrim
  ctx.fillStyle = getScrimGradient(ctx);
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Cinema Letterbox Bars (~9% top & bottom)
  if (cam.letterboxRatio > 0.005) {
    const barH = Math.round(CANVAS_HEIGHT * 0.09 * cam.letterboxRatio);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_WIDTH, barH);
    ctx.fillRect(0, CANVAS_HEIGHT - barH, CANVAS_WIDTH, barH);
  }

  // Crisp TikTok/Reels subtitles at 80% height (bottom default)
  if (!hideSubtitles && activeLine) {
    drawDynamicSubtitles(
      ctx,
      activeLine.line.displayText || activeLine.line.text,
      lineProgress,
      vibe,
      subtitlePosition,
      subtitleHighlight,
    );
  }

  // Smooth cross-fade dip ONLY when changing to a different room/location
  if (activeScene.index > 0) {
    const prevScene = timeline.scenes[activeScene.index - 1];
    if (prevScene && !isSameLocation(prevScene.scene, activeScene.scene)) {
      const timeInScene = Math.max(0, currentTimeSeconds - activeScene.startTime);
      const FADE_SEC = 0.35;
      if (timeInScene < FADE_SEC) {
        const fadeAlpha = Math.pow(1 - timeInScene / FADE_SEC, 2) * 0.88;
        ctx.fillStyle = `rgba(9, 11, 15, ${fadeAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      }
    }
  }

  ctx.restore();
}

/**
 * Renders the full Wide Director Stage (1800x1920) with interactive 9:16 Camera Viewfinder,
 * darkened outer mask, corner handles, and active character selection brackets.
 */
export function renderDirectorWideStage(
  ctx: CanvasRenderingContext2D,
  currentTimeSeconds: number,
  options: DirectorWideRenderOptions,
): {
  viewfinder: ViewfinderGeometry | null;
  characterBounds: Array<{
    characterId: string;
    x: number;
    y: number;
    scale: number;
    flipX: boolean;
    bounds: ReturnType<typeof getCharacterHitBounds>;
  }>;
  activeLine: ComputedLine | null;
  activeScene: ComputedScene | null;
} {
  const {
    timeline,
    selectedCharacterId,
    hoveredCharacterId,
    selectedLineId,
    isDraggingCamera,
    isDraggingCharacter,
  } = options;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  const state = getTimelineStateAtTime(timeline, currentTimeSeconds);
  if (!state.activeScene) {
    ctx.fillStyle = '#0B0D10';
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    ctx.restore();
    return {
      viewfinder: null,
      characterBounds: [],
      activeLine: null,
      activeScene: null,
    };
  }

  const forcedLine = selectedLineId
    ? timeline.lines.find((l) => l.line.id === selectedLineId) || null
    : null;
  const activeScene = forcedLine
    ? timeline.scenes[forcedLine.sceneIndex] || state.activeScene
    : state.activeScene;
  const activeLine = forcedLine || state.activeLine;

  const baseCam = resolveCameraPoseAtTime(
    timeline,
    activeScene,
    state.activeLine,
    state.lineProgress,
    currentTimeSeconds,
    {includeDrift: false, forceLine: forcedLine || undefined},
  );
  const cam = options.transientCamera
    ? {
        ...baseCam,
        camX: options.transientCamera.camX,
        camY: options.transientCamera.camY,
        zoom: options.transientCamera.zoom,
        tiltDeg: options.transientCamera.tiltDeg,
        tiltRad: (options.transientCamera.tiltDeg * Math.PI) / 180,
        isCustomCamera: true,
      }
    : baseCam;

  const {placements} = drawStageWorldContents(ctx, {
    scene: activeScene,
    activeLine,
    activeSpeakerId: activeLine?.speaker?.id ?? activeLine?.line.speakerId ?? null,
    camXForParallax: cam.camX,
    timeSec: currentTimeSeconds,
    options,
    targetHeightForSitcom: STAGE_HEIGHT,
    transientCharCoords: options.transientCharCoords,
  });

  // Subtle floor baseline & stage center guide lines in director mode
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.moveTo(STAGE_WIDTH / 2, 0);
  ctx.lineTo(STAGE_WIDTH / 2, STAGE_HEIGHT);
  ctx.stroke();
  ctx.restore();

  const characterBounds = placements.map((entry) => ({
    characterId: entry.char.id,
    charName: entry.char.name.trim() || 'Karakter',
    x: entry.x,
    y: entry.y,
    scale: entry.scale,
    flipX: entry.flipX,
    bounds: getCharacterHitBounds(entry.x, entry.y, entry.scale),
  }));

  // Draw crisp selection highlight for active/selected character + subtle name tag ONLY when hovered/selected
  const drawEditorNameTag = (x: number, y: number, label: string, isSelected: boolean) => {
    ctx.save();
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    const text = label.slice(0, 22);
    const tw = ctx.measureText(text).width;
    const pillW = tw + 26;
    const pillH = 38;
    const px = x - pillW / 2;
    const py = Math.min(STAGE_HEIGHT - pillH - 12, y + 22);

    ctx.fillStyle = isSelected ? 'rgba(11, 13, 16, 0.86)' : 'rgba(11, 13, 16, 0.68)';
    roundedRectPath(ctx, px, py, pillW, pillH, 10);
    ctx.fill();
    ctx.strokeStyle = isSelected ? 'rgba(34, 211, 238, 0.85)' : 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#e0f2fe' : '#e4e4e7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, py + pillH / 2 + 1);
    ctx.restore();
  };

  if (hoveredCharacterId && hoveredCharacterId !== selectedCharacterId) {
    const hovered = characterBounds.find((c) => c.characterId === hoveredCharacterId);
    if (hovered) {
      const b = hovered.bounds;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.40)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      roundedRectPath(ctx, b.left, b.top, b.width, b.height, 24);
      ctx.stroke();
      ctx.restore();
      drawEditorNameTag(hovered.x, hovered.y, hovered.charName, false);
    }
  }

  if (selectedCharacterId) {
    const selected = characterBounds.find((c) => c.characterId === selectedCharacterId);
    if (selected) {
      const b = selected.bounds;
      ctx.save();
      ctx.strokeStyle = isDraggingCharacter ? '#22d3ee' : 'rgba(34, 211, 238, 0.85)';
      ctx.lineWidth = 5;
      ctx.setLineDash([14, 10]);
      roundedRectPath(ctx, b.left, b.top, b.width, b.height, 24);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ground anchor marker
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(selected.x, selected.y, 12, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0B0D10';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      drawEditorNameTag(selected.x, selected.y, selected.charName, true);
    }
  }

  // --- 9:16 Camera Viewfinder Overlay ---
  const geo = getViewfinderGeometry(cam.camX, cam.camY, cam.zoom, cam.tiltDeg);
  const {nw, ne, se, sw} = geo.corners;

  // Darken outer region outside the 9:16 camera box using even-odd fill
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.rect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
  ctx.moveTo(nw.x, nw.y);
  ctx.lineTo(ne.x, ne.y);
  ctx.lineTo(se.x, se.y);
  ctx.lineTo(sw.x, sw.y);
  ctx.closePath();
  ctx.fill('evenodd');
  ctx.restore();

  // Subtle rule-of-thirds inside the viewfinder
  ctx.save();
  ctx.translate(geo.camX, geo.camY);
  ctx.rotate((geo.tiltDeg * Math.PI) / 180);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-geo.boxW / 6, -geo.boxH / 2);
  ctx.lineTo(-geo.boxW / 6, geo.boxH / 2);
  ctx.moveTo(geo.boxW / 6, -geo.boxH / 2);
  ctx.lineTo(geo.boxW / 6, geo.boxH / 2);
  ctx.moveTo(-geo.boxW / 2, -geo.boxH / 6);
  ctx.lineTo(geo.boxW / 2, -geo.boxH / 6);
  ctx.moveTo(-geo.boxW / 2, geo.boxH / 6);
  ctx.lineTo(geo.boxW / 2, geo.boxH / 6);
  ctx.stroke();

  // Crisp bright viewfinder frame border
  const frameColor = cam.isCustomCamera || isDraggingCamera ? '#22d3ee' : '#6366f1';
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = isDraggingCamera ? 10 : 7;
  ctx.strokeRect(-geo.boxW / 2, -geo.boxH / 2, geo.boxW, geo.boxH);

  // Label badge at top-left of camera box
  const label = `KAMERA 9:16 (${geo.zoom.toFixed(1)}x${cam.isCustomCamera ? ' · Kustom' : ''})`;
  ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
  const tw = ctx.measureText(label).width;
  const pillW = tw + 36;
  const pillH = 48;
  const pillX = -geo.boxW / 2 + 16;
  const pillY = Math.max(-geo.boxH / 2 + 16, -geo.boxH / 2 - 58);

  ctx.fillStyle = 'rgba(11, 13, 16, 0.90)';
  roundedRectPath(ctx, pillX, pillY, pillW, pillH, 12);
  ctx.fill();
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f4f4f5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, pillX + 18, pillY + pillH / 2 + 1);
  ctx.restore();

  // 4 Interactive Corner Drag Handles
  ([nw, ne, se, sw] as Array<{x: number; y: number}>).forEach((corner) => {
    ctx.save();
    ctx.fillStyle = frameColor;
    ctx.beginPath();
    ctx.arc(corner.x, corner.y, 20, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  });

  ctx.restore();

  return {
    viewfinder: geo,
    characterBounds,
    activeLine,
    activeScene,
  };
}
