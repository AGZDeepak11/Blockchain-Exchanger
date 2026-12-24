import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderSide as PrismaOrderSide, OrderStatus } from '@prisma/client';
import {
  OrderBookSnapshotDto,
  OrderSide,
  OrderType,
  TimeInForce,
} from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  IMatchingEngine,
  MatchExecutionResult,
  MatchingOrderInput,
} from './matching-engine.interface';
import { OrderBook } from './order-book';

@Injectable()
export class MatchingEngineService implements OnModuleInit, IMatchingEngine {
  private readonly logger = new Logger(MatchingEngineService.name);
  private readonly books = new Map<string, OrderBook>();
  private readonly pairLocks = new Map<string, Promise<unknown>>();
  private globalSequence = 0;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.hydrateFromDatabase();
  }

  async hydrateFromDatabase(): Promise<void> {
    this.books.clear();
    let maxSeq = 0;

    try {
      const pairs = await this.prisma.tradingPair.findMany({
        select: { id: true, symbol: true },
      });
      for (const pair of pairs) {
        this.books.set(pair.symbol, new OrderBook(pair.symbol));
      }

      const openOrders = await this.prisma.order.findMany({
        where: {
          status: { in: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED] },
          type: 'LIMIT',
          price: { not: null },
        },
        include: {
          tradingPair: { select: { symbol: true } },
        },
        orderBy: [{ sequenceNumber: 'asc' }, { placedAt: 'asc' }],
      });

      for (const o of openOrders) {
        const sym = o.tradingPair.symbol;
        const book = this.getOrCreateBook(sym);
        const seq = o.sequenceNumber ? Number(o.sequenceNumber) : ++maxSeq;
        maxSeq = Math.max(maxSeq, seq);

        book.seedRestingOrder({
          orderId: o.id,
          userId: o.userId,
          side: o.side === PrismaOrderSide.BUY ? OrderSide.BUY : OrderSide.SELL,
          price: o.price!.toFixed(),
          remainingQuantity: o.remainingQuantity.toFixed(),
          sequenceNumber: seq,
          placedAtMs: o.placedAt.getTime(),
        });
      }

      this.globalSequence = maxSeq;
      this.logger.log(`Hydrated ${openOrders.length} open limit orders across ${pairs.length} pairs`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Order book hydration skipped/deferred: ${msg}`);
    }
  }

  getOrCreateBook(symbol: string): OrderBook {
    const normalized = symbol.toUpperCase();
    let book = this.books.get(normalized);
    if (!book) {
      book = new OrderBook(normalized);
      this.books.set(normalized, book);
    }
    return book;
  }

  nextSequence(): number {
    this.globalSequence += 1;
    return this.globalSequence;
  }

  /**
   * Serializes all order matching and cancellations per trading pair
   * to guarantee deterministic price-time ordering and zero race conditions.
   */
  runSerialized<T>(symbol: string, task: (book: OrderBook) => Promise<T>): Promise<T> {
    const key = symbol.toUpperCase();
    const prev = this.pairLocks.get(key) ?? Promise.resolve();

    const next = prev.then(
      () => task(this.getOrCreateBook(key)),
      () => task(this.getOrCreateBook(key)),
    );

    const tracked = next.catch(() => {}).finally(() => {
      if (this.pairLocks.get(key) === tracked) {
        this.pairLocks.delete(key);
      }
    });
    this.pairLocks.set(key, tracked);
    return next;
  }

  getBookSnapshot(symbol: string, depth = 20): OrderBookSnapshotDto {
    return this.getOrCreateBook(symbol).getSnapshot(depth);
  }

  async submitOrder(order: MatchingOrderInput): Promise<MatchExecutionResult> {
    return this.runSerialized(order.symbol, async (book) => {
      const res = book.matchOrder({
        orderId: order.orderId,
        userId: order.userId,
        side: order.side,
        type: order.type,
        timeInForce: order.timeInForce,
        price: order.price,
        quantity: order.quantity,
        sequenceNumber: Number(order.sequenceNumber),
        placedAtMs: order.placedAt.getTime(),
      });

      const finalStatus =
        res.fills.length > 0 && res.takerRemainingQuantity === '0'
          ? 'FILLED'
          : res.restOnBook
            ? res.fills.length > 0
              ? 'PARTIALLY_FILLED'
              : 'OPEN'
            : res.fills.length > 0
              ? 'PARTIALLY_FILLED'
              : 'CANCELLED';

      return {
        takerOrderId: order.orderId,
        fills: res.fills.map((f) => ({
          makerOrderId: f.makerOrderId,
          takerOrderId: order.orderId,
          makerUserId: f.makerUserId,
          takerUserId: order.userId,
          price: f.price,
          quantity: f.quantity,
          quoteAmount: f.quoteAmount,
        })),
        remainingQuantity: res.takerRemainingQuantity,
        finalStatus: finalStatus as MatchExecutionResult['finalStatus'],
      };
    });
  }

  async cancelOrder(tradingPairSymbol: string, orderId: string): Promise<boolean> {
    return this.runSerialized(tradingPairSymbol, async (book) => {
      return book.removeOrder(orderId) !== null;
    });
  }
}
