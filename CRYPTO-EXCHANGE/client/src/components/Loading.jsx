import { Loader2 } from 'lucide-react';

export function Loading({ label = 'Loading market and wallet data...' }) {
  return (
    <div className="flex min-h-[200px] items-center justify-center gap-2.5 font-mono text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
      <span>{label}</span>
    </div>
  );
}
