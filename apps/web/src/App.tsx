import { ArrowLeft, LogIn, LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AuthSheet } from './components/AuthSheet.js';
import type { Mode } from './components/AuthSheet.js';
import { ThemeMenu } from './components/ThemeMenu.js';
import { useSession } from './hooks/useSession.js';
import { canonicalPath, DEFAULT_MATCH, HOME_HREF, matchHref, routeOf } from './lib/route.js';
import type { Route } from './lib/route.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { MatchScreen } from './screens/MatchScreen.js';
import { StatusScreen } from './screens/StatusScreen.js';

const here = (): Route => routeOf(typeof location === 'undefined' ? '/' : location.pathname);

/**
 * Small links in the top bar. Plain links: each page has its own address, so the browser's Back
 * moves between them and a refresh stays on the page, on a phone too.
 */
const LINKS = [
  { href: HOME_HREF, label: 'Home', page: 'home' },
  { href: '/status', label: 'Status', page: 'status' },
] as const;

/** where signing out leaves you: Home (already there: stay) */
export function afterSignOut(route: Route, go: (href: string) => void): void {
  if (route.page !== 'home') go(HOME_HREF);
}

export function App({ route = here() }: { route?: Route }) {
  const { session, signIn, signOut } = useSession();
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<Mode>('signup');
  const isMatch = route.page === 'match';
  const openAuth = (mode: Mode = 'signup') => { setAuthMode(mode); setAuthOpen(true); };

  // an old address (/home) is replaced by its new one, so Back never comes back to it
  useEffect(() => {
    if (typeof location === 'undefined') return;
    const to = canonicalPath(location.pathname);
    if (to !== location.pathname) history.replaceState(history.state, '', to + location.search + location.hash);
  }, []);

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
          {/* the name goes Home */}
          <a href={HOME_HREF} className="flex min-h-11 items-center whitespace-nowrap font-semibold" aria-current={route.page === 'home' ? 'page' : undefined}>Krikbuzz Live</a>
          <span className="ml-2 hidden text-xs text-muted lg:inline">Never miss a ball. Every answer shows its working.</span>
          {/* in a match, the way back is labelled as such */}
          {isMatch && (
            <a href={HOME_HREF} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-muted hover:text-primary">
              <ArrowLeft className="h-4 w-4" aria-hidden />All matches
            </a>
          )}
          {LINKS.filter((l) => !(isMatch && l.page === 'home')).map((l) => (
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
            <button type="button" onClick={() => { signOut(); afterSignOut(route, (href) => location.assign(href)); }} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2 text-muted hover:text-primary">
              <LogOut className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Sign out</span>
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => openAuth('login')} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-raised px-3 text-sm font-medium">
            {/* a phone shows the icon; the word is still read out */}
            <LogIn className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Sign in</span>
          </button>
        )}
        </span>
      </nav>
      {/* signing in from inside a match keeps you in it: nothing navigates on sign-in */}
      {route.page === 'match' && <MatchScreen matchId={route.matchId} session={session} onSignIn={() => openAuth('signup')} />}
      {route.page === 'home' && <HomeScreen session={session} onAuth={openAuth} />}
      {route.page === 'status' && <StatusScreen />}
      {route.page === 'missing' && (
        <main id="main" className="page-x py-10 text-center">
          <h1 className="text-xl font-bold">Page not found</h1>
          <p className="mt-2 text-base text-muted">There is nothing at this address. <a href={HOME_HREF} className="text-info underline underline-offset-4">Go to Home</a> or <a href={matchHref(DEFAULT_MATCH)} className="text-info underline underline-offset-4">open the live match</a>.</p>
        </main>
      )}
      {/* signing in or up stays on the page it was opened from */}
      <AuthSheet open={authOpen} startMode={authMode} onClose={() => setAuthOpen(false)} onSignedIn={signIn} />
    </div>
  );
}
