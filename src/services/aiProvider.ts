import type {
  AiProviderSettings,
  CameraMotion,
  CameraShot,
  Character,
  CharacterGesture,
  CharacterPosition,
  CharacterRigBoxes,
  DetectedRigBox,
  DialogueLine,
  KurzgesagtRigData,
  ProjectStoryboard,
  Scene,
  StoryConfig,
  VisualVibe,
} from '../types/studio';
import {
  DEFAULT_AI_PROVIDER_SETTINGS,
  loadAiProviderSettings,
} from '../utils/storage';
import {
  generateStoryScript as generateStoryScriptGemini,
  generateSvgBackground as generateSvgBackgroundGemini,
} from '../utils/storyClient';
import {
  generateKurzgesagtPuppet as generateKurzgesagtPuppetGemini,
  sanitizePuppetRigData,
} from '../utils/puppetClient';
import {sanitizeSvgMarkup, svgToDataUrl} from '../utils/svgHelper';
import {resolveEffectiveStageSlots} from '../utils/stageBlocking';

export interface OllamaConnectionResult {
  ok: boolean;
  baseUrl: string;
  models: string[];
  suggestedModel: string | null;
  error?: string;
  isCorsOrMixedContent?: boolean;
}

export interface AiCallOptions {
  settings?: AiProviderSettings;
  signal?: AbortSignal;
}

interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

interface OllamaChatResponse {
  message?: {
    role?: string;
    content?: string;
    thinking?: string;
  };
  error?: string;
}

export const OLLAMA_CORS_GUIDANCE =
  'Akses ke Ollama lokal diblokir browser (CORS / Mixed Content). ' +
  'Solusi: (1) Jalankan aplikasi secara lokal di http://localhost:5173 (Export ZIP → npm install → npm run dev), atau ' +
  '(2) Setel Environment Variable OLLAMA_ORIGINS=* di Windows lalu restart Ollama.';

const VALID_CAMERA_MOTIONS: CameraMotion[] = [
  'zoom-in',
  'zoom-out',
  'pan-left',
  'pan-right',
  'static',
];

const VALID_POSITIONS: CharacterPosition[] = ['left', 'center', 'right'];

const VALID_GESTURES: CharacterGesture[] = [
  'idle',
  'explain',
  'wave',
  'point',
  'cheer',
  'shrug',
  'panic',
  'think',
  'facepalm',
  'crossed_arms',
  'hands_on_hips',
  'whisper',
  'laugh_hold',
  'slam',
];

const VALID_CAMERA_SHOTS: CameraShot[] = [
  'wide',
  'focus-speaker',
  'two-shot-left',
  'two-shot-right',
  'extreme-closeup',
  'over-shoulder',
  'dramatic-bars',
  'dutch-tilt',
  'shake',
  'snap-close',
];

const VALID_CAMERA_CUTS = ['cut', 'whip', 'glide'] as const;

export function normalizeOllamaBaseUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || DEFAULT_AI_PROVIDER_SETTINGS.ollamaBaseUrl)
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_AI_PROVIDER_SETTINGS.ollamaBaseUrl;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function isHttpsToHttpMismatch(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'https:' &&
    /^http:\/\//i.test(targetUrl) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(targetUrl)
  );
}

/**
 * Strips the data URL prefix (e.g. `data:image/png;base64,`) so Ollama Vision
 * receives pure raw base64 strings inside `messages[i].images`.
 */
export function stripDataUrlPrefix(dataUrl: string): string {
  const trimmed = dataUrl.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
}

/**
 * Safely extracts and parses JSON from LLM outputs (including small 4B models),
 * stripping `<think>...</think>` blocks, markdown code fences, and trailing text.
 */
export function extractJsonSafely<T = unknown>(rawText: string): T {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Respons JSON dari model kosong.');
  }

  // Remove <think>...</think> blocks if emitted despite think: false
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Remove markdown code fences ```json ... ```
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }

  // Try direct parse first
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fall through to bracket slicing
  }

  // Find outermost JSON object boundaries { ... }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    let slice = cleaned.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(slice) as T;
    } catch {
      // Attempt light repair for trailing commas before } or ]
      slice = slice.replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(slice) as T;
      } catch {
        // continue to error below
      }
    }
  }

  throw new Error(
    'Output JSON dari model Ollama belum valid. Coba ulang atau ganti model/context length.',
  );
}

