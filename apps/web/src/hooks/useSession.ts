import type { AuthResponse } from '@krikbuzz/shared';
import { useCallback, useState } from 'react';
import { clearSession, loadSession, saveSession } from '../lib/session.js';
import type { Session } from '../lib/session.js';

export function useSession() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const signIn = useCallback((auth: AuthResponse) => {
    saveSession(auth);
    setSession({ token: auth.token, user: auth.user });
  }, []);
  const signOut = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);
  return { session, signIn, signOut };
}
