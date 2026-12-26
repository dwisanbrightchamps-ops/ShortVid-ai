import type {Character, KurzgesagtConfig} from '../types/studio';
import {normalizeKurzgesagtConfig} from './kurzgesagtRenderer';
import {loadCustomApiKey} from './storage';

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

export function sanitizePuppetRigData(raw: unknown): KurzgesagtConfig {
  return normalizeKurzgesagtConfig(raw);
}

export async function generateKurzgesagtPuppet(
  character: Pick<Character, 'name' | 'personality' | 'avatarDataUrl'>,
  signal?: AbortSignal,
): Promise<KurzgesagtConfig> {
  let response: Response;
  try {
    response = await fetch('/api/character/puppet', {
      method: 'POST',
      headers: buildHeaders(),
      signal,
      body: JSON.stringify({
        name: character.name.trim() || 'Karakter',
        personality: character.personality.trim(),
        avatarDataUrl: character.avatarDataUrl || null,
      }),
    });
  } catch (err) {
    if ((err as {name?: string})?.name === 'AbortError') throw err;
    throw new Error(
      'Tidak dapat terhubung ke server saat membuat Kurzgesagt Puppet. Periksa koneksi Anda.',
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | {rig?: Partial<KurzgesagtConfig>; config?: Partial<KurzgesagtConfig>; message?: string}
    | null;

  if (!response.ok) {
    throw new Error(
      payload?.message ||
        `Gagal menghasilkan konfigurasi Kurzgesagt Puppet (kode ${response.status}).`,
    );
  }

  const rawConfig = payload?.config || payload?.rig;
  if (!rawConfig || typeof rawConfig !== 'object') {
    throw new Error(
      'Konfigurasi tampilan puppet dari AI tidak lengkap. Silakan coba generate ulang.',
    );
  }

  return normalizeKurzgesagtConfig(rawConfig);
}
