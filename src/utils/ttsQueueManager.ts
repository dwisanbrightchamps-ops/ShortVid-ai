import type {BatchTtsResponse, Character, DialogueLine} from '../types/studio';
import {decodeGeminiAudio} from './audioHelper';
import {persistAudioEntryToDb} from './audioCacheDb';
import {loadCustomApiKey} from './storage';
import {getLineCacheKey, type CachedAudioEntry} from './timelineBuilder';

// Strict Free Tier 3 RPM safe spacing (~1 request every 21 seconds)
export const RPM_SAFE_DELAY_SEC = 21;
const INITIAL_RETRY_BACKOFF_MS = 6000;
const MAX_RATE_LIMIT_RETRIES = 1;

export type BatchStrategy = 'by-speaker' | 'multi-speaker-pair';

export interface TtsQueueItem {
  line: DialogueLine;
  speaker: Character;
  sceneIndex: number;
  lineIndex: number;
}

export interface TtsBatchGroup {
  id: string;
  label: string;
  mode: 'single-speaker' | 'multi-speaker';
  items: TtsQueueItem[];
  speakers: Character[];
}

export interface TtsQueueProgress {
  current: number;
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  currentLineId: string | null;
  cooldownRemainingSec?: number;
  activeModel?: string;
  fallbackUsed?: boolean;
  statusMessage: string;
}

export interface TtsQueueResult {
  completed: number;
  skipped: number;
  failed: number;
  aborted: boolean;
  fallbackCount: number;
  lastError?: string;
}

export interface CompletedBatchArtifact {
  group: TtsBatchGroup;
  buffer: AudioBuffer;
  model: string;
  fallbackUsed: boolean;
}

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

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Antrean dibatalkan.', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Antrean dibatalkan.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

export async function waitWithCountdown(
  totalSeconds: number,
  signal: AbortSignal,
  onTick: (remainingSec: number) => void,
): Promise<void> {
  for (let remaining = totalSeconds; remaining > 0; remaining -= 1) {
    if (signal.aborted) {
      throw new DOMException('Antrean dibatalkan.', 'AbortError');
    }
    onTick(remaining);
    await sleep(1000, signal);
  }
  onTick(0);
}

/**
 * Builds quota-saver batch groups from uncached dialogue lines.
 * - 'by-speaker': 1 TTS request per character (all lines joined with <short pause> <short pause>).
 * - 'multi-speaker-pair': pairs 2 characters into 1 multiSpeakerVoiceConfig request.
 */
export function buildQuotaSaverGroups(
  items: TtsQueueItem[],
  cache: Map<string, CachedAudioEntry>,
  strategy: BatchStrategy,
): {groups: TtsBatchGroup[]; skippedCount: number} {
  const uncached = items.filter(
    (item) => !cache.has(getLineCacheKey(item.line, item.speaker)),
  );
  const skippedCount = items.length - uncached.length;

  if (uncached.length === 0) {
    return {groups: [], skippedCount};
  }

  // Group items by speakerId preserving dialogue order
  const bySpeakerMap = new Map<string, {speaker: Character; items: TtsQueueItem[]}>();
  for (const item of uncached) {
    const existing = bySpeakerMap.get(item.speaker.id);
    if (existing) {
      existing.items.push(item);
    } else {
      bySpeakerMap.set(item.speaker.id, {
        speaker: item.speaker,
        items: [item],
      });
    }
  }

  const speakerEntries = Array.from(bySpeakerMap.values());

  if (strategy === 'multi-speaker-pair' && speakerEntries.length >= 2) {
    const groups: TtsBatchGroup[] = [];
    for (let i = 0; i < speakerEntries.length; i += 2) {
      const first = speakerEntries[i];
      const second = speakerEntries[i + 1];
      if (!second) {
        groups.push({
          id: `batch-${first.speaker.id}-${Date.now()}`,
          label: `${first.speaker.name || 'Karakter'} (${first.items.length} baris)`,
          mode: 'single-speaker',
          speakers: [first.speaker],
          items: first.items,
        });
      } else {
        // Keep chronological order across the pair!
        const pairIds = new Set([first.speaker.id, second.speaker.id]);
        const pairItems = uncached.filter((it) => pairIds.has(it.speaker.id));
        groups.push({
          id: `batch-pair-${first.speaker.id}-${second.speaker.id}-${Date.now()}`,
          label: `${first.speaker.name || 'A'} & ${second.speaker.name || 'B'} (${pairItems.length} baris)`,
          mode: 'multi-speaker',
          speakers: [first.speaker, second.speaker],
          items: pairItems,
        });
      }
    }
    return {groups, skippedCount};
  }

  return {
    groups: speakerEntries.map(({speaker, items: spItems}) => ({
      id: `batch-${speaker.id}-${Date.now()}`,
      label: `${speaker.name || 'Karakter'} (${spItems.length} baris)`,
      mode: 'single-speaker' as const,
      speakers: [speaker],
      items: spItems,
    })),
    skippedCount,
  };
}

