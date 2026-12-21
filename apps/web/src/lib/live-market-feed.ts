import { useQueryClient } from '@tanstack/react-query';
import {
  CandleDto,
  CandleSeriesDto,
  MarketDataSource,
  MarketProviderId,
  MarketTickerDto,
} from '@visionx/shared';
import { useEffect, useRef, useState } from 'react';
import { exchangeApi } from './exchange-api';

export type LiveFeedMode = 'BACKEND_LIVE' | 'BROWSER_LIVE' | 'SYNTHETIC';

const INTERVAL_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

const KRAKEN_INTERVAL_MINUTES: Record<string, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};

const BINANCE_TO_SYMBOL: Record<string, string> = {
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
  SOLUSDT: 'SOL/USDT',
};

const COINBASE_TO_SYMBOL: Record<string, string> = {
  'BTC-USD': 'BTC/USDT',
  'BTC-USDT': 'BTC/USDT',
  'ETH-USD': 'ETH/USDT',
  'ETH-USDT': 'ETH/USDT',
  'SOL-USD': 'SOL/USDT',
  'SOL-USDT': 'SOL/USDT',
};

export function toBinanceSymbol(symbol: string): string {
  return symbol.replace('/', '').toUpperCase();
}

export function toCoinbaseProduct(symbol: string): string {
  const [base = 'BTC'] = symbol.toUpperCase().split('/');
  return `${base}-USD`;
}

export function toKrakenPair(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper === 'BTC/USDT') return 'XXBTZUSD';
  if (upper === 'ETH/USDT') return 'XETHZUSD';
  if (upper === 'SOL/USDT') return 'SOLUSD';
  return upper.replace('/', '');
}

const KRAKEN_WS_TO_SYMBOL: Record<string, string> = {
  'BTC/USD': 'BTC/USDT',
  'BTC/USDT': 'BTC/USDT',
  'XBT/USD': 'BTC/USDT',
  'ETH/USD': 'ETH/USDT',
  'ETH/USDT': 'ETH/USDT',
  'SOL/USD': 'SOL/USDT',
  'SOL/USDT': 'SOL/USDT',
};

export function toKrakenWsSymbol(symbol: string): string {
  const [base = 'BTC'] = symbol.toUpperCase().split('/');
  return `${base}/USD`;
}

export function parseKrakenWsTickerItem(
  item: {
    symbol?: string;
    last?: number | string;
    high?: number | string;
    low?: number | string;
    change?: number | string;
    change_pct?: number | string;
    volume?: number | string;
    vwap?: number | string;
  },
  existing?: MarketTickerDto,
  nowIso = new Date().toISOString(),
): MarketTickerDto | null {
  const pairSymbol = item.symbol ? KRAKEN_WS_TO_SYMBOL[item.symbol.toUpperCase()] : undefined;
  const last = Number(item.last);
  if (!pairSymbol || !Number.isFinite(last) || last <= 0) return null;

  const change = Number(item.change ?? 0);
  const openRaw = Number.isFinite(change) ? last - change : last;
  const open = openRaw > 0 ? openRaw : last;
  const high = Number(item.high ?? last);
  const low = Number(item.low ?? last);
  const changePct = Number(
    item.change_pct ?? (open > 0 && Number.isFinite(change) ? (change / open) * 100 : 0),
  );
  const vol = Number(item.volume ?? 0);
  const vwap = Number(item.vwap ?? last);
  const quoteVol = vol * (Number.isFinite(vwap) && vwap > 0 ? vwap : last);

  return {
    symbol: pairSymbol,
    source: MarketDataSource.EXTERNAL_REFERENCE,
    sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE WS)',
    provider: 'KRAKEN',
    isSynthetic: false,
    lastPrice: last.toFixed(2),
    openPrice24h: open.toFixed(2),
    high24h: (Number.isFinite(high) && high > 0 ? Math.max(high, last) : last).toFixed(2),
    low24h: (Number.isFinite(low) && low > 0 ? Math.min(low, last) : last).toFixed(2),
    priceChange24h: (Number.isFinite(change) ? change : 0).toFixed(2),
    priceChangePercent24h: (Number.isFinite(changePct) ? changePct : 0).toFixed(2),
    volume24h: (Number.isFinite(vol) ? vol : 0).toFixed(4),
    quoteVolume24h: (Number.isFinite(quoteVol) ? quoteVol : 0).toFixed(2),
    bestBid: existing?.bestBid ?? null,
    bestAsk: existing?.bestAsk ?? null,
    internalLastPrice: existing?.internalLastPrice ?? null,
    isStale: false,
    updatedAt: nowIso,
  };
}

