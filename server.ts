import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import path from 'path';
import fs from 'fs';
import {GoogleGenAI} from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_VOICES = new Set([
  'Kore',
  'Aoede',
  'Leda',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
  'Orus',
  'Sulafat',
]);

// Dedicated module-scope clients (v1beta required for gemini-3.8-flash-tts; shared for text)
const serverApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const defaultAudioAi = serverApiKey
  ? new GoogleGenAI({
      apiKey: serverApiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function createCustomAudioAi(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_CAMERA_MOTIONS = new Set([
  'zoom-in',
  'zoom-out',
  'pan-left',
  'pan-right',
  'static',
]);
const VALID_GESTURES = new Set([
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
]);
const VALID_CAMERA_SHOTS = new Set([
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
]);
const VALID_CAMERA_CUTS = new Set(['cut', 'whip', 'glide']);
const VALID_POSITIONS = ['left', 'center', 'right'] as const;

const KURZGESAGT_CONFIG_SCHEMA = {
  type: 'object',
  properties: {
    archetype: {
      type: 'string',
      enum: ['human', 'bird', 'cat', 'robot'],
    },
    skinColor: {type: 'string', description: 'Hex color e.g. #f6c3a4'},
    hairColor: {type: 'string', description: 'Hex color e.g. #2d2638'},
    shirtColor: {type: 'string', description: 'Hex color e.g. #4f46e5'},
    pantsColor: {type: 'string', description: 'Hex color e.g. #1e293b'},
    accentColor: {type: 'string', description: 'Hex color for shoes/beak/accents e.g. #22d3ee'},
    hairStyle: {
      type: 'string',
      enum: ['none', 'short', 'spiky', 'bob', 'long', 'curly', 'hijab'],
    },
    outfitStyle: {
      type: 'string',
      enum: ['casual', 'hoodie', 'suit', 'dress', 'jacket'],
    },
    accessory: {
      type: 'string',
      enum: ['none', 'round_glasses', 'square_glasses', 'sunglasses', 'cap', 'headphones', 'hat'],
    },
    facialHair: {
      type: 'string',
      enum: ['none', 'mustache', 'beard'],
    },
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

const STORY_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      description: 'Catchy short vertical video title matching the requested language.',
    },
    scenes: {
      type: 'array',
      description: 'Array of 5 to 10 scenes paced to match the target duration.',
      items: {
        type: 'object',
        properties: {
          id: {type: 'string'},
          backgroundPrompt: {
            type: 'string',
            description:
              'Detailed visual description of the 9:16 vertical background environment (scenery, lighting, mood, foreground/midground depth, no characters or text).',
          },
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
                position: {
                  type: 'string',
                  enum: ['left', 'center', 'right'],
                },
              },
              required: ['characterId', 'position'],
            },
          },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {type: 'string'},
                speakerId: {type: 'string'},
                text: {
                  type: 'string',
                  description:
                    'TTS-ready spoken line. NEVER include parenthetical stage directions like (tertawa) or (marah). Optional angle-bracket vocal cues like <laugh>, <sigh>, or <short pause> may be used sparingly.',
                },
                displayText: {
                  type: 'string',
                  description:
                    'Clean subtitle text without any angle-bracket cues or parenthetical directions.',
                },
                emotionStyle: {
                  type: 'string',
                  description:
                    'Short voice acting & facial emotion cue containing one of the 10 keywords: "happy", "laugh", "angry", "shocked", "confused", "nervous", "idea", "flirt", "sad", or "smug" (e.g. "happy and excited", "angry and annoyed", "confused and puzzled", "nervous and embarrassed", "smug and confident").',
                },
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
                  description:
                    'Body gesture matching the spoken line energy. Actively vary all 14 gestures across lines!',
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
                  description:
                    'Dynamic cinematic framing: "wide" (ONLY opening or new location!), "focus-speaker" (active dialogue), "two-shot-left" (frames left & center characters), "two-shot-right" (frames center & right characters), "extreme-closeup" (punchline/shock face lock), "over-shoulder" (2-person conversation depth), "dramatic-bars" (serious/plot twist letterbox), "dutch-tilt" (awkward/sarcastic), "shake" (angry/shout/panic).',
                },
                cameraCut: {
                  type: 'string',
                  enum: ['cut', 'whip', 'glide'],
                  description:
                    'Transition rhythm: "cut" (instant sitcom hard cut for fast banter/punchline), "whip" (snappy 0.14s whip pan between speakers), "glide" (smooth 0.45s cinematic move for calm/dramatic beats).',
                },
              },
              required: [
                'id',
                'speakerId',
                'text',
                'displayText',
                'emotionStyle',
                'gesture',
                'cameraShot',
                'cameraCut',
              ],
            },
          },
        },
        required: ['id', 'backgroundPrompt', 'cameraMotion', 'charactersInScene', 'lines'],
      },
    },
  },
  required: ['title', 'scenes'],
};

