import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PairStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class TradingPairsService {
  constructor(private readonly prisma: PrismaService) {}

  async listAssets() {
    const assets = await this.prisma.asset.findMany({
      where: { isActive: true },
      orderBy: { symbol: 'asc' },
    });

    return assets.map((a) => ({
      id: a.id,
      symbol: a.symbol,
      name: a.name,
      assetType: a.assetType,
      decimals: a.decimals,
      isActive: a.isActive,
      depositEnabled: a.depositEnabled,
      withdrawalEnabled: a.withdrawalEnabled,
      minSimulatedDeposit: a.minSimulatedDeposit.toFixed(),
      minSimulatedWithdraw: a.minSimulatedWithdraw.toFixed(),
    }));
  }

  async listTradingPairs(includeHalted = false) {
    const pairs = await this.prisma.tradingPair.findMany({
      where: includeHalted ? {} : { status: { in: [PairStatus.ACTIVE, PairStatus.HALTED] } },
      include: {
        baseAsset: { select: { symbol: true } },
        quoteAsset: { select: { symbol: true } },
      },
      orderBy: { symbol: 'asc' },
    });

    return pairs.map((p) => ({
      id: p.id,
      symbol: p.symbol,
      baseSymbol: p.baseAsset.symbol,
      quoteSymbol: p.quoteAsset.symbol,
      status: p.status,
      basePrecision: p.basePrecision,
      quotePrecision: p.quotePrecision,
      tickSize: p.tickSize.toFixed(),
      stepSize: p.stepSize.toFixed(),
      minOrderQty: p.minOrderQty.toFixed(),
      maxOrderQty: p.maxOrderQty.toFixed(),
      minNotional: p.minNotional.toFixed(),
      makerFeeRate: p.makerFeeRate.toFixed(),
      takerFeeRate: p.takerFeeRate.toFixed(),
    }));
  }
}

@ApiTags('Trading Pairs & Assets')
@Controller('trading-pairs')
export class TradingPairsController {
  constructor(private readonly tradingPairsService: TradingPairsService) {}

  @Get()
  @ApiOperation({ summary: 'List supported spot trading pairs and order rules' })
  listPairs() {
    return this.tradingPairsService.listTradingPairs(false);
  }

  @Get('assets')
  @ApiOperation({ summary: 'List supported simulated assets' })
  listAssets() {
    return this.tradingPairsService.listAssets();
  }
}

@Module({
  controllers: [TradingPairsController],
  providers: [TradingPairsService],
  exports: [TradingPairsService],
})
export class TradingPairsModule {}
