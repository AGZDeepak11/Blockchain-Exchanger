import { describe, expect, it } from 'vitest';
import {
  MarketDataSource,
  MarketTickerDto,
  OrderBookSnapshotDto,
  OrderSide,
  TradingPairDto,
} from '@visionx/shared';
import {
  buildExchangerCrossRoutes,
  buildExchangerSwapPayload,
  computeConversionQuote,
  estimateMarketOrderExecution,
  filterExchangerAssets,
  findExchangerNetwork,
  formatExchangerAmount,
  formatExchangerRateDisplay,
} from './exchanger';

const SAMPLE_PAIRS: TradingPairDto[] = [
  {
    id: 'p1',
    symbol: 'BTC/USDT',
    baseSymbol: 'BTC',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 5,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.00001',
    minOrderQty: '0.0001',
    maxOrderQty: '100',
    minNotional: '5',
    makerFeeRate: '0.001',
    takerFeeRate: '0.0015',
  },
  {
    id: 'p2',
    symbol: 'ETH/USDT',
    baseSymbol: 'ETH',
    quoteSymbol: 'USDT',
    status: 'ACTIVE',
    basePrecision: 4,
    quotePrecision: 2,
    tickSize: '0.01',
    stepSize: '0.0001',
    minOrderQty: '0.001',
    maxOrderQty: '1000',
    minNotional: '5',
    makerFeeRate: '0.001',
    takerFeeRate: '0.0015',
  },
];

const SAMPLE_TICKERS: MarketTickerDto[] = [
  {
    symbol: 'BTC/USDT',
    source: MarketDataSource.SYNTHETIC,
    sourceLabel: 'SYNTHETIC',
    provider: 'SYNTHETIC',
    isSynthetic: true,
    lastPrice: '50000.00',
    openPrice24h: '49000.00',
    high24h: '50500.00',
    low24h: '48900.00',
    priceChange24h: '1000.00',
    priceChangePercent24h: '2.04',
    volume24h: '200',
    quoteVolume24h: '10000000',
    bestBid: '49990',
    bestAsk: '50010',
    internalLastPrice: null,
    isStale: false,
    updatedAt: '2026-12-16T00:00:00Z',
  },
  {
    symbol: 'ETH/USDT',
    source: MarketDataSource.SYNTHETIC,
    sourceLabel: 'SYNTHETIC',
    provider: 'SYNTHETIC',
    isSynthetic: true,
    lastPrice: '2500.00',
    openPrice24h: '2450.00',
    high24h: '2520.00',
    low24h: '2420.00',
    priceChange24h: '50.00',
    priceChangePercent24h: '2.04',
    volume24h: '2000',
    quoteVolume24h: '5000000',
    bestBid: '2499',
    bestAsk: '2501',
    internalLastPrice: null,
    isStale: false,
    updatedAt: '2026-12-16T00:00:00Z',
  },
];

const SAMPLE_BOOKS: Record<string, OrderBookSnapshotDto> = {
  'BTC/USDT': {
    symbol: 'BTC/USDT',
    source: MarketDataSource.SYNTHETIC,
    sequence: 1,
    spread: '10.00',
    asks: [{ price: '50000.00', quantity: '1.00000', total: '1.00000', orderCount: 1 }],
    bids: [{ price: '49990.00', quantity: '1.00000', total: '1.00000', orderCount: 1 }],
    updatedAt: '2026-12-16T00:00:00Z',
  },
  'ETH/USDT': {
    symbol: 'ETH/USDT',
    source: MarketDataSource.SYNTHETIC,
    sequence: 1,
    spread: '2.00',
    asks: [{ price: '2500.00', quantity: '10.0000', total: '10.0000', orderCount: 1 }],
    bids: [{ price: '2498.00', quantity: '10.0000', total: '10.0000', orderCount: 1 }],
    updatedAt: '2026-12-16T00:00:00Z',
  },
};

