import Decimal from 'decimal.js';
import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { runWithDbTransaction } from '../config/database.js';
import { Order } from '../models/Order.js';
import { Trade } from '../models/Trade.js';
import { User } from '../models/User.js';
import {
  emitNotificationNew,
  emitOrderBookUpdate,
  emitOrderUpdated,
  emitTradeExecuted,
  emitWalletUpdated,
} from '../sockets/socketHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  addDec,
  cmpDec,
  dec,
  divDec,
  mulDec,
  quantizeDown,
  subDec,
  toDecimal128,
  toDecimal128Up,
} from '../utils/decimal.js';
import { marketDataService, SUPPORTED_PAIRS } from './marketDataService.js';
import {
  getOrCreateWallet,
  getUserWallets,
  initializeUserWallets,
  updateWalletWithLedger,
} from './walletService.js';

const FEE_RATE = '0.001'; // 0.10% maker/taker fee
let liquidityUserIdCache = null;
let liquiditySyncInFlight = false;

export async function ensureLiquidityDeskUser() {
  if (liquidityUserIdCache) {
    const stillExists = await User.findById(liquidityUserIdCache).select('_id');
    if (stillExists) return liquidityUserIdCache;
  }

  let bot = await User.findOne({ email: 'liquidity_desk@cryptoexchange.internal' });
  if (!bot) {
    const passwordHash = await bcrypt.hash(randomBytes(24).toString('hex'), 10);
    bot = await User.create({
      name: 'Internal Simulation Liquidity Desk',
      email: 'liquidity_desk@cryptoexchange.internal',
      passwordHash,
      role: 'LIQUIDITY_BOT',
      accountStatus: 'ACTIVE',
    });
    await initializeUserWallets(bot._id.toString(), null);
  }

  // Ensure bot holds large internal counterparty pool strictly for internal order-book depth
  for (const symbol of ['USDT', 'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE']) {
    const targetPool = symbol === 'USDT' ? '25000000' : symbol === 'BTC' ? '250' : symbol === 'ETH' ? '3000' : '500000';
    const wallets = await getUserWallets(bot._id.toString());
    const w = wallets.find((item) => item.assetSymbol === symbol);
    if (!w || cmpDec(w.availableBalance, divDec(targetPool, '4')) < 0) {
      await updateWalletWithLedger({
        userId: bot._id.toString(),
        assetSymbol: symbol,
        deltaAvailable: targetPool,
        transactionType: 'LIQUIDITY_ALLOCATION',
        amount: targetPool,
        referenceId: `LIQ-POOL-${symbol}`,
        description: 'Internal counterparty order-book liquidity allocation (non-user)',
      });
    }
  }

  liquidityUserIdCache = bot._id.toString();
  return liquidityUserIdCache;
}

