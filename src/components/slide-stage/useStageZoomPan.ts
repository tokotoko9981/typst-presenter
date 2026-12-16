import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { PdfLinkAnnotation } from '../../core/pdf/types.ts';
import type { PointerTool, ZoomState } from '../../core/sync/types.ts';
import {
  computeRelativeZoomTransform,
  computeWheelZoomFactor,
  isZoomNearlyEqual,
  isZoomed,
  lerpZoomState,
  panByNormalizedDelta,
  zoomAtPoint,
} from '../../core/zoom/zoomMath.ts';
import { clearCanvasBuffer } from './overlayRenderer.ts';
import type { DetailRenderedState } from './useStageViewportRender.ts';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function zoomStatesClose(a: ZoomState, b: ZoomState): boolean {
  return (
    Math.abs(a.scale - b.scale) < 1e-4 &&
    Math.abs(a.panX - b.panX) < 1e-4 &&
    Math.abs(a.panY - b.panY) < 1e-4
  );
}

export interface UseStageZoomPanParams {
  containerRef: RefObject<HTMLDivElement | null>;
  stageFrameRef: RefObject<HTMLDivElement | null>;
  zoomLayerRef: RefObject<HTMLDivElement | null>;
  pdfLinkLayerRef: RefObject<HTMLDivElement | null>;
  zoomDetailCanvasRef: RefObject<HTMLCanvasElement | null>;
  displayZoomRef: MutableRefObject<ZoomState>;
  drawOverlayRef: MutableRefObject<(z: ZoomState) => void>;
  startPanDragRef: MutableRefObject<(clientX: number, clientY: number) => boolean>;
  renderKey: string;
  renderKeyRef: MutableRefObject<string>;
  renderedSize: { width: number; height: number };
  renderedSizeRef: MutableRefObject<{ width: number; height: number }>;
  links: PdfLinkAnnotation[];
  showLinks: boolean;
  detailRendered: DetailRenderedState | null;
  detailRenderedRef: MutableRefObject<DetailRenderedState | null>;
  setDetailRendered: Dispatch<SetStateAction<DetailRenderedState | null>>;
  setSettledZoom: Dispatch<SetStateAction<ZoomState | null>>;
  zoomState: ZoomState;
  zoomMode: boolean;
  pointerTool: PointerTool;
  interactive: boolean;
  onZoomChange?: (next: ZoomState) => void;
  onSpotlightRadiusDelta?: (delta: number) => void;
}

