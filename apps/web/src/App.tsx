import { LogIn, LogOut } from 'lucide-react';
import { useState } from 'react';
import { AuthSheet } from './components/AuthSheet.js';
import { useSession } from './hooks/useSession.js';
import { MatchScreen } from './screens/MatchScreen.js';

/** The one simulated match the server always plays. */
const MATCH_ID = 'demo';

export function App() {
  const { session, signIn, signOut } = useSession();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-40 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        Skip to the ball feed
      </a>
      <nav aria-label="Account" className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2">
        <span className="min-w-0"><span className="block font-semibold">Krikbuzz Live</span><span className="block text-[13px] text-muted">Never miss a ball. Every answer shows its working.</span></span>
        {session ? (
          <span className="flex items-center gap-2 text-base">
            <span className="text-muted">Signed in as <span className="text-primary">{session.user.name}</span>{session.user.role === 'admin' && ' (admin)'}</span>
            <button type="button" onClick={signOut} className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-muted hover:text-primary">
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAuthOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-3 text-base font-medium">
            <LogIn className="h-4 w-4" aria-hidden /> Sign in
          </button>
        )}
      </nav>
      <MatchScreen matchId={MATCH_ID} session={session} onSignIn={() => setAuthOpen(true)} />
      <AuthSheet open={authOpen} onClose={() => setAuthOpen(false)} onSignedIn={signIn} />
    </div>
  );
}
