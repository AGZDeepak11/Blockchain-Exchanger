# CRYPTO EXCHANGE

Enterprise-structured educational cryptocurrency paper-trading exchange built with React, Vite, Tailwind CSS, Lightweight Charts, Socket.IO, Express.js (ES Modules), Mongoose, and `decimal.js`.

## Key Modules
- **Authentication & Security (`server/controllers/authController.js`)**: `bcrypt` password hashing, JWT session rotation, active session tracking/revocation, password management, Helmet, CORS, and rate limiting.
- **Internal Order-Matching Engine (`server/services/matchingEngine.js`)**: Price-Time Priority (FIFO) `MARKET` and `LIMIT` buy/sell matching, upfront escrow locking (`available -> locked`), `Decimal128` + `decimal.js` financial settlement, partial fills, order cancellation escrow release, and ACID MongoDB transactions.
- **Live Market Data (`server/services/marketDataService.js`)**: Fetches external spot prices and historical candles (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `BNB/USDT`, `XRP/USDT`, `ADA/USDT`, `DOGE/USDT`) cleanly separated from the internal order book, with explicit fallback labeling when external APIs are offline.
- **Frontend Exchange UI (`client/src/`)**: Dark-only workspace with Dashboard, Markets, Candlestick Trading Terminal (`lightweight-charts`), Portfolio & Simulated Wallet, Order Management, Transaction Ledger, Risk & Network Telemetry, Paper Automation, Profile, and Settings.

See `docs/INSTALLATION.md`, `docs/API_DOCUMENTATION.md`, `docs/ARCHITECTURE.md`, and `docs/DATABASE_SCHEMA.md`.
