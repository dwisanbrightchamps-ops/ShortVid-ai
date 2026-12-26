import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  Smartphone,
  FlipHorizontal2,
  Lock,
  Crosshair,
  Move,
} from 'lucide-react';
import type {
  Character,
  PreviewQuality,
  ProjectStoryboard,
  SubtitleHighlightColor,
  SubtitlePosition,
  VirtualCameraTarget,
} from '../types/studio';
import {
  formatTimecode,
  getTimelineStateAtTime,
  type ComputedTimeline,
} from '../utils/timelineBuilder';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  hitTestViewfinderHandle,
  isPointInViewfinder,
  renderDirectorWideStage,
  renderFrameAtTime,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type ViewfinderGeometry,
} from '../utils/videoCanvasRenderer';
import {
  clampCameraToStage,
  clampNumber,
  STAGE_CHAR_MAX_SCALE,
  STAGE_CHAR_MAX_X,
  STAGE_CHAR_MAX_Y,
  STAGE_CHAR_MIN_SCALE,
  STAGE_CHAR_MIN_X,
  STAGE_CHAR_MIN_Y,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from '../utils/stageBlocking';
import {loadSvgAsImage} from '../utils/svgHelper';
import {preloadWayangRig} from '../utils/wayangSvgRig';
import {
  getSceneSitcomSvgText,
  preloadSitcomLayers,
  type SitcomBakedLayers,
} from '../utils/sitcomSvgHelper';

export type PreviewViewMode = 'director' | 'portrait';

interface VideoCanvasRendererProps {
  storyboard: ProjectStoryboard;
  characters: Character[];
  timeline: ComputedTimeline;
  currentTime: number;
  isPlaying: boolean;
  enableParticles?: boolean;
  previewQuality?: PreviewQuality;
  subtitlePosition?: SubtitlePosition;
  subtitleHighlight?: SubtitleHighlightColor;
  viewMode?: PreviewViewMode;
  onChangeViewMode?: (mode: PreviewViewMode) => void;
  selectedLineId?: string | null;
  onTogglePlay: () => void;
  onReset: () => void;
  onSeek: (timeSec: number) => void;
  onUpdateCharacterPlacement?: (
    sceneId: string,
    characterId: string,
    patch: {x?: number; y?: number; scale?: number; flipX?: boolean},
  ) => void;
  onLockCharacterToAllScenes?: (
    characterId: string,
    coords: {x: number; y: number; scale: number; flipX: boolean},
  ) => void;
  onUpdateLineVirtualCamera?: (
    sceneId: string,
    lineId: string,
    cam: VirtualCameraTarget,
  ) => void;
  onResetLineCamera?: (sceneId: string, lineId: string) => void;
}

type DragState =
  | {
      kind: 'character';
      sceneId: string;
      characterId: string;
      offsetX: number;
      offsetY: number;
    }
  | {
      kind: 'camera-pan';
      sceneId: string;
      lineId: string;
      startWorldX: number;
      startWorldY: number;
      startCamX: number;
      startCamY: number;
      zoom: number;
      tiltDeg: number;
      shotType: VirtualCameraTarget['shotType'];
      transition: VirtualCameraTarget['transition'];
    }
  | {
      kind: 'camera-zoom';
      sceneId: string;
      lineId: string;
      camX: number;
      camY: number;
      tiltDeg: number;
      shotType: VirtualCameraTarget['shotType'];
      transition: VirtualCameraTarget['transition'];
    };

export function VideoCanvasRenderer({
  storyboard,
  characters,
  timeline,
  currentTime,
  isPlaying,
  enableParticles = true,
  previewQuality = 'balanced',
  subtitlePosition = 'bottom',
  subtitleHighlight,
  viewMode = 'director',
  onChangeViewMode,
  selectedLineId = null,
  onTogglePlay,
  onReset,
  onSeek,
  onUpdateCharacterPlacement,
  onLockCharacterToAllScenes,
  onUpdateLineVirtualCamera,
  onResetLineCamera,
}: VideoCanvasRendererProps) {
  const portraitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const sitcomLayersRef = useRef<Map<string, SitcomBakedLayers>>(new Map());
  const [imageVersion, setImageVersion] = useState(0);

  const [selectedCharId, setSelectedCharId] = useState<string | null>(null);
  const [hoveredCharId, setHoveredCharId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('default');

  // Transient 60fps drag overrides — prevents parent React tree re-renders on every pointermove pixel
  const transientCharRef = useRef<Record<string, {x: number; y: number}> | null>(null);
  const transientCamRef = useRef<VirtualCameraTarget | null>(null);
  const dragRafRef = useRef<number | null>(null);

  const lastHitDataRef = useRef<{
    viewfinder: ViewfinderGeometry | null;
    characterBounds: Array<{
      characterId: string;
      x: number;
      y: number;
      scale: number;
      flipX: boolean;
      bounds: {left: number; right: number; top: number; bottom: number};
    }>;
    sceneId: string | null;
    lineId: string | null;
    shotType: VirtualCameraTarget['shotType'];
    transition: VirtualCameraTarget['transition'];
    isCustomCamera: boolean;
  }>({
    viewfinder: null,
    characterBounds: [],
    sceneId: null,
    lineId: null,
    shotType: 'wide',
    transition: 'whip',
    isCustomCamera: false,
  });

  // Preload all unique background & character avatar images + puppet SVG rigs + Sitcom layers
  useEffect(() => {
    const urls = new Set<string>();
    const sitcomTasks: Array<{
      sceneId: string;
      svgText: string;
      mood: NonNullable<(typeof storyboard.scenes)[number]['sitcomMood']>;
      showProps: boolean;
    }> = [];
    const activeSitcomSceneIds = new Set<string>();

    storyboard.scenes.forEach((s) => {
      if (s.backgroundUrl) urls.add(s.backgroundUrl);
      const sitcomSvg = getSceneSitcomSvgText(s);
      if (sitcomSvg) {
        activeSitcomSceneIds.add(s.id);
        const mood = s.sitcomMood || 'pagi';
        const showProps = s.sitcomShowProps !== false;
        const current = sitcomLayersRef.current.get(s.id);
        if (
          !current ||
          !current.ready ||
          current.mood !== mood ||
          current.showProps !== showProps
        ) {
          sitcomTasks.push({sceneId: s.id, svgText: sitcomSvg, mood, showProps});
        }
      }
    });

    for (const id of Array.from(sitcomLayersRef.current.keys())) {
      if (!activeSitcomSceneIds.has(id)) {
        sitcomLayersRef.current.delete(id);
      }
    }

    characters.forEach((c) => {
      if (c.avatarDataUrl) urls.add(c.avatarDataUrl);
    });

    let cancelled = false;
    const map = imageMapRef.current;
    const toLoad = Array.from(urls).filter((u) => !map.has(u));
    const wayangChars = characters.filter(
      (c) => c.animationMode === 'wayang-svg' && c.wayangSvgText,
    );
    if (toLoad.length === 0 && wayangChars.length === 0 && sitcomTasks.length === 0) {
      return;
    }

    const imagePromises = toLoad.map(async (url) => {
      const img = await loadSvgAsImage(url);
      if (!cancelled) {
        map.set(url, img);
      }
    });
    const wayangPromises = wayangChars.map((char) =>
      char.wayangSvgText ? preloadWayangRig(char.wayangSvgText) : Promise.resolve(null),
    );
    const sitcomPromises = sitcomTasks.map(async (task) => {
      const baked = await preloadSitcomLayers(
        task.svgText,
        task.mood,
        task.showProps,
        CANVAS_HEIGHT,
      );
      if (!cancelled && baked) {
        sitcomLayersRef.current.set(task.sceneId, baked);
      }
    });

    Promise.allSettled([...imagePromises, ...wayangPromises, ...sitcomPromises]).then(
      () => {
        if (!cancelled) {
          setImageVersion((v) => v + 1);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [storyboard, characters]);

  const drawWideFrameNow = useCallback(
    (activeDragKind?: DragState['kind'] | null) => {
      const canvas = wideCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const res = renderDirectorWideStage(ctx, currentTime, {
        timeline,
        storyboard,
        characters,
        imageMap: imageMapRef.current,
        sitcomLayersMap: sitcomLayersRef.current,
        enableParticles,
        previewQuality,
        subtitlePosition,
        subtitleHighlight,
        selectedCharacterId: selectedCharId,
        hoveredCharacterId: hoveredCharId,
        selectedLineId: isPlaying ? null : selectedLineId,
        isDraggingCamera:
          activeDragKind === 'camera-pan' || activeDragKind === 'camera-zoom',
        isDraggingCharacter: activeDragKind === 'character',
        transientCharCoords: transientCharRef.current,
        transientCamera: transientCamRef.current,
      });

      const resolvedLine = res.activeLine;
      lastHitDataRef.current = {
        viewfinder: res.viewfinder,
        characterBounds: res.characterBounds,
        sceneId: res.activeScene?.scene.id || null,
        lineId: resolvedLine?.line.id || null,
        shotType:
          resolvedLine?.line.virtualCamera?.shotType ||
          resolvedLine?.line.cameraShot ||
          'wide',
        transition:
          resolvedLine?.line.virtualCamera?.transition ||
          resolvedLine?.line.cameraCut ||
          'whip',
        isCustomCamera: Boolean(resolvedLine?.line.virtualCamera?.isCustomCamera),
      };
    },
    [
      currentTime,
      timeline,
      storyboard,
      characters,
      enableParticles,
      previewQuality,
      subtitlePosition,
      subtitleHighlight,
      selectedCharId,
      hoveredCharId,
      isPlaying,
      selectedLineId,
    ],
  );

  // Clean up pending drag rAF on unmount
  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
  }, []);

  // Draw deterministic frame for active mode (Wide Director Stage OR Portrait 9:16 Preview)
  useEffect(() => {
    if (viewMode === 'director') {
      drawWideFrameNow(dragState?.kind ?? null);
      return;
    }

    const canvas = portraitCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderFrameAtTime(ctx, currentTime, {
      timeline,
      storyboard,
      characters,
      imageMap: imageMapRef.current,
      sitcomLayersMap: sitcomLayersRef.current,
      enableParticles,
      previewQuality,
      subtitlePosition,
      subtitleHighlight,
    });
  }, [
    viewMode,
    drawWideFrameNow,
    currentTime,
    timeline,
    storyboard,
    characters,
    imageVersion,
    enableParticles,
    previewQuality,
    subtitlePosition,
    subtitleHighlight,
    dragState,
  ]);

  const toStageCoords = useCallback(
    (clientX: number, clientY: number): {x: number; y: number} | null => {
      const canvas = wideCanvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: ((clientX - rect.left) / rect.width) * STAGE_WIDTH,
        y: ((clientY - rect.top) / rect.height) * STAGE_HEIGHT,
      };
    },
    [],
  );

  // Mouse-wheel zoom on Wide Director Stage viewfinder (non-passive so page doesn't scroll)
  useEffect(() => {
    const canvas = wideCanvasRef.current;
    if (viewMode !== 'director' || !canvas || !onUpdateLineVirtualCamera) return;

    const handleWheel = (e: WheelEvent) => {
      const hit = lastHitDataRef.current;
      if (!hit.viewfinder || !hit.sceneId || !hit.lineId) return;
      e.preventDefault();

      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      const next = clampCameraToStage(
        hit.viewfinder.camX,
        hit.viewfinder.camY,
        hit.viewfinder.zoom + delta,
        hit.viewfinder.tiltDeg,
      );
      onUpdateLineVirtualCamera(hit.sceneId, hit.lineId, {
        ...next,
        shotType: hit.shotType,
        transition: hit.transition,
        isCustomCamera: true,
      });
    };

    canvas.addEventListener('wheel', handleWheel, {passive: false});
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [viewMode, onUpdateLineVirtualCamera]);

  const handleWidePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (viewMode !== 'director') return;
    const pt = toStageCoords(e.clientX, e.clientY);
    if (!pt) return;
    const hit = lastHitDataRef.current;

    // Priority 1: Corner zoom handles on 9:16 camera viewfinder
    if (
      hit.viewfinder &&
      hit.sceneId &&
      hit.lineId &&
      onUpdateLineVirtualCamera
    ) {
      const corner = hitTestViewfinderHandle(pt.x, pt.y, hit.viewfinder, 76);
      if (corner) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragState({
          kind: 'camera-zoom',
          sceneId: hit.sceneId,
          lineId: hit.lineId,
          camX: hit.viewfinder.camX,
          camY: hit.viewfinder.camY,
          tiltDeg: hit.viewfinder.tiltDeg,
          shotType: hit.shotType,
          transition: hit.transition,
        });
        return;
      }
    }

    // Priority 2: Characters (check topmost/last drawn first)
    if (hit.sceneId && onUpdateCharacterPlacement) {
      for (let i = hit.characterBounds.length - 1; i >= 0; i -= 1) {
        const entry = hit.characterBounds[i];
        const b = entry.bounds;
        if (
          pt.x >= b.left &&
          pt.x <= b.right &&
          pt.y >= b.top &&
          pt.y <= b.bottom
        ) {
          setSelectedCharId(entry.characterId);
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragState({
            kind: 'character',
            sceneId: hit.sceneId,
            characterId: entry.characterId,
            offsetX: entry.x - pt.x,
            offsetY: entry.y - pt.y,
          });
          return;
        }
      }
    }

    // Priority 3: Pan 9:16 viewfinder box when clicking inside it
    if (
      hit.viewfinder &&
      hit.sceneId &&
      hit.lineId &&
      onUpdateLineVirtualCamera &&
      isPointInViewfinder(pt.x, pt.y, hit.viewfinder)
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        kind: 'camera-pan',
        sceneId: hit.sceneId,
        lineId: hit.lineId,
        startWorldX: pt.x,
        startWorldY: pt.y,
        startCamX: hit.viewfinder.camX,
        startCamY: hit.viewfinder.camY,
        zoom: hit.viewfinder.zoom,
        tiltDeg: hit.viewfinder.tiltDeg,
        shotType: hit.shotType,
        transition: hit.transition,
      });
      return;
    }

    setSelectedCharId(null);
  };

  const handleWidePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = toStageCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (!dragState) {
      const hit = lastHitDataRef.current;
      if (hit.viewfinder && hitTestViewfinderHandle(pt.x, pt.y, hit.viewfinder, 76)) {
        setHoverCursor('nwse-resize');
        if (hoveredCharId !== null) setHoveredCharId(null);
        return;
      }
      for (let i = hit.characterBounds.length - 1; i >= 0; i -= 1) {
        const entry = hit.characterBounds[i];
        const b = entry.bounds;
        if (
          pt.x >= b.left &&
          pt.x <= b.right &&
          pt.y >= b.top &&
          pt.y <= b.bottom
        ) {
          setHoverCursor('grab');
          if (hoveredCharId !== entry.characterId) setHoveredCharId(entry.characterId);
          return;
        }
      }
      if (hoveredCharId !== null) setHoveredCharId(null);
      if (hit.viewfinder && isPointInViewfinder(pt.x, pt.y, hit.viewfinder)) {
        setHoverCursor('move');
        return;
      }
      setHoverCursor('default');
      return;
    }

    const scheduleDragDraw = (kind: DragState['kind']) => {
      if (dragRafRef.current !== null) return;
      dragRafRef.current = window.requestAnimationFrame(() => {
        dragRafRef.current = null;
        drawWideFrameNow(kind);
      });
    };

    if (dragState.kind === 'character' && onUpdateCharacterPlacement) {
      const nextX = Math.round(
        clampNumber(pt.x + dragState.offsetX, STAGE_CHAR_MIN_X, STAGE_CHAR_MAX_X),
      );
      const nextY = Math.round(
        clampNumber(pt.y + dragState.offsetY, STAGE_CHAR_MIN_Y, STAGE_CHAR_MAX_Y),
      );
      transientCharRef.current = {[dragState.characterId]: {x: nextX, y: nextY}};
      scheduleDragDraw('character');
      return;
    }

    if (dragState.kind === 'camera-pan' && onUpdateLineVirtualCamera) {
      const nextCam = clampCameraToStage(
        dragState.startCamX + (pt.x - dragState.startWorldX),
        dragState.startCamY + (pt.y - dragState.startWorldY),
        dragState.zoom,
        dragState.tiltDeg,
      );
      transientCamRef.current = {
        ...nextCam,
        shotType: dragState.shotType,
        transition: dragState.transition,
        isCustomCamera: true,
      };
      scheduleDragDraw('camera-pan');
      return;
    }

    if (dragState.kind === 'camera-zoom' && onUpdateLineVirtualCamera) {
      const dx = Math.abs(pt.x - dragState.camX);
      const dy = Math.abs(pt.y - dragState.camY);
      const zoomFromX = dx > 10 ? VIEWPORT_WIDTH / (2 * dx) : 2.2;
      const zoomFromY = dy > 10 ? VIEWPORT_HEIGHT / (2 * dy) : 2.2;
      const rawZoom = Math.max(1.0, Math.min(2.2, Math.min(zoomFromX, zoomFromY)));
      const nextCam = clampCameraToStage(
        dragState.camX,
        dragState.camY,
        Number(rawZoom.toFixed(2)),
        dragState.tiltDeg,
      );
      transientCamRef.current = {
        ...nextCam,
        shotType: dragState.shotType,
        transition: dragState.transition,
        isCustomCamera: true,
      };
      scheduleDragDraw('camera-zoom');
    }
  };

  const handleWidePointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    if (dragState) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // already released
      }

      // Commit final drag coordinates once (1 drag = 1 state update = 1 Undo snapshot!)
      if (dragState.kind === 'character' && transientCharRef.current) {
        const finalPos = transientCharRef.current[dragState.characterId];
        if (finalPos && onUpdateCharacterPlacement) {
          onUpdateCharacterPlacement(dragState.sceneId, dragState.characterId, finalPos);
        }
      } else if (
        (dragState.kind === 'camera-pan' || dragState.kind === 'camera-zoom') &&
        transientCamRef.current &&
        onUpdateLineVirtualCamera
      ) {
        onUpdateLineVirtualCamera(
          dragState.sceneId,
          dragState.lineId,
          transientCamRef.current,
        );
      }

      transientCharRef.current = null;
      transientCamRef.current = null;
      setDragState(null);
    }
  };

  const frameState = getTimelineStateAtTime(timeline, currentTime);
  const activeSceneNum = frameState.activeScene ? frameState.activeScene.index + 1 : 0;
  const maxDuration = Math.max(0.1, timeline.totalDuration);
  const progressPct = Math.max(0, Math.min(100, (currentTime / maxDuration) * 100));

  const hitInfo = lastHitDataRef.current;
  const selectedCharObj = selectedCharId
    ? characters.find((c) => c.id === selectedCharId) || null
    : null;
  const selectedCharPlacement =
    selectedCharId && frameState.activeScene
      ? hitInfo.characterBounds.find((c) => c.characterId === selectedCharId) || null
      : null;

  const activeLineObj =
    (selectedLineId && !isPlaying
      ? timeline.lines.find((l) => l.line.id === selectedLineId)
      : null) || frameState.activeLine;
  const activeSceneForControls = activeLineObj
    ? timeline.scenes[activeLineObj.sceneIndex] || frameState.activeScene
    : frameState.activeScene;
  const isCustomCamActive = Boolean(activeLineObj?.line.virtualCamera?.isCustomCamera);

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14171C]">
      {/* Compact 2-Tab Mode Switcher Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.06] px-4 py-3">
        <div
          role="tablist"
          aria-label="Mode pratinjau kanvas"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[#0E1115] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'director'}
            onClick={() => onChangeViewMode?.('director')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'director'
                ? 'bg-[#6366F1] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Mode Sutradara</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'portrait'}
            onClick={() => onChangeViewMode?.('portrait')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'portrait'
                ? 'bg-[#6366F1] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Preview 9:16</span>
          </button>
        </div>

        <div className="text-right font-mono text-[11px] tabular-nums text-zinc-400">
          {activeSceneNum > 0
            ? `S${String(activeSceneNum).padStart(2, '0')} · `
            : ''}
          {viewMode === 'director' ? '1800×1920' : '1080×1920'}
        </div>
      </div>

      {/* Interactive Canvas Stage */}
      <div className="flex flex-col items-center justify-center bg-[#0E1115] px-4 py-4">
        {viewMode === 'director' ? (
          <div className="w-full space-y-2.5">
            <div className="relative mx-auto aspect-[1800/1920] w-full max-w-[440px] overflow-hidden rounded-xl bg-[#0B0D10] ring-1 ring-white/[0.08] touch-none select-none">
              <canvas
                ref={wideCanvasRef}
                width={STAGE_WIDTH}
                height={STAGE_HEIGHT}
                onPointerDown={handleWidePointerDown}
                onPointerMove={handleWidePointerMove}
                onPointerUp={handleWidePointerEnd}
                onPointerCancel={handleWidePointerEnd}
                onPointerLeave={() => {
                  setHoveredCharId(null);
                  if (!dragState) setHoverCursor('default');
                }}
                style={{cursor: dragState ? 'grabbing' : hoverCursor}}
                className="block h-full w-full"
              />
            </div>

            {/* Subtle Director Hint + Auto-Aim Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Move className="h-3 w-3 text-zinc-500" />
                <span>Seret karakter, kotak kamera, atau sudutnya (scroll = zoom)</span>
              </span>
              {activeLineObj && activeSceneForControls && onResetLineCamera && (
                <button
                  type="button"
                  onClick={() =>
                    onResetLineCamera(
                      activeSceneForControls.scene.id,
                      activeLineObj.line.id,
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    isCustomCamActive
                      ? 'bg-[#22d3ee]/15 text-cyan-200 ring-1 ring-cyan-400/35 hover:bg-[#22d3ee]/25'
                      : 'bg-white/[0.05] text-zinc-400 hover:bg-white/[0.1] hover:text-zinc-200'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  <span>Auto-Aim Pembicara</span>
                </button>
              )}
            </div>

            {/* Inline Mini Control Bar for Selected Character */}
            {selectedCharObj && selectedCharPlacement && frameState.activeScene && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-cyan-400/25 bg-[#14171C] px-3 py-2.5 text-[11.5px]">
                <span className="font-semibold text-cyan-200 truncate max-w-[110px]">
                  {selectedCharObj.name || 'Karakter'}
                </span>

                <label className="flex flex-1 min-w-[125px] items-center gap-2 text-zinc-400">
                  <span>Ukuran</span>
                  <input
                    type="range"
                    min={STAGE_CHAR_MIN_SCALE}
                    max={STAGE_CHAR_MAX_SCALE}
                    step={0.02}
                    value={selectedCharPlacement.scale}
                    onChange={(e) =>
                      onUpdateCharacterPlacement?.(
                        frameState.activeScene!.scene.id,
                        selectedCharObj.id,
                        {scale: Number(e.target.value)},
                      )
                    }
                    className="h-1.5 flex-1 accent-[#6366F1] cursor-pointer"
                  />
                  <span className="font-mono tabular-nums text-zinc-200">
                    {selectedCharPlacement.scale.toFixed(2)}x
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateCharacterPlacement?.(
                      frameState.activeScene!.scene.id,
                      selectedCharObj.id,
                      {flipX: !selectedCharPlacement.flipX},
                    )
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0E1115] px-2.5 font-medium text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                >
                  <FlipHorizontal2 className="h-3 w-3" />
                  <span>Flip</span>
                </button>

                {onLockCharacterToAllScenes && (
                  <button
                    type="button"
                    onClick={() =>
                      onLockCharacterToAllScenes(selectedCharObj.id, {
                        x: Math.round(selectedCharPlacement.x),
                        y: Math.round(selectedCharPlacement.y),
                        scale: Number(selectedCharPlacement.scale.toFixed(2)),
                        flipX: selectedCharPlacement.flipX,
                      })
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#6366F1]/20 px-2.5 font-medium text-indigo-200 ring-1 ring-[#6366F1]/40 hover:bg-[#6366F1]/30 cursor-pointer"
                  >
                    <Lock className="h-3 w-3" />
                    <span>Kunci ke Semua Scene</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="relative aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-xl bg-[#0B0D10] ring-1 ring-white/[0.08] sm:max-w-[320px]">
            <canvas
              ref={portraitCanvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onClick={onTogglePlay}
              title={isPlaying ? 'Klik untuk jeda' : 'Klik untuk putar'}
              className="block h-full w-full cursor-pointer"
            />
            {!isPlaying && timeline.totalDuration > 0 && (
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label="Putar pratinjau video"
                className="group absolute inset-0 flex items-center justify-center bg-black/15 transition-colors hover:bg-black/25 cursor-pointer"
              >
                <span className="flex h-13 w-13 items-center justify-center rounded-full bg-[#0B0D10]/80 text-white ring-1 ring-white/20 backdrop-blur-sm transition-transform duration-150 group-hover:scale-105">
                  <Play className="ml-0.5 h-5 w-5 fill-current" />
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Transport & Synchronized Hairline Scrubber */}
      <div className="space-y-3 border-t border-white/[0.06] bg-[#14171C] px-4 py-3.5">
        <div className="relative py-1">
          <div className="relative h-1.5 w-full rounded-full bg-[#0E1115] ring-1 ring-white/[0.06]">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-[#6366F1]"
              style={{width: `${progressPct}%`}}
            />
            {timeline.scenes.slice(1).map((scene) => {
              const tickPct = (scene.startTime / maxDuration) * 100;
              return (
                <span
                  key={scene.scene.id}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-white/20"
                  style={{left: `${tickPct}%`}}
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={maxDuration}
            step={0.05}
            value={Math.min(currentTime, maxDuration)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Scrubber waktu video"
            className="absolute inset-0 -top-1.5 h-6 w-full cursor-pointer opacity-0"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={timeline.totalDuration <= 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#6366F1] px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-[#5558E6] disabled:opacity-50 cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>Jeda</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Putar</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onReset}
              aria-label="Reset ke awal"
              title="Reset ke awal"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-[#0E1115] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="font-mono text-[12px] tabular-nums text-zinc-300">
            <span>{formatTimecode(currentTime)}</span>
            <span className="text-zinc-600"> / </span>
            <span className="text-zinc-500">{formatTimecode(timeline.totalDuration)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
