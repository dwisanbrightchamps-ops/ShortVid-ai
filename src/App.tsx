import {useCallback, useEffect, useRef, useState} from 'react';
import {Plus, RotateCcw, ArrowRight} from 'lucide-react';
import type {
  AiProviderSettings,
  Character,
  CharacterPosition,
  DialogueLine,
  ExportSettings,
  ProjectStoryboard,
  Scene,
  SitcomMood,
  SitcomPresetId,
  StoryConfig,
  StudioStep,
  ToastMessage,
  ToastType,
} from './types/studio';
import {createBlankCharacter, createSampleCharacters} from './data/voices';
import {DEFAULT_STORY_CONFIG} from './data/storyPresets';
import {
  DEFAULT_EXPORT_SETTINGS,
  loadAiProviderSettings,
  loadCharacters,
  loadCustomApiKey,
  loadExportSettings,
  loadStoryboard,
  loadStoryConfig,
  saveAiProviderSettings,
  saveCharacters,
  saveCustomApiKey,
  saveExportSettings,
  saveStoryboard,
  saveStoryConfig,
} from './utils/storage';
import {fetchServerHealth, requestCharacterVoicePreview} from './utils/ttsClient';
import {delayMs} from './utils/storyClient';
import {
  generateKurzgesagtPuppet,
  generateStoryboardAndScript,
  generateSvgBackground,
} from './services/aiProvider';
import {createFallbackGradientSvgDataUrl} from './utils/svgHelper';
import {
  buildSitcomPreviewDataUrl,
  extractSitcomSvgTextFromDataUrl,
  fetchSitcomPreset,
  isSitcomSvgMarkup,
  sanitizeSitcomSvgForStorage,
  type SitcomPresetOption,
} from './utils/sitcomSvgHelper';
import {decodeGeminiAudio, playAudioBuffer, stopActiveAudio} from './utils/audioHelper';
import {
  deleteProjectAudioFromDb,
  hydrateAudioCacheFromDb,
  persistAudioEntryToDb,
} from './utils/audioCacheDb';
import {
  createProject,
  deleteProject,
  duplicateProject,
  ensureActiveProjectMigrated,
  listProjects,
  loadProject,
  renameProject,
  saveProject,
  setActiveProjectId,
  type ProjectSummary,
} from './utils/projectStoreDb';
import {useStoryboardHistory} from './hooks/useStoryboardHistory';
import {getLineCacheKey, type CachedAudioEntry} from './utils/timelineBuilder';
import {downloadProjectJson, parseImportedProjectJson} from './utils/projectBackup';
import {applyStageSlotsToScenes, resolveEffectiveStageSlots} from './utils/stageBlocking';
import {StudioHeader} from './components/StudioHeader';
import {CharacterCard} from './components/CharacterCard';
import {StoryWorldStage} from './components/StoryWorldStage';
import {DirectorTimelineStage} from './components/DirectorTimelineStage';
import {StudioExportStage} from './components/StudioExportStage';
import {ApiSettingsModal} from './components/ApiSettingsModal';
import {ProjectLibraryModal} from './components/ProjectLibraryModal';
import {ToastContainer} from './components/ToastContainer';

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as {name?: string}).name === 'AbortError')
  );
}

interface GenerationProgress {
  phase: 'script' | 'backgrounds';
  message: string;
  current: number;
  total: number;
}

