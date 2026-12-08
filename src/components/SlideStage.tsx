import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../core/i18n/I18nContext.tsx';
import type { PdfEngine } from '../core/pdf/PdfEngine.ts';
import type { CropRegion, PdfLinkAnnotation } from '../core/pdf/types.ts';
import type {
  CurtainMode,
  InkStroke,
  NormalizedPoint,
  PointerTool,
  ZoomState,
} from '../core/sync/types.ts';
import {
  DEFAULT_ZOOM_STATE,
  computeRelativeZoomTransform,
  computeWheelZoomFactor,
  isZoomNearlyEqual,
  isZoomed,
  lerpZoomState,
  panByNormalizedDelta,
  zoomAtPoint,
} from '../core/zoom/zoomMath.ts';

export const LASER_COLOR_SWATCHES = [
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
] as const;

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [239, 68, 68];
}

export interface SlideStageProps {
  engine: PdfEngine | null;
  deckId: string | null;
  pageNumber: number;
  cropRegion: CropRegion;
  canvasTestId: string;
  stageTestId: string;
  interactive?: boolean;
  showLinks?: boolean;
  pointerTool?: PointerTool;
  penColor?: string;
  penWidth?: number;
  laserColor?: string;
  laserPoint?: NormalizedPoint | null;
  spotlightPoint?: NormalizedPoint | null;
  spotlightRadius?: number;
  strokes?: InkStroke[];
  inkVisible?: boolean;
  curtainMode?: CurtainMode;
  isAudience?: boolean;
  zoomState?: ZoomState;
  zoomMode?: boolean;
  onZoomChange?: (next: ZoomState) => void;
  onNavigatePage?: (targetPage: number) => void;
  onSwipeNext?: () => void;
  onSwipePrev?: () => void;
  onLaserMove?: (point: NormalizedPoint | null) => void;
  onSpotlightMove?: (point: NormalizedPoint | null) => void;
  onSpotlightRadiusDelta?: (delta: number) => void;
  onHoverPointChange?: (point: NormalizedPoint | null) => void;
  onStrokeCommit?: (stroke: InkStroke) => void;
  onStrokeLiveUpdate?: (stroke: InkStroke) => void;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  if (val <= 0) return 0;
  if (val >= 1) return 1;
  return val;
}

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

