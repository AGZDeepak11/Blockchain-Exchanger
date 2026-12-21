import mongoose from 'mongoose';
import { fromDecimal128 } from '../utils/decimal.js';

const walletSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    assetSymbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 16,
    },
    availableBalance: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    lockedBalance: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    isSimulated: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        ret.availableBalance = fromDecimal128(ret.availableBalance);
        ret.lockedBalance = fromDecimal128(ret.lockedBalance);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

walletSchema.index({ userId: 1, assetSymbol: 1 }, { unique: true });

export const Wallet = mongoose.model('Wallet', walletSchema);
