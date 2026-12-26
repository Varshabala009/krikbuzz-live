import type { AuthResponse, UserDto } from '@krikbuzz/shared';

// The token is kept in localStorage so a refresh keeps you signed in. It is a convenience:
// the server checks the token and reads the role from the database on every request.
const KEY = 'krikbuzz.session';

export interface Session {
  token: string;
  user: UserDto;
}

export function loadSession(storage: Pick<Storage, 'getItem'> = localStorage): Session | null {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (typeof parsed.token !== 'string' || typeof parsed.user?.name !== 'string') return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthResponse, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(KEY, JSON.stringify({ token: session.token, user: session.user }));
}

export function clearSession(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  storage.removeItem(KEY);
}
