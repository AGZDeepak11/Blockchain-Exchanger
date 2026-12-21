import mongoose from 'mongoose';

const assetSchema = new mongoose.Schema(
  {
    symbol: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 16,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    decimalPrecision: {
      type: Number,
      required: true,
      min: 0,
      max: 18,
      default: 8,
    },
    enabledStatus: {
      type: Boolean,
      default: true,
      index: true,
    },
    isQuoteAsset: {
      type: Boolean,
      default: false,
    },
    minOrderQty: {
      type: String,
      default: '0.0001',
    },
    tickSize: {
      type: String,
      default: '0.01',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

export const Asset = mongoose.model('Asset', assetSchema);
