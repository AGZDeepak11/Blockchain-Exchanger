import mongoose from 'mongoose';
import { fromDecimal128 } from '../utils/decimal.js';

const transactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    asset: {
      type: String,
      required: true,
      uppercase: true,
      index: true,
    },
    transactionType: {
      type: String,
      enum: [
        'DEMO_GRANT',
        'LIQUIDITY_ALLOCATION',
        'SIMULATED_DEPOSIT',
        'SIMULATED_WITHDRAWAL',
        'ORDER_LOCK',
        'ORDER_UNLOCK',
        'TRADE_BUY',
        'TRADE_SELL',
        'TRADE_FEE',
      ],
      required: true,
      index: true,
    },
    amount: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    balanceAfterAvailable: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    balanceAfterLocked: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    referenceId: {
      type: String,
      default: null,
      index: true,
    },
    description: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['COMPLETED', 'PENDING', 'FAILED'],
      default: 'COMPLETED',
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.amount = fromDecimal128(ret.amount);
        ret.balanceAfterAvailable = fromDecimal128(ret.balanceAfterAvailable);
        ret.balanceAfterLocked = fromDecimal128(ret.balanceAfterLocked);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

transactionSchema.index({ userId: 1, timestamp: -1 });

export const Transaction = mongoose.model('Transaction', transactionSchema);