function buildOllamaNetworkError(baseUrl: string, err: unknown): Error & {
  isCorsOrMixedContent?: boolean;
} {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = /^http:\/\//i.test(baseUrl);
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  const looksLikeCorsOrBlocked =
    isHttpsToHttpMismatch(baseUrl) ||
    (isHttpsPage && isHttpTarget) ||
    err instanceof TypeError ||
    /failed to fetch|networkerror|cors|mixed content|load failed/i.test(rawMsg);

  if (looksLikeCorsOrBlocked) {
    const wrapped = new Error(
      `Gagal menghubungi Ollama di ${baseUrl}. Kemungkinan Ollama belum berjalan, atau terblokir CORS / Mixed Content. ` +
        OLLAMA_CORS_GUIDANCE,
    ) as Error & {isCorsOrMixedContent?: boolean};
    wrapped.isCorsOrMixedContent = true;
    return wrapped;
  }

  return new Error(`Gagal menghubungi Ollama (${baseUrl}): ${rawMsg || 'kesalahan jaringan'}`);
}

export async function checkOllamaConnection(
  rawBaseUrl: string,
  signal?: AbortSignal,
): Promise<OllamaConnectionResult> {
  const baseUrl = normalizeOllamaBaseUrl(rawBaseUrl);

  if (isHttpsToHttpMismatch(baseUrl)) {
    return {
      ok: false,
      baseUrl,
      models: [],
      suggestedModel: null,
      error: OLLAMA_CORS_GUIDANCE,
      isCorsOrMixedContent: true,
    };
  }

  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        baseUrl,
        models: [],
        suggestedModel: null,
        error: `Ollama merespons dengan status HTTP ${res.status}. Pastikan layanan Ollama aktif.`,
      };
    }

    const data = (await res.json().catch(() => null)) as
      | {models?: Array<{name?: string; model?: string}>}
      | null;

    const models = (data?.models || [])
      .map((m) => (m.name || m.model || '').trim())
      .filter(Boolean);

    // Prioritize qwen3.5:4b if available, then other qwen models, else first model
    const exactQwen = models.find((name) => name.toLowerCase() === 'qwen3.5:4b');
    const partialQwen35 = models.find((name) => name.toLowerCase().includes('qwen3.5'));
    const anyQwen = models.find((name) => name.toLowerCase().includes('qwen'));
    const suggestedModel = exactQwen || partialQwen35 || anyQwen || models[0] || null;

    return {
      ok: true,
      baseUrl,
      models,
      suggestedModel,
    };
  } catch (err) {
    if ((err as {name?: string})?.name === 'AbortError') {
      return {
        ok: false,
        baseUrl,
        models: [],
        suggestedModel: null,
        error: 'Pengecekan koneksi dibatalkan.',
      };
    }
    const wrapped = buildOllamaNetworkError(baseUrl, err);
    return {
      ok: false,
      baseUrl,
      models: [],
      suggestedModel: null,
      error: wrapped.message,
      isCorsOrMixedContent: Boolean(
        (wrapped as {isCorsOrMixedContent?: boolean}).isCorsOrMixedContent,
      ),
    };
  }
}

export async function unloadOllamaModel(
  settingsInput?: AiProviderSettings,
): Promise<{ok: boolean; message: string}> {
  const settings = settingsInput || loadAiProviderSettings();
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl);
  const model = settings.ollamaModel.trim() || DEFAULT_AI_PROVIDER_SETTINGS.ollamaModel;

  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        model,
        keep_alive: 0,
      }),
    });

    if (!res.ok) {
      // Fallback to /api/chat keep_alive: 0
      const fallbackRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          model,
          messages: [],
          keep_alive: 0,
        }),
      });
      if (!fallbackRes.ok) {
        return {
          ok: false,
          message: `Gagal melepaskan model ${model} (HTTP ${fallbackRes.status}).`,
        };
      }
    }

    return {
      ok: true,
      message: `RAM model ${model} berhasil dilepaskan dari memori.`,
    };
  } catch (err) {
    const wrapped = buildOllamaNetworkError(baseUrl, err);
    return {
      ok: false,
      message: wrapped.message,
    };
  }
}

