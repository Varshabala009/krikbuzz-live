export type SimulatorErrorCode =
  | 'DEV_CONTROLS_DISABLED'
  | 'INVALID_SEED'
  | 'SINK_AHEAD_OF_SCRIPT'
  | 'GENERATION_FAILED';

export class SimulatorError extends Error {
  readonly code: SimulatorErrorCode;

  constructor(code: SimulatorErrorCode, message: string) {
    super(message);
    this.name = 'SimulatorError';
    this.code = code;
  }
}
