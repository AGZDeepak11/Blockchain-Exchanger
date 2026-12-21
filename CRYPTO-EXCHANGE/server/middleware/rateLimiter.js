import rateLimit from 'express-rate-limit';
import { env } from '../config/environment.js';

const isTest = env.nodeEnv === 'test';

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 5000 : 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests, please wait a moment and try again.',
  },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 2000 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'AUTH_RATE_LIMIT_EXCEEDED',
    message: 'Too many authentication attempts. Please try again later.',
  },
});
