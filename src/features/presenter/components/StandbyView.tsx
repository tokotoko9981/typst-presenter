import { BookOpen, CircleHelp, FileCode2, FolderOpen, Radio } from 'lucide-react';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { StoredDeckMeta } from '../../../core/storage/types.ts';

export interface StandbyViewProps {
  t: TranslationDict;
  tauriMode: boolean;
  fsAccessSupported: boolean;
  pdfWatchActive: boolean;
  recentDecks: StoredDeckMeta[];
  onTriggerPdfPicker: () => void;
  onPickTypstFile: () => void;
  onLoadSampleDeck: () => void;
  onToggleWatchPdf: () => void;
  onOpenQuickGuide: () => void;
  onOpenRecentDeck: (deckId: string) => void;
  onDeleteRecentDeck: (deckId: string) => void;
}

export function StandbyView({
  t,
  tauriMode,
  fsAccessSupported,
  pdfWatchActive,
  recentDecks,
  onTriggerPdfPicker,
  onPickTypstFile,
  onLoadSampleDeck,
  onToggleWatchPdf,
  onOpenQuickGuide,
  onOpenRecentDeck,
  onDeleteRecentDeck,
}: StandbyViewProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto bg-[var(--tp-bg-canvas)] p-4">
      <div className="w-full max-w-2xl border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)]">
        {/* Section 1: File Drop & Source Selection */}
        <div
          role="button"
          tabIndex={0}
          data-testid="pdf-dropzone"
          aria-label={t.ariaDropPdfHere}
          onClick={onTriggerPdfPicker}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onTriggerPdfPicker();
            }
          }}
          className="cursor-pointer px-6 py-7 transition hover:bg-[var(--tp-bg-hover)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--tp-text-primary)]">
              {t.onboardingDropTitle}
            </h1>
          </div>
          <p className="mt-1.5 text-xs text-[var(--tp-text-muted)]">{t.onboardingDropDesc}</p>
          <p className="mt-1 font-mono text-[11px] text-[var(--tp-text-muted)]">
            {t.onboardingSupports}
          </p>

          <div
            className="mt-5 flex flex-wrap items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onTriggerPdfPicker}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] px-3.5 text-xs font-semibold text-[var(--tp-bg-canvas)] transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tp-text-primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--tp-bg-panel)]"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.choosePdfFile}</span>
            </button>

            {tauriMode && (
              <button
                type="button"
                data-testid="standby-open-typst-button"
                onClick={onPickTypstFile}
                className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 text-xs font-medium text-[var(--tp-text-primary)] transition hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.openTypstBtn}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLoadSampleDeck}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 text-xs font-medium text-[var(--tp-text-primary)] transition hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.loadSampleDeck}</span>
            </button>

            {fsAccessSupported && (
              <button
                type="button"
                data-testid="watch-pdf-button"
                aria-pressed={pdfWatchActive}
                onClick={onToggleWatchPdf}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium transition ${
                  pdfWatchActive
                    ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-800 dark:text-emerald-400'
                    : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]'
                }`}
              >
                <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{pdfWatchActive ? t.stopWatch : t.watchPdf}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="onboarding-quick-guide-button"
              title={t.helpModalTitle}
              aria-label={t.helpBtn}
              onClick={onOpenQuickGuide}
              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-transparent px-2.5 text-xs text-[var(--tp-text-muted)] transition hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]"
            >
              <CircleHelp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.quickGuideBtn}</span>
            </button>
          </div>
        </div>

        {/* Section 2: Dense Recent Decks Table */}
        {recentDecks.length > 0 && (
          <section
            data-testid="recent-decks-section"
            aria-label={t.ariaRecentDecks}
            className="border-t border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-4 py-1.5 text-xs font-medium text-[var(--tp-text-muted)]">
              <span>{t.recentDecksTitle}</span>
            </div>
            <ul className="divide-y divide-[var(--tp-border-hairline)]">
              {recentDecks.map((deck) => (
                <li
                  key={deck.deckId}
                  className="flex items-center justify-between gap-3 px-4 py-2 text-xs transition hover:bg-[var(--tp-bg-hover)]/50"
                >
                  <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                    <span className="truncate font-medium text-[var(--tp-text-primary)]">
                      {deck.fileName}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--tp-text-muted)]">
                      {new Date(deck.lastOpenedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`open-recent-${deck.deckId}`}
                      onClick={() => onOpenRecentDeck(deck.deckId)}
                      className="h-6 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2.5 text-[11px] font-medium text-[var(--tp-text-primary)] transition hover:bg-[var(--tp-bg-hover)]"
                    >
                      {t.openRecent}
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-recent-${deck.deckId}`}
                      onClick={() => onDeleteRecentDeck(deck.deckId)}
                      className="h-6 rounded-[2px] border border-[var(--tp-border-hairline)] bg-transparent px-2 text-[11px] text-[var(--tp-text-muted)] transition hover:border-red-500/60 hover:text-red-700 dark:hover:text-red-400"
                    >
                      {t.deleteRecent}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
