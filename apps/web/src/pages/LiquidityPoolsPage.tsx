import { useQuery } from '@tanstack/react-query';
import {
  Droplets,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { GlassPanel, SkeletonBlock } from '../components/GlassPrimitives';
import {
  fetchVerifiedLiquidityPools,
  formatUsdCompact,
} from '../lib/liquidity-pools';

type PoolCategory = 'all' | 'stable' | 'bluechip' | 'lowrisk';

export function LiquidityPoolsPage() {
  const [search, setSearch] = useState('');
  const [chainFilter, setChainFilter] = useState('ALL');
  const [category, setCategory] = useState<PoolCategory>('all');
  const [sortBy, setSortBy] = useState<'tvl' | 'apy' | 'base'>('tvl');
  const [visibleCount, setVisibleCount] = useState(60);

  const { data: pools = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['defillama-pools'],
    queryFn: fetchVerifiedLiquidityPools,
    staleTime: 120_000,
  });

  const chains = useMemo(() => {
    const set = new Set<string>();
    for (const p of pools) set.add(p.chain);
    return ['ALL', ...Array.from(set).sort()];
  }, [pools]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pools
      .filter((p) => {
        if (chainFilter !== 'ALL' && p.chain !== chainFilter) return false;
        if (category === 'stable' && !p.stablecoin) return false;
        if (category === 'lowrisk' && p.ilRisk !== 'no') return false;
        if (
          category === 'bluechip' &&
          !/BTC|ETH|SOL|BNB|USDC|USDT/i.test(p.symbol)
        ) {
          return false;
        }
        if (q && !`${p.symbol} ${p.project} ${p.chain}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'apy') return b.apy - a.apy;
        if (sortBy === 'base') return (b.apyBase ?? 0) - (a.apyBase ?? 0);
        return b.tvlUsd - a.tvlUsd;
      });
  }, [pools, search, chainFilter, category, sortBy]);

  const totalTvl = useMemo(
    () => filtered.reduce((acc, p) => acc + p.tvlUsd, 0),
    [filtered],
  );
  const avgApy = useMemo(
    () => (filtered.length > 0 ? filtered.reduce((a, p) => a + p.apy, 0) / filtered.length : 0),
    [filtered],
  );
  const protocolCount = useMemo(
    () => new Set(filtered.map((p) => p.project)).size,
    [filtered],
  );

  return (
    <div className="space-y-5">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Droplets className="h-5 w-5 text-[#EAECEF]" />
            <h1 className="text-xl font-bold text-[#EAECEF]">Earn &amp; Liquidity Pools</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#0ECB81]/35 bg-[#0ECB81]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0ECB81]">
              <ShieldCheck className="h-3 w-3" />
              DeFiLlama Verified On-Chain Feed
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848E9C]">
            Live multi-chain pool reserves, base vs. reward APY breakdowns, and impermanent loss
            risk indicators. Read-only analytics — zero fabricated TVL or yield estimates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3 font-mono text-xs text-[#EAECEF] hover:border-[#5E6673]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh Pools
        </button>
      </GlassPanel>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#5E6673]">Filtered TVL</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#EAECEF]">
            {formatUsdCompact(totalTvl)}
          </div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#5E6673]">Mean Total APY</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-xl font-bold text-[#0ECB81]">
            <TrendingUp className="h-4 w-4" />
            {avgApy.toFixed(2)}%
          </div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#5E6673]">Active Protocols</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#EAECEF]">{protocolCount}</div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#5E6673]">Matching Pools</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#EAECEF]">{filtered.length}</div>
        </GlassPanel>
      </div>

      {/* Filters */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All Pools' },
            { id: 'stable', label: 'Stablecoins' },
            { id: 'bluechip', label: 'Blue-Chip' },
            { id: 'lowrisk', label: 'No IL Risk' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id as PoolCategory)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] font-semibold transition ${
                category === tab.id
                  ? 'border-[#EAECEF] bg-[#2B3139] text-[#EAECEF]'
                  : 'border-[#2B3139] bg-[#0B0E11] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#5E6673]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pool or protocol..."
              className="glass-input h-8 rounded-lg pl-8 pr-3 text-xs text-[#EAECEF]"
            />
          </div>
          <select
            value={chainFilter}
            onChange={(e) => setChainFilter(e.target.value)}
            className="glass-input h-8 rounded-lg px-2.5 font-mono text-xs text-[#EAECEF]"
          >
            {chains.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="glass-input h-8 rounded-lg px-2.5 font-mono text-xs text-[#EAECEF]"
          >
            <option value="tvl">Sort: TVL</option>
            <option value="apy">Sort: Total APY</option>
            <option value="base">Sort: Base APY</option>
          </select>
        </div>
      </GlassPanel>

      {/* Pools Table */}
      <GlassPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <SkeletonBlock key={`pool-sk-${idx}`} className="h-8 w-full" />
              ))}
            </div>
          ) : isError ? (
            <div className="space-y-2 py-12 text-center text-xs text-[#848E9C]">
              <div>Unable to reach DeFiLlama public yields API right now.</div>
              <button
                type="button"
                onClick={() => void refetch()}
                className="rounded border border-[#5E6673]/50 bg-[#2B3139] px-3 py-1 font-mono text-[11px] text-[#EAECEF]"
              >
                Retry Feed
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5E6673]">
              No verified pools match the selected filters.
            </div>
          ) : (
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#5E6673]">
                <tr>
                  <th className="px-4 py-3">Pool</th>
                  <th className="px-4 py-3">Protocol</th>
                  <th className="px-4 py-3">Chain</th>
                  <th className="px-4 py-3 text-right">TVL (USD)</th>
                  <th className="px-4 py-3 text-right">Base APY</th>
                  <th className="px-4 py-3 text-right">Reward APY</th>
                  <th className="px-4 py-3 text-right">Total APY</th>
                  <th className="px-4 py-3 text-right">30d Avg</th>
                  <th className="px-4 py-3 text-center">IL Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/70">
                {filtered.slice(0, visibleCount).map((pool) => (
                  <tr key={pool.pool} className="hover:bg-[#2B3139]/30">
                    <td className="whitespace-nowrap px-4 py-3 font-bold text-[#EAECEF]">
                      {pool.symbol}
                    </td>
                    <td className="px-4 py-3 text-[#848E9C]">{pool.project}</td>
                    <td className="px-4 py-3">
                      <span className="rounded border border-[#2B3139] bg-[#0B0E11] px-2 py-0.5 text-[10px] text-[#EAECEF]">
                        {pool.chain}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-[#EAECEF]">
                      {formatUsdCompact(pool.tvlUsd)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#848E9C]">
                      {pool.apyBase != null ? `${pool.apyBase.toFixed(2)}%` : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#848E9C]">
                      {pool.apyReward != null && pool.apyReward > 0
                        ? `${pool.apyReward.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#0ECB81]">
                      {pool.apy.toFixed(2)}%
                    </td>
                    <td className="px-4 py-3 text-right text-[#5E6673]">
                      {pool.apyMean30d != null ? `${pool.apyMean30d.toFixed(2)}%` : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          pool.ilRisk === 'no'
                            ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                            : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                        }`}
                      >
                        {pool.ilRisk === 'no' ? 'LOW' : 'YES'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {!isLoading && !isError && filtered.length > visibleCount && (
          <div className="flex items-center justify-center gap-3 border-t border-[#2B3139] bg-[#0B0E11] px-4 py-3 font-mono text-xs">
            <span className="text-[#848E9C]">
              Showing {visibleCount} of {filtered.length} pools
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => Math.min(filtered.length, c + 60))}
              className="rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-1 font-semibold text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]"
            >
              Show More
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(filtered.length)}
              className="rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-1 text-[#848E9C] hover:border-[#F0B90B] hover:text-[#EAECEF]"
            >
              Show All
            </button>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
