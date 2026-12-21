import {
  CandleDto,
  MarketDataSource,
  MarketProviderId,
  dec,
  divDec,
  mulDec,
  quantizeDown,
  subDec,
} from '@visionx/shared';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export const SUPPORTED_CANDLE_INTERVALS: readonly CandleInterval[] = [
  '1m',
  '5m',
  '15m',
  '1h',
  '4h',
  '1d',
];

export const INTERVAL_SECONDS: Record<CandleInterval, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export const KRAKEN_INTERVAL_MINUTES: Record<CandleInterval, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};

export interface PairPrecisionConfig {
  symbol: string;
  quotePrecision: number;
  tickSize: string;
}

export const DEFAULT_PAIR_CONFIGS: readonly PairPrecisionConfig[] = [
  { symbol: 'BTC/USDT', quotePrecision: 2, tickSize: '0.01' },
  { symbol: 'ETH/USDT', quotePrecision: 2, tickSize: '0.01' },
  { symbol: 'SOL/USDT', quotePrecision: 2, tickSize: '0.01' },
];

export const PAIR_SYNTHETIC_ANCHORS: Record<string, number> = {
  'BTC/USDT': 48820.0,
  'ETH/USDT': 2680.0,
  'SOL/USDT': 148.5,
};

export interface MarketProviderSnapshot {
  symbol: string;
  provider: MarketProviderId;
  source: MarketDataSource;
  sourceLabel: string;
  isSynthetic: boolean;
  lastPrice: string;
  openPrice24h: string;
  high24h: string;
  low24h: string;
  priceChange24h: string;
  priceChangePercent24h: string;
  volume24h: string;
  quoteVolume24h: string;
  updatedAtMs: number;
}

export interface ProviderCandlesResult {
  provider: MarketProviderId;
  source: MarketDataSource;
  sourceLabel: string;
  isSynthetic: boolean;
  candles: CandleDto[];
}

export function getProviderMeta(provider: MarketProviderId): {
  source: MarketDataSource;
  sourceLabel: string;
  isSynthetic: boolean;
} {
  if (provider === 'SYNTHETIC') {
    return {
      source: MarketDataSource.SYNTHETIC,
      sourceLabel: 'SYNTHETIC (VISIONX Simulated Feed)',
      isSynthetic: true,
    };
  }
  return {
    source: MarketDataSource.EXTERNAL_REFERENCE,
    sourceLabel: `EXTERNAL_REFERENCE (${provider})`,
    isSynthetic: false,
  };
}

export function deriveQuotePrecision(
  quotePrecision?: number | null,
  tickSize?: string | null,
): number {
  let tickDecimals = 0;
  if (tickSize) {
    const trimmed = tickSize.replace(/0+$/, '');
    const dotIdx = trimmed.indexOf('.');
    if (dotIdx >= 0) {
      tickDecimals = trimmed.length - dotIdx - 1;
    }
  }
  const configured =
    typeof quotePrecision === 'number' &&
    Number.isInteger(quotePrecision) &&
    quotePrecision >= 0 &&
    quotePrecision <= 12
      ? quotePrecision
      : 2;
  return Math.max(configured, tickDecimals);
}

export function formatDecimalToPrecision(
  value: string | number,
  precision: number,
  fallback = '0.00',
): string {
  try {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) return fallback;
    return dec(value).toFixed(precision);
  } catch {
    return fallback;
  }
}

export function quantizePriceToPair(
  value: string | number,
  config: PairPrecisionConfig,
): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return dec(0).toFixed(config.quotePrecision);
  }
  const quantized = quantizeDown(dec(num).toFixed(), config.tickSize);
  return dec(quantized).toFixed(config.quotePrecision);
}

export function normalizeCandleInterval(interval?: string): CandleInterval {
  if (interval && (SUPPORTED_CANDLE_INTERVALS as readonly string[]).includes(interval)) {
    return interval as CandleInterval;
  }
  return '15m';
}

export function normalizeAndSortCandles(candles: CandleDto[], limit?: number): CandleDto[] {
  const dedup = new Map<number, CandleDto>();
  for (const c of candles) {
    if (
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      !Number.isFinite(c.volume) ||
      c.open <= 0 ||
      c.high <= 0 ||
      c.low <= 0 ||
      c.close <= 0 ||
      c.volume < 0
    ) {
      continue;
    }
    const time = Math.floor(c.time);
    dedup.set(time, {
      time,
      open: c.open,
      high: Math.max(c.high, c.open, c.close),
      low: Math.min(c.low, c.open, c.close),
      close: c.close,
      volume: c.volume,
    });
  }

  const sorted = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
  if (limit && limit > 0 && sorted.length > limit) {
    return sorted.slice(-limit);
  }
  return sorted;
}

