# EXCHANGER — Feature Implementation Status

> **Product Notice**: Paper trading, testnet Web3 adapters, and read-only market integrations only. Real-money custody, live trading, withdrawals, borrowing, and leverage are disabled pending formal legal, security, and compliance approval.

| Module / Feature | Phase | Status | Frontend | Backend | Database | Integration | Tests | Known Limitations |
|---|---|---|---|---|---|---|---|---|
| Architecture Plan & ER Diagram | 0 | Tested | N/A | N/A | N/A | N/A | Reviewed | Awaiting incremental phase rollouts |
| Design System (`#080B0A` / `#00D68F`) | 1 | Tested | Complete | N/A | N/A | N/A | Passing | Dark emerald palette in `web` & `admin` |
| Navigation Shell (`TRADE` / `WEB3` / `ASSETS` / `ACCOUNT` / `ADMIN`) | 1 | Tested | Complete | N/A | N/A | N/A | Passing | `ADMIN` link gated to `ADMIN` / `SUPER_ADMIN` |
| Reusable UI Primitives (Skeleton, Empty, Error, Dialog) | 1 | Tested | Complete | N/A | N/A | N/A | Passing | Shared in `apps/web/src/components` |
| Auth (Argon2id, JWT, MFA, Passkeys, Mail OTP, RBAC) | 2 | Implemented | Existing | Existing | Prisma PG | Existing | Existing | Rotating refresh & `/api/v1` standardization in Phase 2 |
| Market Data & Charts (Binance/Bybit/CoinGecko + Indicators) | 3 | Implemented | Existing | Existing | Planned OHLCV | Existing | Existing | TimescaleDB / Redis persistent candles pending Phase 3 |
| Spot Matching Engine (`Market`, `Limit`) | 4 | Implemented | Existing | Existing | Prisma PG | Existing | Existing | `Stop-Limit` & idempotency expansion in Phase 4 |
| Financial Double-Entry Ledger & Portfolio | 5 | Implemented | Existing | Existing | Prisma PG | Existing | Existing | `BalanceReservation` & reconciliation jobs in Phase 5 |
| Non-Custodial Web3 Wallet (`viem`, `wagmi`, WalletConnect) | 6 | Not Started | Placeholder | Not Started | Planned | Not Started | Not Started | Testnet-first EVM, Solana & BTC adapters planned |
| DEX Aggregator (0x / 1inch / Uniswap) | 7 | Not Started | Placeholder | Not Started | Planned | Not Started | Not Started | Read/quote adapters planned for Phase 7 |
| Liquidity Pools Analytics | 8 | Not Started | Placeholder | Not Started | Planned | Not Started | Not Started | Pool TVL/volume/APR clearly marked when implemented |
| Simulated Margin & Risk Engine | 9 | Not Started | Placeholder | Not Started | Planned | Not Started | Not Started | Paper simulation only; no real leverage/borrowing |
| Admin Dashboard (`apps/admin`) | 10 | Implemented | Existing | Existing | Prisma PG | Existing | Existing | Extended KYC queue & reconciliation views in Phase 10 |
| Security Audit & Load Testing | 11 | Not Started | Not Started | Not Started | Not Started | Not Started | Not Started | Scheduled after Phase 10 |
| Docker Compose & Observability | 12 | Not Started | Not Started | Not Started | Not Started | Not Started | Not Started | OpenTelemetry / Prometheus / Grafana planned |
