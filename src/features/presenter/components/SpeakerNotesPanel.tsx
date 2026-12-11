import { useMemo, type RefObject } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  Download,
  Paperclip,
  Pencil,
  Save,
  Upload,
} from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import type { Locale, TranslationDict } from '../../../core/i18n/translations.ts';

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

function sanitizeMarkdownHref(rawHref: string): string {
  const trimmed = rawHref.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return '';
  }
  if (trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeMarkdownUrl(url: string, key: string): string {
  if (key === 'src') {
    return '';
  }
  return sanitizeMarkdownHref(url);
}

const SAFE_MARKDOWN_COMPONENTS: Components = {
  img: ({ alt }) => {
    const label = typeof alt === 'string' ? alt.trim() : '';
    return label ? (
      <span className="italic text-[var(--tp-text-muted)]">[{label}]</span>
    ) : null;
  },
  a: ({ href, children, node: _node, ...rest }) => {
    const safeHref = typeof href === 'string' ? sanitizeMarkdownHref(href) : '';
    if (!safeHref) {
      return <span>{children}</span>;
    }
    return (
      <a {...rest} href={safeHref} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
};

export interface SpeakerNotesPanelProps {
  locale: Locale;
  t: TranslationDict;
  exportMenuRef: RefObject<HTMLDivElement | null>;
  readingTimeBtnRef: RefObject<HTMLButtonElement | null>;
  slideTargetInputText: string;
  isEditingNotes: boolean;
  draftNoteText: string;
  currentSlideMarkdown: string;
  noteFontSizePx: number;
  exportMenuOpen: boolean;
  hasLinkedNotesSource: boolean;
  hasRepeatedLabels: boolean;
  shareNotesByPageLabel: boolean;
  resolvedNoteGroupLabel: string;
  resolvedNoteSubIndex: number;
  resolvedNoteSubCount: number;
  resolvedNoteInheritedFromPage: number | null;
  currentReadingCjkChars: number;
  currentReadingLatinWords: number;
  currentReadingEstimatedSeconds: number;
  readingTimePopoverOpen: boolean;
  onAdjustFontSize: (delta: number) => void;
  onChangeSlideTargetInput: (value: string) => void;
  onCommitSlideTargetInput: (raw: string) => void;
  onOpenNotesEditor: () => void;
  onSaveNotesEditor: () => void;
  onChangeDraftNoteText: (value: string) => void;
  onOpenNotesImport: () => void;
  onImportEmbeddedNotes: () => void;
  onToggleExportMenu: () => void;
  onCloseExportMenu: () => void;
  onOverwriteLinkedMarkdown: () => void;
  onExportNotes: (format: 'md' | 'json' | 'pdfpc') => void;
  onChangeShareNotesByPageLabel: (checked: boolean) => void;
  onToggleReadingTimePopover: () => void;
}

export function SpeakerNotesPanel({
  locale,
  t,
  exportMenuRef,
  readingTimeBtnRef,
  slideTargetInputText,
  isEditingNotes,
  draftNoteText,
  currentSlideMarkdown,
  noteFontSizePx,
  exportMenuOpen,
  hasLinkedNotesSource,
  hasRepeatedLabels,
  shareNotesByPageLabel,
  resolvedNoteGroupLabel,
  resolvedNoteSubIndex,
  resolvedNoteSubCount,
  resolvedNoteInheritedFromPage,
  currentReadingCjkChars,
  currentReadingLatinWords,
  currentReadingEstimatedSeconds,
  readingTimePopoverOpen,
  onAdjustFontSize,
  onChangeSlideTargetInput,
  onCommitSlideTargetInput,
  onOpenNotesEditor,
  onSaveNotesEditor,
  onChangeDraftNoteText,
  onOpenNotesImport,
  onImportEmbeddedNotes,
  onToggleExportMenu,
  onCloseExportMenu,
  onOverwriteLinkedMarkdown,
  onExportNotes,
  onChangeShareNotesByPageLabel,
  onToggleReadingTimePopover,
}: SpeakerNotesPanelProps) {
  const hasMarkdown = currentSlideMarkdown.trim().length > 0;
  const renderedMarkdown = useMemo(() => {
    if (currentSlideMarkdown.trim().length === 0) {
      return null;
    }
    return (
      <ReactMarkdown
        urlTransform={sanitizeMarkdownUrl}
        components={SAFE_MARKDOWN_COMPONENTS}
      >
        {currentSlideMarkdown}
      </ReactMarkdown>
    );
  }, [currentSlideMarkdown]);

  return (
    <section
      data-testid="notes-panel"
      aria-label="Speaker notes"
      className="flex min-h-[220px] flex-1 flex-col overflow-hidden bg-[var(--tp-bg-panel)] px-3 py-2 lg:min-h-0"
    >
      <div
        data-coachmark-group="note"
        data-coachmark-block="note-controls"
        aria-label={t.uiGuideNoteControls}
        className="mb-1.5 flex h-7 shrink-0 flex-nowrap items-center justify-between gap-1 border-b border-[var(--tp-border-hairline)] pb-1 text-xs"
      >
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 whitespace-nowrap">
          <span
            title={t.speakerNotesTitle}
            className="min-w-0 truncate font-mono text-[10px] font-semibold uppercase tracking-wide text-[var(--tp-text-muted)]"
          >
            {t.speakerNotesTitle}
          </span>
          <button
            type="button"
            aria-label={t.fontDecreaseTooltip}
            title={t.fontDecreaseTooltip}
            onClick={() => onAdjustFontSize(-2)}
            className="inline-flex h-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            A-
          </button>
          <button
            type="button"
            aria-label={t.fontIncreaseTooltip}
            title={t.fontIncreaseTooltip}
            onClick={() => onAdjustFontSize(2)}
            className="inline-flex h-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            A+
          </button>
          <label
            title={t.slideTargetTooltip}
            className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--tp-text-muted)]"
          >
            <span>{t.targetLabel}</span>
            <input
              type="number"
              min={0}
              max={3600}
              placeholder="--"
              aria-label="Slide target seconds"
              data-testid="slide-target-seconds-input"
              value={slideTargetInputText}
              onChange={(e) => onChangeSlideTargetInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  onCommitSlideTargetInput(slideTargetInputText);
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              onBlur={() => onCommitSlideTargetInput(slideTargetInputText)}
              className="h-6 w-9 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1 text-center font-mono text-xs tabular-nums text-[var(--tp-text-primary)] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <span>{t.secondsUnit}</span>
          </label>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1">
          {!isEditingNotes ? (
            <button
              type="button"
              aria-label={t.editNotesBtn}
              title={t.editNotesBtn}
              onClick={onOpenNotesEditor}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] transition-colors hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={t.saveNotesBtn}
              title={t.saveNotesBtn}
              onClick={onSaveNotesEditor}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] text-[var(--tp-bg-canvas)] transition-colors"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid="open-notes-import-button"
            aria-label={t.importNotesBtn}
            title={t.importNotesBtn}
            onClick={onOpenNotesImport}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] transition-colors hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t.importEmbeddedBtn}
            title={t.importEmbeddedBtn}
            onClick={onImportEmbeddedNotes}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] transition-colors hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              aria-label={t.exportNotesBtn}
              title={t.exportNotesBtn}
              onClick={onToggleExportMenu}
              className="inline-flex h-6 items-center gap-0.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1.5 text-[var(--tp-text-primary)] transition-colors hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <ChevronDown className="h-3 w-3 opacity-75" aria-hidden="true" />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                aria-label={t.exportNotesBtn}
                className="absolute right-0 z-30 mt-1 w-48 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] py-1"
              >
                {hasLinkedNotesSource && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="overwrite-notes-md-button"
                    onClick={() => {
                      onCloseExportMenu();
                      onOverwriteLinkedMarkdown();
                    }}
                    className="flex w-full items-center gap-1.5 border-b border-[var(--tp-border-hairline)] px-3 py-1.5 text-left text-xs font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
                  >
                    <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t.overwriteNotesMdItem}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    onExportNotes('md');
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-left text-xs text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {t.exportMdItem}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    onExportNotes('json');
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-left text-xs text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {t.exportJsonItem}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    onExportNotes('pdfpc');
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-left text-xs text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {t.exportPdfpcItem}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {hasRepeatedLabels && (
        <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2 border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px]">
          <label className="flex cursor-pointer items-center gap-1.5 text-[var(--tp-text-primary)]">
            <input
              type="checkbox"
              data-testid="logical-slide-toggle"
              checked={shareNotesByPageLabel}
              onChange={(e) => onChangeShareNotesByPageLabel(e.target.checked)}
            />
            <span>{t.logicalShareLabel}</span>
          </label>
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--tp-text-muted)]">
            <span>
              #{resolvedNoteGroupLabel} ({resolvedNoteSubIndex}/{resolvedNoteSubCount})
            </span>
            {resolvedNoteInheritedFromPage !== null && (
              <span
                data-testid="logical-inherited-badge"
                className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-0.5 text-[var(--tp-text-primary)]"
              >
                {t.logicalInheritedFrom}
                {resolvedNoteInheritedFromPage}
              </span>
            )}
          </div>
        </div>
      )}

      {isEditingNotes ? (
        <div className="flex flex-1 flex-col gap-2">
          <textarea
            aria-label="Speaker notes editor"
            value={draftNoteText}
            onChange={(e) => onChangeDraftNoteText(e.target.value)}
            placeholder={t.notesEditorPlaceholder}
            className="flex-1 resize-none border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] p-2.5 font-mono text-sm text-[var(--tp-text-primary)] focus:border-[var(--tp-accent)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--tp-accent)]/40"
          />
        </div>
      ) : (
        <div
          data-testid="notes-content"
          style={{ fontSize: `${noteFontSizePx}px` }}
          className="flex-1 overflow-y-auto leading-relaxed text-[var(--tp-text-primary)] [overflow-wrap:anywhere]"
        >
          {hasMarkdown ? (
            renderedMarkdown
          ) : (
            <div className="flex flex-col items-start gap-2.5 py-2">
              <p
                style={{ fontSize: `${noteFontSizePx}px` }}
                className="m-0 italic text-[var(--tp-text-muted)]"
              >
                {t.noNotesPlaceholder}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={onOpenNotesEditor}
                  className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                >
                  {t.quickEditHintBtn}
                </button>
                <button
                  type="button"
                  onClick={onOpenNotesImport}
                  className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 font-medium text-[var(--tp-text-muted)] hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]"
                >
                  {t.quickImportHintBtn}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pinned Notes Script Count & Auto-Estimate Bar */}
      <div className="mt-1.5 flex shrink-0 items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] pt-1.5 text-[11px]">
        <span
          data-testid="notes-reading-stats"
          className="min-w-0 truncate font-mono tabular-nums text-[var(--tp-text-muted)]"
        >
          {currentReadingCjkChars > 0 || currentReadingLatinWords > 0
            ? locale === 'ja'
              ? `${currentReadingCjkChars} 字・${currentReadingLatinWords} 語`
              : `${currentReadingCjkChars} chars · ${currentReadingLatinWords} words`
            : t.readingTimeEmptyCount}
        </span>

        <button
          ref={readingTimeBtnRef}
          type="button"
          data-testid="reading-time-button"
          aria-haspopup="dialog"
          aria-expanded={readingTimePopoverOpen}
          aria-label={t.readingTimeBtnTooltip}
          title={t.readingTimeBtnTooltip}
          onClick={onToggleReadingTimePopover}
          className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[3px] border px-2 text-[11px] font-medium transition-colors ${
            readingTimePopoverOpen
              ? 'border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] text-[var(--tp-bg-canvas)]'
              : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]'
          }`}
        >
          <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {currentReadingEstimatedSeconds > 0
              ? `${t.readingTimeEstimatePrefix} ${currentReadingEstimatedSeconds}${t.secondsUnit} · ${t.readingTimeBtnLabel}`
              : t.readingTimeBtnLabel}
          </span>
        </button>
      </div>
    </section>
  );
}
