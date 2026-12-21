import { formatUsd } from '../utils/formatCurrency.js';

export function OrderBook({ orderBook, onSelectPrice }) {
  const asks = [...(orderBook?.asks || [])].slice(0, 10).reverse();
  const bids = (orderBook?.bids || []).slice(0, 10);

  const maxAskQty = Math.max(0.00000001, ...asks.map((a) => Number(a.quantity || 0)));
  const maxBidQty = Math.max(0.00000001, ...bids.map((b) => Number(b.quantity || 0)));

  return (
    <div className="cx-panel flex h-full flex-col p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#262D3A] pb-2">
        <div>
          <h3 className="text-xs font-semibold text-[#F1F5F9]">Order Book</h3>
          <p className="font-mono text-[10px] text-[#94A3B8]">Internal Price-Time Book</p>
        </div>
        <span className="rounded border border-[#262D3A] bg-[#131722] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#94A3B8]">
          INTERNAL
        </span>
      </div>

      <div className="grid grid-cols-3 px-1.5 pb-1 font-mono text-[10px] uppercase text-[#94A3B8]">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Total</span>
      </div>

      <div className="space-y-0.5">
        {asks.length === 0 ? (
          <div className="py-5 text-center font-mono text-[11px] text-[#94A3B8]">No open asks</div>
        ) : (
          asks.map((ask) => {
            const pct = Math.min(100, (Number(ask.quantity) / maxAskQty) * 100);
            return (
              <button
                key={`ask-${ask.price}`}
                type="button"
                onClick={() => onSelectPrice?.(ask.price)}
                className="relative grid w-full grid-cols-3 overflow-hidden rounded px-1.5 py-1 text-left font-mono text-[11px] tabular-nums hover:bg-[#131722]"
              >
                <span
                  className="cx-depth-bar-ask pointer-events-none absolute inset-y-0 right-0"
                  style={{ width: `${pct}%` }}
                />
                <span className="relative z-10 font-semibold text-[#EA3943]">{ask.price}</span>
                <span className="relative z-10 text-right text-[#F1F5F9]">{ask.quantity}</span>
                <span className="relative z-10 text-right text-[#94A3B8]">{ask.total}</span>
              </button>
            );
          })
        )}
      </div>

      <div className="cx-inset my-2 flex items-center justify-between rounded-md px-2.5 py-1.5 font-mono text-xs">
        <span className="text-[#94A3B8]">Spread</span>
        <span className="font-semibold text-[#F1F5F9]">
          {orderBook?.spread ? `${formatUsd(orderBook.spread)} (${orderBook.spreadPct}%)` : 'N/A'}
        </span>
      </div>

      <div className="space-y-0.5">
        {bids.length === 0 ? (
          <div className="py-5 text-center font-mono text-[11px] text-[#94A3B8]">No open bids</div>
        ) : (
          bids.map((bid) => {
            const pct = Math.min(100, (Number(bid.quantity) / maxBidQty) * 100);
            return (
              <button
                key={`bid-${bid.price}`}
                type="button"
                onClick={() => onSelectPrice?.(bid.price)}
                className="relative grid w-full grid-cols-3 overflow-hidden rounded px-1.5 py-1 text-left font-mono text-[11px] tabular-nums hover:bg-[#131722]"
              >
                <span
                  className="cx-depth-bar-bid pointer-events-none absolute inset-y-0 right-0"
                  style={{ width: `${pct}%` }}
                />
                <span className="relative z-10 font-semibold text-[#16C784]">{bid.price}</span>
                <span className="relative z-10 text-right text-[#F1F5F9]">{bid.quantity}</span>
                <span className="relative z-10 text-right text-[#94A3B8]">{bid.total}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
