import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PdfEngine } from '../../core/pdf/PdfEngine.ts';
import type { CropRegion, PdfLinkAnnotation } from '../../core/pdf/types.ts';
import type { ZoomState } from '../../core/sync/types.ts';
import { isZoomed } from '../../core/zoom/zoomMath.ts';
import { clearCanvasBuffer } from './overlayRenderer.ts';

export interface DetailRenderedState {
  renderKey: string;
  zoom: ZoomState;
}

export interface UseStageViewportRenderParams {
  engine: PdfEngine | null;
  deckId: string | null;
  pageNumber: number;
  cropRegion: CropRegion;
  showLinks: boolean;
  settledZoom: ZoomState | null;
  containerRef: RefObject<HTMLDivElement | null>;
  pdfCanvasRef: RefObject<HTMLCanvasElement | null>;
  zoomDetailCanvasRef: RefObject<HTMLCanvasElement | null>;
}

export function useStageViewportRender({
  engine,
  deckId,
  pageNumber,
  cropRegion,
  showLinks,
  settledZoom,
  containerRef,
  pdfCanvasRef,
  zoomDetailCanvasRef,
}: UseStageViewportRenderParams) {
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 360,
  });
  const [links, setLinks] = useState<PdfLinkAnnotation[]>([]);
  const [detailRendered, setDetailRendered] = useState<DetailRenderedState | null>(null);

  const detailRenderedRef = useRef<DetailRenderedState | null>(detailRendered);
  detailRenderedRef.current = detailRendered;
  const renderedSizeRef = useRef(renderedSize);
  renderedSizeRef.current = renderedSize;

  // Measure outer stage container synchronously before first paint so initial PDF render uses real bounds
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(160, Math.floor(rect.width || el.clientWidth || 960));
      const h = Math.max(90, Math.floor(rect.height || el.clientHeight || 540));
      setContainerSize((prev) =>
        prev && prev.width === w && prev.height === h ? prev : { width: w, height: h },
      );
    };

    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateSize());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [containerRef]);

  const renderKey = containerSize
    ? `${deckId ?? ''}|${pageNumber}|${cropRegion}|${containerSize.width}x${containerSize.height}`
    : '';
  const renderKeyRef = useRef(renderKey);
  renderKeyRef.current = renderKey;

  // Clear PDF base & zoom detail canvas buffers on unmount (StrictMode safe)
  useEffect(() => {
    const detailCanvas = zoomDetailCanvasRef.current;
    const baseCanvas = pdfCanvasRef.current;
    return () => {
      clearCanvasBuffer(detailCanvas);
      clearCanvasBuffer(baseCanvas);
    };
  }, [pdfCanvasRef, zoomDetailCanvasRef]);

  // Render 1x base PDF page offscreen and atomically blit to visible canvas on completion
  useEffect(() => {
    const visibleCanvas = pdfCanvasRef.current;
    if (
      !engine ||
      !deckId ||
      !engine.isLoaded() ||
      !visibleCanvas ||
      !containerSize ||
      pageNumber < 1
    ) {
      return;
    }

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetWidth = Math.max(120, containerSize.width - 8);
    const targetHeight = Math.max(80, containerSize.height - 8);

    const prefetched =
      engine.tryBlitPrefetchedPage?.(pageNumber, visibleCanvas, {
        targetWidth,
        targetHeight,
        dpr,
        cropRegion,
      }) ?? null;
    if (prefetched) {
      setRenderedSize((prev) =>
        prev.width === prefetched.cssWidth && prev.height === prefetched.cssHeight
          ? prev
          : { width: prefetched.cssWidth, height: prefetched.cssHeight },
      );
      engine.prefetchAdjacentPages(pageNumber, {
        targetWidth,
        targetHeight,
        dpr,
        cropRegion,
      });
      return;
    }

    const controller = new AbortController();
    const offscreenCanvas = document.createElement('canvas');
    let released = false;
    const releaseOffscreen = () => {
      if (released) return;
      released = true;
      engine.releaseCanvas(offscreenCanvas);
    };

    void engine
      .renderPageToCanvas(pageNumber, offscreenCanvas, {
        targetWidth,
        targetHeight,
        dpr,
        cropRegion,
        signal: controller.signal,
      })
      .then((res) => {
        if (res && !controller.signal.aborted) {
          if (offscreenCanvas.width > 0 && offscreenCanvas.height > 0) {
            visibleCanvas.width = offscreenCanvas.width;
            visibleCanvas.height = offscreenCanvas.height;
            visibleCanvas.style.width = `${res.cssWidth}px`;
            visibleCanvas.style.height = `${res.cssHeight}px`;
            const ctx = visibleCanvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, visibleCanvas.width, visibleCanvas.height);
              ctx.drawImage(offscreenCanvas, 0, 0);
            }
          }
          setRenderedSize((prev) =>
            prev.width === res.cssWidth && prev.height === res.cssHeight
              ? prev
              : { width: res.cssWidth, height: res.cssHeight },
          );
          engine.prefetchAdjacentPages(pageNumber, {
            targetWidth,
            targetHeight,
            dpr,
            cropRegion,
          });
        }
      })
      .catch(() => {
        // Ignore cancelled or superseded render errors
      })
      .finally(() => {
        releaseOffscreen();
      });

    return () => {
      controller.abort();
      releaseOffscreen();
    };
  }, [
    engine,
    deckId,
    pageNumber,
    cropRegion,
    containerSize?.width,
    containerSize?.height,
    pdfCanvasRef,
  ]);

  // Render crisp 1:1 native DPR visible-viewport detail canvas when zoomed & settled
  useEffect(() => {
    const detailCanvas = zoomDetailCanvasRef.current;
    if (
      !engine ||
      !deckId ||
      !engine.isLoaded() ||
      !detailCanvas ||
      !containerSize ||
      pageNumber < 1 ||
      !settledZoom ||
      !isZoomed(settledZoom)
    ) {
      clearCanvasBuffer(detailCanvas);
      return;
    }

    const controller = new AbortController();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const offscreenCanvas = document.createElement('canvas');
    const targetWidth = Math.max(120, containerSize.width - 8);
    const targetHeight = Math.max(80, containerSize.height - 8);
    const activeRenderKey = renderKey;
    const targetZoom = settledZoom;
    let released = false;
    const releaseOffscreen = () => {
      if (released) return;
      released = true;
      engine.releaseCanvas(offscreenCanvas);
    };

    void engine
      .renderPageToCanvas(pageNumber, offscreenCanvas, {
        targetWidth,
        targetHeight,
        dpr,
        cropRegion,
        zoomView: targetZoom,
        signal: controller.signal,
      })
      .then((res) => {
        if (res && !controller.signal.aborted) {
          if (offscreenCanvas.width > 0 && offscreenCanvas.height > 0) {
            detailCanvas.width = offscreenCanvas.width;
            detailCanvas.height = offscreenCanvas.height;
            detailCanvas.style.width = `${res.cssWidth}px`;
            detailCanvas.style.height = `${res.cssHeight}px`;
            const ctx = detailCanvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, detailCanvas.width, detailCanvas.height);
              ctx.drawImage(offscreenCanvas, 0, 0);
            }
          }
          setDetailRendered({ renderKey: activeRenderKey, zoom: targetZoom });
        }
      })
      .catch(() => {
        // Ignore cancelled or superseded render errors
      })
      .finally(() => {
        releaseOffscreen();
      });

    return () => {
      controller.abort();
      releaseOffscreen();
    };
  }, [
    engine,
    deckId,
    pageNumber,
    cropRegion,
    containerSize?.width,
    containerSize?.height,
    renderKey,
    settledZoom,
    zoomDetailCanvasRef,
  ]);

  // Extract clickable links for the active page & cropRegion
  useEffect(() => {
    if (!showLinks || !engine || !deckId || !engine.isLoaded() || pageNumber < 1) {
      setLinks([]);
      return;
    }
    let cancelled = false;
    void engine
      .extractPageLinks(pageNumber, cropRegion)
      .then((extracted) => {
        if (!cancelled) {
          setLinks(extracted);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLinks([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showLinks, engine, deckId, pageNumber, cropRegion]);

  return {
    renderKey,
    renderKeyRef,
    renderedSize,
    renderedSizeRef,
    links,
    detailRendered,
    detailRenderedRef,
    setDetailRendered,
  };
}
