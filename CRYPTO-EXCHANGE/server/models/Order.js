import mongoose from 'mongoose';
import { fromDecimal128 } from '../utils/decimal.js';

const orderSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tradingPair: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    baseAsset: {
      type: String,
      required: true,
      uppercase: true,
    },
    quoteAsset: {
      type: String,
      required: true,
      uppercase: true,
    },
    orderType: {
      type: String,
      enum: ['MARKET', 'LIMIT'],
      required: true,
    },
    side: {
      type: String,
      enum: ['BUY', 'SELL'],
      required: true,
    },
    quantity: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    limitPrice: {
      type: mongoose.Schema.Types.Decimal128,
      default: null,
    },
    filledQuantity: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    remainingQuantity: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    reservedQuoteAmount: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    averageExecutionPrice: {
      type: mongoose.Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    totalFeePaid: {
      type: mongoose.Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    status: {
      type: String,
      enum: ['OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED'],
      default: 'OPEN',
      index: true,
    },
    rejectionReason: {
      type: String,
      default: null,
    },
    isInternalLiquidity: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.quantity = fromDecimal128(ret.quantity);
        ret.limitPrice = ret.limitPrice ? fromDecimal128(ret.limitPrice) : null;
        ret.filledQuantity = fromDecimal128(ret.filledQuantity);
        ret.remainingQuantity = fromDecimal128(ret.remainingQuantity);
        ret.reservedQuoteAmount = fromDecimal128(ret.reservedQuoteAmount);
        ret.averageExecutionPrice = fromDecimal128(ret.averageExecutionPrice);
        ret.totalFeePaid = fromDecimal128(ret.totalFeePaid);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

orderSchema.index({ tradingPair: 1, side: 1, status: 1, createdAt: 1 });
orderSchema.index({ userId: 1, createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
