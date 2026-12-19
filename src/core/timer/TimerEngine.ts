import type {
  LivePacingStatus,
  SlidePacingWarningConfig,
  TimerSnapshot,
} from './types.ts';

export const DEFAULT_SLIDE_WARNING_WINDOW_SECONDS = 10;
export const DEFAULT_SLIDE_WARNING_MAX_RATIO = 0.25;

export function computeSlideWarningWindowMs(
  slideTargetMs: number,
  config?: SlidePacingWarningConfig,
): number {
  if (!Number.isFinite(slideTargetMs) || slideTargetMs <= 0) {
    return 0;
  }

  const rawWindowSec = config?.warningWindowSeconds;
  const windowSec =
    typeof rawWindowSec === 'number' && Number.isFinite(rawWindowSec)
      ? Math.max(0, rawWindowSec)
      : DEFAULT_SLIDE_WARNING_WINDOW_SECONDS;

  const rawMaxRatio = config?.warningMaxRatio;
  const maxRatio =
    typeof rawMaxRatio === 'number' && Number.isFinite(rawMaxRatio)
      ? Math.min(1, Math.max(0, rawMaxRatio))
      : DEFAULT_SLIDE_WARNING_MAX_RATIO;

  return Math.min(windowSec * 1000, slideTargetMs * maxRatio);
}

export function parseValidHHMM(raw: string | undefined): { hh: number; mm: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number.parseInt(m[1]!, 10);
  const mm = Number.parseInt(m[2]!, 10);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return { hh, mm };
}

export function resolveEndTimeTargetMs(
  hhmm: string | undefined,
  nowMs: number = Date.now(),
): number | null {
  const parsed = parseValidHHMM(hhmm);
  if (!parsed) return null;

  let bestCandidateMs = 0;
  let bestAbsDiff = Number.POSITIVE_INFINITY;

  for (const dayOffset of [-1, 0, 1]) {
    const d = new Date(nowMs);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(parsed.hh, parsed.mm, 0, 0);
    const candidateMs = d.getTime();
    const diff = Math.abs(candidateMs - nowMs);
    if (diff < bestAbsDiff) {
      bestAbsDiff = diff;
      bestCandidateMs = candidateMs;
    }
  }

  return bestCandidateMs;
}

export function formatDurationMMSS(ms: number, showPlusOnNegative = false): string {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  if (safeMs < 0) {
    const absSeconds = Math.ceil(Math.abs(safeMs) / 1000);
    const mins = Math.floor(absSeconds / 60);
    const secs = absSeconds % 60;
    const prefix = showPlusOnNegative ? '+' : '-';
    return `${prefix}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  const totalSeconds = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCountdownMMSS(remainingMs: number): string {
  const safeMs = Number.isFinite(remainingMs) ? remainingMs : 0;
  if (safeMs < 0) {
    const overSeconds = Math.max(1, Math.floor(Math.abs(safeMs) / 1000));
    const mins = Math.floor(overSeconds / 60);
    const secs = overSeconds % 60;
    return `+${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const remSeconds = Math.ceil(safeMs / 1000);
  const mins = Math.floor(remSeconds / 60);
  const secs = remSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeTimerSnapshot(params: {
  running: boolean;
  accumulatedElapsedMs: number;
  lastResumeTimestampMs: number | null;
  slideAccumulatedElapsedMs: number;
  slideLastResumeTimestampMs: number | null;
  countdownMinutes: number;
  lastMinutesWarning: number;
  slideTargetSeconds?: number;
  slideWarningConfig?: SlidePacingWarningConfig;
  nowMs?: number;
}): TimerSnapshot {
  const now =
    typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const safeAccum = Number.isFinite(params.accumulatedElapsedMs)
    ? Math.max(0, params.accumulatedElapsedMs)
    : 0;
  const activeDelta =
    params.running &&
    params.lastResumeTimestampMs !== null &&
    Number.isFinite(params.lastResumeTimestampMs)
      ? Math.max(0, now - params.lastResumeTimestampMs)
      : 0;
  const totalElapsedMs = safeAccum + activeDelta;

  const safeSlideAccum = Number.isFinite(params.slideAccumulatedElapsedMs)
    ? Math.max(0, params.slideAccumulatedElapsedMs)
    : 0;
  const slideDelta =
    params.running &&
    params.slideLastResumeTimestampMs !== null &&
    Number.isFinite(params.slideLastResumeTimestampMs)
      ? Math.max(0, now - params.slideLastResumeTimestampMs)
      : 0;
  const slideElapsedMs = safeSlideAccum + slideDelta;

  const safeMinutes =
    Number.isFinite(params.countdownMinutes) && params.countdownMinutes > 0
      ? params.countdownMinutes
      : 15;
  const countdownTargetMs = safeMinutes * 60_000;
  const remainingMs = countdownTargetMs - totalElapsedMs;

  const safeWarningMin =
    Number.isFinite(params.lastMinutesWarning) && params.lastMinutesWarning >= 0
      ? params.lastMinutesWarning
      : 0;
  const warningThresholdMs = safeWarningMin * 60_000;
  const isLastMinutesWarning =
    remainingMs >= 0 && warningThresholdMs > 0 && remainingMs <= warningThresholdMs;

  const slideTargetMs =
    typeof params.slideTargetSeconds === 'number' &&
    Number.isFinite(params.slideTargetSeconds) &&
    params.slideTargetSeconds > 0
      ? params.slideTargetSeconds * 1000
      : 0;

  // Overall talk pacing: strictly 3-state live signal (on-track / warning / overtime) or idle
  let overallPacingStatus: LivePacingStatus = 'on-track';
  if (!params.running && totalElapsedMs === 0) {
    overallPacingStatus = 'idle';
  } else if (remainingMs < 0) {
    overallPacingStatus = 'overtime';
  } else if (isLastMinutesWarning) {
    overallPacingStatus = 'warning';
  }

  // Per-slide pacing: hybrid remaining-seconds window capped by ratio for short slides
  const slideWarningWindowMs = computeSlideWarningWindowMs(
    slideTargetMs,
    params.slideWarningConfig,
  );
  let slidePacingStatus: LivePacingStatus | null = null;
  if (slideTargetMs > 0) {
    if (!params.running && totalElapsedMs === 0 && slideElapsedMs === 0) {
      slidePacingStatus = 'idle';
    } else if (slideElapsedMs > slideTargetMs) {
      slidePacingStatus = 'overtime';
    } else if (slideWarningWindowMs > 0 && slideTargetMs - slideElapsedMs <= slideWarningWindowMs) {
      slidePacingStatus = 'warning';
    } else {
      slidePacingStatus = 'on-track';
    }
  }

  return {
    running: params.running,
    totalElapsedMs,
    countdownTargetMs,
    remainingMs,
    lastMinutesWarning: isLastMinutesWarning,
    slideElapsedMs,
    slideTargetMs,
    overallPacingStatus,
    slidePacingStatus,
    slideWarningWindowMs,
    pacingStatus: overallPacingStatus,
  };
}
