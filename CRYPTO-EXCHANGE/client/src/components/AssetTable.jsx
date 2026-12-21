import { formatCrypto, formatUsd, formatUsdt } from '../utils/formatCurrency.js';

export function AssetTable({ holdings = [], onSelectAsset }) {
  const hasAnyBalance = holdings.some((h) => Number(h.totalBalance || 0) > 0);

  if (holdings.length === 0 || !hasAnyBalance) {
    return (
      <div className="cx-panel p-8 text-center font-mono text-xs text-[#94A3B8]">
        No assets available.
      </div>
    );
  }

  return (
    <div className="cx-panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-xs tabular-nums">
          <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
            <tr>
              <th className="px-4 py-3">Asset</th>
              <th className="px-4 py-3 text-right">Available</th>
              <th className="px-4 py-3 text-right">Locked</th>
              <th className="px-4 py-3 text-right">Total Balance</th>
              <th className="px-4 py-3 text-right">Valuation</th>
              <th className="px-4 py-3 text-right">Allocation</th>
              <th className="px-4 py-3 text-right">Unrealized P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => {
              const pnlNum = Number(h.unrealizedPnlUsdt || 0);
              return (
                <tr
                  key={h.assetSymbol}
                  onClick={() => onSelectAsset?.(h.assetSymbol)}
                  className={`cx-table-row ${onSelectAsset ? 'cursor-pointer' : ''}`}
                >
                  <td className="px-4 py-3 font-semibold text-[#F1F5F9]">{h.assetSymbol}</td>
                  <td className="px-4 py-3 text-right text-[#16C784]">
                    {formatCrypto(h.availableBalance)}
                  </td>
                  <td className="px-4 py-3 text-right text-amber-400">
                    {formatCrypto(h.lockedBalance)}
                  </td>
                  <td className="px-4 py-3 text-right text-[#F1F5F9]">
                    {formatCrypto(h.totalBalance)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-[#F1F5F9]">
                    {h.totalValueUsdt === null ? 'N/A' : formatUsd(h.totalValueUsdt)}
                  </td>
                  <td className="px-4 py-3 text-right text-[#94A3B8]">{h.allocationPct}%</td>
                  <td
                    className={`px-4 py-3 text-right font-semibold ${
                      pnlNum === 0
                        ? 'text-[#94A3B8]'
                        : pnlNum > 0
                          ? 'text-[#16C784]'
                          : 'text-[#EA3943]'
                    }`}
                  >
                    {pnlNum > 0 ? '+' : ''}
                    {formatUsdt(pnlNum)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
