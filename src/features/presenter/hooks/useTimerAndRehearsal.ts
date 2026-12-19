import { useCallback, useMemo, useRef, useState } from 'react';
import { clampChimeVolume } from '../../../core/audio/ChimeEngine.ts';
import { DEFAULT_PREFS, storageService } from '../../../core/storage/StorageService.ts';
import type { PresenterPrefs } from '../../../core/storage/types.ts';
import { RehearsalTracker } from '../../../core/timer/RehearsalTracker.ts';
import { computeTimerSnapshot } from '../../../core/timer/TimerEngine.ts';
import { useChimeAlerts } from './useChimeAlerts.ts';

export interface TimerClockState {
  running: boolean;
  accumulatedElapsedMs: number;
  lastResumeTimestampMs: number | null;
  slideAccumulatedElapsedMs: number;
  slideLastResumeTimestampMs: number | null;
  countdownMinutes: number;
  lastMinutesWarning: number;
  slideTargetSeconds: number | undefined;
}

export interface UseTimerAndRehearsalOptions {
  currentPage: number;
  numPages: number;
  currentSlideTargetSeconds: number | undefined;
  targetSecondsByPage: Record<number, number | undefined>;
  statsModalOpen: boolean;
  onGlobalTargetSecondsChange: (seconds: number) => void;
}

