# Blockchain-Exchanger (EXCHANGER)

A modular, full-stack cryptocurrency exchange and digital asset platform built as a TypeScript monorepo with **React + Vite**, **NestJS**, **Prisma + PostgreSQL**, **Socket.IO**, and **TradingView Lightweight Charts**.

> **Important Disclaimer:** This project runs in **paper-trading / simulation mode**. New accounts start with **0.00** balances across all assets, and no real funds, custody, borrowing, lending, or live blockchain withdrawals are enabled.

---

## Features

### Exchange & Spot Trading
- **Dedicated Exchange Workspace (`/exchange/:pair`)**: Searchable pair selector (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `BNB/USDT`, `XRP/USDT`, and any enabled DB pair) with live price, 24h change, 24h high/low, 24h volume, and explicit data-source badge (`LIVE MARKET DATA` vs `DEMO / SYNTHETIC FEED`).
- **Interactive Candlestick Chart**: Powered by TradingView Lightweight Charts with `1m`, `5m`, `15m`, `1h`, `4h`, and `1d` timeframes and volume histogram.
- **Side-by-Side Buy & Sell Panels**: Dedicated dual panels supporting **Limit**, **Market**, and **Stop-Limit** orders, percentage quick-fill presets (`25% / 50% / 75% / 100%`), live fee/total previews, inline validation, and an accessible confirmation modal.
- **Internal Order Book & Matching Engine**: Deterministic price-time priority matching engine with partial fills, self-trade prevention, atomic balance reservation (`USER_AVAILABLE` → `USER_LOCKED`), and `idempotencyKey` replay protection.
- **Stop-Limit Order Engine**: Server-side `PENDING` stop-limit orders with atomic fund reservation that monitor `market.ticker` updates and automatically promote to `OPEN` resting limit orders when `stopPrice` is crossed (`BUY: price >= stopPrice`, `SELL: price <= stopPrice`).
- **Spot Terminal (`/trade/:pair`)**: Compact single-ticket trading terminal sharing the same backend matching engine.

### Instant Asset Exchanger (Swap)
- **Coin & Network Search (`/exchanger`)**: Searchable multi-network picker (`ERC-20`, `Arbitrum`, `Base`, `TRC-20`, `SPL`, etc.) with slippage controls, route previews, and order-book liquidity checks preventing bogus partial-fill quotes.

### Markets, Portfolio, Wallet & History
- **Markets (`/markets`)**: Live ticker overview, search filtering, 24h volume, bid/ask spreads, and direct links to **Exchange** and **Swap**.
- **Portfolio (`/portfolio`)**: Real-time asset valuation computed from backend wallet balances (zero-balance clean empty states for new accounts).
- **Wallet (`/wallet`)**: Paper wallet management with Deposit, Withdraw, and Transaction History tabs.
- **Trading History (`/trading-history`)**: Filterable history across **Order History**, **Executed Trades**, and **Ledger / Transfers**.

### Authentication & Security
- **Email / Password (Argon2id)** with JWT access + refresh tokens.
- **Google OAuth 2.0** sign-in (`idToken` + authorization code flow).
- **TOTP Authenticator 2FA** (`otplib` with `window: 2` clock-skew tolerance and input sanitization).
- **Passkeys / WebAuthn** & **Mail OTP** (live Gmail SMTP or local dev preview mode).
- **Double-Entry Financial Ledger**: Immutable `ledger_transactions` and `ledger_entries` with fixed-point decimal arithmetic (`@visionx/shared`).
- **RBAC Admin Console (`apps/admin`)**: Role-gated operations dashboard for monitoring, reconciliation, and sandbox liquidity controls.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend (`apps/web`, `apps/admin`)** | React, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, Lightweight Charts, Socket.IO Client, Lucide React |
| **Backend (`apps/api`)** | Node.js, NestJS, TypeScript, REST API, Socket.IO WebSocket Gateway, Prisma ORM, Zod validation, Swagger/OpenAPI |
| **Shared (`packages/shared`)** | Shared TypeScript enums, Zod schemas, DTOs, fixed-point decimal arithmetic utilities |
| **Database** | PostgreSQL (embedded PGlite dev runner included via `npm run dev:db`) |
| **Testing** | Vitest (`@visionx/shared` & `@visionx/api`) |

---

## Project Structure

```text
Blockchain-Exchanger/
├── apps/
│   ├── api/                 # NestJS REST API, WebSocket gateway, matching engine, Prisma schema
│   │   ├── prisma/          # PostgreSQL schema & seed scripts
│   │   └── src/modules/     # auth, orders, matching-engine, ledger, wallets, market-data, risk, fees, exchanger, admin, health
│   ├── web/                 # Customer Exchange Web App (Midnight Slate theme)
│   │   └── src/
│   │       ├── components/  # AppLayout, CandlestickChart, OrderBookPanel, DualBuySellPanel, ExchangeConfirmModal
│   │       └── pages/       # HomePage, ExchangePage, SpotTerminalPage, ExchangerPage, MarketsPage, PortfolioPage, WalletPage, TradingHistoryPage, SecurityKycPage
│   └── admin/               # Role-gated Admin Operations Console
├── packages/
│   └── shared/              # Shared enums, Zod contracts, decimal math helpers
├── scripts/
│   └── dev-pg.mjs           # Embedded PostgreSQL dev database runner (PGlite)
├── .env.example             # Root environment variable template
├── .gitignore               # Excludes .env, node_modules, dist, .data, logs
└── package.json             # npm workspaces root scripts
```

---

## Environment Configuration

