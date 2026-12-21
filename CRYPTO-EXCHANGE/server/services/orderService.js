import { Order } from '../models/Order.js';
import { Trade } from '../models/Trade.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizeTradingPair } from '../utils/decimal.js';
import { cancelOrder, executeOrder } from './matchingEngine.js';

export async function createOrderForUser(userId, input) {
  return executeOrder({
    userId,
    tradingPair: input.tradingPair,
    orderType: input.orderType,
    side: input.side,
    quantity: input.quantity,
    limitPrice: input.limitPrice || null,
  });
}

export async function listUserOrders(userId, { status, tradingPair, page = 1, limit = 30 } = {}) {
  const filter = { userId };
  if (status && status !== 'ALL') {
    if (status === 'ACTIVE') {
      filter.status = { $in: ['OPEN', 'PARTIALLY_FILLED'] };
    } else {
      filter.status = String(status).toUpperCase();
    }
  }
  if (tradingPair) {
    filter.tradingPair = normalizeTradingPair(tradingPair);
  }

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(safeLimit),
    Order.countDocuments(filter),
  ]);

  return {
    items: orders.map((o) => o.toJSON()),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getUserOrderDetail(userId, orderId) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw new ApiError(404, 'Order not found', 'ORDER_NOT_FOUND');
  }
  if (order.userId.toString() !== userId.toString()) {
    throw new ApiError(403, 'You do not have permission to inspect this order', 'FORBIDDEN');
  }

  const trades = await Trade.find({
    $or: [{ buyerOrder: order._id }, { sellerOrder: order._id }],
  }).sort({ executionTimestamp: 1 });

  return {
    order: order.toJSON(),
    trades: trades.map((t) => t.toJSON()),
  };
}

export async function cancelUserOrder(userId, orderId) {
  return cancelOrder(userId, orderId);
}