export function aggregateHourlyTo4hCandles(hourlyCandles: CandleDto[], limit?: number): CandleDto[] {
  const sortedHourly = normalizeAndSortCandles(hourlyCandles);
  const buckets = new Map<number, CandleDto>();

  for (const c of sortedHourly) {
    const bucketTime = Math.floor(c.time / 14400) * 14400;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return normalizeAndSortCandles(Array.from(buckets.values()), limit);
}

async function fetchJsonWithTimeout<T>(
  fetchFn: FetchLike,
  url: string,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// SYMBOL MAPPERS
// ============================================================================

export function toBinanceSymbol(symbol: string): string {
  const normalized = symbol.toUpperCase();
  if (normalized === 'BTC/USDT') return 'BTCUSDT';
  if (normalized === 'ETH/USDT') return 'ETHUSDT';
  if (normalized === 'SOL/USDT') return 'SOLUSDT';
  return normalized.replace('/', '');
}

export function toCoinbaseProductCandidates(symbol: string): string[] {
  const [base = 'BTC', quote = 'USDT'] = symbol.toUpperCase().split('/');
  const primary = `${base}-${quote}`;
  const usdFallback = `${base}-USD`;
  return primary === usdFallback ? [primary] : [primary, usdFallback];
}

export function toKrakenPairCandidates(symbol: string): string[] {
  const upper = symbol.toUpperCase();
  if (upper === 'BTC/USDT') return ['XBTUSDT', 'XXBTZUSD'];
  if (upper === 'ETH/USDT') return ['ETHUSDT', 'XETHZUSD'];
  if (upper === 'SOL/USDT') return ['SOLUSDT', 'SOLUSD'];
  const [base = 'BTC', quote = 'USDT'] = upper.split('/');
  const krakenBase = base === 'BTC' ? 'XBT' : base;
  return [`${krakenBase}${quote}`, `${krakenBase}USD`];
}

function buildExternalSnapshot(params: {
  symbol: string;
  provider: Exclude<MarketProviderId, 'SYNTHETIC'>;
  config: PairPrecisionConfig;
  last: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume?: number;
  priceChange?: number;
  priceChangePercent?: number;
  nowMs: number;
}): MarketProviderSnapshot | null {
  if (!Number.isFinite(params.last) || params.last <= 0) {
    return null;
  }

  const p = params.config.quotePrecision;
  const safeOpen = Number.isFinite(params.open) && params.open > 0 ? params.open : params.last;
  const safeHigh = Number.isFinite(params.high) && params.high > 0 ? Math.max(params.high, params.last) : params.last;
  const safeLow = Number.isFinite(params.low) && params.low > 0 ? Math.min(params.low, params.last) : params.last;
  const safeVol = Number.isFinite(params.volume) && params.volume >= 0 ? params.volume : 0;
  const safeQuoteVol =
    params.quoteVolume !== undefined && Number.isFinite(params.quoteVolume) && params.quoteVolume >= 0
      ? params.quoteVolume
      : safeVol * params.last;

  const lastStr = dec(params.last).toFixed(p);
  const openStr = dec(safeOpen).toFixed(p);

  const changeStr =
    params.priceChange !== undefined && Number.isFinite(params.priceChange)
      ? dec(params.priceChange).toFixed(p)
      : Number.isFinite(params.open) && params.open > 0
        ? dec(subDec(params.last, params.open)).toFixed(p)
        : dec(0).toFixed(p);

  const changePctStr =
    params.priceChangePercent !== undefined && Number.isFinite(params.priceChangePercent)
      ? dec(params.priceChangePercent).toFixed(2)
      : Number.isFinite(params.open) && params.open > 0
        ? dec(mulDec(divDec(subDec(params.last, params.open), params.open, 8), 100)).toFixed(2)
        : '0.00';

  const meta = getProviderMeta(params.provider);

  return {
    symbol: params.symbol,
    provider: params.provider,
    source: meta.source,
    sourceLabel: meta.sourceLabel,
    isSynthetic: false,
    lastPrice: lastStr,
    openPrice24h: openStr,
    high24h: dec(safeHigh).toFixed(p),
    low24h: dec(safeLow).toFixed(p),
    priceChange24h: changeStr,
    priceChangePercent24h: changePctStr,
    volume24h: dec(safeVol).toFixed(4),
    quoteVolume24h: dec(safeQuoteVol).toFixed(p),
    updatedAtMs: params.nowMs,
  };
}

// ============================================================================
// 1. BINANCE PUBLIC ADAPTER
// ============================================================================

const BINANCE_REST_BASES = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
] as const;

export async function fetchBinanceTickers(
  pairs: PairPrecisionConfig[],
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 4500,
): Promise<Map<string, MarketProviderSnapshot>> {
  const result = new Map<string, MarketProviderSnapshot>();
  if (pairs.length === 0) return result;

  const extToPair = new Map<string, PairPrecisionConfig>();
  for (const p of pairs) {
    extToPair.set(toBinanceSymbol(p.symbol), p);
  }

  const encoded = encodeURIComponent(JSON.stringify(Array.from(extToPair.keys())));
  let items: Array<{
    symbol: string;
    lastPrice: string;
    openPrice: string;
    highPrice: string;
    lowPrice: string;
    priceChange: string;
    priceChangePercent: string;
    volume: string;
    quoteVolume: string;
  }> | null = null;
  let lastError: unknown = null;

  for (const base of BINANCE_REST_BASES) {
    try {
      items = await fetchJsonWithTimeout<
        Array<{
          symbol: string;
          lastPrice: string;
          openPrice: string;
          highPrice: string;
          lowPrice: string;
          priceChange: string;
          priceChangePercent: string;
          volume: string;
          quoteVolume: string;
        }>
      >(fetchFn, `${base}/api/v3/ticker/24hr?symbols=${encoded}`, timeoutMs);
      if (Array.isArray(items) && items.length > 0) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!Array.isArray(items)) {
    if (lastError) throw lastError;
    return result;
  }

  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.symbol !== 'string') {
      continue;
    }
    const config = extToPair.get(item.symbol);
    if (!config) continue;

    const snap = buildExternalSnapshot({
      symbol: config.symbol,
      provider: 'BINANCE_PUBLIC',
      config,
      last: Number(item.lastPrice),
      open: Number(item.openPrice),
      high: Number(item.highPrice),
      low: Number(item.lowPrice),
      volume: Number(item.volume),
      quoteVolume: Number(item.quoteVolume),
      priceChange: Number(item.priceChange),
      priceChangePercent: Number(item.priceChangePercent),
      nowMs,
    });
    if (snap) result.set(config.symbol, snap);
  }

  return result;
}