async function callOllamaChat(params: {
  settings: AiProviderSettings;
  messages: OllamaChatMessage[];
  format?: 'json' | Record<string, unknown>;
  temperature?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const {settings, messages, format, temperature = 0.7, signal} = params;
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl);
  const model = settings.ollamaModel.trim() || DEFAULT_AI_PROVIDER_SETTINGS.ollamaModel;

  const body: Record<string, unknown> = {
    model,
    messages,
    stream: false,
    options: {
      num_ctx: settings.ollamaNumCtx || 8192,
      temperature,
    },
  };

  if (settings.ollamaThinkDisabled) {
    body.think = false;
  }

  if (format) {
    body.format = format;
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as {name?: string})?.name === 'AbortError') {
      throw err;
    }
    throw buildOllamaNetworkError(baseUrl, err);
  }

  const payload = (await response.json().catch(() => null)) as OllamaChatResponse | null;
  if (!response.ok) {
    throw new Error(
      payload?.error ||
        `Ollama mengembalikan error HTTP ${response.status}. Pastikan model "${model}" sudah di-pull.`,
    );
  }

  const content = payload?.message?.content ?? '';
  if (!content.trim()) {
    throw new Error(
      `Model "${model}" tidak mengembalikan teks. Pastikan Fast Mode atau context length (${settings.ollamaNumCtx}) memadai.`,
    );
  }

  return content;
}

// --- JSON Schemas for Ollama structured outputs ---
const STORYBOARD_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: {type: 'string'},
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          backgroundPrompt: {type: 'string'},
          cameraMotion: {
            type: 'string',
            enum: ['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'static'],
          },
          charactersInScene: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                characterId: {type: 'string'},
                position: {type: 'string', enum: ['left', 'center', 'right']},
              },
              required: ['characterId', 'position'],
            },
          },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                speakerId: {type: 'string'},
                text: {type: 'string'},
                displayText: {type: 'string'},
                emotionStyle: {type: 'string'},
                gesture: {
                  type: 'string',
                  enum: [
                    'idle',
                    'explain',
                    'wave',
                    'point',
                    'cheer',
                    'shrug',
                    'panic',
                    'think',
                    'facepalm',
                    'crossed_arms',
                    'hands_on_hips',
                    'whisper',
                    'laugh_hold',
                    'slam',
                  ],
                },
                cameraShot: {
                  type: 'string',
                  enum: [
                    'wide',
                    'focus-speaker',
                    'two-shot-left',
                    'two-shot-right',
                    'extreme-closeup',
                    'over-shoulder',
                    'dramatic-bars',
                    'dutch-tilt',
                    'shake',
                  ],
                },
                cameraCut: {
                  type: 'string',
                  enum: ['cut', 'whip', 'glide'],
                },
              },
              required: ['speakerId', 'text', 'displayText', 'emotionStyle'],
            },
          },
        },
        required: ['backgroundPrompt', 'cameraMotion', 'charactersInScene', 'lines'],
      },
    },
  },
  required: ['title', 'scenes'],
};

const RIG_BOXES_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    headBox: {
      type: 'object',
      properties: {x: {type: 'number'}, y: {type: 'number'}, width: {type: 'number'}, height: {type: 'number'}},
      required: ['x', 'y', 'width', 'height'],
    },
    torsoBox: {
      type: 'object',
      properties: {x: {type: 'number'}, y: {type: 'number'}, width: {type: 'number'}, height: {type: 'number'}},
      required: ['x', 'y', 'width', 'height'],
    },
    leftArmBox: {
      type: 'object',
      properties: {x: {type: 'number'}, y: {type: 'number'}, width: {type: 'number'}, height: {type: 'number'}},
      required: ['x', 'y', 'width', 'height'],
    },
    rightArmBox: {
      type: 'object',
      properties: {x: {type: 'number'}, y: {type: 'number'}, width: {type: 'number'}, height: {type: 'number'}},
      required: ['x', 'y', 'width', 'height'],
    },
    legsBox: {
      type: 'object',
      properties: {x: {type: 'number'}, y: {type: 'number'}, width: {type: 'number'}, height: {type: 'number'}},
      required: ['x', 'y', 'width', 'height'],
    },
    neckPivot: {type: 'object', properties: {x: {type: 'number'}, y: {type: 'number'}}, required: ['x', 'y']},
    leftEyePos: {type: 'object', properties: {x: {type: 'number'}, y: {type: 'number'}}, required: ['x', 'y']},
    rightEyePos: {type: 'object', properties: {x: {type: 'number'}, y: {type: 'number'}}, required: ['x', 'y']},
    mouthPos: {type: 'object', properties: {x: {type: 'number'}, y: {type: 'number'}}, required: ['x', 'y']},
  },
  required: [
    'headBox',
    'torsoBox',
    'leftArmBox',
    'rightArmBox',
    'legsBox',
    'neckPivot',
    'leftEyePos',
    'rightEyePos',
    'mouthPos',
  ],
};

