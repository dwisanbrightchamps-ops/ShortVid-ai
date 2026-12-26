import type {
  Character,
  ExportSettings,
  ProjectStoryboard,
  StoryConfig,
} from '../types/studio';
import {createSampleCharacters} from '../data/voices';
import {DEFAULT_STORY_CONFIG} from '../data/storyPresets';
import {
  DEFAULT_EXPORT_SETTINGS,
  loadCharacters,
  loadExportSettings,
  loadStoryboard,
  loadStoryConfig,
} from './storage';

const DB_NAME = 'shortcast_projects_v1';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_PROJECT_ID_KEY = 'shortcast_active_project_id_v1';

export interface StoredProject {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  characters: Character[];
  storyConfig: StoryConfig;
  storyboard: ProjectStoryboard | null;
  exportSettings: ExportSettings;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  characterCount: number;
  sceneCount: number;
  lineCount: number;
  topicPreview: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openProjectsDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB tidak tersedia di browser ini.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Gagal membuka database proyek lokal.'));
    };
  });

  return dbPromise;
}

export function generateProjectId(): string {
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function getActiveProjectId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_ID_KEY)?.trim() || null;
  } catch {
    return null;
  }
}

export function setActiveProjectId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_PROJECT_ID_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function toProjectSummary(project: StoredProject): ProjectSummary {
  const scenes = project.storyboard?.scenes || [];
  const lineCount = scenes.reduce((sum, s) => sum + (s.lines?.length || 0), 0);
  const topicPreview = (
    project.storyboard?.title ||
    project.storyConfig?.topic ||
    'Belum ada naskah'
  ).trim();
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    characterCount: project.characters?.length || 0,
    sceneCount: scenes.length,
    lineCount,
    topicPreview,
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  try {
    const db = await openProjectsDb();
    const all = await new Promise<StoredProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as StoredProject[]);
      req.onerror = () => reject(req.error);
    });
    return all
      .filter((p): p is StoredProject => Boolean(p && typeof p.id === 'string'))
      .map(toProjectSummary)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function loadProject(id: string): Promise<StoredProject | null> {
  try {
    const db = await openProjectsDb();
    const record = await new Promise<StoredProject | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as StoredProject | undefined);
      req.onerror = () => reject(req.error);
    });
    return record || null;
  } catch {
    return null;
  }
}

export async function saveProject(project: StoredProject): Promise<void> {
  try {
    const db = await openProjectsDb();
    const record: StoredProject = {
      ...project,
      updatedAt: project.updatedAt || Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal fallback: keep working in-memory / localStorage
  }
}

export async function createProject(
  name: string,
  seed?: Partial<Pick<StoredProject, 'characters' | 'storyConfig' | 'storyboard' | 'exportSettings'>>,
): Promise<StoredProject> {
  const now = Date.now();
  const project: StoredProject = {
    id: generateProjectId(),
    name: name.trim() || 'Proyek Baru',
    createdAt: now,
    updatedAt: now,
    characters: seed?.characters ?? createSampleCharacters(),
    storyConfig: seed?.storyConfig ?? {...DEFAULT_STORY_CONFIG},
    storyboard: seed?.storyboard ?? null,
    exportSettings: seed?.exportSettings ?? {...DEFAULT_EXPORT_SETTINGS},
  };
  await saveProject(project);
  return project;
}

export async function duplicateProject(sourceId: string): Promise<StoredProject | null> {
  const source = await loadProject(sourceId);
  if (!source) return null;
  const now = Date.now();
  const copy: StoredProject = {
    id: generateProjectId(),
    name: `${source.name} (Salinan)`,
    createdAt: now,
    updatedAt: now,
    characters: JSON.parse(JSON.stringify(source.characters)) as Character[],
    storyConfig: JSON.parse(JSON.stringify(source.storyConfig)) as StoryConfig,
    storyboard: source.storyboard
      ? (JSON.parse(JSON.stringify(source.storyboard)) as ProjectStoryboard)
      : null,
    exportSettings: {...DEFAULT_EXPORT_SETTINGS, ...source.exportSettings},
  };
  await saveProject(copy);
  return copy;
}

export async function renameProject(id: string, nextName: string): Promise<StoredProject | null> {
  const existing = await loadProject(id);
  if (!existing) return null;
  const trimmed = nextName.trim();
  if (!trimmed) return existing;
  const updated: StoredProject = {
    ...existing,
    name: trimmed,
    updatedAt: Date.now(),
  };
  await saveProject(updated);
  return updated;
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openProjectsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

/**
 * Ensures the browser has at least 1 IndexedDB project by seamlessly migrating
 * any existing localStorage state on first boot (zero data loss).
 */
export async function ensureActiveProjectMigrated(): Promise<{
  project: StoredProject | null;
  summaries: ProjectSummary[];
}> {
  const summaries = await listProjects();
  const activeId = getActiveProjectId();

  if (summaries.length === 0) {
    const legacyCharacters = loadCharacters();
    const legacyStoryConfig = loadStoryConfig();
    const legacyStoryboard = loadStoryboard();
    const legacyExport = loadExportSettings();
    const initialName =
      legacyStoryboard?.title?.trim() ||
      (legacyStoryConfig.topic.trim()
        ? legacyStoryConfig.topic.trim().slice(0, 42)
        : 'Proyek Utama');

    const migrated = await createProject(initialName, {
      characters: legacyCharacters,
      storyConfig: legacyStoryConfig,
      storyboard: legacyStoryboard,
      exportSettings: legacyExport,
    });
    setActiveProjectId(migrated.id);
    return {
      project: migrated,
      summaries: [toProjectSummary(migrated)],
    };
  }

  const targetId =
    activeId && summaries.some((s) => s.id === activeId) ? activeId : summaries[0].id;
  setActiveProjectId(targetId);
  const project = await loadProject(targetId);
  return {project, summaries};
}
