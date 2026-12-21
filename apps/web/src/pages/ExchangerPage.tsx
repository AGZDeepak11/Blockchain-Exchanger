import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ConversionReceiptDto,
  OrderBookSnapshotDto,
  WalletBalanceDto,
  quantizeDown,
} from '@visionx/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownUp,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Globe2,
  History,
  LogIn,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BlurSection, GlassPanel } from '../components/GlassPrimitives';
import { useToast } from '../components/ToastProvider';
import { ApiError, exchangeApi } from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import {
  CoinNetworkOption,
  EXCHANGER_ASSETS,
  EXCHANGER_CHAIN_FILTERS,
  EXCHANGER_SLIPPAGE_OPTIONS,
  buildExchangerCrossRoutes,
  buildExchangerSwapPayload,
  computeConversionQuote,
  exchangerApi,
  filterExchangerAssets,
  getDefaultNetworkForAsset,
} from '../lib/exchanger';
import { useLiveExternalMarket } from '../lib/live-market-feed';

const SLIPPAGE_OPTIONS = EXCHANGER_SLIPPAGE_OPTIONS;
const CHAIN_FILTERS = EXCHANGER_CHAIN_FILTERS;

interface CoinNetworkPickerProps {
  label: string;
  selectedAsset: string;
  selectedNetwork: CoinNetworkOption;
  wallets: WalletBalanceDto[];
  isAuthenticated: boolean;
  onSelect: (assetSymbol: string, network: CoinNetworkOption) => void;
}

