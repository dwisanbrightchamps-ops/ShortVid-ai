import type {
  BackgroundMode,
  CameraCut,
  CameraMotion,
  CameraShot,
  CharacterEmotion,
  CharacterGesture,
  CharacterPosition,
  DialogueLanguage,
  SitcomMood,
  StoryConfig,
  TargetDuration,
  VisualVibe,
} from '../types/studio';

export const TARGET_DURATION_OPTIONS: TargetDuration[] = [30, 45, 60];

export const DIALOGUE_LANGUAGE_OPTIONS: DialogueLanguage[] = [
  'Bahasa Indonesia (Santai/Gaul)',
  'Bahasa Indonesia (Formal/Narasi)',
  'English',
  'Campuran (Jaksel/Bilingual)',
];

export const VISUAL_VIBE_OPTIONS: Array<{
  value: VisualVibe;
  description: string;
  swatch: string;
}> = [
  {
    value: 'Kurzgesagt Flat Cosmos',
    description: 'Planet geometris, glow lembut, bintang & atom',
    swatch: 'from-indigo-600 via-cyan-400 to-amber-300',
  },
  {
    value: 'Neon Cyberpunk',
    description: 'Malam futuristik, lampu neon ungu-cyan',
    swatch: 'from-fuchsia-500 via-violet-600 to-cyan-400',
  },
  {
    value: 'Cozy Pastel',
    description: 'Hangat, lembut, palet senja & krem',
    swatch: 'from-rose-300 via-amber-200 to-sky-300',
  },
  {
    value: 'Anime Komik',
    description: 'Kontras tegas, warna hidup & dinamis',
    swatch: 'from-sky-500 via-indigo-500 to-amber-400',
  },
  {
    value: 'Horror Misteri',
    description: 'Kabut gelap, siluet dramatis, dingin',
    swatch: 'from-slate-800 via-emerald-950 to-zinc-950',
  },
  {
    value: 'Minimalist Podcast',
    description: 'Studio modern bersih, cahaya hangat lembut',
    swatch: 'from-zinc-700 via-amber-700 to-zinc-900',
  },
];

export const GESTURE_OPTIONS: Array<{
  value: CharacterGesture;
  label: string;
}> = [
  {value: 'idle', label: 'Idle (Santai)'},
  {value: 'explain', label: 'Explain (Menjelaskan)'},
  {value: 'wave', label: 'Wave (Melambai)'},
  {value: 'point', label: 'Point (Menunjuk)'},
  {value: 'cheer', label: 'Cheer (Sorak)'},
  {value: 'shrug', label: 'Shrug (Bingung)'},
  {value: 'panic', label: 'Panic (Panik)'},
  {value: 'think', label: 'Think (Berpikir)'},
  {value: 'facepalm', label: 'Facepalm (Pasrah)'},
  {value: 'crossed_arms', label: 'Crossed Arms (Silang Dada)'},
  {value: 'hands_on_hips', label: 'Hands on Hips (Berkacak Pinggang)'},
  {value: 'whisper', label: 'Whisper (Berbisik)'},
  {value: 'laugh_hold', label: 'Laugh Hold (Tertawa Lepas)'},
  {value: 'slam', label: 'Slam (Menggebrak)'},
];

export const EMOTION_OPTIONS: Array<{
  value: CharacterEmotion;
  label: string;
  styleText: string;
}> = [
  {value: 'happy', label: 'Happy (Ceria ✨)', styleText: 'happy and excited'},
  {value: 'laugh', label: 'Laugh (Ngakak)', styleText: 'laughing heartily'},
  {value: 'angry', label: 'Angry (Marah 💢)', styleText: 'angry and annoyed'},
  {value: 'shocked', label: 'Shocked (Kaget ?!)', styleText: 'shocked and surprised'},
  {value: 'confused', label: 'Confused (Bingung ?)', styleText: 'confused and puzzled'},
  {value: 'nervous', label: 'Nervous (Grogi 💧)', styleText: 'nervous and embarrassed'},
  {value: 'idea', label: 'Idea (Punya Ide 💡)', styleText: 'bright idea and enthusiastic'},
  {value: 'flirt', label: 'Flirt (Gombal 💗)', styleText: 'charming and flirtatious'},
  {value: 'sad', label: 'Sad (Sedih)', styleText: 'sad and disappointed'},
  {value: 'smug', label: 'Smug (Pede / Sombong)', styleText: 'smug and confident'},
];

