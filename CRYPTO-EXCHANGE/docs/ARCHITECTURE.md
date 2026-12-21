# CRYPTO EXCHANGE — System Architecture

## 1. Overview
**CRYPTO EXCHANGE** is a modular ES-Module paper-trading cryptocurrency exchange built with clear separation between external market pricing, internal order matching, paper wallet escrow ledgering, and real-time WebSocket state propagation.

> **Disclaimer:** This platform operates strictly in **paper-trading / educational simulation mode**. It does not connect to live blockchain custody nodes, store real private keys, or handle real customer funds.

## 2. Layered Backend Architecture (`server/`)
- **Entry & HTTP (`server.js`, `app.js`)**: Express.js server protected with Helmet, strict CORS origin whitelist, `express-rate-limit`, JSON payload bounds, and centralized error normalization (`errorMiddleware.js`).
- **Configuration & Storage (`config/environment.js`, `config/database.js`)**: Validates required startup environment variables and connects to MongoDB via Mongoose. Supports MongoDB Atlas / local `mongod` URIs as well as an embedded MongoDB Replica Set in local dev/test so multi-document ACID transactions (`runWithDbTransaction`) run deterministically.
- **Internal Order-Matching Engine (`services/matchingEngine.js`)**:
  - Uses deterministic **Price-Time Priority (FIFO)** across `LIMIT` and `MARKET` orders.
  - All financial arithmetic uses `decimal.js` paired with MongoDB `Decimal128` fields (zero IEEE-754 floating-point math).
  - Enforces upfront escrow locking (`availableBalance -> lockedBalance`), self-trade prevention, negative-balance guards, partial & full order settlement, and atomic escrow refund on price improvement or cancellation.
- **External Market Data (`services/marketDataService.js`)**:
  - Strictly decoupled from the internal paper order book (`INTERNAL_PAPER_ORDER_BOOK`).
  - Fetches live 24h tickers and OHLCV candles from Binance Public REST / CoinGecko with caching (`10s` tickers / `25s` candles) and labeled `fallback_simulated` telemetry when external providers are unreachable.
- **Real-Time Transport (`sockets/socketHandler.js`)**:
  - Socket.IO channels verify JWT + active `Session` records in MongoDB before joining `user:<userId>`, preventing unauthorized access to private wallet/order streams.
