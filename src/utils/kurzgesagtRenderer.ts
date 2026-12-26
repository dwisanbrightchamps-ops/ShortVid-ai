import type {
  CharacterGesture,
  KurzgesagtAccessory,
  KurzgesagtArchetype,
  KurzgesagtConfig,
  KurzgesagtFacialHair,
  KurzgesagtHairStyle,
  KurzgesagtOutfitStyle,
} from '../types/studio';

export const PUPPET_WIDTH = 400;
export const PUPPET_HEIGHT = 500;

export const KURZGESAGT_ARCHETYPES: ReadonlyArray<{
  value: KurzgesagtArchetype;
  label: string;
}> = [
  {value: 'human', label: 'Manusia (Chibi)'},
  {value: 'bird', label: 'Burung Kurzgesagt'},
  {value: 'cat', label: 'Kucing'},
  {value: 'robot', label: 'Robot'},
];

export const KURZGESAGT_HAIR_STYLES: ReadonlyArray<{
  value: KurzgesagtHairStyle;
  label: string;
}> = [
  {value: 'none', label: 'Polos / Tanpa Rambut'},
  {value: 'short', label: 'Pendek Rapi'},
  {value: 'spiky', label: 'Spiky / Berduri'},
  {value: 'bob', label: 'Bob'},
  {value: 'long', label: 'Panjang'},
  {value: 'curly', label: 'Keriting / Afro'},
  {value: 'hijab', label: 'Hijab'},
];

export const KURZGESAGT_OUTFIT_STYLES: ReadonlyArray<{
  value: KurzgesagtOutfitStyle;
  label: string;
}> = [
  {value: 'casual', label: 'Kaos Kasual'},
  {value: 'hoodie', label: 'Hoodie'},
  {value: 'suit', label: 'Jas & Dasi'},
  {value: 'dress', label: 'Gaun / Dress'},
  {value: 'jacket', label: 'Jaket'},
];

export const KURZGESAGT_ACCESSORIES: ReadonlyArray<{
  value: KurzgesagtAccessory;
  label: string;
}> = [
  {value: 'none', label: 'Tanpa Aksesoris'},
  {value: 'round_glasses', label: 'Kacamata Bulat'},
  {value: 'square_glasses', label: 'Kacamata Kotak'},
  {value: 'sunglasses', label: 'Kacamata Hitam'},
  {value: 'cap', label: 'Topi Baseball'},
  {value: 'headphones', label: 'Headphones'},
  {value: 'hat', label: 'Topi Bundar'},
];

export const KURZGESAGT_FACIAL_HAIR: ReadonlyArray<{
  value: KurzgesagtFacialHair;
  label: string;
}> = [
  {value: 'none', label: 'Polos'},
  {value: 'mustache', label: 'Kumis'},
  {value: 'beard', label: 'Jenggot'},
];

export const DEFAULT_KURZGESAGT_CONFIG: KurzgesagtConfig = {
  archetype: 'human',
  skinColor: '#f6c3a4',
  hairColor: '#2d2638',
  shirtColor: '#4f46e5',
  pantsColor: '#1e293b',
  accentColor: '#22d3ee',
  hairStyle: 'short',
  outfitStyle: 'hoodie',
  accessory: 'none',
  facialHair: 'none',
};

const VALID_ARCHETYPES = new Set<string>(KURZGESAGT_ARCHETYPES.map((o) => o.value));
const VALID_HAIRS = new Set<string>(KURZGESAGT_HAIR_STYLES.map((o) => o.value));
const VALID_OUTFITS = new Set<string>(KURZGESAGT_OUTFIT_STYLES.map((o) => o.value));
const VALID_ACCESSORIES = new Set<string>(KURZGESAGT_ACCESSORIES.map((o) => o.value));
const VALID_FACIAL_HAIRS = new Set<string>(KURZGESAGT_FACIAL_HAIR.map((o) => o.value));

export function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function normalizeKurzgesagtConfig(
  raw: unknown,
  fallbackOverrides?: Partial<KurzgesagtConfig>,
): KurzgesagtConfig {
  const base: KurzgesagtConfig = {...DEFAULT_KURZGESAGT_CONFIG, ...fallbackOverrides};
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const archetype = VALID_ARCHETYPES.has(String(obj.archetype || '').toLowerCase())
    ? (String(obj.archetype).toLowerCase() as KurzgesagtArchetype)
    : base.archetype;

  const hairStyle = VALID_HAIRS.has(String(obj.hairStyle || '').toLowerCase())
    ? (String(obj.hairStyle).toLowerCase() as KurzgesagtHairStyle)
    : base.hairStyle;

  const outfitStyle = VALID_OUTFITS.has(String(obj.outfitStyle || '').toLowerCase())
    ? (String(obj.outfitStyle).toLowerCase() as KurzgesagtOutfitStyle)
    : base.outfitStyle;

  const accessory = VALID_ACCESSORIES.has(String(obj.accessory || '').toLowerCase())
    ? (String(obj.accessory).toLowerCase() as KurzgesagtAccessory)
    : base.accessory;

  const facialHair = VALID_FACIAL_HAIRS.has(String(obj.facialHair || '').toLowerCase())
    ? (String(obj.facialHair).toLowerCase() as KurzgesagtFacialHair)
    : base.facialHair;

  return {
    archetype,
    skinColor: normalizeHexColor(obj.skinColor, base.skinColor),
    hairColor: normalizeHexColor(obj.hairColor, base.hairColor),
    shirtColor: normalizeHexColor(obj.shirtColor, base.shirtColor),
    pantsColor: normalizeHexColor(obj.pantsColor, base.pantsColor),
    accentColor: normalizeHexColor(obj.accentColor, base.accentColor),
    hairStyle,
    outfitStyle,
    accessory,
    facialHair,
    generatedAt:
      typeof obj.generatedAt === 'string' ? obj.generatedAt : new Date().toISOString(),
  };
}

export function createPresetKurzgesagtConfig(
  index: number,
  archetype: KurzgesagtArchetype = 'human',
): KurzgesagtConfig {
  const palettes: Array<Partial<KurzgesagtConfig>> = [
    {
      skinColor: '#f6c3a4',
      hairColor: '#2d2438',
      shirtColor: '#6366f1',
      pantsColor: '#1e293b',
      accentColor: '#22d3ee',
      hairStyle: 'bob',
      outfitStyle: 'hoodie',
    },
    {
      skinColor: '#edb490',
      hairColor: '#1e1b2e',
      shirtColor: '#0ea5e9',
      pantsColor: '#0f172a',
      accentColor: '#f59e0b',
      hairStyle: 'short',
      outfitStyle: 'jacket',
    },
    {
      skinColor: '#3b82f6',
      hairColor: '#60a5fa',
      shirtColor: '#dbeafe',
      pantsColor: '#f59e0b',
      accentColor: '#f59e0b',
      hairStyle: 'none',
      outfitStyle: 'casual',
    },
  ];
  const preset = palettes[Math.abs(index) % palettes.length];
  return normalizeKurzgesagtConfig({
    ...preset,
    archetype,
    accessory: 'none',
    facialHair: 'none',
  });
}

// --- Pure Color Math Helpers (no harsh black outlines!) ---
function parseHexRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, '#6366f1').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Negative amount darkens toward deep shadow (e.g. -0.15 = 15% darker).
 * Positive amount brightens gently toward white highlight (e.g. +0.16).
 */
export function shadeHex(hex: string, amount: number): string {
  const [r, g, b] = parseHexRgb(hex);
  if (amount < 0) {
    const f = 1 + amount;
    // Slight cool tint on shadows matches Kurzgesagt color harmony
    return rgbToHex(r * f * 0.98, g * f * 0.98, b * f * 1.02);
  }
  return rgbToHex(
    r + (255 - r) * amount,
    g + (255 - g) * amount,
    b + (255 - b) * amount,
  );
}

