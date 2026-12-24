import { useQuery } from '@tanstack/react-query';
import { OrderSide, OrderStatus } from '@visionx/shared';
import { Filter, History } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/GlassPrimitives';
import { downloadCsv, formatAssetAmount, formatEnumLabel, formatUsd } from '../lib/format';
import { useAuth } from '../lib/auth-context';
import { exchangeApi } from '../lib/exchange-api';

type HistoryTab = 'orders' | 'trades' | 'ledger';

export function TradingHistoryPage() {
  const { isAuthenticated } = useAuth();
  const [tab, setTab] = useState<HistoryTab>('orders');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [sideFilter, setSideFilter] = useState<'ALL' | OrderSide>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ['orders', 'all'],
    queryFn: () => exchangeApi.getOrders('all'),
    enabled: isAuthenticated && tab === 'orders',
  });

  const { data: trades = [], isLoading: tradesLoading } = useQuery({
    queryKey: ['my-trades'],
    queryFn: () => exchangeApi.getMyTrades(),
    enabled: isAuthenticated && tab === 'trades',
  });

  const { data: ledger = [], isLoading: ledgerLoading } = useQuery({
    queryKey: ['ledger-entries'],
    queryFn: exchangeApi.getLedgerEntries,
    enabled: isAuthenticated && tab === 'ledger',
  });

  const filteredOrders = useMemo(() => {
    const q = symbolFilter.trim().toUpperCase();
    return orders.filter((o) => {
      if (q && !o.symbol.toUpperCase().includes(q)) return false;
      if (sideFilter !== 'ALL' && o.side !== sideFilter) return false;
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      return true;
    });
  }, [orders, sideFilter, statusFilter, symbolFilter]);

  const filteredTrades = useMemo(() => {
    const q = symbolFilter.trim().toUpperCase();
    return trades.filter((t) => {
      if (q && !t.symbol.toUpperCase().includes(q)) return false;
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      return true;
    });
  }, [sideFilter, symbolFilter, trades]);

  const filteredLedger = useMemo(() => {
    const q = symbolFilter.trim().toUpperCase();
    if (!q) return ledger;
    return ledger.filter(
      (l) =>
        l.assetSymbol.toUpperCase().includes(q) ||
        l.txType.toUpperCase().includes(q) ||
        (l.description ?? '').toUpperCase().includes(q),
    );
  }, [ledger, symbolFilter]);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<History className="h-4 w-4" />}
        title="Trading History"
        subtitle="Orders, executed fills, and audited double-entry wallet ledger movements."
        actions={
          <div className="flex items-center gap-2">
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  if (tab === 'orders') {
                    downloadCsv(
                      'exchanger-orders.csv',
                      ['Placed', 'Pair', 'Type', 'Side', 'Stop', 'Price', 'Filled', 'Qty', 'Status'],
                      filteredOrders.map((o) => [
                        new Date(o.placedAt).toISOString(),
                        o.symbol,
                        o.type,
                        o.side,
                        o.stopPrice ?? '',
                        o.price ?? 'Market',
                        o.filledQuantity,
                        o.quantity,
                        o.status,
                      ]),
                    );
                  } else if (tab === 'trades') {
                    downloadCsv(
                      'exchanger-trades.csv',
                      ['Time', 'Pair', 'Side', 'Role', 'Price', 'Qty', 'Total', 'Fee'],
                      filteredTrades.map((t) => [
                        new Date(t.executedAt).toISOString(),
                        t.symbol,
                        t.side,
                        t.role,
                        t.price,
                        t.quantity,
                        t.quoteAmount,
                        t.feeAmount,
                      ]),
                    );
                  } else {
                    downloadCsv(
                      'exchanger-ledger.csv',
                      ['Time', 'Asset', 'Type', 'Direction', 'Amount', 'Description'],
                      filteredLedger.map((l) => [
                        new Date(l.createdAt).toISOString(),
                        l.assetSymbol,
                        l.txType,
                        l.direction,
                        l.amount,
                        l.description ?? '',
                      ]),
                    );
                  }
                }}
                className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3 py-2 font-mono text-xs font-semibold text-[#F0B90B] transition-colors hover:border-[#F0B90B]"
              >
                Export CSV
              </button>
            )}
            <Link
              to="/exchange/BTC-USDT"
              className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3.5 py-2 font-mono text-xs font-semibold text-[#EAECEF] transition-colors hover:border-[#F0B90B] hover:text-[#F0B90B]"
            >
              Open Exchange
            </Link>
          </div>
        }
      />

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2B3139] bg-[#161A1E] px-4 py-3">
        <div className="flex items-center gap-1 rounded-md border border-[#2B3139] bg-[#0B0E11] p-0.5">
          {(
            [
              ['orders', 'Order History'],
              ['trades', 'Executed Trades'],
              ['ledger', 'Ledger / Transfers'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                tab === key
                  ? 'bg-[#2B3139] text-[#EAECEF]'
                  : 'text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <Filter className="h-3.5 w-3.5 text-[#5E6673]" />
          <input
            type="text"
            value={symbolFilter}
            onChange={(e) => setSymbolFilter(e.target.value)}
            placeholder={tab === 'ledger' ? 'Filter asset/type...' : 'Filter pair (BTC)...'}
            className="rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1.5 text-[#EAECEF] placeholder:text-[#5E6673] focus:border-[#5E6673] focus:outline-none"
          />
          {tab !== 'ledger' && (
            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'ALL' | OrderSide)}
              className="rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1.5 text-[#EAECEF] focus:border-[#5E6673] focus:outline-none"
            >
              <option value="ALL">All Sides</option>
              <option value={OrderSide.BUY}>BUY</option>
              <option value={OrderSide.SELL}>SELL</option>
            </select>
          )}
          {tab === 'orders' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | OrderStatus)}
              className="rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1.5 text-[#EAECEF] focus:border-[#5E6673] focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value={OrderStatus.PENDING}>PENDING</option>
              <option value={OrderStatus.OPEN}>OPEN</option>
              <option value={OrderStatus.PARTIALLY_FILLED}>PARTIALLY_FILLED</option>
              <option value={OrderStatus.FILLED}>FILLED</option>
              <option value={OrderStatus.CANCELLED}>CANCELLED</option>
              <option value={OrderStatus.REJECTED}>REJECTED</option>
            </select>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-[#2B3139] bg-[#161A1E]">
        {!isAuthenticated ? (
          <div className="py-12 text-center font-mono text-xs text-[#5E6673]">
            <Link to="/login" className="text-[#EAECEF] underline underline-offset-4">
              Sign in
            </Link>{' '}
            to view your trading and ledger history.
          </div>
        ) : tab === 'orders' ? (
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
              <tr>
                <th className="px-4 py-3">Placed</th>
                <th className="px-4 py-3">Pair</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Side</th>
                <th className="px-4 py-3">Stop</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Filled / Qty</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {!ordersLoading &&
                filteredOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#5E6673]">
                      {new Date(o.placedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{o.symbol}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{o.type.replace('_', '-')}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        o.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {o.side}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{o.stopPrice ?? '—'}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{o.price ?? 'Market'}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">
                      {o.filledQuantity} / {o.quantity}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{formatEnumLabel(o.status)}</td>
                  </tr>
                ))}
              {!ordersLoading && filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-[#5E6673]">
                    No orders match your filters.
                  </td>
                </tr>
              )}
              {ordersLoading && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#5E6673]">
                    Loading orders...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : tab === 'trades' ? (
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Pair</th>
                <th className="px-4 py-3">Side</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Quantity</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {!tradesLoading &&
                filteredTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#5E6673]">
                      {new Date(t.executedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{t.symbol}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        t.side === OrderSide.BUY ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{formatEnumLabel(t.role)}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{formatUsd(t.price)}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{formatAssetAmount(t.quantity, t.symbol.split('/')[0])}</td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{formatUsd(t.quoteAmount)}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{t.feeAmount}</td>
                  </tr>
                ))}
              {!tradesLoading && filteredTrades.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-[#5E6673]">
                    No executed trades yet.
                  </td>
                </tr>
              )}
              {tradesLoading && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#5E6673]">
                    Loading trades...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="border-b border-[#2B3139] text-[10px] text-[#5E6673]">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Asset</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]">
              {!ledgerLoading &&
                filteredLedger.map((l) => (
                  <tr key={l.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-2.5 text-[#5E6673]">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-[#EAECEF]">{l.assetSymbol}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{formatEnumLabel(l.txType)}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold ${
                        l.direction === 'CREDIT' ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {formatEnumLabel(l.direction)}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E7EB]">{formatAssetAmount(l.amount, l.assetSymbol)}</td>
                    <td className="px-4 py-2.5 text-[#5E6673]">{l.description ?? '—'}</td>
                  </tr>
                ))}
              {!ledgerLoading && filteredLedger.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-[#5E6673]">
                    No ledger transactions yet.
                  </td>
                </tr>
              )}
              {ledgerLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#5E6673]">
                    Loading ledger...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
