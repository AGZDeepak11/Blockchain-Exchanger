import { z } from 'zod';
import { ExchangeEnvironment, ServiceHealthState } from '../enums.js';

export const DependencyStatusSchema = z.object({
  status: z.nativeEnum(ServiceHealthState),
  latencyMs: z.number().nonnegative().nullable(),
  detail: z.string().optional(),
});

export const SystemHealthResponseSchema = z.object({
  service: z.string(),
  version: z.string(),
  environment: z.nativeEnum(ExchangeEnvironment),
  simulationBanner: z.string(),
  timestamp: z.string().datetime(),
  overallStatus: z.nativeEnum(ServiceHealthState),
  dependencies: z.object({
    postgresql: DependencyStatusSchema,
    redis: DependencyStatusSchema,
  }),
  modules: z.array(z.string()),
});

export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;
export type SystemHealthResponse = z.infer<typeof SystemHealthResponseSchema>;
