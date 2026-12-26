import type { AskResponseDto } from '@krikbuzz/shared';
import type { Pool } from '../../db/pool.js';
import { currentCycleBalls } from '../../db/queries/ask.js';
import { TEAMS } from '../../sim/index.js';
import type { Ai } from '../adapter.js';
import * as answers from './answers.js';
import type { Answer, AskBall } from './answers.js';
import { classifyByCode, classifyRequest, HELP, parseClassification } from './intents.js';
import type { Classification, Intent } from './intents.js';

export const PLAYERS: readonly string[] = TEAMS.flatMap((t) => t.players);

/** classifiedBy: how the question was understood, by code or by the model choosing an intent. */
export type AskResponse = AskResponseDto;

/** Each intent has one fixed query function. Every number in an answer comes from here. */
export function answerFor(intent: Intent, balls: readonly AskBall[]): Answer {
  const currentInnings = balls.at(-1)?.innings ?? 1;
  switch (intent.kind) {
    case 'score':
      return answers.currentScore(balls);
    case 'batter':
      return answers.batter(balls, intent.player);
    case 'top_scorer':
      return answers.topScorer(balls);
    case 'bowler':
      return answers.bowler(balls, intent.player);
    case 'best_bowler':
      return answers.bestBowler(balls);
    case 'over':
      return answers.overRuns(balls, intent.innings ?? currentInnings, intent.over);
    case 'range':
      return answers.overRange(balls, intent.innings ?? currentInnings, intent.from, intent.to);
    case 'last_over':
      return answers.lastOver(balls);
    case 'wickets':
      return answers.wickets(balls);
    case 'run_rate':
      return answers.runRate(balls);
    case 'momentum':
      return answers.momentum(balls);
    case 'since_wicket':
      return answers.sinceLastWicket(balls);
    case 'pressure':
      return answers.pressure(balls);
  }
}

const reply = (kind: AskResponse['kind'], answer: string, classifiedBy: AskResponse['classifiedBy']): AskResponse => ({ answer, kind, intent: null, scope: null, computation: null, evidence: [], classifiedBy });

/**
 * Ask the match (design-spec §8): code matches the question to an allowed intent (the model
 * only classifies what code could not); unclear questions get one clarifying question; anything
 * else is refused plainly. The answer's numbers are computed from the current cycle's stored
 * balls by a fixed function, never by the model.
 */
export async function ask(deps: { pool: Pool; ai: Ai }, matchId: string, question: string): Promise<AskResponse> {
  let classification: Classification = classifyByCode(question, PLAYERS);
  let classifiedBy: AskResponse['classifiedBy'] = 'code';
  if (classification.type === 'unknown' && deps.ai.enabled) {
    const result = await deps.ai.complete('ask', classifyRequest(question, PLAYERS), { perProviderMs: 3000, totalMs: 5000 });
    if (result) {
      classification = parseClassification(result.text, PLAYERS);
      classifiedBy = 'ai';
    }
  }
  switch (classification.type) {
    case 'unknown':
      return reply('refused', `I can't answer that from the match data. ${HELP}`, null);
    case 'refuse':
      return reply('refused', classification.message, classifiedBy);
    case 'clarify':
      return reply('clarify', classification.message, classifiedBy);
    case 'intent': {
      const { cycle, balls } = await currentCycleBalls(deps.pool, matchId);
      const a = answerFor(classification.intent, balls);
      return {
        answer: a.answer, kind: 'answer', intent: classification.intent.kind,
        scope: cycle === null ? null : `This loop of the simulated match (cycle ${cycle}), ${balls.length} stored balls.`,
        computation: a.computation, evidence: a.evidence, classifiedBy,
      };
    }
  }
}
