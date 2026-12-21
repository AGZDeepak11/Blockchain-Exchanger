import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SimulatedDepositSchema, SimulatedWithdrawalSchema } from '@visionx/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser, RequestUser } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/auth.guards';
import { LedgerService } from '../ledger/ledger.module';
import { WalletsService } from './wallets.service';

@ApiTags('Simulated Wallets & Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('wallets')
export class WalletsController {
  constructor(
    private readonly walletsService: WalletsService,
    private readonly ledgerService: LedgerService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get authenticated user simulated wallet balances' })
  getBalances(@CurrentUser() user: RequestUser) {
    return this.walletsService.getUserWallets(user.userId);
  }

  @Get('hot-wallet')
  @ApiOperation({ summary: 'Get hot wallet custody overview, addresses, and reserve parity' })
  getHotWalletOverview(@CurrentUser() user: RequestUser) {
    return this.walletsService.getHotWalletOverview(user.userId);
  }

  @Post('simulated-deposit')
  @ApiOperation({ summary: 'Credit simulated funds via balanced double-entry ledger transaction' })
  simulateDeposit(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(SimulatedDepositSchema))
    body: {
      assetSymbol: string;
      amount: string;
      referenceNote?: string;
      idempotencyKey?: string;
    },
  ) {
    return this.walletsService.simulateDeposit(user.userId, body);
  }

  @Post('simulated-withdrawal')
  @ApiOperation({ summary: 'Debit simulated funds via balanced double-entry ledger transaction' })
  simulateWithdrawal(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(SimulatedWithdrawalSchema))
    body: {
      assetSymbol: string;
      amount: string;
      destinationLabel: string;
      idempotencyKey?: string;
    },
  ) {
    return this.walletsService.simulateWithdrawal(user.userId, body);
  }

  @Get('transfers')
  @ApiOperation({ summary: 'Get simulated deposit and withdrawal history' })
  getTransfers(@CurrentUser() user: RequestUser) {
    return this.walletsService.getTransferHistory(user.userId);
  }

  @Get('ledger')
  @ApiOperation({ summary: 'Get double-entry ledger entries for authenticated user' })
  getLedger(@CurrentUser() user: RequestUser, @Query('limit') limit?: string) {
    return this.ledgerService.listUserLedgerEntries(user.userId, Number(limit) || 100);
  }

  @Get('portfolio')
  @ApiOperation({ summary: 'Get portfolio valuation, asset allocation, and P&L' })
  getPortfolio(@CurrentUser() user: RequestUser) {
    return this.walletsService.getPortfolioSummary(user.userId);
  }
}
