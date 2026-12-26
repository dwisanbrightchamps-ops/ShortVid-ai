import {useEffect, useState} from 'react';
import {
  X,
  Eye,
  EyeOff,
  KeyRound,
  Trash2,
  Cpu,
  Cloud,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Zap,
} from 'lucide-react';
import type {
  AiProviderMode,
  AiProviderSettings,
  OllamaNumCtx,
} from '../types/studio';
import {
  checkOllamaConnection,
  OLLAMA_CORS_GUIDANCE,
  unloadOllamaModel,
} from '../services/aiProvider';

interface ApiSettingsModalProps {
  isOpen: boolean;
  hasServerKey: boolean;
  currentCustomKey: string;
  aiSettings: AiProviderSettings;
  onSaveKey: (key: string) => void;
  onClearKey: () => void;
  onSaveAiSettings: (settings: AiProviderSettings) => void;
  onNotify?: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
  onClose: () => void;
}

const NUM_CTX_OPTIONS: OllamaNumCtx[] = [4096, 8192, 16384];

export function ApiSettingsModal({
  isOpen,
  hasServerKey,
  currentCustomKey,
  aiSettings,
  onSaveKey,
  onClearKey,
  onSaveAiSettings,
  onNotify,
  onClose,
}: ApiSettingsModalProps) {
  const [draftKey, setDraftKey] = useState(currentCustomKey);
  const [showKey, setShowKey] = useState(false);

  const [draftAi, setDraftAi] = useState<AiProviderSettings>(aiSettings);
  const [isCheckingOllama, setIsCheckingOllama] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<'idle' | 'connected' | 'error'>('idle');
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [isCorsIssue, setIsCorsIssue] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isUnloading, setIsUnloading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraftKey(currentCustomKey);
      setShowKey(false);
      setDraftAi(aiSettings);
      setOllamaStatus('idle');
      setOllamaError(null);
      setIsCorsIssue(false);
    }
  }, [isOpen, currentCustomKey, aiSettings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCheckConnection = async () => {
    setIsCheckingOllama(true);
    setOllamaError(null);
    setIsCorsIssue(false);

    const res = await checkOllamaConnection(draftAi.ollamaBaseUrl);
    setIsCheckingOllama(false);

    if (res.ok) {
      setOllamaStatus('connected');
      setAvailableModels(res.models);
      setDraftAi((prev) => ({
        ...prev,
        ollamaBaseUrl: res.baseUrl,
        ollamaModel:
          res.suggestedModel ||
          (res.models.includes(prev.ollamaModel) ? prev.ollamaModel : res.models[0] || prev.ollamaModel),
      }));
    } else {
      setOllamaStatus('error');
      setOllamaError(res.error || 'Tidak dapat terhubung ke Ollama lokal.');
      setIsCorsIssue(Boolean(res.isCorsOrMixedContent));
    }
  };

  const handleUnloadRam = async () => {
    setIsUnloading(true);
    const res = await unloadOllamaModel(draftAi);
    setIsUnloading(false);
    onNotify?.(
      res.ok ? 'success' : 'error',
      res.ok ? 'RAM Ollama dilepaskan' : 'Gagal melepas RAM Ollama',
      res.message,
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveKey(draftKey.trim());
    onSaveAiSettings({
      ...draftAi,
      ollamaBaseUrl: draftAi.ollamaBaseUrl.trim().replace(/\/+$/, '') || 'http://localhost:11434',
      ollamaModel: draftAi.ollamaModel.trim() || 'qwen3.5:4b',
    });
    onClose();
  };

  const modelChoices = Array.from(
    new Set([
      ...availableModels,
      ...(draftAi.ollamaModel ? [draftAi.ollamaModel] : []),
      'qwen3.5:4b',
    ]),
  ).filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14171C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4.5 w-4.5 text-[#818CF8]" />
            <h2 id="api-settings-title" className="text-[16px] font-semibold text-zinc-100">
              API &amp; AI Provider Settings
            </h2>
          </div>
          <button
            type="button"
            aria-label="Tutup dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-6 overflow-y-auto p-6">
            {/* SECTION 1: Brain AI Provider */}
            <section className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-zinc-100">
                  Mesin Otak AI (Naskah, Vision, SVG &amp; Puppet)
                </h3>
                <p className="text-[12.5px] text-zinc-400">
                  Pilih otak AI untuk menulis cerita, membaca gambar karakter, dan membuat SVG.
                  Audio TTS tetap memakai Gemini Free Tier dengan Mode Hemat Kuota.
                </p>
              </div>

              {/* Segmented Provider Switch */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      mode: 'gemini' as AiProviderMode,
                      title: 'Gemini Cloud',
                      desc: 'Cepat · Free Tier Cloud',
                      icon: Cloud,
                    },
                    {
                      mode: 'ollama' as AiProviderMode,
                      title: 'Ollama Lokal',
                      desc: 'Gratis Unlimited · localhost:11434',
                      icon: Cpu,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = draftAi.provider === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDraftAi((prev) => ({...prev, provider: item.mode}))
                      }
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#6366F1]/70 bg-[#6366F1]/12 text-zinc-100'
                          : 'border-white/[0.08] bg-[#0E1115] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-[#6366F1] text-white'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-zinc-100">
                          {item.title}
                        </span>
                        <span className="block text-[11.5px] text-zinc-400">
                          {item.desc}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Ollama Configuration Panel */}
              {draftAi.provider === 'ollama' && (
                <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#0E1115] p-4">
                  {/* Base URL + Check Connection Button */}
                  <div className="space-y-2">
                    <label
                      htmlFor="ollama-base-url"
                      className="block text-[12.5px] font-medium text-zinc-200"
                    >
                      Ollama Base URL
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="ollama-base-url"
                        type="url"
                        value={draftAi.ollamaBaseUrl}
                        onChange={(e) =>
                          setDraftAi((prev) => ({
                            ...prev,
                            ollamaBaseUrl: e.target.value,
                          }))
                        }
                        placeholder="http://localhost:11434"
                        className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 font-mono text-[12.5px] text-zinc-100 placeholder:text-zinc-600 focus:border-[#6366F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isCheckingOllama}
                        onClick={handleCheckConnection}
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] px-3.5 text-[12px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.14] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isCheckingOllama ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>Cek Koneksi &amp; Muat Model</span>
                      </button>
                    </div>

                    {/* Connection Status */}
                    {ollamaStatus === 'connected' && (
                      <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300 ring-1 ring-inset ring-emerald-500/20">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Terhubung! {availableModels.length} model ditemukan di Ollama lokal.
                        </span>
                      </div>
                    )}

                    {ollamaStatus === 'error' && (
                      <div className="space-y-2 rounded-lg bg-rose-500/10 px-3 py-2.5 text-[12px] text-rose-200 ring-1 ring-inset ring-rose-500/25">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                          <span>{ollamaError}</span>
                        </div>
                        {isCorsIssue && (
                          <div className="border-t border-rose-500/20 pt-2 text-[11.5px] leading-relaxed text-rose-200/90">
                            <p className="font-medium text-rose-100">Panduan singkat:</p>
                            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                              <li>
                                Jalankan lokal di <span className="font-mono">http://localhost:5173</span> (Export ZIP → <span className="font-mono">npm install</span> → <span className="font-mono">npm run dev</span>), atau
                              </li>
                              <li>
                                Setel Environment Variable <span className="font-mono">OLLAMA_ORIGINS=*</span> di Windows lalu restart Ollama.
                              </li>
                            </ol>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Model Picker */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ollama-model-select"
                      className="block text-[12.5px] font-medium text-zinc-200"
                    >
                      Pilih Model Ollama
                    </label>
                    <select
                      id="ollama-model-select"
                      value={draftAi.ollamaModel}
                      onChange={(e) =>
                        setDraftAi((prev) => ({...prev, ollamaModel: e.target.value}))
                      }
                      className="w-full rounded-xl border border-white/[0.08] bg-[#14171C] px-3 py-2 font-mono text-[12.5px] text-zinc-100 focus:border-[#6366F1] focus:outline-none cursor-pointer"
                    >
                      {modelChoices.map((modelName) => (
                        <option key={modelName} value={modelName} className="bg-[#0E1115]">
                          {modelName}
                          {modelName === 'qwen3.5:4b' ? ' (Rekomendasi)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Fast Mode: think: false */}
                  <label className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#14171C] px-3.5 py-2.5 cursor-pointer">
                    <span className="flex items-start gap-2.5 text-[12.5px] leading-snug text-zinc-200">
                      <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>
                        <strong className="font-medium text-zinc-100">
                          Fast Mode: Matikan Thinking (<span className="font-mono">think: false</span>)
                        </strong>
                        <span className="mt-0.5 block text-[11.5px] text-zinc-500">
                          Mempercepat respons 3x–5x di CPU laptop untuk model seperti qwen3.5:4b.
                        </span>
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={draftAi.ollamaThinkDisabled}
                      onChange={(e) =>
                        setDraftAi((prev) => ({
                          ...prev,
                          ollamaThinkDisabled: e.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#6366F1]"
                    />
                  </label>

                  {/* Context Length (num_ctx) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium text-zinc-200">
                        Context Length (<span className="font-mono text-zinc-400">num_ctx</span>)
                      </span>
                      <span className="font-mono text-[11.5px] text-zinc-400">
                        {draftAi.ollamaNumCtx === 8192 ? 'Rekomendasi' : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#14171C] p-1 ring-1 ring-white/[0.06]">
                      {NUM_CTX_OPTIONS.map((ctxVal) => {
                        const active = draftAi.ollamaNumCtx === ctxVal;
                        return (
                          <button
                            key={ctxVal}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setDraftAi((prev) => ({...prev, ollamaNumCtx: ctxVal}))
                            }
                            className={`rounded-lg py-1.5 font-mono text-[12px] font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#6366F1] text-white'
                                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                            }`}
                          >
                            {ctxVal}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* RAM Optimization for 16GB Laptops */}
                  <div className="space-y-2.5 border-t border-white/[0.06] pt-3.5">
                    <label className="flex items-center justify-between gap-3 text-[12.5px] text-zinc-300 cursor-pointer">
                      <span>Kosongkan RAM Ollama otomatis saat mulai Export Video</span>
                      <input
                        type="checkbox"
                        checked={draftAi.autoUnloadOllamaOnExport}
                        onChange={(e) =>
                          setDraftAi((prev) => ({
                            ...prev,
                            autoUnloadOllamaOnExport: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 shrink-0 rounded accent-[#6366F1]"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isUnloading}
                      onClick={handleUnloadRam}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#14171C] px-3 text-[12px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50 cursor-pointer"
                    >
                      {isUnloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
                      )}
                      <span>Lepaskan RAM Model Ollama</span>
                    </button>
                  </div>

                  {!isCorsIssue && ollamaStatus === 'idle' && (
                    <p className="text-[11.5px] leading-relaxed text-zinc-500">
                      {OLLAMA_CORS_GUIDANCE}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* SECTION 2: Gemini Audio TTS & Cloud Key */}
            <section className="space-y-3.5 border-t border-white/[0.08] pt-5">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-zinc-100">
                  Suara TTS &amp; Gemini API Key
                </h3>
                <p className="text-[12.5px] text-zinc-400">
                  Status server:{' '}
                  <span
                    className={
                      hasServerKey
                        ? 'font-medium text-emerald-400'
                        : 'font-medium text-amber-300'
                    }
                  >
                    {hasServerKey ? 'Key bawaan aktif' : 'Key server belum diatur'}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>Auto-fallback flash-lite-tts</span>
                </p>
              </div>

              <div>
                <label
                  htmlFor="custom-gemini-key"
                  className="mb-1.5 block text-[12.5px] font-medium text-zinc-200"
                >
                  Custom Gemini API Key (opsional)
                </label>
                <div className="relative">
                  <input
                    id="custom-gemini-key"
                    type={showKey ? 'text' : 'password'}
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    autoComplete="off"
                    placeholder="AIza..."
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0E1115] py-2.5 pr-11 pl-3.5 font-mono text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:border-[#6366F1] focus:outline-none focus:ring-1 focus:ring-[#6366F1]"
                  />
                  <button
                    type="button"
                    aria-label={showKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                    onClick={() => setShowKey((prev) => !prev)}
                    className="absolute inset-y-0 right-1 flex items-center rounded-lg px-2.5 text-zinc-400 transition-colors hover:text-zinc-200 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11.5px] text-zinc-500">
                  Disimpan lokal di browser Anda dan hanya dikirim saat memproses Gemini TTS / Cloud.
                </p>
              </div>
            </section>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#14171C] px-6 py-4">
            <div>
              {currentCustomKey && (
                <button
                  type="button"
                  onClick={() => {
                    onClearKey();
                    onClose();
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-rose-400 transition-colors hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Key</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-xl border border-white/[0.1] px-4 text-[13px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.05] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="h-10 rounded-xl bg-[#6366F1] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#5558E6] cursor-pointer"
              >
                Simpan Pengaturan
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
