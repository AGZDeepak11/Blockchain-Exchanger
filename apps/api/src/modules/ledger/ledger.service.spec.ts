import { describe, expect, it } from 'vitest';
import { LedgerEntryDirection, LedgerTransactionType } from '@prisma/client';
import { LedgerService } from './ledger.module';

describe('LedgerService Double-Entry Invariants', () => {
  it('rejects unbalanced postings where debit != credit', async () => {
    const prismaMock = {
      ledgerTransaction: {
        findUnique: async () => null,
      },
    } as never;

    const ledger = new LedgerService(prismaMock);

    await expect(
      ledger.postBalancedTransaction(prismaMock, {
        idempotencyKey: 'unbalanced-1',
        txType: LedgerTransactionType.INTERNAL_TRANSFER,
        referenceType: 'TEST',
        referenceId: '1',
        postings: [
          {
            accountId: 'acc-1',
            assetId: 'asset-usdt',
            direction: LedgerEntryDirection.DEBIT,
            amount: '100',
          },
          {
            accountId: 'acc-2',
            assetId: 'asset-usdt',
            direction: LedgerEntryDirection.CREDIT,
            amount: '99',
          },
        ],
      }),
    ).rejects.toThrow('Unbalanced ledger transaction');
  });

  it('rejects negative USER_AVAILABLE balance on debit', async () => {
    const txMock = {
      ledgerTransaction: {
        findUnique: async () => null,
        create: async () => ({ id: 'tx-1' }),
      },
      ledgerAccount: {
        findUniqueOrThrow: async () => ({
          id: 'acc-avail',
          userId: 'user-1',
          assetId: 'asset-usdt',
          accountType: 'USER_AVAILABLE',
          code: 'USR:user-1:USDT:AVAILABLE',
          balance: { toFixed: () => '50' },
        }),
      },
    } as never;

    const ledger = new LedgerService(txMock);

    await expect(
      ledger.postBalancedTransaction(txMock, {
        idempotencyKey: 'overdraw-1',
        txType: LedgerTransactionType.SIMULATED_WITHDRAWAL,
        referenceType: 'TEST',
        referenceId: '2',
        postings: [
          {
            accountId: 'acc-avail',
            assetId: 'asset-usdt',
            direction: LedgerEntryDirection.DEBIT,
            amount: '100',
          },
          {
            accountId: 'acc-pool',
            assetId: 'asset-usdt',
            direction: LedgerEntryDirection.CREDIT,
            amount: '100',
          },
        ],
      }),
    ).rejects.toThrow('Insufficient balance');
  });
});
