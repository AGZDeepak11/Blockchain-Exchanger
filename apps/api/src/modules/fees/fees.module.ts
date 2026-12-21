import { Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { cmpDec, mulDec, quantizeDown } from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class FeesService {
  constructor(private readonly prisma: PrismaService) {}

  async getEffectiveFeeRates(
    userId: string,
    tradingPairId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{
    makerFeeRate: string;
    takerFeeRate: string;
  }> {
    const db = tx ?? this.prisma;
    const [pair, user] = await Promise.all([
      db.tradingPair.findUniqueOrThrow({ where: { id: tradingPairId } }),
      db.user.findUnique({
        where: { id: userId },
        include: { feeTier: true },
      }),
    ]);

    const pairMaker = pair.makerFeeRate.toFixed();
    const pairTaker = pair.takerFeeRate.toFixed();
    const tierMaker = user?.feeTier?.makerFeeRate.toFixed();
    const tierTaker = user?.feeTier?.takerFeeRate.toFixed();

    return {
      makerFeeRate: tierMaker && cmpDec(tierMaker, pairMaker) < 0 ? tierMaker : pairMaker,
      takerFeeRate: tierTaker && cmpDec(tierTaker, pairTaker) < 0 ? tierTaker : pairTaker,
    };
  }

  calculateFee(amount: string, rate: string, step = '0.00000001'): string {
    const raw = mulDec(amount, rate);
    return quantizeDown(raw, step);
  }
}

@Module({
  providers: [FeesService],
  exports: [FeesService],
})
export class FeesModule {}
