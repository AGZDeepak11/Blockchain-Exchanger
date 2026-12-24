import { useQuery } from '@tanstack/react-query';
import { OrderSide } from '@visionx/shared';
import { ArrowLeftRight, Radio, TrendingDown, TrendingUp, Vault } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BlurSection, GlassPanel } from '../components/GlassPrimitives';
import { exchangeApi, formatPriceWithPrecision } from '../lib/exchange-api';
import { formatAssetAmount, formatUsd } from '../lib/format';
import { useAuth } from '../lib/auth-context';
import {
  buildPortfolioEquitySeries,
  computeLivePortfolioMetrics,
} from '../lib/portfolio-analytics';
import { useLiveExternalMarket } from '../lib/live-market-feed';

const SLICE_COLORS = [
  '#2563EB', // blue
  '#0ECB81', // emerald
  '#06B6D4', // cyan
  '#8B5CF6', // violet
  '#F59E0B', // amber
  '#F6465D', // rose
];

const EQUITY_W = 680;
const EQUITY_H = 210;
const EQUITY_PAD = { top: 18, right: 16, bottom: 26, left: 16 };

export function PortfolioPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [activeAsset, setActiveAsset] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { data: portfolio, isLoading } = useQuery({
    queryKey: ['portfolio'],
    queryFn: exchangeApi.getPortfolio,
    enabled: isAuthenticated,
    refetchInterval: 8000,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 8000,
    enabled: isAuthenticated,
  });

  const { data: myTrades = [] } = useQuery({
    queryKey: ['my-trades', 'ALL'],
    queryFn: () => exchangeApi.getMyTrades(),
    enabled: isAuthenticated,
    refetchInterval: 10000,
  });

  const { data: btcCandles } = useQuery({
    queryKey: ['candles', 'BTC/USDT', '15m'],
    queryFn: () => exchangeApi.getCandles('BTC/USDT', '15m'),
    enabled: isAuthenticated,
    staleTime: 25000,
  });
  const { data: ethCandles } = useQuery({
    queryKey: ['candles', 'ETH/USDT', '15m'],
    queryFn: () => exchangeApi.getCandles('ETH/USDT', '15m'),
    enabled: isAuthenticated,
    staleTime: 25000,
  });
  const { data: solCandles } = useQuery({
    queryKey: ['candles', 'SOL/USDT', '15m'],
    queryFn: () => exchangeApi.getCandles('SOL/USDT', '15m'),
    enabled: isAuthenticated,
    staleTime: 25000,
  });

  useLiveExternalMarket({
    symbols: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'],
    enabled: isAuthenticated,
  });

  const live = useMemo(
    () => computeLivePortfolioMetrics(portfolio, tickers),
    [portfolio, tickers],
  );

  const equitySeries = useMemo(
    () =>
      buildPortfolioEquitySeries(live.allocations, {
        BTC: btcCandles?.candles,
        ETH: ethCandles?.candles,
        SOL: solCandles?.candles,
      }),
    [btcCandles?.candles, ethCandles?.candles, live.allocations, solCandles?.candles],
  );

  const equityChartGeometry = useMemo(() => {
    if (equitySeries.length < 2) return null;
    const values = equitySeries.map((pt) => pt.valueUsdt);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const span = Math.max(maxVal - minVal, Math.max(maxVal * 0.002, 1));
    const plotW = EQUITY_W - EQUITY_PAD.left - EQUITY_PAD.right;
    const plotH = EQUITY_H - EQUITY_PAD.top - EQUITY_PAD.bottom;

    const coords = equitySeries.map((pt, idx) => {
      const x = EQUITY_PAD.left + (idx / Math.max(equitySeries.length - 1, 1)) * plotW;
      const y =
        EQUITY_PAD.top +
        plotH -
        ((pt.valueUsdt - minVal) / span) * (plotH * 0.86) -
        plotH * 0.07;
      return { x, y, ...pt };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const last = coords[coords.length - 1];
    const first = coords[0];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(EQUITY_PAD.top + plotH).toFixed(1)} L ${first.x.toFixed(1)} ${(EQUITY_PAD.top + plotH).toFixed(1)} Z`;

    const isPositive = last.valueUsdt >= first.valueUsdt;
    return { coords, linePath, areaPath, minVal, maxVal, isPositive };
  }, [equitySeries]);

  const donutSlices = useMemo(() => {
    const positive = live.allocations.filter((a) => a.liveUsdtValueNum > 0);
    const totalPct = positive.reduce((acc, s) => acc + s.liveAllocationPercent, 0) || 100;
    const radius = 64;
    const circumference = 2 * Math.PI * radius;

    let offsetAcc = 0;
    return positive.map((item, idx) => {
      const share = item.liveAllocationPercent / totalPct;
      const length = share * circumference;
      const slice = {
        ...item,
        color: SLICE_COLORS[idx % SLICE_COLORS.length],
        circumference,
        dashArray: `${length} ${circumference - length}`,
        dashOffset: -offsetAcc,
      };
      offsetAcc += length;
      return slice;
    });
  }, [live.allocations]);

  const maxAbsPnl = useMemo(() => {
    const maxVal = live.allocations.reduce(
      (m, a) => Math.max(m, Math.abs(a.liveUnrealizedPnlNum)),
      0,
    );
    return maxVal > 0 ? maxVal : 1;
  }, [live.allocations]);

  if (!authLoading && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const availRatio =
    live.totalValueUsdt > 0
      ? Math.min(100, (live.availableValueUsdt / live.totalValueUsdt) * 100)
      : 100;
  const lockedRatio =
    live.totalValueUsdt > 0
      ? Math.min(100, (live.lockedValueUsdt / live.totalValueUsdt) * 100)
      : 0;

  const selectedSlice = donutSlices.find((s) => s.assetSymbol === activeAsset) ?? null;
  const hoveredEquity =
    hoverIdx !== null && equityChartGeometry?.coords[hoverIdx]
      ? equityChartGeometry.coords[hoverIdx]
      : equityChartGeometry?.coords[equityChartGeometry.coords.length - 1] ?? null;

  const dayPos = live.dayChangeUsdt >= 0;
  const unrealPos = live.unrealizedPnlUsdt >= 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#EAECEF]">Portfolio &amp; Real-Time P&amp;L</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                live.isLiveStreamed
                  ? 'border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]'
                  : 'border-[#5E6673]/40 bg-[#2B3139] text-[#848E9C]'
              }`}
            >
              <Radio className="h-3 w-3" />
              {live.isLiveStreamed ? 'LIVE MARK-TO-MARKET' : 'SYNTHETIC VALUATION'}
            </span>
            <span className="rounded-md border border-amber-300/60 bg-[#F59E0B]/10/90 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-800">
              SIMULATED PORTFOLIO
            </span>
          </div>
          <p className="mt-1 font-mono text-xs text-[#848E9C]">
            Valuation Source: {live.feedLabel} · Synced{' '}
            {portfolio ? new Date(portfolio.valuationTimestamp).toLocaleTimeString() : '—'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/wallet"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3.5 text-xs font-semibold text-[#EAECEF] transition hover:border-[#F0B90B] hover:text-[#F0B90B]"
          >
            <Vault className="h-3.5 w-3.5 text-[#EAECEF]" />
            Hot Wallet
          </Link>
          <Link
            to="/exchanger"
            className="vx-btn-gold inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs shadow-sm"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Instant Exchanger
          </Link>
        </div>
      </GlassPanel>

      {/* Top Real-Time KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <BlurSection delay={0.02} className="h-full">
          <GlassPanel className="flex h-full flex-col justify-between p-5">
            <div className="text-xs font-medium text-[#848E9C]">Total Live Portfolio Equity</div>
            <div className="my-2 font-mono text-2xl font-bold tabular-nums text-[#EAECEF]">
              {isLoading && !portfolio
                ? '...'
                : `$${live.totalValueUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`}
            </div>
            <div className="font-mono text-[11px] text-[#848E9C]">
              Avail ${live.availableValueUsdt.toFixed(2)} · Escrow ${live.lockedValueUsdt.toFixed(2)}
            </div>
          </GlassPanel>
        </BlurSection>

        <BlurSection delay={0.05} className="h-full">
          <GlassPanel className="flex h-full flex-col justify-between p-5">
            <div className="flex items-center justify-between text-xs font-medium text-[#848E9C]">
              <span>24H Holdings Mark-to-Market</span>
              {dayPos ? (
                <TrendingUp className="h-4 w-4 text-[#0ECB81]" />
              ) : (
                <TrendingDown className="h-4 w-4 text-[#F6465D]" />
              )}
            </div>
            <div
              className={`my-2 font-mono text-2xl font-bold tabular-nums ${
                dayPos ? 'text-[#0ECB81]' : 'text-[#F6465D]'
              }`}
            >
              {dayPos ? '+' : ''}${live.dayChangeUsdt.toFixed(2)}
            </div>
            <div className="font-mono text-[11px] text-[#848E9C]">
              24h Change: {dayPos ? '+' : ''}
              {live.dayChangePct.toFixed(2)}% across active holdings
            </div>
          </GlassPanel>
        </BlurSection>

        <BlurSection delay={0.08} className="h-full">
          <GlassPanel className="flex h-full flex-col justify-between p-5">
            <div className="text-xs font-medium text-[#848E9C]">Unrealized &amp; Realized P&amp;L</div>
            <div
              className={`my-2 font-mono text-2xl font-bold tabular-nums ${
                unrealPos ? 'text-[#0ECB81]' : 'text-[#F6465D]'
              }`}
            >
              {live.unrealizedPnlUsdt > 0 ? '+$' : live.unrealizedPnlUsdt < 0 ? '-$' : '$'}
              {Math.abs(live.unrealizedPnlUsdt).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="font-mono text-[11px] text-[#848E9C]">
              Realized P&amp;L: ${live.realizedPnlUsdt.toFixed(2)} ({live.tradeCount} fills)
            </div>
          </GlassPanel>
        </BlurSection>

        <BlurSection delay={0.11} className="h-full">
          <GlassPanel className="flex h-full flex-col justify-between p-5">
            <div className="text-xs font-medium text-[#848E9C]">30D Exchange Turnover</div>
            <div className="my-2 font-mono text-2xl font-bold tabular-nums text-[#EAECEF]">
              ${live.tradingVolume30dUsdt.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
            <div className="font-mono text-[11px] text-[#848E9C]">
              Spot + Instant Convert executions
            </div>
          </GlassPanel>
        </BlurSection>
      </div>

      {/* Analytics Row 1: 24H Live Portfolio Trajectory + Donut Chart */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Interactive Portfolio Value Trajectory */}
        <GlassPanel className="flex flex-col justify-between p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3139] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#EAECEF]">
                Holdings Value Trajectory (15m Market Marks)
              </h2>
              <p className="font-mono text-[11px] text-[#848E9C]">
                Live portfolio valuation projected across underlying asset candles
              </p>
            </div>
            {hoveredEquity && (
              <div className="text-right font-mono text-xs tabular-nums">
                <div className="font-bold text-[#EAECEF]">
                  $
                  {hoveredEquity.valueUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-[10px] text-[#848E9C]">
                  {new Date(hoveredEquity.time * 1000).toLocaleTimeString()}
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex-1">
            {equityChartGeometry ? (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${EQUITY_W} ${EQUITY_H}`}
                  className="h-52 w-full select-none"
                  role="img"
                  aria-label="Portfolio holdings value chart"
                  onMouseLeave={() => setHoverIdx(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * EQUITY_W;
                    let bestIdx = 0;
                    let bestDist = Infinity;
                    equityChartGeometry.coords.forEach((c, idx) => {
                      const d = Math.abs(c.x - relX);
                      if (d < bestDist) {
                        bestDist = d;
                        bestIdx = idx;
                      }
                    });
                    setHoverIdx(bestIdx);
                  }}
                >
                  <defs>
                    <linearGradient id="vxPortfolioFill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={equityChartGeometry.isPositive ? '#0ECB81' : '#F0B90B'}
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="100%"
                        stopColor={equityChartGeometry.isPositive ? '#0ECB81' : '#F0B90B'}
                        stopOpacity="0.01"
                      />
                    </linearGradient>
                  </defs>

                  <path d={equityChartGeometry.areaPath} fill="url(#vxPortfolioFill)" />
                  <path
                    d={equityChartGeometry.linePath}
                    fill="none"
                    stroke={equityChartGeometry.isPositive ? '#0ECB81' : '#F0B90B'}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {hoveredEquity && (
                    <>
                      <line
                        x1={hoveredEquity.x}
                        y1={EQUITY_PAD.top}
                        x2={hoveredEquity.x}
                        y2={EQUITY_H - EQUITY_PAD.bottom}
                        stroke="rgba(240,185,11,0.45)"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={hoveredEquity.x}
                        cy={hoveredEquity.y}
                        r="4.5"
                        fill="#181A20"
                        stroke={equityChartGeometry.isPositive ? '#0ECB81' : '#F0B90B'}
                        strokeWidth="2.5"
                      />
                    </>
                  )}
                </svg>
                <div className="mt-1 flex justify-between font-mono text-[10px] text-[#848E9C]">
                  <span>Range Low: ${equityChartGeometry.minVal.toFixed(2)}</span>
                  <span>Range High: ${equityChartGeometry.maxVal.toFixed(2)}</span>
                </div>
              </div>
            ) : (
              <div className="glass-inset flex h-52 items-center justify-center rounded-xl font-mono text-xs text-[#848E9C]">
                Fund or hold crypto assets to visualize live portfolio trajectory.
              </div>
            )}
          </div>
        </GlassPanel>

        {/* Right: Custom SVG Asset Allocation Donut Chart */}
        <GlassPanel className="flex flex-col justify-between p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#2B3139] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#EAECEF]">Asset Allocation Donut</h2>
              <p className="font-mono text-[11px] text-[#848E9C]">
                Live exposure weighted at current market prices
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#848E9C]">
              {donutSlices.length} active
            </span>
          </div>

          <div className="my-3 grid items-center gap-5 sm:grid-cols-2">
            <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
              <svg
                viewBox="0 0 160 160"
                className="h-full w-full -rotate-90"
                role="img"
                aria-label="Portfolio asset allocation donut chart"
              >
                <circle
                  cx="80"
                  cy="80"
                  r="64"
                  fill="none"
                  stroke="rgba(15,23,42,0.08)"
                  strokeWidth="18"
                />
                {donutSlices.map((slice) => {
                  const isSelected = activeAsset === slice.assetSymbol;
                  const isDimmed = activeAsset !== null && !isSelected;
                  return (
                    <circle
                      key={slice.assetSymbol}
                      cx="80"
                      cy="80"
                      r="64"
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isSelected ? '22' : '18'}
                      strokeDasharray={slice.dashArray}
                      strokeDashoffset={slice.dashOffset}
                      opacity={isDimmed ? 0.35 : 1}
                      className="cursor-pointer transition-all duration-200"
                      onMouseEnter={() => setActiveAsset(slice.assetSymbol)}
                      onMouseLeave={() => setActiveAsset(null)}
                      onClick={() =>
                        setActiveAsset((prev) =>
                          prev === slice.assetSymbol ? null : slice.assetSymbol,
                        )
                      }
                    />
                  );
                })}
              </svg>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#848E9C]">
                  {selectedSlice ? selectedSlice.assetSymbol : 'TOTAL VALUE'}
                </span>
                <span className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#EAECEF]">
                  {selectedSlice
                    ? `$${selectedSlice.liveUsdtValueNum.toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      })}`
                    : `$${live.totalValueUsdt.toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      })}`}
                </span>
                <span className="font-mono text-[10px] font-semibold tabular-nums text-[#EAECEF]">
                  {selectedSlice ? `${selectedSlice.allocationPercent}%` : '100%'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {donutSlices.length === 0 ? (
                <div className="font-mono text-xs text-[#848E9C]">No valued assets yet.</div>
              ) : (
                donutSlices.map((slice) => {
                  const isSelected = activeAsset === slice.assetSymbol;
                  return (
                    <button
                      key={slice.assetSymbol}
                      type="button"
                      onMouseEnter={() => setActiveAsset(slice.assetSymbol)}
                      onMouseLeave={() => setActiveAsset(null)}
                      onClick={() =>
                        setActiveAsset((prev) =>
                          prev === slice.assetSymbol ? null : slice.assetSymbol,
                        )
                      }
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left font-mono text-xs transition ${
                        isSelected
                          ? 'border-[#F0B90B] bg-[#2B3139]'
                          : 'border-[#2B3139] bg-[#161A1E]/75 hover:border-[#5E6673]'
                      }`}
                    >
                      <span className="flex shrink-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="font-semibold text-[#EAECEF]">{slice.assetSymbol}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-[#EAECEF]">
                        {formatUsd(slice.liveUsdtValueNum)}{' '}
                        <span className="text-[#848E9C]">({slice.allocationPercent}%)</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </GlassPanel>
      </div>

      {/* Capital Availability & Per-Asset Unrealized P&L Bars */}
      <GlassPanel className="space-y-4 p-5">
        <div className="border-b border-[#2B3139] pb-3">
          <h2 className="text-sm font-semibold text-[#EAECEF]">
            Hot Wallet Availability vs Escrow &amp; Per-Asset P&amp;L
          </h2>
        </div>

        <div className="glass-inset rounded-xl p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <span className="text-[#D1D5DB]">
              Available Hot Liquidity:{' '}
              <span className="font-semibold text-[#0ECB81]">
                ${live.availableValueUsdt.toFixed(2)} ({availRatio.toFixed(1)}%)
              </span>
            </span>
            <span className="text-[#D1D5DB]">
              Escrowed in Open Orders:{' '}
              <span className="font-semibold text-[#F59E0B]">
                ${live.lockedValueUsdt.toFixed(2)} ({lockedRatio.toFixed(1)}%)
              </span>
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#2B3139]">
            <div
              className="h-full bg-[#0ECB81] transition-all duration-500"
              style={{ width: `${availRatio}%` }}
            />
            <div
              className="h-full bg-[#F0B90B] transition-all duration-500"
              style={{ width: `${lockedRatio}%` }}
            />
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {live.allocations.map((a) => {
            const totalBal = Number(a.totalBalance);
            const availBal = Number(a.availableBalance);
            const assetAvailPct = totalBal > 0 ? Math.min(100, (availBal / totalBal) * 100) : 100;
            const pnl = a.liveUnrealizedPnlNum;
            const pnlPos = pnl >= 0;
            const pnlWidthPct = Math.min(100, (Math.abs(pnl) / maxAbsPnl) * 100);

            return (
              <div
                key={a.assetSymbol}
                className="rounded-xl border border-[#2B3139] bg-[#161A1E]/65 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#EAECEF]">{a.assetSymbol}</span>
                    <span className="text-[10px] text-[#848E9C]">
                      Avail {a.availableBalance} · Escrow {a.lockedBalance}
                    </span>
                  </div>
                  <span
                    className={`font-semibold tabular-nums ${
                      pnlPos ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    Unrealized: {pnl > 0 ? '+$' : pnl < 0 ? '-$' : '$'}
                    {Math.abs(pnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {a.assetSymbol !== 'USDT' && Number(a.costBasisUsdt) > 0
                      ? ` (${pnlPos ? '+' : ''}${a.liveUnrealizedPnlPct.toFixed(2)}%)`
                      : ''}
                  </span>
                </div>

                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 font-mono text-[10px] text-[#848E9C]">Available Share</div>
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#2B3139]">
                      <div
                        className="h-full bg-[#F0B90B] transition-all duration-500"
                        style={{ width: `${assetAvailPct}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 font-mono text-[10px] text-[#848E9C]">
                      Relative P&amp;L Magnitude
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#2B3139]">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          pnlPos ? 'bg-[#0ECB81]' : 'bg-[#F6465D]'
                        }`}
                        style={{ width: `${pnl !== 0 ? Math.max(4, pnlWidthPct) : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </GlassPanel>

      {/* Holdings & Quick Actions Table */}
      <GlassPanel className="overflow-hidden">
        <div className="border-b border-[#2B3139] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Holdings Breakdown &amp; Live Valuation</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase tracking-wider text-[#848E9C]">
              <tr>
                <th className="px-5 py-3">Asset</th>
                <th className="px-4 py-3 text-right">Live Price (24h)</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3 text-right">Live Value (USDT)</th>
                <th className="px-4 py-3 text-right">Allocation</th>
                <th className="px-4 py-3 text-right">Unrealized P&amp;L</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {live.allocations.map((a) => (
                <tr key={a.assetSymbol} className="transition-colors hover:bg-[#2B3139]/60">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#EAECEF]">{a.assetSymbol}</div>
                    <div className="text-[10px] text-[#848E9C]">{a.assetName}</div>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="font-medium text-[#EAECEF]">${a.livePriceUsdt}</div>
                    {a.assetSymbol !== 'USDT' && (
                      <div
                        className={`text-[10px] font-semibold ${
                          a.priceChange24hPct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                        }`}
                      >
                        {a.priceChange24hPct >= 0 ? '+' : ''}
                        {a.priceChange24hPct.toFixed(2)}%
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right text-[#EAECEF]">
                    {formatAssetAmount(a.totalBalance, a.assetSymbol)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold text-[#EAECEF]">
                    {formatUsd(a.usdtValue)}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#2B3139]">
                        <div
                          className="h-full rounded-full bg-[#F0B90B] transition-all duration-500"
                          style={{ width: `${Math.min(100, a.liveAllocationPercent)}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-[#EAECEF]">{a.allocationPercent}%</span>
                    </div>
                  </td>
                  <td
                    className={`px-4 py-3.5 text-right font-semibold ${
                      a.liveUnrealizedPnlNum > 0
                        ? 'text-[#0ECB81]'
                        : a.liveUnrealizedPnlNum < 0
                          ? 'text-[#F6465D]'
                          : 'text-[#848E9C]'
                    }`}
                  >
                    {formatUsd(a.liveUnrealizedPnlNum)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        to="/exchanger"
                        className="rounded-lg border border-[#2B3139] bg-[#161A1E] px-2.5 py-1 text-[11px] font-semibold text-[#D1D5DB] transition hover:border-blue-400 hover:text-[#EAECEF]"
                      >
                        Swap
                      </Link>
                      {a.assetSymbol !== 'USDT' && (
                        <Link
                          to={`/trade/${a.assetSymbol}-USDT`}
                          className="vx-btn-gold rounded-lg px-2.5 py-1 text-[11px]"
                        >
                          Trade
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassPanel>

      {/* Recent Trade & Conversion Fills */}
      <GlassPanel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#2B3139] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#EAECEF]">
            Recent Trade &amp; Exchanger Settlements
          </h2>
          <span className="font-mono text-[11px] text-[#848E9C]">{myTrades.length} fills</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#848E9C]">
              <tr>
                <th className="px-5 py-2.5">Time</th>
                <th className="px-4 py-2.5">Pair</th>
                <th className="px-4 py-2.5">Role / Side</th>
                <th className="px-4 py-2.5 text-right">Price</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Quote</th>
                <th className="px-5 py-2.5 text-right">Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {myTrades.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-[#848E9C]">
                    No executed spot orders or swaps yet.
                  </td>
                </tr>
              ) : (
                myTrades.slice(0, 12).map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-[#2B3139]/60">
                    <td className="px-5 py-2.5 text-[#848E9C]">
                      {new Date(t.executedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#EAECEF]">{t.symbol}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        t.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {t.role} · {t.side}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#EAECEF]">
                      ${formatPriceWithPrecision(t.price, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#EAECEF]">{t.quantity}</td>
                    <td className="px-4 py-2.5 text-right text-[#EAECEF]">{t.quoteAmount}</td>
                    <td className="px-5 py-2.5 text-right text-[#848E9C]">{t.feeAmount}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassPanel>
    </div>
  );
}
