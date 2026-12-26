export type StudioStep = 1 | 2 | 3 | 4;

export type DisplayShape = 'cutout' | 'circle' | 'comic';

export type AnimationMode = 'image-rig' | 'kurzgesagt-puppet' | 'wayang-svg';

export type WayangLayerId =
  | 'shadow'
  | 'leg-left'
  | 'leg-right'
  | 'upper-arm-left'
  | 'forearm-left'
  | 'torso'
  | 'upper-arm-right'
  | 'forearm-right'
  | 'head-base'
  | 'eyes-open'
  | 'eyes-blink'
  | 'mouth-closed'
  | 'mouth-small'
  | 'mouth-wide'
  | 'fx-shock'
  | 'eyes-happy'
  | 'eyes-angry'
  | 'eyes-sad'
  | 'eyes-shocked'
  | 'mouth-sad'
  | 'mouth-angry'
  | 'mouth-smug';

export interface WayangRigMeta {
  layerCount: number;
  hasBlink: boolean;
  hasLipSync: boolean;
  hasFxShock: boolean;
  detectedLayers: WayangLayerId[];
}

export interface PivotPoint {
  x: number;
  y: number;
}

export type KurzgesagtArchetype = 'human' | 'bird' | 'cat' | 'robot';

export type KurzgesagtHairStyle =
  | 'none'
  | 'short'
  | 'spiky'
  | 'bob'
  | 'long'
  | 'curly'
  | 'hijab';

export type KurzgesagtOutfitStyle =
  | 'casual'
  | 'hoodie'
  | 'suit'
  | 'dress'
  | 'jacket';

export type KurzgesagtAccessory =
  | 'none'
  | 'round_glasses'
  | 'square_glasses'
  | 'sunglasses'
  | 'cap'
  | 'headphones'
  | 'hat';

export type KurzgesagtFacialHair = 'none' | 'mustache' | 'beard';

export interface KurzgesagtConfig {
  archetype: KurzgesagtArchetype;
  skinColor: string;
  hairColor: string;
  shirtColor: string;
  pantsColor: string;
  accentColor: string;
  hairStyle: KurzgesagtHairStyle;
  outfitStyle: KurzgesagtOutfitStyle;
  accessory: KurzgesagtAccessory;
  facialHair: KurzgesagtFacialHair;
  generatedAt?: string;
}

/** Alias retained for compatibility across saved project backups & imports. */
export type KurzgesagtRigData = KurzgesagtConfig;

export type CharacterGesture =
  | 'idle'
  | 'explain'
  | 'wave'
  | 'point'
  | 'cheer'
  | 'shrug'
  | 'panic'
  | 'think'
  | 'facepalm'
  | 'crossed_arms'
  | 'hands_on_hips'
  | 'whisper'
  | 'laugh_hold'
  | 'slam';

export type CharacterEmotion =
  | 'happy'
  | 'laugh'
  | 'angry'
  | 'shocked'
  | 'confused'
  | 'nervous'
  | 'idea'
  | 'flirt'
  | 'sad'
  | 'smug';

export type GeminiVoiceName =
  | 'Kore'
  | 'Aoede'
  | 'Leda'
  | 'Zephyr'
  | 'Puck'
  | 'Charon'
  | 'Fenrir'
  | 'Orus'
  | 'Sulafat';

export interface VoicePreset {
  name: GeminiVoiceName;
  label: string;
  gender: 'Wanita' | 'Pria' | 'Netral';
  tone: string;
  bestFor: string;
}

export interface Character {
  id: string;
  name: string;
  personality: string;
  voiceName: GeminiVoiceName;
  speakingStyle: string;
  displayShape: DisplayShape;
  avatarDataUrl: string | null;
  avatarFileName?: string;
  customTestLine?: string;
  animationMode?: AnimationMode;
  puppetRig?: KurzgesagtRigData | null;
  wayangSvgText?: string | null;
  wayangRigMeta?: WayangRigMeta | null;
}

export type TargetDuration = 30 | 45 | 60;

export type DialogueLanguage =
  | 'Bahasa Indonesia (Santai/Gaul)'
  | 'Bahasa Indonesia (Formal/Narasi)'
  | 'English'
  | 'Campuran (Jaksel/Bilingual)';

export type VisualVibe =
  | 'Neon Cyberpunk'
  | 'Cozy Pastel'
  | 'Anime Komik'
  | 'Horror Misteri'
  | 'Minimalist Podcast'
  | 'Kurzgesagt Flat Cosmos';

export type BackgroundMode = 'auto' | 'single' | 'upload';

export type CameraMotion =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'static';

export type CameraShot =
  | 'wide'
  | 'focus-speaker'
  | 'two-shot-left'
  | 'two-shot-right'
  | 'extreme-closeup'
  | 'over-shoulder'
  | 'dramatic-bars'
  | 'dutch-tilt'
  | 'shake'
  | 'snap-close';