export async function fetchBinanceCandles(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  fetchFn: FetchLike,
  timeoutMs = 4500,
): Promise<ProviderCandlesResult | null> {
  const extSymbol = toBinanceSymbol(symbol);
  let raw: Array<[number, string, string, string, string, string]> | null = null;
  let lastError: unknown = null;

  for (const base of BINANCE_REST_BASES) {
    try {
      raw = await fetchJsonWithTimeout<Array<[number, string, string, string, string, string]>>(
        fetchFn,
        `${base}/api/v3/klines?symbol=${extSymbol}&interval=${interval}&limit=${limit}`,
        timeoutMs,
      );
      if (Array.isArray(raw) && raw.length > 0) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!Array.isArray(raw)) {
    if (lastError) throw lastError;
    return null;
  }

  const candles = normalizeAndSortCandles(
    raw
      .filter(
        (k): k is [number, string, string, string, string, string] =>
          Array.isArray(k) && k.length >= 6,
      )
      .map((k) => ({
        time: Math.floor(Number(k[0]) / 1000),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
      })),
    limit,
  );
  if (candles.length === 0) return null;

  const meta = getProviderMeta('BINANCE_PUBLIC');
  return {
    provider: 'BINANCE_PUBLIC',
    ...meta,
    candles,
  };
}

// ============================================================================
// 2. COINBASE EXCHANGE PUBLIC ADAPTER
// ============================================================================

export async function fetchCoinbaseTickerForPair(
  config: PairPrecisionConfig,
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 2500,
): Promise<MarketProviderSnapshot | null> {
  const candidates = toCoinbaseProductCandidates(config.symbol);

  for (const product of candidates) {
    try {
      const [stats, ticker] = await Promise.all([
        fetchJsonWithTimeout<{
          open?: string;
          high?: string;
          low?: string;
          last?: string;
          volume?: string;
        }>(fetchFn, `https://api.exchange.coinbase.com/products/${product}/stats`, timeoutMs),
        fetchJsonWithTimeout<{
          price?: string;
          volume?: string;
        }>(fetchFn, `https://api.exchange.coinbase.com/products/${product}/ticker`, timeoutMs).catch(
          () => null,
        ),
      ]);

      const last = Number(ticker?.price ?? stats?.last);
      const open = Number(stats?.open);
      const high = Number(stats?.high);
      const low = Number(stats?.low);
      const volume = Number(stats?.volume ?? ticker?.volume ?? 0);

      const snap = buildExternalSnapshot({
        symbol: config.symbol,
        provider: 'COINBASE',
        config,
        last,
        open,
        high,
        low,
        volume,
        nowMs,
      });
      if (snap) return snap;
    } catch {
      // Try next product candidate
    }
  }

  return null;
}

export async function fetchCoinbaseTickers(
  pairs: PairPrecisionConfig[],
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 2500,
): Promise<Map<string, MarketProviderSnapshot>> {
  const result = new Map<string, MarketProviderSnapshot>();
  const settled = await Promise.allSettled(
    pairs.map((p) => fetchCoinbaseTickerForPair(p, fetchFn, nowMs, timeoutMs)),
  );
  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      result.set(entry.value.symbol, entry.value);
    }
  }
  return result;
}

export async function fetchCoinbaseCandles(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  fetchFn: FetchLike,
  timeoutMs = 2500,
): Promise<ProviderCandlesResult | null> {
  const candidates = toCoinbaseProductCandidates(symbol);
  // Coinbase supports [60, 300, 900, 3600, 21600, 86400]; never send 14400.
  const is4h = interval === '4h';
  const granularity = is4h ? 3600 : INTERVAL_SECONDS[interval];

  for (const product of candidates) {
    try {
      const raw = await fetchJsonWithTimeout<Array<[number, number, number, number, number, number]>>(
        fetchFn,
        `https://api.exchange.coinbase.com/products/${product}/candles?granularity=${granularity}`,
        timeoutMs,
      );
      if (!Array.isArray(raw) || raw.length === 0) continue;

      // Coinbase tuple: [time, low, high, open, close, volume]
      const parsed: CandleDto[] = raw
        .filter(
          (c): c is [number, number, number, number, number, number] =>
            Array.isArray(c) && c.length >= 6,
        )
        .map((c) => ({
          time: Number(c[0]),
          low: Number(c[1]),
          high: Number(c[2]),
          open: Number(c[3]),
          close: Number(c[4]),
          volume: Number(c[5]),
        }));

      const candles = is4h
        ? aggregateHourlyTo4hCandles(parsed, limit)
        : normalizeAndSortCandles(parsed, limit);

      if (candles.length > 0) {
        const meta = getProviderMeta('COINBASE');
        return {
          provider: 'COINBASE',
          ...meta,
          candles,
        };
      }
    } catch {
      // Try next product candidate
    }
  }

  return null;
}

