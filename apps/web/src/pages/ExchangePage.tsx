import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OrderSide, OrderStatus, OrderType } from '@visionx/shared';
import {
  BarChart3,
  ChevronDown,
  Search,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ExchangeOutletContext } from '../components/AppLayout';
import { DualBuySellPanel } from '../components/exchange/DualBuySellPanel';
import { OrderBookPanel } from '../components/OrderBookPanel';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../lib/auth-context';
import {
  ApiError,
  exchangeApi,
  formatPriceWithPrecision,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useLiveExternalMarket } from '../lib/live-market-feed';

const FEATURED_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT'];

export function ExchangePage() {
  const { pair: pairParam } = useParams<{ pair?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { wsConnected } = useOutletContext<ExchangeOutletContext>();
  const { pushToast } = useToast();

  const activeSymbol = (pairParam ?? 'BTC-USDT').replace('-', '/').toUpperCase();
  const [selectedPrice, setSelectedPrice] = useState<string | null>(null);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState('');
  const [rightTab, setRightTab] = useState<'book' | 'trades'>('book');
  const [bottomTab, setBottomTab] = useState<'open' | 'history' | 'fills'>('open');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pairMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPairMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPairMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pairMenuOpen]);

  const handleSelectPrice = useCallback((p: string) => setSelectedPrice(p), []);

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: wsConnected ? 30000 : 10000,
  });

  const pairSymbols = useMemo(
    () => (pairs.length > 0 ? pairs.map((p) => p.symbol) : FEATURED_SYMBOLS),
    [pairs],
  );

  useLiveExternalMarket({
    symbols: pairSymbols,
    activeSymbol,
    enabled: true,
  });

  const { data: orderBook } = useQuery({
    queryKey: ['orderbook', activeSymbol],
    queryFn: () => exchangeApi.getOrderBook(activeSymbol),
    refetchInterval: wsConnected ? 20000 : 5000,
  });

  const { data: publicTrades = [] } = useQuery({
    queryKey: ['public-trades', activeSymbol],
    queryFn: () => exchangeApi.getPublicTrades(activeSymbol),
    refetchInterval: wsConnected ? 25000 : 6000,
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets'],
    queryFn: exchangeApi.getWallets,
    enabled: isAuthenticated,
  });

  const { data: openOrders = [] } = useQuery({
    queryKey: ['orders', 'open', activeSymbol],
    queryFn: () => exchangeApi.getOrders('open', activeSymbol),
    enabled: isAuthenticated,
    refetchInterval: wsConnected ? 20000 : 4000,
  });

  const { data: historyOrders = [] } = useQuery({
    queryKey: ['orders', 'history', activeSymbol],
    queryFn: () => exchangeApi.getOrders('history', activeSymbol),
    enabled: isAuthenticated && bottomTab === 'history',
    refetchInterval: 6000,
  });

  const { data: myTrades = [] } = useQuery({
    queryKey: ['my-trades', activeSymbol],
    queryFn: () => exchangeApi.getMyTrades(activeSymbol),
    enabled: isAuthenticated && bottomTab === 'fills',
    refetchInterval: 6000,
  });

  const cancelMutation = useMutation({
    mutationFn: (orderId: string) => exchangeApi.cancelOrder(orderId),
    onSuccess: (cancelled) => {
      pushToast({
        variant: 'info',
        title: `Order Cancelled · ${cancelled.symbol}`,
        description: `Released reserved funds for ${cancelled.side} ${cancelled.quantity}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Cancel Failed',
        description: err instanceof ApiError ? err.message : 'Unable to cancel order',
      });
    },
  });

  const cancelAllMutation = useMutation({
    mutationFn: () => exchangeApi.cancelAllOrders(activeSymbol),
    onSuccess: (res) => {
      pushToast({
        variant: 'info',
        title: `Cancelled ${res.cancelledCount} Order(s)`,
        description: `Released reserved balances for ${activeSymbol}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Cancel All Failed',
        description: err instanceof ApiError ? err.message : 'Unable to cancel open orders',
      });
    },
  });

  const activePair = pairs.find((p) => p.symbol === activeSymbol) ?? pairs[0];
  const activeTicker = tickers.find((t) => t.symbol === activeSymbol);
  const quotePrecision = resolveQuotePrecision(activePair);
  const baseSymbol = activePair?.baseSymbol ?? activeSymbol.split('/')[0] ?? 'BTC';
  const quoteSymbol = activePair?.quoteSymbol ?? activeSymbol.split('/')[1] ?? 'USDT';

  const hasRefPrice = Boolean(activeTicker?.lastPrice && Number(activeTicker.lastPrice) > 0);
  const pct = Number(activeTicker?.priceChangePercent24h ?? 0);
  const isPos = pct >= 0;
  const isSyntheticFeed = Boolean(
    activeTicker?.source === 'SYNTHETIC' || activeTicker?.isSynthetic,
  );

  const filteredPairs = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    const sorted = [...pairs].sort((a, b) => {
      const ai = FEATURED_SYMBOLS.indexOf(a.symbol);
      const bi = FEATURED_SYMBOLS.indexOf(b.symbol);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
      return a.symbol.localeCompare(b.symbol);
    });
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        p.symbol.toLowerCase().includes(q) ||
        p.baseSymbol.toLowerCase().includes(q) ||
        p.quoteSymbol.toLowerCase().includes(q),
    );
  }, [pairSearch, pairs]);

  const walletSummary = useMemo(() => {
    if (!isAuthenticated || wallets.length === 0) {
      return { total: 0, available: 0, locked: 0 };
    }
    const priceMap = new Map<string, number>();
    priceMap.set('USDT', 1);
    for (const t of tickers) {
      const [b, q] = t.symbol.split('/');
      if (q === 'USDT' && Number(t.lastPrice) > 0) {
        priceMap.set(b, Number(t.lastPrice));
      }
    }
    let available = 0;
    let locked = 0;
    for (const w of wallets) {
      const px = priceMap.get(w.assetSymbol) ?? 0;
      available += Number(w.availableBalance) * px;
      locked += Number(w.lockedBalance) * px;
    }
    return { total: available + locked, available, locked };
  }, [isAuthenticated, tickers, wallets]);

  const handleSelectPair = (symbol: string) => {
    setPairMenuOpen(false);
    setPairSearch('');
    setSelectedPrice(null);
    navigate(`/exchange/${symbol.replace('/', '-')}`);
  };

  return (
    <div className="mx-auto w-full space-y-4">
      {/* Market Header + Pair Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#2B3139] bg-[#161A1E] px-4 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setPairMenuOpen((v) => !v)}
              className="flex items-center gap-2 rounded-md border border-[#2B3139] bg-[#0B0E11] px-3 py-2 text-left transition-colors hover:border-[#5E6673]"
              aria-expanded={pairMenuOpen}
            >
              <div>
                <div className="font-mono text-sm font-bold text-[#EAECEF]">{activeSymbol}</div>
                <div className="font-mono text-[10px] text-[#5E6673]">Spot Exchange</div>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-[#5E6673] transition-transform ${pairMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {pairMenuOpen && (
              <div className="absolute left-0 top-full z-40 mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-[#2B3139] bg-[#161A1E] p-2 shadow-xl">
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5E6673]" />
                  <input
                    type="text"
                    value={pairSearch}
                    onChange={(e) => setPairSearch(e.target.value)}
                    placeholder="Search pair (e.g. BTC, ETH)..."
                    className="w-full rounded-md border border-[#2B3139] bg-[#0B0E11] py-1.5 pl-8 pr-2.5 font-mono text-xs text-[#EAECEF] placeholder:text-[#5E6673] focus:border-[#5E6673] focus:outline-none"
                    autoFocus
                  />
                </div>
                <div className="max-h-64 space-y-0.5 overflow-y-auto">
                  {filteredPairs.map((p) => {
                    const t = tickers.find((tk) => tk.symbol === p.symbol);
                    const chg = Number(t?.priceChangePercent24h ?? 0);
                    return (
                      <button
                        key={p.symbol}
                        type="button"
                        onClick={() => handleSelectPair(p.symbol)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                          p.symbol === activeSymbol
                            ? 'bg-[#2B3139] text-[#EAECEF]'
                            : 'text-[#848E9C] hover:bg-[#2B3139]/60 hover:text-[#EAECEF]'
                        }`}
                      >
                        <span className="font-semibold text-[#EAECEF]">{p.symbol}</span>
                        <span className="flex items-center gap-2.5">
                          <span className="text-[#E5E7EB]">
                            {t?.lastPrice && Number(t.lastPrice) > 0
                              ? formatPriceWithPrecision(t.lastPrice, resolveQuotePrecision(p))
                              : 'N/A'}
                          </span>
                          <span className={chg >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                            {chg >= 0 ? '+' : ''}
                            {chg.toFixed(2)}%
                          </span>
                        </span>
                      </button>
                    );
                  })}
                  {filteredPairs.length === 0 && (
                    <div className="px-2 py-4 text-center font-mono text-[11px] text-[#5E6673]">
                      No trading pairs match &ldquo;{pairSearch}&rdquo;
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono sm:flex sm:flex-wrap sm:items-center sm:gap-5">
            <div>
              <div className={`text-lg font-bold ${isPos ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                {hasRefPrice
                  ? formatPriceWithPrecision(activeTicker!.lastPrice, quotePrecision)
                  : 'N/A'}
              </div>
              <div className="text-[10px] text-[#5E6673]">
                {hasRefPrice ? `≈ $${formatPriceWithPrecision(activeTicker!.lastPrice, quotePrecision)}` : 'Waiting for feed'}
              </div>
            </div>
            <Stat
              label="24h Change"
              value={`${isPos ? '+' : ''}${pct.toFixed(2)}%`}
              valueClass={isPos ? 'text-[#0ECB81]' : 'text-[#F6465D]'}
            />
            <Stat
              label="24h High"
              value={
                activeTicker?.high24h && Number(activeTicker.high24h) > 0
                  ? formatPriceWithPrecision(activeTicker.high24h, quotePrecision)
                  : 'N/A'
              }
            />
            <Stat
              label="24h Low"
              value={
                activeTicker?.low24h && Number(activeTicker.low24h) > 0
                  ? formatPriceWithPrecision(activeTicker.low24h, quotePrecision)
                  : 'N/A'
              }
            />
            <Stat
              label="24h Volume"
              value={
                activeTicker?.volume24h && Number(activeTicker.volume24h) > 0
                  ? `${Number(activeTicker.volume24h).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${baseSymbol}`
                  : 'N/A'
              }
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 1-Click Quick Pair Pills */}
          <div className="hidden items-center gap-1 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-1 md:flex">
            {FEATURED_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => handleSelectPair(sym)}
                className={`rounded-md px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                  sym === activeSymbol
                    ? 'bg-[#2B3139] text-[#F0B90B]'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {sym.split('/')[0]}
              </button>
            ))}
          </div>

          <span
            className={`rounded border px-2 py-1 font-mono text-[10px] font-semibold ${
              isSyntheticFeed
                ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                : 'border-[#0ECB81]/35 bg-[#0ECB81]/10 text-[#0ECB81]'
            }`}
          >
            {isSyntheticFeed ? 'SYNTHETIC FEED' : 'LIVE FEED'}
          </span>

          <Link
            to={`/trade/${activeSymbol.replace('/', '-')}`}
            className="inline-flex items-center gap-1 rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#EAECEF] transition-colors hover:border-[#F0B90B] hover:text-[#F0B90B]"
            title="Open Spot Terminal with Candlestick Chart"
          >
            <BarChart3 className="h-3 w-3" />
            <span>Chart</span>
          </Link>

          <div className="hidden items-center gap-2 rounded-lg border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1 font-mono text-[10px] lg:flex">
            <Wallet className="h-3 w-3 text-[#F0B90B]" />
            <span className="text-[#848E9C]">Avail</span>
            <strong className="text-[#EAECEF]">{walletSummary.available.toFixed(2)} USDT</strong>
            <Link
              to="/wallet?tab=deposit"
              className="rounded bg-[#F0B90B] px-1.5 py-0.5 font-bold text-[#0B0E11] hover:bg-[#FCD535]"
            >
              Deposit
            </Link>
          </div>
        </div>
      </div>

      {/* Main Chart-Free Dual Exchange Workspace (Buy & Sell front and center) */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          {activePair && (
            <DualBuySellPanel
              pair={activePair}
              isAuthenticated={isAuthenticated}
              wallets={wallets}
              selectedPrice={selectedPrice}
              referencePrice={activeTicker?.lastPrice ?? null}
            />
          )}

          {/* Concise Dual Exchange Guide Strip */}
          <div className="grid gap-2 rounded-xl border border-[#2B3139] bg-[#161A1E] p-3 font-mono text-[11px] sm:grid-cols-3">
            <div className="rounded-lg border border-[#2B3139]/70 bg-[#0B0E11] px-3 py-2">
              <span className="font-bold text-[#F0B90B]">1.</span>{' '}
              <span className="text-[#EAECEF] font-semibold">Pick Order Type</span>
              <div className="mt-0.5 text-[10px] text-[#848E9C]">
                Limit (set price), Market (instant), or Stop-Limit (trigger).
              </div>
            </div>
            <div className="rounded-lg border border-[#2B3139]/70 bg-[#0B0E11] px-3 py-2">
              <span className="font-bold text-[#F0B90B]">2.</span>{' '}
              <span className="text-[#EAECEF] font-semibold">Click Book Price</span>
              <div className="mt-0.5 text-[10px] text-[#848E9C]">
                Click any Bid/Ask row on the right to fill Buy &amp; Sell Limit price.
              </div>
            </div>
            <div className="rounded-lg border border-[#2B3139]/70 bg-[#0B0E11] px-3 py-2">
              <span className="font-bold text-[#F0B90B]">3.</span>{' '}
              <span className="text-[#EAECEF] font-semibold">Confirm &amp; Track</span>
              <div className="mt-0.5 text-[10px] text-[#848E9C]">
                Review fee-adjusted total and manage orders below in real time.
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 xl:col-span-4">
          <div className="flex items-center gap-1 rounded-lg border border-[#2B3139] bg-[#161A1E] p-1">
            <button
              type="button"
              onClick={() => setRightTab('book')}
              className={`flex-1 rounded py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                rightTab === 'book'
                  ? 'bg-[#2B3139] text-[#EAECEF]'
                  : 'text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              Order Book
            </button>
            <button
              type="button"
              onClick={() => setRightTab('trades')}
              className={`flex-1 rounded py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                rightTab === 'trades'
                  ? 'bg-[#2B3139] text-[#EAECEF]'
                  : 'text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              Recent Trades
            </button>
          </div>

          {rightTab === 'book' ? (
            <OrderBookPanel
              book={orderBook}
              baseSymbol={baseSymbol}
              quoteSymbol={quoteSymbol}
              quotePrecision={quotePrecision}
              onSelectPrice={handleSelectPrice}
            />
          ) : (
            <div className="rounded-lg border border-[#2B3139] bg-[#161A1E] p-3">
              <div className="mb-2 flex items-center justify-between font-mono text-[10px] text-[#5E6673]">
                <span>Price ({quoteSymbol})</span>
                <span>Qty ({baseSymbol})</span>
                <span>Time</span>
              </div>
              <div className="max-h-[420px] space-y-1 overflow-y-auto font-mono text-[11px]">
                {publicTrades.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded px-1 py-0.5 hover:bg-[#2B3139]/40"
                  >
                    <span
                      className={
                        t.takerSide === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }
                    >
                      {formatPriceWithPrecision(t.price, quotePrecision)}
                    </span>
                    <span className="text-[#E5E7EB]">{Number(t.quantity).toFixed(4)}</span>
                    <span className="text-[#5E6673]">
                      {new Date(t.executedAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
                {publicTrades.length === 0 && (
                  <div className="py-10 text-center text-[#5E6673]">
                    No recent executed trades yet.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Orders & Activity Section */}
      <div className="rounded-lg border border-[#2B3139] bg-[#161A1E]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3139] px-4 py-2.5">
          <div className="flex items-center gap-1">
            {(
              [
                ['open', `Open Orders (${openOrders.length})`],
                ['history', 'Order History'],
                ['fills', 'Recent Fills'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBottomTab(key)}
                className={`rounded-md px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                  bottomTab === key
                    ? 'bg-[#2B3139] text-[#EAECEF]'
                    : 'text-[#5E6673] hover:text-[#EAECEF]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {bottomTab === 'open' && isAuthenticated && openOrders.length > 0 && (
              <button
                type="button"
                disabled={cancelAllMutation.isPending}
                onClick={() => cancelAllMutation.mutate()}
                className="rounded border border-[#F6465D]/40 bg-[#F6465D]/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#F6465D] transition-colors hover:bg-[#F6465D]/20 disabled:opacity-50"
              >
                Cancel All
              </button>
            )}
            <Link
              to="/trading-history"
              className="rounded border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1 font-mono text-[10px] text-[#848E9C] hover:border-[#5E6673] hover:text-[#EAECEF]"
            >
              Full History
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          {!isAuthenticated ? (
            <div className="py-10 text-center font-mono text-xs text-[#5E6673]">
              <Link to="/login" className="text-[#EAECEF] underline underline-offset-4">
                Sign in
              </Link>{' '}
              to view your open orders, order history, and executed fills.
            </div>
          ) : bottomTab === 'open' ? (
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
                <tr>
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Side</th>
                  <th className="px-4 py-2.5">Stop Price</th>
                  <th className="px-4 py-2.5">Price</th>
                  <th className="px-4 py-2.5">Filled / Qty</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {openOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#EAECEF]">{o.symbol}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{o.type.replace('_', '-')}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        o.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {o.side}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.stopPrice ? formatPriceWithPrecision(o.stopPrice, quotePrecision) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.price ? formatPriceWithPrecision(o.price, quotePrecision) : 'Market'}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.filledQuantity} / {o.quantity}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={o.status} type={o.type} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={cancelMutation.isPending}
                        onClick={() => cancelMutation.mutate(o.id)}
                        className="rounded border border-[#2B3139] bg-[#0B0E11] px-2 py-1 text-[10px] text-[#F6465D] hover:border-[#F6465D]/60 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
                {openOrders.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-[#5E6673]">
                      No open orders for {activeSymbol}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : bottomTab === 'history' ? (
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
                <tr>
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Side</th>
                  <th className="px-4 py-2.5">Price</th>
                  <th className="px-4 py-2.5">Filled / Qty</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {historyOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#5E6673]">
                      {new Date(o.placedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{o.symbol}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{o.type.replace('_', '-')}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        o.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {o.side}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.price ? formatPriceWithPrecision(o.price, quotePrecision) : 'Market'}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.filledQuantity} / {o.quantity}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={o.status} type={o.type} />
                    </td>
                  </tr>
                ))}
                {historyOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#5E6673]">
                      No historical orders yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
                <tr>
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-4 py-2.5">Side</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Price</th>
                  <th className="px-4 py-2.5">Quantity</th>
                  <th className="px-4 py-2.5">Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {myTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#5E6673]">
                      {new Date(t.executedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{t.symbol}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        t.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{t.role}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {formatPriceWithPrecision(t.price, quotePrecision)}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{t.quantity}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{t.feeAmount}</td>
                  </tr>
                ))}
                {myTrades.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#5E6673]">
                      No completed trades yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  valueClass = 'text-[#EAECEF]',
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div>
      <div className="text-[10px] text-[#5E6673]">{label}</div>
      <div className={`text-xs font-semibold ${valueClass}`}>{value}</div>
    </div>
  );
}

function StatusBadge({ status, type }: { status: OrderStatus; type: OrderType }) {
  const cls =
    status === OrderStatus.FILLED
      ? 'border-[#0ECB81]/40 bg-[#0ECB81]/10 text-[#0ECB81]'
      : status === OrderStatus.CANCELLED || status === OrderStatus.REJECTED
        ? 'border-[#F6465D]/40 bg-[#F6465D]/10 text-[#F6465D]'
        : status === OrderStatus.PENDING
          ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
          : 'border-[#5E6673]/40 bg-[#0B0E11] text-[#EAECEF]';

  const label =
    status === OrderStatus.PENDING && type === OrderType.STOP_LIMIT ? 'AWAITING STOP' : status;

  return <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${cls}`}>{label}</span>;
}
