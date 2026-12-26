import type {SitcomMood, SitcomPresetId} from '../types/studio';
import {svgToDataUrl} from './svgHelper';

export const SITCOM_DEFAULT_WIDTH = 1800;
export const SITCOM_DEFAULT_HEIGHT = 1920;

export const SITCOM_MOODS: readonly SitcomMood[] = ['pagi', 'sore', 'malam', 'hujan'] as const;

export const SITCOM_SKY_IDS: Record<SitcomMood, string> = {
  pagi: 'sky-pagi',
  sore: 'sky-sore',
  malam: 'sky-malam',
  hujan: 'sky-hujan',
};

export const SITCOM_FX_IDS: Record<SitcomMood, readonly string[]> = {
  pagi: ['fx-pagi-overlay', 'fx-pagi'],
  sore: ['fx-sore-overlay', 'fx-sore'],
  malam: ['fx-malam-overlay', 'fx-malam'],
  hujan: ['fx-hujan-overlay', 'fx-hujan'],
};

export const SITCOM_BACK_PROP_IDS = new Set([
  'props-ruang-tamu',
  'props-rooftop',
]);

export const SITCOM_FOREGROUND_PROP_IDS = new Set([
  'props-meja-kafe',
  'props-meja-podcast',
  'props-pkl-depan',
]);

export interface SitcomPresetOption {
  id: SitcomPresetId;
  label: string;
  path: string;
  fileName: string;
}

export const SITCOM_BACKGROUND_PRESETS: readonly SitcomPresetOption[] = [
  {
    id: 'kafe-warkop',
    label: 'Kafe / Warkop',
    path: '/backgrounds/set1-kafe-warkop-wide.svg',
    fileName: 'set1-kafe-warkop-wide.svg',
  },
  {
    id: 'ruang-tamu',
    label: 'Ruang Tamu',
    path: '/backgrounds/set2-ruang-tamu-wide.svg',
    fileName: 'set2-ruang-tamu-wide.svg',
  },
  {
    id: 'studio-podcast',
    label: 'Studio Podcast',
    path: '/backgrounds/set3-studio-podcast-wide.svg',
    fileName: 'set3-studio-podcast-wide.svg',
  },
  {
    id: 'teras-rooftop',
    label: 'Teras Rooftop',
    path: '/backgrounds/set4-teras-rooftop-wide.svg',
    fileName: 'set4-teras-rooftop-wide.svg',
  },
  {
    id: 'pedagang-kaki-lima',
    label: 'Pedagang Kaki Lima',
    path: '/backgrounds/set5-pedagang-kaki-lima-wide.svg',
    fileName: 'set5-pedagang-kaki-lima-wide.svg',
  },
] as const;

export interface SitcomViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SitcomBakedLayers {
  key: string;
  viewBox: SitcomViewBox;
  mood: SitcomMood;
  showProps: boolean;
  bgBackCanvas: HTMLCanvasElement;
  bgForegroundCanvas: HTMLCanvasElement | null;
  bgAtmosphereCanvas: HTMLCanvasElement | null;
  hasForegroundProps: boolean;
  hasAtmosphereOverlay: boolean;
  ready: boolean;
  readyPromise: Promise<SitcomBakedLayers | null>;
}

const bakedLayerCache = new Map<string, SitcomBakedLayers>();
const previewUrlCache = new Map<string, string>();
const MAX_BAKED_CACHE_ENTRIES = 18;

