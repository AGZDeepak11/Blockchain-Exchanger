import mongoose from 'mongoose';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import { env } from './environment.js';
import { logger } from '../utils/logger.js';

let embeddedReplSet = null;
let embeddedStandalone = null;
let connectionMode = 'disconnected';
let transactionsSupported = false;

async function detectReplicaSetSupport() {
  try {
    const admin = mongoose.connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    return Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    return false;
  }
}

export async function connectDatabase(overrideUri) {
  const targetUri = overrideUri || env.mongodbUri;

  if (mongoose.connection.readyState === 1) {
    return getDatabaseHealth();
  }

  try {
    await mongoose.connect(targetUri, {
      serverSelectionTimeoutMS: 2500,
    });
    transactionsSupported = await detectReplicaSetSupport();
    connectionMode = targetUri.includes('mongodb+srv') ? 'mongodb_atlas' : 'mongodb_external';
    logger.info(`Connected to MongoDB (${connectionMode}, tx=${transactionsSupported})`);
    return getDatabaseHealth();
  } catch (err) {
    const isLocalHostUri =
      targetUri.includes('127.0.0.1') || targetUri.includes('localhost');
    const canEmbed =
      env.nodeEnv !== 'production' &&
      env.useEmbeddedMongo !== 'false' &&
      isLocalHostUri;

    if (!canEmbed) {
      logger.error('MongoDB connection failed', { error: err.message });
      throw err;
    }

    logger.warn(
      'External local MongoDB unreachable on 127.0.0.1:27017; starting embedded MongoDB Replica Set for local development/testing.',
    );

    try {
      embeddedReplSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      const uri = embeddedReplSet.getUri('crypto_exchange');
      await mongoose.connect(uri);
      transactionsSupported = true;
      connectionMode = 'mongodb_embedded_replset';
      logger.info('Connected to embedded MongoDB Replica Set (ACID transactions enabled)');
      return getDatabaseHealth();
    } catch (replErr) {
      logger.warn('Embedded replset fallback to single embedded MongoDB instance', {
        error: replErr.message,
      });
      embeddedStandalone = await MongoMemoryServer.create();
      const uri = embeddedStandalone.getUri('crypto_exchange');
      await mongoose.connect(uri);
      transactionsSupported = false;
      connectionMode = 'mongodb_embedded_standalone';
      logger.info('Connected to embedded standalone MongoDB');
      return getDatabaseHealth();
    }
  }
}

export async function runWithDbTransaction(work) {
  if (!transactionsSupported) {
    return work(null);
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function getDatabaseHealth() {
  const readyState = mongoose.connection.readyState;
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    connected: readyState === 1,
    state: states[readyState] || 'unknown',
    mode: connectionMode,
    transactionsSupported,
    host: mongoose.connection.host || null,
    name: mongoose.connection.name || null,
  };
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (embeddedReplSet) {
    await embeddedReplSet.stop();
    embeddedReplSet = null;
  }
  if (embeddedStandalone) {
    await embeddedStandalone.stop();
    embeddedStandalone = null;
  }
  connectionMode = 'disconnected';
  transactionsSupported = false;
}