describe('exchanger frontend module', () => {
  it('resolves networks and filters assets by network keyword', () => {
    expect(findExchangerNetwork('USDT', 'TRC20').label).toBe('Tron (TRC-20)');
    expect(filterExchangerAssets('Arbitrum').map((a) => a.symbol)).toEqual(['ETH']);
  });

  it('builds cross routes and filters by network or asset', () => {
    const all = buildExchangerCrossRoutes(SAMPLE_TICKERS);
    expect(all).toHaveLength(6);
    expect(all[0].rate).toBe('20.0000');

    const arbitrumRoutes = buildExchangerCrossRoutes(SAMPLE_TICKERS, 'arbitrum');
    expect(arbitrumRoutes.every((r) => r.networksHint.toLowerCase().includes('arbitrum'))).toBe(
      true,
    );
  });

  it('builds validated swap payload with network selection and quantized minToAmount', () => {
    const quote = computeConversionQuote({
      fromAsset: 'USDT',
      toAsset: 'BTC',
      amount: '500',
      slippagePct: 0.5,
      pairs: SAMPLE_PAIRS,
      booksBySymbol: SAMPLE_BOOKS,
      tickers: SAMPLE_TICKERS,
    });
    expect(quote.ok).toBe(true);
    expect(formatExchangerRateDisplay(quote)).toContain('1 USDT ≈');
    expect(formatExchangerAmount(quote.estimatedReceive, 'BTC')).toHaveLength(8);

    const payload = buildExchangerSwapPayload({
      fromAsset: 'usdt',
      toAsset: 'btc',
      amount: '500',
      fromNetworkId: 'TRC20',
      toNetworkId: 'BTC-SEGWIT',
      slippagePct: 0.5,
      quote,
      idempotencyKey: 'exch-unit-test-1',
    });

    expect(payload.fromAsset).toBe('USDT');
    expect(payload.toAsset).toBe('BTC');
    expect(payload.fromNetwork).toBe('TRC20');
    expect(payload.toNetwork).toBe('BTC-SEGWIT');
    expect(payload.minToAmount).toBeDefined();
  });

  it('computes VWAP execution estimate across multiple book levels', () => {
    const book: OrderBookSnapshotDto = {
      symbol: 'BTC/USDT',
      source: MarketDataSource.SYNTHETIC,
      sequence: 1,
      bids: [{ price: '49990.00', quantity: '1.0', total: '49990', orderCount: 1 }],
      asks: [
        { price: '50000.00', quantity: '0.5', total: '25000', orderCount: 1 },
        { price: '50200.00', quantity: '1.0', total: '75200', orderCount: 1 },
      ],
      spread: '10.00',
      updatedAt: '2026-12-16T00:00:00Z',
    };
    const est = estimateMarketOrderExecution({
      side: OrderSide.BUY,
      quantity: '1.0',
      book,
    });
    expect(est.ok).toBe(true);
    expect(est.fillableQty).toBe(1.0);
    expect(est.avgFillPrice).toBeCloseTo(50100, 2);
    expect(est.bestLevelPrice).toBe(50000);
    expect(est.priceImpactPct).toBeGreaterThan(0.1);
  });

  it('computes 2-leg cross-asset conversion quote (BTC -> USDT -> ETH) with slippage guard', () => {
    const quote = computeConversionQuote({
      fromAsset: 'BTC',
      toAsset: 'ETH',
      amount: '0.1',
      slippagePct: 1,
      pairs: SAMPLE_PAIRS,
      booksBySymbol: SAMPLE_BOOKS,
      tickers: SAMPLE_TICKERS,
    });
    expect(quote.ok).toBe(true);
    expect(quote.isCrossPair).toBe(true);
    expect(quote.routePath).toEqual(['BTC', 'USDT', 'ETH']);
    expect(quote.minReceive).toBeCloseTo(quote.estimatedReceive * 0.99, 6);
  });
});
