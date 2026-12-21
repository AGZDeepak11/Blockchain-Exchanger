import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerTransactionType,
  NotificationType,
  OrderEventType,
  OrderSide as PrismaOrderSide,
  OrderStatus as PrismaOrderStatus,
  OrderType as PrismaOrderType,
  TimeInForce as PrismaTimeInForce,
} from '@prisma/client';
import {
  ConversionReceiptDto,
  ConvertAssetLegDto,
  ConvertAssetsInput,
  CreateOrderInput,
  MarketDataSource,
  OrderBookSnapshotDto,
  OrderDto,
  OrderSide,
  OrderStatus,
  OrderType,
  PublicTradeDto,
  TimeInForce,
  UserTradeDto,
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
import { AuditService } from '../audit/audit.module';
import { FeesService } from '../fees/fees.module';
import { LedgerPosting, LedgerService } from '../ledger/ledger.module';
import { MarketDataService } from '../market-data/market-data.service';
import { MatchingEngineService } from '../matching-engine/matching-engine.service';
import { NotificationsService } from '../notifications/notifications.module';
import { RiskService } from '../risk/risk.module';
import { WalletsService } from '../wallets/wallets.service';

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrdersService.name);
  private unsubscribeTicker: (() => void) | null = null;
  private readonly evaluatingStopSymbols = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly risk: RiskService,
    private readonly fees: FeesService,
    private readonly ledger: LedgerService,
    private readonly matchingEngine: MatchingEngineService,
    private readonly wallets: WalletsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly events: ExchangeEventsService,
    @Optional() private readonly marketData?: MarketDataService,
  ) {}

  onModuleInit(): void {
    this.unsubscribeTicker = this.events.on('market.ticker', ({ symbol, payload }) => {
      const lastPrice =
        payload && typeof payload === 'object' && 'lastPrice' in payload
          ? String((payload as { lastPrice?: unknown }).lastPrice ?? '')
          : '';
      if (!lastPrice || !isPositiveDec(lastPrice)) return;
      void this.evaluateStopLimitOrders(symbol, lastPrice).catch((err) => {
        this.logger.warn(
          `Stop-limit evaluation failed for ${symbol}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    });
  }

  onModuleDestroy(): void {
    if (this.unsubscribeTicker) {
      this.unsubscribeTicker();
      this.unsubscribeTicker = null;
    }
  }

  private annotateOrderBook(snapshot: OrderBookSnapshotDto): OrderBookSnapshotDto {
    const sandboxEnabled = this.marketData?.isSandboxLiquidityEnabled() ?? true;
    if (!sandboxEnabled) {
      return {
        ...snapshot,
        source: MarketDataSource.VISIONX_INTERNAL,
        sourceLabel: 'VISIONX INTERNAL BOOK · USER ORDERS ONLY',
        liquidityProvider: 'USER_ONLY',
        isFallbackLiquidity: false,
      };
    }

    const refMeta = this.marketData?.getReferenceMeta(snapshot.symbol);
    const provider = refMeta?.provider ?? 'SYNTHETIC';
    const isFallbackLiquidity = refMeta ? refMeta.isSynthetic : true;
    const refTag = provider === 'SYNTHETIC' ? 'SYNTHETIC REF' : `${provider} REF`;

    return {
      ...snapshot,
      source: MarketDataSource.VISIONX_INTERNAL,
      sourceLabel: `VISIONX INTERNAL BOOK · SANDBOX LIQUIDITY (${refTag})`,
      liquidityProvider: provider,
      isFallbackLiquidity,
    };
  }

  private toOrderDto(order: {
    id: string;
    tradingPair: { symbol: string };
    side: PrismaOrderSide;
    type: PrismaOrderType;
    timeInForce: PrismaTimeInForce;
    status: PrismaOrderStatus;
    price: { toFixed(): string } | null;
    stopPrice?: { toFixed(): string } | null;
    triggeredAt?: Date | null;
    quantity: { toFixed(): string };
    filledQuantity: { toFixed(): string };
    remainingQuantity: { toFixed(): string };
    reservedQuoteAmount: { toFixed(): string };
    rejectReason: string | null;
    placedAt: Date;
    updatedAt: Date;
    closedAt: Date | null;
  }): OrderDto {
    return {
      id: order.id,
      symbol: order.tradingPair.symbol,
      side: order.side as unknown as OrderSide,
      type: order.type as unknown as OrderType,
      timeInForce: order.timeInForce as unknown as TimeInForce,
      status: order.status as unknown as OrderStatus,
      price: order.price ? order.price.toFixed() : null,
      stopPrice: order.stopPrice ? order.stopPrice.toFixed() : null,
      triggeredAt: order.triggeredAt?.toISOString() ?? null,
      quantity: order.quantity.toFixed(),
      filledQuantity: order.filledQuantity.toFixed(),
      remainingQuantity: order.remainingQuantity.toFixed(),
      reservedQuoteAmount: order.reservedQuoteAmount.toFixed(),
      rejectReason: order.rejectReason,
      placedAt: order.placedAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      closedAt: order.closedAt?.toISOString() ?? null,
    };
  }

  async placeOrder(userId: string, input: CreateOrderInput): Promise<OrderDto> {
    const symbol = input.symbol.trim().toUpperCase();
    const idempotencyKey = input.idempotencyKey ?? `ord-${userId}-${randomUUID()}`;

    const existingOrder = await this.prisma.order.findUnique({
      where: { idempotencyKey },
      include: { tradingPair: { select: { symbol: true } } },
    });
    if (existingOrder) {
      return this.toOrderDto(existingOrder);
    }

    const pair = await this.risk.validateOrderPlacement({
      userId,
      symbol,
      type: input.type,
      price: input.price,
      stopPrice: input.stopPrice,
      quantity: input.quantity,
    });

    if (input.type === OrderType.STOP_LIMIT) {
      return this.placeStopLimitOrder(userId, idempotencyKey, pair, input);
    }

    const settled = await this.matchingEngine.runSerialized(pair.symbol, async (liveBook) => {
      const bookCopy = liveBook.clone();
      const orderId = randomUUID();
      const seqNum = this.matchingEngine.nextSequence();
      const placedAt = new Date();

      let effectiveQuantity = input.quantity;
      let reserveAssetId = pair.baseAssetId;
      let reserveAssetSymbol = pair.baseAsset.symbol;
      let reserveAmount = input.quantity;
      let initialReservedQuote = '0';

      if (input.type === OrderType.MARKET) {
        if (input.side === OrderSide.BUY) {
          const preview = bookCopy.previewMarketBuyQuote(userId, input.quantity);
          if (!isPositiveDec(preview.fillableQty)) {
            throw new BadRequestException({
              code: 'NO_LIQUIDITY',
              message: `No ask liquidity available on ${pair.symbol} order book`,
            });
          }
          effectiveQuantity = preview.fillableQty;
          reserveAssetId = pair.quoteAssetId;
          reserveAssetSymbol = pair.quoteAsset.symbol;
          reserveAmount = preview.requiredQuote;
          initialReservedQuote = preview.requiredQuote;
        } else {
          const fillableQty = bookCopy.previewMarketSellQty(userId, input.quantity);
          if (!isPositiveDec(fillableQty)) {
            throw new BadRequestException({
              code: 'NO_LIQUIDITY',
              message: `No bid liquidity available on ${pair.symbol} order book`,
            });
          }
          effectiveQuantity = fillableQty;
          reserveAssetId = pair.baseAssetId;
          reserveAssetSymbol = pair.baseAsset.symbol;
          reserveAmount = fillableQty;
        }
      } else {
        // LIMIT order
        if (input.side === OrderSide.BUY) {
          const totalQuote = mulDec(input.price!, input.quantity);
          reserveAssetId = pair.quoteAssetId;
          reserveAssetSymbol = pair.quoteAsset.symbol;
          reserveAmount = totalQuote;
          initialReservedQuote = totalQuote;
        } else {
          reserveAssetId = pair.baseAssetId;
          reserveAssetSymbol = pair.baseAsset.symbol;
          reserveAmount = input.quantity;
        }
      }

      const matchResult = bookCopy.matchOrder({
        orderId,
        userId,
        side: input.side,
        type: input.type,
        timeInForce: input.type === OrderType.MARKET ? TimeInForce.IOC : input.timeInForce,
        price: input.price ?? null,
        quantity: effectiveQuantity,
        sequenceNumber: seqNum,
        placedAtMs: placedAt.getTime(),
      });

      if (matchResult.selfTradeBlocked && matchResult.fills.length === 0) {
        throw new BadRequestException({
          code: 'SELF_TRADE_PREVENTED',
          message: 'Self-trade prevention blocked crossing your own resting order',
        });
      }

      if (
        input.type === OrderType.LIMIT &&
        input.timeInForce === TimeInForce.FOK &&
        matchResult.fills.length === 0
      ) {
        throw new BadRequestException({
          code: 'FOK_NOT_FILLED',
          message: 'Fill-Or-Kill order could not be completely filled immediately',
        });
      }

      const takerFees = await this.fees.getEffectiveFeeRates(userId, pair.id);

      const dbOutcome = await this.prisma.$transaction(async (tx) => {
        // 1. Reserve funds from USER_AVAILABLE -> USER_LOCKED
        const takerReserveAccs = await this.ledger.getOrCreateUserAccounts(
          tx,
          userId,
          reserveAssetId,
          reserveAssetSymbol,
        );

        if (cmpDec(takerReserveAccs.available.balance.toFixed(), reserveAmount) < 0) {
          throw new BadRequestException({
            code: 'INSUFFICIENT_FUNDS',
            message: `Insufficient available ${reserveAssetSymbol} balance. Required: ${reserveAmount}, Available: ${takerReserveAccs.available.balance.toFixed()}`,
          });
        }

        const totalFilled = matchResult.fills.reduce(
          (acc, f) => addDec(acc, f.quantity),
          '0',
        );
        const remainingQty = subDec(input.quantity, totalFilled);

        let finalStatus: PrismaOrderStatus;
        if (!isPositiveDec(remainingQty)) {
          finalStatus = PrismaOrderStatus.FILLED;
        } else if (matchResult.restOnBook) {
          finalStatus = isPositiveDec(totalFilled)
            ? PrismaOrderStatus.PARTIALLY_FILLED
            : PrismaOrderStatus.OPEN;
        } else {
          finalStatus = PrismaOrderStatus.CANCELLED;
        }

        const isClosed =
          finalStatus === PrismaOrderStatus.FILLED ||
          finalStatus === PrismaOrderStatus.CANCELLED;

        let remainingReservedQuote = initialReservedQuote;

        // 2. Create taker Order record
        const takerOrder = await tx.order.create({
          data: {
            id: orderId,
            userId,
            tradingPairId: pair.id,
            clientOrderId: input.clientOrderId ?? null,
            idempotencyKey,
            side: input.side as unknown as PrismaOrderSide,
            type: input.type as unknown as PrismaOrderType,
            timeInForce: (input.type === OrderType.MARKET
              ? TimeInForce.IOC
              : input.timeInForce) as unknown as PrismaTimeInForce,
            status: PrismaOrderStatus.OPEN,
            price: input.price ?? null,
            quantity: input.quantity,
            filledQuantity: '0',
            remainingQuantity: input.quantity,
            reservedQuoteAmount: initialReservedQuote,
            sequenceNumber: BigInt(seqNum),
            placedAt,
          },
        });

        await tx.orderEvent.create({
          data: {
            orderId: takerOrder.id,
            eventType: OrderEventType.CREATED,
            payload: { side: input.side, type: input.type, quantity: input.quantity, price: input.price },
          },
        });

        await this.ledger.postBalancedTransaction(tx, {
          idempotencyKey: `reserve:${takerOrder.id}`,
          txType: LedgerTransactionType.ORDER_RESERVATION,
          referenceType: 'ORDER',
          referenceId: takerOrder.id,
          description: `Reserve ${reserveAmount} ${reserveAssetSymbol} for ${input.side} ${pair.symbol}`,
          postings: [
            {
              accountId: takerReserveAccs.available.id,
              assetId: reserveAssetId,
              direction: LedgerEntryDirection.DEBIT,
              amount: reserveAmount,
            },
            {
              accountId: takerReserveAccs.locked.id,
              assetId: reserveAssetId,
              direction: LedgerEntryDirection.CREDIT,
              amount: reserveAmount,
            },
          ],
        });

        await tx.orderEvent.create({
          data: {
            orderId: takerOrder.id,
            eventType: OrderEventType.FUNDS_RESERVED,
            payload: { asset: reserveAssetSymbol, amount: reserveAmount },
          },
        });

        // 3. Settle every deterministic fill atomically
        const createdTrades: Array<{
          id: string;
          symbol: string;
          price: string;
          quantity: string;
          quoteAmount: string;
          takerSide: OrderSide;
          isSimulated: boolean;
          executedAt: string;
          makerUserId: string;
          makerOrderId: string;
        }> = [];

        const feeBaseAccount = await this.ledger.getSystemAccount(
          tx,
          pair.baseAssetId,
          pair.baseAsset.symbol,
          LedgerAccountType.SYSTEM_FEE_REVENUE,
        );
        const feeQuoteAccount = await this.ledger.getSystemAccount(
          tx,
          pair.quoteAssetId,
          pair.quoteAsset.symbol,
          LedgerAccountType.SYSTEM_FEE_REVENUE,
        );

        for (let idx = 0; idx < matchResult.fills.length; idx++) {
          const fill = matchResult.fills[idx];
          const makerOrder = await tx.order.findUniqueOrThrow({
            where: { id: fill.makerOrderId },
          });

          const makerFees = await this.fees.getEffectiveFeeRates(fill.makerUserId, pair.id, tx);

          const buyerUserId = input.side === OrderSide.BUY ? userId : fill.makerUserId;
          const sellerUserId = input.side === OrderSide.SELL ? userId : fill.makerUserId;

          const buyerBaseAccs = await this.ledger.getOrCreateUserAccounts(
            tx,
            buyerUserId,
            pair.baseAssetId,
            pair.baseAsset.symbol,
          );
          const buyerQuoteAccs = await this.ledger.getOrCreateUserAccounts(
            tx,
            buyerUserId,
            pair.quoteAssetId,
            pair.quoteAsset.symbol,
          );
          const sellerBaseAccs = await this.ledger.getOrCreateUserAccounts(
            tx,
            sellerUserId,
            pair.baseAssetId,
            pair.baseAsset.symbol,
          );
          const sellerQuoteAccs = await this.ledger.getOrCreateUserAccounts(
            tx,
            sellerUserId,
            pair.quoteAssetId,
            pair.quoteAsset.symbol,
          );

          // Buyer pays fee in received Base asset; Seller pays fee in received Quote asset
          const buyerFeeRate =
            input.side === OrderSide.BUY ? takerFees.takerFeeRate : makerFees.makerFeeRate;
          const sellerFeeRate =
            input.side === OrderSide.SELL ? takerFees.takerFeeRate : makerFees.makerFeeRate;

          const buyerFeeBase = this.fees.calculateFee(fill.quantity, buyerFeeRate, '0.00000001');
          const sellerFeeQuote = this.fees.calculateFee(fill.quoteAmount, sellerFeeRate, '0.00000001');

          const makerFeeAmount = input.side === OrderSide.BUY ? sellerFeeQuote : buyerFeeBase;
          const takerFeeAmount = input.side === OrderSide.BUY ? buyerFeeBase : sellerFeeQuote;

          const buyerNetBase = subDec(fill.quantity, buyerFeeBase);
          const sellerNetQuote = subDec(fill.quoteAmount, sellerFeeQuote);

          const trade = await tx.trade.create({
            data: {
              tradingPairId: pair.id,
              makerOrderId: fill.makerOrderId,
              takerOrderId: takerOrder.id,
              makerUserId: fill.makerUserId,
              takerUserId: userId,
              takerSide: input.side as unknown as PrismaOrderSide,
              price: fill.price,
              quantity: fill.quantity,
              quoteAmount: fill.quoteAmount,
              makerFeeAmount,
              takerFeeAmount,
              isSimulated: true,
            },
          });

          const postings: LedgerPosting[] = [
            // Quote leg: Buyer LOCKED -> Seller AVAILABLE + Fee Revenue
            {
              accountId: buyerQuoteAccs.locked.id,
              assetId: pair.quoteAssetId,
              direction: LedgerEntryDirection.DEBIT,
              amount: fill.quoteAmount,
            },
            {
              accountId: sellerQuoteAccs.available.id,
              assetId: pair.quoteAssetId,
              direction: LedgerEntryDirection.CREDIT,
              amount: sellerNetQuote,
            },
            // Base leg: Seller LOCKED -> Buyer AVAILABLE + Fee Revenue
            {
              accountId: sellerBaseAccs.locked.id,
              assetId: pair.baseAssetId,
              direction: LedgerEntryDirection.DEBIT,
              amount: fill.quantity,
            },
            {
              accountId: buyerBaseAccs.available.id,
              assetId: pair.baseAssetId,
              direction: LedgerEntryDirection.CREDIT,
              amount: buyerNetBase,
            },
          ];

          if (isPositiveDec(sellerFeeQuote)) {
            postings.push({
              accountId: feeQuoteAccount.id,
              assetId: pair.quoteAssetId,
              direction: LedgerEntryDirection.CREDIT,
              amount: sellerFeeQuote,
            });
          }
          if (isPositiveDec(buyerFeeBase)) {
            postings.push({
              accountId: feeBaseAccount.id,
              assetId: pair.baseAssetId,
              direction: LedgerEntryDirection.CREDIT,
              amount: buyerFeeBase,
            });
          }

          // Price improvement release when taker BUY limit price > execution fill price
          if (input.side === OrderSide.BUY && input.type === OrderType.LIMIT && input.price) {
            const lockedForFill = mulDec(input.price, fill.quantity);
            const improvement = subDec(lockedForFill, fill.quoteAmount);
            if (isPositiveDec(improvement)) {
              postings.push(
                {
                  accountId: buyerQuoteAccs.locked.id,
                  assetId: pair.quoteAssetId,
                  direction: LedgerEntryDirection.DEBIT,
                  amount: improvement,
                },
                {
                  accountId: buyerQuoteAccs.available.id,
                  assetId: pair.quoteAssetId,
                  direction: LedgerEntryDirection.CREDIT,
                  amount: improvement,
                },
              );
            }
            remainingReservedQuote = subDec(remainingReservedQuote, lockedForFill);
          } else if (input.side === OrderSide.BUY) {
            remainingReservedQuote = subDec(remainingReservedQuote, fill.quoteAmount);
          }

          await this.ledger.postBalancedTransaction(tx, {
            idempotencyKey: `settle:${trade.id}`,
            txType: LedgerTransactionType.TRADE_SETTLEMENT,
            referenceType: 'TRADE',
            referenceId: trade.id,
            description: `Spot trade ${pair.symbol}: ${fill.quantity} @ ${fill.price}`,
            postings,
          });

          // Update maker order
          const nextMakerFilled = addDec(makerOrder.filledQuantity.toFixed(), fill.quantity);
          const nextMakerRemaining = fill.makerRemainingAfter;
          const makerClosed = !isPositiveDec(nextMakerRemaining);
          const nextMakerQuoteReserved =
            makerOrder.side === PrismaOrderSide.BUY
              ? subDec(makerOrder.reservedQuoteAmount.toFixed(), fill.quoteAmount)
              : '0';

          await tx.order.update({
            where: { id: makerOrder.id },
            data: {
              filledQuantity: nextMakerFilled,
              remainingQuantity: nextMakerRemaining,
              reservedQuoteAmount: nextMakerQuoteReserved,
              status: makerClosed ? PrismaOrderStatus.FILLED : PrismaOrderStatus.PARTIALLY_FILLED,
              closedAt: makerClosed ? new Date() : null,
            },
          });

          await tx.orderEvent.create({
            data: {
              orderId: makerOrder.id,
              eventType: makerClosed ? OrderEventType.FILLED : OrderEventType.PARTIALLY_FILLED,
              payload: { tradeId: trade.id, price: fill.price, quantity: fill.quantity },
            },
          });

          createdTrades.push({
            id: trade.id,
            symbol: pair.symbol,
            price: fill.price,
            quantity: fill.quantity,
            quoteAmount: fill.quoteAmount,
            takerSide: input.side,
            isSimulated: true,
            executedAt: trade.executedAt.toISOString(),
            makerUserId: fill.makerUserId,
            makerOrderId: fill.makerOrderId,
          });
        }

        // 4. Release any unused lock if order does not rest on book (MARKET / IOC / FOK)
        if (isClosed && input.side === OrderSide.BUY && isPositiveDec(remainingReservedQuote)) {
          await this.ledger.postBalancedTransaction(tx, {
            idempotencyKey: `release-rem:${takerOrder.id}`,
            txType: LedgerTransactionType.ORDER_RELEASE,
            referenceType: 'ORDER',
            referenceId: takerOrder.id,
            description: `Release unused quote reservation on closed order ${takerOrder.id}`,
            postings: [
              {
                accountId: takerReserveAccs.locked.id,
                assetId: reserveAssetId,
                direction: LedgerEntryDirection.DEBIT,
                amount: remainingReservedQuote,
              },
              {
                accountId: takerReserveAccs.available.id,
                assetId: reserveAssetId,
                direction: LedgerEntryDirection.CREDIT,
                amount: remainingReservedQuote,
              },
            ],
          });
          remainingReservedQuote = '0';
        }

        if (isClosed && input.side === OrderSide.SELL && !matchResult.restOnBook) {
          const unusedBase = subDec(reserveAmount, totalFilled);
          if (isPositiveDec(unusedBase)) {
            await this.ledger.postBalancedTransaction(tx, {
              idempotencyKey: `release-rem:${takerOrder.id}`,
              txType: LedgerTransactionType.ORDER_RELEASE,
              referenceType: 'ORDER',
              referenceId: takerOrder.id,
              description: `Release unused base reservation on closed order ${takerOrder.id}`,
              postings: [
                {
                  accountId: takerReserveAccs.locked.id,
                  assetId: reserveAssetId,
                  direction: LedgerEntryDirection.DEBIT,
                  amount: unusedBase,
                },
                {
                  accountId: takerReserveAccs.available.id,
                  assetId: reserveAssetId,
                  direction: LedgerEntryDirection.CREDIT,
                  amount: unusedBase,
                },
              ],
            });
          }
        }

        const updatedTakerOrder = await tx.order.update({
          where: { id: takerOrder.id },
          data: {
            filledQuantity: totalFilled,
            remainingQuantity: remainingQty,
            reservedQuoteAmount: remainingReservedQuote,
            status: finalStatus,
            closedAt: isClosed ? new Date() : null,
          },
          include: { tradingPair: { select: { symbol: true } } },
        });

        await tx.orderEvent.create({
          data: {
            orderId: takerOrder.id,
            eventType:
              finalStatus === PrismaOrderStatus.FILLED
                ? OrderEventType.FILLED
                : finalStatus === PrismaOrderStatus.CANCELLED
                  ? OrderEventType.CANCELLED
                  : OrderEventType.OPENED,
            payload: { filledQuantity: totalFilled, remainingQuantity: remainingQty },
          },
        });

        return { updatedTakerOrder, createdTrades };
      }, { maxWait: 10000, timeout: 20000 });

      // Commit the mutated book only after PostgreSQL transaction commits
      liveBook.replaceFrom(bookCopy);

      return dbOutcome;
    });

    const dto = this.toOrderDto(settled.updatedTakerOrder);

    await this.audit.record({
      actorId: userId,
      action: 'ORDER_PLACED',
      targetType: 'ORDER',
      targetId: dto.id,
      details: {
        symbol: dto.symbol,
        side: dto.side,
        type: dto.type,
        quantity: dto.quantity,
        filledQuantity: dto.filledQuantity,
        status: dto.status,
      },
    });

    // Emit real-time updates
    const snapshot = this.annotateOrderBook(this.matchingEngine.getBookSnapshot(pair.symbol));
    this.events.emit('market.orderbook', { symbol: pair.symbol, payload: snapshot });
    this.events.emit('user.order', { userId, payload: dto });

    const impactedUserIds = new Set<string>([userId]);
    for (const t of settled.createdTrades) {
      impactedUserIds.add(t.makerUserId);
      const publicTrade: PublicTradeDto = {
        id: t.id,
        symbol: t.symbol,
        price: t.price,
        quantity: t.quantity,
        quoteAmount: t.quoteAmount,
        takerSide: t.takerSide,
        isSimulated: true,
        executedAt: t.executedAt,
      };
      this.events.emit('market.trade', { symbol: pair.symbol, payload: publicTrade });
    }

    for (const uid of impactedUserIds) {
      const wallets = await this.wallets.getUserWallets(uid);
      this.events.emit('user.balance', { userId: uid, payload: wallets });
    }

    if (settled.createdTrades.length > 0) {
      await this.notifications.create({
        userId,
        type:
          dto.status === OrderStatus.FILLED
            ? NotificationType.ORDER_FILLED
            : NotificationType.ORDER_PARTIAL,
        title: `${dto.side} ${dto.symbol} ${dto.status === OrderStatus.FILLED ? 'Filled' : 'Partially Filled'}`,
        message: `Executed ${dto.filledQuantity} ${pair.baseAsset.symbol} across ${settled.createdTrades.length} fill(s).`,
      });
    }

    return dto;
  }

  private async placeStopLimitOrder(
    userId: string,
    idempotencyKey: string,
    pair: {
      id: string;
      symbol: string;
      baseAssetId: string;
      quoteAssetId: string;
      baseAsset: { symbol: string };
      quoteAsset: { symbol: string };
    },
    input: CreateOrderInput,
  ): Promise<OrderDto> {
    const orderId = randomUUID();
    const seqNum = this.matchingEngine.nextSequence();
    const placedAt = new Date();
    const limitPrice = input.price!;
    const stopPrice = input.stopPrice!;

    const isBuy = input.side === OrderSide.BUY;
    const reserveAssetId = isBuy ? pair.quoteAssetId : pair.baseAssetId;
    const reserveAssetSymbol = isBuy ? pair.quoteAsset.symbol : pair.baseAsset.symbol;
    const reserveAmount = isBuy ? mulDec(limitPrice, input.quantity) : input.quantity;
    const initialReservedQuote = isBuy ? reserveAmount : '0';

    const created = await this.prisma.$transaction(async (tx) => {
      const accs = await this.ledger.getOrCreateUserAccounts(
        tx,
        userId,
        reserveAssetId,
        reserveAssetSymbol,
      );

      if (cmpDec(accs.available.balance.toFixed(), reserveAmount) < 0) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_FUNDS',
          message: `Insufficient available ${reserveAssetSymbol} balance. Required: ${reserveAmount}, Available: ${accs.available.balance.toFixed()}`,
        });
      }

      const order = await tx.order.create({
        data: {
          id: orderId,
          userId,
          tradingPairId: pair.id,
          clientOrderId: input.clientOrderId ?? null,
          idempotencyKey,
          side: input.side as unknown as PrismaOrderSide,
          type: PrismaOrderType.STOP_LIMIT,
          timeInForce: input.timeInForce as unknown as PrismaTimeInForce,
          status: PrismaOrderStatus.PENDING,
          price: limitPrice,
          stopPrice,
          triggeredAt: null,
          quantity: input.quantity,
          filledQuantity: '0',
          remainingQuantity: input.quantity,
          reservedQuoteAmount: initialReservedQuote,
          sequenceNumber: BigInt(seqNum),
          placedAt,
        },
        include: { tradingPair: { select: { symbol: true } } },
      });

      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          eventType: OrderEventType.CREATED,
          payload: {
            side: input.side,
            type: OrderType.STOP_LIMIT,
            quantity: input.quantity,
            price: limitPrice,
            stopPrice,
          },
        },
      });

      await this.ledger.postBalancedTransaction(tx, {
        idempotencyKey: `reserve:${order.id}`,
        txType: LedgerTransactionType.ORDER_RESERVATION,
        referenceType: 'ORDER',
        referenceId: order.id,
        description: `Reserve ${reserveAmount} ${reserveAssetSymbol} for STOP_LIMIT ${input.side} ${pair.symbol} (stop ${stopPrice})`,
        postings: [
          {
            accountId: accs.available.id,
            assetId: reserveAssetId,
            direction: LedgerEntryDirection.DEBIT,
            amount: reserveAmount,
          },
          {
            accountId: accs.locked.id,
            assetId: reserveAssetId,
            direction: LedgerEntryDirection.CREDIT,
            amount: reserveAmount,
          },
        ],
      });

      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          eventType: OrderEventType.FUNDS_RESERVED,
          payload: { asset: reserveAssetSymbol, amount: reserveAmount },
        },
      });

      return order;
    });

    const dto = this.toOrderDto(created);

    await this.audit.record({
      actorId: userId,
      action: 'STOP_LIMIT_ORDER_PLACED',
      targetType: 'ORDER',
      targetId: dto.id,
      details: {
        symbol: dto.symbol,
        side: dto.side,
        stopPrice: dto.stopPrice,
        price: dto.price,
        quantity: dto.quantity,
      },
    });

    this.events.emit('user.order', { userId, payload: dto });
    this.events.emit('user.balance', {
      userId,
      payload: await this.wallets.getUserWallets(userId),
    });

    return dto;
  }

  async evaluateStopLimitOrders(symbol: string, currentPrice: string): Promise<number> {
    const normalizedSymbol = symbol.trim().toUpperCase();
    if (!isPositiveDec(currentPrice)) return 0;
    if (this.evaluatingStopSymbols.has(normalizedSymbol)) return 0;

    this.evaluatingStopSymbols.add(normalizedSymbol);
    let triggeredCount = 0;

    try {
      const pendingOrders = await this.prisma.order.findMany({
        where: {
          type: PrismaOrderType.STOP_LIMIT,
          status: PrismaOrderStatus.PENDING,
          tradingPair: { symbol: normalizedSymbol },
        },
        include: { tradingPair: { select: { symbol: true } } },
        orderBy: { placedAt: 'asc' },
        take: 50,
      });

      for (const ord of pendingOrders) {
        if (!ord.stopPrice || !ord.price) continue;
        const stopStr = ord.stopPrice.toFixed();
        const shouldTrigger =
          ord.side === PrismaOrderSide.BUY
            ? cmpDec(currentPrice, stopStr) >= 0
            : cmpDec(currentPrice, stopStr) <= 0;
        if (!shouldTrigger) continue;

        const promoted = await this.matchingEngine.runSerialized(normalizedSymbol, async (book) => {
          const seqNum = this.matchingEngine.nextSequence();
          const now = new Date();

          const updated = await this.prisma.$transaction(async (tx) => {
            const fresh = await tx.order.findUnique({
              where: { id: ord.id },
              include: { tradingPair: { select: { symbol: true } } },
            });
            if (!fresh || fresh.status !== PrismaOrderStatus.PENDING) {
              return null;
            }

            const saved = await tx.order.update({
              where: { id: fresh.id },
              data: {
                status: PrismaOrderStatus.OPEN,
                triggeredAt: now,
                sequenceNumber: BigInt(seqNum),
              },
              include: { tradingPair: { select: { symbol: true } } },
            });

            await tx.orderEvent.create({
              data: {
                orderId: fresh.id,
                eventType: OrderEventType.TRIGGERED,
                payload: { triggerPrice: currentPrice, stopPrice: stopStr },
              },
            });

            await tx.orderEvent.create({
              data: {
                orderId: fresh.id,
                eventType: OrderEventType.OPENED,
                payload: { limitPrice: fresh.price?.toFixed() ?? null },
              },
            });

            return saved;
          });

          if (!updated || !updated.price) return null;

          book.seedRestingOrder({
            orderId: updated.id,
            userId: updated.userId,
            side: updated.side as unknown as OrderSide,
            price: updated.price.toFixed(),
            remainingQuantity: updated.remainingQuantity.toFixed(),
            sequenceNumber: seqNum,
            placedAtMs: updated.placedAt.getTime(),
          });

          return updated;
        });

        if (!promoted) continue;
        triggeredCount += 1;
        const dto = this.toOrderDto(promoted);

        this.events.emit('market.orderbook', {
          symbol: dto.symbol,
          payload: this.annotateOrderBook(this.matchingEngine.getBookSnapshot(dto.symbol)),
        });
        this.events.emit('user.order', { userId: promoted.userId, payload: dto });

        await this.notifications.create({
          userId: promoted.userId,
          type: NotificationType.ORDER_PARTIAL,
          title: `Stop-Limit Triggered · ${dto.symbol}`,
          message: `${dto.side} stop at ${dto.stopPrice} triggered at ${currentPrice}. Resting limit order at ${dto.price}.`,
        });
      }
    } finally {
      this.evaluatingStopSymbols.delete(normalizedSymbol);
    }

    return triggeredCount;
  }

  async cancelOrder(userId: string, orderId: string): Promise<OrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        tradingPair: {
          include: { baseAsset: true, quoteAsset: true },
        },
      },
    });

    if (!order || order.userId !== userId) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status !== PrismaOrderStatus.PENDING &&
      order.status !== PrismaOrderStatus.OPEN &&
      order.status !== PrismaOrderStatus.PARTIALLY_FILLED
    ) {
      throw new BadRequestException({
        code: 'ORDER_NOT_CANCELLABLE',
        message: `Order in status ${order.status} cannot be cancelled`,
      });
    }

    const cancelled = await this.matchingEngine.runSerialized(
      order.tradingPair.symbol,
      async (book) => {
        const updated = await this.prisma.$transaction(async (tx) => {
          const fresh = await tx.order.findUniqueOrThrow({
            where: { id: order.id },
            include: {
              tradingPair: {
                include: { baseAsset: true, quoteAsset: true },
              },
            },
          });

          if (
            fresh.status !== PrismaOrderStatus.PENDING &&
            fresh.status !== PrismaOrderStatus.OPEN &&
            fresh.status !== PrismaOrderStatus.PARTIALLY_FILLED
          ) {
            throw new BadRequestException('Order is no longer cancellable');
          }

          const isBuy = fresh.side === PrismaOrderSide.BUY;
          const releaseAssetId = isBuy
            ? fresh.tradingPair.quoteAssetId
            : fresh.tradingPair.baseAssetId;
          const releaseAssetSymbol = isBuy
            ? fresh.tradingPair.quoteAsset.symbol
            : fresh.tradingPair.baseAsset.symbol;
          const releaseAmount = isBuy
            ? fresh.reservedQuoteAmount.toFixed()
            : fresh.remainingQuantity.toFixed();

          if (isPositiveDec(releaseAmount)) {
            const accs = await this.ledger.getOrCreateUserAccounts(
              tx,
              userId,
              releaseAssetId,
              releaseAssetSymbol,
            );

            await this.ledger.postBalancedTransaction(tx, {
              idempotencyKey: `cancel-release:${fresh.id}`,
              txType: LedgerTransactionType.ORDER_RELEASE,
              referenceType: 'ORDER',
              referenceId: fresh.id,
              description: `Release ${releaseAmount} ${releaseAssetSymbol} on cancelled order ${fresh.id}`,
              postings: [
                {
                  accountId: accs.locked.id,
                  assetId: releaseAssetId,
                  direction: LedgerEntryDirection.DEBIT,
                  amount: releaseAmount,
                },
                {
                  accountId: accs.available.id,
                  assetId: releaseAssetId,
                  direction: LedgerEntryDirection.CREDIT,
                  amount: releaseAmount,
                },
              ],
            });
          }

          const saved = await tx.order.update({
            where: { id: fresh.id },
            data: {
              status: PrismaOrderStatus.CANCELLED,
              reservedQuoteAmount: '0',
              closedAt: new Date(),
            },
            include: { tradingPair: { select: { symbol: true } } },
          });

          await tx.orderEvent.create({
            data: {
              orderId: fresh.id,
              eventType: OrderEventType.CANCELLED,
              payload: { releasedAmount: releaseAmount, releasedAsset: releaseAssetSymbol },
            },
          });

          return saved;
        });

        book.removeOrder(order.id);
        return updated;
      },
    );

    const dto = this.toOrderDto(cancelled);

    await this.audit.record({
      actorId: userId,
      action: 'ORDER_CANCELLED',
      targetType: 'ORDER',
      targetId: dto.id,
      details: { symbol: dto.symbol },
    });

    this.events.emit('market.orderbook', {
      symbol: dto.symbol,
      payload: this.annotateOrderBook(this.matchingEngine.getBookSnapshot(dto.symbol)),
    });
    this.events.emit('user.order', { userId, payload: dto });
    this.events.emit('user.balance', {
      userId,
      payload: await this.wallets.getUserWallets(userId),
    });

    return dto;
  }

  async listUserOrders(
    userId: string,
    params: { scope?: 'open' | 'history' | 'all'; symbol?: string },
  ): Promise<OrderDto[]> {
    const statusFilter =
      params.scope === 'open'
        ? { in: [PrismaOrderStatus.OPEN, PrismaOrderStatus.PARTIALLY_FILLED, PrismaOrderStatus.PENDING] }
        : params.scope === 'history'
          ? { in: [PrismaOrderStatus.FILLED, PrismaOrderStatus.CANCELLED, PrismaOrderStatus.REJECTED] }
          : undefined;

    const rows = await this.prisma.order.findMany({
      where: {
        userId,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(params.symbol ? { tradingPair: { symbol: params.symbol.toUpperCase() } } : {}),
      },
      include: { tradingPair: { select: { symbol: true } } },
      orderBy: { placedAt: 'desc' },
      take: 100,
    });

    return rows.map((r) => this.toOrderDto(r));
  }

  async listUserTrades(userId: string, symbol?: string): Promise<UserTradeDto[]> {
    const rows = await this.prisma.trade.findMany({
      where: {
        OR: [{ makerUserId: userId }, { takerUserId: userId }],
        ...(symbol ? { tradingPair: { symbol: symbol.toUpperCase() } } : {}),
      },
      include: { tradingPair: { select: { symbol: true } } },
      orderBy: { executedAt: 'desc' },
      take: 100,
    });

    return rows.map((t) => {
      const isMaker = t.makerUserId === userId;
      const side = isMaker
        ? t.takerSide === PrismaOrderSide.BUY
          ? OrderSide.SELL
          : OrderSide.BUY
        : (t.takerSide as unknown as OrderSide);

      return {
        id: t.id,
        symbol: t.tradingPair.symbol,
        role: isMaker ? 'MAKER' : 'TAKER',
        side,
        price: t.price.toFixed(),
        quantity: t.quantity.toFixed(),
        quoteAmount: t.quoteAmount.toFixed(),
        feeAmount: isMaker ? t.makerFeeAmount.toFixed() : t.takerFeeAmount.toFixed(),
        isSimulated: t.isSimulated,
        executedAt: t.executedAt.toISOString(),
      };
    });
  }

  getOrderBook(symbol: string, depth = 20): OrderBookSnapshotDto {
    return this.annotateOrderBook(this.matchingEngine.getBookSnapshot(symbol, depth));
  }

  async getRecentPublicTrades(symbol: string, limit = 50): Promise<PublicTradeDto[]> {
    const pair = await this.prisma.tradingPair.findUnique({
      where: { symbol: symbol.toUpperCase() },
    });
    if (!pair) {
      return [];
    }

    const trades = await this.prisma.trade.findMany({
      where: { tradingPairId: pair.id },
      orderBy: { executedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });

    return trades.map((t) => ({
      id: t.id,
      symbol: pair.symbol,
      price: t.price.toFixed(),
      quantity: t.quantity.toFixed(),
      quoteAmount: t.quoteAmount.toFixed(),
      takerSide: t.takerSide as unknown as OrderSide,
      isSimulated: t.isSimulated,
      executedAt: t.executedAt.toISOString(),
    }));
  }

  async cancelAllOpenOrders(
    userId: string,
    symbol?: string,
  ): Promise<{ cancelledCount: number; cancelledIds: string[] }> {
    const openOrders = await this.prisma.order.findMany({
      where: {
        userId,
        status: {
          in: [
            PrismaOrderStatus.PENDING,
            PrismaOrderStatus.OPEN,
            PrismaOrderStatus.PARTIALLY_FILLED,
          ],
        },
        ...(symbol ? { tradingPair: { symbol: symbol.trim().toUpperCase() } } : {}),
      },
      select: { id: true },
      orderBy: { placedAt: 'asc' },
    });

    const cancelledIds: string[] = [];
    for (const order of openOrders) {
      try {
        await this.cancelOrder(userId, order.id);
        cancelledIds.push(order.id);
      } catch {
        // Ignore individual races if already filled/cancelled concurrently
      }
    }

    return {
      cancelledCount: cancelledIds.length,
      cancelledIds,
    };
  }

  private async summarizeSettledTakerLeg(
    orderId: string,
    symbol: string,
    side: OrderSide,
    feeAsset: string,
  ): Promise<ConvertAssetLegDto> {
    const trades = await this.prisma.trade.findMany({
      where: { takerOrderId: orderId },
    });

    let baseQty = '0';
    let quoteQty = '0';
    let feeAmount = '0';
    for (const t of trades) {
      baseQty = addDec(baseQty, t.quantity.toFixed());
      quoteQty = addDec(quoteQty, t.quoteAmount.toFixed());
      feeAmount = addDec(feeAmount, t.takerFeeAmount.toFixed());
    }

    return {
      symbol,
      side,
      orderId,
      executedBaseQty: baseQty,
      executedQuoteQty: quoteQty,
      avgPrice: isPositiveDec(baseQty) ? divDec(quoteQty, baseQty, 8) : '0',
      feeAmount,
      feeAsset,
    };
  }

  async convertAssets(
    userId: string,
    input: ConvertAssetsInput,
  ): Promise<ConversionReceiptDto> {
    const fromAsset = input.fromAsset.trim().toUpperCase();
    const toAsset = input.toAsset.trim().toUpperCase();
    const rawAmount = input.amount.trim();
    const idempotencyKey = input.idempotencyKey ?? `conv-${userId}-${randomUUID()}`;

    if (fromAsset === toAsset) {
      throw new BadRequestException({
        code: 'SAME_ASSET_CONVERSION',
        message: 'Source and destination assets must differ',
      });
    }
    if (!isPositiveDec(rawAmount)) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: 'Conversion amount must be greater than zero',
      });
    }

    const userWallets = await this.wallets.getUserWallets(userId);
    const sourceWallet = userWallets.find((w) => w.assetSymbol === fromAsset);
    const availableFrom = sourceWallet?.availableBalance ?? '0';
    if (cmpDec(availableFrom, rawAmount) < 0) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_FUNDS',
        message: `Insufficient available ${fromAsset}. Required: ${rawAmount}, Available: ${availableFrom}`,
      });
    }

    const activePairs = await this.prisma.tradingPair.findMany({
      where: { status: 'ACTIVE' },
      include: { baseAsset: true, quoteAsset: true },
    });

    const findPair = (sym: string) => {
      const pair = activePairs.find((p) => p.symbol === sym);
      if (!pair) {
        throw new BadRequestException({
          code: 'PAIR_UNAVAILABLE',
          message: `No active spot liquidity pool for ${sym}`,
        });
      }
      return pair;
    };

    const legs: ConvertAssetLegDto[] = [];
    let fromAmountSpent = '0';
    let toAmountReceived = '0';
    let routePath: string[];

    if (fromAsset === 'USDT') {
      // Single-leg BUY TO/USDT
      const pair = findPair(`${toAsset}/USDT`);
      const takerFees = await this.fees.getEffectiveFeeRates(userId, pair.id);
      const book = this.matchingEngine.getOrCreateBook(pair.symbol);
      const preview = book.previewMarketBuyByQuoteBudget(
        userId,
        rawAmount,
        pair.stepSize.toFixed(),
      );

      if (
        !isPositiveDec(preview.fillableQty) ||
        cmpDec(preview.fillableQty, pair.minOrderQty.toFixed()) < 0
      ) {
        throw new BadRequestException({
          code: 'CONVERSION_TOO_SMALL_OR_ILLIQUID',
          message: `Insufficient ${pair.symbol} ask liquidity or amount below minimum ${pair.minOrderQty.toFixed()} ${toAsset}`,
        });
      }

      const estFee = this.fees.calculateFee(
        preview.fillableQty,
        takerFees.takerFeeRate,
        '0.00000001',
      );
      const estNetTo = subDec(preview.fillableQty, estFee);
      if (input.minToAmount && cmpDec(estNetTo, input.minToAmount) < 0) {
        throw new BadRequestException({
          code: 'SLIPPAGE_EXCEEDED',
          message: `Estimated receive ${estNetTo} ${toAsset} is below minimum acceptable ${input.minToAmount} ${toAsset}`,
        });
      }

      const order = await this.placeOrder(userId, {
        symbol: pair.symbol,
        side: OrderSide.BUY,
        type: OrderType.MARKET,
        timeInForce: TimeInForce.IOC,
        quantity: preview.fillableQty,
        idempotencyKey: `${idempotencyKey}:leg1`,
      });
      const leg = await this.summarizeSettledTakerLeg(
        order.id,
        pair.symbol,
        OrderSide.BUY,
        toAsset,
      );
      legs.push(leg);
      fromAmountSpent = leg.executedQuoteQty;
      toAmountReceived = subDec(leg.executedBaseQty, leg.feeAmount);
      routePath = [fromAsset, toAsset];
    } else if (toAsset === 'USDT') {
      // Single-leg SELL FROM/USDT
      const pair = findPair(`${fromAsset}/USDT`);
      const sellQty = quantizeDown(rawAmount, pair.stepSize.toFixed());
      if (!isPositiveDec(sellQty) || cmpDec(sellQty, pair.minOrderQty.toFixed()) < 0) {
        throw new BadRequestException({
          code: 'BELOW_MIN_QTY',
          message: `Minimum convertible ${fromAsset} is ${pair.minOrderQty.toFixed()}`,
        });
      }

      const takerFees = await this.fees.getEffectiveFeeRates(userId, pair.id);
      const book = this.matchingEngine.getOrCreateBook(pair.symbol);
      const preview = book.previewMarketSellProceeds(userId, sellQty);
      if (
        !isPositiveDec(preview.fillableQty) ||
        cmpDec(preview.grossQuote, pair.minNotional.toFixed()) < 0
      ) {
        throw new BadRequestException({
          code: 'CONVERSION_TOO_SMALL_OR_ILLIQUID',
          message: `Insufficient ${pair.symbol} bid liquidity or order notional below $${pair.minNotional.toFixed()}`,
        });
      }

      const estFee = this.fees.calculateFee(
        preview.grossQuote,
        takerFees.takerFeeRate,
        '0.00000001',
      );
      const estNetTo = subDec(preview.grossQuote, estFee);
      if (input.minToAmount && cmpDec(estNetTo, input.minToAmount) < 0) {
        throw new BadRequestException({
          code: 'SLIPPAGE_EXCEEDED',
          message: `Estimated receive ${estNetTo} USDT is below minimum acceptable ${input.minToAmount} USDT`,
        });
      }

      const order = await this.placeOrder(userId, {
        symbol: pair.symbol,
        side: OrderSide.SELL,
        type: OrderType.MARKET,
        timeInForce: TimeInForce.IOC,
        quantity: sellQty,
        idempotencyKey: `${idempotencyKey}:leg1`,
      });
      const leg = await this.summarizeSettledTakerLeg(
        order.id,
        pair.symbol,
        OrderSide.SELL,
        'USDT',
      );
      legs.push(leg);
      fromAmountSpent = leg.executedBaseQty;
      toAmountReceived = subDec(leg.executedQuoteQty, leg.feeAmount);
      routePath = [fromAsset, toAsset];
    } else {
      // Cross-asset 2-leg conversion via USDT: SELL FROM/USDT -> BUY TO/USDT
      const leg1Pair = findPair(`${fromAsset}/USDT`);
      const leg2Pair = findPair(`${toAsset}/USDT`);
      const sellQty = quantizeDown(rawAmount, leg1Pair.stepSize.toFixed());
      if (!isPositiveDec(sellQty) || cmpDec(sellQty, leg1Pair.minOrderQty.toFixed()) < 0) {
        throw new BadRequestException({
          code: 'BELOW_MIN_QTY',
          message: `Minimum convertible ${fromAsset} is ${leg1Pair.minOrderQty.toFixed()}`,
        });
      }

      const leg1Fees = await this.fees.getEffectiveFeeRates(userId, leg1Pair.id);
      const leg2Fees = await this.fees.getEffectiveFeeRates(userId, leg2Pair.id);
      const book1 = this.matchingEngine.getOrCreateBook(leg1Pair.symbol);
      const book2 = this.matchingEngine.getOrCreateBook(leg2Pair.symbol);

      // Pre-flight check BOTH legs before mutating any state
      const pre1 = book1.previewMarketSellProceeds(userId, sellQty);
      if (
        !isPositiveDec(pre1.fillableQty) ||
        cmpDec(pre1.grossQuote, leg1Pair.minNotional.toFixed()) < 0
      ) {
        throw new BadRequestException({
          code: 'CONVERSION_TOO_SMALL_OR_ILLIQUID',
          message: `Insufficient ${leg1Pair.symbol} bid depth for conversion`,
        });
      }
      const pre1Fee = this.fees.calculateFee(
        pre1.grossQuote,
        leg1Fees.takerFeeRate,
        '0.00000001',
      );
      const preNetUsdt = subDec(pre1.grossQuote, pre1Fee);
      const pre2 = book2.previewMarketBuyByQuoteBudget(
        userId,
        preNetUsdt,
        leg2Pair.stepSize.toFixed(),
      );
      if (
        !isPositiveDec(pre2.fillableQty) ||
        cmpDec(pre2.fillableQty, leg2Pair.minOrderQty.toFixed()) < 0 ||
        cmpDec(pre2.requiredQuote, leg2Pair.minNotional.toFixed()) < 0
      ) {
        throw new BadRequestException({
          code: 'CONVERSION_TOO_SMALL_OR_ILLIQUID',
          message: `Proceeds ($${preNetUsdt} USDT) insufficient for ${leg2Pair.symbol} ask depth or min order size`,
        });
      }
      const pre2Fee = this.fees.calculateFee(
        pre2.fillableQty,
        leg2Fees.takerFeeRate,
        '0.00000001',
      );
      const preNetFinal = subDec(pre2.fillableQty, pre2Fee);
      if (input.minToAmount && cmpDec(preNetFinal, input.minToAmount) < 0) {
        throw new BadRequestException({
          code: 'SLIPPAGE_EXCEEDED',
          message: `Estimated receive ${preNetFinal} ${toAsset} is below minimum acceptable ${input.minToAmount} ${toAsset}`,
        });
      }

      const order1 = await this.placeOrder(userId, {
        symbol: leg1Pair.symbol,
        side: OrderSide.SELL,
        type: OrderType.MARKET,
        timeInForce: TimeInForce.IOC,
        quantity: sellQty,
        idempotencyKey: `${idempotencyKey}:leg1`,
      });
      const leg1 = await this.summarizeSettledTakerLeg(
        order1.id,
        leg1Pair.symbol,
        OrderSide.SELL,
        'USDT',
      );
      legs.push(leg1);

      const settledNetUsdt = subDec(leg1.executedQuoteQty, leg1.feeAmount);
      const leg2Preview = book2.previewMarketBuyByQuoteBudget(
        userId,
        settledNetUsdt,
        leg2Pair.stepSize.toFixed(),
      );
      if (!isPositiveDec(leg2Preview.fillableQty)) {
        throw new BadRequestException({
          code: 'NO_LIQUIDITY',
          message: `Leg 1 settled ${settledNetUsdt} USDT, but ${leg2Pair.symbol} liquidity became unavailable`,
        });
      }

      const order2 = await this.placeOrder(userId, {
        symbol: leg2Pair.symbol,
        side: OrderSide.BUY,
        type: OrderType.MARKET,
        timeInForce: TimeInForce.IOC,
        quantity: leg2Preview.fillableQty,
        idempotencyKey: `${idempotencyKey}:leg2`,
      });
      const leg2 = await this.summarizeSettledTakerLeg(
        order2.id,
        leg2Pair.symbol,
        OrderSide.BUY,
        toAsset,
      );
      legs.push(leg2);

      fromAmountSpent = leg1.executedBaseQty;
      toAmountReceived = subDec(leg2.executedBaseQty, leg2.feeAmount);
      routePath = [fromAsset, 'USDT', toAsset];
    }

    const effectiveRate = isPositiveDec(fromAmountSpent)
      ? divDec(toAmountReceived, fromAmountSpent, 8)
      : '0';
    const inverseRate = isPositiveDec(toAmountReceived)
      ? divDec(fromAmountSpent, toAmountReceived, 8)
      : '0';

    await this.audit.record({
      actorId: userId,
      action: 'ASSET_CONVERSION',
      targetType: 'ORDER_CONVERT',
      targetId: legs[legs.length - 1]?.orderId ?? idempotencyKey,
      details: {
        fromAsset,
        toAsset,
        fromAmountSpent,
        toAmountReceived,
        routePath,
      },
    });

    await this.notifications.create({
      userId,
      type: NotificationType.ORDER_FILLED,
      title: `Converted ${fromAsset} → ${toAsset}`,
      message: `Swapped ${fromAmountSpent} ${fromAsset} for ${toAmountReceived} ${toAsset} via ${routePath.join(' → ')}`,
      metadata: { fromAsset, toAsset, fromAmountSpent, toAmountReceived },
    });

    return {
      idempotencyKey,
      fromAsset,
      toAsset,
      fromAmountSpent,
      toAmountReceived,
      effectiveRate,
      inverseRate,
      routePath,
      legs,
      executedAt: new Date().toISOString(),
    };
  }
}
