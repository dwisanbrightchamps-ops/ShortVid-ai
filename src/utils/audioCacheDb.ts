import {applyEdgeFades, getAudioContext} from './audioHelper';
import type {CachedAudioEntry} from './timelineBuilder';

const DB_NAME = 'shortcast_audio_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'clips';

interface StoredAudioRecord {
  cacheKey: string;
  wavBlob: Blob;
  duration: number;
  mimeType: string;
  sourceModel?: string;
  sourceType?: 'tts' | 'batch' | 'upload' | 'mic';
  projectId?: string;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openAudioDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB tidak tersedia di browser ini.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'cacheKey'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Gagal membuka IndexedDB cache audio.'));
    };
  });

  return dbPromise;
}

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM RIFF/WAVE Blob
 * so TTS clips, split batch clips, uploads, and mic recordings survive page reloads.
 */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], {type: 'audio/wav'});
}

export async function decodeAudioBlobToBuffer(blob: Blob): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  const arrayBuf = await blob.arrayBuffer();
  const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
  return applyEdgeFades(decoded);
}

export async function persistAudioEntryToDb(
  entry: CachedAudioEntry,
  projectId?: string,
): Promise<void> {
  try {
    const db = await openAudioDb();
    const wavBlob = audioBufferToWavBlob(entry.buffer);
    const record: StoredAudioRecord = {
      cacheKey: entry.cacheKey,
      wavBlob,
      duration: entry.duration,
      mimeType: 'audio/wav',
      sourceModel: entry.sourceModel,
      sourceType: entry.sourceType,
      projectId,
      createdAt: entry.createdAt,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal: keep working in-memory if browser denies IndexedDB quota/private mode
  }
}

export async function deleteAudioEntryFromDb(cacheKey: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function deleteProjectAudioFromDb(projectId: string): Promise<void> {
  if (!projectId) return;
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const val = cursor.value as StoredAudioRecord;
        if (val?.projectId === projectId) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function hydrateAudioCacheFromDb(
  targetMap: Map<string, CachedAudioEntry>,
  filterProjectId?: string,
): Promise<number> {
  try {
    const db = await openAudioDb();
    const records = await new Promise<StoredAudioRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as StoredAudioRecord[]);
      req.onerror = () => reject(req.error);
    });

    if (records.length === 0) return 0;

    let restored = 0;
    const ctx = getAudioContext();

    for (const rec of records) {
      if (!rec?.cacheKey || !rec.wavBlob || targetMap.has(rec.cacheKey)) continue;
      // If scoping to a project, keep legacy unscoped clips readable for backward compatibility
      if (filterProjectId && rec.projectId && rec.projectId !== filterProjectId) continue;
      try {
        const arrayBuf = await rec.wavBlob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        targetMap.set(rec.cacheKey, {
          cacheKey: rec.cacheKey,
          buffer: decoded,
          duration: decoded.duration,
          mimeType: rec.mimeType || 'audio/wav',
          sourceModel: rec.sourceModel,
          sourceType: rec.sourceType,
          createdAt: rec.createdAt || Date.now(),
        });
        restored += 1;
      } catch {
        // skip corrupted blob gracefully
      }
    }

    return restored;
  } catch {
    return 0;
  }
}

export async function clearAudioCacheDb(): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
