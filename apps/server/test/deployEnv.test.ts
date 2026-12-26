import { describe, expect, it } from 'vitest';
import { pgConfig, withoutSslParams } from '../src/db/pool.js';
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
