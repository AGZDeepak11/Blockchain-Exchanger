import { OrderBookSnapshotDto } from '@visionx/shared';
import { memo } from 'react';
import { formatPriceWithPrecision } from '../lib/exchange-api';
import { GlassPanel } from './GlassPrimitives';

interface OrderBookPanelProps {
  book?: OrderBookSnapshotDto;
  baseSymbol: string;
  quoteSymbol: string;
  quotePrecision?: number;
  onSelectPrice: (price: string) => void;
}

export const OrderBookPanel = memo(function OrderBookPanel({
  book,
  baseSymbol,
  quoteSymbol,
  quotePrecision = 2,
  onSelectPrice,
}: OrderBookPanelProps) {
  const asks = [...(book?.asks ?? [])].slice(0, 9).reverse();
  const bids = (book?.bids ?? []).slice(0, 9);

  const maxAskTotal = asks.reduce((m, l) => Math.max(m, Number(l.total)), 0.000001);
  const maxBidTotal = bids.reduce((m, l) => Math.max(m, Number(l.total)), 0.000001);

  return (
    <GlassPanel className="vx-contain flex min-h-[360px] flex-col overflow-hidden rounded-lg border border-[#1F2937] bg-[#101522]">
      <div className="flex items-center justify-between border-b border-[#1F2937] px-3 py-2">
        <span className="text-xs font-bold text-[#F9FAFB]">Order Book</span>
      </div>

      <div className="grid grid-cols-3 border-b border-[#1F2937] bg-[#050814] px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[#6B7280]">
            <span>Price ({quoteSymbol})</span>
            <span className="text-right">Size ({baseSymbol})</span>
            <span className="text-right">Total</span>
          </div>

          {/* Asks */}
          <div className="flex flex-1 flex-col justify-end overflow-y-auto py-0.5">
            {asks.length === 0 ? (
              <div className="my-auto px-3 py-4 text-center font-mono text-[11px] text-[#707A8A] dark:text-[#848E9C]">
                No resting asks
              </div>
            ) : (
              asks.map((level) => {
                const ratio = Math.min(1, Number(level.total) / maxAskTotal);
                return (
                  <button
                    key={`ask-${level.price}`}
                    type="button"
                    onClick={() => onSelectPrice(level.price)}
                    className="relative grid w-full grid-cols-3 px-3 py-[3px] text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.04]"
                  >
                    <span
                      className="pointer-events-none absolute inset-y-0 right-0 origin-right bg-[#F6465D]/14 transition-transform duration-150"
                      style={{ width: '100%', transform: `scaleX(${ratio})` }}
                    />
                    <span className="relative font-semibold text-[#F6465D]">
                      {formatPriceWithPrecision(level.price, quotePrecision)}
                    </span>
                    <span className="relative text-right text-[#1E2329] dark:text-[#EAECEF]">{level.quantity}</span>
                    <span className="relative text-right text-[#707A8A] dark:text-[#848E9C]">{level.total}</span>
                  </button>
                );
              })
            )}
          </div>

          {/* Spread & Clickable Mid Price */}
          <div className="glass-inset mx-2 my-1 flex items-center justify-between rounded-lg px-2.5 py-1 font-mono text-[11px]">
            {(() => {
              const bestBid = Number(bids[0]?.price ?? 0);
              const bestAsk = Number(book?.asks?.[0]?.price ?? 0);
              const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : null;
              const spreadNum = book?.spread ? Number(book.spread) : null;
              const spreadPct =
                mid && spreadNum !== null && mid > 0 ? (spreadNum / mid) * 100 : null;

              return (
                <>
                  <button
                    type="button"
                    disabled={mid === null}
                    onClick={() => {
                      if (mid !== null) onSelectPrice(mid.toFixed(quotePrecision));
                    }}
                    title="Click to populate Limit price with book Mid price"
                    className="font-semibold tabular-nums text-[#B78900] transition hover:underline disabled:text-[#707A8A] disabled:no-underline dark:text-[#F0B90B] dark:disabled:text-[#848E9C]"
                  >
                    {mid !== null
                      ? `Mid $${formatPriceWithPrecision(mid, quotePrecision)}`
                      : 'Spread'}
                  </button>
                  <span className="tabular-nums text-[#707A8A] dark:text-[#848E9C]">
                    {book?.spread
                      ? `${formatPriceWithPrecision(book.spread, quotePrecision)}${
                          spreadPct !== null ? ` (${spreadPct.toFixed(2)}%)` : ''
                        }`
                      : '—'}
                  </span>
                </>
              );
            })()}
          </div>

          {/* Bids */}
          <div className="flex flex-1 flex-col justify-start overflow-y-auto py-0.5">
            {bids.length === 0 ? (
              <div className="my-auto px-3 py-4 text-center font-mono text-[11px] text-[#707A8A] dark:text-[#848E9C]">
                No resting bids
              </div>
            ) : (
              bids.map((level) => {
                const ratio = Math.min(1, Number(level.total) / maxBidTotal);
                return (
                  <button
                    key={`bid-${level.price}`}
                    type="button"
                    onClick={() => onSelectPrice(level.price)}
                    className="relative grid w-full grid-cols-3 px-3 py-[3px] text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.04]"
                  >
                    <span
                      className="pointer-events-none absolute inset-y-0 right-0 origin-right bg-[#0ECB81]/14 transition-transform duration-150"
                      style={{ width: '100%', transform: `scaleX(${ratio})` }}
                    />
                    <span className="relative font-semibold text-[#0ECB81]">
                      {formatPriceWithPrecision(level.price, quotePrecision)}
                    </span>
                    <span className="relative text-right text-[#1E2329] dark:text-[#EAECEF]">{level.quantity}</span>
                    <span className="relative text-right text-[#707A8A] dark:text-[#848E9C]">{level.total}</span>
                  </button>
                );
              })
            )}
          </div>
    </GlassPanel>
  );
});
