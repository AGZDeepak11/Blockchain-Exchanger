import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env, validateEnvironment } from './config/environment.js';
import { marketDataService } from './services/marketDataService.js';
import {
  ensureLiquidityDeskUser,
  syncInternalLiquidityForAllPairs,
} from './services/matchingEngine.js';
import { ensureSeededAssets } from './services/walletService.js';
import { initializeSocket } from './sockets/socketHandler.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  validateEnvironment();
  await connectDatabase();
  await ensureSeededAssets();
  await ensureLiquidityDeskUser();

  const app = createApp();
  const httpServer = createServer(app);
  initializeSocket(httpServer);

  marketDataService.registerHooks({
    onLiquidityPrice: syncInternalLiquidityForAllPairs,
  });
  marketDataService.startFeed();

  httpServer.listen(env.port, () => {
    logger.info(`CRYPTO EXCHANGE backend running on http://localhost:${env.port}`);
    logger.info(`Health check available at http://localhost:${env.port}/api/health`);
  });

  const shutdown = async () => {
    logger.info('Shutting down CRYPTO EXCHANGE backend cleanly...');
    marketDataService.stopFeed();
    httpServer.close();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  logger.error('Fatal backend startup error', { error: err.message });
  process.exit(1);
});
