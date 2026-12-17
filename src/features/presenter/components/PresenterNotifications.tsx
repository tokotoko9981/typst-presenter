import { AlertTriangle, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { UpdateBlockReason } from '../../../core/platform/updaterSafety.ts';
import type { AppUpdaterController } from '../hooks/useAppUpdater.ts';

export interface PresenterNotificationsProps {
  t: TranslationDict;
  errorMessage: string | null;
  infoMessage: string | null;
  popupBlockedUrl: string | null;
  showSplitSuggestionBanner: boolean;
  updater?: AppUpdaterController;
  onDismissError: () => void;
  onDismissInfo: () => void;
  onDismissPopupBlocked: () => void;
  onApplySplitHorizontal: () => void;
  onDismissSplitSuggestion: () => void;
}

export function formatUpdateBlockReasons(
  reasons: UpdateBlockReason[],
  t: TranslationDict,
): string {
  return reasons
    .map((reason) => {
      switch (reason) {
        case 'timer-running':
          return t.updaterBlockTimerRunning;
        case 'audience-connected':
          return t.updaterBlockAudienceConnected;
        case 'fullscreen':
          return t.updaterBlockFullscreen;
      }
    })
    .join(' / ');
}

export function PresenterNotifications({
  t,
  errorMessage,
  infoMessage,
  popupBlockedUrl,
  showSplitSuggestionBanner,
  updater,
  onDismissError,
  onDismissInfo,
  onDismissPopupBlocked,
  onApplySplitHorizontal,
  onDismissSplitSuggestion,
}: PresenterNotificationsProps) {
  const showUpdaterBanner = Boolean(
    updater &&
      ((updater.status === 'available' && updater.availableUpdate && !updater.dismissed) ||
        updater.status === 'downloading' ||
        updater.status === 'installing' ||
        (updater.status === 'error' && !updater.dismissed)),
  );

  if (
    !errorMessage &&
    !infoMessage &&
    !popupBlockedUrl &&
    !showSplitSuggestionBanner &&
    !showUpdaterBanner
  ) {
    return null;
  }

  const updaterBlockReasons =
    updater && !updater.canInstallNow ? updater.safetyReasons : [];
  const updaterBlocked = Boolean(
    updater && !updater.canInstallNow && updaterBlockReasons.length > 0,
  );
  const updaterBorderClass =
    updater?.status === 'error'
      ? 'border-l-[var(--tp-danger-border)]'
      : updater?.status === 'available' && updaterBlocked
        ? 'border-l-[var(--tp-warn-border)]'
        : 'border-l-[var(--tp-ok-border)]';

  return (
    <div className="pointer-events-none fixed right-3 bottom-[4.5rem] z-[25] flex w-[min(26rem,calc(100vw-1.5rem))] flex-col gap-1.5 lg:bottom-12">
      {errorMessage && (
        <div
          role="alert"
          data-testid="error-banner"
          className="pointer-events-auto flex items-center justify-between gap-2 border border-[var(--tp-border-strong)] border-l-2 border-l-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span className="min-w-0 break-words text-[var(--tp-danger)]">{errorMessage}</span>
          <button
            type="button"
            aria-label={t.dismiss}
            onClick={onDismissError}
            className="inline-flex h-6 shrink-0 items-center rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {t.dismiss}
          </button>
        </div>
      )}

      {infoMessage && (
        <div
          role="status"
          data-testid="info-banner"
          className="pointer-events-auto flex items-center justify-between gap-2 border border-[var(--tp-border-strong)] border-l-2 border-l-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span className="min-w-0 break-words">{infoMessage}</span>
          <button
            type="button"
            aria-label={t.dismiss}
            onClick={onDismissInfo}
            className="inline-flex h-6 shrink-0 items-center rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {t.dismiss}
          </button>
        </div>
      )}

      {popupBlockedUrl && (
        <div
          role="alert"
          data-testid="popup-blocked-banner"
          className="pointer-events-auto flex flex-col gap-2 border border-[var(--tp-border-strong)] border-l-2 border-l-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <div className="break-all">
            {t.popupBlockedPrefix}{' '}
            <code className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1 py-0.5 font-mono text-[11px]">
              {popupBlockedUrl}
            </code>
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(popupBlockedUrl).catch(() => {});
              }}
              className="rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.copyUrl}
            </button>
            <button
              type="button"
              onClick={onDismissPopupBlocked}
              className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
            >
              {t.dismiss}
            </button>
          </div>
        </div>
      )}

      {showSplitSuggestionBanner && (
        <div
          role="alert"
          data-testid="split-banner"
          className="pointer-events-auto flex flex-col gap-2 border border-[var(--tp-border-strong)] border-l-2 border-l-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span>{t.splitDetectedMessage}</span>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onApplySplitHorizontal}
              className="rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.applySplitLR}
            </button>
            <button
              type="button"
              onClick={onDismissSplitSuggestion}
              className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
            >
              {t.dismiss}
            </button>
          </div>
        </div>
      )}

      {showUpdaterBanner && updater && (
        <div
          role={updater.status === 'error' ? 'alert' : 'status'}
          data-testid="updater-banner"
          className={`pointer-events-auto flex flex-col gap-2 border border-[var(--tp-border-strong)] border-l-2 ${updaterBorderClass} bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]`}
        >
          {updater.status === 'available' && updater.availableUpdate && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  <Download className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                  <span className="truncate">{t.updaterAvailableTitle}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--tp-text-primary)]">
                  v{updater.availableUpdate.version}
                </span>
              </div>

              {updaterBlocked && (
                <div
                  data-testid="updater-blocked-reason"
                  className="flex items-start gap-1.5 text-[11px] text-[var(--tp-warn)]"
                >
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">
                    {t.updaterBlockedPrefix} {formatUpdateBlockReasons(updaterBlockReasons, t)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  data-testid="updater-install-button"
                  disabled={!updater.canInstallNow}
                  onClick={() => void updater.installAndRestart()}
                  className="rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t.updaterInstallRestartBtn}
                </button>
                <button
                  type="button"
                  data-testid="updater-dismiss-button"
                  onClick={updater.dismissBanner}
                  className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
                >
                  {t.updaterLaterBtn}
                </button>
              </div>
            </>
          )}

          {updater.status === 'downloading' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--tp-text-muted)]" aria-hidden="true" />
                  <span className="truncate">{t.updaterDownloading}</span>
                </span>
                {updater.progressPercent !== null && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
                    {updater.progressPercent}%
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)]">
                {updater.progressPercent !== null ? (
                  <div
                    data-testid="updater-progress-bar"
                    className="h-full bg-[var(--tp-ok-dot)] transition-[width] duration-150"
                    style={{ width: `${updater.progressPercent}%` }}
                  />
                ) : (
                  <div
                    data-testid="updater-progress-indeterminate"
                    className="h-full w-1/3 animate-pulse bg-[var(--tp-ok-dot)]"
                  />
                )}
              </div>
            </>
          )}

          {updater.status === 'installing' && (
            <div className="flex items-center gap-1.5">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--tp-text-muted)]" aria-hidden="true" />
              <span className="min-w-0 break-words">{t.updaterInstalling}</span>
            </div>
          )}

          {updater.status === 'error' && (
            <>
              <div className="flex items-start gap-1.5 text-[var(--tp-danger)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  {t.updaterErrorPrefix} {updater.errorMessage ?? ''}
                </span>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  data-testid="updater-retry-button"
                  disabled={Boolean(updater.availableUpdate && !updater.canInstallNow)}
                  onClick={() =>
                    void (updater.availableUpdate
                      ? updater.installAndRestart()
                      : updater.checkForUpdates())
                  }
                  className="rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t.updaterRetryBtn}
                </button>
                <button
                  type="button"
                  data-testid="updater-dismiss-button"
                  onClick={updater.dismissBanner}
                  className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
                >
                  {t.dismiss}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
