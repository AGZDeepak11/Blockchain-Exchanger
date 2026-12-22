import { OrderSide, OrderType } from '@visionx/shared';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useEffect } from 'react';

export interface PendingOrderConfirmation {
  symbol: string;
  baseSymbol: string;
  quoteSymbol: string;
  side: OrderSide;
  type: OrderType;
  price?: string;
  stopPrice?: string;
  quantity: string;
  feeRateLabel: string;
  estimatedFee: string;
  totalLabel: string;
  totalValue: string;
  idempotencyKey: string;
}

interface ExchangeConfirmModalProps {
  order: PendingOrderConfirmation | null;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ExchangeConfirmModal({
  order,
  submitting,
  onCancel,
  onConfirm,
}: ExchangeConfirmModalProps) {
  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, submitting, onCancel]);

  if (!order) return null;

  const isBuy = order.side === OrderSide.BUY;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exchange-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onCancel();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-[#1F2937] bg-[#101522] text-[#F9FAFB]">
        <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span
              className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                isBuy
                  ? 'bg-[#10B981]/15 text-[#10B981]'
                  : 'bg-[#F6465D]/15 text-[#F6465D]'
              }`}
            >
              {order.side}
            </span>
            <h2 id="exchange-confirm-title" className="text-sm font-semibold">
              Confirm {order.type.replace('_', '-')} Order
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="rounded-md p-1 text-[#6B7280] transition-colors hover:bg-[#1F2937] hover:text-[#F9FAFB] disabled:opacity-50"
            aria-label="Close confirmation modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5 text-xs">
          <div className="space-y-2 rounded-lg border border-[#1F2937] bg-[#050814] p-3.5 font-mono">
            <Row label="Trading Pair" value={order.symbol} strong />
            <Row label="Order Type" value={order.type.replace('_', '-')} />
            {order.stopPrice && (
              <Row label="Stop Trigger" value={`${order.stopPrice} ${order.quoteSymbol}`} />
            )}
            <Row
              label="Execution Price"
              value={
                order.type === OrderType.MARKET
                  ? 'Best Available (Market)'
                  : `${order.price ?? '—'} ${order.quoteSymbol}`
              }
            />
            <Row label="Quantity" value={`${order.quantity} ${order.baseSymbol}`} />
            <Row
              label={`Est. Fee (${order.feeRateLabel})`}
              value={`${order.estimatedFee} ${order.quoteSymbol}`}
            />
            <div className="border-t border-[#1F2937] pt-2">
              <Row
                label={order.totalLabel}
                value={`${order.totalValue} ${order.quoteSymbol}`}
                strong
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[#1F2937] bg-[#050814] px-3 py-2 text-[11px] text-[#9CA3AF]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
            <span>
              Paper trading execution using server-side matching engine and atomic balance
              reservations. No real funds are charged.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="rounded-lg border border-[#1F2937] bg-[#050814] px-4 py-2 text-xs font-medium text-[#F9FAFB] transition-colors hover:border-[#6B7280] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-[#050814] transition-opacity disabled:opacity-60 ${
                isBuy ? 'bg-[#10B981] hover:bg-[#059669]' : 'bg-[#F6465D] text-white hover:bg-[#E11D48]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {submitting
                ? 'Submitting...'
                : isBuy
                  ? `Confirm Buy ${order.baseSymbol}`
                  : `Confirm Sell ${order.baseSymbol}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#6B7280]">{label}</span>
      <span className={strong ? 'font-bold text-[#F9FAFB]' : 'text-[#E5E7EB]'}>{value}</span>
    </div>
  );
}
