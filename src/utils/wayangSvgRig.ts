import type {
  CharacterEmotion,
  CharacterGesture,
  PivotPoint,
  WayangLayerId,
  WayangRigMeta,
} from '../types/studio';
import {svgToDataUrl} from './svgHelper';

export const WAYANG_DEFAULT_WIDTH = 400;
export const WAYANG_DEFAULT_HEIGHT = 500;

export const WAYANG_LAYER_IDS: readonly WayangLayerId[] = [
  'shadow',
  'leg-left',
  'leg-right',
  'upper-arm-left',
  'forearm-left',
  'torso',
  'upper-arm-right',
  'forearm-right',
  'head-base',
  'eyes-open',
  'eyes-blink',
  'mouth-closed',
  'mouth-small',
  'mouth-wide',
  'fx-shock',
  'eyes-happy',
  'eyes-angry',
  'eyes-sad',
  'eyes-shocked',
  'mouth-sad',
  'mouth-angry',
  'mouth-smug',
] as const;

export interface WayangViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WayangLayerEntry {
  id: WayangLayerId;
  pivot: PivotPoint;
  parentId: string | null;
  zOrder: number;
  svgDataUrl: string;
  image: HTMLImageElement;
  bakedCanvas?: HTMLCanvasElement;
}

export interface WayangRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WayangEyeAnchor {
  x: number;
  y: number;
  r: number;
}

export interface WayangFaceAnchors {
  headBox: WayangRect;
  eyesBox: WayangRect;
  leftEye: WayangEyeAnchor;
  rightEye: WayangEyeAnchor;
}

export interface WayangParsedRig {
  key: string;
  viewBox: WayangViewBox;
  layers: Partial<Record<WayangLayerId, WayangLayerEntry>>;
  orderedLayerIds: WayangLayerId[];
  anchors: WayangFaceAnchors;
  meta: WayangRigMeta;
  ready: boolean;
  readyPromise: Promise<WayangParsedRig>;
}

// Default anatomical fallback pivots normalized to 400x500 space if data-pivot is omitted
const DEFAULT_PIVOTS_400X500: Record<WayangLayerId, PivotPoint> = {
  shadow: {x: 200, y: 455},
  'leg-left': {x: 175, y: 348},
  'leg-right': {x: 225, y: 348},
  'upper-arm-left': {x: 146, y: 248},
  'forearm-left': {x: 128, y: 300},
  torso: {x: 200, y: 340},
  'upper-arm-right': {x: 254, y: 248},
  'forearm-right': {x: 272, y: 300},
  'head-base': {x: 200, y: 222},
  'eyes-open': {x: 200, y: 158},
  'eyes-blink': {x: 200, y: 158},
  'mouth-closed': {x: 200, y: 188},
  'mouth-small': {x: 200, y: 188},
  'mouth-wide': {x: 200, y: 188},
  'fx-shock': {x: 200, y: 120},
  'eyes-happy': {x: 200, y: 158},
  'eyes-angry': {x: 200, y: 158},
  'eyes-sad': {x: 200, y: 158},
  'eyes-shocked': {x: 200, y: 158},
  'mouth-sad': {x: 200, y: 188},
  'mouth-angry': {x: 200, y: 188},
  'mouth-smug': {x: 200, y: 188},
};

export type WayangEmotionCategory = CharacterEmotion | 'neutral';

export function parseWayangEmotion(emotionStyle?: string): WayangEmotionCategory {
  const lower = (emotionStyle || '').toLowerCase();
  if (!lower || lower === 'neutral') return 'neutral';
  if (/laugh|ngakak|tertawa|giggle|chuckle|hahaha|hilarious|kocak/.test(lower)) {
    return 'laugh';
  }
  if (/flirt|charming|love|gombal|cinta|romantis|manja|wink|sweet|blush/.test(lower)) {
    return 'flirt';
  }
  if (/idea|eureka|aha|brilliant|bright|punya ide|tercerahkan|jenius/.test(lower)) {
    return 'idea';
  }
  if (/shock|surpris|gasp|terkejut|kaget|melongo|amazed|stunned|whoa/.test(lower)) {
    return 'shocked';
  }
  if (/angry|mad|furious|annoyed|marah|kesal|sewot|ngamuk|geram|emosi|tegas/.test(lower)) {
    return 'angry';
  }
  if (/confus|puzzl|bingung|heran|clueless|huh|ragu/.test(lower)) {
    return 'confused';
  }
  if (/nervous|embarrass|anxious|scared|worried|grogi|malu|gugup|cemas|panik|panic|sweat|whisper/.test(lower)) {
    return 'nervous';
  }
  if (/sad|disappoint|cry|sedih|kecewa|murung|galau|pasrah|sigh|down/.test(lower)) {
    return 'sad';
  }
  if (/smug|confident|proud|sarcas|sombong|pede|bangga|tengil|cool|santai/.test(lower)) {
    return 'smug';
  }
  if (/happy|excit|cheer|joy|ceria|senang|gembira|seru|semangat|playful|fun/.test(lower)) {
    return 'happy';
  }
  return 'neutral';
}

// Bounded LRU in-memory cache keyed by SVG content hash (evicts oldest baked canvases to keep RAM lean)
const MAX_RIG_CACHE_ENTRIES = 10;
const rigCache = new Map<string, WayangParsedRig>();

function touchRigCache(key: string, entry: WayangParsedRig): void {
  if (rigCache.has(key)) {
    rigCache.delete(key);
  }
  rigCache.set(key, entry);
  while (rigCache.size > MAX_RIG_CACHE_ENTRIES) {
    const oldestKey = rigCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = rigCache.get(oldestKey);
    rigCache.delete(oldestKey);
    if (evicted) {
      Object.values(evicted.layers).forEach((layer) => {
        if (layer?.bakedCanvas) {
          layer.bakedCanvas.width = 0;
          layer.bakedCanvas.height = 0;
          layer.bakedCanvas = undefined;
        }
      });
    }
  }
}

// Reusable scratch canvas for zero-filter dimming of inactive Wayang puppets
let dimScratchCanvas: HTMLCanvasElement | null = null;
let dimScratchCtx: CanvasRenderingContext2D | null = null;

function getDimScratch(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (!dimScratchCanvas) {
    dimScratchCanvas = document.createElement('canvas');
  }
  if (dimScratchCanvas.width !== w || dimScratchCanvas.height !== h) {
    dimScratchCanvas.width = w;
    dimScratchCanvas.height = h;
    dimScratchCtx = dimScratchCanvas.getContext('2d');
  }
  if (!dimScratchCtx) {
    dimScratchCtx = dimScratchCanvas.getContext('2d');
  }
  if (!dimScratchCtx) return null;
  return {canvas: dimScratchCanvas, ctx: dimScratchCtx};
}

function hashSvgText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `wayang-${text.length}-${(h >>> 0).toString(16)}`;
}

function parseViewBox(svgEl: SVGSVGElement | Element): WayangViewBox {
  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
      return {x: parts[0], y: parts[1], width: parts[2], height: parts[3]};
    }
  }
  const wAttr = Number.parseFloat(svgEl.getAttribute('width') || '');
  const hAttr = Number.parseFloat(svgEl.getAttribute('height') || '');
  if (Number.isFinite(wAttr) && wAttr > 0 && Number.isFinite(hAttr) && hAttr > 0) {
    return {x: 0, y: 0, width: wAttr, height: hAttr};
  }
  return {x: 0, y: 0, width: WAYANG_DEFAULT_WIDTH, height: WAYANG_DEFAULT_HEIGHT};
}