export default function App() {
  const [currentStep, setCurrentStep] = useState<StudioStep>(1);
  const [characters, setCharacters] = useState<Character[]>(() => loadCharacters());
  const [storyConfig, setStoryConfig] = useState<StoryConfig>(() => loadStoryConfig());
  const [storyboard, setStoryboard] = useState<ProjectStoryboard | null>(() => loadStoryboard());
  const [exportSettings, setExportSettings] = useState<ExportSettings>(() =>
    loadExportSettings(),
  );
  const [customApiKey, setCustomApiKey] = useState<string>(() => loadCustomApiKey());
  const [aiSettings, setAiSettings] = useState<AiProviderSettings>(() =>
    loadAiProviderSettings(),
  );
  const [hasServerKey, setHasServerKey] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Multi-project local library state (100% browser IndexedDB)
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(null);
  const [activeProjectName, setActiveProjectName] = useState<string>('Proyek Utama');
  const [projectSummaries, setProjectSummaries] = useState<ProjectSummary[]>([]);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [projectsReady, setProjectsReady] = useState(false);
  const projectCreatedAtRef = useRef<number>(Date.now());
  const history = useStoryboardHistory();

  // Audio playback state (shared across Stage 1 character preview & Stage 2 line preview)
  const [loadingCharId, setLoadingCharId] = useState<string | null>(null);
  const [playingCharId, setPlayingCharId] = useState<string | null>(null);
  const [loadingLineId, setLoadingLineId] = useState<string | null>(null);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [audioDurations, setAudioDurations] = useState<Record<string, number>>({});

  // Story & SVG generation state
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);
  const [regeneratingSceneIds, setRegeneratingSceneIds] = useState<string[]>([]);
  const [generatingPuppetIds, setGeneratingPuppetIds] = useState<string[]>([]);
  const storyAbortRef = useRef<AbortController | null>(null);
  const puppetAbortRefs = useRef<Map<string, AbortController>>(new Map());

  // Shared in-memory TTS AudioBuffer cache across Stages 2, 3, and 4
  const audioCacheRef = useRef<Map<string, CachedAudioEntry>>(new Map());
  const [audioCacheVersion, setAudioCacheVersion] = useState(0);
  const bumpAudioCache = useCallback(() => {
    setAudioCacheVersion((v) => v + 1);
  }, []);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      type: ToastType,
      title: string,
      message?: string,
      options?: {actionLabel?: string; onAction?: () => void; durationMs?: number},
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const next: ToastMessage = {
        id,
        type,
        title,
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setToasts((prev) => [...prev.slice(-3), next]);

      const timeout = window.setTimeout(() => {
        dismissToast(id);
      }, options?.durationMs ?? (type === 'error' ? 7500 : 4500));
      toastTimersRef.current.set(id, timeout);
    },
    [dismissToast],
  );

  // Keep latest state in a ref for reliable flush on tab close / unload
  const latestStateRef = useRef({
    characters,
    storyConfig,
    storyboard,
    exportSettings,
    aiSettings,
    activeProjectId,
    activeProjectName,
  });
  latestStateRef.current = {
    characters,
    storyConfig,
    storyboard,
    exportSettings,
    aiSettings,
    activeProjectId,
    activeProjectName,
  };

  // Debounced localStorage persistence (prevents sync JSON.stringify stutter during edits/drags)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveCharacters(characters);
      saveStoryConfig(storyConfig);
      saveStoryboard(storyboard);
      saveExportSettings(exportSettings);
      saveAiProviderSettings(aiSettings);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [characters, storyConfig, storyboard, exportSettings, aiSettings]);

  // Flush pending state synchronously on beforeunload/pagehide
  useEffect(() => {
    const flushNow = () => {
      const s = latestStateRef.current;
      saveCharacters(s.characters);
      saveStoryConfig(s.storyConfig);
      saveStoryboard(s.storyboard);
      saveExportSettings(s.exportSettings);
      saveAiProviderSettings(s.aiSettings);
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
    };
  }, []);

  // Auto-save active project to IndexedDB (debounced 600ms) after initial migration
  useEffect(() => {
    if (!projectsReady || !activeProjectId) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      void saveProject({
        id: activeProjectId,
        name: activeProjectName,
        createdAt: projectCreatedAtRef.current,
        updatedAt: now,
        characters,
        storyConfig,
        storyboard,
        exportSettings,
      }).then(() => {
        void listProjects().then(setProjectSummaries);
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    projectsReady,
    activeProjectId,
    activeProjectName,
    characters,
    storyConfig,
    storyboard,
    exportSettings,
  ]);

  // Check server-side Gemini API key availability on mount
  useEffect(() => {
    let active = true;
    fetchServerHealth().then((health) => {
      if (active) {
        setHasServerKey(health.hasServerKey);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Initialize local multi-project library & hydrate scoped IndexedDB audio cache on mount
  useEffect(() => {
    let active = true;
    ensureActiveProjectMigrated()
      .then(async ({project, summaries}) => {
        if (!active) return;
        setProjectSummaries(summaries);
        if (project) {
          setActiveProjectIdState(project.id);
          setActiveProjectName(project.name);
          projectCreatedAtRef.current = project.createdAt;
          setCharacters(project.characters);
          setStoryConfig(project.storyConfig);
          setStoryboard(project.storyboard);
          setExportSettings({
            ...DEFAULT_EXPORT_SETTINGS,
            ...project.exportSettings,
          });
        }
        setProjectsReady(true);

        const restored = await hydrateAudioCacheFromDb(
          audioCacheRef.current,
          project?.id,
        );
        if (active && restored > 0) {
          bumpAudioCache();
          pushToast(
            'info',
            'Cache audio dipulihkan',
            `${restored} klip audio dimuat dari penyimpanan IndexedDB (hemat kuota TTS).`,
            {durationMs: 4000},
          );
        }
      })
      .catch(() => {
        if (active) {
          setProjectsReady(true);
          void hydrateAudioCacheFromDb(audioCacheRef.current).then((restored) => {
            if (active && restored > 0) bumpAudioCache();
          });
        }
      });
    return () => {
      active = false;
    };
  }, [bumpAudioCache, pushToast]);

  // Clean up audio, timers, and in-flight AI requests on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    const puppetAborts = puppetAbortRefs.current;
    return () => {
      stopActiveAudio();
      storyAbortRef.current?.abort();
      puppetAborts.forEach((ctrl) => ctrl.abort());
      puppetAborts.clear();
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const handleStopVoice = useCallback(() => {
    stopActiveAudio();
    setPlayingCharId(null);
    setPlayingLineId(null);
  }, []);

  const handleSelectStep = (step: StudioStep) => {
    if (playingCharId || playingLineId) {
      handleStopVoice();
    }
    setCurrentStep(step);
  };

  // --- Stage 1: Cast & Voices handlers ---
  const handleAddCharacter = () => {
    const newChar = createBlankCharacter(characters.length);
    setCharacters((prev) => [...prev, newChar]);
    pushToast(
      'success',
      'Karakter baru ditambahkan',
      `${newChar.name} siap diatur foto, sifat, dan suaranya.`,
    );
  };

  const handleLoadSamples = () => {
    const samples = createSampleCharacters();
    setCharacters((prev) => {
      if (prev.length === 0) return samples;
      const existingIds = new Set(prev.map((c) => c.id));
      const toAdd = samples
        .filter((s) => !existingIds.has(s.id))
        .concat(
          samples
            .filter((s) => existingIds.has(s.id))
            .map((s) => ({
              ...s,
              id: `${s.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            })),
        );
      return [...prev, ...toAdd.slice(0, 2)];
    });
    pushToast(
      'success',
      'Karakter contoh dimuat',
      'Nadia (Kore) dan Raka (Puck) telah ditambahkan ke Gudang Karakter.',
    );
  };

  const handleUpdateCharacter = (id: string, patch: Partial<Character>) => {
    setCharacters((prev) =>
      prev.map((char) => (char.id === id ? {...char, ...patch} : char)),
    );
  };

  const handleDeleteCharacter = (id: string) => {
    const index = characters.findIndex((c) => c.id === id);
    if (index === -1) return;
    const removed = characters[index];

    if (playingCharId === id) {
      handleStopVoice();
    }
    setCharacters((prev) => prev.filter((c) => c.id !== id));

    pushToast(
      'info',
      `${removed.name.trim() || 'Karakter'} dihapus`,
      'Anda dapat memulihkannya kembali jika terhapus tidak sengaja.',
      {
        actionLabel: 'Urungkan',
        durationMs: 6500,
        onAction: () => {
          setCharacters((prev) => {
            const copy = [...prev];
            const insertAt = Math.min(index, copy.length);
            copy.splice(insertAt, 0, removed);
            return copy;
          });
        },
      },
    );
  };

  const handleTestVoice = async (character: Character) => {
    if (loadingCharId || loadingLineId) return;
    handleStopVoice();
    setLoadingCharId(character.id);

    try {
      const result = await requestCharacterVoicePreview(character);
      const audioBuffer = await decodeGeminiAudio(result.audioBase64, result.mimeType);

      setAudioDurations((prev) => ({
        ...prev,
        [character.id]: audioBuffer.duration,
      }));
      if (result.fallbackUsed) {
        pushToast(
          'info',
          'Memakai model fallback gratis',
          `Model utama sedang padat/429, suara dibuat dengan ${result.model}.`,
          {durationMs: 4500},
        );
      }
      setLoadingCharId(null);
      setPlayingCharId(character.id);

      await playAudioBuffer(audioBuffer, () => {
        setPlayingCharId((current) => (current === character.id ? null : current));
      });
    } catch (error) {
      setLoadingCharId(null);
      setPlayingCharId(null);
      const message =
        error instanceof Error
          ? error.message
          : 'Terjadi kesalahan saat memutar suara Gemini TTS.';
      pushToast('error', 'Tes suara gagal', message);
    }
  };

  const handleGeneratePuppet = async (character: Character) => {
    if (generatingPuppetIds.includes(character.id)) return;
    const controller = new AbortController();
    puppetAbortRefs.current.set(character.id, controller);
    setGeneratingPuppetIds((prev) => [...prev, character.id]);

    try {
      const rig = await generateKurzgesagtPuppet(character, {
        settings: aiSettings,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      handleUpdateCharacter(character.id, {
        animationMode: 'kurzgesagt-puppet',
        puppetRig: rig,
      });
      pushToast(
        'success',
        `Avatar ${character.name.trim() || 'Karakter'} siap!`,
        'Preset warna, rambut, baju, dan aksesoris berhasil diisi. Klik Atur Detail untuk edit manual.',
      );
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        pushToast('info', 'Generate Puppet dibatalkan', 'Permintaan AI dihentikan oleh pengguna.');
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal menghasilkan boneka vektor Kurzgesagt.';
      pushToast('error', 'Generate Puppet gagal', message);
    } finally {
      if (puppetAbortRefs.current.get(character.id) === controller) {
        puppetAbortRefs.current.delete(character.id);
      }
      setGeneratingPuppetIds((prev) => prev.filter((id) => id !== character.id));
    }
  };

  const handleCancelGeneratePuppet = (characterId: string) => {
    const controller = puppetAbortRefs.current.get(characterId);
    if (controller) {
      controller.abort();
      puppetAbortRefs.current.delete(characterId);
    }
  };

  // --- Stage 2: Story & World handlers ---
  const handleUpdateStoryConfig = (patch: Partial<StoryConfig>) => {
    setStoryConfig((prev) => ({...prev, ...patch}));
  };

  const handleUpdateStoryboardTitle = (title: string) => {
    setStoryboard((prev) => (prev ? {...prev, title} : null));
  };

  const handleUpdateScene = (sceneId: string, patch: Partial<Scene>) => {
    setStoryboard((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        scenes: prev.scenes.map((scene) =>
          scene.id === sceneId ? {...scene, ...patch} : scene,
        ),
      };
    });
  };

  const handleGenerateStory = async () => {
    if (isGeneratingStory) return;

    if (characters.length === 0) {
      pushToast(
        'error',
        'Karakter belum ada',
        'Tambahkan minimal 1 karakter di Tahap 1 (Cast & Voices) terlebih dahulu.',
      );
      return;
    }

    if (!storyConfig.topic.trim()) {
      pushToast(
        'error',
        'Ide cerita masih kosong',
        'Isi ide cerita atau pilih salah satu tombol ide cepat terlebih dahulu.',
      );
      return;
    }

    if (
      storyConfig.backgroundMode === 'single' &&
      !storyConfig.singleBackgroundPrompt.trim()
    ) {
      pushToast(
        'error',
        'Prompt background kosong',
        'Isi deskripsi background utama untuk Mode B atau beralih ke Mode A (Otomatis).',
      );
      return;
    }

    if (
      storyConfig.backgroundMode === 'upload' &&
      !storyConfig.uploadedBackgroundDataUrl
    ) {
      pushToast(
        'error',
        'Gambar background belum dipilih',
        'Unggah file PNG/JPG/WebP terlebih dahulu untuk Mode C.',
      );
      return;
    }

    handleStopVoice();
    storyAbortRef.current?.abort();
    const controller = new AbortController();
    storyAbortRef.current = controller;

    setIsGeneratingStory(true);
    setGenerationProgress({
      phase: 'script',
      message:
        aiSettings.provider === 'ollama'
          ? `Menulis naskah via Ollama (${aiSettings.ollamaModel || 'lokal'})...`
          : 'Menulis naskah & storyboard...',
      current: 0,
      total: 1,
    });

    try {
      const draft = await generateStoryboardAndScript(characters, storyConfig, {
        settings: aiSettings,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      // Mode C: apply uploaded background immediately to all scenes
      if (storyConfig.backgroundMode === 'upload' && storyConfig.uploadedBackgroundDataUrl) {
        const maybeSvg = extractSitcomSvgTextFromDataUrl(
          storyConfig.uploadedBackgroundDataUrl,
        );
        const sanitizedSitcom =
          maybeSvg && isSitcomSvgMarkup(maybeSvg)
            ? sanitizeSitcomSvgForStorage(maybeSvg)
            : null;
        const previewUrl = sanitizedSitcom
          ? buildSitcomPreviewDataUrl(sanitizedSitcom, 'pagi', true) ||
            storyConfig.uploadedBackgroundDataUrl
          : storyConfig.uploadedBackgroundDataUrl;
        const applied: ProjectStoryboard = {
          ...draft,
          scenes: draft.scenes.map((scene) => ({
            ...scene,
            backgroundUrl: previewUrl,
            backgroundSource: 'upload',
            sitcomSvgText: sanitizedSitcom,
            sitcomMood: sanitizedSitcom ? 'pagi' : undefined,
            sitcomShowProps: sanitizedSitcom ? true : undefined,
            sitcomPresetId: null,
          })),
        };
        setStoryboard(applied);
        pushToast(
          'success',
          'Naskah & Storyboard siap!',
          `"${applied.title}" dibuat dengan ${applied.scenes.length} adegan menggunakan gambar latar unggahan Anda.`,
        );
        return;
      }

      // Show script immediately while SVG backgrounds generate sequentially
      setStoryboard({
        ...draft,
        scenes: draft.scenes.map((scene) => ({
          ...scene,
          backgroundUrl: null,
          backgroundSource: 'ai-svg',
        })),
      });

      // Deduplicate unique prompts to conserve Free Tier quota
      const uniquePrompts: string[] = [];
      const seenKeys = new Set<string>();
      for (const scene of draft.scenes) {
        const key =
          storyConfig.backgroundMode === 'single'
            ? storyConfig.singleBackgroundPrompt.trim().toLowerCase()
            : scene.backgroundPrompt.trim().toLowerCase();
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniquePrompts.push(
            storyConfig.backgroundMode === 'single'
              ? storyConfig.singleBackgroundPrompt.trim()
              : scene.backgroundPrompt.trim(),
          );
        }
      }

      const bgCache = new Map<string, string>();
      let fallbackCount = 0;

      for (let i = 0; i < uniquePrompts.length; i += 1) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const promptText = uniquePrompts[i];
        const key = promptText.toLowerCase();

        setGenerationProgress({
          phase: 'backgrounds',
          message: `Membuat background adegan ${i + 1}/${uniquePrompts.length}...`,
          current: i,
          total: uniquePrompts.length,
        });

        try {
          const result = await generateSvgBackground(promptText, storyConfig.visualVibe, {
            settings: aiSettings,
            signal: controller.signal,
          });
          bgCache.set(key, result.dataUrl);
        } catch (bgError) {
          if (isAbortError(bgError) || controller.signal.aborted) {
            throw bgError;
          }
          fallbackCount += 1;
          bgCache.set(
            key,
            createFallbackGradientSvgDataUrl(storyConfig.visualVibe, promptText),
          );
        }

        // Apply newly generated background to all matching scenes progressively
        setStoryboard((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            scenes: prev.scenes.map((scene) => {
              const sceneKey =
                storyConfig.backgroundMode === 'single'
                  ? storyConfig.singleBackgroundPrompt.trim().toLowerCase()
                  : scene.backgroundPrompt.trim().toLowerCase();
              const cachedUrl = bgCache.get(sceneKey);
              if (!cachedUrl) return scene;
              return {
                ...scene,
                backgroundUrl: cachedUrl,
                backgroundSource: 'ai-svg',
              };
            }),
          };
        });

        setGenerationProgress({
          phase: 'backgrounds',
          message: `Membuat background adegan ${i + 1}/${uniquePrompts.length}...`,
          current: i + 1,
          total: uniquePrompts.length,
        });

        // Cooldown between unique SVG generations (shorter for local Ollama)
        if (i < uniquePrompts.length - 1) {
          await delayMs(aiSettings.provider === 'ollama' ? 150 : 800);
        }
      }

      if (fallbackCount > 0) {
        pushToast(
          'info',
          'Storyboard selesai dengan latar cadangan',
          `${fallbackCount} latar SVG memakai gradasi cadangan karena server sibuk/kuota terbatas. Anda dapat klik Regen pada adegan tersebut.`,
        );
      } else {
        pushToast(
          'success',
          'Naskah & Storyboard selesai!',
          `"${draft.title}" siap dengan ${draft.scenes.length} adegan dan ${uniquePrompts.length} background SVG unik.`,
        );
      }
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        pushToast('info', 'Proses dibatalkan', 'Pembuatan naskah/background dihentikan.');
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal menghasilkan naskah & storyboard.';
      pushToast('error', 'Proses gagal', message);
    } finally {
      if (storyAbortRef.current === controller) {
        storyAbortRef.current = null;
      }
      setIsGeneratingStory(false);
      setGenerationProgress(null);
    }
  };

  const handleCancelGenerateStory = () => {
    storyAbortRef.current?.abort();
  };

  const handleRegenerateSceneBg = async (scene: Scene) => {
    if (regeneratingSceneIds.includes(scene.id)) return;
    setRegeneratingSceneIds((prev) => [...prev, scene.id]);

    try {
      const vibe = storyboard?.visualVibe || storyConfig.visualVibe;
      const result = await generateSvgBackground(scene.backgroundPrompt, vibe, {
        settings: aiSettings,
      });
      handleUpdateScene(scene.id, {
        backgroundUrl: result.dataUrl,
        backgroundSource: 'ai-svg',
        sitcomSvgText: null,
        sitcomPresetId: null,
      });
      pushToast(
        'success',
        'Background diperbarui',
        'Ilustrasi SVG baru berhasil dibuat untuk adegan ini.',
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Gagal membuat ulang background SVG.';
      pushToast('error', 'Regenerate gagal', message);
    } finally {
      setRegeneratingSceneIds((prev) => prev.filter((id) => id !== scene.id));
    }
  };

  const handleUploadSceneBg = async (
    sceneId: string,
    file: File,
    presetIdOverride?: SitcomPresetId,
  ) => {
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (isSvg) {
      try {
        const rawText = await file.text();
        if (isSitcomSvgMarkup(rawText)) {
          const sanitized = sanitizeSitcomSvgForStorage(rawText);
          if (!sanitized) {
            pushToast('error', 'SVG tidak valid', 'File SVG sitkom tidak dapat dibaca.');
            return;
          }
          setStoryboard((prev) => {
            if (!prev) return null;
            return {
              ...prev,
              scenes: prev.scenes.map((scene) => {
                if (scene.id !== sceneId) return scene;
                const mood: SitcomMood = scene.sitcomMood || 'pagi';
                const showProps = scene.sitcomShowProps !== false;
                const previewUrl =
                  buildSitcomPreviewDataUrl(sanitized, mood, showProps) ||
                  scene.backgroundUrl;
                return {
                  ...scene,
                  backgroundUrl: previewUrl,
                  backgroundSource: presetIdOverride ? 'sitcom-preset' : 'upload',
                  sitcomSvgText: sanitized,
                  sitcomMood: mood,
                  sitcomShowProps: showProps,
                  sitcomPresetId: presetIdOverride ?? null,
                };
              }),
            };
          });
          pushToast(
            'success',
            'Latar Sitkom SVG aktif!',
            `${file.name} terdeteksi dengan layer suasana & properti. Gunakan sakelar Pagi/Sore/Malam/Hujan.`,
          );
          return;
        }
      } catch {
        pushToast('error', 'Upload gagal', 'Tidak dapat membaca file SVG tersebut.');
        return;
      }
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleUpdateScene(sceneId, {
          backgroundUrl: reader.result,
          backgroundSource: 'upload',
          sitcomSvgText: null,
          sitcomPresetId: null,
        });
        pushToast(
          'success',
          'Background adegan diganti',
          `${file.name} diterapkan pada adegan ini.`,
        );
      }
    };
    reader.onerror = () => {
      pushToast('error', 'Upload gagal', 'Tidak dapat membaca file gambar tersebut.');
    };
    reader.readAsDataURL(file);
  };

  const handleApplySitcomPreset = async (
    sceneId: string,
    presetId: SitcomPresetId,
  ): Promise<
    | {ok: true; preset: SitcomPresetOption}
    | {ok: false; preset: SitcomPresetOption; reason: string}
  > => {
    const result = await fetchSitcomPreset(presetId);
    if (!result.ok) {
      pushToast(
        'info',
        `Preset ${result.preset.label} belum tersedia`,
        `${result.reason} Anda bisa langsung meng-upload file .svg secara manual.`,
        {durationMs: 5500},
      );
      return result;
    }

    setStoryboard((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const mood: SitcomMood = scene.sitcomMood || 'pagi';
          const showProps = scene.sitcomShowProps !== false;
          const previewUrl =
            buildSitcomPreviewDataUrl(result.svgText, mood, showProps) ||
            scene.backgroundUrl;
          return {
            ...scene,
            backgroundUrl: previewUrl,
            backgroundSource: 'sitcom-preset',
            sitcomSvgText: result.svgText,
            sitcomMood: mood,
            sitcomShowProps: showProps,
            sitcomPresetId: result.preset.id,
          };
        }),
      };
    });

    pushToast(
      'success',
      `Preset ${result.preset.label} aktif`,
      'Gunakan sakelar Suasana & Properti untuk mengubah atmosfer adegan.',
    );
    return {ok: true, preset: result.preset};
  };

  const handleUpdateSitcomAppearance = (
    sceneId: string,
    patch: {sitcomMood?: SitcomMood; sitcomShowProps?: boolean},
  ) => {
    setStoryboard((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const nextMood: SitcomMood = patch.sitcomMood ?? scene.sitcomMood ?? 'pagi';
          const nextShowProps =
            patch.sitcomShowProps !== undefined
              ? patch.sitcomShowProps
              : scene.sitcomShowProps !== false;
          const previewUrl = scene.sitcomSvgText
            ? buildSitcomPreviewDataUrl(scene.sitcomSvgText, nextMood, nextShowProps) ||
              scene.backgroundUrl
            : scene.backgroundUrl;
          return {
            ...scene,
            sitcomMood: nextMood,
            sitcomShowProps: nextShowProps,
            backgroundUrl: previewUrl,
          };
        }),
      };
    });
  };

  const handlePreviewLineVoice = async (line: DialogueLine, speaker: Character) => {
    if (loadingCharId || loadingLineId) return;
    handleStopVoice();
    setLoadingLineId(line.id);

    try {
      const customStyle = line.emotionStyle
        ? `${speaker.speakingStyle || 'natural'}, ${line.emotionStyle}`
        : speaker.speakingStyle;
      const result = await requestCharacterVoicePreview({
        ...speaker,
        speakingStyle: customStyle,
        customTestLine: line.text,
      });
      const audioBuffer = await decodeGeminiAudio(result.audioBase64, result.mimeType);

      // Save straight into shared AudioBuffer cache + IndexedDB for instant reuse in Stage 3!
      const cacheKey = getLineCacheKey(line, speaker);
      const entry: CachedAudioEntry = {
        cacheKey,
        buffer: audioBuffer,
        duration: audioBuffer.duration,
        mimeType: result.mimeType,
        createdAt: Date.now(),
        sourceModel: result.model,
        sourceType: 'tts',
      };
      audioCacheRef.current.set(cacheKey, entry);
      void persistAudioEntryToDb(entry, activeProjectId || undefined).catch(() => {});
      bumpAudioCache();

      if (result.fallbackUsed) {
        pushToast(
          'info',
          'Memakai model fallback gratis',
          `Model utama sedang padat/429, dialog dibuat dengan ${result.model}.`,
          {durationMs: 4500},
        );
      }

      setLoadingLineId(null);
      setPlayingLineId(line.id);

      await playAudioBuffer(audioBuffer, () => {
        setPlayingLineId((current) => (current === line.id ? null : current));
      });
    } catch (error) {
      setLoadingLineId(null);
      setPlayingLineId(null);
      const message =
        error instanceof Error ? error.message : 'Gagal memutar pratinjau dialog.';
      pushToast('error', 'Tes suara dialog gagal', message);
    }
  };

  // --- API Settings handlers ---
  const handleSaveApiKey = (key: string) => {
    setCustomApiKey(key);
    saveCustomApiKey(key);
    pushToast(
      'success',
      key ? 'Custom API Key disimpan' : 'Kembali ke API Key bawaan',
      key
        ? 'Permintaan Gemini kini memakai kuota Custom API Key pribadi Anda.'
        : 'Permintaan Gemini akan kembali menggunakan environment server.',
    );
  };

  const handleClearApiKey = () => {
    setCustomApiKey('');
    saveCustomApiKey('');
    pushToast(
      'info',
      'Custom API Key dihapus',
      'Studio kembali menggunakan API key bawaan environment server.',
    );
  };

  const handleSaveAiSettings = (next: AiProviderSettings) => {
    setAiSettings(next);
    saveAiProviderSettings(next);
    pushToast(
      'success',
      'Pengaturan AI disimpan',
      next.provider === 'ollama'
        ? `Otak: Ollama Lokal (${next.ollamaModel || 'belum dipilih'}) · Suara: Gemini TTS.`
        : 'Otak: Gemini Cloud · Suara: Gemini TTS.',
    );
  };

  const handlePatchAiSettings = (patch: Partial<AiProviderSettings>) => {
    setAiSettings((prev) => ({...prev, ...patch}));
  };

  // --- Project JSON Export / Import handlers ---
  const handleExportProjectJson = () => {
    try {
      const fileName = downloadProjectJson({
        characters,
        storyConfig,
        storyboard,
        exportSettings,
      });
      pushToast(
        'success',
        'Proyek disimpan ke JSON',
        `File ${fileName} berhasil diunduh.`,
      );
    } catch {
      pushToast(
        'error',
        'Gagal mengekspor JSON',
        'Terjadi kendala saat membuat file cadangan proyek.',
      );
    }
  };

  const handleImportProjectJson = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedProjectJson(text);
      handleStopVoice();
      audioCacheRef.current.clear();
      bumpAudioCache();

      history.clearHistory();
      setCharacters(imported.characters);
      setStoryConfig(imported.storyConfig);
      setStoryboard(imported.storyboard);
      setExportSettings(imported.exportSettings);

      pushToast(
        'success',
        'Proyek berhasil dimuat',
        `${imported.characters.length} karakter${imported.storyboard ? ` · ${imported.storyboard.scenes.length} adegan` : ''} dipulihkan dari ${file.name}.`,
      );
    } catch (error) {
      pushToast(
        'error',
        'Import JSON gagal',
        error instanceof Error ? error.message : 'File proyek tidak dapat dibaca.',
      );
    }
  };

  // --- Multi-project local library handlers (IndexedDB) ---
  const flushCurrentProjectToDb = async () => {
    if (!activeProjectId) return;
    await saveProject({
      id: activeProjectId,
      name: activeProjectName,
      createdAt: projectCreatedAtRef.current,
      updatedAt: Date.now(),
      characters,
      storyConfig,
      storyboard,
      exportSettings,
    });
  };

  const handleSelectProject = async (id: string) => {
    if (id === activeProjectId) return;
    handleStopVoice();
    await flushCurrentProjectToDb();
    const target = await loadProject(id);
    if (!target) {
      pushToast('error', 'Proyek tidak ditemukan', 'Data proyek mungkin telah dihapus.');
      return;
    }
    setActiveProjectId(target.id);
    setActiveProjectIdState(target.id);
    setActiveProjectName(target.name);
    projectCreatedAtRef.current = target.createdAt;
    history.clearHistory();
    setCharacters(target.characters);
    setStoryConfig(target.storyConfig);
    setStoryboard(target.storyboard);
    setExportSettings({...DEFAULT_EXPORT_SETTINGS, ...target.exportSettings});

    audioCacheRef.current.clear();
    await hydrateAudioCacheFromDb(audioCacheRef.current, target.id);
    bumpAudioCache();

    setProjectSummaries(await listProjects());
    setCurrentStep(target.storyboard ? 3 : 1);
    pushToast('info', `Proyek aktif: ${target.name}`, 'Audio & storyboard lokal dimuat.');
  };

  const handleCreateProject = async (name: string) => {
    handleStopVoice();
    await flushCurrentProjectToDb();
    const created = await createProject(name);
    setActiveProjectId(created.id);
    setActiveProjectIdState(created.id);
    setActiveProjectName(created.name);
    projectCreatedAtRef.current = created.createdAt;
    history.clearHistory();
    setCharacters(created.characters);
    setStoryConfig(created.storyConfig);
    setStoryboard(created.storyboard);
    setExportSettings({...DEFAULT_EXPORT_SETTINGS, ...created.exportSettings});

    audioCacheRef.current.clear();
    bumpAudioCache();

    setProjectSummaries(await listProjects());
    setIsLibraryOpen(false);
    setCurrentStep(1);
    pushToast('success', 'Proyek baru dibuat', `"${created.name}" siap digunakan.`);
  };

  const handleDuplicateProject = async (id: string) => {
    await flushCurrentProjectToDb();
    const copy = await duplicateProject(id);
    if (!copy) return;
    setProjectSummaries(await listProjects());
    pushToast('success', 'Proyek diduplikat', `"${copy.name}" ditambahkan ke pustaka.`);
  };

  const handleRenameProject = async (id: string, nextName: string) => {
    const updated = await renameProject(id, nextName);
    if (!updated) return;
    if (id === activeProjectId) {
      setActiveProjectName(updated.name);
    }
    setProjectSummaries(await listProjects());
    pushToast('success', 'Nama proyek diperbarui', `Sekarang bernama "${updated.name}".`);
  };

  const handleDeleteProject = async (id: string) => {
    if (projectSummaries.length <= 1) return;
    await deleteProject(id);
    await deleteProjectAudioFromDb(id);
    const remaining = await listProjects();
    setProjectSummaries(remaining);
    if (id === activeProjectId && remaining[0]) {
      const fallback = await loadProject(remaining[0].id);
      if (fallback) {
        setActiveProjectId(fallback.id);
        setActiveProjectIdState(fallback.id);
        setActiveProjectName(fallback.name);
        projectCreatedAtRef.current = fallback.createdAt;
        history.clearHistory();
        setCharacters(fallback.characters);
        setStoryConfig(fallback.storyConfig);
        setStoryboard(fallback.storyboard);
        setExportSettings({...DEFAULT_EXPORT_SETTINGS, ...fallback.exportSettings});
        audioCacheRef.current.clear();
        await hydrateAudioCacheFromDb(audioCacheRef.current, fallback.id);
        bumpAudioCache();
      }
    }
    pushToast('info', 'Proyek dihapus', 'Data proyek dan klip audio terkait telah dibersihkan.');
  };

  const handleUpdateStoryboardWithHistory = useCallback(
    (updater: (prev: ProjectStoryboard) => ProjectStoryboard) => {
      const current = latestStateRef.current.storyboard;
      if (!current) return;
      history.pushSnapshot(current);
      setStoryboard((prev) => (prev ? updater(prev) : null));
    },
    [history],
  );

  const handleUndoStoryboard = useCallback(() => {
    const prev = history.undo(latestStateRef.current.storyboard);
    if (!prev) return;
    setStoryboard(prev);
    pushToast('info', 'Perubahan diurungkan', undefined, {durationMs: 1800});
  }, [history, pushToast]);

  const handleRedoStoryboard = useCallback(() => {
    const next = history.redo(latestStateRef.current.storyboard);
    if (!next) return;
    setStoryboard(next);
    pushToast('info', 'Perubahan diulangi', undefined, {durationMs: 1800});
  }, [history, pushToast]);

  const handleResetProject = () => {
    handleStopVoice();
    audioCacheRef.current.clear();
    bumpAudioCache();
    history.clearHistory();
    setCharacters(createSampleCharacters());
    setStoryConfig(DEFAULT_STORY_CONFIG);
    setStoryboard(null);
    setExportSettings(DEFAULT_EXPORT_SETTINGS);
    setCurrentStep(1);
    pushToast(
      'info',
      'Proyek direset',
      'Proyek kembali ke pengaturan awal dengan 2 karakter contoh.',
    );
  };

  return (
    <div id="top" className="flex min-h-screen flex-col bg-[#0B0D10] text-zinc-100">
      <StudioHeader
        currentStep={currentStep}
        onSelectStep={handleSelectStep}
        hasCustomKey={Boolean(customApiKey)}
        hasServerKey={hasServerKey}
        aiSettings={aiSettings}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenProjectLibrary={() => {
          void listProjects().then(setProjectSummaries);
          setIsLibraryOpen(true);
        }}
        activeProjectName={activeProjectName}
        onExportJson={handleExportProjectJson}
        onImportJson={handleImportProjectJson}
        onResetProject={handleResetProject}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {currentStep === 1 ? (
          <section className="mx-auto max-w-5xl space-y-6">
            {/* Clean Stage 1 Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
                  Karakter &amp; Suara
                </h1>
                <p className="text-sm text-zinc-400">
                  Atur pemeran, gaya animasi, dan suara untuk video pendek vertikal 9:16 Anda.
                </p>
              </div>

              <button
                type="button"
                onClick={handleLoadSamples}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Muat Contoh</span>
              </button>
            </div>

            {/* Clean 3-Column Character Grid + Dashed Add Card */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {characters.map((character, index) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  index={index}
                  isLoadingAudio={loadingCharId === character.id}
                  isPlayingAudio={playingCharId === character.id}
                  isGeneratingPuppet={generatingPuppetIds.includes(character.id)}
                  lastDurationSec={audioDurations[character.id]}
                  onChange={handleUpdateCharacter}
                  onDelete={handleDeleteCharacter}
                  onTestVoice={handleTestVoice}
                  onStopVoice={handleStopVoice}
                  onGeneratePuppet={handleGeneratePuppet}
                  onCancelGeneratePuppet={handleCancelGeneratePuppet}
                  onUploadError={(msg) => pushToast('error', 'Upload foto gagal', msg)}
                  onUploadSuccess={(fileName) =>
                    fileName.startsWith('Wayang Rig Terdeteksi')
                      ? pushToast(
                          'success',
                          'Wayang Rig Terdeteksi (Sendi & Lip-Sync Aktif)',
                          fileName.replace(/^Wayang Rig Terdeteksi[^·]*·\s*/i, ''),
                        )
                      : pushToast(
                          'success',
                          'Foto karakter diperbarui',
                          `${fileName} siap ditampilkan di video nanti.`,
                        )
                  }
                />
              ))}

              {/* Dashed Add Character Card */}
              <button
                type="button"
                onClick={handleAddCharacter}
                className="group flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.14] bg-[#14171C]/50 p-6 text-center transition-colors hover:border-[#6366F1]/60 hover:bg-[#14171C] cursor-pointer"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0E1115] text-zinc-400 ring-1 ring-white/[0.08] transition-colors group-hover:bg-[#6366F1]/15 group-hover:text-[#818CF8]">
                  <Plus className="h-5 w-5" />
                </span>
                <div className="space-y-0.5">
                  <span className="block text-sm font-medium text-zinc-200 group-hover:text-white">
                    + Tambah Karakter
                  </span>
                  <span className="block text-xs text-zinc-500">
                    Buat pemeran &amp; pilih suara baru
                  </span>
                </div>
              </button>
            </div>

            {/* Consistent Bottom Navigation Bar */}
            <div className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-6">
              <p className="text-xs text-zinc-500">
                {characters.length} karakter · tersimpan otomatis di browser
              </p>
              <button
                type="button"
                onClick={() => handleSelectStep(2)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-5 text-sm font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
              >
                <span>Lanjut ke Cerita</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        ) : currentStep === 2 ? (
          <StoryWorldStage
            characters={characters}
            config={storyConfig}
            storyboard={storyboard}
            isGenerating={isGeneratingStory}
            progress={generationProgress}
            isLocalOllama={aiSettings.provider === 'ollama'}
            ollamaModelName={aiSettings.ollamaModel}
            regeneratingSceneIds={regeneratingSceneIds}
            loadingLineId={loadingLineId}
            playingLineId={playingLineId}
            onChangeConfig={handleUpdateStoryConfig}
            onGenerate={handleGenerateStory}
            onCancelGenerate={handleCancelGenerateStory}
            onUpdateStoryboardTitle={handleUpdateStoryboardTitle}
            onUpdateScene={handleUpdateScene}
            onRegenerateSceneBg={handleRegenerateSceneBg}
            onUploadSceneBg={handleUploadSceneBg}
            onApplySitcomPreset={handleApplySitcomPreset}
            onUpdateSitcomAppearance={handleUpdateSitcomAppearance}
            onPreviewLineVoice={handlePreviewLineVoice}
            onStopLineVoice={handleStopVoice}
            onGoToCast={() => handleSelectStep(1)}
            onGoToTimeline={() => handleSelectStep(3)}
            onUploadError={(msg) => pushToast('error', 'Upload background gagal', msg)}
            onApplyStageSlotsToAllScenes={(nextSlots) => {
              const resolved = resolveEffectiveStageSlots(characters, nextSlots);
              setStoryConfig((prev) => ({...prev, stageSlots: resolved}));
              setStoryboard((prev) =>
                prev
                  ? {
                      ...prev,
                      stageSlots: resolved,
                      scenes: applyStageSlotsToScenes(
                        prev.scenes,
                        characters,
                        resolved,
                        true,
                      ),
                    }
                  : null,
              );
              pushToast(
                'success',
                'Posisi panggung dikunci',
                'Slot karakter diterapkan konsisten ke semua scene.',
              );
            }}
          />
        ) : currentStep === 3 ? (
          <DirectorTimelineStage
            characters={characters}
            storyboard={storyboard}
            audioCacheRef={audioCacheRef}
            audioCacheVersion={audioCacheVersion}
            exportSettings={exportSettings}
            stageSlots={storyConfig.stageSlots}
            onChangeStageSlots={(nextSlots) =>
              setStoryConfig((prev) => ({...prev, stageSlots: nextSlots}))
            }
            onAudioCacheUpdated={bumpAudioCache}
            onUpdateStoryboard={handleUpdateStoryboardWithHistory}
            activeProjectId={activeProjectId || undefined}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={handleUndoStoryboard}
            onRedo={handleRedoStoryboard}
            onRegenerateSceneBg={handleRegenerateSceneBg}
            onUploadSceneBg={handleUploadSceneBg}
            onApplySitcomPreset={handleApplySitcomPreset}
            onUpdateSitcomAppearance={handleUpdateSitcomAppearance}
            regeneratingSceneIds={regeneratingSceneIds}
            onGoToStory={() => handleSelectStep(2)}
            onGoToExport={() => handleSelectStep(4)}
            onNotify={(type, title, message) => pushToast(type, title, message)}
          />
        ) : (
          <StudioExportStage
            characters={characters}
            storyboard={storyboard}
            audioCacheRef={audioCacheRef}
            audioCacheVersion={audioCacheVersion}
            settings={exportSettings}
            aiSettings={aiSettings}
            onChangeSettings={(patch) =>
              setExportSettings((prev) => ({...prev, ...patch}))
            }
            onChangeAiSettings={handlePatchAiSettings}
            onGoToTimeline={() => handleSelectStep(3)}
            onGoToStory={() => handleSelectStep(2)}
            onNotify={(type, title, message) => pushToast(type, title, message)}
          />
        )}
      </main>

      <footer className="border-t border-white/[0.06] py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-zinc-500 sm:px-6 lg:px-8">
          <span>ShortCast Studio</span>
          <span>Video pendek vertikal 9:16 · 30–60 detik</span>
        </div>
      </footer>

      <ApiSettingsModal
        isOpen={isSettingsOpen}
        hasServerKey={hasServerKey}
        currentCustomKey={customApiKey}
        aiSettings={aiSettings}
        onSaveKey={handleSaveApiKey}
        onClearKey={handleClearApiKey}
        onSaveAiSettings={handleSaveAiSettings}
        onNotify={(type, title, message) => pushToast(type, title, message)}
        onClose={() => setIsSettingsOpen(false)}
      />

      <ProjectLibraryModal
        isOpen={isLibraryOpen}
        projects={projectSummaries}
        activeProjectId={activeProjectId}
        onClose={() => setIsLibraryOpen(false)}
        onSelectProject={(id) => void handleSelectProject(id)}
        onCreateProject={(name) => void handleCreateProject(name)}
        onDuplicateProject={(id) => void handleDuplicateProject(id)}
        onRenameProject={(id, nextName) => void handleRenameProject(id, nextName)}
        onDeleteProject={(id) => void handleDeleteProject(id)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
