import { describe, expect, it } from 'vitest';
import { ExchangeEnvironment, ServiceHealthState } from '@visionx/shared';
import { HealthService, REGISTERED_EXCHANGE_MODULES } from './health.module';

describe('HealthService', () => {
  it('reports UP when PostgreSQL and Redis are both healthy', async () => {
    const prismaMock = {
      checkHealth: async () => ({ status: ServiceHealthState.UP, latencyMs: 2 }),
    } as never;
    const redisMock = {
      checkHealth: async () => ({ status: ServiceHealthState.UP, latencyMs: 1 }),
    } as never;

    const service = new HealthService(prismaMock, redisMock);
    const result = await service.getSystemHealth();

    expect(result.overallStatus).toBe(ServiceHealthState.UP);
    expect(result.environment).toBe(ExchangeEnvironment.SIMULATION);
    expect(result.dependencies.postgresql.status).toBe(ServiceHealthState.UP);
    expect(result.dependencies.redis.status).toBe(ServiceHealthState.UP);
    expect(result.modules).toEqual([...REGISTERED_EXCHANGE_MODULES]);
  });

  it('reports DEGRADED when PostgreSQL is unavailable', async () => {
    const prismaMock = {
      checkHealth: async () => ({
        status: ServiceHealthState.DOWN,
        latencyMs: null,
        detail: 'Connection refused',
      }),
    } as never;
    const redisMock = {
      checkHealth: async () => ({ status: ServiceHealthState.UP, latencyMs: 1 }),
    } as never;

    const service = new HealthService(prismaMock, redisMock);
    const result = await service.getSystemHealth();

    expect(result.overallStatus).toBe(ServiceHealthState.DEGRADED);
    expect(result.dependencies.postgresql.status).toBe(ServiceHealthState.DOWN);
  });
});
