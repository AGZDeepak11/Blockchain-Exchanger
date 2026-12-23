import {
  CandleDto,
  CandleSeriesDto,
  MarketDataSource,
  MarketTickerDto,
  TradingPairDto,
} from '@visionx/shared';

const PUBLIC_PAIRS: TradingPairDto[] = [
  {
    id: 'pub-btc-usdt',
    symbol: 'BTC/USDT',
    baseSymbol: 'BTC',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 5,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.00001',
    minOrderQty: '0.0001',
    maxOrderQty: '50',
    minNotional: '10',
    makerFeeRate: '0.0010',
    takerFeeRate: '0.0015',
  },
  {
    id: 'pub-eth-usdt',
    symbol: 'ETH/USDT',
    baseSymbol: 'ETH',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 4,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.0001',
    minOrderQty: '0.001',
    maxOrderQty: '500',
    minNotional: '10',
    makerFeeRate: '0.0010',
    takerFeeRate: '0.0015',
  },
  {
    id: 'pub-sol-usdt',
    symbol: 'SOL/USDT',
    baseSymbol: 'SOL',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 2,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.01',
    minOrderQty: '0.05',
    maxOrderQty: '5000',
    minNotional: '10',
    makerFeeRate: '0.0010',
    takerFeeRate: '0.0015',
  },
  {
    id: 'pub-bnb-usdt',
    symbol: 'BNB/USDT',
    baseSymbol: 'BNB',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 3,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.001',
    minOrderQty: '0.01',
    maxOrderQty: '1000',
    minNotional: '10',
    makerFeeRate: '0.0010',
    takerFeeRate: '0.0015',
  },
  {
    id: 'pub-xrp-usdt',
    symbol: 'XRP/USDT',
    baseSymbol: 'XRP',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 0,
    quotePrecision: 4,
    tickSize: '0.0001',
    stepSize: '1',
    minOrderQty: '5',
    maxOrderQty: '100000',
    minNotional: '10',
    makerFeeRate: '0.0010',
    takerFeeRate: '0.0015',
  },
];

const BINANCE_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'];

const SYMBOL_FROM_BINANCE: Record<string, string> = {
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
  SOLUSDT: 'SOL/USDT',
  BNBUSDT: 'BNB/USDT',
  XRPUSDT: 'XRP/USDT',
};

const COINBASE_GRANULARITY: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

function toBinancePair(symbol: string): string {
  return symbol.replace('/', '').toUpperCase();
}

function toCoinbaseProduct(symbol: string): string {
  const [base, quote] = symbol.toUpperCase().split('/');
  return `${base}-${quote === 'USDT' ? 'USD' : quote}`;
}

export function getPublicTradingPairs(): TradingPairDto[] {
  return PUBLIC_PAIRS;
}

export async function fetchPublicTickers(): Promise<MarketTickerDto[]> {
  try {
    const query = encodeURIComponent(JSON.stringify(BINANCE_SYMBOLS));
    const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${query}`);
    if (res.ok) {
      const items = (await res.json()) as Array<{
        symbol: string;
        lastPrice: string;
        openPrice?: string;
        priceChange?: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        volume: string;
        quoteVolume: string;
        bidPrice?: string;
        askPrice?: string;
      }>;
      const now = new Date().toISOString();
      return items
        .map((it): MarketTickerDto | null => {
          const sym = SYMBOL_FROM_BINANCE[it.symbol];
          if (!sym) return null;
          return {
            symbol: sym,
            source: MarketDataSource.EXTERNAL_REFERENCE,
            sourceLabel: 'PUBLIC FEED · READ-ONLY',
            provider: 'BINANCE_VISION',
            isSynthetic: false,
            lastPrice: it.lastPrice,
            openPrice24h: it.openPrice ?? it.lastPrice,
            priceChange24h: it.priceChange ?? '0',
            priceChangePercent24h: it.priceChangePercent,
            high24h: it.highPrice,
            low24h: it.lowPrice,
            volume24h: it.volume,
            quoteVolume24h: it.quoteVolume,
            bestBid: it.bidPrice ?? null,
            bestAsk: it.askPrice ?? null,
            internalLastPrice: null,
            isStale: false,
            updatedAt: now,
          };
        })
        .filter((x): x is MarketTickerDto => x !== null);
    }
  } catch {
    // fall through to empty honest state
  }
  return [];
}

export async function fetchPublicCandles(
  symbol: string,
  interval = '15m',
): Promise<CandleSeriesDto> {
  const normalized = symbol.toUpperCase();
  const safeInterval = COINBASE_GRANULARITY[interval] ? interval : '15m';

  try {
    const binSym = toBinancePair(normalized);
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/klines?symbol=${binSym}&interval=${safeInterval}&limit=120`,
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<Array<string | number>>;
      const candles: CandleDto[] = rows.map((k) => ({
        time: Math.floor(Number(k[0]) / 1000),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
      }));
      return {
        symbol: normalized,
        interval: safeInterval,
        source: MarketDataSource.EXTERNAL_REFERENCE,
        sourceLabel: 'PUBLIC FEED · READ-ONLY',
        provider: 'BINANCE_VISION',
        isSynthetic: false,
        candles,
      };
    }
  } catch {
    // fall through to Coinbase
  }

  try {
    const product = toCoinbaseProduct(normalized);
    const granularity = COINBASE_GRANULARITY[safeInterval] ?? 900;
    const res = await fetch(
      `https://api.exchange.coinbase.com/products/${product}/candles?granularity=${granularity}`,
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<number[]>;
      const candles: CandleDto[] = rows
        .slice(0, 120)
        .sort((a, b) => a[0] - b[0])
        .map((c) => ({
          time: c[0],
          low: c[1],
          high: c[2],
          open: c[3],
          close: c[4],
          volume: c[5],
        }));
      return {
        symbol: normalized,
        interval: safeInterval,
        source: MarketDataSource.EXTERNAL_REFERENCE,
        sourceLabel: 'PUBLIC FEED · READ-ONLY',
        provider: 'COINBASE',
        isSynthetic: false,
        candles,
      };
    }
  } catch {
    // honest empty fallback
  }

  return {
    symbol: normalized,
    interval: safeInterval,
    source: MarketDataSource.EXTERNAL_REFERENCE,
    sourceLabel: 'PUBLIC FEED · UNAVAILABLE',
    provider: 'BINANCE_VISION',
    isSynthetic: false,
    candles: [],
  };
}
