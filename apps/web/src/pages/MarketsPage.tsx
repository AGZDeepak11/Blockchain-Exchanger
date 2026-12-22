import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Radio, Search, Star } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GlassPanel } from '../components/GlassPrimitives';
import {
  exchangeApi,
  formatPriceWithPrecision,
  formatSourceBadge,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';

export function MarketsPage() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [watchlistOnly, setWatchlistOnly] = useState(false);

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [], isLoading } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 10000,
  });

  const pairSymbols =
    pairs.length > 0 ? pairs.map((p) => p.symbol) : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'];
  const { feedMode, activeProvider } = useLiveExternalMarket({ symbols: pairSymbols, enabled: true });

  const totalQuoteVol = tickers.reduce((acc, t) => acc + (Number(t.quoteVolume24h) || 0), 0);

  const { data: watchlist = [] } = useQuery({
    queryKey: ['watchlist'],
    queryFn: exchangeApi.getWatchlist,
    enabled: isAuthenticated,
  });

  const toggleWatchlistMutation = useMutation({
    mutationFn: (symbol: string) => exchangeApi.toggleWatchlist(symbol),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['watchlist'] });
    },
  });

  const filtered = tickers.filter((t) => {
    const matchesSearch = t.symbol.toLowerCase().includes(search.trim().toLowerCase());
    const matchesWatchlist = !watchlistOnly || watchlist.includes(t.symbol);
    return matchesSearch && matchesWatchlist;
  });

  return (
    <div className="mx-auto max-w-[1560px] space-y-5 px-4 py-6 sm:px-6">
      <GlassPanel className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#F9FAFB]">Spot Markets &amp; Live Feeds</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                feedMode === 'SYNTHETIC'
                  ? 'border-[#6B7280]/40 bg-[#1F2937] text-[#9CA3AF]'
                  : 'border-[#10B981]/35 bg-[#10B981]/12 text-[#10B981]'
              }`}
            >
              <Radio className="h-3 w-3" />
              {feedMode === 'SYNTHETIC' ? 'SYNTHETIC ENGINE' : `${activeProvider} · LIVE`}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Real-time reference market feeds displayed alongside Exchanger internal matching engine
            bid/ask spreads and execution prices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden rounded-xl border border-[#1F2937] bg-[#050814] px-3 py-1.5 font-mono text-[11px] xl:block">
            <span className="text-[#9CA3AF]">24H Feed Vol: </span>
            <span className="font-semibold text-[#F9FAFB]">
              ${totalQuoteVol.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#6B7280]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair..."
              className="glass-input h-9 rounded-xl pl-8 pr-3.5 text-xs text-[#F9FAFB] placeholder:text-[#6B7280]"
            />
          </div>

          {isAuthenticated && (
            <button
              type="button"
              onClick={() => setWatchlistOnly((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition ${
                watchlistOnly
                  ? 'border-[#6B7280]/60 bg-[#1F2937] text-[#F9FAFB]'
                  : 'border-[#1F2937] bg-[#101522] text-[#D1D5DB] hover:text-[#F9FAFB]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${watchlistOnly ? 'fill-current' : ''}`} />
              Watchlist ({watchlist.length})
            </button>
          )}
        </div>
      </GlassPanel>

      <GlassPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F2937] bg-[#050814] font-mono text-[10px] uppercase tracking-wider text-[#6B7280]">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">Pair</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">Price</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">24h</th>
                <th className="hidden whitespace-nowrap px-3 py-3 text-right xl:table-cell">24h High / Low</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">24h Vol</th>
                <th className="hidden whitespace-nowrap px-3 py-3 text-right lg:table-cell">Bid / Ask</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2937]">
              {isLoading && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center font-mono text-[#6B7280]">
                    Loading market feeds...
                  </td>
                </tr>
              )}
              {!isLoading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center font-mono text-[#6B7280]">
                    No matching markets found.
                  </td>
                </tr>
              )}
              {filtered.map((t) => {
                const pair = pairs.find((p) => p.symbol === t.symbol);
                const precision = resolveQuotePrecision(pair);
                const badge = formatSourceBadge(t);
                const pct = Number(t.priceChangePercent24h);
                const pos = pct >= 0;
                const starred = watchlist.includes(t.symbol);
                const hasPrice = Number(t.lastPrice) > 0;

                return (
                  <tr key={t.symbol} className="transition-colors hover:bg-[#1F2937]/60">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => toggleWatchlistMutation.mutate(t.symbol)}
                            className={`transition ${
                              starred ? 'text-amber-500' : 'text-[#6B7280] hover:text-[#D1D5DB]'
                            }`}
                            aria-label={`Toggle ${t.symbol} watchlist`}
                          >
                            <Star className={`h-3.5 w-3.5 ${starred ? 'fill-current' : ''}`} />
                          </button>
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#F9FAFB]">{t.symbol}</span>
                            <span
                              title={badge.fullLabel}
                              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                badge.isSynthetic
                                  ? 'border border-[#6B7280]/40 bg-[#1F2937] text-[#9CA3AF]'
                                  : 'border border-[#6B7280]/40 bg-[#1F2937] text-[#F9FAFB]'
                              }`}
                            >
                              {badge.shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#9CA3AF]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                t.isStale
                                  ? 'bg-[#F59E0B]/100'
                                  : badge.isSynthetic
                                    ? 'bg-[#1F2937]0'
                                    : 'bg-[#10B981]/120'
                              }`}
                            />
                            {t.isStale
                              ? 'FEED STALE'
                              : badge.isSynthetic
                                ? 'SYNTHETIC LIVE'
                                : `${badge.shortLabel} LIVE`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#F9FAFB]">
                      {hasPrice ? `$${formatPriceWithPrecision(t.lastPrice, precision)}` : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          pos
                            ? 'bg-[#10B981]/15 text-[#10B981]'
                            : 'bg-[#F6465D]/15 text-[#F6465D]'
                        }`}
                      >
                        {pos ? '+' : ''}
                        {Number(t.priceChangePercent24h).toFixed(2)}%
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-right font-mono text-[11px] tabular-nums text-[#9CA3AF] xl:table-cell">
                      {Number(t.high24h) > 0 ? (
                        <div>
                          <div>${formatPriceWithPrecision(t.high24h, precision)}</div>
                          <div className="text-[10px] text-[#6B7280]">
                            ${formatPriceWithPrecision(t.low24h, precision)}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[11px] tabular-nums text-[#9CA3AF]">
                      {Number(t.quoteVolume24h) > 0
                        ? `$${Number(t.quoteVolume24h).toLocaleString(undefined, {
                            maximumFractionDigits: 0,
                          })}`
                        : '—'}
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-right font-mono text-[11px] tabular-nums text-[#E5E7EB] lg:table-cell">
                      <div>
                        {t.bestBid ? formatPriceWithPrecision(t.bestBid, precision) : '—'} /{' '}
                        {t.bestAsk ? formatPriceWithPrecision(t.bestAsk, precision) : '—'}
                      </div>
                      {t.bestBid && t.bestAsk && Number(t.bestBid) > 0 && (
                        <div className="text-[10px] text-[#6B7280]">
                          Spread{' '}
                          {(((Number(t.bestAsk) - Number(t.bestBid)) / Number(t.bestBid)) * 10000).toFixed(1)}{' '}
                          bps
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to="/exchanger"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1F2937] bg-[#050814] px-2.5 text-[11px] font-semibold text-[#F9FAFB] transition hover:border-[#6B7280]"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Swap
                        </Link>
                        <Link
                          to={`/exchange/${t.symbol.replace('/', '-')}`}
                          className="inline-flex h-7 items-center rounded-md bg-[#10B981] px-2.5 text-[11px] font-semibold text-[#050814] transition hover:bg-[#059669]"
                        >
                          Trade
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassPanel>
    </div>
  );
}
