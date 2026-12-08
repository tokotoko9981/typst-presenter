import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChimeEngine,
  createResetChimeLatch,
  createSeededChimeLatch,
  evaluateChimeStage,
  type ChimeLatchState,
} from '../../../core/audio/ChimeEngine.ts';

const CHIME_POLL_INTERVAL_MS = 200;

export interface UseChimeAlertsOptions {
  enabled: boolean;
  volume: number;
  running: boolean;
  remainingMs: number;
  getRemainingMs?: () => number;
  lastMinutesWarning: number;
  countdownMinutes: number;
  resetToken: number;
}

export interface UseChimeAlertsResult {
  ringManual: (count: 1 | 2 | 3) => boolean;
  lastBell: { count: 1 | 2 | 3; ts: number } | null;
}

export function useChimeAlerts({
  enabled,
  volume,
  running,
  remainingMs,
  getRemainingMs,
  lastMinutesWarning,
  countdownMinutes,
  resetToken,
}: UseChimeAlertsOptions): UseChimeAlertsResult {
  const engineRef = useRef<ChimeEngine | null>(null);
  const latchRef = useRef<ChimeLatchState>(createResetChimeLatch());
  const prevEnabledRef = useRef<boolean>(enabled);
  const getRemainingMsRef = useRef(getRemainingMs);
  getRemainingMsRef.current = getRemainingMs;
  const volumeRef = useRef<number>(volume);
  volumeRef.current = volume;
  const [lastBell, setLastBell] = useState<{ count: 1 | 2 | 3; ts: number } | null>(null);

  if (!engineRef.current) {
    engineRef.current = new ChimeEngine();
  }

  useEffect(() => {
    if (!engineRef.current) {
      engineRef.current = new ChimeEngine();
    }
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Reset double-fire latch on timer reset or target config change
  useEffect(() => {
    latchRef.current = createResetChimeLatch();
  }, [resetToken, countdownMinutes, lastMinutesWarning]);

  // Seed latch if user turns chime ON mid-talk so already-passed thresholds don't blast immediately
  useEffect(() => {
    const wasEnabled = prevEnabledRef.current;
    prevEnabledRef.current = enabled;
    if (!wasEnabled && enabled && running) {
      const warningThresholdMs = Math.max(0, lastMinutesWarning) * 60_000;
      const currentRemainingMs = getRemainingMsRef.current
        ? getRemainingMsRef.current()
        : remainingMs;
      latchRef.current = createSeededChimeLatch(currentRemainingMs, warningThresholdMs);
    }
  }, [enabled, running, remainingMs, lastMinutesWarning]);

  // Evaluate conference bell thresholds (1: warning, 2: 00:00, 3: +1 min overtime)
  // When getRemainingMs is provided, poll via Ref without triggering parent React re-renders.
  useEffect(() => {
    const warningThresholdMs = Math.max(0, lastMinutesWarning) * 60_000;
    const evaluate = () => {
      const currentRemainingMs = getRemainingMsRef.current
        ? getRemainingMsRef.current()
        : remainingMs;
      const { ringCount, nextLatch } = evaluateChimeStage({
        enabled,
        running,
        remainingMs: currentRemainingMs,
        warningThresholdMs,
        latch: latchRef.current,
      });
      latchRef.current = nextLatch;
      if (ringCount !== null) {
        engineRef.current?.ring(ringCount, volumeRef.current);
        setLastBell({ count: ringCount, ts: Date.now() });
      }
    };

    evaluate();

    if (!enabled || !running || !getRemainingMs) {
      return undefined;
    }

    const id = setInterval(evaluate, CHIME_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [enabled, running, remainingMs, getRemainingMs, lastMinutesWarning]);

  const ringManual = useCallback(
    (count: 1 | 2 | 3): boolean => {
      const played = engineRef.current?.ring(count, volume) ?? false;
      setLastBell({ count, ts: Date.now() });
      return played;
    },
    [volume],
  );

  return { ringManual, lastBell };
}
