import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { orderService } from '../services/orderService.js';
import { tradingService } from '../services/tradingService.js';
import { formatUsd } from '../utils/formatCurrency.js';

export function TradeForm({
  pair,
  marketPrice,
  selectedOrderBookPrice,
  wallets,
  onOrderSuccess,
}) {
  const { user, isAuthenticated } = useAuth();
  const { pushToast } = useSocket();
  const [side, setSide] = useState('BUY');
  const [orderType, setOrderType] = useState('LIMIT');
  const [limitPrice, setLimitPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [baseAsset, quoteAsset] = pair.split('/');

  useEffect(() => {
    setLimitPrice('');
    setQuantity('');
    setFeedback(null);
  }, [pair]);

  useEffect(() => {
    if (selectedOrderBookPrice) {
      setOrderType('LIMIT');
      setLimitPrice(String(selectedOrderBookPrice));
    }
  }, [selectedOrderBookPrice]);

  useEffect(() => {
    if (orderType === 'LIMIT' && limitPrice === '' && marketPrice) {
      setLimitPrice(String(marketPrice));
    }
  }, [pair, orderType, marketPrice]);

  const quoteWallet = wallets.find((w) => w.assetSymbol === quoteAsset);
  const baseWallet = wallets.find((w) => w.assetSymbol === baseAsset);
  const availQuote = Number(quoteWallet?.availableBalance || 0);
  const availBase = Number(baseWallet?.availableBalance || 0);

  const effectivePrice = orderType === 'LIMIT' ? Number(limitPrice || 0) : Number(marketPrice || 0);
  const qtyNum = Number(quantity || 0);
  const orderValue = qtyNum > 0 && effectivePrice > 0 ? qtyNum * effectivePrice : 0;
  const estFee = orderValue * 0.001;

  const applyPercent = (pct) => {
    if (side === 'BUY') {
      if (effectivePrice <= 0) return;
      const maxUsdt = availQuote * (pct / 100) * 0.998;
      const computed = maxUsdt / effectivePrice;
      setQuantity(computed > 0 ? computed.toFixed(5) : '');
    } else {
      const computed = availBase * (pct / 100);
      setQuantity(computed > 0 ? computed.toFixed(5) : '');
    }
  };

  const submitTrade = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload = {
        tradingPair: pair,
        orderType,
        quantity: quantity.trim(),
        ...(orderType === 'LIMIT' ? { limitPrice: limitPrice.trim() } : {}),
      };

      const res =
        orderType === 'MARKET'
          ? side === 'BUY'
            ? await tradingService.buy(payload)
            : await tradingService.sell(payload)
          : await orderService.createOrder({ ...payload, side });

      setFeedback({
        ok: true,
        text: `Order ${res.order.status} · Filled ${res.order.filledQuantity} ${baseAsset}`,
      });
      setQuantity('');
      pushToast({
        title: `${side} ${pair}`,
        message: `Order ${res.order.status} (${res.order.filledQuantity} ${baseAsset} filled).`,
      });
      onOrderSuccess?.();
    } catch (err) {
      setFeedback({ ok: false, text: err.message });
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!qtyNum || qtyNum <= 0) {
      setFeedback({ ok: false, text: 'Enter a valid positive order quantity' });
      return;
    }
    if (orderType === 'LIMIT' && (!effectivePrice || effectivePrice <= 0)) {
      setFeedback({ ok: false, text: 'Enter a valid limit price' });
      return;
    }
    if (user?.tradeConfirmationsEnabled) {
      setConfirmOpen(true);
    } else {
      void submitTrade();
    }
  };

  return (
    <div className="cx-panel flex h-full flex-col p-4">
      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-md border border-[#262D3A] bg-[#0B0E11] p-1">
        <button
          type="button"
          onClick={() => setSide('BUY')}
          className={`h-8 rounded text-xs font-bold transition ${
            side === 'BUY' ? 'cx-btn-buy' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          Buy {baseAsset}
        </button>
        <button
          type="button"
          onClick={() => setSide('SELL')}
          className={`h-8 rounded text-xs font-bold transition ${
            side === 'SELL' ? 'cx-btn-sell' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          Sell {baseAsset}
        </button>
      </div>

      <div className="mb-3 flex items-center gap-2 border-b border-[#262D3A] pb-2">
        {['LIMIT', 'MARKET'].map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setOrderType(t)}
            className={`rounded px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
              orderType === t
                ? 'border border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#3B82F6]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t}
          </button>
        ))}
        <span className="ml-auto font-mono text-[10px] text-[#94A3B8]">
          Avail:{' '}
          <strong className="text-[#F1F5F9]">
            {side === 'BUY'
              ? `${availQuote.toFixed(2)} ${quoteAsset}`
              : `${availBase.toFixed(5)} ${baseAsset}`}
          </strong>
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between space-y-3">
        <div className="space-y-3">
          {orderType === 'LIMIT' ? (
            <div>
              <label className="mb-1 block font-mono text-[11px] text-[#94A3B8]">
                Limit Price ({quoteAsset})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={limitPrice}
                onChange={(e) => setLimitPrice(e.target.value)}
                placeholder="0.00"
                className="cx-input w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          ) : (
            <div className="cx-inset rounded-md px-3 py-2.5 font-mono text-xs text-[#94A3B8]">
              Market Price: <span className="text-[#F1F5F9]">{formatUsd(marketPrice)}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block font-mono text-[11px] text-[#94A3B8]">
              Quantity ({baseAsset})
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="0.00000"
              className="cx-input w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
          </div>

          {isAuthenticated && (
            <div className="grid grid-cols-4 gap-1.5">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPercent(pct)}
                  className="rounded border border-[#262D3A] bg-[#0B0E11] py-1 font-mono text-[10px] font-semibold text-[#94A3B8] hover:border-[#3B82F6] hover:text-[#F1F5F9]"
                >
                  {pct}%
                </button>
              ))}
            </div>
          )}

          <div className="cx-inset space-y-1.5 rounded-md p-3 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Total Value</span>
              <span className="font-semibold text-[#F1F5F9]">
                {orderValue.toFixed(2)} {quoteAsset}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Est. Fee (0.10%)</span>
              <span className="text-[#F1F5F9]">
                {estFee.toFixed(4)} {quoteAsset}
              </span>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                feedback.ok
                  ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                  : 'border-[#EA3943]/40 bg-[#EA3943]/10 text-[#EA3943]'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        {isAuthenticated ? (
          <button
            type="submit"
            disabled={submitting}
            className={`h-10 w-full rounded-md text-xs disabled:opacity-50 ${
              side === 'BUY' ? 'cx-btn-buy' : 'cx-btn-sell'
            }`}
          >
            {submitting ? 'Submitting...' : `${side} ${baseAsset} (${orderType})`}
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/login"
              className="cx-btn-blue flex h-10 items-center justify-center rounded-md text-xs"
            >
              Log In
            </Link>
            <Link
              to="/register"
              className="flex h-10 items-center justify-center rounded-md border border-[#262D3A] bg-[#0B0E11] text-xs font-semibold text-[#F1F5F9] hover:border-[#3B82F6]"
            >
              Register
            </Link>
          </div>
        )}
      </form>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="cx-panel-elevated w-full max-w-sm space-y-4 p-5">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F1F5F9]">
              <ShieldCheck className="h-4 w-4 text-[#3B82F6]" />
              Confirm {side} Order
            </div>
            <div className="cx-inset space-y-1.5 rounded-md p-3 font-mono text-xs">
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Pair</span>
                <span className="text-[#F1F5F9]">{pair}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Type</span>
                <span className="text-[#F1F5F9]">
                  {orderType} {side}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Quantity</span>
                <span className="text-[#F1F5F9]">
                  {quantity} {baseAsset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Price</span>
                <span className="text-[#F1F5F9]">
                  {orderType === 'LIMIT' ? `${limitPrice} ${quoteAsset}` : 'Market Best Book'}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#262D3A] pt-1.5">
                <span className="text-[#94A3B8]">
                  {side === 'BUY' ? 'Est. Total Cost (incl. fee)' : 'Est. Net Proceeds (after fee)'}
                </span>
                <span className="font-bold text-[#3B82F6]">
                  {(side === 'BUY' ? orderValue + estFee : Math.max(0, orderValue - estFee)).toFixed(2)} {quoteAsset}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="h-9 flex-1 rounded-md border border-[#262D3A] bg-[#0B0E11] text-xs font-semibold text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitTrade()}
                className={`h-9 flex-1 rounded-md text-xs ${
                  side === 'BUY' ? 'cx-btn-buy' : 'cx-btn-sell'
                }`}
              >
                {submitting ? 'Executing...' : 'Confirm Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
