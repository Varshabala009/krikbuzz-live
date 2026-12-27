import { LogIn, LogOut } from 'lucide-react';
import { useState } from 'react';
import { AuthSheet } from './components/AuthSheet.js';
import { ThemeMenu } from './components/ThemeMenu.js';
import { useSession } from './hooks/useSession.js';
import { routeOf } from './lib/route.js';
import type { Route } from './lib/route.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { MatchScreen } from './screens/MatchScreen.js';
import { StatusScreen } from './screens/StatusScreen.js';

const here = (): Route => routeOf(typeof location === 'undefined' ? '/' : location.pathname);

/** small links in the top bar; plain links, so they work everywhere, including a phone */
const LINKS = [
  { href: '/home', label: 'Home', page: 'home' },
  { href: '/status', label: 'Status', page: 'status' },
] as const;

export function App({ route = here() }: { route?: Route }) {
  const { session, signIn, signOut } = useSession();
  const [authOpen, setAuthOpen] = useState(false);
  const isMatch = route.page === 'match';

  return (
    // the match, on wide screens: exactly one screen tall, and the page never scrolls (the feed and
    // the side panel do). Home and Status are ordinary pages that scroll.
    <div className={isMatch ? 'min-h-dvh lg:relative lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden' : 'min-h-dvh'}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-40 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        {isMatch ? 'Skip to the ball feed' : 'Skip to the content'}
      </a>
      <nav aria-label="Site" className="page-x flex shrink-0 items-center justify-between gap-2 py-1.5">
        <span className="flex min-w-0 items-center gap-1">
          {/* the site address: the live match */}
          <a href="/" className="flex min-h-11 items-center whitespace-nowrap font-semibold" aria-current={isMatch ? 'page' : undefined}>Krikbuzz Live</a>
          <span className="ml-2 hidden text-xs text-muted lg:inline">Never miss a ball. Every answer shows its working.</span>
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} aria-current={route.page === l.page ? 'page' : undefined}
              className={`flex min-h-11 items-center rounded-md px-2 text-sm hover:text-primary ${route.page === l.page ? 'text-primary underline underline-offset-4' : 'text-muted'}`}>
              {l.label}
            </a>
          ))}
        </span>
        <span className="flex min-w-0 items-center gap-1">
        <ThemeMenu />
        {session ? (
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate text-muted"><span className="hidden sm:inline">Signed in as </span><span className="text-primary">{session.user.name}</span>{session.user.role === 'admin' && ' (admin)'}</span>
            <button type="button" onClick={signOut} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2 text-muted hover:text-primary">
              <LogOut className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Sign out</span>
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAuthOpen(true)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-raised px-3 text-sm font-medium">
            {/* a phone shows the icon; the word is still read out */}
            <LogIn className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Sign in</span>
          </button>
        )}
        </span>
      </nav>
      {route.page === 'match' && <MatchScreen matchId={route.matchId} session={session} onSignIn={() => setAuthOpen(true)} />}
      {route.page === 'home' && <HomeScreen />}
      {route.page === 'status' && <StatusScreen />}
      {route.page === 'missing' && (
        <main id="main" className="page-x py-10 text-center">
          <h1 className="text-xl font-bold">Page not found</h1>
          <p className="mt-2 text-base text-muted">There is nothing at this address. <a href="/" className="text-info underline underline-offset-4">Open the live match</a> or <a href="/home" className="text-info underline underline-offset-4">see all matches</a>.</p>
        </main>
      )}
      <AuthSheet open={authOpen} onClose={() => setAuthOpen(false)} onSignedIn={signIn} />
    </div>
  );
}
