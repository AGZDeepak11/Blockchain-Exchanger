import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Cpu,
  Landmark,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BlurSection, GlassPanel } from '../components/GlassPrimitives';
import {
  exchangeApi,
  formatPriceWithPrecision,
  formatSourceBadge,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';

export function HomePage() {
  const { isAuthenticated } = useAuth();
  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 15000,
  });

  const pairSymbols =
    pairs.length > 0 ? pairs.map((p) => p.symbol) : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'];
  useLiveExternalMarket({ symbols: pairSymbols, enabled: true });

  return (
    <div className="mx-auto max-w-[1560px] space-y-8 px-4 py-6 sm:px-6">
      {/* Institutional White Frosted Hero */}
      <GlassPanel elevated className="relative overflow-hidden p-7 sm:p-11">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#F0B90B]/10 blur-3xl" />
        <div className="relative grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F0B90B]/35 bg-[#F0B90B]/12 px-3.5 py-1 font-mono text-[11px] font-semibold tracking-wider text-[#F9FAFB]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]" />
              SPOT EXCHANGE INFRASTRUCTURE · SIMULATION MVP
            </div>

            <div>
              <h1 className="text-3xl font-bold tracking-tight text-[#F9FAFB] sm:text-5xl">
                Exchanger
              </h1>
              <p className="mt-2 font-mono text-sm font-medium tracking-wide text-[#F9FAFB]">
                Trade. Manage. Analyze. Grow.
              </p>
            </div>

            <p className="max-w-2xl text-sm leading-relaxed text-[#9CA3AF] sm:text-base">
              An institutional-grade centralized digital asset exchange engineered with strict
              separation between multi-provider reference market intelligence, a deterministic
              price-time matching engine, and an atomic double-entry PostgreSQL financial ledger.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/trade/BTC-USDT"
                className="vx-btn-gold inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm shadow-[0_10px_24px_-8px_rgba(240,185,11,0.45)]"
              >
                Launch Spot Terminal
                <ArrowRight className="h-4 w-4" />
              </Link>
              {!isAuthenticated ? (
                <Link
                  to="/register"
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#1F2937] bg-[#101522]/85 px-5 text-sm font-semibold text-[#F9FAFB] transition hover:border-blue-500/45 hover:bg-[#1F2937]/50"
                >
                  Open Paper-Trading Account
                </Link>
              ) : (
                <Link
                  to="/wallet"
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#1F2937] bg-[#101522]/85 px-5 text-sm font-semibold text-[#F9FAFB] transition hover:border-blue-500/45 hover:bg-[#1F2937]/50"
                >
                  Manage Simulated Wallet
                </Link>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 sm:max-w-lg">
              {[
                { label: 'Arithmetic', value: '36-Digit Fixed' },
                { label: 'Execution', value: 'FIFO Price-Time' },
                { label: 'Ledger', value: 'Double-Entry SQL' },
              ].map((stat) => (
                <div key={stat.label} className="glass-inset rounded-xl px-3 py-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                    {stat.label}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-[#F9FAFB]">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Telemetry Snapshot Card */}
          <div className="lg:col-span-5">
            <div className="glass-inset rounded-2xl p-5">
              <div className="flex items-center justify-between border-b border-[#1F2937] pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#10B981]" />
                  <span className="font-mono text-xs font-semibold text-[#F9FAFB]">
                    INFRASTRUCTURE TELEMETRY
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/35 bg-[#10B981]/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#10B981]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]/120" />
                  OPERATIONAL
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {(tickers.length > 0 ? tickers : []).slice(0, 3).map((t) => {
                  const pair = pairs.find((p) => p.symbol === t.symbol);
                  const precision = resolveQuotePrecision(pair);
                  const badge = formatSourceBadge(t);
                  const pct = Number(t.priceChangePercent24h);
                  const pos = pct >= 0;
                  const hasPrice = Number(t.lastPrice) > 0;

                  return (
                    <Link
                      key={t.symbol}
                      to={`/trade/${t.symbol.replace('/', '-')}`}
                      className="flex items-center justify-between rounded-xl border border-[#1F2937] bg-[#101522]/85 px-3.5 py-2.5 transition hover:border-blue-400/50 hover:bg-[#1F2937]/50"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#F9FAFB]">
                            {t.symbol}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
                              badge.isSynthetic
                                ? 'border border-[#6B7280]/40 bg-[#1F2937] text-[#9CA3AF]'
                                : 'border border-[#6B7280]/40 bg-[#1F2937] text-[#F9FAFB]'
                            }`}
                          >
                            {badge.shortLabel}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-[#9CA3AF]">
                          {t.internalLastPrice
                            ? `Exchanger $${formatPriceWithPrecision(t.internalLastPrice, precision)}`
                            : t.bestBid && t.bestAsk
                              ? `Book ${formatPriceWithPrecision(t.bestBid, precision)} / ${formatPriceWithPrecision(t.bestAsk, precision)}`
                              : badge.fullLabel}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-[#F9FAFB]">
                          {hasPrice
                            ? `$${formatPriceWithPrecision(t.lastPrice, precision)}`
                            : '—'}
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${pos ? 'text-[#10B981]' : 'text-[#F6465D]'}`}
                        >
                          {pos ? '+' : ''}
                          {Number(t.priceChangePercent24h).toFixed(2)}%
                        </div>
                      </div>
                    </Link>
                  );
                })}
                {tickers.length === 0 && (
                  <div className="rounded-xl border border-slate-900/[0.07] bg-[#050814]/70 px-4 py-6 text-center font-mono text-xs text-[#9CA3AF]">
                    Connecting to market data stream...
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#1F2937] pt-3 font-mono text-[11px] text-[#9CA3AF]">
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-[#F9FAFB]" />
                  Invariant: SUM(DEBIT) == SUM(CREDIT)
                </span>
                <Link
                  to="/markets"
                  className="inline-flex items-center gap-1 font-medium text-[#F9FAFB] hover:text-[#F9FAFB]"
                >
                  Markets <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </GlassPanel>

      {/* Live Reference Ticker Cards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#F9FAFB]">Live Reference Markets</h2>
            <p className="font-mono text-xs text-[#9CA3AF]">
              Multi-provider &amp; synthetic market feeds vs Exchanger internal matching engine
            </p>
          </div>
          <Link
            to="/markets"
            className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#F9FAFB] transition hover:text-[#F9FAFB]"
          >
            View all pairs
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {tickers.map((t, idx) => {
            const pair = pairs.find((p) => p.symbol === t.symbol);
            const precision = resolveQuotePrecision(pair);
            const badge = formatSourceBadge(t);
            const pct = Number(t.priceChangePercent24h);
            const pos = pct >= 0;
            const hasPrice = Number(t.lastPrice) > 0;

            return (
              <BlurSection key={t.symbol} delay={idx * 0.04}>
                <Link to={`/trade/${t.symbol.replace('/', '-')}`} className="block h-full">
                  <GlassPanel hoverable className="flex h-full flex-col justify-between p-5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[#F9FAFB]">
                          {t.symbol}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            badge.isSynthetic
                              ? 'border-[#6B7280]/40 bg-[#1F2937] text-[#9CA3AF]'
                              : 'border-[#6B7280]/40 bg-[#1F2937] text-[#F9FAFB]'
                          }`}
                        >
                          {badge.shortLabel}
                        </span>
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                          pos
                            ? 'border border-[#10B981]/35 bg-[#10B981]/12 text-[#10B981]'
                            : 'border border-[#F6465D]/35 bg-[#F6465D]/12 text-[#F6465D]'
                        }`}
                      >
                        {pos ? '+' : ''}
                        {Number(t.priceChangePercent24h).toFixed(2)}%
                      </span>
                    </div>

                    <div className="my-4 font-mono text-2xl font-bold tabular-nums text-[#F9FAFB]">
                      {hasPrice ? `$${formatPriceWithPrecision(t.lastPrice, precision)}` : '—'}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-slate-900/[0.07] pt-3 font-mono text-[11px] text-[#9CA3AF]">
                      <span className="truncate" title={badge.fullLabel}>
                        {badge.fullLabel}
                      </span>
                      <span className="shrink-0 text-[#9CA3AF]">
                        Exchanger:{' '}
                        <span className="font-semibold text-[#F9FAFB]">
                          {t.internalLastPrice
                            ? `$${formatPriceWithPrecision(t.internalLastPrice, precision)}`
                            : 'Active Book'}
                        </span>
                      </span>
                    </div>
                  </GlassPanel>
                </Link>
              </BlurSection>
            );
          })}
        </div>
      </section>

      {/* Binance & Bybit Full Module Launch Grid */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F9FAFB]">Exchange Suite Modules</h2>
          <p className="font-mono text-xs text-[#9CA3AF]">
            Complete trading, derivatives, Web3 aggregation, earn pools, and API tooling
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { to: '/exchange/BTC-USDT', title: 'Dual Exchange', tag: 'SPOT', desc: 'Binance/Bybit dual buy-sell workspace with live charts and order book.' },
            { to: '/margin', title: 'Perpetuals / Margin', tag: 'SIM 25x', desc: 'Isolated & Cross Long/Short simulator with funding rates and TP/SL.' },
            { to: '/dex', title: 'DEX Aggregator', tag: 'MULTI-CHAIN', desc: 'ParaSwap v5 live quotes and net gas route comparison across 6 chains.' },
            { to: '/liquidity', title: 'Earn & Pools', tag: 'VERIFIED', desc: 'Live DeFiLlama on-chain TVL, base vs. reward APY, and IL risk explorer.' },
            { to: '/exchanger', title: 'Instant Convert', tag: 'SWAP', desc: 'Fast pair conversion with search and live spread preview.' },
            { to: '/wallet', title: 'Unified Wallet', tag: 'WEB3 + SIM', desc: 'Simulated spot balances alongside MetaMask, Phantom & Bitcoin wallet hub.' },
            { to: '/portfolio', title: 'Portfolio Analytics', tag: 'LEDGER', desc: 'Allocation breakdown, zero-balance honest state, and P&L tracking.' },
            { to: '/api-management', title: 'API Portal', tag: 'DEV KEYS', desc: 'Scoped read/trade keys with IP allowlisting and one-time secret display.' },
          ].map((mod) => (
            <Link key={mod.to} to={mod.to}>
              <GlassPanel hoverable className="flex h-full flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F9FAFB]">{mod.title}</span>
                    <span className="rounded border border-[#1F2937] bg-[#050814] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#10B981]">
                      {mod.tag}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#9CA3AF]">{mod.desc}</p>
                </div>
                <div className="mt-3 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#F9FAFB]">
                  Open module <ArrowRight className="h-3 w-3" />
                </div>
              </GlassPanel>
            </Link>
          ))}
        </div>
      </section>

      {/* Architecture Pillars */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Cpu,
            title: 'Deterministic Matching',
            desc: 'Serialized per-pair order book enforcing strict price-time priority for Market & Limit orders.',
          },
          {
            icon: BookOpen,
            title: 'Double-Entry Ledger',
            desc: 'PostgreSQL NUMERIC(36,18) journal entries with balanced debits/credits and zero JS float math.',
          },
          {
            icon: Landmark,
            title: 'Simulated Custody',
            desc: 'Explicitly labeled paper-trading wallets, simulated deposits/withdrawals, and sandbox liquidity.',
          },
          {
            icon: ShieldCheck,
            title: 'Security & Audit',
            desc: 'Argon2id hashing, rotating sessions, TOTP 2FA, RBAC, and immutable audit trails.',
          },
        ].map(({ icon: Icon, title, desc }, idx) => (
          <BlurSection key={title} delay={0.08 + idx * 0.04} className="h-full">
            <GlassPanel className="flex h-full flex-col p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#6B7280]/40 bg-[#1F2937] text-[#F9FAFB]">
                <Icon className="h-4 w-4" />
              </div>
              <h3 className="mt-4 text-sm font-semibold text-[#F9FAFB]">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9CA3AF]">{desc}</p>
            </GlassPanel>
          </BlurSection>
        ))}
      </section>
    </div>
  );
}
