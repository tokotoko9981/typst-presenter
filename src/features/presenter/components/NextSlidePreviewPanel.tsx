import { ThumbnailCanvas } from '../../../components/ThumbnailCanvas.tsx';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import type { CropRegion } from '../../../core/pdf/types.ts';

export interface NextSlidePreviewPanelProps {
  t: TranslationDict;
  engine: PdfEngine | null;
  deckId: string;
  currentPage: number;
  numPages: number;
  slideRegion: CropRegion;
  onNavigateToSlide: (page: number) => void;
}

export function NextSlidePreviewPanel({
  t,
  engine,
  deckId,
  currentPage,
  numPages,
  slideRegion,
  onNavigateToSlide,
}: NextSlidePreviewPanelProps) {
  return (
    <section
      aria-label="Next slide panel"
      className="col-span-5 flex flex-col border-r border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] p-2"
    >
      <div className="mb-1 flex shrink-0 items-center justify-between text-[10px] text-[var(--tp-text-muted)]">
        <span className="font-mono font-semibold uppercase tracking-wider">{t.nextSlide}</span>
        <span className="font-mono tabular-nums">
          {currentPage < numPages
            ? `${String(currentPage + 1).padStart(2, '0')} / ${String(numPages).padStart(2, '0')}`
            : t.finalSlide}
        </span>
      </div>
      {currentPage < numPages ? (
        <button
          type="button"
          data-testid="next-slide-preview-button"
          aria-label={`${t.nextSlide}: ${currentPage + 1} / ${numPages}`}
          onClick={() => onNavigateToSlide(currentPage + 1)}
          className="flex min-h-[116px] flex-1 cursor-pointer items-center justify-center overflow-hidden border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-1 transition hover:border-[var(--tp-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tp-text-primary)]"
        >
          <ThumbnailCanvas
            engine={engine}
            deckId={deckId}
            pageNumber={currentPage + 1}
            cropRegion={slideRegion}
            targetWidth={260}
            targetHeight={132}
            testId="next-slide-canvas"
            ariaLabel="Next slide preview"
          />
        </button>
      ) : (
        <div className="flex min-h-[116px] flex-1 items-center justify-center overflow-hidden border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-1">
          <div
            data-testid="end-of-presentation"
            className="text-center text-xs font-medium text-[var(--tp-text-muted)]"
          >
            {t.endOfPresentation}
          </div>
        </div>
      )}
    </section>
  );
}
