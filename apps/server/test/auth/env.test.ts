import { describe, expect, it } from 'vitest';
import { adminFromEnv, loadEnv, MIN_JWT_SECRET_LENGTH } from '../../src/env.js';

const BASE = { DATABASE_URL: 'postgres://u:p@localhost:5432/db', JWT_SECRET: 's'.repeat(32) };

describe('environment: JWT_SECRET', () => {
  it('is required', () => {
    expect(() => loadEnv({ DATABASE_URL: BASE.DATABASE_URL })).toThrow(/JWT_SECRET is required/);
    expect(() => loadEnv({ ...BASE, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
  });

  it('needs at least 32 characters', () => {
    expect(MIN_JWT_SECRET_LENGTH).toBe(32);
    expect(() => loadEnv({ ...BASE, JWT_SECRET: 'x'.repeat(31) })).toThrow(/JWT_SECRET must be at least 32 characters/);
    expect(loadEnv({ ...BASE, JWT_SECRET: 'x'.repeat(32) }).JWT_SECRET).toHaveLength(32);
  });

  it('never puts a secret value into the error message', () => {
    const secret = 'short-but-secret-value';
    const password = 'database-password-value';
    let message = '';
    try {
      loadEnv({ DATABASE_URL: `mysql://u:${password}@x/db`, JWT_SECRET: secret, ADMIN_EMAIL: 'a@example.com', ADMIN_PASSWORD: 'tiny-admi' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain(secret);
    expect(message).not.toContain(password);
    expect(message).not.toContain('tiny-admi');
  });
});

describe('environment: admin account', () => {
  const pair = { ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'admin password 123' };

  it('is optional outside production, and then not seeded', () => {
    expect(adminFromEnv(loadEnv(BASE))).toBeNull();
    expect(adminFromEnv(loadEnv({ ...BASE, ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }))).toBeNull();
  });

  it('is required when NODE_ENV=production', () => {
    expect(() => loadEnv({ ...BASE, NODE_ENV: 'production' })).toThrow(/required when NODE_ENV=production/);
    expect(adminFromEnv(loadEnv({ ...BASE, NODE_ENV: 'production', ...pair }))).toEqual({ email: pair.ADMIN_EMAIL, password: pair.ADMIN_PASSWORD, name: 'Admin' });
  });

  it('must be set as a pair', () => {
    expect(() => loadEnv({ ...BASE, ADMIN_EMAIL: pair.ADMIN_EMAIL })).toThrow(/ADMIN_PASSWORD set ADMIN_EMAIL and ADMIN_PASSWORD together/);
    expect(() => loadEnv({ ...BASE, ADMIN_PASSWORD: pair.ADMIN_PASSWORD })).toThrow(/ADMIN_EMAIL set ADMIN_EMAIL and ADMIN_PASSWORD together/);
  });

  it('uses the signup rules, with a 12-character minimum password', () => {
    expect(() => loadEnv({ ...BASE, ...pair, ADMIN_EMAIL: 'nope' })).toThrow(/ADMIN_EMAIL/);
    expect(() => loadEnv({ ...BASE, ...pair, ADMIN_PASSWORD: 'elevenchars' })).toThrow(/ADMIN_PASSWORD must be at least 12/);
    expect(adminFromEnv(loadEnv({ ...BASE, ...pair, ADMIN_NAME: '  Boss  ' }))?.name).toBe('Boss');
  });
});

describe('environment: TRUST_PROXY', () => {
  it('defaults to false and accepts a hop count', () => {
    expect(loadEnv(BASE).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...BASE, TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...BASE, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadEnv({ ...BASE, TRUST_PROXY: '2' }).TRUST_PROXY).toBe(2);
  });

  it('refuses true, which would let any client fake its IP', () => {
    expect(() => loadEnv({ ...BASE, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => loadEnv({ ...BASE, TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/);
  });
});
