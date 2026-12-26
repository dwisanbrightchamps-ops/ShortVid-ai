import type {
  AiProviderSettings,
  Character,
  ExportSettings,
  OllamaNumCtx,
  ProjectStoryboard,
  StoryConfig,
} from '../types/studio';
import {createSampleCharacters} from '../data/voices';
import {DEFAULT_STORY_CONFIG} from '../data/storyPresets';
import {normalizeKurzgesagtConfig} from './kurzgesagtRenderer';

const CHARACTERS_STORAGE_KEY = 'shortcast_characters_v1';
const CUSTOM_API_KEY_STORAGE_KEY = 'shortcast_custom_gemini_key';
const STORY_CONFIG_STORAGE_KEY = 'shortcast_story_config_v1';
const STORYBOARD_STORAGE_KEY = 'shortcast_storyboard_v1';
const EXPORT_SETTINGS_STORAGE_KEY = 'shortcast_export_settings_v1';
const AI_PROVIDER_SETTINGS_KEY = 'shortcast_ai_provider_settings_v1';

export const DEFAULT_AI_PROVIDER_SETTINGS: AiProviderSettings = {
  provider: 'gemini',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'qwen3.5:4b',
  ollamaThinkDisabled: true,
  ollamaNumCtx: 8192,
  autoUnloadOllamaOnExport: true,
};

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  voiceVolume: 1.0,
  bgmVolume: 0.18,
  autoDucking: true,
  enableParticles: true,
  hideSubtitlesOnExport: false,
  exportResolution: '720p',
  subtitlePosition: 'bottom',
  subtitleHighlight: 'gold',
  monitorAudioDuringExport: false,
  previewQuality: 'balanced',
};

export function loadCharacters(): Character[] {
  try {
    const raw = window.localStorage.getItem(CHARACTERS_STORAGE_KEY);
    if (!raw) {
      return createSampleCharacters();
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return createSampleCharacters();
    }
    return (parsed as Character[]).map((c) => ({
      ...c,
      puppetRig:
        c.puppetRig && typeof c.puppetRig === 'object'
          ? normalizeKurzgesagtConfig(c.puppetRig)
          : c.puppetRig ?? null,
    }));
  } catch {
    return createSampleCharacters();
  }
}

export function saveCharacters(characters: Character[]): void {
  try {
    window.localStorage.setItem(CHARACTERS_STORAGE_KEY, JSON.stringify(characters));
  } catch {
    // Storage quota may be exceeded when many large base64 images are uploaded
  }
}

export function loadCustomApiKey(): string {
  try {
    return window.localStorage.getItem(CUSTOM_API_KEY_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveCustomApiKey(apiKey: string): void {
  try {
    const trimmed = apiKey.trim();
    if (trimmed) {
      window.localStorage.setItem(CUSTOM_API_KEY_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(CUSTOM_API_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadStoryConfig(): StoryConfig {
  try {
    const raw = window.localStorage.getItem(STORY_CONFIG_STORAGE_KEY);
    if (!raw) return {...DEFAULT_STORY_CONFIG};
    const parsed = JSON.parse(raw) as Partial<StoryConfig>;
    return {
      ...DEFAULT_STORY_CONFIG,
      ...parsed,
    };
  } catch {
    return {...DEFAULT_STORY_CONFIG};
  }
}

export function saveStoryConfig(config: StoryConfig): void {
  try {
    window.localStorage.setItem(STORY_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function loadStoryboard(): ProjectStoryboard | null {
  try {
    const raw = window.localStorage.getItem(STORYBOARD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectStoryboard;
    if (!parsed || !Array.isArray(parsed.scenes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoryboard(storyboard: ProjectStoryboard | null): void {
  try {
    if (!storyboard) {
      window.localStorage.removeItem(STORYBOARD_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORYBOARD_STORAGE_KEY, JSON.stringify(storyboard));
  } catch {
    if (!storyboard) return;
    try {
      const compact: ProjectStoryboard = {
        ...storyboard,
        scenes: storyboard.scenes.map((scene) => ({
          ...scene,
          backgroundUrl:
            scene.backgroundUrl && scene.backgroundUrl.length < 180000
              ? scene.backgroundUrl
              : null,
          sitcomSvgText:
            scene.sitcomSvgText && scene.sitcomSvgText.length < 350000
              ? scene.sitcomSvgText
              : null,
        })),
      };
      window.localStorage.setItem(STORYBOARD_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }
}

export function loadExportSettings(): ExportSettings {
  try {
    const raw = window.localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY);
    if (!raw) return {...DEFAULT_EXPORT_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<ExportSettings>;
    return {
      ...DEFAULT_EXPORT_SETTINGS,
      ...parsed,
    };
  } catch {
    return {...DEFAULT_EXPORT_SETTINGS};
  }
}

export function saveExportSettings(settings: ExportSettings): void {
  try {
    window.localStorage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadAiProviderSettings(): AiProviderSettings {
  try {
    const raw = window.localStorage.getItem(AI_PROVIDER_SETTINGS_KEY);
    if (!raw) return {...DEFAULT_AI_PROVIDER_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<AiProviderSettings>;
    const validCtx: OllamaNumCtx =
      parsed.ollamaNumCtx === 4096 ||
      parsed.ollamaNumCtx === 8192 ||
      parsed.ollamaNumCtx === 16384
        ? parsed.ollamaNumCtx
        : 8192;
    return {
      provider: parsed.provider === 'ollama' ? 'ollama' : 'gemini',
      ollamaBaseUrl:
        typeof parsed.ollamaBaseUrl === 'string' && parsed.ollamaBaseUrl.trim()
          ? parsed.ollamaBaseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_AI_PROVIDER_SETTINGS.ollamaBaseUrl,
      ollamaModel:
        typeof parsed.ollamaModel === 'string' && parsed.ollamaModel.trim()
          ? parsed.ollamaModel.trim()
          : DEFAULT_AI_PROVIDER_SETTINGS.ollamaModel,
      ollamaThinkDisabled:
        typeof parsed.ollamaThinkDisabled === 'boolean'
          ? parsed.ollamaThinkDisabled
          : DEFAULT_AI_PROVIDER_SETTINGS.ollamaThinkDisabled,
      ollamaNumCtx: validCtx,
      autoUnloadOllamaOnExport:
        typeof parsed.autoUnloadOllamaOnExport === 'boolean'
          ? parsed.autoUnloadOllamaOnExport
          : DEFAULT_AI_PROVIDER_SETTINGS.autoUnloadOllamaOnExport,
    };
  } catch {
    return {...DEFAULT_AI_PROVIDER_SETTINGS};
  }
}

export function saveAiProviderSettings(settings: AiProviderSettings): void {
  try {
    window.localStorage.setItem(AI_PROVIDER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

