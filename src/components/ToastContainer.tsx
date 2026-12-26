import {CheckCircle2, AlertTriangle, Info, X} from 'lucide-react';
import type {ToastMessage} from '../types/studio';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({toasts, onDismiss}: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed right-4 bottom-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:right-6 sm:bottom-6"
    >
      {toasts.map((toast) => {
        const isError = toast.type === 'error';
        const isSuccess = toast.type === 'success';
        const Icon = isError ? AlertTriangle : isSuccess ? CheckCircle2 : Info;

        const iconColor = isError
          ? 'text-rose-400'
          : isSuccess
            ? 'text-emerald-400'
            : 'text-indigo-400';

        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            className="animate-toast-enter flex items-start gap-3 rounded-2xl border border-white/[0.1] bg-[#14171C]/95 p-4 shadow-xl backdrop-blur-md"
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-zinc-100 leading-snug">
                {toast.title}
              </p>
              {toast.message && (
                <p className="mt-1 text-[12.5px] text-zinc-400 leading-relaxed">
                  {toast.message}
                </p>
              )}
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    onDismiss(toast.id);
                  }}
                  className="mt-2 text-[12.5px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
                >
                  {toast.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Tutup notifikasi"
              onClick={() => onDismiss(toast.id)}
              className="rounded-lg p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
