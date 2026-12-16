import { useCallback, useEffect, useRef, useState } from 'react';
import { sanitizeQrUrl } from '../../../core/qr/qrUrl.ts';
import { DEFAULT_PREFS, storageService } from '../../../core/storage/StorageService.ts';
import type { PresenterPrefs } from '../../../core/storage/types.ts';
import type {
  CurtainMode,
  InkStroke,
  NormalizedPoint,
  PointerTool,
  QrOverlayState,
  SyncMessage,
  ZoomState,
} from '../../../core/sync/types.ts';
import { DEFAULT_ZOOM_STATE, isZoomed } from '../../../core/zoom/zoomMath.ts';

export const POINTER_SYNC_THROTTLE_MS = 24;
export const STROKE_LIVE_SYNC_THROTTLE_MS = 40;

function clampPenWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_PREFS.penWidth;
  return Math.max(0.003, Math.min(0.032, Number(width.toFixed(4))));
}

function clampSpotlightRadius(radius: number): number {
  if (!Number.isFinite(radius)) return DEFAULT_PREFS.spotlightRadius;
  return Math.max(0.05, Math.min(0.45, Number(radius.toFixed(4))));
}

export interface UseStageAnnotationsOptions {
  currentPage: number;
  hasMeta: boolean;
  postSync: (msg: SyncMessage) => void;
  onCloseLaserMenu: () => void;
}

