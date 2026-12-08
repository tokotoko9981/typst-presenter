import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../core/i18n/I18nContext.tsx';
import { useDialogFocusTrap } from './hooks/useDialogFocusTrap.ts';

export const NOTES_TEMPLATE_MARKDOWN = `---
duration: 10
lastMinutes: 2
noteFontSize: 16
---

<!-- slide: 1 -->
<!-- target: 45 -->
### Title / Opening
- Key message for the opening slide.
- Watch pacing before moving to slide 2.

---

<!-- slide: 2 -->
<!-- target: 60 -->
### Main Point
- Explain the background and motivation cleanly.

---

<!-- slide: 3 -->
<!-- target: 45 -->
### Summary
- Wrap up main takeaways and Q&A prompt.
`;

export interface NotesImportModalProps {
  hasDeck: boolean;
  embeddedNotesCount: number;
  onClose: () => void;
  onChooseNotesFile: () => void;
  onDropNotesFile: (file: File) => void;
  onImportEmbeddedNotes: () => void;
  onDownloadTemplate: (content: string) => void;
}

export function NotesImportModal({
  hasDeck,
  embeddedNotesCount,
  onClose,
  onChooseNotesFile,
  onDropNotesFile,
  onImportEmbeddedNotes,
  onDownloadTemplate,
}: NotesImportModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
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

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard?.writeText(NOTES_TEMPLATE_MARKDOWN);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t.notesImportTitle}
      data-testid="notes-import-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)]">
        <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-[var(--tp-text-primary)]">
              {t.notesImportTitle}
            </h2>
            <p className="text-xs text-[var(--tp-text-muted)]">{t.notesImportSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            {t.closeEsc}
          </button>
        </div>

        <div className="flex-1 divide-y divide-[var(--tp-border-hairline)] overflow-y-auto text-xs">
          {/* Dedicated Notes Dropzone & File Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const file = Array.from(e.dataTransfer?.files ?? []).find((f) =>
                /\.(md|markdown|json|pdfpc)$/i.test(f.name.toLowerCase()),
              );
              if (file) {
                onDropNotesFile(file);
                onClose();
              }
            }}
            className="flex flex-col items-center justify-center bg-[var(--tp-bg-canvas)]/40 p-5 text-center transition hover:bg-[var(--tp-bg-hover)]/30"
          >
            <p className="text-sm font-medium text-[var(--tp-text-primary)]">
              {t.notesDropzoneTitle}
            </p>
            <p className="mt-1 text-xs text-[var(--tp-text-muted)]">{t.notesDropzoneHint}</p>
            <button
              type="button"
              onClick={() => {
                onChooseNotesFile();
                onClose();
              }}
              className="mt-3 rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.chooseNotesFile}
            </button>
          </div>

          {/* Embedded PDF Notes Section */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[var(--tp-text-primary)]">
                {t.importEmbeddedSectionTitle}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--tp-text-muted)]">
                {embeddedNotesCount > 0 ? t.importEmbeddedReadyDesc : t.importEmbeddedNoneDesc}
              </p>
            </div>
            <button
              type="button"
              disabled={!hasDeck}
              onClick={() => {
                onImportEmbeddedNotes();
                onClose();
              }}
              className="shrink-0 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:opacity-40"
            >
              {t.importEmbeddedBtn}
            </button>
          </div>

          {/* Supported Format Guide + Template Actions */}
          <div className="p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-[var(--tp-text-primary)]">
                {t.formatGuideTitle}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyTemplate()}
                  className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {copied ? t.copiedTemplateBtn : t.copyTemplateBtn}
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadTemplate(NOTES_TEMPLATE_MARKDOWN)}
                  className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {t.downloadTemplateBtn}
                </button>
              </div>
            </div>

            <ul className="space-y-1.5 text-[11px] text-[var(--tp-text-muted)]">
              <li>• {t.formatBulletMarkdown}</li>
              <li>• {t.formatBulletExplicit}</li>
              <li>• {t.formatBulletMarpSlidev}</li>
              <li>• {t.formatBulletPdfpc}</li>
              <li>• {t.formatBulletTypstSingle}</li>
              <li>• {t.formatBulletPairDrop}</li>
            </ul>

            <pre className="mt-3 max-h-48 overflow-auto border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--tp-text-primary)]">
              {NOTES_TEMPLATE_MARKDOWN.trim()}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
