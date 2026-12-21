import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getDatabaseHealth } from './config/database.js';
import { env } from './config/environment.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { Order } from './models/Order.js';
import { Trade } from './models/Trade.js';
import authRoutes from './routes/authRoutes.js';
import marketRoutes from './routes/marketRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import portfolioRoutes from './routes/portfolioRoutes.js';
import tradeRoutes from './routes/tradeRoutes.js';
import walletRoutes from './routes/walletRoutes.js';
import { marketDataService } from './services/marketDataService.js';
import { getSocketStats } from './sockets/socketHandler.js';
import { sendResponse } from './utils/ApiResponse.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} blocked by CORS policy`));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use('/api', apiLimiter);

  app.get('/api/health', async (_req, res, next) => {
    try {
      const db = getDatabaseHealth();
      const [openOrderCount, recentTradeCount] = db.connected
        ? await Promise.all([
            Order.countDocuments({ status: { $in: ['OPEN', 'PARTIALLY_FILLED'] } }),
            Trade.countDocuments(),
          ])
        : [0, 0];

      sendResponse(res, db.connected ? 200 : 503, 'Crypto Exchange system status', {
        status: db.connected ? 'OPERATIONAL' : 'DEGRADED',
        environment: env.nodeEnv,
        paperTradingOnly: true,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        database: db,
        marketDataProvider: marketDataService.getProviderStatus(),
        websocket: getSocketStats(),
        matchingEngine: {
          openOrdersOnBook: openOrderCount,
          totalSettledTrades: recentTradeCount,
          priceTimePriority: true,
          decimalPrecision: 'Decimal128 + decimal.js',
        },
        riskIndicators: {
          negativeBalanceGuard: 'ENFORCED',
          selfTradePrevention: 'ENFORCED',
          rateLimiting: 'ACTIVE',
          privateKeysStored: false,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/markets', marketRoutes);
  app.use('/api/trades', tradeRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/wallet', walletRoutes);
  app.use('/api/portfolio', portfolioRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
