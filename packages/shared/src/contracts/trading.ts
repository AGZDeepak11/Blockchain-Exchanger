import { z } from 'zod';
import {
  MarketDataSource,
  MarketProviderId,
  OrderSide,
  OrderStatus,
  OrderType,
  TimeInForce,
} from '../enums.js';

export interface AssetDto {
  id: string;
  symbol: string;
  name: string;
  assetType: string;
  decimals: number;
  isActive: boolean;
  depositEnabled: boolean;
  withdrawalEnabled: boolean;
  minSimulatedDeposit: string;
  minSimulatedWithdraw: string;
}

export interface TradingPairDto {
  id: string;
  symbol: string;
  baseSymbol: string;
  quoteSymbol: string;
  status: string;
  basePrecision: number;
  quotePrecision: number;
  tickSize: string;
  stepSize: string;
  minOrderQty: string;
  maxOrderQty: string;
  minNotional: string;
  makerFeeRate: string;
  takerFeeRate: string;
  isWatchlisted?: boolean;
}

export interface MarketTickerDto {
  symbol: string;
  source: MarketDataSource;
  sourceLabel: string;
  provider?: MarketProviderId;
  isSynthetic?: boolean;
  lastPrice: string;
  openPrice24h: string;
  high24h: string;
  low24h: string;
  priceChange24h: string;
  priceChangePercent24h: string;
  volume24h: string;
  quoteVolume24h: string;
  bestBid: string | null;
  bestAsk: string | null;
  internalLastPrice: string | null;
  isStale: boolean;
  updatedAt: string;
}

export interface CandleDto {
  time: number; // Unix seconds for TradingView Lightweight Charts
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleSeriesDto {
  symbol: string;
  interval: string;
  source: MarketDataSource;
  sourceLabel: string;
  provider?: MarketProviderId;
  isSynthetic?: boolean;
  candles: CandleDto[];
}

export interface OrderBookLevelDto {
  price: string;
  quantity: string;
  total: string;
  orderCount: number;
}

export interface OrderBookSnapshotDto {
  symbol: string;
  source: MarketDataSource;
  sourceLabel?: string;
  liquidityProvider?: MarketProviderId | 'USER_ONLY';
  isFallbackLiquidity?: boolean;
  sequence: number;
  bids: OrderBookLevelDto[];
  asks: OrderBookLevelDto[];
  spread: string | null;
  updatedAt: string;
}

export interface AdminMarketFeedPairDto {
  symbol: string;
  source: MarketDataSource;
  provider: MarketProviderId;
  sourceLabel: string;
  lastPrice: string;
  priceChangePercent24h: string;
  bestBid: string | null;
  bestAsk: string | null;
  spread: string | null;
  internalLastPrice: string | null;
  isStale: boolean;
  updatedAt: string;
}

export interface AdminMarketTelemetryDto {
  activeProvider: MarketProviderId | 'MIXED';
  fallbackActive: boolean;
  pairs: AdminMarketFeedPairDto[];
  updatedAt: string;
}

export const ReferenceSyncSchema = z.object({
  symbol: z.string().min(3).max(32),
  provider: z.enum([
    'BINANCE_VISION',
    'BINANCE_PUBLIC',
    'COINBASE',
    'KRAKEN',
    'OKX',
    'BYBIT',
  ]),
  lastPrice: z.number().positive(),
  openPrice24h: z.number().positive().optional(),
  high24h: z.number().positive().optional(),
  low24h: z.number().positive().optional(),
  volume24h: z.number().nonnegative().optional(),
  quoteVolume24h: z.number().nonnegative().optional(),
});

export type ReferenceSyncInput = z.infer<typeof ReferenceSyncSchema>;

export interface PublicTradeDto {
  id: string;
  symbol: string;
  price: string;
  quantity: string;
  quoteAmount: string;
  takerSide: OrderSide;
  isSimulated: boolean;
  executedAt: string;
}

export const CreateOrderSchema = z
  .object({
    symbol: z.string().min(3).max(32),
    side: z.nativeEnum(OrderSide),
    type: z.nativeEnum(OrderType),
    timeInForce: z.nativeEnum(TimeInForce).default(TimeInForce.GTC),
    price: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'Invalid decimal price')
      .optional(),
    stopPrice: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'Invalid decimal stop price')
      .optional(),
    quantity: z.string().regex(/^\d+(\.\d+)?$/, 'Invalid decimal quantity'),
    clientOrderId: z.string().max(64).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === OrderType.LIMIT && !val.price) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Limit orders require a price',
        path: ['price'],
      });
    }
    if (val.type === OrderType.STOP_LIMIT) {
      if (!val.stopPrice) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Stop-limit orders require a stop price',
          path: ['stopPrice'],
        });
      }
      if (!val.price) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Stop-limit orders require a limit price',
          path: ['price'],
        });
      }
    }
  });

export type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

export interface OrderDto {
  id: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  timeInForce: TimeInForce;
  status: OrderStatus;
  price: string | null;
  stopPrice: string | null;
  triggeredAt: string | null;
  quantity: string;
  filledQuantity: string;
  remainingQuantity: string;
  reservedQuoteAmount: string;
  rejectReason: string | null;
  placedAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface UserTradeDto {
  id: string;
  symbol: string;
  role: 'MAKER' | 'TAKER';
  side: OrderSide;
  price: string;
  quantity: string;
  quoteAmount: string;
  feeAmount: string;
  isSimulated: boolean;
  executedAt: string;
}
