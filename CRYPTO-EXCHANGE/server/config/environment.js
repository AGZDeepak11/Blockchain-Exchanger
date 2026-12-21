import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const rawEnv = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/crypto_exchange',
  jwtSecret: process.env.JWT_SECRET || '',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  marketDataApiKey: process.env.MARKET_DATA_API_KEY || '',
  useEmbeddedMongo: process.env.USE_EMBEDDED_MONGODB || 'auto',
  initialPaperUsdt: process.env.INITIAL_PAPER_USDT || '0',
};

export function validateEnvironment() {
  const errors = [];

  if (!Number.isInteger(rawEnv.port) || rawEnv.port < 1 || rawEnv.port > 65535) {
    errors.push('PORT must be a valid TCP port (1-65535).');
  }
  if (!rawEnv.mongodbUri || !/^mongodb(\+srv)?:\/\//.test(rawEnv.mongodbUri)) {
    errors.push('MONGODB_URI must be a valid mongodb:// or mongodb+srv:// connection string.');
  }
  if (!rawEnv.jwtSecret || rawEnv.jwtSecret.length < 16) {
    errors.push('JWT_SECRET must be set and at least 16 characters long.');
  }
  if (rawEnv.nodeEnv === 'production' && rawEnv.jwtSecret.includes('replace_with_')) {
    errors.push('JWT_SECRET must be changed from placeholder in production.');
  }
  if (!rawEnv.clientUrl) {
    errors.push('CLIENT_URL is required for CORS configuration.');
  }
  const parsedPaper = Number(rawEnv.initialPaperUsdt);
  if (!Number.isFinite(parsedPaper) || parsedPaper < 0) {
    errors.push('INITIAL_PAPER_USDT must be a non-negative finite number.');
  }

  if (errors.length > 0) {
    throw new Error(`Environment validation failed:\n- ${errors.join('\n- ')}`);
  }

  return env;
}

const configuredOrigins = rawEnv.clientUrl
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Automatically allow matching localhost <-> 127.0.0.1 origins in non-production environments
const expandedOrigins = new Set(configuredOrigins);
if (rawEnv.nodeEnv !== 'production') {
  for (const origin of configuredOrigins) {
    if (origin.includes('localhost')) {
      expandedOrigins.add(origin.replace('localhost', '127.0.0.1'));
    }
    if (origin.includes('127.0.0.1')) {
      expandedOrigins.add(origin.replace('127.0.0.1', 'localhost'));
    }
  }
}

export const env = {
  ...rawEnv,
  allowedOrigins: Array.from(expandedOrigins),
};