export function useTimerAndRehearsal({
  currentPage,
  numPages,
  currentSlideTargetSeconds,
  targetSecondsByPage,
  statsModalOpen,
  onGlobalTargetSecondsChange,
}: UseTimerAndRehearsalOptions) {
  const rehearsalTrackerRef = useRef(new RehearsalTracker());

  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [accumulatedElapsedMs, setAccumulatedElapsedMs] = useState<number>(0);
  const [lastResumeMs, setLastResumeMs] = useState<number | null>(null);
  const [slideAccumulatedMs, setSlideAccumulatedMs] = useState<number>(0);
  const [slideLastResumeMs, setSlideLastResumeMs] = useState<number | null>(null);
  const [countdownMinutes, setCountdownMinutes] = useState<number>(DEFAULT_PREFS.countdownMinutes);
  const [countdownInputText, setCountdownInputText] = useState<string>(
    String(DEFAULT_PREFS.countdownMinutes),
  );
  const [lastMinutesWarning, setLastMinutesWarning] = useState<number>(
    DEFAULT_PREFS.lastMinutesWarning,
  );
  const [lastMinutesInputText, setLastMinutesInputText] = useState<string>(
    String(DEFAULT_PREFS.lastMinutesWarning),
  );
  const [autoStartTimerOnFirstNav, setAutoStartTimerOnFirstNav] = useState<boolean>(false);
  const [showSlidePacingBar, setShowSlidePacingBar] = useState<boolean>(true);
  const [showCurrentClock, setShowCurrentClock] = useState<boolean>(true);
  // Updated only on discrete timer events (start/pause/reset/navigate/refreshNowTick)
  // rather than a 200ms root interval, eliminating PresenterConsole re-renders while running.
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [primaryTimerView, setPrimaryTimerView] = useState<'remaining' | 'elapsed'>('remaining');
  const [chimeEnabled, setChimeEnabled] = useState<boolean>(false);
  const [chimeVolume, setChimeVolume] = useState<number>(0.7);
  const [chimeResetToken, setChimeResetToken] = useState<number>(0);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const timerRunningRef = useRef(timerRunning);
  timerRunningRef.current = timerRunning;
  const chimeEnabledRef = useRef(chimeEnabled);
  chimeEnabledRef.current = chimeEnabled;
  const onGlobalTargetSecondsChangeRef = useRef(onGlobalTargetSecondsChange);
  onGlobalTargetSecondsChangeRef.current = onGlobalTargetSecondsChange;

  const applyCountdownMinutes = useCallback((minutes: number) => {
    setNowTick(Date.now());
    setCountdownMinutes(minutes);
    setCountdownInputText(String(minutes));
  }, []);

  const applyLastMinutesWarning = useCallback((minutes: number) => {
    setNowTick(Date.now());
    setLastMinutesWarning(minutes);
    setLastMinutesInputText(String(minutes));
  }, []);

  const restoreTimerPrefs = useCallback((prefs: PresenterPrefs) => {
    setCountdownMinutes(prefs.countdownMinutes);
    setCountdownInputText(String(prefs.countdownMinutes));
    setLastMinutesWarning(prefs.lastMinutesWarning);
    setLastMinutesInputText(String(prefs.lastMinutesWarning));
    setAutoStartTimerOnFirstNav(Boolean(prefs.autoStartTimerOnFirstNav));
    setShowSlidePacingBar(prefs.showSlidePacingBar ?? true);
    setShowCurrentClock(prefs.showCurrentClock ?? true);
    const nextChime = Boolean(prefs.chimeEnabled);
    chimeEnabledRef.current = nextChime;
    setChimeEnabled(nextChime);
    setChimeVolume(clampChimeVolume(prefs.chimeVolume ?? DEFAULT_PREFS.chimeVolume ?? 0.7));
  }, []);

  const refreshNowTick = useCallback(() => {
    setNowTick(Date.now());
  }, []);

  const togglePrimaryTimerView = useCallback(() => {
    setPrimaryTimerView((prev) => (prev === 'remaining' ? 'elapsed' : 'remaining'));
  }, []);

  const handleChangeAutoStart = useCallback((checked: boolean) => {
    setAutoStartTimerOnFirstNav(checked);
    void storageService.savePrefs({ autoStartTimerOnFirstNav: checked });
  }, []);

  const handleChangeShowSlidePacingBar = useCallback((checked: boolean) => {
    setShowSlidePacingBar(checked);
    void storageService.savePrefs({ showSlidePacingBar: checked });
  }, []);

  const handleChangeShowCurrentClock = useCallback((checked: boolean) => {
    setShowCurrentClock(checked);
    void storageService.savePrefs({ showCurrentClock: checked });
  }, []);

  const handleToggleChime = useCallback(() => {
    const next = !chimeEnabledRef.current;
    chimeEnabledRef.current = next;
    setChimeEnabled(next);
    void storageService.savePrefs({ chimeEnabled: next });
  }, []);

  const handleChangeChimeVolume = useCallback((next: number) => {
    setChimeVolume(next);
    void storageService.savePrefs({ chimeVolume: next });
  }, []);

  const startTimer = useCallback(() => {
    const now = Date.now();
    setNowTick(now);
    rehearsalTrackerRef.current.start(currentPageRef.current, now);
    if (timerRunningRef.current) return;
    timerRunningRef.current = true;
    setTimerRunning(true);
    setLastResumeMs(now);
    setSlideLastResumeMs(now);
  }, []);

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setNowTick(now);
    rehearsalTrackerRef.current.pause(now);
    if (!timerRunningRef.current) return;
    timerRunningRef.current = false;
    setTimerRunning(false);
    setAccumulatedElapsedMs((prev) =>
      lastResumeMs !== null ? prev + Math.max(0, now - lastResumeMs) : prev,
    );
    setSlideAccumulatedMs((prev) =>
      slideLastResumeMs !== null ? prev + Math.max(0, now - slideLastResumeMs) : prev,
    );
    setLastResumeMs(null);
    setSlideLastResumeMs(null);
  }, [lastResumeMs, slideLastResumeMs]);

  const resetTimer = useCallback(() => {
    const now = Date.now();
    setNowTick(now);
    rehearsalTrackerRef.current.reset(currentPageRef.current);
    timerRunningRef.current = false;
    setTimerRunning(false);
    setAccumulatedElapsedMs(0);
    setLastResumeMs(null);
    setSlideAccumulatedMs(0);
    setSlideLastResumeMs(null);
    setChimeResetToken((n) => n + 1);
  }, []);

  const onNavigateSlideTimer = useCallback(
    (targetPage: number, keepSlideTimer: boolean, isDifferentPage: boolean) => {
      const now = Date.now();
      setNowTick(now);
      if (!keepSlideTimer) {
        setSlideAccumulatedMs(0);
        setSlideLastResumeMs(timerRunning ? now : null);
      }

      const willAutoStart = autoStartTimerOnFirstNav && !timerRunning && isDifferentPage;
      const nextRunning = timerRunning || willAutoStart;
      rehearsalTrackerRef.current.onPageChange(targetPage, nextRunning, now);

      if (willAutoStart) {
        timerRunningRef.current = true;
        setTimerRunning(true);
        setLastResumeMs(now);
        setSlideLastResumeMs(now);
      }
    },
    [autoStartTimerOnFirstNav, timerRunning],
  );

  const resetRehearsalTracker = useCallback((page: number) => {
    rehearsalTrackerRef.current.reset(page);
  }, []);

  const timerClockState = useMemo<TimerClockState>(
    () => ({
      running: timerRunning,
      accumulatedElapsedMs,
      lastResumeTimestampMs: lastResumeMs,
      slideAccumulatedElapsedMs: slideAccumulatedMs,
      slideLastResumeTimestampMs: slideLastResumeMs,
      countdownMinutes,
      lastMinutesWarning,
      slideTargetSeconds: currentSlideTargetSeconds,
    }),
    [
      timerRunning,
      accumulatedElapsedMs,
      lastResumeMs,
      slideAccumulatedMs,
      slideLastResumeMs,
      countdownMinutes,
      lastMinutesWarning,
      currentSlideTargetSeconds,
    ],
  );

  const timerClockStateRef = useRef<TimerClockState>(timerClockState);
  timerClockStateRef.current = timerClockState;

  const timerSnapshot = useMemo(
    () =>
      computeTimerSnapshot({
        ...timerClockState,
        nowMs: nowTick,
      }),
    [timerClockState, nowTick],
  );

  const getLiveRemainingMs = useCallback(
    () =>
      computeTimerSnapshot({
        ...timerClockStateRef.current,
        nowMs: Date.now(),
      }).remainingMs,
    [],
  );

  const { ringManual, lastBell } = useChimeAlerts({
    enabled: chimeEnabled,
    volume: chimeVolume,
    running: timerRunning,
    remainingMs: timerSnapshot.remainingMs,
    getRemainingMs: getLiveRemainingMs,
    lastMinutesWarning,
    countdownMinutes,
    resetToken: chimeResetToken,
  });

  const rehearsalReport = useMemo(() => {
    if (!statsModalOpen || numPages <= 0) return null;
    return rehearsalTrackerRef.current.buildReport(numPages, targetSecondsByPage, Date.now());
  }, [statsModalOpen, numPages, targetSecondsByPage, nowTick]);

  const commitDurationInput = useCallback(
    (raw: string) => {
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        const clamped = Math.min(600, Math.max(1, Math.round(parsed)));
        setNowTick(Date.now());
        setCountdownMinutes(clamped);
        setCountdownInputText(String(clamped));
        void storageService.savePrefs({ countdownMinutes: clamped });
        onGlobalTargetSecondsChangeRef.current(clamped * 60);
      } else {
        setCountdownInputText(String(countdownMinutes));
      }
    },
    [countdownMinutes],
  );

  const commitWarningInput = useCallback(
    (raw: string) => {
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        const clamped = Math.min(120, Math.max(0, Math.round(parsed)));
        setNowTick(Date.now());
        setLastMinutesWarning(clamped);
        setLastMinutesInputText(String(clamped));
        void storageService.savePrefs({ lastMinutesWarning: clamped });
      } else {
        setLastMinutesInputText(String(lastMinutesWarning));
      }
    },
    [lastMinutesWarning],
  );

  return {
    timerRunning,
    countdownMinutes,
    countdownInputText,
    setCountdownInputText,
    lastMinutesWarning,
    lastMinutesInputText,
    setLastMinutesInputText,
    autoStartTimerOnFirstNav,
    showSlidePacingBar,
    showCurrentClock,
    nowTick,
    primaryTimerView,
    chimeEnabled,
    chimeVolume,
    timerClockState,
    timerSnapshot,
    ringManual,
    lastBell,
    rehearsalReport,
    applyCountdownMinutes,
    applyLastMinutesWarning,
    restoreTimerPrefs,
    refreshNowTick,
    togglePrimaryTimerView,
    handleChangeAutoStart,
    handleChangeShowSlidePacingBar,
    handleChangeShowCurrentClock,
    handleToggleChime,
    handleChangeChimeVolume,
    startTimer,
    pauseTimer,
    resetTimer,
    onNavigateSlideTimer,
    resetRehearsalTracker,
    commitDurationInput,
    commitWarningInput,
  };
}
