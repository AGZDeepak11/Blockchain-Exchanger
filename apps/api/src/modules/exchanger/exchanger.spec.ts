import { describe, expect, it } from 'vitest';
import {
  MarketDataSource,
  MarketTickerDto,
  OrderBookSnapshotDto,
} from '@visionx/shared';
import {
  computeServerExchangeQuote,
  filterExchangerAssetCatalog,
  resolveExchangerNetwork,
} from './exchanger.module';

const SAMPLE_PAIRS = [
  { symbol: 'BTC/USDT', stepSize: '0.00001', minOrderQty: '0.0001', takerFeeRate: '0.0015' },
  { symbol: 'ETH/USDT', stepSize: '0.0001', minOrderQty: '0.001', takerFeeRate: '0.0015' },
];

const SAMPLE_TICKERS: MarketTickerDto[] = [
  {
    symbol: 'BTC/USDT',
    source: MarketDataSource.SYNTHETIC,
    sourceLabel: 'SYNTHETIC',
    provider: 'SYNTHETIC',
    isSynthetic: true,
    lastPrice: '50000.00',
    openPrice24h: '49500.00',
    high24h: '50500.00',
    low24h: '49000.00',
    priceChange24h: '500.00',
    priceChangePercent24h: '1.01',
    volume24h: '100',
    quoteVolume24h: '5000000',
    bestBid: '49990.00',
    bestAsk: '50010.00',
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
    low24h: '2440.00',
    priceChange24h: '50.00',
    priceChangePercent24h: '2.04',
    volume24h: '1000',
    quoteVolume24h: '2500000',
    bestBid: '2499.00',
    bestAsk: '2501.00',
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
    spread: '20.00',
    asks: [{ price: '50000.00', quantity: '1.00000', total: '1.00000', orderCount: 1 }],
    bids: [{ price: '49980.00', quantity: '1.00000', total: '1.00000', orderCount: 1 }],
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

describe('exchanger backend domain helpers', () => {
  it('filters exchanger assets by coin symbol, network label, and chain family', () => {
    const trc = filterExchangerAssetCatalog('TRC-20');
    expect(trc.map((a) => a.symbol)).toEqual(['USDT']);
    expect(trc[0].networks.map((n) => n.id)).toEqual(['TRC20']);

    const arb = filterExchangerAssetCatalog('arbitrum', 'Ethereum / L2');
    expect(arb.map((a) => a.symbol)).toEqual(['ETH']);
    expect(arb[0].networks.map((n) => n.id)).toEqual(['ARBITRUM']);
  });

  it('resolves default and explicit exchanger networks cleanly', () => {
    expect(resolveExchangerNetwork('BTC')?.id).toBe('BTC-SEGWIT');
    expect(resolveExchangerNetwork('ETH', 'BASE')?.label).toBe('Base Mainnet');
    expect(resolveExchangerNetwork('ETH', 'BTC-SEGWIT')).toBeNull();
  });

  it('computes single-leg USDT->BTC and 2-leg BTC->ETH conversion quotes', () => {
    const direct = computeServerExchangeQuote({
      fromAsset: 'USDT',
      toAsset: 'BTC',
      amount: '5000',
      slippagePct: 0.5,
      pairs: SAMPLE_PAIRS,
      booksBySymbol: SAMPLE_BOOKS,
      tickers: SAMPLE_TICKERS,
    });
    expect(direct.ok).toBe(true);
    expect(direct.isCrossPair).toBe(false);
    expect(direct.routePath).toEqual(['USDT', 'BTC']);
    expect(direct.estimatedReceive).toBeCloseTo(0.1 * (1 - 0.0015), 6);
    expect(direct.minReceive).toBeCloseTo(direct.estimatedReceive * 0.995, 6);

    const cross = computeServerExchangeQuote({
      fromAsset: 'BTC',
      toAsset: 'ETH',
      amount: '0.1',
      slippagePct: 1.0,
      pairs: SAMPLE_PAIRS,
      booksBySymbol: SAMPLE_BOOKS,
      tickers: SAMPLE_TICKERS,
    });
    expect(cross.ok).toBe(true);
    expect(cross.isCrossPair).toBe(true);
    expect(cross.routePath).toEqual(['BTC', 'USDT', 'ETH']);
    expect(cross.estimatedReceive).toBeGreaterThan(1.98);
  });

  it('rejects identical asset pairs cleanly', () => {
    const res = computeServerExchangeQuote({
      fromAsset: 'BTC',
      toAsset: 'BTC',
      amount: '1',
      slippagePct: 0.5,
      pairs: SAMPLE_PAIRS,
      booksBySymbol: SAMPLE_BOOKS,
      tickers: SAMPLE_TICKERS,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('different assets');
  });
});