// ============================================================================
// 3. KRAKEN PUBLIC ADAPTER
// ============================================================================

export async function fetchKrakenTickerForPair(
  config: PairPrecisionConfig,
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 2500,
): Promise<MarketProviderSnapshot | null> {
  const candidates = toKrakenPairCandidates(config.symbol);

  for (const krakenPair of candidates) {
    try {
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
            p?: [string, string];
          }
        >;
      }>(fetchFn, `https://api.kraken.com/0/public/Ticker?pair=${krakenPair}`, timeoutMs);

      if ((json.error && json.error.length > 0) || !json.result) {
        continue;
      }

      const firstEntry = Object.entries(json.result)[0];
      if (!firstEntry || !firstEntry[1] || typeof firstEntry[1] !== 'object') continue;
      const ticker = firstEntry[1];

      const last = Number(ticker.c?.[0]);
      const open = Number(ticker.o);
      const high = Number(ticker.h?.[1] ?? ticker.h?.[0]);
      const low = Number(ticker.l?.[1] ?? ticker.l?.[0]);
      const volume = Number(ticker.v?.[1] ?? ticker.v?.[0] ?? 0);
      const vwap = Number(ticker.p?.[1] ?? ticker.p?.[0] ?? last);
      const quoteVolume = Number.isFinite(vwap) && vwap > 0 ? volume * vwap : volume * last;

      const snap = buildExternalSnapshot({
        symbol: config.symbol,
        provider: 'KRAKEN',
        config,
        last,
        open,
        high,
        low,
        volume,
        quoteVolume,
        nowMs,
      });
      if (snap) return snap;
    } catch {
      // Try next pair candidate
    }
  }

  return null;
}

export async function fetchKrakenTickers(
  pairs: PairPrecisionConfig[],
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 2500,
): Promise<Map<string, MarketProviderSnapshot>> {
  const result = new Map<string, MarketProviderSnapshot>();
  const settled = await Promise.allSettled(
    pairs.map((p) => fetchKrakenTickerForPair(p, fetchFn, nowMs, timeoutMs)),
  );
  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      result.set(entry.value.symbol, entry.value);
    }
  }
  return result;
}

export async function fetchKrakenCandles(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  fetchFn: FetchLike,
  timeoutMs = 2500,
): Promise<ProviderCandlesResult | null> {
  const candidates = toKrakenPairCandidates(symbol);
  const krakenInterval = KRAKEN_INTERVAL_MINUTES[interval];

  for (const krakenPair of candidates) {
    try {
      const json = await fetchJsonWithTimeout<{
        error?: string[];
        result?: Record<string, unknown>;
      }>(
        fetchFn,
        `https://api.kraken.com/0/public/OHLC?pair=${krakenPair}&interval=${krakenInterval}`,
        timeoutMs,
      );

      if ((json.error && json.error.length > 0) || !json.result) {
        continue;
      }

      // Explicitly ignore Kraken's `"last"` cursor field
      const pairEntry = Object.entries(json.result).find(
        ([key, val]) => key !== 'last' && Array.isArray(val),
      );
      if (!pairEntry) continue;

      const rawRows = pairEntry[1] as Array<
        [number, string, string, string, string, string, string, number]
      >;

      const candles = normalizeAndSortCandles(
        rawRows
          .filter(
            (row): row is [number, string, string, string, string, string, string, number] =>
              Array.isArray(row) && row.length >= 7,
          )
          .map((row) => ({
            time: Number(row[0]),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[6]),
          })),
        limit,
      );

      if (candles.length > 0) {
        const meta = getProviderMeta('KRAKEN');
        return {
          provider: 'KRAKEN',
          ...meta,
          candles,
        };
      }
    } catch {
      // Try next pair candidate
    }
  }

  return null;
}

// ============================================================================
// 3B. OKX & BYBIT PUBLIC ADAPTERS (ADDITIONAL REAL-TIME FALLBACKS)
// ============================================================================

const OKX_BAR_MAP: Record<CandleInterval, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1H',
  '4h': '4H',
  '1d': '1Dutc',
};

const BYBIT_INTERVAL_MAP: Record<CandleInterval, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

