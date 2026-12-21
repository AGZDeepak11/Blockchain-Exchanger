import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  OrderSide,
  OrderType,
  TimeInForce,
  TradingPairDto,
  WalletBalanceDto,
  addDec,
  cmpDec,
  divDec,
  isPositiveDec,
  mulDec,
  quantizeDown,
  subDec,
} from '@visionx/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, exchangeApi, formatPriceWithPrecision, resolveQuotePrecision } from '../../lib/exchange-api';
import { useToast } from '../ToastProvider';
import { ExchangeConfirmModal, PendingOrderConfirmation } from './ExchangeConfirmModal';

const ORDER_TABS: Array<{ type: OrderType; label: string }> = [
  { type: OrderType.LIMIT, label: 'Limit' },
  { type: OrderType.MARKET, label: 'Market' },
  { type: OrderType.STOP_LIMIT, label: 'Stop-Limit' },
];

const PERCENT_PRESETS = [0.25, 0.5, 0.75, 1] as const;

function parsePositive(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  try {
    return isPositiveDec(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ex-${crypto.randomUUID()}`;
  }
  return `ex-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

interface DualBuySellPanelProps {
  pair: TradingPairDto;
  isAuthenticated: boolean;
  wallets: WalletBalanceDto[];
  selectedPrice: string | null;
  referencePrice: string | null;
}

export function DualBuySellPanel({
  pair,
  isAuthenticated,
  wallets,
  selectedPrice,
  referencePrice,
}: DualBuySellPanelProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [orderType, setOrderType] = useState<OrderType>(OrderType.LIMIT);

  // Separate Buy inputs
  const [buyPrice, setBuyPrice] = useState('');
  const [buyStopPrice, setBuyStopPrice] = useState('');
  const [buyQty, setBuyQty] = useState('');
  const [buyError, setBuyError] = useState<string | null>(null);

  // Separate Sell inputs
  const [sellPrice, setSellPrice] = useState('');
  const [sellStopPrice, setSellStopPrice] = useState('');
  const [sellQty, setSellQty] = useState('');
  const [sellError, setSellError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingOrderConfirmation | null>(null);
  const lastSymbolRef = useRef(pair.symbol);

  const quotePrecision = resolveQuotePrecision(pair);
  const feeRate = orderType === OrderType.MARKET ? pair.takerFeeRate : pair.makerFeeRate;
  const feeRateLabel = `${(Number(feeRate) * 100).toFixed(2)}%`;

  useEffect(() => {
    if (lastSymbolRef.current !== pair.symbol) {
      lastSymbolRef.current = pair.symbol;
      const seeded =
        referencePrice && Number(referencePrice) > 0
          ? quantizeDown(referencePrice, pair.tickSize)
          : '';
      setBuyPrice(seeded);
      setSellPrice(seeded);
      setBuyStopPrice(seeded);
      setSellStopPrice(seeded);
      setBuyQty('');
      setSellQty('');
      setBuyError(null);
      setSellError(null);
    }
  }, [pair.symbol, pair.tickSize, referencePrice]);

  useEffect(() => {
    if (selectedPrice) {
      const q = quantizeDown(selectedPrice, pair.tickSize);
      setOrderType((prev) => (prev === OrderType.MARKET ? OrderType.LIMIT : prev));
      setBuyPrice(q);
      setSellPrice(q);
    }
  }, [selectedPrice, pair.tickSize]);

  useEffect(() => {
    if (!buyPrice && referencePrice && Number(referencePrice) > 0) {
      const seeded = quantizeDown(referencePrice, pair.tickSize);
      setBuyPrice(seeded);
      if (!sellPrice) setSellPrice(seeded);
      if (!buyStopPrice) setBuyStopPrice(seeded);
      if (!sellStopPrice) setSellStopPrice(seeded);
    }
  }, [buyPrice, buyStopPrice, pair.tickSize, referencePrice, sellPrice, sellStopPrice]);

  const quoteWallet = wallets.find((w) => w.assetSymbol === pair.quoteSymbol);
  const baseWallet = wallets.find((w) => w.assetSymbol === pair.baseSymbol);
  const availableQuote = quoteWallet?.availableBalance ?? '0';
  const availableBase = baseWallet?.availableBalance ?? '0';

  const buyEstimate = useMemo(() => {
    const qty = parsePositive(buyQty);
    const px =
      orderType === OrderType.MARKET
        ? referencePrice && isPositiveDec(referencePrice)
          ? referencePrice
          : null
        : parsePositive(buyPrice);
    if (!qty || !px) return { notional: '0', fee: '0', total: '0' };
    const notional = mulDec(px, qty);
    const fee = mulDec(notional, feeRate);
    return { notional, fee, total: addDec(notional, fee) };
  }, [buyPrice, buyQty, feeRate, orderType, referencePrice]);

  const sellEstimate = useMemo(() => {
    const qty = parsePositive(sellQty);
    const px =
      orderType === OrderType.MARKET
        ? referencePrice && isPositiveDec(referencePrice)
          ? referencePrice
          : null
        : parsePositive(sellPrice);
    if (!qty || !px) return { notional: '0', fee: '0', total: '0' };
    const notional = mulDec(px, qty);
    const fee = mulDec(notional, feeRate);
    const total = cmpDec(notional, fee) >= 0 ? subDec(notional, fee) : '0';
    return { notional, fee, total };
  }, [feeRate, orderType, referencePrice, sellPrice, sellQty]);

  const orderMutation = useMutation({
    mutationFn: (confirm: PendingOrderConfirmation) =>
      exchangeApi.placeOrder({
        symbol: confirm.symbol,
        side: confirm.side,
        type: confirm.type,
        timeInForce: confirm.type === OrderType.MARKET ? TimeInForce.IOC : TimeInForce.GTC,
        price: confirm.type === OrderType.MARKET ? undefined : confirm.price,
        stopPrice: confirm.type === OrderType.STOP_LIMIT ? confirm.stopPrice : undefined,
        quantity: confirm.quantity,
        idempotencyKey: confirm.idempotencyKey,
      }),
    onSuccess: (created) => {
      setPendingConfirm(null);
      if (created.side === OrderSide.BUY) {
        setBuyQty('');
        setBuyError(null);
      } else {
        setSellQty('');
        setSellError(null);
      }
      pushToast({
        variant: 'success',
        title: `${created.side} ${created.type.replace('_', '-')} Accepted`,
        description: `${created.symbol} · ${created.quantity} ${pair.baseSymbol} · Status: ${created.status}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trades'] });
      void queryClient.invalidateQueries({ queryKey: ['orderbook', pair.symbol] });
      void queryClient.invalidateQueries({ queryKey: ['public-trades', pair.symbol] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      const message = err instanceof ApiError ? err.message : 'Unable to submit order';
      if (pendingConfirm?.side === OrderSide.BUY) setBuyError(message);
      if (pendingConfirm?.side === OrderSide.SELL) setSellError(message);
      pushToast({
        variant: 'error',
        title: 'Order Rejected',
        description: message,
      });
    },
  });

  const applyBuyPercent = (ratio: number) => {
    setBuyError(null);
    const px =
      orderType === OrderType.MARKET
        ? referencePrice && isPositiveDec(referencePrice)
          ? referencePrice
          : null
        : parsePositive(buyPrice);
    if (!px || !isPositiveDec(availableQuote)) {
      setBuyQty('');
      return;
    }
    const budget = mulDec(availableQuote, String(ratio));
    const maxQty = divDec(budget, px);
    setBuyQty(quantizeDown(maxQty, pair.stepSize));
  };

  const applySellPercent = (ratio: number) => {
    setSellError(null);
    if (!isPositiveDec(availableBase)) {
      setSellQty('');
      return;
    }
    setSellQty(quantizeDown(mulDec(availableBase, String(ratio)), pair.stepSize));
  };

  const prepareConfirmation = (side: OrderSide) => {
    const isBuy = side === OrderSide.BUY;
    const setErr = isBuy ? setBuyError : setSellError;
    setErr(null);

    if (!isAuthenticated) {
      setErr('Please sign in to place orders.');
      return;
    }

    const rawQty = isBuy ? buyQty : sellQty;
    const rawPrice = isBuy ? buyPrice : sellPrice;
    const rawStop = isBuy ? buyStopPrice : sellStopPrice;

    const qty = parsePositive(rawQty);
    if (!qty) {
      setErr(`Enter a valid positive ${pair.baseSymbol} quantity.`);
      return;
    }
    const quantizedQty = quantizeDown(qty, pair.stepSize);
    if (!isPositiveDec(quantizedQty) || cmpDec(quantizedQty, pair.minOrderQty) < 0) {
      setErr(`Minimum quantity is ${pair.minOrderQty} ${pair.baseSymbol}.`);
      return;
    }

    let finalPrice: string | undefined;
    let finalStop: string | undefined;

    if (orderType !== OrderType.MARKET) {
      const px = parsePositive(rawPrice);
      if (!px) {
        setErr('Enter a valid positive limit price.');
        return;
      }
      finalPrice = quantizeDown(px, pair.tickSize);
      const notional = mulDec(finalPrice, quantizedQty);
      if (cmpDec(notional, pair.minNotional) < 0) {
        setErr(`Order value must be at least ${pair.minNotional} ${pair.quoteSymbol}.`);
        return;
      }
    }

    if (orderType === OrderType.STOP_LIMIT) {
      const sp = parsePositive(rawStop);
      if (!sp) {
        setErr('Enter a valid positive stop trigger price.');
        return;
      }
      finalStop = quantizeDown(sp, pair.tickSize);
    }

    const estimate = isBuy ? buyEstimate : sellEstimate;

    if (isBuy) {
      if (cmpDec(availableQuote, estimate.notional) < 0) {
        setErr(`Insufficient ${pair.quoteSymbol} balance (${availableQuote} available).`);
        return;
      }
    } else if (cmpDec(availableBase, quantizedQty) < 0) {
      setErr(`Insufficient ${pair.baseSymbol} balance (${availableBase} available).`);
      return;
    }

    setPendingConfirm({
      symbol: pair.symbol,
      baseSymbol: pair.baseSymbol,
      quoteSymbol: pair.quoteSymbol,
      side,
      type: orderType,
      price: finalPrice,
      stopPrice: finalStop,
      quantity: quantizedQty,
      feeRateLabel,
      estimatedFee: formatPriceWithPrecision(estimate.fee, quotePrecision),
      totalLabel: isBuy ? 'Est. Total Cost' : 'Est. Total Received',
      totalValue: formatPriceWithPrecision(estimate.total, quotePrecision),
      idempotencyKey: generateIdempotencyKey(),
    });
  };

  return (
    <div className="rounded-lg border border-[#1F2937] bg-[#101522] p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3">
        <div className="flex items-center gap-1 rounded-md border border-[#1F2937] bg-[#050814] p-0.5">
          {ORDER_TABS.map(({ type, label }) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setOrderType(type);
                setBuyError(null);
                setSellError(null);
              }}
              className={`rounded px-3 py-1 font-mono text-[11px] font-semibold transition-colors ${
                orderType === type
                  ? 'bg-[#1F2937] text-[#F9FAFB]'
                  : 'text-[#6B7280] hover:text-[#F9FAFB]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="font-mono text-[10px] text-[#6B7280]">
          Fee ({orderType === OrderType.MARKET ? 'Taker' : 'Maker'}): {feeRateLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* BUY PANEL */}
        <div className="space-y-3 rounded-lg border border-[#1F2937] bg-[#050814] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-[#10B981]">
              Buy {pair.baseSymbol}
            </span>
            <span className="font-mono text-[10px] text-[#6B7280]">
              Avail: {availableQuote} {pair.quoteSymbol}
            </span>
          </div>

          {orderType === OrderType.STOP_LIMIT && (
            <Field
              label={`Stop Price (${pair.quoteSymbol})`}
              value={buyStopPrice}
              onChange={setBuyStopPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          )}

          {orderType !== OrderType.MARKET ? (
            <Field
              label={`Limit Price (${pair.quoteSymbol})`}
              value={buyPrice}
              onChange={setBuyPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          ) : (
            <div className="rounded-md border border-[#1F2937] bg-[#101522] px-3 py-2 font-mono text-[11px] text-[#9CA3AF]">
              Market Price · Est. {referencePrice ? formatPriceWithPrecision(referencePrice, quotePrecision) : 'N/A'} {pair.quoteSymbol}
            </div>
          )}

          <Field
            label={`Quantity (${pair.baseSymbol})`}
            value={buyQty}
            onChange={setBuyQty}
            placeholder={`Min ${pair.minOrderQty}`}
          />

          <div className="grid grid-cols-4 gap-1.5">
            {PERCENT_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => applyBuyPercent(r)}
                className="rounded border border-[#1F2937] bg-[#101522] py-1 font-mono text-[10px] text-[#9CA3AF] transition-colors hover:border-[#6B7280] hover:text-[#F9FAFB]"
              >
                {r * 100}%
              </button>
            ))}
          </div>

          <div className="space-y-1 border-t border-[#1F2937] pt-2.5 font-mono text-[11px]">
            <SummaryRow
              label="Est. Fee"
              value={`${formatPriceWithPrecision(buyEstimate.fee, quotePrecision)} ${pair.quoteSymbol}`}
            />
            <SummaryRow
              label="Total Cost"
              value={`${formatPriceWithPrecision(buyEstimate.total, quotePrecision)} ${pair.quoteSymbol}`}
              strong
            />
          </div>

          {buyError && (
            <p className="rounded border border-[#F6465D]/40 bg-[#F6465D]/10 px-2.5 py-1.5 font-mono text-[10px] text-[#F6465D]">
              {buyError}
            </p>
          )}

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => prepareConfirmation(OrderSide.BUY)}
              className="w-full rounded-md bg-[#10B981] py-2.5 font-mono text-xs font-bold text-[#050814] transition-colors hover:bg-[#059669]"
            >
              Confirm Buy {pair.baseSymbol}
            </button>
          ) : (
            <Link
              to="/login"
              className="block w-full rounded-md border border-[#1F2937] bg-[#101522] py-2.5 text-center font-mono text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#6B7280]"
            >
              Sign in to Buy
            </Link>
          )}
        </div>

        {/* SELL PANEL */}
        <div className="space-y-3 rounded-lg border border-[#1F2937] bg-[#050814] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-[#F6465D]">
              Sell {pair.baseSymbol}
            </span>
            <span className="font-mono text-[10px] text-[#6B7280]">
              Avail: {availableBase} {pair.baseSymbol}
            </span>
          </div>

          {orderType === OrderType.STOP_LIMIT && (
            <Field
              label={`Stop Price (${pair.quoteSymbol})`}
              value={sellStopPrice}
              onChange={setSellStopPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          )}

          {orderType !== OrderType.MARKET ? (
            <Field
              label={`Limit Price (${pair.quoteSymbol})`}
              value={sellPrice}
              onChange={setSellPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          ) : (
            <div className="rounded-md border border-[#1F2937] bg-[#101522] px-3 py-2 font-mono text-[11px] text-[#9CA3AF]">
              Market Price · Est. {referencePrice ? formatPriceWithPrecision(referencePrice, quotePrecision) : 'N/A'} {pair.quoteSymbol}
            </div>
          )}

          <Field
            label={`Quantity (${pair.baseSymbol})`}
            value={sellQty}
            onChange={setSellQty}
            placeholder={`Min ${pair.minOrderQty}`}
          />

          <div className="grid grid-cols-4 gap-1.5">
            {PERCENT_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => applySellPercent(r)}
                className="rounded border border-[#1F2937] bg-[#101522] py-1 font-mono text-[10px] text-[#9CA3AF] transition-colors hover:border-[#6B7280] hover:text-[#F9FAFB]"
              >
                {r * 100}%
              </button>
            ))}
          </div>

          <div className="space-y-1 border-t border-[#1F2937] pt-2.5 font-mono text-[11px]">
            <SummaryRow
              label="Est. Fee"
              value={`${formatPriceWithPrecision(sellEstimate.fee, quotePrecision)} ${pair.quoteSymbol}`}
            />
            <SummaryRow
              label="Total Received"
              value={`${formatPriceWithPrecision(sellEstimate.total, quotePrecision)} ${pair.quoteSymbol}`}
              strong
            />
          </div>

          {sellError && (
            <p className="rounded border border-[#F6465D]/40 bg-[#F6465D]/10 px-2.5 py-1.5 font-mono text-[10px] text-[#F6465D]">
              {sellError}
            </p>
          )}

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => prepareConfirmation(OrderSide.SELL)}
              className="w-full rounded-md bg-[#F6465D] py-2.5 font-mono text-xs font-bold text-white transition-colors hover:bg-[#E11D48]"
            >
              Confirm Sell {pair.baseSymbol}
            </button>
          ) : (
            <Link
              to="/login"
              className="block w-full rounded-md border border-[#1F2937] bg-[#101522] py-2.5 text-center font-mono text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#6B7280]"
            >
              Sign in to Sell
            </Link>
          )}
        </div>
      </div>

      <ExchangeConfirmModal
        order={pendingConfirm}
        submitting={orderMutation.isPending}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm && !orderMutation.isPending) {
            orderMutation.mutate(pendingConfirm);
          }
        }}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="font-mono text-[10px] text-[#6B7280]">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-[#1F2937] bg-[#101522] px-3 py-2 font-mono text-xs text-[#F9FAFB] placeholder:text-[#6B7280]/70 focus:border-[#6B7280] focus:outline-none"
      />
    </label>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#6B7280]">{label}</span>
      <span className={strong ? 'font-bold text-[#F9FAFB]' : 'text-[#9CA3AF]'}>{value}</span>
    </div>
  );
}
