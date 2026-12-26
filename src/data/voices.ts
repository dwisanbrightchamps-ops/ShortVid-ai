import type {Character, DisplayShape, VoicePreset} from '../types/studio';

export const GEMINI_VOICE_PRESETS: VoicePreset[] = [
  {
    name: 'Kore',
    label: 'Kore — Wanita Ceria',
    gender: 'Wanita',
    tone: 'Cerah, ramah, ekspresif',
    bestFor: 'Host konten, komedi ringan, tips harian',
  },
  {
    name: 'Aoede',
    label: 'Aoede — Wanita Hangat',
    gender: 'Wanita',
    tone: 'Hangat, natural, bersahabat',
    bestFor: 'Storytelling, review produk, dialog santai',
  },
  {
    name: 'Leda',
    label: 'Leda — Wanita Muda',
    gender: 'Wanita',
    tone: 'Segar, ringan, penuh semangat',
    bestFor: 'Karakter remaja, sketsa Gen-Z, tutorial cepat',
  },
  {
    name: 'Zephyr',
    label: 'Zephyr — Wanita Lembut',
    gender: 'Wanita',
    tone: 'Halus, tenang, menenangkan',
    bestFor: 'Narasi reflektif, fakta unik, cerita malam',
  },
  {
    name: 'Puck',
    label: 'Puck — Pria Energik',
    gender: 'Pria',
    tone: 'Dinamis, lincah, atraktif',
    bestFor: 'Pembuka hook, komedi, tech explainer',
  },
  {
    name: 'Charon',
    label: 'Charon — Pria Dalam/Berat',
    gender: 'Pria',
    tone: 'Bariton dalam, berwibawa',
    bestFor: 'Misteri, plot twist, dokumenter singkat',
  },
  {
    name: 'Fenrir',
    label: 'Fenrir — Pria Tegas',
    gender: 'Pria',
    tone: 'Kuat, lugas, penuh keyakinan',
    bestFor: 'Motivasi, opini tajam, karakter antagonis',
  },
  {
    name: 'Orus',
    label: 'Orus — Pria Dewasa',
    gender: 'Pria',
    tone: 'Stabil, bijak, artikulasi jelas',
    bestFor: 'Mentor, penjelasan edukatif, podcast',
  },
  {
    name: 'Sulafat',
    label: 'Sulafat — Narator Netral',
    gender: 'Netral',
    tone: 'Seimbang, bersih, profesional',
    bestFor: 'Narator utama, transisi adegan, voice-over',
  },
];

export const DISPLAY_SHAPE_OPTIONS: Array<{
  value: DisplayShape;
  label: string;
  hint: string;
}> = [
  {value: 'cutout', label: 'Cutout/Full', hint: 'Potret vertikal penuh'},
  {value: 'circle', label: 'Lingkaran Avatar', hint: 'Bingkai bundar ringkas'},
  {value: 'comic', label: 'Kartu Komik', hint: 'Panel tegas bergaya komik'},
];

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const NADIA_SAMPLE_AVATAR = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 380" fill="none">
  <defs>
    <linearGradient id="bgN" x1="0" y1="0" x2="320" y2="380" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#312e81"/>
      <stop offset="55%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
    <linearGradient id="hoodN" x1="75" y1="220" x2="245" y2="380" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#7c3aed"/>
      <stop offset="100%" stop-color="#4338ca"/>
    </linearGradient>
  </defs>
  <rect width="320" height="380" fill="url(#bgN)"/>
  <circle cx="255" cy="70" r="95" fill="#6366f1" fill-opacity="0.16"/>
  <circle cx="52" cy="310" r="88" fill="#22d3ee" fill-opacity="0.14"/>
  <!-- Hair back -->
  <path d="M88 158c0-54 32-88 72-88s72 34 72 88v78c0 24-16 42-38 42h-68c-22 0-38-18-38-42v-78z" fill="#18181b"/>
  <!-- Shoulders & studio jacket -->
  <path d="M46 380c8-78 44-122 114-122s106 44 114 122H46z" fill="url(#hoodN)"/>
  <path d="M124 258l36 52 36-52" fill="#e4e4e7"/>
  <path d="M148 258l12 20 12-20" fill="#22d3ee"/>
  <!-- Neck -->
  <rect x="142" y="218" width="36" height="44" rx="16" fill="#f1c29b"/>
  <!-- Face -->
  <ellipse cx="160" cy="166" rx="54" ry="62" fill="#f7cfb0"/>
  <!-- Cheek tint -->
  <ellipse cx="130" cy="179" rx="11" ry="6" fill="#fb7185" fill-opacity="0.28"/>
  <ellipse cx="190" cy="179" rx="11" ry="6" fill="#fb7185" fill-opacity="0.28"/>
  <!-- Eyes -->
  <ellipse cx="138" cy="162" rx="6.5" ry="7.5" fill="#18181b"/>
  <ellipse cx="182" cy="162" rx="6.5" ry="7.5" fill="#18181b"/>
  <circle cx="140" cy="159" r="2.2" fill="#fafafa"/>
  <circle cx="184" cy="159" r="2.2" fill="#fafafa"/>
  <!-- Brows -->
  <path d="M126 146c7-5 16-5 23-1" stroke="#18181b" stroke-width="4" stroke-linecap="round"/>
  <path d="M171 145c7-4 16-4 23 1" stroke="#18181b" stroke-width="4" stroke-linecap="round"/>
  <!-- Smile -->
  <path d="M143 188c6 10 28 10 34 0" stroke="#7c2d12" stroke-width="4" stroke-linecap="round"/>
  <!-- Hair bangs -->
  <path d="M98 156c2-48 28-78 62-78 38 0 64 30 64 78-14-18-30-28-46-32-18 14-42 18-62 12-6 6-12 12-18 20z" fill="#18181b"/>
  <!-- Studio headset -->
  <path d="M97 166c0-44 28-74 63-74s63 30 63 74" stroke="#22d3ee" stroke-width="7" stroke-linecap="round"/>
  <rect x="87" y="148" width="18" height="38" rx="9" fill="#09090b" stroke="#22d3ee" stroke-width="3"/>
  <rect x="215" y="148" width="18" height="38" rx="9" fill="#09090b" stroke="#22d3ee" stroke-width="3"/>
  <path d="M224 184c-2 16-14 22-34 22" stroke="#22d3ee" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="187" cy="206" r="5" fill="#22d3ee"/>
