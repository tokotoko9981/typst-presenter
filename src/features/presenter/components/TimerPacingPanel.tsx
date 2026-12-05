import type { RefObject } from 'react';
import { Bell, BellOff, Settings } from 'lucide-react';
import { clampChimeVolume } from '../../../core/audio/ChimeEngine.ts';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import {
  formatCountdownMMSS,
  formatDurationMMSS,
} from '../../../core/timer/TimerEngine.ts';
import type { TimerSnapshot } from '../../../core/timer/types.ts';

function formatWallClock(nowMs: number): string {
  const d = new Date(nowMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface TimerPacingPanelProps {
  t: TranslationDict;
  timerSettingsRef: RefObject<HTMLDivElement | null>;
  primaryTimerView: 'remaining' | 'elapsed';
  timerSnapshot: TimerSnapshot;
  nowTick: number;
  timerRunning: boolean;
  countdownMinutes: number;
  countdownInputText: string;
  lastMinutesWarning: number;
  lastMinutesInputText: string;
  autoStartTimerOnFirstNav: boolean;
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
  timerSnapshot,
  nowTick,
  timerRunning,
  countdownMinutes,
  countdownInputText,
  lastMinutesWarning,
  lastMinutesInputText,
  autoStartTimerOnFirstNav,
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
  onToggleChime,
  onRingManual,
  onChangeChimeVolume,
  onToggleTimerRunning,
  onResetTimer,
}: TimerPacingPanelProps) {
  const targetMs = Math.max(1, timerSnapshot.countdownTargetMs);
  const progressPct = Math.min(100, Math.max(0, (timerSnapshot.totalElapsedMs / targetMs) * 100));
  const warnPct =
    lastMinutesWarning > 0 && lastMinutesWarning < countdownMinutes
      ? Math.max(
          0,
          Math.min(100, ((countdownMinutes - lastMinutesWarning) / countdownMinutes) * 100),
        )
      : null;
  const barFillClass =
    timerSnapshot.pacingStatus === 'overtime'
      ? 'bg-red-500'
      : timerSnapshot.pacingStatus === 'warning'
        ? 'bg-amber-500'
        : timerSnapshot.pacingStatus === 'ahead'
          ? 'bg-emerald-500'
          : 'bg-[var(--tp-text-primary)]';
  const compatLabel =
    timerSnapshot.pacingStatus === 'overtime'
      ? t.pacingOvertime
      : timerSnapshot.pacingStatus === 'warning'
        ? t.pacingWarning
        : timerSnapshot.pacingStatus === 'ahead'
          ? t.pacingAhead
          : t.pacingOnTrack;
  const compatEnglish =
    timerSnapshot.pacingStatus === 'overtime'
      ? 'Overtime'
      : timerSnapshot.pacingStatus === 'warning'
        ? 'Warning'
        : timerSnapshot.pacingStatus === 'ahead'
          ? 'Ahead'
          : 'On track';

  return (
    <section
      data-testid="timer-panel"
      data-coachmark-group="timer"
      data-coachmark-block="timer-instrument"
      aria-label="Timer panel"
      className="relative col-span-7 flex flex-col justify-between bg-[var(--tp-bg-panel)] p-2.5 text-xs"
    >
      {/* Header Row: Mode Label + Quiet Bell Indicator + Gear Popover */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePrimaryTimerView}
            title={t.timerPrimarySwapTitle}
            className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {primaryTimerView === 'remaining' ? t.remaining : t.elapsed}
          </button>
          {timerSnapshot.lastMinutesWarning && (
            <span
              data-status="warning"
              data-warning="true"
              data-testid="timer-warning-badge"
              className="rounded-[2px] border border-amber-500/60 bg-amber-500/15 px-1 py-0.2 font-mono text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400"
            >
              {t.warn}
            </span>
          )}
        </div>

        <div ref={timerSettingsRef} className="relative flex items-center gap-1.5">
          {chimeEnabled && (
            <span
              data-testid="chime-active-indicator"
              title={t.chimeToggleTooltip}
              className="inline-flex items-center text-amber-600 dark:text-amber-400"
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
            className={`inline-flex h-6 w-6 items-center justify-center rounded-[3px] border transition ${
              timerSettingsOpen
                ? 'border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] text-[var(--tp-bg-canvas)]'
                : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-muted)] hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]'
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
              className="absolute top-full right-0 z-40 mt-1 w-64 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] p-3 text-xs text-[var(--tp-text-primary)]"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[var(--tp-border-hairline)] pb-1.5">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--tp-text-muted)]">
                  {t.timerSettingsTitle}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <label className="flex min-w-0 flex-col text-[var(--tp-text-muted)]">
                  <span className="truncate">{t.durationMin}</span>
                  <input
                    type="number"
                    aria-label="Countdown duration (min)"
                    value={countdownInputText}
                    onChange={(e) => onChangeCountdownInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        onCommitDurationInput(countdownInputText);
                      }
                    }}
                    onBlur={() => onCommitDurationInput(countdownInputText)}
                    className="mt-0.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-xs tabular-nums text-[var(--tp-text-primary)]"
                  />
                </label>

                <label className="flex min-w-0 flex-col text-[var(--tp-text-muted)]">
                  <span className="truncate">{t.warningMin}</span>
                  <input
                    type="number"
                    aria-label="Last minutes warning"
                    value={lastMinutesInputText}
                    onChange={(e) => onChangeLastMinutesInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        onCommitWarningInput(lastMinutesInputText);
                      }
                    }}
                    onBlur={() => onCommitWarningInput(lastMinutesInputText)}
                    className="mt-0.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-xs tabular-nums text-[var(--tp-text-primary)]"
                  />
                </label>
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--tp-text-primary)]" title={t.autoStart}>
                <input
                  type="checkbox"
                  aria-label="Auto-start timer"
                  checked={autoStartTimerOnFirstNav}
                  onChange={(e) => onChangeAutoStart(e.target.checked)}
                />
                <span>{t.autoStart}</span>
              </label>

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
                    className={`inline-flex items-center gap-1 rounded-[3px] border px-2 py-1 font-medium transition ${
                      chimeEnabled
                        ? 'border-amber-500/70 bg-amber-500/15 text-amber-700 dark:text-amber-300'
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
                      className="inline-flex items-center gap-0.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-[10px] font-semibold text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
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
                      className="inline-flex items-center gap-0.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-1 font-mono text-[10px] font-semibold text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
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
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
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
        className="my-1 text-left focus:outline-none"
      >
        {primaryTimerView === 'remaining' ? (
          <div
            data-testid="countdown-timer"
            className={`font-mono text-[40px] leading-none font-bold tracking-tight tabular-nums xl:text-[44px] ${
              timerSnapshot.remainingMs < 0
                ? 'text-red-600 dark:text-red-400 overtime'
                : timerSnapshot.lastMinutesWarning
                  ? 'text-amber-600 dark:text-amber-400 warning'
                  : 'text-[var(--tp-text-primary)]'
            }`}
          >
            {formatCountdownMMSS(timerSnapshot.remainingMs)}
          </div>
        ) : (
          <div
            data-testid="elapsed-timer"
            aria-label="Elapsed time"
            className="font-mono text-[40px] leading-none font-bold tracking-tight tabular-nums text-[var(--tp-text-primary)] xl:text-[44px]"
          >
            {formatDurationMMSS(timerSnapshot.totalElapsedMs)}
          </div>
        )}
      </button>

      {/* Single-Line Mono Secondary Readout: Clock · Secondary Timer · Slide Timer */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
        <span className="whitespace-nowrap">
          {t.timerShortClock}{' '}
          <strong
            data-testid="wall-clock"
            className="font-semibold text-[var(--tp-text-primary)]"
          >
            {formatWallClock(nowTick)}
          </strong>
        </span>{' '}
        {primaryTimerView === 'remaining' ? (
          <span className="whitespace-nowrap">
            {t.timerShortElapsed}{' '}
            <strong
              data-testid="elapsed-timer"
              aria-label="Elapsed time"
              className="font-semibold text-[var(--tp-text-primary)]"
            >
              {formatDurationMMSS(timerSnapshot.totalElapsedMs)}
            </strong>
          </span>
        ) : (
          <span className="whitespace-nowrap">
            {t.timerShortRemaining}{' '}
            <strong
              data-testid="countdown-timer"
              className={`font-semibold ${
                timerSnapshot.remainingMs < 0
                  ? 'text-red-600 dark:text-red-400 overtime'
                  : timerSnapshot.lastMinutesWarning
                    ? 'text-amber-600 dark:text-amber-400 warning'
                    : 'text-[var(--tp-text-primary)]'
              }`}
            >
              {formatCountdownMMSS(timerSnapshot.remainingMs)}
            </strong>
          </span>
        )}{' '}
        <span className="whitespace-nowrap">
          {t.timerShortSlide}{' '}
          <strong
            data-testid="slide-elapsed"
            className="font-semibold text-[var(--tp-text-primary)]"
          >
            {formatDurationMMSS(timerSnapshot.slideElapsedMs)}
          </strong>
          {currentSlideTargetSeconds
            ? ` / ${formatDurationMMSS(currentSlideTargetSeconds * 1000)}`
            : ''}
        </span>
      </div>

      {/* Horizontal Timeline Pacing Bar */}
      <div
        data-testid="pacing-badge"
        data-pacing={timerSnapshot.pacingStatus}
        title={compatLabel}
        className="my-2 flex items-center"
      >
        <div className="relative h-1.5 flex-1 overflow-hidden bg-[var(--tp-border-hairline)]">
          <div
            className={`h-full transition-all duration-200 ${barFillClass}`}
            style={{ width: `${progressPct}%` }}
          />
          {warnPct !== null && (
            <span
              aria-hidden="true"
              style={{ left: `${warnPct}%` }}
              className="absolute top-0 bottom-0 w-px bg-[var(--tp-bg-canvas)] opacity-90"
            />
          )}
        </div>
        <span className="sr-only">{compatEnglish}</span>
      </div>

      {/* Controls: Single Start/Pause Toggle + Reset (Neutral, Never Lit Orange When Stopped) */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          data-testid="timer-toggle-button"
          onClick={onToggleTimerRunning}
          className={`inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[3px] border px-2 text-xs font-medium transition ${
            timerRunning
              ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400'
              : 'border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
          }`}
        >
          {timerRunning && (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          )}
          <span>{timerRunning ? t.pause : t.start}</span>
        </button>
        <button
          type="button"
          onClick={onResetTimer}
          className="inline-flex h-7 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 text-xs font-medium text-[var(--tp-text-muted)] transition hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)]"
        >
          {t.reset}
        </button>
      </div>
    </section>
  );
}
