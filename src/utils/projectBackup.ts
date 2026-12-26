import type {
  Character,
  ExportSettings,
  ProjectStoryboard,
  StoryConfig,
} from '../types/studio';
import {DEFAULT_EXPORT_SETTINGS} from './storage';
import {DEFAULT_STORY_CONFIG} from '../data/storyPresets';
import {sanitizeSvgMarkup, svgToDataUrl} from './svgHelper';
import {sanitizePuppetRigData} from './puppetClient';

export interface ProjectBackupData {
  app: 'shortcast-ai-studio';
  version: 1;
  exportedAt: string;
  characters: Character[];
  storyConfig: StoryConfig;
  storyboard: ProjectStoryboard | null;
  exportSettings: ExportSettings;
}

function slugifyFileName(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'project';
}

export function downloadProjectJson(payload: {
  characters: Character[];
  storyConfig: StoryConfig;
  storyboard: ProjectStoryboard | null;
  exportSettings: ExportSettings;
}): string {
  const backup: ProjectBackupData = {
    app: 'shortcast-ai-studio',
    version: 1,
    exportedAt: new Date().toISOString(),
    characters: payload.characters,
    storyConfig: payload.storyConfig,
    storyboard: payload.storyboard,
    exportSettings: payload.exportSettings,
  };

  const titleSource = payload.storyboard?.title || payload.storyConfig.topic || 'shortcast';
  const fileName = `shortcast-${slugifyFileName(titleSource)}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return fileName;
}

function sanitizeImageDataUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('data:image/svg+xml')) {
    const commaIdx = url.indexOf(',');
    if (commaIdx === -1) return null;
    try {
      const raw = decodeURIComponent(url.slice(commaIdx + 1));
      const clean = sanitizeSvgMarkup(raw);
      return clean ? svgToDataUrl(clean) : null;
    } catch {
      return null;
    }
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(url)) {
    return url;
  }
  return null;
}

export function parseImportedProjectJson(rawText: string): {
  characters: Character[];
  storyConfig: StoryConfig;
  storyboard: ProjectStoryboard | null;
  exportSettings: ExportSettings;
} {
  let parsed: Partial<ProjectBackupData> | null = null;
  try {
    parsed = JSON.parse(rawText) as Partial<ProjectBackupData>;
  } catch {
    throw new Error('File JSON tidak valid atau rusak.');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.characters)) {
    throw new Error(
      'Struktur file proyek tidak dikenali. Pastikan file berasal dari Export JSON ShortCast AI Studio.',
    );
  }

  const sanitizedChars: Character[] = parsed.characters
    .filter((c): c is Character => Boolean(c && typeof c.id === 'string'))
    .map((c) => ({
      ...c,
      name: typeof c.name === 'string' ? c.name : 'Karakter',
      personality: typeof c.personality === 'string' ? c.personality : '',
      speakingStyle: typeof c.speakingStyle === 'string' ? c.speakingStyle : 'santai',
      avatarDataUrl: sanitizeImageDataUrl(c.avatarDataUrl),
      animationMode:
        c.animationMode === 'kurzgesagt-puppet'
          ? 'kurzgesagt-puppet'
          : c.animationMode === 'wayang-svg'
            ? 'wayang-svg'
            : 'image-rig',
      puppetRig:
        c.puppetRig && typeof c.puppetRig === 'object'
          ? sanitizePuppetRigData(c.puppetRig)
          : null,
      wayangSvgText:
        typeof c.wayangSvgText === 'string' && c.wayangSvgText.trim()
          ? c.wayangSvgText
          : null,
      wayangRigMeta:
        c.wayangRigMeta && typeof c.wayangRigMeta === 'object'
          ? c.wayangRigMeta
          : null,
    }));

  const storyConfig: StoryConfig = {
    ...DEFAULT_STORY_CONFIG,
    ...(parsed.storyConfig && typeof parsed.storyConfig === 'object' ? parsed.storyConfig : {}),
    uploadedBackgroundDataUrl: sanitizeImageDataUrl(
      parsed.storyConfig?.uploadedBackgroundDataUrl,
    ),
    stageSlots:
      parsed.storyConfig?.stageSlots && typeof parsed.storyConfig.stageSlots === 'object'
        ? parsed.storyConfig.stageSlots
        : undefined,
  };

  let storyboard: ProjectStoryboard | null = null;
  if (
    parsed.storyboard &&
    typeof parsed.storyboard === 'object' &&
    Array.isArray(parsed.storyboard.scenes)
  ) {
    storyboard = {
      ...parsed.storyboard,
      title:
        typeof parsed.storyboard.title === 'string'
          ? parsed.storyboard.title
          : 'Proyek ShortCast',
      stageSlots:
        parsed.storyboard.stageSlots && typeof parsed.storyboard.stageSlots === 'object'
          ? parsed.storyboard.stageSlots
          : undefined,
      scenes: parsed.storyboard.scenes.map((scene) => ({
        ...scene,
        backgroundUrl: sanitizeImageDataUrl(scene.backgroundUrl),
        sitcomSvgText:
          typeof scene.sitcomSvgText === 'string' && scene.sitcomSvgText.trim()
            ? scene.sitcomSvgText
            : null,
        sitcomMood:
          scene.sitcomMood === 'sore' ||
          scene.sitcomMood === 'malam' ||
          scene.sitcomMood === 'hujan'
            ? scene.sitcomMood
            : 'pagi',
        sitcomShowProps:
          typeof scene.sitcomShowProps === 'boolean' ? scene.sitcomShowProps : true,
        lines: Array.isArray(scene.lines) ? scene.lines : [],
        charactersInScene: Array.isArray(scene.charactersInScene)
          ? scene.charactersInScene
          : [],
      })),
    };
  }

  const exportSettings: ExportSettings = {
    ...DEFAULT_EXPORT_SETTINGS,
    ...(parsed.exportSettings && typeof parsed.exportSettings === 'object'
      ? parsed.exportSettings
      : {}),
  };

  return {
    characters: sanitizedChars,
    storyConfig,
    storyboard,
    exportSettings,
  };
}
