import { jwtVerify, SignJWT } from 'jose';

export const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

const ALG = 'HS256';
const encoder = new TextEncoder();

/**
 * A bearer token for one user, valid for 7 days. It carries only the user id: the role is
 * read from the database on every request, so a role change applies at once.
 */
export function signToken(userId: number, secret: string, now: Date = new Date()): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: ALG, typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuedAt(iat)
    .setExpirationTime(iat + TOKEN_TTL_SECONDS)
    .sign(encoder.encode(secret));
}

/**
 * The user id in a valid token, or null. Only HS256 is accepted, so "alg: none" and tokens
 * signed with another algorithm fail. Expired, tampered and malformed tokens fail too.
 */
export async function verifyToken(token: string, secret: string, now: Date = new Date()): Promise<{ userId: number } | null> {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(secret), { algorithms: [ALG], currentDate: now, requiredClaims: ['sub', 'exp'] });
    const sub = payload.sub ?? '';
    if (!/^[1-9]\d{0,9}$/.test(sub)) return null;
    return { userId: Number(sub) };
  } catch {
    return null;
  }
}
