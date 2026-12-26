import pg from 'pg';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

export interface DatabaseOptions {
  /** TLS with certificate verification (DATABASE_SSL=true); default false */
  ssl?: boolean;
  /** most connections the pool opens (DB_POOL_MAX); default 5 */
  max?: number;
}

/**
 * The pg settings for DATABASE_URL. DATABASE_SSL alone decides TLS: an `sslmode` or `ssl`
 * parameter that a provider puts in its URL is removed, because pg would let it override
 * the `ssl` setting here.
 */
export function pgConfig(connectionString: string, options: DatabaseOptions = {}): pg.PoolConfig {
  return {
    connectionString: withoutSslParams(connectionString),
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    max: options.max ?? 5,
  };
}

export function withoutSslParams(connectionString: string): string {
  const query = connectionString.indexOf('?');
  if (query === -1) return connectionString;
  const params = new URLSearchParams(connectionString.slice(query + 1));
  if (!params.has('sslmode') && !params.has('ssl')) return connectionString;
  params.delete('sslmode');
  params.delete('ssl');
  const rest = params.toString();
  return connectionString.slice(0, query) + (rest ? `?${rest}` : '');
}

/**
 * One pool for the whole server. An idle connection that drops (database restart, network
 * blip) makes pg emit 'error'; without a handler that would crash the process, so it is logged.
 */
export function createPool(connectionString: string, onError: (error: Error) => void = console.error, options: DatabaseOptions = {}): pg.Pool {
  const pool = new pg.Pool(pgConfig(connectionString, options));
  pool.on('error', onError);
  return pool;
}
