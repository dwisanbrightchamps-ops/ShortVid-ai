import type {Character, DialogueLine, ProjectStoryboard, Scene} from '../types/studio';

export const DIALOGUE_GAP_SEC = 0.25;

export interface CachedAudioEntry {
  cacheKey: string;
  buffer: AudioBuffer;
  duration: number;
  mimeType: string;
  sourceModel?: string;
  sourceType?: 'tts' | 'batch' | 'upload' | 'mic';
  createdAt: number;
}

export interface ComputedLine {
  line: DialogueLine;
  sceneId: string;
  sceneIndex: number;
  lineIndexInScene: number;
  globalIndex: number;
  speaker: Character | null;
  cacheKey: string;
  startTime: number;
  endTime: number;
  duration: number;
  hasAudio: boolean;
  audioBuffer?: AudioBuffer;
}

export interface ComputedScene {
  scene: Scene;
  index: number;
  startTime: number;
  endTime: number;
  duration: number;
  lines: ComputedLine[];
}

export interface ComputedTimeline {
  scenes: ComputedScene[];
  lines: ComputedLine[];
  totalDuration: number;
  cachedCount: number;
  totalLines: number;
  hasAllAudio: boolean;
}

export interface TimelineFrameState {
  activeScene: ComputedScene | null;
  sceneProgress: number; // 0..1
  activeLine: ComputedLine | null;
  lineProgress: number; // 0..1
  activeSpeakerId: string | null;
}

function fastStringHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${input.length}`;
}

export function getLineCacheKey(line: DialogueLine, speaker: Character | null): string {
  const raw = [
    line.speakerId || '',
    speaker?.voiceName || 'Kore',
    (line.text || '').trim(),
    (line.emotionStyle || '').trim(),
    (speaker?.speakingStyle || '').trim(),
  ].join('||');
  return `tts_${fastStringHash(raw)}`;
}

export function estimateLineDuration(text: string): number {
  const cleaned = text.replace(/<[^>]+>/g, ' ').trim();
  if (!cleaned) return 2.0;
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  // Average expressive Indonesian/English short-video cadence (~2.55 words/sec)
  return Math.max(1.8, Math.min(8.5, Number((wordCount / 2.55 + 0.55).toFixed(2))));
}

export function buildComputedTimeline(
  storyboard: ProjectStoryboard | null,
  characters: Character[],
  audioCache: Map<string, CachedAudioEntry>,
): ComputedTimeline {
  if (!storyboard || storyboard.scenes.length === 0) {
    return {
      scenes: [],
      lines: [],
      totalDuration: 0,
      cachedCount: 0,
      totalLines: 0,
      hasAllAudio: false,
    };
  }

  const charMap = new Map(characters.map((c) => [c.id, c]));
  const computedScenes: ComputedScene[] = [];
  const allLines: ComputedLine[] = [];

  let cursor = 0;
  let globalIndex = 0;
  let cachedCount = 0;

  // Determine index of very last dialogue line so we don't add unnecessary trailing silence
  const totalLines = storyboard.scenes.reduce((sum, s) => sum + s.lines.length, 0);

  storyboard.scenes.forEach((scene, sceneIndex) => {
    const sceneStart = cursor;
    const sceneLines: ComputedLine[] = [];

    if (scene.lines.length === 0) {
      // Keep empty scenes visible for 2 seconds in preview
      const emptyDur = 2.0;
      computedScenes.push({
        scene,
        index: sceneIndex,
        startTime: sceneStart,
        endTime: sceneStart + emptyDur,
        duration: emptyDur,
        lines: [],
      });
      cursor += emptyDur;
      return;
    }

    scene.lines.forEach((line, lineIndexInScene) => {
      const speaker = charMap.get(line.speakerId) || characters[0] || null;
      const cacheKey = getLineCacheKey(line, speaker);
      const cached = audioCache.get(cacheKey);
      const duration = cached ? cached.duration : estimateLineDuration(line.displayText || line.text);

      if (cached) {
        cachedCount += 1;
      }

      const startTime = cursor;
      const endTime = startTime + duration;

      const entry: ComputedLine = {
        line,
        sceneId: scene.id,
        sceneIndex,
        lineIndexInScene,
        globalIndex,
        speaker,
        cacheKey,
        startTime,
        endTime,
        duration,
        hasAudio: Boolean(cached),
        audioBuffer: cached?.buffer,
      };

      sceneLines.push(entry);
      allLines.push(entry);

      cursor = endTime;
      globalIndex += 1;

      if (globalIndex < totalLines) {
        cursor += DIALOGUE_GAP_SEC;
      }
    });

    const sceneEnd = sceneLines[sceneLines.length - 1]?.endTime ?? sceneStart;
    // Include trailing gap into scene visual duration for seamless scene transitions
    const effectiveEnd =
      sceneIndex < storyboard.scenes.length - 1 ? cursor : sceneEnd;

    computedScenes.push({
      scene,
      index: sceneIndex,
      startTime: sceneStart,
      endTime: Math.max(sceneStart + 0.1, effectiveEnd),
      duration: Math.max(0.1, effectiveEnd - sceneStart),
      lines: sceneLines,
    });
  });

  return {
    scenes: computedScenes,
    lines: allLines,
    totalDuration: cursor,
    cachedCount,
    totalLines,
    hasAllAudio: totalLines > 0 && cachedCount === totalLines,
  };
}

export function getTimelineStateAtTime(
  timeline: ComputedTimeline,
  currentTimeSeconds: number,
): TimelineFrameState {
  if (timeline.scenes.length === 0) {
    return {
      activeScene: null,
      sceneProgress: 0,
      activeLine: null,
      lineProgress: 0,
      activeSpeakerId: null,
    };
  }

  const clamped = Math.max(0, Math.min(currentTimeSeconds, timeline.totalDuration));

  let activeScene = timeline.scenes[timeline.scenes.length - 1];
  for (const scene of timeline.scenes) {
    if (clamped >= scene.startTime && clamped <= scene.endTime) {
      activeScene = scene;
      break;
    }
    if (clamped < scene.startTime) {
      activeScene = scene;
      break;
    }
  }

  const sceneProgress =
    activeScene.duration > 0
      ? Math.max(0, Math.min(1, (clamped - activeScene.startTime) / activeScene.duration))
      : 0;

  let activeLine: ComputedLine | null = null;
  let lineProgress = 0;

  for (const item of activeScene.lines) {
    if (clamped >= item.startTime && clamped <= item.endTime) {
      activeLine = item;
      lineProgress =
        item.duration > 0
          ? Math.max(0, Math.min(1, (clamped - item.startTime) / item.duration))
          : 0;
      break;
    }
  }

  return {
    activeScene,
    sceneProgress,
    activeLine,
    lineProgress,
    activeSpeakerId: activeLine?.speaker?.id ?? activeLine?.line.speakerId ?? null,
  };
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
