import { useEffect, useRef, useState, type RefObject } from 'react';
import { Bell, BellOff, Settings } from 'lucide-react';
import { clampChimeVolume } from '../../../core/audio/ChimeEngine.ts';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import {
  computeTimerSnapshot,
  formatCountdownMMSS,
  formatDurationMMSS,
} from '../../../core/timer/TimerEngine.ts';
import type { TimerSnapshot } from '../../../core/timer/types.ts';
import type { TimerClockState } from '../hooks/useTimerAndRehearsal.ts';

function formatWallClock(nowMs: number): string {
  const d = new Date(nowMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildTimerDisplayKey(state: TimerClockState, nowMs: number): string {
  const snap = computeTimerSnapshot({ ...state, nowMs });
  return [
    formatCountdownMMSS(snap.remainingMs),
    formatDurationMMSS(snap.totalElapsedMs),
    formatDurationMMSS(snap.slideElapsedMs),
    snap.overallPacingStatus ?? snap.pacingStatus,
    snap.slidePacingStatus ?? 'none',
    snap.lastMinutesWarning ? '1' : '0',
    formatWallClock(nowMs),
  ].join('|');
}

export interface TimerPacingPanelProps {
  t: TranslationDict;
  timerSettingsRef: RefObject<HTMLDivElement | null>;
  primaryTimerView: 'remaining' | 'elapsed';
  timerClockState?: TimerClockState;
  timerSnapshot: TimerSnapshot;
  nowTick: number;
  timerRunning: boolean;
  countdownMinutes: number;
  countdownInputText: string;
  lastMinutesWarning: number;
  lastMinutesInputText: string;
  autoStartTimerOnFirstNav: boolean;
  showSlidePacingBar?: boolean;
  showCurrentClock?: boolean;
  chimeEnabled: boolean;
  chimeVolume: number;
  lastBellCount: number | null;
  timerSettingsOpen: boolean;
  currentSlideTargetSeconds: number | undefined;
  onTogglePrimaryTimerView: () => void;
  onToggleTimerSettings: () => void;
  onChangeCountdownInput: (value: string) => void;
  onCommitDurationInput: (raw: string) => void;
  onChangeLastMinutesInput: (value: string) => void;
  onCommitWarningInput: (raw: string) => void;
  onChangeAutoStart: (checked: boolean) => void;
  onChangeShowSlidePacingBar?: (checked: boolean) => void;
  onChangeShowCurrentClock?: (checked: boolean) => void;
  onToggleChime: () => void;
  onRingManual: (count: 1 | 3) => void;
  onChangeChimeVolume: (next: number) => void;
  onToggleTimerRunning: () => void;
  onResetTimer: () => void;
}

export function TimerPacingPanel({
  t,
  timerSettingsRef,
  primaryTimerView,
  timerClockState,
  timerSnapshot,
  nowTick,
  timerRunning,
  countdownMinutes,
  countdownInputText,
  lastMinutesWarning,
  lastMinutesInputText,
  autoStartTimerOnFirstNav,
  showSlidePacingBar = true,
  showCurrentClock = true,
  chimeEnabled,
  chimeVolume,
  lastBellCount,
  timerSettingsOpen,
  currentSlideTargetSeconds,
  onTogglePrimaryTimerView,
  onToggleTimerSettings,
  onChangeCountdownInput,
  onCommitDurationInput,
  onChangeLastMinutesInput,
  onCommitWarningInput,
  onChangeAutoStart,
  onChangeShowSlidePacingBar,
  onChangeShowCurrentClock,
  onToggleChime,
  onRingManual,
  onChangeChimeVolume,
  onToggleTimerRunning,
  onResetTimer,
}: TimerPacingPanelProps) {
  const [displayNowMs, setDisplayNowMs] = useState<number>(() => Math.max(nowTick, Date.now()));
  const timerClockStateRef = useRef<TimerClockState | undefined>(timerClockState);
  timerClockStateRef.current = timerClockState;
  const lastDisplayKeyRef = useRef<string>('');

  // Keep local display clock aligned whenever discrete parent timer events or settings change
  useEffect(() => {
    const syncNow = Math.max(nowTick, Date.now());
    setDisplayNowMs(syncNow);
    if (timerClockStateRef.current) {
      lastDisplayKeyRef.current = buildTimerDisplayKey(timerClockStateRef.current, syncNow);
    }
  }, [nowTick, timerClockState]);

  // Local lightweight clock subscription: updates only this panel and only when displayed second/status/minute changes
  useEffect(() => {
    if (!timerClockState) return undefined;
    const intervalMs = timerRunning ? 200 : 1000;
    const id = setInterval(() => {
      const state = timerClockStateRef.current;
      if (!state) return;
      const now = Date.now();
      const nextKey = buildTimerDisplayKey(state, now);
      if (nextKey !== lastDisplayKeyRef.current) {
        lastDisplayKeyRef.current = nextKey;
        setDisplayNowMs(now);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [timerRunning, Boolean(timerClockState)]);

  const effectiveNowMs = timerClockState ? displayNowMs : nowTick;
  const effectiveSnapshot = timerClockState
    ? computeTimerSnapshot({ ...timerClockState, nowMs: effectiveNowMs })
    : timerSnapshot;

  const displayTotalMs = timerRunning
    ? Math.floor(effectiveSnapshot.totalElapsedMs / 1000) * 1000
    : effectiveSnapshot.totalElapsedMs;
  const displaySlideMs = timerRunning
    ? Math.floor(effectiveSnapshot.slideElapsedMs / 1000) * 1000
    : effectiveSnapshot.slideElapsedMs;

  const targetMs = Math.max(1, effectiveSnapshot.countdownTargetMs);
  const progressPct = Math.min(100, Math.max(0, (displayTotalMs / targetMs) * 100));
  const hasOverallWarnWindow =
    lastMinutesWarning > 0 && lastMinutesWarning < countdownMinutes;
  const overallStatus = effectiveSnapshot.overallPacingStatus ?? effectiveSnapshot.pacingStatus;
  const barFillClass =
    overallStatus === 'overtime'
      ? 'bg-[var(--tp-danger-dot)] tp-bar-overtime'
      : overallStatus === 'warning'
        ? 'bg-[var(--tp-warn-dot)] tp-bar-warning'
        : 'bg-[var(--tp-text-primary)]';
  const compatLabel =
    overallStatus === 'overtime'
      ? t.pacingOvertime
      : overallStatus === 'warning'
        ? t.pacingWarning
        : t.pacingOnTrack;
  const compatEnglish =
    overallStatus === 'overtime'
      ? 'Overtime'
      : overallStatus === 'warning'
        ? 'Warning'
        : 'On track';

  const hasSlideTarget = effectiveSnapshot.slideTargetMs > 0;
  const slideStatus = hasSlideTarget
    ? (effectiveSnapshot.slidePacingStatus ??
        (effectiveSnapshot.slideElapsedMs > effectiveSnapshot.slideTargetMs
          ? 'overtime'
          : 'on-track'))
    : null;
  const effectiveSlideStatus = showSlidePacingBar ? slideStatus : null;
  const slideProgressPct = hasSlideTarget
    ? Math.min(100, Math.max(0, (displaySlideMs / effectiveSnapshot.slideTargetMs) * 100))
    : 0;
  const prevProgressPctRef = useRef(progressPct);
  const isOverallResetting = progressPct < prevProgressPctRef.current;
  useEffect(() => {
    prevProgressPctRef.current = progressPct;
  }, [progressPct]);

  const prevSlideProgressPctRef = useRef(slideProgressPct);
  const isSlideResetting = slideProgressPct < prevSlideProgressPctRef.current;
  useEffect(() => {
    prevSlideProgressPctRef.current = slideProgressPct;
  }, [slideProgressPct]);

  const overallMotionClass =
    timerRunning && !isOverallResetting
      ? 'transition-[clip-path] duration-1000 ease-linear motion-reduce:transition-none'
      : 'transition-none';
  const slideMotionClass =
    timerRunning && !isSlideResetting
      ? 'transition-[clip-path] duration-1000 ease-linear motion-reduce:transition-none'
      : 'transition-none';
  const slideWarnWindowMs = effectiveSnapshot.slideWarningWindowMs ?? 0;
  const slideBarFillClass =
    slideStatus === 'overtime'
      ? 'bg-[var(--tp-danger-dot)] tp-bar-overtime'
      : slideStatus === 'warning'
        ? 'bg-[var(--tp-warn-dot)] tp-bar-warning'
        : 'bg-[var(--tp-text-primary)]/50';
  const slideStatusLabel =
    slideStatus === 'overtime'
      ? t.pacingOvertime
      : slideStatus === 'warning'
        ? t.pacingWarning
        : t.pacingOnTrack;
  const slideWarnSecDisplay = Math.round(slideWarnWindowMs / 1000);

  return (
    <section
      data-testid="timer-panel"
      data-coachmark-group="timer"
      data-coachmark-block="timer-instrument"
      aria-label={t.ariaTimerPanel}
      className="relative col-span-7 flex min-w-0 flex-col justify-between bg-[var(--tp-bg-panel)] p-2.5 text-xs"
    >
      {/* Header Row: Mode Label + Quiet Bell Indicator + Gear Popover */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePrimaryTimerView}
            title={t.timerPrimarySwapTitle}
            className="text-[11px] font-medium text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {primaryTimerView === 'remaining' ? t.remaining : t.elapsed}
          </button>
        </div>

        <div ref={timerSettingsRef} className="relative flex items-center gap-1.5">
          {chimeEnabled && (
            <span
              data-testid="chime-active-indicator"
              title={t.chimeToggleTooltip}
              className="inline-flex items-center text-[var(--tp-info)]"
            >
              <Bell className="h-3 w-3" aria-hidden="true" />
            </span>
          )}
          <button
            type="button"
            data-testid="timer-settings-button"
            aria-haspopup="dialog"
            aria-expanded={timerSettingsOpen}
            aria-label={t.timerSettingsAria}
            title={t.timerSettingsAria}
            onClick={onToggleTimerSettings}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-[2px] border transition-colors ${
              timerSettingsOpen
                ? 'border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-muted)] hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)]'
            }`}
          >
            <Settings className="h-3 w-3" aria-hidden="true" />
          </button>

          {/* Timer & Chime Settings Popover */}
          {timerSettingsOpen && (
            <div
              role="dialog"
              data-testid="timer-settings-popover"
              aria-label={t.timerSettingsTitle}
              className="absolute top-full right-0 z-30 mt-1 w-64 border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] p-3 text-xs text-[var(--tp-text-primary)]"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[var(--tp-border-hairline)] pb-1.5">
                <span className="text-xs font-medium text-[var(--tp-text-primary)]">
                  {t.timerSettingsTitle}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <label className="flex min-w-0 flex-col text-[var(--tp-text-muted)]">
                  <span className="truncate">{t.durationMin}</span>
                  <input
                    type="number"
                    aria-label={t.ariaCountdownDuration}
                    value={countdownInputText}
                    onChange={(e) => onChangeCountdownInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        onCommitDurationInput(countdownInputText);
                      }
                    }}
                    onBlur={() => onCommitDurationInput(countdownInputText)}
                    className="mt-0.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-xs tabular-nums text-[var(--tp-text-primary)]"
                  />
                </label>

                <label className="flex min-w-0 flex-col text-[var(--tp-text-muted)]">
                  <span className="truncate">{t.warningMin}</span>
                  <input
                    type="number"
                    aria-label={t.ariaLastMinutesWarning}
                    value={lastMinutesInputText}
                    onChange={(e) => onChangeLastMinutesInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        onCommitWarningInput(lastMinutesInputText);
                      }
                    }}
                    onBlur={() => onCommitWarningInput(lastMinutesInputText)}
                    className="mt-0.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-xs tabular-nums text-[var(--tp-text-primary)]"
                  />
                </label>
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--tp-text-primary)]" title={t.autoStart}>
                <input
                  type="checkbox"
                  aria-label={t.ariaAutoStartTimer}
                  checked={autoStartTimerOnFirstNav}
                  onChange={(e) => onChangeAutoStart(e.target.checked)}
                />
                <span>{t.autoStart}</span>
              </label>

              {onChangeShowSlidePacingBar && (
                <label
                  className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--tp-text-primary)]"
                  title={t.showSlidePacingBarToggle}
                >
                  <input
                    type="checkbox"
                    data-testid="toggle-slide-pacing-bar"
                    aria-label={t.showSlidePacingBarToggle}
                    checked={showSlidePacingBar}
                    onChange={(e) => onChangeShowSlidePacingBar(e.target.checked)}
                  />
                  <span>{t.showSlidePacingBarToggle}</span>
                </label>
              )}

              {onChangeShowCurrentClock && (
                <label
                  className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--tp-text-primary)]"
                  title={t.showCurrentClockToggle}
                >
                  <input
                    type="checkbox"
                    data-testid="toggle-current-clock"
                    aria-label={t.showCurrentClockToggle}
                    checked={showCurrentClock}
                    onChange={(e) => onChangeShowCurrentClock(e.target.checked)}
                  />
                  <span>{t.showCurrentClockToggle}</span>
                </label>
              )}

              {/* Conference Chime Controls */}
              <div
                data-testid="chime-controls"
                data-last-bell={lastBellCount !== null ? String(lastBellCount) : ''}
                className="mt-2.5 space-y-2 border-t border-[var(--tp-border-hairline)] pt-2 text-[10px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="chime-toggle"
                    aria-pressed={chimeEnabled}
                    title={t.chimeToggleTooltip}
                    onClick={onToggleChime}
                    className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-1 font-medium transition-colors ${
                      chimeEnabled
                        ? 'border-[var(--tp-info-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-info)]'
                        : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-muted)] hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]'
                    }`}
                  >
                    {chimeEnabled ? (
                      <Bell className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <BellOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{t.chimeLabel}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="chime-test-1"
                      title={t.chimeTest1Label}
                      aria-label={t.chimeTest1Label}
                      onClick={() => onRingManual(1)}
                      className="inline-flex items-center gap-0.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-[10px] font-semibold text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                    >
                      <Bell className="h-2.5 w-2.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                      <span>1</span>
                    </button>
                    <button
                      type="button"
                      data-testid="chime-ring-3"
                      title={t.chimeRing3Label}
                      aria-label={t.chimeRing3Label}
                      onClick={() => onRingManual(3)}
                      className="inline-flex items-center gap-0.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-[10px] font-semibold text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                    >
                      <Bell className="h-2.5 w-2.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                      <span>3</span>
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  data-testid="chime-volume"
                  aria-label={t.chimeVolumeLabel}
                  title={t.chimeVolumeLabel}
                  min={0}
                  max={1}
                  step={0.1}
                  value={chimeVolume}
                  onChange={(e) =>
                    onChangeChimeVolume(clampChimeVolume(Number.parseFloat(e.target.value)))
                  }
                  className="h-1.5 w-full cursor-pointer accent-[var(--tp-info)]"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Primary Large Instrument Readout (40-44px tabular-nums, click to swap) */}
      <button
        type="button"
        onClick={onTogglePrimaryTimerView}
        title={t.timerPrimarySwapTitle}
        className="my-1 rounded-[2px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tp-accent)]"
      >
        {primaryTimerView === 'remaining' ? (
          <div
            data-testid="countdown-timer"
            className={`font-mono text-[40px] leading-none font-bold tracking-tight tabular-nums xl:text-[44px] ${
              effectiveSnapshot.remainingMs < 0
                ? 'text-[var(--tp-danger)] overtime'
                : effectiveSnapshot.lastMinutesWarning
                  ? 'text-[var(--tp-warn)] warning'
                  : 'text-[var(--tp-text-primary)]'
            }`}
          >
            {formatCountdownMMSS(effectiveSnapshot.remainingMs)}
          </div>
        ) : (
          <div
            data-testid="elapsed-timer"
            aria-label={t.ariaElapsedTime}
            className="font-mono text-[40px] leading-none font-bold tracking-tight tabular-nums text-[var(--tp-text-primary)] xl:text-[44px]"
          >
            {formatDurationMMSS(effectiveSnapshot.totalElapsedMs)}
          </div>
        )}
      </button>

      {/* Single-Line Mono Secondary Readout: Clock · Secondary Timer · Slide Timer */}
      <div className="flex h-4 min-w-0 flex-nowrap items-center gap-x-3 overflow-hidden whitespace-nowrap font-mono text-[11px] leading-4 tabular-nums text-[var(--tp-text-muted)]">
        {showCurrentClock && (
          <>
            <span className="shrink-0 whitespace-nowrap">
              {t.timerShortClock}{' '}
              <strong
                data-testid="wall-clock"
                className="font-semibold text-[var(--tp-text-primary)]"
              >
                {formatWallClock(effectiveNowMs)}
              </strong>
            </span>{' '}
          </>
        )}
        {primaryTimerView === 'remaining' ? (
          <span className="shrink-0 whitespace-nowrap">
            {t.timerShortElapsed}{' '}
            <strong
              data-testid="elapsed-timer"
              aria-label={t.ariaElapsedTime}
              className="font-semibold text-[var(--tp-text-primary)]"
            >
              {formatDurationMMSS(effectiveSnapshot.totalElapsedMs)}
            </strong>
          </span>
        ) : (
          <span className="shrink-0 whitespace-nowrap">
            {t.timerShortRemaining}{' '}
            <strong
              data-testid="countdown-timer"
              className={`font-semibold ${
                effectiveSnapshot.remainingMs < 0
                  ? 'text-[var(--tp-danger)] overtime'
                  : effectiveSnapshot.lastMinutesWarning
                    ? 'text-[var(--tp-warn)] warning'
                    : 'text-[var(--tp-text-primary)]'
              }`}
            >
              {formatCountdownMMSS(effectiveSnapshot.remainingMs)}
            </strong>
          </span>
        )}{' '}
        <span className="shrink-0 whitespace-nowrap">
          {t.timerShortSlide}{' '}
          <strong
            data-testid="slide-elapsed"
            className={`font-semibold ${
              effectiveSlideStatus === 'overtime'
                ? 'text-[var(--tp-danger)]'
                : effectiveSlideStatus === 'warning'
                  ? 'text-[var(--tp-warn)]'
                  : 'text-[var(--tp-text-primary)]'
            }`}
          >
            {formatDurationMMSS(effectiveSnapshot.slideElapsedMs)}
          </strong>
          {currentSlideTargetSeconds
            ? ` / ${formatDurationMMSS(currentSlideTargetSeconds * 1000)}`
            : ''}
        </span>
      </div>

      {/* Horizontal Timeline Pacing Bars (Overall + Optional Per-Slide Target) */}
      <div className="my-2 flex h-4 shrink-0 flex-col justify-start gap-1.5">
        <div
          data-testid="pacing-badge"
          data-pacing={overallStatus}
          title={
            hasOverallWarnWindow
              ? `${compatLabel} — ${t.pacingBarTooltip.replace('{min}', String(lastMinutesWarning))}`
              : compatLabel
          }
          className="flex shrink-0 items-center"
        >
          <div className="relative h-1.5 flex-1 bg-[var(--tp-border-hairline)] [contain:strict]">
            <div className="h-full w-full overflow-hidden">
              <div
                className={`h-full w-full ${overallMotionClass} ${barFillClass}`}
                style={{ clipPath: `inset(0 ${100 - progressPct}% 0 0)` }}
              />
            </div>
          </div>
          <span className="sr-only">{compatEnglish}</span>
        </div>

        {showSlidePacingBar && hasSlideTarget && slideStatus && (
          <div
            data-testid="slide-pacing-bar"
            data-slide-pacing={slideStatus}
            title={
              slideWarnSecDisplay > 0
                ? `${slideStatusLabel} — ${t.slidePacingBarTooltip.replace('{sec}', String(slideWarnSecDisplay))}`
                : `${slideStatusLabel} — ${t.slidePacingBarLabel}`
            }
            className="flex shrink-0 items-center"
          >
            <div className="relative h-1 flex-1 bg-[var(--tp-border-hairline)] [contain:strict]">
              <div className="h-full w-full overflow-hidden">
                <div
                  className={`h-full w-full ${slideMotionClass} ${slideBarFillClass}`}
                  style={{ clipPath: `inset(0 ${100 - slideProgressPct}% 0 0)` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Controls: Single Start/Pause Toggle + Reset (Neutral, Never Lit Orange When Stopped) */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          data-testid="timer-toggle-button"
          onClick={onToggleTimerRunning}
          className={`inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[2px] border px-2 text-xs font-medium transition-colors ${
            timerRunning
              ? 'border-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-ok)] hover:bg-[var(--tp-bg-hover)]'
              : 'border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
          }`}
        >
          {timerRunning && (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--tp-ok-dot)]" />
          )}
          <span>{timerRunning ? t.pause : t.start}</span>
        </button>
        <button
          type="button"
          onClick={onResetTimer}
          className="inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 text-xs font-medium text-[var(--tp-text-muted)] transition-colors hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)]"
        >
          {t.reset}
        </button>
      </div>
    </section>
  );
}
