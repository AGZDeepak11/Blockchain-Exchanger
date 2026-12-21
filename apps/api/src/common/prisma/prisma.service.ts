import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ServiceHealthState } from '@visionx/shared';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log('Connected to PostgreSQL primary store');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown connection error';
      this.logger.warn(
        `PostgreSQL unavailable at startup (${message}). Health endpoint will report DOWN until PostgreSQL is started.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async checkHealth(): Promise<{ status: ServiceHealthState; latencyMs: number | null; detail?: string }> {
    const started = performance.now();
    try {
      await this.$queryRaw`SELECT 1`;
      return {
        status: ServiceHealthState.UP,
        latencyMs: Math.round(performance.now() - started),
      };
    } catch (error) {
      return {
        status: ServiceHealthState.DOWN,
        latencyMs: null,
        detail: error instanceof Error ? error.message : 'PostgreSQL connection failed',
      };
    }
  }
}
