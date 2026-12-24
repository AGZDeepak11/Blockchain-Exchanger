import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Fuel,
  Network,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { GlassPanel } from '../components/GlassPrimitives';
import { useToast } from '../components/ToastProvider';
import {
  DEX_CHAINS,
  DEX_TOKENS,
  DexRouteQuote,
  fetchDexQuotes,
} from '../lib/dex-aggregator';
import { shortenWalletAddress, useWeb3Wallet } from '../lib/web3-wallet-context';

export function DexAggregatorPage() {
  const { connected, openModal } = useWeb3Wallet();
  const { pushToast } = useToast();

  const [chainId, setChainId] = useState<number>(1);
  const [fromSymbol, setFromSymbol] = useState<string>('USDT');
  const [toSymbol, setToSymbol] = useState<string>('ETH');
  const [amountInput, setAmountInput] = useState<string>('1000');
  const [slippagePct, setSlippagePct] = useState<number>(0.5);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const chain = useMemo(() => DEX_CHAINS.find((c) => c.id === chainId) ?? DEX_CHAINS[0], [chainId]);
  const fromToken = useMemo(() => DEX_TOKENS.find((t) => t.symbol === fromSymbol) ?? DEX_TOKENS[0], [fromSymbol]);
  const toToken = useMemo(() => DEX_TOKENS.find((t) => t.symbol === toSymbol) ?? DEX_TOKENS[2], [toSymbol]);
  const amount = Number(amountInput) || 0;

  const { data: quoteResult, isFetching, refetch } = useQuery({
    queryKey: ['dex-quotes', chain.id, fromToken.symbol, toToken.symbol, amount, slippagePct],
    queryFn: () =>
      fetchDexQuotes({
        chain,
        fromToken,
        toToken,
        amount,
        slippagePct,
      }),
    enabled: amount > 0 && fromToken.symbol !== toToken.symbol,
    refetchInterval: 25000,
  });

  const routes = quoteResult?.routes ?? [];
  const activeRoute: DexRouteQuote | undefined =
    routes.find((r) => r.id === selectedRouteId) ?? routes[0];

  const handleFlip = () => {
    setFromSymbol(toSymbol);
    setToSymbol(fromSymbol);
    setSelectedRouteId(null);
  };

  const handlePreviewSign = () => {
    if (!connected) {
      openModal();
      return;
    }
    if (!activeRoute) return;
    pushToast({
      title: 'Execution Gated (Preview Mode)',
      description: `${activeRoute.label} route validated read-only. On-chain swap broadcasting requires signed router calldata & simulation check.`,
      variant: 'info',
    });
  };

  return (
    <div className="space-y-5">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Network className="h-5 w-5 text-[#EAECEF]" />
            <h1 className="text-xl font-bold text-[#EAECEF]">DEX Aggregator</h1>
            <span className="rounded-full border border-[#0ECB81]/35 bg-[#0ECB81]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0ECB81]">
              {quoteResult?.quoteSource ?? 'Multi-Route Engine'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848E9C]">
            Compare normalized multi-chain swap quotes across ParaSwap v5 live API and spot
            reference adapters with gas, slippage, and price impact checks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3 font-mono text-xs text-[#EAECEF] hover:border-[#5E6673]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh Quotes
        </button>
      </GlassPanel>

      {/* Network Selector Strip */}
      <div className="flex flex-wrap gap-2">
        {DEX_CHAINS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setChainId(c.id);
              setSelectedRouteId(null);
            }}
            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
              chainId === c.id
                ? 'border-[#EAECEF] bg-[#2B3139] text-[#EAECEF]'
                : 'border-[#2B3139] bg-[#161A1E] text-[#848E9C] hover:border-[#5E6673] hover:text-[#EAECEF]'
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Swap Card */}
        <GlassPanel className="space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center justify-between font-mono text-xs">
            <span className="font-semibold text-[#EAECEF]">Swap Quote Input</span>
            <div className="flex items-center gap-1">
              <span className="text-[#5E6673]">Slippage:</span>
              {[0.1, 0.5, 1.0].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSlippagePct(s)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    slippagePct === s
                      ? 'bg-[#2B3139] text-[#EAECEF]'
                      : 'text-[#5E6673] hover:text-[#EAECEF]'
                  }`}
                >
                  {s}%
                </button>
              ))}
            </div>
          </div>

          {/* From Box */}
          <div className="space-y-2 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-3.5">
            <div className="flex justify-between font-mono text-[10px] text-[#5E6673]">
              <span>YOU PAY</span>
              <span>
                {quoteResult?.fromPriceUsd
                  ? `≈ $${(amount * quoteResult.fromPriceUsd).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                  : 'Price loading'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="number"
                step="any"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="min-w-0 flex-1 bg-transparent font-mono text-xl font-bold text-[#EAECEF] focus:outline-none"
                placeholder="0.00"
              />
              <select
                value={fromSymbol}
                onChange={(e) => setFromSymbol(e.target.value)}
                className="rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-2 font-mono text-xs font-bold text-[#EAECEF]"
              >
                {DEX_TOKENS.map((t) => (
                  <option key={t.symbol} value={t.symbol}>
                    {t.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleFlip}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#2B3139] bg-[#161A1E] text-[#EAECEF] hover:border-[#5E6673]"
              aria-label="Flip tokens"
            >
              <ArrowDownUp className="h-4 w-4" />
            </button>
          </div>

          {/* To Box */}
          <div className="space-y-2 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-3.5">
            <div className="flex justify-between font-mono text-[10px] text-[#5E6673]">
              <span>EST. RECEIVE</span>
              <span>
                {activeRoute && quoteResult?.toPriceUsd
                  ? `≈ $${(activeRoute.outputAmount * quoteResult.toPriceUsd).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                  : ''}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1 truncate font-mono text-xl font-bold text-[#0ECB81]">
                {activeRoute ? activeRoute.outputAmount.toFixed(6) : isFetching ? '...' : '0.00'}
              </div>
              <select
                value={toSymbol}
                onChange={(e) => setToSymbol(e.target.value)}
                className="rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-2 font-mono text-xs font-bold text-[#EAECEF]"
              >
                {DEX_TOKENS.map((t) => (
                  <option key={t.symbol} value={t.symbol}>
                    {t.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeRoute && (
            <div className="space-y-1.5 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-3 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#5E6673]">Selected Route</span>
                <span className="text-[#EAECEF]">{activeRoute.label}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5E6673]">Min. Received ({slippagePct}% slip)</span>
                <span className="text-[#EAECEF]">
                  {activeRoute.minReceived.toFixed(6)} {toToken.symbol}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5E6673]">Price Impact</span>
                <span className={activeRoute.priceImpactPct > 1 ? 'text-[#F0B90B]' : 'text-[#0ECB81]'}>
                  {activeRoute.priceImpactPct.toFixed(3)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5E6673]">Est. Network Gas</span>
                <span className="text-[#EAECEF]">~${activeRoute.estimatedGasUsd.toFixed(2)}</span>
              </div>
            </div>
          )}

          {fromToken.symbol === toToken.symbol && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 p-2.5 text-xs text-[#F0B90B]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Select two different tokens to compare swap routes.</span>
            </div>
          )}

          <button
            type="button"
            onClick={handlePreviewSign}
            className="vx-btn-gold flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs"
          >
            <Wallet className="h-4 w-4" />
            {connected
              ? `Preview Swap via ${shortenWalletAddress(connected.address)}`
              : 'Connect Web3 Wallet to Preview'}
          </button>

          <div className="flex items-start gap-2 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-2.5 text-[10px] leading-relaxed text-[#5E6673]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0ECB81]" />
            <span>
              Non-custodial quotes only. Private keys remain in your wallet; transactions are never
              broadcast without explicit approval and chain verification.
            </span>
          </div>
        </GlassPanel>

        {/* Route Comparison Table */}
        <GlassPanel className="space-y-3 p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#EAECEF]">
              Route Comparison ({chain.name})
            </h2>
            <span className="font-mono text-[10px] text-[#5E6673]">Sorted by Net Value After Gas</span>
          </div>

          {routes.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-xl border border-[#2B3139] bg-[#0B0E11] text-xs text-[#5E6673]">
              <Network className="h-6 w-6" />
              <span>
                {isFetching
                  ? 'Fetching live DEX & spot reference routes...'
                  : 'Enter an amount above to compare live DEX routes.'}
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {routes.map((route, idx) => {
                const isSelected = activeRoute?.id === route.id;
                const isBest = idx === 0;
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => setSelectedRouteId(route.id)}
                    className={`w-full rounded-xl border p-4 text-left transition ${
                      isSelected
                        ? 'border-[#EAECEF] bg-[#2B3139]/70'
                        : 'border-[#2B3139] bg-[#0B0E11] hover:border-[#5E6673]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#EAECEF]">{route.label}</span>
                        {isBest && (
                          <span className="rounded bg-[#0ECB81]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0ECB81]">
                            BEST NET
                          </span>
                        )}
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[9px] font-semibold ${
                            route.sourceStatus === 'LIVE_API_QUOTE'
                              ? 'border-[#0ECB81]/40 bg-[#0ECB81]/10 text-[#0ECB81]'
                              : 'border-[#2B3139] bg-[#161A1E] text-[#848E9C]'
                          }`}
                        >
                          {route.sourceStatus === 'LIVE_API_QUOTE' ? 'LIVE QUOTE' : 'REF PREVIEW'}
                        </span>
                      </div>
                      <div className="font-mono text-sm font-bold text-[#EAECEF]">
                        {route.outputAmount.toFixed(6)} {toToken.symbol}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px] text-[#848E9C]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Fuel className="h-3 w-3 text-[#5E6673]" />
                          Gas: ~${route.estimatedGasUsd.toFixed(2)}
                        </span>
                        <span>Impact: {route.priceImpactPct.toFixed(3)}%</span>
                        <span>Net: ${route.netValueUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-[#5E6673]">
                        {isSelected && <CheckCircle2 className="h-3 w-3 text-[#0ECB81]" />}
                        <span>{route.routePath.join(' → ')}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