function CoinNetworkPicker({
  label,
  selectedAsset,
  selectedNetwork,
  wallets,
  isAuthenticated,
  onSelect,
}: CoinNetworkPickerProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [chainFilter, setChainFilter] = useState<string>('ALL');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const filteredAssets = useMemo(
    () => filterExchangerAssets(searchQuery, chainFilter),
    [chainFilter, searchQuery],
  );

  const assetMeta = EXCHANGER_ASSETS.find((a) => a.symbol === selectedAsset);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="glass-input flex h-12 min-w-[172px] items-center justify-between gap-2 rounded-xl px-3 text-left transition hover:border-[#F0B90B]/55"
      >
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-sm font-bold text-[#1E2329] dark:text-[#EAECEF]">{selectedAsset}</span>
            <span className="rounded bg-[#F0B90B]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#B78900] dark:text-[#F0B90B]">
              {selectedNetwork.shortName}
            </span>
          </div>
          <div className="truncate font-mono text-[10px] text-[#707A8A] dark:text-[#848E9C]">
            {assetMeta?.name ?? selectedAsset}
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#707A8A] transition-transform dark:text-[#848E9C] ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className={`glass-panel-elevated absolute left-0 z-50 w-[330px] max-w-[calc(100vw-3rem)] rounded-2xl p-3 shadow-2xl sm:w-[370px] ${
              label.toLowerCase().includes('receive') ? 'bottom-14' : 'top-14'
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                <Globe2 className="h-3.5 w-3.5 text-[#F0B90B]" />
                Choose Coin &amp; Network
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close selector"
                className="rounded-lg p-1 text-[#707A8A] hover:bg-black/[0.06] hover:text-[#1E2329] dark:text-[#848E9C] dark:hover:bg-white/[0.06] dark:hover:text-[#EAECEF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#707A8A] dark:text-[#848E9C]" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search coin or network (e.g. BTC, TRC-20, Arbitrum)..."
                aria-label="Search coin or network"
                className="glass-input h-8.5 w-full rounded-xl pl-8 pr-3 text-xs placeholder:text-[#707A8A] dark:placeholder:text-[#848E9C]"
              />
            </div>

            {/* Network Family Filter Chips */}
            <div className="mb-2.5 flex flex-wrap gap-1">
              {CHAIN_FILTERS.map((cf) => (
                <button
                  key={cf}
                  type="button"
                  onClick={() => setChainFilter(cf)}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                    chainFilter === cf
                      ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#B78900] dark:text-[#F0B90B]'
                      : 'border-black/[0.08] bg-black/[0.03] text-[#707A8A] hover:text-[#1E2329] dark:border-white/[0.08] dark:bg-[#1E2329] dark:text-[#848E9C] dark:hover:text-[#EAECEF]'
                  }`}
                >
                  {cf}
                </button>
              ))}
            </div>

            {/* Filtered Coin + Network List */}
            <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
              {filteredAssets.length === 0 ? (
                <div className="glass-inset rounded-xl py-6 text-center font-mono text-xs text-[#707A8A] dark:text-[#848E9C]">
                  No matching coins or networks found.
                </div>
              ) : (
                filteredAssets.map((asset) => {
                  const w = wallets.find((item) => item.assetSymbol === asset.symbol);
                  const isCoinSelected = selectedAsset === asset.symbol;
                  return (
                    <div
                      key={asset.symbol}
                      className={`rounded-xl border p-2.5 transition ${
                        isCoinSelected
                          ? 'border-[#F0B90B]/50 bg-[#F0B90B]/10'
                          : 'border-black/[0.08] bg-black/[0.02] dark:border-white/[0.08] dark:bg-[#1E2329]/75'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#1E2329] dark:text-[#EAECEF]">
                            {asset.symbol}
                          </span>
                          <span className="text-[11px] text-[#707A8A] dark:text-[#848E9C]">{asset.name}</span>
                        </div>
                        {isAuthenticated && (
                          <span className="font-mono text-[10px] text-[#707A8A] dark:text-[#848E9C]">
                            Bal:{' '}
                            <span className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                              {w?.availableBalance ?? '0'}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {asset.networks.map((net) => {
                          const active =
                            isCoinSelected && selectedNetwork.id === net.id;
                          return (
                            <button
                              key={net.id}
                              type="button"
                              onClick={() => {
                                onSelect(asset.symbol, net);
                                setOpen(false);
                                setSearchQuery('');
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-semibold transition ${
                                active
                                  ? 'border-[#F0B90B] bg-[#F0B90B] text-[#181A20] shadow-xs'
                                  : 'border-black/[0.09] bg-white/80 text-[#474D57] hover:border-[#F0B90B]/60 hover:text-[#1E2329] dark:border-white/[0.09] dark:bg-[#2B3139] dark:text-[#EAECEF] dark:hover:border-[#F0B90B]/60'
                              }`}
                            >
                              <span>{net.shortName}</span>
                              <span className={active ? 'text-[#181A20]/75' : 'text-[#707A8A] dark:text-[#848E9C]'}>
                                · {net.confirmTime}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function ExchangerPage() {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { pushToast } = useToast();

  const [fromAsset, setFromAsset] = useState<string>('USDT');
  const [fromNetwork, setFromNetwork] = useState<CoinNetworkOption>(() =>
    getDefaultNetworkForAsset('USDT'),
  );
  const [toAsset, setToAsset] = useState<string>('BTC');
  const [toNetwork, setToNetwork] = useState<CoinNetworkOption>(() =>
    getDefaultNetworkForAsset('BTC'),
  );

  const [amount, setAmount] = useState<string>('');
  const [slippagePct, setSlippagePct] = useState<number>(1.0);
  const [routeSearch, setRouteSearch] = useState<string>('');
  const [receipt, setReceipt] = useState<
    (ConversionReceiptDto & { fromNetworkLabel: string; toNetworkLabel: string }) | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 8000,
  });

  const pairSymbols = useMemo(
    () => (pairs.length > 0 ? pairs.map((p) => p.symbol) : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT']),
    [pairs],
  );

  const { feedMode } = useLiveExternalMarket({
    symbols: pairSymbols,
    enabled: true,
  });

  const { data: btcBook } = useQuery({
    queryKey: ['orderbook', 'BTC/USDT'],
    queryFn: () => exchangeApi.getOrderBook('BTC/USDT'),
    refetchInterval: 5000,
  });
  const { data: ethBook } = useQuery({
    queryKey: ['orderbook', 'ETH/USDT'],
    queryFn: () => exchangeApi.getOrderBook('ETH/USDT'),
    refetchInterval: 5000,
  });
  const { data: solBook } = useQuery({
    queryKey: ['orderbook', 'SOL/USDT'],
    queryFn: () => exchangeApi.getOrderBook('SOL/USDT'),
    refetchInterval: 5000,
  });

  const booksBySymbol: Record<string, OrderBookSnapshotDto | undefined> = useMemo(
    () => ({
      'BTC/USDT': btcBook,
      'ETH/USDT': ethBook,
      'SOL/USDT': solBook,
    }),
    [btcBook, ethBook, solBook],
  );

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets'],
    queryFn: exchangeApi.getWallets,
    enabled: isAuthenticated,
  });

  const { data: exchangeHistory = [] } = useQuery({
    queryKey: ['exchanger', 'history'],
    queryFn: () => exchangerApi.getHistory(6),
    enabled: isAuthenticated,
  });

  const fromWallet = wallets.find((w) => w.assetSymbol === fromAsset);
  const toWallet = wallets.find((w) => w.assetSymbol === toAsset);
  const fromAvailable = fromWallet?.availableBalance ?? '0';
  const toAvailable = toWallet?.availableBalance ?? '0';

  const quote = useMemo(
    () =>
      computeConversionQuote({
        fromAsset,
        toAsset,
        amount,
        slippagePct,
        pairs,
        booksBySymbol,
        tickers,
      }),
    [amount, booksBySymbol, fromAsset, pairs, slippagePct, tickers, toAsset],
  );

  const convertMutation = useMutation({
    mutationFn: () =>
      exchangerApi.executeExchange(
        buildExchangerSwapPayload({
          fromAsset,
          toAsset,
          amount,
          fromNetworkId: fromNetwork.id,
          toNetworkId: toNetwork.id,
          slippagePct,
          quote,
        }),
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setReceipt({
        ...res,
        fromNetworkLabel: fromNetwork.label,
        toNetworkLabel: toNetwork.label,
      });
      pushToast({
        variant: 'success',
        title: `Converted ${res.fromAsset} (${fromNetwork.shortName}) → ${res.toAsset} (${toNetwork.shortName})`,
        description: `${res.fromAmountSpent} ${res.fromAsset} → ${res.toAmountReceived} ${res.toAsset}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['hot-wallet'] });
      void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trades'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['exchanger'] });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Asset conversion failed';
      setErrorMsg(msg);
      pushToast({
        variant: 'error',
        title: 'Conversion Failed',
        description: msg,
      });
    },
  });

  const handleSelectFrom = (asset: string, network: CoinNetworkOption) => {
    if (asset === toAsset) {
      setToAsset(fromAsset);
      setToNetwork(fromNetwork);
    }
    setFromAsset(asset);
    setFromNetwork(network);
    setErrorMsg(null);
  };

  const handleSelectTo = (asset: string, network: CoinNetworkOption) => {
    if (asset === fromAsset) {
      setFromAsset(toAsset);
      setFromNetwork(toNetwork);
    }
    setToAsset(asset);
    setToNetwork(network);
    setErrorMsg(null);
  };

  const handleFlip = () => {
    setFromAsset(toAsset);
    setFromNetwork(toNetwork);
    setToAsset(fromAsset);
    setToNetwork(fromNetwork);
    setErrorMsg(null);
  };

  const handlePercentFill = (pct: number) => {
    const avail = Number(fromAvailable);
    if (!Number.isFinite(avail) || avail <= 0) return;
    const raw = (avail * pct) / 100;
    const step = fromAsset === 'USDT' ? '0.01' : '0.00001';
    setAmount(quantizeDown(raw.toFixed(8), step));
    setErrorMsg(null);
  };

  const crossPairs = useMemo(
    () => buildExchangerCrossRoutes(tickers, routeSearch),
    [routeSearch, tickers],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-7 sm:px-6">
      {/* Header Banner */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#1E2329] dark:text-[#EAECEF]">Asset Exchanger</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#0ECB81]/35 bg-[#0ECB81]/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0ECB81]">
              <Radio className="h-3 w-3" />
              {feedMode === 'SYNTHETIC' ? 'SYNTHETIC BOOK' : 'LIVE BOOK ROUTING'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#707A8A] dark:text-[#848E9C]">
            Search coins &amp; networks to convert directly across USDT, BTC, ETH, and SOL with live
            order-book VWAP quotes, slippage guard, and atomic ledger settlement.
          </p>
        </div>

        <Link
          to="/exchange/BTC-USDT"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.10] bg-black/[0.03] px-3.5 text-xs font-semibold text-[#1E2329] transition hover:border-[#F0B90B]/55 dark:border-white/[0.12] dark:bg-[#1E2329] dark:text-[#EAECEF] dark:hover:text-[#F0B90B]"
        >
          Open Pro Spot Terminal
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </GlassPanel>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left: Primary Binance/Bybit Convert Card */}
        <BlurSection className="relative z-30 lg:col-span-6">
          <GlassPanel elevated className="space-y-4 overflow-visible p-5">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3 dark:border-white/[0.08]">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#1E2329] dark:text-[#EAECEF]">
                <Sparkles className="h-4 w-4 text-[#F0B90B]" />
                Instant Convert &amp; Swap
              </span>
              <span className="rounded-md border border-[#F0B90B]/35 bg-[#F0B90B]/12 px-2 py-0.5 font-mono text-[10px] font-bold text-[#B78900] dark:text-[#F0B90B]">
                {quote.routePath.join(' → ')}
              </span>
            </div>

            {/* You Pay Box */}
            <div className="glass-inset space-y-2.5 rounded-2xl p-4">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-[#707A8A] dark:text-[#848E9C]">
                  FROM · <span className="font-semibold text-[#B78900] dark:text-[#F0B90B]">{fromNetwork.label}</span>
                </span>
                <span className="text-[#707A8A] dark:text-[#848E9C]">
                  Avbl:{' '}
                  <span className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                    {isAuthenticated ? `${fromAvailable} ${fromAsset}` : 'Sign in'}
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-3">
                <CoinNetworkPicker
                  label="Select Pay Coin and Network"
                  selectedAsset={fromAsset}
                  selectedNetwork={fromNetwork}
                  wallets={wallets}
                  isAuthenticated={isAuthenticated}
                  onSelect={handleSelectFrom}
                />

                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Convert Amount"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="0.00"
                  className="glass-input h-12 flex-1 rounded-xl px-3.5 text-right font-mono text-lg font-bold tabular-nums"
                />
              </div>

              {isAuthenticated && (
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {[25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handlePercentFill(pct)}
                      className="rounded-lg border border-black/[0.08] bg-black/[0.03] py-1 font-mono text-[10px] font-semibold text-[#707A8A] transition hover:border-[#F0B90B]/50 hover:text-[#1E2329] dark:border-white/[0.08] dark:bg-[#2B3139] dark:text-[#848E9C] dark:hover:text-[#F0B90B]"
                    >
                      {pct === 100 ? 'MAX' : `${pct}%`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Flip Button */}
            <div className="-my-1 flex justify-center">
              <motion.button
                type="button"
                whileTap={{ rotate: 180, scale: 0.94 }}
                transition={{ duration: 0.2 }}
                onClick={handleFlip}
                aria-label="Flip conversion assets"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.12] bg-white text-[#B78900] shadow-sm transition hover:border-[#F0B90B] hover:bg-[#F0B90B] hover:text-[#181A20] dark:border-white/[0.14] dark:bg-[#2B3139] dark:text-[#F0B90B] dark:hover:bg-[#F0B90B] dark:hover:text-[#181A20]"
              >
                <ArrowDownUp className="h-4 w-4" />
              </motion.button>
            </div>

            {/* You Receive Box */}
            <div className="glass-inset space-y-2.5 rounded-2xl p-4">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-[#707A8A] dark:text-[#848E9C]">
                  TO · <span className="font-semibold text-[#B78900] dark:text-[#F0B90B]">{toNetwork.label}</span>
                </span>
                <span className="text-[#707A8A] dark:text-[#848E9C]">
                  Balance:{' '}
                  <span className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                    {isAuthenticated ? `${toAvailable} ${toAsset}` : '—'}
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-3">
                <CoinNetworkPicker
                  label="Select Receive Coin and Network"
                  selectedAsset={toAsset}
                  selectedNetwork={toNetwork}
                  wallets={wallets}
                  isAuthenticated={isAuthenticated}
                  onSelect={handleSelectTo}
                />

                <div className="flex h-12 flex-1 items-center justify-end rounded-xl border border-black/[0.08] bg-black/[0.03] px-3.5 font-mono text-lg font-bold tabular-nums text-[#1E2329] dark:border-white/[0.08] dark:bg-[#0B0E11]/70 dark:text-[#EAECEF]">
                  {quote.ok
                    ? toAsset === 'USDT'
                      ? quote.estimatedReceive.toFixed(2)
                      : quote.estimatedReceive.toFixed(6)
                    : '0.00'}
                </div>
              </div>
            </div>

            {/* Slippage Guard & Quote Breakdown */}
            <div className="glass-inset space-y-2 rounded-2xl p-3.5 font-mono text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[#707A8A] dark:text-[#848E9C]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0ECB81]" />
                  Max Slippage Guard
                </span>
                <div className="flex gap-1">
                  {SLIPPAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSlippagePct(opt)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                        slippagePct === opt
                          ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#B78900] dark:text-[#F0B90B]'
                          : 'border-black/[0.08] bg-black/[0.03] text-[#707A8A] hover:text-[#1E2329] dark:border-white/[0.08] dark:bg-[#2B3139] dark:text-[#848E9C] dark:hover:text-[#EAECEF]'
                      }`}
                    >
                      {opt}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-between">
                <span className="text-[#707A8A] dark:text-[#848E9C]">Network Route</span>
                <span className="font-medium text-[#1E2329] dark:text-[#EAECEF]">
                  {fromAsset} ({fromNetwork.shortName}) → {toAsset} ({toNetwork.shortName})
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-[#707A8A] dark:text-[#848E9C]">Live Rate</span>
                <span className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                  {quote.ok
                    ? `1 ${fromAsset} = ${
                        toAsset === 'USDT'
                          ? quote.effectiveRate.toFixed(2)
                          : quote.effectiveRate.toFixed(6)
                      } ${toAsset}`
                    : '—'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-[#707A8A] dark:text-[#848E9C]">Book Impact</span>
                <span
                  className={`font-semibold ${
                    quote.priceImpactPct > 1 ? 'text-[#F0B90B]' : 'text-[#0ECB81]'
                  }`}
                >
                  {quote.ok ? `${quote.priceImpactPct.toFixed(3)}%` : '—'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-[#707A8A] dark:text-[#848E9C]">Est. Fees</span>
                <span className="text-[#474D57] dark:text-[#B7BDC6]">{quote.feeDisplay}</span>
              </div>

              <div className="flex justify-between border-t border-black/[0.08] pt-2 dark:border-white/[0.08]">
                <span className="text-[#707A8A] dark:text-[#848E9C]">Minimum Received</span>
                <span className="font-bold text-[#B78900] dark:text-[#F0B90B]">
                  {quote.ok
                    ? `${
                        toAsset === 'USDT'
                          ? quote.minReceive.toFixed(2)
                          : quote.minReceive.toFixed(6)
                      } ${toAsset}`
                    : '—'}
                </span>
              </div>
            </div>

            {!quote.ok && quote.error && (
              <div className="rounded-xl border border-[#F0B90B]/35 bg-[#F0B90B]/12 px-3.5 py-2.5 font-mono text-xs text-[#B78900] dark:text-[#F0B90B]">
                {quote.error}
              </div>
            )}

            {errorMsg && (
              <div className="vx-blur-in rounded-xl border border-[#F6465D]/35 bg-[#F6465D]/12 px-3.5 py-2.5 text-xs text-[#F6465D]">
                {errorMsg}
              </div>
            )}

            {isAuthenticated ? (
              <button
                type="button"
                disabled={convertMutation.isPending || !quote.ok}
                onClick={() => {
                  setErrorMsg(null);
                  convertMutation.mutate();
                }}
                className="vx-btn-gold h-11 w-full rounded-xl text-sm shadow-[0_10px_24px_-8px_rgba(240,185,11,0.45)] disabled:opacity-50"
              >
                {convertMutation.isPending
                  ? 'Executing Atomic Conversion...'
                  : `Convert ${fromAsset} (${fromNetwork.shortName}) → ${toAsset} (${toNetwork.shortName})`}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  to="/login"
                  className="vx-btn-gold inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs shadow-sm"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In to Swap
                </Link>
                <Link
                  to="/register"
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-black/[0.10] bg-black/[0.03] text-xs font-semibold text-[#1E2329] transition hover:border-[#F0B90B]/50 dark:border-white/[0.12] dark:bg-[#2B3139] dark:text-[#EAECEF]"
                >
                  Create Account
                </Link>
              </div>
            )}
          </GlassPanel>
        </BlurSection>

        {/* Right: Searchable Live Cross Rates & Settlement Receipt */}
        <div className="relative z-10 space-y-6 lg:col-span-6">
          <BlurSection delay={0.05}>
            <GlassPanel className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3 dark:border-white/[0.08]">
                <div>
                  <h2 className="text-sm font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                    Live Cross-Asset &amp; Network Routes
                  </h2>
                  <p className="text-xs text-[#707A8A] dark:text-[#848E9C]">
                    Search coins or networks, or click any route to preload
                  </p>
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#707A8A] dark:text-[#848E9C]" />
                  <input
                    type="text"
                    value={routeSearch}
                    onChange={(e) => setRouteSearch(e.target.value)}
                    placeholder="Filter coin or network..."
                    aria-label="Filter conversion routes"
                    className="glass-input h-8 w-44 rounded-lg pl-8 pr-2.5 text-xs placeholder:text-[#707A8A] dark:placeholder:text-[#848E9C]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {crossPairs.length === 0 ? (
                  <div className="glass-inset col-span-2 rounded-xl py-6 text-center font-mono text-xs text-[#707A8A] dark:text-[#848E9C]">
                    No swap routes match &ldquo;{routeSearch}&rdquo;.
                  </div>
                ) : (
                  crossPairs.map((item) => (
                    <button
                      key={`${item.from}-${item.to}`}
                      type="button"
                      onClick={() => {
                        setFromAsset(item.from);
                        setFromNetwork(getDefaultNetworkForAsset(item.from));
                        setToAsset(item.to);
                        setToNetwork(getDefaultNetworkForAsset(item.to));
                        setAmount('');
                        setErrorMsg(null);
                      }}
                      className="glass-inset flex items-center justify-between rounded-xl px-3.5 py-3 text-left transition hover:border-[#F0B90B]/50"
                    >
                      <div>
                        <div className="font-mono text-xs font-bold text-[#1E2329] dark:text-[#EAECEF]">
                          {item.from} → {item.to}
                        </div>
                        <div className="font-mono text-[10px] text-[#707A8A] dark:text-[#848E9C]">
                          {item.networksHint}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-[#B78900] dark:text-[#F0B90B]">{item.rate}</div>
                        <div className="text-[10px] text-[#707A8A] dark:text-[#848E9C]">per {item.label}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </GlassPanel>
          </BlurSection>

          {receipt && (
            <BlurSection delay={0.08}>
              <GlassPanel className="vx-blur-in space-y-3 border-[#0ECB81]/40 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0ECB81]">
                    <CheckCircle2 className="h-4 w-4 text-[#0ECB81]" />
                    Conversion Settled in Ledger
                  </div>
                  <span className="font-mono text-[11px] text-[#707A8A] dark:text-[#848E9C]">
                    {new Date(receipt.executedAt).toLocaleTimeString()}
                  </span>
                </div>

                <div className="glass-inset space-y-1 rounded-xl p-3.5 font-mono text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#707A8A] dark:text-[#848E9C]">Swapped</span>
                    <span className="font-bold text-[#1E2329] dark:text-[#EAECEF]">
                      {receipt.fromAmountSpent} {receipt.fromAsset} → {receipt.toAmountReceived}{' '}
                      {receipt.toAsset}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#707A8A] dark:text-[#848E9C]">Networks</span>
                    <span className="text-[#474D57] dark:text-[#B7BDC6]">
                      {receipt.fromNetworkLabel} → {receipt.toNetworkLabel}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#707A8A] dark:text-[#848E9C]">Effective Rate</span>
                    <span className="font-semibold text-[#B78900] dark:text-[#F0B90B]">
                      1 {receipt.fromAsset} = {receipt.effectiveRate} {receipt.toAsset}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#707A8A] dark:text-[#848E9C]">Execution Path</span>
                    <span className="text-[#474D57] dark:text-[#B7BDC6]">{receipt.routePath.join(' → ')}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#707A8A] dark:text-[#848E9C]">
                    Matched Execution Legs ({receipt.legs.length})
                  </div>
                  {receipt.legs.map((leg) => (
                    <div
                      key={leg.orderId}
                      className="glass-inset flex items-center justify-between rounded-lg px-3 py-2 font-mono text-[11px]"
                    >
                      <span className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                        {leg.side} {leg.symbol}
                      </span>
                      <span className="text-[#474D57] dark:text-[#B7BDC6]">
                        {leg.executedBaseQty} @ ${leg.avgPrice} (Fee {leg.feeAmount} {leg.feeAsset})
                      </span>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            </BlurSection>
          )}

          {isAuthenticated && exchangeHistory.length > 0 && (
            <BlurSection delay={0.1}>
              <GlassPanel className="space-y-3 p-5">
                <div className="flex items-center justify-between border-b border-black/[0.08] pb-2.5 dark:border-white/[0.08]">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                    <History className="h-3.5 w-3.5 text-[#F0B90B]" />
                    Recent Exchanger Settlements
                  </span>
                  <span className="font-mono text-[10px] text-[#707A8A] dark:text-[#848E9C]">
                    Last {exchangeHistory.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {exchangeHistory.map((item) => (
                    <div
                      key={item.id}
                      className="glass-inset flex items-center justify-between rounded-xl px-3 py-2 font-mono text-[11px]"
                    >
                      <div>
                        <div className="font-semibold text-[#1E2329] dark:text-[#EAECEF]">
                          {item.fromAmountSpent} {item.fromAsset} → {item.toAmountReceived}{' '}
                          {item.toAsset}
                        </div>
                        <div className="text-[10px] text-[#707A8A] dark:text-[#848E9C]">
                          {item.fromNetwork && item.toNetwork
                            ? `${item.fromNetwork} → ${item.toNetwork}`
                            : item.routePath.join(' → ')}
                        </div>
                      </div>
                      <span className="text-[10px] text-[#707A8A] dark:text-[#848E9C]">
                        {new Date(item.executedAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            </BlurSection>
          )}
        </div>
      </div>
    </div>
  );
}
