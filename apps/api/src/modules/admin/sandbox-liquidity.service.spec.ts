import { describe, expect, it, vi } from 'vitest';
import {
  MarketDataSource,
  OrderSide,
  OrderType,
  TimeInForce,
  cmpDec,
  mulDec,
} from '@visionx/shared';
import { ExchangeEventsService } from '../../common/events/exchange-events.module';
import { MarketDataService } from '../market-data/market-data.service';
import { SandboxLiquidityService } from './sandbox-liquidity.service';

interface SimulatedDbOrder {
  id: string;
  userId: string;
  tradingPairId: string;
  side: OrderSide;
  price: { toFixed(): string };
  quantity: string;
  status: 'OPEN' | 'PARTIALLY_FILLED' | 'CANCELLED';
  placedAt: Date;
}

function createHarness(opts?: {
  botBalances?: Record<string, string>;
  dbThrows?: boolean;
}) {
  const botId = 'bot-user-1';
  const pairs = [
    {
      id: 'pair-btc',
      symbol: 'BTC/USDT',
      status: 'ACTIVE',
      baseAssetId: 'asset-btc',
      quoteAssetId: 'asset-usdt',
      tickSize: { toFixed: () => '0.01' },
      stepSize: { toFixed: () => '0.00001' },
      minOrderQty: { toFixed: () => '0.0001' },
      maxOrderQty: { toFixed: () => '100' },
      minNotional: { toFixed: () => '10' },
    },
    {
      id: 'pair-eth',
      symbol: 'ETH/USDT',
      status: 'ACTIVE',
      baseAssetId: 'asset-eth',
      quoteAssetId: 'asset-usdt',
      tickSize: { toFixed: () => '0.01' },
      stepSize: { toFixed: () => '0.0001' },
      minOrderQty: { toFixed: () => '0.001' },
      maxOrderQty: { toFixed: () => '1000' },
      minNotional: { toFixed: () => '10' },
    },
    {
      id: 'pair-sol',
      symbol: 'SOL/USDT',
      status: 'ACTIVE',
      baseAssetId: 'asset-sol',
      quoteAssetId: 'asset-usdt',
      tickSize: { toFixed: () => '0.01' },
      stepSize: { toFixed: () => '0.01' },
      minOrderQty: { toFixed: () => '0.1' },
      maxOrderQty: { toFixed: () => '10000' },
      minNotional: { toFixed: () => '10' },
    },
  ];

  const balances: Record<string, string> = {
    'asset-usdt': opts?.botBalances?.USDT ?? '2000000',
    'asset-btc': opts?.botBalances?.BTC ?? '25',
    'asset-eth': opts?.botBalances?.ETH ?? '500',
    'asset-sol': opts?.botBalances?.SOL ?? '10000',
  };

  let orderCounter = 0;
  const dbOrders: SimulatedDbOrder[] = [];
  const callLog: Array<{ op: 'cancel' | 'place'; symbol: string; side?: OrderSide; price?: string }> = [];

  const prisma = {
    user: {
      findUnique: async () => {
        if (opts?.dbThrows) throw new Error('DB offline');
        return { id: botId, email: 'liquidity-bot@visionx.local' };
      },
    },
    tradingPair: {
      findMany: async () => {
        if (opts?.dbThrows) throw new Error('DB offline');
        return pairs;
      },
      findUnique: async ({ where }: { where: { symbol: string } }) => {
        if (opts?.dbThrows) throw new Error('DB offline');
        return pairs.find((p) => p.symbol === where.symbol) ?? null;
      },
    },
    order: {
      findMany: async ({
        where,
      }: {
        where: { userId: string; tradingPairId?: string; status: { in: string[] } };
      }) => {
        if (opts?.dbThrows) throw new Error('DB offline');
        return dbOrders.filter(
          (o) =>
            o.userId === where.userId &&
            (!where.tradingPairId || o.tradingPairId === where.tradingPairId) &&
            where.status.in.includes(o.status),
        );
      },
    },
    wallet: {
      findMany: async ({ where }: { where: { assetId: { in: string[] } } }) => {
        return where.assetId.in.map((assetId) => ({
          assetId,
          availableBalance: { toFixed: () => balances[assetId] ?? '0' },
        }));
      },
    },
  } as never;

  const ordersService = {
    placeOrder: vi.fn(
      async (
        userId: string,
        input: {
          symbol: string;
          side: OrderSide;
          type: OrderType;
          timeInForce: TimeInForce;
          price: string;
          quantity: string;
        },
      ) => {
        const pair = pairs.find((p) => p.symbol === input.symbol)!;
        if (input.side === OrderSide.BUY) {
          const req = mulDec(input.price, input.quantity);
          if (cmpDec(balances[pair.quoteAssetId], req) < 0) {
            throw new Error('INSUFFICIENT_FUNDS');
          }
          balances[pair.quoteAssetId] = String(Number(balances[pair.quoteAssetId]) - Number(req));
        } else {
          if (cmpDec(balances[pair.baseAssetId], input.quantity) < 0) {
            throw new Error('INSUFFICIENT_FUNDS');
          }
          balances[pair.baseAssetId] = String(Number(balances[pair.baseAssetId]) - Number(input.quantity));
        }

        orderCounter += 1;
        const id = `ord-${orderCounter}`;
        dbOrders.push({
          id,
          userId,
          tradingPairId: pair.id,
          side: input.side,
          price: { toFixed: () => input.price },
          quantity: input.quantity,
          status: 'OPEN',
          placedAt: new Date(),
        });
        callLog.push({ op: 'place', symbol: input.symbol, side: input.side, price: input.price });
        return { id, symbol: input.symbol };
      },
    ),
    cancelOrder: vi.fn(async (_userId: string, orderId: string) => {
      const found = dbOrders.find((o) => o.id === orderId);
      if (!found || found.status === 'CANCELLED') return;
      found.status = 'CANCELLED';
      const pair = pairs.find((p) => p.id === found.tradingPairId)!;
      if (found.side === OrderSide.BUY) {
        const rel = mulDec(found.price.toFixed(), found.quantity);
        balances[pair.quoteAssetId] = String(Number(balances[pair.quoteAssetId]) + Number(rel));
      } else {
        balances[pair.baseAssetId] = String(Number(balances[pair.baseAssetId]) + Number(found.quantity));
      }
      callLog.push({ op: 'cancel', symbol: pair.symbol });
    }),
  } as never;

  const events = new ExchangeEventsService();
  const refPrices: Record<string, number> = {
    'BTC/USDT': 48820.0,
    'ETH/USDT': 2680.0,
    'SOL/USDT': 148.5,
  };

  let sandboxEnabledFlag = true;
  const marketData = {
    getReferencePriceNumber: (symbol: string) => refPrices[symbol] ?? 100,
    getReferenceMeta: (symbol: string) => ({
      price: refPrices[symbol] ?? 100,
      source: MarketDataSource.SYNTHETIC,
      provider: 'SYNTHETIC',
      isSynthetic: true,
    }),
    setSandboxLiquidityEnabled: (v: boolean) => {
      sandboxEnabledFlag = v;
    },
    isSandboxLiquidityEnabled: () => sandboxEnabledFlag,
  } as unknown as MarketDataService;

  const configService = {
    get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
  } as never;

  const service = new SandboxLiquidityService(
    configService,
    prisma,
    marketData,
    ordersService,
    events,
  );

  return {
    service,
    ordersService,
    marketData,
    events,
    dbOrders,
    callLog,
    refPrices,
    pairs,
  };
}

