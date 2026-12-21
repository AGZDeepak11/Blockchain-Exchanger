import { Trade } from '../models/Trade.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizeTradingPair } from '../utils/decimal.js';
import { executeOrder } from './matchingEngine.js';

export async function executeBuyOrder(userId, { tradingPair, orderType = 'MARKET', quantity, limitPrice = null }) {
  if (orderType === 'LIMIT' && !limitPrice) {
    throw new ApiError(400, 'Limit price is required for LIMIT buy orders', 'MISSING_LIMIT_PRICE');
  }
  return executeOrder({
    userId,
    tradingPair,
    orderType,
    side: 'BUY',
    quantity,
    limitPrice,
  });
}

export async function executeSellOrder(userId, { tradingPair, orderType = 'MARKET', quantity, limitPrice = null }) {
  if (orderType === 'LIMIT' && !limitPrice) {
    throw new ApiError(400, 'Limit price is required for LIMIT sell orders', 'MISSING_LIMIT_PRICE');
  }
  return executeOrder({
    userId,
    tradingPair,
    orderType,
    side: 'SELL',
    quantity,
    limitPrice,
  });
}

export async function getUserTradeHistory(userId, { tradingPair, page = 1, limit = 25 } = {}) {
  const filter = {
    $or: [{ buyerUserId: userId }, { sellerUserId: userId }],
  };
  if (tradingPair) {
    filter.tradingPair = normalizeTradingPair(tradingPair);
  }

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [trades, total] = await Promise.all([
    Trade.find(filter).sort({ executionTimestamp: -1 }).skip(skip).limit(safeLimit),
    Trade.countDocuments(filter),
  ]);

  return {
    items: trades.map((t) => {
      const json = t.toJSON();
      const isBuyer = json.buyerUserId?.toString() === userId.toString();
      return {
        ...json,
        userSide: isBuyer ? 'BUY' : 'SELL',
      };
    }),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getPublicRecentTrades(tradingPair, limit = 30) {
  const clean = normalizeTradingPair(tradingPair) || 'BTC/USDT';
  const rows = await Trade.find({ tradingPair: clean })
    .sort({ executionTimestamp: -1 })
    .limit(Math.max(1, Math.min(50, Number(limit) || 30)));
  return rows.map((t) => ({
    id: t._id.toString(),
    tradingPair: t.tradingPair,
    executionPrice: t.executionPrice.toString(),
    quantity: t.quantity.toString(),
    quoteTotal: t.quoteTotal.toString(),
    takerSide: t.takerSide,
    executionTimestamp: t.executionTimestamp,
  }));
}
