import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ExchangeEnvironment,
  ServiceHealthState,
  SystemHealthResponse,
} from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';

export const REGISTERED_EXCHANGE_MODULES = [
  'auth',
  'users',
  'market-data',
  'trading-pairs',
  'orders',
  'matching-engine',
  'ledger',
  'wallets',
  'fees',
  'risk',
  'notifications',
  'admin',
  'audit',
  'realtime',
  'health',
] as const;

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getSystemHealth(): Promise<SystemHealthResponse> {
    const [postgresql, redis] = await Promise.all([
      this.prisma.checkHealth(),
      this.redis.checkHealth(),
    ]);

    let overallStatus = ServiceHealthState.UP;
    if (postgresql.status === ServiceHealthState.DOWN) {
      overallStatus = ServiceHealthState.DEGRADED;
    } else if (redis.status !== ServiceHealthState.UP) {
      overallStatus = ServiceHealthState.DEGRADED;
    }

    return {
      service: 'visionx-exchange-api',
      version: '0.1.0',
      environment: ExchangeEnvironment.SIMULATION,
      simulationBanner: 'SIMULATION / PAPER TRADING ENVIRONMENT — NO REAL FUNDS OR CUSTODY',
      timestamp: new Date().toISOString(),
      overallStatus,
      dependencies: {
        postgresql,
        redis,
      },
      modules: [...REGISTERED_EXCHANGE_MODULES],
    };
  }
}

@ApiTags('System Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Check API, PostgreSQL, and Redis readiness status' })
  async getHealth(): Promise<SystemHealthResponse> {
    return this.healthService.getSystemHealth();
  }
}

@Module({
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule {}