function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${text.length}-${(h >>> 0).toString(16)}`;
}

function getCacheKey(
  svgText: string,
  mood: SitcomMood,
  showProps: boolean,
  targetHeight: number,
): string {
  const safeH = Math.max(240, Math.round(targetHeight));
  return `sitcom:${hashText(svgText)}:${mood}:${showProps ? 1 : 0}:${safeH}`;
}

function parseViewBox(svgEl: Element): SitcomViewBox {
  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      return {x: parts[0], y: parts[1], width: parts[2], height: parts[3]};
    }
  }
  const wAttr = Number.parseFloat(svgEl.getAttribute('width') || '');
  const hAttr = Number.parseFloat(svgEl.getAttribute('height') || '');
  if (Number.isFinite(wAttr) && wAttr > 0 && Number.isFinite(hAttr) && hAttr > 0) {
    return {x: 0, y: 0, width: wAttr, height: hAttr};
  }
  return {x: 0, y: 0, width: SITCOM_DEFAULT_WIDTH, height: SITCOM_DEFAULT_HEIGHT};
}

function sanitizeDomTree(root: Element): void {
  const forbiddenTags = new Set([
    'script',
    'foreignobject',
    'iframe',
    'object',
    'embed',
    'audio',
    'video',
  ]);

  const toRemove: Element[] = [];
  const walk = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    if (forbiddenTags.has(tag)) {
      toRemove.push(el);
      return;
    }

    Array.from(el.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'xlink:href') &&
        /^(javascript:|https?:|\/\/)/i.test(val)
      ) {
        el.removeAttribute(attr.name);
      } else if (name === 'style' && /@import|javascript:|https?:|\/\//i.test(val)) {
        el.removeAttribute(attr.name);
      }
    });

    if (tag === 'style' && el.textContent) {
      el.textContent = el.textContent
        .replace(/@import[^;]+;?/gi, '')
        .replace(/url\(\s*['"]?\s*(?:https?:|\/\/|javascript:)[^)]*\)/gi, 'none');
    }

    Array.from(el.children).forEach(walk);
  };

  walk(root);
  toRemove.forEach((el) => el.remove());
}

function setElementVisibility(el: Element, visible: boolean): void {
  el.removeAttribute('hidden');
  const existingStyle = el.getAttribute('style') || '';
  const cleaned = existingStyle
    .replace(/\b(?:display|visibility)\s*:[^;]*(;|$)/gi, '')
    .trim();
  const base = cleaned ? `${cleaned.replace(/;?$/, ';')}` : '';

  if (visible) {
    if (el.getAttribute('display') === 'none') {
      el.removeAttribute('display');
    }
    if (el.getAttribute('visibility') === 'hidden') {
      el.removeAttribute('visibility');
    }
    // Clear opacity:0 only when element was explicitly hidden via opacity
    const cleanedOpacity = base.replace(/\bopacity\s*:\s*0(?:\.0+)?\s*(;|$)/gi, '');
    if (el.getAttribute('opacity') === '0') {
      el.removeAttribute('opacity');
    }
    el.setAttribute('style', `${cleanedOpacity}display:inline;visibility:visible;`);
  } else {
    el.setAttribute('display', 'none');
    el.setAttribute('style', `${base}display:none;`);
  }
}

function isSkyLayerId(id: string): boolean {
  return id === 'sky-pagi' || id === 'sky-sore' || id === 'sky-malam' || id === 'sky-hujan';
}

function isFxLayerId(id: string): boolean {
  for (const mood of SITCOM_MOODS) {
    if (SITCOM_FX_IDS[mood].includes(id)) return true;
  }
  return false;
}

function isMoodFxLayer(id: string, mood: SitcomMood): boolean {
  return SITCOM_FX_IDS[mood].includes(id);
}

function isPropLayerId(id: string): boolean {
  return id.startsWith('props-');
}

/**
 * Detects whether an SVG markup string is a Sitcom Overscan set:
 * has `data-sitcom-set` attribute or contains any `#sky-pagi|sore|malam|hujan` layer.
 */
