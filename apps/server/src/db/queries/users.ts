import type { Pool } from '../pool.js';

export type Role = 'fan' | 'admin';

export interface UserRow {
  id: number;
  email: string;
  name: string;
  role: Role;
  password_hash: string;
}

const COLUMNS = 'id, email, name, role, password_hash';

export interface NewUser {
  email: string;
  name: string;
  passwordHash: string;
}

/**
 * Inserts a fan. Returns null when the email is taken, ignoring case: the unique index is on
 * lower(email), and ON CONFLICT makes two signups racing for one email safe.
 */
export async function insertFan(db: Pool, user: NewUser): Promise<UserRow | null> {
  return insertWithRole(db, user, 'fan');
}

/** Inserts the admin; null when the email is already taken (by anyone). */
export async function insertAdmin(db: Pool, user: NewUser): Promise<UserRow | null> {
  return insertWithRole(db, user, 'admin');
}

async function insertWithRole(db: Pool, user: NewUser, role: Role): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT ((lower(email))) DO NOTHING
     RETURNING ${COLUMNS}`,
    [user.email, user.name, user.passwordHash, role],
  );
  return rows[0] ?? null;
}

/**
 * Updates the admin's name, and the hash only when one is given. Matches admin rows only,
 * so it can never turn a fan into an admin.
 */
export async function updateAdmin(db: Pool, id: number, changes: { name: string; passwordHash?: string }): Promise<void> {
  await db.query(
    `UPDATE users SET name = $2, password_hash = COALESCE($3, password_hash) WHERE id = $1 AND role = 'admin'`,
    [id, changes.name, changes.passwordHash ?? null],
  );
}

export async function findUserByEmail(db: Pool, email: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE lower(email) = lower($1)`, [email]);
  return rows[0] ?? null;
}

export async function findUserById(db: Pool, id: number): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}
