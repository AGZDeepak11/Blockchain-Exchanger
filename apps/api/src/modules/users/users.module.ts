import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { KycStatus } from '@prisma/client';
import { RoleType, SubmitKycSchema } from '@visionx/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { CurrentUser, RequestUser } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/auth.guards';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        feeTier: true,
        _count: { select: { passkeys: true } },
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      id: user.id,
      email: user.email,
      username: user.username,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      twoFactorEnabled: user.twoFactorEnabled,
      passkeyCount: user._count.passkeys,
      isSimulatedAccount: user.isSimulatedAccount,
      roles: user.roles.map((r) => r.role as unknown as RoleType),
      kycStatus: user.kycRecords[0]?.status ?? KycStatus.NOT_STARTED,
      kycRecord: user.kycRecords[0] ?? null,
      feeTier: user.feeTier
        ? {
            name: user.feeTier.name,
            makerFeeRate: user.feeTier.makerFeeRate.toFixed(),
            takerFeeRate: user.feeTier.takerFeeRate.toFixed(),
          }
        : null,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    return sessions.map((s) => ({
      id: s.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string) {
    const updated = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (updated.count === 0) {
      throw new NotFoundException('Active session not found');
    }

    await this.auditService.record({
      actorId: userId,
      action: 'SESSION_REVOKED',
      targetType: 'SESSION',
      targetId: sessionId,
    });

    return { revoked: true };
  }

  async submitKyc(
    userId: string,
    input: {
      fullName: string;
      countryCode: string;
      documentType: 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE';
      documentRef: string;
    },
  ) {
    const record = await this.prisma.kycRecord.create({
      data: {
        userId,
        status: KycStatus.PENDING,
        level: 1,
        fullName: input.fullName.trim(),
        countryCode: input.countryCode.trim().toUpperCase(),
        documentType: input.documentType,
        documentRef: input.documentRef.trim(),
      },
    });

    await this.auditService.record({
      actorId: userId,
      action: 'KYC_SUBMITTED',
      targetType: 'KYC_RECORD',
      targetId: record.id,
      details: { countryCode: record.countryCode, documentType: record.documentType },
    });

    return record;
  }

  async getWatchlist(userId: string): Promise<string[]> {
    const rows = await this.prisma.watchlist.findMany({
      where: { userId },
      include: { tradingPair: { select: { symbol: true } } },
    });
    return rows.map((r) => r.tradingPair.symbol);
  }

  async toggleWatchlist(userId: string, symbol: string): Promise<{ symbol: string; watchlisted: boolean }> {
    const pair = await this.prisma.tradingPair.findUnique({ where: { symbol } });
    if (!pair) {
      throw new NotFoundException(`Trading pair ${symbol} not found`);
    }

    const existing = await this.prisma.watchlist.findUnique({
      where: { userId_tradingPairId: { userId, tradingPairId: pair.id } },
    });

    if (existing) {
      await this.prisma.watchlist.delete({ where: { id: existing.id } });
      return { symbol, watchlisted: false };
    }

    await this.prisma.watchlist.create({
      data: { userId, tradingPairId: pair.id },
    });
    return { symbol, watchlisted: true };
  }
}

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile, KYC status, roles, and fee tier' })
  getMe(@CurrentUser() user: RequestUser) {
    return this.usersService.getProfile(user.userId);
  }

  @Get('me/sessions')
  @ApiOperation({ summary: 'List active authenticated sessions' })
  listSessions(@CurrentUser() user: RequestUser) {
    return this.usersService.listSessions(user.userId, user.sessionId);
  }

  @Delete('me/sessions/:id')
  @ApiOperation({ summary: 'Revoke an active session' })
  revokeSession(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.usersService.revokeSession(user.userId, id);
  }

  @Post('me/kyc')
  @ApiOperation({ summary: 'Submit simulated KYC verification details for admin review' })
  submitKyc(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(SubmitKycSchema))
    body: {
      fullName: string;
      countryCode: string;
      documentType: 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE';
      documentRef: string;
    },
  ) {
    return this.usersService.submitKyc(user.userId, body);
  }

  @Get('me/watchlist')
  @ApiOperation({ summary: 'Get watchlisted trading pair symbols' })
  getWatchlist(@CurrentUser() user: RequestUser) {
    return this.usersService.getWatchlist(user.userId);
  }

  @Post('me/watchlist/:base/:quote')
  @ApiOperation({ summary: 'Toggle a trading pair on user watchlist' })
  toggleWatchlist(
    @CurrentUser() user: RequestUser,
    @Param('base') base: string,
    @Param('quote') quote: string,
  ) {
    return this.usersService.toggleWatchlist(user.userId, `${base.toUpperCase()}/${quote.toUpperCase()}`);
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