export function useStageAnnotations({
  currentPage,
  hasMeta,
  postSync,
  onCloseLaserMenu,
}: UseStageAnnotationsOptions) {
  const lastStageHoverRef = useRef<NormalizedPoint | null>(null);
  const postSyncRef = useRef(postSync);
  postSyncRef.current = postSync;

  const [curtainMode, setCurtainMode] = useState<CurtainMode>('none');
  const [frozen, setFrozen] = useState<boolean>(false);
  const [pointerTool, setPointerTool] = useState<PointerTool>('none');
  const [laserColor, setLaserColor] = useState<string>(DEFAULT_PREFS.laserColor);
  const [penColor, setPenColor] = useState<string>(DEFAULT_PREFS.penColor);
  const [penWidth, setPenWidth] = useState<number>(DEFAULT_PREFS.penWidth);
  const [spotlightRadius, setSpotlightRadius] = useState<number>(DEFAULT_PREFS.spotlightRadius);
  const [strokesByPage, setStrokesByPage] = useState<Record<number, InkStroke[]>>({});
  const [inkVisible, setInkVisible] = useState<boolean>(true);
  const [zoomMode, setZoomMode] = useState<boolean>(false);
  const [zoomState, setZoomState] = useState<ZoomState>(DEFAULT_ZOOM_STATE);
  const [qrOverlay, setQrOverlay] = useState<QrOverlayState>({
    visible: false,
    url: '',
    label: '',
  });
  const [audienceProgressBar, setAudienceProgressBar] = useState<boolean>(false);

  const curtainModeRef = useRef(curtainMode);
  curtainModeRef.current = curtainMode;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const pointerToolRef = useRef(pointerTool);
  pointerToolRef.current = pointerTool;
  const laserColorRef = useRef(laserColor);
  laserColorRef.current = laserColor;
  const penWidthRef = useRef(penWidth);
  penWidthRef.current = penWidth;
  const inkVisibleRef = useRef(inkVisible);
  inkVisibleRef.current = inkVisible;
  const zoomModeRef = useRef(zoomMode);
  zoomModeRef.current = zoomMode;
  const qrOverlayRef = useRef(qrOverlay);
  qrOverlayRef.current = qrOverlay;
  const audienceProgressBarRef = useRef(audienceProgressBar);
  audienceProgressBarRef.current = audienceProgressBar;
  // Kept in Refs (not React state) so high-frequency pointer moves never re-render PresenterConsole
  const laserPointRef = useRef<NormalizedPoint | null>(null);
  const spotlightPointRef = useRef<NormalizedPoint | null>(null);
  const spotlightRadiusRef = useRef(spotlightRadius);
  spotlightRadiusRef.current = spotlightRadius;
  const zoomStateRef = useRef(zoomState);
  zoomStateRef.current = zoomState;
  const strokesByPageRef = useRef(strokesByPage);
  strokesByPageRef.current = strokesByPage;

  // Trailing-edge throttle timers & pending payloads for high-frequency sync messages
  const laserSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLaserSyncTsRef = useRef<number>(-Infinity);
  const pendingLaserPointRef = useRef<NormalizedPoint | null | undefined>(undefined);

  const spotlightSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpotlightSyncTsRef = useRef<number>(-Infinity);
  const pendingSpotlightPointRef = useRef<NormalizedPoint | null | undefined>(undefined);

  const strokeLiveSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStrokeLiveSyncTsRef = useRef<number>(-Infinity);
  const pendingStrokeLiveRef = useRef<InkStroke | null>(null);

  const cancelLaserSyncTimer = useCallback(() => {
    if (laserSyncTimerRef.current !== null) {
      clearTimeout(laserSyncTimerRef.current);
      laserSyncTimerRef.current = null;
    }
    pendingLaserPointRef.current = undefined;
  }, []);

  const cancelSpotlightSyncTimer = useCallback(() => {
    if (spotlightSyncTimerRef.current !== null) {
      clearTimeout(spotlightSyncTimerRef.current);
      spotlightSyncTimerRef.current = null;
    }
    pendingSpotlightPointRef.current = undefined;
  }, []);

  const cancelStrokeLiveSyncTimer = useCallback(() => {
    if (strokeLiveSyncTimerRef.current !== null) {
      clearTimeout(strokeLiveSyncTimerRef.current);
      strokeLiveSyncTimerRef.current = null;
    }
    pendingStrokeLiveRef.current = null;
  }, []);

  const emitLaserSync = useCallback(
    (pt: NormalizedPoint | null, immediate = false) => {
      laserPointRef.current = pt;
      if (pt === null || immediate) {
        cancelLaserSyncTimer();
        lastLaserSyncTsRef.current = Date.now();
        postSyncRef.current({
          type: 'LASER_MOVE',
          active: pt !== null,
          point: pt,
          color: laserColorRef.current,
        });
        return;
      }

      const now = Date.now();
      const elapsed = now - lastLaserSyncTsRef.current;
      if (elapsed >= POINTER_SYNC_THROTTLE_MS && laserSyncTimerRef.current === null) {
        lastLaserSyncTsRef.current = now;
        postSyncRef.current({
          type: 'LASER_MOVE',
          active: true,
          point: pt,
          color: laserColorRef.current,
        });
        return;
      }

      pendingLaserPointRef.current = pt;
      if (laserSyncTimerRef.current === null) {
        const delay = Math.max(1, POINTER_SYNC_THROTTLE_MS - Math.max(0, elapsed));
        laserSyncTimerRef.current = setTimeout(() => {
          laserSyncTimerRef.current = null;
          const pending = pendingLaserPointRef.current;
          pendingLaserPointRef.current = undefined;
          if (pending !== undefined && pending !== null) {
            lastLaserSyncTsRef.current = Date.now();
            postSyncRef.current({
              type: 'LASER_MOVE',
              active: true,
              point: pending,
              color: laserColorRef.current,
            });
          }
        }, delay);
      }
    },
    [cancelLaserSyncTimer],
  );

  const emitSpotlightSync = useCallback(
    (pt: NormalizedPoint | null, immediate = false) => {
      spotlightPointRef.current = pt;
      if (pt === null || immediate) {
        cancelSpotlightSyncTimer();
        lastSpotlightSyncTsRef.current = Date.now();
        postSyncRef.current({
          type: 'SPOTLIGHT_MOVE',
          active: pt !== null,
          point: pt,
          radius: spotlightRadiusRef.current,
        });
        return;
      }

      const now = Date.now();
      const elapsed = now - lastSpotlightSyncTsRef.current;
      if (elapsed >= POINTER_SYNC_THROTTLE_MS && spotlightSyncTimerRef.current === null) {
        lastSpotlightSyncTsRef.current = now;
        postSyncRef.current({
          type: 'SPOTLIGHT_MOVE',
          active: true,
          point: pt,
          radius: spotlightRadiusRef.current,
        });
        return;
      }

      pendingSpotlightPointRef.current = pt;
      if (spotlightSyncTimerRef.current === null) {
        const delay = Math.max(1, POINTER_SYNC_THROTTLE_MS - Math.max(0, elapsed));
        spotlightSyncTimerRef.current = setTimeout(() => {
          spotlightSyncTimerRef.current = null;
          const pending = pendingSpotlightPointRef.current;
          pendingSpotlightPointRef.current = undefined;
          if (pending !== undefined && pending !== null) {
            lastSpotlightSyncTsRef.current = Date.now();
            postSyncRef.current({
              type: 'SPOTLIGHT_MOVE',
              active: true,
              point: pending,
              radius: spotlightRadiusRef.current,
            });
          }
        }, delay);
      }
    },
    [cancelSpotlightSyncTimer],
  );

  // Cancel any pending throttled STROKE_UPDATE when switching pages so stale page strokes never leak
  useEffect(() => {
    cancelStrokeLiveSyncTimer();
  }, [currentPage, cancelStrokeLiveSyncTimer]);

  // Cancel any pending throttled sync timers and deactivate live pointers on unmount
  useEffect(() => {
    return () => {
      cancelLaserSyncTimer();
      cancelSpotlightSyncTimer();
      cancelStrokeLiveSyncTimer();
      if (pointerToolRef.current === 'laser' && laserPointRef.current !== null) {
        laserPointRef.current = null;
        postSyncRef.current({
          type: 'LASER_MOVE',
          active: false,
          point: null,
          color: laserColorRef.current,
        });
      }
      if (pointerToolRef.current === 'spotlight' && spotlightPointRef.current !== null) {
        spotlightPointRef.current = null;
        postSyncRef.current({
          type: 'SPOTLIGHT_MOVE',
          active: false,
          point: null,
          radius: spotlightRadiusRef.current,
        });
      }
    };
  }, [cancelLaserSyncTimer, cancelSpotlightSyncTimer, cancelStrokeLiveSyncTimer]);

  const restoreAnnotationPrefs = useCallback((prefs: PresenterPrefs) => {
    const nextLaser = prefs.laserColor || DEFAULT_PREFS.laserColor;
    const nextPenWidth = clampPenWidth(prefs.penWidth);
    const nextSpotRadius = clampSpotlightRadius(prefs.spotlightRadius);
    const nextProgress = Boolean(prefs.audienceProgressBar);
    laserColorRef.current = nextLaser;
    penWidthRef.current = nextPenWidth;
    spotlightRadiusRef.current = nextSpotRadius;
    audienceProgressBarRef.current = nextProgress;
    setLaserColor(nextLaser);
    setPenColor(prefs.penColor || DEFAULT_PREFS.penColor);
    setPenWidth(nextPenWidth);
    setSpotlightRadius(nextSpotRadius);
    setAudienceProgressBar(nextProgress);
  }, []);

  const resetZoomLocal = useCallback(() => {
    zoomModeRef.current = false;
    zoomStateRef.current = DEFAULT_ZOOM_STATE;
    setZoomMode(false);
    setZoomState(DEFAULT_ZOOM_STATE);
  }, []);

  const handleResetZoom = useCallback(() => {
    const wasZoomed = isZoomed(zoomStateRef.current);
    zoomModeRef.current = false;
    zoomStateRef.current = DEFAULT_ZOOM_STATE;
    setZoomMode(false);
    setZoomState(DEFAULT_ZOOM_STATE);
    if (wasZoomed) {
      postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
    }
  }, [postSync]);

  const handleToggleCurtain = useCallback(
    (target: 'black' | 'white') => {
      const next: CurtainMode = curtainModeRef.current === target ? 'none' : target;
      curtainModeRef.current = next;
      setCurtainMode(next);
      postSync({ type: 'CURTAIN', mode: next });
    },
    [postSync],
  );

  const handleToggleFreeze = useCallback(() => {
    const next = !frozenRef.current;
    frozenRef.current = next;
    setFrozen(next);
    postSync({ type: 'FREEZE', frozen: next });
    if (!next && hasMeta) {
      postSync({
        type: 'NAVIGATE',
        page: currentPage,
        strokesForPage: strokesByPageRef.current[currentPage] ?? [],
      });
    }
  }, [hasMeta, currentPage, postSync]);

  const handleToggleTool = useCallback(
    (tool: PointerTool) => {
      const prev = pointerToolRef.current;
      const next: PointerTool = prev === tool ? 'none' : tool;
      pointerToolRef.current = next;
      setPointerTool(next);

      if (prev === 'laser' && next !== 'laser') {
        emitLaserSync(null, true);
      }
      if (prev === 'spotlight' && next !== 'spotlight') {
        emitSpotlightSync(null, true);
      }

      if (next === 'laser') {
        const initialPt = lastStageHoverRef.current;
        emitLaserSync(initialPt, true);
      } else if (next === 'spotlight') {
        const initialSpot =
          lastStageHoverRef.current ?? spotlightPointRef.current ?? { x: 0.5, y: 0.5 };
        emitSpotlightSync(initialSpot, true);
      }
    },
    [emitLaserSync, emitSpotlightSync],
  );

  const handleSelectLaserColor = useCallback(
    (color: string) => {
      laserColorRef.current = color;
      setLaserColor(color);
      onCloseLaserMenu();
      void storageService.savePrefs({ laserColor: color });
      const activeTool = pointerToolRef.current;
      const pt = activeTool === 'laser' ? laserPointRef.current : null;
      emitLaserSync(pt, true);
    },
    [onCloseLaserMenu, emitLaserSync],
  );

  const handleLaserMove = useCallback(
    (pt: NormalizedPoint | null) => {
      emitLaserSync(pt, pt === null);
    },
    [emitLaserSync],
  );

  const handleSpotlightMove = useCallback(
    (pt: NormalizedPoint | null) => {
      emitSpotlightSync(pt, pt === null);
    },
    [emitSpotlightSync],
  );

  const handleHoverPointChange = useCallback((pt: NormalizedPoint | null) => {
    lastStageHoverRef.current = pt;
  }, []);

  const handleZoomChange = useCallback(
    (nextZoom: ZoomState) => {
      zoomStateRef.current = nextZoom;
      setZoomState(nextZoom);
      postSync({ type: 'ZOOM_STATE', zoom: nextZoom });
    },
    [postSync],
  );

  const handleToggleZoomMode = useCallback(() => {
    const next = !zoomModeRef.current;
    zoomModeRef.current = next;
    setZoomMode(next);
    if (!next && isZoomed(zoomStateRef.current)) {
      zoomStateRef.current = DEFAULT_ZOOM_STATE;
      setZoomState(DEFAULT_ZOOM_STATE);
      postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
    }
  }, [postSync]);

  const handleToggleAudienceProgressBar = useCallback(() => {
    const next = !audienceProgressBarRef.current;
    audienceProgressBarRef.current = next;
    setAudienceProgressBar(next);
    void storageService.savePrefs({ audienceProgressBar: next });
    postSync({ type: 'PROGRESS_BAR', visible: next });
  }, [postSync]);

  const handleToggleQrOnAudience = useCallback(() => {
    const prev = qrOverlayRef.current;
    const nextVisible = !prev.visible;
    if (nextVisible && !sanitizeQrUrl(prev.url)) {
      return;
    }
    const next: QrOverlayState = {
      ...prev,
      visible: nextVisible,
    };
    qrOverlayRef.current = next;
    setQrOverlay(next);
    postSync({ type: 'QR_OVERLAY', overlay: next });
  }, [postSync]);

  const handleChangeQrUrl = useCallback(
    (nextUrl: string) => {
      const next: QrOverlayState = { ...qrOverlayRef.current, url: nextUrl };
      qrOverlayRef.current = next;
      setQrOverlay(next);
      if (next.visible) {
        postSync({ type: 'QR_OVERLAY', overlay: next });
      }
    },
    [postSync],
  );

  const handleChangeQrLabel = useCallback(
    (nextLabel: string) => {
      const next: QrOverlayState = { ...qrOverlayRef.current, label: nextLabel };
      qrOverlayRef.current = next;
      setQrOverlay(next);
      if (next.visible) {
        postSync({ type: 'QR_OVERLAY', overlay: next });
      }
    },
    [postSync],
  );

  const handleAdjustPenSize = useCallback((delta: number) => {
    const next = clampPenWidth(penWidthRef.current + delta);
    penWidthRef.current = next;
    setPenWidth(next);
    void storageService.savePrefs({ penWidth: next });
  }, []);

  const handleSelectPenColor = useCallback((color: string) => {
    setPenColor(color);
    void storageService.savePrefs({ penColor: color });
  }, []);

  const handleToggleInkVisibility = useCallback(() => {
    const next = !inkVisibleRef.current;
    inkVisibleRef.current = next;
    setInkVisible(next);
    postSync({ type: 'INK_VISIBILITY', visible: next });
  }, [postSync]);

  const handleAdjustSpotlightRadius = useCallback(
    (delta: number) => {
      const next = clampSpotlightRadius(spotlightRadiusRef.current + delta);
      spotlightRadiusRef.current = next;
      setSpotlightRadius(next);
      void storageService.savePrefs({ spotlightRadius: next });
      if (pointerToolRef.current === 'spotlight') {
        const pt = spotlightPointRef.current ?? { x: 0.5, y: 0.5 };
        emitSpotlightSync(pt, true);
      }
    },
    [emitSpotlightSync],
  );

  const handleStrokeLiveUpdate = useCallback((stroke: InkStroke) => {
    const now = Date.now();
    const elapsed = now - lastStrokeLiveSyncTsRef.current;
    if (elapsed >= STROKE_LIVE_SYNC_THROTTLE_MS && strokeLiveSyncTimerRef.current === null) {
      lastStrokeLiveSyncTsRef.current = now;
      postSyncRef.current({ type: 'STROKE_UPDATE', stroke });
      return;
    }

    pendingStrokeLiveRef.current = stroke;
    if (strokeLiveSyncTimerRef.current === null) {
      const delay = Math.max(1, STROKE_LIVE_SYNC_THROTTLE_MS - Math.max(0, elapsed));
      strokeLiveSyncTimerRef.current = setTimeout(() => {
        strokeLiveSyncTimerRef.current = null;
        const pending = pendingStrokeLiveRef.current;
        pendingStrokeLiveRef.current = null;
        if (pending) {
          lastStrokeLiveSyncTsRef.current = Date.now();
          postSyncRef.current({ type: 'STROKE_UPDATE', stroke: pending });
        }
      }, delay);
    }
  }, []);

  const handleStrokeCommit = useCallback(
    (stroke: InkStroke) => {
      cancelStrokeLiveSyncTimer();
      setStrokesByPage((prev) => {
        const existing = prev[stroke.page] ?? [];
        const next = [...existing, stroke];
        return { ...prev, [stroke.page]: next };
      });
      postSyncRef.current({ type: 'STROKE_ADD', stroke });
    },
    [cancelStrokeLiveSyncTimer],
  );

  const handleUndoStroke = useCallback(() => {
    cancelStrokeLiveSyncTimer();
    setStrokesByPage((prev) => {
      const existing = prev[currentPage] ?? [];
      if (existing.length === 0) return prev;
      return { ...prev, [currentPage]: existing.slice(0, -1) };
    });
    postSync({ type: 'STROKE_UNDO', page: currentPage });
  }, [currentPage, postSync, cancelStrokeLiveSyncTimer]);

  const handleClearInk = useCallback(() => {
    cancelStrokeLiveSyncTimer();
    setStrokesByPage((prev) => {
      if (!prev[currentPage] || prev[currentPage]!.length === 0) return prev;
      return { ...prev, [currentPage]: [] };
    });
    postSync({ type: 'STROKE_CLEAR', page: currentPage });
  }, [currentPage, postSync, cancelStrokeLiveSyncTimer]);

  const handleClearStageOverlay = useCallback(() => {
    cancelStrokeLiveSyncTimer();
    if (curtainMode !== 'none') {
      setCurtainMode('none');
      postSync({ type: 'CURTAIN', mode: 'none' });
    }
    const activeTool = pointerToolRef.current;
    if (activeTool !== 'none') {
      if (activeTool === 'laser') {
        emitLaserSync(null, true);
      } else if (activeTool === 'spotlight') {
        emitSpotlightSync(null, true);
      }
      pointerToolRef.current = 'none';
      setPointerTool('none');
    }
    if (zoomMode || isZoomed(zoomState)) {
      setZoomMode(false);
      setZoomState(DEFAULT_ZOOM_STATE);
      postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
    }
  }, [curtainMode, zoomMode, zoomState, postSync, emitLaserSync, emitSpotlightSync, cancelStrokeLiveSyncTimer]);

  return {
    curtainMode,
    frozen,
    pointerTool,
    laserColor,
    penColor,
    penWidth,
    laserPointRef,
    spotlightPointRef,
    spotlightRadius,
    strokesByPage,
    setStrokesByPage,
    inkVisible,
    zoomMode,
    zoomState,
    qrOverlay,
    setQrOverlay,
    audienceProgressBar,
    restoreAnnotationPrefs,
    resetZoomLocal,
    handleResetZoom,
    handleToggleCurtain,
    handleToggleFreeze,
    handleToggleTool,
    handleSelectLaserColor,
    handleLaserMove,
    handleSpotlightMove,
    handleHoverPointChange,
    handleZoomChange,
    handleToggleZoomMode,
    handleToggleAudienceProgressBar,
    handleToggleQrOnAudience,
    handleChangeQrUrl,
    handleChangeQrLabel,
    handleAdjustPenSize,
    handleSelectPenColor,
    handleToggleInkVisibility,
    handleAdjustSpotlightRadius,
    handleStrokeLiveUpdate,
    handleStrokeCommit,
    handleUndoStroke,
    handleClearInk,
    handleClearStageOverlay,
  };
}