async function fetchSingleTtsWithFallback(
  line: DialogueLine,
  speaker: Character,
  options: {
    signal?: AbortSignal;
    onRetry?: (attempt: number, waitSec: number, reason: string) => void;
  },
): Promise<{audioBase64: string; mimeType: string; model: string; fallbackUsed: boolean}> {
  const headers = buildHeaders();
  const combinedStyle = [speaker.speakingStyle?.trim(), line.emotionStyle?.trim()]
    .filter(Boolean)
    .join(', ');
  const spokeText = (line.text || line.displayText || '').trim();

  if (!spokeText) {
    throw new Error('Teks dialog kosong.');
  }

  let attempt = 0;
  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException('Antrean dibatalkan.', 'AbortError');
    }

    const response = await fetch('/api/tts', {
      method: 'POST',
      headers,
      signal: options.signal,
      body: JSON.stringify({
        text: spokeText,
        voiceName: speaker.voiceName,
        speakingStyle: combinedStyle,
      }),
    });

    const payload = (await response.json().catch(() => null)) as
      | {
          audioBase64?: string;
          mimeType?: string;
          model?: string;
          fallbackUsed?: boolean;
          message?: string;
          code?: string;
        }
      | null;

    if (response.ok && payload?.audioBase64) {
      return {
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType || 'audio/wav',
        model: payload.model || 'gemini-3.8-flash-tts',
        fallbackUsed: Boolean(payload.fallbackUsed),
      };
    }

    // Server already auto-fell back from flash-tts to flash-lite-tts on 429;
    // retry once only on transient 503.
    const isTransient =
      response.status === 503 || payload?.code === 'SERVICE_UNAVAILABLE';

    if (isTransient && attempt < MAX_RATE_LIMIT_RETRIES) {
      const waitMs = INITIAL_RETRY_BACKOFF_MS * Math.pow(2, attempt);
      attempt += 1;
      options.onRetry?.(attempt, Math.round(waitMs / 1000), 'Server sibuk 503');
      await sleep(waitMs, options.signal);
      continue;
    }

    throw new Error(
      payload?.message || `Gagal memproses suara TTS (kode ${response.status}).`,
    );
  }
}

export async function requestBatchTtsGroup(
  group: TtsBatchGroup,
  signal?: AbortSignal,
): Promise<BatchTtsResponse> {
  const headers = buildHeaders();

  if (group.mode === 'multi-speaker' && group.speakers.length >= 2) {
    const usedLabels = new Set<string>();
    const speakerLabelMap = new Map<string, string>();
    const speakersPayload = group.speakers.slice(0, 2).map((char, idx) => {
      let label = (char.name || `Speaker${idx + 1}`).replace(/[^a-zA-Z0-9 ]/g, '').trim();
      if (!label) label = `Speaker${idx + 1}`;
      if (usedLabels.has(label.toLowerCase())) {
        label = `${label}${idx + 1}`;
      }
      usedLabels.add(label.toLowerCase());
      speakerLabelMap.set(char.id, label);
      return {speaker: label, voice: char.voiceName};
    });

    const segmentsPayload = group.items.map((item) => ({
      speaker:
        speakerLabelMap.get(item.speaker.id) || speakersPayload[0].speaker,
      style: [item.speaker.speakingStyle?.trim(), item.line.emotionStyle?.trim()]
        .filter(Boolean)
        .join(', '),
      text: (item.line.text || item.line.displayText || '').trim(),
    }));

    const response = await fetch('/api/tts/batch', {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        mode: 'multi-speaker',
        speakers: speakersPayload,
        segments: segmentsPayload,
      }),
    });

    const payload = (await response.json().catch(() => null)) as
      | (BatchTtsResponse & {message?: string; code?: string})
      | null;

    if (response.ok && payload?.audioBase64) {
      return payload;
    }

    throw new Error(
      payload?.message || `Batch multi-speaker gagal (kode ${response.status}).`,
    );
  }

  // Single-speaker batch (1 request per character, auto-fallback to flash-lite-tts on 429)
  const speaker = group.speakers[0];
  const combinedStyle = [
    speaker?.speakingStyle?.trim(),
    group.items[0]?.line.emotionStyle?.trim(),
  ]
    .filter(Boolean)
    .join(', ');

  const linesPayload = group.items
    .map((item) => (item.line.text || item.line.displayText || '').trim())
    .filter(Boolean);

  const response = await fetch('/api/tts/batch', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      mode: 'single-speaker',
      voiceName: speaker?.voiceName || 'Kore',
      speakingStyle: combinedStyle,
      lines: linesPayload,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (BatchTtsResponse & {message?: string; code?: string})
    | null;

  if (!response.ok || !payload?.audioBase64) {
    throw new Error(
      payload?.message || `Batch TTS karakter gagal (kode ${response.status}).`,
    );
  }

  return payload;
}