const KURZGESAGT_CONFIG_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    archetype: {type: 'string', enum: ['human', 'bird', 'cat', 'robot']},
    skinColor: {type: 'string'},
    hairColor: {type: 'string'},
    shirtColor: {type: 'string'},
    pantsColor: {type: 'string'},
    accentColor: {type: 'string'},
    hairStyle: {type: 'string', enum: ['none', 'short', 'spiky', 'bob', 'long', 'curly', 'hijab']},
    outfitStyle: {type: 'string', enum: ['casual', 'hoodie', 'suit', 'dress', 'jacket']},
    accessory: {
      type: 'string',
      enum: ['none', 'round_glasses', 'square_glasses', 'sunglasses', 'cap', 'headphones', 'hat'],
    },
    facialHair: {type: 'string', enum: ['none', 'mustache', 'beard']},
  },
  required: [
    'archetype',
    'skinColor',
    'hairColor',
    'shirtColor',
    'pantsColor',
    'accentColor',
    'hairStyle',
    'outfitStyle',
    'accessory',
    'facialHair',
  ],
};

// --- Fallback helpers when small local 4B models omit minor fields ---
function normalizeBox(raw: Partial<DetectedRigBox> | undefined, fallback: DetectedRigBox): DetectedRigBox {
  const num = (v: unknown, f: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : f;
  return {
    x: num(raw?.x, fallback.x),
    y: num(raw?.y, fallback.y),
    width: Math.max(0.05, num(raw?.width, fallback.width)),
    height: Math.max(0.05, num(raw?.height, fallback.height)),
  };
}

function normalizeStoryboardFromOllama(
  raw: Record<string, unknown>,
  characters: Character[],
  config: StoryConfig,
): ProjectStoryboard {
  const validCharIds = new Set(characters.map((c) => c.id));
  const defaultCharId = characters[0]?.id || 'char-1';
  const nameToId = new Map(
    characters.map((c) => [c.name.trim().toLowerCase(), c.id]),
  );

  const resolveCharId = (candidate: unknown, fallbackIdx = 0): string => {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (validCharIds.has(trimmed)) return trimmed;
      const byName = nameToId.get(trimmed.toLowerCase());
      if (byName) return byName;
    }
    return characters[fallbackIdx % Math.max(1, characters.length)]?.id || defaultCharId;
  };

  const resolvedStageSlots = resolveEffectiveStageSlots(characters, config.stageSlots);
  const slotRank: Record<CharacterPosition, number> = {left: 0, center: 1, right: 2};
  let prevPromptKey = '';
  const normPromptKey = (t: string) =>
    t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const scenes: Scene[] = rawScenes.slice(0, 6).map((sc, sIdx) => {
    const sObj = (sc && typeof sc === 'object' ? sc : {}) as Record<string, unknown>;
    const sceneId = `scene-${Date.now()}-${sIdx + 1}`;
    const camRaw = String(sObj.cameraMotion || '').trim() as CameraMotion;
    const cameraMotion: CameraMotion = VALID_CAMERA_MOTIONS.includes(camRaw)
      ? camRaw
      : sIdx % 2 === 0
        ? 'zoom-in'
        : 'pan-left';

    const promptFallback =
      config.backgroundMode === 'single' && config.singleBackgroundPrompt.trim()
        ? config.singleBackgroundPrompt.trim()
        : `Vertical atmospheric ${config.visualVibe} scene ${sIdx + 1} matching: ${config.topic.slice(0, 80)}`;
    const backgroundPrompt =
      typeof sObj.backgroundPrompt === 'string' && sObj.backgroundPrompt.trim()
        ? sObj.backgroundPrompt.trim()
        : promptFallback;
    const promptKey = normPromptKey(backgroundPrompt);
    const sameAsPrevRoom = sIdx > 0 && Boolean(promptKey) && promptKey === prevPromptKey;
    prevPromptKey = promptKey;

    const rawPlacements = Array.isArray(sObj.charactersInScene) ? sObj.charactersInScene : [];
    const placementMap = new Map<string, CharacterPosition>();
    if (characters.length <= 3) {
      characters.forEach((c) => {
        placementMap.set(c.id, resolvedStageSlots[c.id] || 'center');
      });
    } else {
      rawPlacements.slice(0, 3).forEach((p, pIdx) => {
        const pObj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
        const charId = resolveCharId(pObj.characterId, pIdx);
        if (!placementMap.has(charId)) {
          placementMap.set(charId, resolvedStageSlots[charId] || 'center');
        }
      });
    }

    if (placementMap.size === 0) {
      characters.slice(0, 3).forEach((c) => {
        placementMap.set(c.id, resolvedStageSlots[c.id] || 'center');
      });
    }

    const rawLines = Array.isArray(sObj.lines) ? sObj.lines : [];
    const lines: DialogueLine[] = rawLines
      .map((ln, lIdx): DialogueLine | null => {
        const lObj = (ln && typeof ln === 'object' ? ln : {}) as Record<string, unknown>;
        const speakerId = resolveCharId(lObj.speakerId, lIdx);
        const displayText = String(lObj.displayText || lObj.text || '').trim();
        const text = String(lObj.text || lObj.displayText || '').trim();
        if (!displayText && !text) return null;
        const gRaw = String(lObj.gesture || 'explain').trim() as CharacterGesture;
        const gesture: CharacterGesture = VALID_GESTURES.includes(gRaw) ? gRaw : 'explain';
        const shotRaw = String(lObj.cameraShot || '').trim().toLowerCase() as CameraShot;
        let cameraShot: CameraShot = VALID_CAMERA_SHOTS.includes(shotRaw)
          ? shotRaw
          : sIdx === 0 && lIdx === 0
            ? 'wide'
            : 'focus-speaker';
        if (sameAsPrevRoom && lIdx === 0 && cameraShot === 'wide') {
          cameraShot = 'focus-speaker';
        }
        const cutRaw = String(lObj.cameraCut || '').trim().toLowerCase();
        const cameraCut = (VALID_CAMERA_CUTS as readonly string[]).includes(cutRaw)
          ? (cutRaw as (typeof VALID_CAMERA_CUTS)[number])
          : cameraShot === 'extreme-closeup' ||
              cameraShot === 'snap-close' ||
              cameraShot === 'shake'
            ? 'cut'
            : cameraShot === 'wide' || cameraShot === 'dramatic-bars'
              ? 'glide'
              : 'whip';
        return {
          id: `${sceneId}-line-${lIdx + 1}`,
          speakerId,
          text: text || displayText,
          displayText: displayText || text,
          emotionStyle: String(lObj.emotionStyle || 'natural and expressive').trim(),
          gesture,
          cameraShot,
          cameraCut,
        };
      })
      .filter((x): x is DialogueLine => Boolean(x));

    return {
      id: sceneId,
      backgroundPrompt,
      cameraMotion,
      charactersInScene: Array.from(placementMap.entries())
        .map(([characterId, position]) => ({
          characterId,
          position,
          ...(position === 'left'
            ? {x: 480, y: 1480, scale: 1.2, flipX: false}
            : position === 'right'
              ? {x: 1320, y: 1480, scale: 1.2, flipX: true}
              : {x: 900, y: 1480, scale: 1.2, flipX: false}),
        }))
        .sort((a, b) => slotRank[a.position] - slotRank[b.position]),
      lines:
        lines.length > 0
          ? lines
          : [
              {
                id: `${sceneId}-line-1`,
                speakerId: defaultCharId,
                text: 'Halo! Mari kita bahas topik seru ini.',
                displayText: 'Halo! Mari kita bahas topik seru ini.',
                emotionStyle: 'friendly and curious',
                gesture: 'wave',
                cameraShot: sIdx === 0 ? 'wide' : 'focus-speaker',
                cameraCut: 'glide',
              },
            ],
      backgroundUrl: null,
      backgroundSource: 'ai-svg',
    };
  });

  if (scenes.length === 0) {
    throw new Error('Model Ollama tidak menghasilkan daftar adegan yang valid.');
  }

  return {
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : config.topic.trim().slice(0, 52) || 'Cerita ShortCast Baru',
    scenes,
    generatedAt: new Date().toISOString(),
    visualVibe: config.visualVibe,
    targetDuration: config.targetDuration,
    language: config.language,
    stageSlots: resolvedStageSlots,
  };
}

