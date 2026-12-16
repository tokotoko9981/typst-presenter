import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import type {
  InkStroke,
  NormalizedPoint,
  PointerTool,
  ZoomState,
} from '../../core/sync/types.ts';
import {
  LASER_TRAIL_TTL_MS,
  clamp01,
  clearCanvasBuffer,
  renderStageOverlay,
  type LaserTrailSample,
} from './overlayRenderer.ts';

const STROKE_LIVE_THROTTLE_MS = 40;

export interface StageLiveOverlayControl {
  setLaser: (active: boolean, point: NormalizedPoint | null, color?: string) => void;
  setSpotlight: (active: boolean, point: NormalizedPoint | null, radius: number) => void;
  setLiveStroke: (stroke: InkStroke | null) => void;
}

export interface UseStageAnnotationsInputParams {
  deckId: string | null;
  pageNumber: number;
  interactive: boolean;
  pointerTool: PointerTool;
  penColor: string;
  penWidth: number;
  laserColor: string;
  laserPoint: NormalizedPoint | null;
  spotlightPoint: NormalizedPoint | null;
  spotlightRadius: number;
  strokes: InkStroke[];
  inkVisible: boolean;
  renderedSize: { width: number; height: number };
  pdfCanvasRef: RefObject<HTMLCanvasElement | null>;
  overlayCanvasRef: RefObject<HTMLCanvasElement | null>;
  displayZoomRef: MutableRefObject<ZoomState>;
  drawOverlayRef: MutableRefObject<(z: ZoomState) => void>;
  startPanDragRef: MutableRefObject<(clientX: number, clientY: number) => boolean>;
  liveOverlayControlRef?: MutableRefObject<StageLiveOverlayControl | null>;
  onSwipeNext?: () => void;
  onSwipePrev?: () => void;
  onLaserMove?: (point: NormalizedPoint | null) => void;
  onSpotlightMove?: (point: NormalizedPoint | null) => void;
  onHoverPointChange?: (point: NormalizedPoint | null) => void;
  onStrokeCommit?: (stroke: InkStroke) => void;
  onStrokeLiveUpdate?: (stroke: InkStroke) => void;
}

