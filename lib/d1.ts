import mysql, { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';

/**
 * Local MySQL/MariaDB data adapter.
 *
 * This replaced the previous cloud (Neon PostgreSQL) adapter. The exported
 * functions keep the same names/signatures used across the app so existing
 * routes continue to work unchanged.
 *
 * Safety: refuses to connect to any non-local host. There is no cloud
 * fallback by design.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

function readConfig(): DbConfig {
  let host = process.env.DB_HOST;
  let port = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;
  let user = process.env.DB_USER ?? 'root';
  let password = process.env.DB_PASSWORD ?? '';
  let database = process.env.DB_NAME ?? 'stock_inventory_erp';

  const url = process.env.DATABASE_URL;
  if (!host && url) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'mysql:' && parsed.protocol !== 'mariadb:') {
      throw new Error(
        `Unsupported DATABASE_URL protocol "${parsed.protocol}". This build only runs against a local MySQL/MariaDB instance.`
      );
    }
    host = parsed.hostname;
    port = parsed.port ? Number(parsed.port) : 3306;
    user = decodeURIComponent(parsed.username) || user;
    password = decodeURIComponent(parsed.password) || password;
    database = parsed.pathname.replace(/^\//, '') || database;
  }

  host = host ?? '127.0.0.1';

  // Localhost-only by default. A remote host is allowed ONLY with an explicit
  // opt-in (e.g. a deliberate cloud deployment), never silently.
  const allowNonLocal = process.env.ALLOW_NONLOCAL_DB === 'true';
  if (!LOCAL_HOSTS.has(host)) {
    if (!allowNonLocal) {
      throw new Error(
        `Refusing to connect to non-local database host "${host}". This application is configured for localhost only (set ALLOW_NONLOCAL_DB=true only for a deliberate deployment).`
      );
    }
    console.warn(`[db] Connecting to non-local database host "${host}" (ALLOW_NONLOCAL_DB=true).`);
  }

  return { host, port, user, password, database };
}

// One pool per Node process: Next dev instantiates this module many times
// (proxy + each route bundle + HMR), so cache the pool on globalThis.
const globalForPool = globalThis as unknown as { __erpMysqlPool?: Pool };

export function getPool(): Pool {
  if (!globalForPool.__erpMysqlPool) {
    const cfg = readConfig();
    globalForPool.__erpMysqlPool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 5,
      maxIdle: 5,
      idleTimeout: 30000,
      queueLimit: 0,
      charset: 'utf8mb4',
      dateStrings: true,
      // Managed MySQL/TiDB requires TLS; enabled explicitly for cloud deployments.
      ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2' } : undefined,
    });
  }
  return globalForPool.__erpMysqlPool;
}

/** Run a query and return rows (SELECT) or the raw result. */
// Default `any` keeps backwards compatibility with existing call sites;
// new code should pass an explicit row type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function d1Query<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await getPool().query(sql, params);
  return rows as unknown as T[];
}

/** Run a statement and return affected-row metadata. */
export async function d1Run(
  sql: string,
  params: unknown[] = []
): Promise<{ changes: number; last_row_id: number }> {
  const [result] = await getPool().query<ResultSetHeader>(sql, params);
  return { changes: result.affectedRows ?? 0, last_row_id: result.insertId ?? 0 };
}

/** Run several statements sequentially inside one transaction. */
export async function d1Batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const stmt of statements) {
      await conn.query(stmt.sql, stmt.params ?? []);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Execute `fn` inside a single transaction on one checked-out connection.
 * Rolls back on any error. Bounded retry for deadlock/lock-wait errors.
 */
export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>,
  opts: { maxAttempts?: number } = {}
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 3;
  for (let attempt = 1; ; attempt++) {
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try { await conn.rollback(); } catch { /* connection already broken */ }
      const code = (err as { code?: string } | null)?.code;
      const retryable = code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT';
      if (!retryable || attempt >= maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 50 * attempt) + 20 * attempt));
    } finally {
      conn.release();
    }
  }
}
