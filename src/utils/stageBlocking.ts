import type {
  CameraShot,
  Character,
  CharacterPosition,
  DialogueLine,
  Scene,
  SceneCharacterPlacement,
  VirtualCameraTarget,
} from '../types/studio';

export const STAGE_WIDTH = 1800;
export const STAGE_HEIGHT = 1920;
export const VIEWPORT_WIDTH = 1080;
export const VIEWPORT_HEIGHT = 1920;

export const STAGE_CHAR_MIN_X = 180;
export const STAGE_CHAR_MAX_X = 1620;
export const STAGE_CHAR_MIN_Y = 1250;
export const STAGE_CHAR_MAX_Y = 1620;
export const STAGE_CHAR_DEFAULT_Y = 1480;
export const STAGE_CHAR_MIN_SCALE = 0.75;
export const STAGE_CHAR_MAX_SCALE = 1.5;
export const STAGE_CHAR_DEFAULT_SCALE = 1.2;

export const CAM_MIN_ZOOM = 1.0;
export const CAM_MAX_ZOOM = 2.2;
export const CAM_TILT_MIN_ZOOM = 1.12;
export const CAM_MIN_TILT_DEG = -8;
export const CAM_MAX_TILT_DEG = 8;

export const STAGE_SLOT_ORDER: CharacterPosition[] = ['left', 'center', 'right'];