export async function syncInternalLiquidityForAllPairs(tickers) {
  if (liquiditySyncInFlight) return;
  liquiditySyncInFlight = true;
  try {
    const botId = await ensureLiquidityDeskUser();
    for (const ticker of tickers) {
      const pair = marketDataService.resolvePairConfig(ticker.symbol);
      if (!pair || !ticker.price || ticker.price <= 0 || ticker.isStale) continue;

      const existingBotOrders = await Order.find({
        userId: botId,
        tradingPair: pair.symbol,
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
      });

      if (existingBotOrders.length > 0) {
        const ref = dec(ticker.price);
        const asks = existingBotOrders
          .filter((o) => o.side === 'SELL')
          .sort((a, b) => cmpDec(a.limitPrice, b.limitPrice));
        const bestAsk = asks[0] ? dec(asks[0].limitPrice) : null;
        const driftRatio = bestAsk ? subDec(bestAsk, ref).abs().dividedBy(ref) : dec(1);

        if (cmpDec(driftRatio, '0.004') <= 0 && existingBotOrders.length >= 8) {
          continue;
        }

        for (const stale of existingBotOrders) {
          await cancelOrderInternal(botId, stale._id.toString(), false);
        }
      }

      const priceDecimals = pair.tickSize.includes('.') ? pair.tickSize.split('.')[1].length : 2;
      const baseNotional = 8500;
      const rawQty = divDec(baseNotional, ticker.price);
      const levelQty = quantizeDown(rawQty, pair.stepSize);
      const qty = cmpDec(levelQty, pair.minOrderQty) >= 0 ? levelQty : dec(pair.minOrderQty);

      const offsets = [0.001, 0.0025, 0.0045, 0.007, 0.01];
      for (let i = 0; i < offsets.length; i++) {
        const levelMult = addDec(1, divDec(i, 4));
        const q = quantizeDown(mulDec(qty, levelMult), pair.stepSize);
        const askPrice = dec(ticker.price * (1 + offsets[i])).toDecimalPlaces(priceDecimals);
        const bidPrice = dec(ticker.price * (1 - offsets[i])).toDecimalPlaces(priceDecimals);

        await placeBotRestingOrder(botId, pair, 'SELL', q, askPrice);
        await placeBotRestingOrder(botId, pair, 'BUY', q, bidPrice);
      }

      const book = await getInternalOrderBook(pair.symbol, 15);
      emitOrderBookUpdate(pair.symbol, book);
    }
  } finally {
    liquiditySyncInFlight = false;
  }
}

async function placeBotRestingOrder(botId, pair, side, qty, limitPrice) {
  try {
    await runWithDbTransaction(async (session) => {
      if (side === 'SELL') {
        await updateWalletWithLedger(
          {
            userId: botId,
            assetSymbol: pair.baseAsset,
            deltaAvailable: subDec(0, qty),
            deltaLocked: qty,
            transactionType: 'ORDER_LOCK',
            amount: qty,
            description: 'Internal liquidity quote lock',
          },
          session,
        );
        await Order.create(
          [
            {
              userId: botId,
              tradingPair: pair.symbol,
              baseAsset: pair.baseAsset,
              quoteAsset: pair.quoteAsset,
              orderType: 'LIMIT',
              side: 'SELL',
              quantity: toDecimal128(qty),
              limitPrice: toDecimal128(limitPrice),
              remainingQuantity: toDecimal128(qty),
              status: 'OPEN',
              isInternalLiquidity: true,
            },
          ],
          session ? { session } : {},
        );
      } else {
        const reserve = dec(mulDec(mulDec(qty, limitPrice), addDec('1', FEE_RATE))).toDecimalPlaces(8, Decimal.ROUND_UP);
        await updateWalletWithLedger(
          {
            userId: botId,
            assetSymbol: pair.quoteAsset,
            deltaAvailable: subDec(0, reserve),
            deltaLocked: reserve,
            transactionType: 'ORDER_LOCK',
            amount: reserve,
            description: 'Internal liquidity quote lock',
          },
          session,
        );
        await Order.create(
          [
            {
              userId: botId,
              tradingPair: pair.symbol,
              baseAsset: pair.baseAsset,
              quoteAsset: pair.quoteAsset,
              orderType: 'LIMIT',
              side: 'BUY',
              quantity: toDecimal128(qty),
              limitPrice: toDecimal128(limitPrice),
              remainingQuantity: toDecimal128(qty),
              reservedQuoteAmount: toDecimal128Up(reserve),
              status: 'OPEN',
              isInternalLiquidity: true,
            },
          ],
          session ? { session } : {},
        );
      }
    });
  } catch {
    // Non-fatal if bot pool needs refresh
  }
}

