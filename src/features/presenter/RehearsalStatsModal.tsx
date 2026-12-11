import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../core/i18n/I18nContext.tsx';
import { hasRepeatedPageLabels } from '../../core/notes/logicalSlides.ts';
import {
  aggregateReportByLogicalSlide,
  type RehearsalReport,
  type SlideTimingSummary,
} from '../../core/timer/RehearsalTracker.ts';
import { formatDurationMMSS } from '../../core/timer/TimerEngine.ts';
import { useDialogFocusTrap } from './hooks/useDialogFocusTrap.ts';

export interface RehearsalStatsModalProps {
  report: RehearsalReport;
  deckFileName: string;
  pageLabels?: string[] | null;
  onClose: () => void;
  onJumpToSlide: (page: number) => void;
  onApplyActualAsTargets: (targets: Record<number, number>) => void;
  onExportMarkdown: () => void;
  onExportCsv: () => void;
}

function getStatusBadgeClasses(status: SlideTimingSummary['status']): string {
  switch (status) {
    case 'overtime':
      return 'border border-red-500/70 bg-red-500/15 text-red-700 dark:text-red-400';
    case 'ahead':
      return 'border border-emerald-500/70 bg-emerald-500/15 text-emerald-800 dark:text-emerald-400';
    case 'on-track':
      return 'border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)]';
    case 'no-target':
    default:
      return 'border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-muted)]';
  }
}

function getProgressBarClasses(status: SlideTimingSummary['status']): string {
  switch (status) {
    case 'overtime':
      return 'bg-red-500';
    case 'ahead':
      return 'bg-emerald-500';
    case 'on-track':
      return 'bg-[var(--tp-text-primary)]';
    case 'no-target':
    default:
      return 'bg-[var(--tp-text-muted)]/50';
  }
}

function formatDeltaSeconds(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded > 0) return `+${rounded}s`;
  return `${rounded}s`;
}