export type CameraCut = 'cut' | 'whip' | 'glide';

export type SitcomMood = 'pagi' | 'sore' | 'malam' | 'hujan';

export type SitcomPresetId =
  | 'kafe-warkop'
  | 'ruang-tamu'
  | 'studio-podcast'
  | 'teras-rooftop'
  | 'pedagang-kaki-lima';

export type CharacterPosition = 'left' | 'center' | 'right';

export interface SceneCharacterPlacement {
  characterId: string;
  position: CharacterPosition;
  x?: number; // 180..1620 in master 1800x1920 stage
  y?: number; // 1250..1620 in master 1800x1920 stage
  scale?: number; // 0.75..1.5 (default 1.2)
  flipX?: boolean; // default false (left/center), true (right)
}

export interface CharacterKeyframePose {
  x: number;
  y: number;
  scale?: number;
  flipX?: boolean;
}

export interface VirtualCameraTarget {
  camX: number;
  camY: number;
  zoom: number; // 1.0..2.2
  tiltDeg: number; // -8..8
  shotType?: CameraShot;
  transition?: CameraCut;
  isCustomCamera?: boolean;
}

export interface DialogueLine {
  id: string;
  speakerId: string;
  text: string;
  displayText: string;
  emotionStyle: string;
  gesture?: CharacterGesture;
  cameraShot?: CameraShot;
  cameraCut?: CameraCut;
  virtualCamera?: VirtualCameraTarget;
  characterKeyframes?: Record<string, CharacterKeyframePose>;
  flippedCharacterIds?: string[];
  audioDurationSec?: number;
}

export interface Scene {
  id: string;
  backgroundPrompt: string;
  cameraMotion: CameraMotion;
  charactersInScene: SceneCharacterPlacement[];
  lines: DialogueLine[];
  backgroundUrl?: string | null;
  backgroundSource?: 'ai-svg' | 'upload' | 'sitcom-preset';
  sitcomSvgText?: string | null;
  sitcomMood?: SitcomMood;
  sitcomShowProps?: boolean;
  sitcomPresetId?: SitcomPresetId | null;
}

export interface StoryConfig {
  topic: string;
  targetDuration: TargetDuration;
  language: DialogueLanguage;
  visualVibe: VisualVibe;
  backgroundMode: BackgroundMode;
  singleBackgroundPrompt: string;
  uploadedBackgroundDataUrl: string | null;
  uploadedBackgroundFileName?: string;
  stageSlots?: Record<string, CharacterPosition>;
}

export interface ProjectStoryboard {
  title: string;
  scenes: Scene[];
  generatedAt: string;
  visualVibe: VisualVibe;
  targetDuration: TargetDuration;
  language: DialogueLanguage;
  stageSlots?: Record<string, CharacterPosition>;
}

export type SubtitlePosition = 'bottom' | 'center' | 'top';

export type SubtitleHighlightColor = 'gold' | 'cyan' | 'lime' | 'white';

export type ExportResolution = '720p' | '1080p';

export type PreviewQuality = 'low' | 'balanced' | 'high';

export interface ExportSettings {
  voiceVolume: number; // 0..1.5 (default 1.0 = 100%)
  bgmVolume: number; // 0..1.0 (default 0.18 = 18%)
  autoDucking: boolean;
  enableParticles: boolean;
  hideSubtitlesOnExport: boolean;
  exportResolution: ExportResolution;
  subtitlePosition: SubtitlePosition;
  subtitleHighlight: SubtitleHighlightColor;
  monitorAudioDuringExport: boolean;
  previewQuality?: PreviewQuality;
}

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface TtsResponse {
  audioBase64: string;
  mimeType: string;
  voiceName: string;
  model: string;
  fallbackUsed?: boolean;
  requestedModel?: string;
}

export interface BatchTtsResponse {
  audioBase64: string;
  mimeType: string;
  model: string;
  mode: 'single-speaker' | 'multi-speaker';
  fallbackUsed?: boolean;
  requestedModel?: string;
}

export type AiProviderMode = 'gemini' | 'ollama';

export type OllamaNumCtx = 4096 | 8192 | 16384;

export interface AiProviderSettings {
  provider: AiProviderMode;
  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaThinkDisabled: boolean;
  ollamaNumCtx: OllamaNumCtx;
  autoUnloadOllamaOnExport: boolean;
}

export interface DetectedRigBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CharacterRigBoxes {
  headBox: DetectedRigBox;
  torsoBox: DetectedRigBox;
  leftArmBox: DetectedRigBox;
  rightArmBox: DetectedRigBox;
  legsBox: DetectedRigBox;
  neckPivot: PivotPoint;
  leftEyePos: PivotPoint;
  rightEyePos: PivotPoint;
  mouthPos: PivotPoint;
}