export async function fetchOkxTickers(
  pairs: PairPrecisionConfig[],
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 4500,
): Promise<Map<string, MarketProviderSnapshot>> {
  const result = new Map<string, MarketProviderSnapshot>();
  const settled = await Promise.allSettled(
    pairs.map(async (config) => {
      const instId = config.symbol.replace('/', '-').toUpperCase();
      const json = await fetchJsonWithTimeout<{
        code?: string;
        data?: Array<{
          last?: string;
          open24h?: string;
          high24h?: string;
          low24h?: string;
          vol24h?: string;
          volCcy24h?: string;
        }>;
      }>(fetchFn, `https://www.okx.com/api/v5/market/ticker?instId=${instId}`, timeoutMs);

      const item = json.data?.[0];
      if (!item) return null;
      return buildExternalSnapshot({
        symbol: config.symbol,
        provider: 'OKX',
        config,
        last: Number(item.last),
        open: Number(item.open24h),
        high: Number(item.high24h),
        low: Number(item.low24h),
        volume: Number(item.vol24h ?? 0),
        quoteVolume: Number(item.volCcy24h ?? 0),
        nowMs,
      });
    }),
  );

  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      result.set(entry.value.symbol, entry.value);
    }
  }
  return result;
}

export async function fetchOkxCandles(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  fetchFn: FetchLike,
  timeoutMs = 4500,
): Promise<ProviderCandlesResult | null> {
  const instId = symbol.replace('/', '-').toUpperCase();
  const bar = OKX_BAR_MAP[interval];
  const json = await fetchJsonWithTimeout<{
    data?: Array<[string, string, string, string, string, string]>;
  }>(
    fetchFn,
    `https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=${Math.min(limit, 300)}`,
    timeoutMs,
  );
  if (!Array.isArray(json.data) || json.data.length === 0) return null;

  const candles = normalizeAndSortCandles(
    json.data.map((row) => ({
      time: Math.floor(Number(row[0]) / 1000),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5] ?? 0),
    })),
    limit,
  );
  if (candles.length === 0) return null;

  return {
    provider: 'OKX',
    ...getProviderMeta('OKX'),
    candles,
  };
}

export async function fetchBybitTickers(
  pairs: PairPrecisionConfig[],
  fetchFn: FetchLike,
  nowMs: number,
  timeoutMs = 4500,
): Promise<Map<string, MarketProviderSnapshot>> {
  const result = new Map<string, MarketProviderSnapshot>();
  const settled = await Promise.allSettled(
    pairs.map(async (config) => {
      const extSymbol = toBinanceSymbol(config.symbol);
      const json = await fetchJsonWithTimeout<{
        result?: {
          list?: Array<{
            lastPrice?: string;
            prevPrice24h?: string;
            highPrice24h?: string;
            lowPrice24h?: string;
            volume24h?: string;
            turnover24h?: string;
            price24hPcnt?: string;
          }>;
        };
      }>(
        fetchFn,
        `https://api.bybit.com/v5/market/tickers?category=spot&symbol=${extSymbol}`,
        timeoutMs,
      );

      const item = json.result?.list?.[0];
      if (!item) return null;
      const pct = item.price24hPcnt !== undefined ? Number(item.price24hPcnt) * 100 : undefined;
      return buildExternalSnapshot({
        symbol: config.symbol,
        provider: 'BYBIT',
        config,
        last: Number(item.lastPrice),
        open: Number(item.prevPrice24h),
        high: Number(item.highPrice24h),
        low: Number(item.lowPrice24h),
        volume: Number(item.volume24h ?? 0),
        quoteVolume: Number(item.turnover24h ?? 0),
        priceChangePercent: pct,
        nowMs,
      });
    }),
  );

  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      result.set(entry.value.symbol, entry.value);
    }
  }
  return result;
}

export async function fetchBybitCandles(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  fetchFn: FetchLike,
  timeoutMs = 4500,
): Promise<ProviderCandlesResult | null> {
  const extSymbol = toBinanceSymbol(symbol);
  const bybitInt = BYBIT_INTERVAL_MAP[interval];
  const json = await fetchJsonWithTimeout<{
    result?: {
      list?: Array<[string, string, string, string, string, string]>;
    };
  }>(
    fetchFn,
    `https://api.bybit.com/v5/market/kline?category=spot&symbol=${extSymbol}&interval=${bybitInt}&limit=${Math.min(limit, 200)}`,
    timeoutMs,
  );
  const list = json.result?.list;
  if (!Array.isArray(list) || list.length === 0) return null;

  const candles = normalizeAndSortCandles(
    list.map((row) => ({
      time: Math.floor(Number(row[0]) / 1000),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5] ?? 0),
    })),
    limit,
  );
  if (candles.length === 0) return null;

  return {
    provider: 'BYBIT',
    ...getProviderMeta('BYBIT'),
    candles,
  };
}

// ============================================================================
// 4. SYNTHETIC MARKET ENGINE (CUSTOM TYPESCRIPT BOUNDED STOCHASTIC ENGINE)
// ============================================================================

interface SyntheticPairState {
  config: PairPrecisionConfig;
  anchorPrice: number;
  currentPrice: number;
  openPrice24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  quoteVolume24h: number;
  candlesByInterval: Record<CandleInterval, CandleDto[]>;
  updatedAtMs: number;
}

