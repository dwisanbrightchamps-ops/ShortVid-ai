import {useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {
  Play,
  Square,
  RefreshCw,
  Upload,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Loader2,
  AlertTriangle,
  Volume2,
  Sparkles,
  UserPlus,
  X,
  Film,
  FlipHorizontal2,
  Mic,
  Scissors,
  Clock,
  FileAudio,
  ChevronDown,
  ChevronUp,
  Undo2,
  Redo2,
} from 'lucide-react';
import type {
  CameraCut,
  CameraMotion,
  CameraShot,
  Character,
  CharacterGesture,
  CharacterPosition,
  DialogueLine,
  ExportSettings,
  ProjectStoryboard,
  Scene,
  SitcomMood,
  SitcomPresetId,
  VirtualCameraTarget,
} from '../types/studio';
import {
  CAMERA_CUT_OPTIONS,
  CAMERA_MOTION_OPTIONS,
  CAMERA_SHOT_OPTIONS,
  EMOTION_OPTIONS,
  GESTURE_OPTIONS,
  POSITION_LABELS,
} from '../data/storyPresets';
import {parseWayangEmotion} from '../utils/wayangSvgRig';
import {getSceneSitcomSvgText, type SitcomPresetOption} from '../utils/sitcomSvgHelper';
import {SitcomBgControls, SitcomMoodPropsStrip} from './SitcomBgControls';
import {StageSlotsControl} from './StageSlotsControl';
import {
  applyStageSlotsToScenes,
  inferNearestSlot,
  inferStageSlotsFromScenes,
  lockCharacterCoordsToAllScenes,
  resolveEffectiveStageSlots,
} from '../utils/stageBlocking';
import {getAudioContext, stopActiveAudio} from '../utils/audioHelper';
import {
  decodeAudioBlobToBuffer,
  persistAudioEntryToDb,
} from '../utils/audioCacheDb';
import {sliceAudioBuffer, splitAudioBySilence} from '../utils/audioSplitter';
import {
  buildComputedTimeline,
  DIALOGUE_GAP_SEC,
  formatTimecode,
  getLineCacheKey,
  type CachedAudioEntry,
} from '../utils/timelineBuilder';
import {
  buildQuotaSaverGroups,
  RPM_SAFE_DELAY_SEC,
  TtsQueueManager,
  type BatchStrategy,
  type CompletedBatchArtifact,
  type TtsQueueProgress,
} from '../utils/ttsQueueManager';
import {VideoCanvasRenderer, type PreviewViewMode} from './VideoCanvasRenderer';
import {BatchSplitModal} from './BatchSplitModal';

interface DirectorTimelineStageProps {
  characters: Character[];
  storyboard: ProjectStoryboard | null;
  audioCacheRef: React.MutableRefObject<Map<string, CachedAudioEntry>>;
  audioCacheVersion: number;
  exportSettings?: ExportSettings;
  onAudioCacheUpdated: () => void;
  onUpdateStoryboard: (updater: (prev: ProjectStoryboard) => ProjectStoryboard) => void;
  onRegenerateSceneBg: (scene: Scene) => void;
  onUploadSceneBg: (sceneId: string, file: File, presetIdOverride?: SitcomPresetId) => void;
  onApplySitcomPreset: (
    sceneId: string,
    presetId: SitcomPresetId,
  ) => Promise<
    | {ok: true; preset: SitcomPresetOption}
    | {ok: false; preset: SitcomPresetOption; reason: string}
  >;
  onUpdateSitcomAppearance: (
    sceneId: string,
    patch: {sitcomMood?: SitcomMood; sitcomShowProps?: boolean},
  ) => void;
  regeneratingSceneIds: string[];
  stageSlots?: Record<string, CharacterPosition>;
  onChangeStageSlots?: (slots: Record<string, CharacterPosition>) => void;
  activeProjectId?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onGoToStory: () => void;
  onGoToExport: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function isAcceptedBackgroundFile(file: File): boolean {
  return ACCEPTED_TYPES.includes(file.type) || /\.(png|jpe?g|webp|svg)$/i.test(file.name);
}

export function DirectorTimelineStage({
  characters,
  storyboard,
  audioCacheRef,
  audioCacheVersion,
  exportSettings,
  onAudioCacheUpdated,
  onUpdateStoryboard,
  onRegenerateSceneBg,
  onUploadSceneBg,
  onApplySitcomPreset,
  onUpdateSitcomAppearance,
  regeneratingSceneIds,
  stageSlots,
  onChangeStageSlots,
  activeProjectId,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onGoToStory,
  onGoToExport,
  onNotify,
}: DirectorTimelineStageProps) {
  const queueManagerRef = useRef<TtsQueueManager>(new TtsQueueManager());
  const sceneUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const lineAudioUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micChunksRef = useRef<BlobPart[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);

  // Queue & quota-saver batch state
  const [isQueueRunning, setIsQueueRunning] = useState(false);
  const [queueProgress, setQueueProgress] = useState<TtsQueueProgress | null>(null);
  const [batchStrategy, setBatchStrategy] = useState<BatchStrategy>('by-speaker');
  const [batchArtifacts, setBatchArtifacts] = useState<CompletedBatchArtifact[]>([]);
  const [activeSplitArtifact, setActiveSplitArtifact] =
    useState<CompletedBatchArtifact | null>(null);

  // Individual line action state
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [recordingLineId, setRecordingLineId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [editingPromptSceneIds, setEditingPromptSceneIds] = useState<Record<string, boolean>>({});
  const [expandedLineIds, setExpandedLineIds] = useState<Record<string, boolean>>({});
  const [loadingPresetByScene, setLoadingPresetByScene] = useState<
    Record<string, SitcomPresetId | null>
  >({});
  const [missingPresetByScene, setMissingPresetByScene] = useState<
    Record<string, SitcomPresetOption | null>
  >({});
  const [previewMode, setPreviewMode] = useState<PreviewViewMode>('director');
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);

  // Playback engine state (synchronized Web Audio API + requestAnimationFrame)
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const rafRef = useRef<number | null>(null);
  const scheduledNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const playStartCtxTimeRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const singleLineSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const charById = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters],
  );

  // Recompute timeline whenever storyboard, characters, or audioCacheVersion changes
  const timeline = useMemo(() => {
    void audioCacheVersion;
    return buildComputedTimeline(storyboard, characters, audioCacheRef.current);
  }, [storyboard, characters, audioCacheRef, audioCacheVersion]);

  const stopScheduledPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    scheduledNodesRef.current.forEach((node) => {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // already stopped
      }
    });
    scheduledNodesRef.current = [];
    setIsPlaying(false);
  }, []);

  const stopSingleLineAudio = useCallback(() => {
    if (singleLineSourceRef.current) {
      try {
        singleLineSourceRef.current.onended = null;
        singleLineSourceRef.current.stop();
        singleLineSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      singleLineSourceRef.current = null;
    }
    setPlayingLineId(null);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    const qm = queueManagerRef.current;
    return () => {
      qm.abort();
      stopScheduledPlayback();
      stopSingleLineAudio();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [stopScheduledPlayback, stopSingleLineAudio]);

  // Keyboard shortcuts: Ctrl/Cmd+Z (Undo) & Ctrl/Cmd+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    if (!onUndo && !onRedo) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey && canUndo && onUndo) {
        e.preventDefault();
        onUndo();
      } else if (((key === 'z' && e.shiftKey) || key === 'y') && canRedo && onRedo) {
        e.preventDefault();
        onRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, canRedo, onUndo, onRedo]);

  // Recording elapsed timer
  useEffect(() => {
    if (!recordingLineId) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recordingLineId]);

  // Clamp currentTime if edits shorten total duration
  useEffect(() => {
    if (currentTime > timeline.totalDuration && !isPlaying) {
      setCurrentTime(Math.max(0, timeline.totalDuration));
    }
  }, [timeline.totalDuration, currentTime, isPlaying]);

  const startPlaybackFrom = useCallback(
    async (offsetSec: number) => {
      if (timeline.totalDuration <= 0) return;
      stopActiveAudio();
      stopSingleLineAudio();
      stopScheduledPlayback();

      const startOffset =
        offsetSec >= timeline.totalDuration - 0.05 ? 0 : Math.max(0, offsetSec);

      let audioCtx: AudioContext | null = null;
      try {
        audioCtx = getAudioContext();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
      } catch {
        audioCtx = null;
      }

      const startCtxTime = audioCtx ? audioCtx.currentTime : performance.now() / 1000;
      playStartCtxTimeRef.current = startCtxTime;
      playStartOffsetRef.current = startOffset;
      setCurrentTime(startOffset);
      setIsPlaying(true);

      // Schedule every cached AudioBuffer from startOffset onward with sample-accurate timing
      if (audioCtx) {
        const nodes: AudioBufferSourceNode[] = [];
        for (const item of timeline.lines) {
          if (!item.audioBuffer || item.endTime <= startOffset) continue;

          const source = audioCtx.createBufferSource();
          source.buffer = item.audioBuffer;
          source.connect(audioCtx.destination);

          if (item.startTime >= startOffset) {
            const delay = item.startTime - startOffset;
            source.start(startCtxTime + delay);
          } else {
            const offsetIntoLine = startOffset - item.startTime;
            if (offsetIntoLine < item.audioBuffer.duration) {
              source.start(startCtxTime, offsetIntoLine);
            }
          }
          nodes.push(source);
        }
        scheduledNodesRef.current = nodes;
      }

      const tick = () => {
        const now = audioCtx ? audioCtx.currentTime : performance.now() / 1000;
        const elapsed = playStartOffsetRef.current + (now - playStartCtxTimeRef.current);

        if (elapsed >= timeline.totalDuration) {
          setCurrentTime(timeline.totalDuration);
          stopScheduledPlayback();
          return;
        }

        setCurrentTime(elapsed);
        rafRef.current = window.requestAnimationFrame(tick);
      };

      rafRef.current = window.requestAnimationFrame(tick);
    },
    [timeline, stopScheduledPlayback, stopSingleLineAudio],
  );

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopScheduledPlayback();
    } else {
      void startPlaybackFrom(currentTime);
    }
  };

  const handleReset = () => {
    stopScheduledPlayback();
    setCurrentTime(0);
  };

  const handleSeek = (timeSec: number) => {
    const clamped = Math.max(0, Math.min(timeSec, timeline.totalDuration));
    if (isPlaying) {
      void startPlaybackFrom(clamped);
    } else {
      setCurrentTime(clamped);
    }
  };

  // --- TTS Quota-Saver Batch & Per-Line Queue Handlers ---
  const commitBatchSlices = useCallback(
    (
      artifact: CompletedBatchArtifact,
      slices: Array<{itemIndex: number; buffer: AudioBuffer}>,
    ) => {
      slices.forEach(({itemIndex, buffer}) => {
        const item = artifact.group.items[itemIndex];
        if (!item) return;
        const cacheKey = getLineCacheKey(item.line, item.speaker);
        const entry: CachedAudioEntry = {
          cacheKey,
          buffer,
          duration: buffer.duration,
          mimeType: 'audio/wav',
          sourceModel: artifact.model,
          sourceType: 'batch',
          createdAt: Date.now(),
        };
        audioCacheRef.current.set(cacheKey, entry);
        void persistAudioEntryToDb(entry, activeProjectId);
      });
      onAudioCacheUpdated();
    },
    [audioCacheRef, onAudioCacheUpdated],
  );

  const handleGenerateBatchQuotaSaver = async () => {
    if (!storyboard || isQueueRunning) return;
    if (characters.length === 0) {
      onNotify('error', 'Cast kosong', 'Tambahkan karakter di Tahap 1 terlebih dahulu.');
      return;
    }

    const queueItems = storyboard.scenes.flatMap((scene, sceneIndex) =>
      scene.lines
        .map((line, lineIndex) => {
          const speaker = charById.get(line.speakerId) || characters[0];
          if (!speaker) return null;
          return {line, speaker, sceneIndex, lineIndex};
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    );

    if (queueItems.length === 0) {
      onNotify('info', 'Tidak ada dialog', 'Tambahkan minimal 1 baris dialog terlebih dahulu.');
      return;
    }

    const {groups, skippedCount} = buildQuotaSaverGroups(
      queueItems,
      audioCacheRef.current,
      batchStrategy,
    );

    if (groups.length === 0) {
      onNotify(
        'success',
        'Semua suara sudah tersimpan di cache',
        `${skippedCount} baris dialog diambil dari cache permanen IndexedDB (0 kuota terpakai).`,
      );
      return;
    }

    stopScheduledPlayback();
    stopSingleLineAudio();
    setIsQueueRunning(true);
    setQueueProgress({
      current: 0,
      total: groups.length,
      completed: 0,
      skipped: skippedCount,
      failed: 0,
      currentLineId: null,
      cooldownRemainingSec: 0,
      statusMessage: `Mode Hemat Kuota: ${queueItems.length - skippedCount} baris diringkas jadi hanya ${groups.length} request TTS!`,
    });

    const newArtifacts: CompletedBatchArtifact[] = [];

    const result = await queueManagerRef.current.processQuotaSaverBatches(
      groups,
      skippedCount,
      {
        onProgress: (prog) => setQueueProgress(prog),
        onGroupReady: (artifact) => {
          newArtifacts.push(artifact);
          // Immediately auto-split by silence & persist so zero quota is ever wasted
          const lineWeights = artifact.group.items.map((it) =>
            Math.max(4, (it.line.text || it.line.displayText).length),
          );
          const analysis = splitAudioBySilence(
            artifact.buffer,
            artifact.group.items.length,
            {
              rmsThreshold: 0.015,
              minSilenceMs: 250,
              lineWeights,
            },
          );
          const boundaries = [0, ...analysis.splitPointsSec, artifact.buffer.duration];
          const slices = artifact.group.items.map((_item, idx) => ({
            itemIndex: idx,
            buffer: sliceAudioBuffer(
              artifact.buffer,
              boundaries[idx],
              boundaries[idx + 1],
              true,
            ),
          }));
          commitBatchSlices(artifact, slices);
        },
      },
    );

    setIsQueueRunning(false);
    setQueueProgress(null);

    if (newArtifacts.length > 0) {
      setBatchArtifacts((prev) => [...newArtifacts, ...prev].slice(0, 8));
      // Automatically open split adjuster for the first multi-line batch so user can inspect/tweak
      const firstMultiLine = newArtifacts.find((a) => a.group.items.length > 1);
      if (firstMultiLine) {
        setActiveSplitArtifact(firstMultiLine);
      }
    }

    if (result.aborted) {
      onNotify(
        'info',
        'Batch dihentikan',
        `${result.completed} batch berhasil disimpan ke cache IndexedDB.`,
      );
    } else if (result.failed > 0) {
      onNotify(
        'error',
        `Batch selesai dengan ${result.failed} kendala`,
        `${result.completed} batch berhasil · ${result.skipped} baris dari cache. ${result.lastError || 'Anda bisa memakai tombol Upload Audio / Rekam Mic di baris yang tersisa.'}`,
      );
    } else {
      const fbNote =
        result.fallbackCount > 0
          ? ` (${result.fallbackCount}x auto-fallback ke flash-lite-tts)`
          : '';
      onNotify(
        'success',
        'Mode Hemat Kuota selesai!',
        `${result.completed} request batch memotong ${queueItems.length - skippedCount} baris dialog ke IndexedDB${fbNote}.`,
      );
    }
  };

  const handleGenerateAllTts = async () => {
    if (!storyboard || isQueueRunning) return;
    if (characters.length === 0) {
      onNotify('error', 'Cast kosong', 'Tambahkan karakter di Tahap 1 terlebih dahulu.');
      return;
    }

    const queueItems = storyboard.scenes.flatMap((scene, sceneIndex) =>
      scene.lines
        .map((line, lineIndex) => {
          const speaker = charById.get(line.speakerId) || characters[0];
          if (!speaker) return null;
          return {line, speaker, sceneIndex, lineIndex};
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    );

    if (queueItems.length === 0) {
      onNotify('info', 'Tidak ada dialog', 'Tambahkan minimal 1 baris dialog terlebih dahulu.');
      return;
    }

    stopScheduledPlayback();
    stopSingleLineAudio();
    setIsQueueRunning(true);
    setQueueProgress({
      current: 0,
      total: queueItems.length,
      completed: 0,
      skipped: 0,
      failed: 0,
      currentLineId: null,
      statusMessage: `Menyiapkan antrean aman 3 RPM (jeda ${RPM_SAFE_DELAY_SEC} dtk)...`,
    });

    const result = await queueManagerRef.current.processQueue(
      queueItems,
      audioCacheRef.current,
      {
        onProgress: (prog) => setQueueProgress(prog),
        onLineCached: () => {
          onAudioCacheUpdated();
        },
      },
    );

    setIsQueueRunning(false);
    setQueueProgress(null);

    if (result.aborted) {
      onNotify(
        'info',
        'Antrean dihentikan',
        `${result.completed} suara baru berhasil disimpan ke IndexedDB.`,
      );
    } else if (result.failed > 0) {
      onNotify(
        'error',
        `Selesai dengan ${result.failed} kendala`,
        `${result.completed} baru · ${result.skipped} dari cache. ${result.lastError || ''}`,
      );
    } else if (result.completed === 0 && result.skipped > 0) {
      onNotify(
        'success',
        'Semua suara sudah siap di cache',
        `${result.skipped} baris dialog diambil dari IndexedDB (0 kuota terpakai).`,
      );
    } else {
      const fbNote =
        result.fallbackCount > 0
          ? ` (${result.fallbackCount}x auto-fallback ke flash-lite-tts)`
          : '';
      onNotify(
        'success',
        'Semua suara TTS selesai!',
        `${result.completed} suara baru disimpan di IndexedDB · ${result.skipped} dari cache${fbNote}.`,
      );
    }
  };

  // --- Manual Audio Upload & Microphone Recording per Dialogue Line ---
  const handleUploadLineAudio = async (
    line: DialogueLine,
    speaker: Character,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyLineId(line.id);
    try {
      const buffer = await decodeAudioBlobToBuffer(file);
      const cacheKey = getLineCacheKey(line, speaker);
      const entry: CachedAudioEntry = {
        cacheKey,
        buffer,
        duration: buffer.duration,
        mimeType: 'audio/wav',
        sourceType: 'upload',
        createdAt: Date.now(),
      };
      audioCacheRef.current.set(cacheKey, entry);
      await persistAudioEntryToDb(entry, activeProjectId);
      onAudioCacheUpdated();
      onNotify(
        'success',
        `Audio manual terpasang (${speaker.name || 'Karakter'})`,
        `${file.name} (${buffer.duration.toFixed(1)} dtk) disimpan permanen ke IndexedDB.`,
      );
    } catch {
      onNotify(
        'error',
        'Gagal membaca file audio',
        'Pastikan file berupa MP3, WAV, OGG, M4A, atau WebM yang tidak rusak.',
      );
    } finally {
      setBusyLineId(null);
    }
  };

  const handleToggleMicRecord = async (line: DialogueLine, speaker: Character) => {
    // Stop active recording
    if (recordingLineId === line.id) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (recordingLineId) {
      onNotify('info', 'Rekaman lain masih berjalan', 'Hentikan rekaman aktif terlebih dahulu.');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify(
        'error',
        'Mikrofon tidak didukung',
        'Browser ini tidak mendukung perekaman audio. Gunakan tombol Upload Audio.',
      );
      return;
    }

    stopScheduledPlayback();
    stopSingleLineAudio();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      micStreamRef.current = stream;
      micChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      setRecordingLineId(line.id);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          micChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        mediaRecorderRef.current = null;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(micChunksRef.current, {type: mime});
        micChunksRef.current = [];
        setRecordingLineId(null);

        if (blob.size < 200) return;

        setBusyLineId(line.id);
        try {
          const buffer = await decodeAudioBlobToBuffer(blob);
          const cacheKey = getLineCacheKey(line, speaker);
          const entry: CachedAudioEntry = {
            cacheKey,
            buffer,
            duration: buffer.duration,
            mimeType: 'audio/wav',
            sourceType: 'mic',
            createdAt: Date.now(),
          };
          audioCacheRef.current.set(cacheKey, entry);
          await persistAudioEntryToDb(entry, activeProjectId);
          onAudioCacheUpdated();
          onNotify(
            'success',
            `Rekaman mic tersimpan (${speaker.name || 'Karakter'})`,
            `Durasi ${buffer.duration.toFixed(1)} dtk disimpan ke cache IndexedDB.`,
          );
        } catch {
          onNotify('error', 'Gagal memproses rekaman mic', 'Silakan coba rekam ulang atau upload file audio.');
        } finally {
          setBusyLineId(null);
        }
      };

      recorder.start(150);
    } catch {
      setRecordingLineId(null);
      onNotify(
        'error',
        'Izin mikrofon ditolak',
        'Aktifkan izin mikrofon di browser Anda atau gunakan tombol Upload Audio.',
      );
    }
  };

  const handleToggleFlipCharacter = (
    sceneId: string,
    lineId: string,
    characterId: string,
  ) => {
    updateScene(sceneId, (scene) => ({
      ...scene,
      lines: scene.lines.map((l) => {
        if (l.id !== lineId) return l;
        const current = new Set(l.flippedCharacterIds || []);
        if (current.has(characterId)) {
          current.delete(characterId);
        } else {
          current.add(characterId);
        }
        return {...l, flippedCharacterIds: Array.from(current)};
      }),
    }));
  };

  const handleRegenerateLine = async (line: DialogueLine, speaker: Character) => {
    if (isQueueRunning || busyLineId) return;
    stopScheduledPlayback();
    stopSingleLineAudio();
    setBusyLineId(line.id);

    try {
      const entry = await queueManagerRef.current.synthesizeSingleLine(
        line,
        speaker,
        audioCacheRef.current,
        {
          force: true,
          onStatus: (msg) => onNotify('info', 'Mencoba ulang suara', msg),
        },
      );
      onAudioCacheUpdated();
      onNotify(
        'success',
        `Suara ${speaker.name || 'Karakter'} diperbarui`,
        `Durasi presisi: ${entry.duration.toFixed(2)} detik.`,
      );
    } catch (error) {
      onNotify(
        'error',
        'Gagal re-generate suara',
        error instanceof Error ? error.message : 'Terjadi kesalahan pada Gemini TTS.',
      );
    } finally {
      setBusyLineId(null);
    }
  };

  const handlePlaySingleLine = async (line: DialogueLine, speaker: Character) => {
    if (playingLineId === line.id) {
      stopSingleLineAudio();
      return;
    }
    if (isQueueRunning || busyLineId) return;

    stopScheduledPlayback();
    stopSingleLineAudio();

    const cacheKey = getLineCacheKey(line, speaker);
    let entry = audioCacheRef.current.get(cacheKey);

    if (!entry) {
      setBusyLineId(line.id);
      try {
        entry = await queueManagerRef.current.synthesizeSingleLine(
          line,
          speaker,
          audioCacheRef.current,
          {force: false},
        );
        onAudioCacheUpdated();
      } catch (error) {
        setBusyLineId(null);
        onNotify(
          'error',
          'Gagal memutar baris ini',
          error instanceof Error ? error.message : 'Tidak dapat membuat suara TTS.',
        );
        return;
      } finally {
        setBusyLineId(null);
      }
    }

    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createBufferSource();
      source.buffer = entry.buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (singleLineSourceRef.current === source) {
          singleLineSourceRef.current = null;
          setPlayingLineId(null);
        }
      };
      singleLineSourceRef.current = source;
      setPlayingLineId(line.id);
      source.start(0);

      // Jump live canvas scrubber to this line's start so user sees active speaker
      const computedLine = timeline.lines.find((l) => l.line.id === line.id);
      if (computedLine) {
        setCurrentTime(computedLine.startTime);
      }
    } catch {
      setPlayingLineId(null);
      onNotify('error', 'Audio gagal diputar', 'Browser menolak pemutaran Web Audio API.');
    }
  };

  // --- Scene & Line Editing Handlers ---
  const handleSceneFileUpload = (sceneId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAcceptedBackgroundFile(file)) {
      onNotify('error', 'Format tidak didukung', 'Gunakan gambar PNG, JPG, WebP, atau SVG.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onNotify('error', 'Ukuran file terlalu besar', 'Maksimal ukuran gambar 5 MB.');
      return;
    }
    setMissingPresetByScene((prev) => ({...prev, [sceneId]: null}));
    onUploadSceneBg(sceneId, file);
  };

  const handleSelectSitcomPreset = async (sceneId: string, presetId: SitcomPresetId) => {
    setLoadingPresetByScene((prev) => ({...prev, [sceneId]: presetId}));
    try {
      const res = await onApplySitcomPreset(sceneId, presetId);
      setMissingPresetByScene((prev) => ({
        ...prev,
        [sceneId]: res.ok ? null : res.preset,
      }));
    } finally {
      setLoadingPresetByScene((prev) => ({...prev, [sceneId]: null}));
    }
  };

  const updateScene = (sceneId: string, updater: (scene: Scene) => Scene) => {
    onUpdateStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? updater(s) : s)),
    }));
  };

  const effectiveStageSlots = useMemo(() => {
    const preferred = storyboard?.stageSlots || stageSlots;
    if (preferred && Object.keys(preferred).length > 0) {
      return resolveEffectiveStageSlots(characters, preferred);
    }
    return inferStageSlotsFromScenes(characters, storyboard?.scenes);
  }, [characters, storyboard?.stageSlots, storyboard?.scenes, stageSlots]);

  const handleUpdateStageSlots = (nextSlots: Record<string, CharacterPosition>) => {
    onChangeStageSlots?.(nextSlots);
    onUpdateStoryboard((prev) => ({
      ...prev,
      stageSlots: nextSlots,
      scenes: applyStageSlotsToScenes(prev.scenes, characters, nextSlots, true),
    }));
  };

  const handleApplyStageSlotsAllScenes = () => {
    onChangeStageSlots?.(effectiveStageSlots);
    onUpdateStoryboard((prev) => ({
      ...prev,
      stageSlots: effectiveStageSlots,
      scenes: applyStageSlotsToScenes(prev.scenes, characters, effectiveStageSlots, true),
    }));
    onNotify(
      'success',
      'Posisi panggung dikunci ke semua scene',
      'Semua karakter kini berada di slot tetapnya tanpa bertukar tempat antar adegan.',
    );
  };

  const handleUpdateCharacterPlacement = useCallback(
    (
      sceneId: string,
      characterId: string,
      patch: {x?: number; y?: number; scale?: number; flipX?: boolean},
    ) => {
      onUpdateStoryboard((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          return {
            ...scene,
            charactersInScene: scene.charactersInScene.map((p) => {
              if (p.characterId !== characterId) return p;
              const nextX = patch.x !== undefined ? patch.x : p.x;
              return {
                ...p,
                ...patch,
                position: nextX !== undefined ? inferNearestSlot(nextX) : p.position,
              };
            }),
          };
        }),
      }));
    },
    [onUpdateStoryboard],
  );

  const handleLockCharacterToAllScenes = useCallback(
    (
      characterId: string,
      coords: {x: number; y: number; scale: number; flipX: boolean},
    ) => {
      const nextSlot = inferNearestSlot(coords.x);
      const nextSlots = {
        ...effectiveStageSlots,
        [characterId]: nextSlot,
      };
      onChangeStageSlots?.(nextSlots);
      onUpdateStoryboard((prev) => ({
        ...prev,
        stageSlots: nextSlots,
        scenes: lockCharacterCoordsToAllScenes(prev.scenes, characterId, coords),
      }));
      const charName = charById.get(characterId)?.name || 'Karakter';
      onNotify(
        'success',
        `Posisi ${charName} dikunci`,
        'Koordinat, ukuran, dan arah hadap disamakan ke semua scene.',
      );
    },
    [charById, effectiveStageSlots, onChangeStageSlots, onNotify, onUpdateStoryboard],
  );

  const handleUpdateLineVirtualCamera = useCallback(
    (sceneId: string, lineId: string, cam: VirtualCameraTarget) => {
      setSelectedLineId(lineId);
      onUpdateStoryboard((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          return {
            ...scene,
            lines: scene.lines.map((line) =>
              line.id === lineId
                ? {
                    ...line,
                    cameraShot: cam.shotType,
                    cameraCut: cam.transition,
                    virtualCamera: cam,
                  }
                : line,
            ),
          };
        }),
      }));
    },
    [onUpdateStoryboard],
  );

  const handleResetLineCamera = useCallback(
    (sceneId: string, lineId: string) => {
      setSelectedLineId(lineId);
      onUpdateStoryboard((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          return {
            ...scene,
            lines: scene.lines.map((line) =>
              line.id === lineId ? {...line, virtualCamera: undefined} : line,
            ),
          };
        }),
      }));
      onNotify('info', 'Kamera auto-aim aktif', 'Kotak kamera dikembalikan mengikuti posisi pembicara.');
    },
    [onNotify, onUpdateStoryboard],
  );

  const handleAddScene = () => {
    const defaultChar = characters[0];
    const newSceneId = `scene-${Date.now()}`;
    const prevScene = storyboard?.scenes[storyboard.scenes.length - 1];
    const slotOrder: Record<CharacterPosition, number> = {left: 0, center: 1, right: 2};
    const lockedPlacements =
      characters.length > 0
        ? characters
            .slice(0, 3)
            .map((c) => ({
              characterId: c.id,
              position: effectiveStageSlots[c.id] || 'center',
            }))
            .sort((a, b) => slotOrder[a.position] - slotOrder[b.position])
        : [];
    const newScene: Scene = {
      id: newSceneId,
      backgroundPrompt:
        prevScene?.backgroundPrompt ||
        `Atmospheric ${storyboard?.visualVibe || 'Neon Cyberpunk'} vertical scene backdrop`,
      cameraMotion: 'zoom-in',
      charactersInScene: lockedPlacements,
      lines: defaultChar
        ? [
            {
              id: `${newSceneId}-line-1`,
              speakerId: defaultChar.id,
              text: 'Dialog baru di adegan ini.',
              displayText: 'Dialog baru di adegan ini.',
              emotionStyle: 'natural and expressive',
              gesture: 'explain',
              cameraShot: prevScene ? 'focus-speaker' : 'wide',
              cameraCut: 'whip',
            },
          ]
        : [],
      backgroundUrl: prevScene?.backgroundUrl || null,
      backgroundSource: prevScene?.backgroundSource || 'ai-svg',
      sitcomSvgText: prevScene?.sitcomSvgText || null,
      sitcomMood: prevScene?.sitcomMood,
      sitcomShowProps: prevScene?.sitcomShowProps,
      sitcomPresetId: prevScene?.sitcomPresetId || null,
    };
    onUpdateStoryboard((prev) => ({
      ...prev,
      scenes: [...prev.scenes, newScene],
    }));
  };

  const handleDeleteScene = (sceneId: string) => {
    stopScheduledPlayback();
    onUpdateStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.filter((s) => s.id !== sceneId),
    }));
  };

  const handleAddLine = (sceneId: string) => {
    updateScene(sceneId, (scene) => {
      const speakerId = scene.charactersInScene[0]?.characterId || characters[0]?.id || '';
      const newLine: DialogueLine = {
        id: `${sceneId}-line-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        speakerId,
        text: 'Kalimat dialog baru.',
        displayText: 'Kalimat dialog baru.',
        emotionStyle: 'natural and expressive',
        gesture: 'explain',
        cameraShot: 'wide',
        cameraCut: 'glide',
      };
      return {...scene, lines: [...scene.lines, newLine]};
    });
  };

  const handleMoveLine = (sceneId: string, lineIndex: number, direction: -1 | 1) => {
    updateScene(sceneId, (scene) => {
      const target = lineIndex + direction;
      if (target < 0 || target >= scene.lines.length) return scene;
      const copy = [...scene.lines];
      const [item] = copy.splice(lineIndex, 1);
      copy.splice(target, 0, item);
      return {...scene, lines: copy};
    });
  };

  const handleUpdateLine = (
    sceneId: string,
    lineId: string,
    patch: Partial<DialogueLine>,
  ) => {
    updateScene(sceneId, (scene) => ({
      ...scene,
      lines: scene.lines.map((l) => (l.id === lineId ? {...l, ...patch} : l)),
    }));
  };

  const handleDeleteLine = (sceneId: string, lineId: string) => {
    if (playingLineId === lineId) stopSingleLineAudio();
    updateScene(sceneId, (scene) => ({
      ...scene,
      lines: scene.lines.filter((l) => l.id !== lineId),
    }));
  };

  const handleAddCharToScene = (sceneId: string) => {
    updateScene(sceneId, (scene) => {
      if (scene.charactersInScene.length >= 3) return scene;
      const usedIds = new Set(scene.charactersInScene.map((c) => c.characterId));
      const nextChar = characters.find((c) => !usedIds.has(c.id)) || characters[0];
      if (!nextChar) return scene;
      const usedPos = new Set(scene.charactersInScene.map((c) => c.position));
      const nextPos: CharacterPosition =
        (['left', 'right', 'center'] as CharacterPosition[]).find((p) => !usedPos.has(p)) ||
        'center';
      return {
        ...scene,
        charactersInScene: [
          ...scene.charactersInScene,
          {characterId: nextChar.id, position: nextPos},
        ],
      };
    });
  };

  // --- Empty state if user jumps straight to Stage 3 before generating storyboard ---
  if (!storyboard || storyboard.scenes.length === 0) {
    return (
      <section className="mx-auto max-w-3xl py-10">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-[#14171C] px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08]">
            <Film className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-zinc-100">
            Timeline Belum Memiliki Adegan
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
            Buat naskah dan adegan terlebih dahulu di tahap Cerita agar semua dialog dan
            latar belakang siap disunting di sini.
          </p>
          <button
            type="button"
            onClick={onGoToStory}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[#6366F1] px-5 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Cerita</span>
          </button>
        </div>
      </section>
    );
  }

  const isDurationShort = timeline.totalDuration > 0 && timeline.totalDuration < 30;
  const isDurationLong = timeline.totalDuration > 60;
  const queuePct =
    queueProgress && queueProgress.total > 0
      ? Math.round((queueProgress.current / queueProgress.total) * 100)
      : 0;

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Timeline &amp; Pratinjau
          </h1>
          <p className="text-sm text-zinc-400 tabular-nums">
            <span className="text-zinc-200">{storyboard.title}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {timeline.totalDuration.toFixed(1)} dtk
              {timeline.hasAllAudio ? '' : ' (est.)'}
            </span>
            <span aria-hidden="true"> · </span>
            <span>jeda {DIALOGUE_GAP_SEC}d</span>
            <span aria-hidden="true"> · </span>
            <span className={timeline.hasAllAudio ? 'text-emerald-400' : 'text-zinc-400'}>
              {timeline.cachedCount}/{timeline.totalLines} suara siap
            </span>
          </p>
          {(isDurationShort || isDurationLong) && (
            <div className="inline-flex items-center gap-1.5 pt-1 text-xs text-amber-300/90">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isDurationLong
                  ? `Durasi (${timeline.totalDuration.toFixed(1)} dtk) di atas target ideal 60 detik.`
                  : `Durasi (${timeline.totalDuration.toFixed(1)} dtk) masih di bawah 30 detik.`}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(onUndo || onRedo) && (
            <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#14171C] p-1">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Urungkan (Ctrl+Z)"
                aria-label="Urungkan perubahan"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/[0.08] disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Ulangi (Ctrl+Y)"
                aria-label="Ulangi perubahan"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/[0.08] disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={handleAddScene}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#14171C] px-4 text-[13px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.06] cursor-pointer"
          >
            <Plus className="h-4 w-4 text-zinc-400" />
            <span>Tambah Adegan</span>
          </button>
        </div>
      </div>

      {/* Persistent Stage Blocking Control (1-click lock + apply to all scenes) */}
      {characters.length > 0 && (
        <StageSlotsControl
          compact
          characters={characters}
          stageSlots={effectiveStageSlots}
          onChangeStageSlots={handleUpdateStageSlots}
          hasStoryboard={true}
          onApplyToAllScenes={handleApplyStageSlotsAllScenes}
        />
      )}

      {/* Main Split Workspace: Wide Director Stage gets balanced 50/50 split */}
      <div
        className={`grid gap-6 ${
          previewMode === 'director'
            ? 'lg:grid-cols-[minmax(0,50fr)_minmax(0,50fr)]'
            : 'lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)]'
        } lg:items-start`}
      >
        {/* LEFT COLUMN: Compact Voice Bar + Clean Scene & Screenplay Rows */}
        <div className="min-w-0 space-y-5">
          {/* Compact Generate Semua Suara Bar */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#14171C] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {isQueueRunning ? (
                  <button
                    type="button"
                    onClick={() => queueManagerRef.current.abort()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-[13px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Hentikan Antrean</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleGenerateBatchQuotaSaver}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#6366F1] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Generate Semua Suara</span>
                    </button>
                    <select
                      aria-label="Mode hemat kuota TTS"
                      value={batchStrategy}
                      onChange={(e) => setBatchStrategy(e.target.value as BatchStrategy)}
                      className="h-10 rounded-xl border border-white/[0.08] bg-[#0E1115] px-3 text-[12.5px] text-zinc-200 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                    >
                      <option value="by-speaker" className="bg-[#0E1115]">
                        Hemat: 1 Req / Karakter
                      </option>
                      <option value="multi-speaker-pair" className="bg-[#0E1115]">
                        Hemat: Multi-Speaker
                      </option>
                    </select>
                  </>
                )}
              </div>

              {!isQueueRunning && (
                <button
                  type="button"
                  onClick={handleGenerateAllTts}
                  title={`Antre satu per satu dengan jeda aman ${RPM_SAFE_DELAY_SEC} detik (3 RPM)`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200 cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Antre 1/1 (21d)</span>
                </button>
              )}
            </div>

            {/* Active Queue Progress */}
            {isQueueRunning && queueProgress && (
              <div role="status" aria-live="polite" className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-zinc-200">
                    {queueProgress.cooldownRemainingSec && queueProgress.cooldownRemainingSec > 0 ? (
                      <Clock className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#818CF8]" />
                    )}
                    <span>{queueProgress.statusMessage}</span>
                  </span>
                  <span className="font-mono tabular-nums text-zinc-400">
                    {queueProgress.current}/{queueProgress.total} ({queuePct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E1115]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      queueProgress.cooldownRemainingSec && queueProgress.cooldownRemainingSec > 0
                        ? 'bg-amber-400'
                        : 'bg-[#6366F1]'
                    }`}
                    style={{
                      width: `${
                        queueProgress.cooldownRemainingSec && queueProgress.cooldownRemainingSec > 0
                          ? Math.round(
                              ((RPM_SAFE_DELAY_SEC - queueProgress.cooldownRemainingSec) /
                                RPM_SAFE_DELAY_SEC) *
                                100,
                            )
                          : queuePct
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Recent batch split tweak links */}
            {batchArtifacts.length > 0 && !isQueueRunning && (
              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-zinc-500">
                  <Scissors className="h-3.5 w-3.5" />
                  <span>Rapikan potongan:</span>
                </span>
                {batchArtifacts.map((art) => (
                  <button
                    key={art.group.id}
                    type="button"
                    onClick={() => setActiveSplitArtifact(art)}
                    className="rounded-lg border border-white/[0.08] bg-[#0E1115] px-2.5 py-1 text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                  >
                    {art.group.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scene List */}
          <div className="space-y-4">
            {timeline.scenes.map((compScene) => {
              const {scene, index: sIdx, startTime: sceneStart} = compScene;
              const isRegenerating = regeneratingSceneIds.includes(scene.id);
              const isEditingPrompt = Boolean(editingPromptSceneIds[scene.id]);
              const isActiveOnCanvas =
                currentTime >= compScene.startTime && currentTime <= compScene.endTime;

              return (
                <article
                  key={scene.id}
                  className={`overflow-hidden rounded-2xl border bg-[#14171C] transition-colors ${
                    isActiveOnCanvas ? 'border-[#6366F1]/50' : 'border-white/[0.08]'
                  }`}
                >
                  {/* Scene Header */}
                  <div className="flex flex-col gap-3.5 border-b border-white/[0.06] px-5 py-4 sm:flex-row sm:items-start">
                    <button
                      type="button"
                      onClick={() => handleSeek(sceneStart)}
                      title="Lompat pratinjau ke adegan ini"
                      className="relative aspect-[9/16] w-[52px] shrink-0 overflow-hidden rounded-xl bg-[#0E1115] ring-1 ring-white/[0.08] transition-all hover:ring-[#6366F1] cursor-pointer"
                    >
                      {scene.backgroundUrl ? (
                        <img
                          src={scene.backgroundUrl}
                          alt={`Adegan ${sIdx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center font-mono text-[10px] text-zinc-600">
                          S{sIdx + 1}
                        </div>
                      )}
                      {isRegenerating && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                          <Loader2 className="h-4 w-4 animate-spin text-[#818CF8]" />
                        </div>
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSeek(sceneStart)}
                          className="inline-flex items-center gap-2 text-left cursor-pointer"
                        >
                          <span className="text-[13.5px] font-semibold text-zinc-100">
                            Adegan {String(sIdx + 1).padStart(2, '0')}
                          </span>
                          <span aria-hidden="true" className="text-zinc-600">
                            ·
                          </span>
                          <span className="font-mono text-[11.5px] tabular-nums text-zinc-400">
                            {formatTimecode(compScene.startTime)} – {formatTimecode(compScene.endTime)}
                          </span>
                        </button>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Animasi kamera adegan ${sIdx + 1}`}
                            value={scene.cameraMotion}
                            onChange={(e) =>
                              updateScene(scene.id, (prev) => ({
                                ...prev,
                                cameraMotion: e.target.value as CameraMotion,
                              }))
                            }
                            className="h-8 rounded-xl border border-white/[0.08] bg-[#0E1115] px-2.5 text-[11.5px] text-zinc-200 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                          >
                            {CAMERA_MOTION_OPTIONS.map((cam) => (
                              <option key={cam.value} value={cam.value} className="bg-[#0E1115]">
                                {cam.label}
                              </option>
                            ))}
                          </select>

                          <input
                            ref={(el) => {
                              sceneUploadRefs.current[scene.id] = el;
                            }}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                            onChange={(e) => handleSceneFileUpload(scene.id, e)}
                            className="sr-only"
                          />

                          <button
                            type="button"
                            onClick={() => sceneUploadRefs.current[scene.id]?.click()}
                            title="Ganti latar dengan gambar sendiri"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-[#0E1115] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                          >
                            <Upload className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setEditingPromptSceneIds((prev) => ({
                                ...prev,
                                [scene.id]: !prev[scene.id],
                              }))
                            }
                            title="Ubah prompt latar SVG"
                            className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                              isEditingPrompt
                                ? 'border-[#6366F1]/50 bg-[#6366F1]/15 text-indigo-200'
                                : 'border-white/[0.08] bg-[#0E1115] text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Latar</span>
                          </button>

                          {storyboard.scenes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteScene(scene.id)}
                              title="Hapus adegan"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expandable Background Prompt & Sitcom Presets */}
                      {isEditingPrompt && (
                        <div className="space-y-2.5">
                          <SitcomBgControls
                            scene={scene}
                            isBusy={isRegenerating}
                            loadingPresetId={loadingPresetByScene[scene.id] || null}
                            missingPreset={missingPresetByScene[scene.id] || null}
                            showMoodStrip={true}
                            onSelectPreset={(presetId) =>
                              void handleSelectSitcomPreset(scene.id, presetId)
                            }
                            onUploadFile={(file, presetIdOverride) => {
                              setMissingPresetByScene((prev) => ({
                                ...prev,
                                [scene.id]: null,
                              }));
                              onUploadSceneBg(scene.id, file, presetIdOverride);
                            }}
                            onChangeMood={(mood) =>
                              onUpdateSitcomAppearance(scene.id, {sitcomMood: mood})
                            }
                            onToggleProps={(showProps) =>
                              onUpdateSitcomAppearance(scene.id, {sitcomShowProps: showProps})
                            }
                            onUploadError={(msg) => onNotify('error', 'Upload SVG gagal', msg)}
                          />
                          <div className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#0E1115] p-3 sm:flex-row sm:items-end">
                            <div className="flex-1">
                              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                                Prompt latar AI SVG (alternatif)
                              </label>
                              <textarea
                                rows={2}
                                value={scene.backgroundPrompt}
                                onChange={(e) =>
                                  updateScene(scene.id, (prev) => ({
                                    ...prev,
                                    backgroundPrompt: e.target.value,
                                  }))
                                }
                                className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-xs text-zinc-200 focus:border-[#6366F1] focus:outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={isRegenerating}
                              onClick={() => onRegenerateSceneBg(scene)}
                              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#6366F1] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#5558E6] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              {isRegenerating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              <span>Regen Latar</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Compact Cast Placement Chips */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {scene.charactersInScene.map((placement, pIdx) => (
                          <div
                            key={`${scene.id}-char-${pIdx}`}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0E1115] px-2.5 py-1"
                          >
                            <select
                              value={placement.characterId}
                              aria-label="Pilih karakter di adegan"
                              onChange={(e) =>
                                updateScene(scene.id, (prev) => ({
                                  ...prev,
                                  charactersInScene: prev.charactersInScene.map((item, idx) =>
                                    idx === pIdx
                                      ? {...item, characterId: e.target.value}
                                      : item,
                                  ),
                                }))
                              }
                              className="bg-transparent text-[11.5px] font-medium text-zinc-200 focus:outline-none cursor-pointer"
                            >
                              {characters.map((c) => (
                                <option key={c.id} value={c.id} className="bg-[#0E1115]">
                                  {c.name || 'Karakter'}
                                </option>
                              ))}
                            </select>
                            <span className="text-zinc-700">/</span>
                            <select
                              value={placement.position}
                              aria-label="Posisi karakter"
                              onChange={(e) =>
                                updateScene(scene.id, (prev) => ({
                                  ...prev,
                                  charactersInScene: prev.charactersInScene.map((item, idx) =>
                                    idx === pIdx
                                      ? {...item, position: e.target.value as CharacterPosition}
                                      : item,
                                  ),
                                }))
                              }
                              className="bg-transparent text-[11px] text-zinc-400 focus:outline-none cursor-pointer"
                            >
                              {(['left', 'center', 'right'] as CharacterPosition[]).map((pos) => (
                                <option key={pos} value={pos} className="bg-[#0E1115]">
                                  {POSITION_LABELS[pos]}
                                </option>
                              ))}
                            </select>
                            {scene.charactersInScene.length > 1 && (
                              <button
                                type="button"
                                aria-label="Keluarkan karakter dari adegan"
                                onClick={() =>
                                  updateScene(scene.id, (prev) => ({
                                    ...prev,
                                    charactersInScene: prev.charactersInScene.filter(
                                      (_, idx) => idx !== pIdx,
                                    ),
                                  }))
                                }
                                className="text-zinc-500 hover:text-rose-300 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ))}

                        {scene.charactersInScene.length < 3 && characters.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleAddCharToScene(scene.id)}
                            className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11.5px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200 cursor-pointer"
                          >
                            <UserPlus className="h-3 w-3" />
                            <span>Cast</span>
                          </button>
                        )}
                      </div>

                      {/* Always-visible quick Mood & Props strip when scene uses a Sitcom SVG (and editor panel is collapsed) */}
                      {!isEditingPrompt && Boolean(getSceneSitcomSvgText(scene)) && (
                        <SitcomMoodPropsStrip
                          scene={scene}
                          onChangeMood={(mood) =>
                            onUpdateSitcomAppearance(scene.id, {sitcomMood: mood})
                          }
                          onToggleProps={(showProps) =>
                            onUpdateSitcomAppearance(scene.id, {sitcomShowProps: showProps})
                          }
                        />
                      )}
                    </div>
                  </div>

                  {/* Screenplay-Style Dialogue Rows */}
                  <div className="divide-y divide-white/[0.06]">
                    {compScene.lines.map((compLine, lIdx) => {
                      const {line, speaker, duration, hasAudio} = compLine;
                      const cachedEntry = audioCacheRef.current.get(compLine.cacheKey);
                      const isLineActive =
                        currentTime >= compLine.startTime && currentTime <= compLine.endTime;
                      const isBusy =
                        busyLineId === line.id || queueProgress?.currentLineId === line.id;
                      const isLinePlaying = playingLineId === line.id;
                      const isRecordingThis = recordingLineId === line.id;
                      const isExpanded = Boolean(expandedLineIds[line.id]);
                      const flippedCount = line.flippedCharacterIds?.length || 0;
                      const initial = (speaker?.name?.trim() || '?').slice(0, 1).toUpperCase();

                      return (
                        <div
                          key={line.id}
                          className={`px-5 py-4 transition-colors ${
                            isLineActive ? 'bg-[#6366F1]/[0.07]' : 'bg-[#14171C]'
                          }`}
                        >
                          {/* Hidden per-line manual audio upload input */}
                          {speaker && (
                            <input
                              ref={(el) => {
                                lineAudioUploadRefs.current[line.id] = el;
                              }}
                              type="file"
                              accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm,audio/mp4,.mp3,.wav,.ogg,.m4a,.webm"
                              onChange={(e) => handleUploadLineAudio(line, speaker, e)}
                              className="sr-only"
                            />
                          )}

                          <div className="flex items-start gap-3">
                            {/* Speaker Avatar */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLineId(line.id);
                                handleSeek(compLine.startTime);
                              }}
                              title={`Lompat & arahkan kamera ke baris ${speaker?.name || 'Karakter'}`}
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0E1115] text-xs font-semibold text-zinc-200 ring-1 transition-all cursor-pointer ${
                                isLineActive ? 'ring-[#6366F1]' : 'ring-white/[0.1]'
                              }`}
                            >
                              {speaker?.avatarDataUrl ? (
                                <img
                                  src={speaker.avatarDataUrl}
                                  alt={speaker.name || 'Karakter'}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span>{initial}</span>
                              )}
                            </button>

                            {/* Screenplay Content */}
                            <div className="min-w-0 flex-1 space-y-2.5">
                              {/* Top Line: Speaker + Status + Compact Action Icons */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <select
                                    aria-label="Pembicara dialog"
                                    value={line.speakerId}
                                    onChange={(e) =>
                                      handleUpdateLine(scene.id, line.id, {
                                        speakerId: e.target.value,
                                      })
                                    }
                                    className="rounded-lg bg-transparent py-0.5 text-[13px] font-semibold text-zinc-100 focus:bg-[#0E1115] focus:outline-none cursor-pointer"
                                  >
                                    {characters.map((c) => (
                                      <option key={c.id} value={c.id} className="bg-[#0E1115]">
                                        {c.name || 'Karakter'}
                                      </option>
                                    ))}
                                  </select>

                                  <span
                                    className={`font-mono text-[11px] tabular-nums ${
                                      hasAudio ? 'text-emerald-400' : 'text-zinc-500'
                                    }`}
                                  >
                                    {hasAudio
                                      ? cachedEntry?.sourceType === 'upload'
                                        ? 'Upload'
                                        : cachedEntry?.sourceType === 'mic'
                                          ? 'Mic'
                                          : cachedEntry?.sourceType === 'batch'
                                            ? 'Siap'
                                            : 'Cache'
                                      : 'Est.'}{' '}
                                    · {duration.toFixed(1)}d
                                  </span>

                                  {flippedCount > 0 && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-[#6366F1]/15 px-1.5 py-0.5 text-[10.5px] font-medium text-indigo-300">
                                      <FlipHorizontal2 className="h-2.5 w-2.5" />
                                      <span>Flip</span>
                                    </span>
                                  )}

                                  <select
                                    aria-label={`Shot kamera baris ${lIdx + 1}`}
                                    title="Smart Camera Director shot"
                                    value={
                                      line.cameraShot === 'snap-close'
                                        ? 'extreme-closeup'
                                        : line.cameraShot || 'wide'
                                    }
                                    onChange={(e) => {
                                      setSelectedLineId(line.id);
                                      handleUpdateLine(scene.id, line.id, {
                                        cameraShot: e.target.value as CameraShot,
                                        virtualCamera: undefined,
                                      });
                                    }}
                                    className="h-6 rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 text-[11px] font-medium text-zinc-300 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                                  >
                                    {CAMERA_SHOT_OPTIONS.map((shot) => (
                                      <option
                                        key={shot.value}
                                        value={shot.value}
                                        className="bg-[#0E1115]"
                                      >
                                        {shot.label}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label={`Transisi kamera baris ${lIdx + 1}`}
                                    title="Ritme transisi kamera (Hard Cut / Whip / Glide)"
                                    value={line.cameraCut || 'whip'}
                                    onChange={(e) => {
                                      setSelectedLineId(line.id);
                                      handleUpdateLine(scene.id, line.id, {
                                        cameraCut: e.target.value as CameraCut,
                                        virtualCamera: line.virtualCamera?.isCustomCamera
                                          ? {
                                              ...line.virtualCamera,
                                              transition: e.target.value as CameraCut,
                                            }
                                          : undefined,
                                      });
                                    }}
                                    className="h-6 rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 text-[11px] font-medium text-zinc-300 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                                  >
                                    {CAMERA_CUT_OPTIONS.map((cutOpt) => (
                                      <option
                                        key={cutOpt.value}
                                        value={cutOpt.value}
                                        className="bg-[#0E1115]"
                                      >
                                        {cutOpt.label}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label={`Gestur baris ${lIdx + 1}`}
                                    title="Gestur tubuh 2-ruas (14 pilihan)"
                                    value={line.gesture || 'explain'}
                                    onChange={(e) => {
                                      setSelectedLineId(line.id);
                                      handleUpdateLine(scene.id, line.id, {
                                        gesture: e.target.value as CharacterGesture,
                                      });
                                    }}
                                    className="h-6 rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 text-[11px] font-medium text-indigo-200 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                                  >
                                    {GESTURE_OPTIONS.map((g) => (
                                      <option
                                        key={g.value}
                                        value={g.value}
                                        className="bg-[#0E1115]"
                                      >
                                        {g.label}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label={`Ekspresi baris ${lIdx + 1}`}
                                    title="Ekspresi wajah & stiker kartun otomatis (10 pilihan)"
                                    value={
                                      parseWayangEmotion(line.emotionStyle) === 'neutral'
                                        ? ''
                                        : parseWayangEmotion(line.emotionStyle)
                                    }
                                    onChange={(e) => {
                                      const picked = EMOTION_OPTIONS.find(
                                        (opt) => opt.value === e.target.value,
                                      );
                                      setSelectedLineId(line.id);
                                      handleUpdateLine(scene.id, line.id, {
                                        emotionStyle: picked ? picked.styleText : 'natural and expressive',
                                      });
                                    }}
                                    className="h-6 rounded-lg border border-white/[0.08] bg-[#0E1115] px-2 text-[11px] font-medium text-amber-200 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                                  >
                                    <option value="" className="bg-[#0E1115]">
                                      Ekspresi (Netral)
                                    </option>
                                    {EMOTION_OPTIONS.map((em) => (
                                      <option
                                        key={em.value}
                                        value={em.value}
                                        className="bg-[#0E1115]"
                                      >
                                        {em.label}
                                      </option>
                                    ))}
                                  </select>

                                  {line.virtualCamera?.isCustomCamera && (
                                    <span
                                      title="Posisi/zoom kamera disesuaikan manual di panggung sutradara"
                                      className="inline-flex items-center rounded-md bg-cyan-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-cyan-300"
                                    >
                                      Kustom
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1">
                                  {speaker && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isQueueRunning || Boolean(busyLineId && !isBusy)}
                                        onClick={() => handlePlaySingleLine(line, speaker)}
                                        title={isLinePlaying ? 'Hentikan suara' : 'Putar baris ini'}
                                        className={`inline-flex h-8 w-8 items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-40 ${
                                          isLinePlaying
                                            ? 'bg-[#6366F1] text-white'
                                            : 'bg-[#0E1115] text-zinc-300 ring-1 ring-white/[0.08] hover:bg-white/[0.06]'
                                        }`}
                                      >
                                        {isBusy && !isLinePlaying ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : isLinePlaying ? (
                                          <Square className="h-3 w-3 fill-current" />
                                        ) : (
                                          <Volume2 className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          isQueueRunning ||
                                          Boolean(busyLineId) ||
                                          Boolean(recordingLineId)
                                        }
                                        onClick={() => handleRegenerateLine(line, speaker)}
                                        title="Re-generate suara baris ini"
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40 cursor-pointer"
                                      >
                                        <RefreshCw
                                          className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`}
                                        />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          isQueueRunning ||
                                          Boolean(busyLineId) ||
                                          Boolean(recordingLineId)
                                        }
                                        onClick={() => lineAudioUploadRefs.current[line.id]?.click()}
                                        title="Upload audio manual (hemat kuota)"
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40 cursor-pointer"
                                      >
                                        <FileAudio className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isQueueRunning || Boolean(busyLineId)}
                                        onClick={() => handleToggleMicRecord(line, speaker)}
                                        title={
                                          isRecordingThis
                                            ? 'Hentikan rekaman mikrofon'
                                            : 'Rekam suara dari mikrofon'
                                        }
                                        className={`inline-flex h-8 items-center justify-center gap-1 rounded-xl px-2 transition-colors disabled:opacity-40 cursor-pointer ${
                                          isRecordingThis
                                            ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                                            : 'bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08] hover:bg-rose-500/15 hover:text-rose-300'
                                        }`}
                                      >
                                        {isRecordingThis ? (
                                          <>
                                            <Square className="h-2.5 w-2.5 fill-current" />
                                            <span className="font-mono text-[11px] tabular-nums">
                                              {recordingSeconds}s
                                            </span>
                                          </>
                                        ) : (
                                          <Mic className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    </>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedLineIds((prev) => ({
                                        ...prev,
                                        [line.id]: !prev[line.id],
                                      }))
                                    }
                                    title="Atur gestur, emosi, flip horizontal & teks TTS"
                                    className={`inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                                      isExpanded
                                        ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-[#6366F1]/40'
                                        : 'bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08] hover:bg-white/[0.06] hover:text-zinc-200'
                                    }`}
                                  >
                                    <span>Detail</span>
                                    {isExpanded ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLine(scene.id, line.id)}
                                    aria-label="Hapus baris dialog"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Clean Primary Dialogue Input */}
                              <textarea
                                rows={2}
                                value={line.displayText}
                                aria-label="Teks dialog"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  handleUpdateLine(scene.id, line.id, {displayText: val});
                                }}
                                className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#0E1115] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-[#6366F1] focus:outline-none"
                              />

                              {/* Expandable Advanced Row Controls */}
                              {isExpanded && (
                                <div className="space-y-3 rounded-xl border border-white/[0.06] bg-[#0E1115] p-3.5">
                                  <div>
                                    <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                                      Teks baca TTS (mendukung tag seperti &lt;laugh&gt;, &lt;sigh&gt;)
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={line.text}
                                      onChange={(e) =>
                                        handleUpdateLine(scene.id, line.id, {text: e.target.value})
                                      }
                                      className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 font-mono text-xs leading-relaxed text-zinc-200 focus:border-[#6366F1] focus:outline-none"
                                    />
                                  </div>

                                  <div className="grid gap-2.5 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                                        Gaya emosi suara
                                      </label>
                                      <input
                                        type="text"
                                        value={line.emotionStyle}
                                        onChange={(e) =>
                                          handleUpdateLine(scene.id, line.id, {
                                            emotionStyle: e.target.value,
                                          })
                                        }
                                        placeholder="misal: excited, curious"
                                        className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-[#6366F1] focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                                        Gestur karakter
                                      </label>
                                      <select
                                        value={line.gesture || 'explain'}
                                        onChange={(e) =>
                                          handleUpdateLine(scene.id, line.id, {
                                            gesture: e.target.value as CharacterGesture,
                                          })
                                        }
                                        className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 text-xs text-zinc-200 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                                      >
                                        {GESTURE_OPTIONS.map((g) => (
                                          <option key={g.value} value={g.value} className="bg-[#0E1115]">
                                            {g.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    {/* Flip Horizontal toggles per character */}
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                                      <span className="inline-flex items-center gap-1 text-zinc-500 mr-0.5">
                                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                                        <span>Flip:</span>
                                      </span>
                                      {scene.charactersInScene.map((placement) => {
                                        const ch = charById.get(placement.characterId);
                                        if (!ch) return null;
                                        const isFlipped = Boolean(
                                          line.flippedCharacterIds?.includes(ch.id),
                                        );
                                        return (
                                          <button
                                            key={`${line.id}-flip-${ch.id}`}
                                            type="button"
                                            onClick={() =>
                                              handleToggleFlipCharacter(scene.id, line.id, ch.id)
                                            }
                                            aria-pressed={isFlipped}
                                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                                              isFlipped
                                                ? 'bg-[#6366F1] text-white'
                                                : 'border border-white/[0.08] bg-[#14171C] text-zinc-400 hover:text-zinc-200'
                                            }`}
                                          >
                                            <span>{ch.name || 'Karakter'}</span>
                                            {isFlipped && (
                                              <span className="text-[10px] font-mono opacity-85">
                                                ON
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {/* Reorder buttons */}
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={lIdx === 0}
                                        onClick={() => handleMoveLine(scene.id, lIdx, -1)}
                                        aria-label="Geser baris ke atas"
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#14171C] text-zinc-400 hover:text-zinc-100 disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={lIdx === compScene.lines.length - 1}
                                        onClick={() => handleMoveLine(scene.id, lIdx, 1)}
                                        aria-label="Geser baris ke bawah"
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#14171C] text-zinc-400 hover:text-zinc-100 disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    <div className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => handleAddLine(scene.id)}
                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-zinc-400 transition-colors hover:text-zinc-100 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Tambah baris dialog</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* RIGHT COLUMN: Sticky Wide Director Stage / 9:16 Live Preview */}
        <div className="space-y-3 lg:sticky lg:top-24">
          <VideoCanvasRenderer
            storyboard={storyboard}
            characters={characters}
            timeline={timeline}
            currentTime={currentTime}
            isPlaying={isPlaying}
            enableParticles={exportSettings?.enableParticles ?? true}
            previewQuality={exportSettings?.previewQuality ?? 'balanced'}
            subtitlePosition={exportSettings?.subtitlePosition ?? 'bottom'}
            subtitleHighlight={exportSettings?.subtitleHighlight}
            viewMode={previewMode}
            onChangeViewMode={setPreviewMode}
            selectedLineId={selectedLineId}
            onTogglePlay={handleTogglePlay}
            onReset={handleReset}
            onSeek={handleSeek}
            onUpdateCharacterPlacement={handleUpdateCharacterPlacement}
            onLockCharacterToAllScenes={handleLockCharacterToAllScenes}
            onUpdateLineVirtualCamera={handleUpdateLineVirtualCamera}
            onResetLineCamera={handleResetLineCamera}
          />
          <p className="px-1 text-center text-xs leading-relaxed text-zinc-500">
            Audio otomatis tersimpan di IndexedDB browser agar hemat kuota saat diedit ulang.
          </p>
        </div>
      </div>

      {/* Consistent Bottom Navigation Bar */}
      <div className="flex flex-col-reverse gap-3 border-t border-white/[0.06] pt-6 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onGoToStory}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#14171C] px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Cerita</span>
        </button>
        <button
          type="button"
          onClick={onGoToExport}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-5 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
        >
          <span>Lanjut ke Export</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Interactive Silence-Split Adjustment Modal */}
      {activeSplitArtifact && (
        <BatchSplitModal
          artifact={activeSplitArtifact}
          onApply={(slices) => {
            commitBatchSlices(activeSplitArtifact, slices);
            setActiveSplitArtifact(null);
            onNotify(
              'success',
              'Potongan audio disimpan',
              `${slices.length} klip dialog berhasil diperbarui di cache IndexedDB.`,
            );
          }}
          onClose={() => setActiveSplitArtifact(null)}
        />
      )}
    </section>
  );
}
