import { createChart } from 'lightweight-charts';
import { useEffect, useRef, useState } from 'react';
import { marketService } from '../services/marketService.js';

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'];
const INTERVAL_SEC = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export function TradingChart({ symbol = 'BTC/USDT', latestPrice }) {
  const containerRef = useRef(null);
  const seriesRef = useRef(null);
  const activeCandleRef = useRef(null);
  const [interval, setIntervalState] = useState('1m');
  const [meta, setMeta] = useState({ source: 'unavailable', isStale: false, unavailable: false });
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { color: '#131722' },
        textColor: '#94A3B8',
      },
      grid: {
        vertLines: { color: '#1F2633' },
        horzLines: { color: '#1F2633' },
      },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: '#262D3A' },
      timeScale: { borderColor: '#262D3A', timeVisible: true },
      width: containerRef.current.clientWidth || 640,
      height: 360,
    });

    const candlestickSeries = chart.addCandlestickSeries({
      upColor: '#16C784',
      downColor: '#EA3943',
      borderUpColor: '#16C784',
      borderDownColor: '#EA3943',
      wickUpColor: '#16C784',
      wickDownColor: '#EA3943',
    });

    seriesRef.current = candlestickSeries;

    const observer = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      seriesRef.current = null;
      activeCandleRef.current = null;
      chart.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setEmpty(false);
    marketService
      .getCandles(symbol, interval, 120)
      .then((res) => {
        if (cancelled || !seriesRef.current) return;
        const candles = res?.candles || [];
        seriesRef.current.setData(candles);
        activeCandleRef.current = candles.length > 0 ? { ...candles[candles.length - 1] } : null;
        setEmpty(candles.length === 0 || Boolean(res?.unavailable));
        setMeta({
          source: res?.source || 'unavailable',
          isStale: Boolean(res?.isStale),
          unavailable: Boolean(res?.unavailable),
        });
      })
      .catch(() => {
        if (cancelled || !seriesRef.current) return;
        setEmpty(true);
        setMeta({ source: 'unavailable', isStale: false, unavailable: true });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol, interval]);

  useEffect(() => {
    if (!latestPrice || !seriesRef.current) return;
    const last = Number(latestPrice);
    if (!Number.isFinite(last) || last <= 0) return;
    const stepSec = INTERVAL_SEC[interval] || 60;
    const bucket = Math.floor(Date.now() / 1000 / stepSec) * stepSec;
    const prev = activeCandleRef.current;
    if (!prev || prev.time > bucket) return;

    const nextCandle =
      prev.time === bucket
        ? {
            time: bucket,
            open: prev.open,
            high: Math.max(prev.high, last),
            low: Math.min(prev.low, last),
            close: last,
          }
        : {
            time: bucket,
            open: prev.close,
            high: Math.max(prev.close, last),
            low: Math.min(prev.close, last),
            close: last,
          };

    try {
      seriesRef.current.update(nextCandle);
      activeCandleRef.current = nextCandle;
    } catch {
      // Ignore transient mismatch during timeframe switch
    }
  }, [latestPrice, interval]);

  const badgeText = meta.unavailable
    ? 'Market data unavailable'
    : meta.isStale
      ? 'Cached / Stale'
      : `Live (${meta.source})`;

  return (
    <div className="cx-panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-[#F1F5F9]">{symbol}</span>
          <span
            className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
              meta.unavailable
                ? 'bg-[#EA3943]/15 text-[#EA3943]'
                : meta.isStale
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'bg-[#3B82F6]/15 text-[#3B82F6]'
            }`}
          >
            {badgeText}
          </span>
          {loading && <span className="font-mono text-[10px] text-[#94A3B8]">Loading...</span>}
        </div>

        <div className="flex items-center gap-1 rounded-md border border-[#262D3A] bg-[#0B0E11] p-1">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setIntervalState(tf)}
              className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition ${
                interval === tf
                  ? 'bg-[#3B82F6] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[360px] w-full overflow-hidden rounded-md border border-[#262D3A] bg-[#131722]">
        <div ref={containerRef} className="h-[360px] w-full" />
        {empty && !loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#131722]/90 font-mono text-xs text-[#94A3B8]">
            Market data unavailable — N/A
          </div>
        )}
      </div>
    </div>
  );
}
