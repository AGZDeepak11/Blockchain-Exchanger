import { createServer } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { validateEnvironment } from '../config/environment.js';
import { ensureLiquidityDeskUser, syncInternalLiquidityForAllPairs } from '../services/matchingEngine.js';
import { marketDataService } from '../services/marketDataService.js';
import { ensureSeededAssets } from '../services/walletService.js';
import { getSocketStats, initializeSocket } from '../sockets/socketHandler.js';
import { addDec, cmpDec, mulDec, quantizeDown, subDec } from '../utils/decimal.js';

let app;
let tokenA;
let tokenB;
let restingBuyOrderId;

describe('CRYPTO EXCHANGE — End-to-End Integration & Financial Invariants', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.USE_EMBEDDED_MONGODB = 'auto';
    process.env.JWT_SECRET = 'vitest_crypto_exchange_secret_key_2026_min32';
    validateEnvironment();
    await connectDatabase('mongodb://127.0.0.1:29999/crypto_exchange_test');
    await ensureSeededAssets();
    await ensureLiquidityDeskUser();

    const tickers = await marketDataService.refreshTickers(false);
    await syncInternalLiquidityForAllPairs(tickers);

    app = createApp();
  }, 60_000);

  afterAll(async () => {
    marketDataService.stopFeed();
    await disconnectDatabase();
  });

  it('reports health status, database connectivity, and 404 for removed automation endpoints', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database.connected).toBe(true);
    expect(res.body.data.paperTradingOnly).toBe(true);
    expect(res.body.data.riskIndicators.negativeBalanceGuard).toBe('ENFORCED');

    const autoRes = await request(app).get('/api/automation');
    expect(autoRes.status).toBe(404);
  });

  it('registers users with zero initial balances across all assets and protects private routes', async () => {
    const unauth = await request(app).get('/api/wallet');
    expect(unauth.status).toBe(401);

    const regA = await request(app).post('/api/auth/register').send({
      name: 'Alice Trader',
      email: 'alice@crypto.test',
      password: 'Password!123',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.data.token).toBeTruthy();
    tokenA = regA.body.data.token;

    const regB = await request(app).post('/api/auth/register').send({
      name: 'Bob Trader',
      email: 'bob@crypto.test',
      password: 'Password!456',
    });
    expect(regB.status).toBe(201);
    tokenB = regB.body.data.token;

    const loginA = await request(app).post('/api/auth/login').send({
      email: 'alice@crypto.test',
      password: 'Password!123',
    });
    expect(loginA.status).toBe(200);
    tokenA = loginA.body.data.token;

    const [profileA, walletA, portfolioA, perfA, txA, ordersA, tradesA] = await Promise.all([
      request(app).get('/api/auth/profile').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/wallet').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/portfolio').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/portfolio/performance').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/wallet/transactions').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/orders').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/trades/history').set('Authorization', `Bearer ${tokenA}`),
    ]);

    expect(profileA.status).toBe(200);
    expect(profileA.body.data.user.email).toBe('alice@crypto.test');
    expect(profileA.body.data.user.passwordHash).toBeUndefined();

    expect(walletA.status).toBe(200);
    expect(walletA.body.data.wallets.length).toBe(8);
    for (const w of walletA.body.data.wallets) {
      expect(cmpDec(w.availableBalance, '0')).toBe(0);
      expect(cmpDec(w.lockedBalance, '0')).toBe(0);
    }

    expect(portfolioA.body.data.totalPortfolioBalance).toBe('0.00');
    expect(portfolioA.body.data.availableBalance).toBe('0.00');
    expect(portfolioA.body.data.lockedBalance).toBe('0.00');
    expect(portfolioA.body.data.totalProfitAndLoss).toBe('0.00');
    expect(perfA.body.data.points).toEqual([]);
    expect(txA.body.data.items).toEqual([]);
    expect(ordersA.body.data.items).toEqual([]);
    expect(tradesA.body.data.items).toEqual([]);

    // Zero-balance account must be rejected from placing orders and leave zero orphan orders
    const rejectedOrder = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        tradingPair: 'BTC/USDT',
        orderType: 'LIMIT',
        side: 'BUY',
        quantity: '0.01',
        limitPrice: '50000',
      });
    expect(rejectedOrder.status).toBe(400);

    const ordersAfterReject = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(ordersAfterReject.body.data.items.length).toBe(0);
  });

  it('loads 7 supported markets, separated internal order book, and live candles (without fake fallback)', async () => {
    const res = await request(app).get('/api/markets');
    expect(res.status).toBe(200);
    expect(res.body.data.markets.length).toBe(7);

    const detail = await request(app).get('/api/markets/BTC-USDT');
    expect(detail.status).toBe(200);
    expect(detail.body.data.internalOrderBook.bookType).toBe('INTERNAL_PAPER_ORDER_BOOK');

    const candles = await request(app).get('/api/markets/candles?symbol=BTC/USDT&interval=1m&limit=30');
    expect(candles.status).toBe(200);
    if (!candles.body.data.unavailable) {
      expect(candles.body.data.candles.length).toBe(30);
    }

    // Invalid symbol rejected cleanly
    const badCandles = await request(app).get('/api/markets/candles?symbol=FAKE/USDT');
    expect(badCandles.status).toBe(400);

    // Verify uncached provider outage produces unavailable (empty candles, never Math.sin synthetic)
    const spy = vi.spyOn(marketDataService, 'fetchJsonWithTimeout').mockRejectedValue(new Error('Offline test'));
    const uncachedOutage = await marketDataService.getCandles('DOGE/USDT', '4h', 40);
    expect(uncachedOutage.unavailable).toBe(true);
    expect(uncachedOutage.candles).toEqual([]);
    expect(uncachedOutage.isFallback).toBe(false);
    spy.mockRestore();
  });

  it('enforces wallet balance invariants and records explicit simulated deposits/withdrawals', async () => {
    // Block over-withdrawal on zero balance
    const badWd = await request(app)
      .post('/api/wallet/simulate-withdraw')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ assetSymbol: 'USDT', amount: '100' });
    expect(badWd.status).toBe(400);

    // Explicit manual simulated deposit of USDT for Alice and ETH for Bob
    const depA = await request(app)
      .post('/api/wallet/simulate-deposit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ assetSymbol: 'USDT', amount: '10000' });
    expect(depA.status).toBe(201);

    const depB = await request(app)
      .post('/api/wallet/simulate-deposit')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ assetSymbol: 'ETH', amount: '5' });
    expect(depB.status).toBe(201);

    const walletRes = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${tokenA}`);
    const usdt = walletRes.body.data.wallets.find((w) => w.assetSymbol === 'USDT');
    expect(cmpDec(usdt.availableBalance, '10000')).toBe(0);
  });

  it('executes limit order resting, price-time matching, partial fills, and order cancellation with escrow unlock', async () => {
    const ethMkt = await request(app).get('/api/markets/ETH-USDT');
    expect(ethMkt.status).toBe(200);
    const bestBid = Number(ethMkt.body.data.internalOrderBook.bestBid);
    const bestAsk = Number(ethMkt.body.data.internalOrderBook.bestAsk);
    expect(bestAsk).toBeGreaterThan(bestBid);
    const insideSpreadPrice = Number(((bestBid + bestAsk) / 2).toFixed(2)).toFixed(2);

    const buyLimit = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        tradingPair: 'ETH/USDT',
        orderType: 'LIMIT',
        side: 'BUY',
        quantity: '2',
        limitPrice: insideSpreadPrice,
      });
    expect(buyLimit.status).toBe(201);
    expect(buyLimit.body.data.order.status).toBe('OPEN');
    restingBuyOrderId = buyLimit.body.data.order.id;

    // Ownership guard
    const bobInspect = await request(app)
      .get(`/api/orders/${restingBuyOrderId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobInspect.status).toBe(403);

    const bobCancel = await request(app)
      .delete(`/api/orders/${restingBuyOrderId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobCancel.status).toBe(403);

    // Partial match against Alice's resting bid
    const sellPartial = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        tradingPair: 'ETH/USDT',
        orderType: 'LIMIT',
        side: 'SELL',
        quantity: '0.5',
        limitPrice: insideSpreadPrice,
      });
    expect(sellPartial.status).toBe(201);
    expect(sellPartial.body.data.order.status).toBe('FILLED');
    expect(sellPartial.body.data.trades.length).toBe(1);

    const aliceOrderCheck = await request(app)
      .get(`/api/orders/${restingBuyOrderId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(aliceOrderCheck.status).toBe(200);
    expect(aliceOrderCheck.body.data.order.status).toBe('PARTIALLY_FILLED');
    expect(cmpDec(aliceOrderCheck.body.data.order.filledQuantity, '0.5')).toBe(0);
    expect(cmpDec(aliceOrderCheck.body.data.order.remainingQuantity, '1.5')).toBe(0);

    // Cancel remainder -> locked USDT released back to available
    const cancelAlice = await request(app)
      .delete(`/api/orders/${restingBuyOrderId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(cancelAlice.status).toBe(200);
    expect(cancelAlice.body.data.order.status).toBe('CANCELLED');

    const walletAfterCancel = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${tokenA}`);
    const usdtAfter = walletAfterCancel.body.data.wallets.find((w) => w.assetSymbol === 'USDT');
    const ethAfter = walletAfterCancel.body.data.wallets.find((w) => w.assetSymbol === 'ETH');
    expect(cmpDec(usdtAfter.lockedBalance, '0')).toBe(0);
    expect(cmpDec(ethAfter.availableBalance, '0.5')).toBe(0);
  });

  it('executes market buy, market sell, portfolio valuation, and ledger history accurately', async () => {
    const marketBuy = await request(app)
      .post('/api/trades/buy')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        tradingPair: 'SOL/USDT',
        orderType: 'MARKET',
        quantity: '2',
      });
    expect(marketBuy.status).toBe(201);
    expect(marketBuy.body.data.order.status).toBe('FILLED');

    const marketSell = await request(app)
      .post('/api/trades/sell')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        tradingPair: 'SOL/USDT',
        orderType: 'MARKET',
        quantity: '1',
      });
    expect(marketSell.status).toBe(201);
    expect(marketSell.body.data.order.status).toBe('FILLED');

    const [portfolioRes, perfRes, txRes, historyRes] = await Promise.all([
      request(app).get('/api/portfolio').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/portfolio/performance').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/wallet/transactions').set('Authorization', `Bearer ${tokenA}`),
      request(app).get('/api/trades/history').set('Authorization', `Bearer ${tokenA}`),
    ]);

    expect(portfolioRes.status).toBe(200);
    expect(Number(portfolioRes.body.data.totalPortfolioBalance)).toBeGreaterThan(0);
    expect(perfRes.status).toBe(200);
    expect(perfRes.body.data.points.length).toBeGreaterThan(1);
    expect(txRes.status).toBe(200);
    expect(txRes.body.data.items.length).toBeGreaterThan(2);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.items.length).toBeGreaterThan(2);
  });

  it('maintains exact decimal arithmetic without floating-point drift and initializes Socket.IO cleanly', () => {
    expect(addDec('0.1', '0.2').toFixed()).toBe('0.3');
    expect(subDec('10000', '9999.99999999').toFixed()).toBe('0.00000001');
    expect(mulDec('0.123456', '64215.50').toFixed()).toBe('7927.788768');
    expect(quantizeDown('1.987654', '0.001').toFixed()).toBe('1.987');

    const srv = createServer(app);
    const io = initializeSocket(srv);
    expect(getSocketStats().initialized).toBe(true);
    io.close();
    srv.close();
  });
});
