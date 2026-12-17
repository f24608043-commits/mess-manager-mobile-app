import 'dotenv/config';

/**
 * Entry point for all server modes.
 * If DATABASE_URL is not set, uses an embedded Postgres (PGlite) persisted
 * under server/.pglite-data — zero external services for development.
 * Set DATABASE_URL to a Neon/Postgres URL for real deployments.
 */
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'pglite://embedded';
  console.log('[dev] no DATABASE_URL — using embedded Postgres (PGlite) at server/.pglite-data');
}

const mode = process.argv[2] ?? 'dev';
if (mode === 'migrate') {
  await import('./migrate.js');
  const { pool } = await import('./db.js');
  await pool.end();
  process.exit(0);
} else if (mode === 'seed') {
  await import('./seed.js');
  process.exit(0);
} else {
  await import('./index.js'); // long-running server
}
