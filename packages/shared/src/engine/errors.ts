export type EngineErrorCode =
  | 'UNSUPPORTED_DELIVERY'
  | 'INVALID_RUNS'
  | 'INVALID_DISMISSAL'
  | 'FREE_HIT_DISMISSAL'
  | 'INVALID_PLAYER'
  | 'INNINGS_OVER'
  | 'INVALID_STATE';

/** Thrown for any delivery or state the engine refuses to score. Never caught inside the engine. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}
