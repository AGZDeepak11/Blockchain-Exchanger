import {
  BadRequestException,
  Global,
  Injectable,
  InternalServerErrorException,
  Module,
} from '@nestjs/common';
import {
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerTransactionType,
  Prisma,
} from '@prisma/client';
import {
  LedgerReconciliationReportDto,
  addDec,
  cmpDec,
  isPositiveDec,
  subDec,
} from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface LedgerPosting {
  accountId: string;
  assetId: string;
  direction: LedgerEntryDirection;
  amount: string;
}

export interface PostBalancedTxInput {
  idempotencyKey: string;
  txType: LedgerTransactionType;
  referenceType: string;
  referenceId: string;
  description?: string;
  metadata?: Record<string, unknown>;
  postings: LedgerPosting[];
}

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreateUserAccounts(
    tx: Prisma.TransactionClient,
    userId: string,
    assetId: string,
    assetSymbol: string,
  ) {
    const availableCode = `USR:${userId}:${assetSymbol}:AVAILABLE`;
    const lockedCode = `USR:${userId}:${assetSymbol}:LOCKED`;

    const existing = await tx.ledgerAccount.findMany({
      where: { code: { in: [availableCode, lockedCode] } },
    });

    const existingAvail = existing.find((a) => a.code === availableCode);
    const existingLocked = existing.find((a) => a.code === lockedCode);

    if (existingAvail && existingLocked) {
      return { available: existingAvail, locked: existingLocked };
    }

    const available =
      existingAvail ??
      (await tx.ledgerAccount.create({
        data: {
          userId,
          assetId,
          accountType: LedgerAccountType.USER_AVAILABLE,
          code: availableCode,
          balance: '0',
        },
      }));

    const locked =
      existingLocked ??
      (await tx.ledgerAccount.create({
        data: {
          userId,
          assetId,
          accountType: LedgerAccountType.USER_LOCKED,
          code: lockedCode,
          balance: '0',
        },
      }));

    await tx.wallet.upsert({
      where: { userId_assetId: { userId, assetId } },
      update: {},
      create: {
        userId,
        assetId,
        availableBalance: available.balance,
        lockedBalance: locked.balance,
        isSimulated: true,
      },
    });

    return { available, locked };
  }

  async getSystemAccount(
    tx: Prisma.TransactionClient,
    assetId: string,
    assetSymbol: string,
    accountType: LedgerAccountType,
  ) {
    const code = `SYS:${assetSymbol}:${accountType}`;
    const existing = await tx.ledgerAccount.findUnique({ where: { code } });
    if (existing) return existing;
    return tx.ledgerAccount.create({
      data: {
        assetId,
        accountType,
        code,
        balance: '0',
      },
    });
  }

  /**
   * Executes a strictly balanced double-entry transaction inside an existing DB transaction.
   */
  async postBalancedTransaction(
    tx: Prisma.TransactionClient,
    input: PostBalancedTxInput,
  ) {
    const existing = await tx.ledgerTransaction.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { entries: true },
    });
    if (existing) {
      return existing;
    }

    if (input.postings.length < 2) {
      throw new InternalServerErrorException('Double-entry transaction requires at least 2 postings');
    }

    const assetTotals = new Map<string, { debit: string; credit: string }>();
    for (const p of input.postings) {
      if (!isPositiveDec(p.amount)) {
        throw new BadRequestException('Ledger posting amount must be strictly positive');
      }
      const bucket = assetTotals.get(p.assetId) ?? { debit: '0', credit: '0' };
      if (p.direction === LedgerEntryDirection.DEBIT) {
        bucket.debit = addDec(bucket.debit, p.amount);
      } else {
        bucket.credit = addDec(bucket.credit, p.amount);
      }
      assetTotals.set(p.assetId, bucket);
    }

    for (const [assetId, totals] of assetTotals.entries()) {
      if (cmpDec(totals.debit, totals.credit) !== 0) {
        throw new InternalServerErrorException(
          `Unbalanced ledger transaction for asset ${assetId}: debit=${totals.debit}, credit=${totals.credit}`,
        );
      }
    }

    const ledgerTx = await tx.ledgerTransaction.create({
      data: {
        idempotencyKey: input.idempotencyKey,
        txType: input.txType,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        description: input.description ?? null,
        metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });

    const touchedUserAssets = new Set<string>();

    for (const p of input.postings) {
      const account = await tx.ledgerAccount.findUniqueOrThrow({
        where: { id: p.accountId },
      });

      const currentBalance = account.balance.toFixed();
      const nextBalance =
        p.direction === LedgerEntryDirection.CREDIT
          ? addDec(currentBalance, p.amount)
          : subDec(currentBalance, p.amount);

      if (
        (account.accountType === LedgerAccountType.USER_AVAILABLE ||
          account.accountType === LedgerAccountType.USER_LOCKED) &&
        cmpDec(nextBalance, '0') < 0
      ) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_LEDGER_BALANCE',
          message: `Insufficient balance on ${account.code}`,
        });
      }

      await tx.ledgerAccount.update({
        where: { id: account.id },
        data: { balance: nextBalance },
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: ledgerTx.id,
          accountId: account.id,
          assetId: p.assetId,
          direction: p.direction,
          amount: p.amount,
          balanceAfter: nextBalance,
        },
      });

      if (account.userId) {
        touchedUserAssets.add(`${account.userId}::${account.assetId}`);
      }
    }

    for (const pairKey of touchedUserAssets) {
      const [userId, assetId] = pairKey.split('::');
      const userAccounts = await tx.ledgerAccount.findMany({
        where: {
          userId,
          assetId,
          accountType: {
            in: [LedgerAccountType.USER_AVAILABLE, LedgerAccountType.USER_LOCKED],
          },
        },
      });

      const availAcc = userAccounts.find((a) => a.accountType === LedgerAccountType.USER_AVAILABLE);
      const lockedAcc = userAccounts.find((a) => a.accountType === LedgerAccountType.USER_LOCKED);

      await tx.wallet.upsert({
        where: { userId_assetId: { userId, assetId } },
        update: {
          availableBalance: availAcc?.balance.toFixed() ?? '0',
          lockedBalance: lockedAcc?.balance.toFixed() ?? '0',
        },
        create: {
          userId,
          assetId,
          availableBalance: availAcc?.balance.toFixed() ?? '0',
          lockedBalance: lockedAcc?.balance.toFixed() ?? '0',
          isSimulated: true,
        },
      });
    }

    return tx.ledgerTransaction.findUniqueOrThrow({
      where: { id: ledgerTx.id },
      include: { entries: true },
    });
  }

  async listUserLedgerEntries(userId: string, limit = 100) {
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        account: { userId },
      },
      include: {
        transaction: true,
        account: true,
        asset: true,
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 250),
    });

    return entries.map((e) => ({
      id: e.id,
      transactionId: e.transactionId,
      txType: e.transaction.txType,
      referenceType: e.transaction.referenceType,
      referenceId: e.transaction.referenceId,
      assetSymbol: e.asset.symbol,
      accountCode: e.account.code,
      direction: e.direction,
      amount: e.amount.toFixed(),
      balanceAfter: e.balanceAfter.toFixed(),
      description: e.transaction.description,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async reconcileAll(): Promise<LedgerReconciliationReportDto> {
    const run = async (
      db: Pick<PrismaService, 'ledgerTransaction' | 'wallet' | 'ledgerAccount'>,
    ): Promise<LedgerReconciliationReportDto> => {
      const [transactions, wallets, userAccounts] = await Promise.all([
        db.ledgerTransaction.findMany({
          include: { entries: true },
        }),
        db.wallet.findMany({
          include: { asset: true },
        }),
        db.ledgerAccount.findMany({
          where: {
            accountType: {
              in: [LedgerAccountType.USER_AVAILABLE, LedgerAccountType.USER_LOCKED],
            },
          },
        }),
      ]);

      const imbalancedTransactionIds: string[] = [];
      for (const tx of transactions) {
        const perAsset = new Map<string, { debit: string; credit: string }>();
        for (const e of tx.entries) {
          const bucket = perAsset.get(e.assetId) ?? { debit: '0', credit: '0' };
          if (e.direction === LedgerEntryDirection.DEBIT) {
            bucket.debit = addDec(bucket.debit, e.amount.toFixed());
          } else {
            bucket.credit = addDec(bucket.credit, e.amount.toFixed());
          }
          perAsset.set(e.assetId, bucket);
        }
        for (const bucket of perAsset.values()) {
          if (cmpDec(bucket.debit, bucket.credit) !== 0) {
            imbalancedTransactionIds.push(tx.id);
            break;
          }
        }
      }

      const accountMap = new Map<string, { avail: string; locked: string }>();
      for (const acc of userAccounts) {
        if (!acc.userId) continue;
        const key = `${acc.userId}::${acc.assetId}`;
        const entry = accountMap.get(key) ?? { avail: '0', locked: '0' };
        if (acc.accountType === LedgerAccountType.USER_AVAILABLE) {
          entry.avail = acc.balance.toFixed();
        } else if (acc.accountType === LedgerAccountType.USER_LOCKED) {
          entry.locked = acc.balance.toFixed();
        }
        accountMap.set(key, entry);
      }

      const walletMismatches: LedgerReconciliationReportDto['walletMismatches'] = [];
      for (const w of wallets) {
        const pairAcc = accountMap.get(`${w.userId}::${w.assetId}`) ?? {
          avail: '0',
          locked: '0',
        };
        if (
          cmpDec(w.availableBalance.toFixed(), pairAcc.avail) !== 0 ||
          cmpDec(w.lockedBalance.toFixed(), pairAcc.locked) !== 0
        ) {
          walletMismatches.push({
            userId: w.userId,
            assetSymbol: w.asset.symbol,
            walletAvailable: w.availableBalance.toFixed(),
            ledgerAvailable: pairAcc.avail,
            walletLocked: w.lockedBalance.toFixed(),
            ledgerLocked: pairAcc.locked,
          });
        }
      }

      return {
        checkedAt: new Date().toISOString(),
        isBalanced: imbalancedTransactionIds.length === 0 && walletMismatches.length === 0,
        totalTransactionsChecked: transactions.length,
        imbalancedTransactionIds,
        walletMismatchCount: walletMismatches.length,
        walletMismatches,
      };
    };

    if (typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction((tx) => run(tx), {
        isolationLevel: 'RepeatableRead',
      });
    }
    return run(this.prisma);
  }
}

@Global()
@Module({
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
