import {useCallback, useRef, useState} from 'react';
import type {ProjectStoryboard} from '../types/studio';

const MAX_HISTORY_SNAPSHOTS = 40;

/**
 * Lightweight Undo/Redo history stack for storyboard state only
 * (never clones audio buffers, canvases, or heavy base64 character blobs).
 */
export function useStoryboardHistory() {
  const pastRef = useRef<Array<ProjectStoryboard | null>>([]);
  const futureRef = useRef<Array<ProjectStoryboard | null>>([]);
  const [counts, setCounts] = useState({past: 0, future: 0});

  const syncCounts = useCallback(() => {
    setCounts({past: pastRef.current.length, future: futureRef.current.length});
  }, []);

  const pushSnapshot = useCallback(
    (snapshot: ProjectStoryboard | null) => {
      if (!snapshot) return;
      pastRef.current.push(snapshot);
      if (pastRef.current.length > MAX_HISTORY_SNAPSHOTS) {
        pastRef.current.shift();
      }
      futureRef.current = [];
      syncCounts();
    },
    [syncCounts],
  );

  const undo = useCallback(
    (current: ProjectStoryboard | null): ProjectStoryboard | null => {
      const prev = pastRef.current.pop();
      if (prev === undefined) return null;
      futureRef.current.push(current);
      if (futureRef.current.length > MAX_HISTORY_SNAPSHOTS) {
        futureRef.current.shift();
      }
      syncCounts();
      return prev;
    },
    [syncCounts],
  );

  const redo = useCallback(
    (current: ProjectStoryboard | null): ProjectStoryboard | null => {
      const next = futureRef.current.pop();
      if (next === undefined) return null;
      pastRef.current.push(current);
      if (pastRef.current.length > MAX_HISTORY_SNAPSHOTS) {
        pastRef.current.shift();
      }
      syncCounts();
      return next;
    },
    [syncCounts],
  );

  const clearHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    syncCounts();
  }, [syncCounts]);

  return {
    pushSnapshot,
    undo,
    redo,
    clearHistory,
    canUndo: counts.past > 0,
    canRedo: counts.future > 0,
    undoCount: counts.past,
    redoCount: counts.future,
  };
}
