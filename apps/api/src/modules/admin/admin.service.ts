import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditSeverity,
  KycStatus,
  LedgerAccountType,
  PairStatus,
  UserStatus,
} from '@prisma/client';
import {
  AdminMarketFeedPairDto,
  AdminMarketTelemetryDto,
  MarketDataSource,
  MarketProviderId,
  addDec,
  subDec,
} from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { LedgerService } from '../ledger/ledger.module';
import { MarketDataService } from '../market-data/market-data.service';
import { MatchingEngineService } from '../matching-engine/matching-engine.service';
import { RiskService } from '../risk/risk.module';
import { SandboxLiquidityService } from './sandbox-liquidity.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly risk: RiskService,
    private readonly sandboxLiquidity: SandboxLiquidityService,
    @Optional() private readonly marketData?: MarketDataService,
    @Optional() private readonly matchingEngine?: MatchingEngineService,
  ) {}

  private async buildMarketTelemetry(): Promise<AdminMarketTelemetryDto> {
    const tickers = this.marketData ? await this.marketData.getAllTickers() : [];
    const providers = new Set<MarketProviderId>();

    const pairs: AdminMarketFeedPairDto[] = tickers.map((t) => {
      const book = this.matchingEngine?.getBookSnapshot(t.symbol, 1);
      const bestBid = t.bestBid ?? book?.bids[0]?.price ?? null;
      const bestAsk = t.bestAsk ?? book?.asks[0]?.price ?? null;
      const spread =
        book?.spread ?? (bestBid && bestAsk ? subDec(bestAsk, bestBid) : null);

      const provider: MarketProviderId =
        t.provider ??
        (t.source === MarketDataSource.SYNTHETIC ? 'SYNTHETIC' : 'BINANCE_PUBLIC');
      providers.add(provider);

      return {
        symbol: t.symbol,
        source: t.source,
        provider,
        sourceLabel: t.sourceLabel,
        lastPrice: t.lastPrice,
        priceChangePercent24h: t.priceChangePercent24h,
        bestBid,
        bestAsk,
        spread,
        internalLastPrice: t.internalLastPrice,
        isStale: t.isStale,
        updatedAt: t.updatedAt,
      };
    });

    const activeProvider: MarketProviderId | 'MIXED' =
      providers.size === 0
        ? 'SYNTHETIC'
        : providers.size === 1
          ? Array.from(providers)[0]
          : 'MIXED';

    const fallbackActive =
      pairs.length === 0 || pairs.some((p) => p.provider !== 'BINANCE_PUBLIC');

    return {
      activeProvider,
      fallbackActive,
      pairs,
      updatedAt: new Date().toISOString(),
    };
  }

  async getOverview() {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      activeUsers,
      pendingKycCount,
      openOrdersCount,
      totalTradesCount,
      trades24h,
      feeAccounts,
      reconciliation,
      marketTelemetry,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: UserStatus.ACTIVE } }),
      this.prisma.kycRecord.count({ where: { status: KycStatus.PENDING } }),
      this.prisma.order.count({
        where: { status: { in: ['OPEN', 'PARTIALLY_FILLED'] } },
      }),
      this.prisma.trade.count(),
      this.prisma.trade.findMany({
        where: { executedAt: { gte: since24h } },
        select: { quoteAmount: true },
      }),
      this.prisma.ledgerAccount.findMany({
        where: { accountType: LedgerAccountType.SYSTEM_FEE_REVENUE },
        include: { asset: { select: { symbol: true } } },
      }),
      this.ledger.reconcileAll(),
      this.buildMarketTelemetry(),
    ]);

    const volume24hUsdt = trades24h.reduce(
      (acc, t) => addDec(acc, t.quoteAmount.toFixed()),
      '0',
    );

    return {
      totalUsers,
      activeUsers,
      pendingKycCount,
      openOrdersCount,
      totalTradesCount,
      volume24hUsdt: Number(volume24hUsdt).toFixed(2),
      feeRevenueByAsset: feeAccounts.map((f) => ({
        assetSymbol: f.asset.symbol,
        balance: f.balance.toFixed(),
      })),
      reconciliationSummary: {
        isBalanced: reconciliation.isBalanced,
        totalTransactionsChecked: reconciliation.totalTransactionsChecked,
        walletMismatchCount: reconciliation.walletMismatchCount,
      },
      sandboxLiquidity: this.sandboxLiquidity.getStatus(),
      marketTelemetry,
    };
  }

  async listUsers(search?: string) {
    const users = await this.prisma.user.findMany({
      where: search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { username: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        roles: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        wallets: { include: { asset: { select: { symbol: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return users.map((u) => ({
      id: u.id,
      email: u.email,
      username: u.username,
      status: u.status,
      twoFactorEnabled: u.twoFactorEnabled,
      isSimulatedAccount: u.isSimulatedAccount,
      roles: u.roles.map((r) => r.role),
      kycStatus: u.kycRecords[0]?.status ?? 'NOT_STARTED',
      wallets: u.wallets.map((w) => ({
        assetSymbol: w.asset.symbol,
        availableBalance: w.availableBalance.toFixed(),
        lockedBalance: w.lockedBalance.toFixed(),
      })),
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async updateUserStatus(adminId: string, targetUserId: string, status: UserStatus, reason?: string) {
    if (adminId === targetUserId && status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Administrators cannot suspend or lock their own account');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        status,
        ...(status === UserStatus.ACTIVE ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
      },
    });

    if (status === UserStatus.SUSPENDED || status === UserStatus.LOCKED || status === UserStatus.CLOSED) {
      await this.prisma.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.audit.record({
      actorId: adminId,
      action: 'ADMIN_USER_STATUS_UPDATED',
      targetType: 'USER',
      targetId: targetUserId,
      severity: AuditSeverity.WARNING,
      details: { status, reason },
    });

    return { id: updated.id, status: updated.status };
  }

  async listKycRecords(status?: KycStatus) {
    return this.prisma.kycRecord.findMany({
      where: status ? { status } : undefined,
      include: {
        user: { select: { email: true, username: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async reviewKyc(
    adminId: string,
    kycId: string,
    decision: 'APPROVED' | 'REJECTED',
    rejectionReason?: string,
  ) {
    const existing = await this.prisma.kycRecord.findUnique({ where: { id: kycId } });
    if (!existing) throw new NotFoundException('KYC record not found');

    const updated = await this.prisma.kycRecord.update({
      where: { id: kycId },
      data: {
        status: decision === 'APPROVED' ? KycStatus.APPROVED : KycStatus.REJECTED,
        level: decision === 'APPROVED' ? 2 : existing.level,
        reviewerId: adminId,
        rejectionReason: decision === 'REJECTED' ? rejectionReason ?? 'Rejected by compliance review' : null,
        reviewedAt: new Date(),
      },
    });

    await this.audit.record({
      actorId: adminId,
      action: `ADMIN_KYC_${decision}`,
      targetType: 'KYC_RECORD',
      targetId: kycId,
      severity: AuditSeverity.INFO,
      details: { userId: existing.userId, rejectionReason },
    });

    return updated;
  }

  async updateTradingPair(
    adminId: string,
    pairId: string,
    patch: {
      status?: PairStatus;
      makerFeeRate?: string;
      takerFeeRate?: string;
      minOrderQty?: string;
      maxOrderQty?: string;
      minNotional?: string;
    },
  ) {
    const updated = await this.prisma.tradingPair.update({
      where: { id: pairId },
      data: {
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.makerFeeRate ? { makerFeeRate: patch.makerFeeRate } : {}),
        ...(patch.takerFeeRate ? { takerFeeRate: patch.takerFeeRate } : {}),
        ...(patch.minOrderQty ? { minOrderQty: patch.minOrderQty } : {}),
        ...(patch.maxOrderQty ? { maxOrderQty: patch.maxOrderQty } : {}),
        ...(patch.minNotional ? { minNotional: patch.minNotional } : {}),
      },
    });

    await this.audit.record({
      actorId: adminId,
      action: 'ADMIN_TRADING_PAIR_UPDATED',
      targetType: 'TRADING_PAIR',
      targetId: pairId,
      severity: AuditSeverity.WARNING,
      details: { symbol: updated.symbol, ...patch },
    });

    return updated;
  }

  async updateAsset(
    adminId: string,
    assetId: string,
    patch: { depositEnabled?: boolean; withdrawalEnabled?: boolean; isActive?: boolean },
  ) {
    const updated = await this.prisma.asset.update({
      where: { id: assetId },
      data: patch,
    });

    await this.audit.record({
      actorId: adminId,
      action: 'ADMIN_ASSET_UPDATED',
      targetType: 'ASSET',
      targetId: assetId,
      severity: AuditSeverity.WARNING,
      details: { symbol: updated.symbol, ...patch },
    });

    return updated;
  }

  async listRecentOrders() {
    const rows = await this.prisma.order.findMany({
      include: {
        user: { select: { email: true, username: true } },
        tradingPair: { select: { symbol: true } },
      },
      orderBy: { placedAt: 'desc' },
      take: 100,
    });

    return rows.map((o) => ({
      id: o.id,
      userEmail: o.user.email,
      username: o.user.username,
      symbol: o.tradingPair.symbol,
      side: o.side,
      type: o.type,
      status: o.status,
      price: o.price?.toFixed() ?? null,
      quantity: o.quantity.toFixed(),
      filledQuantity: o.filledQuantity.toFixed(),
      placedAt: o.placedAt.toISOString(),
    }));
  }

  async listRecentTrades() {
    const rows = await this.prisma.trade.findMany({
      include: {
        tradingPair: { select: { symbol: true } },
        makerUser: { select: { email: true } },
        takerUser: { select: { email: true } },
      },
      orderBy: { executedAt: 'desc' },
      take: 100,
    });

    return rows.map((t) => ({
      id: t.id,
      symbol: t.tradingPair.symbol,
      makerEmail: t.makerUser.email,
      takerEmail: t.takerUser.email,
      takerSide: t.takerSide,
      price: t.price.toFixed(),
      quantity: t.quantity.toFixed(),
      quoteAmount: t.quoteAmount.toFixed(),
      makerFeeAmount: t.makerFeeAmount.toFixed(),
      takerFeeAmount: t.takerFeeAmount.toFixed(),
      isSimulated: t.isSimulated,
      executedAt: t.executedAt.toISOString(),
    }));
  }

  async listSimulatedTransfers() {
    const [deposits, withdrawals] = await Promise.all([
      this.prisma.deposit.findMany({
        include: { user: { select: { email: true } }, asset: { select: { symbol: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.withdrawal.findMany({
        include: { user: { select: { email: true } }, asset: { select: { symbol: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    return {
      deposits: deposits.map((d) => ({
        id: d.id,
        userEmail: d.user.email,
        assetSymbol: d.asset.symbol,
        amount: d.amount.toFixed(),
        status: d.status,
        isSimulated: d.isSimulated,
        referenceNote: d.referenceNote,
        createdAt: d.createdAt.toISOString(),
      })),
      withdrawals: withdrawals.map((w) => ({
        id: w.id,
        userEmail: w.user.email,
        assetSymbol: w.asset.symbol,
        amount: w.amount.toFixed(),
        destinationLabel: w.destinationLabel,
        status: w.status,
        isSimulated: w.isSimulated,
        createdAt: w.createdAt.toISOString(),
      })),
    };
  }

  getAuditLogs(action?: string, severity?: AuditSeverity) {
    return this.audit.listLogs({ action, severity, limit: 150 });
  }

  getRiskAlerts() {
    return this.risk.listRecentRiskAlerts(100);
  }

  runReconciliation() {
    return this.ledger.reconcileAll();
  }

  async toggleSandboxLiquidity(adminId: string, enabled: boolean) {
    const status = await this.sandboxLiquidity.setEnabled(enabled);
    await this.audit.record({
      actorId: adminId,
      action: enabled ? 'ADMIN_SANDBOX_LIQUIDITY_ENABLED' : 'ADMIN_SANDBOX_LIQUIDITY_DISABLED',
      targetType: 'SYSTEM',
      severity: AuditSeverity.INFO,
      details: status,
    });
    return status;
  }
}
