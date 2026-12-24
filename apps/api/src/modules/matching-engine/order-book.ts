import Decimal from 'decimal.js';
import {
  MarketDataSource,
  OrderBookLevelDto,
  OrderBookSnapshotDto,
  OrderSide,
  OrderType,
  TimeInForce,
  addDec,
  cmpDec,
  divDec,
  isPositiveDec,
  mulDec,
  quantizeDown,
  subDec,
} from '@visionx/shared';

export interface BookOrder {
  orderId: string;
  userId: string;
  side: OrderSide;
  price: string;
  remainingQuantity: string;
  sequenceNumber: number;
  placedAtMs: number;
}

interface InternalBookOrder extends BookOrder {
  /** Pre-parsed price for zero-allocation comparisons during binary insertion & matching */
  priceDec: Decimal;
}

export interface BookFill {
  makerOrderId: string;
  makerUserId: string;
  makerLimitPrice: string;
  price: string;
  quantity: string;
  quoteAmount: string;
  makerRemainingAfter: string;
}

export interface BookMatchResult {
  fills: BookFill[];
  takerRemainingQuantity: string;
  restOnBook: boolean;
  cancelledRemainder: boolean;
  selfTradeBlocked: boolean;
}

/**
 * Deterministic single-pair spot order book enforcing strict Price-Time Priority.
 * Bids: highest price first, then lowest sequenceNumber (FIFO).
 * Asks: lowest price first, then lowest sequenceNumber (FIFO).
 */
export class OrderBook {
  private bids: InternalBookOrder[] = [];
  private asks: InternalBookOrder[] = [];
  private orderSideIndex = new Map<string, OrderSide>();
  private sequenceCounter = 0;

  constructor(public readonly symbol: string) {}

  clone(): OrderBook {
    const copy = new OrderBook(this.symbol);
    copy.bids = this.bids.map((b) => ({ ...b }));
    copy.asks = this.asks.map((a) => ({ ...a }));
    copy.orderSideIndex = new Map(this.orderSideIndex);
    copy.sequenceCounter = this.sequenceCounter;
    return copy;
  }

  replaceFrom(other: OrderBook): void {
    this.bids = other.bids;
    this.asks = other.asks;
    this.orderSideIndex = other.orderSideIndex;
    this.sequenceCounter = other.sequenceCounter;
  }

  private compareOrders(a: InternalBookOrder, b: InternalBookOrder, isBid: boolean): number {
    const priceCmp = isBid ? b.priceDec.comparedTo(a.priceDec) : a.priceDec.comparedTo(b.priceDec);
    if (priceCmp !== 0) return priceCmp;
    return a.sequenceNumber - b.sequenceNumber;
  }