</svg>
`);

const RAKA_SAMPLE_AVATAR = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 380" fill="none">
  <defs>
    <linearGradient id="bgR" x1="0" y1="0" x2="320" y2="380" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#083344"/>
      <stop offset="55%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#09090b"/>
    </linearGradient>
    <linearGradient id="jktR" x1="70" y1="220" x2="250" y2="380" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0891b2"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
  </defs>
  <rect width="320" height="380" fill="url(#bgR)"/>
  <circle cx="70" cy="82" r="96" fill="#06b6d4" fill-opacity="0.16"/>
  <circle cx="268" cy="316" r="88" fill="#6366f1" fill-opacity="0.14"/>
  <!-- Shoulders -->
  <path d="M40 380c10-80 48-124 120-124s110 44 120 124H40z" fill="url(#jktR)"/>
  <path d="M126 256h68l-34 62-34-62z" fill="#09090b"/>
  <path d="M140 256h40l-20 36-20-36z" fill="#6366f1"/>
  <!-- Neck -->
  <rect x="140" y="216" width="40" height="46" rx="16" fill="#d9a57c"/>
  <!-- Ears -->
  <circle cx="104" cy="168" r="13" fill="#d9a57c"/>
  <circle cx="216" cy="168" r="13" fill="#d9a57c"/>
  <!-- Face -->
  <rect x="106" y="104" width="108" height="122" rx="50" fill="#e5b48c"/>
  <!-- Glasses -->
  <rect x="118" y="146" width="38" height="28" rx="9" fill="#09090b" fill-opacity="0.12" stroke="#18181b" stroke-width="4.5"/>
  <rect x="164" y="146" width="38" height="28" rx="9" fill="#09090b" fill-opacity="0.12" stroke="#18181b" stroke-width="4.5"/>
  <path d="M156 160h8" stroke="#18181b" stroke-width="4.5"/>
  <!-- Eyes -->
  <circle cx="137" cy="160" r="6" fill="#18181b"/>
  <circle cx="183" cy="160" r="6" fill="#18181b"/>
  <circle cx="139" cy="157.5" r="2" fill="#fafafa"/>
  <circle cx="185" cy="157.5" r="2" fill="#fafafa"/>
  <!-- Brows -->
  <path d="M122 136l26-3" stroke="#18181b" stroke-width="5" stroke-linecap="round"/>
  <path d="M172 133l26 3" stroke="#18181b" stroke-width="5" stroke-linecap="round"/>
  <!-- Grin -->
  <path d="M140 192c8 9 32 9 40 0" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>
  <!-- Stylish short hair -->
  <path d="M100 148c-2-48 24-76 62-76 34 0 58 22 60 66-8-14-18-24-30-28-22 12-46 14-70 6-10 8-16 18-22 32z" fill="#18181b"/>
  <path d="M114 96c22-24 60-28 88-6" stroke="#27272a" stroke-width="5" stroke-linecap="round"/>
  <!-- Lapel mic detail -->
  <rect x="192" y="294" width="12" height="22" rx="6" fill="#22d3ee"/>
  <line x1="198" y1="316" x2="198" y2="338" stroke="#0f172a" stroke-width="3"/>
</svg>
`);

export function createSampleCharacters(): Character[] {
  return [
    {
      id: 'sample-nadia',
      name: 'Nadia',
      personality: 'Ceria, cerewet, suka bercanda, dan jago membuka video dengan hook cepat.',
      voiceName: 'Kore',
      speakingStyle: 'santai, cepat, penuh semangat',
      displayShape: 'cutout',
      avatarDataUrl: NADIA_SAMPLE_AVATAR,
      avatarFileName: 'nadia-preset.svg',
    },
    {
      id: 'sample-raka',
      name: 'Raka',
      personality: 'Analitis, humoris datar, suka memberi fakta tak terduga dan plot twist.',
      voiceName: 'Puck',
      speakingStyle: 'akrab, ritmis, sedikit jenaka',
      displayShape: 'comic',
      avatarDataUrl: RAKA_SAMPLE_AVATAR,
      avatarFileName: 'raka-preset.svg',
    },
  ];
}

export function createBlankCharacter(index: number): Character {
  const voiceCycle = GEMINI_VOICE_PRESETS[index % GEMINI_VOICE_PRESETS.length];
  return {
    id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: `Karakter ${index + 1}`,
    personality: '',
    voiceName: voiceCycle.name,
    speakingStyle: 'natural, jelas, santai',
    displayShape: 'circle',
    avatarDataUrl: null,
  };
}
