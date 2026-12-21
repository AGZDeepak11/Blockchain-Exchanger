import { useCallback, useEffect, useState } from 'react';
import { Loading } from '../components/Loading.jsx';
import { walletService } from '../services/walletService.js';
import { formatCrypto } from '../utils/formatCurrency.js';
import { formatDateTime } from '../utils/formatDate.js';

export function TransactionHistory() {
  const [items, setItems] = useState([]);
  const [assetFilter, setAssetFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await walletService.getTransactions({
        asset: assetFilter || undefined,
        type: typeFilter || undefined,
        page,
        limit: 20,
      });
      setItems(res.items || []);
      setTotalPages(res.pagination?.totalPages || 1);
      setError(null);
    } catch (err) {
      setError(err.message);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [assetFilter, typeFilter, page]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F1F5F9]">Transaction History</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Auditable ledger of deposits, withdrawals, escrow locks, and trade settlements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={assetFilter}
            onChange={(e) => {
              setPage(1);
              setAssetFilter(e.target.value);
            }}
            className="cx-input rounded-md px-3 py-2 font-mono text-xs"
          >
            <option value="">All Assets</option>
            {['USDT', 'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setPage(1);
              setTypeFilter(e.target.value);
            }}
            className="cx-input rounded-md px-3 py-2 font-mono text-xs"
          >
            <option value="">All Types</option>
            {[
              'SIMULATED_DEPOSIT',
              'SIMULATED_WITHDRAWAL',
              'ORDER_LOCK',
              'ORDER_UNLOCK',
              'TRADE_BUY',
              'TRADE_SELL',
            ].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#EA3943]/40 bg-[#EA3943]/10 px-4 py-3 text-xs text-[#EA3943]">
          {error}
        </div>
      )}

      {loading ? (
        <Loading label="Loading transactions..." />
      ) : items.length === 0 ? (
        <div className="cx-panel p-8 text-center font-mono text-xs text-[#94A3B8]">
          No transactions yet.
        </div>
      ) : (
        <div className="cx-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Asset</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Avail After</th>
                  <th className="px-4 py-3 text-right">Locked After</th>
                  <th className="px-4 py-3">Description</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tx) => (
                  <tr key={tx.id} className="cx-table-row">
                    <td className="px-4 py-3 text-[#94A3B8]">{formatDateTime(tx.timestamp)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded border border-[#262D3A] bg-[#131722] px-2 py-0.5 text-[10px] text-[#3B82F6]">
                        {tx.transactionType}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#F1F5F9]">{tx.asset}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold ${
                        Number(tx.amount) >= 0 ? 'text-[#16C784]' : 'text-[#EA3943]'
                      }`}
                    >
                      {Number(tx.amount) > 0 ? '+' : ''}
                      {formatCrypto(tx.amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#F1F5F9]">
                      {formatCrypto(tx.balanceAfterAvailable)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#94A3B8]">
                      {formatCrypto(tx.balanceAfterLocked)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-sans text-[#94A3B8]">
                      {tx.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[#262D3A] px-4 py-3 font-mono text-xs">
            <span className="text-[#94A3B8]">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-[#262D3A] px-3 py-1 text-[#F1F5F9] disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-[#262D3A] px-3 py-1 text-[#F1F5F9] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
