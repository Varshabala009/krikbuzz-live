// The JSON shapes the server sends, shared with the web client so the two cannot drift.
// Types only: no runtime code, no I/O.
import type { DismissalKind, Extras, InningsEndReason, MatchResult, MatchStatus } from './engine/index.js';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';

/** The score after a ball. Clients show this; they never add runs themselves. */
export interface ScoreDto {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  /** scoreboard overs from legal balls, e.g. "14.3" */
  overs: string;
  runRate: number;
  target: number | null;
  required: { runsNeeded: number; ballsLeft: number; rate: number | null } | null;
  status: MatchStatus;
  endReason: InningsEndReason | null;
  result: MatchResult | null;
  striker: string;
  nonStriker: string;
  freeHit: boolean;
}

/** One stored ball, as GET /balls returns it. The WebSocket sends it with "type": "ball". */
export interface BallDto {
  seq: number;
  cycle: number;
  innings: 1 | 2;
  /** zero-based inside; OVER_BASE is added at the API edge */
  over: number;
  ballInOver: number;
  legal: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extraType: ExtraType | null;
  extraRuns: number;
  totalRuns: number;
  /** where the extras went, so "no-ball + 2 leg-byes" is unambiguous */
  extras: Extras;
  wicket: { type: DismissalKind; playerOut: string; newBatter: string | null } | null;
  score: ScoreDto;
  /**
   * The ball's one commentary line, once written: `ai`, or `template` when the AI was slow,
   * off or failed its checks. Always null on the live ball message itself (the line is
   * written after the ball is sent and arrives as a `commentary` message); filled on
   * GET /balls and on replay.
   */
  /** writtenLive: an optional addition, true only for a line a model wrote live for this ball */
  commentary: { text: string; source: 'ai' | 'template'; writtenLive?: true } | null;
  /**
   * Epoch ms of balls.created_at: the start of the ball's transaction, a few ms before its
   * commit, so a latency measured from it is slightly high, never low. Server clock.
   */
  committedAt: number;
}

export interface MatchDto {
  id: string;
  title: string;
  simulated: boolean;
  maxOvers: number;
  /** 0 when no ball is stored yet */
  latestSeq: number;
  cycle: number | null;
}

/**
 * Totals the scorecard needs that the score does not carry, worked out on the server from the
 * stored balls (the browser never adds up runs). Optional: our own endpoint and extras only.
 */
export interface LiveDto {
  /** the ball these totals are after */
  seq: number;
  innings: 1 | 2;
  /** the over of that ball (zero-based): runs in it so far, extras included, and its legal balls */
  over: { over: number; runs: number; legalBalls: number };
  /** the current partnership: runs (extras included) and legal balls since the last wicket */
  partnership: { runs: number; balls: number };
}

/** GET /api/matches/:id */
export interface SnapshotDto extends MatchDto {
  oldestSeq: number | null;
  score: ScoreDto | null;
  /** optional addition for our own app; null before the first ball */
  live?: LiveDto | null;
  /** optional, our own app: open WebSocket connections to this match right now (every tab counts) */
  watching?: number;
}

/** GET /api/matches/:id/balls */
export interface BallsPage {
  balls: BallDto[];
  /** present only when balls after `since` were deleted by retention */
  oldestSeq?: number;
}

export interface UserDto {
  id: number;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

/** POST /api/auth/signup and /api/auth/login */
export interface AuthResponse {
  token: string;
  user: UserDto;
}

/** Every non-2xx response except the contract's own shapes. */
export interface ApiErrorBody {
  error: { code: string; message: string };
}

/** Messages on /ws. The plain URL sends only "ball"; &extras=1 adds the others. */
export type WsMessage =
  | ({ type: 'ball' } & BallDto)
  | { type: 'hello'; latestSeq: number; oldestSeq: number | null; cycle: number | null }
  | { type: 'gap'; oldestSeq: number }
  | { type: 'hb'; seq: number }
  | { type: 'commentary'; seq: number; text: string; source: 'ai' | 'template'; writtenLive?: true; live?: LiveDto }
  | ({ type: 'chat' } & ChatMessageDto);

/** GET /api/matches/:id/predictions/open. `over` in API numbering. */
export interface OpenOversDto {
  open: { cycle: number; innings: 1 | 2; over: number }[];
}

export type PickStatusDto = 'pending' | 'live' | 'scored' | 'void';

export interface MyPredictionDto {
  id: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: '0-5' | '6-10' | '11+';
  /** pending: over not started; live: being bowled; scored; void: cut short, no points */
  status: PickStatusDto;
  overRuns: number | null;
  points: number | null;
}

/** GET /api/matches/:id/predictions (token): the caller's own picks, newest first. */
export interface MyPredictionsDto {
  totalPoints: number;
  predictions: MyPredictionDto[];
}

/** POST /api/matches/:id/predictions → 201 */
export interface PredictionCreatedDto {
  prediction: Omit<MyPredictionDto, 'overRuns' | 'points'>;
}

/** GET /api/matches/:id/leaderboard. Ties share a rank. */
export interface LeaderboardDto {
  leaderboard: { rank: number; userId: number; name: string; points: number }[];
}

/** POST /api/matches/:id/ask. `answer` is the contract's field; the rest shows the working. */
export interface AskResponseDto {
  answer: string;
  kind: 'answer' | 'clarify' | 'refused';
  intent: string | null;
  /** which data the answer covers (the current loop of the match) */
  scope: string | null;
  /** how the number was computed, in words */
  computation: string | null;
  /** the stored balls the answer came from */
  evidence: { seq: number; label: string; text: string }[];
  classifiedBy: 'code' | 'ai' | null;
}

export type CommentaryDto = NonNullable<BallDto['commentary']>;

/** One stored chat message: only messages that passed moderation are ever stored or sent. */
export interface ChatMessageDto {
  id: number;
  userId: number;
  name: string;
  text: string;
  /** ISO 8601 */
  createdAt: string;
}

/** GET /api/matches/:id/chat: the last 50, oldest first. */
export interface ChatHistoryDto {
  messages: ChatMessageDto[];
}