export const BACKGROUND_MODE_OPTIONS: Array<{
  value: BackgroundMode;
  title: string;
  subtitle: string;
}> = [
  {
    value: 'auto',
    title: 'Generate Otomatis per Adegan',
    subtitle: 'AI membuat SVG unik per latar belakang berbeda (hemat kuota)',
  },
  {
    value: 'single',
    title: 'Satu Background Utama (Prompt)',
    subtitle: 'Generate 1 SVG lalu dipakai ulang di semua adegan',
  },
  {
    value: 'upload',
    title: 'Upload Background Sendiri',
    subtitle: 'Gunakan gambar PNG/JPG/WebP milik Anda sendiri',
  },
];

export const CAMERA_MOTION_OPTIONS: Array<{
  value: CameraMotion;
  label: string;
}> = [
  {value: 'zoom-in', label: 'Zoom In'},
  {value: 'zoom-out', label: 'Zoom Out'},
  {value: 'pan-left', label: 'Pan Kiri'},
  {value: 'pan-right', label: 'Pan Kanan'},
  {value: 'static', label: 'Statis'},
];

export const CAMERA_SHOT_OPTIONS: Array<{
  value: CameraShot;
  label: string;
}> = [
  {value: 'wide', label: 'Wide (Penuh)'},
  {value: 'focus-speaker', label: 'Focus Speaker'},
  {value: 'two-shot-left', label: 'Two-Shot Kiri'},
  {value: 'two-shot-right', label: 'Two-Shot Kanan'},
  {value: 'extreme-closeup', label: 'Extreme Close-Up'},
  {value: 'over-shoulder', label: 'Over Shoulder'},
  {value: 'dramatic-bars', label: 'Dramatic Bars'},
  {value: 'dutch-tilt', label: 'Dutch Tilt'},
  {value: 'shake', label: 'Shake (Guncang)'},
];

export const CAMERA_CUT_OPTIONS: Array<{
  value: CameraCut;
  label: string;
}> = [
  {value: 'cut', label: 'Hard Cut (0d)'},
  {value: 'whip', label: 'Whip Pan (0.14d)'},
  {value: 'glide', label: 'Glide (0.45d)'},
];

export const SITCOM_MOOD_OPTIONS: Array<{
  value: SitcomMood;
  label: string;
}> = [
  {value: 'pagi', label: 'Pagi'},
  {value: 'sore', label: 'Sore'},
  {value: 'malam', label: 'Malam'},
  {value: 'hujan', label: 'Hujan'},
];

export const POSITION_LABELS: Record<CharacterPosition, string> = {
  left: 'Kiri',
  center: 'Tengah',
  right: 'Kanan',
};

export const STORY_IDEA_TEMPLATES: Array<{
  label: string;
  topic: string;
  duration: TargetDuration;
  vibe: VisualVibe;
  language: DialogueLanguage;
}> = [
  {
    label: 'Sains Luar Angkasa',
    topic:
      'Apa yang terjadi kalau kita menjatuhkan HP ke dalam lubang hitam? Dijelaskan dengan gaya seru dan analogi kocak ala sains populer.',
    duration: 45,
    vibe: 'Kurzgesagt Flat Cosmos',
    language: 'Bahasa Indonesia (Santai/Gaul)',
  },
  {
    label: 'Debat Lucu Sahabat',
    topic:
      'Dua sahabat berdebat kocak soal bubur diaduk vs tidak diaduk sampai akhirnya salah satunya ketahuan makan bubur pakai sedotan.',
    duration: 30,
    vibe: 'Anime Komik',
    language: 'Bahasa Indonesia (Santai/Gaul)',
  },
  {
    label: 'Fakta Misteri 45 Detik',
    topic:
      'Fakta misterius tentang ruangan rahasia yang terdengar suara ketukan setiap jam 3 pagi dan plot twist tak terduga di detik terakhir.',
    duration: 45,
    vibe: 'Horror Misteri',
    language: 'Bahasa Indonesia (Formal/Narasi)',
  },
  {
    label: 'Drama Kafe Malam',
    topic:
      'Pertemuan tidak sengaja di kafe rooftop malam hari saat hujan deras yang membongkar rahasia pesan singkat yang belum pernah terkirim.',
    duration: 60,
    vibe: 'Neon Cyberpunk',
    language: 'Campuran (Jaksel/Bilingual)',
  },
];

export const DEFAULT_STORY_CONFIG: StoryConfig = {
  topic: '',
  targetDuration: 45,
  language: 'Bahasa Indonesia (Santai/Gaul)',
  visualVibe: 'Kurzgesagt Flat Cosmos',
  backgroundMode: 'auto',
  singleBackgroundPrompt:
    'Vibrant flat-vector Kurzgesagt style cosmic vista with glowing ringed planet, smooth indigo to teal gradient sky, subtle orbiting atom rings, and minimalist geometric hills',
  uploadedBackgroundDataUrl: null,
};
