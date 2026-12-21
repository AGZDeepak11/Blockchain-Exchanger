import mongoose from 'mongoose';
import { fromDecimal128 } from '../utils/decimal.js';

const tradeSchema = new mongoose.Schema(
  {
    buyerOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    sellerOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    buyerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tradingPair: {
      type: String,
      required: true,
      uppercase: true,
      index: true,
    },
    executionPrice: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    quantity: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    quoteTotal: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    fee: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    feeAsset: {
      type: String,
      default: 'USDT',
    },
    takerSide: {
      type: String,
      enum: ['BUY', 'SELL'],
      required: true,
    },
    executionTimestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.executionPrice = fromDecimal128(ret.executionPrice);
        ret.quantity = fromDecimal128(ret.quantity);
        ret.quoteTotal = fromDecimal128(ret.quoteTotal);
        ret.fee = fromDecimal128(ret.fee);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

tradeSchema.index({ tradingPair: 1, executionTimestamp: -1 });

export const Trade = mongoose.model('Trade', tradeSchema);
