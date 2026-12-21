import { Activity, Database, Globe, RefreshCw, ShieldCheck, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '../components/Loading.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { marketService } from '../services/marketService.js';

export function RiskNetwork() {
  const { connected: wsConnected } = useSocket();
  const [health, setHealth] = useState(null);
  const [apiLatency, setApiLatency] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const checkHealth = useCallback(async () => {
    const start = performance.now();
    try {
      const data = await marketService.getHealth();
      setApiLatency(Math.round(performance.now() - start));
      setHealth(data);
      setError(null);
    } catch (err) {
      setError(err.message);
      setHealth(null);
      setApiLatency(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const timer = setInterval(() => {
      void checkHealth();
    }, 10000);
    return () => clearInterval(timer);
  }, [checkHealth]);

  if (loading && !health && !error) {
    return <Loading label="Checking system health..." />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F1F5F9]">Risk &amp; Network</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Live operational telemetry across REST API, MongoDB, market-data feed, and WebSocket.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void checkHealth()}
          className="cx-btn-blue inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-[#EA3943]/40 bg-[#EA3943]/10 px-4 py-3 text-xs text-[#EA3943]">
          Backend Unreachable: {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="cx-stat-card">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Backend API</span>
            <Activity className="h-4 w-4 text-[#3B82F6]" />
          </div>
          <div
            className={`mt-2 font-mono text-lg font-bold ${
              health?.status === 'OPERATIONAL' ? 'text-[#16C784]' : 'text-[#EA3943]'
            }`}
          >
            {health?.status || 'OFFLINE'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            Latency: {apiLatency !== null ? `${apiLatency} ms` : 'N/A'}
          </div>
        </div>

        <div className="cx-stat-card">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Database</span>
            <Database className="h-4 w-4 text-[#3B82F6]" />
          </div>
          <div
            className={`mt-2 font-mono text-lg font-bold ${
              health?.database?.connected ? 'text-[#16C784]' : 'text-[#EA3943]'
            }`}
          >
            {health?.database?.connected ? 'CONNECTED' : 'DISCONNECTED'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            Mode: {health?.database?.mode || 'N/A'}
          </div>
        </div>

        <div className="cx-stat-card">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Market Data</span>
            <Globe className="h-4 w-4 text-[#3B82F6]" />
          </div>
          <div
            className={`mt-2 font-mono text-lg font-bold ${
              health?.marketDataProvider?.connected
                ? 'text-[#16C784]'
                : health?.marketDataProvider?.isStale
                  ? 'text-amber-400'
                  : 'text-[#EA3943]'
            }`}
          >
            {health?.marketDataProvider?.provider || 'UNAVAILABLE'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            {health?.marketDataProvider?.connected
              ? `Live (${health?.marketDataProvider?.latencyMs ?? 'N/A'} ms)`
              : health?.marketDataProvider?.isStale
                ? 'Cached / Stale'
                : 'Unavailable'}
          </div>
        </div>

        <div className="cx-stat-card">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>WebSocket</span>
            <Wifi className="h-4 w-4 text-[#3B82F6]" />
          </div>
          <div
            className={`mt-2 font-mono text-lg font-bold ${
              wsConnected ? 'text-[#16C784]' : 'text-[#EA3943]'
            }`}
          >
            {wsConnected ? 'CONNECTED' : 'DISCONNECTED'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            Clients: {health?.websocket?.connectedClients ?? 'N/A'}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="cx-panel p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
            <ShieldCheck className="h-4 w-4 text-[#3B82F6]" />
            Risk &amp; Safety Guards
          </h2>
          <div className="cx-inset space-y-2.5 rounded-md p-3.5 font-mono text-xs">
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Negative Balance Guard</span>
              <span className={health ? 'text-[#16C784]' : 'text-[#94A3B8]'}>
                {health?.riskIndicators?.negativeBalanceGuard || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Self-Trade Prevention</span>
              <span className={health ? 'text-[#16C784]' : 'text-[#94A3B8]'}>
                {health?.riskIndicators?.selfTradePrevention || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Rate Limiting</span>
              <span className={health ? 'text-[#16C784]' : 'text-[#94A3B8]'}>
                {health?.riskIndicators?.rateLimiting || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Arithmetic Precision</span>
              <span className="text-[#F1F5F9]">
                {health?.matchingEngine?.decimalPrecision || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Private Key Storage</span>
              <span className="text-[#F1F5F9]">
                {health ? (health.riskIndicators?.privateKeysStored ? 'YES' : 'NONE') : 'N/A'}
              </span>
            </div>
          </div>
        </div>

        <div className="cx-panel p-5">
          <h2 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Matching Engine Telemetry</h2>
          <div className="cx-inset space-y-2.5 rounded-md p-3.5 font-mono text-xs">
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Open Orders on Book</span>
              <span className="text-[#F1F5F9]">{health?.matchingEngine?.openOrdersOnBook ?? 'N/A'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Total Settled Trades</span>
              <span className="text-[#F1F5F9]">{health?.matchingEngine?.totalSettledTrades ?? 'N/A'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Price-Time Priority</span>
              <span className="text-[#F1F5F9]">
                {health ? (health.matchingEngine?.priceTimePriority ? 'ACTIVE' : 'INACTIVE') : 'N/A'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Uptime</span>
              <span className="text-[#F1F5F9]">
                {health?.uptimeSeconds !== undefined ? `${health.uptimeSeconds}s` : 'N/A'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#94A3B8]">Last Provider Error</span>
              <span className="max-w-[240px] truncate text-amber-400">
                {health?.marketDataProvider?.lastError || 'None'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
