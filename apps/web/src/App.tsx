import { LogIn, LogOut } from 'lucide-react';
import { useState } from 'react';
import { AuthSheet } from './components/AuthSheet.js';
import { ThemeMenu } from './components/ThemeMenu.js';
import { useSession } from './hooks/useSession.js';
import { MatchScreen } from './screens/MatchScreen.js';

/** The one simulated match the server always plays. */
const MATCH_ID = 'demo';

export function App() {
  const { session, signIn, signOut } = useSession();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    // wide screens: exactly one screen tall, and the page never scrolls (the feed and the side panel do)
    <div className="min-h-dvh lg:relative lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-40 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        Skip to the ball feed
      </a>
      <nav aria-label="Account" className="page-x flex shrink-0 items-center justify-between gap-3 py-1.5">
        <span className="min-w-0"><span className="font-semibold">Krikbuzz Live</span><span className="ml-3 hidden text-xs text-muted md:inline">Never miss a ball. Every answer shows its working.</span></span>
        <span className="flex min-w-0 items-center gap-1">
        <ThemeMenu />
        {session ? (
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate text-muted"><span className="hidden sm:inline">Signed in as </span><span className="text-primary">{session.user.name}</span>{session.user.role === 'admin' && ' (admin)'}</span>
            <button type="button" onClick={signOut} className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-muted hover:text-primary">
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAuthOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-raised px-3 text-sm font-medium">
            <LogIn className="h-4 w-4" aria-hidden /> Sign in
          </button>
        )}
        </span>
      </nav>
      <MatchScreen matchId={MATCH_ID} session={session} onSignIn={() => setAuthOpen(true)} />
      <AuthSheet open={authOpen} onClose={() => setAuthOpen(false)} onSignedIn={signIn} />
    </div>
  );
}
