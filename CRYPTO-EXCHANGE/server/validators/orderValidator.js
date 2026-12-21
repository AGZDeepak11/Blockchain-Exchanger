import { body } from 'express-validator';
import { POSITIVE_DECIMAL_PATTERN } from '../utils/decimal.js';

export const createOrderValidator = [
  body('tradingPair')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Trading pair is required (e.g. BTC/USDT)'),
  body('orderType')
    .isIn(['MARKET', 'LIMIT'])
    .withMessage('orderType must be MARKET or LIMIT'),
  body('side')
    .isIn(['BUY', 'SELL'])
    .withMessage('side must be BUY or SELL'),
  body('quantity')
    .custom((val) => POSITIVE_DECIMAL_PATTERN.test(String(val || '').trim()))
    .withMessage('quantity must be a positive decimal number'),
  body('limitPrice')
    .if((_val, { req }) => req.body.orderType === 'LIMIT')
    .custom((val) => POSITIVE_DECIMAL_PATTERN.test(String(val || '').trim()))
    .withMessage('limitPrice must be a positive decimal number for LIMIT orders'),
];

export const simulateWalletTransferValidator = [
  body('assetSymbol')
    .isString()
    .trim()
    .isLength({ min: 2, max: 12 })
    .withMessage('Asset symbol is required'),
  body('amount')
    .custom((val) => POSITIVE_DECIMAL_PATTERN.test(String(val || '').trim()))
    .withMessage('Amount must be a positive decimal number'),
  body('note')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 140 })
    .withMessage('Note must be at most 140 characters'),
  body('destination')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 140 })
    .withMessage('Destination label must be at most 140 characters'),
];