  private insertSorted(book: InternalBookOrder[], order: InternalBookOrder, isBid: boolean): void {
    let lo = 0;
    let hi = book.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.compareOrders(book[mid], order, isBid) <= 0) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    book.splice(lo, 0, order);
  }

  seedRestingOrder(order: BookOrder): void {
    this.sequenceCounter = Math.max(this.sequenceCounter, order.sequenceNumber);
    const entry: InternalBookOrder = {
      ...order,
      priceDec: new Decimal(order.price),
    };
    const isBid = order.side === OrderSide.BUY;
    this.insertSorted(isBid ? this.bids : this.asks, entry, isBid);
    this.orderSideIndex.set(order.orderId, order.side);
  }

  removeOrder(orderId: string): BookOrder | null {
    const side = this.orderSideIndex.get(orderId);
    if (!side) return null;
    const book = side === OrderSide.BUY ? this.bids : this.asks;
    const idx = book.findIndex((o) => o.orderId === orderId);
    if (idx < 0) {
      this.orderSideIndex.delete(orderId);
      return null;
    }
    const [removed] = book.splice(idx, 1);
    this.orderSideIndex.delete(orderId);
    return {
      orderId: removed.orderId,
      userId: removed.userId,
      side: removed.side,
      price: removed.price,
      remainingQuantity: removed.remainingQuantity,
      sequenceNumber: removed.sequenceNumber,
      placedAtMs: removed.placedAtMs,
    };
  }

  /**
   * Computes exact quote needed to fill up to `quantity` against the current ask book
   * for a MARKET BUY order (skipping self orders if any).
   */
  previewMarketBuyQuote(userId: string, quantity: string): {
    fillableQty: string;
    requiredQuote: string;
  } {
    let rem = quantity;
    let fillableQty = '0';
    let requiredQuote = '0';

    for (const ask of this.asks) {
      if (!isPositiveDec(rem)) break;
      if (ask.userId === userId) continue;

      const takeQty = cmpDec(ask.remainingQuantity, rem) <= 0 ? ask.remainingQuantity : rem;
      const quote = mulDec(ask.price, takeQty);
      fillableQty = addDec(fillableQty, takeQty);
      requiredQuote = addDec(requiredQuote, quote);
      rem = subDec(rem, takeQty);
    }

    return { fillableQty, requiredQuote };
  }

  /**
   * Checks whether a MARKET SELL has at least partial opposite-side liquidity.
   */
  previewMarketSellQty(userId: string, quantity: string): string {
    let rem = quantity;
    let fillableQty = '0';

    for (const bid of this.bids) {
      if (!isPositiveDec(rem)) break;
      if (bid.userId === userId) continue;
      const takeQty = cmpDec(bid.remainingQuantity, rem) <= 0 ? bid.remainingQuantity : rem;
      fillableQty = addDec(fillableQty, takeQty);
      rem = subDec(rem, takeQty);
    }

    return fillableQty;
  }

  /**
   * Simulates how much base asset can be purchased within a strict quote budget.
   */
  previewMarketBuyByQuoteBudget(
    userId: string,
    quoteBudget: string,
    stepSize: string,
  ): {
    fillableQty: string;
    requiredQuote: string;
  } {
    if (!isPositiveDec(quoteBudget)) {
      return { fillableQty: '0', requiredQuote: '0' };
    }

    let usedQuote = '0';
    let rawBaseQty = '0';

    for (const ask of this.asks) {
      if (cmpDec(usedQuote, quoteBudget) >= 0) break;
      if (ask.userId === userId) continue;

      const remQuote = subDec(quoteBudget, usedQuote);
      if (!isPositiveDec(remQuote)) break;

      const levelMaxQuote = mulDec(ask.price, ask.remainingQuantity);
      if (cmpDec(levelMaxQuote, remQuote) <= 0) {
        usedQuote = addDec(usedQuote, levelMaxQuote);
        rawBaseQty = addDec(rawBaseQty, ask.remainingQuantity);
      } else {
        const fractionalQty = divDec(remQuote, ask.price, 12);
        rawBaseQty = addDec(rawBaseQty, fractionalQty);
        usedQuote = quoteBudget;
        break;
      }
    }

    let fillableQty = quantizeDown(rawBaseQty, stepSize);
    if (!isPositiveDec(fillableQty)) {
      return { fillableQty: '0', requiredQuote: '0' };
    }

    let checked = this.previewMarketBuyQuote(userId, fillableQty);
    while (cmpDec(checked.requiredQuote, quoteBudget) > 0 && cmpDec(fillableQty, stepSize) >= 0) {
      fillableQty = subDec(fillableQty, stepSize);
      if (!isPositiveDec(fillableQty)) {
        return { fillableQty: '0', requiredQuote: '0' };
      }
      checked = this.previewMarketBuyQuote(userId, fillableQty);
    }

    return checked;
  }

  /**
   * Simulates gross quote proceeds across resting bids for a SELL quantity.
   */
  previewMarketSellProceeds(userId: string, quantity: string): {
    fillableQty: string;
    grossQuote: string;
  } {
    let rem = quantity;
    let fillableQty = '0';
    let grossQuote = '0';

    for (const bid of this.bids) {
      if (!isPositiveDec(rem)) break;
      if (bid.userId === userId) continue;

      const takeQty = cmpDec(bid.remainingQuantity, rem) <= 0 ? bid.remainingQuantity : rem;
      const quote = mulDec(bid.price, takeQty);
      fillableQty = addDec(fillableQty, takeQty);
      grossQuote = addDec(grossQuote, quote);
      rem = subDec(rem, takeQty);
    }

    return { fillableQty, grossQuote };
  }

  matchOrder(params: {
    orderId: string;
    userId: string;
    side: OrderSide;
    type: OrderType;
    timeInForce: TimeInForce;
    price: string | null;
    quantity: string;
    sequenceNumber: number;
    placedAtMs: number;
  }): BookMatchResult {
    const oppositeBook = params.side === OrderSide.BUY ? this.asks : this.bids;

    const takerPriceDec =
      params.type === OrderType.LIMIT && params.price !== null
        ? new Decimal(params.price)
        : null;

    // For FOK orders, pre-check whether full quantity can be filled within price limit
    if (params.type === OrderType.LIMIT && params.timeInForce === TimeInForce.FOK && takerPriceDec) {
      let availableFill = '0';
      for (const maker of oppositeBook) {
        if (maker.userId === params.userId) continue;
        const priceOk =
          params.side === OrderSide.BUY
            ? maker.priceDec.comparedTo(takerPriceDec) <= 0
            : maker.priceDec.comparedTo(takerPriceDec) >= 0;
        if (!priceOk) break;
        availableFill = addDec(availableFill, maker.remainingQuantity);
        if (cmpDec(availableFill, params.quantity) >= 0) break;
      }
      if (cmpDec(availableFill, params.quantity) < 0) {
        return {
          fills: [],
          takerRemainingQuantity: params.quantity,
          restOnBook: false,
          cancelledRemainder: true,
          selfTradeBlocked: false,
        };
      }
    }

    let remaining = params.quantity;
    const fills: BookFill[] = [];
    let selfTradeBlocked = false;

    let i = 0;
    while (i < oppositeBook.length && isPositiveDec(remaining)) {
      const maker = oppositeBook[i];

      if (takerPriceDec) {
        const crosses =
          params.side === OrderSide.BUY
            ? maker.priceDec.comparedTo(takerPriceDec) <= 0
            : maker.priceDec.comparedTo(takerPriceDec) >= 0;
        if (!crosses) {
          break; // Sorted book means no further orders can cross
        }
      }

      // Self-trade prevention: cancel-taker / block crossing own resting order
      if (maker.userId === params.userId) {
        selfTradeBlocked = true;
        break;
      }

      const fillQty = cmpDec(maker.remainingQuantity, remaining) <= 0 ? maker.remainingQuantity : remaining;
      const fillPrice = maker.price;
      const quoteAmount = mulDec(fillPrice, fillQty);

      maker.remainingQuantity = subDec(maker.remainingQuantity, fillQty);
      remaining = subDec(remaining, fillQty);

      fills.push({
        makerOrderId: maker.orderId,
        makerUserId: maker.userId,
        makerLimitPrice: maker.price,
        price: fillPrice,
        quantity: fillQty,
        quoteAmount,
        makerRemainingAfter: maker.remainingQuantity,
      });

      if (!isPositiveDec(maker.remainingQuantity)) {
        this.orderSideIndex.delete(maker.orderId);
        oppositeBook.splice(i, 1);
      } else {
        i += 1;
      }
    }

    const shouldRest =
      params.type === OrderType.LIMIT &&
      params.timeInForce === TimeInForce.GTC &&
      isPositiveDec(remaining) &&
      !selfTradeBlocked;

    if (shouldRest && params.price !== null) {
      this.seedRestingOrder({
        orderId: params.orderId,
        userId: params.userId,
        side: params.side,
        price: params.price,
        remainingQuantity: remaining,
        sequenceNumber: params.sequenceNumber,
        placedAtMs: params.placedAtMs,
      });
    }

    const cancelledRemainder = isPositiveDec(remaining) && !shouldRest;

    return {
      fills,
      takerRemainingQuantity: remaining,
      restOnBook: shouldRest,
      cancelledRemainder,
      selfTradeBlocked,
    };
  }

  getSnapshot(depth = 20): OrderBookSnapshotDto {
    this.sequenceCounter += 1;

    const aggregate = (orders: BookOrder[]): OrderBookLevelDto[] => {
      const levels = new Map<string, { quantity: string; orderCount: number }>();
      for (const o of orders) {
        const cur = levels.get(o.price) ?? { quantity: '0', orderCount: 0 };
        cur.quantity = addDec(cur.quantity, o.remainingQuantity);
        cur.orderCount += 1;
        levels.set(o.price, cur);
      }

      const rows: OrderBookLevelDto[] = [];
      let cumulative = '0';
      for (const [price, info] of levels.entries()) {
        if (rows.length >= depth) break;
        cumulative = addDec(cumulative, info.quantity);
        rows.push({
          price,
          quantity: info.quantity,
          total: cumulative,
          orderCount: info.orderCount,
        });
      }
      return rows;
    };

    const bids = aggregate(this.bids);
    const asks = aggregate(this.asks);
    const bestBid = bids[0]?.price;
    const bestAsk = asks[0]?.price;
    const spread = bestBid && bestAsk ? subDec(bestAsk, bestBid) : null;

    return {
      symbol: this.symbol,
      source: MarketDataSource.VISIONX_INTERNAL,
      sequence: this.sequenceCounter,
      bids,
      asks,
      spread,
      updatedAt: new Date().toISOString(),
    };
  }
}
