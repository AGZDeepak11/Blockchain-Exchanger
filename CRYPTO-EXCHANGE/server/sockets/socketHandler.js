import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { env } from '../config/environment.js';
import { Session } from '../models/Session.js';
import { logger } from '../utils/logger.js';

let ioInstance = null;

export function initializeSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.allowedOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) {
        socket.data.userId = null;
        next();
        return;
      }

      const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
      const session = await Session.findOne({
        tokenId: payload.jti,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      });

      if (!session) {
        next(new Error('UNAUTHORIZED_SOCKET_SESSION'));
        return;
      }

      socket.data.userId = String(payload.sub);
      next();
    } catch {
      next(new Error('UNAUTHORIZED_SOCKET_TOKEN'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const userId = socket.data.userId;
    socket.join('markets:public');

    if (userId) {
      socket.join(`user:${userId}`);
    }

    socket.on('market:subscribe', (symbol) => {
      if (typeof symbol === 'string' && symbol.trim() && symbol.trim().length <= 24) {
        socket.join(`market:${symbol.trim().toUpperCase()}`);
      }
    });

    socket.on('market:unsubscribe', (symbol) => {
      if (typeof symbol === 'string' && symbol.trim() && symbol.trim().length <= 24) {
        socket.leave(`market:${symbol.trim().toUpperCase()}`);
      }
    });

    socket.on('disconnect', (reason) => {
      logger.debug('Socket client disconnected', { socketId: socket.id, reason });
    });
  });

  logger.info('Socket.IO server initialized with authenticated room isolation');
  return ioInstance;
}

export function getSocketStats() {
  if (!ioInstance) {
    return { initialized: false, connectedClients: 0 };
  }
  return {
    initialized: true,
    connectedClients: ioInstance.engine.clientsCount,
  };
}

export function emitMarketUpdate(tickers) {
  if (!ioInstance) return;
  ioInstance.to('markets:public').emit('market:update', tickers);
}

export function emitTickerUpdate(ticker) {
  if (!ioInstance) return;
  ioInstance.to('markets:public').emit('ticker:update', ticker);
}

export function emitOrderBookUpdate(symbol, snapshot) {
  if (!ioInstance) return;
  const normalized = symbol.toUpperCase();
  ioInstance
    .to(['markets:public', `market:${normalized}`])
    .emit('orderbook:update', { tradingPair: normalized, ...snapshot });
}

export function emitTradeExecuted(_symbol, trade, participantUserIds = []) {
  if (!ioInstance || !trade) return;
  const publicTrade = {
    id: trade.id,
    tradingPair: trade.tradingPair,
    executionPrice: trade.executionPrice,
    quantity: trade.quantity,
    quoteTotal: trade.quoteTotal,
    takerSide: trade.takerSide,
    executionTimestamp: trade.executionTimestamp,
  };
  const rooms = ['markets:public'];
  for (const uid of participantUserIds) {
    if (uid) rooms.push(`user:${uid}`);
  }
  ioInstance.to(rooms).emit('trade:executed', publicTrade);
}

export function emitOrderUpdated(userId, orderDto) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit('order:updated', orderDto);
}

export function emitWalletUpdated(userId, wallets) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit('wallet:updated', wallets);
}

export function emitNotificationNew(userId, notification) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit('notification:new', notification);
}
