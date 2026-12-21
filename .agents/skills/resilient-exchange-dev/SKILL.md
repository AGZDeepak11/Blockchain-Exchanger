---
name: resilient-exchange-dev
description: >-
  Run, verify, and maintain the VISIONX EXCHANGE local stack (embedded PostgreSQL,
  NestJS API, Customer Web, Admin Ops) and enforce multi-provider / synthetic market
  data and liquidity fallback invariants. Use when starting the exchange stack,
  debugging $0.00 tickers or empty order books, or verifying live end-to-end flows.
---

# Resilient Exchange Dev & Verification

## 1. Local Stack Startup (Windows)

1. Check whether ports `5432`, `4000`, `5173`, `5174` are already bound before starting servers; stop stale processes if upgrading backend/shared packages.
2. Start services in order outside the sandbox (`BypassSandbox: true`, `IsDaemon: true`):
   - `npm run dev:db` (wait until listening on `127.0.0.1:5432`)
   - If `.data/pgdata` is fresh or schema changed: `npm run prisma:push` and `npm run prisma:seed`
   - `npm run dev:api` (wait for `VISIONX EXCHANGE API listening on http://127.0.0.1:4000/api/v1`)
   - `npm run dev:web` (`http://127.0.0.1:5173`) and `npm run dev:admin` (`http://127.0.0.1:5174`)

## 2. Market Data & Liquidity Invariants

- Never leave tickers at `$0.00`, charts empty, or order books unquoted when external feeds (`Binance`, `Coinbase`, `Kraken`) are unreachable.
- Ensure `MarketDataService` falls back cleanly through `BINANCE_PUBLIC -> COINBASE -> KRAKEN -> SyntheticMarketEngine` and labels `source` / `provider` honestly (`EXTERNAL_REFERENCE` vs `SYNTHETIC`).
- Ensure `SandboxLiquidityService` quotes two-sided depth across all active pairs (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`) using live or synthetic reference prices.

## 3. Verification Checklist

1. Run static verification across all 4 workspaces: `npm run typecheck`, `npm run test`, `npm run build`.
2. Inspect `http://127.0.0.1:5173`, `http://127.0.0.1:5173/trade/BTC-USDT`, and `http://127.0.0.1:5174` via browser verification to confirm zero console errors, active `WS LIVE`, populated OHLCV/depth charts, two-sided order book quotes, and aligned frosted glass cards.
