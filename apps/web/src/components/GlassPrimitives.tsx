import { AlertCircle, Inbox } from 'lucide-react';
import { HTMLAttributes, ReactNode } from 'react';

export const BLUR_EASE = [0.22, 1, 0.36, 1] as const;

interface BlurSectionProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  delay?: number;
  className?: string;
}

export function BlurSection({
  children,
  delay: _delay,
  className = '',
  ...rest
}: BlurSectionProps) {
  return (
    <div className={className} {...rest}>
      {children}
    </div>
  );
}

interface GlassPanelProps {
  children: ReactNode;
  elevated?: boolean;
  hoverable?: boolean;
  className?: string;
}

export function GlassPanel({
  children,
  elevated = false,
  hoverable = false,
  className = '',
}: GlassPanelProps) {
  return (
    <div
      className={`rounded-lg ${elevated ? 'glass-panel-elevated' : 'glass-panel'} ${
        hoverable ? 'glass-card-hover' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function AmbientBackdrop() {
  return null;
}

export function SkeletonBlock({ className = 'h-5 w-full' }: { className?: string }) {
  return (
    <div
      className={`rounded-md bg-[#1F2937] ${className}`}
      aria-hidden="true"
    />
  );
}

interface EmptyStateCardProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyStateCard({ title, description, action }: EmptyStateCardProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-[#1F2937] bg-[#101522] px-6 py-10 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-[#6B7280]/30 bg-[#1F2937] text-[#F9FAFB]">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-[#F9FAFB]">{title}</h3>
      {description && <p className="mt-1 max-w-md text-xs text-[#9CA3AF]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface ErrorBannerProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorBanner({ title = 'Request failed', message, onRetry }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#F9FAFB]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
        <div>
          <div className="font-semibold text-[#EF4444]">{title}</div>
          <div className="mt-0.5 text-[#F9FAFB]/90">{message}</div>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-[#6B7280]/40 bg-[#1F2937] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]"
        >
          Retry
        </button>
      )}
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050814]/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ex-confirm-title"
    >
      <div className="w-full max-w-md rounded-lg border border-[#6B7280]/30 bg-[#1F2937] p-5">
        <h2 id="ex-confirm-title" className="text-sm font-bold text-[#F9FAFB]">
          {title}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#9CA3AF]">{description}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[#6B7280]/40 bg-[#101522] px-3.5 py-2 text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              destructive
                ? 'bg-[#EF4444] text-white hover:opacity-90'
                : 'bg-[#F9FAFB] text-[#050814] hover:bg-[#E5E7EB]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
