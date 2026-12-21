import { MarketDataSource, OrderSide, PublicTradeDto } from '@visionx/shared';
import { describe, expect, it } from 'vitest';
import { applyPublicTradeInPlace, applyTickerUpdateInPlace } from './realtime-socket';

describe('socket cache updaters', () => {
  it('prepends incoming market trade in-place without duplicates', () => {
    const t1: PublicTradeDto = {
      id: 'tr-1',
      symbol: 'BTC/USDT',
      price: '47000.00',
      quantity: '0.01',
      quoteAmount: '470.00',
      takerSide: OrderSide.BUY,
      isSimulated: true,
      executedAt: '2026-12-15T10:00:00.000Z',
    };
    const t2: PublicTradeDto = { ...t1, id: 'tr-2', price: '47050.00' };

    const list1 = applyPublicTradeInPlace([], t1);
    expect(list1).toEqual([t1]);

    const list2 = applyPublicTradeInPlace(list1, t2);
    expect(list2?.map((x) => x.id)).toEqual(['tr-2', 'tr-1']);

    // Duplicate id is ignored (referential identity preserved)
    const deduped = applyPublicTradeInPlace(list2, t2);
    expect(deduped).toBe(list2);
  });

  it('prevents synthetic ticker from overwriting active live external ticker within 15s', () => {
    const live = {
      symbol: 'BTC/USDT',
      source: MarketDataSource.EXTERNAL_REFERENCE,
      sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE WS)',
      provider: 'KRAKEN' as const,
      isSynthetic: false,
      lastPrice: '47100.00',
      openPrice24h: '46500.00',
      high24h: '47500.00',
      low24h: '46000.00',
      priceChange24h: '600.00',
      priceChangePercent24h: '1.29',
      volume24h: '100',
      quoteVolume24h: '4710000',
      bestBid: null,
      bestAsk: null,
      internalLastPrice: null,
      isStale: false,
      updatedAt: new Date().toISOString(),
    };
    const synthetic = {
      ...live,
      source: MarketDataSource.SYNTHETIC,
      sourceLabel: 'SYNTHETIC',
      provider: 'SYNTHETIC' as const,
      isSynthetic: true,
      lastPrice: '42000.00',
    };

    const existing = [live];
    expect(applyTickerUpdateInPlace(existing, synthetic)).toBe(existing);
  });
});
