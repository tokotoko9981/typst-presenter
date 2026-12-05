import type { TranslationDict } from '../../../core/i18n/translations.ts';

export interface PresenterNotificationsProps {
  t: TranslationDict;
  errorMessage: string | null;
  infoMessage: string | null;
  popupBlockedUrl: string | null;
  showSplitSuggestionBanner: boolean;
  onDismissError: () => void;
  onDismissInfo: () => void;
  onDismissPopupBlocked: () => void;
  onApplySplitHorizontal: () => void;
  onDismissSplitSuggestion: () => void;
}

export function PresenterNotifications({
  t,
  errorMessage,
  infoMessage,
  popupBlockedUrl,
  showSplitSuggestionBanner,
  onDismissError,
  onDismissInfo,
  onDismissPopupBlocked,
  onApplySplitHorizontal,
  onDismissSplitSuggestion,
}: PresenterNotificationsProps) {
  if (!errorMessage && !infoMessage && !popupBlockedUrl && !showSplitSuggestionBanner) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed right-3 bottom-12 z-30 flex w-[min(26rem,calc(100vw-1.5rem))] flex-col gap-1.5">
      {errorMessage && (
        <div
          role="alert"
          data-testid="error-banner"
          className="pointer-events-auto flex items-center justify-between gap-2 rounded-[2px] border border-[var(--tp-border-hairline)] border-l-2 border-l-red-500 bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span className="min-w-0 break-words text-red-600 dark:text-red-400">{errorMessage}</span>
          <button
            type="button"
            aria-label={t.dismiss}
            onClick={onDismissError}
            className="inline-flex h-5 shrink-0 items-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {t.dismiss}
          </button>
        </div>
      )}

      {infoMessage && (
        <div
          role="status"
          data-testid="info-banner"
          className="pointer-events-auto flex items-center justify-between gap-2 rounded-[2px] border border-[var(--tp-border-hairline)] border-l-2 border-l-emerald-500 bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span className="min-w-0 break-words">{infoMessage}</span>
          <button
            type="button"
            aria-label={t.dismiss}
            onClick={onDismissInfo}
            className="inline-flex h-5 shrink-0 items-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
          >
            {t.dismiss}
          </button>
        </div>
      )}

      {popupBlockedUrl && (
        <div
          role="alert"
          data-testid="popup-blocked-banner"
          className="pointer-events-auto flex flex-col gap-2 rounded-[2px] border border-[var(--tp-border-hairline)] border-l-2 border-l-amber-500 bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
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
              className="rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.copyUrl}
            </button>
            <button
              type="button"
              onClick={onDismissPopupBlocked}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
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
          className="pointer-events-auto flex flex-col gap-2 rounded-[2px] border border-[var(--tp-border-hairline)] border-l-2 border-l-amber-500 bg-[var(--tp-bg-elevated)] px-3 py-2 text-xs text-[var(--tp-text-primary)]"
        >
          <span>{t.splitDetectedMessage}</span>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onApplySplitHorizontal}
              className="rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.applySplitLR}
            </button>
            <button
              type="button"
              onClick={onDismissSplitSuggestion}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 text-[11px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
            >
              {t.dismiss}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
