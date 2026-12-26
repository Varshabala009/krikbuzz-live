import { describe, expect, it } from 'vitest';
import { pgConfig, pgConfigFromEnv, withoutSslParams } from '../src/db/pool.js';
import { loadEnv } from '../src/env.js';

const BASE = { DATABASE_URL: 'postgres://u:p@localhost:5432/db', JWT_SECRET: 's'.repeat(32) };

describe('environment for a host with no .env file', () => {
  it('defaults PORT to 3000, HOST to 0.0.0.0, DATABASE_SSL to false and DB_POOL_MAX to 5', () => {
    const env = loadEnv(BASE);
    expect(env).toMatchObject({ PORT: 3000, HOST: '0.0.0.0', DATABASE_SSL: false, DB_POOL_MAX: 5 });
    // an empty value means "not set", as for every other optional variable
    expect(loadEnv({ ...BASE, PORT: '', HOST: '', DATABASE_SSL: '', DB_POOL_MAX: '' })).toMatchObject({ PORT: 3000, HOST: '0.0.0.0', DATABASE_SSL: false, DB_POOL_MAX: 5 });
  });

  it('reads the values the host sets', () => {
    expect(loadEnv({ ...BASE, PORT: '10000', HOST: '127.0.0.1', DATABASE_SSL: 'true', DB_POOL_MAX: '3' })).toMatchObject({ PORT: 10000, HOST: '127.0.0.1', DATABASE_SSL: true, DB_POOL_MAX: 3 });
    expect(loadEnv({ ...BASE, DATABASE_SSL: 'false' }).DATABASE_SSL).toBe(false);
  });

  it('refuses bad values', () => {
    expect(() => loadEnv({ ...BASE, DATABASE_SSL: 'yes' })).toThrow(/DATABASE_SSL/);
    expect(() => loadEnv({ ...BASE, DB_POOL_MAX: '0' })).toThrow(/DB_POOL_MAX/);
    expect(() => loadEnv({ ...BASE, DB_POOL_MAX: 'many' })).toThrow(/DB_POOL_MAX/);
    expect(() => loadEnv({ ...BASE, PORT: '70000' })).toThrow(/PORT/);
  });
});

describe('pg settings', () => {
  it('turns TLS on with certificate checks only when DATABASE_SSL is true', () => {
    expect(pgConfig(BASE.DATABASE_URL, { ssl: true, max: 3 })).toEqual({ connectionString: BASE.DATABASE_URL, ssl: { rejectUnauthorized: true }, max: 3 });
    expect(pgConfig(BASE.DATABASE_URL)).toEqual({ connectionString: BASE.DATABASE_URL, ssl: false, max: 5 });
  });

  it('removes sslmode and ssl from the URL so DATABASE_SSL decides, and keeps the rest', () => {
    expect(withoutSslParams('postgres://u:p%40x@h/db?sslmode=require')).toBe('postgres://u:p%40x@h/db');
    expect(withoutSslParams('postgres://u:p@h/db?sslmode=require&channel_binding=require')).toBe('postgres://u:p@h/db?channel_binding=require');
    expect(withoutSslParams('postgres://u:p@h/db?ssl=true')).toBe('postgres://u:p@h/db');
    const untouched = 'postgres://u:p@h/db?options=-c%20search_path%3Dx';
    expect(withoutSslParams(untouched)).toBe(untouched);
    expect(withoutSslParams('postgres://u:p@h/db')).toBe('postgres://u:p@h/db');
  });
});

// A made-up certificate body: only the PEM shape is checked here, never the contents.
const PEM = '-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUZmFrZQ==\nZmFrZS1ib2R5\n-----END CERTIFICATE-----';

