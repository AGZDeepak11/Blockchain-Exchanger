import { body } from 'express-validator';
import { POSITIVE_DECIMAL_PATTERN } from '../utils/decimal.js';

export const tradeExecutionValidator = [
  body('tradingPair')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Trading pair is required (e.g. BTC/USDT)'),
  body('orderType')
    .optional()
    .isIn(['MARKET', 'LIMIT'])
    .withMessage('Order type must be MARKET or LIMIT'),
  body('quantity')
    .custom((val) => POSITIVE_DECIMAL_PATTERN.test(String(val || '').trim()))
    .withMessage('Quantity must be a positive decimal number'),
  body('limitPrice')
    .optional({ values: 'falsy' })
    .custom((val) => POSITIVE_DECIMAL_PATTERN.test(String(val || '').trim()))
    .withMessage('Limit price must be a positive decimal number'),
];
