import 'dotenv/config';
import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;

/**
 * Pool abstraction. Two backends:
 *  - pg.Pool          when DATABASE_URL is a normal Postgres URL (Neon, local, etc.)
 *  - PGlitePool       when DATABASE_URL === 'pglite://embedded' (zero-dependency dev mode)
 *
 * Both expose: query(text, params), connect() -> client{query, release}, end().
 */

interface QueryResult { rows: any[]; rowCount: number | null }
type QueryFn = (text: string, params?: any[]) => Promise<QueryResult>;

class PglitePool {
  private db: any;
  private mutex: Promise<void> = Promise.resolve();
  private dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
  }

  private async getDb() {
    if (!this.db) {
      const { PGlite } = await import('@electric-sql/pglite');
      this.db = new PGlite(this.dataDir);
      await this.db.query('select 1');
    }
    return this.db;
  }

  private async rawQuery(text: string, params?: any[]): Promise<QueryResult> {
    const db = await this.getDb();
    const norm = (r: any): QueryResult => {
      const rows = r?.rows ?? [];
      // PGlite reports affectedRows=0 for SELECTs; prefer row count when present.
      const rowCount = rows.length > 0 ? rows.length : (r?.affectedRows ?? null);
      return { rows, rowCount };
    };
    if (params && params.length) {
      return norm(await db.query(text, params));
    }
    // multi-statement / no params: use exec which returns array of results
    const results = await db.exec(text);
    const last = Array.isArray(results) ? results[results.length - 1] : results;
    return norm(last);
  }

  /** Serialize all access — PGlite is single-connection. */
  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.mutex;
    let release!: () => void;
    this.mutex = new Promise<void>(r => (release = r));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  query: QueryFn = (text, params) => this.withLock(() => this.rawQuery(text, params));

  async connect() {
    // Acquire the global lock; client.release() frees it.
    const prev = this.mutex;
    let release!: () => void;
    this.mutex = new Promise<void>(r => (release = r));
    await prev;
    let released = false;
    const doRelease = () => { if (!released) { released = true; release(); } };
    return {
      query: (text: string, params?: any[]) => this.rawQuery(text, params),
      release: doRelease,
    };
  }

  async end() {
    if (this.db) { const d = this.db; this.db = null; await d.close(); }
  }
}

function createPool(): any {
  const url = process.env.DATABASE_URL || '';
  if (url.startsWith('pglite://')) {
    const dir = join(
      dirname(fileURLToPath(import.meta.url)), '..', '.pglite-data');
    return new PglitePool(dir);
  }
  return new Pool({
    connectionString: url || undefined,
    ssl: url.includes('neon.tech') || process.env.PGSSL === 'require'
      ? { rejectUnauthorized: false }
      : undefined,
    max: 10,
  });
}

export const pool = createPool();

export type DbClient = any;
export type Queryable = { query: QueryFn } | any;

export async function query<T = any>(text: string, params?: any[]): Promise<T[]> {
  const res = await pool.query(text, params);
  return res.rows as T[];
}

export async function one<T = any>(text: string, params?: any[]): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`create table if not exists schema_migrations (
      name text primary key, applied_at timestamptz not null default now())`);
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
    const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
    for (const file of files) {
      const done = await client.query('select 1 from schema_migrations where name=$1', [file]);
      if (done.rowCount) continue;
      const sql = await readFile(join(dir, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations(name) values($1)', [file]);
        await client.query('commit');
        console.log(`applied ${file}`);
      } catch (e) {
        await client.query('rollback');
        throw e;
      }
    }
  } finally {
    client.release();
  }
}

/** Run fn inside a transaction; commits on success, rolls back on error. */
export async function tx<T>(fn: (c: any) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
