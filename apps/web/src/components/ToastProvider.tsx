import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { BLUR_EASE } from './GlassPrimitives';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const MAX_VISIBLE_TOASTS = 5;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ title, description, variant = 'info', durationMs = 4500 }: ToastInput) => {
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      setToasts((prev) => {
        const next = [...prev, { id, title, description, variant }];
        if (next.length > MAX_VISIBLE_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
          for (const item of evicted) {
            const t = timersRef.current.get(item.id);
            if (t !== undefined) {
              window.clearTimeout(t);
              timersRef.current.delete(item.id);
            }
          }
          return next.slice(next.length - MAX_VISIBLE_TOASTS);
        }
        return next;
      });

      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }
    },
    [dismissToast],
  );

  useEffect(() => {
    const activeTimers = timersRef.current;
    return () => {
      for (const timer of activeTimers.values()) {
        window.clearTimeout(timer);
      }
      activeTimers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const variantStyles =
              toast.variant === 'success'
                ? {
                    border: 'border-[#10B981]/40',
                    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10B981]" />,
                    accent: 'bg-[#10B981]/10 border-[#10B981]/30',
                  }
                : toast.variant === 'error'
                  ? {
                      border: 'border-[#F6465D]/40',
                      icon: <AlertCircle className="h-4 w-4 shrink-0 text-[#F6465D]" />,
                      accent: 'bg-[#F6465D]/10 border-[#F6465D]/30',
                    }
                  : {
                      border: 'border-[#6B7280]/40',
                      icon: <Info className="h-4 w-4 shrink-0 text-[#F9FAFB]" />,
                      accent: 'bg-[#1F2937] border-[#6B7280]/40',
                    };

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.16, ease: BLUR_EASE }}
                role="status"
                className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-[#101522] p-3.5 ${variantStyles.border}`}
              >
                <div
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${variantStyles.accent}`}
                >
                  {variantStyles.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#F9FAFB]">{toast.title}</div>
                  {toast.description && (
                    <div className="mt-0.5 break-words font-mono text-[11px] leading-relaxed text-[#9CA3AF]">
                      {toast.description}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded-md p-1 text-[#6B7280] transition hover:bg-[#1F2937] hover:text-[#F9FAFB]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
