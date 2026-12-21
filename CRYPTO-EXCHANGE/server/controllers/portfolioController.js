import {
  getUserPortfolio,
  getUserPortfolioPerformance,
} from '../services/portfolioService.js';
import { sendResponse } from '../utils/ApiResponse.js';

export async function getPortfolioOverview(req, res, next) {
  try {
    const portfolio = await getUserPortfolio(req.user.id);
    sendResponse(res, 200, 'Portfolio valuation fetched', portfolio);
  } catch (err) {
    next(err);
  }
}

export async function getPortfolioPerformance(req, res, next) {
  try {
    const perf = await getUserPortfolioPerformance(req.user.id);
    sendResponse(res, 200, 'Portfolio performance series fetched', perf);
  } catch (err) {
    next(err);
  }
}
