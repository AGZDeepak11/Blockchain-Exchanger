import { describe, expect, it } from 'vitest';
import { addDec, cmpDec, divDec, mulDec, quantizeDown, subDec } from './decimal.js';

describe('Financial Decimal Arithmetic', () => {
  it('avoids JavaScript floating-point precision drift', () => {
    expect(addDec('0.1', '0.2')).toBe('0.3');
    expect(subDec('1.00000000', '0.99999999')).toBe('0.00000001');
    expect(mulDec('0.0015', '65432.12')).toBe('98.14818');
  });

  it('quantizes values down to exchange stepSize/tickSize', () => {
    expect(quantizeDown('1.234567', '0.001')).toBe('1.234');
    expect(quantizeDown('65432.199', '0.01')).toBe('65432.19');
  });

  it('rejects division by zero', () => {
    expect(() => divDec('10', '0')).toThrow('Division by zero');
  });

  it('compares exact decimal strings accurately', () => {
    expect(cmpDec('100.000000000000000001', '100')).toBe(1);
    expect(cmpDec('100.00', '100')).toBe(0);
  });
});
