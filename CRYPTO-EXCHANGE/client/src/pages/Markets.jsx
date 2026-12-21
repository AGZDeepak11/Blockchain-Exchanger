import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMarketData } from '../hooks/useMarketData.js';
import { formatCompactUsd, formatPercent, formatUsd } from '../utils/formatCurrency.js';

export function Markets() {
  const { markets, providerStatus } = useMarketData('BTC/USDT');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('ALL');
  const [sortBy, setSortBy] = useState('volume');
  const [selectedSymbol, setSelectedSymbol] = useState('BTC/USDT');

  const filteredMarkets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return markets
      .filter((m) => {
        if (q && !m.symbol.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) {
          return false;
        }
        const hasChange = m.change24hPct !== null && m.change24hPct !== undefined;
        if (filterMode === 'GAINERS') return hasChange && Number(m.change24hPct) > 0;
        if (filterMode === 'LOSERS') return hasChange && Number(m.change24hPct) < 0;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price') return Number(b.price ?? -1) - Number(a.price ?? -1);
        if (sortBy === 'change') return Number(b.change24hPct ?? -9999) - Number(a.change24hPct ?? -9999);
        if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol);
        return Number(b.quoteVolume24h ?? -1) - Number(a.quoteVolume24h ?? -1);
      });
  }, [markets, search, filterMode, sortBy]);

  const selectedMarket =
    markets.find((m) => m.symbol === selectedSymbol) || filteredMarkets[0] || markets[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F1F5F9]">Cryptocurrency Markets</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Live external market prices across BTC, ETH, SOL, BNB, XRP, ADA, and DOGE pairs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search asset or pair..."
              className="cx-input w-56 rounded-md py-2 pl-8 pr-3 text-xs"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value)}
            className="cx-input rounded-md px-3 py-2 text-xs"
          >
            <option value="ALL">All Markets</option>
            <option value="GAINERS">24h Gainers</option>
            <option value="LOSERS">24h Decliners</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="cx-input rounded-md px-3 py-2 text-xs"
          >
            <option value="volume">Sort: 24h Volume</option>
            <option value="price">Sort: Last Price</option>
            <option value="change">Sort: 24h Change</option>
            <option value="symbol">Sort: Pair A-Z</option>
          </select>
        </div>
      </div>

      {providerStatus && !providerStatus.connected && (
        <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 font-mono text-xs text-amber-300">
          {providerStatus.isStale
            ? 'External providers temporarily unreachable — displaying last verified cached prices (STALE).'
            : 'Market data unavailable — external price providers could not be reached.'}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="cx-panel overflow-hidden lg:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#262D3A] bg-[#131722] text-[10px] uppercase text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Pair</th>
                  <th className="px-4 py-3 text-right">Last Price</th>
                  <th className="px-4 py-3 text-right">24h Change</th>
                  <th className="px-4 py-3 text-right">24h Volume</th>
                  <th className="px-4 py-3 text-right">Market Cap</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredMarkets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#94A3B8]">
                      No matching markets found.
                    </td>
                  </tr>
                ) : (
                  filteredMarkets.map((m) => {
                    const hasChange = m.change24hPct !== null && m.change24hPct !== undefined;
                    const changeNum = hasChange ? Number(m.change24hPct) : 0;
                    const active = m.symbol === selectedMarket?.symbol;
                    return (
                      <tr
                        key={m.symbol}
                        onClick={() => setSelectedSymbol(m.symbol)}
                        className={`cx-table-row cursor-pointer ${active ? 'bg-[#3B82F6]/10' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#F1F5F9]">{m.symbol}</div>
                          <div className="text-[10px] text-[#94A3B8]">{m.name}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#F1F5F9]">
                          {formatUsd(m.price)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold ${
                            !hasChange || changeNum === 0
                              ? 'text-[#94A3B8]'
                              : changeNum > 0
                                ? 'text-[#16C784]'
                                : 'text-[#EA3943]'
                          }`}
                        >
                          {formatPercent(m.change24hPct)}
                        </td>
                        <td className="px-4 py-3 text-right text-[#94A3B8]">
                          {formatCompactUsd(m.quoteVolume24h)}
                        </td>
                        <td className="px-4 py-3 text-right text-[#94A3B8]">
                          {formatCompactUsd(m.marketCap)}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            to={`/trading/${encodeURIComponent(m.symbol.replace('/', '-'))}`}
                            className="cx-btn-blue inline-block rounded-md px-3 py-1.5 text-[11px]"
                          >
                            Trade
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Market Details */}
        <div className="cx-panel p-5 lg:col-span-4">
          {selectedMarket ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between border-b border-[#262D3A] pb-3">
                <div>
                  <div className="font-mono text-lg font-bold text-[#F1F5F9]">
                    {selectedMarket.symbol}
                  </div>
                  <div className="text-xs text-[#94A3B8]">{selectedMarket.name}</div>
                </div>
                <span className="rounded border border-[#262D3A] bg-[#131722] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
                  {selectedMarket.isStale ? 'STALE' : selectedMarket.source}
                </span>
              </div>

              <div className="cx-inset space-y-2.5 rounded-md p-3.5 font-mono text-xs">
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Current Price</span>
                  <span className="font-bold text-[#F1F5F9]">{formatUsd(selectedMarket.price)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">24h Change</span>
                  <span
                    className={
                      selectedMarket.change24hPct === null || Number(selectedMarket.change24hPct) === 0
                        ? 'text-[#94A3B8]'
                        : Number(selectedMarket.change24hPct) > 0
                          ? 'text-[#16C784]'
                          : 'text-[#EA3943]'
                    }
                  >
                    {formatPercent(selectedMarket.change24hPct)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">24h High</span>
                  <span className="text-[#F1F5F9]">{formatUsd(selectedMarket.high24h)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">24h Low</span>
                  <span className="text-[#F1F5F9]">{formatUsd(selectedMarket.low24h)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Step Size / Tick</span>
                  <span className="text-[#F1F5F9]">
                    {selectedMarket.stepSize} / {selectedMarket.tickSize}
                  </span>
                </div>
              </div>

              <Link
                to={`/trading/${encodeURIComponent(selectedMarket.symbol.replace('/', '-'))}`}
                className="cx-btn-blue flex h-10 w-full items-center justify-center rounded-md text-xs"
              >
                Open {selectedMarket.symbol} Terminal
              </Link>
            </div>
          ) : (
            <p className="text-xs text-[#94A3B8]">Select a pair to inspect market details.</p>
          )}
        </div>
      </div>
    </div>
  );
}
