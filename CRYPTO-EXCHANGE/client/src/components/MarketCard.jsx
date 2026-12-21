import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatCompactUsd, formatPercent, formatUsd } from '../utils/formatCurrency.js';

export function MarketCard({ market }) {
  const hasChange = market.change24hPct !== null && market.change24hPct !== undefined;
  const changeNum = hasChange ? Number(market.change24hPct) : 0;
  const routeParam = encodeURIComponent(market.symbol.replace('/', '-'));

  return (
    <Link
      to={`/trading/${routeParam}`}
      className="cx-panel block p-4 transition hover:border-[#3B82F6]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-[#F1F5F9]">{market.symbol}</span>
            {market.isStale && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-400">
                STALE
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs text-[#94A3B8]">{market.name}</div>
        </div>
        <ArrowUpRight className="h-4 w-4 text-[#94A3B8]" />
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-2">
        <span className="font-mono text-lg font-bold tabular-nums text-[#F1F5F9]">
          {formatUsd(market.price)}
        </span>
        <span
          className={`font-mono text-xs font-semibold tabular-nums ${
            !hasChange || changeNum === 0
              ? 'text-[#94A3B8]'
              : changeNum > 0
                ? 'text-[#16C784]'
                : 'text-[#EA3943]'
          }`}
        >
          {formatPercent(market.change24hPct)}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-[#262D3A] pt-2.5 font-mono text-[10px] text-[#94A3B8]">
        <span>Vol: {formatCompactUsd(market.quoteVolume24h)}</span>
        <span>MCap: {formatCompactUsd(market.marketCap)}</span>
      </div>
    </Link>
  );
}
