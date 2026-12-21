import {
  executeBuyOrder,
  executeSellOrder,
  getUserTradeHistory,
} from '../services/tradingService.js';
import { sendResponse } from '../utils/ApiResponse.js';

export async function buyCrypto(req, res, next) {
  try {
    const result = await executeBuyOrder(req.user.id, req.body);
    sendResponse(res, 201, 'Paper buy order processed', result);
  } catch (err) {
    next(err);
  }
}

export async function sellCrypto(req, res, next) {
  try {
    const result = await executeSellOrder(req.user.id, req.body);
    sendResponse(res, 201, 'Paper sell order processed', result);
  } catch (err) {
    next(err);
  }
}

export async function getTradeHistory(req, res, next) {
  try {
    const history = await getUserTradeHistory(req.user.id, {
      tradingPair: req.query.tradingPair,
      page: req.query.page,
      limit: req.query.limit,
    });
    sendResponse(res, 200, 'Trade execution history fetched', history);
  } catch (err) {
    next(err);
  }
}
