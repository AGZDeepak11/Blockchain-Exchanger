import { BadRequestException, Injectable, Module } from '@nestjs/common';
import { AuditSeverity, PairStatus } from '@prisma/client';
import { OrderType, cmpDec, dec, isPositiveDec, mulDec } from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';

@Injectable()
export class RiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private isMultipleOf(value: string, step: string): boolean {
    const remainder = dec(value).mod(dec(step));
    return remainder.isZero();
  }

  async validateOrderPlacement(params: {
    userId: string;
    symbol: string;
    type: OrderType;
    price?: string;
    stopPrice?: string;
    quantity: string;
  }) {
    const pair = await this.prisma.tradingPair.findUnique({
      where: { symbol: params.symbol.toUpperCase() },
      include: { baseAsset: true, quoteAsset: true },
    });

    if (!pair) {
      throw new BadRequestException({
        code: 'UNKNOWN_TRADING_PAIR',
        message: `Trading pair ${params.symbol} does not exist`,
      });
    }

    if (pair.status !== PairStatus.ACTIVE) {
      throw new BadRequestException({
        code: 'TRADING_PAIR_HALTED',
        message: `Trading on ${pair.symbol} is currently ${pair.status}`,
      });
    }

    if (!isPositiveDec(params.quantity)) {
      throw new BadRequestException({
        code: 'INVALID_QUANTITY',
        message: 'Order quantity must be positive',
      });
    }

    const stepSize = pair.stepSize.toFixed();
    if (!this.isMultipleOf(params.quantity, stepSize)) {
      throw new BadRequestException({
        code: 'INVALID_STEP_SIZE',
        message: `Quantity must be a multiple of step size ${stepSize}`,
      });
    }

    if (cmpDec(params.quantity, pair.minOrderQty.toFixed()) < 0) {
      throw new BadRequestException({
        code: 'BELOW_MIN_QUANTITY',
        message: `Minimum order quantity for ${pair.symbol} is ${pair.minOrderQty.toFixed()}`,
      });
    }

    if (cmpDec(params.quantity, pair.maxOrderQty.toFixed()) > 0) {
      await this.audit.record({
        actorId: params.userId,
        action: 'RISK_MAX_QTY_BREACH',
        targetType: 'TRADING_PAIR',
        targetId: pair.id,
        severity: AuditSeverity.WARNING,
        details: { symbol: pair.symbol, quantity: params.quantity },
      });
      throw new BadRequestException({
        code: 'ABOVE_MAX_QUANTITY',
        message: `Maximum order quantity for ${pair.symbol} is ${pair.maxOrderQty.toFixed()}`,
      });
    }

    if (params.type === OrderType.LIMIT || params.type === OrderType.STOP_LIMIT) {
      if (params.type === OrderType.STOP_LIMIT) {
        if (!params.stopPrice || !isPositiveDec(params.stopPrice)) {
          throw new BadRequestException({
            code: 'INVALID_STOP_PRICE',
            message: 'Stop-limit order requires a positive stop price',
          });
        }
        const tickSize = pair.tickSize.toFixed();
        if (!this.isMultipleOf(params.stopPrice, tickSize)) {
          throw new BadRequestException({
            code: 'INVALID_STOP_TICK_SIZE',
            message: `Stop price must be a multiple of tick size ${tickSize}`,
          });
        }
      }

      if (!params.price || !isPositiveDec(params.price)) {
        throw new BadRequestException({
          code: 'INVALID_PRICE',
          message:
            params.type === OrderType.STOP_LIMIT
              ? 'Stop-limit order requires a positive limit price'
              : 'Limit order requires a positive price',
        });
      }

      const tickSize = pair.tickSize.toFixed();
      if (!this.isMultipleOf(params.price, tickSize)) {
        throw new BadRequestException({
          code: 'INVALID_TICK_SIZE',
          message: `Price must be a multiple of tick size ${tickSize}`,
        });
      }

      const notional = mulDec(params.price, params.quantity);
      if (cmpDec(notional, pair.minNotional.toFixed()) < 0) {
        throw new BadRequestException({
          code: 'BELOW_MIN_NOTIONAL',
          message: `Order notional value (${notional} ${pair.quoteAsset.symbol}) must be at least ${pair.minNotional.toFixed()}`,
        });
      }
    }

    return pair;
  }

  async listRecentRiskAlerts(limit = 50) {
    return this.prisma.auditLog.findMany({
      where: {
        severity: { in: [AuditSeverity.WARNING, AuditSeverity.CRITICAL] },
      },
      include: {
        actor: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }
}

@Module({
  providers: [RiskService],
  exports: [RiskService],
})
export class RiskModule {}
