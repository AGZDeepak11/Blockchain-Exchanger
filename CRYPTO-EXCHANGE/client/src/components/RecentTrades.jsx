import { formatTimeOnly } from '../utils/formatDate.js';

export function RecentTrades({ trades = [] }) {
  return (
    <div className="cx-panel p-4">
      <div className="mb-3 flex items-center justify-between border-b border-[#262D3A] pb-2">
        <h3 className="text-xs font-semibold text-[#F1F5F9]">Recent Trades</h3>
        <span className="font-mono text-[10px] text-[#94A3B8]">{trades.length} fills</span>
      </div>

      {trades.length === 0 ? (
        <div className="py-6 text-center font-mono text-xs text-[#94A3B8]">
          No completed trades.
        </div>
      ) : (
        <div className="max-h-56 overflow-auto">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="sticky top-0 bg-[#181D27] text-[10px] uppercase text-[#94A3B8]">
              <tr>
                <th className="py-1.5">Price</th>
                <th className="py-1.5 text-right">Amount</th>
                <th className="py-1.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className="cx-table-row">
                  <td
                    className={`py-1.5 font-semibold ${
                      t.takerSide === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'
                    }`}
                  >
                    {t.executionPrice}
                  </td>
                  <td className="py-1.5 text-right text-[#F1F5F9]">{t.quantity}</td>
                  <td className="py-1.5 text-right text-[#94A3B8]">
                    {formatTimeOnly(t.executionTimestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