describe('SandboxLiquidityService (Two-Sided Order Book Liquidity)', () => {
  it('posts 6 bid + 6 ask levels per ACTIVE pair using synthetic anchor and syncs enabled flag', async () => {
    const { service, marketData, dbOrders, pairs } = createHarness();
    await service.setEnabled(true);

    expect(marketData.isSandboxLiquidityEnabled()).toBe(true);
    expect(service.getStatus().activeQuotesCount).toBe(36);

    for (const pair of pairs) {
      const open = dbOrders.filter((o) => o.tradingPairId === pair.id && o.status === 'OPEN');
      const bids = open.filter((o) => o.side === OrderSide.BUY);
      const asks = open.filter((o) => o.side === OrderSide.SELL);
      expect(bids).toHaveLength(6);
      expect(asks).toHaveLength(6);

      const bestBid = Math.max(...bids.map((b) => Number(b.price.toFixed())));
      const bestAsk = Math.min(...asks.map((a) => Number(a.price.toFixed())));
      expect(bestAsk).toBeGreaterThan(bestBid);
    }

    await service.setEnabled(false);
    expect(marketData.isSandboxLiquidityEnabled()).toBe(false);
    expect(service.getStatus().activeQuotesCount).toBe(0);
    expect(dbOrders.filter((o) => o.status === 'OPEN')).toHaveLength(0);

    service.onModuleDestroy();
  });

  it('skips churn when quotes are within < 0.03% tolerance and cancels before placing on drift', async () => {
    const { service, ordersService, callLog, refPrices } = createHarness();
    await service.setEnabled(true);

    expect((ordersService as unknown as { placeOrder: ReturnType<typeof vi.fn> }).placeOrder).toHaveBeenCalledTimes(36);
    callLog.length = 0;

    // Tiny 0.01% price nudge (< 0.03% tolerance) -> zero cancel/place calls
    refPrices['BTC/USDT'] = 48824.0;
    await service.rebalanceQuotes();
    expect(callLog).toHaveLength(0);

    // Significant 0.5% price move on BTC/USDT only -> only BTC/USDT is rebalanced,
    // and all cancels for BTC/USDT happen BEFORE new places!
    refPrices['BTC/USDT'] = 49065.0;
    await service.rebalanceQuotes();

    const btcCalls = callLog.filter((c) => c.symbol === 'BTC/USDT');
    const ethCalls = callLog.filter((c) => c.symbol === 'ETH/USDT');
    const solCalls = callLog.filter((c) => c.symbol === 'SOL/USDT');

    expect(ethCalls).toHaveLength(0);
    expect(solCalls).toHaveLength(0);
    expect(btcCalls).toHaveLength(24); // 12 cancels + 12 places

    const firstPlaceIdx = btcCalls.findIndex((c) => c.op === 'place');
    const lastCancelIdx = btcCalls.map((c) => c.op).lastIndexOf('cancel');
    expect(lastCancelIdx).toBeLessThan(firstPlaceIdx);

    service.onModuleDestroy();
  });

  it('caps quotes safely within tight bot balances without throwing INSUFFICIENT_FUNDS', async () => {
    const { service, dbOrders } = createHarness({
      botBalances: {
        USDT: '3500', // Only enough for ~2 bid levels across pairs
        BTC: '0.08', // Only enough for ~2 ask levels on BTC
        ETH: '1.5',
        SOL: '25',
      },
    });

    await service.setEnabled(true);
    const open = dbOrders.filter((o) => o.status === 'OPEN');
    expect(open.length).toBeGreaterThan(0);
    expect(open.length).toBeLessThan(36);

    service.onModuleDestroy();
  });

  it('replenishes a pair after debounced market.trade event', async () => {
    const { service, dbOrders, callLog } = createHarness();
    await service.setEnabled(true);

    // Simulate one BTC ask getting filled
    const btcAsk = dbOrders.find(
      (o) => o.tradingPairId === 'pair-btc' && o.side === OrderSide.SELL && o.status === 'OPEN',
    )!;
    btcAsk.status = 'CANCELLED';
    callLog.length = 0;

    service.schedulePostFillReplenish('BTC/USDT', 20);
    await new Promise((resolve) => setTimeout(resolve, 60));

    const btcPlaces = callLog.filter((c) => c.symbol === 'BTC/USDT' && c.op === 'place');
    expect(btcPlaces).toHaveLength(12);
    expect(callLog.some((c) => c.symbol !== 'BTC/USDT')).toBe(false);

    service.onModuleDestroy();
  });

  it('handles DB errors gracefully without throwing unhandled errors', async () => {
    const { service } = createHarness({ dbThrows: true });
    await expect(service.setEnabled(true)).resolves.toMatchObject({ enabled: true });
    await expect(service.rebalancePairBySymbol('BTC/USDT')).resolves.toBeUndefined();
    await expect(service.cancelAllBotOrders()).resolves.toBeUndefined();
    service.onModuleDestroy();
  });

  it('halts in-flight quoting and leaves zero orphaned OPEN orders when setEnabled(false) races with rebalanceQuotes', async () => {
    const { service, ordersService, dbOrders } = createHarness();
    const typedOrders = ordersService as unknown as {
      placeOrder: (...args: unknown[]) => Promise<unknown>;
    };
    const origPlaceOrder = typedOrders.placeOrder;
    typedOrders.placeOrder = async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return origPlaceOrder(...args);
    };

    // Start rebalance concurrently while orders take 10ms each
    const rebalancePromise = service.rebalanceQuotes();
    await new Promise((resolve) => setTimeout(resolve, 25));

    await service.setEnabled(false);
    await rebalancePromise;

    const orphanedOpen = dbOrders.filter((o) => o.status === 'OPEN');
    expect(orphanedOpen).toHaveLength(0);
    expect(service.getStatus().enabled).toBe(false);
    expect(service.getStatus().activeQuotesCount).toBe(0);

    service.onModuleDestroy();
  });
});
