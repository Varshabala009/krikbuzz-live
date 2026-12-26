import { z } from 'zod';

// Field rules shared by the signup body and the admin settings, so the seeded admin always
// satisfies the same limits as a fan. Lengths match the users table checks (email 254, name 80).

/** Trimmed, a plausible address, at most 254 characters. Stored as typed; compared ignoring case. */
export const Email = z.string().trim().max(254, 'must be at most 254 characters').pipe(z.email('must be a valid email address'));

/** 8 to 128 characters, not trimmed (spaces are allowed in a password). */
export const Password = z.string().min(8, 'must be at least 8 characters').max(128, 'must be at most 128 characters');

/** Trimmed, 1 to 80 characters. */
export const UserName = z.string().trim().min(1, 'is required').max(80, 'must be at most 80 characters');

export const AdminEmail = Email;
/** The admin password is longer: it guards the only account that can drive the simulator. */
export const AdminPassword = z.string().min(12, 'must be at least 12 characters').max(128, 'must be at most 128 characters');