function deterministicAnchorForSymbol(symbol: string): number {
  const upper = symbol.toUpperCase();
  if (PAIR_SYNTHETIC_ANCHORS[upper] !== undefined) {
    return PAIR_SYNTHETIC_ANCHORS[upper];
  }
  let hash = 2166136261;
  for (let i = 0; i < upper.length; i++) {
    hash ^= upper.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) % 45000;
  return Number((15 + normalized / 100).toFixed(2));
}

function createSymbolPrng(symbol: string): () => number {
  let state = 0x9e3779b9;
  for (let i = 0; i < symbol.length; i++) {
    state ^= symbol.charCodeAt(i) + ((state << 5) - state);
    state |= 0;
  }
  if (state === 0) state = 0x12345678;

  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 1000000) / 1000000;
  };
}

export class SyntheticMarketEngine {
  private readonly pairs = new Map<string, SyntheticPairState>();
  private externalPrng: (() => number) | null = null;

  constructor(prng?: () => number) {
    this.externalPrng = prng ?? null;
  }

  setPrng(prng?: () => number): void {
    this.externalPrng = prng ?? null;
  }

  hasPair(symbol: string): boolean {
    return this.pairs.has(symbol.toUpperCase());
  }

  /**
   * Aligns synthetic fallback candles/baseline when a live reference anchor shifts
   * materially (>5%) away from the static default seed price.
   */
  alignAnchor(
    config: PairPrecisionConfig,
    nowMs: number,
    seedPrice: number,
  ): void {
    if (!Number.isFinite(seedPrice) || seedPrice <= 0) return;
    const symbol = config.symbol.toUpperCase();
    const existing = this.pairs.get(symbol);
    if (
      !existing ||
      Math.abs(seedPrice - existing.anchorPrice) / Math.max(existing.anchorPrice, 1e-8) > 0.05
    ) {
      this.pairs.delete(symbol);
      this.ensurePairInitialized(config, nowMs, seedPrice);
    }
  }

  ensurePairInitialized(
    config: PairPrecisionConfig,
    nowMs: number,
    seedPrice?: number | null,
  ): SyntheticPairState {
    const symbol = config.symbol.toUpperCase();
    const existing = this.pairs.get(symbol);
    if (existing) {
      existing.config = { ...config, symbol };
      return existing;
    }

    const tickNum = (() => {
      const n = Number(config.tickSize);
      return Number.isFinite(n) && n > 0 ? n : 1e-6;
    })();

    const quantizePositive = (value: number): number => {
      const clamped = Math.max(value, tickNum);
      const q = Number(quantizePriceToPair(clamped, config));
      return Number.isFinite(q) && q > 0 ? q : tickNum;
    };

    const anchorPrice =
      seedPrice && Number.isFinite(seedPrice) && seedPrice > 0
        ? Math.max(seedPrice, tickNum)
        : Math.max(deterministicAnchorForSymbol(symbol), tickNum);

    const rand = this.externalPrng ?? createSymbolPrng(symbol);
    const nowSec = Math.floor(nowMs / 1000);

    // Build 1440 1m bars (24h history >= 180 bars) ending at currentPrice near anchorPrice
    const oneMinSec = INTERVAL_SECONDS['1m'];
    const current1mBucket = Math.floor(nowSec / oneMinSec) * oneMinSec;
    const minBarsCount = 1440;
    const minBound = Math.max(tickNum, anchorPrice * 0.92);
    const maxBound = Math.max(minBound, anchorPrice * 1.08);

    // Start 24h ago slightly offset (~ -0.8% to -1.8% or +0.8% to +1.8%) so t=0 has realistic 24h change
    const initialBias = (rand() > 0.5 ? -1 : 1) * (0.008 + rand() * 0.012);
    let walkPrice = quantizePositive(
      Math.min(maxBound, Math.max(minBound, anchorPrice * (1 + initialBias))),
    );

    const oneMinCandles: CandleDto[] = [];
    for (let idx = minBarsCount - 1; idx >= 0; idx--) {
      const barTime = current1mBucket - idx * oneMinSec;
      const open = walkPrice;

      // Mean reversion toward anchorPrice with bounded stochastic movement
      const reversion = (anchorPrice - open) * 0.012;
      const shock = (rand() - rand()) * anchorPrice * 0.0018;
      let closeRaw = open + reversion + shock;

      // On the final bar, converge tightly near anchorPrice while keeping non-zero 24h delta
      if (idx === 0) {
        closeRaw = anchorPrice;
      }

      const clampedClose = Math.min(maxBound, Math.max(minBound, closeRaw));
      const close = quantizePositive(clampedClose);
      const wickUp = anchorPrice * (0.0002 + rand() * 0.0008);
      const wickDown = anchorPrice * (0.0002 + rand() * 0.0008);
      const high = Math.max(open, close, quantizePositive(Math.max(open, close) + wickUp));
      const low = Math.min(open, close, quantizePositive(Math.min(open, close) - wickDown));

      const baseNotionalPerMin = 42000 + rand() * 88000;
      const volume = Number((baseNotionalPerMin / Math.max(close, 1)).toFixed(4));

      oneMinCandles.push({ time: barTime, open, high, low, close, volume });
      walkPrice = close;
    }

    const currentPrice = oneMinCandles[oneMinCandles.length - 1].close;
    let openPrice24h = oneMinCandles[0].open;
    // Guarantee openPrice24h > 0 and openPrice24h != currentPrice so t=0 never shows +0.00% / $0.00
    if (openPrice24h <= 0 || Math.abs(currentPrice - openPrice24h) < tickNum) {
      const downCandidate = quantizePositive(currentPrice * 0.989);
      if (downCandidate > 0 && Math.abs(currentPrice - downCandidate) >= tickNum) {
        openPrice24h = downCandidate;
      } else {
        openPrice24h = quantizePositive(currentPrice + tickNum);
      }
      oneMinCandles[0].open = openPrice24h;
      oneMinCandles[0].high = Math.max(
        oneMinCandles[0].high,
        openPrice24h,
        oneMinCandles[0].close,
      );
      oneMinCandles[0].low = Math.min(
        oneMinCandles[0].low,
        openPrice24h,
        oneMinCandles[0].close,
      );
    }

    let high24h = currentPrice;
    let low24h = currentPrice;
    let volume24h = 0;
    let quoteVolume24h = 0;
    for (const bar of oneMinCandles) {
      if (bar.high > high24h) high24h = bar.high;
      if (bar.low < low24h) low24h = bar.low;
      volume24h += bar.volume;
      quoteVolume24h += bar.volume * bar.close;
    }

    const candlesByInterval: Record<CandleInterval, CandleDto[]> = {
      '1m': oneMinCandles,
      '5m': this.buildIntervalHistory('5m', oneMinCandles, currentPrice, anchorPrice, config, nowSec, rand),
      '15m': this.buildIntervalHistory('15m', oneMinCandles, currentPrice, anchorPrice, config, nowSec, rand),
      '1h': this.buildIntervalHistory('1h', oneMinCandles, currentPrice, anchorPrice, config, nowSec, rand),
      '4h': this.buildIntervalHistory('4h', oneMinCandles, currentPrice, anchorPrice, config, nowSec, rand),
      '1d': this.buildIntervalHistory('1d', oneMinCandles, currentPrice, anchorPrice, config, nowSec, rand),
    };

    const state: SyntheticPairState = {
      config: { ...config, symbol },
      anchorPrice,
      currentPrice,
      openPrice24h,
      high24h,
      low24h,
      volume24h,
      quoteVolume24h,
      candlesByInterval,
      updatedAtMs: nowMs,
    };

    this.pairs.set(symbol, state);
    return state;
  }