function sanitizeSvgOnServer(
  rawInput: string,
  defaultViewBox = '0 0 1080 1920',
  forceViewBox = false,
): string | null {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const stripped = rawInput
    .replace(/```(?:svg|xml|html)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const match = stripped.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*\/?>/gi, '')
    .replace(/<audio[\s\S]*?<\/audio>/gi, '')
    .replace(/<video[\s\S]*?<\/video>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s+(?:xlink:)?href\s*=\s*(["'])\s*(?:javascript:|https?:|\/\/)[^"']*\1/gi,
      '',
    )
    .replace(/@import[^;]+;?/gi, '')
    .replace(/url\(\s*['"]?\s*(?:https?:|\/\/|javascript:)[^)]*\)/gi, 'none');

  const openTagMatch = svg.match(/^<svg([^>]*)>/i);
  if (!openTagMatch) return null;

  let attrs = openTagMatch[1] || '';
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  if (forceViewBox) {
    if (/\bviewBox\s*=/i.test(attrs)) {
      attrs = attrs.replace(/\bviewBox\s*=\s*(?:"[^"]*"|'[^']*')/i, `viewBox="${defaultViewBox}"`);
    } else {
      attrs += ` viewBox="${defaultViewBox}"`;
    }
  } else if (!/\bviewBox\s*=/i.test(attrs)) {
    attrs += ` viewBox="${defaultViewBox}"`;
  }
  if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
    attrs += ' preserveAspectRatio="xMidYMid meet"';
  }

  return svg.replace(/^<svg[^>]*>/i, `<svg${attrs}>`);
}

function parseDataUrlImage(
  dataUrl: string | null | undefined,
): {mimeType: string; data: string} | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  return {
    mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
    data: match[2],
  };
}

function cleanTtsText(text: string): string {
  return text
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*\[[^\]]*\]\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanDisplayText(text: string): string {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*\[[^\]]*\]\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function runWithTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (firstError) {
    const mapped = mapGeminiError(firstError);
    if (mapped.status === 503 || mapped.status === 500) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      return await fn();
    }
    throw firstError;
  }
}

function mapGeminiError(error: unknown): {status: number; message: string; code: string} {
  const errObj = error as {status?: number; code?: string | number; message?: string} | null;
  const rawMessage = errObj?.message || String(error || '');
  const lower = rawMessage.toLowerCase();
  const numericStatus =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
        ? errObj.code
        : undefined;

  if (
    numericStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message:
        'Kuota Gemini API Free Tier habis atau terkena batas permintaan (429). Tunggu sebentar lalu coba lagi, atau isi Custom Gemini API Key Anda di menu API Settings.',
    };
  }

  if (
    numericStatus === 401 ||
    numericStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return {
      status: 403,
      code: 'INVALID_API_KEY',
      message:
        'API key Gemini tidak valid atau tidak memiliki izin akses (403). Periksa kembali Custom API Key Anda di menu API Settings atau panel Secrets.',
    };
  }

  if (numericStatus === 404 || lower.includes('not_found')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message:
        'Model gemini-3.8-flash-tts belum ditemukan pada API key atau versi endpoint ini. Pastikan API key Anda mendukung Gemini API v1beta.',
    };
  }

  if (numericStatus === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      code: 'INVALID_ARGUMENT',
      message:
        'Permintaan TTS ditolak oleh Gemini API. Coba perpendek teks atau sederhanakan gaya bicara.',
    };
  }

  if (numericStatus === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message:
        'Server Gemini TTS sedang sibuk sementara (503). Silakan klik Tes Suara kembali beberapa detik lagi.',
    };
  }

  return {
    status: numericStatus && numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    code: 'TTS_FAILED',
    message:
      'Gagal menghasilkan audio dari Gemini TTS. Periksa koneksi internet dan coba lagi dalam beberapa saat.',
  };
}

interface AudioCandidate {
  data: string;
  mimeType: string;
}

function extractAudioFromInteraction(interaction: unknown): AudioCandidate | null {
  const data = interaction as {
    output_audio?: {data?: string; mime_type?: string};
    steps?: Array<{
      type?: string;
      content?: Array<{type?: string; data?: string; mime_type?: string}>;
    }>;
  } | null;

  if (data?.output_audio?.data) {
    return {
      data: data.output_audio.data,
      mimeType: data.output_audio.mime_type || 'audio/wav',
    };
  }

  if (Array.isArray(data?.steps)) {
    for (let i = data.steps.length - 1; i >= 0; i -= 1) {
      const step = data.steps[i];
      if (!Array.isArray(step?.content)) continue;
      for (const block of step.content) {
        if (block?.type === 'audio' && block.data) {
          return {
            data: block.data,
            mimeType: block.mime_type || 'audio/wav',
          };
        }
      }
    }
  }

  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '16mb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasServerKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      models: {
        text: 'gemini-3.8-flash',
        tts: 'gemini-3.8-flash-tts',
        ttsFallback: 'gemini-3.8-flash-lite-tts',
      },
    });
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        text?: string;
        voiceName?: string;
        speakingStyle?: string;
        preferredModel?: string;
      };

      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const voiceName = typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Kore';
      const speakingStyle =
        typeof body.speakingStyle === 'string' ? body.speakingStyle.trim() : '';

      if (!text) {
        res.status(400).json({
          code: 'EMPTY_TEXT',
          message: 'Teks dialog tidak boleh kosong.',
        });
        return;
      }

      if (text.length > 4000) {
        res.status(400).json({
          code: 'TEXT_TOO_LONG',
          message: 'Teks TTS maksimal 4.000 karakter per permintaan.',
        });
        return;
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Kore';
      const customKeyHeader = req.headers['x-custom-gemini-key'];
      const customKey =
        typeof customKeyHeader === 'string' ? customKeyHeader.trim() : '';

      const audioClient = customKey ? createCustomAudioAi(customKey) : defaultAudioAi;
      if (!audioClient) {
        res.status(400).json({
          code: 'MISSING_API_KEY',
          message:
            'API key Gemini belum diatur di server maupun di API Settings. Silakan buka tombol API Settings di header untuk memasukkan Custom API Key Anda.',
        });
        return;
      }

      const primaryModel =
        body.preferredModel === 'gemini-3.8-flash-lite-tts'
          ? 'gemini-3.8-flash-lite-tts'
          : 'gemini-3.8-flash-tts';
      const fallbackModel = 'gemini-3.8-flash-lite-tts';

      const invokeTts = (modelName: string, includeStyle: boolean) =>
        audioClient.interactions.create({
          model: modelName,
          input: [
            {
              type: 'text',
              text,
              ...(includeStyle && speakingStyle
                ? {
                    annotations: [
                      {
                        type: 'speech_metadata',
                        style: speakingStyle,
                      },
                    ],
                  }
                : {}),
            },
          ],
          response_format: {type: 'audio'},
          generation_config: {
            speech_config: [
              {
                voice: safeVoice,
              },
            ],
          },
          store: false,
        });

      const runWithStyleFallback = async (modelName: string) => {
        try {
          return await runWithTransientRetry(() => invokeTts(modelName, true));
        } catch (firstError) {
          const mappedFirst = mapGeminiError(firstError);
          if (mappedFirst.status === 400 && speakingStyle) {
            return await runWithTransientRetry(() => invokeTts(modelName, false));
          }
          throw firstError;
        }
      };

      let usedModel = primaryModel;
      let fallbackUsed = false;
      let interaction;

      try {
        interaction = await runWithStyleFallback(primaryModel);
      } catch (primaryError) {
        const mappedPrimary = mapGeminiError(primaryError);
        if (mappedPrimary.status === 429 && primaryModel !== fallbackModel) {
          usedModel = fallbackModel;
          fallbackUsed = true;
          interaction = await runWithStyleFallback(fallbackModel);
        } else {
          throw primaryError;
        }
      }

      const audio = extractAudioFromInteraction(interaction);
      if (!audio) {
        res.status(502).json({
          code: 'NO_AUDIO_DATA',
          message:
            'Gemini TTS tidak mengembalikan data audio. Coba ulangi atau ganti preset suara.',
        });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mimeType,
        voiceName: safeVoice,
        model: usedModel,
        requestedModel: primaryModel,
        fallbackUsed,
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        message: mapped.message,
      });
    }
  });

  app.post('/api/tts/batch', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        mode?: 'single-speaker' | 'multi-speaker';
        voiceName?: string;
        speakingStyle?: string;
        lines?: string[];
        speakers?: Array<{speaker: string; voice: string}>;
        segments?: Array<{speaker: string; style?: string; text: string}>;
      };

      const customKeyHeader = req.headers['x-custom-gemini-key'];
      const customKey =
        typeof customKeyHeader === 'string' ? customKeyHeader.trim() : '';

      const audioClient = customKey ? createCustomAudioAi(customKey) : defaultAudioAi;
      if (!audioClient) {
        res.status(400).json({
          code: 'MISSING_API_KEY',
          message:
            'API key Gemini belum diatur di server maupun di API Settings. Silakan buka tombol API Settings di header.',
        });
        return;
      }

      const mode = body.mode === 'multi-speaker' ? 'multi-speaker' : 'single-speaker';
      const primaryModel = 'gemini-3.8-flash-tts';
      const fallbackModel = 'gemini-3.8-flash-lite-tts';

      if (mode === 'multi-speaker') {
        const rawSpeakers = Array.isArray(body.speakers) ? body.speakers.slice(0, 2) : [];
        const rawSegments = Array.isArray(body.segments) ? body.segments.slice(0, 24) : [];

        if (rawSpeakers.length < 2 || rawSegments.length === 0) {
          res.status(400).json({
            code: 'INVALID_BATCH',
            message: 'Batch multi-speaker membutuhkan 2 pembicara dan minimal 1 segmen dialog.',
          });
          return;
        }

        const safeSpeakers = rawSpeakers.map((s, idx) => ({
          speaker: (s.speaker || `Speaker${idx + 1}`).trim().slice(0, 32),
          voice: ALLOWED_VOICES.has(s.voice) ? s.voice : idx === 0 ? 'Kore' : 'Puck',
        }));

        const inputBlocks = rawSegments
          .map((seg, idx) => {
            const cleanText = typeof seg.text === 'string' ? seg.text.trim() : '';
            if (!cleanText) return null;
            const speakerLabel = (seg.speaker || safeSpeakers[0].speaker).trim();
            const isLast = idx === rawSegments.length - 1;
            const paddedText = isLast
              ? `${speakerLabel}: ${cleanText}`
              : `${speakerLabel}: ${cleanText} <short pause> <short pause>`;
            return {
              type: 'text' as const,
              text: paddedText,
              annotations: [
                {
                  type: 'speech_metadata' as const,
                  speaker: speakerLabel,
                  ...(seg.style?.trim() ? {style: seg.style.trim()} : {}),
                },
              ],
            };
          })
          .filter((b): b is NonNullable<typeof b> => Boolean(b));

        if (inputBlocks.length === 0) {
          res.status(400).json({
            code: 'EMPTY_TEXT',
            message: 'Semua teks segmen dialog kosong.',
          });
          return;
        }

        const interaction = await runWithTransientRetry(() =>
          audioClient.interactions.create({
            model: primaryModel,
            input: inputBlocks,
            response_format: {type: 'audio'},
            generation_config: {
              speech_config: {
                speakers: safeSpeakers,
              },
            },
            store: false,
          }),
        );

        const audio = extractAudioFromInteraction(interaction);
        if (!audio) {
          res.status(502).json({
            code: 'NO_AUDIO_DATA',
            message: 'Gemini multi-speaker TTS tidak mengembalikan data audio.',
          });
          return;
        }

        res.json({
          audioBase64: audio.data,
          mimeType: audio.mimeType,
          model: primaryModel,
          requestedModel: primaryModel,
          mode: 'multi-speaker',
          fallbackUsed: false,
        });
        return;
      }

      // Single-speaker batch (1 request per character, auto-fallback to flash-lite on 429)
      const lines = Array.isArray(body.lines)
        ? body.lines.map((l) => (typeof l === 'string' ? l.trim() : '')).filter(Boolean)
        : [];
      if (lines.length === 0) {
        res.status(400).json({
          code: 'EMPTY_TEXT',
          message: 'Tidak ada kalimat dialog untuk diproses dalam batch.',
        });
        return;
      }

      const combinedText = lines.join(' <short pause> <short pause> ');
      if (combinedText.length > 5000) {
        res.status(400).json({
          code: 'TEXT_TOO_LONG',
          message: 'Gabungan dialog karakter melebihi 5.000 karakter. Kurangi jumlah baris atau bagi adegan.',
        });
        return;
      }

      const safeVoice =
        typeof body.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName.trim())
          ? body.voiceName.trim()
          : 'Kore';
      const speakingStyle =
        typeof body.speakingStyle === 'string' ? body.speakingStyle.trim() : '';

      const invokeBatchSingle = (modelName: string, includeStyle: boolean) =>
        audioClient.interactions.create({
          model: modelName,
          input: [
            {
              type: 'text',
              text: combinedText,
              ...(includeStyle && speakingStyle
                ? {
                    annotations: [
                      {
                        type: 'speech_metadata',
                        style: speakingStyle,
                      },
                    ],
                  }
                : {}),
            },
          ],
          response_format: {type: 'audio'},
          generation_config: {
            speech_config: [{voice: safeVoice}],
          },
          store: false,
        });

      const runWithStyleFallback = async (modelName: string) => {
        try {
          return await runWithTransientRetry(() => invokeBatchSingle(modelName, true));
        } catch (err) {
          const mappedErr = mapGeminiError(err);
          if (mappedErr.status === 400 && speakingStyle) {
            return await runWithTransientRetry(() => invokeBatchSingle(modelName, false));
          }
          throw err;
        }
      };

      let usedModel = primaryModel;
      let fallbackUsed = false;
      let interaction;

      try {
        interaction = await runWithStyleFallback(primaryModel);
      } catch (primaryErr) {
        const mappedPrimary = mapGeminiError(primaryErr);
        if (mappedPrimary.status === 429) {
          usedModel = fallbackModel;
          fallbackUsed = true;
          interaction = await runWithStyleFallback(fallbackModel);
        } else {
          throw primaryErr;
        }
      }

      const audio = extractAudioFromInteraction(interaction);
      if (!audio) {
        res.status(502).json({
          code: 'NO_AUDIO_DATA',
          message: 'Gemini TTS batch tidak mengembalikan data audio.',
        });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mimeType,
        model: usedModel,
        requestedModel: primaryModel,
        mode: 'single-speaker',
        fallbackUsed,
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        message: mapped.message,
      });
    }
  });

  app.post('/api/story/generate', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        characters?: Array<{
          id: string;
          name: string;
          personality: string;
          voiceName: string;
          speakingStyle: string;
          avatarDataUrl?: string | null;
        }>;
        topic?: string;
        targetDuration?: number;
        language?: string;
        visualVibe?: string;
        backgroundMode?: 'auto' | 'single' | 'upload';
        singleBackgroundPrompt?: string;
        stageSlots?: Record<string, string>;
      };

      const characters = Array.isArray(body.characters) ? body.characters : [];
      const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
      const targetDuration =
        body.targetDuration === 30 || body.targetDuration === 60 ? body.targetDuration : 45;
      const language =
        typeof body.language === 'string' && body.language.trim()
          ? body.language.trim()
          : 'Bahasa Indonesia (Santai/Gaul)';
      const visualVibe =
        typeof body.visualVibe === 'string' && body.visualVibe.trim()
          ? body.visualVibe.trim()
          : 'Neon Cyberpunk';
      const backgroundMode =
        body.backgroundMode === 'single' || body.backgroundMode === 'upload'
          ? body.backgroundMode
          : 'auto';
      const singleBackgroundPrompt =
        typeof body.singleBackgroundPrompt === 'string'
          ? body.singleBackgroundPrompt.trim()
          : '';

      if (characters.length === 0) {
        res.status(400).json({
          code: 'NO_CHARACTERS',
          message:
            'Tambahkan minimal 1 karakter di Tahap 1 (Cast & Voices) sebelum membuat naskah.',
        });
        return;
      }

      if (!topic) {
        res.status(400).json({
          code: 'EMPTY_TOPIC',
          message: 'Isi ide cerita atau topik terlebih dahulu.',
        });
        return;
      }

      const customKeyHeader = req.headers['x-custom-gemini-key'];
      const customKey =
        typeof customKeyHeader === 'string' ? customKeyHeader.trim() : '';
      const client = customKey ? createCustomAudioAi(customKey) : defaultAudioAi;
      if (!client) {
        res.status(400).json({
          code: 'MISSING_API_KEY',
          message:
            'API key Gemini belum diatur di server maupun API Settings. Silakan buka tombol API Settings di header.',
        });
        return;
      }

      const sceneCountHint =
        targetDuration === 30
          ? '5 to 6 scenes (around 6-8 short punchy dialogue lines total)'
          : targetDuration === 45
            ? '6 to 8 scenes (around 9-12 dialogue lines total)'
            : '8 to 10 scenes (around 12-16 dialogue lines total)';

      const inputBlocks: Array<
        | {type: 'text'; text: string}
        | {type: 'image'; mime_type: string; data: string}
      > = [];

      const rawStageSlots =
        body.stageSlots && typeof body.stageSlots === 'object' ? body.stageSlots : {};
      const resolvedStageSlots: Record<string, 'left' | 'center' | 'right'> = {};
      const usedSlotSet = new Set<'left' | 'center' | 'right'>();
      characters.slice(0, 8).forEach((char) => {
        const candidate = String(rawStageSlots[char.id] || '').trim().toLowerCase();
        if (
          (candidate === 'left' || candidate === 'center' || candidate === 'right') &&
          (characters.length > 3 || !usedSlotSet.has(candidate))
        ) {
          resolvedStageSlots[char.id] = candidate;
          usedSlotSet.add(candidate);
        }
      });
      characters.slice(0, 8).forEach((char, idx) => {
        if (resolvedStageSlots[char.id]) return;
        const defaultPos: 'left' | 'center' | 'right' =
          characters.length === 1
            ? 'center'
            : characters.length === 2
              ? idx === 0
                ? 'left'
                : 'right'
              : VALID_POSITIONS[idx % VALID_POSITIONS.length];
        if (characters.length <= 3 && usedSlotSet.has(defaultPos)) {
          const fallback = VALID_POSITIONS.find((p) => !usedSlotSet.has(p)) || defaultPos;
          resolvedStageSlots[char.id] = fallback;
          usedSlotSet.add(fallback);
        } else {
          resolvedStageSlots[char.id] = defaultPos;
          usedSlotSet.add(defaultPos);
        }
      });

      const castDescriptionLines: string[] = [];
      for (const char of characters.slice(0, 8)) {
        const safeName = char.name?.trim() || 'Karakter';
        const lockedPos = resolvedStageSlots[char.id] || 'center';
        castDescriptionLines.push(
          `- ID: "${char.id}" | Nama: "${safeName}" | SLOT PANGGUNG TETAP: "${lockedPos}" | Sifat: "${char.personality || 'natural'}" | Voice Preset: "${char.voiceName}" | Gaya Bicara Default: "${char.speakingStyle || 'santai'}"`,
        );

        const parsedImg = parseDataUrlImage(char.avatarDataUrl);
        if (parsedImg) {
          inputBlocks.push({
            type: 'text',
            text: `Referensi visual karakter "${safeName}" (ID: "${char.id}"):`,
          });
          inputBlocks.push({
            type: 'image',
            mime_type: parsedImg.mimeType,
            data: parsedImg.data,
          });
        }
      }

      const backgroundInstruction =
        backgroundMode === 'single' && singleBackgroundPrompt
          ? `Use this exact backgroundPrompt for EVERY scene: "${singleBackgroundPrompt}".`
          : backgroundMode === 'auto'
            ? 'To save free-tier quota while staying cinematic, design 2 to 3 distinct atmospheric locations and reuse identical backgroundPrompt strings when a conversation stays in the same place.'
            : 'Provide concise descriptive backgroundPrompt strings matching the vibe even though the user plans to use their own uploaded background.';

      inputBlocks.push({
        type: 'text',
        text: `Buatkan naskah & storyboard video pendek vertikal 9:16 berdasarkan detail berikut:
- Ide Cerita / Topik: ${topic}
- Target Durasi: ${targetDuration} detik (${sceneCountHint})
- Bahasa Dialog: ${language}
- Visual Vibe: ${visualVibe}
- Aturan Background: ${backgroundInstruction}

Daftar Karakter Resmi (gunakan HANYA characterId dan speakerId dari daftar ini):
${castDescriptionLines.join('\n')}

Aturan Penting Naskah, Blocking Panggung & TTS:
1. Hook di adegan 1 harus langsung menarik perhatian dalam 3 detik pertama.
2. KONTINUITAS POSISI PANGGUNG (WAJIB): Setiap karakter HARUS selalu berada di SLOT PANGGUNG TETAP-nya ("left", "center", atau "right") di seluruh scene yang berada di ruangan yang sama. DILARANG KERAS menukar posisi karakter antar scene!
3. Jika hanya 2 dari 3 karakter yang sedang berinteraksi di suatu scene, JANGAN menghapus atau memindah-mindahkan posisi karakter lain — biarkan semua karakter tetap di slot tetapnya, lalu gunakan "cameraShot": "two-shot-left" (untuk membingkai karakter left & center) atau "two-shot-right" (untuk membingkai karakter center & right)!
4. Pada field "text" (yang akan dibaca TTS), DILARANG KERAS menulis arahan panggung dalam tanda kurung seperti "(tertawa)", "(marah)", "(berbisik)", atau "[pause]". Anda boleh menyelipkan tag vokal sudut bawaan seperti <laugh>, <sigh>, atau <short pause> secara sangat hemat jika benar-benar memperkaya ekspresi.
5. Pada field "displayText" (subtitle layar), tulis teks dialog yang bersih tanpa tag sudut maupun tanda kurung arahan.
6. Pada field "emotionStyle", tulis arahan gaya bicara singkat dalam bahasa Inggris untuk TTS sekaligus memicu stiker ekspresi kartun! AKTIF variasikan ke-10 emosi ini antar baris: "happy", "laugh", "angry", "shocked", "confused", "nervous", "idea", "flirt", "sad", "smug" (contoh: "happy and excited", "angry and annoyed", "shocked and surprised", "confused and puzzled", "nervous and embarrassed", "bright idea and enthusiastic", "charming and flirtatious", "sad and disappointed", "smug and confident").
7. Pada field "gesture", AKTIF variasikan seluruh 14 gestur tubuh agar akting terasa hidup dan tidak monoton: "idle", "explain", "wave", "point", "cheer", "shrug", "panic", "think", "facepalm", "crossed_arms", "hands_on_hips", "whisper", "laugh_hold", "slam".
8. Berikan "backgroundPrompt" yang kaya visual (deskripsi tempat, pencahayaan, waktu, palet warna sesuai vibe "${visualVibe}"), tanpa menyebut karakter atau teks di dalam gambar.
9. Variasikan "cameraShot" dan "cameraCut" secara sinematis dan KONTINU:
   - DILARANG memulai setiap scene baru dengan "cameraShot": "wide"! Gunakan "wide" HANYA di awal video (opening scene 1) atau saat lokasi/backgroundPrompt benar-benar berpindah tempat.
   - "cameraShot": "wide" (hanya opening/ganti lokasi), "focus-speaker" (dialog aktif), "two-shot-left" (bingkai Kiri & Tengah), "two-shot-right" (bingkai Tengah & Kanan), "extreme-closeup" (punchline/sindiran/kaget), "over-shoulder" (saat ngobrol berdua dengan kedalaman 3D), "dramatic-bars" (momen serius/plot twist), "dutch-tilt" (canggung/sarkas), "shake" (marah/teriak/panik).
   - "cameraCut": "cut" (hard cut instan untuk dialog cepat/adu argumen/punchline), "whip" (whip-pan cepat saat pindah pembicara), "glide" (gerak halus untuk momen santai/dramatis).
10. Kembalikan JSON sesuai skema yang ditentukan.`,
      });

      const interaction = await runWithTransientRetry(() =>
        client.interactions.create({
          model: 'gemini-3.8-flash',
          system_instruction:
            'You are a creative director and viral vertical short-video scriptwriter for ShortCast AI Studio. Observe any attached character reference images so dialogue reflects their look, energy, and personality. Return strictly valid JSON matching the requested schema.',
          input: inputBlocks,
          generation_config: {thinking_level: 'low'},
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: STORY_RESPONSE_SCHEMA,
          },
          store: false,
        }),
      );

      const rawJson = interaction.output_text?.trim() || '';
      if (!rawJson) {
        res.status(502).json({
          code: 'EMPTY_STORY_OUTPUT',
          message: 'Gemini tidak mengembalikan naskah JSON. Silakan coba lagi.',
        });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        title?: string;
        scenes?: Array<{
          id?: string;
          backgroundPrompt?: string;
          cameraMotion?: string;
          charactersInScene?: Array<{characterId?: string; position?: string}>;
          lines?: Array<{
            id?: string;
            speakerId?: string;
            text?: string;
            displayText?: string;
            emotionStyle?: string;
            gesture?: string;
            cameraShot?: string;
            cameraCut?: string;
          }>;
        }>;
      };

      const validCharIds = new Set(characters.map((c) => c.id));
      const fallbackCharId = characters[0].id;
      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes.slice(0, 10) : [];

      if (rawScenes.length === 0) {
        res.status(502).json({
          code: 'NO_SCENES',
          message: 'Naskah yang dihasilkan tidak memiliki adegan. Coba ubah ide cerita.',
        });
        return;
      }

      let prevNormalizedBgPrompt = '';
      const slotOrderMap: Record<'left' | 'center' | 'right', number> = {
        left: 0,
        center: 1,
        right: 2,
      };
      const normalizePromptKey = (p: string) =>
        p.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

      const normalizedScenes = rawScenes.map((scene, sIdx) => {
        const sceneId = scene.id?.trim() || `scene-${Date.now()}-${sIdx + 1}`;
        const rawMotion = scene.cameraMotion || 'zoom-in';
        const cameraMotion = VALID_CAMERA_MOTIONS.has(rawMotion) ? rawMotion : 'zoom-in';

        const backgroundPrompt =
          backgroundMode === 'single' && singleBackgroundPrompt
            ? singleBackgroundPrompt
            : scene.backgroundPrompt?.trim() ||
              `Atmospheric ${visualVibe} vertical scene backdrop, layered depth, soft lighting`;
        const promptKey = normalizePromptKey(backgroundPrompt);
        const sameAsPrevRoom = sIdx > 0 && Boolean(promptKey) && promptKey === prevNormalizedBgPrompt;
        prevNormalizedBgPrompt = promptKey;

        // Enforce locked stage slots deterministically so characters NEVER swap seats across scenes
        const seenChars = new Set<string>();
        const rawPlacements = Array.isArray(scene.charactersInScene)
          ? scene.charactersInScene
          : [];

        const placementsList: Array<{characterId: string; position: 'left' | 'center' | 'right'}> = [];
        if (characters.length <= 3) {
          characters.forEach((char) => {
            placementsList.push({
              characterId: char.id,
              position: resolvedStageSlots[char.id] || 'center',
            });
          });
        } else {
          rawPlacements.forEach((item) => {
            const charId =
              item.characterId && validCharIds.has(item.characterId)
                ? item.characterId
                : fallbackCharId;
            if (seenChars.has(charId)) return;
            seenChars.add(charId);
            placementsList.push({
              characterId: charId,
              position: resolvedStageSlots[charId] || 'center',
            });
          });
        }

        const slotDefaultCoords = (pos: 'left' | 'center' | 'right') =>
          pos === 'left'
            ? {x: 480, y: 1480, scale: 1.2, flipX: false}
            : pos === 'right'
              ? {x: 1320, y: 1480, scale: 1.2, flipX: true}
              : {x: 900, y: 1480, scale: 1.2, flipX: false};

        const charactersInScene = placementsList
          .sort((a, b) => slotOrderMap[a.position] - slotOrderMap[b.position])
          .slice(0, 3)
          .map((item) => ({
            ...item,
            ...slotDefaultCoords(item.position),
          }));

        if (charactersInScene.length === 0) {
          const fallbackPos = resolvedStageSlots[fallbackCharId] || 'center';
          charactersInScene.push({
            characterId: fallbackCharId,
            position: fallbackPos,
            ...slotDefaultCoords(fallbackPos),
          });
        }

        const rawLines = Array.isArray(scene.lines) ? scene.lines : [];
        const lines = rawLines
          .map((line, lIdx) => {
            const speakerId =
              line.speakerId && validCharIds.has(line.speakerId)
                ? line.speakerId
                : charactersInScene[0].characterId;
            const ttsText = cleanTtsText(line.text || line.displayText || '');
            const displayText = cleanDisplayText(line.displayText || ttsText);
            if (!ttsText && !displayText) return null;
            const rawGesture = (line.gesture || 'explain').trim().toLowerCase();
            const gesture = VALID_GESTURES.has(rawGesture) ? rawGesture : 'explain';
            const rawShot = (line.cameraShot || '').trim().toLowerCase();
            let cameraShot = VALID_CAMERA_SHOTS.has(rawShot)
              ? rawShot
              : sIdx === 0 && lIdx === 0
                ? 'wide'
                : 'focus-speaker';
            // Prevent resetting to "wide" on scene breaks inside the same room
            if (sameAsPrevRoom && lIdx === 0 && cameraShot === 'wide') {
              cameraShot = 'focus-speaker';
            }
            const rawCut = (line.cameraCut || '').trim().toLowerCase();
            const cameraCut = VALID_CAMERA_CUTS.has(rawCut)
              ? rawCut
              : cameraShot === 'extreme-closeup' ||
                  cameraShot === 'snap-close' ||
                  cameraShot === 'shake'
                ? 'cut'
                : cameraShot === 'wide' || cameraShot === 'dramatic-bars'
                  ? 'glide'
                  : 'whip';
            return {
              id: line.id?.trim() || `${sceneId}-line-${lIdx + 1}`,
              speakerId,
              text: ttsText || displayText,
              displayText: displayText || cleanDisplayText(ttsText),
              emotionStyle: (line.emotionStyle || 'natural and expressive').trim(),
              gesture,
              cameraShot,
              cameraCut,
            };
          })
          .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

        return {
          id: sceneId,
          backgroundPrompt,
          cameraMotion,
          charactersInScene,
          lines,
        };
      });

      res.json({
        title: parsed.title?.trim() || topic.slice(0, 64),
        scenes: normalizedScenes,
        generatedAt: new Date().toISOString(),
        visualVibe,
        targetDuration,
        language,
        stageSlots: resolvedStageSlots,
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        message: mapped.message,
      });
    }
  });

  app.post('/api/background/svg', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {prompt?: string; vibe?: string};
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const vibe =
        typeof body.vibe === 'string' && body.vibe.trim()
          ? body.vibe.trim()
          : 'Neon Cyberpunk';

      if (!prompt) {
        res.status(400).json({
          code: 'EMPTY_PROMPT',
          message: 'Deskripsi prompt background tidak boleh kosong.',
        });
        return;
      }

      const customKeyHeader = req.headers['x-custom-gemini-key'];
      const customKey =
        typeof customKeyHeader === 'string' ? customKeyHeader.trim() : '';
      const client = customKey ? createCustomAudioAi(customKey) : defaultAudioAi;
      if (!client) {
        res.status(400).json({
          code: 'MISSING_API_KEY',
          message:
            'API key Gemini belum diatur di server maupun API Settings. Silakan buka tombol API Settings di header.',
        });
        return;
      }

      const cosmosBonus =
        vibe.toLowerCase().includes('kurzgesagt') || vibe.toLowerCase().includes('cosmos')
          ? `\nSPECIAL KURZGESAGT FLAT COSMOS STYLE:
- Soft deep space/indigo-to-teal-to-violet gradient sky with subtle radial glow halos.
- Crisp geometric flat-vector planets with slanted orbital rings, tiny stylized moons, and rounded minimalist hills/clouds in foreground.
- Soft glowing star dots, subtle atom/orbit rings, vibrant coral/cyan/amber/violet accents.
- ZERO harsh black outlines! Clean smooth curves and rich flat-illustration layering.`
          : '';

      const interaction = await runWithTransientRetry(() =>
        client.interactions.create({
          model: 'gemini-3.8-flash',
          system_instruction: `You are an expert vector illustrator and cinematic background artist for 9:16 vertical short videos.
Output ONLY raw valid SVG code starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920"> and ending with </svg>.
Do NOT wrap in markdown explanations or add prose.
Strict art direction:
- Include rich <defs> with multi-stop <linearGradient> and <radialGradient> (and optional soft blur <filter> glows).
- Build 3 clear depth layers: sky/backdrop, detailed midground environment/architecture/objects matching the prompt, and subtle foreground framing silhouettes along edges.
- Match the lighting and color palette of the requested Visual Vibe.
- Keep the middle-center area balanced and readable so characters and subtitles placed on top remain clear.
- Never include <script>, <foreignObject>, <text>, watermarks, or external image URLs.${cosmosBonus}`,
          input: `Visual Vibe: ${vibe}\nScene Background Prompt: ${prompt}\n\nGenerate the complete vertical 1080x1920 artistic SVG artwork now.`,
          generation_config: {thinking_level: 'low'},
          store: false,
        }),
      );

      const rawOutput = interaction.output_text || '';
      const cleanSvg = sanitizeSvgOnServer(rawOutput, '0 0 1080 1920', false);
      if (!cleanSvg) {
        res.status(502).json({
          code: 'INVALID_SVG',
          message:
            'Gemini tidak menghasilkan kode SVG yang valid untuk adegan ini. Silakan klik Regenerate.',
        });
        return;
      }

      res.json({
        svg: cleanSvg,
        dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`,
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        message: mapped.message,
      });
    }
  });

  app.post('/api/character/puppet', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        personality?: string;
        avatarDataUrl?: string | null;
      };

      const name = typeof body.name === 'string' ? body.name.trim() : 'Karakter';
      const personality =
        typeof body.personality === 'string' ? body.personality.trim() : '';

      const customKeyHeader = req.headers['x-custom-gemini-key'];
      const customKey =
        typeof customKeyHeader === 'string' ? customKeyHeader.trim() : '';
      const client = customKey ? createCustomAudioAi(customKey) : defaultAudioAi;
      if (!client) {
        res.status(400).json({
          code: 'MISSING_API_KEY',
          message:
            'API key Gemini belum diatur di server maupun API Settings. Silakan buka tombol API Settings di header.',
        });
        return;
      }

      const inputBlocks: Array<
        | {type: 'text'; text: string}
        | {type: 'image'; mime_type: string; data: string}
      > = [];

      const parsedImg = parseDataUrlImage(body.avatarDataUrl);
      if (parsedImg) {
        inputBlocks.push({
          type: 'text',
          text: `Reference image for character "${name}":`,
        });
        inputBlocks.push({
          type: 'image',
          mime_type: parsedImg.mimeType,
          data: parsedImg.data,
        });
      }

      inputBlocks.push({
        type: 'text',
        text: `Analyze character "${name}" (description: "${personality || 'friendly expressive host'}") and any attached reference image to produce a clean parametric Kurzgesagt avatar appearance JSON config.

Rules:
- archetype: "human" (default for people), "bird" (if bird/owl/duck/chick/mascot), "cat" (if cat/feline/neko), or "robot" (if robot/android/AI).
- Pick harmonious 6-digit hex colors matching the reference image & personality (skinColor = main skin/feather/fur/chassis color, hairColor = hair/hijab/crest color, shirtColor = top/belly color, pantsColor = bottom color, accentColor = shoes/tie/beak/headphones color).
- Choose closest hairStyle, outfitStyle, accessory, and facialHair. Use "hijab" if wearing headscarf/jilbab.
- Return strictly valid JSON matching the schema. Do NOT output SVG.`,
      });

      const interaction = await runWithTransientRetry(() =>
        client.interactions.create({
          model: 'gemini-3.8-flash',
          system_instruction:
            'You are a character art director inspired by Kurzgesagt - In a Nutshell. Extract accurate, charming, flat-color palette & outfit traits into a compact JSON appearance config.',
          input: inputBlocks,
          generation_config: {thinking_level: 'low'},
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: KURZGESAGT_CONFIG_SCHEMA,
          },
          store: false,
        }),
      );

      const rawJson = interaction.output_text?.trim() || '';
      if (!rawJson) {
        res.status(502).json({
          code: 'EMPTY_PUPPET_OUTPUT',
          message: 'Gemini tidak mengembalikan konfigurasi avatar. Silakan coba lagi.',
        });
        return;
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const validArchetypes = ['human', 'bird', 'cat', 'robot'];
      const validHairs = ['none', 'short', 'spiky', 'bob', 'long', 'curly', 'hijab'];
      const validOutfits = ['casual', 'hoodie', 'suit', 'dress', 'jacket'];
      const validAccessories = [
        'none',
        'round_glasses',
        'square_glasses',
        'sunglasses',
        'cap',
        'headphones',
        'hat',
      ];
      const validFacialHairs = ['none', 'mustache', 'beard'];
      const pickHex = (v: unknown, fb: string) =>
        typeof v === 'string' && /^#[0-9a-f]{3,6}$/i.test(v.trim()) ? v.trim() : fb;
      const pickEnum = (v: unknown, list: string[], fb: string) => {
        const s = String(v || '').toLowerCase().trim();
        return list.includes(s) ? s : fb;
      };

      const config = {
        archetype: pickEnum(parsed.archetype, validArchetypes, 'human'),
        skinColor: pickHex(parsed.skinColor, '#f6c3a4'),
        hairColor: pickHex(parsed.hairColor, '#2d2638'),
        shirtColor: pickHex(parsed.shirtColor, '#4f46e5'),
        pantsColor: pickHex(parsed.pantsColor, '#1e293b'),
        accentColor: pickHex(parsed.accentColor, '#22d3ee'),
        hairStyle: pickEnum(parsed.hairStyle, validHairs, 'short'),
        outfitStyle: pickEnum(parsed.outfitStyle, validOutfits, 'hoodie'),
        accessory: pickEnum(parsed.accessory, validAccessories, 'none'),
        facialHair: pickEnum(parsed.facialHair, validFacialHairs, 'none'),
        generatedAt: new Date().toISOString(),
      };

      res.json({config, rig: config});
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        message: mapped.message,
      });
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ShortCast AI Studio server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
