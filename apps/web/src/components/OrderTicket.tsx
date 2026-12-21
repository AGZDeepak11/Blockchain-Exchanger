import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  OrderBookSnapshotDto,
  OrderSide,
  OrderType,
  TimeInForce,
  TradingPairDto,
  WalletBalanceDto,
  cmpDec,
  dec,
  divDec,
  isPositiveDec,
  mulDec,
  quantizeDown,
} from '@visionx/shared';
import { motion } from 'framer-motion';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, exchangeApi, formatPriceWithPrecision, resolveQuotePrecision } from '../lib/exchange-api';
import { estimateMarketOrderExecution } from '../lib/exchanger';
import { GlassPanel } from './GlassPrimitives';
import { useToast } from './ToastProvider';

export const QUICK_TRADE_NOTIONALS = [100, 250, 500, 1000] as const;

export interface QuickTradeSizingInput {
  notionalUsdt: string | number;
  referencePrice: string | number | null | undefined;
  pair: Pick<
    TradingPairDto,
    'symbol' | 'baseSymbol' | 'quoteSymbol' | 'stepSize' | 'minOrderQty' | 'maxOrderQty' | 'minNotional'
  >;
}

export type QuickTradeSizingResult =
  | { ok: true; quantity: string; estimatedNotional: string }
  | {
      ok: false;
      code:
        | 'INVALID_REFERENCE_PRICE'
        | 'BELOW_MIN_QTY'
        | 'ABOVE_MAX_QTY'
        | 'BELOW_MIN_NOTIONAL';
      message: string;
    };

function parsePositiveDecimalInput(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    try {
      return dec(input).toFixed();
    } catch {
      return null;
    }
  }
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const parsed = dec(trimmed);
    if (!parsed.isFinite() || !parsed.greaterThan(0)) return null;
    return parsed.toFixed();
  } catch {
    return null;
  }
}

export function computeQuickTradeOrder({
  notionalUsdt,
  referencePrice,
  pair,
}: QuickTradeSizingInput): QuickTradeSizingResult {
  const notionalStr = parsePositiveDecimalInput(notionalUsdt);
  const refStr = parsePositiveDecimalInput(referencePrice);

  if (!notionalStr || !refStr) {
    return {
      ok: false,
      code: 'INVALID_REFERENCE_PRICE',
      message: `Waiting for valid ${pair.symbol} reference price.`,
    };
  }

  const rawQty = divDec(notionalStr, refStr);
  const quantity = quantizeDown(rawQty, pair.stepSize);

  if (!isPositiveDec(quantity) || cmpDec(quantity, pair.minOrderQty) < 0) {
    return {
      ok: false,
      code: 'BELOW_MIN_QTY',
      message: `Computed quantity (${quantity}) is below minimum ${pair.minOrderQty} ${pair.baseSymbol}.`,
    };
  }

  if (isPositiveDec(pair.maxOrderQty) && cmpDec(quantity, pair.maxOrderQty) > 0) {
    return {
      ok: false,
      code: 'ABOVE_MAX_QTY',
      message: `Computed quantity exceeds max ${pair.maxOrderQty} ${pair.baseSymbol}.`,
    };
  }

  const estimatedNotional = mulDec(quantity, refStr);
  if (cmpDec(estimatedNotional, pair.minNotional) < 0) {
    return {
      ok: false,
      code: 'BELOW_MIN_NOTIONAL',
      message: `Estimated notional ($${Number(estimatedNotional).toFixed(2)}) is below minimum $${pair.minNotional}.`,
    };
  }

  return {
    ok: true,
    quantity,
    estimatedNotional,
  };
}

interface OrderTicketProps {
  pair: TradingPairDto;
  isAuthenticated: boolean;
  wallets: WalletBalanceDto[];
  selectedPrice: string | null;
  referencePrice: string | null;
  orderBook?: OrderBookSnapshotDto;
}

