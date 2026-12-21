import { MarketDataSource, MarketTickerDto } from '@visionx/shared';
import { describe, expect, it } from 'vitest';
import {
  formatPriceWithPrecision,
  formatSourceBadge,
  resolveQuotePrecision,
} from '../../lib/exchange-api';
import { applyTickerUpdateInPlace } from '../../lib/realtime-socket';
import { computeQuickTradeOrder } from '../OrderTicket';
import { getPriceFlashDirection } from '../QuickPairPills';

describe('QuickPairPills getPriceFlashDirection', () => {
  it('detects uptick, downtick, and unchanged prices', () => {
    expect(getPriceFlashDirection('48820.00', '48825.50')).toBe('up');
    expect(getPriceFlashDirection('48825.50', '48810.00')).toBe('down');
    expect(getPriceFlashDirection('48810.00', '48810.00')).toBe('none');
  });

  it('returns none for missing or non-positive prices', () => {
    expect(getPriceFlashDirection(undefined, '48820.00')).toBe('none');
    expect(getPriceFlashDirection('0.00', '48820.00')).toBe('none');
    expect(getPriceFlashDirection('48820.00', null)).toBe('none');
    expect(getPriceFlashDirection('abc', '48820.00')).toBe('none');
  });
});

describe('Precision formatting & source badges', () => {
  it('resolves quotePrecision and formats prices cleanly', () => {
    expect(resolveQuotePrecision({ quotePrecision: 4, tickSize: '0.01' })).toBe(4);
    expect(resolveQuotePrecision({ quotePrecision: 2, tickSize: '0.0001' })).toBe(4);
    expect(resolveQuotePrecision({ tickSize: '0.0010' })).toBe(3);
    expect(resolveQuotePrecision({ tickSize: '1' })).toBe(0);
    expect(resolveQuotePrecision(null)).toBe(2);

    expect(formatPriceWithPrecision('48820.5', 2)).toBe('48820.50');
    expect(formatPriceWithPrecision('1.23456', 4)).toBe('1.2346');
    expect(formatPriceWithPrecision(null, 2)).toBe('—');
  });

  it('resolves synthetic and external provider badges', () => {
    expect(
      formatSourceBadge({
        provider: 'SYNTHETIC',
        source: MarketDataSource.SYNTHETIC,
        isSynthetic: true,
      }),
    ).toMatchObject({ shortLabel: 'SYNTHETIC', isSynthetic: true });

    expect(
      formatSourceBadge({
        provider: 'COINBASE',
        source: MarketDataSource.EXTERNAL_REFERENCE,
      }),
    ).toMatchObject({ shortLabel: 'COINBASE', isSynthetic: false });

    expect(
      formatSourceBadge({
        provider: 'KRAKEN',
        source: MarketDataSource.EXTERNAL_REFERENCE,
      }),
    ).toMatchObject({ shortLabel: 'KRAKEN', isSynthetic: false });

    expect(
      formatSourceBadge({
        provider: 'BINANCE_PUBLIC',
        source: MarketDataSource.EXTERNAL_REFERENCE,
      }),
    ).toMatchObject({ shortLabel: 'BINANCE', isSynthetic: false });
  });
});

