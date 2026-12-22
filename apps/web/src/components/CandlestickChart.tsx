import { CandleDto } from '@visionx/shared';
import {
  CandlestickData,
  ColorType,
  HistogramData,
  IChartApi,
  ISeriesApi,
  Time,
  createChart,
} from 'lightweight-charts';
import { memo, useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme-context';
import { GlassPanel } from './GlassPrimitives';

interface CandlestickChartProps {
  symbol: string;
  interval: string;
  onIntervalChange: (interval: string) => void;
  candles: CandleDto[];
  isLoading: boolean;
}

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

function resolveChartHeight(): number {
  if (typeof window === 'undefined') return 380;
  if (window.innerWidth < 640) return 300;
  if (window.innerWidth >= 1536) return 440;
  return 380;
}

export const CandlestickChart = memo(function CandlestickChart({
  symbol,
  interval,
  onIntervalChange,
  candles,
  isLoading,
}: CandlestickChartProps) {
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const lastFittedKeyRef = useRef<string | null>(null);
  const lastWidthRef = useRef<number>(0);
  const lastHeightRef = useRef<number>(resolveChartHeight());
  const lastRenderedRef = useRef<{
    symbol: string;
    interval: string;
    count: number;
    firstTime: number;
    lastTime: number;
  } | null>(null);

  useEffect(() => {
    lastFittedKeyRef.current = null;
    lastRenderedRef.current = null;
  }, [symbol, interval]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialWidth = el.clientWidth > 0 ? el.clientWidth : 600;
    lastWidthRef.current = initialWidth;
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#9CA3AF',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(107, 114, 128, 0.14)' },
        horzLines: { color: 'rgba(107, 114, 128, 0.14)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(249, 250, 251, 0.35)', labelBackgroundColor: '#1F2937' },
        horzLine: { color: 'rgba(249, 250, 251, 0.35)', labelBackgroundColor: '#1F2937' },
      },
      rightPriceScale: {
        borderColor: '#1F2937',
        autoScale: true,
        minimumWidth: 68,
      },
      timeScale: {
        borderColor: '#1F2937',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
      },
      width: initialWidth,
      height: resolveChartHeight(),
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#10B981',
      downColor: '#F6465D',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#F6465D',
    });

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      const targetH = resolveChartHeight();
      if (w > 0 && (w !== lastWidthRef.current || targetH !== lastHeightRef.current)) {
        lastWidthRef.current = w;
        lastHeightRef.current = targetH;
        chart.applyOptions({ width: w, height: targetH });
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.applyOptions({
      layout: { textColor: '#9CA3AF' },
      grid: {
        vertLines: { color: 'rgba(107, 114, 128, 0.14)' },
        horzLines: { color: 'rgba(107, 114, 128, 0.14)' },
      },
      rightPriceScale: { borderColor: '#1F2937' },
      timeScale: { borderColor: '#1F2937' },
    });
  }, [isDark]);

  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current) return;
    if (candles.length === 0) {
      candleSeriesRef.current.setData([]);
      volumeSeriesRef.current.setData([]);
      lastRenderedRef.current = null;
      return;
    }

    const first = candles[0];
    const last = candles[candles.length - 1];
    const prevMeta = lastRenderedRef.current;

    const canDeltaUpdate =
      prevMeta !== null &&
      prevMeta.symbol === symbol &&
      prevMeta.interval === interval &&
      first.time === prevMeta.firstTime &&
      ((candles.length === prevMeta.count && last.time === prevMeta.lastTime) ||
        (candles.length === prevMeta.count + 1 &&
          candles[candles.length - 2]?.time === prevMeta.lastTime));

    if (canDeltaUpdate) {
      candleSeriesRef.current.update({
        time: last.time as Time,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
      });
      volumeSeriesRef.current.update({
        time: last.time as Time,
        value: last.volume,
        color:
          last.close >= last.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)',
      });
      lastRenderedRef.current = {
        symbol,
        interval,
        count: candles.length,
        firstTime: first.time,
        lastTime: last.time,
      };
      return;
    }

    const candleData: CandlestickData[] = candles.map((c) => ({
      time: c.time as Time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }));

    const volumeData: HistogramData[] = candles.map((c) => ({
      time: c.time as Time,
      value: c.volume,
      color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)',
    }));

    candleSeriesRef.current.setData(candleData);
    volumeSeriesRef.current.setData(volumeData);
    lastRenderedRef.current = {
      symbol,
      interval,
      count: candles.length,
      firstTime: first.time,
      lastTime: last.time,
    };

    const fitKey = `${symbol}:${interval}`;
    if (lastFittedKeyRef.current !== fitKey) {
      chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
      chartRef.current?.timeScale().fitContent();
      lastFittedKeyRef.current = fitKey;
    }
  }, [candles, interval, symbol]);

  return (
    <GlassPanel className="flex flex-col overflow-hidden rounded-lg border border-[#1F2937] bg-[#101522]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] px-3.5 py-2">
        <span className="font-mono text-xs font-bold text-[#F9FAFB]">{symbol}</span>

        {/* Timeframe selector */}
        <div className="flex items-center gap-0.5 rounded-md border border-[#1F2937] bg-[#050814] p-0.5">
          {INTERVALS.map((tf) => {
            const active = interval === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onIntervalChange(tf)}
                className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#1F2937] text-[#F9FAFB]'
                    : 'text-[#6B7280] hover:text-[#F9FAFB]'
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>
      </div>

      {/* Responsive fixed-tier Candlestick Body (prevents ResizeObserver feedback loops) */}
      <div className="relative h-[300px] w-full overflow-hidden sm:h-[380px] 2xl:h-[440px]">
        {isLoading && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#101522]/90 font-mono text-xs text-[#9CA3AF]">
            Loading market candlesticks...
          </div>
        )}
        {!isLoading && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#101522]/95 px-6 text-center font-mono text-xs text-[#9CA3AF]">
            Awaiting candle bars for {symbol}.
          </div>
        )}
        <div ref={containerRef} className="h-[300px] w-full sm:h-[380px] 2xl:h-[440px]" />
      </div>
    </GlassPanel>
  );
});
