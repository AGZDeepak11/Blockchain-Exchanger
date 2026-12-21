import { OrderSide, OrderType, TimeInForce } from '@visionx/shared';

export interface MatchingOrderInput {
  orderId: string;
  userId: string;
  tradingPairId: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  timeInForce: TimeInForce;
  price: string | null;
  quantity: string;
  sequenceNumber: bigint;
  placedAt: Date;
}

export interface MatchFillInstruction {
  makerOrderId: string;
  takerOrderId: string;
  makerUserId: string;
  takerUserId: string;
  price: string;
  quantity: string;
  quoteAmount: string;
}

export interface MatchExecutionResult {
  takerOrderId: string;
  fills: MatchFillInstruction[];
  remainingQuantity: string;
  finalStatus: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'REJECTED';
}

/**
 * Isolated boundary for the VISIONX deterministic price-time matching engine.
 * Phase 3 implements the serialized per-pair order book behind this interface.
 */
export interface IMatchingEngine {
  submitOrder(order: MatchingOrderInput): Promise<MatchExecutionResult>;
  cancelOrder(tradingPairSymbol: string, orderId: string): Promise<boolean>;
}