export interface ResolvedCharacterCoords {
  x: number;
  y: number;
  scale: number;
  flipX: boolean;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getDefaultSlotCoords(
  position: CharacterPosition,
): ResolvedCharacterCoords {
  if (position === 'left') {
    return {x: 480, y: STAGE_CHAR_DEFAULT_Y, scale: STAGE_CHAR_DEFAULT_SCALE, flipX: false};
  }
  if (position === 'right') {
    return {x: 1320, y: STAGE_CHAR_DEFAULT_Y, scale: STAGE_CHAR_DEFAULT_SCALE, flipX: true};
  }
  return {x: 900, y: STAGE_CHAR_DEFAULT_Y, scale: STAGE_CHAR_DEFAULT_SCALE, flipX: false};
}

export function inferNearestSlot(x: number): CharacterPosition {
  if (x < 700) return 'left';
  if (x > 1100) return 'right';
  return 'center';
}

export function resolvePlacementCoords(
  placement: SceneCharacterPlacement,
  lineOverride?: DialogueLine | null,
): ResolvedCharacterCoords {
  const defaults = getDefaultSlotCoords(placement.position);
  const keyframe = lineOverride?.characterKeyframes?.[placement.characterId];
  const rawX =
    typeof keyframe?.x === 'number' && Number.isFinite(keyframe.x)
      ? keyframe.x
      : typeof placement.x === 'number' && Number.isFinite(placement.x)
        ? placement.x
        : defaults.x;
  const rawY =
    typeof keyframe?.y === 'number' && Number.isFinite(keyframe.y)
      ? keyframe.y
      : typeof placement.y === 'number' && Number.isFinite(placement.y)
        ? placement.y
        : defaults.y;
  const rawScale =
    typeof keyframe?.scale === 'number' && Number.isFinite(keyframe.scale)
      ? keyframe.scale
      : typeof placement.scale === 'number' && Number.isFinite(placement.scale)
        ? placement.scale
        : defaults.scale;
  const flipX =
    typeof keyframe?.flipX === 'boolean'
      ? keyframe.flipX
      : typeof placement.flipX === 'boolean'
        ? placement.flipX
        : defaults.flipX;

  return {
    x: clampNumber(rawX, STAGE_CHAR_MIN_X, STAGE_CHAR_MAX_X),
    y: clampNumber(rawY, STAGE_CHAR_MIN_Y, STAGE_CHAR_MAX_Y),
    scale: clampNumber(rawScale, STAGE_CHAR_MIN_SCALE, STAGE_CHAR_MAX_SCALE),
    flipX,
  };
}

/**
 * Clamps a virtual 9:16 portrait camera strictly inside the 1800x1920 master stage
 * so rotated or zoomed-out corners never reveal black background margins.
 */
export function clampCameraToStage(
  camX: number,
  camY: number,
  zoom: number,
  tiltDeg = 0,
): {camX: number; camY: number; zoom: number; tiltDeg: number} {
  const safeTilt = clampNumber(
    Number.isFinite(tiltDeg) ? tiltDeg : 0,
    CAM_MIN_TILT_DEG,
    CAM_MAX_TILT_DEG,
  );
  const rad = (safeTilt * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  // Minimum zoom so rotated 1080x1920 box fits inside 1800x1920 with zero black corners
  const minZoomForWidth =
    (VIEWPORT_WIDTH * absCos + VIEWPORT_HEIGHT * absSin) / STAGE_WIDTH;
  const minZoomForHeight =
    (VIEWPORT_WIDTH * absSin + VIEWPORT_HEIGHT * absCos) / STAGE_HEIGHT;
  const minSafeZoom = Math.max(
    Math.abs(safeTilt) > 0.05 ? CAM_TILT_MIN_ZOOM : CAM_MIN_ZOOM,
    minZoomForWidth + 0.004,
    minZoomForHeight + 0.004,
  );

  const safeZoom = clampNumber(
    Number.isFinite(zoom) ? zoom : CAM_MIN_ZOOM,
    minSafeZoom,
    CAM_MAX_ZOOM,
  );

  const halfW = (VIEWPORT_WIDTH * absCos + VIEWPORT_HEIGHT * absSin) / (2 * safeZoom);
  const halfH = (VIEWPORT_WIDTH * absSin + VIEWPORT_HEIGHT * absCos) / (2 * safeZoom);

  const minX = Math.min(STAGE_WIDTH / 2, halfW);
  const maxX = Math.max(STAGE_WIDTH / 2, STAGE_WIDTH - halfW);
  const minY = Math.min(STAGE_HEIGHT / 2, halfH);
  const maxY = Math.max(STAGE_HEIGHT / 2, STAGE_HEIGHT - halfH);

  return {
    camX: clampNumber(Number.isFinite(camX) ? camX : STAGE_WIDTH / 2, minX, maxX),
    camY: clampNumber(Number.isFinite(camY) ? camY : STAGE_HEIGHT / 2, minY, maxY),
    zoom: safeZoom,
    tiltDeg: safeTilt,
  };
}

/**
 * Computes an automatic 9:16 portrait camera pose directly from the actual (x, y)
 * positions of the characters in the 1800x1920 master stage.
 */
export function computeAutoCameraForShot(
  shot: CameraShot,
  scene: Scene,
  speakerId: string | null | undefined,
  lineProgress = 0,
  lineOverride?: DialogueLine | null,
): {camX: number; camY: number; zoom: number; tiltDeg: number} {
  const placements = scene.charactersInScene || [];
  const coordsByCharId = new Map<string, ResolvedCharacterCoords>();
  const coordsBySlot: Partial<Record<CharacterPosition, ResolvedCharacterCoords>> = {};

  placements.forEach((p) => {
    const c = resolvePlacementCoords(p, lineOverride);
    coordsByCharId.set(p.characterId, c);
    if (!coordsBySlot[p.position]) {
      coordsBySlot[p.position] = c;
    }
  });

  const speakerCoord =
    (speakerId ? coordsByCharId.get(speakerId) : undefined) ||
    coordsBySlot.center ||
    coordsBySlot.left ||
    coordsBySlot.right ||
    getDefaultSlotCoords('center');

  // Aim point slightly above feet (torso/face center scales with character size)
  const chestOffset = 310 * (speakerCoord.scale / STAGE_CHAR_DEFAULT_SCALE);
  const headOffset = 465 * (speakerCoord.scale / STAGE_CHAR_DEFAULT_SCALE);

  let camX = STAGE_WIDTH / 2;
  let camY = STAGE_HEIGHT / 2;
  let zoom = 1.0;
  let tiltDeg = 0;

  switch (shot) {
    case 'focus-speaker':
      camX = speakerCoord.x;
      camY = speakerCoord.y - chestOffset * 0.95;
      zoom = 1.25;
      break;
    case 'two-shot-left': {
      const leftC = coordsBySlot.left || getDefaultSlotCoords('left');
      const centerC = coordsBySlot.center || getDefaultSlotCoords('center');
      camX = (leftC.x + centerC.x) / 2;
      camY = (leftC.y + centerC.y) / 2 - 480;
      zoom = 1.26;
      break;
    }
    case 'two-shot-right': {
      const centerC = coordsBySlot.center || getDefaultSlotCoords('center');
      const rightC = coordsBySlot.right || getDefaultSlotCoords('right');
      camX = (centerC.x + rightC.x) / 2;
      camY = (centerC.y + rightC.y) / 2 - 480;
      zoom = 1.26;
      break;
    }
    case 'extreme-closeup':
      camX = speakerCoord.x;
      camY = speakerCoord.y - headOffset;
      zoom = 1.65;
      break;
    case 'snap-close':
      camX = speakerCoord.x;
      camY = speakerCoord.y - headOffset * 0.92;
      zoom = 1.5;
      break;
    case 'over-shoulder': {
      const dir = speakerCoord.x < STAGE_WIDTH / 2 ? -35 : speakerCoord.x > STAGE_WIDTH / 2 ? 35 : 0;
      camX = speakerCoord.x + dir;
      camY = speakerCoord.y - chestOffset * 1.15;
      zoom = 1.42;
      break;
    }
    case 'dramatic-bars': {
      const creep = Math.max(0, Math.min(1, lineProgress));
      const smoothCreep = -(Math.cos(Math.PI * creep) - 1) / 2;
      camX = speakerCoord.x;
      camY = speakerCoord.y - chestOffset * 1.05;
      zoom = 1.28 + smoothCreep * 0.07;
      break;
    }
    case 'dutch-tilt':
      camX = speakerCoord.x;
      camY = speakerCoord.y - chestOffset;
      zoom = 1.22;
      tiltDeg = speakerCoord.x > STAGE_WIDTH / 2 ? -4.0 : 4.0;
      break;
    case 'shake':
      camX = speakerCoord.x;
      camY = speakerCoord.y - chestOffset;
      zoom = 1.2;
      break;
    case 'wide':
    default:
      camX = STAGE_WIDTH / 2;
      camY = STAGE_HEIGHT / 2;
      zoom = 1.0;
      tiltDeg = 0;
      break;
  }

  return clampCameraToStage(camX, camY, zoom, tiltDeg);
}

export function resolveEffectiveLineCamera(
  line: DialogueLine | null | undefined,
  scene: Scene,
  lineProgress = 0,
): VirtualCameraTarget {
  const shot: CameraShot =
    line?.virtualCamera?.shotType || line?.cameraShot || 'wide';
  const transition = line?.virtualCamera?.transition || line?.cameraCut || 'whip';

  if (line?.virtualCamera?.isCustomCamera) {
    const clamped = clampCameraToStage(
      line.virtualCamera.camX,
      line.virtualCamera.camY,
      line.virtualCamera.zoom,
      line.virtualCamera.tiltDeg,
    );
    return {
      ...clamped,
      shotType: shot,
      transition,
      isCustomCamera: true,
    };
  }

  const auto = computeAutoCameraForShot(
    shot,
    scene,
    line?.speakerId,
    lineProgress,
    line,
  );
  return {
    ...auto,
    shotType: shot,
    transition,
    isCustomCamera: false,
  };
}

/**
 * Returns a deterministic, conflict-free mapping of characterId -> stage slot.
 * Default layout: 1 char = center, 2 chars = left & right, 3 chars = left, center, right.
 */
export function resolveEffectiveStageSlots(
  characters: Character[],
  preferredSlots?: Record<string, CharacterPosition> | null,
): Record<string, CharacterPosition> {
  const result: Record<string, CharacterPosition> = {};
  const usedSlots = new Set<CharacterPosition>();

  const defaultForIndex = (idx: number, total: number): CharacterPosition => {
    if (total === 1) return 'center';
    if (total === 2) return idx === 0 ? 'left' : 'right';
    return STAGE_SLOT_ORDER[idx % STAGE_SLOT_ORDER.length];
  };

  characters.forEach((char) => {
    const pref = preferredSlots?.[char.id];
    if (pref && STAGE_SLOT_ORDER.includes(pref)) {
      if (characters.length <= 3) {
        if (!usedSlots.has(pref)) {
          result[char.id] = pref;
          usedSlots.add(pref);
        }
      } else {
        result[char.id] = pref;
      }
    }
  });

  characters.forEach((char, idx) => {
    if (result[char.id]) return;
    const desired = defaultForIndex(idx, characters.length);
    if (characters.length <= 3) {
      if (!usedSlots.has(desired)) {
        result[char.id] = desired;
        usedSlots.add(desired);
        return;
      }
      const fallback =
        STAGE_SLOT_ORDER.find((slot) => !usedSlots.has(slot)) || desired;
      result[char.id] = fallback;
      usedSlots.add(fallback);
    } else {
      result[char.id] = desired;
    }
  });

  return result;
}

export function inferStageSlotsFromScenes(
  characters: Character[],
  scenes: Scene[] | undefined,
): Record<string, CharacterPosition> {
  const inferred: Record<string, CharacterPosition> = {};
  if (scenes && scenes.length > 0) {
    for (const scene of scenes) {
      for (const p of scene.charactersInScene) {
        if (!inferred[p.characterId]) {
          inferred[p.characterId] = p.position;
        }
      }
    }
  }
  return resolveEffectiveStageSlots(characters, inferred);
}

export function assignStageSlot(
  currentSlots: Record<string, CharacterPosition>,
  characters: Character[],
  characterId: string,
  targetSlot: CharacterPosition,
): Record<string, CharacterPosition> {
  const normalized = resolveEffectiveStageSlots(characters, currentSlots);
  const previousSlot = normalized[characterId];
  if (previousSlot === targetSlot) return normalized;

  const next: Record<string, CharacterPosition> = {...normalized};
  if (characters.length <= 3) {
    const occupantId = Object.keys(next).find(
      (id) => id !== characterId && next[id] === targetSlot,
    );
    if (occupantId && previousSlot) {
      next[occupantId] = previousSlot;
    }
  }
  next[characterId] = targetSlot;
  return next;
}

/**
 * Updates every scene's charactersInScene so each character sits strictly in their
 * locked stage slot AND default master-stage coordinates (x, y, scale, flipX).
 */
export function applyStageSlotsToScenes(
  scenes: Scene[],
  characters: Character[],
  stageSlots: Record<string, CharacterPosition>,
  includeAllLockedChars = true,
): Scene[] {
  const resolved = resolveEffectiveStageSlots(characters, stageSlots);
  const activeIds = new Set(characters.map((c) => c.id));
  const slotRank: Record<CharacterPosition, number> = {
    left: 0,
    center: 1,
    right: 2,
  };

  return scenes.map((scene) => {
    const placementsById = new Map<string, SceneCharacterPlacement>();
    const makePlacement = (
      characterId: string,
      slot: CharacterPosition,
    ): SceneCharacterPlacement => {
      const defaults = getDefaultSlotCoords(slot);
      return {
        characterId,
        position: slot,
        x: defaults.x,
        y: defaults.y,
        scale: defaults.scale,
        flipX: defaults.flipX,
      };
    };

    if (includeAllLockedChars && characters.length <= 3) {
      characters.forEach((char) => {
        placementsById.set(
          char.id,
          makePlacement(char.id, resolved[char.id] || 'center'),
        );
      });
    } else {
      scene.charactersInScene.forEach((p) => {
        if (!activeIds.has(p.characterId)) return;
        const slot = resolved[p.characterId] || p.position;
        placementsById.set(p.characterId, makePlacement(p.characterId, slot));
      });
      scene.lines.forEach((line) => {
        if (activeIds.has(line.speakerId) && !placementsById.has(line.speakerId)) {
          placementsById.set(
            line.speakerId,
            makePlacement(line.speakerId, resolved[line.speakerId] || 'center'),
          );
        }
      });
    }

    const ordered = Array.from(placementsById.values())
      .sort((a, b) => slotRank[a.position] - slotRank[b.position])
      .slice(0, 3);

    return {
      ...scene,
      charactersInScene:
        ordered.length > 0 ? ordered : scene.charactersInScene,
    };
  });
}

/**
 * Locks one character's exact (x, y, scale, flipX) coordinates across ALL scenes in the storyboard.
 */
export function lockCharacterCoordsToAllScenes(
  scenes: Scene[],
  characterId: string,
  coords: ResolvedCharacterCoords,
): Scene[] {
  const safeX = clampNumber(coords.x, STAGE_CHAR_MIN_X, STAGE_CHAR_MAX_X);
  const safeY = clampNumber(coords.y, STAGE_CHAR_MIN_Y, STAGE_CHAR_MAX_Y);
  const safeScale = clampNumber(
    coords.scale,
    STAGE_CHAR_MIN_SCALE,
    STAGE_CHAR_MAX_SCALE,
  );
  const slot = inferNearestSlot(safeX);

  return scenes.map((scene) => {
    const exists = scene.charactersInScene.some(
      (p) => p.characterId === characterId,
    );
    const updatedChars = exists
      ? scene.charactersInScene.map((p) =>
          p.characterId === characterId
            ? {
                ...p,
                position: slot,
                x: safeX,
                y: safeY,
                scale: safeScale,
                flipX: coords.flipX,
              }
            : p,
        )
      : scene.charactersInScene.length < 3
        ? [
            ...scene.charactersInScene,
            {
              characterId,
              position: slot,
              x: safeX,
              y: safeY,
              scale: safeScale,
              flipX: coords.flipX,
            },
          ]
        : scene.charactersInScene;
    return {
      ...scene,
      charactersInScene: updatedChars,
    };
  });
}

function normalizeLocationPrompt(text: string | undefined | null): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSameLocation(
  prevScene: Scene | null | undefined,
  nextScene: Scene | null | undefined,
): boolean {
  if (!prevScene || !nextScene) return false;
  if (prevScene.id === nextScene.id) return true;

  if (prevScene.sitcomPresetId || nextScene.sitcomPresetId) {
    return (
      Boolean(prevScene.sitcomPresetId) &&
      prevScene.sitcomPresetId === nextScene.sitcomPresetId
    );
  }

  if (prevScene.sitcomSvgText || nextScene.sitcomSvgText) {
    if (!prevScene.sitcomSvgText || !nextScene.sitcomSvgText) return false;
    return (
      prevScene.sitcomSvgText.slice(0, 400) ===
        nextScene.sitcomSvgText.slice(0, 400) &&
      prevScene.sitcomSvgText.length === nextScene.sitcomSvgText.length
    );
  }

  if (prevScene.backgroundUrl && nextScene.backgroundUrl) {
    return prevScene.backgroundUrl === nextScene.backgroundUrl;
  }

  const pA = normalizeLocationPrompt(prevScene.backgroundPrompt);
  const pB = normalizeLocationPrompt(nextScene.backgroundPrompt);
  if (!pA || !pB) return false;
  return pA === pB;
}