// =========================================================================
// UNIFIED AI PROVIDER FUNCTIONS
// =========================================================================

export async function generateStoryboardAndScript(
  characters: Character[],
  config: StoryConfig,
  options?: AiCallOptions,
): Promise<ProjectStoryboard> {
  const settings = options?.settings || loadAiProviderSettings();

  if (settings.provider === 'gemini') {
    return generateStoryScriptGemini(characters, config, options?.signal);
  }

  const targetScenes = config.targetDuration <= 30 ? 3 : config.targetDuration <= 45 ? 4 : 5;
  const targetLines = config.targetDuration <= 30 ? '6-8' : config.targetDuration <= 45 ? '9-11' : '12-14';

  const resolvedStageSlots = resolveEffectiveStageSlots(characters, config.stageSlots);
  const charListText = characters
    .map(
      (c) =>
        `- characterId: "${c.id}", name: "${c.name || 'Karakter'}", SLOT_TETAP: "${resolvedStageSlots[c.id] || 'center'}", personality: "${c.personality || 'ramah'}", speakingStyle: "${c.speakingStyle || 'santai'}"`,
    )
    .join('\n');

  const referenceImages = characters
    .map((c) => c.avatarDataUrl)
    .filter((u): u is string => Boolean(u && u.startsWith('data:image/')))
    .slice(0, 3)
    .map(stripDataUrlPrefix);

  const systemPrompt = [
    'Anda adalah sutradara & penulis naskah video pendek vertikal 9:16 (ShortCast Studio).',
    'Balas HANYA dengan JSON valid sesuai skema. Tanpa penjelasan tambahan, tanpa markdown.',
    'Gunakan TEPAT characterId dari daftar karakter yang diberikan untuk field speakerId dan characterId.',
    'KONTINUITAS POSISI PANGGUNG: Setiap karakter WAJIB selalu menempati SLOT_TETAP ("left", "center", atau "right") yang sama di seluruh scene yang berada di ruangan yang sama. JANGAN menukar posisi antar scene!',
    'Jika hanya 2 dari 3 karakter berinteraksi, biarkan semua karakter tetap di slot tetapnya lalu gunakan "cameraShot": "two-shot-left" (bingkai Kiri & Tengah) atau "two-shot-right" (bingkai Tengah & Kanan).',
    'DILARANG memulai setiap scene baru dengan "cameraShot": "wide"! Gunakan "wide" hanya di opening scene 1 atau saat lokasi/backgroundPrompt benar-benar berubah.',
    'Untuk `displayText`, tulis subtitle bersih tanpa tag emosi. Untuk `text`, boleh tambahkan tag TTS ringan seperti <short pause> atau <laugh>.',
    'AKTIF variasikan `gesture` di tiap baris memakai ke-14 gestur: "idle", "explain", "wave", "point", "cheer", "shrug", "panic", "think", "facepalm", "crossed_arms", "hands_on_hips", "whisper", "laugh_hold", "slam".',
    'AKTIF variasikan `emotionStyle` memakai kata kunci dari 10 emosi kartun: "happy", "laugh", "angry", "shocked", "confused", "nervous", "idea", "flirt", "sad", "smug" (contoh: "happy and excited", "angry and annoyed", "confused and puzzled").',
    'Untuk `backgroundPrompt`, tulis deskripsi singkat latar 9:16 dalam bahasa Inggris agar mudah digambar sebagai SVG.',
    'Variasikan `cameraShot` & `cameraCut`: `cameraShot` pilih dari "wide", "focus-speaker", "two-shot-left", "two-shot-right", "extreme-closeup", "over-shoulder", "dramatic-bars", "dutch-tilt", "shake". `cameraCut` pilih dari "cut", "whip", "glide".',
  ].join(' ');

  const userPrompt = [
    `Ide Cerita: ${config.topic.trim()}`,
    `Target Durasi: ${config.targetDuration} detik (${targetScenes} adegan, total ${targetLines} baris dialog singkat yang padat).`,
    `Bahasa Dialog: ${config.language}`,
    `Gaya Visual: ${config.visualVibe}`,
    config.backgroundMode === 'single' && config.singleBackgroundPrompt.trim()
      ? `Gunakan SATU backgroundPrompt ini untuk semua adegan: "${config.singleBackgroundPrompt.trim()}"`
      : 'Buat backgroundPrompt yang bervariasi dan sesuai alur di tiap adegan.',
    '',
    'Daftar Karakter:',
    charListText,
  ].join('\n');

  const messages: OllamaChatMessage[] = [
    {role: 'system', content: systemPrompt},
    {
      role: 'user',
      content: userPrompt,
      ...(referenceImages.length > 0 ? {images: referenceImages} : {}),
    },
  ];

  const rawOutput = await callOllamaChat({
    settings,
    messages,
    format: STORYBOARD_JSON_SCHEMA,
    temperature: 0.7,
    signal: options?.signal,
  });

  const parsed = extractJsonSafely<Record<string, unknown>>(rawOutput);
  return normalizeStoryboardFromOllama(parsed, characters, config);
}