  private buildIntervalHistory(
    interval: CandleInterval,
    oneMinCandles: CandleDto[],
    currentPrice: number,
    anchorPrice: number,
    config: PairPrecisionConfig,
    nowSec: number,
    rand: () => number,
  ): CandleDto[] {
    const sec = INTERVAL_SECONDS[interval];
    const currentBucket = Math.floor(nowSec / sec) * sec;
    const targetCount = 200;

    // Aggregate recent 1m bars into buckets where available
    const aggregatedRecent = new Map<number, CandleDto>();
    for (const bar of oneMinCandles) {
      const bTime = Math.floor(bar.time / sec) * sec;
      const existing = aggregatedRecent.get(bTime);
      if (!existing) {
        aggregatedRecent.set(bTime, { ...bar, time: bTime });
      } else {
        existing.high = Math.max(existing.high, bar.high);
        existing.low = Math.min(existing.low, bar.low);
        existing.close = bar.close;
        existing.volume += bar.volume;
      }
    }

    const sortedRecent = Array.from(aggregatedRecent.values()).sort((a, b) => a.time - b.time);
    const earliestRecent = sortedRecent[0];
    const earliestTime = earliestRecent ? earliestRecent.time : currentBucket;
    const neededBackfill = Math.max(0, targetCount - sortedRecent.length);

    const tickNum = (() => {
      const n = Number(config.tickSize);
      return Number.isFinite(n) && n > 0 ? n : 1e-6;
    })();
    const quantizePositive = (value: number): number => {
      const clamped = Math.max(value, tickNum);
      const q = Number(quantizePriceToPair(clamped, config));
      return Number.isFinite(q) && q > 0 ? q : tickNum;
    };

    const minBound = Math.max(tickNum, anchorPrice * 0.92);
    const maxBound = Math.max(minBound, anchorPrice * 1.08);
    const volScale = Math.sqrt(sec / 60);

    const backfilled: CandleDto[] = [];
    let nextOpen = earliestRecent ? earliestRecent.open : currentPrice;

    for (let i = 1; i <= neededBackfill; i++) {
      const bTime = earliestTime - i * sec;
      const close = nextOpen;
      const reversion = (anchorPrice - close) * 0.04;
      const delta = (rand() - rand()) * anchorPrice * 0.0018 * volScale;
      const openRaw = Math.min(maxBound, Math.max(minBound, close - reversion - delta));
      const open = quantizePositive(openRaw);
      const wickUp = anchorPrice * (0.0005 + rand() * 0.0015) * Math.min(volScale, 4);
      const wickDown = anchorPrice * (0.0005 + rand() * 0.0015) * Math.min(volScale, 4);
      const high = Math.max(open, close, quantizePositive(Math.max(open, close) + wickUp));
      const low = Math.min(open, close, quantizePositive(Math.min(open, close) - wickDown));
      const volume = Number((((45000 + rand() * 75000) * (sec / 60)) / Math.max(close, 1)).toFixed(4));

      backfilled.unshift({ time: bTime, open, high, low, close, volume });
      nextOpen = open;
    }

    const combined = [...backfilled, ...sortedRecent];
    if (combined.length > 0) {
      const last = combined[combined.length - 1];
      last.close = currentPrice;
      last.high = Math.max(last.high, currentPrice);
      last.low = Math.min(last.low, currentPrice);
    }

    return combined.slice(-targetCount);
  }

