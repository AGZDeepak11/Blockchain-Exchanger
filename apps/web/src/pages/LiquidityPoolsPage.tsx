import { useQuery } from '@tanstack/react-query';
import {
  Droplets,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { GlassPanel } from '../components/GlassPrimitives';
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
            <Droplets className="h-5 w-5 text-[#F9FAFB]" />
            <h1 className="text-xl font-bold text-[#F9FAFB]">Earn &amp; Liquidity Pools</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#10B981]">
              <ShieldCheck className="h-3 w-3" />
              DeFiLlama Verified On-Chain Feed
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Live multi-chain pool reserves, base vs. reward APY breakdowns, and impermanent loss
            risk indicators. Read-only analytics — zero fabricated TVL or yield estimates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#050814] px-3 font-mono text-xs text-[#F9FAFB] hover:border-[#6B7280]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh Pools
        </button>
      </GlassPanel>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#6B7280]">Filtered TVL</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#F9FAFB]">
            {formatUsdCompact(totalTvl)}
          </div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#6B7280]">Mean Total APY</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-xl font-bold text-[#10B981]">
            <TrendingUp className="h-4 w-4" />
            {avgApy.toFixed(2)}%
          </div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#6B7280]">Active Protocols</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#F9FAFB]">{protocolCount}</div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="font-mono text-[10px] uppercase text-[#6B7280]">Matching Pools</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#F9FAFB]">{filtered.length}</div>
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
                  ? 'border-[#F9FAFB] bg-[#1F2937] text-[#F9FAFB]'
                  : 'border-[#1F2937] bg-[#050814] text-[#9CA3AF] hover:text-[#F9FAFB]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#6B7280]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pool or protocol..."
              className="glass-input h-8 rounded-lg pl-8 pr-3 text-xs text-[#F9FAFB]"
            />
          </div>
          <select
            value={chainFilter}
            onChange={(e) => setChainFilter(e.target.value)}
            className="glass-input h-8 rounded-lg px-2.5 font-mono text-xs text-[#F9FAFB]"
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
            className="glass-input h-8 rounded-lg px-2.5 font-mono text-xs text-[#F9FAFB]"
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
            <div className="py-12 text-center font-mono text-xs text-[#6B7280]">
              Loading verified on-chain pools from DeFiLlama...
            </div>
          ) : isError ? (
            <div className="space-y-2 py-12 text-center text-xs text-[#9CA3AF]">
              <div>Unable to reach DeFiLlama public yields API right now.</div>
              <button
                type="button"
                onClick={() => void refetch()}
                className="rounded border border-[#6B7280]/50 bg-[#1F2937] px-3 py-1 font-mono text-[11px] text-[#F9FAFB]"
              >
                Retry Feed
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6B7280]">
              No verified pools match the selected filters.
            </div>
          ) : (
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#1F2937] bg-[#050814] text-[10px] uppercase text-[#6B7280]">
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
              <tbody className="divide-y divide-[#1F2937]/70">
                {filtered.slice(0, 60).map((pool) => (
                  <tr key={pool.pool} className="hover:bg-[#1F2937]/30">
                    <td className="whitespace-nowrap px-4 py-3 font-bold text-[#F9FAFB]">
                      {pool.symbol}
                    </td>
                    <td className="px-4 py-3 text-[#9CA3AF]">{pool.project}</td>
                    <td className="px-4 py-3">
                      <span className="rounded border border-[#1F2937] bg-[#050814] px-2 py-0.5 text-[10px] text-[#F9FAFB]">
                        {pool.chain}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-[#F9FAFB]">
                      {formatUsdCompact(pool.tvlUsd)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#9CA3AF]">
                      {pool.apyBase != null ? `${pool.apyBase.toFixed(2)}%` : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#9CA3AF]">
                      {pool.apyReward != null && pool.apyReward > 0
                        ? `${pool.apyReward.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#10B981]">
                      {pool.apy.toFixed(2)}%
                    </td>
                    <td className="px-4 py-3 text-right text-[#6B7280]">
                      {pool.apyMean30d != null ? `${pool.apyMean30d.toFixed(2)}%` : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          pool.ilRisk === 'no'
                            ? 'bg-[#10B981]/15 text-[#10B981]'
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
      </GlassPanel>
    </div>
  );
}
