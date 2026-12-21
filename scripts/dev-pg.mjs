import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const dataDir = resolve(process.cwd(), '.data', 'pgdata');
mkdirSync(dataDir, { recursive: true });

const port = Number(process.env.PG_DEV_PORT ?? 5432);
const host = process.env.PG_DEV_HOST ?? '127.0.0.1';

const db = await PGlite.create({
  dataDir,
});

// Ensure default roles/database metadata work smoothly for Prisma introspection/migrations
await db.exec(`
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'visionx') THEN
      CREATE ROLE visionx WITH SUPERUSER LOGIN PASSWORD 'visionx_dev_password';
    END IF;
  END
  $$;
`);

const server = new PGLiteSocketServer({
  db,
  host,
  port,
  maxConnections: 20,
});

await server.start();
console.log(`[VISIONX DEV-PG] Embedded PostgreSQL wire server listening on ${host}:${port} (dataDir=${dataDir})`);

const shutdown = async () => {
  console.log('[VISIONX DEV-PG] Shutting down...');
  await server.stop();
  await db.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