export async function getInternalOrderBook(rawSymbol, depth = 15) {
  const pair = marketDataService.resolvePairConfig(rawSymbol) || SUPPORTED_PAIRS[0];
  const openOrders = await Order.find({
    tradingPair: pair.symbol,
    status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
    orderType: 'LIMIT',
  }).sort({ createdAt: 1 });

  const bidMap = new Map();
  const askMap = new Map();

  for (const ord of openOrders) {
    if (!ord.limitPrice || cmpDec(ord.remainingQuantity, 0) <= 0) continue;
    const priceKey = ord.limitPrice.toString();
    const targetMap = ord.side === 'BUY' ? bidMap : askMap;
    const current = targetMap.get(priceKey) || { price: priceKey, quantity: dec(0), orderCount: 0 };
    current.quantity = addDec(current.quantity, ord.remainingQuantity);
    current.orderCount += 1;
    targetMap.set(priceKey, current);
  }

  const bids = Array.from(bidMap.values())
    .sort((a, b) => cmpDec(b.price, a.price))
    .slice(0, depth)
    .map((lvl) => ({
      price: lvl.price,
      quantity: lvl.quantity.toFixed(),
      total: mulDec(lvl.price, lvl.quantity).toDecimalPlaces(2).toFixed(),
      orderCount: lvl.orderCount,
    }));

  const asks = Array.from(askMap.values())
    .sort((a, b) => cmpDec(a.price, b.price))
    .slice(0, depth)
    .map((lvl) => ({
      price: lvl.price,
      quantity: lvl.quantity.toFixed(),
      total: mulDec(lvl.price, lvl.quantity).toDecimalPlaces(2).toFixed(),
      orderCount: lvl.orderCount,
    }));

  const bestBid = bids[0]?.price || null;
  const bestAsk = asks[0]?.price || null;
  const spread =
    bestBid && bestAsk ? subDec(bestAsk, bestBid).toFixed() : null;
  const spreadPct =
    bestBid && bestAsk && cmpDec(bestAsk, 0) > 0
      ? mulDec(divDec(subDec(bestAsk, bestBid), bestAsk), 100).toDecimalPlaces(3).toFixed()
      : null;

  return {
    bookType: 'INTERNAL_PAPER_ORDER_BOOK',
    tradingPair: pair.symbol,
    bids,
    asks,
    bestBid,
    bestAsk,
    spread,
    spreadPct,
    updatedAt: new Date().toISOString(),
  };
}

