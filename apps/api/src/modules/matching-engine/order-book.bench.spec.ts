import { describe, expect, it } from 'vitest';
import { OrderSide, OrderType, TimeInForce } from '@visionx/shared';
import { OrderBook } from './order-book';

describe('OrderBook binary-search & side-index performance', () => {
  it('maintains strict FIFO ordering and removes orders across 2,000 resting entries swiftly', () => {
    const book = new OrderBook('BTC/USDT');
    const start = performance.now();

    for (let i = 0; i < 1000; i += 1) {
      book.seedRestingOrder({
        orderId: `bid-${i}`,
        userId: 'mm-1',
        side: OrderSide.BUY,
        price: (60000 - (i % 50)).toFixed(2),
        remainingQuantity: '0.1',
        sequenceNumber: i + 1,
        placedAtMs: 1700000000000 + i,
      });
      book.seedRestingOrder({
        orderId: `ask-${i}`,
        userId: 'mm-2',
        side: OrderSide.SELL,
        price: (60100 + (i % 50)).toFixed(2),
        remainingQuantity: '0.1',
        sequenceNumber: 1001 + i,
        placedAtMs: 1700000000000 + i,
      });
    }

    const insertMs = performance.now() - start;
    expect(insertMs).toBeLessThan(250);

    // Best ask should match lowest price (60100.00) with lowest sequenceNumber (1001 -> ask-0)
    const matchRes = book.matchOrder({
      orderId: 'taker-1',
      userId: 'user-1',
      side: OrderSide.BUY,
      type: OrderType.MARKET,
      timeInForce: TimeInForce.IOC,
      price: null,
      quantity: '0.15',
      sequenceNumber: 3000,
      placedAtMs: 1700000050000,
    });

    expect(matchRes.fills.length).toBe(2);
    expect(matchRes.fills[0].makerOrderId).toBe('ask-0');
    expect(matchRes.fills[0].price).toBe('60100.00');
    expect(matchRes.fills[1].makerOrderId).toBe('ask-50');
    expect(matchRes.takerRemainingQuantity).toBe('0');

    // Already-filled ask-0 must return null on removeOrder (side index cleaned up)
    expect(book.removeOrder('ask-0')).toBeNull();
    // Active order removes cleanly via side index
    expect(book.removeOrder('bid-10')?.orderId).toBe('bid-10');
    expect(book.removeOrder('bid-10')).toBeNull();

    const snap = book.getSnapshot(10);
    expect(snap.bids[0].price).toBe('60000.00');
    expect(snap.asks[0].price).toBe('60100.00');
  });
});
