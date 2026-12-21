import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { ServiceHealthState } from '@visionx/shared';

interface MemoryCacheEntry {
  value: string;
  expiresAtMs: number | null;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;
  private readonly devFallbackStore = new Map<string, MemoryCacheEntry>();
  private redisAvailable = false;

  constructor(private readonly configService: ConfigService) {
    const redisUrl = this.configService.get<string>('REDIS_URL') ?? 'redis://127.0.0.1:6379';
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    this.client.on('error', () => {
      this.redisAvailable = false;
    });
    this.client.on('ready', () => {
      this.redisAvailable = true;
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.connect();
      await this.client.ping();
      this.redisAvailable = true;
      this.logger.log('Connected to Redis transient store');
    } catch (error) {
      this.redisAvailable = false;
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `Redis unavailable (${message}). Using IN_MEMORY_DEV_FALLBACK for transient cache/tokens only (never financial balances).`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  getClient(): Redis {
    return this.client;
  }

  async setTransient(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (this.redisAvailable && this.client.status === 'ready') {
      if (ttlSeconds && ttlSeconds > 0) {
        await this.client.set(key, value, 'EX', ttlSeconds);
      } else {
        await this.client.set(key, value);
      }
      return;
    }
    this.devFallbackStore.set(key, {
      value,
      expiresAtMs: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
    });
  }

  async getTransient(key: string): Promise<string | null> {
    if (this.redisAvailable && this.client.status === 'ready') {
      return this.client.get(key);
    }
    const entry = this.devFallbackStore.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs !== null && Date.now() > entry.expiresAtMs) {
      this.devFallbackStore.delete(key);
      return null;
    }
    return entry.value;
  }

  async deleteTransient(key: string): Promise<void> {
    if (this.redisAvailable && this.client.status === 'ready') {
      await this.client.del(key);
      return;
    }
    this.devFallbackStore.delete(key);
  }

  async checkHealth(): Promise<{ status: ServiceHealthState; latencyMs: number | null; detail?: string }> {
    const started = performance.now();
    try {
      if (this.client.status !== 'ready') {
        await this.client.connect();
      }
      const pong = await this.client.ping();
      this.redisAvailable = pong === 'PONG';
      return {
        status: this.redisAvailable ? ServiceHealthState.UP : ServiceHealthState.DEGRADED,
        latencyMs: Math.round(performance.now() - started),
      };
    } catch {
      this.redisAvailable = false;
      return {
        status: ServiceHealthState.DOWN,
        latencyMs: null,
        detail: 'Redis offline (transient cache using in-memory dev fallback)',
      };
    }
  }
}
