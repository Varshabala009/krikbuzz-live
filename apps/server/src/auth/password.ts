import argon2 from 'argon2';

// argon2id with OWASP's minimum settings (19 MiB, 2 passes, 1 lane). The native addon hashes on
// libuv's thread pool, so signups never block the event loop that sends the balls.
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, OPTIONS);
}

/** false for a wrong password and for a malformed stored hash; never throws for either. */
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/**
 * For a login with an unknown email: does the same work as a real check, so the response
 * time does not reveal which emails have accounts. Always false.
 */
export async function verifyDummy(plain: string): Promise<false> {
  dummyHash ??= hashPassword('dummy password for unknown emails');
  await verifyPassword(await dummyHash, plain);
  return false;
}