export class TtsQueueManager {
  private abortController: AbortController | null = null;
  private isRunning = false;

  get running(): boolean {
    return this.isRunning;
  }

  abort(): void {
    this.abortController?.abort();
  }

  async synthesizeSingleLine(
    line: DialogueLine,
    speaker: Character,
    cache: Map<string, CachedAudioEntry>,
    options?: {
      force?: boolean;
      onStatus?: (msg: string) => void;
    },
  ): Promise<CachedAudioEntry> {
    const cacheKey = getLineCacheKey(line, speaker);
    const existing = cache.get(cacheKey);
    if (existing && !options?.force) {
      return existing;
    }

    const result = await fetchSingleTtsWithFallback(line, speaker, {
      onRetry: (attempt, waitSec, reason) => {
        options?.onStatus?.(
          `${reason}, mencoba ulang (${attempt}/${MAX_RATE_LIMIT_RETRIES}) dalam ${waitSec} dtk...`,
        );
      },
    });

    const buffer = await decodeGeminiAudio(result.audioBase64, result.mimeType);
    const entry: CachedAudioEntry = {
      cacheKey,
      buffer,
      duration: buffer.duration,
      mimeType: result.mimeType,
      sourceModel: result.model,
      sourceType: 'tts',
      createdAt: Date.now(),
    };
    cache.set(cacheKey, entry);
    void persistAudioEntryToDb(entry);
    return entry;
  }

  async processQuotaSaverBatches(
    groups: TtsBatchGroup[],
    skippedInitial: number,
    callbacks: {
      onProgress: (progress: TtsQueueProgress) => void;
      onGroupReady: (artifact: CompletedBatchArtifact) => Promise<void> | void;
    },
  ): Promise<TtsQueueResult> {
    if (this.isRunning) {
      throw new Error('Antrean TTS sedang berjalan.');
    }

    this.isRunning = true;
    this.abortController = new AbortController();
    const {signal} = this.abortController;

    let completed = 0;
    const skipped = skippedInitial;
    let failed = 0;
    let fallbackCount = 0;
    let aborted = false;
    let lastError: string | undefined;

    const total = groups.length;

    try {
      for (let i = 0; i < total; i += 1) {
        if (signal.aborted) {
          aborted = true;
          break;
        }

        const group = groups[i];

        // 21-second cooldown between consecutive live requests (safe for 3 RPM Free Tier!)
        if (i > 0) {
          await waitWithCountdown(RPM_SAFE_DELAY_SEC, signal, (remaining) => {
            if (remaining <= 0) return;
            callbacks.onProgress({
              current: i + 1,
              total,
              completed,
              skipped,
              failed,
              currentLineId: group.items[0]?.line.id || null,
              cooldownRemainingSec: remaining,
              statusMessage: `Jeda aman 3 RPM (${remaining} dtk) sebelum batch ${i + 1}/${total}: ${group.label}...`,
            });
          });
        }

        callbacks.onProgress({
          current: i + 1,
          total,
          completed,
          skipped,
          failed,
          currentLineId: group.items[0]?.line.id || null,
          cooldownRemainingSec: 0,
          statusMessage: `Mengirim batch ${i + 1}/${total}: ${group.label}...`,
        });

        try {
          const response = await requestBatchTtsGroup(group, signal);
          const buffer = await decodeGeminiAudio(response.audioBase64, response.mimeType);
          if (response.fallbackUsed) fallbackCount += 1;

          await callbacks.onGroupReady({
            group,
            buffer,
            model: response.model,
            fallbackUsed: Boolean(response.fallbackUsed),
          });
          completed += 1;
        } catch (error) {
          if ((error as {name?: string})?.name === 'AbortError' || signal.aborted) {
            aborted = true;
            break;
          }
          failed += 1;
          lastError =
            error instanceof Error ? error.message : 'Batch TTS gagal diproses.';
        }
      }
    } catch (error) {
      if ((error as {name?: string})?.name === 'AbortError' || signal.aborted) {
        aborted = true;
      } else {
        lastError = error instanceof Error ? error.message : 'Antrean batch terhenti.';
      }
    } finally {
      this.isRunning = false;
      this.abortController = null;
    }

    return {completed, skipped, failed, aborted, fallbackCount, lastError};
  }