export function isSitcomSvgMarkup(svgText: string): boolean {
  if (!svgText || typeof svgText !== 'string') return false;
  if (!/<svg[\s>]/i.test(svgText)) return false;

  if (
    /data-sitcom-set/i.test(svgText) ||
    /\bid\s*=\s*["']sky-(?:pagi|sore|malam|hujan)["']/i.test(svgText)
  ) {
    return true;
  }

  if (typeof DOMParser === 'undefined') return false;
  try {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return false;
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return false;
    if (svgEl.hasAttribute('data-sitcom-set')) return true;
    return Boolean(
      svgEl.querySelector('#sky-pagi, #sky-sore, #sky-malam, #sky-hujan'),
    );
  } catch {
    return false;
  }
}

/**
 * Extracts raw SVG XML from a `data:image/svg+xml` URL if present.
 */
export function extractSitcomSvgTextFromDataUrl(
  url?: string | null,
): string | null {
  if (!url || typeof url !== 'string' || !url.startsWith('data:image/svg+xml')) {
    return null;
  }
  const commaIdx = url.indexOf(',');
  if (commaIdx === -1) return null;
  const header = url.slice(0, commaIdx).toLowerCase();
  const payload = url.slice(commaIdx + 1);
  try {
    if (header.includes(';base64')) {
      return atob(payload);
    }
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

/**
 * Resolves the raw Sitcom SVG XML attached to a Scene (either directly stored
 * in `sitcomSvgText` or encoded in `backgroundUrl`).
 */
export function getSceneSitcomSvgText(scene: {
  sitcomSvgText?: string | null;
  backgroundUrl?: string | null;
}): string | null {
  if (scene.sitcomSvgText && isSitcomSvgMarkup(scene.sitcomSvgText)) {
    return scene.sitcomSvgText;
  }
  const fromUrl = extractSitcomSvgTextFromDataUrl(scene.backgroundUrl);
  if (fromUrl && isSitcomSvgMarkup(fromUrl)) {
    return fromUrl;
  }
  return null;
}

/**
 * Sanitizes an uploaded or fetched Sitcom SVG file while preserving `<defs>`, `<style>`,
 * `viewBox`, `data-sitcom-set`, and all sky/room/props/fx layers.
 */
export function sanitizeSitcomSvgForStorage(svgText: string): string | null {
  if (!svgText || typeof svgText !== 'string' || typeof DOMParser === 'undefined') {
    return null;
  }
  try {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return null;
    sanitizeDomTree(svgEl);
    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!svgEl.getAttribute('viewBox')) {
      const vb = parseViewBox(svgEl);
      svgEl.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${vb.height}`);
    }
    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return null;
  }
}

function applySitcomLayerStateToDoc(
  svgEl: Element,
  mood: SitcomMood,
  showProps: boolean,
): {hasForegroundProps: boolean; hasAtmosphereOverlay: boolean} {
  const activeSkyId = SITCOM_SKY_IDS[mood];
  let hasForegroundProps = false;
  let hasAtmosphereOverlay = false;

  const allWithId = Array.from(svgEl.querySelectorAll('[id]'));
  for (const el of allWithId) {
    const id = el.getAttribute('id') || '';
    if (isSkyLayerId(id)) {
      setElementVisibility(el, id === activeSkyId);
    } else if (isFxLayerId(id)) {
      const active = isMoodFxLayer(id, mood);
      setElementVisibility(el, active);
      if (active) hasAtmosphereOverlay = true;
    } else if (SITCOM_FOREGROUND_PROP_IDS.has(id)) {
      if (showProps) {
        hasForegroundProps = true;
        setElementVisibility(el, true);
      } else {
        setElementVisibility(el, false);
      }
    } else if (SITCOM_BACK_PROP_IDS.has(id) || isPropLayerId(id)) {
      setElementVisibility(el, showProps);
    }
  }

  return {hasForegroundProps, hasAtmosphereOverlay};
}

/**
 * Generates a single composite SVG data URL with the selected mood & prop toggle
 * purely for crisp Stage 2 / Stage 3 scene thumbnails.
 */
export function buildSitcomPreviewDataUrl(
  svgText: string,
  mood: SitcomMood = 'pagi',
  showProps = true,
): string | null {
  if (!svgText || typeof DOMParser === 'undefined') return null;
  const cacheKey = `${hashText(svgText)}:${mood}:${showProps ? 1 : 0}`;
  const existing = previewUrlCache.get(cacheKey);
  if (existing) return existing;

  try {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return null;
    sanitizeDomTree(svgEl);
    applySitcomLayerStateToDoc(svgEl, mood, showProps);
    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const dataUrl = svgToDataUrl(serialized);
    if (previewUrlCache.size >= 24) {
      const firstKey = previewUrlCache.keys().next().value;
      if (firstKey !== undefined) previewUrlCache.delete(firstKey);
    }
    previewUrlCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

function rasterizeSvgXmlToCanvas(
  svgXml: string,
  canvasWidth: number,
  canvasHeight: number,
): Promise<HTMLCanvasElement> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
      }
      resolve(canvas);
    };
    img.onerror = () => resolve(canvas);
    img.src = svgToDataUrl(svgXml);
  });
}

function wrapSvgDocument(
  viewBoxStr: string,
  width: number,
  height: number,
  defsXml: string,
  stylesXml: string,
  bodyXml: string,
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBoxStr}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet">
${defsXml}
${stylesXml}
${bodyXml}
</svg>`;
}

/**
 * Strips foreground table groups and FX overlay groups from a cloned SVG element
 * so only the back wall, sky, room base, and back props remain.
 */
function stripNonBackLayers(
  svgClone: Element,
  mood: SitcomMood,
  showProps: boolean,
): void {
  const activeSkyId = SITCOM_SKY_IDS[mood];
  const walkAndPrune = (parent: Element) => {
    const children = Array.from(parent.children);
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'defs' || tag === 'style' || tag === 'title' || tag === 'desc') {
        child.remove();
        continue;
      }
      const id = child.getAttribute('id') || '';
      if (isSkyLayerId(id)) {
        if (id === activeSkyId) {
          setElementVisibility(child, true);
        } else {
          child.remove();
        }
        continue;
      }
      if (isFxLayerId(id) || SITCOM_FOREGROUND_PROP_IDS.has(id)) {
        child.remove();
        continue;
      }
      if (!showProps && (SITCOM_BACK_PROP_IDS.has(id) || isPropLayerId(id))) {
        child.remove();
        continue;
      }
      if (showProps && (SITCOM_BACK_PROP_IDS.has(id) || isPropLayerId(id))) {
        setElementVisibility(child, true);
      }
      walkAndPrune(child);
    }
  };
  walkAndPrune(svgClone);
}

/**
 * Pre-bakes a Sitcom Overscan SVG (default 1800x1920) ONCE into up to 3 fast bitmap canvases:
 * 1. `bgBackCanvas`: active `#sky-{mood}`, `#room-base`, and back props (`#props-ruang-tamu`, `#props-rooftop`)
 * 2. `bgForegroundCanvas`: foreground desks/tables (`#props-meja-kafe`, `#props-meja-podcast`, `#props-pkl-depan`)
 * 3. `bgAtmosphereCanvas`: active `#fx-{mood}-overlay` drawn above characters for unified lighting
 */
export function bakeSitcomLayers(
  svgText: string,
  mood: SitcomMood = 'pagi',
  showProps = true,
  targetHeight = SITCOM_DEFAULT_HEIGHT,
): SitcomBakedLayers | null {
  if (!svgText || typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const key = getCacheKey(svgText, mood, showProps, targetHeight);
  const existing = bakedLayerCache.get(key);
  if (existing) return existing;

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
  } catch {
    return null;
  }

  const svgEl = doc.querySelector('svg');
  if (!svgEl) return null;

  sanitizeDomTree(svgEl);

  const viewBox = parseViewBox(svgEl);
  const viewBoxStr = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
  const scale = Math.max(0.2, Math.min(1.25, targetHeight / viewBox.height));
  const canvasW = Math.max(1, Math.round(viewBox.width * scale));
  const canvasH = Math.max(1, Math.round(viewBox.height * scale));

  const serializer = new XMLSerializer();
  const defsXml = Array.from(svgEl.querySelectorAll('defs'))
    .map((d) => serializer.serializeToString(d))
    .join('\n');
  const stylesXml = Array.from(svgEl.children)
    .filter((c) => c.tagName.toLowerCase() === 'style')
    .map((s) => serializer.serializeToString(s))
    .join('\n');

  // 1. Build Back Layer XML (preserves exact original element stacking order!)
  const backClone = svgEl.cloneNode(true) as Element;
  stripNonBackLayers(backClone, mood, showProps);
  const backBodyXml = Array.from(backClone.children)
    .map((el) => serializer.serializeToString(el))
    .join('\n');
  const backSvgXml = wrapSvgDocument(
    viewBoxStr,
    viewBox.width,
    viewBox.height,
    defsXml,
    stylesXml,
    backBodyXml,
  );

  // 2. Build Foreground Props Layer XML (only when showProps is active & table/counter exists)
  let fgSvgXml: string | null = null;
  if (showProps) {
    const fgNodes: string[] = [];
    const seenIds = new Set<string>();
    Array.from(svgEl.querySelectorAll('[id]')).forEach((el) => {
      const id = el.getAttribute('id') || '';
      if (!SITCOM_FOREGROUND_PROP_IDS.has(id) || seenIds.has(id)) return;
      seenIds.add(id);
      const clone = el.cloneNode(true) as Element;
      setElementVisibility(clone, true);
      fgNodes.push(serializer.serializeToString(clone));
    });
    if (fgNodes.length > 0) {
      fgSvgXml = wrapSvgDocument(
        viewBoxStr,
        viewBox.width,
        viewBox.height,
        defsXml,
        stylesXml,
        fgNodes.join('\n'),
      );
    }
  }

  // 3. Build Atmosphere FX Overlay Layer XML (`#fx-{mood}-overlay`)
  let fxSvgXml: string | null = null;
  const fxNodes: string[] = [];
  const seenFxIds = new Set<string>();
  Array.from(svgEl.querySelectorAll('[id]')).forEach((el) => {
    const id = el.getAttribute('id') || '';
    if (!isMoodFxLayer(id, mood) || seenFxIds.has(id)) return;
    seenFxIds.add(id);
    const clone = el.cloneNode(true) as Element;
    setElementVisibility(clone, true);
    fxNodes.push(serializer.serializeToString(clone));
  });
  if (fxNodes.length > 0) {
    fxSvgXml = wrapSvgDocument(
      viewBoxStr,
      viewBox.width,
      viewBox.height,
      defsXml,
      stylesXml,
      fxNodes.join('\n'),
    );
  }

  const placeholderCanvas = document.createElement('canvas');
  placeholderCanvas.width = 0;
  placeholderCanvas.height = 0;

  const entry: SitcomBakedLayers = {
    key,
    viewBox,
    mood,
    showProps,
    bgBackCanvas: placeholderCanvas,
    bgForegroundCanvas: null,
    bgAtmosphereCanvas: null,
    hasForegroundProps: Boolean(fgSvgXml),
    hasAtmosphereOverlay: Boolean(fxSvgXml),
    ready: false,
    readyPromise: Promise.resolve(null),
  };

  const backPromise = rasterizeSvgXmlToCanvas(backSvgXml, canvasW, canvasH);
  const fgPromise = fgSvgXml
    ? rasterizeSvgXmlToCanvas(fgSvgXml, canvasW, canvasH)
    : Promise.resolve(null);
  const fxPromise = fxSvgXml
    ? rasterizeSvgXmlToCanvas(fxSvgXml, canvasW, canvasH)
    : Promise.resolve(null);

  entry.readyPromise = Promise.all([backPromise, fgPromise, fxPromise]).then(
    ([backCanvas, fgCanvas, fxCanvas]) => {
      entry.bgBackCanvas = backCanvas;
      entry.bgForegroundCanvas = fgCanvas;
      entry.bgAtmosphereCanvas = fxCanvas;
      entry.ready = true;
      return entry;
    },
  );

  // Evict oldest cached entry if cache grows beyond limit (protects 16 GB laptop RAM)
  if (bakedLayerCache.size >= MAX_BAKED_CACHE_ENTRIES) {
    const oldestKey = bakedLayerCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = bakedLayerCache.get(oldestKey);
      if (oldest) {
        oldest.bgBackCanvas.width = 0;
        oldest.bgBackCanvas.height = 0;
        if (oldest.bgForegroundCanvas) {
          oldest.bgForegroundCanvas.width = 0;
          oldest.bgForegroundCanvas.height = 0;
        }
        if (oldest.bgAtmosphereCanvas) {
          oldest.bgAtmosphereCanvas.width = 0;
          oldest.bgAtmosphereCanvas.height = 0;
        }
      }
      bakedLayerCache.delete(oldestKey);
    }
  }

  bakedLayerCache.set(key, entry);
  return entry;
}

export function getCachedSitcomLayers(
  svgText: string,
  mood: SitcomMood = 'pagi',
  showProps = true,
  targetHeight = SITCOM_DEFAULT_HEIGHT,
): SitcomBakedLayers | null {
  if (!svgText) return null;
  const key = getCacheKey(svgText, mood, showProps, targetHeight);
  return bakedLayerCache.get(key) || null;
}

export async function preloadSitcomLayers(
  svgText: string,
  mood: SitcomMood = 'pagi',
  showProps = true,
  targetHeight = SITCOM_DEFAULT_HEIGHT,
): Promise<SitcomBakedLayers | null> {
  const entry = bakeSitcomLayers(svgText, mood, showProps, targetHeight);
  if (!entry) return null;
  if (entry.ready) return entry;
  return entry.readyPromise;
}

/**
 * Fetches one of the 5 built-in sitcom preset SVG files from `/public/backgrounds/`.
 * Guards against Vite/Express SPA HTML fallback responses (HTTP 200 returning index.html).
 */
export async function fetchSitcomPreset(
  presetId: SitcomPresetId,
): Promise<
  | {ok: true; preset: SitcomPresetOption; svgText: string}
  | {ok: false; preset: SitcomPresetOption; reason: string}
> {
  const preset = SITCOM_BACKGROUND_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return {
      ok: false,
      preset: SITCOM_BACKGROUND_PRESETS[0],
      reason: 'Preset sitkom tidak ditemukan.',
    };
  }

  try {
    const res = await fetch(preset.path, {cache: 'no-cache'});
    if (!res.ok) {
      return {
        ok: false,
        preset,
        reason: `File ${preset.path} belum ditemukan (HTTP ${res.status}).`,
      };
    }
    const text = await res.text();
    if (
      !text ||
      /<!doctype\s+html/i.test(text) ||
      /<html[\s>]/i.test(text) ||
      !/<svg[\s>]/i.test(text)
    ) {
      return {
        ok: false,
        preset,
        reason: `File ${preset.fileName} belum tersedia di folder public/backgrounds/.`,
      };
    }
    const sanitized = sanitizeSitcomSvgForStorage(text);
    if (!sanitized) {
      return {
        ok: false,
        preset,
        reason: `Isi file ${preset.fileName} bukan SVG yang valid.`,
      };
    }
    return {ok: true, preset, svgText: sanitized};
  } catch {
    return {
      ok: false,
      preset,
      reason: `Gagal memuat ${preset.path}.`,
    };
  }
}