export async function detectCharacterRigBoxes(
  character: Pick<Character, 'name' | 'personality' | 'avatarDataUrl'>,
  options?: AiCallOptions,
): Promise<CharacterRigBoxes> {
  const settings = options?.settings || loadAiProviderSettings();

  if (!character.avatarDataUrl) {
    throw new Error('Unggah foto karakter terlebih dahulu untuk deteksi rig Vision.');
  }

  const fallback: CharacterRigBoxes = {
    headBox: {x: 0.3, y: 0.08, width: 0.4, height: 0.3},
    torsoBox: {x: 0.25, y: 0.36, width: 0.5, height: 0.34},
    leftArmBox: {x: 0.1, y: 0.38, width: 0.18, height: 0.32},
    rightArmBox: {x: 0.72, y: 0.38, width: 0.18, height: 0.32},
    legsBox: {x: 0.28, y: 0.68, width: 0.44, height: 0.3},
    neckPivot: {x: 200, y: 215},
    leftEyePos: {x: 172, y: 138},
    rightEyePos: {x: 228, y: 138},
    mouthPos: {x: 200, y: 172},
  };

  if (settings.provider === 'gemini') {
    return fallback;
  }

  const rawOutput = await callOllamaChat({
    settings,
    messages: [
      {
        role: 'system',
        content:
          'You are a character rigging assistant. Analyze the uploaded character image and return ONLY valid JSON matching the schema. Bounding boxes use normalized coordinates 0..1. Pivots use a 400x500 canvas.',
      },
      {
        role: 'user',
        content: `Detect rig bounding boxes and facial pivots for character "${character.name || 'Character'}". Personality: ${character.personality || 'friendly'}.`,
        images: [stripDataUrlPrefix(character.avatarDataUrl)],
      },
    ],
    format: RIG_BOXES_JSON_SCHEMA,
    temperature: 0.2,
    signal: options?.signal,
  });

  const parsed = extractJsonSafely<Partial<CharacterRigBoxes>>(rawOutput);
  return {
    headBox: normalizeBox(parsed.headBox, fallback.headBox),
    torsoBox: normalizeBox(parsed.torsoBox, fallback.torsoBox),
    leftArmBox: normalizeBox(parsed.leftArmBox, fallback.leftArmBox),
    rightArmBox: normalizeBox(parsed.rightArmBox, fallback.rightArmBox),
    legsBox: normalizeBox(parsed.legsBox, fallback.legsBox),
    neckPivot: {
      x: Number(parsed.neckPivot?.x) || fallback.neckPivot.x,
      y: Number(parsed.neckPivot?.y) || fallback.neckPivot.y,
    },
    leftEyePos: {
      x: Number(parsed.leftEyePos?.x) || fallback.leftEyePos.x,
      y: Number(parsed.leftEyePos?.y) || fallback.leftEyePos.y,
    },
    rightEyePos: {
      x: Number(parsed.rightEyePos?.x) || fallback.rightEyePos.x,
      y: Number(parsed.rightEyePos?.y) || fallback.rightEyePos.y,
    },
    mouthPos: {
      x: Number(parsed.mouthPos?.x) || fallback.mouthPos.x,
      y: Number(parsed.mouthPos?.y) || fallback.mouthPos.y,
    },
  };
}