describe('OrderTicket computeQuickTradeOrder', () => {
  const btcPair = {
    symbol: 'BTC/USDT',
    baseSymbol: 'BTC',
    quoteSymbol: 'USDT',
    stepSize: '0.00001',
    minOrderQty: '0.0001',
    maxOrderQty: '10',
    minNotional: '10',
  };

  it('quantizes $100, $500, and $1000 notionals down to stepSize', () => {
    const res100 = computeQuickTradeOrder({
      notionalUsdt: 100,
      referencePrice: '48820.00',
      pair: btcPair,
    });
    expect(res100.ok).toBe(true);
    if (res100.ok) {
      expect(res100.quantity).toBe('0.00204');
      expect(Number(res100.estimatedNotional)).toBeLessThanOrEqual(100);
      expect(Number(res100.estimatedNotional)).toBeGreaterThan(99);
    }

    const res500 = computeQuickTradeOrder({
      notionalUsdt: 500,
      referencePrice: '48820.00',
      pair: btcPair,
    });
    expect(res500.ok).toBe(true);
    if (res500.ok) {
      expect(res500.quantity).toBe('0.01024');
    }
  });

  it('rejects missing reference price, below minOrderQty, and below minNotional', () => {
    const noRef = computeQuickTradeOrder({
      notionalUsdt: 100,
      referencePrice: null,
      pair: btcPair,
    });
    expect(noRef.ok).toBe(false);
    if (!noRef.ok) expect(noRef.code).toBe('INVALID_REFERENCE_PRICE');

    const tooSmallQty = computeQuickTradeOrder({
      notionalUsdt: 1,
      referencePrice: '48820.00',
      pair: btcPair,
    });
    expect(tooSmallQty.ok).toBe(false);
    if (!tooSmallQty.ok) expect(tooSmallQty.code).toBe('BELOW_MIN_QTY');

    const tooSmallNotional = computeQuickTradeOrder({
      notionalUsdt: 5,
      referencePrice: '48820.00',
      pair: { ...btcPair, minOrderQty: '0.00001', minNotional: '10' },
    });
    expect(tooSmallNotional.ok).toBe(false);
    if (!tooSmallNotional.ok) expect(tooSmallNotional.code).toBe('BELOW_MIN_NOTIONAL');
  });

  it('supports scientific-notation micro-cap reference prices cleanly', () => {
    const microPair = {
      symbol: 'MICRO/USDT',
      baseSymbol: 'MICRO',
      quoteSymbol: 'USDT',
      stepSize: '1',
      minOrderQty: '100',
      maxOrderQty: '10000000000',
      minNotional: '10',
    };

    const numResult = computeQuickTradeOrder({
      notionalUsdt: 100,
      referencePrice: 1e-7,
      pair: microPair,
    });
    expect(numResult.ok).toBe(true);
    if (numResult.ok) {
      expect(numResult.quantity).toBe('1000000000');
      expect(numResult.estimatedNotional).toBe('100');
    }

    const strResult = computeQuickTradeOrder({
      notionalUsdt: '5e1',
      referencePrice: '1e-7',
      pair: microPair,
    });
    expect(strResult.ok).toBe(true);
    if (strResult.ok) {
      expect(strResult.quantity).toBe('500000000');
      expect(strResult.estimatedNotional).toBe('50');
    }
  });
});

describe('Socket applyTickerUpdateInPlace', () => {
  it('updates existing ticker entry in place without discarding siblings', () => {
    const btcOld: MarketTickerDto = {
      symbol: 'BTC/USDT',
      source: MarketDataSource.SYNTHETIC,
      sourceLabel: 'SYNTHETIC (VISIONX Simulated Feed)',
      provider: 'SYNTHETIC',
      isSynthetic: true,
      lastPrice: '48820.00',
      openPrice24h: '48500.00',
      high24h: '49000.00',
      low24h: '48400.00',
      priceChange24h: '320.00',
      priceChangePercent24h: '0.66',
      volume24h: '120.5',
      quoteVolume24h: '5882810.00',
      bestBid: '48790.00',
      bestAsk: '48850.00',
      internalLastPrice: null,
      isStale: false,
      updatedAt: '2026-12-14T00:00:00.000Z',
    };
    const ethOld: MarketTickerDto = { ...btcOld, symbol: 'ETH/USDT', lastPrice: '2680.00' };
    const btcNew: MarketTickerDto = { ...btcOld, lastPrice: '48835.00' };

    const updated = applyTickerUpdateInPlace([btcOld, ethOld], btcNew);
    expect(updated).toHaveLength(2);
    expect(updated?.[0].lastPrice).toBe('48835.00');
    expect(updated?.[1].symbol).toBe('ETH/USDT');
  });
});