export const OrderTicket = memo(function OrderTicket({
  pair,
  isAuthenticated,
  wallets,
  selectedPrice,
  referencePrice,
  orderBook,
}: OrderTicketProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [side, setSide] = useState<OrderSide>(OrderSide.BUY);
  const [type, setType] = useState<OrderType>(OrderType.LIMIT);
  const [price, setPrice] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const lastPairSymbolRef = useRef<string>(pair.symbol);

  const quotePrecision = resolveQuotePrecision(pair);

  useEffect(() => {
    if (lastPairSymbolRef.current !== pair.symbol) {
      lastPairSymbolRef.current = pair.symbol;
      setPrice(
        referencePrice && Number(referencePrice) > 0
          ? quantizeDown(referencePrice, pair.tickSize)
          : '',
      );
      setQuantity('');
      setFeedback(null);
    }
  }, [pair.symbol, pair.tickSize, referencePrice]);

  useEffect(() => {
    if (selectedPrice) {
      setType(OrderType.LIMIT);
      setPrice(quantizeDown(selectedPrice, pair.tickSize));
    }
  }, [selectedPrice, pair.tickSize]);

  useEffect(() => {
    if (!price && referencePrice && Number(referencePrice) > 0) {
      setPrice(quantizeDown(referencePrice, pair.tickSize));
    }
  }, [pair.symbol, pair.tickSize, price, referencePrice]);

  const baseWallet = wallets.find((w) => w.assetSymbol === pair.baseSymbol);
  const quoteWallet = wallets.find((w) => w.assetSymbol === pair.quoteSymbol);

  const availableDisplay =
    side === OrderSide.BUY
      ? `${quoteWallet?.availableBalance ?? '0'} ${pair.quoteSymbol}`
      : `${baseWallet?.availableBalance ?? '0'} ${pair.baseSymbol}`;

  const invalidateTradingState = () => {
    void queryClient.invalidateQueries({ queryKey: ['wallets'] });
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
    void queryClient.invalidateQueries({ queryKey: ['my-trades'] });
    void queryClient.invalidateQueries({ queryKey: ['orderbook', pair.symbol] });
    void queryClient.invalidateQueries({ queryKey: ['public-trades', pair.symbol] });
    void queryClient.invalidateQueries({ queryKey: ['tickers'] });
    void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
  };

  const mutation = useMutation({
    mutationFn: () =>
      exchangeApi.placeOrder({
        symbol: pair.symbol,
        side,
        type,
        timeInForce: type === OrderType.MARKET ? TimeInForce.IOC : TimeInForce.GTC,
        price: type === OrderType.LIMIT ? price.trim() : undefined,
        quantity: quantity.trim(),
        idempotencyKey: `web-${crypto.randomUUID()}`,
      }),
    onSuccess: (order) => {
      const msg = `Order ${order.status}: ${order.side} ${order.quantity} ${pair.baseSymbol} (filled: ${order.filledQuantity})`;
      setFeedback({ kind: 'ok', text: msg });
      setQuantity('');
      pushToast({
        variant: 'success',
        title: `Order ${order.status} · ${pair.symbol}`,
        description: `${order.side} ${order.quantity} ${pair.baseSymbol} · filled ${order.filledQuantity}`,
      });
      invalidateTradingState();
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Failed to place order';
      setFeedback({ kind: 'err', text: msg });
      pushToast({
        variant: 'error',
        title: `Order Rejected · ${pair.symbol}`,
        description: msg,
      });
    },
  });

  const handlePercentClick = (pct: number) => {
    const effectivePrice = type === OrderType.LIMIT ? price : referencePrice;
    if (side === OrderSide.BUY) {
      const availQuote = quoteWallet?.availableBalance ?? '0';
      if (!effectivePrice || Number(effectivePrice) <= 0 || Number(availQuote) <= 0) return;
      const quoteBudget = mulDec(availQuote, (pct / 100).toString());
      const rawQty = divDec(quoteBudget, effectivePrice, 12);
      setQuantity(quantizeDown(rawQty, pair.stepSize));
    } else {
      const availBase = baseWallet?.availableBalance ?? '0';
      if (Number(availBase) <= 0) return;
      const rawQty = mulDec(availBase, (pct / 100).toString());
      setQuantity(quantizeDown(rawQty, pair.stepSize));
    }
  };

  const effectiveRef = type === OrderType.LIMIT ? price : referencePrice;
  const marketExecutionEstimate = useMemo(() => {
    if (type !== OrderType.MARKET) return null;
    return estimateMarketOrderExecution({ side, quantity, book: orderBook });
  }, [orderBook, quantity, side, type]);

  const bbo = useMemo(() => {
    const bidStr = orderBook?.bids?.[0]?.price ?? null;
    const askStr = orderBook?.asks?.[0]?.price ?? null;
    const bid = bidStr ? Number(bidStr) : 0;
    const ask = askStr ? Number(askStr) : 0;
    const midStr =
      bid > 0 && ask > 0 ? quantizeDown(((bid + ask) / 2).toFixed(8), pair.tickSize) : null;
    return { bidStr, midStr, askStr };
  }, [orderBook, pair.tickSize]);

  const estimatedNotional =
    type === OrderType.MARKET && marketExecutionEstimate?.ok
      ? formatPriceWithPrecision(marketExecutionEstimate.estimatedNotional, quotePrecision)
      : quantity && effectiveRef && Number(quantity) > 0 && Number(effectiveRef) > 0
        ? formatPriceWithPrecision(mulDec(quantity, effectiveRef), quotePrecision)
        : formatPriceWithPrecision(0, quotePrecision);

  return (
    <GlassPanel
      elevated
      className="flex h-full min-h-[360px] flex-col overflow-hidden p-3.5"
    >
      {/* Header */}
      <div className="mb-2 flex shrink-0 items-center justify-between">
        <span className="text-xs font-bold text-[#1E2329] dark:text-[#EAECEF]">Spot Order</span>
        <span className="font-mono text-[10px] font-medium text-[#707A8A] dark:text-[#848E9C]">{pair.symbol}</span>
      </div>

      {/* Scrollable Inner Body */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {/* Binance / Bybit Split Buy / Sell Tabs */}
        <div className="glass-inset grid grid-cols-2 gap-1 rounded-xl p-1">
          {[OrderSide.BUY, OrderSide.SELL].map((s) => {
            const active = side === s;
            const isBuy = s === OrderSide.BUY;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setSide(s)}
                className={`relative rounded-lg py-1.5 text-xs font-bold transition-colors ${
                  active ? 'text-white' : 'text-[#707A8A] hover:text-[#1E2329] dark:text-[#848E9C] dark:hover:text-[#EAECEF]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="vx-order-side"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className={`absolute inset-0 rounded-lg shadow-sm ${
                      isBuy ? 'bg-[#0ECB81]' : 'bg-[#F6465D]'
                    }`}
                  />
                )}
                <span className="relative z-10">
                  {isBuy ? 'Buy' : 'Sell'} {pair.baseSymbol}
                </span>
              </button>
            );
          })}
        </div>

        {/* Order Type */}
        <div className="flex items-center border-b border-black/[0.08] pb-2 dark:border-white/[0.08]">
          <div className="flex gap-2">
            {[OrderType.LIMIT, OrderType.MARKET].map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`relative px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                    active ? 'text-[#B78900] dark:text-[#F0B90B]' : 'text-[#707A8A] hover:text-[#1E2329] dark:text-[#848E9C] dark:hover:text-[#EAECEF]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="vx-order-type"
                      transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                      className="absolute inset-x-1 -bottom-2 h-0.5 rounded-full bg-[#F0B90B]"
                    />
                  )}
                  <span className="relative z-10">{t}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#707A8A] dark:text-[#848E9C]">Avbl</span>
            <span className="font-mono font-semibold tabular-nums text-[#1E2329] dark:text-[#EAECEF]">
              {availableDisplay}
            </span>
          </div>

          {type === OrderType.LIMIT ? (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-mono text-[10px] font-medium text-[#707A8A] dark:text-[#848E9C]">
                  Price ({pair.quoteSymbol})
                </label>
                {(bbo.bidStr || bbo.midStr || bbo.askStr) && (
                  <div className="flex items-center gap-1 font-mono text-[9px] font-semibold">
                    {bbo.bidStr && (
                      <button
                        type="button"
                        onClick={() => setPrice(quantizeDown(bbo.bidStr!, pair.tickSize))}
                        className="rounded border border-[#0ECB81]/30 bg-[#0ECB81]/12 px-1.5 py-0.5 text-[#0ECB81] transition hover:bg-[#0ECB81]/20"
                      >
                        Bid
                      </button>
                    )}
                    {bbo.midStr && (
                      <button
                        type="button"
                        onClick={() => setPrice(bbo.midStr!)}
                        className="rounded border border-[#F0B90B]/35 bg-[#F0B90B]/15 px-1.5 py-0.5 text-[#B78900] transition hover:bg-[#F0B90B]/25 dark:text-[#F0B90B]"
                      >
                        Mid
                      </button>
                    )}
                    {bbo.askStr && (
                      <button
                        type="button"
                        onClick={() => setPrice(quantizeDown(bbo.askStr!, pair.tickSize))}
                        className="rounded border border-[#F6465D]/30 bg-[#F6465D]/12 px-1.5 py-0.5 text-[#F6465D] transition hover:bg-[#F6465D]/20"
                      >
                        Ask
                      </button>
                    )}
                  </div>
                )}
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={`Tick ${pair.tickSize}`}
                className="glass-input w-full rounded-lg px-3 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
          ) : (
            <div className="glass-inset space-y-1 rounded-lg px-3 py-1.5 font-mono text-[10px] leading-snug text-[#707A8A] dark:text-[#848E9C]">
              <div>
                Market price · IOC against best resting{' '}
                {side === OrderSide.BUY ? 'asks' : 'bids'}.
              </div>
              {marketExecutionEstimate?.ok && marketExecutionEstimate.avgFillPrice !== null && (
                <div className="flex items-center justify-between border-t border-black/[0.06] pt-1 dark:border-white/[0.06]">
                  <span>
                    Est. Avg: ${formatPriceWithPrecision(marketExecutionEstimate.avgFillPrice, quotePrecision)}
                  </span>
                  <span
                    className={`font-semibold ${
                      marketExecutionEstimate.priceImpactPct > 1
                        ? 'text-[#F0B90B]'
                        : 'text-[#0ECB81]'
                    }`}
                  >
                    Impact {marketExecutionEstimate.priceImpactPct.toFixed(2)}%
                  </span>
                </div>
              )}
              {marketExecutionEstimate?.isPartialDepth && (
                <div className="font-semibold text-[#F0B90B]">
                  Depth cover: {marketExecutionEstimate.fillableQty.toFixed(5)} {pair.baseSymbol}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block font-mono text-[10px] font-medium text-[#707A8A] dark:text-[#848E9C]">
              Amount ({pair.baseSymbol})
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder={`Min ${pair.minOrderQty}`}
              className="glass-input w-full rounded-lg px-3 py-1.5 font-mono text-xs tabular-nums"
            />
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {[25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => handlePercentClick(pct)}
                disabled={!isAuthenticated}
                className="rounded-md border border-black/[0.08] bg-black/[0.03] py-1 font-mono text-[10px] font-semibold text-[#707A8A] transition hover:border-[#F0B90B]/45 hover:text-[#1E2329] disabled:opacity-40 dark:border-white/[0.08] dark:bg-[#1E2329] dark:text-[#848E9C] dark:hover:text-[#F0B90B]"
              >
                {pct}%
              </button>
            ))}
          </div>

          <div className="glass-inset rounded-lg px-3 py-2 font-mono text-[10px]">
            <div className="flex justify-between">
              <span className="text-[#707A8A] dark:text-[#848E9C]">Total</span>
              <span className="font-semibold tabular-nums text-[#1E2329] dark:text-[#EAECEF]">
                {estimatedNotional} {pair.quoteSymbol}
              </span>
            </div>
          </div>

          {feedback && (
            <div
              className={`vx-blur-in rounded-lg border px-3 py-2 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]'
                  : 'border-[#F6465D]/35 bg-[#F6465D]/12 text-[#F6465D]'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>

      {/* Pinned Bottom Action Area */}
      <div className="mt-3 shrink-0 space-y-2 border-t border-black/[0.08] pt-3 dark:border-white/[0.08]">
        {isAuthenticated ? (
          <button
            type="button"
            disabled={mutation.isPending || !quantity}
            onClick={() => {
              setFeedback(null);
              mutation.mutate();
            }}
            className={`h-10 w-full rounded-lg text-xs shadow-sm disabled:opacity-50 ${
              side === OrderSide.BUY ? 'vx-btn-buy' : 'vx-btn-sell'
            }`}
          >
            {mutation.isPending
              ? 'Submitting Order...'
              : `${side === OrderSide.BUY ? 'Buy' : 'Sell'} ${pair.baseSymbol}`}
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/login"
              className="vx-btn-gold flex h-10 items-center justify-center rounded-lg px-2 text-xs shadow-sm"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="flex h-10 items-center justify-center rounded-lg border border-black/[0.10] bg-black/[0.04] text-xs font-semibold text-[#1E2329] transition hover:border-[#F0B90B]/50 dark:border-white/[0.12] dark:bg-[#2B3139] dark:text-[#EAECEF]"
            >
              Create Account
            </Link>
          </div>
        )}
      </div>
    </GlassPanel>
  );
});
