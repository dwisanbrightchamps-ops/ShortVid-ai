// Robust Web Audio API helper for Gemini TTS responses.
// Supports container formats (e.g. audio/wav, audio/mp3, audio/ogg) via decodeAudioData
// AND raw headerless PCM (audio/pcm or audio/l16, 24kHz mono 16-bit little-endian).
// Applies 10ms fade-in and 30ms fade-out to eliminate end-of-clip clicks/static.

const DEFAULT_PCM_SAMPLE_RATE = 24000;
const FADE_IN_SECONDS = 0.01; // 10ms
const FADE_OUT_SECONDS = 0.03; // 30ms

let sharedAudioContext: AudioContext | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeStopCallback: (() => void) | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Browser ini tidak mendukung Web Audio API untuk memutar audio.');
    }
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.includes(',') ? base64.split(',')[1] : base64;
  const normalized = cleaned.replace(/\s+/g, '');
  const binaryString = window.atob(normalized);
  const length = binaryString.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function hasRiffWaveHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const riff =
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46; // F
  const wave =
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45; // E
  return riff && wave;
}

function parseSampleRate(mimeType: string): number {
  const match = mimeType.match(/rate\s*=\s*(\d+)/i);
  if (match && match[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return DEFAULT_PCM_SAMPLE_RATE;
}

function isRawPcmMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('audio/pcm') || lower.includes('audio/l16') || lower.includes('pcm');
}

function isContainerMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return (
    lower.includes('audio/wav') ||
    lower.includes('audio/wave') ||
    lower.includes('audio/x-wav') ||
    lower.includes('audio/mpeg') ||
    lower.includes('audio/mp3') ||
    lower.includes('audio/ogg') ||
    lower.includes('audio/webm') ||
    lower.includes('audio/mp4') ||
    lower.includes('audio/aac')
  );
}

export function applyEdgeFades(audioBuffer: AudioBuffer): AudioBuffer {
  const sampleRate = audioBuffer.sampleRate;
  const fadeInSamples = Math.min(
    Math.floor(sampleRate * FADE_IN_SECONDS),
    Math.floor(audioBuffer.length / 2),
  );
  const fadeOutSamples = Math.min(
    Math.floor(sampleRate * FADE_OUT_SECONDS),
    Math.floor(audioBuffer.length / 2),
  );

  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    const total = channelData.length;

    // 10ms fade-in
    for (let i = 0; i < fadeInSamples; i += 1) {
      const gain = i / Math.max(1, fadeInSamples);
      channelData[i] *= gain;
    }

    // 30ms fade-out
    for (let i = 0; i < fadeOutSamples; i += 1) {
      const gain = i / Math.max(1, fadeOutSamples);
      channelData[total - 1 - i] *= gain;
    }
  }

  return audioBuffer;
}

function decodeRawInt16Pcm(
  audioContext: AudioContext,
  bytes: Uint8Array,
  sampleRate: number,
): AudioBuffer {
  // Ensure even byte length for 16-bit little-endian samples
  const evenByteLength = bytes.byteLength - (bytes.byteLength % 2);
  const sampleCount = evenByteLength / 2;

  if (sampleCount <= 0) {
    throw new Error('Data audio PCM kosong atau tidak lengkap.');
  }

  const audioBuffer = audioContext.createBuffer(1, sampleCount, sampleRate);
  const channelData = audioBuffer.getChannelData(0);
  const dataView = new DataView(bytes.buffer, bytes.byteOffset, evenByteLength);

  for (let i = 0; i < sampleCount; i += 1) {
    const int16 = dataView.getInt16(i * 2, true); // little-endian
    channelData[i] = Math.max(-1, Math.min(1, int16 / 32768));
  }

  return audioBuffer;
}

export async function decodeGeminiAudio(
  base64Data: string,
  mimeType = 'audio/wav',
): Promise<AudioBuffer> {
  const audioContext = getAudioContext();
  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  const bytes = base64ToUint8Array(base64Data);
  if (bytes.byteLength === 0) {
    throw new Error('Data audio dari Gemini TTS kosong.');
  }

  let decodedBuffer: AudioBuffer | null = null;

  // Prefer container decoding when MIME indicates WAV/container OR RIFF/WAVE header is present
  if (!isRawPcmMimeType(mimeType) && (isContainerMimeType(mimeType) || hasRiffWaveHeader(bytes))) {
    try {
      const arrayBufferCopy = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      decodedBuffer = await audioContext.decodeAudioData(arrayBufferCopy);
    } catch {
      // Fallback to raw PCM decoding below if browser rejects container framing
      decodedBuffer = null;
    }
  }

  if (!decodedBuffer) {
    if (isRawPcmMimeType(mimeType) || !hasRiffWaveHeader(bytes)) {
      const sampleRate = parseSampleRate(mimeType);
      decodedBuffer = decodeRawInt16Pcm(audioContext, bytes, sampleRate);
    } else {
      throw new Error('Format audio WAV dari server gagal didekode oleh browser.');
    }
  }

  return applyEdgeFades(decodedBuffer);
}

export function stopActiveAudio(): void {
  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Node may already be stopped
    }
    activeSourceNode = null;
  }
  if (activeStopCallback) {
    const cb = activeStopCallback;
    activeStopCallback = null;
    cb();
  }
}

export async function playAudioBuffer(
  audioBuffer: AudioBuffer,
  onEnded?: () => void,
): Promise<{stop: () => void; duration: number}> {
  stopActiveAudio();

  const audioContext = getAudioContext();
  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  const source = audioContext.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(audioContext.destination);

  let finished = false;
  const finalize = () => {
    if (finished) return;
    finished = true;
    if (activeSourceNode === source) {
      activeSourceNode = null;
      activeStopCallback = null;
    }
    try {
      source.disconnect();
    } catch {
      // ignore disconnect error
    }
    onEnded?.();
  };

  source.onended = finalize;
  activeSourceNode = source;
  activeStopCallback = finalize;
  source.start(0);

  return {
    duration: audioBuffer.duration,
    stop: () => {
      if (activeSourceNode === source) {
        stopActiveAudio();
      }
    },
  };
}