export function parseKrakenWsOhlcItem(item: {
  interval_begin?: string;
  open?: number | string;
  high?: number | string;
  low?: number | string;
  close?: number | string;
  volume?: number | string;
}): CandleDto | null {
  if (!item.interval_begin) return null;
  const ms = Date.parse(item.interval_begin);
  const open = Number(item.open);
  const high = Number(item.high);
  const low = Number(item.low);
  const close = Number(item.close);
  const volume = Number(item.volume ?? 0);
  if (
    !Number.isFinite(ms) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    close <= 0
  ) {
    return null;
  }
  return {
    time: Math.floor(ms / 1000),
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
  };
}

export function parseBinanceTickerItem(
  item: {
    symbol?: string;
    lastPrice?: string;
    openPrice?: string;
    highPrice?: string;
    lowPrice?: string;
    priceChange?: string;
    priceChangePercent?: string;
    volume?: string;
    quoteVolume?: string;
  },
  existing?: MarketTickerDto,
  nowIso = new Date().toISOString(),
): MarketTickerDto | null {
  const pairSymbol = item.symbol ? BINANCE_TO_SYMBOL[item.symbol.toUpperCase()] : undefined;
  const last = Number(item.lastPrice);
  if (!pairSymbol || !Number.isFinite(last) || last <= 0) return null;

  const open = Number(item.openPrice ?? last);
  const high = Number(item.highPrice ?? last);
  const low = Number(item.lowPrice ?? last);
  const change = Number(item.priceChange ?? last - open);
  const changePct = Number(item.priceChangePercent ?? (open > 0 ? ((last - open) / open) * 100 : 0));
  const vol = Number(item.volume ?? 0);
  const quoteVol = Number(item.quoteVolume ?? vol * last);

  return {
    symbol: pairSymbol,
    source: MarketDataSource.EXTERNAL_REFERENCE,
    sourceLabel: 'EXTERNAL_REFERENCE (BINANCE_VISION · LIVE)',
    provider: 'BINANCE_VISION',
    isSynthetic: false,
    lastPrice: last.toFixed(2),
    openPrice24h: (Number.isFinite(open) && open > 0 ? open : last).toFixed(2),
    high24h: (Number.isFinite(high) && high > 0 ? Math.max(high, last) : last).toFixed(2),
    low24h: (Number.isFinite(low) && low > 0 ? Math.min(low, last) : last).toFixed(2),
    priceChange24h: (Number.isFinite(change) ? change : 0).toFixed(2),
    priceChangePercent24h: (Number.isFinite(changePct) ? changePct : 0).toFixed(2),
    volume24h: (Number.isFinite(vol) ? vol : 0).toFixed(4),
    quoteVolume24h: (Number.isFinite(quoteVol) ? quoteVol : 0).toFixed(2),
    bestBid: existing?.bestBid ?? null,
    bestAsk: existing?.bestAsk ?? null,
    internalLastPrice: existing?.internalLastPrice ?? null,
    isStale: false,
    updatedAt: nowIso,
  };
}

export function parseBinanceKlines(
  raw: Array<[number, string, string, string, string, string]>,
): CandleDto[] {
  return raw
    .filter((k) => Array.isArray(k) && k.length >= 6)
    .map((k) => ({
      time: Math.floor(Number(k[0]) / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }))
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.time - b.time);
}

