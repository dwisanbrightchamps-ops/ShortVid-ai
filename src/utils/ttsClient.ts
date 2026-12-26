import type {Character, TtsResponse} from '../types/studio';
import {loadCustomApiKey} from './storage';

export interface ServerHealth {
  ok: boolean;
  hasServerKey: boolean;
  models?: {
    text: string;
    tts: string;
  };
}

export function buildCharacterIntroText(character: Character): string {
  const custom = character.customTestLine?.trim();
  if (custom) return custom;

  const cleanName = character.name.trim() || 'Teman';
  const cleanPersonality = character.personality.trim();

  if (cleanPersonality) {
    const trimmedTrait = cleanPersonality.replace(/\.+$/, '');
    return `Halo! Aku ${cleanName}. Katanya sih aku orangnya ${trimmedTrait}. Senang banget bisa ngobrol di ShortCast AI Studio!`;
  }

  return `Halo! Aku ${cleanName}. Senang banget bisa tampil dan membawakan cerita seru di ShortCast AI Studio!`;
}

export async function fetchServerHealth(): Promise<ServerHealth> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) {
      return {ok: false, hasServerKey: false};
    }
    return (await res.json()) as ServerHealth;
  } catch {
    return {ok: false, hasServerKey: false};
  }
}

export async function requestCharacterVoicePreview(
  character: Character,
): Promise<TtsResponse> {
  const text = buildCharacterIntroText(character);
  const customKey = loadCustomApiKey();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (customKey) {
    headers['x-custom-gemini-key'] = customKey;
  }

  let response: Response;
  try {
    response = await fetch('/api/tts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text,
        voiceName: character.voiceName,
        speakingStyle: character.speakingStyle,
      }),
    });
  } catch {
    throw new Error(
      'Tidak dapat terhubung ke server studio. Periksa koneksi jaringan Anda lalu coba lagi.',
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | (TtsResponse & {message?: string; code?: string})
    | null;

  if (!response.ok) {
    throw new Error(
      payload?.message ||
        `Gagal memproses suara TTS (kode ${response.status}). Silakan coba lagi.`,
    );
  }

  if (!payload?.audioBase64) {
    throw new Error('Server tidak mengembalikan data audio dari Gemini TTS.');
  }

  return payload;
}
