import { z } from 'zod';

export const SimulatedDepositSchema = z.object({
  assetSymbol: z.string().min(2).max(16),
  amount: z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a positive decimal'),
  referenceNote: z.string().max(200).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export const SimulatedWithdrawalSchema = z.object({
  assetSymbol: z.string().min(2).max(16),
  amount: z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a positive decimal'),
  destinationLabel: z.string().min(3).max(200),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export interface WalletBalanceDto {
  assetId: string;
  assetSymbol: string;
  assetName: string;
  decimals: number;
  availableBalance: string;
  lockedBalance: string;
  totalBalance: string;
  estimatedUsdtValue: string;
  isSimulated: boolean;
  updatedAt: string;
}

export interface DepositDto {
  id: string;
  assetSymbol: string;
  amount: string;
  status: string;
  isSimulated: boolean;
  referenceNote: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface WithdrawalDto {
  id: string;
  assetSymbol: string;
  amount: string;
  destinationLabel: string;
  status: string;
  isSimulated: boolean;
  rejectionReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface LedgerEntryDto {
  id: string;
  transactionId: string;
  txType: string;
  referenceType: string;
  referenceId: string;
  assetSymbol: string;
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: string;
  balanceAfter: string;
  description: string | null;
  createdAt: string;
}

export interface PortfolioAllocationDto {
  assetSymbol: string;
  assetName: string;
  totalBalance: string;
  availableBalance: string;
  lockedBalance: string;
  referencePriceUsdt: string;
  usdtValue: string;
  allocationPercent: string;
  costBasisUsdt: string;
  unrealizedPnlUsdt: string;
}

export interface PortfolioSummaryDto {
  isSimulated: boolean;
  valuationSource: string;
  valuationTimestamp: string;
  totalValueUsdt: string;
  availableValueUsdt: string;
  lockedValueUsdt: string;
  realizedPnlUsdt: string;
  unrealizedPnlUsdt: string;
  tradingVolume30dUsdt: string;
  tradeCount: number;
  allocations: PortfolioAllocationDto[];
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export const SubmitKycSchema = z.object({
  fullName: z.string().min(2).max(200),
  countryCode: z.string().min(2).max(8),
  documentType: z.enum(['PASSPORT', 'NATIONAL_ID', 'DRIVERS_LICENSE']),
  documentRef: z.string().min(4).max(100),
});

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  ipAddress: string | null;
  details: unknown;
  createdAt: string;
}

export interface LedgerReconciliationReportDto {
  checkedAt: string;
  isBalanced: boolean;
  totalTransactionsChecked: number;
  imbalancedTransactionIds: string[];
  walletMismatchCount: number;
  walletMismatches: Array<{
    userId: string;
    assetSymbol: string;
    walletAvailable: string;
    ledgerAvailable: string;
    walletLocked: string;
    ledgerLocked: string;
  }>;
}

export interface HotWalletVaultDto {
  assetSymbol: string;
  assetName: string;
  custodyNetwork: string;
  simulatedDepositAddress: string;
  settlementPolicy: string;
  depositEnabled: boolean;
  withdrawalEnabled: boolean;
  minSimulatedDeposit: string;
  minSimulatedWithdraw: string;
  userAvailableBalance: string;
  userLockedBalance: string;
  userEstimatedUsdtValue: string;
  platformHotAvailable: string;
  platformHotEscrowed: string;
  platformTotalCustody: string;
  platformTotalCustodyUsdt: string;
  reserveParityPercent: string;
}

export interface HotWalletOverviewDto {
  isSimulated: boolean;
  custodyModel: string;
  settlementMode: string;
  totalPlatformHotCustodyUsdt: string;
  userTotalValueUsdt: string;
  userAvailableValueUsdt: string;
  userLockedValueUsdt: string;
  vaults: HotWalletVaultDto[];
  checkedAt: string;
}