export async function generateKurzgesagtPuppet(
  character: Pick<Character, 'name' | 'personality' | 'avatarDataUrl'>,
  options?: AiCallOptions,
): Promise<KurzgesagtRigData> {
  const settings = options?.settings || loadAiProviderSettings();

  if (settings.provider === 'gemini') {
    return generateKurzgesagtPuppetGemini(character, options?.signal);
  }

  const images =
    character.avatarDataUrl && character.avatarDataUrl.startsWith('data:image/')
      ? [stripDataUrlPrefix(character.avatarDataUrl)]
      : undefined;

  const systemPrompt = [
    'You are a Kurzgesagt character art director.',
    'Analyze the character image (if provided) and description to output ONLY a compact JSON appearance config.',
    'Do NOT write SVG code. Only choose enum values and 6-digit hex colors (#RRGGBB).',
    'Allowed enums:',
    'archetype: "human" | "bird" | "cat" | "robot"',
    'hairStyle: "none" | "short" | "spiky" | "bob" | "long" | "curly" | "hijab"',
    'outfitStyle: "casual" | "hoodie" | "suit" | "dress" | "jacket"',
    'accessory: "none" | "round_glasses" | "square_glasses" | "sunglasses" | "cap" | "headphones" | "hat"',
    'facialHair: "none" | "mustache" | "beard"',
  ].join(' ');

  const userPrompt = [
    `Character name: ${character.name.trim() || 'Character'}`,
    `Description: ${character.personality.trim() || 'friendly colorful cartoon host'}`,
    'Match skin/feather/fur color to skinColor, hair/hijab color to hairColor, main top/belly to shirtColor, bottoms to pantsColor, shoes/beak/accent to accentColor.',
    'Return strictly valid JSON matching the schema.',
  ].join('\n');

  const rawOutput = await callOllamaChat({
    settings,
    messages: [
      {role: 'system', content: systemPrompt},
      {role: 'user', content: userPrompt, ...(images ? {images} : {})},
    ],
    format: KURZGESAGT_CONFIG_JSON_SCHEMA,
    temperature: 0.35,
    signal: options?.signal,
  });

  const parsed = extractJsonSafely<Partial<KurzgesagtRigData>>(rawOutput);
  return sanitizePuppetRigData({
    ...parsed,
    generatedAt: new Date().toISOString(),
  });
}

