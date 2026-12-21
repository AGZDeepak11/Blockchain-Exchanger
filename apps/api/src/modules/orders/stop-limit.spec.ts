import { OrderSide, OrderStatus, OrderType, TimeInForce } from '@visionx/shared';
import { describe, expect, it, vi } from 'vitest';
import { OrdersService } from './orders.service';

function makePair() {
  return {
    id: 'pair-btc-usdt',
    symbol: 'BTC/USDT',
    baseAssetId: 'asset-btc',
    quoteAssetId: 'asset-usdt',
    baseAsset: { symbol: 'BTC' },
    quoteAsset: { symbol: 'USDT' },
  };
}

function makeDecimal(value: string) {
  return { toFixed: () => value };
}

describe('OrdersService Stop-Limit & Idempotency', () => {
  it('returns existing order on idempotencyKey replay without re-validating or reserving', async () => {
    const existing = {
      id: 'ord-existing',
      tradingPair: { symbol: 'BTC/USDT' },
      side: OrderSide.BUY,
      type: OrderType.STOP_LIMIT,
      timeInForce: TimeInForce.GTC,
      status: OrderStatus.PENDING,
      price: makeDecimal('65000'),
      stopPrice: makeDecimal('64800'),
      triggeredAt: null,
      quantity: makeDecimal('0.01'),
      filledQuantity: makeDecimal('0'),
      remainingQuantity: makeDecimal('0.01'),
      reservedQuoteAmount: makeDecimal('650'),
      rejectReason: null,
      placedAt: new Date('2026-12-21T00:00:00.000Z'),
      updatedAt: new Date('2026-12-21T00:00:00.000Z'),
      closedAt: null,
    };

    const prisma = {
      order: { findUnique: vi.fn().mockResolvedValue(existing) },
    };
    const risk = { validateOrderPlacement: vi.fn() };
    const service = new OrdersService(
      prisma as never,
      risk as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { emit: vi.fn(), on: vi.fn() } as never,
    );

    const result = await service.placeOrder('user-1', {
      symbol: 'BTC/USDT',
      side: OrderSide.BUY,
      type: OrderType.STOP_LIMIT,
      timeInForce: TimeInForce.GTC,
      stopPrice: '64800',
      price: '65000',
      quantity: '0.01',
      idempotencyKey: 'idem-key-12345678',
    });

    expect(result.id).toBe('ord-existing');
    expect(result.status).toBe(OrderStatus.PENDING);
    expect(result.stopPrice).toBe('64800');
    expect(risk.validateOrderPlacement).not.toHaveBeenCalled();
  });

  it('triggers PENDING BUY stop-limit only when price >= stopPrice and seeds resting order', async () => {
    const now = new Date('2026-12-21T06:00:00.000Z');
    const pendingOrder = {
      id: 'ord-stop-buy',
      userId: 'user-1',
      tradingPair: { symbol: 'BTC/USDT' },
      side: 'BUY',
      type: 'STOP_LIMIT',
      timeInForce: 'GTC',
      status: 'PENDING',
      price: makeDecimal('65200'),
      stopPrice: makeDecimal('65000'),
      triggeredAt: null,
      quantity: makeDecimal('0.01'),
      filledQuantity: makeDecimal('0'),
      remainingQuantity: makeDecimal('0.01'),
      reservedQuoteAmount: makeDecimal('652'),
      rejectReason: null,
      placedAt: now,
      updatedAt: now,
      closedAt: null,
    };

    const seedRestingOrder = vi.fn();
    const txOrderUpdate = vi.fn().mockResolvedValue({
      ...pendingOrder,
      status: 'OPEN',
      triggeredAt: now,
    });
    const txEventCreate = vi.fn().mockResolvedValue({});

    const prisma = {
      order: {
        findMany: vi.fn().mockResolvedValue([pendingOrder]),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          order: {
            findUnique: vi.fn().mockResolvedValue(pendingOrder),
            update: txOrderUpdate,
          },
          orderEvent: { create: txEventCreate },
        }),
      ),
    };

    const matchingEngine = {
      runSerialized: vi.fn(async (_symbol: string, fn: (book: unknown) => Promise<unknown>) =>
        fn({ seedRestingOrder }),
      ),
      nextSequence: vi.fn().mockReturnValue(42),
      getBookSnapshot: vi.fn().mockReturnValue({ symbol: 'BTC/USDT', bids: [], asks: [] }),
    };

    const events = { emit: vi.fn(), on: vi.fn() };
    const notifications = { create: vi.fn().mockResolvedValue(undefined) };

    const service = new OrdersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      matchingEngine as never,
      {} as never,
      {} as never,
      notifications as never,
      events as never,
    );

    const belowCount = await service.evaluateStopLimitOrders('BTC/USDT', '64999');
    expect(belowCount).toBe(0);
    expect(seedRestingOrder).not.toHaveBeenCalled();

    const hitCount = await service.evaluateStopLimitOrders('BTC/USDT', '65000');
    expect(hitCount).toBe(1);
    expect(txOrderUpdate).toHaveBeenCalledTimes(1);
    expect(seedRestingOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'ord-stop-buy',
        side: OrderSide.BUY,
        price: '65200',
        remainingQuantity: '0.01',
      }),
    );
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(makePair().symbol).toBe('BTC/USDT');
  });

  it('triggers PENDING SELL stop-limit only when price <= stopPrice', async () => {
    const now = new Date('2026-12-21T06:00:00.000Z');
    const pendingSell = {
      id: 'ord-stop-sell',
      userId: 'user-2',
      tradingPair: { symbol: 'ETH/USDT' },
      side: 'SELL',
      type: 'STOP_LIMIT',
      timeInForce: 'GTC',
      status: 'PENDING',
      price: makeDecimal('3180'),
      stopPrice: makeDecimal('3200'),
      triggeredAt: null,
      quantity: makeDecimal('0.5'),
      filledQuantity: makeDecimal('0'),
      remainingQuantity: makeDecimal('0.5'),
      reservedQuoteAmount: makeDecimal('0'),
      rejectReason: null,
      placedAt: now,
      updatedAt: now,
      closedAt: null,
    };

    const seedRestingOrder = vi.fn();
    const prisma = {
      order: { findMany: vi.fn().mockResolvedValue([pendingSell]) },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          order: {
            findUnique: vi.fn().mockResolvedValue(pendingSell),
            update: vi.fn().mockResolvedValue({ ...pendingSell, status: 'OPEN', triggeredAt: now }),
          },
          orderEvent: { create: vi.fn().mockResolvedValue({}) },
        }),
      ),
    };
    const matchingEngine = {
      runSerialized: vi.fn(async (_s: string, fn: (book: unknown) => Promise<unknown>) =>
        fn({ seedRestingOrder }),
      ),
      nextSequence: vi.fn().mockReturnValue(43),
      getBookSnapshot: vi.fn().mockReturnValue({ symbol: 'ETH/USDT', bids: [], asks: [] }),
    };

    const service = new OrdersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      matchingEngine as never,
      {} as never,
      {} as never,
      { create: vi.fn().mockResolvedValue(undefined) } as never,
      { emit: vi.fn(), on: vi.fn() } as never,
    );

    expect(await service.evaluateStopLimitOrders('ETH/USDT', '3201')).toBe(0);
    expect(await service.evaluateStopLimitOrders('ETH/USDT', '3200')).toBe(1);
    expect(seedRestingOrder).toHaveBeenCalledTimes(1);
  });
});