function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHexRgb(a);
  const [r2, g2, b2] = parseHexRgb(b);
  return rgbToHex(
    r1 + (r2 - r1) * t,
    g1 + (g2 - g1) * t,
    b1 + (b2 - b1) * t,
  );
}

// Reusable scratch canvas for zero-filter dimming of inactive Kurzgesagt puppets
let dimScratchCanvas: HTMLCanvasElement | null = null;
let dimScratchCtx: CanvasRenderingContext2D | null = null;

function getDimScratch(): {canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D} | null {
  if (typeof document === 'undefined') return null;
  if (!dimScratchCanvas) {
    dimScratchCanvas = document.createElement('canvas');
    dimScratchCanvas.width = PUPPET_WIDTH;
    dimScratchCanvas.height = PUPPET_HEIGHT;
    dimScratchCtx = dimScratchCanvas.getContext('2d');
  }
  if (!dimScratchCtx) return null;
  return {canvas: dimScratchCanvas, ctx: dimScratchCtx};
}

/**
 * Computes real RMS amplitude (0..1) from a ~45ms window of an AudioBuffer.
 * Falls back to a natural speech-like envelope when speaking without cached audio.
 */
export function computeAudioRmsAtTime(
  audioBuffer: AudioBuffer | undefined,
  timeInLineSec: number,
  isSpeaking: boolean,
  globalTimeSec: number,
): number {
  if (!isSpeaking) return 0;

  if (audioBuffer && audioBuffer.length > 0) {
    const sampleRate = audioBuffer.sampleRate;
    const centerSample = Math.floor(Math.max(0, timeInLineSec) * sampleRate);
    const windowSize = Math.floor(sampleRate * 0.045);
    const start = Math.max(
      0,
      Math.min(audioBuffer.length - 1, centerSample - Math.floor(windowSize / 2)),
    );
    const end = Math.min(audioBuffer.length, start + windowSize);
    const channel = audioBuffer.getChannelData(0);

    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i += 1) {
      const s = channel[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / count);
    return Math.max(0, Math.min(1, rms * 4.2));
  }

  const env =
    0.35 +
    0.35 * Math.sin(globalTimeSec * 14.5) +
    0.2 * Math.sin(globalTimeSec * 23.0 + 1.1);
  return Math.max(0.05, Math.min(0.85, env));
}

export type EmotionMood = 'angry' | 'sad' | 'shocked' | 'happy' | 'neutral';

export function parseEmotionMood(emotionStyle?: string): EmotionMood {
  const lower = (emotionStyle || '').toLowerCase();
  if (/angry|mad|furious|annoyed|sarcastic|marah|kesal|tegas|sewot/.test(lower)) {
    return 'angry';
  }
  if (/sad|crying|worried|nervous|scared|whisper|sedih|takut|cemas|panik|panic/.test(lower)) {
    return 'sad';
  }
  if (/shock|surpris|gasp|amazed|kaget|terkejut|heran/.test(lower)) {
    return 'shocked';
  }
  if (/happy|cheer|excit|joy|laugh|fun|playful|ceria|senang|gembira|lucu/.test(lower)) {
    return 'happy';
  }
  return 'neutral';
}

interface JointAngles {
  leftArm: number;
  rightArm: number;
  head: number;
  torsoLean: number;
  bounceY: number;
  legStretch: number;
}

function computeJointAngles(
  gesture: CharacterGesture,
  timeSec: number,
  isSpeaking: boolean,
  rms: number,
): JointAngles {
  const speakBeat = isSpeaking ? Math.sin(timeSec * 8.2) : 0;
  const idleBreath = Math.sin(timeSec * 2.1) * 0.03;

  switch (gesture) {
    case 'wave':
      return {
        leftArm: 0.2 + idleBreath,
        rightArm: -2.25 + Math.sin(timeSec * 10.5) * 0.38, // raised waving hand!
        head: Math.sin(timeSec * 3.8) * 0.07,
        torsoLean: Math.sin(timeSec * 3.8) * 0.025,
        bounceY: -Math.abs(Math.sin(timeSec * 5.2)) * 7,
        legStretch: 1 + Math.abs(Math.sin(timeSec * 5.2)) * 0.03,
      };
    case 'point':
      return {
        leftArm: 0.16 + speakBeat * 0.08,
        rightArm: -1.35 + Math.sin(timeSec * 4.5) * 0.06,
        head: isSpeaking ? speakBeat * 0.06 + 0.05 : 0.05,
        torsoLean: 0.045,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 8 : 0,
        legStretch: isSpeaking ? 1 + Math.abs(speakBeat) * 0.035 : 1,
      };
    case 'cheer':
      return {
        leftArm: 2.35 + Math.sin(timeSec * 9.5) * 0.15,
        rightArm: -2.35 - Math.sin(timeSec * 9.5) * 0.15,
        head: Math.sin(timeSec * 6.5) * 0.05 - 0.04,
        torsoLean: 0,
        bounceY: -Math.abs(Math.sin(timeSec * 8.0)) * 18,
        legStretch: 1 + Math.abs(Math.sin(timeSec * 8.0)) * 0.07,
      };
    case 'shrug':
      return {
        leftArm: 0.72 + Math.sin(timeSec * 3.2) * 0.08,
        rightArm: -0.72 - Math.sin(timeSec * 3.2) * 0.08,
        head: 0.13 + Math.sin(timeSec * 2.4) * 0.04,
        torsoLean: 0,
        bounceY: -3 + Math.sin(timeSec * 2.2) * 2.5,
        legStretch: 0.985,
      };
    case 'panic':
      return {
        leftArm: 2.25 + Math.sin(timeSec * 26) * 0.2,
        rightArm: -2.25 + Math.cos(timeSec * 26) * 0.2,
        head: Math.sin(timeSec * 28) * 0.07,
        torsoLean: Math.sin(timeSec * 20) * 0.035,
        bounceY: -Math.abs(Math.sin(timeSec * 16)) * 10,
        legStretch: 0.97 + Math.abs(Math.sin(timeSec * 16)) * 0.06,
      };
    case 'explain':
      return {
        leftArm: 0.38 + Math.sin(timeSec * 6.4) * (0.28 + rms * 0.32),
        rightArm: -0.38 - Math.sin(timeSec * 6.4 + 1.0) * (0.28 + rms * 0.32),
        head: isSpeaking ? speakBeat * (0.05 + rms * 0.06) : idleBreath,
        torsoLean: isSpeaking ? 0.035 : 0,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * (7 + rms * 7) : 0,
        legStretch: isSpeaking ? 1 + Math.abs(speakBeat) * 0.03 : 1,
      };
    case 'think':
      return {
        leftArm: 0.12 + idleBreath,
        rightArm: -1.15 + Math.sin(timeSec * 2.2) * 0.05,
        head: 0.12 + Math.sin(timeSec * 2.0) * 0.03,
        torsoLean: -0.02,
        bounceY: Math.sin(timeSec * 2.0) * 2,
        legStretch: 1,
      };
    case 'facepalm':
      return {
        leftArm: 0.12 + idleBreath,
        rightArm: -1.85 + Math.sin(timeSec * 2.4) * 0.03,
        head: 0.18 + Math.sin(timeSec * 2.4) * 0.025,
        torsoLean: 0.08,
        bounceY: 4,
        legStretch: 0.985,
      };
    case 'crossed_arms':
      return {
        leftArm: -0.22 + idleBreath * 0.4,
        rightArm: 0.22 - idleBreath * 0.4,
        head: isSpeaking ? speakBeat * 0.035 - 0.02 : -0.02,
        torsoLean: -0.03,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 4 : 0,
        legStretch: 1,
      };
    case 'hands_on_hips':
      return {
        leftArm: 0.65 + idleBreath * 0.5,
        rightArm: -0.65 - idleBreath * 0.5,
        head: isSpeaking ? speakBeat * 0.045 - 0.03 : -0.03,
        torsoLean: -0.02,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 5.5 : 0,
        legStretch: 1.01,
      };
    case 'whisper':
      return {
        leftArm: 0.18 + idleBreath,
        rightArm: -1.35 + Math.sin(timeSec * 4.5) * 0.04,
        head: 0.09,
        torsoLean: 0.12,
        bounceY: 2,
        legStretch: 0.99,
      };
    case 'laugh_hold': {
      const osc = Math.sin(timeSec * 12.2);
      return {
        leftArm: 0.35 + Math.abs(osc) * 0.12,
        rightArm: -0.35 - Math.abs(osc) * 0.12,
        head: -0.09 + osc * 0.1,
        torsoLean: -0.06 + osc * 0.06,
        bounceY: -Math.abs(osc) * 10,
        legStretch: 0.98 + Math.abs(osc) * 0.045,
      };
    }
    case 'slam':
      return {
        leftArm: 0.48,
        rightArm: -0.8 + Math.sin(timeSec * 14) * 0.08,
        head: 0.05,
        torsoLean: 0.12,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 6 : 2,
        legStretch: 0.98,
      };
    case 'idle':
    default:
      return {
        leftArm: 0.16 + idleBreath + (isSpeaking ? speakBeat * 0.16 : 0),
        rightArm: -0.16 - idleBreath - (isSpeaking ? speakBeat * 0.16 : 0),
        head: isSpeaking ? speakBeat * 0.05 : idleBreath * 0.7,
        torsoLean: isSpeaking ? 0.02 : 0,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 7 : Math.sin(timeSec * 2.1) * 2.2,
        legStretch: isSpeaking ? 1 + Math.abs(speakBeat) * 0.025 : 1,
      };
  }
}

