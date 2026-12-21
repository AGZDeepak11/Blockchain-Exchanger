import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditSeverity, KycStatus, PairStatus, UserStatus } from '@prisma/client';
import { RoleType } from '@visionx/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser, RequestUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { TradingPairsService } from '../trading-pairs/trading-pairs.module';
import { AdminService } from './admin.service';

const UpdateUserStatusSchema = z.object({
  status: z.nativeEnum(UserStatus),
  reason: z.string().max(255).optional(),
});

const ReviewKycSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().max(255).optional(),
});

const UpdatePairSchema = z.object({
  status: z.nativeEnum(PairStatus).optional(),
  makerFeeRate: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  takerFeeRate: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  minOrderQty: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  maxOrderQty: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  minNotional: z.string().regex(/^\d+(\.\d+)?$/).optional(),
});

const UpdateAssetSchema = z.object({
  depositEnabled: z.boolean().optional(),
  withdrawalEnabled: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const ToggleLiquiditySchema = z.object({
  enabled: z.boolean(),
});

@ApiTags('Administrative Control Center')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
  RoleType.ADMIN,
  RoleType.SUPER_ADMIN,
  RoleType.RISK_OFFICER,
  RoleType.COMPLIANCE_OFFICER,
)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly tradingPairsService: TradingPairsService,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get platform analytics, fee balances, and reconciliation status' })
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get('users')
  @ApiOperation({ summary: 'List users, balances, roles, and KYC statuses' })
  listUsers(@Query('search') search?: string) {
    return this.adminService.listUsers(search);
  }

  @Patch('users/:id/status')
  @Roles(RoleType.ADMIN, RoleType.SUPER_ADMIN)
  @ApiOperation({ summary: 'Update user status (ACTIVE, SUSPENDED, LOCKED)' })
  updateUserStatus(
    @CurrentUser() admin: RequestUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateUserStatusSchema))
    body: { status: UserStatus; reason?: string },
  ) {
    return this.adminService.updateUserStatus(admin.userId, id, body.status, body.reason);
  }

  @Get('kyc')
  @ApiOperation({ summary: 'List KYC records for compliance review' })
  listKyc(@Query('status') status?: KycStatus) {
    return this.adminService.listKycRecords(status);
  }

  @Patch('kyc/:id')
  @Roles(RoleType.ADMIN, RoleType.SUPER_ADMIN, RoleType.COMPLIANCE_OFFICER)
  @ApiOperation({ summary: 'Approve or reject a KYC submission' })
  reviewKyc(
    @CurrentUser() admin: RequestUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ReviewKycSchema))
    body: { decision: 'APPROVED' | 'REJECTED'; rejectionReason?: string },
  ) {
    return this.adminService.reviewKyc(admin.userId, id, body.decision, body.rejectionReason);
  }

  @Get('pairs')
  @ApiOperation({ summary: 'List all trading pairs including halted ones' })
  listPairs() {
    return this.tradingPairsService.listTradingPairs(true);
  }

  @Patch('pairs/:id')
  @Roles(RoleType.ADMIN, RoleType.SUPER_ADMIN)
  @ApiOperation({ summary: 'Update trading pair status, limits, or fee rates' })
  updatePair(
    @CurrentUser() admin: RequestUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdatePairSchema))
    body: {
      status?: PairStatus;
      makerFeeRate?: string;
      takerFeeRate?: string;
      minOrderQty?: string;
      maxOrderQty?: string;
      minNotional?: string;
    },
  ) {
    return this.adminService.updateTradingPair(admin.userId, id, body);
  }

  @Get('assets')
  @ApiOperation({ summary: 'List configured exchange assets' })
  listAssets() {
    return this.tradingPairsService.listAssets();
  }

  @Patch('assets/:id')
  @Roles(RoleType.ADMIN, RoleType.SUPER_ADMIN)
  @ApiOperation({ summary: 'Toggle simulated deposit/withdrawal/active flags on asset' })
  updateAsset(
    @CurrentUser() admin: RequestUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateAssetSchema))
    body: { depositEnabled?: boolean; withdrawalEnabled?: boolean; isActive?: boolean },
  ) {
    return this.adminService.updateAsset(admin.userId, id, body);
  }

  @Get('orders')
  @ApiOperation({ summary: 'Monitor recent orders across all users' })
  listOrders() {
    return this.adminService.listRecentOrders();
  }

  @Get('trades')
  @ApiOperation({ summary: 'Monitor recent executed trades across all users' })
  listTrades() {
    return this.adminService.listRecentTrades();
  }

  @Get('transfers')
  @ApiOperation({ summary: 'Monitor simulated deposits and withdrawals' })
  listTransfers() {
    return this.adminService.listSimulatedTransfers();
  }

  @Get('risk-alerts')
  @ApiOperation({ summary: 'List warning and critical risk/security events' })
  listRiskAlerts() {
    return this.adminService.getRiskAlerts();
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Query immutable platform audit logs' })
  listAuditLogs(
    @Query('action') action?: string,
    @Query('severity') severity?: AuditSeverity,
  ) {
    return this.adminService.getAuditLogs(action, severity);
  }

  @Post('reconciliation')
  @ApiOperation({ summary: 'Run full double-entry ledger & wallet balance reconciliation' })
  reconcile() {
    return this.adminService.runReconciliation();
  }

  @Post('sandbox-liquidity')
  @Roles(RoleType.ADMIN, RoleType.SUPER_ADMIN)
  @ApiOperation({ summary: 'Enable or pause the explicitly labeled sandbox liquidity counterparty' })
  toggleLiquidity(
    @CurrentUser() admin: RequestUser,
    @Body(new ZodValidationPipe(ToggleLiquiditySchema)) body: { enabled: boolean },
  ) {
    return this.adminService.toggleSandboxLiquidity(admin.userId, body.enabled);
  }
}
