import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useMarketData } from '../hooks/useMarketData.js';
import { useWallet } from '../hooks/useWallet.js';
import { orderService } from '../services/orderService.js';
import { tradingService } from '../services/tradingService.js';
import { formatCompactUsd, formatPercent, formatUsd, formatUsdt } from '../utils/formatCurrency.js';
import { formatDateTime } from '../utils/formatDate.js';

export function Dashboard() {
  const { isAuthenticated } = useAuth();
  const { socket } = useSocket();
  const { markets, providerStatus } = useMarketData('BTC/USDT');
  const { portfolio } = useWallet();
  const [openOrders, setOpenOrders] = useState([]);
  const [recentTrades, setRecentTrades] = useState([]);

  useEffect(() => {
    if (!isAuthenticated) {
      setOpenOrders([]);
      setRecentTrades([]);
      return;
    }

    const loadSummary = () => {
      Promise.all([
        orderService.listOrders({ status: 'ACTIVE', limit: 5 }),
        tradingService.getHistory({ limit: 5 }),
      ])
        .then(([ordRes, trRes]) => {
          setOpenOrders(ordRes.items || []);
          setRecentTrades(trRes.items || []);
        })
        .catch(() => {
          setOpenOrders([]);
          setRecentTrades([]);
        });
    };

    loadSummary();
    if (!socket) return;
    socket.on('order:updated', loadSummary);
    socket.on('wallet:updated', loadSummary);
    return () => {
      socket.off('order:updated', loadSummary);
      socket.off('wallet:updated', loadSummary);
    };
  }, [isAuthenticated, socket]);

  const pnlNum = Number(portfolio?.totalProfitAndLoss || 0);

  return (
    <div className="space-y-5">
      {/* Compact Account Summary Strip */}
      <div className="cx-panel flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[11px] text-[#94A3B8]">Portfolio Value</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-[#F1F5F9]">
              {isAuthenticated ? formatUsdt(portfolio?.totalPortfolioBalance) : '0.00 USDT'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#94A3B8]">Available Balance</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#F1F5F9]">
              {isAuthenticated ? formatUsdt(portfolio?.availableBalance) : '0.00 USDT'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#94A3B8]">Locked Balance</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#F1F5F9]">
              {isAuthenticated ? formatUsdt(portfolio?.lockedBalance) : '0.00 USDT'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#94A3B8]">Profit &amp; Loss</div>
            <div
              className={`mt-0.5 font-mono text-sm font-semibold ${
                !isAuthenticated || pnlNum === 0
                  ? 'text-[#94A3B8]'
                  : pnlNum > 0
                    ? 'text-[#16C784]'
                    : 'text-[#EA3943]'
              }`}
            >
              {isAuthenticated ? `${pnlNum > 0 ? '+' : ''}${formatUsdt(pnlNum)}` : '0.00 USDT'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {providerStatus && (
            <span
              className={`rounded-md border px-2.5 py-1.5 font-mono text-[10px] ${
                providerStatus.connected
                  ? 'border-[#16C784]/35 bg-[#16C784]/10 text-[#16C784]'
                  : providerStatus.isStale
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-400'
                    : 'border-[#EA3943]/35 bg-[#EA3943]/10 text-[#EA3943]'
              }`}
            >
              Feed: {providerStatus.provider}
            </span>
          )}
          <Link to="/portfolio" className="rounded-md border border-[#262D3A] bg-[#131722] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] hover:border-[#3B82F6]">
            Portfolio
          </Link>
          <Link to="/trading" className="cx-btn-blue rounded-md px-3.5 py-1.5 text-xs">
            Open Trading Terminal
          </Link>
        </div>
      </div>

      {/* Live Market Watchlist */}
      <div className="cx-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#262D3A] px-4 py-3">
          <h1 className="text-sm font-semibold text-[#F1F5F9]">Market Overview</h1>
          <Link to="/markets" className="font-mono text-[11px] text-[#3B82F6] hover:underline">
            All Markets →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
              <tr>
                <th className="px-4 py-2.5">Pair</th>
                <th className="px-4 py-2.5 text-right">Last Price</th>
                <th className="px-4 py-2.5 text-right">24h Change</th>
                <th className="px-4 py-2.5 text-right">24h Volume</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {markets.map((m) => {
                const hasChange = m.change24hPct !== null && m.change24hPct !== undefined;
                const changeNum = hasChange ? Number(m.change24hPct) : 0;
                return (
                  <tr key={m.symbol} className="cx-table-row">
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[#F1F5F9]">{m.symbol}</span>
                      <span className="ml-2 text-[10px] text-[#94A3B8]">{m.name}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#F1F5F9]">
                      {formatUsd(m.price)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-semibold ${
                        !hasChange || changeNum === 0
                          ? 'text-[#94A3B8]'
                          : changeNum > 0
                            ? 'text-[#16C784]'
                            : 'text-[#EA3943]'
                      }`}
                    >
                      {formatPercent(m.change24hPct)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#94A3B8]">
                      {formatCompactUsd(m.quoteVolume24h)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link
                        to={`/trading/${encodeURIComponent(m.symbol.replace('/', '-'))}`}
                        className="rounded border border-[#262D3A] bg-[#131722] px-2.5 py-1 text-[11px] font-semibold text-[#3B82F6] hover:border-[#3B82F6]"
                      >
                        Trade
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Concise Open Orders & Completed Trades Summary */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="cx-panel p-4">
          <div className="mb-3 flex items-center justify-between border-b border-[#262D3A] pb-2">
            <h2 className="text-xs font-semibold text-[#F1F5F9]">Open Orders</h2>
            <Link to="/orders" className="font-mono text-[11px] text-[#3B82F6] hover:underline">
              Manage →
            </Link>
          </div>
          {!isAuthenticated ? (
            <p className="py-5 text-center text-xs text-[#94A3B8]">Log in to view open orders.</p>
          ) : openOrders.length === 0 ? (
            <p className="py-5 text-center font-mono text-xs text-[#94A3B8]">No open orders.</p>
          ) : (
            <div className="space-y-2">
              {openOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="cx-inset flex items-center justify-between rounded-md px-3 py-2 font-mono text-xs"
                >
                  <div>
                    <span className={ord.side === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'}>
                      {ord.side}
                    </span>{' '}
                    <span className="font-semibold text-[#F1F5F9]">{ord.tradingPair}</span>
                    <div className="text-[10px] text-[#94A3B8]">{ord.orderType} · {ord.status}</div>
                  </div>
                  <div className="text-right text-[#F1F5F9]">
                    <div>{ord.quantity}</div>
                    <div className="text-[10px] text-[#94A3B8]">
                      {ord.limitPrice ? formatUsd(ord.limitPrice) : 'MARKET'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cx-panel p-4">
          <div className="mb-3 flex items-center justify-between border-b border-[#262D3A] pb-2">
            <h2 className="text-xs font-semibold text-[#F1F5F9]">Recent Completed Trades</h2>
            <Link to="/trading" className="font-mono text-[11px] text-[#3B82F6] hover:underline">
              Terminal →
            </Link>
          </div>
          {!isAuthenticated ? (
            <p className="py-5 text-center text-xs text-[#94A3B8]">Log in to view trade history.</p>
          ) : recentTrades.length === 0 ? (
            <p className="py-5 text-center font-mono text-xs text-[#94A3B8]">No completed trades.</p>
          ) : (
            <div className="space-y-2">
              {recentTrades.map((tr) => (
                <div
                  key={tr.id}
                  className="cx-inset flex items-center justify-between rounded-md px-3 py-2 font-mono text-xs"
                >
                  <div>
                    <span className={tr.userSide === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'}>
                      {tr.userSide}
                    </span>{' '}
                    <span className="font-semibold text-[#F1F5F9]">{tr.tradingPair}</span>
                    <div className="text-[10px] text-[#94A3B8]">
                      {formatDateTime(tr.executionTimestamp)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#F1F5F9]">
                      {tr.quantity} @ {formatUsd(tr.executionPrice)}
                    </div>
                    <div className="text-[10px] text-[#94A3B8]">Total: {formatUsd(tr.quoteTotal)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