function parsePivotAttr(
  el: Element,
  id: WayangLayerId,
  viewBox: WayangViewBox,
): PivotPoint {
  const raw = el.getAttribute('data-pivot');
  if (raw) {
    const parts = raw
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return {x: parts[0], y: parts[1]};
    }
  }
  const base = DEFAULT_PIVOTS_400X500[id];
  return {
    x: viewBox.x + (base.x / WAYANG_DEFAULT_WIDTH) * viewBox.width,
    y: viewBox.y + (base.y / WAYANG_DEFAULT_HEIGHT) * viewBox.height,
  };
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

    // Remove inline event handlers and dangerous external hrefs
    const attrs = Array.from(el.attributes);
    attrs.forEach((attr) => {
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

/**
 * Removes display:none / visibility:hidden / opacity:0 on the cloned layer root
 * so layers initially hidden inside the master SVG (eyes-blink, mouth-wide, fx-shock)
 * still rasterize cleanly into standalone HTMLImageElements.
 */
function forceLayerVisible(clone: Element): void {
  clone.removeAttribute('hidden');
  clone.removeAttribute('display');
  clone.removeAttribute('visibility');
  clone.removeAttribute('opacity');

  const existingStyle = clone.getAttribute('style') || '';
  const cleanedStyle = existingStyle
    .replace(/\b(?:display|opacity|visibility)\s*:[^;]*(;|$)/gi, '')
    .trim();
  const suffix = 'display:inline;opacity:1;visibility:visible;';
  clone.setAttribute(
    'style',
    cleanedStyle ? `${cleanedStyle.replace(/;?$/, ';')}${suffix}` : suffix,
  );
}

/**
 * Detects whether an SVG XML string follows the `wayang-v1` smart rig convention:
 * either `data-rig="wayang-v1"` or contains both `<g id="torso">` and `<g id="head-base">`.
 */
export function isWayangSvgMarkup(svgText: string): boolean {
  if (!svgText || typeof svgText !== 'string') return false;
  if (!/<svg[\s>]/i.test(svgText)) return false;

  // Quick attribute check before full DOM parse
  if (/data-rig\s*=\s*["']wayang-v1["']/i.test(svgText)) {
    return true;
  }

  if (typeof DOMParser === 'undefined') {
    return (
      /<g[^>]*\bid\s*=\s*["']torso["']/i.test(svgText) &&
      /<g[^>]*\bid\s*=\s*["']head-base["']/i.test(svgText)
    );
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return false;
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return false;
    if (svgEl.getAttribute('data-rig') === 'wayang-v1') return true;
    const torso = svgEl.querySelector('g#torso');
    const headBase = svgEl.querySelector('g#head-base');
    return Boolean(torso && headBase);
  } catch {
    return false;
  }
}

/**
 * Parses a single `wayang-v1` SVG file into modular rasterized HTMLImageElement layers
 * (sharing `<defs>` and full `viewBox` coordinates) with cached pivots & parent metadata.
 */
export function parseWayangSvgRig(svgText: string): WayangParsedRig | null {
  if (!svgText || typeof svgText !== 'string' || typeof DOMParser === 'undefined') {
    return null;
  }

  const key = hashSvgText(svgText);
  const cached = rigCache.get(key);
  if (cached) {
    touchRigCache(key, cached);
    return cached;
  }

  let doc: Document;
  try {
    const parser = new DOMParser();
    doc = parser.parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
  } catch {
    return null;
  }

  const svgEl = doc.querySelector('svg');
  if (!svgEl) return null;

  sanitizeDomTree(svgEl);

  const viewBox = parseViewBox(svgEl);
  const viewBoxStr = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
  const serializer = new XMLSerializer();

  // Extract all <defs> blocks concatenated so gradients/clipPaths/filters work in every layer
  const defsEls = Array.from(svgEl.querySelectorAll('defs'));
  const defsXml = defsEls.map((d) => serializer.serializeToString(d)).join('\n');

  // Preserve root <style> blocks if the SVG defines shared CSS classes
  const rootStylesXml = Array.from(svgEl.children)
    .filter((child) => child.tagName.toLowerCase() === 'style')
    .map((s) => serializer.serializeToString(s))
    .join('\n');

  // Record original SVG document appearance order (painter's z-order) of every <g> element
  const gDomOrder = new Map<Element, number>();
  Array.from(svgEl.querySelectorAll('g')).forEach((el, idx) => {
    gDomOrder.set(el, idx);
  });

  const layers: Partial<Record<WayangLayerId, WayangLayerEntry>> = {};
  const detectedLayers: WayangLayerId[] = [];
  const loadPromises: Promise<void>[] = [];

  for (const id of WAYANG_LAYER_IDS) {
    // Match <g id="..."> safely even if nested inside parent groups
    const found = svgEl.querySelector(`g#${CSS.escape(id)}`);
    if (!found) continue;

    const pivot = parsePivotAttr(found, id, viewBox);
    const parentId = found.getAttribute('data-parent')?.trim() || null;
    const zOrder = gDomOrder.get(found) ?? detectedLayers.length;

    // Deep clone the group, then remove any child group that belongs
    // to another extracted WAYANG_LAYER_ID so nested skeletal limbs don't double-render!
    const clone = found.cloneNode(true) as Element;
    for (const otherId of WAYANG_LAYER_IDS) {
      if (otherId === id) continue;
      const nested = clone.querySelector(`g#${CSS.escape(otherId)}`);
      if (nested) nested.remove();
    }

    forceLayerVisible(clone);
    const layerXml = serializer.serializeToString(clone);

    const wrappedSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBoxStr}" width="${viewBox.width}" height="${viewBox.height}" preserveAspectRatio="xMidYMid meet">
${defsXml}
${rootStylesXml}
${layerXml}
</svg>`;

    const svgDataUrl = svgToDataUrl(wrappedSvg);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.width = viewBox.width;
    img.height = viewBox.height;

    const entryRef: WayangLayerEntry = {
      id,
      pivot,
      parentId,
      zOrder,
      svgDataUrl,
      image: img,
    };

    const loadPromise = new Promise<void>((resolve) => {
      img.onload = () => {
        // Pre-bake SVG XML layer into a fast bitmap canvas once so export never re-rasterizes SVG per frame
        try {
          if (typeof document !== 'undefined' && viewBox.width > 0 && viewBox.height > 0) {
            // Supersample 2x (e.g. 400x500 -> 800x1000) so extreme close-up shots (1.65x) stay razor sharp!
            const maxSide = 1000;
            const bakeScale = Math.min(2, maxSide / Math.max(viewBox.width, viewBox.height));
            const bw = Math.max(1, Math.round(viewBox.width * bakeScale));
            const bh = Math.max(1, Math.round(viewBox.height * bakeScale));
            const canvas = document.createElement('canvas');
            canvas.width = bw;
            canvas.height = bh;
            const bctx = canvas.getContext('2d');
            if (bctx) {
              bctx.imageSmoothingEnabled = true;
              bctx.imageSmoothingQuality = 'high';
              bctx.drawImage(img, 0, 0, bw, bh);
              entryRef.bakedCanvas = canvas;
            }
          }
        } catch {
          // Keep HTMLImageElement fallback if bitmap baking fails
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = svgDataUrl;
    });
    loadPromises.push(loadPromise);

    layers[id] = entryRef;
    detectedLayers.push(id);
  }

  if (detectedLayers.length === 0) {
    return null;
  }

  const orderedLayerIds = [...detectedLayers].sort(
    (a, b) => (layers[a]?.zOrder ?? 0) - (layers[b]?.zOrder ?? 0),
  );

  // Measure exact head/eye anchors in SVG viewBox space (e.g. 0 0 400 500) using temporary hidden DOM <svg>
  const anchors = measureWayangFaceAnchors(svgEl, viewBox);

  const meta: WayangRigMeta = {
    layerCount: orderedLayerIds.length,
    hasBlink: Boolean(layers['eyes-blink']),
    hasLipSync: Boolean(layers['mouth-small'] || layers['mouth-wide']),
    hasFxShock: Boolean(layers['fx-shock']),
    detectedLayers: orderedLayerIds,
  };

  const entry: WayangParsedRig = {
    key,
    viewBox,
    layers,
    orderedLayerIds,
    anchors,
    meta,
    ready: false,
    readyPromise: Promise.resolve(null as unknown as WayangParsedRig),
  };

  entry.readyPromise = Promise.all(loadPromises).then(() => {
    entry.ready = true;
    return entry;
  });

  touchRigCache(key, entry);
  return entry;
}

function buildFallbackFaceAnchors(viewBox: WayangViewBox): WayangFaceAnchors {
  const sx = viewBox.width / WAYANG_DEFAULT_WIDTH;
  const sy = viewBox.height / WAYANG_DEFAULT_HEIGHT;
  const headBox: WayangRect = {
    x: viewBox.x + 125 * sx,
    y: viewBox.y + 72 * sy,
    width: 150 * sx,
    height: 155 * sy,
  };
  const eyesBox: WayangRect = {
    x: viewBox.x + 158 * sx,
    y: viewBox.y + 132 * sy,
    width: 84 * sx,
    height: 26 * sy,
  };
  const r = Math.max(4, 7 * Math.min(sx, sy));
  return {
    headBox,
    eyesBox,
    leftEye: {
      x: eyesBox.x + eyesBox.width * 0.2,
      y: eyesBox.y + eyesBox.height * 0.5,
      r,
    },
    rightEye: {
      x: eyesBox.x + eyesBox.width * 0.8,
      y: eyesBox.y + eyesBox.height * 0.5,
      r,
    },
  };
}

function getBoxInSvgSpace(
  el: SVGGraphicsElement,
  rootSvg: SVGSVGElement,
): WayangRect | null {
  try {
    const bb = el.getBBox();
    if (!Number.isFinite(bb.width) || !Number.isFinite(bb.height) || (bb.width <= 0 && bb.height <= 0)) {
      return null;
    }
    const rootCtm = rootSvg.getCTM?.();
    const elCtm = el.getCTM?.();
    if (!rootCtm || !elCtm) {
      return {x: bb.x, y: bb.y, width: bb.width, height: bb.height};
    }
    const rel = rootCtm.inverse().multiply(elCtm);
    const corners = [
      {x: bb.x, y: bb.y},
      {x: bb.x + bb.width, y: bb.y},
      {x: bb.x + bb.width, y: bb.y + bb.height},
      {x: bb.x, y: bb.y + bb.height},
    ].map((pt) => ({
      x: rel.a * pt.x + rel.c * pt.y + rel.e,
      y: rel.b * pt.x + rel.d * pt.y + rel.f,
    }));
    const minX = Math.min(...corners.map((c) => c.x));
    const maxX = Math.max(...corners.map((c) => c.x));
    const minY = Math.min(...corners.map((c) => c.y));
    const maxY = Math.max(...corners.map((c) => c.y));
    return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
  } catch {
    return null;
  }
}

/**
 * Temporarily mounts a hidden SVG clone matching viewBox in document.body to read
 * precise getBBox() coordinates for head-base, eyes-open, and exact eye circles/ellipses.
 */
function measureWayangFaceAnchors(
  sourceSvgEl: Element,
  viewBox: WayangViewBox,
): WayangFaceAnchors {
  const fallback = buildFallbackFaceAnchors(viewBox);
  if (typeof document === 'undefined' || !document.body) {
    return fallback;
  }

  const ns = 'http://www.w3.org/2000/svg';
  const tempSvg = document.createElementNS(ns, 'svg');
  tempSvg.setAttribute('viewBox', `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`);
  tempSvg.setAttribute('width', String(viewBox.width));
  tempSvg.setAttribute('height', String(viewBox.height));
  tempSvg.setAttribute('aria-hidden', 'true');
  tempSvg.style.position = 'absolute';
  tempSvg.style.left = '-9999px';
  tempSvg.style.top = '-9999px';
  tempSvg.style.visibility = 'hidden';
  tempSvg.style.pointerEvents = 'none';
  tempSvg.style.width = `${viewBox.width}px`;
  tempSvg.style.height = `${viewBox.height}px`;

  try {
    // Copy child nodes so transforms, <defs>, and nested groups remain intact
    Array.from(sourceSvgEl.childNodes).forEach((node) => {
      tempSvg.appendChild(node.cloneNode(true));
    });

    // Ensure hidden head/eye groups can be measured accurately
    const forceVisibleForMeasure = (el: Element | null) => {
      if (!el) return;
      forceLayerVisible(el);
      let parent: Element | null = el.parentElement;
      while (parent && parent !== tempSvg) {
        forceLayerVisible(parent);
        parent = parent.parentElement;
      }
    };

    const headEl = tempSvg.querySelector('g#head-base') as SVGGraphicsElement | null;
    const eyesEl =
      (tempSvg.querySelector('g#eyes-open') as SVGGraphicsElement | null) ||
      (tempSvg.querySelector('g#eyes-blink') as SVGGraphicsElement | null);
    forceVisibleForMeasure(headEl);
    forceVisibleForMeasure(eyesEl);

    // Strip fx-shock before measuring headBox so shock spikes don't distort crown bounds
    const shockEl = tempSvg.querySelector('g#fx-shock');
    if (shockEl) shockEl.remove();

    document.body.appendChild(tempSvg);

    const measuredHead = headEl ? getBoxInSvgSpace(headEl, tempSvg) : null;
    const measuredEyes = eyesEl ? getBoxInSvgSpace(eyesEl, tempSvg) : null;

    const headBox: WayangRect = measuredHead || fallback.headBox;
    const eyesBox: WayangRect =
      measuredEyes ||
      (measuredHead
        ? {
            x: measuredHead.x + measuredHead.width * 0.22,
            y: measuredHead.y + measuredHead.height * 0.36,
            width: measuredHead.width * 0.56,
            height: measuredHead.height * 0.18,
          }
        : fallback.eyesBox);

    // Locate <circle> / <ellipse> eyeballs inside <g id="eyes-open">
    let leftEye: WayangEyeAnchor = {
      x: eyesBox.x + eyesBox.width * 0.2,
      y: eyesBox.y + eyesBox.height * 0.5,
      r: Math.max(4, 7 * (viewBox.width / WAYANG_DEFAULT_WIDTH)),
    };
    let rightEye: WayangEyeAnchor = {
      x: eyesBox.x + eyesBox.width * 0.8,
      y: eyesBox.y + eyesBox.height * 0.5,
      r: Math.max(4, 7 * (viewBox.width / WAYANG_DEFAULT_WIDTH)),
    };

    if (eyesEl) {
      const shapes = Array.from(eyesEl.querySelectorAll('circle, ellipse')) as SVGGraphicsElement[];
      if (shapes.length >= 2) {
        const midX = eyesBox.x + eyesBox.width / 2;
        const candidates = shapes
          .map((shape) => {
            const box = getBoxInSvgSpace(shape, tempSvg);
            if (!box || box.width <= 0 || box.height <= 0) return null;
            return {
              x: box.x + box.width / 2,
              y: box.y + box.height / 2,
              r: Math.max(box.width, box.height) / 2,
              area: box.width * box.height,
            };
          })
          .filter((c): c is {x: number; y: number; r: number; area: number} => Boolean(c));

        if (candidates.length >= 2) {
          const leftHalf = candidates
            .filter((c) => c.x <= midX)
            .sort((a, b) => b.area - a.area);
          const rightHalf = candidates
            .filter((c) => c.x > midX)
            .sort((a, b) => b.area - a.area);

          if (leftHalf.length > 0 && rightHalf.length > 0) {
            leftEye = {x: leftHalf[0].x, y: leftHalf[0].y, r: Math.max(4, Math.min(20, leftHalf[0].r))};
            rightEye = {x: rightHalf[0].x, y: rightHalf[0].y, r: Math.max(4, Math.min(20, rightHalf[0].r))};
          } else {
            // Fallback: pick two largest separated circles/ellipses ordered left -> right
            const sortedByArea = [...candidates].sort((a, b) => b.area - a.area);
            const first = sortedByArea[0];
            const second =
              sortedByArea.find((c) => Math.abs(c.x - first.x) > eyesBox.width * 0.2) ||
              sortedByArea[1];
            const [l, r] = first.x <= second.x ? [first, second] : [second, first];
            leftEye = {x: l.x, y: l.y, r: Math.max(4, Math.min(20, l.r))};
            rightEye = {x: r.x, y: r.y, r: Math.max(4, Math.min(20, r.r))};
          }
        }
      }
    }

    return {headBox, eyesBox, leftEye, rightEye};
  } catch {
    return fallback;
  } finally {
    tempSvg.remove();
  }
}

export function getCachedWayangRig(svgText: string): WayangParsedRig | null {
  if (!svgText) return null;
  const key = hashSvgText(svgText);
  const cached = rigCache.get(key) || null;
  if (cached) touchRigCache(key, cached);
  return cached;
}

export async function preloadWayangRig(svgText: string): Promise<WayangParsedRig | null> {
  const rig = parseWayangSvgRig(svgText);
  if (!rig) return null;
  if (rig.ready) return rig;
  return rig.readyPromise;
}

/**
 * Sanitizes uploaded SVG text safely for persistent storage inside character state/localStorage.
 */
export function sanitizeWayangSvgForStorage(svgText: string): string | null {
  if (!svgText || typeof svgText !== 'string' || typeof DOMParser === 'undefined') {
    return null;
  }
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return null;
    sanitizeDomTree(svgEl);
    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return null;
  }
}

interface WayangJointAngles {
  torsoLean: number;
  torsoShiftX: number;
  head: number;
  upperLeft: number;
  forearmLeft: number;
  upperRight: number;
  forearmRight: number;
  bounceY: number;
  legBounce: number;
}

function computeWayangJointAngles(
  gesture: CharacterGesture,
  timeSec: number,
  isSpeaking: boolean,
  amp: number,
  lineElapsedSec: number,
  emotion: WayangEmotionCategory,
): WayangJointAngles {
  const breath = Math.sin(timeSec * 2.2) * 0.025;
  const microSway = Math.sin(timeSec * 1.6 + 0.7) * 0.028;
  const speakBeat = isSpeaking ? Math.sin(timeSec * 8.4) : 0;
  const ampBoost = isSpeaking ? Math.min(0.45, amp * 0.55) : 0;

  let pose: WayangJointAngles;

  switch (gesture) {
    case 'wave':
      pose = {
        torsoLean: Math.sin(timeSec * 3.4) * 0.028,
        torsoShiftX: 0,
        head: Math.sin(timeSec * 3.8) * 0.068,
        upperLeft: 0.09 + breath,
        forearmLeft: -0.08 + Math.sin(timeSec * 2.8) * 0.05,
        upperRight: -1.55 + Math.sin(timeSec * 4.2) * 0.08,
        forearmRight: -0.58 + Math.sin(timeSec * 13.0) * 0.48,
        bounceY: -Math.abs(Math.sin(timeSec * 4.6)) * 6,
        legBounce: 1 + Math.abs(Math.sin(timeSec * 4.6)) * 0.022,
      };
      break;
    case 'explain':
      pose = {
        torsoLean: isSpeaking ? 0.045 + ampBoost * 0.035 : 0.015,
        torsoShiftX: 0,
        head: isSpeaking ? speakBeat * (0.055 + ampBoost * 0.08) : breath,
        upperLeft: 0.30 + Math.sin(timeSec * 5.6) * (0.16 + ampBoost * 0.24),
        forearmLeft: -0.62 - Math.sin(timeSec * 8.2) * (0.30 + ampBoost * 0.42),
        upperRight: -0.32 - Math.sin(timeSec * 5.6 + 1.4) * (0.16 + ampBoost * 0.24),
        forearmRight: -0.68 + Math.sin(timeSec * 8.2 + 1.2) * (0.30 + ampBoost * 0.42),
        bounceY: isSpeaking ? -Math.abs(speakBeat) * (7 + ampBoost * 10) : 0,
        legBounce: isSpeaking ? 1 + Math.abs(speakBeat) * 0.03 : 1,
      };
      break;
    case 'point':
      pose = {
        torsoLean: 0.07,
        torsoShiftX: 4,
        head: isSpeaking ? speakBeat * 0.05 + 0.03 : 0.04,
        upperLeft: 0.14 + breath,
        forearmLeft: -0.22 + speakBeat * 0.08,
        upperRight: -1.24 + Math.sin(timeSec * 4.2) * 0.05,
        forearmRight: -0.10 + Math.sin(timeSec * 6.0) * 0.05,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 7 : 0,
        legBounce: isSpeaking ? 1 + Math.abs(speakBeat) * 0.03 : 1,
      };
      break;
    case 'cheer':
      pose = {
        torsoLean: Math.sin(timeSec * 6.8) * 0.035,
        torsoShiftX: 0,
        head: Math.sin(timeSec * 6.8) * 0.07 - 0.045,
        upperLeft: 2.22 + Math.sin(timeSec * 9.8) * 0.15,
        forearmLeft: 0.28 + Math.sin(timeSec * 9.8) * 0.18,
        upperRight: -2.22 - Math.sin(timeSec * 9.8) * 0.15,
        forearmRight: -0.28 - Math.sin(timeSec * 9.8) * 0.18,
        bounceY: -Math.abs(Math.sin(timeSec * 8.2)) * 18,
        legBounce: 1 + Math.abs(Math.sin(timeSec * 8.2)) * 0.065,
      };
      break;
    case 'shrug':
      pose = {
        torsoLean: 0,
        torsoShiftX: 0,
        head: 0.13 + Math.sin(timeSec * 2.5) * 0.045,
        upperLeft: 0.56 + Math.sin(timeSec * 3.0) * 0.06,
        forearmLeft: -1.04 - Math.sin(timeSec * 3.0) * 0.08,
        upperRight: -0.56 - Math.sin(timeSec * 3.0) * 0.06,
        forearmRight: 1.04 + Math.sin(timeSec * 3.0) * 0.08,
        bounceY: -4 + Math.sin(timeSec * 2.4) * 2.5,
        legBounce: 0.99,
      };
      break;
    case 'panic':
      pose = {
        torsoLean: Math.sin(timeSec * 22) * 0.045,
        torsoShiftX: Math.sin(timeSec * 34) * 2.6,
        head: Math.sin(timeSec * 28) * 0.085,
        upperLeft: 1.98 + Math.sin(timeSec * 26) * 0.2,
        forearmLeft: 0.58 + Math.cos(timeSec * 32) * 0.3,
        upperRight: -1.98 + Math.cos(timeSec * 26) * 0.2,
        forearmRight: -0.58 + Math.sin(timeSec * 32) * 0.3,
        bounceY: -Math.abs(Math.sin(timeSec * 16)) * 11,
        legBounce: 0.96 + Math.abs(Math.sin(timeSec * 16)) * 0.06,
      };
      break;
    case 'think':
      pose = {
        torsoLean: -0.02 + breath * 0.5,
        torsoShiftX: -2,
        head: 0.13 + Math.sin(timeSec * 2.0) * 0.035,
        upperLeft: -0.22 + breath,
        forearmLeft: 1.02 + breath * 0.8,
        // Front right arm bends sharply bringing hand near chin
        upperRight: -0.66 + Math.sin(timeSec * 2.2) * 0.035,
        forearmRight: -1.52 + Math.sin(timeSec * 2.6) * 0.04,
        bounceY: Math.sin(timeSec * 2.0) * 2,
        legBounce: 1,
      };
      break;
    case 'facepalm':
      pose = {
        torsoLean: 0.08 + Math.sin(timeSec * 2.4) * 0.02,
        torsoShiftX: -2,
        head: 0.19 + Math.sin(timeSec * 2.4) * 0.025,
        upperLeft: 0.12 + breath,
        forearmLeft: -0.15 + breath,
        // Front hand lifts high across forehead/face
        upperRight: -1.24 + Math.sin(timeSec * 2.8) * 0.03,
        forearmRight: -1.42 + Math.sin(timeSec * 2.8) * 0.04,
        bounceY: 5 + Math.sin(timeSec * 2.2) * 1.5,
        legBounce: 0.985,
      };
      break;
    case 'crossed_arms':
      pose = {
        torsoLean: -0.03 + breath * 0.5,
        torsoShiftX: 0,
        head: isSpeaking ? speakBeat * 0.035 - 0.02 : -0.025,
        // Both forearms folded neatly across chest
        upperLeft: 0.34 + breath * 0.6,
        forearmLeft: -1.56 - breath * 0.5,
        upperRight: -0.34 - breath * 0.6,
        forearmRight: 1.56 + breath * 0.5,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 4 : Math.sin(timeSec * 2.0) * 1.5,
        legBounce: 1,
      };
      break;
    case 'hands_on_hips':
      pose = {
        torsoLean: -0.025,
        torsoShiftX: 0,
        head: isSpeaking ? speakBeat * 0.045 - 0.04 : -0.035,
        // Elbows flared sharply outward toward waist
        upperLeft: 0.72 + breath * 0.8,
        forearmLeft: -1.32 - breath * 0.8,
        upperRight: -0.72 - breath * 0.8,
        forearmRight: 1.32 + breath * 0.8,
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 5.5 : Math.sin(timeSec * 2.2) * 2,
        legBounce: 1.01,
      };
      break;
    case 'whisper':
      pose = {
        torsoLean: 0.14 + Math.sin(timeSec * 3.0) * 0.015,
        torsoShiftX: 6,
        head: 0.09 + Math.sin(timeSec * 4.5) * 0.025,
        upperLeft: 0.22 + breath,
        forearmLeft: -0.35 + breath,
        // One hand lifted near side of mouth
        upperRight: -0.82 + Math.sin(timeSec * 4.5) * 0.03,
        forearmRight: -1.46 + Math.sin(timeSec * 5.2) * 0.04,
        bounceY: 2 + (isSpeaking ? -Math.abs(speakBeat) * 3 : 0),
        legBounce: 0.99,
      };
      break;
    case 'laugh_hold': {
      const laughOsc = Math.sin(timeSec * 12.8);
      pose = {
        torsoLean: -0.07 + laughOsc * 0.075,
        torsoShiftX: Math.sin(timeSec * 6.4) * 2,
        head: -0.10 + laughOsc * 0.11,
        upperLeft: 0.28 + Math.abs(laughOsc) * 0.1,
        forearmLeft: -1.25 - laughOsc * 0.14,
        upperRight: -0.28 - Math.abs(laughOsc) * 0.1,
        forearmRight: 1.25 + laughOsc * 0.14,
        bounceY: -Math.abs(laughOsc) * 10,
        legBounce: 0.98 + Math.abs(laughOsc) * 0.045,
      };
      break;
    }
    case 'slam': {
      const t = Math.max(0, lineElapsedSec);
      let shoulderR = -0.35;
      let elbowR = -0.75;
      let bodyLean = 0.12;
      let bounce = 0;
      let legB = 0.98;
      let headRot = 0.05;
      if (t < 0.09) {
        // Wind-up high
        const p = t / 0.09;
        shoulderR = -0.4 - p * 1.9;
        elbowR = -0.4 - p * 0.35;
        bodyLean = -0.08 * p;
        bounce = -14 * p;
        legB = 1 + 0.04 * p;
        headRot = -0.09 * p;
      } else if (t < 0.25) {
        // Fast slam downward!
        const p = (t - 0.09) / 0.16;
        const slamEase = p * p;
        shoulderR = -2.3 + slamEase * 2.05;
        elbowR = -0.75 + slamEase * 0.55;
        bodyLean = -0.08 + slamEase * 0.24;
        bounce = -14 + slamEase * 26;
        legB = 1.04 - slamEase * 0.09;
        headRot = -0.09 + slamEase * 0.18;
      } else {
        // Recoil settle & assertive shake
        const settle = Math.max(0, 1 - (t - 0.25) / 0.28);
        const microShake = Math.sin(timeSec * 42) * 3.5 * settle;
        shoulderR = -0.25 - 0.1 * (1 - settle);
        elbowR = -0.20 - 0.4 * (1 - settle);
        bodyLean = 0.12 + 0.04 * settle;
        bounce = 10 * settle - Math.abs(speakBeat) * 5;
        legB = 0.95 + 0.04 * (1 - settle);
        headRot = 0.08 * settle + (isSpeaking ? speakBeat * 0.04 : 0);
        pose = {
          torsoLean: bodyLean,
          torsoShiftX: microShake,
          head: headRot,
          upperLeft: 0.48 + Math.sin(timeSec * 7.0) * 0.08,
          forearmLeft: -0.92,
          upperRight: shoulderR,
          forearmRight: elbowR,
          bounceY: bounce,
          legBounce: legB,
        };
        break;
      }
      pose = {
        torsoLean: bodyLean,
        torsoShiftX: 0,
        head: headRot,
        upperLeft: 0.55,
        forearmLeft: -0.95,
        upperRight: shoulderR,
        forearmRight: elbowR,
        bounceY: bounce,
        legBounce: legB,
      };
      break;
    }
    case 'idle':
    default:
      pose = {
        torsoLean: isSpeaking ? 0.028 + breath : breath * 0.85,
        torsoShiftX: microSway * 30,
        head: isSpeaking ? speakBeat * 0.05 : breath * 0.95 + microSway * 0.5,
        upperLeft: 0.08 + breath + microSway + (isSpeaking ? speakBeat * 0.09 : 0),
        forearmLeft: -0.14 + breath * 1.4 + (isSpeaking ? speakBeat * 0.16 : 0),
        upperRight: -0.08 - breath - microSway - (isSpeaking ? speakBeat * 0.09 : 0),
        forearmRight: 0.14 - breath * 1.4 - (isSpeaking ? speakBeat * 0.16 : 0),
        bounceY: isSpeaking ? -Math.abs(speakBeat) * 6.5 : Math.sin(timeSec * 2.1) * 2.2,
        legBounce: isSpeaking ? 1 + Math.abs(speakBeat) * 0.025 : 1,
      };
      break;
  }

  // Emotion-driven head & micro-body acting overlays (active on speaking/expressive lines)
  switch (emotion) {
    case 'confused':
      pose.head += 0.227; // ~13 degrees curious tilt
      break;
    case 'sad':
      pose.head += 0.21; // ~12 degrees droop
      pose.torsoLean += 0.04;
      pose.bounceY += 3;
      break;
    case 'shocked': {
      const recoil = Math.max(0, 1 - Math.max(0, lineElapsedSec) / 0.22);
      pose.torsoLean -= recoil * 0.11;
      pose.head -= recoil * 0.14;
      pose.bounceY -= recoil * 11;
      break;
    }
    case 'angry':
      pose.torsoShiftX += Math.sin(timeSec * 36) * 1.6;
      pose.head += Math.sin(timeSec * 28) * 0.015;
      break;
    case 'happy':
      pose.head += Math.sin(timeSec * 6.5) * 0.055;
      pose.bounceY -= Math.abs(Math.sin(timeSec * 6.5)) * 4;
      break;
    case 'laugh':
      if (gesture !== 'laugh_hold') {
        const osc = Math.sin(timeSec * 12.2);
        pose.head += osc * 0.085;
        pose.torsoLean += osc * 0.04;
        pose.bounceY -= Math.abs(osc) * 5;
      }
      break;
    case 'smug':
      pose.head -= 0.075;
      pose.torsoLean -= 0.03;
      break;
    case 'idea':
      pose.head -= 0.055;
      pose.bounceY -= Math.max(0, 1 - Math.max(0, lineElapsedSec) / 0.28) * 8;
      break;
    case 'flirt':
      pose.head += 0.08 + Math.sin(timeSec * 2.8) * 0.04;
      break;
    default:
      break;
  }

  return pose;
}

function drawLayerImg(
  ctx: CanvasRenderingContext2D,
  layer: WayangLayerEntry | undefined,
  vb: WayangViewBox,
): void {
  if (!layer) return;
  if (layer.bakedCanvas && layer.bakedCanvas.width > 0 && layer.bakedCanvas.height > 0) {
    ctx.drawImage(layer.bakedCanvas, vb.x, vb.y, vb.width, vb.height);
    return;
  }
  if (!layer.image.complete || layer.image.naturalWidth === 0) return;
  ctx.drawImage(layer.image, vb.x, vb.y, vb.width, vb.height);
}

// --- Procedural Cartoon Emotion FX (zero ctx.filter / shadowBlur, crisp #18181b outlines) ---
function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
  outlineW: number,
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = outlineW;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawHeartShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  outlineW: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, size * 0.45);
  ctx.bezierCurveTo(-size * 0.85, -size * 0.05, -size * 0.72, -size * 0.78, 0, -size * 0.25);
  ctx.bezierCurveTo(size * 0.72, -size * 0.78, size * 0.85, -size * 0.05, 0, size * 0.45);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = outlineW;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawSoftBlushCheeks(
  ctx: CanvasRenderingContext2D,
  leftEye: WayangEyeAnchor,
  rightEye: WayangEyeAnchor,
  s: number,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(244, 114, 182, 0.45)';
  ctx.beginPath();
  ctx.ellipse(leftEye.x, leftEye.y + 18 * s, 9 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(rightEye.x, rightEye.y + 18 * s, 9 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawExpressionBrows(
  ctx: CanvasRenderingContext2D,
  leftEye: WayangEyeAnchor,
  rightEye: WayangEyeAnchor,
  mood: 'angry' | 'sad' | 'shocked',
  s: number,
): void {
  const halfLen = 8.5 * s; // ~17px total brow length in 400x500 space
  const browLeftY = leftEye.y - leftEye.r - 5 * s;
  const browRightY = rightEye.y - rightEye.r - 5 * s;
  const slope = mood === 'angry' ? 4.2 * s : mood === 'sad' ? -3.4 * s : 0;
  const liftY = mood === 'shocked' ? -4.5 * s : 0;

  const drawStrokePair = (color: string, width: number, yOffset = 0) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Left brow (outer -> inner)
    ctx.moveTo(leftEye.x - halfLen, browLeftY + liftY - slope + yOffset);
    ctx.lineTo(leftEye.x + halfLen, browLeftY + liftY + slope + yOffset);
    // Right brow (inner -> outer)
    ctx.moveTo(rightEye.x - halfLen, browRightY + liftY + slope + yOffset);
    ctx.lineTo(rightEye.x + halfLen, browRightY + liftY - slope + yOffset);
    ctx.stroke();
  };

  ctx.save();
  if (mood === 'angry') {
    // Thin white/light highlight backing + bold red angry brows so clearly visible on dark bangs!
    drawStrokePair('rgba(255, 255, 255, 0.85)', 5.6 * s, -0.4 * s);
    drawStrokePair('#dc2626', 3.6 * s, 0);
  } else if (mood === 'sad') {
    drawStrokePair('rgba(255, 255, 255, 0.7)', 5.2 * s, -0.3 * s);
    drawStrokePair('#18181b', 3.5 * s, 0);
  } else {
    drawStrokePair('rgba(254, 240, 138, 0.9)', 5.4 * s, -0.4 * s);
    drawStrokePair('#18181b', 3.5 * s, 0);
  }
  ctx.restore();
}

export interface CartoonEmotionFxParams {
  emotion: WayangEmotionCategory;
  timeSec: number;
  lineElapsedSec: number;
  anchors: WayangFaceAnchors;
  unitSize: number; // viewBox.width (400 in standard wayang-v1 space)
  flipX: boolean;
  skipShockSticker?: boolean;
}

export function drawCartoonEmotionFx(
  ctx: CanvasRenderingContext2D,
  params: CartoonEmotionFxParams,
): void {
  const {
    emotion,
    timeSec,
    lineElapsedSec,
    anchors,
    unitSize,
    flipX,
    skipShockSticker = false,
  } = params;

  if (emotion === 'neutral') return;

  // Normalize sizing strictly to 400x500 coordinate space
  const s = unitSize / WAYANG_DEFAULT_WIDTH;
  const ow = Math.max(2.0, 2.8 * s);
  const {headBox, leftEye, rightEye} = anchors;

  // Exact anatomical sticker anchor points derived from DOM getBBox()
  const templeX = headBox.x + headBox.width - 6 * s;
  const templeY = headBox.y + 34 * s;
  const crownX = headBox.x + headBox.width * 0.65;
  const crownY = headBox.y - 12 * s;
  const crownLeftX = headBox.x + headBox.width * 0.16;

  ctx.save();
  switch (emotion) {
    case 'happy': {
      drawSoftBlushCheeks(ctx, leftEye, rightEye, s);
      const pulseA = 0.72 + Math.abs(Math.sin(timeSec * 6.4)) * 0.42;
      const pulseB = 0.68 + Math.abs(Math.cos(timeSec * 7.2)) * 0.46;
      drawFourPointStar(
        ctx,
        crownX,
        crownY + Math.sin(timeSec * 4.8) * 3 * s,
        15 * s * pulseA,
        5 * s * pulseA,
        '#fde047',
        ow,
      );
      drawFourPointStar(
        ctx,
        crownLeftX,
        crownY + 12 * s + Math.cos(timeSec * 5.2) * 3 * s,
        12 * s * pulseB,
        4 * s * pulseB,
        '#fef08a',
        ow,
      );
      drawFourPointStar(
        ctx,
        crownX + 20 * s,
        crownY + 18 * s,
        8.5 * s * pulseA,
        3 * s * pulseA,
        '#ffffff',
        ow * 0.85,
      );
      break;
    }
    case 'laugh': {
      drawSoftBlushCheeks(ctx, leftEye, rightEye, s);
      const laughPump = 1 + Math.abs(Math.sin(timeSec * 12)) * 0.18;
      const rays: Array<[number, number, number, number]> = [
        [headBox.x - 2 * s, headBox.y + 22 * s, headBox.x - 16 * s, headBox.y + 10 * s],
        [headBox.x - 4 * s, headBox.y + 38 * s, headBox.x - 20 * s, headBox.y + 38 * s],
        [headBox.x + headBox.width + 2 * s, headBox.y + 22 * s, headBox.x + headBox.width + 16 * s, headBox.y + 10 * s],
        [headBox.x + headBox.width + 4 * s, headBox.y + 38 * s, headBox.x + headBox.width + 20 * s, headBox.y + 38 * s],
      ];
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow * 1.65;
      rays.forEach(([x1, y1, x2, y2]) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 + (x2 - x1) * laughPump, y1 + (y2 - y1) * laughPump);
        ctx.stroke();
      });
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = ow * 0.85;
      rays.forEach(([x1, y1, x2, y2]) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 + (x2 - x1) * laughPump, y1 + (y2 - y1) * laughPump);
        ctx.stroke();
      });
      break;
    }
    case 'angry': {
      // Crisp angry brows right ABOVE eyeballs (visible over dark bangs!)
      drawExpressionBrows(ctx, leftEye, rightEye, 'angry', s);

      // Pulsing red cartoon anger vein sticker (💢) right at upper temple
      const pulse = 0.88 + Math.abs(Math.sin(timeSec * 10.5)) * 0.24;
      ctx.save();
      ctx.translate(templeX, templeY);
      ctx.scale(pulse, pulse);
      const vs = 15 * s;
      const drawVein = (stroke: string, lw: number) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-vs * 0.9, -vs * 0.25);
        ctx.quadraticCurveTo(-vs * 0.22, -vs * 0.22, -vs * 0.25, -vs * 0.9);
        ctx.moveTo(vs * 0.9, -vs * 0.25);
        ctx.quadraticCurveTo(vs * 0.22, -vs * 0.22, vs * 0.25, -vs * 0.9);
        ctx.moveTo(vs * 0.9, vs * 0.25);
        ctx.quadraticCurveTo(vs * 0.22, vs * 0.22, vs * 0.25, vs * 0.9);
        ctx.moveTo(-vs * 0.9, vs * 0.25);
        ctx.quadraticCurveTo(-vs * 0.22, vs * 0.22, -vs * 0.25, vs * 0.9);
        ctx.stroke();
      };
      drawVein('#18181b', ow * 2.5);
      drawVein('#ef4444', ow * 1.3);
      ctx.restore();
      break;
    }
    case 'shocked': {
      drawExpressionBrows(ctx, leftEye, rightEye, 'shocked', s);
      if (skipShockSticker) break;
      const bounce = Math.abs(Math.sin(timeSec * 12)) * 8 * s;
      const popScale = Math.min(1, 0.55 + lineElapsedSec * 5) * (0.95 + Math.sin(timeSec * 14) * 0.08);
      const sx = crownX;
      const sy = crownY - 6 * s - bounce;
      ctx.save();
      ctx.translate(sx, sy);
      // Local un-flip ONLY at sticker center so "?!" stays upright
      if (flipX) ctx.scale(-1, 1);
      ctx.scale(popScale, popScale);
      ctx.font = `900 ${Math.round(54 * s)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow * 3.4;
      ctx.strokeText('?!', 0, 0);
      ctx.fillStyle = '#fde047';
      ctx.fillText('?!', 0, 0);
      ctx.restore();
      break;
    }
    case 'confused': {
      const bob = Math.sin(timeSec * 5.2) * 7 * s;
      const sx = crownX;
      const sy = crownY - 6 * s + bob;
      ctx.save();
      ctx.translate(sx, sy);
      // Local un-flip ONLY at sticker center so "?" stays upright
      if (flipX) ctx.scale(-1, 1);
      ctx.rotate(Math.sin(timeSec * 4.0) * 0.1);
      ctx.font = `900 ${Math.round(56 * s)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow * 3.3;
      ctx.strokeText('?', 0, 0);
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('?', 0, 0);
      ctx.restore();
      break;
    }
    case 'nervous': {
      drawSoftBlushCheeks(ctx, leftEye, rightEye, s);
      const slide = (timeSec * 1.35) % 1;
      const dx = templeX;
      const dy = templeY + slide * 28 * s;
      const alpha = slide > 0.8 ? (1 - slide) / 0.2 : 1;
      const r = 10.5 * s;
      ctx.save();
      ctx.globalAlpha = Math.max(0.18, alpha);
      ctx.beginPath();
      ctx.moveTo(dx, dy - r * 1.45);
      ctx.bezierCurveTo(dx + r * 1.15, dy - r * 0.1, dx + r * 1.1, dy + r * 1.1, dx, dy + r * 1.1);
      ctx.bezierCurveTo(dx - r * 1.1, dy + r * 1.1, dx - r * 1.15, dy - r * 0.1, dx, dy - r * 1.45);
      ctx.closePath();
      ctx.fillStyle = '#60a5fa';
      ctx.fill();
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.ellipse(dx - r * 0.25, dy + r * 0.15, r * 0.18, r * 0.34, -0.25, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'idea': {
      const pop = Math.min(1, 0.55 + lineElapsedSec * 4.5);
      const bob = Math.sin(timeSec * 5.6) * 5 * s;
      const r = 16 * s;
      ctx.save();
      ctx.translate(crownX, crownY - 12 * s + bob);
      ctx.scale(pop, pop);

      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow * 1.4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i += 1) {
        const ang = -Math.PI * 0.92 + i * (Math.PI * 0.84 / 5);
        const r1 = r * 1.32;
        const r2 = r * (1.72 + Math.sin(timeSec * 10 + i) * 0.12);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
        ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = ow * 0.72;
      for (let i = 0; i < 6; i += 1) {
        const ang = -Math.PI * 0.92 + i * (Math.PI * 0.84 / 5);
        const r1 = r * 1.32;
        const r2 = r * (1.72 + Math.sin(timeSec * 10 + i) * 0.12);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
        ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(0, 0, r, Math.PI * 0.75, Math.PI * 0.25, false);
      ctx.lineTo(r * 0.42, r * 1.15);
      ctx.lineTo(-r * 0.42, r * 1.15);
      ctx.closePath();
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(-r * 0.4, r * 1.1, r * 0.8, r * 0.42, r * 0.12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-r * 0.34, -r * 0.28, r * 0.18, r * 0.28, 0.35, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'flirt': {
      drawSoftBlushCheeks(ctx, leftEye, rightEye, s);
      const t1 = (timeSec * 0.85) % 1;
      const t2 = (timeSec * 0.85 + 0.5) % 1;
      [
        {t: t1, hx: crownX, size: 19 * s, fill: '#fb7185'},
        {t: t2, hx: crownLeftX, size: 14.5 * s, fill: '#f472b6'},
      ].forEach(({t, hx, size, fill}) => {
        ctx.save();
        ctx.globalAlpha = Math.max(0.14, Math.sin(t * Math.PI));
        drawHeartShape(
          ctx,
          hx + Math.sin(t * Math.PI * 2) * 5 * s,
          crownY + 12 * s - t * 44 * s,
          size,
          fill,
          ow,
        );
        ctx.restore();
      });
      break;
    }
    case 'sad': {
      drawExpressionBrows(ctx, leftEye, rightEye, 'sad', s);
      const cx = crownX + Math.sin(timeSec * 1.8) * 4 * s;
      const cy = crownY - 10 * s;
      const cs = 22 * s;
      ctx.save();
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = ow;
      ctx.beginPath();
      ctx.arc(cx - cs * 0.65, cy, cs * 0.45, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(cx - cs * 0.12, cy - cs * 0.28, cs * 0.55, Math.PI * 1.0, Math.PI * 1.9);
      ctx.arc(cx + cs * 0.55, cy - cs * 0.08, cs * 0.44, Math.PI * 1.15, Math.PI * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = ow * 0.9;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i += 1) {
        const dt = (timeSec * 1.9 + i * 0.34) % 1;
        const rx = cx + (i - 1) * cs * 0.52;
        const ry = cy + cs * 0.5 + dt * cs * 0.68;
        ctx.globalAlpha = Math.max(0.15, 1 - dt);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - cs * 0.08, ry + cs * 0.24);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'smug': {
      const glint = 0.55 + Math.abs(Math.sin(timeSec * 3.8)) * 0.72;
      drawFourPointStar(
        ctx,
        rightEye.x + rightEye.r + 3 * s,
        rightEye.y - rightEye.r * 0.6,
        13 * s * glint,
        3.5 * s * glint,
        '#e0f2fe',
        ow * 0.85,
      );
      break;
    }
  }
  ctx.restore();
}

export interface WayangRenderParams {
  rig: WayangParsedRig;
  timeSec: number;
  lineElapsedSec?: number;
  gesture: CharacterGesture;
  prevGesture?: CharacterGesture;
  gestureBlend?: number; // 0..1 transition from prevGesture to gesture
  phaseOffset?: number; // deterministic per-character offset so idle breathing/blinking desync
  listenerReaction?: 'none' | 'nod' | 'recoil';
  emotionStyle?: string;
  isSpeaking: boolean;
  rmsAmplitude: number;
  anchorX: number;
  baseY: number; // bottom-center feet anchor in target canvas coords
  targetHeight: number;
  charLabel?: string;
  showSpeakerLabel?: boolean;
  dimmed?: boolean;
  flipX?: boolean;
}

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function blendJointAngles(
  from: WayangJointAngles,
  to: WayangJointAngles,
  t: number,
): WayangJointAngles {
  return {
    torsoLean: lerpAngle(from.torsoLean, to.torsoLean, t),
    torsoShiftX: lerpAngle(from.torsoShiftX, to.torsoShiftX, t),
    head: lerpAngle(from.head, to.head, t),
    upperLeft: lerpAngle(from.upperLeft, to.upperLeft, t),
    forearmLeft: lerpAngle(from.forearmLeft, to.forearmLeft, t),
    upperRight: lerpAngle(from.upperRight, to.upperRight, t),
    forearmRight: lerpAngle(from.forearmRight, to.forearmRight, t),
    bounceY: lerpAngle(from.bounceY, to.bounceY, t),
    legBounce: lerpAngle(from.legBounce, to.legBounce, t),
  };
}

/**
 * Renders a 2-segment hierarchical skeletal Wayang SVG puppet:
 * 1. shadow
 * 2. leg-left & leg-right
 * 3. upper-arm-left -> forearm-left (chained elbow matrix!)
 * 4. torso
 * 5. upper-arm-right -> forearm-right (chained elbow matrix!)
 * 6. head-base + auto-blink eyes + 3-stage lip-sync mouth + fx-shock
 */
export function renderWayangPuppet(
  ctx: CanvasRenderingContext2D,
  params: WayangRenderParams,
): void {
  const {
    rig,
    timeSec,
    lineElapsedSec = 0,
    gesture,
    prevGesture,
    gestureBlend = 1,
    phaseOffset = 0,
    listenerReaction = 'none',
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

  const vb = rig.viewBox;
  const L = rig.layers;
  const scale = targetHeight / vb.height;
  const speakScale = isSpeaking ? 1.06 : 1.0;
  const localTime = timeSec + phaseOffset;

  const emotionCat: WayangEmotionCategory = isSpeaking
    ? parseWayangEmotion(emotionStyle)
    : gesture === 'panic'
      ? 'shocked'
      : 'neutral';
  const effectiveEmotion: WayangEmotionCategory =
    gesture === 'panic' && emotionCat === 'neutral' ? 'shocked' : emotionCat;

  const targetAngles = computeWayangJointAngles(
    gesture,
    localTime,
    isSpeaking,
    rmsAmplitude,
    lineElapsedSec,
    effectiveEmotion,
  );

  let angles = targetAngles;
  if (prevGesture && prevGesture !== gesture && gestureBlend < 0.999) {
    const prevAngles = computeWayangJointAngles(
      prevGesture,
      localTime,
      false,
      0,
      0,
      'neutral',
    );
    angles = blendJointAngles(prevAngles, targetAngles, easeOutCubic(gestureBlend));
  }

  // Natural listener reactions when another character speaks emphatically
  if (!isSpeaking && listenerReaction === 'nod') {
    const nod = Math.max(0, Math.sin(localTime * 3.1)) * 0.085;
    angles = {
      ...angles,
      head: angles.head + nod,
      torsoLean: angles.torsoLean + nod * 0.18,
    };
  } else if (!isSpeaking && listenerReaction === 'recoil') {
    const recoil = Math.max(0, 1 - lineElapsedSec / 0.32);
    angles = {
      ...angles,
      torsoLean: angles.torsoLean - recoil * 0.095,
      head: angles.head - recoil * 0.11,
      bounceY: angles.bounceY - recoil * 6,
    };
  }

  // Subtle squash-and-stretch impulse on energetic hits (slam / cheer / shocked)
  let squashX = 1;
  let squashY = 1;
  if (isSpeaking) {
    if (gesture === 'slam' && lineElapsedSec >= 0.16 && lineElapsedSec < 0.42) {
      const p = (lineElapsedSec - 0.16) / 0.26;
      const pulse = Math.sin(p * Math.PI) * 0.085;
      squashX = 1 + pulse;
      squashY = 1 - pulse * 0.85;
    } else if (gesture === 'cheer') {
      const jump = Math.sin(localTime * 8.2);
      squashX = 1 - jump * 0.032;
      squashY = 1 + jump * 0.038;
    } else if (effectiveEmotion === 'shocked' && lineElapsedSec < 0.26) {
      const p = Math.sin((lineElapsedSec / 0.26) * Math.PI);
      squashX = 1 - p * 0.045;
      squashY = 1 + p * 0.06;
    }
  }

  const isShocked =
    gesture === 'panic' || effectiveEmotion === 'shocked';

  // Auto-blink every ~3.2s for 130ms, desynchronized per character via phaseOffset
  const blinkPeriod = 3.2 + (Math.abs(phaseOffset * 0.37) % 1.4);
  const blinkCycle = localTime % blinkPeriod;
  const isBlinking = blinkCycle > blinkPeriod - 0.13;

  // Optional emotion-specific eye layer (falls back to eyes-open)
  const emotionEyeId: WayangLayerId | null =
    effectiveEmotion === 'happy' || effectiveEmotion === 'laugh' || effectiveEmotion === 'flirt'
      ? L['eyes-happy']
        ? 'eyes-happy'
        : null
      : effectiveEmotion === 'angry'
        ? L['eyes-angry']
          ? 'eyes-angry'
          : null
        : effectiveEmotion === 'sad'
          ? L['eyes-sad']
            ? 'eyes-sad'
            : null
          : effectiveEmotion === 'shocked'
            ? L['eyes-shocked']
              ? 'eyes-shocked'
              : null
            : null;
  const activeEyeId: WayangLayerId | null =
    isBlinking && L['eyes-blink']
      ? 'eyes-blink'
      : emotionEyeId || (L['eyes-open'] ? 'eyes-open' : null);

  // Optional emotion-specific mouth layer for closed/idle moments, keeping 3-stage lip-sync when speaking!
  const restingEmotionMouthId: WayangLayerId | null =
    effectiveEmotion === 'sad' && L['mouth-sad']
      ? 'mouth-sad'
      : effectiveEmotion === 'angry' && L['mouth-angry']
        ? 'mouth-angry'
        : effectiveEmotion === 'smug' && L['mouth-smug']
          ? 'mouth-smug'
          : null;

  const activeMouthId: WayangLayerId | null =
    rmsAmplitude < 0.06
      ? restingEmotionMouthId || (L['mouth-closed'] ? 'mouth-closed' : null)
      : rmsAmplitude < 0.22
        ? L['mouth-small']
          ? 'mouth-small'
          : L['mouth-wide']
            ? 'mouth-wide'
            : L['mouth-closed']
              ? 'mouth-closed'
              : null
        : L['mouth-wide']
          ? 'mouth-wide'
          : L['mouth-small']
            ? 'mouth-small'
            : L['mouth-closed']
              ? 'mouth-closed'
              : null;

  const footCenterX = vb.x + vb.width / 2;
  const footAnchorY = vb.y + vb.height * 0.94;

  ctx.save();
  ctx.translate(anchorX, baseY);

  // Flip horizontally at character center (e.g. right-side speaker faces left!) + subtle squash/stretch
  ctx.scale(
    scale * speakScale * squashX * (flipX ? -1 : 1),
    scale * speakScale * squashY,
  );
  ctx.translate(-footCenterX, -footAnchorY);

  const drawSkeleton = (target: CanvasRenderingContext2D) => {
    const torsoPivot = L.torso?.pivot || {
      x: footCenterX,
      y: vb.y + vb.height * 0.68,
    };
    const shoulderL = L['upper-arm-left']?.pivot || DEFAULT_PIVOTS_400X500['upper-arm-left'];
    const shoulderR = L['upper-arm-right']?.pivot || DEFAULT_PIVOTS_400X500['upper-arm-right'];
    const neckPivot = L['head-base']?.pivot || DEFAULT_PIVOTS_400X500['head-base'];

    const applyUpperBodyTransform = () => {
      target.translate(angles.torsoShiftX, angles.bounceY);
      target.translate(torsoPivot.x, torsoPivot.y);
      target.rotate(angles.torsoLean);
      target.translate(-torsoPivot.x, -torsoPivot.y);
    };

    const applyHeadTransform = () => {
      applyUpperBodyTransform();
      target.translate(neckPivot.x, neckPivot.y);
      target.rotate(angles.head);
      target.translate(-neckPivot.x, -neckPivot.y);
    };

    // Fallback subtle ground shadow only when the SVG omits a <g id="shadow"> layer
    if (!L.shadow) {
      const sScale = Math.max(0.7, 1 + angles.bounceY / 90);
      target.fillStyle = 'rgba(0, 0, 0, 0.34)';
      target.beginPath();
      target.ellipse(
        footCenterX,
        footAnchorY,
        vb.width * 0.22 * sScale,
        vb.height * 0.032 * sScale,
        0,
        0,
        Math.PI * 2,
      );
      target.fill();
    }

    // Iterate layers strictly in their original SVG <g> zOrder!
    const layerOrder =
      rig.orderedLayerIds.length > 0
        ? rig.orderedLayerIds
        : (Object.keys(L) as WayangLayerId[]).sort(
            (a, b) => (L[a]?.zOrder ?? 0) - (L[b]?.zOrder ?? 0),
          );

    for (const id of layerOrder) {
      const layer = L[id];
      if (!layer) continue;

      switch (id) {
        case 'shadow': {
          target.save();
          const sScale = Math.max(0.7, 1 + angles.bounceY / 90);
          target.translate(layer.pivot.x, layer.pivot.y);
          target.scale(sScale, 1);
          target.translate(-layer.pivot.x, -layer.pivot.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'leg-left':
        case 'leg-right': {
          target.save();
          target.translate(footCenterX, footAnchorY);
          target.scale(1 / Math.sqrt(angles.legBounce), angles.legBounce);
          target.translate(-footCenterX, -footAnchorY);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'torso': {
          target.save();
          applyUpperBodyTransform();
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'upper-arm-left': {
          target.save();
          applyUpperBodyTransform();
          target.translate(shoulderL.x, shoulderL.y);
          target.rotate(angles.upperLeft);
          target.translate(-shoulderL.x, -shoulderL.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'forearm-left': {
          target.save();
          applyUpperBodyTransform();
          target.translate(shoulderL.x, shoulderL.y);
          target.rotate(angles.upperLeft);
          target.translate(-shoulderL.x, -shoulderL.y);
          target.translate(layer.pivot.x, layer.pivot.y);
          target.rotate(angles.forearmLeft);
          target.translate(-layer.pivot.x, -layer.pivot.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'upper-arm-right': {
          target.save();
          applyUpperBodyTransform();
          target.translate(shoulderR.x, shoulderR.y);
          target.rotate(angles.upperRight);
          target.translate(-shoulderR.x, -shoulderR.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'forearm-right': {
          target.save();
          applyUpperBodyTransform();
          target.translate(shoulderR.x, shoulderR.y);
          target.rotate(angles.upperRight);
          target.translate(-shoulderR.x, -shoulderR.y);
          target.translate(layer.pivot.x, layer.pivot.y);
          target.rotate(angles.forearmRight);
          target.translate(-layer.pivot.x, -layer.pivot.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'head-base': {
          target.save();
          applyHeadTransform();
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'eyes-open':
        case 'eyes-blink':
        case 'eyes-happy':
        case 'eyes-angry':
        case 'eyes-sad':
        case 'eyes-shocked': {
          if (id !== activeEyeId) break;
          target.save();
          applyHeadTransform();
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'mouth-closed':
        case 'mouth-small':
        case 'mouth-wide':
        case 'mouth-sad':
        case 'mouth-angry':
        case 'mouth-smug': {
          if (id !== activeMouthId) break;
          target.save();
          applyHeadTransform();
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
        case 'fx-shock': {
          if (!isShocked) break;
          const fxPulse = 0.94 + Math.sin(timeSec * 18) * 0.08;
          target.save();
          applyHeadTransform();
          target.translate(layer.pivot.x, layer.pivot.y);
          target.scale(fxPulse, fxPulse);
          target.translate(-layer.pivot.x, -layer.pivot.y);
          drawLayerImg(target, layer, vb);
          target.restore();
          break;
        }
      }
    }

    // Procedural Cartoon Emotion FX anchored via exact DOM getBBox() in 400x500 head space
    if (isSpeaking && effectiveEmotion !== 'neutral') {
      target.save();
      applyHeadTransform();
      drawCartoonEmotionFx(target, {
        emotion: effectiveEmotion,
        timeSec,
        lineElapsedSec,
        anchors: rig.anchors,
        unitSize: vb.width,
        flipX,
        skipShockSticker: Boolean(L['fx-shock'] && isShocked),
      });
      target.restore();
    }
  };

  // Keep Wayang colors vibrant & un-dimmed even when idle
  void dimmed;
  drawSkeleton(ctx);

  ctx.restore();

  // Optional label badge (disabled on video output & export!)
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
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#f4f4f5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(charLabel.slice(0, 18), anchorX, labelY + 1);
    ctx.restore();
  }
}
