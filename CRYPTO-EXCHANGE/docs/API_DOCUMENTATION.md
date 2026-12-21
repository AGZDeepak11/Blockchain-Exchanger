# CRYPTO EXCHANGE — REST & Socket.IO API Documentation

Base URL: `http://localhost:5000/api`

All authenticated routes require header:
`Authorization: Bearer <jwt_token>`

---

## Health & Diagnostics
- `GET /api/health` — Backend status, MongoDB connectivity (`mode`, `transactionsSupported`), market-data provider telemetry, WebSocket client count, matching engine depth metrics, and risk indicators.

## Authentication (`/api/auth`)
- `POST /api/auth/register` — `{ name, email, password }` → Hashes password with `bcrypt`, initializes paper wallets + `DEMO_GRANT` (`INITIAL_PAPER_USDT`), returns `{ token, expiresAt, user }`.
- `POST /api/auth/login` — `{ email, password }` → Verifies credentials and creates tracked `Session` + JWT.
- `GET /api/auth/profile` *(Auth)* — Returns current user and active sessions list.
- `POST /api/auth/logout` *(Auth)* — Revokes current session token.
- `PATCH /api/auth/password` *(Auth)* — `{ currentPassword, newPassword }` → Updates password and revokes secondary sessions.
- `PATCH /api/auth/security` *(Auth)* — `{ tradeConfirmationsEnabled }` → Toggles order confirmation prompt.
- `DELETE /api/auth/sessions/:id` *(Auth)* — Revokes an individual session.

## Markets (`/api/markets`)
- `GET /api/markets` — Lists all 7 supported pairs (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `BNB/USDT`, `XRP/USDT`, `ADA/USDT`, `DOGE/USDT`).
- `GET /api/markets/ticker?symbol=BTC/USDT` — Fetches cached external ticker.
- `GET /api/markets/candles?symbol=BTC/USDT&interval=1m&limit=120` — Returns OHLCV candle array + source flag.
- `GET /api/markets/:symbol` — Returns `{ pair, externalTicker, internalOrderBook, recentInternalTrades, providerStatus }`.

## Trading (`/api/trades`) *(Auth)*
- `POST /api/trades/buy` — `{ tradingPair, orderType, quantity, limitPrice? }`
- `POST /api/trades/sell` — `{ tradingPair, orderType, quantity, limitPrice? }`
- `GET /api/trades/history?tradingPair=&page=&limit=` — Paginated personal fills.

## Orders (`/api/orders`) *(Auth)*
- `POST /api/orders` — `{ tradingPair, orderType, side, quantity, limitPrice? }`
- `GET /api/orders?status=ALL&tradingPair=&page=&limit=` — Lists user orders.
- `GET /api/orders/:id` — Returns order details + matched fills (enforces user ownership).
- `DELETE /api/orders/:id` — Cancels `OPEN` or `PARTIALLY_FILLED` order and unlocks remaining reserved escrow.

## Wallet (`/api/wallet`)
- `GET /api/wallet/assets` — Supported asset specifications.
- `GET /api/wallet` *(Auth)* — Paper wallet balances (`availableBalance`, `lockedBalance`).
- `GET /api/wallet/transactions` *(Auth)* — Paginated transaction audit ledger.
- `POST /api/wallet/simulate-deposit` *(Auth)* — `{ assetSymbol, amount, note? }` (`[SIMULATED]`)
- `POST /api/wallet/simulate-withdraw` *(Auth)* — `{ assetSymbol, amount, destination? }` (`[SIMULATED]`)

## Portfolio (`/api/portfolio`) *(Auth)*
- `GET /api/portfolio` — Live equity, available vs locked, realized/unrealized P&L, and holdings allocation %.
- `GET /api/portfolio/performance` — Historical equity curve checkpoints.

## Automation (`/api/automation`) *(Auth)*
- `GET /api/automation` — User paper-trading strategies & execution logs.
- `POST /api/automation` — `{ name, tradingPair, ruleType, condition, triggerPrice, quantity? }`
- `DELETE /api/automation/:id` — Removes rule.

## Socket.IO Events (`http://localhost:5000`)
- Public rooms: `market:update`, `ticker:update`, `orderbook:update`, `trade:executed`
- Authenticated `user:<id>` room: `order:updated`, `wallet:updated`, `trade:executed`, `notification:new`
