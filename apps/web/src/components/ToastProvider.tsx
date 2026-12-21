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
                    border: 'border-[#0ECB81]/35',
                    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0ECB81]" />,
                    accent: 'bg-[#0ECB81]/12 border-[#0ECB81]/30',
                  }
                : toast.variant === 'error'
                  ? {
                      border: 'border-[#F6465D]/35',
                      icon: <AlertCircle className="h-4 w-4 shrink-0 text-[#F6465D]" />,
                      accent: 'bg-[#F6465D]/12 border-[#F6465D]/30',
                    }
                  : {
                      border: 'border-[#F0B90B]/35',
                      icon: <Info className="h-4 w-4 shrink-0 text-[#F0B90B]" />,
                      accent: 'bg-[#F0B90B]/12 border-[#F0B90B]/30',
                    };

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.97, filter: 'blur(6px)' }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: 8, scale: 0.97, filter: 'blur(6px)' }}
                transition={{ duration: 0.22, ease: BLUR_EASE }}
                role="status"
                className={`glass-panel-elevated pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 ${variantStyles.border}`}
              >
                <div
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${variantStyles.accent}`}
                >
                  {variantStyles.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#1E2329] dark:text-[#EAECEF]">{toast.title}</div>
                  {toast.description && (
                    <div className="mt-0.5 break-words font-mono text-[11px] leading-relaxed text-[#707A8A] dark:text-[#848E9C]">
                      {toast.description}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded-lg p-1 text-[#707A8A] transition hover:bg-black/[0.06] hover:text-[#1E2329] dark:text-[#848E9C] dark:hover:bg-white/[0.06] dark:hover:text-[#EAECEF]"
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
