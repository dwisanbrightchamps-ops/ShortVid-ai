import {useEffect, useState} from 'react';
import {
  X,
  Plus,
  Copy,
  Trash2,
  Pencil,
  Check,
  FolderOpen,
  Film,
  Users,
} from 'lucide-react';
import type {ProjectSummary} from '../utils/projectStoreDb';

interface ProjectLibraryModalProps {
  isOpen: boolean;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onDuplicateProject: (id: string) => void;
  onRenameProject: (id: string, nextName: string) => void;
  onDeleteProject: (id: string) => void;
}

function formatUpdatedAt(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function ProjectLibraryModal({
  isOpen,
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectLibraryModalProps) {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setNewName('');
      setEditingId(null);
      setEditingName('');
      setConfirmDeleteId(null);
      return;
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCreateSubmit = () => {
    const trimmed = newName.trim();
    onCreateProject(trimmed || `Proyek ${projects.length + 1}`);
    setNewName('');
  };

  const commitRename = (id: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      onRenameProject(id, trimmed);
    }
    setEditingId(null);
    setEditingName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-library-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14171C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6366F1]/20 text-[#818CF8]">
              <FolderOpen className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="project-library-title"
                className="text-[15px] font-semibold text-zinc-100"
              >
                Pustaka Proyek Lokal
              </h2>
              <p className="text-xs text-zinc-400">
                Tersimpan 100% di browser (IndexedDB) — tanpa login &amp; tanpa kuota 5 MB.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pustaka proyek"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Create New Project Row */}
        <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[#0E1115] px-5 py-3.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateSubmit();
            }}
            placeholder="Nama proyek baru (mis. Eps 2 — Warkop Malam)"
            className="h-9 flex-1 rounded-xl border border-white/[0.08] bg-[#14171C] px-3 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#6366F1] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCreateSubmit}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#6366F1] px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Buat Baru</span>
          </button>
        </div>

        {/* Project List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {projects.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500">
              Belum ada proyek tersimpan.
            </div>
          ) : (
            projects.map((proj) => {
              const isActive = proj.id === activeProjectId;
              const isEditing = editingId === proj.id;
              const isConfirmingDelete = confirmDeleteId === proj.id;

              return (
                <div
                  key={proj.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors ${
                    isActive
                      ? 'border-[#6366F1]/50 bg-[#6366F1]/10'
                      : 'border-white/[0.07] bg-[#0E1115] hover:border-white/[0.14]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(proj.id);
                            if (e.key === 'Escape') {
                              setEditingId(null);
                              setEditingName('');
                            }
                          }}
                          className="h-8 flex-1 rounded-lg border border-[#6366F1] bg-[#14171C] px-2.5 text-[13px] text-zinc-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(proj.id)}
                          aria-label="Simpan nama"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6366F1] text-white cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!isActive) onSelectProject(proj.id);
                            onClose();
                          }}
                          className="truncate text-left text-[13.5px] font-semibold text-zinc-100 hover:text-indigo-200 cursor-pointer"
                        >
                          {proj.name}
                        </button>
                        {isActive && (
                          <span className="shrink-0 rounded-md bg-[#6366F1]/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-200">
                            Aktif
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-zinc-500" />
                        {proj.characterCount} karakter
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3 w-3 text-zinc-500" />
                        {proj.sceneCount} adegan · {proj.lineCount} dialog
                      </span>
                      <span className="text-zinc-500">
                        {formatUpdatedAt(proj.updatedAt)}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-rose-200">Hapus?</span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg px-2 py-1 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteProject(proj.id);
                        }}
                        className="rounded-lg bg-rose-500/25 px-2.5 py-1 text-[11.5px] font-semibold text-rose-200 hover:bg-rose-500/35 cursor-pointer"
                      >
                        Ya, Hapus
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProject(proj.id);
                            onClose();
                          }}
                          className="h-8 rounded-lg bg-white/[0.07] px-2.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.14] cursor-pointer"
                        >
                          Buka
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(proj.id);
                          setEditingName(proj.name);
                        }}
                        title="Ubah nama"
                        aria-label="Ubah nama proyek"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateProject(proj.id)}
                        title="Duplikat proyek"
                        aria-label="Duplikat proyek"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          title="Hapus proyek"
                          aria-label="Hapus proyek"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