export async function executeOrder({
  userId,
  tradingPair,
  orderType,
  side,
  quantity,
  limitPrice = null,
}) {
  const pair = marketDataService.resolvePairConfig(tradingPair);
  if (!pair) {
    throw new ApiError(400, `Unsupported trading pair: ${tradingPair}`, 'INVALID_TRADING_PAIR');
  }

  const quantizedQty = quantizeDown(quantity, pair.stepSize);
  if (cmpDec(quantizedQty, pair.minOrderQty) < 0) {
    throw new ApiError(
      400,
      `Order quantity must be at least ${pair.minOrderQty} ${pair.baseAsset}`,
      'BELOW_MIN_ORDER_QTY',
    );
  }

  let cleanLimitPrice = null;
  if (orderType === 'LIMIT') {
    if (!limitPrice || cmpDec(limitPrice, 0) <= 0) {
      throw new ApiError(400, 'Limit price must be greater than zero', 'INVALID_LIMIT_PRICE');
    }
    cleanLimitPrice = quantizeDown(limitPrice, pair.tickSize);
    if (cmpDec(cleanLimitPrice, 0) <= 0) {
      throw new ApiError(400, 'Limit price below minimum tick size', 'INVALID_LIMIT_PRICE');
    }
  }

  const executionSummary = await runWithDbTransaction(async (session) => {
    const opposingSide = side === 'BUY' ? 'SELL' : 'BUY';
    const rawOpposing = await Order.find({
      tradingPair: pair.symbol,
      side: opposingSide,
      orderType: 'LIMIT',
      status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
    }).session(session);

    // Enforce deterministic Price-Time Priority in Decimal precision
    const opposingOrders = rawOpposing
      .filter((o) => o.userId.toString() !== userId.toString() && cmpDec(o.remainingQuantity, 0) > 0)
      .sort((a, b) => {
        const priceCmp =
          side === 'BUY'
            ? cmpDec(a.limitPrice, b.limitPrice) // lowest ask first
            : cmpDec(b.limitPrice, a.limitPrice); // highest bid first
        if (priceCmp !== 0) return priceCmp;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });

    // Calculate upfront lock reserve and validate balance & liquidity BEFORE creating Order
    let upfrontReserveQuote = dec(0);
    if (side === 'BUY') {
      if (orderType === 'LIMIT') {
        upfrontReserveQuote = dec(
          mulDec(mulDec(quantizedQty, cleanLimitPrice), addDec('1', FEE_RATE)),
        ).toDecimalPlaces(8, Decimal.ROUND_UP);
      } else {
        let needQty = quantizedQty;
        let estNotional = dec(0);
        for (const ask of opposingOrders) {
          if (cmpDec(needQty, 0) <= 0) break;
          const avail = dec(ask.remainingQuantity);
          const take = cmpDec(needQty, avail) <= 0 ? needQty : avail;
          estNotional = addDec(estNotional, mulDec(take, ask.limitPrice));
          needQty = subDec(needQty, take);
        }
        if (cmpDec(estNotional, 0) <= 0) {
          throw new ApiError(
            400,
            `No internal sell orders available on ${pair.symbol} order book`,
            'NO_BOOK_LIQUIDITY',
          );
        }
        upfrontReserveQuote = dec(mulDec(estNotional, addDec('1', FEE_RATE))).toDecimalPlaces(8, Decimal.ROUND_UP);
      }

      const buyerQuoteWallet = await getOrCreateWallet(userId, pair.quoteAsset, session);
      if (cmpDec(buyerQuoteWallet.availableBalance, upfrontReserveQuote) < 0) {
        throw new ApiError(
          400,
          `Insufficient available ${pair.quoteAsset} balance`,
          'INSUFFICIENT_BALANCE',
        );
      }
    } else {
      if (orderType === 'MARKET' && opposingOrders.length === 0) {
        throw new ApiError(
          400,
          `No internal buy orders available on ${pair.symbol} order book`,
          'NO_BOOK_LIQUIDITY',
        );
      }
      const sellerBaseWallet = await getOrCreateWallet(userId, pair.baseAsset, session);
      if (cmpDec(sellerBaseWallet.availableBalance, quantizedQty) < 0) {
        throw new ApiError(
          400,
          `Insufficient available ${pair.baseAsset} balance`,
          'INSUFFICIENT_BALANCE',
        );
      }
    }

    const [takerOrder] = await Order.create(
      [
        {
          userId,
          tradingPair: pair.symbol,
          baseAsset: pair.baseAsset,
          quoteAsset: pair.quoteAsset,
          orderType,
          side,
          quantity: toDecimal128(quantizedQty),
          limitPrice: cleanLimitPrice ? toDecimal128(cleanLimitPrice) : null,
          filledQuantity: toDecimal128('0'),
          remainingQuantity: toDecimal128(quantizedQty),
          reservedQuoteAmount: toDecimal128Up(upfrontReserveQuote),
          status: 'OPEN',
        },
      ],
      session ? { session } : {},
    );

    // Reserve taker funds up front atomically (cannot go negative)
    if (side === 'BUY') {
      await updateWalletWithLedger(
        {
          userId,
          assetSymbol: pair.quoteAsset,
          deltaAvailable: subDec(0, upfrontReserveQuote),
          deltaLocked: upfrontReserveQuote,
          transactionType: 'ORDER_LOCK',
          amount: upfrontReserveQuote,
          referenceId: takerOrder._id.toString(),
          description: `Locked ${upfrontReserveQuote.toDecimalPlaces(2).toFixed()} ${pair.quoteAsset} for ${orderType} BUY ${pair.symbol}`,
        },
        session,
      );
    } else {
      await updateWalletWithLedger(
        {
          userId,
          assetSymbol: pair.baseAsset,
          deltaAvailable: subDec(0, quantizedQty),
          deltaLocked: quantizedQty,
          transactionType: 'ORDER_LOCK',
          amount: quantizedQty,
          referenceId: takerOrder._id.toString(),
          description: `Locked ${quantizedQty.toFixed()} ${pair.baseAsset} for ${orderType} SELL ${pair.symbol}`,
        },
        session,
      );
    }

    let remaining = quantizedQty;
    let totalFilled = dec(0);
    let totalQuoteVolume = dec(0);
    let totalTakerFee = dec(0);
    let currentQuoteReserve = upfrontReserveQuote;

    const executedTrades = [];
    const affectedMakerOrders = [];

    for (const maker of opposingOrders) {
      if (cmpDec(remaining, 0) <= 0) break;

      const makerPrice = dec(maker.limitPrice);
      if (orderType === 'LIMIT') {
        if (side === 'BUY' && cmpDec(makerPrice, cleanLimitPrice) > 0) break;
        if (side === 'SELL' && cmpDec(makerPrice, cleanLimitPrice) < 0) break;
      }

      const makerRem = dec(maker.remainingQuantity);
      const fillQty = cmpDec(remaining, makerRem) <= 0 ? remaining : makerRem;
      if (cmpDec(fillQty, 0) <= 0) continue;

      const fillNotional = mulDec(fillQty, makerPrice);
      const buyerFee = mulDec(fillNotional, FEE_RATE);
      const sellerFee = mulDec(fillNotional, FEE_RATE);
      const buyerTotalDebit = dec(addDec(fillNotional, buyerFee)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      const sellerNetCredit = dec(subDec(fillNotional, sellerFee)).toDecimalPlaces(8, Decimal.ROUND_DOWN);

      const buyerOrderDoc = side === 'BUY' ? takerOrder : maker;
      const sellerOrderDoc = side === 'SELL' ? takerOrder : maker;
      const buyerId = buyerOrderDoc.userId.toString();
      const sellerId = sellerOrderDoc.userId.toString();

      // Settle Buyer: -locked USDT, +available Base
      await updateWalletWithLedger(
        {
          userId: buyerId,
          assetSymbol: pair.quoteAsset,
          deltaLocked: subDec(0, buyerTotalDebit),
          transactionType: 'TRADE_BUY',
          amount: subDec(0, buyerTotalDebit),
          referenceId: buyerOrderDoc._id.toString(),
          description: `Bought ${fillQty.toFixed()} ${pair.baseAsset} @ ${makerPrice.toFixed()} (incl. fee ${buyerFee.toDecimalPlaces(4).toFixed()} ${pair.quoteAsset})`,
        },
        session,
      );

      await updateWalletWithLedger(
        {
          userId: buyerId,
          assetSymbol: pair.baseAsset,
          deltaAvailable: fillQty,
          transactionType: 'TRADE_BUY',
          amount: fillQty,
          referenceId: buyerOrderDoc._id.toString(),
          description: `Settled +${fillQty.toFixed()} ${pair.baseAsset} from ${pair.symbol} match`,
        },
        session,
      );

      // Settle Seller: -locked Base, +available USDT (net of fee)
      await updateWalletWithLedger(
        {
          userId: sellerId,
          assetSymbol: pair.baseAsset,
          deltaLocked: subDec(0, fillQty),
          transactionType: 'TRADE_SELL',
          amount: subDec(0, fillQty),
          referenceId: sellerOrderDoc._id.toString(),
          description: `Sold ${fillQty.toFixed()} ${pair.baseAsset} @ ${makerPrice.toFixed()}`,
        },
        session,
      );

      await updateWalletWithLedger(
        {
          userId: sellerId,
          assetSymbol: pair.quoteAsset,
          deltaAvailable: sellerNetCredit,
          transactionType: 'TRADE_SELL',
          amount: sellerNetCredit,
          referenceId: sellerOrderDoc._id.toString(),
          description: `Settled +${sellerNetCredit.toDecimalPlaces(4).toFixed()} ${pair.quoteAsset} (net of ${sellerFee.toDecimalPlaces(4).toFixed()} fee)`,
        },
        session,
      );

      const totalTradeFee = addDec(buyerFee, sellerFee);
      const [trade] = await Trade.create(
        [
          {
            buyerOrder: buyerOrderDoc._id,
            sellerOrder: sellerOrderDoc._id,
            buyerUserId: buyerOrderDoc.userId,
            sellerUserId: sellerOrderDoc.userId,
            tradingPair: pair.symbol,
            executionPrice: toDecimal128(makerPrice),
            quantity: toDecimal128(fillQty),
            quoteTotal: toDecimal128(fillNotional),
            fee: toDecimal128(totalTradeFee),
            feeAsset: pair.quoteAsset,
            takerSide: side,
          },
        ],
        session ? { session } : {},
      );
      executedTrades.push(trade);

      // Update Maker Order accounting
      const prevMakerFilled = dec(maker.filledQuantity);
      const nextMakerFilled = addDec(prevMakerFilled, fillQty);
      const nextMakerRemaining = subDec(makerRem, fillQty);
      const makerFee = side === 'BUY' ? sellerFee : buyerFee;
      const makerPrevNotional = mulDec(prevMakerFilled, maker.averageExecutionPrice || '0');
      const makerAvg = divDec(addDec(makerPrevNotional, fillNotional), nextMakerFilled);

      maker.filledQuantity = toDecimal128(nextMakerFilled);
      maker.remainingQuantity = toDecimal128(nextMakerRemaining);
      maker.averageExecutionPrice = toDecimal128(makerAvg);
      maker.totalFeePaid = toDecimal128(addDec(maker.totalFeePaid || '0', makerFee));

      if (maker.side === 'BUY') {
        const nextMakerReserve = subDec(maker.reservedQuoteAmount || '0', buyerTotalDebit);
        maker.reservedQuoteAmount = toDecimal128(cmpDec(nextMakerReserve, 0) > 0 ? nextMakerReserve : '0');
      }

      if (cmpDec(nextMakerRemaining, 0) <= 0) {
        maker.status = 'FILLED';
        // Refund any tiny price-improvement remainder to resting BUY maker
        if (maker.side === 'BUY' && cmpDec(maker.reservedQuoteAmount, 0) > 0) {
          const leftover = dec(maker.reservedQuoteAmount);
          await updateWalletWithLedger(
            {
              userId: maker.userId.toString(),
              assetSymbol: pair.quoteAsset,
              deltaAvailable: leftover,
              deltaLocked: subDec(0, leftover),
              transactionType: 'ORDER_UNLOCK',
              amount: leftover,
              referenceId: maker._id.toString(),
              description: 'Released leftover escrow after limit buy completion',
            },
            session,
          );
          maker.reservedQuoteAmount = toDecimal128('0');
        }
      } else {
        maker.status = 'PARTIALLY_FILLED';
      }

      await maker.save({ session });
      affectedMakerOrders.push(maker);

      // Update Taker accounting
      remaining = subDec(remaining, fillQty);
      totalFilled = addDec(totalFilled, fillQty);
      totalQuoteVolume = addDec(totalQuoteVolume, fillNotional);
      const takerFillFee = side === 'BUY' ? buyerFee : sellerFee;
      totalTakerFee = addDec(totalTakerFee, takerFillFee);
      if (side === 'BUY') {
        const nextRes = subDec(currentQuoteReserve, buyerTotalDebit);
        currentQuoteReserve = cmpDec(nextRes, 0) > 0 ? nextRes : dec(0);
      }
    }

    // Finalize Taker Order state & handle Market remainder / Limit price improvement refund
    takerOrder.filledQuantity = toDecimal128(totalFilled);
    takerOrder.totalFeePaid = toDecimal128(totalTakerFee);
    takerOrder.averageExecutionPrice =
      cmpDec(totalFilled, 0) > 0
        ? toDecimal128(divDec(totalQuoteVolume, totalFilled))
        : toDecimal128('0');

    if (orderType === 'MARKET') {
      if (cmpDec(totalFilled, 0) === 0) {
        throw new ApiError(400, 'Market order could not execute against internal order book', 'NO_BOOK_LIQUIDITY');
      }
      // If Market Sell had leftover unfilled remainder due to thin book, unlock remaining base asset
      if (side === 'SELL' && cmpDec(remaining, 0) > 0) {
        await updateWalletWithLedger(
          {
            userId,
            assetSymbol: pair.baseAsset,
            deltaAvailable: remaining,
            deltaLocked: subDec(0, remaining),
            transactionType: 'ORDER_UNLOCK',
            amount: remaining,
            referenceId: takerOrder._id.toString(),
            description: 'Unlocked unfilled market sell remainder',
          },
          session,
        );
      }
      // Unlock any fractional quote dust for Market Buy
      if (side === 'BUY' && cmpDec(currentQuoteReserve, 0) > 0) {
        await updateWalletWithLedger(
          {
            userId,
            assetSymbol: pair.quoteAsset,
            deltaAvailable: currentQuoteReserve,
            deltaLocked: subDec(0, currentQuoteReserve),
            transactionType: 'ORDER_UNLOCK',
            amount: currentQuoteReserve,
            referenceId: takerOrder._id.toString(),
            description: 'Released unused quote reserve on market buy',
          },
          session,
        );
        currentQuoteReserve = dec(0);
      }
      takerOrder.remainingQuantity = toDecimal128('0');
      takerOrder.reservedQuoteAmount = toDecimal128('0');
      takerOrder.status = cmpDec(remaining, 0) > 0 ? 'PARTIALLY_FILLED' : 'FILLED';
    } else {
      // LIMIT order
      takerOrder.remainingQuantity = toDecimal128(remaining);
      if (cmpDec(remaining, 0) <= 0) {
        takerOrder.status = 'FILLED';
        if (side === 'BUY' && cmpDec(currentQuoteReserve, 0) > 0) {
          await updateWalletWithLedger(
            {
              userId,
              assetSymbol: pair.quoteAsset,
              deltaAvailable: currentQuoteReserve,
              deltaLocked: subDec(0, currentQuoteReserve),
              transactionType: 'ORDER_UNLOCK',
              amount: currentQuoteReserve,
              referenceId: takerOrder._id.toString(),
              description: 'Released price-improvement reserve on filled limit buy',
            },
            session,
          );
          currentQuoteReserve = dec(0);
        }
      } else {
        takerOrder.status = cmpDec(totalFilled, 0) > 0 ? 'PARTIALLY_FILLED' : 'OPEN';
      }
      takerOrder.reservedQuoteAmount = toDecimal128(currentQuoteReserve);
    }

    await takerOrder.save({ session });

    return {
      order: takerOrder.toJSON(),
      trades: executedTrades.map((t) => t.toJSON()),
      affectedMakerOrders: affectedMakerOrders.map((m) => m.toJSON()),
    };
  });

  // Broadcast real-time Socket.IO events after ACID commit
  const [orderBook, takerWallets] = await Promise.all([
    getInternalOrderBook(pair.symbol, 15),
    getUserWallets(userId),
  ]);

  emitOrderBookUpdate(pair.symbol, orderBook);
  emitOrderUpdated(userId, executionSummary.order);
  emitWalletUpdated(userId, takerWallets);

  const affectedUsers = new Set();
  for (const m of executionSummary.affectedMakerOrders) {
    const uid = m.userId?.toString();
    if (uid && uid !== userId) {
      affectedUsers.add(uid);
      emitOrderUpdated(uid, m);
    }
  }
  for (const uid of affectedUsers) {
    const mw = await getUserWallets(uid);
    emitWalletUpdated(uid, mw);
  }

  for (const t of executionSummary.trades) {
    emitTradeExecuted(pair.symbol, t, [t.buyerUserId?.toString(), t.sellerUserId?.toString()]);
  }

  if (executionSummary.trades.length > 0) {
    emitNotificationNew(userId, {
      title: `${side} ${pair.symbol} Executed`,
      message: `Filled ${executionSummary.order.filledQuantity} ${pair.baseAsset} (${executionSummary.order.status}).`,
      type: 'TRADE',
      timestamp: new Date().toISOString(),
    });
  } else {
    emitNotificationNew(userId, {
      title: `${side} Limit Order Open`,
      message: `${executionSummary.order.quantity} ${pair.baseAsset} @ ${executionSummary.order.limitPrice} resting on internal order book.`,
      type: 'ORDER',
      timestamp: new Date().toISOString(),
    });
  }

  return executionSummary;
}

async function cancelOrderInternal(userId, orderId, emitEvents = true) {
  const cancelledOrder = await runWithDbTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new ApiError(404, 'Order not found', 'ORDER_NOT_FOUND');
    }
    if (order.userId.toString() !== userId.toString()) {
      throw new ApiError(403, 'You cannot cancel another user order', 'FORBIDDEN');
    }
    if (!['OPEN', 'PARTIALLY_FILLED'].includes(order.status)) {
      throw new ApiError(400, `Cannot cancel order with status ${order.status}`, 'INVALID_ORDER_STATE');
    }

    if (order.side === 'BUY') {
      const unlockQuote = dec(order.reservedQuoteAmount);
      if (cmpDec(unlockQuote, 0) > 0) {
        await updateWalletWithLedger(
          {
            userId: userId.toString(),
            assetSymbol: order.quoteAsset,
            deltaAvailable: unlockQuote,
            deltaLocked: subDec(0, unlockQuote),
            transactionType: 'ORDER_UNLOCK',
            amount: unlockQuote,
            referenceId: order._id.toString(),
            description: `Unlocked ${unlockQuote.toDecimalPlaces(2).toFixed()} ${order.quoteAsset} on order cancellation`,
          },
          session,
        );
      }
      order.reservedQuoteAmount = toDecimal128('0');
    } else {
      const unlockBase = dec(order.remainingQuantity);
      if (cmpDec(unlockBase, 0) > 0) {
        await updateWalletWithLedger(
          {
            userId: userId.toString(),
            assetSymbol: order.baseAsset,
            deltaAvailable: unlockBase,
            deltaLocked: subDec(0, unlockBase),
            transactionType: 'ORDER_UNLOCK',
            amount: unlockBase,
            referenceId: order._id.toString(),
            description: `Unlocked ${unlockBase.toFixed()} ${order.baseAsset} on order cancellation`,
          },
          session,
        );
      }
    }

    order.remainingQuantity = toDecimal128('0');
    order.status = 'CANCELLED';
    await order.save({ session });
    return order.toJSON();
  });

  if (emitEvents) {
    const [orderBook, wallets] = await Promise.all([
      getInternalOrderBook(cancelledOrder.tradingPair, 15),
      getUserWallets(userId),
    ]);
    emitOrderBookUpdate(cancelledOrder.tradingPair, orderBook);
    emitOrderUpdated(userId, cancelledOrder);
    emitWalletUpdated(userId, wallets);
    emitNotificationNew(userId, {
      title: 'Order Cancelled',
      message: `Cancelled ${cancelledOrder.side} ${cancelledOrder.tradingPair}; remaining locked funds returned to available balance.`,
      type: 'ORDER',
      timestamp: new Date().toISOString(),
    });
  }

  return cancelledOrder;
}

export async function cancelOrder(userId, orderId) {
  return cancelOrderInternal(userId, orderId, true);
}
