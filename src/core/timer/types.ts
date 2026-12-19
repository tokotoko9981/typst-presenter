export type LivePacingStatus = 'idle' | 'on-track' | 'warning' | 'overtime';
export type PacingStatus = LivePacingStatus | 'ahead';

export interface SlidePacingWarningConfig {
  /** Seconds remaining on the current slide before warning triggers (default: 10). */
  warningWindowSeconds?: number;
  /** Maximum fraction of slide target used for the warning window on short slides (default: 0.25). */
  warningMaxRatio?: number;
}

export interface TimerConfig {
  countdownTargetMs: number;
  lastMinutesWarningMs: number;
  endTimeHHMM?: string;
}

export interface TimerSnapshot {
  running: boolean;
  totalElapsedMs: number;
  countdownTargetMs: number;
  remainingMs: number; // negative when overtime
  lastMinutesWarning: boolean;
  slideElapsedMs: number;
  slideTargetMs: number;
  /** Overall presentation pacing status (3-state live signal: on-track / warning / overtime, or idle). */
  overallPacingStatus?: LivePacingStatus;
  /** Per-slide pacing status when slideTargetMs > 0; null when no target is set. */
  slidePacingStatus?: LivePacingStatus | null;
  /** Effective warning window in milliseconds for the current slide (0 when no target is set). */
  slideWarningWindowMs?: number;
  /** Backward-compatible summary status (mirrors overallPacingStatus). */
  pacingStatus: PacingStatus;
}
