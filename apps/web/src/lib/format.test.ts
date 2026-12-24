import { describe, expect, it } from 'vitest';
import { formatAssetAmount, formatEnumLabel, formatUsd } from './format';

describe('format helpers', () => {
  it('formats USD with thousands commas and correct negative sign placement', () => {
    expect(formatUsd(47575.16)).toBe('$47,575.16');
    expect(formatUsd(-43.02)).toBe('-$43.02');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(null)).toBe('—');
  });

  it('formats asset balances cleanly by asset class', () => {
    expect(formatAssetAmount('14072.4270069', 'USDT')).toBe('14,072.43');
    expect(formatAssetAmount('0.25000000', 'BTC')).toBe('0.25');
    expect(formatAssetAmount('0', 'ETH')).toBe('0');
  });

  it('humanizes backend enum labels', () => {
    expect(formatEnumLabel('PARTIALLY_FILLED')).toBe('Partially Filled');
    expect(formatEnumLabel('TRADE_SETTLEMENT')).toBe('Trade Settlement');
    expect(formatEnumLabel('MAKER')).toBe('Maker');
  });
});
