export type MarginSide = 'LONG' | 'SHORT';
export type MarginMode = 'ISOLATED' | 'CROSS';
export type MarginOrderType = 'MARKET' | 'LIMIT';

export const MAINTENANCE_MARGIN_RATE = 0.005; // 0.5% MMR (standard tier 1 perp)
export const TAKER_FEE_RATE = 0.0005; // 0.05% (Binance/Bybit standard VIP0 taker)
export const MAKER_FEE_RATE = 0.0002; // 0.02% (Binance/Bybit standard VIP0 maker)
export const MAX_LEVERAGE = 25;

export interface MarginPosition {
  id: string;
  symbol: string;
  side: MarginSide;
  mode: MarginMode;
  leverage: number;
  quantity: number;
  entryPrice: number;
  collateral: number;
  openFee: number;
  takeProfit?: number;
  stopLoss?: number;
  openedAt: string;
}

export interface MarginPendingOrder {
  id: string;
  symbol: string;
  side: MarginSide;
  mode: MarginMode;
  leverage: number;
  quantity: number;
  limitPrice: number;
  collateral: number;
  takeProfit?: number;
  stopLoss?: number;
  createdAt: string;
}

export interface MarginClosedTrade {
  id: string;
  symbol: string;
  side: MarginSide;
  mode: MarginMode;
  leverage: number;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  fees: number;
  reason: 'MANUAL_CLOSE' | 'LIQUIDATED' | 'TAKE_PROFIT' | 'STOP_LOSS';
  closedAt: string;
}

export interface MarginOrderPreview {
  notional: number;
  quantity: number;
  initialMargin: number;
  maintenanceMargin: number;
  estimatedFee: number;
  totalRequired: number;
  liquidationPrice: number;
  valid: boolean;
  error?: string;
}

export function calculateLiquidationPrice(
  side: MarginSide,
  entryPrice: number,
  leverage: number,
  collateral: number,
  quantity: number,
  mode: MarginMode,
  walletBalance = collateral,
  mmr = MAINTENANCE_MARGIN_RATE,
): number {
  if (entryPrice <= 0 || quantity <= 0 || leverage < 1) return 0;
  const effectiveCollateral = mode === 'CROSS' ? Math.max(collateral, walletBalance) : collateral;
  const maint = entryPrice * quantity * mmr;
  const buffer = effectiveCollateral - maint;
  if (side === 'LONG') {
    const liq = entryPrice - buffer / quantity;
    return Math.max(0, liq);
  }
  const liq = entryPrice + buffer / quantity;
  return Math.max(0, liq);
}

export function calculateUnrealizedPnl(
  side: MarginSide,
  entryPrice: number,
  markPrice: number,
  quantity: number,
): number {
  if (entryPrice <= 0 || markPrice <= 0 || quantity <= 0) return 0;
  return side === 'LONG'
    ? (markPrice - entryPrice) * quantity
    : (entryPrice - markPrice) * quantity;
}

export function calculateRoePercent(unrealizedPnl: number, collateral: number): number {
  if (collateral <= 0) return 0;
  return (unrealizedPnl / collateral) * 100;
}

export function calculateMarginRatio(
  collateral: number,
  unrealizedPnl: number,
  markPrice: number,
  quantity: number,
  mmr = MAINTENANCE_MARGIN_RATE,
): number {
  const equity = collateral + unrealizedPnl;
  if (equity <= 0) return 100;
  const maintMargin = markPrice * quantity * mmr;
  return Math.min(100, (maintMargin / equity) * 100);
}

export function previewMarginOrder(params: {
  side: MarginSide;
  mode: MarginMode;
  orderType: MarginOrderType;
  leverage: number;
  collateralInput: number;
  price: number;
  availableBalance: number;
}): MarginOrderPreview {
  const { side, mode, orderType, leverage, collateralInput, price, availableBalance } = params;

  if (!Number.isFinite(price) || price <= 0) {
    return {
      notional: 0,
      quantity: 0,
      initialMargin: 0,
      maintenanceMargin: 0,
      estimatedFee: 0,
      totalRequired: 0,
      liquidationPrice: 0,
      valid: false,
      error: 'Live reference price unavailable.',
    };
  }

  if (!Number.isFinite(leverage) || leverage < 1 || leverage > MAX_LEVERAGE) {
    return {
      notional: 0,
      quantity: 0,
      initialMargin: 0,
      maintenanceMargin: 0,
      estimatedFee: 0,
      totalRequired: 0,
      liquidationPrice: 0,
      valid: false,
      error: `Leverage must be between 1x and ${MAX_LEVERAGE}x.`,
    };
  }

  if (!Number.isFinite(collateralInput) || collateralInput <= 0) {
    return {
      notional: 0,
      quantity: 0,
      initialMargin: 0,
      maintenanceMargin: 0,
      estimatedFee: 0,
      totalRequired: 0,
      liquidationPrice: 0,
      valid: false,
      error: 'Enter collateral amount in USDT.',
    };
  }

  const notional = collateralInput * leverage;
  const quantity = notional / price;
  const feeRate = orderType === 'MARKET' ? TAKER_FEE_RATE : MAKER_FEE_RATE;
  const estimatedFee = notional * feeRate;
  const totalRequired = collateralInput + estimatedFee;
  const maintenanceMargin = notional * MAINTENANCE_MARGIN_RATE;
  const liquidationPrice = calculateLiquidationPrice(
    side,
    price,
    leverage,
    collateralInput,
    quantity,
    mode,
    availableBalance,
  );

  if (totalRequired > availableBalance + 1e-9) {
    return {
      notional,
      quantity,
      initialMargin: collateralInput,
      maintenanceMargin,
      estimatedFee,
      totalRequired,
      liquidationPrice,
      valid: false,
      error: `Insufficient margin balance. Need ${totalRequired.toFixed(2)} USDT.`,
    };
  }

  return {
    notional,
    quantity,
    initialMargin: collateralInput,
    maintenanceMargin,
    estimatedFee,
    totalRequired,
    liquidationPrice,
    valid: true,
  };
}

export function shouldTriggerExit(
  pos: MarginPosition,
  markPrice: number,
  walletBalance: number,
): 'LIQUIDATED' | 'TAKE_PROFIT' | 'STOP_LOSS' | null {
  if (markPrice <= 0) return null;
  const liq = calculateLiquidationPrice(
    pos.side,
    pos.entryPrice,
    pos.leverage,
    pos.collateral,
    pos.quantity,
    pos.mode,
    walletBalance,
  );

  if (pos.side === 'LONG') {
    if (markPrice <= liq) return 'LIQUIDATED';
    if (pos.takeProfit && markPrice >= pos.takeProfit) return 'TAKE_PROFIT';
    if (pos.stopLoss && markPrice <= pos.stopLoss) return 'STOP_LOSS';
  } else {
    if (markPrice >= liq) return 'LIQUIDATED';
    if (pos.takeProfit && markPrice <= pos.takeProfit) return 'TAKE_PROFIT';
    if (pos.stopLoss && markPrice >= pos.stopLoss) return 'STOP_LOSS';
  }
  return null;
}

export async function fetchPublicFundingRate(
  symbol: string,
): Promise<{ rate: number; nextFundingTime: number } | null> {
  const pair = symbol.replace('/', '').toUpperCase();
  try {
    const res = await fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${pair}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { lastFundingRate?: string; nextFundingTime?: number };
    const rate = Number(data.lastFundingRate);
    if (!Number.isFinite(rate)) return null;
    return {
      rate,
      nextFundingTime: Number(data.nextFundingTime ?? 0),
    };
  } catch {
    return null;
  }
}
