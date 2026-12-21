import { useCallback, useEffect, useState } from 'react';
import { Loading } from '../components/Loading.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { orderService } from '../services/orderService.js';
import { formatUsd } from '../utils/formatCurrency.js';
import { formatDateTime } from '../utils/formatDate.js';

const STATUS_TABS = ['ALL', 'OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED'];

export function Orders() {
  const { socket, pushToast } = useSocket();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await orderService.listOrders({ status: statusFilter, limit: 50 });
      setOrders(res.items || []);
      setError(null);
    } catch (err) {
      setError(err.message);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!socket) return;
    const onOrderUpdated = () => {
      void loadOrders();
    };
    socket.on('order:updated', onOrderUpdated);
    return () => {
      socket.off('order:updated', onOrderUpdated);
    };
  }, [socket, loadOrders]);

  const handleCancel = async (orderId) => {
    try {
      await orderService.cancelOrder(orderId);
      pushToast({ title: 'Order Cancelled', message: `Order ${orderId} cancelled.` });
      await loadOrders();
    } catch (err) {
      pushToast({ title: 'Cancel Failed', message: err.message });
    }
  };

  const handleInspect = async (orderId) => {
    try {
      const detail = await orderService.getOrderById(orderId);
      setSelectedOrderDetail(detail);
    } catch (err) {
      pushToast({ title: 'Inspect Failed', message: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F1F5F9]">Orders</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Manage open, partially filled, filled, cancelled, and rejected orders.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`rounded-md px-3 py-1.5 font-mono text-[11px] font-semibold transition ${
                statusFilter === s
                  ? 'bg-[#3B82F6] text-white'
                  : 'border border-[#262D3A] bg-[#181D27] text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#EA3943]/40 bg-[#EA3943]/10 px-4 py-3 text-xs text-[#EA3943]">
          {error}
        </div>
      )}

      {loading ? (
        <Loading label="Loading orders..." />
      ) : orders.length === 0 ? (
        <div className="cx-panel p-8 text-center font-mono text-xs text-[#94A3B8]">
          {statusFilter === 'ALL' || statusFilter === 'OPEN'
            ? 'No open orders.'
            : `No ${statusFilter.toLowerCase()} orders.`}
        </div>
      ) : (
        <div className="cx-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Pair</th>
                  <th className="px-4 py-3">Type / Side</th>
                  <th className="px-4 py-3 text-right">Limit Price</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Filled</th>
                  <th className="px-4 py-3 text-right">Fee</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id} className="cx-table-row">
                    <td className="px-4 py-3 text-[#94A3B8]">{formatDateTime(ord.createdAt)}</td>
                    <td className="px-4 py-3 font-semibold text-[#F1F5F9]">{ord.tradingPair}</td>
                    <td className="px-4 py-3">
                      <span className="text-[#94A3B8]">{ord.orderType} </span>
                      <span className={ord.side === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'}>
                        {ord.side}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-[#F1F5F9]">
                      {ord.limitPrice ? formatUsd(ord.limitPrice) : 'MARKET'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#F1F5F9]">{ord.quantity}</td>
                    <td className="px-4 py-3 text-right text-[#3B82F6]">{ord.filledQuantity}</td>
                    <td className="px-4 py-3 text-right text-[#94A3B8]">{ord.totalFeePaid}</td>
                    <td className="px-4 py-3">
                      <span className="rounded border border-[#262D3A] bg-[#131722] px-2 py-0.5 text-[10px] text-[#F1F5F9]">
                        {ord.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleInspect(ord.id)}
                          className="rounded border border-[#262D3A] bg-[#0B0E11] px-2.5 py-1 text-[11px] text-[#94A3B8] hover:border-[#3B82F6] hover:text-[#F1F5F9]"
                        >
                          Details
                        </button>
                        {['OPEN', 'PARTIALLY_FILLED'].includes(ord.status) && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(ord.id)}
                            className="rounded border border-[#EA3943]/40 bg-[#EA3943]/10 px-2.5 py-1 text-[11px] text-[#EA3943] hover:bg-[#EA3943]/20"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedOrderDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="cx-panel-elevated w-full max-w-lg space-y-4 p-5">
            <div className="flex items-center justify-between border-b border-[#262D3A] pb-2">
              <h3 className="text-sm font-bold text-[#F1F5F9]">Order Details</h3>
              <button
                type="button"
                onClick={() => setSelectedOrderDetail(null)}
                className="font-mono text-xs text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                Close
              </button>
            </div>

            <div className="cx-inset space-y-1.5 rounded-md p-3 font-mono text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-[#94A3B8]">Order ID</span>
                <span className="break-all text-[#F1F5F9]">{selectedOrderDetail.order.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Status</span>
                <span className="font-semibold text-[#3B82F6]">
                  {selectedOrderDetail.order.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Avg Execution Price</span>
                <span className="text-[#F1F5F9]">
                  {formatUsd(selectedOrderDetail.order.averageExecutionPrice || 0)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Remaining Quantity</span>
                <span className="text-[#F1F5F9]">{selectedOrderDetail.order.remainingQuantity}</span>
              </div>
            </div>

            <div>
              <h4 className="mb-2 font-mono text-[11px] uppercase text-[#94A3B8]">
                Matched Fills ({selectedOrderDetail.trades.length})
              </h4>
              {selectedOrderDetail.trades.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No completed trades.</p>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-auto font-mono text-xs">
                  {selectedOrderDetail.trades.map((tr) => (
                    <div key={tr.id} className="cx-inset flex justify-between rounded px-3 py-2">
                      <span className="text-[#F1F5F9]">
                        {tr.quantity} @ {formatUsd(tr.executionPrice)}
                      </span>
                      <span className="text-[#94A3B8]">{formatDateTime(tr.executionTimestamp)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