  stepPair(config: PairPrecisionConfig, nowMs: number): MarketProviderSnapshot {
    const state = this.ensurePairInitialized(config, nowMs);
    const rand = this.externalPrng ?? Math.random;

    const tickNum = (() => {
      const n = Number(state.config.tickSize);
      return Number.isFinite(n) && n > 0 ? n : 1e-6;
    })();
    const minBound = Math.max(tickNum, state.anchorPrice * 0.92);
    const maxBound = Math.max(minBound, state.anchorPrice * 1.08);
    const reversion = (state.anchorPrice - state.currentPrice) * 0.035;
    const shock = (rand() - rand()) * state.anchorPrice * 0.0016;
    const nextRaw = Math.min(maxBound, Math.max(minBound, state.currentPrice + reversion + shock));
    const nextQuantized = Number(quantizePriceToPair(nextRaw, state.config));
    const nextPrice = Number.isFinite(nextQuantized) && nextQuantized > 0 ? nextQuantized : tickNum;

    const tickNotional = 1800 + rand() * 7500;
    const tickVolume = Number((tickNotional / Math.max(nextPrice, 1)).toFixed(4));

    state.currentPrice = nextPrice;
    state.high24h = Math.max(state.high24h, nextPrice);
    state.low24h = Math.min(state.low24h, nextPrice);
    state.volume24h += tickVolume;
    state.quoteVolume24h += tickVolume * nextPrice;
    state.updatedAtMs = nowMs;

    const nowSec = Math.floor(nowMs / 1000);
    for (const interval of SUPPORTED_CANDLE_INTERVALS) {
      const sec = INTERVAL_SECONDS[interval];
      const bucketTime = Math.floor(nowSec / sec) * sec;
      const series = state.candlesByInterval[interval];
      const lastBar = series[series.length - 1];

      if (!lastBar || bucketTime > lastBar.time) {
        const open = lastBar ? lastBar.close : nextPrice;
        series.push({
          time: bucketTime,
          open,
          high: Math.max(open, nextPrice),
          low: Math.min(open, nextPrice),
          close: nextPrice,
          volume: tickVolume,
        });
        if (series.length > 1440) {
          series.shift();
        }
      } else {
        lastBar.high = Math.max(lastBar.high, nextPrice);
        lastBar.low = Math.min(lastBar.low, nextPrice);
        lastBar.close = nextPrice;
        lastBar.volume = Number((lastBar.volume + tickVolume).toFixed(4));
      }
    }

    // Keep 24h openPrice aligned with oldest bar within 24h
    const oneMin = state.candlesByInterval['1m'];
    if (oneMin.length > 0) {
      state.openPrice24h = oneMin[0].open;
    }

    return this.toSnapshot(state);
  }

  getSnapshot(config: PairPrecisionConfig, nowMs: number): MarketProviderSnapshot {
    const state = this.ensurePairInitialized(config, nowMs);
    return this.toSnapshot(state);
  }

  getCandles(
    config: PairPrecisionConfig,
    interval: CandleInterval,
    limit: number,
    nowMs: number,
  ): ProviderCandlesResult {
    const state = this.ensurePairInitialized(config, nowMs);
    const series = state.candlesByInterval[interval];
    const sliced = series.slice(-limit).map((c) => ({ ...c }));
    const meta = getProviderMeta('SYNTHETIC');
    return {
      provider: 'SYNTHETIC',
      ...meta,
      candles: sliced,
    };
  }

  private toSnapshot(state: SyntheticPairState): MarketProviderSnapshot {
    const p = state.config.quotePrecision;
    const change = subDec(state.currentPrice, state.openPrice24h);
    const changePct =
      state.openPrice24h > 0
        ? mulDec(divDec(change, state.openPrice24h, 8), 100)
        : '0.00';
    const meta = getProviderMeta('SYNTHETIC');

    return {
      symbol: state.config.symbol,
      provider: 'SYNTHETIC',
      source: meta.source,
      sourceLabel: meta.sourceLabel,
      isSynthetic: true,
      lastPrice: dec(state.currentPrice).toFixed(p),
      openPrice24h: dec(state.openPrice24h).toFixed(p),
      high24h: dec(state.high24h).toFixed(p),
      low24h: dec(state.low24h).toFixed(p),
      priceChange24h: dec(change).toFixed(p),
      priceChangePercent24h: dec(changePct).toFixed(2),
      volume24h: dec(state.volume24h).toFixed(4),
      quoteVolume24h: dec(state.quoteVolume24h).toFixed(p),
      updatedAtMs: state.updatedAtMs,
    };
  }
}
