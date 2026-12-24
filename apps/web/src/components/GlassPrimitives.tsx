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
      className={`rounded-xl ${elevated ? 'glass-panel-elevated' : 'glass-panel'} ${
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
      className={`animate-pulse rounded-md bg-[#2B3139]/70 ${className}`}
      aria-hidden="true"
    />
  );
}

export type StatusPillTone = 'live' | 'sim' | 'gold' | 'buy' | 'sell' | 'neutral';

const PILL_STYLES: Record<StatusPillTone, string> = {
  live: 'border-[#0ECB81]/35 bg-[#0ECB81]/10 text-[#0ECB81]',
  sim: 'border-[#F0B90B]/35 bg-[#F0B90B]/10 text-[#F0B90B]',
  gold: 'border-[#F0B90B]/40 bg-[#F0B90B]/12 text-[#F0B90B]',
  buy: 'border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]',
  sell: 'border-[#F6465D]/35 bg-[#F6465D]/12 text-[#F6465D]',
  neutral: 'border-[#2B3139] bg-[#0B0E11] text-[#848E9C]',
};

export function StatusPill({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: StatusPillTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${PILL_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

interface PageHeaderProps {
  icon?: ReactNode;
  title: string;
  badge?: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  icon,
  title,
  badge,
  subtitle,
  actions,
  className = '',
}: PageHeaderProps) {
  return (
    <GlassPanel
      className={`flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5 ${className}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          {icon && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B0E11] text-[#F0B90B]">
              {icon}
            </span>
          )}
          <h1 className="text-xl font-bold tracking-tight text-[#EAECEF]">{title}</h1>
          {badge}
        </div>
        {subtitle && (
          <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-[#848E9C]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </GlassPanel>
  );
}

interface KpiCardProps {
  label: string;
  value: ReactNode;
  sublabel?: ReactNode;
  tone?: 'default' | 'buy' | 'sell' | 'gold';
  className?: string;
}

const KPI_VALUE_TONE: Record<NonNullable<KpiCardProps['tone']>, string> = {
  default: 'text-[#EAECEF]',
  buy: 'text-[#0ECB81]',
  sell: 'text-[#F6465D]',
  gold: 'text-[#F0B90B]',
};

export function KpiCard({
  label,
  value,
  sublabel,
  tone = 'default',
  className = '',
}: KpiCardProps) {
  return (
    <GlassPanel className={`p-4 ${className}`}>
      <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#5E6673]">
        {label}
      </div>
      <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${KPI_VALUE_TONE[tone]}`}>
        {value}
      </div>
      {sublabel && <div className="mt-1 font-mono text-[11px] text-[#848E9C]">{sublabel}</div>}
    </GlassPanel>
  );
}

interface EmptyStateCardProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyStateCard({ title, description, action }: EmptyStateCardProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[#2B3139] bg-[#161A1E] px-6 py-10 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[#2B3139] bg-[#0B0E11] text-[#F0B90B]">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-[#EAECEF]">{title}</h3>
      {description && <p className="mt-1 max-w-md text-xs text-[#848E9C]">{description}</p>}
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
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 px-4 py-3 text-xs text-[#EAECEF]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F6465D]" />
        <div>
          <div className="font-semibold text-[#F6465D]">{title}</div>
          <p className="mt-0.5 text-[#EAECEF]">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-[#2B3139] bg-[#1E2329] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#EAECEF] transition-colors hover:border-[#F0B90B]"
        >
          Retry
        </button>
      )}
    </div>
  );
}

interface SummaryStatTileProps {
  label: string;
  value: ReactNode;
  sublabel?: ReactNode;
  className?: string;
}

export function SummaryStatTile({
  label,
  value,
  sublabel,
  className = '',
}: SummaryStatTileProps) {
  return (
    <GlassPanel className={`px-4 py-3.5 ${className}`}>
      <div className="font-mono text-[10px] uppercase tracking-wider text-[#5E6673]">{label}</div>
      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#EAECEF]">{value}</div>
      {sublabel && <div className="mt-0.5 font-mono text-[10px] text-[#848E9C]">{sublabel}</div>}
    </GlassPanel>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#2B3139] bg-[#1E2329] p-5 shadow-2xl">
        <h2 id="confirm-dialog-title" className="text-sm font-bold text-[#EAECEF]">
          {title}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#848E9C]">{description}</p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3.5 py-1.5 text-xs font-medium text-[#848E9C] transition-colors hover:border-[#F0B90B] hover:text-[#EAECEF] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
              danger
                ? 'bg-[#F6465D] text-white hover:bg-[#F6465D]/90'
                : 'bg-[#F0B90B] text-[#0B0E11] hover:bg-[#FCD535]'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