Never commit real `.env` files. Copy `.env.example` to `apps/api/.env` (and configure frontend variables as needed):

```env
# Database & Cache
DATABASE_URL=postgresql://exchanger:replace_with_strong_password@127.0.0.1:5432/exchanger?schema=public
REDIS_URL=redis://127.0.0.1:6379

# JWT Signing Secrets (min 32 chars)
JWT_ACCESS_SECRET=replace_with_long_random_access_secret
JWT_REFRESH_SECRET=replace_with_long_random_refresh_secret

# Google OAuth 2.0 (Optional)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://127.0.0.1:4000/api/v1/auth/google/callback

# Gmail SMTP for Mail OTP (Optional — uses 16-letter Google App Password)
GMAIL_USER=
GMAIL_APP_PASSWORD=

# Runtime
NODE_ENV=development
API_HOST=127.0.0.1
API_PORT=4000
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5174
```

---

## Getting Started (Windows PowerShell)

### Prerequisites
- **Node.js** `>= 20.18.0`
- **npm** `>= 10.0.0`

### 1. Install Dependencies
```powershell
npm install
npm run build --workspace=@visionx/shared
```

### 2. Start Embedded PostgreSQL Database
Open Terminal 1:
```powershell
npm run dev:db
```

### 3. Generate Prisma Client & Start API Server
Open Terminal 2:
```powershell
npm run prisma:generate
npm run dev:api
```
- API Base URL: `http://127.0.0.1:4000/api/v1`
- Swagger Docs: `http://127.0.0.1:4000/api/docs`

### 4. Start Customer Web App
Open Terminal 3:
```powershell
npm run dev:web
```
- Web App: `http://localhost:5173`
- Exchange Module: `http://localhost:5173/exchange/BTC-USDT`
- Trading History: `http://localhost:5173/trading-history`

### 5. (Optional) Start Admin Ops Console
```powershell
npm run dev:admin
```
- Admin Console: `http://127.0.0.1:5174`

---

## Key API Endpoints

| Domain | Endpoints |
| --- | --- |
| **Auth** | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `GET /api/v1/auth/google/config`, `POST /api/v1/auth/google`, `POST /api/v1/auth/mail-otp/request`, `POST /api/v1/auth/mail-otp/verify` |
| **Markets** | `GET /api/v1/markets/pairs`, `GET /api/v1/markets/tickers`, `GET /api/v1/markets/candles` |
| **Orders** | `POST /api/v1/orders`, `GET /api/v1/orders`, `DELETE /api/v1/orders/:id`, `DELETE /api/v1/orders`, `GET /api/v1/orders/book/:base/:quote`, `GET /api/v1/orders/trades/:base/:quote`, `GET /api/v1/orders/my-trades`, `POST /api/v1/orders/convert` |
| **Wallets & Ledger** | `GET /api/v1/wallets`, `GET /api/v1/wallets/ledger` |
| **Health** | `GET /api/v1/health` |

---

## Scripts & Verification

```powershell
# Typecheck all workspaces
npm run typecheck

# Run unit tests
npm run test --workspace=@visionx/shared
npm run test --workspace=@visionx/api

# Build all workspaces for production
npm run build
```

---

## Security Notes
- Passwords hashed with **Argon2id**.
- Balances can **never** be mutated directly from the frontend; every balance change goes through atomic Prisma transactions and balanced double-entry ledger postings.
- `idempotencyKey` prevents duplicate order submission and double reservation.
- Never commit `.env`, API keys, Google OAuth secrets, or `.data/` database files.
- Before any real-money deployment, complete independent security audits, legal/regulatory compliance review (e.g., FIU-IND, PMLA, KYC/AML), and infrastructure hardening.

---

## Deploying Frontend & Backend

### 1. Frontend (GitHub Pages — Automated)
- Workflow: `.github/workflows/deploy-pages.yml`
- Live URL: `https://agzdeepak11.github.io/Blockchain-Exchanger/`

### 2. Backend API + PostgreSQL (`apps/api` via Render Blueprint)
> GitHub Pages hosts static frontend files only and cannot run a persistent Node.js server or PostgreSQL database. Use the included [render.yaml](render.yaml) + [apps/api/Dockerfile](apps/api/Dockerfile) to deploy the backend directly from this GitHub repository.

1. Open [Render Blueprints](https://dashboard.render.com/blueprints) and connect **`AGZDeepak11/Blockchain-Exchanger`**.
2. Render automatically provisions **`exchanger-api`** (NestJS Docker container) and **`exchanger-db`** (managed PostgreSQL), pushes the Prisma schema on boot, and checks `/api/v1/health`.
3. In Render → `exchanger-api` → **Environment**, add your private secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` — never commit them to GitHub).
4. Once deployed (e.g. `https://exchanger-api.onrender.com`), open your GitHub repo **Settings → Secrets and variables → Actions → Variables** and add:
   - `VITE_API_BASE_URL` = `https://exchanger-api.onrender.com/api/v1`
   - `VITE_WS_URL` = `https://exchanger-api.onrender.com`
5. Re-run **Deploy Web to GitHub Pages** in the **Actions** tab. Full login, Gmail OTP, orders, wallets, and trading history will now run live on GitHub Pages!

### 3. Docker (Self-Hosted)
```powershell
docker build -f apps/api/Dockerfile -t exchanger-api .
docker run -p 4000:4000 --env-file apps/api/.env exchanger-api
```

---

## Repository
- **GitHub**: [https://github.com/AGZDeepak11/Blockchain-Exchanger](https://github.com/AGZDeepak11/Blockchain-Exchanger)
