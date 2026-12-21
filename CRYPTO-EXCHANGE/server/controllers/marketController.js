import { marketDataService } from '../services/marketDataService.js';
import { getInternalOrderBook } from '../services/matchingEngine.js';
import { getPublicRecentTrades } from '../services/tradingService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendResponse } from '../utils/ApiResponse.js';

export async function listMarkets(_req, res, next) {
  try {
    const markets = await marketDataService.getAllMarkets();
    sendResponse(res, 200, 'Markets fetched', {
      dataClassification: 'EXTERNAL_MARKET_PRICE',
      providerStatus: marketDataService.getProviderStatus(),
      markets,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMarketTicker(req, res, next) {
  try {
    if (req.query.symbol) {
      const ticker = await marketDataService.getTicker(req.query.symbol);
      if (!ticker) {
        throw new ApiError(404, `Market symbol not found: ${req.query.symbol}`, 'MARKET_NOT_FOUND');
      }
      sendResponse(res, 200, 'Ticker fetched', ticker);
      return;
    }
    const tickers = await marketDataService.getAllMarkets();
    sendResponse(res, 200, 'Tickers fetched', tickers);
  } catch (err) {
    next(err);
  }
}

export async function getMarketCandles(req, res, next) {
  try {
    const symbol = req.query.symbol || 'BTC/USDT';
    const interval = req.query.interval || '1m';
    const limit = req.query.limit || 120;
    const candles = await marketDataService.getCandles(symbol, interval, limit);
    sendResponse(res, 200, 'Historical candles fetched', candles);
  } catch (err) {
    next(err);
  }
}

export async function getMarketDetail(req, res, next) {
  try {
    const pair = marketDataService.resolvePairConfig(req.params.symbol);
    if (!pair) {
      throw new ApiError(404, `Trading pair not found: ${req.params.symbol}`, 'MARKET_NOT_FOUND');
    }

    const [externalTicker, internalOrderBook, recentInternalTrades] = await Promise.all([
      marketDataService.getTicker(pair.symbol),
      getInternalOrderBook(pair.symbol, 15),
      getPublicRecentTrades(pair.symbol, 25),
    ]);

    sendResponse(res, 200, 'Market detail fetched', {
      pair,
      externalTicker,
      internalOrderBook,
      recentInternalTrades,
      providerStatus: marketDataService.getProviderStatus(),
    });
  } catch (err) {
    next(err);
  }
}
