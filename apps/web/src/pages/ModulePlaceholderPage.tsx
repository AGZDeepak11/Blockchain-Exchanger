import { ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyStateCard } from '../components/GlassPrimitives';

interface ModulePlaceholderPageProps {
  title: string;
  phase: string;
  description: string;
  capabilities: string[];
  safetyNote: string;
  primaryCtaTo?: string;
  primaryCtaLabel?: string;
}

export function ModulePlaceholderPage({
  title,
  phase,
  description,
  capabilities,
  safetyNote,
  primaryCtaTo = '/trade/BTC-USDT',
  primaryCtaLabel = 'Open Spot Terminal',
}: ModulePlaceholderPageProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1F2937] pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded border border-[#1F2937] bg-[#101522] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#F9FAFB]">
            <Clock className="h-3 w-3 text-[#6B7280]" />
            <span>{phase} · NOT STARTED</span>
          </div>
          <h1 className="mt-2 text-xl font-bold text-[#F9FAFB]">{title}</h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#9CA3AF]">{description}</p>
        </div>

        <Link
          to={primaryCtaTo}
          className="vx-btn-gold inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs"
        >
          <span>{primaryCtaLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <EmptyStateCard
        title={`${title} is scheduled for ${phase}`}
        description="Unimplemented services and live quotes are never faked. Backend adapters, database schemas, and automated tests will be delivered in this phase."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#1F2937] bg-[#101522] p-5">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
            Planned Scope
          </h2>
          <ul className="mt-3 space-y-2 text-xs text-[#F9FAFB]">
            {capabilities.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F9FAFB]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-[#1F2937] bg-[#101522] p-5">
          <h2 className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#F9FAFB]">
            <ShieldCheck className="h-4 w-4 text-[#9CA3AF]" />
            Security &amp; Compliance Boundary
          </h2>
          <p className="mt-3 text-xs leading-relaxed text-[#9CA3AF]">{safetyNote}</p>
        </div>
      </div>
    </div>
  );
}
