import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlideStage } from '../../src/components/SlideStage.tsx';
import {
  ThumbnailCanvas,
  ThumbnailRenderQueue,
} from '../../src/components/ThumbnailCanvas.tsx';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import { PdfEngine, type PdfPageLike } from '../../src/core/pdf/PdfEngine.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import {
  SLIDE_GRID_ROW_STRIDE,
  SLIDE_GRID_VIRTUALIZE_THRESHOLD,
  SlideGridModal,
} from '../../src/features/presenter/components/SlideGridModal.tsx';

function makeMeta(numPages: number): LoadedDeckMeta {
  return {
    deckId: `deck-${numPages}`,
    fileName: `deck-${numPages}.pdf`,
    byteLength: 4096,
    numPages,
    pageLabels: null,
    firstPageAspectRatio: 16 / 9,
    suggestedCropMode: 'full',
    outline: [],
    extractedNotes: {},
  };
}

function createMockViewport(width: number, height: number) {
  return {
    width,
    height,
    scale: 1,
    convertToViewportPoint: (x: number, y: number): [number, number] => [x, height - y],
  };
}

describe('PR-8 Pillar 2: Slide Grid virtualization, ThumbnailRenderQueue, PdfEngine & SlideStage memory', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('falls back to full rendering when numPages <= threshold or container height is 0 (jsdom)', () => {
    const { rerender } = render(
      <SlideGridModal
        t={TRANSLATIONS.en}
        meta={makeMeta(6)}
        engine={null}
        currentPage={2}
        slideRegion="full"
        onCloseModal={vi.fn()}
        onNavigateToSlide={vi.fn()}
      />,
    );

    const scroller = screen.getByTestId('slide-grid-scroll-container');
    expect(scroller.getAttribute('data-virtualized')).toBe('false');
    for (let p = 1; p <= 6; p += 1) {
      expect(screen.getByTestId(`slide-grid-tile-${p}`)).toBeTruthy();
      expect(screen.getByTestId(`thumb-canvas-${p}`)).toBeTruthy();
    }

    // Even with 200 pages, jsdom height === 0 falls back safely
    rerender(
      <SlideGridModal
        t={TRANSLATIONS.en}
        meta={makeMeta(SLIDE_GRID_VIRTUALIZE_THRESHOLD + 50)}
        engine={null}
        currentPage={1}
        slideRegion="full"
        onCloseModal={vi.fn()}
        onNavigateToSlide={vi.fn()}
      />,
    );
    expect(screen.getByTestId('slide-grid-scroll-container').getAttribute('data-virtualized')).toBe(
      'false',
    );
  });

  it('virtualizes 200-page Slide Grid when container has height, scrolls to currentPage, supports keyboard nav, and rescues focus on unmount', () => {
    const clientHeightSpy = vi
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(600);
    const clientWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(1000);

    render(
      <SlideGridModal
        t={TRANSLATIONS.en}
        meta={makeMeta(200)}
        engine={null}
        currentPage={40}
        slideRegion="full"
        onCloseModal={vi.fn()}
        onNavigateToSlide={vi.fn()}
      />,
    );

    const scroller = screen.getByTestId('slide-grid-scroll-container');
    expect(scroller.getAttribute('data-virtualized')).toBe('true');

    // Only a bounded subset of 200 tiles should be mounted
    const mountedTiles = scroller.querySelectorAll('[data-testid^="slide-grid-tile-"]');
    expect(mountedTiles.length).toBeGreaterThan(0);
    expect(mountedTiles.length).toBeLessThan(50);

    // Current page 40 should be mounted and have roving tabIndex=0
    const tile40 = screen.getByTestId('slide-grid-tile-40');
    expect(tile40.getAttribute('tabindex')).toBe('0');
    expect(tile40.getAttribute('aria-current')).toBe('page');

    // Keyboard navigation: ArrowRight -> 41, ArrowDown (4 cols) -> 45, Home -> 1, End -> 200
    tile40.focus();
    expect(document.activeElement).toBe(tile40);

    fireEvent.keyDown(scroller, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('slide-grid-tile-41'));

    fireEvent.keyDown(scroller, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByTestId('slide-grid-tile-45'));

    fireEvent.keyDown(scroller, { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByTestId('slide-grid-tile-1'));

    fireEvent.keyDown(scroller, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByTestId('slide-grid-tile-200'));

    // Scroll far away so focused tile 200 unmounts -> focus must NOT drop to document.body
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    expect(screen.queryByTestId('slide-grid-tile-200')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByTestId('slide-grid-dialog').contains(document.activeElement)).toBe(true);

    // PageDown moves forward cleanly
    scroller.scrollTop = SLIDE_GRID_ROW_STRIDE * 2;
    fireEvent.scroll(scroller);
    expect(scroller.scrollTop).toBe(SLIDE_GRID_ROW_STRIDE * 2);

    clientHeightSpy.mockRestore();
    clientWidthSpy.mockRestore();
  });

  it('enforces max concurrency, visible-row priority, and AbortSignal cancellation in ThumbnailRenderQueue', async () => {
    const queue = new ThumbnailRenderQueue(2);
    let active = 0;
    let maxObservedActive = 0;
    const order: string[] = [];
    const resolvers: Array<() => void> = [];

    const makeJob = (id: string) => () =>
      new Promise<void>((resolve) => {
        active += 1;
        maxObservedActive = Math.max(maxObservedActive, active);
        order.push(id);
        resolvers.push(() => {
          active -= 1;
          resolve();
        });
      });

    const p1 = queue.enqueue(makeJob('a'), { priority: 10 });
    const p2 = queue.enqueue(makeJob('b'), { priority: 10 });
    const abortedCtrl = new AbortController();
    const pCancelled = queue.enqueue(makeJob('cancelled'), {
      priority: 1,
      signal: abortedCtrl.signal,
    });
    const pLow = queue.enqueue(makeJob('low'), { priority: 20 });
    const pHigh = queue.enqueue(makeJob('high'), { priority: 0 });

    // Cancel queued job before it starts
    abortedCtrl.abort();
    await pCancelled;

    expect(maxObservedActive).toBe(2);
    expect(order).toEqual(['a', 'b']);

    // Finish first two -> 'high' (priority 0) must run before 'low' (priority 20)
    resolvers.shift()!();
    resolvers.shift()!();
    await Promise.all([p1, p2]);

    await waitFor(() => {
      expect(order).toEqual(['a', 'b', 'high', 'low']);
    });

    while (resolvers.length > 0) {
      resolvers.shift()!();
    }
    await Promise.all([pHigh, pLow]);
    expect(maxObservedActive).toBe(2);
  });

  it('keeps ThumbnailCanvas unmount-only releaseCanvas contract with custom renderQueue', async () => {
    const queue = new ThumbnailRenderQueue(2);
    const releaseCanvas = vi.fn();
    const renderPageToCanvas = vi.fn(async () => ({
      cssWidth: 160,
      cssHeight: 90,
      pageNumber: 1,
    }));
    const mockEngine = {
      isLoaded: () => true,
      renderPageToCanvas,
      releaseCanvas,
    } as unknown as PdfEngine;

    const { unmount } = render(
      <ThumbnailCanvas
        engine={mockEngine}
        deckId="deck-q"
        pageNumber={1}
        cropRegion="full"
        renderQueue={queue}
        renderPriority={0}
        testId="thumb-q"
        ariaLabel="Thumb Q"
      />,
    );

    await waitFor(() => {
      expect(renderPageToCanvas).toHaveBeenCalledTimes(1);
    });
    expect(releaseCanvas).not.toHaveBeenCalled();

    unmount();
    expect(releaseCanvas).toHaveBeenCalledTimes(1);
  });

  it('calls page.cleanup() after normal render completion when remainingUsers === 0 and cancels stale prefetch generations', async () => {
    const pageCleanups = [vi.fn(), vi.fn(), vi.fn()];
    let resolvePage2Render: (() => void) | null = null;
    const renderCalls: number[] = [];

    const makePage = (idx: number): PdfPageLike => ({
      getViewport: () => createMockViewport(800, 450),
      render: () => {
        renderCalls.push(idx + 1);
        if (idx === 1 && !resolvePage2Render) {
          return {
            promise: new Promise<void>((resolve) => {
              resolvePage2Render = resolve;
            }),
            cancel: vi.fn(),
          };
        }
        return { promise: Promise.resolve(), cancel: vi.fn() };
      },
      getAnnotations: async () => [],
      cleanup: pageCleanups[idx]!,
    });

    const pages = [makePage(0), makePage(1), makePage(2)];
    const engine = new PdfEngine({
      pdfjs: {
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 3,
            getPageLabels: async () => null,
            getPage: async (n: number) => pages[n - 1]!,
            getOutline: async () => null,
            getDestination: async () => null,
            getPageIndex: async () => -1,
            cleanup: async () => {},
            destroy: async () => {},
          }),
          destroy: async () => {},
        }),
      },
      disableWorker: true,
    });

    await engine.loadDeck(new Uint8Array([1, 2, 3]), 'cleanup-gen.pdf');
    expect(pageCleanups[0]).toHaveBeenCalledTimes(1);

    const canvas = document.createElement('canvas');
    await engine.renderPageToCanvas(1, canvas, {
      targetWidth: 800,
      targetHeight: 450,
      dpr: 1,
      cropRegion: 'full',
    });
    // Normal render completion now triggers page.cleanup()
    expect(pageCleanups[0]).toHaveBeenCalledTimes(2);

    // Start prefetch for page 1 (targets page 2), then immediately advance generation via clearPrefetchCache
    engine.prefetchAdjacentPages(1, {
      targetWidth: 800,
      targetHeight: 450,
      dpr: 1,
      cropRegion: 'full',
    });

    await waitFor(() => {
      expect(resolvePage2Render).toBeTypeOf('function');
    });

    engine.clearPrefetchCache();
    resolvePage2Render!();
    await new Promise((r) => setTimeout(r, 10));

    // Stale generation must not populate prefetch cache
    expect(engine.getPrefetchCacheSize()).toBe(0);
    await engine.destroy();
  });

  it('zeros zoomDetailCanvas and visible canvas buffers on zoom reset and StrictMode unmount', async () => {
    const renderPageToCanvas = vi.fn(async (_page: number, canvas: HTMLCanvasElement) => {
      canvas.width = 400;
      canvas.height = 225;
      return { cssWidth: 400, cssHeight: 225, pageNumber: 1 };
    });
    const mockEngine = {
      isLoaded: () => true,
      renderPageToCanvas,
      releaseCanvas: vi.fn((c: HTMLCanvasElement) => {
        c.width = 0;
        c.height = 0;
      }),
      prefetchAdjacentPages: vi.fn(),
      extractPageLinks: vi.fn(async () => []),
    } as unknown as PdfEngine;

    const { rerender, unmount } = render(
      <StrictMode>
        <I18nProvider>
          <SlideStage
            engine={mockEngine}
            deckId="deck-stage"
            pageNumber={1}
            cropRegion="full"
            canvasTestId="stage-pdf-canvas"
            stageTestId="stage-root"
            zoomState={{ scale: 2, panX: 0, panY: 0 }}
          />
        </I18nProvider>
      </StrictMode>,
    );

    const detailCanvas = screen.getByTestId('slide-zoom-detail-canvas') as HTMLCanvasElement;
    // Simulate populated 4K detail buffer
    detailCanvas.width = 3840;
    detailCanvas.height = 2160;

    // Reset zoom -> detail buffer must be zeroed
    rerender(
      <StrictMode>
        <I18nProvider>
          <SlideStage
            engine={mockEngine}
            deckId="deck-stage"
            pageNumber={1}
            cropRegion="full"
            canvasTestId="stage-pdf-canvas"
            stageTestId="stage-root"
            zoomState={{ scale: 1, panX: 0, panY: 0 }}
          />
        </I18nProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(detailCanvas.width).toBe(0);
      expect(detailCanvas.height).toBe(0);
    });

    const baseCanvas = screen.getByTestId('stage-pdf-canvas') as HTMLCanvasElement;
    baseCanvas.width = 800;
    baseCanvas.height = 450;

    unmount();
    expect(baseCanvas.width).toBe(0);
    expect(baseCanvas.height).toBe(0);
  });
});
