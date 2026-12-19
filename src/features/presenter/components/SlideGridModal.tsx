import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ThumbnailCanvas, type ThumbnailRenderQueue } from '../../../components/ThumbnailCanvas.tsx';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import type { CropRegion, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap.ts';

export const SLIDE_GRID_VIRTUALIZE_THRESHOLD = 24;
export const SLIDE_GRID_ROW_HEIGHT = 184;
export const SLIDE_GRID_ROW_GAP = 12;
export const SLIDE_GRID_ROW_STRIDE = SLIDE_GRID_ROW_HEIGHT + SLIDE_GRID_ROW_GAP;
export const SLIDE_GRID_OVERSCAN_ROWS = 2;

export function computeGridColumns(containerWidth: number): number {
  if (containerWidth > 0) {
    // Matches Tailwind md:grid-cols-4 (768px viewport minus p-6 = 48px horizontal padding)
    return containerWidth >= 720 ? 4 : 3;
  }
  if (typeof window !== 'undefined' && window.innerWidth >= 768) {
    return 4;
  }
  return 3;
}

export interface SlideGridModalProps {
  t: TranslationDict;
  meta: LoadedDeckMeta;
  engine: PdfEngine | null;
  currentPage: number;
  slideRegion: CropRegion;
  onCloseModal: () => void;
  onNavigateToSlide: (page: number) => void;
  renderQueue?: ThumbnailRenderQueue;
}

export function SlideGridModal({
  t,
  meta,
  engine,
  currentPage,
  slideRegion,
  onCloseModal,
  onNavigateToSlide,
  renderQueue,
}: SlideGridModalProps) {
  const gridDialogRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const pendingFocusPageRef = useRef<number | null>(null);
  const didInitialScrollRef = useRef<boolean>(false);
  const gridHadFocusRef = useRef<boolean>(false);

  const clampedCurrent = Math.max(1, Math.min(meta.numPages, currentPage));
  const [focusedPage, setFocusedPage] = useState<number>(clampedCurrent);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [scrollTop, setScrollTop] = useState<number>(0);

  useDialogFocusTrap(gridDialogRef, true, { initialFocus: 'container' });

  // Measure scroll container via ResizeObserver (with window resize fallback)
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.floor(el.clientWidth || rect.width || 0);
      const height = Math.floor(el.clientHeight || rect.height || 0);
      setViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const columns = computeGridColumns(viewportSize.width);
  const totalRows = Math.max(1, Math.ceil(meta.numPages / columns));
  const isVirtualized =
    meta.numPages > SLIDE_GRID_VIRTUALIZE_THRESHOLD && viewportSize.height > 0;

  // Scroll to currentPage row on open when virtualized
  useLayoutEffect(() => {
    if (!isVirtualized || didInitialScrollRef.current) {
      return;
    }
    const el = scrollContainerRef.current;
    if (!el) return;
    didInitialScrollRef.current = true;
    const currentRow = Math.floor((clampedCurrent - 1) / columns);
    const desiredTop = Math.max(
      0,
      currentRow * SLIDE_GRID_ROW_STRIDE -
        Math.floor((viewportSize.height - SLIDE_GRID_ROW_HEIGHT) / 2),
    );
    const maxScroll = Math.max(
      0,
      totalRows * SLIDE_GRID_ROW_STRIDE - SLIDE_GRID_ROW_GAP - viewportSize.height,
    );
    const nextTop = Math.min(desiredTop, maxScroll);
    el.scrollTop = nextTop;
    setScrollTop(nextTop);
  }, [isVirtualized, clampedCurrent, columns, viewportSize.height, totalRows]);

  const { startRow, endRow, centerVisibleRow } = useMemo(() => {
    if (!isVirtualized) {
      return { startRow: 0, endRow: totalRows - 1, centerVisibleRow: 0 };
    }
    const firstVisible = Math.max(0, Math.floor(scrollTop / SLIDE_GRID_ROW_STRIDE));
    const lastVisible = Math.min(
      totalRows - 1,
      Math.ceil((scrollTop + viewportSize.height) / SLIDE_GRID_ROW_STRIDE),
    );
    return {
      startRow: Math.max(0, firstVisible - SLIDE_GRID_OVERSCAN_ROWS),
      endRow: Math.min(totalRows - 1, lastVisible + SLIDE_GRID_OVERSCAN_ROWS),
      centerVisibleRow: Math.floor((firstVisible + lastVisible) / 2),
    };
  }, [isVirtualized, scrollTop, viewportSize.height, totalRows]);

  // Apply deferred focus once the target tile is mounted in the DOM
  useEffect(() => {
    const target = pendingFocusPageRef.current;
    if (target === null) return;
    const btn = tileRefs.current.get(target);
    if (btn) {
      pendingFocusPageRef.current = null;
      btn.focus({ preventScroll: true });
    }
  }, [focusedPage, startRow, endRow, isVirtualized]);

  // Rescue focus if the currently focused tile is unmounted by virtual scrolling
  useLayoutEffect(() => {
    if (!isVirtualized || !gridHadFocusRef.current) {
      return;
    }
    const dialog = gridDialogRef.current;
    if (!dialog) return;
    const active = document.activeElement;
    if (!active || active === document.body || !dialog.contains(active)) {
      const scrollEl = scrollContainerRef.current;
      if (scrollEl) {
        scrollEl.focus({ preventScroll: true });
      }
    }
  }, [isVirtualized, startRow, endRow]);

  const scrollPageIntoView = useCallback(
    (pageNum: number) => {
      const el = scrollContainerRef.current;
      if (!el || viewportSize.height <= 0) return;
      const row = Math.floor((pageNum - 1) / columns);
      const rowTop = row * SLIDE_GRID_ROW_STRIDE;
      const rowBottom = rowTop + SLIDE_GRID_ROW_HEIGHT;
      const curTop = el.scrollTop;
      const curBottom = curTop + viewportSize.height;

      let nextTop = curTop;
      if (rowTop < curTop) {
        nextTop = rowTop;
      } else if (rowBottom > curBottom) {
        nextTop = Math.max(0, rowBottom - viewportSize.height);
      }

      if (nextTop !== curTop) {
        el.scrollTop = nextTop;
        setScrollTop(nextTop);
      }
    },
    [columns, viewportSize.height],
  );

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) {
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }

      const pageStepRows = Math.max(
        1,
        viewportSize.height > 0 ? Math.floor(viewportSize.height / SLIDE_GRID_ROW_STRIDE) : 3,
      );
      let nextPage: number | null = null;

      switch (e.key) {
        case 'ArrowRight':
          nextPage = Math.min(meta.numPages, focusedPage + 1);
          break;
        case 'ArrowLeft':
          nextPage = Math.max(1, focusedPage - 1);
          break;
        case 'ArrowDown':
          nextPage = Math.min(meta.numPages, focusedPage + columns);
          break;
        case 'ArrowUp':
          nextPage = Math.max(1, focusedPage - columns);
          break;
        case 'Home':
          nextPage = 1;
          break;
        case 'End':
          nextPage = meta.numPages;
          break;
        case 'PageDown':
          nextPage = Math.min(meta.numPages, focusedPage + columns * pageStepRows);
          break;
        case 'PageUp':
          nextPage = Math.max(1, focusedPage - columns * pageStepRows);
          break;
        default:
          return;
      }

      e.preventDefault();
      e.stopPropagation();

      setFocusedPage(nextPage);
      pendingFocusPageRef.current = nextPage;
      scrollPageIntoView(nextPage);

      const immediateBtn = tileRefs.current.get(nextPage);
      if (immediateBtn) {
        pendingFocusPageRef.current = null;
        immediateBtn.focus({ preventScroll: true });
      }
    },
    [columns, focusedPage, meta.numPages, scrollPageIntoView, viewportSize.height],
  );

  const renderTile = (pageNum: number, rowIndex: number) => {
    const isCurrent = pageNum === currentPage;
    const isRovingFocus = pageNum === focusedPage;
    const priority = Math.abs(rowIndex - centerVisibleRow);

    return (
      <button
        key={pageNum}
        ref={(el) => {
          if (el) {
            tileRefs.current.set(pageNum, el);
          } else {
            tileRefs.current.delete(pageNum);
          }
        }}
        type="button"
        tabIndex={isRovingFocus ? 0 : -1}
        data-testid={`slide-grid-tile-${pageNum}`}
        aria-current={isCurrent ? 'page' : undefined}
        onFocus={() => {
          gridHadFocusRef.current = true;
          setFocusedPage(pageNum);
        }}
        onClick={() => {
          onNavigateToSlide(pageNum);
          onCloseModal();
        }}
        className={`flex w-full cursor-pointer flex-col items-center border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
          isCurrent
            ? 'border-[var(--tp-text-primary)] bg-[var(--tp-bg-elevated)]'
            : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] hover:border-[var(--tp-border-strong)]'
        }`}
      >
        <span className="flex h-36 w-full items-center justify-center overflow-hidden bg-[var(--tp-bg-canvas)]">
          <ThumbnailCanvas
            engine={engine}
            deckId={meta.deckId}
            pageNumber={pageNum}
            cropRegion={slideRegion}
            targetWidth={280}
            targetHeight={136}
            renderPriority={priority}
            renderQueue={renderQueue}
            testId={`thumb-canvas-${pageNum}`}
            ariaLabel={`Slide ${pageNum} thumbnail`}
          />
        </span>
        <span className="mt-1.5 font-mono text-xs tabular-nums text-[var(--tp-text-muted)]">
          {t.slideLabel} {pageNum}
        </span>
      </button>
    );
  };

  const totalHeight = Math.max(0, totalRows * SLIDE_GRID_ROW_STRIDE - SLIDE_GRID_ROW_GAP);

  return (
    <div
      ref={gridDialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t.gridOverviewTitle}
      data-testid="slide-grid-dialog"
      className="fixed inset-0 z-40 flex flex-col bg-[var(--tp-bg-canvas)] p-6 text-[var(--tp-text-primary)]"
    >
      <div className="mb-4 flex shrink-0 items-center justify-between border-b border-[var(--tp-border-hairline)] pb-3">
        <h2 className="text-sm font-semibold text-[var(--tp-text-primary)]">
          {t.gridOverviewTitle}
        </h2>
        <button
          type="button"
          onClick={onCloseModal}
          className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
        >
          {t.closeEsc}
        </button>
      </div>

      <div
        ref={scrollContainerRef}
        tabIndex={-1}
        data-testid="slide-grid-scroll-container"
        data-virtualized={isVirtualized ? 'true' : 'false'}
        onScroll={(e) => {
          setScrollTop(e.currentTarget.scrollTop);
        }}
        onKeyDown={handleGridKeyDown}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && !e.currentTarget.contains(next)) {
            gridHadFocusRef.current = false;
          }
        }}
        className="flex-1 overflow-y-auto p-1 focus-visible:outline-none"
      >
        {isVirtualized ? (
          <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
            {Array.from({ length: endRow - startRow + 1 }, (_, offset) => {
              const rowIdx = startRow + offset;
              const firstPageInRow = rowIdx * columns + 1;
              const rowPages: number[] = [];
              for (let c = 0; c < columns; c += 1) {
                const p = firstPageInRow + c;
                if (p <= meta.numPages) {
                  rowPages.push(p);
                }
              }
              return (
                <div
                  key={rowIdx}
                  data-testid={`slide-grid-row-${rowIdx}`}
                  className="grid gap-3"
                  style={{
                    position: 'absolute',
                    top: `${rowIdx * SLIDE_GRID_ROW_STRIDE}px`,
                    left: 0,
                    right: 0,
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  }}
                >
                  {rowPages.map((pageNum) => renderTile(pageNum, rowIdx))}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="grid content-start grid-cols-3 gap-3 md:grid-cols-4"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: meta.numPages }, (_, i) => {
              const pageNum = i + 1;
              return renderTile(pageNum, Math.floor(i / columns));
            })}
          </div>
        )}
      </div>
    </div>
  );
}
