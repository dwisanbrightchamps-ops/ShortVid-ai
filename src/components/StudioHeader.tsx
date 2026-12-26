import {useEffect, useRef, useState, type ChangeEvent} from 'react';
import {
  ChevronDown,
  Download,
  Upload,
  RotateCcw,
  KeyRound,
  FolderOpen,
  Layers,
} from 'lucide-react';
import type {AiProviderSettings, StudioStep} from '../types/studio';

interface StudioHeaderProps {
  currentStep: StudioStep;
  onSelectStep: (step: StudioStep) => void;
  hasCustomKey: boolean;
  hasServerKey: boolean;
  aiSettings: AiProviderSettings;
  onOpenSettings: () => void;
  onOpenProjectLibrary?: () => void;
  activeProjectName?: string;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onResetProject: () => void;
}

const STEP_ITEMS: Array<{step: StudioStep; label: string}> = [
  {step: 1, label: '1. Karakter'},
  {step: 2, label: '2. Cerita'},
  {step: 3, label: '3. Timeline'},
  {step: 4, label: '4. Export'},
];

export function StudioHeader({
  currentStep,
  onSelectStep,
  hasCustomKey,
  hasServerKey,
  aiSettings,
  onOpenSettings,
  onOpenProjectLibrary,
  activeProjectName,
  onExportJson,
  onImportJson,
  onResetProject,
}: StudioHeaderProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!menuOpen) {
      setConfirmingReset(false);
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onImportJson(file);
    }
    setMenuOpen(false);
  };

  const isOllama = aiSettings.provider === 'ollama';
  const shortModel = (aiSettings.ollamaModel || 'qwen3.5:4b').trim();
  const hasVoiceKey = hasCustomKey || hasServerKey;
  const aiStatusLabel = isOllama
    ? `Otak: Ollama (${shortModel}) | Suara: Gemini TTS`
    : `Otak: Gemini Cloud | Suara: ${hasVoiceKey ? 'Gemini TTS' : 'Atur Key'}`;
  const aiStatusCompact = isOllama ? 'Ollama · TTS' : hasVoiceKey ? 'Gemini Cloud' : 'Atur AI';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0D10]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand Mark + Name */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectStep(1);
          }}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-zinc-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#6366F1] text-white"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <rect x="6" y="3" width="12" height="18" rx="2.5" />
              <path
                d="M10.2 9.5L14.5 12l-4.3 2.5V9.5z"
                fill="currentColor"
                stroke="none"
              />
            </svg>
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
            ShortCast Studio
          </span>
        </a>

        {/* Center: Minimalist 4-Step Pill Stepper (desktop) */}
        <nav aria-label="Tahapan produksi video" className="hidden lg:block">
          <ol className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#14171C] p-1">
            {STEP_ITEMS.map(({step, label}) => {
              const isActive = step === currentStep;
              return (
                <li key={step}>
                  <button
                    type="button"
                    onClick={() => onSelectStep(step)}
                    aria-current={isActive ? 'step' : undefined}
                    className={`rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isActive
                        ? 'bg-[#6366F1] text-white'
                        : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                    }`}
                  >
                    {label}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Right: Exactly 2 compact controls — AI Status button + Proyek dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title={aiStatusLabel}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#14171C] px-3 text-[12px] font-medium text-zinc-200 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <KeyRound
              className={`h-3.5 w-3.5 shrink-0 ${
                isOllama
                  ? 'text-[#818CF8]'
                  : hasVoiceKey
                    ? 'text-emerald-400'
                    : 'text-amber-300'
              }`}
            />
            <span className="hidden xl:inline max-w-[300px] truncate">{aiStatusLabel}</span>
            <span className="hidden sm:inline xl:hidden">{aiStatusCompact}</span>
            <span className="sm:hidden">AI</span>
          </button>

          <div className="relative" ref={menuRef}>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#14171C] px-3 text-[12.5px] font-medium text-zinc-200 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
              <span>Proyek</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-white/[0.1] bg-[#14171C] p-1.5 shadow-2xl"
              >
                {onOpenProjectLibrary && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenProjectLibrary();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-indigo-200 transition-colors hover:bg-[#6366F1]/15 cursor-pointer"
                    >
                      <Layers className="h-4 w-4 text-[#818CF8]" />
                      <span className="truncate">
                        Pustaka Proyek
                      </span>
                    </button>
                    {activeProjectName && (
                      <div className="truncate px-3 pb-1.5 text-[10.5px] text-zinc-500">
                        Aktif: {activeProjectName}
                      </div>
                    )}
                    <div className="my-1 border-t border-white/[0.08]" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onExportJson();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-zinc-200 transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <Download className="h-4 w-4 text-zinc-400" />
                  <span>Simpan JSON</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => importInputRef.current?.click()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-zinc-200 transition-colors hover:bg-white/[0.06] cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-zinc-400" />
                  <span>Muat JSON</span>
                </button>

                <div className="my-1 border-t border-white/[0.08]" />

                {confirmingReset ? (
                  <div className="space-y-2 rounded-lg bg-rose-500/10 p-2.5">
                    <p className="text-[11.5px] leading-snug text-rose-200">
                      Reset cerita &amp; kembalikan karakter awal?
                    </p>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmingReset(false)}
                        className="rounded-md px-2 py-1 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingReset(false);
                          setMenuOpen(false);
                          onResetProject();
                        }}
                        className="rounded-md bg-rose-500/25 px-2.5 py-1 text-[11.5px] font-semibold text-rose-200 hover:bg-rose-500/35 cursor-pointer"
                      >
                        Ya, Reset
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmingReset(true)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-rose-300 transition-colors hover:bg-rose-500/10 cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Reset Proyek</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact mobile/tablet stepper strip */}
      <nav
        aria-label="Tahapan produksi video"
        className="border-t border-white/[0.06] px-4 py-2 lg:hidden"
      >
        <ol className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {STEP_ITEMS.map(({step, label}) => {
            const isActive = step === currentStep;
            return (
              <li key={step} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectStep(step)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#6366F1] text-white'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </header>
  );
}
