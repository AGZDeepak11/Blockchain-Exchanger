import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Flame, Radio, Search, Star, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GlassPanel, SkeletonBlock } from '../components/GlassPrimitives';
import {
  exchangeApi,
  formatPriceWithPrecision,
  formatSourceBadge,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';

type MarketTab = 'all' | 'watchlist' | 'gainers' | 'losers';
type SortKey = 'symbol' | 'price' | 'change' | 'volume';

export function MarketsPage() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<MarketTab>('all');
  const [sortBy, setSortBy] = useState<SortKey>('volume');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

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

  const highlights = useMemo(() => {
    const valid = tickers.filter((t) => Number(t.lastPrice) > 0);
    const byGain = [...valid].sort(
      (a, b) => Number(b.priceChangePercent24h) - Number(a.priceChangePercent24h),
    );
    const byVol = [...valid].sort(
      (a, b) => (Number(b.quoteVolume24h) || 0) - (Number(a.quoteVolume24h) || 0),
    );
    const losers = valid.filter((t) => Number(t.priceChangePercent24h) < 0);
    return {
      topGainer: byGain[0],
      topLoser: losers.length > 0 ? losers[losers.length - 1] : byGain[byGain.length - 1],
      hasNegativeLoser: losers.length > 0,
      topVolume: byVol[0],
    };
  }, [tickers]);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(key);
      setSortDir('desc');
    }
  };

  const filtered = useMemo(() => {
    return tickers
      .filter((t) => {
        const matchesSearch = t.symbol.toLowerCase().includes(search.trim().toLowerCase());
        if (!matchesSearch) return false;
        if (tab === 'watchlist') return watchlist.includes(t.symbol);
        if (tab === 'gainers') return Number(t.priceChangePercent24h) > 0;
        if (tab === 'losers') return Number(t.priceChangePercent24h) < 0;
        return true;
      })
      .sort((a, b) => {
        const mult = sortDir === 'desc' ? -1 : 1;
        if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol) * mult;
        if (sortBy === 'price') return (Number(a.lastPrice) - Number(b.lastPrice)) * mult;
        if (sortBy === 'change') {
          return (Number(a.priceChangePercent24h) - Number(b.priceChangePercent24h)) * mult;
        }
        return ((Number(a.quoteVolume24h) || 0) - (Number(b.quoteVolume24h) || 0)) * mult;
      });
  }, [tickers, search, tab, watchlist, sortBy, sortDir]);

  return (
    <div className="space-y-4">
      {/* Binance / Bybit Top Movers Strip */}
      {tickers.length > 0 && (
        <div className="grid gap-3 md:grid-cols-3">
          {[
            { label: 'Top Gainer', icon: TrendingUp, item: highlights.topGainer, accent: 'text-[#0ECB81]' },
            {
              label: highlights.hasNegativeLoser ? 'Top Loser' : 'Smallest 24h Move',
              icon: TrendingDown,
              item: highlights.topLoser,
              accent: highlights.hasNegativeLoser ? 'text-[#F6465D]' : 'text-[#848E9C]',
            },
            { label: 'Highest 24h Volume', icon: Flame, item: highlights.topVolume, accent: 'text-[#F0B90B]' },
          ].map(({ label, icon: Icon, item, accent }) => {
            if (!item) return null;
            const pair = pairs.find((p) => p.symbol === item.symbol);
            const precision = resolveQuotePrecision(pair);
            const pct = Number(item.priceChangePercent24h);
            return (
              <Link key={label} to={`/exchange/${item.symbol.replace('/', '-')}`}>
                <GlassPanel hoverable className="flex items-center justify-between p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#5E6673]">
                      <Icon className={`h-3.5 w-3.5 ${accent}`} />
                      {label}
                    </div>
                    <div className="font-mono text-sm font-bold text-[#EAECEF]">{item.symbol}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-bold text-[#EAECEF]">
                      ${formatPriceWithPrecision(item.lastPrice, precision)}
                    </div>
                    <div className={`text-[11px] font-semibold ${pct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {pct >= 0 ? '+' : ''}
                      {pct.toFixed(2)}%
                    </div>
                  </div>
                </GlassPanel>
              </Link>
            );
          })}
        </div>
      )}

      <GlassPanel className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#EAECEF]">Spot Markets &amp; Live Feeds</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                feedMode === 'SYNTHETIC'
                  ? 'border-[#5E6673]/40 bg-[#2B3139] text-[#848E9C]'
                  : 'border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]'
              }`}
            >
              <Radio className="h-3 w-3" />
              {feedMode === 'SYNTHETIC' ? 'SYNTHETIC ENGINE' : `${activeProvider} · LIVE`}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848E9C]">
            Real-time reference market feeds displayed alongside Exchanger internal matching engine
            bid/ask spreads and execution prices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden rounded-xl border border-[#2B3139] bg-[#0B0E11] px-3 py-1.5 font-mono text-[11px] xl:block">
            <span className="text-[#848E9C]">24H Feed Vol: </span>
            <span className="font-semibold text-[#EAECEF]">
              ${totalQuoteVol.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#5E6673]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair..."
              className="glass-input h-9 rounded-xl pl-8 pr-3.5 text-xs text-[#EAECEF] placeholder:text-[#5E6673]"
            />
          </div>
        </div>
      </GlassPanel>

      {/* Category Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'all', label: `All Spot (${tickers.length})` },
          ...(isAuthenticated ? [{ id: 'watchlist', label: `Watchlist (${watchlist.length})` }] : []),
          { id: 'gainers', label: 'Top Gainers' },
          { id: 'losers', label: 'Top Losers' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as MarketTab)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-mono text-[11px] font-semibold transition ${
              tab === item.id
                ? 'border-[#EAECEF] bg-[#2B3139] text-[#EAECEF]'
                : 'border-[#2B3139] bg-[#161A1E] text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            {item.id === 'watchlist' && <Star className="h-3 w-3 fill-current" />}
            {item.label}
          </button>
        ))}
      </div>

      <GlassPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#2B3139] bg-[#0B0E11] font-mono text-[10px] uppercase tracking-wider text-[#5E6673]">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">
                  <button type="button" onClick={() => handleSort('symbol')} className="hover:text-[#EAECEF]">
                    Pair {sortBy === 'symbol' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th className="whitespace-nowrap px-3 py-3 text-right">
                  <button type="button" onClick={() => handleSort('price')} className="hover:text-[#EAECEF]">
                    Price {sortBy === 'price' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th className="whitespace-nowrap px-3 py-3 text-right">
                  <button type="button" onClick={() => handleSort('change')} className="hover:text-[#EAECEF]">
                    24h {sortBy === 'change' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th className="hidden whitespace-nowrap px-3 py-3 text-right xl:table-cell">24h High / Low</th>
                <th className="whitespace-nowrap px-3 py-3 text-right">
                  <button type="button" onClick={() => handleSort('volume')} className="hover:text-[#EAECEF]">
                    24h Vol {sortBy === 'volume' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th className="hidden whitespace-nowrap px-3 py-3 text-right lg:table-cell">Bid / Ask</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {isLoading &&
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={`sk-${idx}`}>
                    <td colSpan={7} className="px-4 py-3">
                      <SkeletonBlock className="h-7 w-full" />
                    </td>
                  </tr>
                ))}
              {!isLoading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center font-mono text-[#5E6673]">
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
                  <tr key={t.symbol} className="transition-colors hover:bg-[#2B3139]/60">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => toggleWatchlistMutation.mutate(t.symbol)}
                            className={`transition ${
                              starred ? 'text-amber-500' : 'text-[#5E6673] hover:text-[#D1D5DB]'
                            }`}
                            aria-label={`Toggle ${t.symbol} watchlist`}
                          >
                            <Star className={`h-3.5 w-3.5 ${starred ? 'fill-current' : ''}`} />
                          </button>
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#EAECEF]">{t.symbol}</span>
                            <span
                              title={badge.fullLabel}
                              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                badge.isSynthetic
                                  ? 'border border-[#5E6673]/40 bg-[#2B3139] text-[#848E9C]'
                                  : 'border border-[#5E6673]/40 bg-[#2B3139] text-[#EAECEF]'
                              }`}
                            >
                              {badge.shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#848E9C]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                t.isStale
                                  ? 'bg-[#F59E0B]/100'
                                  : badge.isSynthetic
                                    ? 'bg-[#5E6673]'
                                    : 'bg-[#0ECB81]'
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
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#EAECEF]">
                      {hasPrice ? `$${formatPriceWithPrecision(t.lastPrice, precision)}` : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          pos
                            ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                            : 'bg-[#F6465D]/15 text-[#F6465D]'
                        }`}
                      >
                        {pos ? '+' : ''}
                        {Number(t.priceChangePercent24h).toFixed(2)}%
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-right font-mono text-[11px] tabular-nums text-[#848E9C] xl:table-cell">
                      {Number(t.high24h) > 0 ? (
                        <div>
                          <div>${formatPriceWithPrecision(t.high24h, precision)}</div>
                          <div className="text-[10px] text-[#5E6673]">
                            ${formatPriceWithPrecision(t.low24h, precision)}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[11px] tabular-nums text-[#848E9C]">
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
                        <div className="text-[10px] text-[#5E6673]">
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
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 text-[11px] font-semibold text-[#EAECEF] transition hover:border-[#5E6673]"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Swap
                        </Link>
                        <Link
                          to={`/exchange/${t.symbol.replace('/', '-')}`}
                          className="inline-flex h-7 items-center rounded-md bg-[#0ECB81] px-2.5 text-[11px] font-semibold text-[#0B0E11] transition hover:bg-[#059669]"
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