export function useStageAnnotationsInput({
  deckId,
  pageNumber,
  interactive,
  pointerTool,
  penColor,
  penWidth,
  laserColor,
  laserPoint,
  spotlightPoint,
  spotlightRadius,
  strokes,
  inkVisible,
  renderedSize,
  pdfCanvasRef,
  overlayCanvasRef,
  displayZoomRef,
  drawOverlayRef,
  startPanDragRef,
  liveOverlayControlRef,
  onSwipeNext,
  onSwipePrev,
  onLaserMove,
  onSpotlightMove,
  onHoverPointChange,
  onStrokeCommit,
  onStrokeLiveUpdate,
}: UseStageAnnotationsInputParams) {
  const laserTrailRef = useRef<LaserTrailSample[]>([]);
  const laserTrailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localLaserPointRef = useRef<NormalizedPoint | null>(laserPoint);
  const localSpotlightPointRef = useRef<NormalizedPoint | null>(spotlightPoint);
  const lastHoverPointRef = useRef<NormalizedPoint | null>(null);
  const overlayRafIdRef = useRef<number | null>(null);
  const overlayDirtyRef = useRef<boolean>(false);

  const [spotlightPinned, setSpotlightPinned] = useState<boolean>(false);
  const [isDrawingStroke, setIsDrawingStroke] = useState<boolean>(false);
  const activeDraftStrokeRef = useRef<InkStroke | null>(null);
  const strokeLiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStrokeLiveTsRef = useRef<number>(-Infinity);
  const pendingStrokeLiveRef = useRef<boolean>(false);

  const touchStartRef = useRef<{
    startX: number;
    lastX: number;
    startY: number;
    lastY: number;
  } | null>(null);

  const pointerToolRef = useRef(pointerTool);
  pointerToolRef.current = pointerTool;
  const liveLaserColorRef = useRef(laserColor);
  liveLaserColorRef.current = laserColor;
  const liveSpotlightRadiusRef = useRef(spotlightRadius);
  liveSpotlightRadiusRef.current = spotlightRadius;
  const onStrokeLiveUpdateRef = useRef(onStrokeLiveUpdate);
  onStrokeLiveUpdateRef.current = onStrokeLiveUpdate;
  const onStrokeCommitRef = useRef(onStrokeCommit);
  onStrokeCommitRef.current = onStrokeCommit;
  const propLaserPointRef = useRef(laserPoint);
  propLaserPointRef.current = laserPoint;

  // Draw annotations (Spotlight, Pen Strokes, Laser Pointer) onto HiDPI overlay canvas at any live zoom
  const drawOverlayAtZoom = useCallback(
    (z: ZoomState) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay) return;
      overlayDirtyRef.current = renderStageOverlay({
        overlay,
        renderedWidth: renderedSize.width,
        renderedHeight: renderedSize.height,
        zoom: z,
        pointerTool: pointerToolRef.current,
        laserColor: liveLaserColorRef.current,
        spotlightRadius: liveSpotlightRadiusRef.current,
        interactive,
        inkVisible,
        strokes,
        draftStroke: activeDraftStrokeRef.current,
        liveSpotlightPoint: localSpotlightPointRef.current,
        liveLaserPoint: localLaserPointRef.current,
        laserTrail: laserTrailRef.current,
        overlayDirty: overlayDirtyRef.current,
      });
    },
    [
      overlayCanvasRef,
      renderedSize.width,
      renderedSize.height,
      strokes,
      inkVisible,
      pointerTool,
      laserColor,
      spotlightRadius,
      interactive,
    ],
  );

  useLayoutEffect(() => {
    drawOverlayRef.current = drawOverlayAtZoom;
  }, [drawOverlayRef, drawOverlayAtZoom]);

  useEffect(() => {
    drawOverlayAtZoom(displayZoomRef.current);
  }, [drawOverlayAtZoom, displayZoomRef]);

  const scheduleOverlayDraw = useCallback(() => {
    if (overlayRafIdRef.current !== null) {
      return;
    }
    overlayRafIdRef.current = requestAnimationFrame(() => {
      overlayRafIdRef.current = null;
      drawOverlayRef.current(displayZoomRef.current);
    });
  }, [drawOverlayRef, displayZoomRef]);

  const cancelPendingStrokeLiveUpdate = useCallback(() => {
    if (strokeLiveTimerRef.current !== null) {
      clearTimeout(strokeLiveTimerRef.current);
      strokeLiveTimerRef.current = null;
    }
    pendingStrokeLiveRef.current = false;
  }, []);

  const emitThrottledStrokeLiveUpdate = useCallback(
    (immediate = false) => {
      const sendSnapshot = () => {
        const draft = activeDraftStrokeRef.current;
        const cb = onStrokeLiveUpdateRef.current;
        if (!draft || !cb) return;
        lastStrokeLiveTsRef.current = Date.now();
        cb({ ...draft, points: [...draft.points] });
      };

      if (immediate) {
        cancelPendingStrokeLiveUpdate();
        sendSnapshot();
        return;
      }

      const now = Date.now();
      const elapsed = now - lastStrokeLiveTsRef.current;
      if (elapsed >= STROKE_LIVE_THROTTLE_MS && strokeLiveTimerRef.current === null) {
        sendSnapshot();
        return;
      }

      pendingStrokeLiveRef.current = true;
      if (strokeLiveTimerRef.current === null) {
        const delay = Math.max(1, STROKE_LIVE_THROTTLE_MS - Math.max(0, elapsed));
        strokeLiveTimerRef.current = setTimeout(() => {
          strokeLiveTimerRef.current = null;
          if (pendingStrokeLiveRef.current) {
            pendingStrokeLiveRef.current = false;
            sendSnapshot();
          }
        }, delay);
      }
    },
    [cancelPendingStrokeLiveUpdate],
  );

  const finalizeActiveDraftStroke = useCallback(
    (commit = true) => {
      cancelPendingStrokeLiveUpdate();
      const draft = activeDraftStrokeRef.current;
      if (!draft) {
        return;
      }
      activeDraftStrokeRef.current = null;
      setIsDrawingStroke(false);
      if (commit && draft.points.length > 0) {
        onStrokeCommitRef.current?.({ ...draft, points: [...draft.points] });
      }
      scheduleOverlayDraw();
    },
    [cancelPendingStrokeLiveUpdate, scheduleOverlayDraw],
  );

  const clearLaserTrailTimer = useCallback(() => {
    if (laserTrailTimerRef.current !== null) {
      clearTimeout(laserTrailTimerRef.current);
      laserTrailTimerRef.current = null;
    }
  }, []);

  const scheduleLaserTrailDecay = useCallback(() => {
    clearLaserTrailTimer();
    if (laserTrailRef.current.length <= 1) {
      return;
    }
    laserTrailTimerRef.current = setTimeout(() => {
      laserTrailTimerRef.current = null;
      const tNow = performance.now();
      laserTrailRef.current = laserTrailRef.current.filter(
        (item) => tNow - item.ts <= LASER_TRAIL_TTL_MS,
      );
      scheduleOverlayDraw();
      if (laserTrailRef.current.length > 1) {
        scheduleLaserTrailDecay();
      }
    }, 32);
  }, [clearLaserTrailTimer, scheduleOverlayDraw]);

  const recordLaserTrailPoint = useCallback(
    (point: NormalizedPoint | null) => {
      if (!point) {
        laserTrailRef.current = [];
        clearLaserTrailTimer();
        return;
      }

      const now = performance.now();
      const pt = {
        x: clamp01(point.x),
        y: clamp01(point.y),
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
        scheduleLaserTrailDecay();
      } else {
        clearLaserTrailTimer();
      }
    },
    [clearLaserTrailTimer, scheduleLaserTrailDecay],
  );

  // Expose imperative rAF overlay control for high-frequency Audience updates (zero React re-renders)
  useLayoutEffect(() => {
    if (!liveOverlayControlRef) return;
    liveOverlayControlRef.current = {
      setLaser: (active, point, color) => {
        pointerToolRef.current = active ? 'laser' : 'none';
        if (color) {
          liveLaserColorRef.current = color;
          overlayCanvasRef.current?.setAttribute('data-laser-color', color);
        }
        const nextPt = active ? point : null;
        localLaserPointRef.current = nextPt;
        recordLaserTrailPoint(nextPt);
        scheduleOverlayDraw();
      },
      setSpotlight: (active, point, radius) => {
        pointerToolRef.current = active ? 'spotlight' : 'none';
        localSpotlightPointRef.current = active ? point : null;
        liveSpotlightRadiusRef.current = radius;
        scheduleOverlayDraw();
      },
      setLiveStroke: (stroke) => {
        activeDraftStrokeRef.current = stroke;
        scheduleOverlayDraw();
      },
    };
    return () => {
      if (liveOverlayControlRef) {
        liveOverlayControlRef.current = null;
      }
    };
  }, [liveOverlayControlRef, overlayCanvasRef, recordLaserTrailPoint, scheduleOverlayDraw]);

  // Cleanup overlay timers, rAF, and buffer on unmount (StrictMode safe)
  useEffect(() => {
    const overlayCanvas = overlayCanvasRef.current;
    return () => {
      if (overlayRafIdRef.current !== null) {
        cancelAnimationFrame(overlayRafIdRef.current);
        overlayRafIdRef.current = null;
      }
      if (laserTrailTimerRef.current !== null) {
        clearTimeout(laserTrailTimerRef.current);
        laserTrailTimerRef.current = null;
      }
      if (strokeLiveTimerRef.current !== null) {
        clearTimeout(strokeLiveTimerRef.current);
        strokeLiveTimerRef.current = null;
      }
      pendingStrokeLiveRef.current = false;
      activeDraftStrokeRef.current = null;
      clearCanvasBuffer(overlayCanvas);
    };
  }, [overlayCanvasRef]);

  // Clear laser trail and finalize any active pen draft when switching deck or slide
  useEffect(() => {
    laserTrailRef.current = [];
    clearLaserTrailTimer();
    finalizeActiveDraftStroke(true);
  }, [deckId, pageNumber, clearLaserTrailTimer, finalizeActiveDraftStroke]);

  // Keep external prop-driven laserPoint / spotlightPoint working (Audience view & tests)
  useEffect(() => {
    localLaserPointRef.current = laserPoint;
    const laserActive = Boolean(laserPoint && (pointerToolRef.current === 'laser' || !interactive));
    recordLaserTrailPoint(laserActive ? laserPoint : null);
    drawOverlayRef.current(displayZoomRef.current);
  }, [laserPoint, interactive, recordLaserTrailPoint, drawOverlayRef, displayZoomRef]);

  useEffect(() => {
    localSpotlightPointRef.current = spotlightPoint;
    drawOverlayRef.current(displayZoomRef.current);
  }, [spotlightPoint, drawOverlayRef, displayZoomRef]);

  // Synchronize local pointer Refs and finalize pen draft when switching pointer tools on interactive stage
  useEffect(() => {
    if (pointerTool !== 'pen') {
      finalizeActiveDraftStroke(true);
    }

    if (pointerTool === 'laser') {
      if (interactive) {
        localLaserPointRef.current = lastHoverPointRef.current ?? propLaserPointRef.current;
        recordLaserTrailPoint(localLaserPointRef.current);
      }
    } else {
      if (interactive) {
        localLaserPointRef.current = null;
      }
      laserTrailRef.current = [];
      clearLaserTrailTimer();
    }

    if (pointerTool === 'spotlight') {
      if (interactive) {
        localSpotlightPointRef.current =
          lastHoverPointRef.current ?? localSpotlightPointRef.current ?? { x: 0.5, y: 0.5 };
      }
    } else {
      setSpotlightPinned(false);
      if (interactive) {
        localSpotlightPointRef.current = null;
      }
    }

    drawOverlayRef.current(displayZoomRef.current);
  }, [
    pointerTool,
    interactive,
    recordLaserTrailPoint,
    clearLaserTrailTimer,
    finalizeActiveDraftStroke,
    drawOverlayRef,
    displayZoomRef,
  ]);

  // Pointer coordinate helper relative to the PDF canvas
  const getNormalizedPoint = useCallback(
    (clientX: number, clientY: number): NormalizedPoint | null => {
      const canvas = pdfCanvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: clamp01((clientX - rect.left) / rect.width),
        y: clamp01((clientY - rect.top) / rect.height),
      };
    },
    [pdfCanvasRef],
  );

  // Interactive Pen drag on window so dragging outside canvas clamps cleanly
  // Depends only on boolean isDrawingStroke so listeners never re-register per frame
  useEffect(() => {
    if (!interactive || !isDrawingStroke) return;

    const handleWindowMouseMove = (e: MouseEvent) => {
      const draft = activeDraftStrokeRef.current;
      if (!draft) return;
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      draft.points.push(pt);
      scheduleOverlayDraw();
      emitThrottledStrokeLiveUpdate(false);
    };

    const handleWindowStrokeEnd = () => {
      finalizeActiveDraftStroke(true);
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowStrokeEnd);
    window.addEventListener('pointercancel', handleWindowStrokeEnd);
    window.addEventListener('blur', handleWindowStrokeEnd);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowStrokeEnd);
      window.removeEventListener('pointercancel', handleWindowStrokeEnd);
      window.removeEventListener('blur', handleWindowStrokeEnd);
    };
  }, [
    interactive,
    isDrawingStroke,
    getNormalizedPoint,
    scheduleOverlayDraw,
    emitThrottledStrokeLiveUpdate,
    finalizeActiveDraftStroke,
  ]);

  const handleStageMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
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
      activeDraftStrokeRef.current = newStroke;
      setIsDrawingStroke(true);
      scheduleOverlayDraw();
      emitThrottledStrokeLiveUpdate(true);
    } else if (pointerTool === 'spotlight') {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      localSpotlightPointRef.current = pt;
      scheduleOverlayDraw();
      setSpotlightPinned((prev) => !prev);
      onSpotlightMove?.(pt);
    } else {
      startPanDragRef.current(e.clientX, e.clientY);
    }
  };

  const handleStageMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    lastHoverPointRef.current = pt;
    onHoverPointChange?.(pt);
    if (pointerTool === 'laser') {
      if (pt) {
        localLaserPointRef.current = pt;
        recordLaserTrailPoint(pt);
        scheduleOverlayDraw();
        onLaserMove?.(pt);
      }
    } else if (pointerTool === 'spotlight' && !spotlightPinned) {
      if (pt) {
        localSpotlightPointRef.current = pt;
        scheduleOverlayDraw();
        onSpotlightMove?.(pt);
      }
    }
  };

  const handleStageMouseLeave = () => {
    if (!interactive) return;
    lastHoverPointRef.current = null;
    onHoverPointChange?.(null);
    if (pointerTool === 'laser') {
      localLaserPointRef.current = null;
      recordLaserTrailPoint(null);
      scheduleOverlayDraw();
      onLaserMove?.(null);
    }
  };

  // Touch swipe handlers
  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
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

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || !touchStartRef.current) return;
    touchStartRef.current.lastX = t.clientX;
    touchStartRef.current.lastY = t.clientY;
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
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

  return {
    handleStageMouseDown,
    handleStageMouseMove,
    handleStageMouseLeave,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  };
}
