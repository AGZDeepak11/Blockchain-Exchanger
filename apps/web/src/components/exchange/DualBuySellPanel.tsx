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
import { ArrowDownToLine, Info } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError,
  exchangeApi,
  formatPriceWithPrecision,
  resolveQuotePrecision,
} from '../../lib/exchange-api';
import { useToast } from '../ToastProvider';
import { ExchangeConfirmModal, PendingOrderConfirmation } from './ExchangeConfirmModal';

const ORDER_TABS: Array<{ type: OrderType; label: string; hint: string }> = [
  { type: OrderType.LIMIT, label: 'Limit', hint: 'Executes at your price or better' },
  { type: OrderType.MARKET, label: 'Market', hint: 'Executes immediately at best available price' },
  { type: OrderType.STOP_LIMIT, label: 'Stop-Limit', hint: 'Places limit order once stop price triggers' },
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

function formatBal(raw: string, decimals: number): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) return decimals <= 2 ? '0.00' : '0';
  return n.toLocaleString(undefined, {
    minimumFractionDigits: decimals <= 2 ? 2 : 0,
    maximumFractionDigits: decimals,
  });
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
  const [buyTotalInput, setBuyTotalInput] = useState('');
  const [buyError, setBuyError] = useState<string | null>(null);

  // Separate Sell inputs
  const [sellPrice, setSellPrice] = useState('');
  const [sellStopPrice, setSellStopPrice] = useState('');
  const [sellQty, setSellQty] = useState('');
  const [sellTotalInput, setSellTotalInput] = useState('');
  const [sellError, setSellError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingOrderConfirmation | null>(null);
  const lastSymbolRef = useRef(pair.symbol);

  const quotePrecision = resolveQuotePrecision(pair);
  const basePrecision = pair.basePrecision ?? 4;
  const feeRate = orderType === OrderType.MARKET ? pair.takerFeeRate : pair.makerFeeRate;
  const feeRateLabel = `${(Number(feeRate) * 100).toFixed(2)}%`;
  const activeTabMeta = ORDER_TABS.find((t) => t.type === orderType) ?? ORDER_TABS[0];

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
      setBuyTotalInput('');
      setSellQty('');
      setSellTotalInput('');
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
  const lockedQuote = quoteWallet?.lockedBalance ?? '0';
  const lockedBase = baseWallet?.lockedBalance ?? '0';
  const hasQuoteBalance = Number(availableQuote) > 0;
  const hasBaseBalance = Number(availableBase) > 0;

  const getEffectivePrice = (limitPx: string): string | null =>
    orderType === OrderType.MARKET
      ? referencePrice && isPositiveDec(referencePrice)
        ? referencePrice
        : null
      : parsePositive(limitPx);

  const buyEstimate = useMemo(() => {
    const qty = parsePositive(buyQty);
    const px = getEffectivePrice(buyPrice);
    if (!qty || !px) return { notional: '0', fee: '0', total: '0' };
    const notional = mulDec(px, qty);
    const fee = mulDec(notional, feeRate);
    return { notional, fee, total: addDec(notional, fee) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyPrice, buyQty, feeRate, orderType, referencePrice]);

  const sellEstimate = useMemo(() => {
    const qty = parsePositive(sellQty);
    const px = getEffectivePrice(sellPrice);
    if (!qty || !px) return { notional: '0', fee: '0', total: '0' };
    const notional = mulDec(px, qty);
    const fee = mulDec(notional, feeRate);
    const total = cmpDec(notional, fee) >= 0 ? subDec(notional, fee) : '0';
    return { notional, fee, total };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        setBuyTotalInput('');
        setBuyError(null);
      } else {
        setSellQty('');
        setSellTotalInput('');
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
    onError: (err, vars) => {
      setPendingConfirm(null);
      const message = err instanceof ApiError ? err.message : 'Unable to submit order';
      if (vars.side === OrderSide.BUY) setBuyError(message);
      if (vars.side === OrderSide.SELL) setSellError(message);
      pushToast({
        variant: 'error',
        title: 'Order Rejected',
        description: message,
      });
    },
  });

  const handleBuyQtyChange = (val: string) => {
    setBuyQty(val);
    setBuyError(null);
    const qty = parsePositive(val);
    const px = getEffectivePrice(buyPrice);
    if (qty && px) {
      setBuyTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
    } else {
      setBuyTotalInput('');
    }
  };

  const handleBuyTotalChange = (val: string) => {
    setBuyTotalInput(val);
    setBuyError(null);
    const total = parsePositive(val);
    const px = getEffectivePrice(buyPrice);
    if (total && px) {
      setBuyQty(quantizeDown(divDec(total, px), pair.stepSize));
    } else {
      setBuyQty('');
    }
  };

  const handleSellQtyChange = (val: string) => {
    setSellQty(val);
    setSellError(null);
    const qty = parsePositive(val);
    const px = getEffectivePrice(sellPrice);
    if (qty && px) {
      setSellTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
    } else {
      setSellTotalInput('');
    }
  };

  const handleSellTotalChange = (val: string) => {
    setSellTotalInput(val);
    setSellError(null);
    const total = parsePositive(val);
    const px = getEffectivePrice(sellPrice);
    if (total && px) {
      setSellQty(quantizeDown(divDec(total, px), pair.stepSize));
    } else {
      setSellQty('');
    }
  };

  const applyBuyPercent = (ratio: number) => {
    setBuyError(null);
    const px = getEffectivePrice(buyPrice);
    if (!px || !isPositiveDec(availableQuote)) {
      setBuyQty('');
      setBuyTotalInput('');
      return;
    }
    // Account for trading fee so 100% never fails backend balance reservation
    const grossBudget = mulDec(availableQuote, String(ratio));
    const netBudget = divDec(grossBudget, addDec('1', feeRate));
    const qty = quantizeDown(divDec(netBudget, px), pair.stepSize);
    setBuyQty(qty);
    if (isPositiveDec(qty)) {
      setBuyTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
    } else {
      setBuyTotalInput('');
    }
  };

  const applySellPercent = (ratio: number) => {
    setSellError(null);
    if (!isPositiveDec(availableBase)) {
      setSellQty('');
      setSellTotalInput('');
      return;
    }
    const qty = quantizeDown(mulDec(availableBase, String(ratio)), pair.stepSize);
    setSellQty(qty);
    const px = getEffectivePrice(sellPrice);
    if (px && isPositiveDec(qty)) {
      setSellTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
    } else {
      setSellTotalInput('');
    }
  };

  const fillLastPrice = (side: OrderSide) => {
    if (!referencePrice || Number(referencePrice) <= 0) return;
    const seeded = quantizeDown(referencePrice, pair.tickSize);
    if (side === OrderSide.BUY) {
      setBuyPrice(seeded);
      const qty = parsePositive(buyQty);
      if (qty) setBuyTotalInput(quantizeDown(mulDec(seeded, qty), pair.tickSize));
    } else {
      setSellPrice(seeded);
      const qty = parsePositive(sellQty);
      if (qty) setSellTotalInput(quantizeDown(mulDec(seeded, qty), pair.tickSize));
    }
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
      if (cmpDec(availableQuote, estimate.total) < 0) {
        setErr(
          `Insufficient ${pair.quoteSymbol}. Need ${formatPriceWithPrecision(estimate.total, quotePrecision)} incl. fee (${formatBal(availableQuote, 2)} available).`,
        );
        return;
      }
    } else if (cmpDec(availableBase, quantizedQty) < 0) {
      setErr(
        `Insufficient ${pair.baseSymbol} (${formatBal(availableBase, basePrecision)} available).`,
      );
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
    <section
      aria-label={`Dual Spot Execution ${pair.symbol}`}
      className="rounded-xl border border-[#2B3139] bg-[#161A1E] p-4 sm:p-5"
    >
      {/* Section Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2B3139] pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-sm font-bold text-[#EAECEF]">
              Dual Spot Exchange · {pair.symbol}
            </h2>
            <span className="rounded bg-[#2B3139] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F0B90B]">
              {orderType === OrderType.MARKET ? 'TAKER' : 'MAKER'} {feeRateLabel}
            </span>
          </div>
          <p className="flex items-center gap-1.5 text-[11px] text-[#848E9C]">
            <Info className="h-3.5 w-3.5 shrink-0 text-[#5E6673]" />
            <span>{activeTabMeta.hint}</span>
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-1">
          {ORDER_TABS.map(({ type, label }) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setOrderType(type);
                setBuyError(null);
                setSellError(null);
              }}
              className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                orderType === type
                  ? 'bg-[#2B3139] text-[#F0B90B]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Dual Buy / Sell Columns */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* BUY COLUMN */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#0ECB81]" />
              <span className="font-mono text-sm font-bold text-[#0ECB81]">
                Buy {pair.baseSymbol}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="text-[#848E9C]">
                Avail:{' '}
                <strong className="text-[#EAECEF]">
                  {formatBal(availableQuote, 2)} {pair.quoteSymbol}
                </strong>
              </span>
              {isAuthenticated && !hasQuoteBalance && (
                <Link
                  to="/wallet?tab=deposit"
                  className="inline-flex items-center gap-0.5 rounded bg-[#F0B90B]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#F0B90B] hover:bg-[#F0B90B]/25"
                >
                  <ArrowDownToLine className="h-2.5 w-2.5" />
                  Fund
                </Link>
              )}
            </div>
          </div>

          {Number(lockedQuote) > 0 && (
            <div className="font-mono text-[10px] text-[#5E6673]">
              In open orders: {formatBal(lockedQuote, 2)} {pair.quoteSymbol}
            </div>
          )}

          {orderType === OrderType.STOP_LIMIT && (
            <Field
              label="Stop Trigger"
              unit={pair.quoteSymbol}
              value={buyStopPrice}
              onChange={setBuyStopPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          )}

          {orderType !== OrderType.MARKET ? (
            <Field
              label="Limit Price"
              unit={pair.quoteSymbol}
              value={buyPrice}
              onChange={(val) => {
                setBuyPrice(val);
                const px = parsePositive(val);
                const qty = parsePositive(buyQty);
                if (px && qty) setBuyTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
              }}
              placeholder={referencePrice ?? '0.00'}
              action={
                referencePrice && Number(referencePrice) > 0
                  ? { label: 'Last', onClick: () => fillLastPrice(OrderSide.BUY) }
                  : undefined
              }
            />
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-2.5 font-mono text-xs">
              <span className="text-[#848E9C]">Price</span>
              <span className="font-semibold text-[#EAECEF]">
                Best Market ≈{' '}
                {referencePrice ? formatPriceWithPrecision(referencePrice, quotePrecision) : 'N/A'}{' '}
                {pair.quoteSymbol}
              </span>
            </div>
          )}

          <Field
            label="Quantity"
            unit={pair.baseSymbol}
            value={buyQty}
            onChange={handleBuyQtyChange}
            placeholder={`Min ${pair.minOrderQty}`}
          />

          <Field
            label="Order Value"
            unit={pair.quoteSymbol}
            value={buyTotalInput}
            onChange={handleBuyTotalChange}
            placeholder={`Min ${pair.minNotional}`}
          />

          <div className="grid grid-cols-4 gap-1.5">
            {PERCENT_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => applyBuyPercent(r)}
                className="rounded-md border border-[#2B3139] bg-[#161A1E] py-1.5 font-mono text-[10px] font-semibold text-[#848E9C] transition-colors hover:border-[#0ECB81] hover:text-[#EAECEF]"
              >
                {r * 100}%
              </button>
            ))}
          </div>

          <div className="space-y-1.5 rounded-lg border border-[#2B3139]/70 bg-[#161A1E]/60 p-3 font-mono text-[11px]">
            <SummaryRow
              label={`Est. Fee (${feeRateLabel})`}
              value={`${formatPriceWithPrecision(buyEstimate.fee, quotePrecision)} ${pair.quoteSymbol}`}
            />
            <SummaryRow
              label="Total Cost (incl. fee)"
              value={`${formatPriceWithPrecision(buyEstimate.total, quotePrecision)} ${pair.quoteSymbol}`}
              strong
            />
          </div>

          {buyError && (
            <p className="rounded-lg border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2 font-mono text-[11px] text-[#F6465D]">
              {buyError}
            </p>
          )}

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => prepareConfirmation(OrderSide.BUY)}
              className="mt-auto h-10 w-full rounded-lg bg-[#0ECB81] font-mono text-xs font-bold text-[#0B0E11] transition-colors hover:bg-[#0ECB81]/90"
            >
              Buy {pair.baseSymbol}
            </button>
          ) : (
            <Link
              to="/login"
              className="mt-auto flex h-10 w-full items-center justify-center rounded-lg border border-[#2B3139] bg-[#161A1E] font-mono text-xs font-semibold text-[#EAECEF] transition-colors hover:border-[#F0B90B]"
            >
              Log In to Buy {pair.baseSymbol}
            </Link>
          )}
        </div>

        {/* SELL COLUMN */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#F6465D]" />
              <span className="font-mono text-sm font-bold text-[#F6465D]">
                Sell {pair.baseSymbol}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="text-[#848E9C]">
                Avail:{' '}
                <strong className="text-[#EAECEF]">
                  {formatBal(availableBase, basePrecision)} {pair.baseSymbol}
                </strong>
              </span>
              {isAuthenticated && !hasBaseBalance && (
                <Link
                  to="/wallet?tab=deposit"
                  className="inline-flex items-center gap-0.5 rounded bg-[#F0B90B]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#F0B90B] hover:bg-[#F0B90B]/25"
                >
                  <ArrowDownToLine className="h-2.5 w-2.5" />
                  Fund
                </Link>
              )}
            </div>
          </div>

          {Number(lockedBase) > 0 && (
            <div className="font-mono text-[10px] text-[#5E6673]">
              In open orders: {formatBal(lockedBase, basePrecision)} {pair.baseSymbol}
            </div>
          )}

          {orderType === OrderType.STOP_LIMIT && (
            <Field
              label="Stop Trigger"
              unit={pair.quoteSymbol}
              value={sellStopPrice}
              onChange={setSellStopPrice}
              placeholder={referencePrice ?? '0.00'}
            />
          )}

          {orderType !== OrderType.MARKET ? (
            <Field
              label="Limit Price"
              unit={pair.quoteSymbol}
              value={sellPrice}
              onChange={(val) => {
                setSellPrice(val);
                const px = parsePositive(val);
                const qty = parsePositive(sellQty);
                if (px && qty) setSellTotalInput(quantizeDown(mulDec(px, qty), pair.tickSize));
              }}
              placeholder={referencePrice ?? '0.00'}
              action={
                referencePrice && Number(referencePrice) > 0
                  ? { label: 'Last', onClick: () => fillLastPrice(OrderSide.SELL) }
                  : undefined
              }
            />
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-2.5 font-mono text-xs">
              <span className="text-[#848E9C]">Price</span>
              <span className="font-semibold text-[#EAECEF]">
                Best Market ≈{' '}
                {referencePrice ? formatPriceWithPrecision(referencePrice, quotePrecision) : 'N/A'}{' '}
                {pair.quoteSymbol}
              </span>
            </div>
          )}

          <Field
            label="Quantity"
            unit={pair.baseSymbol}
            value={sellQty}
            onChange={handleSellQtyChange}
            placeholder={`Min ${pair.minOrderQty}`}
          />

          <Field
            label="Order Value"
            unit={pair.quoteSymbol}
            value={sellTotalInput}
            onChange={handleSellTotalChange}
            placeholder={`Min ${pair.minNotional}`}
          />

          <div className="grid grid-cols-4 gap-1.5">
            {PERCENT_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => applySellPercent(r)}
                className="rounded-md border border-[#2B3139] bg-[#161A1E] py-1.5 font-mono text-[10px] font-semibold text-[#848E9C] transition-colors hover:border-[#F6465D] hover:text-[#EAECEF]"
              >
                {r * 100}%
              </button>
            ))}
          </div>

          <div className="space-y-1.5 rounded-lg border border-[#2B3139]/70 bg-[#161A1E]/60 p-3 font-mono text-[11px]">
            <SummaryRow
              label={`Est. Fee (${feeRateLabel})`}
              value={`${formatPriceWithPrecision(sellEstimate.fee, quotePrecision)} ${pair.quoteSymbol}`}
            />
            <SummaryRow
              label="Net Received (after fee)"
              value={`${formatPriceWithPrecision(sellEstimate.total, quotePrecision)} ${pair.quoteSymbol}`}
              strong
            />
          </div>

          {sellError && (
            <p className="rounded-lg border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2 font-mono text-[11px] text-[#F6465D]">
              {sellError}
            </p>
          )}

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => prepareConfirmation(OrderSide.SELL)}
              className="mt-auto h-10 w-full rounded-lg bg-[#F6465D] font-mono text-xs font-bold text-white transition-colors hover:bg-[#F6465D]/90"
            >
              Sell {pair.baseSymbol}
            </button>
          ) : (
            <Link
              to="/login"
              className="mt-auto flex h-10 w-full items-center justify-center rounded-lg border border-[#2B3139] bg-[#161A1E] font-mono text-xs font-semibold text-[#EAECEF] transition-colors hover:border-[#F0B90B]"
            >
              Log In to Sell {pair.baseSymbol}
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
    </section>
  );
}

function Field({
  label,
  unit,
  value,
  onChange,
  placeholder,
  action,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-[#2B3139] bg-[#161A1E] px-3 py-2 focus-within:border-[#F0B90B]">
      <span className="shrink-0 font-mono text-[11px] text-[#848E9C]">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-right font-mono text-xs font-semibold text-[#EAECEF] placeholder:text-[#5E6673]/80 focus:outline-none"
      />
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="shrink-0 rounded bg-[#2B3139] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#F0B90B] hover:bg-[#3A424D]"
        >
          {action.label}
        </button>
      )}
      <span className="shrink-0 font-mono text-[11px] font-semibold text-[#5E6673]">{unit}</span>
    </div>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#848E9C]">{label}</span>
      <span className={strong ? 'font-bold text-[#EAECEF]' : 'text-[#848E9C]'}>{value}</span>
    </div>
  );
}
