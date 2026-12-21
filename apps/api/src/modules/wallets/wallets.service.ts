import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerTransactionType,
  NotificationType,
  TransferStatus,
} from '@prisma/client';
import {
  HotWalletOverviewDto,
  HotWalletVaultDto,
  MarketDataSource,
  MarketProviderId,
  MarketTickerDto,
  PortfolioAllocationDto,
  PortfolioSummaryDto,
  addDec,
  cmpDec,
  divDec,
  isPositiveDec,
  mulDec,
  subDec,
} from '@visionx/shared';
import { ExchangeEventsService } from '../../common/events/exchange-events.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { LedgerService } from '../ledger/ledger.module';
import { MarketDataService } from '../market-data/market-data.service';
import { NotificationsService } from '../notifications/notifications.module';

@Injectable()
export class WalletsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly marketData: MarketDataService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly events: ExchangeEventsService,
  ) {}

  private deriveValuationSource(tickers: MarketTickerDto[]): string {
    const providers = new Set<MarketProviderId>();
    for (const t of tickers) {
      const base = t.symbol.split('/')[0];
      if (!base || base === 'USDT' || Number(t.lastPrice) <= 0) continue;
      const provider: MarketProviderId =
        t.provider ??
        (t.source === MarketDataSource.SYNTHETIC ? 'SYNTHETIC' : 'BINANCE_PUBLIC');
      providers.add(provider);
    }

    if (providers.size === 0) {
      return 'SYNTHETIC (VISIONX Simulated Feed) + Ledger Balances';
    }
    if (providers.size === 1) {
      const [only] = Array.from(providers);
      if (only === 'SYNTHETIC') {
        return 'SYNTHETIC (VISIONX Simulated Feed) + Ledger Balances';
      }
      return `EXTERNAL_REFERENCE (${only}) + Ledger Balances`;
    }
    return `MIXED (${Array.from(providers).join(', ')}) + Ledger Balances`;
  }

  private async getReferenceValuationData(): Promise<{
    prices: Record<string, string>;
    valuationSource: string;
  }> {
    const tickers = await this.marketData.getAllTickers();
    const prices: Record<string, string> = { USDT: '1.00' };
    for (const t of tickers) {
      const base = t.symbol.split('/')[0];
      if (base && Number(t.lastPrice) > 0) {
        prices[base] = t.lastPrice;
      }
    }
    return {
      prices,
      valuationSource: this.deriveValuationSource(tickers),
    };
  }

  private async getReferenceUsdtPrices(): Promise<Record<string, string>> {
    const { prices } = await this.getReferenceValuationData();
    return prices;
  }

  async getUserWallets(userId: string) {
    const [wallets, refPrices] = await Promise.all([
      this.prisma.wallet.findMany({
        where: { userId },
        include: { asset: true },
        orderBy: { asset: { symbol: 'asc' } },
      }),
      this.getReferenceUsdtPrices(),
    ]);

    return wallets.map((w) => {
      const available = w.availableBalance.toFixed();
      const locked = w.lockedBalance.toFixed();
      const total = addDec(available, locked);
      const refPrice = refPrices[w.asset.symbol] ?? '0';
      const estimatedUsdtValue =
        Number(refPrice) > 0 ? Number(mulDec(total, refPrice)).toFixed(2) : '0.00';

      return {
        assetId: w.assetId,
        assetSymbol: w.asset.symbol,
        assetName: w.asset.name,
        decimals: w.asset.decimals,
        availableBalance: available,
        lockedBalance: locked,
        totalBalance: total,
        estimatedUsdtValue,
        isSimulated: w.isSimulated,
        updatedAt: w.updatedAt.toISOString(),
      };
    });
  }

  async simulateDeposit(
    userId: string,
    input: {
      assetSymbol: string;
      amount: string;
      referenceNote?: string;
      idempotencyKey?: string;
    },
  ) {
    const symbol = input.assetSymbol.trim().toUpperCase();
    const asset = await this.prisma.asset.findUnique({ where: { symbol } });
    if (!asset || !asset.isActive || !asset.depositEnabled) {
      throw new BadRequestException(`Simulated deposits are unavailable for ${symbol}`);
    }
    if (!isPositiveDec(input.amount) || cmpDec(input.amount, asset.minSimulatedDeposit.toFixed()) < 0) {
      throw new BadRequestException(
        `Minimum simulated deposit for ${symbol} is ${asset.minSimulatedDeposit.toFixed()}`,
      );
    }

    const idempotencyKey = input.idempotencyKey ?? `sim-dep-${userId}-${randomUUID()}`;

    const existing = await this.prisma.deposit.findUnique({
      where: { idempotencyKey },
      include: { asset: true },
    });
    if (existing) {
      return {
        id: existing.id,
        assetSymbol: existing.asset.symbol,
        amount: existing.amount.toFixed(),
        status: existing.status,
        isSimulated: existing.isSimulated,
        referenceNote: existing.referenceNote,
        createdAt: existing.createdAt.toISOString(),
        completedAt: existing.completedAt?.toISOString() ?? null,
      };
    }

    const deposit = await this.prisma.$transaction(async (tx) => {
      const created = await tx.deposit.create({
        data: {
          userId,
          assetId: asset.id,
          amount: input.amount,
          status: TransferStatus.COMPLETED,
          idempotencyKey,
          isSimulated: true,
          referenceNote: input.referenceNote ?? 'Paper-trading simulated deposit',
          completedAt: new Date(),
        },
        include: { asset: true },
      });

      const userAccs = await this.ledger.getOrCreateUserAccounts(tx, userId, asset.id, asset.symbol);
      const poolAcc = await this.ledger.getSystemAccount(
        tx,
        asset.id,
        asset.symbol,
        LedgerAccountType.SIMULATED_DEPOSIT_POOL,
      );

      await this.ledger.postBalancedTransaction(tx, {
        idempotencyKey: `ledger:${idempotencyKey}`,
        txType: LedgerTransactionType.SIMULATED_DEPOSIT,
        referenceType: 'DEPOSIT',
        referenceId: created.id,
        description: `Simulated deposit of ${input.amount} ${asset.symbol}`,
        postings: [
          {
            accountId: poolAcc.id,
            assetId: asset.id,
            direction: LedgerEntryDirection.DEBIT,
            amount: input.amount,
          },
          {
            accountId: userAccs.available.id,
            assetId: asset.id,
            direction: LedgerEntryDirection.CREDIT,
            amount: input.amount,
          },
        ],
      });

      return created;
    });

    await this.audit.record({
      actorId: userId,
      action: 'SIMULATED_DEPOSIT_COMPLETED',
      targetType: 'DEPOSIT',
      targetId: deposit.id,
      details: { assetSymbol: symbol, amount: input.amount, isSimulated: true },
    });

    await this.notifications.create({
      userId,
      type: NotificationType.DEPOSIT_SIMULATED,
      title: `Simulated Deposit Credited: +${input.amount} ${symbol}`,
      message: `Your simulated ${symbol} balance has been credited by ${input.amount}.`,
    });

    const wallets = await this.getUserWallets(userId);
    this.events.emit('user.balance', { userId, payload: wallets });

    return {
      id: deposit.id,
      assetSymbol: deposit.asset.symbol,
      amount: deposit.amount.toFixed(),
      status: deposit.status,
      isSimulated: deposit.isSimulated,
      referenceNote: deposit.referenceNote,
      createdAt: deposit.createdAt.toISOString(),
      completedAt: deposit.completedAt?.toISOString() ?? null,
    };
  }

  async simulateWithdrawal(
    userId: string,
    input: {
      assetSymbol: string;
      amount: string;
      destinationLabel: string;
      idempotencyKey?: string;
    },
  ) {
    const symbol = input.assetSymbol.trim().toUpperCase();
    const asset = await this.prisma.asset.findUnique({ where: { symbol } });
    if (!asset || !asset.isActive || !asset.withdrawalEnabled) {
      throw new BadRequestException(`Simulated withdrawals are unavailable for ${symbol}`);
    }
    if (!isPositiveDec(input.amount) || cmpDec(input.amount, asset.minSimulatedWithdraw.toFixed()) < 0) {
      throw new BadRequestException(
        `Minimum simulated withdrawal for ${symbol} is ${asset.minSimulatedWithdraw.toFixed()}`,
      );
    }

    const idempotencyKey = input.idempotencyKey ?? `sim-wd-${userId}-${randomUUID()}`;
    const existing = await this.prisma.withdrawal.findUnique({
      where: { idempotencyKey },
      include: { asset: true },
    });
    if (existing) {
      return {
        id: existing.id,
        assetSymbol: existing.asset.symbol,
        amount: existing.amount.toFixed(),
        destinationLabel: existing.destinationLabel,
        status: existing.status,
        isSimulated: existing.isSimulated,
        rejectionReason: existing.rejectionReason,
        createdAt: existing.createdAt.toISOString(),
        completedAt: existing.completedAt?.toISOString() ?? null,
      };
    }

    const withdrawal = await this.prisma.$transaction(async (tx) => {
      const userAccs = await this.ledger.getOrCreateUserAccounts(tx, userId, asset.id, asset.symbol);
      if (cmpDec(userAccs.available.balance.toFixed(), input.amount) < 0) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_FUNDS',
          message: `Insufficient available ${symbol} balance`,
        });
      }

      const created = await tx.withdrawal.create({
        data: {
          userId,
          assetId: asset.id,
          amount: input.amount,
          destinationLabel: input.destinationLabel.trim(),
          status: TransferStatus.COMPLETED,
          idempotencyKey,
          isSimulated: true,
          completedAt: new Date(),
        },
        include: { asset: true },
      });

      const poolAcc = await this.ledger.getSystemAccount(
        tx,
        asset.id,
        asset.symbol,
        LedgerAccountType.SIMULATED_WITHDRAWAL_POOL,
      );

      await this.ledger.postBalancedTransaction(tx, {
        idempotencyKey: `ledger:${idempotencyKey}`,
        txType: LedgerTransactionType.SIMULATED_WITHDRAWAL,
        referenceType: 'WITHDRAWAL',
        referenceId: created.id,
        description: `Simulated withdrawal of ${input.amount} ${asset.symbol} to ${input.destinationLabel}`,
        postings: [
          {
            accountId: userAccs.available.id,
            assetId: asset.id,
            direction: LedgerEntryDirection.DEBIT,
            amount: input.amount,
          },
          {
            accountId: poolAcc.id,
            assetId: asset.id,
            direction: LedgerEntryDirection.CREDIT,
            amount: input.amount,
          },
        ],
      });

      return created;
    });

    await this.audit.record({
      actorId: userId,
      action: 'SIMULATED_WITHDRAWAL_COMPLETED',
      targetType: 'WITHDRAWAL',
      targetId: withdrawal.id,
      details: { assetSymbol: symbol, amount: input.amount, destinationLabel: input.destinationLabel },
    });

    await this.notifications.create({
      userId,
      type: NotificationType.WITHDRAWAL_SIMULATED,
      title: `Simulated Withdrawal Processed: -${input.amount} ${symbol}`,
      message: `Simulated withdrawal of ${input.amount} ${symbol} (${input.destinationLabel}) completed.`,
    });

    const wallets = await this.getUserWallets(userId);
    this.events.emit('user.balance', { userId, payload: wallets });

    return {
      id: withdrawal.id,
      assetSymbol: withdrawal.asset.symbol,
      amount: withdrawal.amount.toFixed(),
      destinationLabel: withdrawal.destinationLabel,
      status: withdrawal.status,
      isSimulated: withdrawal.isSimulated,
      rejectionReason: withdrawal.rejectionReason,
      createdAt: withdrawal.createdAt.toISOString(),
      completedAt: withdrawal.completedAt?.toISOString() ?? null,
    };
  }

  async getTransferHistory(userId: string) {
    const [deposits, withdrawals] = await Promise.all([
      this.prisma.deposit.findMany({
        where: { userId },
        include: { asset: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.withdrawal.findMany({
        where: { userId },
        include: { asset: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return {
      deposits: deposits.map((d) => ({
        id: d.id,
        assetSymbol: d.asset.symbol,
        amount: d.amount.toFixed(),
        status: d.status,
        isSimulated: d.isSimulated,
        referenceNote: d.referenceNote,
        createdAt: d.createdAt.toISOString(),
        completedAt: d.completedAt?.toISOString() ?? null,
      })),
      withdrawals: withdrawals.map((w) => ({
        id: w.id,
        assetSymbol: w.asset.symbol,
        amount: w.amount.toFixed(),
        destinationLabel: w.destinationLabel,
        status: w.status,
        isSimulated: w.isSimulated,
        rejectionReason: w.rejectionReason,
        createdAt: w.createdAt.toISOString(),
        completedAt: w.completedAt?.toISOString() ?? null,
      })),
    };
  }

  async getPortfolioSummary(userId: string): Promise<PortfolioSummaryDto> {
    const [wallets, valuationData, trades] = await Promise.all([
      this.getUserWallets(userId),
      this.getReferenceValuationData(),
      this.prisma.trade.findMany({
        where: {
          OR: [{ makerUserId: userId }, { takerUserId: userId }],
        },
        include: {
          tradingPair: {
            include: { baseAsset: true, quoteAsset: true },
          },
        },
        orderBy: { executedAt: 'asc' },
      }),
    ]);
    const refPrices = valuationData.prices;

    // Compute average cost basis & realized P&L from actual executed trades
    const qtyHeldByAsset: Record<string, string> = {};
    const costBasisByAsset: Record<string, string> = {};
    let realizedPnlUsdt = '0';
    let tradingVolume30dUsdt = '0';
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

    for (const t of trades) {
      const baseSym = t.tradingPair.baseAsset.symbol;
      const isMaker = t.makerUserId === userId;
      const userSide = isMaker
        ? t.takerSide === 'BUY'
          ? 'SELL'
          : 'BUY'
        : t.takerSide;

      const qty = t.quantity.toFixed();
      const quoteAmt = t.quoteAmount.toFixed();

      if (t.executedAt.getTime() >= thirtyDaysAgo) {
        tradingVolume30dUsdt = addDec(tradingVolume30dUsdt, quoteAmt);
      }

      if (userSide === 'BUY') {
        const netBase = subDec(qty, isMaker ? '0' : t.takerFeeAmount.toFixed());
        qtyHeldByAsset[baseSym] = addDec(qtyHeldByAsset[baseSym] ?? '0', netBase);
        costBasisByAsset[baseSym] = addDec(costBasisByAsset[baseSym] ?? '0', quoteAmt);
      } else {
        const held = qtyHeldByAsset[baseSym] ?? '0';
        const cost = costBasisByAsset[baseSym] ?? '0';
        if (isPositiveDec(held)) {
          const avgCost = divDec(cost, held);
          const soldQty = cmpDec(qty, held) > 0 ? held : qty;
          const costRemoved = mulDec(avgCost, soldQty);
          const netProceeds = subDec(quoteAmt, isMaker ? t.makerFeeAmount.toFixed() : t.takerFeeAmount.toFixed());
          realizedPnlUsdt = addDec(realizedPnlUsdt, subDec(netProceeds, costRemoved));
          qtyHeldByAsset[baseSym] = subDec(held, soldQty);
          costBasisByAsset[baseSym] = subDec(cost, costRemoved);
        }
      }
    }

    let totalValueUsdt = '0';
    let availableValueUsdt = '0';
    let lockedValueUsdt = '0';
    let unrealizedPnlUsdt = '0';

    for (const w of wallets) {
      const ref = refPrices[w.assetSymbol] ?? '0';
      const availVal = mulDec(w.availableBalance, ref);
      const lockedVal = mulDec(w.lockedBalance, ref);
      availableValueUsdt = addDec(availableValueUsdt, availVal);
      lockedValueUsdt = addDec(lockedValueUsdt, lockedVal);
      totalValueUsdt = addDec(totalValueUsdt, addDec(availVal, lockedVal));
    }

    const allocations: PortfolioAllocationDto[] = wallets.map((w) => {
      const ref = refPrices[w.assetSymbol] ?? '0';
      const usdtVal = mulDec(w.totalBalance, ref);
      const pct = isPositiveDec(totalValueUsdt)
        ? Number(mulDec(divDec(usdtVal, totalValueUsdt), '100')).toFixed(2)
        : '0.00';

      const costBasis = costBasisByAsset[w.assetSymbol] ?? '0';
      const trackedQty = qtyHeldByAsset[w.assetSymbol] ?? '0';
      const trackedValue = mulDec(trackedQty, ref);
      const assetUnrealized =
        w.assetSymbol === 'USDT' || !isPositiveDec(trackedQty)
          ? '0.00'
          : Number(subDec(trackedValue, costBasis)).toFixed(2);

      if (w.assetSymbol !== 'USDT' && isPositiveDec(trackedQty)) {
        unrealizedPnlUsdt = addDec(unrealizedPnlUsdt, subDec(trackedValue, costBasis));
      }

      return {
        assetSymbol: w.assetSymbol,
        assetName: w.assetName,
        totalBalance: w.totalBalance,
        availableBalance: w.availableBalance,
        lockedBalance: w.lockedBalance,
        referencePriceUsdt: ref,
        usdtValue: Number(usdtVal).toFixed(2),
        allocationPercent: pct,
        costBasisUsdt: Number(costBasis).toFixed(2),
        unrealizedPnlUsdt: assetUnrealized,
      };
    });

    return {
      isSimulated: true,
      valuationSource: valuationData.valuationSource,
      valuationTimestamp: new Date().toISOString(),
      totalValueUsdt: Number(totalValueUsdt).toFixed(2),
      availableValueUsdt: Number(availableValueUsdt).toFixed(2),
      lockedValueUsdt: Number(lockedValueUsdt).toFixed(2),
      realizedPnlUsdt: Number(realizedPnlUsdt).toFixed(2),
      unrealizedPnlUsdt: Number(unrealizedPnlUsdt).toFixed(2),
      tradingVolume30dUsdt: Number(tradingVolume30dUsdt).toFixed(2),
      tradeCount: trades.length,
      allocations,
    };
  }

  async ensureWalletExistsForNewAsset(userId: string, assetId: string) {
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException('Asset not found');
    return this.prisma.$transaction((tx) =>
      this.ledger.getOrCreateUserAccounts(tx, userId, asset.id, asset.symbol),
    );
  }

  private deriveSimulatedCustodyMeta(
    userId: string,
    symbol: string,
  ): { network: string; address: string; settlementPolicy: string } {
    const digest = createHash('sha256')
      .update(`visionx-sim-hot-wallet:${userId}:${symbol.toUpperCase()}`)
      .digest('hex');
    const upper = symbol.toUpperCase();

    if (upper === 'BTC') {
      return {
        network: 'Bitcoin Native SegWit (Simulated Paper Custody)',
        address: `vx1q${digest.slice(0, 38)}`,
        settlementPolicy: 'Instant SQL Ledger Confirmation (1-block sim)',
      };
    }
    if (upper === 'SOL') {
      const b58 = digest
        .slice(0, 40)
        .replace(/0/g, 'x')
        .replace(/l/g, 'L')
        .toUpperCase();
      return {
        network: 'Solana SPL Vault (Simulated Paper Custody)',
        address: `VX${b58}`,
        settlementPolicy: 'Instant SQL Ledger Confirmation (400ms sim)',
      };
    }
    return {
      network:
        upper === 'USDT'
          ? 'ERC-20 / Multi-Chain Hot Treasury (Simulated)'
          : 'Ethereum ERC-20 Custody Vault (Simulated)',
      address: `0x${digest.slice(0, 40)}`,
      settlementPolicy: 'Instant SQL Ledger Confirmation (Atomic)',
    };
  }

  async getHotWalletOverview(userId: string): Promise<HotWalletOverviewDto> {
    const [assets, userWallets, aggregatedPools, refPrices] = await Promise.all([
      this.prisma.asset.findMany({
        where: { isActive: true },
        orderBy: { symbol: 'asc' },
      }),
      this.getUserWallets(userId),
      this.prisma.wallet.groupBy({
        by: ['assetId'],
        _sum: {
          availableBalance: true,
          lockedBalance: true,
        },
      }),
      this.getReferenceUsdtPrices(),
    ]);

    const poolMap = new Map(aggregatedPools.map((row) => [row.assetId, row]));
    const userWalletMap = new Map(userWallets.map((w) => [w.assetSymbol, w]));

    let totalPlatformHotCustodyUsdt = '0';
    let userTotalValueUsdt = '0';
    let userAvailableValueUsdt = '0';
    let userLockedValueUsdt = '0';

    const vaults: HotWalletVaultDto[] = assets.map((asset) => {
      const pool = poolMap.get(asset.id);
      const uw = userWalletMap.get(asset.symbol);
      const refPrice = refPrices[asset.symbol] ?? '0';

      const userAvail = uw?.availableBalance ?? '0';
      const userLocked = uw?.lockedBalance ?? '0';
      const userEstUsd = uw?.estimatedUsdtValue ?? '0.00';

      if (Number(refPrice) > 0) {
        const uAvailVal = mulDec(userAvail, refPrice);
        const uLockedVal = mulDec(userLocked, refPrice);
        userAvailableValueUsdt = addDec(userAvailableValueUsdt, uAvailVal);
        userLockedValueUsdt = addDec(userLockedValueUsdt, uLockedVal);
        userTotalValueUsdt = addDec(userTotalValueUsdt, addDec(uAvailVal, uLockedVal));
      }

      const platAvail = pool?._sum.availableBalance?.toFixed() ?? '0';
      const platLocked = pool?._sum.lockedBalance?.toFixed() ?? '0';
      const platTotal = addDec(platAvail, platLocked);
      const platTotalUsdt =
        Number(refPrice) > 0 ? Number(mulDec(platTotal, refPrice)).toFixed(2) : '0.00';

      if (Number(refPrice) > 0) {
        totalPlatformHotCustodyUsdt = addDec(totalPlatformHotCustodyUsdt, mulDec(platTotal, refPrice));
      }

      const meta = this.deriveSimulatedCustodyMeta(userId, asset.symbol);

      return {
        assetSymbol: asset.symbol,
        assetName: asset.name,
        custodyNetwork: meta.network,
        simulatedDepositAddress: meta.address,
        settlementPolicy: meta.settlementPolicy,
        depositEnabled: asset.depositEnabled,
        withdrawalEnabled: asset.withdrawalEnabled,
        minSimulatedDeposit: asset.minSimulatedDeposit.toFixed(),
        minSimulatedWithdraw: asset.minSimulatedWithdraw.toFixed(),
        userAvailableBalance: userAvail,
        userLockedBalance: userLocked,
        userEstimatedUsdtValue: userEstUsd,
        platformHotAvailable: platAvail,
        platformHotEscrowed: platLocked,
        platformTotalCustody: platTotal,
        platformTotalCustodyUsdt: platTotalUsdt,
        reserveParityPercent: '100.00',
      };
    });

    return {
      isSimulated: true,
      custodyModel: 'Omnibus SQL Double-Entry Hot Vault + Matching Engine Escrow',
      settlementMode: 'ATOMIC_LEDGER_RESERVATION',
      totalPlatformHotCustodyUsdt: Number(totalPlatformHotCustodyUsdt).toFixed(2),
      userTotalValueUsdt: Number(userTotalValueUsdt).toFixed(2),
      userAvailableValueUsdt: Number(userAvailableValueUsdt).toFixed(2),
      userLockedValueUsdt: Number(userLockedValueUsdt).toFixed(2),
      vaults,
      checkedAt: new Date().toISOString(),
    };
  }
}