export function useStageZoomPan({
  containerRef,
  stageFrameRef,
  zoomLayerRef,
  pdfLinkLayerRef,
  zoomDetailCanvasRef,
  displayZoomRef,
  drawOverlayRef,
  startPanDragRef,
  renderKey,
  renderKeyRef,
  renderedSize,
  renderedSizeRef,
  links,
  showLinks,
  detailRendered,
  detailRenderedRef,
  setDetailRendered,
  setSettledZoom,
  zoomState,
  zoomMode,
  pointerTool,
  interactive,
  onZoomChange,
  onSpotlightRadiusDelta,
}: UseStageZoomPanParams) {
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panDragRef = useRef<{ lastX: number; lastY: number; zoom: ZoomState } | null>(null);

  // Smooth zoom/pan animation & sync refs (avoids wheel listener re-registration and rollback)
  const targetZoomRef = useRef<ZoomState>(zoomState);
  const prevPropZoomRef = useRef<ZoomState>(zoomState);
  const recentLocalEmitsRef = useRef<ZoomState[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSyncEmitTsRef = useRef<number>(0);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pointerToolRef = useRef(pointerTool);
  pointerToolRef.current = pointerTool;
  const zoomModeRef = useRef(zoomMode);
  zoomModeRef.current = zoomMode;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const onSpotlightRadiusDeltaRef = useRef(onSpotlightRadiusDelta);
  onSpotlightRadiusDeltaRef.current = onSpotlightRadiusDelta;

  const applyDisplayZoom = useCallback(
    (z: ZoomState) => {
      const safeScale = Number.isFinite(z.scale) && z.scale > 0 ? z.scale : 1;
      const safePanX = Number.isFinite(z.panX) ? z.panX : 0;
      const safePanY = Number.isFinite(z.panY) ? z.panY : 0;
      const safeZoom: ZoomState = { scale: safeScale, panX: safePanX, panY: safePanY };
      const zoomed = isZoomed(safeZoom);
      const transformStr = zoomed
        ? `translate3d(${(safePanX * 100).toFixed(4)}%, ${(safePanY * 100).toFixed(4)}%, 0) scale(${safeScale.toFixed(4)})`
        : '';

      const zoomLayer = zoomLayerRef.current;
      if (zoomLayer) {
        zoomLayer.setAttribute('data-zoom-scale', safeScale.toFixed(2));
        zoomLayer.setAttribute('data-zoom-pan-x', safePanX.toFixed(3));
        zoomLayer.setAttribute('data-zoom-pan-y', safePanY.toFixed(3));
        zoomLayer.style.transform = transformStr;
        zoomLayer.style.willChange = zoomed || rafIdRef.current !== null ? 'transform' : '';
      }

      const linkLayer = pdfLinkLayerRef.current;
      if (linkLayer) {
        linkLayer.style.transform = transformStr;
      }

      const detailCanvas = zoomDetailCanvasRef.current;
      const dr = detailRenderedRef.current;
      if (detailCanvas) {
        const hasDetail = zoomed && dr !== null && dr.renderKey === renderKeyRef.current;
        if (hasDetail && dr) {
          const rel = computeRelativeZoomTransform(z, dr.zoom);
          const withinBounds =
            rel.relScale >= 0.96 &&
            Math.abs(rel.deltaPanX) < 0.08 &&
            Math.abs(rel.deltaPanY) < 0.08;
          detailCanvas.setAttribute('data-detail-active', 'true');
          detailCanvas.setAttribute('data-detail-scale', dr.zoom.scale.toFixed(2));
          detailCanvas.setAttribute('data-detail-exact', rel.isExact ? 'true' : 'false');
          detailCanvas.style.transform = rel.isExact
            ? ''
            : `translate3d(${(rel.deltaPanX * 100).toFixed(4)}%, ${(rel.deltaPanY * 100).toFixed(4)}%, 0) scale(${rel.relScale.toFixed(4)})`;
          detailCanvas.style.opacity = withinBounds ? '1' : '0';
        } else {
          detailCanvas.setAttribute('data-detail-active', 'false');
          detailCanvas.setAttribute('data-detail-scale', '1.00');
          detailCanvas.setAttribute('data-detail-exact', 'false');
          detailCanvas.style.transform = '';
          detailCanvas.style.opacity = '0';
          if (!zoomed) {
            clearCanvasBuffer(detailCanvas);
          }
        }
      }

      drawOverlayRef.current(z);
    },
    [
      zoomLayerRef,
      pdfLinkLayerRef,
      zoomDetailCanvasRef,
      detailRenderedRef,
      renderKeyRef,
      drawOverlayRef,
    ],
  );

  const scheduleSettle = useCallback(() => {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const target = targetZoomRef.current;
    if (!isZoomed(target)) {
      setSettledZoom(null);
      setDetailRendered(null);
      return;
    }
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (!isZoomed(targetZoomRef.current)) {
        setSettledZoom(null);
        setDetailRendered(null);
        return;
      }
      setSettledZoom(targetZoomRef.current);
    }, 120);
  }, [setDetailRendered, setSettledZoom]);

  const animateToTarget = useCallback(
    (immediate = false) => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      if (!isZoomed(targetZoomRef.current)) {
        setSettledZoom(null);
        setDetailRendered(null);
      }

      if (
        immediate ||
        prefersReducedMotion() ||
        isZoomNearlyEqual(displayZoomRef.current, targetZoomRef.current)
      ) {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        displayZoomRef.current = targetZoomRef.current;
        applyDisplayZoom(displayZoomRef.current);
        if (isZoomed(targetZoomRef.current)) {
          scheduleSettle();
        }
        return;
      }

      if (rafIdRef.current !== null) {
        return;
      }

      lastFrameTsRef.current = performance.now();
      const step = (now: number) => {
        const dt = Math.min(50, Math.max(1, now - lastFrameTsRef.current));
        lastFrameTsRef.current = now;
        const alpha = 1 - Math.exp(-dt / 55);
        const next = lerpZoomState(displayZoomRef.current, targetZoomRef.current, alpha);
        displayZoomRef.current = next;

        if (isZoomNearlyEqual(next, targetZoomRef.current)) {
          displayZoomRef.current = targetZoomRef.current;
          rafIdRef.current = null;
          applyDisplayZoom(displayZoomRef.current);
          if (isZoomed(targetZoomRef.current)) {
            scheduleSettle();
          }
          return;
        }

        applyDisplayZoom(next);
        rafIdRef.current = requestAnimationFrame(step);
      };

      rafIdRef.current = requestAnimationFrame(step);
    },
    [applyDisplayZoom, displayZoomRef, scheduleSettle, setDetailRendered, setSettledZoom],
  );

  const emitZoomToParent = useCallback((next: ZoomState, immediate = false) => {
    const emit = (value: ZoomState) => {
      const cb = onZoomChangeRef.current;
      if (!cb) return;
      recentLocalEmitsRef.current.push(value);
      if (recentLocalEmitsRef.current.length > 24) {
        recentLocalEmitsRef.current.shift();
      }
      lastSyncEmitTsRef.current = performance.now();
      cb(value);
    };

    if (immediate || !isZoomed(next)) {
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      emit(next);
      return;
    }

    const now = performance.now();
    const elapsed = now - lastSyncEmitTsRef.current;
    if (elapsed >= 50) {
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      emit(next);
    } else if (syncTimerRef.current === null) {
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = null;
        emit(targetZoomRef.current);
      }, 50 - elapsed);
    }
  }, []);

  const startPanDrag = useCallback((clientX: number, clientY: number): boolean => {
    if (isZoomed(targetZoomRef.current) && onZoomChangeRef.current) {
      panDragRef.current = {
        lastX: clientX,
        lastY: clientY,
        zoom: targetZoomRef.current,
      };
      setIsPanning(true);
      return true;
    }
    return false;
  }, []);

  useLayoutEffect(() => {
    startPanDragRef.current = startPanDrag;
  }, [startPanDrag, startPanDragRef]);

  // Re-apply imperative DOM transform & attributes only when layout/canvas inputs change
  useLayoutEffect(() => {
    applyDisplayZoom(displayZoomRef.current);
  }, [
    applyDisplayZoom,
    displayZoomRef,
    renderKey,
    renderedSize.width,
    renderedSize.height,
    detailRendered,
    showLinks,
    links,
  ]);

  // Sync external zoomState prop changes (HUD buttons, Reset '0', Audience sync) without rolling back local gestures
  useEffect(() => {
    if (zoomStatesClose(zoomState, prevPropZoomRef.current)) {
      return;
    }
    prevPropZoomRef.current = zoomState;

    const echoIdx = recentLocalEmitsRef.current.findIndex((emitted) =>
      zoomStatesClose(emitted, zoomState),
    );
    if (echoIdx >= 0) {
      recentLocalEmitsRef.current.splice(0, echoIdx + 1);
      return;
    }

    recentLocalEmitsRef.current = [];
    targetZoomRef.current = zoomState;
    animateToTarget(false);
  }, [zoomState.scale, zoomState.panX, zoomState.panY, animateToTarget]);

  // Reset detail layer & snap zoom immediately on deck/page/crop changes
  useEffect(() => {
    setDetailRendered(null);
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (syncTimerRef.current !== null) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    recentLocalEmitsRef.current = [];
    targetZoomRef.current = zoomState;
    displayZoomRef.current = zoomState;
    prevPropZoomRef.current = zoomState;
    applyDisplayZoom(zoomState);
    if (!isZoomed(zoomState)) {
      setSettledZoom(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderKey]);

  // Cleanup animation & timers on unmount (StrictMode safe)
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, []);

  // Adjust spotlight radius or zoom level with mouse wheel (stable listener, no re-registration on zoom)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !interactive) {
      return;
    }

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;

      const spotlightActive =
        pointerToolRef.current === 'spotlight' && Boolean(onSpotlightRadiusDeltaRef.current);
      if (spotlightActive && onSpotlightRadiusDeltaRef.current) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.035 : -0.035;
        onSpotlightRadiusDeltaRef.current(delta);
        return;
      }

      const currentTarget = targetZoomRef.current;
      const zoomActive =
        (zoomModeRef.current || isZoomed(currentTarget)) && Boolean(onZoomChangeRef.current);
      if (!zoomActive) {
        return;
      }

      e.preventDefault();
      const frameRect = (stageFrameRef.current ?? el).getBoundingClientRect();
      const nx = frameRect.width > 0 ? (e.clientX - frameRect.left) / frameRect.width : 0.5;
      const ny = frameRect.height > 0 ? (e.clientY - frameRect.top) / frameRect.height : 0.5;
      const factor = computeWheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey);
      const next = zoomAtPoint(currentTarget, currentTarget.scale * factor, nx, ny);

      targetZoomRef.current = next;
      animateToTarget(false);
      emitZoomToParent(next, !isZoomed(next));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [containerRef, stageFrameRef, interactive, animateToTarget, emitZoomToParent]);

  // Drag-to-pan on window when zoomed (1:1 immediate tracking, throttled parent sync)
  useEffect(() => {
    if (!interactive || !isPanning) return;

    const handlePanMove = (e: MouseEvent) => {
      const drag = panDragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      const w = Math.max(1, renderedSizeRef.current.width);
      const h = Math.max(1, renderedSizeRef.current.height);
      const next = panByNormalizedDelta(drag.zoom, dx / w, dy / h);
      drag.zoom = next;
      targetZoomRef.current = next;
      animateToTarget(true);
      emitZoomToParent(next, false);
    };

    const handlePanEnd = () => {
      panDragRef.current = null;
      setIsPanning(false);
      emitZoomToParent(targetZoomRef.current, true);
      scheduleSettle();
    };

    window.addEventListener('mousemove', handlePanMove);
    window.addEventListener('mouseup', handlePanEnd);
    window.addEventListener('blur', handlePanEnd);
    window.addEventListener('pointercancel', handlePanEnd);
    return () => {
      window.removeEventListener('mousemove', handlePanMove);
      window.removeEventListener('mouseup', handlePanEnd);
      window.removeEventListener('blur', handlePanEnd);
      window.removeEventListener('pointercancel', handlePanEnd);
    };
  }, [interactive, isPanning, renderedSizeRef, animateToTarget, emitZoomToParent, scheduleSettle]);

  return {
    isPanning,
    startPanDrag,
  };
}