export function parseCoinbaseCandles(
  raw: Array<[number, number, number, number, number, number]>,
  interval: string,
): CandleDto[] {
  const sorted = raw
    .filter((c) => Array.isArray(c) && c.length >= 6)
    .map((c) => ({
      time: Number(c[0]),
      low: Number(c[1]),
      high: Number(c[2]),
      open: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]),
    }))
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.time - b.time);

  if (interval !== '4h') return sorted;

  const buckets = new Map<number, CandleDto>();
  for (const c of sorted) {
    const bucket = Math.floor(c.time / 14400) * 14400;
    const prev = buckets.get(bucket);
    if (!prev) {
      buckets.set(bucket, { ...c, time: bucket });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function mergeLivePriceIntoCandles(
  candles: CandleDto[],
  interval: string,
  price: number,
  nowMs = Date.now(),
): CandleDto[] {
  if (!Number.isFinite(price) || price <= 0 || candles.length === 0) return candles;
  const sec = INTERVAL_SECONDS[interval] ?? 900;
  const bucketTime = Math.floor(Math.floor(nowMs / 1000) / sec) * sec;
  const next = [...candles];
  const last = next[next.length - 1];

  if (bucketTime > last.time) {
    next.push({
      time: bucketTime,
      open: last.close,
      high: Math.max(last.close, price),
      low: Math.min(last.close, price),
      close: price,
      volume: 0,
    });
    if (next.length > 200) next.shift();
  } else {
    next[next.length - 1] = {
      ...last,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
      close: price,
    };
  }
  return next;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export function useLiveExternalMarket(opts: {
  symbols: string[];
  activeSymbol?: string;
  interval?: string;
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const [feedMode, setFeedMode] = useState<LiveFeedMode>('SYNTHETIC');
  const [activeProvider, setActiveProvider] = useState<MarketProviderId>('SYNTHETIC');
  const lastSyncRef = useRef<Record<string, { time: number; price: number }>>({});
  const symbolsKey = opts.symbols.join(',');

  useEffect(() => {
    if (opts.enabled === false || opts.symbols.length === 0) return;

    let cancelled = false;
    let binanceWs: WebSocket | null = null;
    let coinbaseWs: WebSocket | null = null;
    let krakenWs: WebSocket | null = null;
    let wsStreaming = false;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const pushTickerAndMaybeSync = (ticker: MarketTickerDto) => {
      queryClient.setQueryData<MarketTickerDto[]>(['tickers'], (prev) => {
        if (!prev || prev.length === 0) return [ticker];
        const idx = prev.findIndex((t) => t.symbol === ticker.symbol);
        if (idx === -1) return [...prev, ticker];
        const current = prev[idx];
        // Coalesce identical sub-second frames to avoid unnecessary React renders
        if (
          current.lastPrice === ticker.lastPrice &&
          current.provider === ticker.provider &&
          !current.isSynthetic &&
          Date.now() - Date.parse(current.updatedAt) < 1000
        ) {
          return prev;
        }
        const next = [...prev];
        next[idx] = {
          ...ticker,
          bestBid: current.bestBid,
          bestAsk: current.bestAsk,
          internalLastPrice: current.internalLastPrice,
        };
        return next;
      });

      if (opts.activeSymbol && opts.interval && ticker.symbol === opts.activeSymbol) {
        const priceNum = Number(ticker.lastPrice);
        queryClient.setQueryData<CandleSeriesDto>(
          ['candles', opts.activeSymbol, opts.interval],
          (prev) => {
            if (!prev || prev.candles.length === 0) return prev;
            const lastBar = prev.candles[prev.candles.length - 1];
            // Do not merge live ticks onto an off-scale synthetic baseline before anchored/OHLC bars load
            if (
              prev.isSynthetic &&
              Math.abs(lastBar.close - priceNum) / Math.max(priceNum, 1) > 0.05
            ) {
              return prev;
            }
            const sec = INTERVAL_SECONDS[opts.interval!] ?? 900;
            const currentBucket = Math.floor(Math.floor(Date.now() / 1000) / sec) * sec;
            if (lastBar.close === priceNum && lastBar.time === currentBucket) {
              return prev;
            }
            return {
              ...prev,
              source: MarketDataSource.EXTERNAL_REFERENCE,
              provider: ticker.provider ?? 'BINANCE_VISION',
              sourceLabel: ticker.sourceLabel,
              isSynthetic: false,
              candles: mergeLivePriceIntoCandles(prev.candles, opts.interval!, priceNum),
            };
          },
        );
      }

      const lastNum = Number(ticker.lastPrice);
      const prevSync = lastSyncRef.current[ticker.symbol];
      const now = Date.now();
      const shifted =
        !prevSync ||
        Math.abs(lastNum - prevSync.price) / Math.max(prevSync.price, 1) >= 0.0015;

      if (
        Number.isFinite(lastNum) &&
        lastNum > 0 &&
        ticker.provider &&
        ticker.provider !== 'SYNTHETIC' &&
        (!prevSync || now - prevSync.time >= 4000 || shifted)
      ) {
        lastSyncRef.current[ticker.symbol] = { time: now, price: lastNum };
        const needsCandleRealign =
          !prevSync ||
          Math.abs(lastNum - prevSync.price) / Math.max(prevSync.price, 1) > 0.05;
        void exchangeApi
          .syncReferenceAnchor({
            symbol: ticker.symbol,
            provider: ticker.provider,
            lastPrice: lastNum,
            openPrice24h: Number(ticker.openPrice24h) || undefined,
            high24h: Number(ticker.high24h) || undefined,
            low24h: Number(ticker.low24h) || undefined,
            volume24h: Number(ticker.volume24h) || undefined,
            quoteVolume24h: Number(ticker.quoteVolume24h) || undefined,
          })
          .then((res) => {
            if (res.synced && needsCandleRealign && !cancelled) {
              const currentSeries = opts.interval
                ? queryClient.getQueryData<CandleSeriesDto>([
                    'candles',
                    ticker.symbol,
                    opts.interval,
                  ])
                : undefined;
              if (currentSeries?.isSynthetic) {
                void queryClient.invalidateQueries({
                  queryKey: ['candles', ticker.symbol],
                });
              }
            }
          })
          .catch(() => {
            // Optional dev-only sync; silently ignore when disabled or offline
          });
      }
    };

    const loadCandlesFromBrowser = async (symbol: string, interval: string) => {
      const binSym = toBinanceSymbol(symbol);
      try {
        const raw = await fetchJsonWithTimeout<
          Array<[number, string, string, string, string, string]>
        >(`https://data-api.binance.vision/api/v3/klines?symbol=${binSym}&interval=${interval}&limit=180`);
        const candles = parseBinanceKlines(raw);
        if (candles.length > 0 && !cancelled) {
          queryClient.setQueryData<CandleSeriesDto>(['candles', symbol, interval], {
            symbol,
            interval,
            source: MarketDataSource.EXTERNAL_REFERENCE,
            provider: 'BINANCE_VISION',
            sourceLabel: 'EXTERNAL_REFERENCE (BINANCE_VISION · LIVE)',
            isSynthetic: false,
            candles,
          });
          return;
        }
      } catch {
        // Fall through to Coinbase
      }

      try {
        const product = toCoinbaseProduct(symbol);
        const gran = interval === '4h' ? 3600 : (INTERVAL_SECONDS[interval] ?? 900);
        const raw = await fetchJsonWithTimeout<
          Array<[number, number, number, number, number, number]>
        >(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=${gran}`);
        const candles = parseCoinbaseCandles(raw, interval);
        if (candles.length > 0 && !cancelled) {
          queryClient.setQueryData<CandleSeriesDto>(['candles', symbol, interval], {
            symbol,
            interval,
            source: MarketDataSource.EXTERNAL_REFERENCE,
            provider: 'COINBASE',
            sourceLabel: 'EXTERNAL_REFERENCE (COINBASE · LIVE)',
            isSynthetic: false,
            candles,
          });
          return;
        }
      } catch {
        // Fall through to Kraken
      }

      try {
        const pair = toKrakenPair(symbol);
        const krInt = KRAKEN_INTERVAL_MINUTES[interval] ?? 15;
        const json = await fetchJsonWithTimeout<{
          error?: string[];
          result?: Record<string, unknown>;
        }>(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${krInt}`);
        const entry = json.result
          ? Object.entries(json.result).find(([k, v]) => k !== 'last' && Array.isArray(v))
          : undefined;
        if (entry && Array.isArray(entry[1])) {
          const candles = (
            entry[1] as Array<[number, string, string, string, string, string, string]>
          )
            .map((r) => ({
              time: Number(r[0]),
              open: Number(r[1]),
              high: Number(r[2]),
              low: Number(r[3]),
              close: Number(r[4]),
              volume: Number(r[6] ?? 0),
            }))
            .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
            .sort((a, b) => a.time - b.time)
            .slice(-180);

          if (candles.length > 0 && !cancelled) {
            queryClient.setQueryData<CandleSeriesDto>(['candles', symbol, interval], {
              symbol,
              interval,
              source: MarketDataSource.EXTERNAL_REFERENCE,
              provider: 'KRAKEN',
              sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE)',
              isSynthetic: false,
              candles,
            });
          }
        }
      } catch {
        // Keep backend candles if offline
      }
    };

    const refreshFromBrowser = async () => {
      const existingTickers = queryClient.getQueryData<MarketTickerDto[]>(['tickers']) ?? [];
      const backendAlreadyLive =
        existingTickers.length > 0 &&
        existingTickers.every(
          (t) =>
            !t.isSynthetic &&
            t.provider !== 'SYNTHETIC' &&
            !t.sourceLabel.includes('LIVE BROWSER') &&
            !t.sourceLabel.includes('· LIVE'),
        );

      if (backendAlreadyLive) {
        if (!cancelled) {
          setFeedMode('BACKEND_LIVE');
          setActiveProvider(existingTickers[0]?.provider ?? 'BINANCE_PUBLIC');
        }
        return;
      }

      // 1. Try Binance Vision REST
      try {
        const encoded = encodeURIComponent(
          JSON.stringify(opts.symbols.map((s) => toBinanceSymbol(s))),
        );
        const rows = await fetchJsonWithTimeout<
          Array<{
            symbol?: string;
            lastPrice?: string;
            openPrice?: string;
            highPrice?: string;
            lowPrice?: string;
            priceChange?: string;
            priceChangePercent?: string;
            volume?: string;
            quoteVolume?: string;
          }>
        >(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encoded}`);

        if (Array.isArray(rows) && rows.length > 0 && !cancelled) {
          let updated = 0;
          for (const row of rows) {
            const pairSym = row.symbol ? BINANCE_TO_SYMBOL[row.symbol.toUpperCase()] : undefined;
            const prev = existingTickers.find((t) => t.symbol === pairSym);
            const dto = parseBinanceTickerItem(row, prev);
            if (dto) {
              pushTickerAndMaybeSync(dto);
              updated += 1;
            }
          }
          if (updated > 0) {
            setFeedMode('BROWSER_LIVE');
            setActiveProvider('BINANCE_VISION');
            if (opts.activeSymbol && opts.interval) {
              void loadCandlesFromBrowser(opts.activeSymbol, opts.interval);
            }
            return;
          }
        }
      } catch {
        // Fall through to Coinbase
      }

      // 2. Try Coinbase REST
      try {
        const results = await Promise.allSettled(
          opts.symbols.map(async (sym) => {
            const product = toCoinbaseProduct(sym);
            const [stats, tick] = await Promise.all([
              fetchJsonWithTimeout<{
                open?: string;
                high?: string;
                low?: string;
                last?: string;
                volume?: string;
              }>(`https://api.exchange.coinbase.com/products/${product}/stats`),
              fetchJsonWithTimeout<{ price?: string; volume?: string }>(
                `https://api.exchange.coinbase.com/products/${product}/ticker`,
              ).catch(() => null),
            ]);
            const last = Number(tick?.price ?? stats?.last);
            const open = Number(stats?.open ?? last);
            const high = Number(stats?.high ?? last);
            const low = Number(stats?.low ?? last);
            const vol = Number(stats?.volume ?? tick?.volume ?? 0);
            if (!Number.isFinite(last) || last <= 0) return null;
            const change = last - open;
            const changePct = open > 0 ? (change / open) * 100 : 0;
            const prev = existingTickers.find((t) => t.symbol === sym);
            const dto: MarketTickerDto = {
              symbol: sym,
              source: MarketDataSource.EXTERNAL_REFERENCE,
              sourceLabel: 'EXTERNAL_REFERENCE (COINBASE · LIVE)',
              provider: 'COINBASE',
              isSynthetic: false,
              lastPrice: last.toFixed(2),
              openPrice24h: open.toFixed(2),
              high24h: Math.max(high, last).toFixed(2),
              low24h: Math.min(low, last).toFixed(2),
              priceChange24h: change.toFixed(2),
              priceChangePercent24h: changePct.toFixed(2),
              volume24h: vol.toFixed(4),
              quoteVolume24h: (vol * last).toFixed(2),
              bestBid: prev?.bestBid ?? null,
              bestAsk: prev?.bestAsk ?? null,
              internalLastPrice: prev?.internalLastPrice ?? null,
              isStale: false,
              updatedAt: new Date().toISOString(),
            };
            return dto;
          }),
        );

        let updated = 0;
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value && !cancelled) {
            pushTickerAndMaybeSync(r.value);
            updated += 1;
          }
        }
        if (updated > 0 && !cancelled) {
          setFeedMode('BROWSER_LIVE');
          setActiveProvider('COINBASE');
          if (opts.activeSymbol && opts.interval) {
            void loadCandlesFromBrowser(opts.activeSymbol, opts.interval);
          }
          return;
        }
      } catch {
        // Fall through to Kraken / Synthetic
      }

      // 3. Try Kraken REST
      try {
        const results = await Promise.allSettled(
          opts.symbols.map(async (sym) => {
            const pair = toKrakenPair(sym);
            const json = await fetchJsonWithTimeout<{
              error?: string[];
              result?: Record<
                string,
                {
                  c?: [string, string];
                  o?: string;
                  h?: [string, string];
                  l?: [string, string];
                  v?: [string, string];
                }
              >;
            }>(`https://api.kraken.com/0/public/Ticker?pair=${pair}`);
            const entry = json.result ? Object.values(json.result)[0] : undefined;
            const last = Number(entry?.c?.[0]);
            if (!Number.isFinite(last) || last <= 0) return null;
            const open = Number(entry?.o ?? last);
            const high = Number(entry?.h?.[1] ?? last);
            const low = Number(entry?.l?.[1] ?? last);
            const vol = Number(entry?.v?.[1] ?? 0);
            const change = last - open;
            const changePct = open > 0 ? (change / open) * 100 : 0;
            const prev = existingTickers.find((t) => t.symbol === sym);
            const dto: MarketTickerDto = {
              symbol: sym,
              source: MarketDataSource.EXTERNAL_REFERENCE,
              sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE)',
              provider: 'KRAKEN',
              isSynthetic: false,
              lastPrice: last.toFixed(2),
              openPrice24h: open.toFixed(2),
              high24h: Math.max(high, last).toFixed(2),
              low24h: Math.min(low, last).toFixed(2),
              priceChange24h: change.toFixed(2),
              priceChangePercent24h: changePct.toFixed(2),
              volume24h: vol.toFixed(4),
              quoteVolume24h: (vol * last).toFixed(2),
              bestBid: prev?.bestBid ?? null,
              bestAsk: prev?.bestAsk ?? null,
              internalLastPrice: prev?.internalLastPrice ?? null,
              isStale: false,
              updatedAt: new Date().toISOString(),
            };
            return dto;
          }),
        );

        let updated = 0;
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value && !cancelled) {
            pushTickerAndMaybeSync(r.value);
            updated += 1;
          }
        }
        if (updated > 0 && !cancelled) {
          setFeedMode('BROWSER_LIVE');
          setActiveProvider('KRAKEN');
          if (opts.activeSymbol && opts.interval) {
            void loadCandlesFromBrowser(opts.activeSymbol, opts.interval);
          }
          return;
        }
      } catch {
        // Offline in browser too
      }

      if (!cancelled) {
        setFeedMode('SYNTHETIC');
        setActiveProvider('SYNTHETIC');
      }
    };

    const connectKrakenWebSocket = () => {
      if (cancelled || krakenWs) return;
      try {
        krakenWs = new WebSocket('wss://ws.kraken.com/v2');
        krakenWs.onopen = () => {
          wsStreaming = true;
          krakenWs?.send(
            JSON.stringify({
              method: 'subscribe',
              params: {
                channel: 'ticker',
                symbol: opts.symbols.map((s) => toKrakenWsSymbol(s)),
                event_trigger: 'trades',
              },
            }),
          );
          if (opts.activeSymbol && opts.interval) {
            krakenWs?.send(
              JSON.stringify({
                method: 'subscribe',
                params: {
                  channel: 'ohlc',
                  symbol: [toKrakenWsSymbol(opts.activeSymbol)],
                  interval: KRAKEN_INTERVAL_MINUTES[opts.interval] ?? 15,
                  snapshot: true,
                },
              }),
            );
          }
        };
        krakenWs.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              channel?: string;
              type?: string;
              data?: Array<{
                symbol?: string;
                last?: number | string;
                high?: number | string;
                low?: number | string;
                change?: number | string;
                change_pct?: number | string;
                volume?: number | string;
                vwap?: number | string;
                interval_begin?: string;
                open?: number | string;
                close?: number | string;
              }>;
            };
            if (!Array.isArray(msg.data)) return;

            if (msg.channel === 'ohlc' && opts.activeSymbol && opts.interval) {
              const targetSym = opts.activeSymbol;
              const targetInterval = opts.interval;
              const incomingBars = msg.data
                .filter((row) =>
                  row.symbol ? KRAKEN_WS_TO_SYMBOL[row.symbol.toUpperCase()] === targetSym : false,
                )
                .map((row) => parseKrakenWsOhlcItem(row))
                .filter((b): b is CandleDto => b !== null);

              if (incomingBars.length > 0 && !cancelled) {
                queryClient.setQueryData<CandleSeriesDto>(
                  ['candles', targetSym, targetInterval],
                  (prev) => {
                    const existing = prev?.candles ?? [];
                    const merged = new Map<number, CandleDto>();
                    // Only merge into previous candles if not migrating away from off-scale synthetic
                    const latestIncoming = incomingBars[incomingBars.length - 1];
                    const scaleDiverged =
                      existing.length > 0 &&
                      Boolean(prev?.isSynthetic) &&
                      Math.abs(existing[existing.length - 1].close - latestIncoming.close) /
                        Math.max(latestIncoming.close, 1) >
                        0.05;
                    if (!scaleDiverged) {
                      for (const c of existing) merged.set(c.time, c);
                    }
                    for (const c of incomingBars) merged.set(c.time, c);
                    const sorted = Array.from(merged.values())
                      .sort((a, b) => a.time - b.time)
                      .slice(-200);
                    return {
                      symbol: targetSym,
                      interval: targetInterval,
                      source: MarketDataSource.EXTERNAL_REFERENCE,
                      provider: 'KRAKEN',
                      sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE WS)',
                      isSynthetic: false,
                      candles: sorted,
                    };
                  },
                );
              }
              return;
            }

            if (msg.channel !== 'ticker') return;
            const prev = queryClient.getQueryData<MarketTickerDto[]>(['tickers']) ?? [];
            let pushed = false;
            for (const row of msg.data) {
              const pairSym = row.symbol ? KRAKEN_WS_TO_SYMBOL[row.symbol.toUpperCase()] : undefined;
              const dto = parseKrakenWsTickerItem(
                row,
                prev.find((t) => t.symbol === pairSym),
              );
              if (dto && !cancelled) {
                pushTickerAndMaybeSync(dto);
                pushed = true;
              }
            }
            if (pushed && !cancelled) {
              wsStreaming = true;
              setFeedMode('BROWSER_LIVE');
              setActiveProvider('KRAKEN');
            }
          } catch {
            // Ignore malformed WS frame
          }
        };
        krakenWs.onerror = () => {
          krakenWs?.close();
        };
        krakenWs.onclose = () => {
          krakenWs = null;
          wsStreaming = false;
          if (!cancelled && reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connectKrakenWebSocket();
            }, 4000);
          }
        };
      } catch {
        krakenWs = null;
      }
    };

    const connectLiveWebSocket = () => {
      const streams = opts.symbols.map((s) => `${toBinanceSymbol(s).toLowerCase()}@ticker`).join('/');
      try {
        binanceWs = new WebSocket(`wss://data-api.binance.vision/stream?streams=${streams}`);
  const binanceOpenTimer = window.setTimeout(() => {
          if (binanceWs && binanceWs.readyState === WebSocket.CONNECTING) {
            binanceWs.close();
          }
        }, 2500);
        binanceWs.onopen = () => {
          window.clearTimeout(binanceOpenTimer);
          wsStreaming = true;
        };
        binanceWs.onmessage = (event) => {
          try {
            const parsed = JSON.parse(String(event.data)) as {
              data?: {
                s?: string;
                c?: string;
                o?: string;
                h?: string;
                l?: string;
                p?: string;
                P?: string;
                v?: string;
                q?: string;
              };
            };
            const d = parsed.data;
            if (!d?.s || !d.c) return;
            const prev = queryClient.getQueryData<MarketTickerDto[]>(['tickers']) ?? [];
            const pairSym = BINANCE_TO_SYMBOL[d.s.toUpperCase()];
            const dto = parseBinanceTickerItem(
              {
                symbol: d.s,
                lastPrice: d.c,
                openPrice: d.o,
                highPrice: d.h,
                lowPrice: d.l,
                priceChange: d.p,
                priceChangePercent: d.P,
                volume: d.v,
                quoteVolume: d.q,
              },
              prev.find((t) => t.symbol === pairSym),
            );
            if (dto && !cancelled) {
              wsStreaming = true;
              setFeedMode('BROWSER_LIVE');
              setActiveProvider('BINANCE_VISION');
              pushTickerAndMaybeSync(dto);
            }
          } catch {
            // Ignore malformed WS frame
          }
        };
        binanceWs.onerror = () => {
          window.clearTimeout(binanceOpenTimer);
          binanceWs?.close();
        };
        binanceWs.onclose = () => {
          window.clearTimeout(binanceOpenTimer);
          wsStreaming = false;
          if (cancelled || coinbaseWs) return;
          // Fallback to Coinbase live WS -> Kraken WS v2 if blocked
          try {
            coinbaseWs = new WebSocket('wss://ws-feed.exchange.coinbase.com');
            const coinbaseOpenTimer = window.setTimeout(() => {
              if (coinbaseWs && coinbaseWs.readyState === WebSocket.CONNECTING) {
                coinbaseWs.close();
              }
            }, 2500);
            coinbaseWs.onopen = () => {
              window.clearTimeout(coinbaseOpenTimer);
              wsStreaming = true;
              coinbaseWs?.send(
                JSON.stringify({
                  type: 'subscribe',
                  product_ids: opts.symbols.map((s) => toCoinbaseProduct(s)),
                  channels: ['ticker'],
                }),
              );
            };
            coinbaseWs.onmessage = (event) => {
              try {
                const msg = JSON.parse(String(event.data)) as {
                  type?: string;
                  product_id?: string;
                  price?: string;
                  open_24h?: string;
                  high_24h?: string;
                  low_24h?: string;
                  volume_24h?: string;
                };
                if (msg.type !== 'ticker' || !msg.product_id || !msg.price) return;
                const pairSym = COINBASE_TO_SYMBOL[msg.product_id.toUpperCase()];
                const last = Number(msg.price);
                if (!pairSym || !Number.isFinite(last) || last <= 0) return;
                const open = Number(msg.open_24h ?? last);
                const high = Number(msg.high_24h ?? last);
                const low = Number(msg.low_24h ?? last);
                const vol = Number(msg.volume_24h ?? 0);
                const change = last - open;
                const changePct = open > 0 ? (change / open) * 100 : 0;
                const prev = queryClient.getQueryData<MarketTickerDto[]>(['tickers']) ?? [];
                const existing = prev.find((t) => t.symbol === pairSym);

                if (!cancelled) {
                  wsStreaming = true;
                  setFeedMode('BROWSER_LIVE');
                  setActiveProvider('COINBASE');
                  pushTickerAndMaybeSync({
                    symbol: pairSym,
                    source: MarketDataSource.EXTERNAL_REFERENCE,
                    sourceLabel: 'EXTERNAL_REFERENCE (COINBASE · LIVE)',
                    provider: 'COINBASE',
                    isSynthetic: false,
                    lastPrice: last.toFixed(2),
                    openPrice24h: open.toFixed(2),
                    high24h: Math.max(high, last).toFixed(2),
                    low24h: Math.min(low, last).toFixed(2),
                    priceChange24h: change.toFixed(2),
                    priceChangePercent24h: changePct.toFixed(2),
                    volume24h: vol.toFixed(4),
                    quoteVolume24h: (vol * last).toFixed(2),
                    bestBid: existing?.bestBid ?? null,
                    bestAsk: existing?.bestAsk ?? null,
                    internalLastPrice: existing?.internalLastPrice ?? null,
                    isStale: false,
                    updatedAt: new Date().toISOString(),
                  });
                }
              } catch {
                // Ignore malformed WS frame
              }
            };
            coinbaseWs.onerror = () => {
              window.clearTimeout(coinbaseOpenTimer);
              coinbaseWs?.close();
            };
            coinbaseWs.onclose = () => {
              window.clearTimeout(coinbaseOpenTimer);
              coinbaseWs = null;
              wsStreaming = false;
              if (!cancelled) {
                connectKrakenWebSocket();
              }
            };
          } catch {
            connectKrakenWebSocket();
          }
        };
      } catch {
        connectKrakenWebSocket();
      }
    };

    const schedulePoll = () => {
      if (cancelled) return;
      pollTimer = window.setTimeout(
        () => {
          void refreshFromBrowser().finally(() => {
            if (!cancelled) schedulePoll();
          });
        },
        wsStreaming ? 30000 : 5000,
      );
    };

    void refreshFromBrowser().finally(() => {
      if (!cancelled) schedulePoll();
    });
    connectLiveWebSocket();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      binanceWs?.close();
      coinbaseWs?.close();
      krakenWs?.close();
    };
  }, [opts.activeSymbol, opts.enabled, opts.interval, queryClient, symbolsKey]);

  return { feedMode, activeProvider };
}
