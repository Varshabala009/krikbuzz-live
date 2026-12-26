import { z } from 'zod';

/** Largest seq a client may send: balls.seq is a Postgres integer. */
export const MAX_SEQ = 2_147_483_647;

/** A match id from a URL. */
export const matchIdParam = z.string().min(1).max(40);

/** `since` from a query string: a non-negative whole number, written as plain digits. Used by REST and WebSocket alike. */
export const sinceParam = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().max(MAX_SEQ));
