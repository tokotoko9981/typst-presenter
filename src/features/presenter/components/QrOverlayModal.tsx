import { useEffect, useMemo, useRef } from 'react';
import { QrCode } from 'lucide-react';
import { QrCodeSvg } from '../../../components/QrCodeSvg.tsx';
import { useI18n } from '../../../core/i18n/I18nContext.tsx';
import { MAX_QR_URL_LENGTH, sanitizeQrUrl } from '../../../core/qr/qrUrl.ts';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap.ts';

export interface QrOverlayModalProps {
  url: string;
  label: string;
  visibleOnAudience: boolean;
  onChangeUrl: (nextUrl: string) => void;
  onChangeLabel: (nextLabel: string) => void;
  onToggleAudience: () => void;
  onClose: () => void;
}

export function QrOverlayModal({
  url,
  label,
  visibleOnAudience,
  onChangeUrl,
  onChangeLabel,
  onToggleAudience,
  onClose,
}: QrOverlayModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(dialogRef, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const validUrl = useMemo(() => sanitizeQrUrl(url), [url]);
  const hasValidUrl = validUrl !== null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t.qrModalTitle}
      data-testid="qr-overlay-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex w-full max-w-md flex-col rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)]">
        <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] px-4 py-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[var(--tp-text-muted)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--tp-text-primary)]">
              {t.qrModalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            {t.closeEsc}
          </button>
        </div>

        <div className="space-y-3 px-4 py-4 text-xs">
          <p className="text-[var(--tp-text-muted)]">{t.qrModalDesc}</p>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-[var(--tp-text-primary)]">{t.qrUrlLabel}</span>
            <input
              type="url"
              data-testid="qr-url-input"
              aria-label={t.qrUrlLabel}
              placeholder="https://example.com/slides"
              maxLength={MAX_QR_URL_LENGTH}
              value={url}
              onChange={(e) => onChangeUrl(e.target.value)}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--tp-text-primary)] focus:border-[var(--tp-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--tp-accent)]/40"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-[var(--tp-text-primary)]">
              {t.qrCaptionLabel}
            </span>
            <input
              type="text"
              data-testid="qr-label-input"
              aria-label={t.qrCaptionLabel}
              placeholder={t.qrCaptionPlaceholder}
              value={label}
              onChange={(e) => onChangeLabel(e.target.value)}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--tp-text-primary)] focus:border-[var(--tp-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--tp-accent)]/40"
            />
          </label>

          <div className="flex flex-col items-center justify-center border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-4">
            {validUrl ? (
              <div
                data-testid="qr-preview-svg"
                className="h-44 w-44 bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
              >
                <QrCodeSvg value={validUrl} />
              </div>
            ) : (
              <div className="flex h-44 w-44 items-center justify-center text-center text-xs text-[var(--tp-text-muted)]">
                {t.qrEmptyPreview}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              data-testid="qr-toggle-audience-button"
              disabled={!hasValidUrl && !visibleOnAudience}
              onClick={onToggleAudience}
              className={`rounded-[3px] border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                visibleOnAudience
                  ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-400'
                  : 'border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
              }`}
            >
              {visibleOnAudience ? t.qrHideFromAudience : t.qrShowOnAudience}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