describe('DATABASE_CA_CERT', () => {
  it('is optional', () => {
    expect(loadEnv(BASE).DATABASE_CA_CERT).toBeUndefined();
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: '' }).DATABASE_CA_CERT).toBeUndefined();
  });

  it('accepts real newlines, CRLF, or literal \\n, and gives the same PEM text', () => {
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: PEM }).DATABASE_CA_CERT).toBe(PEM);
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: PEM.replace(/\n/g, '\r\n') }).DATABASE_CA_CERT).toBe(PEM);
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: PEM.replace(/\n/g, '\\n') }).DATABASE_CA_CERT).toBe(PEM);
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: `  ${PEM}\n` }).DATABASE_CA_CERT).toBe(PEM);
  });

  it('accepts a bundle of several certificates', () => {
    const bundle = `${PEM}\n${PEM}`;
    expect(loadEnv({ ...BASE, DATABASE_CA_CERT: bundle.replace(/\n/g, '\\n') }).DATABASE_CA_CERT).toBe(bundle);
  });

  it('refuses text that is not a PEM certificate, without printing it', () => {
    // each bad value holds a marker the error message must never contain
    const marker = 'SECRET-MARKER-42';
    for (const bad of [`not a certificate ${marker}`, `-----BEGIN CERTIFICATE-----\n${marker}`, `-----BEGIN PRIVATE KEY-----\n${marker}\n-----END PRIVATE KEY-----`]) {
      let message = '';
      try {
        loadEnv({ ...BASE, DATABASE_CA_CERT: bad });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/DATABASE_CA_CERT must be PEM text/);
      expect(message).not.toContain(marker);
    }
  });
});

describe('ssl settings for the app pool and the migrator (pgConfigFromEnv)', () => {
  it('passes the CA as ssl.ca and keeps rejectUnauthorized true when DATABASE_SSL=true', () => {
    const env = loadEnv({ ...BASE, DATABASE_SSL: 'true', DATABASE_CA_CERT: PEM.replace(/\n/g, '\\n') });
    expect(pgConfigFromEnv(env).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
  });

  it('checks the certificate against the public CAs when DATABASE_SSL=true and no CA is set', () => {
    expect(pgConfigFromEnv(loadEnv({ ...BASE, DATABASE_SSL: 'true' })).ssl).toEqual({ rejectUnauthorized: true });
  });

  it('uses no TLS, and ignores the CA, when DATABASE_SSL is false', () => {
    expect(pgConfigFromEnv(loadEnv({ ...BASE, DATABASE_CA_CERT: PEM })).ssl).toBe(false);
    expect(pgConfigFromEnv(loadEnv({ ...BASE, DATABASE_SSL: 'false', DATABASE_CA_CERT: PEM })).ssl).toBe(false);
  });

  it('never sets rejectUnauthorized to false', () => {
    for (const ssl of [true, false]) for (const ca of [undefined, PEM]) {
      const config = pgConfig(BASE.DATABASE_URL, { ssl, ca });
      if (config.ssl) expect(config.ssl).toMatchObject({ rejectUnauthorized: true });
    }
  });

  it('carries the pool size and the cleaned URL through', () => {
    const env = loadEnv({ ...BASE, DATABASE_URL: 'postgres://u:p@h/db?sslmode=require', DATABASE_SSL: 'true', DB_POOL_MAX: '3' });
    expect(pgConfigFromEnv(env)).toEqual({ connectionString: 'postgres://u:p@h/db', ssl: { rejectUnauthorized: true }, max: 3 });
  });
});

describe('startServer hands the ssl settings to the app pool', () => {
  it('builds its pool from pgConfigFromEnv', async () => {
    const { startServer } = await import('../src/start.js');
    // no migrations, simulator or admin, so nothing connects: only the pool's settings are read
    const started = await startServer({ ...BASE, DATABASE_SSL: 'true', DATABASE_CA_CERT: PEM.replace(/\n/g, '\\n'), DB_POOL_MAX: '2', MIGRATE_ON_START: 'false', SIM_ENABLED: 'false' });
    try {
      const options = (started.pool as unknown as { options: { ssl: unknown; max: number } }).options;
      expect(options.ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
      expect(options.max).toBe(2);
    } finally {
      await started.stop();
    }
  });
});