  async processQueue(
    items: TtsQueueItem[],
    cache: Map<string, CachedAudioEntry>,
    callbacks: {
      onProgress: (progress: TtsQueueProgress) => void;
      onLineCached: (cacheKey: string, entry: CachedAudioEntry, lineId: string) => void;
    },
  ): Promise<TtsQueueResult> {
    if (this.isRunning) {
      throw new Error('Antrean TTS sedang berjalan.');
    }

    this.isRunning = true;
    this.abortController = new AbortController();
    const {signal} = this.abortController;

    let completed = 0;
    let skipped = 0;
    let failed = 0;
    let fallbackCount = 0;
    let aborted = false;
    let lastError: string | undefined;
    let madePreviousRequest = false;

    const total = items.length;

    try {
      for (let i = 0; i < total; i += 1) {
        if (signal.aborted) {
          aborted = true;
          break;
        }

        const item = items[i];
        const cacheKey = getLineCacheKey(item.line, item.speaker);

        if (cache.has(cacheKey)) {
          skipped += 1;
          callbacks.onProgress({
            current: i + 1,
            total,
            completed,
            skipped,
            failed,
            currentLineId: null,
            statusMessage: `Melewati suara ${i + 1} / ${total} (sudah ada di cache IndexedDB)`,
          });
          continue;
        }

        // 21-second cooldown between consecutive live API calls to respect Free Tier 3 RPM!
        if (madePreviousRequest) {
          await waitWithCountdown(RPM_SAFE_DELAY_SEC, signal, (remaining) => {
            if (remaining <= 0) return;
            callbacks.onProgress({
              current: i + 1,
              total,
              completed,
              skipped,
              failed,
              currentLineId: item.line.id,
              cooldownRemainingSec: remaining,
              statusMessage: `Jeda aman 3 RPM (${remaining} dtk) sebelum baris ${i + 1}/${total}...`,
            });
          });
        }

        callbacks.onProgress({
          current: i + 1,
          total,
          completed,
          skipped,
          failed,
          currentLineId: item.line.id,
          cooldownRemainingSec: 0,
          statusMessage: `Memproses suara ${i + 1} / ${total} (${item.speaker.name || 'Karakter'})...`,
        });

        try {
          const result = await fetchSingleTtsWithFallback(item.line, item.speaker, {
            signal,
            onRetry: (attempt, waitSec, reason) => {
              callbacks.onProgress({
                current: i + 1,
                total,
                completed,
                skipped,
                failed,
                currentLineId: item.line.id,
                statusMessage: `${reason} di baris ${i + 1}/${total} — coba ulang (${attempt}/${MAX_RATE_LIMIT_RETRIES}) dalam ${waitSec} dtk...`,
              });
            },
          });

          if (result.fallbackUsed) fallbackCount += 1;

          const buffer = await decodeGeminiAudio(result.audioBase64, result.mimeType);
          const entry: CachedAudioEntry = {
            cacheKey,
            buffer,
            duration: buffer.duration,
            mimeType: result.mimeType,
            sourceModel: result.model,
            sourceType: 'tts',
            createdAt: Date.now(),
          };
          cache.set(cacheKey, entry);
          void persistAudioEntryToDb(entry);
          callbacks.onLineCached(cacheKey, entry, item.line.id);
          completed += 1;
          madePreviousRequest = true;
        } catch (error) {
          if ((error as {name?: string})?.name === 'AbortError' || signal.aborted) {
            aborted = true;
            break;
          }
          failed += 1;
          madePreviousRequest = true;
          lastError =
            error instanceof Error ? error.message : 'Gagal membuat suara baris dialog.';
        }
      }
    } catch (error) {
      if ((error as {name?: string})?.name === 'AbortError' || signal.aborted) {
        aborted = true;
      } else {
        lastError = error instanceof Error ? error.message : 'Antrean TTS terhenti.';
      }
    } finally {
      this.isRunning = false;
      this.abortController = null;
    }

    return {completed, skipped, failed, aborted, fallbackCount, lastError};
  }
}
