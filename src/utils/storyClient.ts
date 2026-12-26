import type {
  Character,
  ProjectStoryboard,
  StoryConfig,
  VisualVibe,
} from '../types/studio';
import {loadCustomApiKey} from './storage';
import {sanitizeSvgMarkup, svgToDataUrl} from './svgHelper';

function buildHeaders(): Record<string, string> {
  const customKey = loadCustomApiKey();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (customKey) {
    headers['x-custom-gemini-key'] = customKey;
  }
  return headers;
}

export async function generateStoryScript(
  characters: Character[],
  config: StoryConfig,
  signal?: AbortSignal,
): Promise<ProjectStoryboard> {
  let response: Response;
  try {
    response = await fetch('/api/story/generate', {
      method: 'POST',
      headers: buildHeaders(),
      signal,
      body: JSON.stringify({
        characters,
        topic: config.topic.trim(),
        targetDuration: config.targetDuration,
        language: config.language,
        visualVibe: config.visualVibe,
        backgroundMode: config.backgroundMode,
        singleBackgroundPrompt: config.singleBackgroundPrompt.trim(),
        stageSlots: config.stageSlots || {},
      }),
    });
  } catch (err) {
    if ((err as {name?: string})?.name === 'AbortError') throw err;
    throw new Error(
      'Tidak dapat terhubung ke server studio saat menulis naskah. Periksa koneksi jaringan Anda.',
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | (ProjectStoryboard & {message?: string})
    | null;

  if (!response.ok) {
    throw new Error(
      payload?.message ||
        `Gagal menghasilkan naskah & storyboard (kode ${response.status}).`,
    );
  }

  if (!payload || !Array.isArray(payload.scenes) || payload.scenes.length === 0) {
    throw new Error('Hasil storyboard dari AI kosong. Coba perjelas ide cerita Anda.');
  }

  return payload;
}

export async function generateSvgBackground(
  prompt: string,
  vibe: VisualVibe | string,
  signal?: AbortSignal,
): Promise<{svg: string; dataUrl: string}> {
  let response: Response;
  try {
    response = await fetch('/api/background/svg', {
      method: 'POST',
      headers: buildHeaders(),
      signal,
      body: JSON.stringify({
        prompt: prompt.trim(),
        vibe,
      }),
    });
  } catch (err) {
    if ((err as {name?: string})?.name === 'AbortError') throw err;
    throw new Error(
      'Tidak dapat terhubung ke server saat membuat background SVG. Periksa koneksi Anda.',
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | {svg?: string; dataUrl?: string; message?: string}
    | null;

  if (!response.ok) {
    throw new Error(
      payload?.message || `Gagal membuat background SVG (kode ${response.status}).`,
    );
  }

  const sanitized = payload?.svg ? sanitizeSvgMarkup(payload.svg) : null;
  if (!sanitized) {
    throw new Error('Kode SVG yang diterima tidak valid. Silakan klik Regenerate.');
  }

  return {
    svg: sanitized,
    dataUrl: svgToDataUrl(sanitized),
  };
}

export function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
