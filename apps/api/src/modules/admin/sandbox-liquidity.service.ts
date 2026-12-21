import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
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
import { ExchangeEventsService } from '../../common/events/exchange-events.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MarketDataService } from '../market-data/market-data.service';
import { OrdersService } from '../orders/orders.service';

const SPREAD_OFFSETS = [0.0006, 0.0014, 0.0025, 0.004, 0.006, 0.009] as const;
const LEVEL_QUOTE_NOTIONALS = [1600, 1800, 2000, 2200, 2400, 2600] as const;
const DRIFT_TOLERANCE = 0.0003; // 0.03%
const STARTUP_KICK_MS = 800;
const REBALANCE_INTERVAL_MS = 20000;
const POST_FILL_DEBOUNCE_MS = 1500;

interface PairRow {
  id: string;
  symbol: string;
  baseAssetId: string;
  quoteAssetId: string;
  tickSize: { toFixed(): string };
  stepSize: { toFixed(): string };
  minOrderQty: { toFixed(): string };
  maxOrderQty: { toFixed(): string };
  minNotional: { toFixed(): string };
}

interface TargetQuoteLevel {
  bidPrice: string;
  askPrice: string;
  quantity: string;
}

@Injectable()
export class SandboxLiquidityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SandboxLiquidityService.name);
  private startupTimer: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly postFillTimers = new Map<string, NodeJS.Timeout>();
  private readonly pairLocks = new Map<string, Promise<unknown>>();
  private readonly activeOrderIdsByPair = new Map<string, string[]>();
  private unsubscribeTrade: (() => void) | null = null;
  private unsubscribeAnchor: (() => void) | null = null;

  private enabled = true;
  private lastTickAt: string | null = null;
  private rebalancingAll = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly marketData: MarketDataService,
    private readonly ordersService: OrdersService,
    @Optional() private readonly events?: ExchangeEventsService,
  ) {}

  onModuleInit(): void {
    if (this.configService.get<string>('NODE_ENV') === 'test') {
      this.enabled = false;
      this.marketData.setSandboxLiquidityEnabled(false);
      return;
    }

    this.marketData.setSandboxLiquidityEnabled(this.enabled);

    if (this.events) {
      this.unsubscribeTrade = this.events.on('market.trade', ({ symbol }) => {
        this.schedulePostFillReplenish(symbol);
      });
      this.unsubscribeAnchor = this.events.on('market.anchor_shifted', ({ symbol }) => {
        this.schedulePostFillReplenish(symbol, 400);
      });
    }

    this.startupTimer = setTimeout(() => {
      void this.rebalanceQuotes();
    }, STARTUP_KICK_MS);

    this.timer = setInterval(() => {
      void this.rebalanceQuotes();
    }, REBALANCE_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.timer) clearInterval(this.timer);
    for (const t of this.postFillTimers.values()) {
      clearTimeout(t);
    }
    this.postFillTimers.clear();
    if (this.unsubscribeTrade) {
      this.unsubscribeTrade();
      this.unsubscribeTrade = null;
    }
    if (this.unsubscribeAnchor) {
      this.unsubscribeAnchor();
      this.unsubscribeAnchor = null;
    }
  }

  private getActiveQuotesCount(): number {
    let count = 0;
    for (const ids of this.activeOrderIdsByPair.values()) {
      count += ids.length;
    }
    return count;
  }

  getStatus() {
    return {
      enabled: this.enabled,
      botEmail: 'liquidity-bot@visionx.local',
      label: 'SANDBOX_LIQUIDITY (Explicitly labeled simulated counterparty)',
      activeQuotesCount: this.getActiveQuotesCount(),
      lastTickAt: this.lastTickAt,
    };
  }

  async setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.marketData.setSandboxLiquidityEnabled(enabled);

    if (!enabled) {
      for (const t of this.postFillTimers.values()) {
        clearTimeout(t);
      }
      this.postFillTimers.clear();
      await Promise.allSettled(Array.from(this.pairLocks.values()));
      await this.cancelAllBotOrders();
    } else {
      await this.rebalanceQuotes();
    }
    return this.getStatus();
  }

  schedulePostFillReplenish(symbol: string, delayMs = POST_FILL_DEBOUNCE_MS): void {
    if (!this.enabled) return;
    const normalized = symbol.trim().toUpperCase();
    const existing = this.postFillTimers.get(normalized);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.postFillTimers.delete(normalized);
      void this.rebalancePairBySymbol(normalized);
    }, delayMs);
    this.postFillTimers.set(normalized, timer);
  }

  private runPairSerialized<T>(symbol: string, task: () => Promise<T>): Promise<T> {
    const key = symbol.toUpperCase();
    const prev = this.pairLocks.get(key) ?? Promise.resolve();
    const next = prev.then(task, task);
    const tracked = next.catch(() => {});
    this.pairLocks.set(key, tracked);
    return next;
  }

  private async getBotUser() {
    try {
      return await this.prisma.user.findUnique({
        where: { email: 'liquidity-bot@visionx.local' },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'DB unavailable';
      this.logger.warn(`Liquidity bot user lookup failed: ${msg}`);
      return null;
    }
  }

  async cancelAllBotOrders(): Promise<void> {
    try {
      await Promise.allSettled(Array.from(this.pairLocks.values()));
      const bot = await this.getBotUser();
      if (!bot) return;

      const openOrders = await this.prisma.order.findMany({
        where: {
          userId: bot.id,
          status: { in: ['OPEN', 'PARTIALLY_FILLED'] },
        },
        select: { id: true, tradingPair: { select: { symbol: true } } },
      });

      for (const o of openOrders) {
        try {
          await this.ordersService.cancelOrder(bot.id, o.id);
        } catch {
          // Already filled or cancelled
        }
      }
      this.activeOrderIdsByPair.clear();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'DB unavailable';
      this.logger.warn(`Failed cancelling bot orders: ${msg}`);
    }
  }

  async rebalanceQuotes(): Promise<void> {
    if (!this.enabled || this.rebalancingAll) return;
    this.rebalancingAll = true;

    try {
      const bot = await this.getBotUser();
      if (!bot) return;

      const pairs = await this.prisma.tradingPair.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { symbol: 'asc' },
      });

      for (const pair of pairs) {
        if (!this.enabled) break;
        await this.runPairSerialized(pair.symbol, () =>
          this.rebalancePairInternal(bot.id, pair as unknown as PairRow),
        );
      }

      this.lastTickAt = new Date().toISOString();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Sandbox liquidity rebalance error: ${msg}`);
    } finally {
      this.rebalancingAll = false;
    }
  }

  async rebalancePairBySymbol(symbol: string): Promise<void> {
    if (!this.enabled) return;

    try {
      const bot = await this.getBotUser();
      if (!bot) return;

      const pair = await this.prisma.tradingPair.findUnique({
        where: { symbol: symbol.toUpperCase() },
      });
      if (!pair || pair.status !== 'ACTIVE') return;

      await this.runPairSerialized(pair.symbol, () =>
        this.rebalancePairInternal(bot.id, pair as unknown as PairRow),
      );
      this.lastTickAt = new Date().toISOString();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Sandbox liquidity pair replenish error (${symbol}): ${msg}`);
    }
  }

  private buildTargetLevels(pair: PairRow, refPrice: number): TargetQuoteLevel[] {
    const tick = pair.tickSize.toFixed();
    const step = pair.stepSize.toFixed();
    const minQty = pair.minOrderQty.toFixed();
    const maxQty = quantizeDown(pair.maxOrderQty.toFixed(), step);
    const minNotional = pair.minNotional.toFixed();
    const refStr = String(refPrice);

    const levels: TargetQuoteLevel[] = [];

    for (let i = 0; i < SPREAD_OFFSETS.length; i++) {
      const offsetStr = String(SPREAD_OFFSETS[i]);
      const notionalStr = String(LEVEL_QUOTE_NOTIONALS[i]);

      const bidPrice = quantizeDown(mulDec(refStr, subDec('1', offsetStr)), tick);
      const askPrice = quantizeDown(mulDec(refStr, addDec('1', offsetStr)), tick);

      if (
        !isPositiveDec(bidPrice) ||
        !isPositiveDec(askPrice) ||
        cmpDec(bidPrice, askPrice) >= 0
      ) {
        continue;
      }

      let qty = quantizeDown(divDec(notionalStr, refStr, 12), step);
      if (cmpDec(qty, minQty) < 0) {
        qty = minQty;
      }
      if (cmpDec(qty, maxQty) > 0) {
        qty = maxQty;
      }

      if (cmpDec(mulDec(bidPrice, qty), minNotional) < 0) {
        const minNeeded = divDec(minNotional, bidPrice, 12);
        const baseQ = quantizeDown(minNeeded, step);
        qty =
          cmpDec(mulDec(bidPrice, baseQ), minNotional) >= 0
            ? baseQ
            : addDec(baseQ, step);
        if (cmpDec(qty, maxQty) > 0) {
          qty = maxQty;
        }
      }

      if (
        cmpDec(qty, minQty) >= 0 &&
        cmpDec(mulDec(bidPrice, qty), minNotional) >= 0
      ) {
        levels.push({ bidPrice, askPrice, quantity: qty });
      }
    }

    return levels;
  }

  private isWithinTolerance(
    existingOrders: Array<{
      id: string;
      side: string;
      price: { toFixed(): string } | null;
    }>,
    targets: TargetQuoteLevel[],
  ): boolean {
    if (targets.length === 0) return false;

    const existingBids = existingOrders
      .filter((o) => o.side === OrderSide.BUY && o.price !== null)
      .sort((a, b) => Number(b.price!.toFixed()) - Number(a.price!.toFixed()));

    const existingAsks = existingOrders
      .filter((o) => o.side === OrderSide.SELL && o.price !== null)
      .sort((a, b) => Number(a.price!.toFixed()) - Number(b.price!.toFixed()));

    if (
      existingBids.length !== targets.length ||
      existingAsks.length !== targets.length
    ) {
      return false;
    }

    const bestBid = Number(existingBids[0].price!.toFixed());
    const bestAsk = Number(existingAsks[0].price!.toFixed());
    if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk) || bestBid >= bestAsk) {
      return false;
    }

    for (let i = 0; i < targets.length; i++) {
      const actualBid = Number(existingBids[i].price!.toFixed());
      const targetBid = Number(targets[i].bidPrice);
      const actualAsk = Number(existingAsks[i].price!.toFixed());
      const targetAsk = Number(targets[i].askPrice);

      const bidDrift = Math.abs(actualBid - targetBid) / targetBid;
      const askDrift = Math.abs(actualAsk - targetAsk) / targetAsk;

      if (bidDrift >= DRIFT_TOLERANCE || askDrift >= DRIFT_TOLERANCE) {
        return false;
      }
    }

    return true;
  }

  private async rebalancePairInternal(botId: string, pair: PairRow): Promise<void> {
    if (!this.enabled) return;

    const refPrice = this.marketData.getReferencePriceNumber(pair.symbol);
    if (!refPrice || refPrice <= 0) return;

    const targets = this.buildTargetLevels(pair, refPrice);
    if (targets.length === 0) return;

    const existingOrders = await this.prisma.order.findMany({
      where: {
        userId: botId,
        tradingPairId: pair.id,
        status: { in: ['OPEN', 'PARTIALLY_FILLED'] },
      },
      orderBy: { placedAt: 'asc' },
    });

    if (this.isWithinTolerance(existingOrders, targets)) {
      this.activeOrderIdsByPair.set(
        pair.symbol,
        existingOrders.map((o) => o.id),
      );
      return;
    }

    // Cancel stale/crossing bot orders for THIS pair BEFORE placing new quotes
    // to release locked funds and prevent SELF_TRADE_PREVENTED.
    for (const oldOrder of existingOrders) {
      try {
        await this.ordersService.cancelOrder(botId, oldOrder.id);
      } catch {
        // Order may have filled concurrently
      }
    }

    if (!this.enabled) return;

    let availBase = '0';
    let availQuote = '0';
    let enforceBalances = false;

    if (typeof this.prisma.wallet?.findMany === 'function') {
      const wallets = await this.prisma.wallet.findMany({
        where: {
          userId: botId,
          assetId: { in: [pair.baseAssetId, pair.quoteAssetId] },
        },
        select: { assetId: true, availableBalance: true },
      });
      if (Array.isArray(wallets)) {
        enforceBalances = true;
        for (const w of wallets) {
          if (w.assetId === pair.baseAssetId) {
            availBase = w.availableBalance.toFixed();
          } else if (w.assetId === pair.quoteAssetId) {
            availQuote = w.availableBalance.toFixed();
          }
        }
      }
    }

    const step = pair.stepSize.toFixed();
    const minQty = pair.minOrderQty.toFixed();
    const minNotional = pair.minNotional.toFixed();
    const createdIds: string[] = [];

    for (const lvl of targets) {
      if (!this.enabled) break;

      // 1. Place BID
      let bidQty = lvl.quantity;
      if (enforceBalances) {
        const neededQuote = mulDec(lvl.bidPrice, bidQty);
        if (cmpDec(availQuote, neededQuote) < 0) {
          bidQty = quantizeDown(divDec(availQuote, lvl.bidPrice, 12), step);
        }
      }

      const bidNotional = mulDec(lvl.bidPrice, bidQty);
      if (
        this.enabled &&
        isPositiveDec(bidQty) &&
        cmpDec(bidQty, minQty) >= 0 &&
        cmpDec(bidNotional, minNotional) >= 0 &&
        (!enforceBalances || cmpDec(availQuote, bidNotional) >= 0)
      ) {
        try {
          const bidOrder = await this.ordersService.placeOrder(botId, {
            symbol: pair.symbol,
            side: OrderSide.BUY,
            type: OrderType.LIMIT,
            timeInForce: TimeInForce.GTC,
            price: lvl.bidPrice,
            quantity: bidQty,
          });
          createdIds.push(bidOrder.id);
          if (enforceBalances) {
            availQuote = subDec(availQuote, bidNotional);
          }
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Bid skipped';
          this.logger.debug(`Skipped bot bid ${pair.symbol} @ ${lvl.bidPrice}: ${msg}`);
        }
      }

      if (!this.enabled) break;

      // 2. Place ASK
      let askQty = lvl.quantity;
      if (enforceBalances && cmpDec(availBase, askQty) < 0) {
        askQty = quantizeDown(availBase, step);
      }

      const askNotional = mulDec(lvl.askPrice, askQty);
      if (
        this.enabled &&
        isPositiveDec(askQty) &&
        cmpDec(askQty, minQty) >= 0 &&
        cmpDec(askNotional, minNotional) >= 0 &&
        (!enforceBalances || cmpDec(availBase, askQty) >= 0)
      ) {
        try {
          const askOrder = await this.ordersService.placeOrder(botId, {
            symbol: pair.symbol,
            side: OrderSide.SELL,
            type: OrderType.LIMIT,
            timeInForce: TimeInForce.GTC,
            price: lvl.askPrice,
            quantity: askQty,
          });
          createdIds.push(askOrder.id);
          if (enforceBalances) {
            availBase = subDec(availBase, askQty);
          }
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Ask skipped';
          this.logger.debug(`Skipped bot ask ${pair.symbol} @ ${lvl.askPrice}: ${msg}`);
        }
      }
    }

    this.activeOrderIdsByPair.set(pair.symbol, createdIds);
  }
}
