import Decimal from 'decimal.js';
import mongoose from 'mongoose';

Decimal.set({
  precision: 40,
  rounding: Decimal.ROUND_DOWN,
});

export const POSITIVE_DECIMAL_PATTERN = /^(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)$/;

export function normalizeTradingPair(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace('-', '/');
}

export function dec(value) {
  if (value instanceof mongoose.Types.Decimal128) {
    return new Decimal(value.toString());
  }
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  return new Decimal(value);
}

export function toDecimal128(value, decimals = 8, rounding = Decimal.ROUND_DOWN) {
  const fixed = dec(value).toDecimalPlaces(decimals, rounding).toString();
  return mongoose.Types.Decimal128.fromString(fixed);
}

export function toDecimal128Up(value, decimals = 8) {
  return toDecimal128(value, decimals, Decimal.ROUND_UP);
}

export function fromDecimal128(value) {
  if (value === null || value === undefined) return '0';
  if (typeof value === 'object' && typeof value.toString === 'function') {
    return value.toString();
  }
  return String(value);
}

export function addDec(a, b) {
  return dec(a).plus(dec(b));
}

export function subDec(a, b) {
  return dec(a).minus(dec(b));
}

export function mulDec(a, b) {
  return dec(a).times(dec(b));
}

export function divDec(a, b) {
  const divisor = dec(b);
  if (divisor.isZero()) {
    throw new Error('Division by zero in financial decimal arithmetic');
  }
  return dec(a).dividedBy(divisor);
}

export function cmpDec(a, b) {
  return dec(a).comparedTo(dec(b));
}

export function quantizeDown(value, stepSize) {
  const d = dec(value);
  const step = dec(stepSize);
  if (step.lte(0)) return d;
  return d.dividedToIntegerBy(step).times(step);
}
