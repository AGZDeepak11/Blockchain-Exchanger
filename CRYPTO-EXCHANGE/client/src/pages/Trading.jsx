import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { OrderBook } from '../components/OrderBook.jsx';
import { RecentTrades } from '../components/RecentTrades.jsx';
import { TradeForm } from '../components/TradeForm.jsx';
import { TradingChart } from '../components/TradingChart.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useMarketData } from '../hooks/useMarketData.js';
import { useWallet } from '../hooks/useWallet.js';
import { orderService } from '../services/orderService.js';
import { tradingService } from '../services/tradingService.js';
import { formatCompactUsd, formatPercent, formatUsd } from '../utils/formatCurrency.js';
import { formatDateTime, formatTimeOnly } from '../utils/formatDate.js';

export function Trading() {
  const { symbol: paramSymbol } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { socket, pushToast } = useSocket();

  const pairSymbol = paramSymbol
    ? decodeURIComponent(paramSymbol).replace('-', '/').toUpperCase()
    : 'BTC/USDT';

  const { markets, orderBook, recentTrades, refresh: refreshMarket } = useMarketData(pairSymbol);
  const { wallets, refreshWallet } = useWallet();
  const [selectedOrderBookPrice, setSelectedOrderBookPrice] = useState(null);
  const [blotterTab, setBlotterTab] = useState('OPEN');
  const [orders, setOrders] = useState([]);
  const [myTrades, setMyTrades] = useState([]);
  const [blotterError, setBlotterError] = useState(null);

  const activeMarket = markets.find((m) => m.symbol === pairSymbol) || null;
  const hasChange = activeMarket?.change24hPct !== null && activeMarket?.change24hPct !== undefined;
  const changeNum = hasChange ? Number(activeMarket.change24hPct) : 0;

  const loadAccountActivity = useCallback(async () => {
    if (!isAuthenticated) {
      setOrders([]);
      setMyTrades([]);
      setBlotterError(null);
      return;
    }
    try {
      const [ordRes, trRes] = await Promise.all([
        orderService.listOrders({ tradingPair: pairSymbol, limit: 30 }),
        tradingService.getHistory({ tradingPair: pairSymbol, limit: 30 }),
      ]);
      setOrders(ordRes.items || []);
      setMyTrades(trRes.items || []);
      setBlotterError(null);
    } catch (err) {
      setBlotterError(err.message);
    }
  }, [isAuthenticated, pairSymbol]);

  useEffect(() => {
    void loadAccountActivity();
  }, [loadAccountActivity]);

  useEffect(() => {
    if (!socket || !isAuthenticated) return;
    const onOrderUpdate = () => {
      void loadAccountActivity();
    };
    socket.on('order:updated', onOrderUpdate);
    return () => {
      socket.off('order:updated', onOrderUpdate);
    };
  }, [socket, isAuthenticated, loadAccountActivity]);

  const handleCancelOrder = async (orderId) => {
    try {
      await orderService.cancelOrder(orderId);
      pushToast({ title: 'Order Cancelled', message: 'Locked funds returned to available balance.' });
      await Promise.all([loadAccountActivity(), refreshWallet(), refreshMarket()]);
    } catch (err) {
      pushToast({ title: 'Cancel Failed', message: err.message });
    }
  };

  const openOrders = orders.filter((o) => ['OPEN', 'PARTIALLY_FILLED'].includes(o.status));
  const orderHistory = orders.filter((o) => ['FILLED', 'CANCELLED', 'REJECTED'].includes(o.status));
  const pairOptions = markets.length > 0 ? markets : [{ symbol: pairSymbol }];

  return (
    <div className="space-y-4">
      {/* Top Pair Selector & Ticker Bar */}
      <div className="cx-panel flex flex-wrap items-center justify-between gap-4 px-4 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <select
            aria-label="Trading Pair Selector"
            value={pairSymbol}
            onChange={(e) => {
              setSelectedOrderBookPrice(null);
              navigate(`/trading/${encodeURIComponent(e.target.value.replace('/', '-'))}`);
            }}
            className="cx-input rounded-md px-3 py-1.5 font-mono text-sm font-bold"
          >
            {pairOptions.map((m) => (
              <option key={m.symbol} value={m.symbol}>
                {m.symbol}
              </option>
            ))}
          </select>

          <div className="font-mono">
            <div className="text-lg font-bold tabular-nums text-[#F1F5F9]">
              {activeMarket ? formatUsd(activeMarket.price) : 'N/A'}
            </div>
            <div
              className={`text-[11px] font-semibold tabular-nums ${
                !hasChange || changeNum === 0
                  ? 'text-[#94A3B8]'
                  : changeNum > 0
                    ? 'text-[#16C784]'
                    : 'text-[#EA3943]'
              }`}
            >
              {activeMarket ? formatPercent(activeMarket.change24hPct) : 'N/A'} (24h)
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 font-mono text-xs tabular-nums">
          <div>
            <div className="text-[10px] text-[#94A3B8]">24h High</div>
            <div className="text-[#F1F5F9]">{activeMarket ? formatUsd(activeMarket.high24h) : 'N/A'}</div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8]">24h Low</div>
            <div className="text-[#F1F5F9]">{activeMarket ? formatUsd(activeMarket.low24h) : 'N/A'}</div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8]">24h Volume</div>
            <div className="text-[#F1F5F9]">
              {activeMarket?.quoteVolume24h ? formatCompactUsd(activeMarket.quoteVolume24h) : 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8]">Market Cap</div>
            <div className="text-[#F1F5F9]">{formatCompactUsd(activeMarket?.marketCap)}</div>
          </div>
        </div>
      </div>

      {/* Centered 3-Column Trading Terminal */}
      <div className="cx-terminal-grid">
        <div className="cx-terminal-main-col space-y-3">
          <TradingChart symbol={pairSymbol} latestPrice={activeMarket?.price} />
          <RecentTrades trades={recentTrades} />
        </div>

        <OrderBook
          orderBook={orderBook}
          onSelectPrice={(p) => setSelectedOrderBookPrice(p)}
        />

        <TradeForm
          pair={pairSymbol}
          marketPrice={activeMarket?.price}
          selectedOrderBookPrice={selectedOrderBookPrice}
          wallets={wallets}
          onOrderSuccess={() => {
            void Promise.all([loadAccountActivity(), refreshWallet(), refreshMarket()]);
          }}
        />
      </div>

      {/* Full-Width Blotter Below Terminal */}
      <div className="cx-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262D3A] px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'OPEN', label: `Open Orders (${openOrders.length})` },
              { id: 'HISTORY', label: `Order History (${orderHistory.length})` },
              { id: 'TRADES', label: `Trade History (${myTrades.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBlotterTab(tab.id)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition ${
                  blotterTab === tab.id
                    ? 'border border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#3B82F6]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {blotterError && (
          <div className="border-b border-[#EA3943]/35 bg-[#EA3943]/10 px-4 py-2 font-mono text-xs text-[#EA3943]">
            {blotterError}
          </div>
        )}

        {!isAuthenticated ? (
          <div className="p-6 text-center text-xs text-[#94A3B8]">
            Log in to inspect and manage your orders and completed trades.
          </div>
        ) : blotterTab === 'TRADES' ? (
          myTrades.length === 0 ? (
            <div className="p-6 text-center font-mono text-xs text-[#94A3B8]">
              No completed trades.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
                  <tr>
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5">Pair / Side</th>
                    <th className="px-4 py-2.5 text-right">Price</th>
                    <th className="px-4 py-2.5 text-right">Quantity</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Fee</th>
                  </tr>
                </thead>
                <tbody>
                  {myTrades.map((tr) => (
                    <tr key={tr.id} className="cx-table-row">
                      <td className="px-4 py-2.5 text-[#94A3B8]">
                        {formatDateTime(tr.executionTimestamp)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={tr.userSide === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'}>
                          {tr.userSide}
                        </span>{' '}
                        <span className="text-[#F1F5F9]">{tr.tradingPair}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#F1F5F9]">
                        {formatUsd(tr.executionPrice)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#F1F5F9]">{tr.quantity}</td>
                      <td className="px-4 py-2.5 text-right text-[#F1F5F9]">
                        {formatUsd(tr.quoteTotal)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#94A3B8]">
                        {tr.fee} {tr.feeAsset}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          (() => {
            const rows = blotterTab === 'OPEN' ? openOrders : orderHistory;
            if (rows.length === 0) {
              return (
                <div className="p-6 text-center font-mono text-xs text-[#94A3B8]">
                  {blotterTab === 'OPEN' ? 'No open orders.' : 'No completed or cancelled orders.'}
                </div>
              );
            }
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
                    <tr>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Pair / Side</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5 text-right">Price</th>
                      <th className="px-4 py-2.5 text-right">Qty / Filled</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((ord) => (
                      <tr key={ord.id} className="cx-table-row">
                        <td className="px-4 py-2.5 text-[#94A3B8]">
                          {formatTimeOnly(ord.createdAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={ord.side === 'BUY' ? 'text-[#16C784]' : 'text-[#EA3943]'}>
                            {ord.side}
                          </span>{' '}
                          <span className="text-[#F1F5F9]">{ord.tradingPair}</span>
                        </td>
                        <td className="px-4 py-2.5 text-[#94A3B8]">{ord.orderType}</td>
                        <td className="px-4 py-2.5 text-right text-[#F1F5F9]">
                          {ord.limitPrice ? formatUsd(ord.limitPrice) : ord.averageExecutionPrice ? formatUsd(ord.averageExecutionPrice) : 'Market'}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#F1F5F9]">
                          {ord.quantity} / {ord.filledQuantity}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded border border-[#262D3A] bg-[#131722] px-2 py-0.5 text-[10px] text-[#F1F5F9]">
                            {ord.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {['OPEN', 'PARTIALLY_FILLED'].includes(ord.status) && (
                            <button
                              type="button"
                              onClick={() => void handleCancelOrder(ord.id)}
                              className="rounded border border-[#EA3943]/40 bg-[#EA3943]/10 px-2.5 py-1 text-[11px] font-semibold text-[#EA3943] hover:bg-[#EA3943]/20"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
