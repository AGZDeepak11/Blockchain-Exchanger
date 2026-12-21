# CRYPTO EXCHANGE — MongoDB Database Schema

All numeric balances, prices, quantities, and fees are persisted using MongoDB `Decimal128` (`mongoose.Schema.Types.Decimal128`) and calculated via `decimal.js`.

## Collections

### 1. `users` (`User.js`)
- `name` (String, required)
- `email` (String, unique lowercase, indexed)
- `passwordHash` (String, bcrypt hash, excluded from default projections)
- `role` (`USER` | `ADMIN` | `LIQUIDITY_BOT`)
- `accountStatus` (`ACTIVE` | `SUSPENDED` | `LOCKED`)
- `tradeConfirmationsEnabled` (Boolean)
- `createdAt`, `updatedAt`

### 2. `wallets` (`Wallet.js`)
- `userId` (ObjectId ref `User`, indexed)
- `assetSymbol` (String, uppercase)
- `availableBalance` (`Decimal128`)
- `lockedBalance` (`Decimal128`)
- `isSimulated` (Boolean, `true`)
- Unique compound index: `{ userId: 1, assetSymbol: 1 }`

### 3. `assets` (`Asset.js`)
- `symbol` (String, unique)
- `name` (String)
- `decimalPrecision` (Number)
- `enabledStatus` (Boolean)
- `isQuoteAsset` (Boolean)

### 4. `orders` (`Order.js`)
- `userId` (ObjectId ref `User`)
- `tradingPair`, `baseAsset`, `quoteAsset`
- `orderType` (`MARKET` | `LIMIT`), `side` (`BUY` | `SELL`)
- `quantity`, `limitPrice`, `filledQuantity`, `remainingQuantity`, `reservedQuoteAmount`, `averageExecutionPrice`, `totalFeePaid` (`Decimal128`)
- `status` (`OPEN` | `PARTIALLY_FILLED` | `FILLED` | `CANCELLED` | `REJECTED`)
- Compound matching index: `{ tradingPair: 1, side: 1, status: 1, createdAt: 1 }`

### 5. `trades` (`Trade.js`)
- `buyerOrder`, `sellerOrder` (ObjectId ref `Order`)
- `buyerUserId`, `sellerUserId` (ObjectId ref `User`)
- `tradingPair` (String)
- `executionPrice`, `quantity`, `quoteTotal`, `fee` (`Decimal128`)
- `takerSide` (`BUY` | `SELL`)
- `executionTimestamp` (Date, indexed)

### 6. `transactions` (`Transaction.js`)
- `userId` (ObjectId ref `User`)
- `asset`, `transactionType` (`DEMO_GRANT`, `SIMULATED_DEPOSIT`, `SIMULATED_WITHDRAWAL`, `ORDER_LOCK`, `ORDER_UNLOCK`, `TRADE_BUY`, `TRADE_SELL`, `TRADE_FEE`)
- `amount`, `balanceAfterAvailable`, `balanceAfterLocked` (`Decimal128`)
- `referenceId`, `description`, `status`, `timestamp`

### 7. `sessions` & `automationrules`
- `sessions`: JWT `tokenId` (`jti`), `userId`, `ipAddress`, `userAgent`, `revokedAt`, `expiresAt`.
- `automationrules`: `userId`, `tradingPair`, `ruleType`, `condition`, `triggerPrice`, `quantity`, `status`, `executionLogs[]`.
