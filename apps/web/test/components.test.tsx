import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Feed } from '../src/components/Feed.js';
import { ScoreHeader } from '../src/components/ScoreHeader.js';
import { ErrorState, Skeleton } from '../src/components/States.js';
import { StatusBadge } from '../src/components/StatusBadge.js';
import { ball, score } from './helpers.js';

// Rendered to HTML without a browser: checks what each state says, not how it looks.
const html = (node: React.ReactElement) => renderToStaticMarkup(node);

describe('StatusBadge says the state in words, not only colour', () => {
  it.each([
    ['live', 'Live'], ['connecting', 'Connecting'], ['catching_up', 'Catching up'], ['reconnecting', 'Reconnecting'], ['stale', 'Stale'],
  ] as const)('%s', (connection, word) => {
    expect(html(<StatusBadge connection={connection} overs="14.2" confirmedAt={0} offline={false} />)).toContain(word);
  });

  it('stale shows the overs the score is from, and Offline when offline', () => {
    expect(html(<StatusBadge connection="stale" overs="14.2" confirmedAt={0} offline={false} />)).toContain('score as of 14.2');
    expect(html(<StatusBadge connection="stale" overs="14.2" confirmedAt={0} offline />)).toContain('Offline');
  });
});

describe('ScoreHeader', () => {
  it('shows the score with a spoken label, overs, run rate and the simulated tag', () => {
    const out = html(<ScoreHeader title="A vs B" score={score(45, 40, { wickets: 3, runRate: 6.75 })} balls={[]} live={null} newestSeq={0} connection="live" confirmedAt={0} offline={false} />);
    expect(out).toContain('45/3');
    expect(out).toContain('aria-label="45 runs for 3 wickets"');
    expect(out).toContain('(6.4)');
    expect(out).toContain('CRR');
    expect(out).toContain('6.75');
    expect(out).toContain('Simulated match');
  });

  it('says it is waiting before the first ball instead of showing a made-up 0/0', () => {
    expect(html(<ScoreHeader title="A vs B" score={null} balls={[]} live={null} newestSeq={0} connection="connecting" confirmedAt={null} offline={false} />)).toContain('Waiting for the first ball');
  });
});

describe('Feed and states', () => {
  it('lists the newest ball first, each with its label and sentence', () => {
    const out = html(<Feed balls={[ball(1), ball(2, { batterRuns: 4, totalRuns: 4 })]} newestSeq={2} />);
    expect(out.indexOf('FOUR!')).toBeLessThan(out.indexOf('1 run.'));
    expect(out).toContain('0.2');
    expect(out).toContain('aria-label="Ball by ball, newest first"');
  });

  it('has an empty, a loading and an error state', () => {
    expect(html(<Feed balls={[]} newestSeq={0} />)).toContain('No balls yet');
    expect(html(<Skeleton label="Loading the match" />)).toContain('role="status"');
    const error = html(<ErrorState title="Could not load the match" message="No connection." onRetry={() => undefined} />);
    expect(error).toContain('role="alert"');
    expect(error).toContain('Try again');
  });
});

describe('prediction panels, first render', () => {
  it('asks a guest to sign in before predicting', async () => {
    const { PredictPanel } = await import('../src/components/PredictPanel.js');
    const out = html(<PredictPanel matchId="demo" session={null} overKey="k" balls={[]} live={null} onSignIn={() => undefined} />);
    expect(out).toContain('Sign in to predict');
    expect(out).toContain('10 points for the right range, 3 for the one next to it');
  });

  it('shows a loading state for a signed-in fan and for the leaderboard', async () => {
    const { PredictPanel } = await import('../src/components/PredictPanel.js');
    const { LeaderboardPanel } = await import('../src/components/LeaderboardPanel.js');
    const session = { token: 't', user: { id: 1, email: 'a@example.com', name: 'A', role: 'fan' as const } };
    expect(html(<PredictPanel matchId="demo" session={session} overKey="k" balls={[]} live={null} onSignIn={() => undefined} />)).toContain('Loading the open over');
    expect(html(<LeaderboardPanel matchId="demo" overKey="k" myUserId={1} />)).toContain('Loading the leaderboard');
  });
});
