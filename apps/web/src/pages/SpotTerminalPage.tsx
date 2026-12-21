import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OrderSide } from '@visionx/shared';
import { motion } from 'framer-motion';
import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CandlestickChart } from '../components/CandlestickChart';
import { GlassPanel } from '../components/GlassPrimitives';
import { OrderBookPanel } from '../components/OrderBookPanel';
import { OrderTicket } from '../components/OrderTicket';
import { QuickPairPills } from '../components/QuickPairPills';
import { useToast } from '../components/ToastProvider';
import {
  ApiError,
  exchangeApi,
  formatPriceWithPrecision,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';

export function SpotTerminalPage() {
  const { pair: pairParam } = useParams<{ pair?: string }>();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { pushToast } = useToast();

  const activeSymbol = (pairParam ?? 'BTC-USDT').replace('-', '/').toUpperCase();
  const [interval, setInterval] = useState('15m');
  const [selectedPrice, setSelectedPrice] = useState<string | null>(null);
  const [bottomTab, setBottomTab] = useState<'open' | 'history'>('open');

  const handleSelectPrice = useCallback((p: string) => setSelectedPrice(p), []);
  const handleClearPrice = useCallback(() => setSelectedPrice(null), []);

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 10000,
  });

  const pairSymbols = useMemo(
    () => (pairs.length > 0 ? pairs.map((p) => p.symbol) : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT']),
    [pairs],
  );

  useLiveExternalMarket({
    symbols: pairSymbols,
    activeSymbol,
    interval,
    enabled: true,
  });

  const { data: candlePayload, isLoading: candlesLoading } = useQuery({
    queryKey: ['candles', activeSymbol, interval],
    queryFn: () => exchangeApi.getCandles(activeSymbol, interval),
    refetchInterval: 30000,
  });

  const { data: orderBook } = useQuery({
    queryKey: ['orderbook', activeSymbol],
    queryFn: () => exchangeApi.getOrderBook(activeSymbol),
    refetchInterval: 5000,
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
    refetchInterval: 4000,
  });

  const { data: historyOrders = [] } = useQuery({
    queryKey: ['orders', 'history', activeSymbol],
    queryFn: () => exchangeApi.getOrders('history', activeSymbol),
    enabled: isAuthenticated && bottomTab === 'history',
    refetchInterval: 5000,
  });

  const cancelMutation = useMutation({
    mutationFn: (orderId: string) => exchangeApi.cancelOrder(orderId),
    onMutate: async (orderId: string) => {
      await queryClient.cancelQueries({ queryKey: ['orders', 'open', activeSymbol] });
      const previousOpenOrders = queryClient.getQueryData<typeof openOrders>([
        'orders',
        'open',
        activeSymbol,
      ]);
      if (previousOpenOrders) {
        queryClient.setQueryData(
          ['orders', 'open', activeSymbol],
          previousOpenOrders.filter((o) => o.id !== orderId),
        );
      }
      return { previousOpenOrders };
    },
    onSuccess: (cancelledOrder) => {
      pushToast({
        variant: 'info',
        title: `Order Cancelled · ${cancelledOrder.symbol}`,
        description: `Released reserved funds for ${cancelledOrder.side} ${cancelledOrder.quantity}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
    },
    onError: (err, _orderId, context) => {
      if (context?.previousOpenOrders) {
        queryClient.setQueryData(['orders', 'open', activeSymbol], context.previousOpenOrders);
      }
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trades'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
      pushToast({
        variant: 'error',
        title: 'Cancel Order Failed',
        description: err instanceof ApiError ? err.message : 'Unable to cancel order',
      });
    },
  });

  const cancelAllMutation = useMutation({
    mutationFn: () => exchangeApi.cancelAllOrders(activeSymbol),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['orders', 'open', activeSymbol] });
      const previousOpenOrders = queryClient.getQueryData<typeof openOrders>([
        'orders',
        'open',
        activeSymbol,
      ]);
      queryClient.setQueryData(['orders', 'open', activeSymbol], []);
      return { previousOpenOrders };
    },
    onSuccess: (res) => {
      pushToast({
        variant: 'info',
        title: `Cancelled ${res.cancelledCount} Open Order(s)`,
        description: `Released reserved funds for ${activeSymbol}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
    },
    onError: (err, _vars, context) => {
      if (context?.previousOpenOrders) {
        queryClient.setQueryData(['orders', 'open', activeSymbol], context.previousOpenOrders);
      }
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trades'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', activeSymbol] });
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

  const pct = Number(activeTicker?.priceChangePercent24h ?? 0);
  const pos = pct >= 0;
  const hasRefPrice = Boolean(activeTicker?.lastPrice && Number(activeTicker.lastPrice) > 0);

  return (
    <div className="mx-auto max-w-[1560px] space-y-2.5 px-4 py-2.5 sm:px-6">
      {/* Compact Market Strip: Pair Switcher + Live Price & 24h % */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2">
        <QuickPairPills
          pairs={pairs}
          tickers={tickers}
          activeSymbol={activeSymbol}
          onSelectPair={handleClearPrice}
        />

        <div className="flex items-baseline gap-2.5 border-l border-black/[0.08] pl-3 font-mono tabular-nums dark:border-white/[0.08]">
          <span className="text-[10px] tracking-wider text-[#707A8A] dark:text-[#848E9C]">PRICE</span>
          <span className="text-base font-bold text-[#1E2329] dark:text-[#EAECEF]">
            {hasRefPrice
              ? `$${formatPriceWithPrecision(activeTicker?.lastPrice, quotePrecision)}`
              : 'Loading...'}
          </span>
          <span
            className={`text-xs font-semibold ${pos ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}
          >
            {pos ? '+' : ''}
            {activeTicker ? Number(activeTicker.priceChangePercent24h).toFixed(2) : '0.00'}%
          </span>
        </div>
      </GlassPanel>

      {/* Main Viewport-Fitted 3-Column Trading Grid */}
      <div className="grid items-stretch gap-2.5 lg:h-[calc(100vh-20.5rem)] lg:min-h-[395px] lg:max-h-[470px] lg:grid-cols-12">
        <div className="min-h-0 lg:col-span-6">
          <CandlestickChart
            symbol={activeSymbol}
            interval={interval}
            onIntervalChange={setInterval}
            candles={candlePayload?.candles ?? []}
            isLoading={candlesLoading}
          />
        </div>

        <div className="min-h-0 lg:col-span-3">
          <OrderBookPanel
            book={orderBook}
            baseSymbol={baseSymbol}
            quoteSymbol={quoteSymbol}
            quotePrecision={quotePrecision}
            onSelectPrice={handleSelectPrice}
          />
        </div>

        <div className="min-h-0 lg:col-span-3">
          {activePair ? (
            <OrderTicket
              pair={activePair}
              isAuthenticated={isAuthenticated}
              wallets={wallets}
              selectedPrice={selectedPrice}
              referencePrice={activeTicker?.lastPrice ?? null}
              orderBook={orderBook}
            />
          ) : (
            <GlassPanel className="flex h-full min-h-[300px] items-center justify-center p-4 font-mono text-xs text-[#707A8A] dark:text-[#848E9C]">
              Loading pair rules...
            </GlassPanel>
          )}
        </div>
      </div>

      {/* Compact Bottom Authenticated User Orders & Trade History Blotter */}
      <GlassPanel className="flex flex-col overflow-hidden lg:h-[168px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] px-3.5 py-2 dark:border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'open', label: `Open Orders (${openOrders.length})` },
              { id: 'history', label: 'Order History' },
            ].map((tab) => {
              const active = bottomTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBottomTab(tab.id as typeof bottomTab)}
                  className={`relative rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    active ? 'text-[#181A20]' : 'text-[#707A8A] hover:text-[#1E2329] dark:text-[#848E9C] dark:hover:text-[#EAECEF]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="vx-blotter-tab"
                      transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                      className="absolute inset-0 rounded-lg bg-[#F0B90B] shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {isAuthenticated && openOrders.length > 0 && (
            <button
              type="button"
              disabled={cancelAllMutation.isPending}
              onClick={() => cancelAllMutation.mutate()}
              className="rounded-lg border border-[#F6465D]/35 bg-[#F6465D]/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#F6465D] transition hover:bg-[#F6465D]/20 disabled:opacity-50"
            >
              {cancelAllMutation.isPending ? 'Cancelling...' : `Cancel All (${openOrders.length})`}
            </button>
          )}
        </div>

        {!isAuthenticated ? (
          <div className="flex flex-1 items-center justify-center px-4 py-6 text-center text-xs text-[#707A8A] dark:text-[#848E9C]">
            Sign in or create an account in the Order Ticket to view open orders and order history.
          </div>
        ) : (
          <div key={bottomTab} className="vx-blur-in min-h-0 flex-1 overflow-auto">
            {bottomTab === 'open' && (
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 border-b border-black/[0.08] bg-[#F1F3F6]/95 text-[10px] uppercase text-[#707A8A] backdrop-blur-md dark:border-white/[0.08] dark:bg-[#1E2329]/95 dark:text-[#848E9C]">
                  <tr>
                    <th className="px-4 py-2">Time</th>
                    <th className="px-4 py-2">Pair</th>
                    <th className="px-4 py-2">Side / Type</th>
                    <th className="px-4 py-2 text-right">Price</th>
                    <th className="px-4 py-2 text-right">Qty</th>
                    <th className="px-4 py-2 text-right">Filled</th>
                    <th className="px-4 py-2 text-right">Status</th>
                    <th className="px-4 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {openOrders.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-[#707A8A] dark:text-[#848E9C]">
                        No open orders on {activeSymbol}.
                      </td>
                    </tr>
                  ) : (
                    openOrders.map((o) => (
                      <tr key={o.id} className="transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                        <td className="px-4 py-2 text-[#707A8A] dark:text-[#848E9C]">
                          {new Date(o.placedAt).toLocaleTimeString()}
                        </td>
                        <td className="px-4 py-2 font-semibold text-[#1E2329] dark:text-[#EAECEF]">{o.symbol}</td>
                        <td
                          className={`px-4 py-2 font-semibold ${
                            o.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                          }`}
                        >
                          {o.side} {o.type}
                        </td>
                        <td className="px-4 py-2 text-right text-[#1E2329] dark:text-[#EAECEF]">
                          {o.price ? formatPriceWithPrecision(o.price, quotePrecision) : 'MARKET'}
                        </td>
                        <td className="px-4 py-2 text-right text-[#1E2329] dark:text-[#EAECEF]">{o.quantity}</td>
                        <td className="px-4 py-2 text-right text-[#707A8A] dark:text-[#848E9C]">
                          {o.filledQuantity}
                        </td>
                        <td className="px-4 py-2 text-right font-semibold text-[#B78900] dark:text-[#F0B90B]">
                          {o.status}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            disabled={cancelMutation.isPending}
                            onClick={() => cancelMutation.mutate(o.id)}
                            className="rounded-md border border-[#F6465D]/35 bg-[#F6465D]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#F6465D] transition hover:bg-[#F6465D]/20"
                          >
                            Cancel
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {bottomTab === 'history' && (
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 border-b border-black/[0.08] bg-[#F1F3F6]/95 text-[10px] uppercase text-[#707A8A] backdrop-blur-md dark:border-white/[0.08] dark:bg-[#1E2329]/95 dark:text-[#848E9C]">
                  <tr>
                    <th className="px-4 py-2">Placed</th>
                    <th className="px-4 py-2">Pair</th>
                    <th className="px-4 py-2">Side / Type</th>
                    <th className="px-4 py-2 text-right">Price</th>
                    <th className="px-4 py-2 text-right">Qty</th>
                    <th className="px-4 py-2 text-right">Filled</th>
                    <th className="px-4 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {historyOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-[#707A8A] dark:text-[#848E9C]">
                        No historical orders yet.
                      </td>
                    </tr>
                  ) : (
                    historyOrders.map((o) => (
                      <tr key={o.id} className="transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                        <td className="px-4 py-2 text-[#707A8A] dark:text-[#848E9C]">
                          {new Date(o.placedAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2 font-semibold text-[#1E2329] dark:text-[#EAECEF]">{o.symbol}</td>
                        <td
                          className={`px-4 py-2 font-semibold ${
                            o.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                          }`}
                        >
                          {o.side} {o.type}
                        </td>
                        <td className="px-4 py-2 text-right text-[#1E2329] dark:text-[#EAECEF]">
                          {o.price ? formatPriceWithPrecision(o.price, quotePrecision) : 'MARKET'}
                        </td>
                        <td className="px-4 py-2 text-right text-[#1E2329] dark:text-[#EAECEF]">{o.quantity}</td>
                        <td className="px-4 py-2 text-right text-[#1E2329] dark:text-[#EAECEF]">{o.filledQuantity}</td>
                        <td className="px-4 py-2 text-right text-[#707A8A] dark:text-[#848E9C]">{o.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
