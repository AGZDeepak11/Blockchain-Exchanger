import {
  cancelUserOrder,
  createOrderForUser,
  getUserOrderDetail,
  listUserOrders,
} from '../services/orderService.js';
import { sendResponse } from '../utils/ApiResponse.js';

export async function createOrder(req, res, next) {
  try {
    const result = await createOrderForUser(req.user.id, req.body);
    sendResponse(res, 201, 'Order submitted to matching engine', result);
  } catch (err) {
    next(err);
  }
}

export async function getOrders(req, res, next) {
  try {
    const data = await listUserOrders(req.user.id, {
      status: req.query.status,
      tradingPair: req.query.tradingPair,
      page: req.query.page,
      limit: req.query.limit,
    });
    sendResponse(res, 200, 'Orders fetched', data);
  } catch (err) {
    next(err);
  }
}

export async function getOrderById(req, res, next) {
  try {
    const detail = await getUserOrderDetail(req.user.id, req.params.id);
    sendResponse(res, 200, 'Order detail fetched', detail);
  } catch (err) {
    next(err);
  }
}

export async function deleteOrder(req, res, next) {
  try {
    const cancelled = await cancelUserOrder(req.user.id, req.params.id);
    sendResponse(res, 200, 'Order cancelled and remaining locked balance released', {
      order: cancelled,
    });
  } catch (err) {
    next(err);
  }
}
