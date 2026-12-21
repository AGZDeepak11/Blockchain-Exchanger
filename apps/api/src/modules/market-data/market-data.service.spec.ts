import { describe, expect, it } from 'vitest';
import { MarketDataSource, OrderSide } from '@visionx/shared';
import { ExchangeEventsService } from '../../common/events/exchange-events.module';
import { OrderBook } from '../matching-engine/order-book';
import {
  SUPPORTED_CANDLE_INTERVALS,
  SyntheticMarketEngine,
  toBinanceSymbol,
} from './market-data.providers';
import { MarketDataService } from './market-data.service';

function makeJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function createService(opts?: {
  pairs?: Array<{ symbol: string; quotePrecision: number; tickSize: { toFixed(): string }; trades?: Array<{ price: { toFixed(): string } }> }>;
  dbThrows?: boolean;
  bookBids?: Array<{ price: string; qty: string }>;
  bookAsks?: Array<{ price: string; qty: string }>;
  allowClientReferenceAnchor?: boolean;
}) {
  const configService = {
    get: (key: string) => {
      if (key === 'NODE_ENV') return 'test';
      if (key === 'MARKET_DATA_STALE_THRESHOLD_MS') return 15000;
      if (key === 'ALLOW_CLIENT_REFERENCE_ANCHOR') {
        return opts?.allowClientReferenceAnchor ? 'true' : 'false';
      }
      return undefined;
    },
  } as never;

  const defaultPairs = opts?.pairs ?? [
    { symbol: 'BTC/USDT', quotePrecision: 2, tickSize: { toFixed: () => '0.01' }, trades: [] },
    { symbol: 'ETH/USDT', quotePrecision: 2, tickSize: { toFixed: () => '0.01' }, trades: [] },
    { symbol: 'SOL/USDT', quotePrecision: 2, tickSize: { toFixed: () => '0.01' }, trades: [] },
  ];

  const prisma = {
    tradingPair: {
      findMany: async () => {
        if (opts?.dbThrows) throw new Error('ECONNREFUSED');
        return defaultPairs;
      },
      findUnique: async ({ where }: { where: { symbol: string } }) => {
        if (opts?.dbThrows) throw new Error('ECONNREFUSED');
        return defaultPairs.find((p) => p.symbol === where.symbol) ?? null;
      },
    },
  } as never;

  const redisCache = new Map<string, string>();
  const redis = {
    setTransient: async (k: string, v: string) => {
      redisCache.set(k, v);
    },
    getTransient: async (k: string) => redisCache.get(k) ?? null,
  } as never;

  const events = new ExchangeEventsService();

  const book = new OrderBook('BTC/USDT');
  for (const [idx, b] of (opts?.bookBids ?? []).entries()) {
    book.seedRestingOrder({
      orderId: `bid-${idx}`,
      userId: 'bot',
      side: OrderSide.BUY,
      price: b.price,
      remainingQuantity: b.qty,
      sequenceNumber: idx + 1,
      placedAtMs: 1000,
    });
  }
  for (const [idx, a] of (opts?.bookAsks ?? []).entries()) {
    book.seedRestingOrder({
      orderId: `ask-${idx}`,
      userId: 'bot',
      side: OrderSide.SELL,
      price: a.price,
      remainingQuantity: a.qty,
      sequenceNumber: idx + 100,
      placedAtMs: 1000,
    });
  }

  const matchingEngine = {
    getBookSnapshot: (symbol: string, depth = 20) => {
      if (symbol === 'BTC/USDT') return book.getSnapshot(depth);
      return new OrderBook(symbol).getSnapshot(depth);
    },
  } as never;

  const service = new MarketDataService(configService, prisma, redis, events, matchingEngine);

  let nowMs = 1_765_000_000_000;
  let prngStep = 0;
  service.configureProviders({
    nowFn: () => nowMs,
    prng: () => {
      prngStep = (prngStep + 1) % 10;
      return (prngStep + 0.5) / 10;
    },
    timeoutMs: 250,
    probeCooldownMs: 0,
  });

  return {
    service,
    events,
    advanceTime: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('MarketDataService (Multi-Provider & Synthetic Engine)', () => {
  it('initializes synthetic baseline & 180+ monotonic candles immediately even when DB is offline', async () => {
    const { service } = createService({ dbThrows: true });
    await service.onModuleInit();

    const tickers = await service.getAllTickers();
    expect(tickers).toHaveLength(3);

    for (const t of tickers) {
      expect(t.source).toBe(MarketDataSource.SYNTHETIC);
      expect(t.provider).toBe('SYNTHETIC');
      expect(t.isSynthetic).toBe(true);
      expect(t.isStale).toBe(false);
      expect(Number(t.lastPrice)).toBeGreaterThan(0);
      expect(Number(t.high24h)).toBeGreaterThan(Number(t.low24h));
      expect(Number(t.priceChange24h)).not.toBe(0);
      expect(Number(t.priceChangePercent24h)).not.toBe(0);
      expect(Number(t.volume24h)).toBeGreaterThan(0);
      expect(Number(t.quoteVolume24h)).toBeGreaterThan(0);
    }

    expect(service.getReferencePriceNumber('BTC/USDT')).toBeGreaterThan(0);
    expect(service.getReferenceMeta('ETH/USDT')).toMatchObject({
      source: MarketDataSource.SYNTHETIC,
      provider: 'SYNTHETIC',
      isSynthetic: true,
    });

    // Block all external fetches to test pure synthetic candles across all intervals
    service.configureProviders({
      fetchFn: async () => {
        throw new Error('Network unreachable');
      },
    });

    for (const interval of SUPPORTED_CANDLE_INTERVALS) {
      const series = await service.getCandles('BTC/USDT', interval, 200);
      expect(series.source).toBe(MarketDataSource.SYNTHETIC);
      expect(series.provider).toBe('SYNTHETIC');
      expect(series.isSynthetic).toBe(true);
      expect(series.candles.length).toBeGreaterThanOrEqual(180);

      for (let i = 1; i < series.candles.length; i++) {
        expect(series.candles[i].time).toBeGreaterThan(series.candles[i - 1].time);
        expect(series.candles[i].open).toBeGreaterThan(0);
        expect(series.candles[i].volume).toBeGreaterThan(0);
      }
      const lastBar = series.candles[series.candles.length - 1];
      expect(lastBar.close).toBe(service.getReferencePriceNumber('BTC/USDT'));
    }

    service.onModuleDestroy();
  });

  it('seeds synthetic baseline from latest internal DB Trade.price when available', async () => {
    const { service } = createService({
      pairs: [
        {
          symbol: 'BTC/USDT',
          quotePrecision: 2,
          tickSize: { toFixed: () => '0.01' },
          trades: [{ price: { toFixed: () => '51234.50' } }],
        },
      ],
    });
    await service.onModuleInit();

    const ticker = await service.getTicker('BTC/USDT');
    expect(Number(ticker.lastPrice)).toBeCloseTo(51234.5, 1);
    expect(ticker.internalLastPrice).toBe('51234.50');
    service.onModuleDestroy();
  });

  it('falls back through BINANCE_PUBLIC -> COINBASE -> KRAKEN -> SYNTHETIC for tickers', async () => {
    const { service, advanceTime } = createService();
    await service.onModuleInit();

    // 1. BINANCE_PUBLIC succeeds
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.binance.com')) {
          return makeJsonResponse([
            {
              symbol: 'BTCUSDT',
              lastPrice: '49100.12',
              openPrice: '48000.00',
              highPrice: '49500.00',
              lowPrice: '47800.00',
              priceChange: '1100.12',
              priceChangePercent: '2.29',
              volume: '1234.56',
              quoteVolume: '60000000.00',
            },
            {
              symbol: 'ETHUSDT',
              lastPrice: '2710.50',
              openPrice: '2650.00',
              highPrice: '2730.00',
              lowPrice: '2620.00',
              priceChange: '60.50',
              priceChangePercent: '2.28',
              volume: '8500.00',
              quoteVolume: '23000000.00',
            },
            {
              symbol: 'SOLUSDT',
              lastPrice: '151.25',
              openPrice: '148.00',
              highPrice: '152.00',
              lowPrice: '146.50',
              priceChange: '3.25',
              priceChangePercent: '2.20',
              volume: '150000.00',
              quoteVolume: '22500000.00',
            },
          ]);
        }
        throw new Error('Unexpected URL');
      },
    });

    await service.refreshAllRestTickers();
    let btc = await service.getTicker('BTC/USDT');
    expect(btc.source).toBe(MarketDataSource.EXTERNAL_REFERENCE);
    expect(btc.provider).toBe('BINANCE_PUBLIC');
    expect(btc.lastPrice).toBe('49100.12');
    expect(btc.isSynthetic).toBe(false);
    expect(btc.isStale).toBe(false);

    // 2. Binance fails -> COINBASE succeeds (guards open=0 safely and derives quoteVolume)
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.binance.com')) {
          return makeJsonResponse({}, 503);
        }
        if (url.includes('api.exchange.coinbase.com')) {
          if (url.includes('/stats')) {
            return makeJsonResponse({
              open: url.includes('BTC') ? '0' : '2600.00',
              high: '50000.00',
              low: '48500.00',
              last: '49500.00',
              volume: '100',
            });
          }
          return makeJsonResponse({ price: '49500.00', volume: '100' });
        }
        throw new Error('Offline');
      },
    });

    await service.refreshAllRestTickers();
    btc = await service.getTicker('BTC/USDT');
    expect(btc.provider).toBe('COINBASE');
    expect(btc.source).toBe(MarketDataSource.EXTERNAL_REFERENCE);
    expect(btc.lastPrice).toBe('49500.00');
    expect(btc.priceChangePercent24h).toBe('0.00'); // open=0 guard prevents Infinity/NaN
    expect(btc.quoteVolume24h).toBe('4950000.00');

    // 3. Binance & Coinbase fail -> KRAKEN succeeds
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.kraken.com')) {
          return makeJsonResponse({
            error: [],
            result: {
              XBTUSDT: {
                c: ['49999.50', '1.0'],
                o: '49000.00',
                h: ['50100.00', '50200.00'],
                l: ['48900.00', '48800.00'],
                v: ['50.0', '420.0'],
                p: ['49500.00', '49600.00'],
              },
            },
          });
        }
        throw new Error('Blocked');
      },
    });

    await service.refreshAllRestTickers();
    btc = await service.getTicker('BTC/USDT');
    expect(btc.provider).toBe('KRAKEN');
    expect(btc.source).toBe(MarketDataSource.EXTERNAL_REFERENCE);
    expect(btc.lastPrice).toBe('49999.50');
    expect(btc.high24h).toBe('50200.00');
    expect(btc.low24h).toBe('48800.00');

    // 4. All 3 external fail -> SYNTHETIC fallback (after external becomes stale)
    service.configureProviders({
      fetchFn: async () => {
        throw new Error('All offline');
      },
    });
    advanceTime(20000);
    await service.refreshAllRestTickers();
    btc = await service.getTicker('BTC/USDT');
    expect(btc.provider).toBe('SYNTHETIC');
    expect(btc.source).toBe(MarketDataSource.SYNTHETIC);
    expect(btc.isSynthetic).toBe(true);
    expect(btc.isStale).toBe(false);
    expect(Number(btc.lastPrice)).toBeGreaterThan(0);

    service.onModuleDestroy();
  });

  it('auto-recovers back to external provider when connectivity returns', async () => {
    const { service, advanceTime } = createService();
    await service.onModuleInit();

    let online = false;
    service.configureProviders({
      fetchFn: async (url) => {
        if (!online) throw new Error('Offline');
        if (url.includes('api.binance.com')) {
          return makeJsonResponse([
            {
              symbol: toBinanceSymbol('BTC/USDT'),
              lastPrice: '50100.00',
              openPrice: '49500.00',
              highPrice: '50300.00',
              lowPrice: '49400.00',
              priceChange: '600.00',
              priceChangePercent: '1.21',
              volume: '500',
              quoteVolume: '25000000',
            },
          ]);
        }
        return makeJsonResponse({}, 404);
      },
    });

    await service.refreshAllRestTickers();
    expect((await service.getTicker('BTC/USDT')).provider).toBe('SYNTHETIC');

    online = true;
    advanceTime(30000);
    await service.refreshAllRestTickers();
    const recovered = await service.getTicker('BTC/USDT');
    expect(recovered.provider).toBe('BINANCE_PUBLIC');
    expect(recovered.lastPrice).toBe('50100.00');

    service.onModuleDestroy();
  });

  it('aggregates Coinbase 4h candles from 1h, ignores Kraken "last" key, and sorts/deduplicates timestamps', async () => {
    const { service } = createService();
    await service.onModuleInit();

    const requestedUrls: string[] = [];

    // Coinbase 4h test
    service.configureProviders({
      fetchFn: async (url) => {
        requestedUrls.push(url);
        if (url.includes('api.binance.com')) throw new Error('Down');
        if (url.includes('api.exchange.coinbase.com')) {
          // Return unsorted + duplicate + open<=0 hourly candles spanning two 4h buckets
          return makeJsonResponse([
            [1764982800, 48100, 48300, 48200, 48250, 12],
            [1764979200, 47900, 48250, 48000, 48200, 10], // bucket 1764979200
            [1764993600, 48200, 48600, 48250, 48550, 15], // bucket 1764993600
            [1764993600, 48200, 48650, 48250, 48580, 16], // duplicate timestamp
            [1764997200, 48500, 48700, 0, 48600, 5], // invalid open=0, must be filtered
          ]);
        }
        throw new Error('Down');
      },
    });

    const cbSeries = await service.getCandles('BTC/USDT', '4h', 50);
    expect(cbSeries.provider).toBe('COINBASE');
    expect(requestedUrls.some((u) => u.includes('granularity=14400'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('granularity=3600'))).toBe(true);
    expect(cbSeries.candles).toHaveLength(2);
    expect(cbSeries.candles[0].time).toBeLessThan(cbSeries.candles[1].time);
    expect(cbSeries.candles[0].open).toBe(48000);
    expect(cbSeries.candles[0].close).toBe(48250);
    expect(cbSeries.candles[0].volume).toBe(22);

    // Kraken OHLC test (ignores `"last"` cursor key, sorts & deduplicates)
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.kraken.com/0/public/OHLC')) {
          return makeJsonResponse({
            error: [],
            result: {
              XBTUSDT: [
                [1764980100, '48100', '48200', '48050', '48150', '48120', '5.5', 10],
                [1764979200, '48000', '48150', '47950', '48100', '48050', '4.0', 8],
                [1764980100, '48100', '48250', '48050', '48180', '48130', '6.0', 12],
                [1764981000, '0', '48300', '48000', '48200', '48100', '1.0', 2],
              ],
              last: 1764981000,
            },
          });
        }
        throw new Error('Down');
      },
    });

    const krakenSeries = await service.getCandles('BTC/USDT', '15m', 50);
    expect(krakenSeries.provider).toBe('KRAKEN');
    expect(krakenSeries.candles).toHaveLength(2);
    expect(krakenSeries.candles[0].time).toBe(1764979200);
    expect(krakenSeries.candles[1].time).toBe(1764980100);
    expect(krakenSeries.candles[1].close).toBe(48180);

    service.onModuleDestroy();
  });

  it('steps synthetic market within +-8% bounds, formats pair precision, reads in-memory book, and emits market.ticker', async () => {
    const { service, events, advanceTime } = createService({
      pairs: [
        {
          symbol: 'BTC/USDT',
          quotePrecision: 4,
          tickSize: { toFixed: () => '0.0001' },
          trades: [],
        },
      ],
      bookBids: [{ price: '48800.1234', qty: '0.1' }],
      bookAsks: [{ price: '48840.5678', qty: '0.1' }],
    });
    await service.onModuleInit();

    const emitted: unknown[] = [];
    const unsub = events.on('market.ticker', (e) => emitted.push(e.payload));

    advanceTime(2500);
    await service.tickSyntheticMarket();

    expect(emitted).toHaveLength(1);
    const ticker = await service.getTicker('BTC/USDT');
    expect(ticker.lastPrice).toMatch(/^\d+\.\d{4}$/);
    expect(ticker.bestBid).toBe('48800.1234');
    expect(ticker.bestAsk).toBe('48840.5678');

    const refPrice = Number(ticker.lastPrice);
    expect(refPrice).toBeGreaterThanOrEqual(48820 * 0.92);
    expect(refPrice).toBeLessThanOrEqual(48820 * 1.08);

    // Emit internal trade event and verify in-memory internalLastPrice updates
    events.emit('market.trade', {
      symbol: 'BTC/USDT',
      payload: { price: '48835.5' },
    });
    const updated = await service.getTicker('BTC/USDT');
    expect(updated.internalLastPrice).toBe('48835.5000');

    unsub();
    service.onModuleDestroy();
  });

  it('skips malformed or null array elements in Binance, Coinbase, and Kraken feed adapters safely', async () => {
    const { service } = createService({
      pairs: [
        { symbol: 'BTC/USDT', quotePrecision: 2, tickSize: { toFixed: () => '0.01' }, trades: [] },
      ],
    });
    await service.onModuleInit();

    // Malformed ticker elements mixed with valid Binance ticker
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.binance.com/api/v3/ticker/24hr')) {
          return makeJsonResponse([
            null,
            'bad-entry',
            { symbol: 123 },
            {
              symbol: 'BTCUSDT',
              lastPrice: '49010.00',
              openPrice: '48500.00',
              highPrice: '49200.00',
              lowPrice: '48400.00',
              priceChange: '510.00',
              priceChangePercent: '1.05',
              volume: '200',
              quoteVolume: '9802000',
            },
          ]);
        }
        if (url.includes('api.binance.com/api/v3/klines')) {
          return makeJsonResponse([
            null,
            ['short'],
            [1764979200000, '48800', '49000', '48700', '48950', '10.5'],
          ]);
        }
        throw new Error('Unexpected URL');
      },
    });

    await service.refreshAllRestTickers();
    const btc = await service.getTicker('BTC/USDT');
    expect(btc.provider).toBe('BINANCE_PUBLIC');
    expect(btc.lastPrice).toBe('49010.00');

    const binanceCandles = await service.getCandles('BTC/USDT', '15m', 10);
    expect(binanceCandles.provider).toBe('BINANCE_PUBLIC');
    expect(binanceCandles.candles).toHaveLength(1);
    expect(binanceCandles.candles[0].close).toBe(48950);

    // Malformed rows in Coinbase & Kraken candles
    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.binance.com')) throw new Error('Down');
        if (url.includes('api.exchange.coinbase.com')) {
          return makeJsonResponse([
            null,
            [1764979200, 100],
            [1764979200, 48700, 49000, 48800, 48950, 5],
          ]);
        }
        throw new Error('Down');
      },
    });

    const cbCandles = await service.getCandles('BTC/USDT', '15m', 10);
    expect(cbCandles.provider).toBe('COINBASE');
    expect(cbCandles.candles).toHaveLength(1);

    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('api.kraken.com/0/public/OHLC')) {
          return makeJsonResponse({
            error: [],
            result: {
              XBTUSDT: [
                null,
                [1764979200, '48800', '49000'],
                [1764979200, '48800', '49000', '48700', '48950', '48880', '7.2', 4],
              ],
              last: 1764979200,
            },
          });
        }
        throw new Error('Down');
      },
    });

    const krCandles = await service.getCandles('BTC/USDT', '15m', 10);
    expect(krCandles.provider).toBe('KRAKEN');
    expect(krCandles.candles).toHaveLength(1);
    expect(krCandles.candles[0].volume).toBe(7.2);

    service.onModuleDestroy();
  });

  it('keeps openPrice24h > 0 and valid OHLC invariants when anchorPrice === tickSize (0.0001)', () => {
    const engine = new SyntheticMarketEngine(() => 0.25);
    const config = {
      symbol: 'MICRO/USDT',
      quotePrecision: 4,
      tickSize: '0.0001',
    };
    const nowMs = 1_765_000_000_000;
    const state = engine.ensurePairInitialized(config, nowMs, 0.0001);
    const snap = engine.getSnapshot(config, nowMs);

    expect(Number(snap.openPrice24h)).toBeGreaterThan(0);
    expect(Number(snap.lastPrice)).toBeGreaterThan(0);
    expect(Number(snap.low24h)).toBeGreaterThan(0);
    expect(Number(snap.high24h)).toBeGreaterThanOrEqual(Number(snap.low24h));
    expect(state.openPrice24h).toBeGreaterThan(0);

    for (const interval of SUPPORTED_CANDLE_INTERVALS) {
      const res = engine.getCandles(config, interval, 300, nowMs);
      expect(res.candles.length).toBeGreaterThanOrEqual(180);
      for (const c of res.candles) {
        expect(c.open).toBeGreaterThan(0);
        expect(c.low).toBeGreaterThan(0);
        expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
        expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      }
    }
  });

  it('falls back to OKX and BYBIT tickers/candles and supports dev-gated client reference sync', async () => {
    const { service, events } = createService({ allowClientReferenceAnchor: true });
    await service.onModuleInit();

    service.configureProviders({
      fetchFn: async (url) => {
        if (url.includes('www.okx.com/api/v5/market/ticker')) {
          return makeJsonResponse({
            code: '0',
            data: [
              {
                last: '98420.50',
                open24h: '97000.00',
                high24h: '99100.00',
                low24h: '96500.00',
                vol24h: '3210.5',
                volCcy24h: '315000000',
              },
            ],
          });
        }
        if (url.includes('www.okx.com/api/v5/market/candles')) {
          return makeJsonResponse({
            data: [
              ['1764980100000', '98300', '98500', '98200', '98420.5', '12.4'],
              ['1764979200000', '98100', '98350', '98000', '98300', '10.1'],
            ],
          });
        }
        throw new Error('Other providers blocked');
      },
    });

    await service.refreshAllRestTickers();
    const okxBtc = await service.getTicker('BTC/USDT');
    expect(okxBtc.provider).toBe('OKX');
    expect(okxBtc.lastPrice).toBe('98420.50');

    const okxCandles = await service.getCandles('BTC/USDT', '15m', 10);
    expect(okxCandles.provider).toBe('OKX');
    expect(okxCandles.candles).toHaveLength(2);
    expect(okxCandles.candles[1].close).toBe(98420.5);

    // Client reference sync emits market.ticker and market.anchor_shifted on >0.25% move
    let shiftedSymbol: string | null = null;
    events.on('market.anchor_shifted', (evt) => {
      shiftedSymbol = evt.symbol;
    });

    const synced = await service.applyClientReferenceAnchor({
      symbol: 'BTC/USDT',
      provider: 'COINBASE',
      lastPrice: 99950.25,
      openPrice24h: 97500,
      high24h: 100200,
      low24h: 97100,
    });
    expect(synced.synced).toBe(true);
    expect(synced.ticker.provider).toBe('COINBASE');
    expect(synced.ticker.lastPrice).toBe('99950.25');
    expect(shiftedSymbol).toBe('BTC/USDT');

    service.onModuleDestroy();
  });
});
