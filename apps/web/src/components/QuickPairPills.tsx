import { MarketTickerDto, TradingPairDto } from '@visionx/shared';
import { memo, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  formatPriceWithPrecision,
  resolveQuotePrecision,
} from '../lib/exchange-api';

export type PriceFlashDirection = 'up' | 'down' | 'none';

export function getPriceFlashDirection(
  prevPrice: string | number | null | undefined,
  nextPrice: string | number | null | undefined,
): PriceFlashDirection {
  if (
    prevPrice === null ||
    prevPrice === undefined ||
    prevPrice === '' ||
    nextPrice === null ||
    nextPrice === undefined ||
    nextPrice === ''
  ) {
    return 'none';
  }
  const prev = typeof prevPrice === 'number' ? prevPrice : Number(prevPrice);
  const next = typeof nextPrice === 'number' ? nextPrice : Number(nextPrice);
  if (!Number.isFinite(prev) || !Number.isFinite(next) || prev <= 0 || next <= 0) {
    return 'none';
  }
  if (next > prev) return 'up';
  if (next < prev) return 'down';
  return 'none';
}

interface QuickPairPillsProps {
  pairs: TradingPairDto[];
  tickers: MarketTickerDto[];
  activeSymbol: string;
  onSelectPair?: (symbol: string) => void;
}

interface FlashEntry {
  dir: 'up' | 'down';
  seq: number;
}

export const QuickPairPills = memo(function QuickPairPills({
  pairs,
  tickers,
  activeSymbol,
  onSelectPair,
}: QuickPairPillsProps) {
  const navigate = useNavigate();
  const prevPricesRef = useRef<Record<string, string>>({});
  const seqRef = useRef(0);
  const timersRef = useRef<Record<string, number>>({});
  const [flashes, setFlashes] = useState<Record<string, FlashEntry>>({});

  useEffect(() => {
    const nextFlashes: Array<{ symbol: string; dir: 'up' | 'down' }> = [];
    for (const ticker of tickers) {
      const prev = prevPricesRef.current[ticker.symbol];
      const dir = getPriceFlashDirection(prev, ticker.lastPrice);
      prevPricesRef.current[ticker.symbol] = ticker.lastPrice;
      if (dir !== 'none') {
        nextFlashes.push({ symbol: ticker.symbol, dir });
      }
    }

    if (nextFlashes.length > 0) {
      setFlashes((curr) => {
        const updated = { ...curr };
        for (const item of nextFlashes) {
          seqRef.current += 1;
          updated[item.symbol] = { dir: item.dir, seq: seqRef.current };

          const prevTimer = timersRef.current[item.symbol];
          if (prevTimer !== undefined) {
            window.clearTimeout(prevTimer);
          }
          timersRef.current[item.symbol] = window.setTimeout(() => {
            setFlashes((state) => {
              if (!state[item.symbol]) return state;
              const copy = { ...state };
              delete copy[item.symbol];
              return copy;
            });
          }, 680);
        }
        return updated;
      });
    }
  }, [tickers]);

  useEffect(() => {
    const activeTimers = timersRef.current;
    return () => {
      for (const timer of Object.values(activeTimers)) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const symbols =
    pairs.length > 0
      ? pairs.map((p) => p.symbol)
      : tickers.length > 0
        ? tickers.map((t) => t.symbol)
        : [activeSymbol];

  return (
    <div
      className="flex items-center gap-2 overflow-x-auto"
      role="navigation"
      aria-label="Quick trading pair switcher"
    >
      {symbols.map((symbol) => {
        const pair = pairs.find((p) => p.symbol === symbol);
        const ticker = tickers.find((t) => t.symbol === symbol);
        const precision = resolveQuotePrecision(pair);
        const isActive = symbol === activeSymbol;
        const pct = Number(ticker?.priceChangePercent24h ?? 0);
        const pos = pct >= 0;
        const hasValidPrice = ticker?.lastPrice && Number(ticker.lastPrice) > 0;
        const flash = flashes[symbol];

        return (
          <button
            key={symbol}
            type="button"
            onClick={() => {
              onSelectPair?.(symbol);
              navigate(`/trade/${symbol.replace('/', '-')}`);
            }}
            className={`glass-panel relative flex shrink-0 items-center gap-2.5 overflow-hidden rounded-lg px-3 py-1.5 text-left transition ${
              isActive
                ? 'border-[#F0B90B]/60 bg-[#F0B90B]/12 shadow-[0_6px_16px_-6px_rgba(240,185,11,0.28)]'
                : 'hover:border-[#F0B90B]/35'
            }`}
          >
            {flash && (
              <span
                key={`${symbol}-${flash.seq}`}
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 rounded-lg border ${
                  flash.dir === 'up' ? 'vx-flash-up' : 'vx-flash-down'
                }`}
              />
            )}

            <div className="relative z-10">
              <div className="font-mono text-xs font-bold text-[#1E2329] dark:text-[#EAECEF]">{symbol}</div>
              <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="font-semibold text-[#474D57] dark:text-[#B7BDC6]">
                  {hasValidPrice
                    ? `$${formatPriceWithPrecision(ticker?.lastPrice, precision)}`
                    : 'Loading...'}
                </span>
                {ticker && (
                  <span className={pos ? 'font-semibold text-[#0ECB81]' : 'font-semibold text-[#F6465D]'}>
                    {pos ? '+' : ''}
                    {Number(ticker.priceChangePercent24h).toFixed(2)}%
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
});
