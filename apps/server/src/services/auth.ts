import { hashPassword, verifyDummy, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/tokens.js';
import type { Pool } from '../db/pool.js';
import { findUserByEmail, insertAdmin, insertFan, updateAdmin } from '../db/queries/users.js';
import type { Role, UserRow } from '../db/queries/users.js';

/** The user as the API shows it. Built field by field, so the password hash can never leak. */
export interface UserDto {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface AuthResult {
  token: string;
  user: UserDto;
}

export interface AuthDeps {
  pool: Pool;
  secret: string;
  now?: () => Date;
}

export function toUserDto(row: UserRow): UserDto {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

async function issue(deps: AuthDeps, row: UserRow): Promise<AuthResult> {
  return { token: await signToken(row.id, deps.secret, deps.now?.()), user: toUserDto(row) };
}

/** Always creates a fan: there is no way to choose a role here. */
export async function signup(
  deps: AuthDeps,
  input: { email: string; password: string; name: string },
): Promise<AuthResult | { error: 'EMAIL_TAKEN' }> {
  const row = await insertFan(deps.pool, { email: input.email, name: input.name, passwordHash: await hashPassword(input.password) });
  if (!row) return { error: 'EMAIL_TAKEN' };
  return issue(deps, row);
}

/** One answer for an unknown email and a wrong password, after the same amount of work. */
export async function login(
  deps: AuthDeps,
  input: { email: string; password: string },
): Promise<AuthResult | { error: 'INVALID_CREDENTIALS' }> {
  const row = await findUserByEmail(deps.pool, input.email);
  const ok = row ? await verifyPassword(row.password_hash, input.password) : await verifyDummy(input.password);
  if (!row || !ok) return { error: 'INVALID_CREDENTIALS' };
  return issue(deps, row);
}

export class AdminSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminSeedError';
  }
}

export type SeedOutcome = 'created' | 'updated' | 'unchanged';

/**
 * Makes the admin account match ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_NAME. Safe on every
 * restart: the environment wins for the name and the password, and the password is
 * re-hashed only when it changed. A fan who already owns that email is never promoted,
 * because tokens they already hold would then act as admin tokens; that is an error.
 */
export async function seedAdmin(pool: Pool, admin: { email: string; password: string; name: string }): Promise<SeedOutcome> {
  const existing = await findUserByEmail(pool, admin.email);
  if (!existing) {
    const created = await insertAdmin(pool, { email: admin.email, name: admin.name, passwordHash: await hashPassword(admin.password) });
    if (created) return 'created';
    // another instance inserted it between the lookup and the insert: check that row instead
    return seedAdmin(pool, admin);
  }
  if (existing.role !== 'admin') {
    throw new AdminSeedError('ADMIN_EMAIL belongs to an existing fan account; refusing to promote it. Choose another ADMIN_EMAIL.');
  }
  const passwordChanged = !(await verifyPassword(existing.password_hash, admin.password));
  if (!passwordChanged && existing.name === admin.name) return 'unchanged';
  await updateAdmin(pool, existing.id, {
    name: admin.name,
    ...(passwordChanged ? { passwordHash: await hashPassword(admin.password) } : {}),
  });
  return 'updated';
}
