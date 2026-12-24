import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CandlestickChart,
  Droplets,
  KeyRound,
  Network,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  exchangeApi,
  formatPriceWithPrecision,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';

type HomeMarketTab = 'popular' | 'gainers' | 'volume';

export function HomePage() {
  const { isAuthenticated } = useAuth();
  const [marketTab, setMarketTab] = useState<HomeMarketTab>('popular');

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 10000,
  });

  const pairSymbols =
    pairs.length > 0 ? pairs.map((p) => p.symbol) : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'];
  useLiveExternalMarket({ symbols: pairSymbols, enabled: true });

  const btcTicker = tickers.find((t) => t.symbol === 'BTC/USDT');
  const totalVol = tickers.reduce((acc, t) => acc + (Number(t.quoteVolume24h) || 0), 0);

  const displayedTickers = useMemo(() => {
    const list = [...tickers];
    if (marketTab === 'gainers') {
      return list.sort((a, b) => Number(b.priceChangePercent24h) - Number(a.priceChangePercent24h));
    }
    if (marketTab === 'volume') {
      return list.sort((a, b) => (Number(b.quoteVolume24h) || 0) - (Number(a.quoteVolume24h) || 0));
    }
    return list;
  }, [tickers, marketTab]);

  return (
    <div className="space-y-10 py-4 sm:py-8">
      {/* Binance / Bybit Split Hero Section */}
      <section className="grid items-center gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-3 py-1 font-mono text-[11px] font-semibold text-[#F0B90B]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]" />
            SPOT · PERPETUALS · WEB3 EXCHANGE
          </div>

          <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-[#EAECEF] sm:text-5xl lg:text-6xl">
            Buy, Trade &amp; Hold
            <span className="block text-[#F0B90B]">Digital Assets</span>
          </h1>

          <p className="max-w-xl text-sm leading-relaxed text-[#848E9C] sm:text-base">
            Trade BTC, ETH, SOL and major pairs with real-time market feeds, dual buy/sell spot
            execution, USDT-M perpetual simulation, multi-chain DEX quotes, and verified on-chain
            yield pools.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/exchange/BTC-USDT"
              className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#F0B90B] px-6 text-sm font-bold text-[#0B0E11] transition hover:bg-[#FCD535]"
            >
              Start Trading
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={isAuthenticated ? '/wallet?tab=deposit' : '/register'}
              className="inline-flex h-12 items-center gap-2 rounded-lg border border-[#2B3139] bg-[#1E2329] px-6 text-sm font-semibold text-[#EAECEF] transition hover:border-[#F0B90B]"
            >
              {isAuthenticated ? (
                <>
                  <ArrowDownToLine className="h-4 w-4 text-[#F0B90B]" />
                  Deposit Funds
                </>
              ) : (
                'Create Account'
              )}
            </Link>
          </div>

          {/* Real Live Market Stats */}
          <div className="grid max-w-xl grid-cols-3 gap-4 border-t border-[#2B3139] pt-5">
            <div>
              <div className="font-mono text-xl font-bold tabular-nums text-[#EAECEF] sm:text-2xl">
                {btcTicker && Number(btcTicker.lastPrice) > 0
                  ? `$${Number(btcTicker.lastPrice).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                  : 'Live'}
              </div>
              <div className="mt-0.5 text-xs text-[#848E9C]">BTC / USDT Reference</div>
            </div>
            <div>
              <div className="font-mono text-xl font-bold tabular-nums text-[#EAECEF] sm:text-2xl">
                {totalVol > 0
                  ? `$${(totalVol / 1_000_000_000).toFixed(2)}B`
                  : `${tickers.length}`}
              </div>
              <div className="mt-0.5 text-xs text-[#848E9C]">24h Feed Volume</div>
            </div>
            <div>
              <div className="font-mono text-xl font-bold tabular-nums text-[#EAECEF] sm:text-2xl">
                {tickers.length || pairSymbols.length}
              </div>
              <div className="mt-0.5 text-xs text-[#848E9C]">Active Trading Pairs</div>
            </div>
          </div>
        </div>

        {/* Right: Authentic Binance-Style Live Markets Widget */}
        <div className="lg:col-span-5">
          <div className="overflow-hidden rounded-2xl border border-[#2B3139] bg-[#161A1E]">
            <div className="flex items-center justify-between border-b border-[#2B3139] px-5 pt-4">
              <div className="flex gap-5 text-sm font-semibold">
                {[
                  { id: 'popular', label: 'Popular' },
                  { id: 'gainers', label: 'Top Gainers' },
                  { id: 'volume', label: '24h Vol' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMarketTab(tab.id as HomeMarketTab)}
                    className={`border-b-2 pb-3 transition ${
                      marketTab === tab.id
                        ? 'border-[#F0B90B] text-[#EAECEF]'
                        : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <Link
                to="/markets"
                className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-[#848E9C] hover:text-[#F0B90B]"
              >
                All <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>

            <div className="divide-y divide-[#232830]">
              {displayedTickers.slice(0, 5).map((t) => {
                const pair = pairs.find((p) => p.symbol === t.symbol);
                const precision = resolveQuotePrecision(pair);
                const pct = Number(t.priceChangePercent24h);
                const up = pct >= 0;
                const [base, quote] = t.symbol.split('/');
                return (
                  <Link
                    key={t.symbol}
                    to={`/exchange/${t.symbol.replace('/', '-')}`}
                    className="flex items-center justify-between px-5 py-3.5 transition-colors hover:bg-[#1E2329]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2B3139] font-mono text-[11px] font-bold text-[#F0B90B]">
                        {base.slice(0, 3)}
                      </div>
                      <div>
                        <span className="font-mono text-sm font-bold text-[#EAECEF]">{base}</span>
                        <span className="font-mono text-xs text-[#848E9C]">/{quote}</span>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-[#EAECEF]">
                        {Number(t.lastPrice) > 0
                          ? `$${formatPriceWithPrecision(t.lastPrice, precision)}`
                          : '—'}
                      </div>
                      <div className={`text-xs font-semibold ${up ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {up ? '+' : ''}
                        {pct.toFixed(2)}%
                      </div>
                    </div>
                  </Link>
                );
              })}

              {displayedTickers.length === 0 && (
                <div className="px-5 py-12 text-center font-mono text-xs text-[#848E9C]">
                  Loading live market tickers...
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Binance / Bybit Ecosystem Product Cards */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-bold text-[#EAECEF]">Explore Our Trading Suite</h2>
            <p className="mt-1 text-sm text-[#848E9C]">
              Every core exchange vertical inside one unified dark workspace
            </p>
          </div>
          <Link to="/markets" className="text-xs font-semibold text-[#F0B90B] hover:underline">
            View All Markets →
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              to: '/exchange/BTC-USDT',
              icon: ArrowLeftRight,
              title: 'Dual Spot Exchange',
              badge: 'SPOT',
              desc: 'Side-by-side Buy & Sell panels with live depth, candlestick chart, and fees.',
            },
            {
              to: '/trade/BTC-USDT',
              icon: CandlestickChart,
              title: 'Pro Spot Terminal',
              badge: 'PRO',
              desc: 'Full-width order book, market/limit/stop-limit execution, and open order manager.',
            },
            {
              to: '/margin',
              icon: Activity,
              title: 'USDT-M Perpetuals',
              badge: 'SIM 25x',
              desc: 'Isolated & Cross Long/Short simulator with funding rates and TP/SL automation.',
            },
            {
              to: '/exchanger',
              icon: ArrowLeftRight,
              title: 'Instant Convert',
              badge: 'ZERO WAIT',
              desc: 'Fast cryptocurrency swap with pair search and live quote comparison.',
            },
            {
              to: '/dex',
              icon: Network,
              title: 'DEX Aggregator',
              badge: 'MULTI-CHAIN',
              desc: 'ParaSwap v5 live quotes across Ethereum, Arbitrum, Base, Optimism, Polygon & BSC.',
            },
            {
              to: '/liquidity',
              icon: Droplets,
              title: 'Earn & Liquidity Pools',
              badge: 'VERIFIED',
              desc: 'Real DeFiLlama on-chain pool TVL, base vs. reward APY, and IL risk explorer.',
            },
            {
              to: '/wallet',
              icon: Wallet,
              title: 'Unified Wallet Hub',
              badge: 'WEB3',
              desc: 'MetaMask, Phantom, Bitcoin & Watch-Only alongside simulated spot balances.',
            },
            {
              to: '/api-management',
              icon: KeyRound,
              title: 'API Key Portal',
              badge: 'DEV',
              desc: 'Scoped Read/Spot-Trade API keys, IP allowlisting, and one-time secret display.',
            },
          ].map(({ to, icon: Icon, title, badge, desc }) => (
            <Link
              key={to}
              to={to}
              className="group flex flex-col justify-between rounded-xl border border-[#2B3139] bg-[#161A1E] p-5 transition hover:border-[#F0B90B]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0B0E11] text-[#F0B90B]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded bg-[#2B3139] px-2 py-0.5 font-mono text-[10px] font-bold text-[#F0B90B]">
                    {badge}
                  </span>
                </div>
                <h3 className="mt-4 text-sm font-bold text-[#EAECEF] group-hover:text-[#F0B90B]">
                  {title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#848E9C]">{desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#F0B90B]">
                Launch <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Honest Simulation & Security Strip */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2B3139] bg-[#161A1E] px-6 py-4">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-6 w-6 shrink-0 text-[#0ECB81]" />
          <div>
            <div className="text-sm font-bold text-[#EAECEF]">Paper Trading &amp; Read-Only Live Feeds</div>
            <div className="text-xs text-[#848E9C]">
              All new accounts start at 0.00 balance. External market feeds are live; custody, real
              deposits, and real leverage remain disabled in MVP simulation mode.
            </div>
          </div>
        </div>
        <Link
          to="/settings"
          className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-4 py-2 text-xs font-semibold text-[#EAECEF] hover:border-[#F0B90B]"
        >
          Security &amp; 2FA Settings
        </Link>
      </section>
    </div>
  );
}
