import pg from 'pg';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

export interface DatabaseOptions {
  /** TLS with certificate verification (DATABASE_SSL=true); default false */
  ssl?: boolean;
  /** PEM text of the database's CA (DATABASE_CA_CERT); used only when ssl is true */
  ca?: string;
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
    // the certificate is always checked: a CA is added to the trusted set, never a way around it
    ssl: options.ssl ? { rejectUnauthorized: true, ...(options.ca ? { ca: options.ca } : {}) } : false,
    max: options.max ?? 5,
  };
}

/** The parsed database variables (env.ts `DatabaseEnv`). */
export interface DatabaseVars {
  DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DATABASE_CA_CERT?: string | undefined;
  DB_POOL_MAX: number;
}

/** The one mapping from the environment to pg settings, used by the app pool and the migrator. */
export function pgConfigFromEnv(env: DatabaseVars): pg.PoolConfig {
  return pgConfig(env.DATABASE_URL, { ssl: env.DATABASE_SSL, ca: env.DATABASE_CA_CERT, max: env.DB_POOL_MAX });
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
 * One pool for the whole server. A connection that drops (database restart, network blip,
 * a hosted database resetting it) makes pg emit 'error'; with no listener that crashes the
 * process. The pool's own 'error' event covers only idle connections, so every client also gets
 * a listener when it is created: a drop while checked out (inside a transaction) is logged, its
 * query fails and is retried by its caller, and the server keeps running.
 */
export function createPool(connectionString: string, onError: (error: Error) => void = console.error, options: DatabaseOptions = {}): pg.Pool {
  return createPoolFromConfig(pgConfig(connectionString, options), onError);
}

export function createPoolFromConfig(config: pg.PoolConfig, onError: (error: Error) => void = console.error): pg.Pool {
  const pool = new pg.Pool(config);
  pool.on('error', onError);
  pool.on('connect', (client) => client.on('error', onError));
  return pool;
}
