// Validates and sanitizes AI-generated SVG backgrounds before turning them
// into Data URLs or HTMLImageElements for Canvas rendering.

export function sanitizeSvgMarkup(
  rawInput: string,
  defaultViewBox = '0 0 1080 1920',
  defaultPreserveAspectRatio = 'xMidYMid slice',
): string | null {
  if (!rawInput || typeof rawInput !== 'string') return null;

  // Strip optional markdown code fences
  const stripped = rawInput
    .replace(/```(?:svg|xml|html)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const match = stripped.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];

  // Remove executable or external embedding elements
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*\/?>/gi, '')
    .replace(/<audio[\s\S]*?<\/audio>/gi, '')
    .replace(/<video[\s\S]*?<\/video>/gi, '');

  // Remove inline event handler attributes (on*)
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Remove javascript: or external http(s) href/xlink:href attributes
  svg = svg.replace(
    /\s+(?:xlink:)?href\s*=\s*(["'])\s*(?:javascript:|https?:|\/\/)[^"']*\1/gi,
    '',
  );

  // Strip @import or external url(...) inside style blocks/attributes
  svg = svg.replace(/@import[^;]+;?/gi, '');
  svg = svg.replace(/url\(\s*['"]?\s*(?:https?:|\/\/|javascript:)[^)]*\)/gi, 'none');

  // Ensure opening <svg> tag has xmlns and target viewBox
  const openTagMatch = svg.match(/^<svg([^>]*)>/i);
  if (!openTagMatch) return null;

  let attrs = openTagMatch[1] || '';
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  if (!/\bviewBox\s*=/i.test(attrs)) {
    attrs += ` viewBox="${defaultViewBox}"`;
  }
  if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
    attrs += ` preserveAspectRatio="${defaultPreserveAspectRatio}"`;
  }

  svg = svg.replace(/^<svg[^>]*>/i, `<svg${attrs}>`);
  return svg;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function loadSvgAsImage(svgOrDataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const trimmed = svgOrDataUrl.trim();
    const src = trimmed.startsWith('data:') ? trimmed : svgToDataUrl(trimmed);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar background SVG.'));
    img.src = src;
  });
}

export function createFallbackGradientSvgDataUrl(vibe: string, label?: string): string {
  const palette: Record<string, [string, string, string]> = {
    'Neon Cyberpunk': ['#1e1b4b', '#4c1d95', '#083344'],
    'Cozy Pastel': ['#fce7f3', '#fde68a', '#bae6fd'],
    'Anime Komik': ['#0c4a6e', '#312e81', '#1e293b'],
    'Horror Misteri': ['#020617', '#064e3b', '#09090b'],
    'Minimalist Podcast': ['#18181b', '#27272a', '#09090b'],
    'Kurzgesagt Flat Cosmos': ['#0b102f', '#1e1b6b', '#0f4c81'],
  };
  const [c1, c2, c3] = palette[vibe] || ['#18181b', '#312e81', '#09090b'];
  const safeLabel = (label || vibe).replace(/[<>&"']/g, '').slice(0, 60);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="fb" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="55%" stop-color="${c2}"/>
      <stop offset="100%" stop-color="${c3}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="35%" r="55%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1920" fill="url(#fb)"/>
  <rect width="1080" height="1920" fill="url(#glow)"/>
  <path d="M0 1480 Q270 1380 540 1460 T1080 1420 L1080 1920 L0 1920 Z" fill="#09090b" fill-opacity="0.45"/>
  <path d="M0 1620 Q360 1540 720 1620 T1080 1580 L1080 1920 L0 1920 Z" fill="#09090b" fill-opacity="0.65"/>
  <title>${safeLabel}</title>
</svg>`;
  return svgToDataUrl(svg);
}