export function RehearsalStatsModal({
  report,
  deckFileName,
  pageLabels,
  onClose,
  onJumpToSlide,
  onApplyActualAsTargets,
  onExportMarkdown,
  onExportCsv,
}: RehearsalStatsModalProps) {
  const { t } = useI18n();
  const hasLogicalGroups = useMemo(
    () => hasRepeatedPageLabels(pageLabels, report.totalPages),
    [pageLabels, report.totalPages],
  );
  const [groupByLogical, setGroupByLogical] = useState<boolean>(hasLogicalGroups);
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(dialogRef, true);

  const logicalAggregated = useMemo(() => {
    if (!hasLogicalGroups || !groupByLogical) {
      return null;
    }
    return aggregateReportByLogicalSlide(report, pageLabels);
  }, [hasLogicalGroups, groupByLogical, report, pageLabels]);

  const displayedSlides = useMemo(
    () =>
      logicalAggregated
        ? logicalAggregated.logicalSlides.map((ls) => ({
            ...ls,
            displayTitle:
              ls.pages.length > 1
                ? `${t.slideLabel} ${ls.label} (p.${ls.pages[0]}-${ls.pages[ls.pages.length - 1]})`
                : `${t.slideLabel} ${ls.label}`,
          }))
        : report.slides.map((s) => ({
            ...s,
            displayTitle: `${t.slideLabel} ${s.page}`,
          })),
    [logicalAggregated, report.slides, t.slideLabel],
  );

  const effectiveTotalTargetSeconds = logicalAggregated
    ? logicalAggregated.totalTargetSeconds
    : report.totalTargetSeconds;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const maxActualSeconds = useMemo(
    () =>
      displayedSlides.reduce(
        (max, slide) => (slide.actualSeconds > max ? slide.actualSeconds : max),
        0,
      ),
    [displayedSlides],
  );

  const derivedTargets = useMemo(() => {
    const targets: Record<number, number> = {};
    for (const slide of report.slides) {
      if (slide.visits > 0 || slide.actualSeconds > 0) {
        targets[slide.page] = Math.max(1, Math.round(slide.actualSeconds));
      }
    }
    return targets;
  }, [report.slides]);

  const hasApplicableTargets = Object.keys(derivedTargets).length > 0;
  const totalDelta =
    effectiveTotalTargetSeconds > 0 && report.slidesVisited > 0
      ? report.totalActualSeconds - effectiveTotalTargetSeconds
      : null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Rehearsal timing analytics"
      data-testid="rehearsal-stats-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--tp-text-primary)]">
              {t.rehearsalTitle}
            </h2>
            <p className="truncate font-mono text-xs text-[var(--tp-text-muted)]">
              {deckFileName || t.presentationFallback}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hasLogicalGroups && (
              <button
                type="button"
                data-testid="rehearsal-logical-toggle"
                aria-pressed={groupByLogical}
                onClick={() => setGroupByLogical((prev) => !prev)}
                className={`shrink-0 rounded-[3px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  groupByLogical
                    ? 'border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] text-[var(--tp-bg-canvas)]'
                    : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]'
                }`}
              >
                {groupByLogical ? t.rehearsalGroupLogical : t.rehearsalGroupPhysical}
              </button>
            )}
            {totalDelta !== null && (
              <span
                className={`shrink-0 rounded-[2px] border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                  totalDelta > 0
                    ? 'border-red-500/70 bg-red-500/15 text-red-700 dark:text-red-400'
                    : 'border-emerald-500/70 bg-emerald-500/15 text-emerald-800 dark:text-emerald-400'
                }`}
              >
                {t.totalDeltaPrefix} {formatDeltaSeconds(totalDelta)}
              </span>
            )}
          </div>
        </div>

        {/* Summary 1px-Tiled Strip */}
        <div className="grid grid-cols-3 gap-px border-b border-[var(--tp-border-hairline)] bg-[var(--tp-border-hairline)]">
          <div className="bg-[var(--tp-bg-elevated)] px-4 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--tp-text-muted)]">
              {t.totalActual}
            </div>
            <div
              data-testid="rehearsal-total-actual"
              className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--tp-text-primary)]"
            >
              {formatDurationMMSS(report.totalActualSeconds * 1000)}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
              {report.totalActualSeconds}s
            </div>
          </div>

          <div className="bg-[var(--tp-bg-elevated)] px-4 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--tp-text-muted)]">
              {t.totalTarget}
            </div>
            <div
              data-testid="rehearsal-total-target"
              className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--tp-text-primary)]"
            >
              {effectiveTotalTargetSeconds > 0
                ? formatDurationMMSS(effectiveTotalTargetSeconds * 1000)
                : '—'}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
              {effectiveTotalTargetSeconds > 0
                ? `${effectiveTotalTargetSeconds}s`
                : t.noTargetsSet}
            </div>
          </div>

          <div className="bg-[var(--tp-bg-elevated)] px-4 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--tp-text-muted)]">
              {t.visitedSlides}
            </div>
            <div
              data-testid="rehearsal-slides-visited"
              className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--tp-text-primary)]"
            >
              {report.slidesVisited} / {report.totalPages}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
              {report.totalPages > 0
                ? `${Math.round((report.slidesVisited / report.totalPages) * 100)}${t.coverageSuffix}`
                : `0${t.coverageSuffix}`}
            </div>
          </div>
        </div>

        {/* Per-Slide Breakdown */}
        <div className="flex-1 divide-y divide-[var(--tp-border-hairline)] overflow-y-auto">
          {displayedSlides.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--tp-text-muted)]">
              {t.noTimingData}
            </p>
          ) : (
            displayedSlides.map((slide) => {
              const barPercent =
                slide.targetSeconds && slide.targetSeconds > 0
                  ? Math.min(100, Math.round((slide.actualSeconds / slide.targetSeconds) * 100))
                  : maxActualSeconds > 0
                    ? Math.min(100, Math.round((slide.actualSeconds / maxActualSeconds) * 100))
                    : 0;

              return (
                <button
                  key={`${slide.page}-${slide.displayTitle}`}
                  type="button"
                  data-testid={`rehearsal-slide-row-${slide.page}`}
                  onClick={() => onJumpToSlide(slide.page)}
                  className="flex w-full flex-col gap-1.5 bg-[var(--tp-bg-panel)] px-5 py-2.5 text-left transition-colors hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--tp-text-primary)]">
                        {slide.displayTitle}
                      </span>
                      <span className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--tp-text-muted)]">
                        {slide.visits} {slide.visits === 1 ? t.visitSingular : t.visitPlural}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-[var(--tp-text-primary)]">
                        {formatDurationMMSS(slide.actualSeconds * 1000)}
                        {slide.targetSeconds !== undefined
                          ? ` / ${formatDurationMMSS(slide.targetSeconds * 1000)}`
                          : ''}
                      </span>
                      {slide.deltaSeconds !== undefined && (slide.visits > 0 || slide.actualSeconds > 0) && (
                        <span className="font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
                          ({formatDeltaSeconds(slide.deltaSeconds)})
                        </span>
                      )}
                      <span
                        data-status={slide.visits === 0 && slide.actualSeconds === 0 ? 'unmeasured' : slide.status}
                        className={`rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          slide.visits === 0 && slide.actualSeconds === 0
                            ? 'border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-muted)]'
                            : getStatusBadgeClasses(slide.status)
                        }`}
                      >
                        {slide.visits === 0 && slide.actualSeconds === 0
                          ? t.pacingUnmeasured
                          : slide.status === 'overtime'
                            ? t.pacingOvertime
                            : slide.status === 'ahead'
                              ? t.pacingAhead
                              : slide.status === 'on-track'
                                ? t.pacingOnTrack
                                : t.pacingNoTarget}
                      </span>
                    </div>
                  </div>

                  <div className="h-1 w-full overflow-hidden bg-[var(--tp-border-hairline)]">
                    <div
                      className={`h-full transition-all ${getProgressBarClasses(slide.status)}`}
                      style={{ width: `${barPercent}%` }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] px-5 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasApplicableTargets}
              onClick={() => {
                if (hasApplicableTargets) {
                  onApplyActualAsTargets(derivedTargets);
                }
              }}
              className="rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t.applyActualAsTargets}
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.exportReportMd}
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.exportReportCsv}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            {t.closeEsc}
          </button>
        </div>
      </div>
    </div>
  );
}
