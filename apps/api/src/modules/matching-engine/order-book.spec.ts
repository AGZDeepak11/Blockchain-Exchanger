import { describe, expect, it } from 'vitest';
import { OrderSide, OrderType, TimeInForce } from '@visionx/shared';
import { OrderBook } from './order-book';

describe('Deterministic OrderBook (Price-Time Priority)', () => {
  it('matches resting asks in strict price-time priority', () => {
    const book = new OrderBook('BTC/USDT');

    // Ask 1: 60000 @ seq 1
    book.seedRestingOrder({
      orderId: 'ask-1',
      userId: 'maker-a',
      side: OrderSide.SELL,
      price: '60000.00',
      remainingQuantity: '0.5',
      sequenceNumber: 1,
      placedAtMs: 1000,
    });
    // Ask 2: 59900 @ seq 2 (better price, placed later)
    book.seedRestingOrder({
      orderId: 'ask-2',
      userId: 'maker-b',
      side: OrderSide.SELL,
      price: '59900.00',
      remainingQuantity: '0.3',
      sequenceNumber: 2,
      placedAtMs: 2000,
    });
    // Ask 3: 60000 @ seq 3 (same price as ask-1, placed later)
    book.seedRestingOrder({
      orderId: 'ask-3',
      userId: 'maker-c',
      side: OrderSide.SELL,
      price: '60000.00',
      remainingQuantity: '0.5',
      sequenceNumber: 3,
      placedAtMs: 3000,
    });

    const result = book.matchOrder({
      orderId: 'bid-taker',
      userId: 'taker-1',
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      timeInForce: TimeInForce.GTC,
      price: '60000.00',
      quantity: '1.0',
      sequenceNumber: 4,
      placedAtMs: 4000,
    });

    expect(result.fills).toHaveLength(3);
    // Best price first (59900), then FIFO at 60000 (ask-1 before ask-3)
    expect(result.fills[0].makerOrderId).toBe('ask-2');
    expect(result.fills[0].quantity).toBe('0.3');
    expect(result.fills[0].price).toBe('59900.00');

    expect(result.fills[1].makerOrderId).toBe('ask-1');
    expect(result.fills[1].quantity).toBe('0.5');

    expect(result.fills[2].makerOrderId).toBe('ask-3');
    expect(result.fills[2].quantity).toBe('0.2');
    expect(result.fills[2].makerRemainingAfter).toBe('0.3');

    expect(result.takerRemainingQuantity).toBe('0');
    expect(result.restOnBook).toBe(false);
  });

  it('prevents self-trading against own resting order', () => {
    const book = new OrderBook('ETH/USDT');
    book.seedRestingOrder({
      orderId: 'ask-self',
      userId: 'user-1',
      side: OrderSide.SELL,
      price: '3000.00',
      remainingQuantity: '1.0',
      sequenceNumber: 1,
      placedAtMs: 1000,
    });

    const result = book.matchOrder({
      orderId: 'bid-self',
      userId: 'user-1',
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      timeInForce: TimeInForce.GTC,
      price: '3000.00',
      quantity: '1.0',
      sequenceNumber: 2,
      placedAtMs: 2000,
    });

    expect(result.fills).toHaveLength(0);
    expect(result.selfTradeBlocked).toBe(true);
    expect(result.restOnBook).toBe(false);
  });

  it('handles Fill-Or-Kill (FOK) atomically without partial fill', () => {
    const book = new OrderBook('SOL/USDT');
    book.seedRestingOrder({
      orderId: 'ask-1',
      userId: 'maker-1',
      side: OrderSide.SELL,
      price: '150.00',
      remainingQuantity: '5',
      sequenceNumber: 1,
      placedAtMs: 1000,
    });

    const result = book.matchOrder({
      orderId: 'bid-fok',
      userId: 'taker-1',
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      timeInForce: TimeInForce.FOK,
      price: '150.00',
      quantity: '10',
      sequenceNumber: 2,
      placedAtMs: 2000,
    });

    expect(result.fills).toHaveLength(0);
    expect(result.cancelledRemainder).toBe(true);
    expect(book.getSnapshot().asks[0].quantity).toBe('5');
  });

  it('supports market buy quote preview and order cancellation', () => {
    const book = new OrderBook('BTC/USDT');
    book.seedRestingOrder({
      orderId: 'ask-1',
      userId: 'maker-1',
      side: OrderSide.SELL,
      price: '50000.00',
      remainingQuantity: '0.2',
      sequenceNumber: 1,
      placedAtMs: 1000,
    });
    book.seedRestingOrder({
      orderId: 'ask-2',
      userId: 'maker-2',
      side: OrderSide.SELL,
      price: '51000.00',
      remainingQuantity: '0.3',
      sequenceNumber: 2,
      placedAtMs: 2000,
    });

    const preview = book.previewMarketBuyQuote('taker-1', '0.4');
    expect(preview.fillableQty).toBe('0.4');
    // 0.2 * 50000 + 0.2 * 51000 = 10000 + 10200 = 20200
    expect(preview.requiredQuote).toBe('20200');

    const removed = book.removeOrder('ask-1');
    expect(removed?.orderId).toBe('ask-1');
    expect(book.getSnapshot().asks).toHaveLength(1);
  });

  it('simulates quote-budgeted market buys and sell proceeds accurately without exceeding budget', () => {
    const book = new OrderBook('BTC/USDT');
    book.seedRestingOrder({
      orderId: 'ask-1',
      userId: 'maker-1',
      side: OrderSide.SELL,
      price: '45000.00',
      remainingQuantity: '0.01',
      sequenceNumber: 1,
      placedAtMs: 1000,
    });
    book.seedRestingOrder({
      orderId: 'ask-2',
      userId: 'maker-2',
      side: OrderSide.SELL,
      price: '46000.00',
      remainingQuantity: '0.02',
      sequenceNumber: 2,
      placedAtMs: 2000,
    });
    book.seedRestingOrder({
      orderId: 'bid-1',
      userId: 'maker-3',
      side: OrderSide.BUY,
      price: '44900.00',
      remainingQuantity: '0.05',
      sequenceNumber: 3,
      placedAtMs: 3000,
    });

    // $680 quote budget buys 0.01 @ 45000 ($450) + ~0.005 @ 46000 ($230) = 0.015 BTC ($680)
    const buyPreview = book.previewMarketBuyByQuoteBudget('taker-1', '680', '0.00001');
    expect(buyPreview.fillableQty).toBe('0.015');
    expect(Number(buyPreview.requiredQuote)).toBeLessThanOrEqual(680);
    expect(buyPreview.requiredQuote).toBe('680');

    const sellPreview = book.previewMarketSellProceeds('taker-1', '0.02');
    expect(sellPreview.fillableQty).toBe('0.02');
    expect(sellPreview.grossQuote).toBe('898');
  });
});