export async function generateSvgBackground(
  prompt: string,
  vibe: VisualVibe | string,
  options?: AiCallOptions,
): Promise<{svg: string; dataUrl: string}> {
  const settings = options?.settings || loadAiProviderSettings();

  if (settings.provider === 'gemini') {
    return generateSvgBackgroundGemini(prompt, vibe, options?.signal);
  }

  const rawOutput = await callOllamaChat({
    settings,
    messages: [
      {
        role: 'system',
        content: [
          'You create clean vertical 9:16 flat-vector SVG backgrounds.',
          'Output ONLY a single valid SVG element starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920"> and ending with </svg>.',
          'Use gradients, layered silhouettes, soft ambient shapes, and clear foreground breathing room for characters. No text, no script, no explanation.',
        ].join(' '),
      },
      {
        role: 'user',
        content: `Visual vibe: ${vibe}\nScene description: ${prompt.trim()}`,
      },
    ],
    temperature: 0.6,
    signal: options?.signal,
  });

  // Strip optional <think> blocks before extracting <svg>...</svg>
  const withoutThink = rawOutput.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const sanitized = sanitizeSvgMarkup(
    withoutThink,
    '0 0 1080 1920',
    'xMidYMid slice',
  );
  if (!sanitized || !/<(rect|path|circle|ellipse|polygon|line)/i.test(sanitized)) {
    throw new Error('SVG yang dihasilkan Ollama lokal belum valid. Silakan coba lagi.');
  }

  return {
    svg: sanitized,
    dataUrl: svgToDataUrl(sanitized),
  };
}
