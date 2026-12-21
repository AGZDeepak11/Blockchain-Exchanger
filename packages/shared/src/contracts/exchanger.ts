import { z } from 'zod';
import { OrderSide } from '../enums.js';

export const ConvertAssetsSchema = z
  .object({
    fromAsset: z.string().trim().min(2).max(16),
    toAsset: z.string().trim().min(2).max(16),
    amount: z.string().regex(/^\d+(\.\d+)?$/, 'Invalid decimal conversion amount'),
    minToAmount: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'Invalid minimum receive amount')
      .optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.fromAsset.toUpperCase() === val.toAsset.toUpperCase()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Source and target assets must be different',
        path: ['toAsset'],
      });
    }
  });

export type ConvertAssetsInput = z.infer<typeof ConvertAssetsSchema>;

export interface ConvertAssetLegDto {
  symbol: string;
  side: OrderSide;
  orderId: string;
  executedBaseQty: string;
  executedQuoteQty: string;
  avgPrice: string;
  feeAmount: string;
  feeAsset: string;
}

export interface ConversionReceiptDto {
  idempotencyKey: string;
  fromAsset: string;
  toAsset: string;
  fromAmountSpent: string;
  toAmountReceived: string;
  effectiveRate: string;
  inverseRate: string;
  routePath: string[];
  legs: ConvertAssetLegDto[];
  executedAt: string;
}

export type ExchangerChainFamily = 'Ethereum / L2' | 'Bitcoin' | 'Solana' | 'Multi-Chain';

export interface ExchangerNetworkDto {
  id: string;
  label: string;
  shortName: string;
  chainFamily: ExchangerChainFamily;
  confirmTime: string;
}

export interface ExchangerAssetDto {
  symbol: string;
  name: string;
  networks: ExchangerNetworkDto[];
}

export const ExchangerQuoteQuerySchema = z
  .object({
    fromAsset: z.string().trim().min(2).max(16),
    toAsset: z.string().trim().min(2).max(16),
    amount: z.string().regex(/^\d+(\.\d+)?$/, 'Invalid decimal conversion amount'),
    slippagePct: z.coerce.number().min(0.05).max(10).default(0.5),
  })
  .superRefine((val, ctx) => {
    if (val.fromAsset.toUpperCase() === val.toAsset.toUpperCase()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Source and target assets must be different',
        path: ['toAsset'],
      });
    }
  });

export type ExchangerQuoteQuery = z.infer<typeof ExchangerQuoteQuerySchema>;

export interface ExchangerQuoteDto {
  ok: boolean;
  error?: string;
  fromAsset: string;
  toAsset: string;
  fromAmount: number;
  estimatedReceive: number;
  minReceive: number;
  effectiveRate: number;
  inverseRate: number;
  routePath: string[];
  priceImpactPct: number;
  feeDisplay: string;
  isCrossPair: boolean;
}

export const ExecuteExchangeSchema = z
  .object({
    fromAsset: z.string().trim().min(2).max(16),
    toAsset: z.string().trim().min(2).max(16),
    amount: z.string().regex(/^\d+(\.\d+)?$/, 'Invalid decimal conversion amount'),
    minToAmount: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'Invalid minimum receive amount')
      .optional(),
    fromNetwork: z.string().trim().min(2).max(32).optional(),
    toNetwork: z.string().trim().min(2).max(32).optional(),
    slippagePct: z.number().min(0.05).max(10).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.fromAsset.toUpperCase() === val.toAsset.toUpperCase()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Source and target assets must be different',
        path: ['toAsset'],
      });
    }
  });

export type ExecuteExchangeInput = z.infer<typeof ExecuteExchangeSchema>;

export interface ExchangerHistoryItemDto {
  id: string;
  fromAsset: string;
  toAsset: string;
  fromAmountSpent: string;
  toAmountReceived: string;
  effectiveRate: string;
  routePath: string[];
  fromNetwork?: string | null;
  toNetwork?: string | null;
  executedAt: string;
}
