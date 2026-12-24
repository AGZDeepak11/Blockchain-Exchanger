import { describe, expect, it } from 'vitest';
import {
  calculateLiquidationPrice,
  calculateMarginRatio,
  calculateRoePercent,
  calculateUnrealizedPnl,
  previewMarginOrder,
  shouldTriggerExit,
} from './margin-engine';

describe('margin-engine', () => {
  it('computes isolated LONG and SHORT liquidation prices accurately', () => {
    const longLiq = calculateLiquidationPrice('LONG', 100000, 10, 1000, 0.1, 'ISOLATED');
    expect(longLiq).toBeCloseTo(90500, 1);

    const shortLiq = calculateLiquidationPrice('SHORT', 100000, 10, 1000, 0.1, 'ISOLATED');
    expect(shortLiq).toBeCloseTo(109500, 1);
  });

  it('computes unrealized PnL, ROE%, and margin ratio', () => {
    const pnl = calculateUnrealizedPnl('LONG', 50000, 52500, 0.2);
    expect(pnl).toBeCloseTo(500, 2);
    expect(calculateRoePercent(pnl, 1000)).toBeCloseTo(50, 2);
    expect(calculateMarginRatio(1000, pnl, 52500, 0.2)).toBeCloseTo((52500 * 0.2 * 0.005) / 1500 * 100, 2);
  });

  it('rejects orders when available balance is zero or insufficient', () => {
    const preview = previewMarginOrder({
      side: 'LONG',
      mode: 'ISOLATED',
      orderType: 'MARKET',
      leverage: 5,
      collateralInput: 100,
      price: 100000,
      availableBalance: 0,
    });
    expect(preview.valid).toBe(false);
    expect(preview.error).toContain('Insufficient margin balance');
  });

  it('approves valid orders and charges exact taker fee', () => {
    const preview = previewMarginOrder({
      side: 'LONG',
      mode: 'ISOLATED',
      orderType: 'MARKET',
      leverage: 10,
      collateralInput: 1000,
      price: 100000,
      availableBalance: 5000,
    });
    expect(preview.valid).toBe(true);
    expect(preview.notional).toBe(10000);
    expect(preview.estimatedFee).toBeCloseTo(5, 4);
    expect(preview.totalRequired).toBeCloseTo(1005, 4);
  });

  it('detects liquidation, take-profit, and stop-loss triggers', () => {
    const pos = {
      id: 'p1',
      symbol: 'BTC/USDT',
      side: 'LONG' as const,
      mode: 'ISOLATED' as const,
      leverage: 10,
      quantity: 0.1,
      entryPrice: 100000,
      collateral: 1000,
      openFee: 5,
      takeProfit: 108000,
      stopLoss: 96000,
      openedAt: new Date().toISOString(),
    };
    expect(shouldTriggerExit(pos, 108500, 1000)).toBe('TAKE_PROFIT');
    expect(shouldTriggerExit(pos, 95500, 1000)).toBe('STOP_LOSS');
    expect(shouldTriggerExit(pos, 90000, 1000)).toBe('LIQUIDATED');
    expect(shouldTriggerExit(pos, 102000, 1000)).toBeNull();
  });
});
