export enum ExchangeEnvironment {
  SIMULATION = 'SIMULATION',
}

export enum MarketDataSource {
  EXTERNAL_REFERENCE = 'EXTERNAL_REFERENCE',
  VISIONX_INTERNAL = 'VISIONX_INTERNAL',
  SYNTHETIC = 'SYNTHETIC',
}

export type MarketProviderId =
  | 'BINANCE_VISION'
  | 'BINANCE_PUBLIC'
  | 'COINBASE'
  | 'KRAKEN'
  | 'OKX'
  | 'BYBIT'
  | 'SYNTHETIC';

export enum RoleType {
  TRADER = 'TRADER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
  RISK_OFFICER = 'RISK_OFFICER',
  COMPLIANCE_OFFICER = 'COMPLIANCE_OFFICER',
  SUPPORT = 'SUPPORT',
  LIQUIDITY_BOT = 'LIQUIDITY_BOT',
}

export enum OrderSide {
  BUY = 'BUY',
  SELL = 'SELL',
}

export enum OrderType {
  MARKET = 'MARKET',
  LIMIT = 'LIMIT',
  STOP_LIMIT = 'STOP_LIMIT',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  OPEN = 'OPEN',
  PARTIALLY_FILLED = 'PARTIALLY_FILLED',
  FILLED = 'FILLED',
  CANCELLED = 'CANCELLED',
  REJECTED = 'REJECTED',
}

export enum TimeInForce {
  GTC = 'GTC',
  IOC = 'IOC',
  FOK = 'FOK',
}

export enum ServiceHealthState {
  UP = 'UP',
  DEGRADED = 'DEGRADED',
  DOWN = 'DOWN',
}
