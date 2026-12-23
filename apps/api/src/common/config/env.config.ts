import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().default('api/v1'),
  DATABASE_URL: z
    .string()
    .default('postgresql://visionx:visionx_dev_password@127.0.0.1:5432/visionx_exchange?schema=public'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('dev-only-change-me-access-secret-min-32-chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('dev-only-change-me-refresh-secret-min-32-chars'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),
  ARGON2_MEMORY_COST: z.coerce.number().int().default(65536),
  ARGON2_TIME_COST: z.coerce.number().int().default(3),
  ARGON2_PARALLELISM: z.coerce.number().int().default(1),
  MARKET_DATA_PROVIDER: z.string().default('binance_public'),
  MARKET_DATA_STALE_THRESHOLD_MS: z.coerce.number().int().default(15000),
  CORS_ORIGINS: z
    .string()
    .default('http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnvConfig(): AppEnv {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const accessWeak =
      env.JWT_ACCESS_SECRET.length < 32 || env.JWT_ACCESS_SECRET.startsWith('dev-only-');
    const refreshWeak =
      env.JWT_REFRESH_SECRET.length < 32 || env.JWT_REFRESH_SECRET.startsWith('dev-only-');
    if (accessWeak || refreshWeak) {
      throw new Error(
        'Production requires strong JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (min 32 chars, non-default).',
      );
    }
  }
  return env;
}
