import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { RiskModule } from '../risk/risk.module';
import { TradingPairsModule } from '../trading-pairs/trading-pairs.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { SandboxLiquidityService } from './sandbox-liquidity.service';

@Module({
  imports: [TradingPairsModule, RiskModule, OrdersModule],
  controllers: [AdminController],
  providers: [AdminService, SandboxLiquidityService],
  exports: [AdminService, SandboxLiquidityService],
})
export class AdminModule {}