// =====================================================================
//  PROCEDURAL KURZGESAGT FACE (Eyes, Brows, Blush, Audio-reactive Mouth)
// =====================================================================
function drawKurzgesagtEyesAndBrows(
  ctx: CanvasRenderingContext2D,
  leftEye: {x: number; y: number},
  rightEye: {x: number; y: number},
  timeSec: number,
  mood: EmotionMood,
  isSpeaking: boolean,
  rms: number,
  eyeColor: string,
  browColor: string,
  eyeRadiusBase = 11.5,
  isRobot = false,
): void {
  const blinkCycle = timeSec % 3.2;
  const isBlinking = blinkCycle > 3.08;
  const eyeRadius = mood === 'shocked' ? eyeRadiusBase + 2 : eyeRadiusBase;

  const drawOne = (x: number, y: number, side: 'left' | 'right') => {
    ctx.save();
    if (isRobot) {
      // Friendly glowing Kurzgesagt robot LED eyes
      if (isBlinking) {
        ctx.fillStyle = eyeColor;
        ctx.beginPath();
        ctx.roundRect(x - 13, y - 3, 26, 6, 3);
        ctx.fill();
      } else if (mood === 'happy' && !isSpeaking && rms < 0.08) {
        ctx.strokeStyle = eyeColor;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x, y + 6, 11, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else {
        ctx.fillStyle = eyeColor;
        ctx.beginPath();
        ctx.roundRect(x - 11, y - eyeRadius, 22, eyeRadius * 2, 11);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(x - 3.5, y - 4, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (isBlinking) {
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y + 2, 10.5, Math.PI * 0.14, Math.PI * 0.86);
      ctx.stroke();
    } else if (mood === 'happy' && !isSpeaking && rms < 0.08) {
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 4.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y + 5, 10.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.arc(x, y, eyeRadius, 0, Math.PI * 2);
      ctx.fill();

      // Primary crisp white corner sparkle
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x - 3.6, y - 4, 4.1, 0, Math.PI * 2);
      ctx.fill();

      // Tiny secondary glint
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.beginPath();
      ctx.arc(x + 3.8, y + 3.8, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Thin clean eyebrows comfortably ABOVE the eyes (never overlapping!)
    if (!isRobot) {
      const browY = y - 27;
      ctx.strokeStyle = browColor;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (mood === 'angry') {
        if (side === 'left') {
          ctx.moveTo(x - 10, browY - 3);
          ctx.lineTo(x + 11, browY + 4);
        } else {
          ctx.moveTo(x - 11, browY + 4);
          ctx.lineTo(x + 10, browY - 3);
        }
      } else if (mood === 'sad') {
        if (side === 'left') {
          ctx.moveTo(x - 10, browY + 4);
          ctx.lineTo(x + 11, browY - 3);
        } else {
          ctx.moveTo(x - 11, browY - 3);
          ctx.lineTo(x + 10, browY + 4);
        }
      } else if (mood === 'shocked') {
        ctx.arc(x, browY + 4, 12, Math.PI * 1.18, Math.PI * 1.82);
      } else if (mood === 'happy') {
        ctx.arc(x, browY + 7, 11, Math.PI * 1.2, Math.PI * 1.8);
      } else {
        ctx.moveTo(x - 9, browY + 1);
        ctx.quadraticCurveTo(x, browY - 2.5, x + 9, browY + 1);
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  drawOne(leftEye.x, leftEye.y, 'left');
  drawOne(rightEye.x, rightEye.y, 'right');
}

function drawHumanMouth(
  ctx: CanvasRenderingContext2D,
  mx: number,
  my: number,
  rms: number,
  mood: EmotionMood,
  lineColor: string,
  isRobot = false,
): void {
  ctx.save();
  ctx.translate(mx, my);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isRobot) {
    // Sleek digital equalizer / smile bar mouth
    if (rms < 0.08) {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, -5, 13, Math.PI * 0.2, Math.PI * 0.8);
      ctx.stroke();
    } else {
      const bars = 5;
      const barW = 5;
      const gap = 3;
      const totalW = bars * barW + (bars - 1) * gap;
      ctx.fillStyle = lineColor;
      for (let i = 0; i < bars; i += 1) {
        const wave = 0.55 + 0.45 * Math.sin(i * 1.4 + rms * 10);
        const h = Math.max(4, Math.min(20, 6 + rms * 18 * wave));
        const bx = -totalW / 2 + i * (barW + gap);
        ctx.beginPath();
        ctx.roundRect(bx, -h / 2, barW, h, 2.5);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (rms < 0.08) {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (mood === 'sad') {
      ctx.arc(0, 7, 9.5, Math.PI * 1.2, Math.PI * 1.8);
    } else if (mood === 'angry') {
      ctx.moveTo(-9, 2);
      ctx.lineTo(9, 0);
    } else if (mood === 'shocked') {
      ctx.fillStyle = '#4c1d3d';
      ctx.ellipse(0, 2, 6, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    } else {
      ctx.arc(0, -4.5, 11.5, Math.PI * 0.16, Math.PI * 0.84);
    }
    ctx.stroke();
  } else if (rms < 0.25) {
    ctx.fillStyle = '#4c1d3d';
    ctx.beginPath();
    ctx.ellipse(0, 2, 8.5, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (rms < 0.54) {
    const w = 13.5;
    const h = 10 + rms * 8;
    ctx.fillStyle = '#4c1d3d';
    ctx.beginPath();
    ctx.moveTo(-w, -3);
    ctx.lineTo(w, -3);
    ctx.quadraticCurveTo(w, h, 0, h);
    ctx.quadraticCurveTo(-w, h, -w, -3);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(0, h - 1, 9, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    const w = 17 + Math.min(5, rms * 5);
    const h = 16 + Math.min(9, rms * 9);
    ctx.fillStyle = '#4c1d3d';
    ctx.beginPath();
    ctx.moveTo(-w, -5);
    ctx.lineTo(w, -5);
    ctx.quadraticCurveTo(w + 2, h, 0, h);
    ctx.quadraticCurveTo(-w - 2, h, -w, -5);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-w, -5, w * 2, 5);
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(0, h - 2, w * 0.6, h * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

// =====================================================================
//  ACCESSORIES (Shared across Human / Cat / Robot / Bird)
// =====================================================================
function drawGlassesAndShades(
  ctx: CanvasRenderingContext2D,
  accessory: KurzgesagtAccessory,
  lx: number,
  ly: number,
  rx: number,
  ry: number,
  accentColor: string,
): void {
  if (
    accessory !== 'round_glasses' &&
    accessory !== 'square_glasses' &&
    accessory !== 'sunglasses'
  ) {
    return;
  }

  ctx.save();
  const midY = (ly + ry) / 2;
  const frameColor = '#1e293b';

  if (accessory === 'round_glasses') {
    const r = 21;
    // Soft translucent glass tint
    ctx.fillStyle = 'rgba(224, 242, 254, 0.22)';
    ctx.beginPath();
    ctx.arc(lx, ly, r, 0, Math.PI * 2);
    ctx.arc(rx, ry, r, 0, Math.PI * 2);
    ctx.fill();

    // Rim & bridge
    ctx.strokeStyle = frameColor;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(lx, ly, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx + r - 1, midY - 1);
    ctx.quadraticCurveTo((lx + rx) / 2, midY - 6, rx - r + 1, midY - 1);
    ctx.stroke();

    // Subtle lens glint
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx - 10, ly - 10);
    ctx.lineTo(lx - 4, ly - 14);
    ctx.moveTo(rx - 10, ry - 10);
    ctx.lineTo(rx - 4, ry - 14);
    ctx.stroke();
  } else if (accessory === 'square_glasses') {
    const w = 44;
    const h = 34;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.2)';
    ctx.beginPath();
    ctx.roundRect(lx - w / 2, ly - h / 2, w, h, 9);
    ctx.roundRect(rx - w / 2, ry - h / 2, w, h, 9);
    ctx.fill();

    ctx.strokeStyle = frameColor;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.roundRect(lx - w / 2, ly - h / 2, w, h, 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(rx - w / 2, ry - h / 2, w, h, 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx + w / 2, midY - 4);
    ctx.lineTo(rx - w / 2, midY - 4);
    ctx.stroke();
  } else if (accessory === 'sunglasses') {
    const w = 48;
    const h = 32;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(lx - w / 2, ly - h / 2 + 1, w, h, [8, 8, 16, 16]);
    ctx.roundRect(rx - w / 2, ry - h / 2 + 1, w, h, [8, 8, 16, 16]);
    ctx.fill();

    // Sleek bridge & brow bar
    ctx.fillRect(lx + w / 2 - 4, ly - 12, rx - lx - w + 8, 7);
    // Subtle colored temple hint
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(lx - w / 2 - 2, ly - 11, 5, 6, 2);
    ctx.roundRect(rx + w / 2 - 3, ry - 11, 5, 6, 2);
    ctx.fill();

    // Crisp glossy diagonal highlight stripes
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    const drawGlint = (cx: number, cy: number) => {
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 11);
      ctx.lineTo(cx - 2, cy - 11);
      ctx.lineTo(cx - 14, cy + 12);
      ctx.lineTo(cx - 20, cy + 12);
      ctx.closePath();
      ctx.fill();
    };
    drawGlint(lx, ly + 1);
    drawGlint(rx, ry + 1);
  }
  ctx.restore();
}

function drawHeadwear(
  ctx: CanvasRenderingContext2D,
  accessory: KurzgesagtAccessory,
  accentColor: string,
  crownY: number,
  headHalfW: number,
): void {
  if (accessory !== 'cap' && accessory !== 'headphones' && accessory !== 'hat') return;
  ctx.save();

  if (accessory === 'headphones') {
    const bandDark = shadeHex(accentColor, -0.18);
    // Over-ear headband
    ctx.strokeStyle = bandDark;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(200, crownY + 62, headHalfW + 8, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    // Soft top cushion highlight
    ctx.strokeStyle = shadeHex(accentColor, 0.14);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(200, crownY + 62, headHalfW + 9, Math.PI * 1.28, Math.PI * 1.72);
    ctx.stroke();

    // Earcups
    const cupY = crownY + 66;
    const drawCup = (cx: number) => {
      ctx.fillStyle = bandDark;
      ctx.beginPath();
      ctx.roundRect(cx - 13, cupY - 26, 26, 52, 13);
      ctx.fill();
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.roundRect(cx - 8, cupY - 19, 16, 38, 8);
      ctx.fill();
      ctx.fillStyle = shadeHex(accentColor, 0.25);
      ctx.beginPath();
      ctx.arc(cx, cupY - 5, 4.5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawCup(200 - headHalfW - 4);
    drawCup(200 + headHalfW + 4);
  } else if (accessory === 'cap') {
    const capDark = shadeHex(accentColor, -0.16);
    const capLight = shadeHex(accentColor, 0.12);
    // Rounded baseball cap dome
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.ellipse(200, crownY + 26, headHalfW + 3, 44, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle sheen on front crown
    ctx.fillStyle = capLight;
    ctx.beginPath();
    ctx.ellipse(186, crownY + 4, 24, 14, -0.25, 0, Math.PI * 2);
    ctx.fill();

    // Cute top button
    ctx.fillStyle = capDark;
    ctx.beginPath();
    ctx.arc(200, crownY - 18, 7, 0, Math.PI * 2);
    ctx.fill();

    // Sweeping front brim
    ctx.fillStyle = capDark;
    ctx.beginPath();
    ctx.ellipse(212, crownY + 27, headHalfW + 14, 12, 0.04, 0, Math.PI * 2);
    ctx.fill();
  } else if (accessory === 'hat') {
    const hatDark = shadeHex(accentColor, -0.22);
    // Brim
    ctx.fillStyle = hatDark;
    ctx.beginPath();
    ctx.ellipse(200, crownY + 24, headHalfW + 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    // Rounded bowler crown
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(200 - headHalfW * 0.72, crownY - 34, headHalfW * 1.44, 58, [36, 36, 8, 8]);
    ctx.fill();
    // Ribbon band
    ctx.fillStyle = hatDark;
    ctx.fillRect(200 - headHalfW * 0.72, crownY + 6, headHalfW * 1.44, 11);
    // Highlight
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.ellipse(180, crownY - 14, 14, 8, -0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// =====================================================================
//  HAIR LAYERS (Back & Front)
// =====================================================================
function drawHairBack(
  ctx: CanvasRenderingContext2D,
  hairStyle: KurzgesagtHairStyle,
  hairColor: string,
): void {
  if (hairStyle === 'none' || hairStyle === 'short' || hairStyle === 'spiky') return;
  const backColor = shadeHex(hairColor, -0.15);
  ctx.save();
  ctx.fillStyle = backColor;

  if (hairStyle === 'bob') {
    ctx.beginPath();
    ctx.roundRect(116, 114, 168, 126, [84, 84, 38, 38]);
    ctx.fill();
  } else if (hairStyle === 'long') {
    ctx.beginPath();
    ctx.roundRect(114, 108, 172, 184, [86, 86, 48, 48]);
    ctx.fill();
  } else if (hairStyle === 'curly') {
    const puffs = [
      [130, 130, 42],
      [154, 96, 44],
      [200, 84, 46],
      [246, 96, 44],
      [270, 130, 42],
      [126, 172, 34],
      [274, 172, 34],
    ];
    puffs.forEach(([px, py, pr]) => {
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (hairStyle === 'hijab') {
    // Graceful full back drape wrapping head & cascading smoothly over shoulders
    ctx.beginPath();
    ctx.moveTo(116, 168);
    ctx.arc(200, 158, 86, Math.PI * 0.96, Math.PI * 2.04);
    ctx.quadraticCurveTo(290, 232, 274, 276);
    ctx.quadraticCurveTo(200, 298, 126, 276);
    ctx.quadraticCurveTo(110, 232, 116, 168);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawHairFront(
  ctx: CanvasRenderingContext2D,
  hairStyle: KurzgesagtHairStyle,
  hairColor: string,
): void {
  if (hairStyle === 'none') return;
  const hi = shadeHex(hairColor, 0.14);
  ctx.save();
  ctx.fillStyle = hairColor;

  if (hairStyle === 'short') {
    // Smooth Kurzgesagt dome cap with playful side sweep
    ctx.beginPath();
    ctx.arc(200, 152, 79, Math.PI * 1.04, Math.PI * 1.96);
    ctx.quadraticCurveTo(268, 126, 250, 124);
    ctx.quadraticCurveTo(212, 108, 164, 128);
    ctx.quadraticCurveTo(136, 136, 122, 146);
    ctx.closePath();
    ctx.fill();

    // Soft sideburn tufts
    ctx.beginPath();
    ctx.roundRect(122, 140, 14, 30, 7);
    ctx.roundRect(264, 140, 14, 30, 7);
    ctx.fill();

    // Soft sheen arc
    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.ellipse(180, 102, 26, 9, -0.25, 0, Math.PI * 2);
    ctx.fill();
  } else if (hairStyle === 'spiky') {
    // Cute thick rounded spikes fanning cleanly along top crown
    ctx.beginPath();
    ctx.arc(200, 152, 79, Math.PI * 1.04, Math.PI * 1.96);
    ctx.quadraticCurveTo(240, 114, 200, 118);
    ctx.quadraticCurveTo(160, 114, 122, 146);
    ctx.closePath();
    ctx.fill();

    const spikes: Array<[number, number, number, number, number]> = [
      [152, 102, 24, 36, -0.55],
      [182, 82, 26, 42, -0.22],
      [216, 80, 26, 44, 0.18],
      [248, 102, 24, 36, 0.52],
    ];
    spikes.forEach(([sx, sy, rw, rh, rot]) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rw / 2, rh / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.ellipse(188, 92, 18, 7, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (hairStyle === 'bob') {
    // Smooth arched bangs & side cheek locks framing face
    ctx.beginPath();
    ctx.arc(200, 154, 80, Math.PI * 0.98, Math.PI * 2.02);
    ctx.quadraticCurveTo(270, 132, 256, 124);
    ctx.quadraticCurveTo(212, 108, 152, 128);
    ctx.quadraticCurveTo(130, 138, 120, 160);
    ctx.closePath();
    ctx.fill();

    // Cute side locks
    ctx.beginPath();
    ctx.roundRect(118, 146, 20, 86, [0, 0, 12, 14]);
    ctx.roundRect(262, 146, 20, 86, [0, 0, 14, 12]);
    ctx.fill();

    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.ellipse(178, 102, 26, 9, -0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (hairStyle === 'long') {
    // Parted forehead bangs framing face symmetrically
    ctx.beginPath();
    ctx.arc(200, 154, 80, Math.PI * 0.98, Math.PI * 2.02);
    ctx.quadraticCurveTo(260, 130, 212, 114);
    ctx.quadraticCurveTo(188, 128, 134, 138);
    ctx.closePath();
    ctx.fill();

    // Side strands softly hugging jaw
    ctx.beginPath();
    ctx.roundRect(118, 148, 18, 120, [0, 0, 12, 12]);
    ctx.roundRect(264, 148, 18, 120, [0, 0, 12, 12]);
    ctx.fill();

    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.ellipse(180, 100, 26, 9, -0.25, 0, Math.PI * 2);
    ctx.fill();
  } else if (hairStyle === 'curly') {
    const topPuffs = [
      [148, 116, 24],
      [176, 100, 26],
      [208, 98, 28],
      [240, 106, 25],
      [260, 124, 21],
    ];
    topPuffs.forEach(([px, py, pr]) => {
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.arc(174, 92, 9, 0, Math.PI * 2);
    ctx.arc(206, 86, 10, 0, Math.PI * 2);
    ctx.fill();
  } else if (hairStyle === 'hijab') {
    // Clean upper forehead band framing oval face cleanly without covering eyes
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(200, 160, 82, Math.PI * 0.96, Math.PI * 2.04);
    ctx.quadraticCurveTo(270, 126, 200, 114);
    ctx.quadraticCurveTo(130, 126, 118, 168);
    ctx.closePath();
    ctx.fill();

    // Soft top highlight on hijab crown
    ctx.fillStyle = hi;
    ctx.beginPath();
    ctx.ellipse(178, 99, 28, 10, -0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawFacialHair(
  ctx: CanvasRenderingContext2D,
  facialHair: KurzgesagtFacialHair,
  hairColor: string,
): void {
  if (facialHair === 'none') return;
  ctx.save();
  ctx.fillStyle = shadeHex(hairColor, -0.06);

  if (facialHair === 'mustache') {
    ctx.beginPath();
    ctx.moveTo(200, 180);
    ctx.quadraticCurveTo(185, 174, 176, 184);
    ctx.quadraticCurveTo(188, 188, 200, 184);
    ctx.quadraticCurveTo(212, 188, 224, 184);
    ctx.quadraticCurveTo(215, 174, 200, 180);
    ctx.closePath();
    ctx.fill();
  } else if (facialHair === 'beard') {
    // Symmetrical rounded jaw beard cradling the chin comfortably below mouth
    ctx.beginPath();
    ctx.arc(200, 166, 74, Math.PI * 0.15, Math.PI * 0.85);
    ctx.quadraticCurveTo(168, 206, 200, 208);
    ctx.quadraticCurveTo(232, 206, 266, 199);
    ctx.closePath();
    ctx.fill();
    // Sideburn taper blending into cheeks
    ctx.beginPath();
    ctx.roundRect(128, 170, 14, 30, 7);
    ctx.roundRect(258, 170, 14, 30, 7);
    ctx.fill();
  }

  ctx.restore();
}

// =====================================================================
//  HUMAN / CAT / ROBOT PARAMETRIC DRAWING
// =====================================================================
function drawBipedTorso(
  ctx: CanvasRenderingContext2D,
  config: KurzgesagtConfig,
): void {
  const {shirtColor, skinColor, accentColor, outfitStyle, archetype} = config;
  const shirtDark = shadeHex(shirtColor, -0.11);
  const shirtLight = shadeHex(shirtColor, 0.1);
  const neckShadow = shadeHex(skinColor, -0.15);

  ctx.save();

  // Optional cute cat tail behind torso
  if (archetype === 'cat') {
    ctx.strokeStyle = shadeHex(skinColor, -0.15);
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(234, 344);
    ctx.bezierCurveTo(298, 344, 316, 290, 296, 258);
    ctx.stroke();
  }

  // A-line dress flare (drawn first under main capsule)
  if (outfitStyle === 'dress') {
    const dressGrad = ctx.createLinearGradient(200, 280, 200, 396);
    dressGrad.addColorStop(0, shirtColor);
    dressGrad.addColorStop(1, shirtDark);
    ctx.fillStyle = dressGrad;
    ctx.beginPath();
    ctx.moveTo(148, 292);
    ctx.lineTo(252, 292);
    ctx.quadraticCurveTo(278, 360, 284, 392);
    ctx.quadraticCurveTo(200, 408, 116, 392);
    ctx.quadraticCurveTo(122, 360, 148, 292);
    ctx.closePath();
    ctx.fill();

    // Cute accent hem ribbon
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(122, 384);
    ctx.quadraticCurveTo(200, 398, 278, 384);
    ctx.stroke();
  }

  // Main rounded capsule torso (x: 142..258, y: 222..362)
  const torsoGrad = ctx.createLinearGradient(200, 222, 200, 362);
  torsoGrad.addColorStop(0, shirtColor);
  torsoGrad.addColorStop(1, shirtDark);
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.roundRect(142, 222, 116, 140, [48, 48, 38, 38]);
  ctx.fill();

  // Clip outfit details neatly inside torso capsule
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(142, 222, 116, 140, [48, 48, 38, 38]);
  ctx.clip();

  // Subtle side lighting highlight (left edge)
  ctx.fillStyle = shirtLight;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.ellipse(160, 278, 16, 48, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  if (outfitStyle === 'casual') {
    // Clean crew neck opening in 15%-darker skin tone
    ctx.fillStyle = neckShadow;
    ctx.beginPath();
    ctx.ellipse(200, 224, 24, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    // Minimalist chest stripe accent
    ctx.fillStyle = accentColor;
    ctx.fillRect(142, 286, 116, 14);
  } else if (outfitStyle === 'hoodie') {
    // Cozy curved hood collar shadow
    ctx.fillStyle = shadeHex(shirtColor, -0.18);
    ctx.beginPath();
    ctx.ellipse(200, 228, 38, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = neckShadow;
    ctx.beginPath();
    ctx.ellipse(200, 222, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Drawstrings
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(186, 242);
    ctx.lineTo(184, 276);
    ctx.moveTo(214, 242);
    ctx.lineTo(216, 270);
    ctx.stroke();

    // Tiny aglet dots
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(184, 278, 3.8, 0, Math.PI * 2);
    ctx.arc(216, 272, 3.8, 0, Math.PI * 2);
    ctx.fill();

    // Front kangaroo pocket
    ctx.fillStyle = shadeHex(shirtColor, -0.14);
    ctx.beginPath();
    ctx.roundRect(166, 306, 68, 38, [12, 12, 18, 18]);
    ctx.fill();
  } else if (outfitStyle === 'suit') {
    // Crisp white inner shirt V-shape
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(176, 220);
    ctx.lineTo(224, 220);
    ctx.lineTo(200, 302);
    ctx.closePath();
    ctx.fill();

    // Neat accent tie
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(194, 232);
    ctx.lineTo(206, 232);
    ctx.lineTo(203, 244);
    ctx.lineTo(197, 244);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(197, 244);
    ctx.lineTo(203, 244);
    ctx.lineTo(209, 286);
    ctx.lineTo(200, 298);
    ctx.lineTo(191, 286);
    ctx.closePath();
    ctx.fill();

    // Tailored dark lapels
    ctx.fillStyle = shadeHex(shirtColor, -0.2);
    ctx.beginPath();
    ctx.moveTo(164, 220);
    ctx.lineTo(184, 220);
    ctx.lineTo(200, 298);
    ctx.lineTo(166, 260);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(236, 220);
    ctx.lineTo(216, 220);
    ctx.lineTo(200, 298);
    ctx.lineTo(234, 260);
    ctx.closePath();
    ctx.fill();

    // Small lapel pin
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(174, 264, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (outfitStyle === 'dress') {
    ctx.fillStyle = neckShadow;
    ctx.beginPath();
    ctx.ellipse(200, 224, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    // Waist belt ribbon
    ctx.fillStyle = accentColor;
    ctx.fillRect(142, 294, 116, 11);
  } else if (outfitStyle === 'jacket') {
    // Center tee panel
    ctx.fillStyle = mixHex(accentColor, '#f8fafc', 0.4);
    ctx.fillRect(184, 222, 32, 140);
    // Neck opening
    ctx.fillStyle = neckShadow;
    ctx.beginPath();
    ctx.ellipse(200, 224, 21, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    // Jacket front edges
    ctx.fillStyle = shadeHex(shirtColor, -0.18);
    ctx.fillRect(180, 222, 6, 140);
    ctx.fillRect(214, 222, 6, 140);
    // Cute chest badge
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(156, 262, 16, 10, 4);
    ctx.fill();
  }

  // Robot chest power core
  if (archetype === 'robot') {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(178, 268, 44, 28, 8);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(191, 282, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.roundRect(202, 278, 12, 8, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore(); // end torso clip

  // Short sturdy neck capsule drawn on top of torso collar (15% darker than skinColor)
  // extending upward into head so head NEVER floats!
  ctx.fillStyle = neckShadow;
  ctx.beginPath();
  ctx.roundRect(184, 206, 32, 34, 12);
  ctx.fill();

  ctx.restore();
}

function drawBipedArm(
  ctx: CanvasRenderingContext2D,
  config: KurzgesagtConfig,
  side: 'left' | 'right',
  shoulderX: number,
  shoulderY: number,
  angle: number,
): void {
  const isBackArm = side === 'left';
  const sleeveColor = isBackArm ? shadeHex(config.shirtColor, -0.15) : config.shirtColor;
  const handColor = isBackArm ? shadeHex(config.skinColor, -0.15) : config.skinColor;
  const armLen = 78;
  const armW = 26;
  const dirX = side === 'left' ? -10 : 10; // gentle relaxed outward flare

  ctx.save();
  ctx.translate(shoulderX, shoulderY);
  ctx.rotate(angle);

  // Seamless rounded shoulder capsule anchored at (0, 0) overlapping the torso edge
  ctx.strokeStyle = sleeveColor;
  ctx.lineWidth = armW;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(dirX, armLen);
  ctx.stroke();

  // Subtle robot wrist ring
  if (config.archetype === 'robot') {
    ctx.strokeStyle = config.accentColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(dirX - 10, armLen - 12);
    ctx.lineTo(dirX + 10, armLen - 12);
    ctx.stroke();
  }

  // Cute rounded hand sphere at end
  ctx.fillStyle = handColor;
  ctx.beginPath();
  ctx.arc(dirX, armLen + 4, 14, 0, Math.PI * 2);
  ctx.fill();

  // Soft highlight dot on front hand
  if (!isBackArm) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(dirX - 4, armLen, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBipedLegs(
  ctx: CanvasRenderingContext2D,
  config: KurzgesagtConfig,
): void {
  const leftLegColor = shadeHex(config.pantsColor, -0.12);
  const rightLegColor = config.pantsColor;
  const leftShoeColor = shadeHex(config.accentColor, -0.12);
  const rightShoeColor = config.accentColor;

  ctx.save();
  // Legs tucked securely inside torso bottom (y=346..438)
  ctx.lineCap = 'round';

  ctx.strokeStyle = leftLegColor;
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(175, 348);
  ctx.lineTo(173, 434);
  ctx.stroke();

  ctx.strokeStyle = rightLegColor;
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(225, 348);
  ctx.lineTo(227, 434);
  ctx.stroke();

  // Cute rounded oval shoes resting on shadow at y=455
  const drawShoe = (cx: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx, 444, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    // Crisp flat sole
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.roundRect(cx - 19, 447, 38, 6.5, 3.25);
    ctx.fill();
  };
  drawShoe(169, leftShoeColor);
  drawShoe(231, rightShoeColor);

  ctx.restore();
}

function drawBipedHead(
  ctx: CanvasRenderingContext2D,
  config: KurzgesagtConfig,
  timeSec: number,
  rms: number,
  mood: EmotionMood,
  isSpeaking: boolean,
): void {
  const {archetype, skinColor, hairColor, accentColor, hairStyle, accessory, facialHair} =
    config;
  const earShadow = shadeHex(skinColor, -0.12);
  const cheekBlush = mixHex(skinColor, '#fb7185', 0.36);

  // Back hair layer behind ears & head
  if (archetype !== 'robot') {
    drawHairBack(ctx, hairStyle, hairColor);
  }

  // Cat rounded ears on crown
  if (archetype === 'cat') {
    const drawCatEar = (cx: number, cy: number, rot: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = skinColor;
      ctx.beginPath();
      ctx.moveTo(-22, 18);
      ctx.quadraticCurveTo(0, -34, 22, 18);
      ctx.closePath();
      ctx.fill();
      // Soft pink inner ear
      ctx.fillStyle = mixHex(accentColor, '#fda4af', 0.65);
      ctx.beginPath();
      ctx.moveTo(-12, 12);
      ctx.quadraticCurveTo(0, -18, 12, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawCatEar(146, 108, -0.45);
    drawCatEar(254, 108, 0.45);
  }

  // Robot antenna & ear bolts
  if (archetype === 'robot') {
    ctx.save();
    ctx.strokeStyle = shadeHex(skinColor, -0.2);
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(200, 96);
    ctx.lineTo(200, 62);
    ctx.stroke();

    const pulse = isSpeaking ? 1 + Math.sin(timeSec * 14) * 0.14 : 1;
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(200, 56, 11 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.arc(196, 52, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Side ear hubs
    ctx.fillStyle = shadeHex(skinColor, -0.18);
    ctx.beginPath();
    ctx.roundRect(112, 146, 18, 36, 9);
    ctx.roundRect(270, 146, 18, 36, 9);
    ctx.fill();
    ctx.restore();
  }

  // Side ears (human / cat with non-hijab hair)
  if (archetype === 'human' && hairStyle !== 'hijab') {
    ctx.fillStyle = earShadow;
    ctx.beginPath();
    ctx.ellipse(126, 166, 13, 17, -0.1, 0, Math.PI * 2);
    ctx.ellipse(274, 166, 13, 17, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Main Head Shape
  if (archetype === 'robot') {
    const hGrad = ctx.createRadialGradient(178, 128, 18, 200, 162, 92);
    hGrad.addColorStop(0, shadeHex(skinColor, 0.12));
    hGrad.addColorStop(1, skinColor);
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.roundRect(122, 92, 156, 138, 44);
    ctx.fill();

    // Sleek dark visor screen
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(136, 114, 128, 96, 30);
    ctx.fill();
  } else {
    // Smooth large cute chibi head (radius ~76 at 200,162)
    const headGrad = ctx.createRadialGradient(178, 132, 14, 200, 162, 86);
    headGrad.addColorStop(0, shadeHex(skinColor, 0.08));
    headGrad.addColorStop(0.75, skinColor);
    headGrad.addColorStop(1, shadeHex(skinColor, -0.08));
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(200, 162, 76, 72, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft cheek blush (non-robot)
  if (archetype !== 'robot') {
    ctx.save();
    ctx.fillStyle = cheekBlush;
    ctx.globalAlpha = mood === 'happy' ? 0.5 : 0.34;
    ctx.beginPath();
    ctx.ellipse(154, 179, 12, 7, 0, 0, Math.PI * 2);
    ctx.ellipse(246, 179, 12, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Cat tiny nose & delicate whiskers
  if (archetype === 'cat') {
    ctx.save();
    ctx.fillStyle = mixHex(accentColor, '#fb7185', 0.55);
    ctx.beginPath();
    ctx.moveTo(194, 170);
    ctx.lineTo(206, 170);
    ctx.lineTo(200, 177);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = shadeHex(skinColor, -0.28);
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(148, 174);
    ctx.lineTo(122, 170);
    ctx.moveTo(148, 181);
    ctx.lineTo(124, 184);
    ctx.moveTo(252, 174);
    ctx.lineTo(278, 170);
    ctx.moveTo(252, 181);
    ctx.lineTo(276, 184);
    ctx.stroke();
    ctx.restore();
  }

  // Facial Hair (behind mouth line so open mouth stays expressive)
  if (archetype !== 'robot') {
    drawFacialHair(ctx, facialHair, hairColor);
  }

  // Procedural Eyes, Eyebrows & Audio-reactive Mouth
  const leftEye = {x: 172, y: 158};
  const rightEye = {x: 228, y: 158};
  const eyeColor = archetype === 'robot' ? accentColor : '#1e293b';
  const browColor = archetype === 'robot' ? accentColor : shadeHex(hairColor, -0.1);
  drawKurzgesagtEyesAndBrows(
    ctx,
    leftEye,
    rightEye,
    timeSec,
    mood,
    isSpeaking,
    rms,
    eyeColor,
    browColor,
    11.5,
    archetype === 'robot',
  );
  drawHumanMouth(
    ctx,
    200,
    archetype === 'cat' ? 190 : 188,
    rms,
    mood,
    archetype === 'robot' ? accentColor : '#1e293b',
    archetype === 'robot',
  );

  // Glasses / Sunglasses directly aligned to eyes
  drawGlassesAndShades(ctx, accessory, leftEye.x, leftEye.y, rightEye.x, rightEye.y, accentColor);

  // Front hair bangs (except robot)
  if (archetype !== 'robot') {
    drawHairFront(ctx, hairStyle, hairColor);
  }

  // Hat / Cap / Headphones atop head
  drawHeadwear(ctx, accessory, accentColor, archetype === 'robot' ? 92 : 90, 77);
}

// =====================================================================
//  ICONIC KURZGESAGT BIRD ARCHETYPE
// =====================================================================
function drawBirdLegs(
  ctx: CanvasRenderingContext2D,
  beakLegColor: string,
): void {
  const backLeg = shadeHex(beakLegColor, -0.16);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawOneLeg = (x: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(x, 366);
    ctx.lineTo(x, 444);
    ctx.stroke();

    // Cute 3-toed flat bird feet resting on y=455
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(x, 444);
    ctx.lineTo(x - 16, 449);
    ctx.moveTo(x, 444);
    ctx.lineTo(x + 2, 450);
    ctx.moveTo(x, 444);
    ctx.lineTo(x + 17, 449);
    ctx.stroke();
  };

  drawOneLeg(178, backLeg);
  drawOneLeg(222, beakLegColor);
  ctx.restore();
}

function drawBirdWing(
  ctx: CanvasRenderingContext2D,
  bodyColor: string,
  side: 'left' | 'right',
  pivotX: number,
  pivotY: number,
  angle: number,
): void {
  const isBack = side === 'left';
  const fill = isBack ? shadeHex(bodyColor, -0.16) : shadeHex(bodyColor, -0.04);
  const highlight = shadeHex(bodyColor, 0.14);

  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate(angle);

  // Smooth rounded Kurzgesagt teardrop wing overlapping torso edge seamlessly
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (side === 'left') {
    ctx.moveTo(10, -18);
    ctx.bezierCurveTo(-40, 2, -52, 86, -24, 118);
    ctx.bezierCurveTo(-2, 134, 18, 92, 22, 40);
    ctx.closePath();
  } else {
    ctx.moveTo(-10, -18);
    ctx.bezierCurveTo(40, 2, 52, 86, 24, 118);
    ctx.bezierCurveTo(2, 134, -18, 92, -22, 40);
    ctx.closePath();
  }
  ctx.fill();

  if (!isBack) {
    ctx.fillStyle = highlight;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(12, 34, 11, 32, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function drawBirdBodyAndFace(
  ctx: CanvasRenderingContext2D,
  config: KurzgesagtConfig,
  timeSec: number,
  rms: number,
  mood: EmotionMood,
  isSpeaking: boolean,
  beakColor: string,
): void {
  const {skinColor, shirtColor, hairColor, accentColor, accessory} = config;

  // Cute crest feathers (jambul) at crown
  ctx.save();
  ctx.fillStyle = hairColor && hairColor !== '#2d2638' ? hairColor : shadeHex(skinColor, 0.14);
  const drawPlume = (ox: number, oy: number, rot: number, rx: number, ry: number) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawPlume(188, 118, -0.35, 11, 24);
  drawPlume(202, 110, 0.08, 12, 27);
  drawPlume(216, 120, 0.45, 10, 21);
  ctx.restore();

  // Iconic plump smooth Kurzgesagt egg/oval body
  const bodyGrad = ctx.createRadialGradient(176, 196, 26, 200, 260, 165);
  bodyGrad.addColorStop(0, shadeHex(skinColor, 0.12));
  bodyGrad.addColorStop(0.65, skinColor);
  bodyGrad.addColorStop(1, shadeHex(skinColor, -0.14));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(200, 124);
  ctx.bezierCurveTo(256, 124, 290, 206, 286, 292);
  ctx.bezierCurveTo(282, 358, 246, 386, 200, 386);
  ctx.bezierCurveTo(154, 386, 118, 358, 114, 292);
  ctx.bezierCurveTo(110, 206, 144, 124, 200, 124);
  ctx.closePath();
  ctx.fill();

  // Light soft belly patch (uses shirtColor softened slightly)
  const bellyFill = mixHex(shirtColor, '#f8fafc', 0.55);
  ctx.fillStyle = bellyFill;
  ctx.beginPath();
  ctx.ellipse(200, 304, 62, 68, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle decorative tail feathers peeking bottom-back
  ctx.fillStyle = shadeHex(skinColor, -0.2);
  ctx.beginPath();
  ctx.ellipse(128, 344, 24, 12, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // Cheek blush ovals
  ctx.save();
  ctx.fillStyle = '#fb7185';
  ctx.globalAlpha = mood === 'happy' ? 0.45 : 0.28;
  ctx.beginPath();
  ctx.ellipse(152, 224, 12, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(248, 224, 12, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Glossy round bird eyes & clean brows
  const leftEye = {x: 168, y: 196};
  const rightEye = {x: 232, y: 196};
  drawKurzgesagtEyesAndBrows(
    ctx,
    leftEye,
    rightEye,
    timeSec,
    mood,
    isSpeaking,
    rms,
    '#1e293b',
    shadeHex(skinColor, -0.35),
    12.5,
    false,
  );

  // Blunt rounded Kurzgesagt beak reacting to TTS audio RMS!
  const beakTop = shadeHex(beakColor, 0.08);
  const beakBottom = shadeHex(beakColor, -0.15);
  const openGap = Math.max(0, rms * 16);

  ctx.save();
  ctx.translate(200, 214);
  if (openGap > 1.8) {
    // Open mouth cavity inside beak
    ctx.fillStyle = '#4c1d3d';
    ctx.beginPath();
    ctx.ellipse(0, 6 + openGap * 0.35, 16, 6 + openGap * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(0, 8 + openGap * 0.6, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lower mandible
  ctx.fillStyle = beakBottom;
  ctx.beginPath();
  ctx.moveTo(-16, 4 + openGap * 0.55);
  ctx.quadraticCurveTo(0, 22 + openGap * 0.85, 16, 4 + openGap * 0.55);
  ctx.closePath();
  ctx.fill();

  // Upper beak triangle (smooth rounded tip)
  ctx.fillStyle = beakTop;
  ctx.beginPath();
  ctx.moveTo(-21, 2 - openGap * 0.15);
  ctx.quadraticCurveTo(0, -13 - openGap * 0.15, 21, 2 - openGap * 0.15);
  ctx.quadraticCurveTo(0, 17 - openGap * 0.15, -21, 2 - openGap * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Optional glasses / headwear on bird crown
  drawGlassesAndShades(ctx, accessory, leftEye.x, leftEye.y, rightEye.x, rightEye.y, accentColor);
  drawHeadwear(ctx, accessory, accentColor, 128, 72);
}

// =====================================================================
//  PUBLIC DRAW API (Used identically in Stage 1, Stage 3, and Stage 4!)
// =====================================================================
export interface KurzgesagtDrawParams {
  rig: KurzgesagtConfig;
  timeSec: number;
  gesture: CharacterGesture;
  emotionStyle?: string;
  isSpeaking: boolean;
  rmsAmplitude: number;
  anchorX: number;
  baseY: number; // Bottom-center feet anchor in target canvas coords
  targetHeight: number;
  charLabel?: string;
  showSpeakerLabel?: boolean;
  dimmed?: boolean;
  flipX?: boolean;
}

/**
 * Draws the parametric Kurzgesagt avatar cleanly using Canvas 2D geometry
 * in a unified 400x500 coordinate space — zero black outlines, seamless joints!
 */
export function drawKurzgesagtPuppet(
  ctx: CanvasRenderingContext2D,
  params: KurzgesagtDrawParams,
): void {
  const {
    rig: rawRig,
    timeSec,
    gesture,
    emotionStyle,
    isSpeaking,
    rmsAmplitude,
    anchorX,
    baseY,
    targetHeight,
    charLabel,
    showSpeakerLabel = false,
    dimmed = false,
    flipX = false,
  } = params;

  const config = normalizeKurzgesagtConfig(rawRig);
  const scale = targetHeight / PUPPET_HEIGHT;
  const speakScale = isSpeaking ? 1.06 : 1.0;
  const angles = computeJointAngles(gesture, timeSec, isSpeaking, rmsAmplitude);
  const mood =
    gesture === 'panic'
      ? 'shocked'
      : gesture === 'shrug' && !emotionStyle
        ? 'neutral'
        : parseEmotionMood(emotionStyle);

  ctx.save();
  ctx.translate(anchorX, baseY);

  // Soft ground shadow ellipse centered at feet (y=455 in local space)
  const shadowScale = Math.max(0.68, 1 + angles.bounceY / 90);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(
    0,
    2,
    88 * scale * shadowScale * speakScale,
    16 * scale * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Map local 400x500 space anchored at feet center (200, 455)
  ctx.scale(scale * speakScale * (flipX ? -1 : 1), scale * speakScale);
  ctx.translate(-200, -455);

  const drawHierarchy = (target: CanvasRenderingContext2D) => {
    if (config.archetype === 'bird') {
      // Warm amber-orange fallback beak/feet if user accent is very dark
      const [ar, ag, ab] = parseHexRgb(config.accentColor);
      const lum = (0.299 * ar + 0.587 * ag + 0.114 * ab) / 255;
      const beakColor = lum < 0.25 ? '#f59e0b' : config.accentColor;

      // 1. Bird Legs (grounded with squash-stretch)
      target.save();
      target.translate(200, 455);
      target.scale(1 / Math.sqrt(angles.legStretch), angles.legStretch);
      target.translate(-200, -455);
      drawBirdLegs(target, beakColor);
      target.restore();

      // 2. Bouncing plump body + wings
      target.save();
      target.translate(0, angles.bounceY);
      target.translate(200, 310);
      target.rotate(angles.torsoLean + angles.head * 0.35);
      target.translate(-200, -310);

      // Back (left) wing
      drawBirdWing(target, config.skinColor, 'left', 124, 246, angles.leftArm);
      // Plump egg body & procedural bird face
      drawBirdBodyAndFace(target, config, timeSec, rmsAmplitude, mood, isSpeaking, beakColor);
      // Front (right) wing
      drawBirdWing(target, config.skinColor, 'right', 276, 246, angles.rightArm);

      target.restore();
      return;
    }

    // --- HUMAN / CAT / ROBOT HIERARCHY ---
    // 1. Legs (grounded with gentle squash-and-stretch)
    target.save();
    target.translate(200, 455);
    target.scale(1 / Math.sqrt(angles.legStretch), angles.legStretch);
    target.translate(-200, -455);
    drawBipedLegs(target, config);
    target.restore();

    // Upper body bounce group
    target.save();
    target.translate(0, angles.bounceY);

    // 2. Back (Left) Arm rotating around seamless shoulder pivot (146, 248)
    drawBipedArm(target, config, 'left', 146, 248, angles.leftArm);

    // 3. Torso capsule + outfit + sturdy neck (gentle lean)
    target.save();
    target.translate(200, 340);
    target.rotate(angles.torsoLean);
    target.translate(-200, -340);
    drawBipedTorso(target, config);
    target.restore();

    // 4. Head + Hair + Face + Accessories rotating around neckPivot (200, 224)
    target.save();
    target.translate(200, 224);
    target.rotate(angles.head);
    target.translate(-200, -224);
    drawBipedHead(target, config, timeSec, rmsAmplitude, mood, isSpeaking);
    target.restore();

    // 5. Front (Right) Arm rotating around seamless shoulder pivot (254, 248)
    drawBipedArm(target, config, 'right', 254, 248, angles.rightArm);

    target.restore(); // end upper body bounce
  };

  // Keep idle puppets crisp & un-dimmed (active speaker pops via 1.06x scale & badge)
  void dimmed;
  drawHierarchy(ctx);

  ctx.restore();

  // Active speaker clean name badge below feet
  if (showSpeakerLabel && isSpeaking && charLabel) {
    ctx.save();
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    const textW = ctx.measureText(charLabel).width;
    const pillW = Math.min(360, textW + 48);
    const pillH = 54;
    const labelY = baseY + 54;
    const px = anchorX - pillW / 2;
    const py = labelY - pillH / 2;

    ctx.fillStyle = 'rgba(11, 13, 16, 0.88)';
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, 27);
    ctx.fill();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#f4f4f5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(charLabel.slice(0, 18), anchorX, labelY + 1);
    ctx.restore();
  }
}