export function SlideStage({
  engine,
  deckId,
  pageNumber,
  cropRegion,
  canvasTestId,
  stageTestId,
  interactive = false,
  showLinks = false,
  pointerTool = 'none',
  penColor = '#ef4444',
  penWidth = 0.008,
  laserColor = '#ef4444',
  laserPoint = null,
  spotlightPoint = null,
  spotlightRadius = 0.16,
  strokes = [],
  inkVisible = true,
  curtainMode = 'none',
  isAudience = false,
  zoomState = DEFAULT_ZOOM_STATE,
  zoomMode = false,
  onZoomChange,
  onNavigatePage,
  onSwipeNext,
  onSwipePrev,
  onLaserMove,
  onSpotlightMove,
  onSpotlightRadiusDelta,
  onHoverPointChange,
  onStrokeCommit,
  onStrokeLiveUpdate,
}: SlideStageProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const zoomLayerRef = useRef<HTMLDivElement | null>(null);
  const pdfLinkLayerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomDetailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const laserTrailRef = useRef<Array<{ x: number; y: number; ts: number }>>([]);
  const [trailTick, setTrailTick] = useState<number>(0);
  const [spotlightPinned, setSpotlightPinned] = useState<boolean>(false);
  const [settledZoom, setSettledZoom] = useState<ZoomState | null>(null);
  const [detailRendered, setDetailRendered] = useState<{
    renderKey: string;
    zoom: ZoomState;
  } | null>(null);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panDragRef = useRef<{ lastX: number; lastY: number; zoom: ZoomState } | null>(null);

  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 360,
  });
  const [links, setLinks] = useState<PdfLinkAnnotation[]>([]);
  const [activeDraftStroke, setActiveDraftStroke] = useState<InkStroke | null>(null);

  const touchStartRef = useRef<{ startX: number; lastX: number; startY: number; lastY: number } | null>(
    null,
  );

  // Smooth zoom/pan animation & sync refs (avoids wheel listener re-registration and rollback)
  const targetZoomRef = useRef<ZoomState>(zoomState);
  const displayZoomRef = useRef<ZoomState>(zoomState);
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
  const isPanningRef = useRef(isPanning);
  isPanningRef.current = isPanning;
  const detailRenderedRef = useRef(detailRendered);
  detailRenderedRef.current = detailRendered;
  const renderedSizeRef = useRef(renderedSize);
  renderedSizeRef.current = renderedSize;

  const overlayDirtyRef = useRef<boolean>(false);
  const drawOverlayRef = useRef<(z: ZoomState) => void>(() => {});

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
  }, []);

  const renderKey = containerSize
    ? `${deckId ?? ''}|${pageNumber}|${cropRegion}|${containerSize.width}x${containerSize.height}`
    : '';
  const renderKeyRef = useRef(renderKey);
  renderKeyRef.current = renderKey;

  const applyDisplayZoom = useCallback((z: ZoomState) => {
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
      }
    }

    drawOverlayRef.current(z);
  }, []);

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
  }, []);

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
    [applyDisplayZoom, scheduleSettle],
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

  // Re-apply imperative DOM transform & attributes after any React render
  useLayoutEffect(() => {
    applyDisplayZoom(displayZoomRef.current);
  });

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
  }, [renderKey]);

  // Cleanup animation & timers on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
      }
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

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

    const controller = new AbortController();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const offscreenCanvas = document.createElement('canvas');
    const targetWidth = Math.max(120, containerSize.width - 8);
    const targetHeight = Math.max(80, containerSize.height - 8);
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
          setRenderedSize({ width: res.cssWidth, height: res.cssHeight });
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

  // Clear laser trail and spotlight pin when switching deck, slide, or tool
  useEffect(() => {
    laserTrailRef.current = [];
  }, [deckId, pageNumber]);

  useEffect(() => {
    if (pointerTool !== 'spotlight') {
      setSpotlightPinned(false);
    }
    if (pointerTool !== 'laser') {
      laserTrailRef.current = [];
    }
  }, [pointerTool]);

  // Track short time-decaying laser trail points while laser is active
  const LASER_TRAIL_TTL_MS = 150;
  useEffect(() => {
    const laserActive = Boolean(laserPoint && (pointerTool === 'laser' || !interactive));
    if (!laserActive || !laserPoint) {
      laserTrailRef.current = [];
      return;
    }

    const now = performance.now();
    const pt = {
      x: clamp01(laserPoint.x),
      y: clamp01(laserPoint.y),
      ts: now,
    };
    const fresh = laserTrailRef.current.filter((item) => now - item.ts <= LASER_TRAIL_TTL_MS);
    const last = fresh[fresh.length - 1];

    // If pointer jumped a long distance (e.g. re-entering slide), start a fresh trail without warp line
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) > 0.16) {
      laserTrailRef.current = [pt];
    } else if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.0015) {
      const next = [...fresh, pt];
      laserTrailRef.current = next.length > 10 ? next.slice(next.length - 10) : next;
    } else {
      laserTrailRef.current = fresh;
    }

    if (laserTrailRef.current.length > 1) {
      const timer = setTimeout(() => {
        const tNow = performance.now();
        laserTrailRef.current = laserTrailRef.current.filter(
          (item) => tNow - item.ts <= LASER_TRAIL_TTL_MS,
        );
        setTrailTick((v) => v + 1);
      }, 32);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [laserPoint, pointerTool, interactive, trailTick]);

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
  }, [interactive, animateToTarget, emitZoomToParent]);

  // Draw annotations (Spotlight, Pen Strokes, Laser Pointer) onto HiDPI overlay canvas at any live zoom
  const drawOverlayAtZoom = useCallback(
    (z: ZoomState) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay) return;

      const w = Number.isFinite(renderedSize.width) ? Math.max(1, renderedSize.width) : 640;
      const h = Number.isFinite(renderedSize.height) ? Math.max(1, renderedSize.height) : 360;
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5);
      const pixelW = Math.max(1, Math.round(w * dpr));
      const pixelH = Math.max(1, Math.round(h * dpr));
      if (overlay.width !== pixelW) overlay.width = pixelW;
      if (overlay.height !== pixelH) overlay.height = pixelH;

      const activeSpotlight =
        pointerTool === 'spotlight' ? (spotlightPoint ?? { x: 0.5, y: 0.5 }) : spotlightPoint;
      const hasSpotlight = Boolean(
        activeSpotlight && (pointerTool === 'spotlight' || spotlightPoint !== null),
      );
      const hasInk = inkVisible && (strokes.length > 0 || activeDraftStroke !== null);
      const hasLaser = Boolean(laserPoint && (pointerTool === 'laser' || !interactive));

      if (!hasSpotlight && !hasInk && !hasLaser) {
        if (!overlayDirtyRef.current) {
          return;
        }
        const ctx = overlay.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, pixelW, pixelH);
        }
        overlayDirtyRef.current = false;
        return;
      }

      const ctx = overlay.getContext('2d');
      if (!ctx) return;
      overlayDirtyRef.current = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pixelW, pixelH);
      ctx.save();
      ctx.scale(dpr, dpr);
      if (isZoomed(z)) {
        const safePanX = Number.isFinite(z.panX) ? z.panX : 0;
        const safePanY = Number.isFinite(z.panY) ? z.panY : 0;
        ctx.translate(w * (0.5 + safePanX), h * (0.5 + safePanY));
        ctx.scale(z.scale, z.scale);
        ctx.translate(-w * 0.5, -h * 0.5);
      }

      // 1. Crisp optical Spotlight mask (tight C1-smoothstep radial gradient, zero Mach bands / double ring)
      if (hasSpotlight && activeSpotlight) {
        const cx = clamp01(activeSpotlight.x) * w;
        const cy = clamp01(activeSpotlight.y) * h;
        const safeSpotlightRadius = Number.isFinite(spotlightRadius) ? spotlightRadius : 0.16;
        const r = Math.max(28, safeSpotlightRadius * Math.min(w, h));
        const feather = Math.max(3, Math.min(8, Math.round(r * 0.06)));
        const innerR = Math.max(8, r - feather);
        const outerR = r + feather;
        const maxDimAlpha = 0.78;
        const stopCount = 8;

        if (
          Number.isFinite(cx) &&
          Number.isFinite(cy) &&
          Number.isFinite(innerR) &&
          Number.isFinite(outerR) &&
          outerR > innerR
        ) {
          ctx.save();
          const spotGrad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
          for (let i = 0; i <= stopCount; i += 1) {
            const t = i / stopCount;
            const smooth = t * t * (3 - 2 * t);
            const alpha = Number((maxDimAlpha * smooth).toFixed(4));
            spotGrad.addColorStop(t, `rgba(0, 0, 0, ${alpha})`);
          }
          ctx.fillStyle = spotGrad;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }

      // 2. Pen strokes
      if (hasInk) {
        const allStrokes = activeDraftStroke ? [...strokes, activeDraftStroke] : strokes;
        for (const stroke of allStrokes) {
          if (!stroke.points || stroke.points.length === 0) continue;
          ctx.save();
          ctx.strokeStyle = stroke.color || '#ef4444';
          ctx.fillStyle = stroke.color || '#ef4444';
          const pxWidth = Math.max(3, (stroke.width || 0.008) * w);
          ctx.lineWidth = pxWidth;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          const first = stroke.points[0]!;
          const x0 = clamp01(first.x) * w;
          const y0 = clamp01(first.y) * h;

          if (stroke.points.length === 1) {
            ctx.beginPath();
            ctx.arc(x0, y0, pxWidth / 2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            for (let i = 1; i < stroke.points.length; i += 1) {
              const pt = stroke.points[i]!;
              ctx.lineTo(clamp01(pt.x) * w, clamp01(pt.y) * h);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 3. Laser pointer with auto-fading trail & borderless radial glow
      if (hasLaser && laserPoint) {
        const lx = clamp01(laserPoint.x) * w;
        const ly = clamp01(laserPoint.y) * h;
        const coreR = Math.max(7, Math.round(Math.min(w, h) * 0.016));
        const glowR = Math.max(18, Math.round(coreR * 2.25));
        const innerGlowR = coreR * 0.15;

        if (
          Number.isFinite(lx) &&
          Number.isFinite(ly) &&
          Number.isFinite(coreR) &&
          Number.isFinite(glowR) &&
          Number.isFinite(innerGlowR) &&
          coreR > 0 &&
          glowR > innerGlowR
        ) {
          const [lr, lg, lb] = parseHexRgb(laserColor || '#ef4444');
          const hiR = Math.min(255, lr + 40);
          const hiG = Math.min(255, lg + 40);
          const hiB = Math.min(255, lb + 40);

          ctx.save();
          const now = performance.now();
          const trail = laserTrailRef.current.filter((item) => now - item.ts <= LASER_TRAIL_TTL_MS);
          if (trail.length > 1) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (let i = 0; i < trail.length - 1; i += 1) {
              const p1 = trail[i]!;
              const p2 = trail[i + 1]!;
              const ageFactor = Math.max(0, 1 - (now - p2.ts) / LASER_TRAIL_TTL_MS);
              const orderFactor = (i + 1) / trail.length;
              const alpha = ageFactor * orderFactor * 0.48;
              if (alpha <= 0.01) continue;
              ctx.strokeStyle = `rgba(${lr}, ${lg}, ${lb}, ${alpha.toFixed(3)})`;
              ctx.lineWidth = Math.max(2, coreR * 0.75 * orderFactor);
              ctx.beginPath();
              ctx.moveTo(clamp01(p1.x) * w, clamp01(p1.y) * h);
              ctx.lineTo(clamp01(p2.x) * w, clamp01(p2.y) * h);
              ctx.stroke();
            }
          }

          // Outer radial soft glow (borderless optical bloom)
          const laserGrad = ctx.createRadialGradient(lx, ly, innerGlowR, lx, ly, glowR);
          laserGrad.addColorStop(0, `rgba(${hiR}, ${hiG}, ${hiB}, 0.96)`);
          laserGrad.addColorStop(0.4, `rgba(${lr}, ${lg}, ${lb}, 0.72)`);
          laserGrad.addColorStop(0.72, `rgba(${lr}, ${lg}, ${lb}, 0.28)`);
          laserGrad.addColorStop(1, `rgba(${lr}, ${lg}, ${lb}, 0)`);
          ctx.fillStyle = laserGrad;
          ctx.beginPath();
          ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
          ctx.fill();

          // Solid high-intensity laser core (no dark stroke border)
          ctx.fillStyle = laserColor || '#ef4444';
          ctx.beginPath();
          ctx.arc(lx, ly, coreR * 0.85, 0, Math.PI * 2);
          ctx.fill();

          // Pinpoint white optical center
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(lx, ly, Math.max(2, coreR * 0.32), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    },
    [
      renderedSize.width,
      renderedSize.height,
      strokes,
      activeDraftStroke,
      inkVisible,
      pointerTool,
      laserPoint,
      laserColor,
      spotlightPoint,
      spotlightRadius,
      interactive,
      trailTick,
    ],
  );

  drawOverlayRef.current = drawOverlayAtZoom;

  useEffect(() => {
    drawOverlayAtZoom(displayZoomRef.current);
  }, [drawOverlayAtZoom]);

  // Pointer coordinate helper relative to the PDF canvas
  const getNormalizedPoint = (clientX: number, clientY: number): NormalizedPoint | null => {
    const canvas = pdfCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  };

  // Interactive Pen drag on window so dragging outside canvas clamps cleanly
  useEffect(() => {
    if (!interactive || !activeDraftStroke) return;

    const handleWindowMouseMove = (e: MouseEvent) => {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      setActiveDraftStroke((prev) => {
        if (!prev) return null;
        const updated: InkStroke = {
          ...prev,
          points: [...prev.points, pt],
        };
        onStrokeLiveUpdate?.(updated);
        return updated;
      });
    };

    const handleWindowMouseUp = () => {
      setActiveDraftStroke((prev) => {
        if (prev && prev.points.length > 0) {
          onStrokeCommit?.(prev);
        }
        return null;
      });
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [interactive, activeDraftStroke, onStrokeCommit, onStrokeLiveUpdate]);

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
    return () => {
      window.removeEventListener('mousemove', handlePanMove);
      window.removeEventListener('mouseup', handlePanEnd);
    };
  }, [interactive, isPanning, animateToTarget, emitZoomToParent, scheduleSettle]);

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || e.button !== 0) return;
    if (pointerTool === 'pen') {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      const newStroke: InkStroke = {
        id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        page: pageNumber,
        color: penColor,
        width: penWidth,
        points: [pt],
      };
      setActiveDraftStroke(newStroke);
      onStrokeLiveUpdate?.(newStroke);
    } else if (pointerTool === 'spotlight') {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      setSpotlightPinned((prev) => {
        const nextPinned = !prev;
        onSpotlightMove?.(pt);
        return nextPinned;
      });
    } else if (isZoomed(targetZoomRef.current) && onZoomChangeRef.current) {
      panDragRef.current = {
        lastX: e.clientX,
        lastY: e.clientY,
        zoom: targetZoomRef.current,
      };
      setIsPanning(true);
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    onHoverPointChange?.(pt);
    if (pointerTool === 'laser') {
      if (pt) onLaserMove?.(pt);
    } else if (pointerTool === 'spotlight' && !spotlightPinned) {
      if (pt) onSpotlightMove?.(pt);
    }
  };

  const handleStageMouseLeave = () => {
    if (!interactive) return;
    onHoverPointChange?.(null);
    if (pointerTool === 'laser') {
      onLaserMove?.(null);
    }
  };

  // Touch swipe handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pointerTool === 'pen') return;
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = {
      startX: t.clientX,
      lastX: t.clientX,
      startY: t.clientY,
      lastY: t.clientY,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || !touchStartRef.current) return;
    touchStartRef.current.lastX = t.clientX;
    touchStartRef.current.lastY = t.clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const gesture = touchStartRef.current;
    touchStartRef.current = null;
    if (!gesture) return;
    const changed = e.changedTouches?.[0];
    const endX = changed ? changed.clientX : gesture.lastX;
    const endY = changed ? changed.clientY : gesture.lastY;
    const dx = endX - gesture.startX;
    const dy = endY - gesture.startY;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        onSwipeNext?.();
      } else {
        onSwipePrev?.();
      }
    }
  };

  const zoomed = isZoomed(zoomState);

  return (
    <div
      ref={containerRef}
      data-testid={stageTestId}
      onMouseDown={handleStageMouseDown}
      onMouseMove={handleStageMouseMove}
      onMouseLeave={handleStageMouseLeave}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden select-none ${
        interactive && pointerTool === 'laser'
          ? 'cursor-none'
          : interactive && pointerTool === 'pen'
            ? 'cursor-crosshair'
            : interactive && isPanning
              ? 'cursor-grabbing'
              : interactive && zoomed
                ? 'cursor-grab'
                : interactive && zoomMode
                  ? 'cursor-zoom-in'
                  : ''
      }`}
    >
      <div
        ref={stageFrameRef}
        className="relative flex items-center justify-center overflow-hidden"
        style={{
          width: `${renderedSize.width}px`,
          height: `${renderedSize.height}px`,
        }}
      >
        <div
          ref={zoomLayerRef}
          data-testid="slide-zoom-layer"
          style={{
            width: '100%',
            height: '100%',
            transformOrigin: '50% 50%',
          }}
          className="relative flex items-center justify-center"
        >
          <canvas
            ref={pdfCanvasRef}
            data-testid={canvasTestId}
            className="block shadow-lg"
          />
        </div>

        <canvas
          ref={zoomDetailCanvasRef}
          data-testid="slide-zoom-detail-canvas"
          style={{
            width: `${renderedSize.width}px`,
            height: `${renderedSize.height}px`,
            transformOrigin: '50% 50%',
            opacity: 0,
          }}
          className="pointer-events-none absolute inset-0 block transition-opacity duration-150 motion-reduce:transition-none"
        />

        <canvas
          ref={overlayCanvasRef}
          data-testid="slide-overlay-canvas"
          data-laser-color={laserColor}
          aria-label="Slide annotation overlay"
          style={{
            width: `${renderedSize.width}px`,
            height: `${renderedSize.height}px`,
          }}
          className={`pointer-events-none absolute inset-0 ${
            pointerTool === 'pen' ? 'cursor-crosshair' : ''
          }`}
        />

        {showLinks && links.length > 0 && (
          <div
            ref={pdfLinkLayerRef}
            data-testid="pdf-link-layer"
            style={{
              transformOrigin: '50% 50%',
            }}
            className="pointer-events-none absolute inset-0"
          >
            {links.map((link, idx) => {
              const [x1, y1, x2, y2] = link.rect;
              const style: React.CSSProperties = {
                left: `${x1 * 100}%`,
                top: `${y1 * 100}%`,
                width: `${Math.max(1, (x2 - x1) * 100)}%`,
                height: `${Math.max(1, (y2 - y1) * 100)}%`,
              };
              const linkPointerClass =
                pointerTool === 'none' ? 'pointer-events-auto' : 'pointer-events-none';

              if (link.url) {
                return (
                  <a
                    key={`ext-${idx}-${link.url}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={link.url}
                    aria-label={link.url}
                    style={style}
                    className={`absolute block cursor-pointer rounded transition-colors hover:bg-emerald-500/20 focus:outline-none focus:ring-2 focus:ring-emerald-400 ${linkPointerClass}`}
                  >
                    <span className="sr-only">{link.url}</span>
                  </a>
                );
              }

              if (link.destPage !== undefined) {
                const targetPage = link.destPage;
                return (
                  <button
                    key={`int-${idx}-${targetPage}`}
                    type="button"
                    role="link"
                    data-dest-page={targetPage}
                    data-link-dest={targetPage}
                    title={`Jump to Slide ${targetPage}`}
                    aria-label={`Jump to Slide ${targetPage}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onNavigatePage?.(targetPage);
                    }}
                    style={style}
                    className={`absolute block cursor-pointer rounded transition-colors hover:bg-blue-500/20 focus:outline-none focus:ring-2 focus:ring-blue-400 ${linkPointerClass}`}
                  >
                    <span className="sr-only">
                      Jump to Slide {targetPage} Back to Slide {targetPage}
                    </span>
                  </button>
                );
              }

              return null;
            })}
          </div>
        )}

        {/* Presenter stage curtain indicator */}
        {!isAudience && curtainMode !== 'none' && (
          <div
            data-testid="presenter-curtain-overlay"
            className={`pointer-events-none absolute inset-0 flex items-center justify-center ${
              curtainMode === 'black'
                ? 'bg-black/85 text-slate-200'
                : 'bg-white/85 text-slate-900'
            }`}
          >
            <span className="rounded-md border border-current px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              {curtainMode === 'black' ? t.blackoutActive : t.whiteoutActive}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
