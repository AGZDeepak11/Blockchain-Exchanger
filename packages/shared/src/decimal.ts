import Decimal from 'decimal.js';

// Configure high-precision decimal arithmetic matching PostgreSQL NUMERIC(36, 18)
Decimal.set({
  precision: 36,
  rounding: Decimal.ROUND_DOWN,
  toExpNeg: -18,
  toExpPos: 36,
});

export type DecimalInput = string | number | Decimal;

export function dec(value: DecimalInput): Decimal {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error('Financial value must be finite');
  }
  return new Decimal(value);
}

export function addDec(a: DecimalInput, b: DecimalInput): string {
  return dec(a).plus(dec(b)).toFixed();
}

export function subDec(a: DecimalInput, b: DecimalInput): string {
  return dec(a).minus(dec(b)).toFixed();
}

export function mulDec(a: DecimalInput, b: DecimalInput): string {
  return dec(a).times(dec(b)).toFixed();
}

export function divDec(a: DecimalInput, b: DecimalInput, scale = 18): string {
  const divisor = dec(b);
  if (divisor.isZero()) {
    throw new Error('Division by zero in financial calculation');
  }
  return dec(a).dividedBy(divisor).toDecimalPlaces(scale, Decimal.ROUND_DOWN).toFixed();
}

export function cmpDec(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
  return dec(a).comparedTo(dec(b)) as -1 | 0 | 1;
}

export function isPositiveDec(a: DecimalInput): boolean {
  return dec(a).greaterThan(0);
}

export function isNonNegativeDec(a: DecimalInput): boolean {
  return dec(a).greaterThanOrEqualTo(0);
}

export function quantizeDown(value: DecimalInput, step: DecimalInput): string {
  const stepDec = dec(step);
  if (stepDec.lessThanOrEqualTo(0)) {
    throw new Error('Step size must be positive');
  }
  return dec(value).dividedToIntegerBy(stepDec).times(stepDec).toFixed();
}
