import { useCallback, useRef, useState } from 'react';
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

  const [curtainMode, setCurtainMode] = useState<CurtainMode>('none');
  const [frozen, setFrozen] = useState<boolean>(false);
  const [pointerTool, setPointerTool] = useState<PointerTool>('none');
  const [laserColor, setLaserColor] = useState<string>(DEFAULT_PREFS.laserColor);
  const [penColor, setPenColor] = useState<string>(DEFAULT_PREFS.penColor);
  const [penWidth, setPenWidth] = useState<number>(DEFAULT_PREFS.penWidth);
  const [laserPoint, setLaserPoint] = useState<NormalizedPoint | null>(null);
  const [spotlightPoint, setSpotlightPoint] = useState<NormalizedPoint | null>(null);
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

  const pointerToolRef = useRef(pointerTool);
  pointerToolRef.current = pointerTool;
  const laserColorRef = useRef(laserColor);
  laserColorRef.current = laserColor;
  const laserPointRef = useRef(laserPoint);
  laserPointRef.current = laserPoint;
  const spotlightPointRef = useRef(spotlightPoint);
  spotlightPointRef.current = spotlightPoint;
  const spotlightRadiusRef = useRef(spotlightRadius);
  spotlightRadiusRef.current = spotlightRadius;
  const zoomStateRef = useRef(zoomState);
  zoomStateRef.current = zoomState;
  const strokesByPageRef = useRef(strokesByPage);
  strokesByPageRef.current = strokesByPage;

  const restoreAnnotationPrefs = useCallback((prefs: PresenterPrefs) => {
    setLaserColor(prefs.laserColor || DEFAULT_PREFS.laserColor);
    setPenColor(prefs.penColor || DEFAULT_PREFS.penColor);
    setPenWidth(clampPenWidth(prefs.penWidth));
    setSpotlightRadius(clampSpotlightRadius(prefs.spotlightRadius));
    setAudienceProgressBar(Boolean(prefs.audienceProgressBar));
  }, []);

  const resetZoomLocal = useCallback(() => {
    setZoomMode(false);
    setZoomState(DEFAULT_ZOOM_STATE);
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoomMode(false);
    setZoomState(DEFAULT_ZOOM_STATE);
    postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
  }, [postSync]);

  const handleToggleCurtain = useCallback(
    (target: 'black' | 'white') => {
      setCurtainMode((prev) => {
        const next: CurtainMode = prev === target ? 'none' : target;
        postSync({ type: 'CURTAIN', mode: next });
        return next;
      });
    },
    [postSync],
  );

  const handleToggleFreeze = useCallback(() => {
    setFrozen((prev) => {
      const next = !prev;
      postSync({ type: 'FREEZE', frozen: next });
      if (!next && hasMeta) {
        postSync({
          type: 'NAVIGATE',
          page: currentPage,
          strokesForPage: strokesByPageRef.current[currentPage] ?? [],
        });
      }
      return next;
    });
  }, [hasMeta, currentPage, postSync]);

  const handleToggleTool = useCallback(
    (tool: PointerTool) => {
      setPointerTool((prev) => {
        const next: PointerTool = prev === tool ? 'none' : tool;
        if (next === 'laser') {
          const initialPt = lastStageHoverRef.current;
          setLaserPoint(initialPt);
          postSync({
            type: 'LASER_MOVE',
            active: initialPt !== null,
            point: initialPt,
            color: laserColorRef.current,
          });
        } else if (prev === 'laser') {
          setLaserPoint(null);
          postSync({
            type: 'LASER_MOVE',
            active: false,
            point: null,
            color: laserColorRef.current,
          });
        }

        if (next === 'spotlight') {
          const initialSpot =
            lastStageHoverRef.current ?? spotlightPointRef.current ?? { x: 0.5, y: 0.5 };
          setSpotlightPoint(initialSpot);
          postSync({
            type: 'SPOTLIGHT_MOVE',
            active: true,
            point: initialSpot,
            radius: spotlightRadiusRef.current,
          });
        } else if (prev === 'spotlight') {
          setSpotlightPoint(null);
          postSync({
            type: 'SPOTLIGHT_MOVE',
            active: false,
            point: null,
            radius: spotlightRadiusRef.current,
          });
        }
        return next;
      });
    },
    [postSync],
  );

  const handleSelectLaserColor = useCallback(
    (color: string) => {
      setLaserColor(color);
      onCloseLaserMenu();
      void storageService.savePrefs({ laserColor: color });
      const activeTool = pointerToolRef.current;
      const pt = laserPointRef.current;
      postSync({
        type: 'LASER_MOVE',
        active: activeTool === 'laser' && pt !== null,
        point: activeTool === 'laser' ? pt : null,
        color,
      });
    },
    [onCloseLaserMenu, postSync],
  );

  const handleLaserMove = useCallback(
    (pt: NormalizedPoint | null) => {
      setLaserPoint(pt);
      postSync({
        type: 'LASER_MOVE',
        active: pt !== null,
        point: pt,
        color: laserColorRef.current,
      });
    },
    [postSync],
  );

  const handleSpotlightMove = useCallback(
    (pt: NormalizedPoint | null) => {
      setSpotlightPoint(pt);
      postSync({
        type: 'SPOTLIGHT_MOVE',
        active: pt !== null,
        point: pt,
        radius: spotlightRadiusRef.current,
      });
    },
    [postSync],
  );

  const handleHoverPointChange = useCallback((pt: NormalizedPoint | null) => {
    lastStageHoverRef.current = pt;
  }, []);

  const handleZoomChange = useCallback(
    (nextZoom: ZoomState) => {
      setZoomState(nextZoom);
      postSync({ type: 'ZOOM_STATE', zoom: nextZoom });
    },
    [postSync],
  );

  const handleToggleZoomMode = useCallback(() => {
    setZoomMode((prev) => {
      const next = !prev;
      if (!next && isZoomed(zoomStateRef.current)) {
        setZoomState(DEFAULT_ZOOM_STATE);
        postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
      }
      return next;
    });
  }, [postSync]);

  const handleToggleAudienceProgressBar = useCallback(() => {
    setAudienceProgressBar((prev) => {
      const next = !prev;
      void storageService.savePrefs({ audienceProgressBar: next });
      postSync({ type: 'PROGRESS_BAR', visible: next });
      return next;
    });
  }, [postSync]);

  const handleToggleQrOnAudience = useCallback(() => {
    setQrOverlay((prev) => {
      const nextVisible = !prev.visible;
      if (nextVisible && !sanitizeQrUrl(prev.url)) {
        return prev;
      }
      const next: QrOverlayState = {
        ...prev,
        visible: nextVisible,
      };
      postSync({ type: 'QR_OVERLAY', overlay: next });
      return next;
    });
  }, [postSync]);

  const handleChangeQrUrl = useCallback(
    (nextUrl: string) => {
      setQrOverlay((prev) => {
        const next: QrOverlayState = { ...prev, url: nextUrl };
        if (next.visible) {
          postSync({ type: 'QR_OVERLAY', overlay: next });
        }
        return next;
      });
    },
    [postSync],
  );

  const handleChangeQrLabel = useCallback(
    (nextLabel: string) => {
      setQrOverlay((prev) => {
        const next: QrOverlayState = { ...prev, label: nextLabel };
        if (next.visible) {
          postSync({ type: 'QR_OVERLAY', overlay: next });
        }
        return next;
      });
    },
    [postSync],
  );

  const handleAdjustPenSize = useCallback((delta: number) => {
    setPenWidth((prev) => {
      const next = clampPenWidth(prev + delta);
      void storageService.savePrefs({ penWidth: next });
      return next;
    });
  }, []);

  const handleSelectPenColor = useCallback((color: string) => {
    setPenColor(color);
    void storageService.savePrefs({ penColor: color });
  }, []);

  const handleToggleInkVisibility = useCallback(() => {
    setInkVisible((prev) => {
      const next = !prev;
      postSync({ type: 'INK_VISIBILITY', visible: next });
      return next;
    });
  }, [postSync]);

  const handleAdjustSpotlightRadius = useCallback(
    (delta: number) => {
      const next = clampSpotlightRadius(spotlightRadiusRef.current + delta);
      spotlightRadiusRef.current = next;
      setSpotlightRadius(next);
      void storageService.savePrefs({ spotlightRadius: next });
      if (pointerToolRef.current === 'spotlight') {
        const pt = spotlightPointRef.current ?? { x: 0.5, y: 0.5 };
        postSync({
          type: 'SPOTLIGHT_MOVE',
          active: true,
          point: pt,
          radius: next,
        });
      }
    },
    [postSync],
  );

  const handleStrokeLiveUpdate = useCallback(
    (stroke: InkStroke) => {
      postSync({ type: 'STROKE_UPDATE', stroke });
    },
    [postSync],
  );

  const handleStrokeCommit = useCallback(
    (stroke: InkStroke) => {
      setStrokesByPage((prev) => {
        const existing = prev[stroke.page] ?? [];
        const next = [...existing, stroke];
        return { ...prev, [stroke.page]: next };
      });
      postSync({ type: 'STROKE_ADD', stroke });
    },
    [postSync],
  );

  const handleUndoStroke = useCallback(() => {
    setStrokesByPage((prev) => {
      const existing = prev[currentPage] ?? [];
      if (existing.length === 0) return prev;
      return { ...prev, [currentPage]: existing.slice(0, -1) };
    });
    postSync({ type: 'STROKE_UNDO', page: currentPage });
  }, [currentPage, postSync]);

  const handleClearInk = useCallback(() => {
    setStrokesByPage((prev) => {
      if (!prev[currentPage] || prev[currentPage]!.length === 0) return prev;
      return { ...prev, [currentPage]: [] };
    });
    postSync({ type: 'STROKE_CLEAR', page: currentPage });
  }, [currentPage, postSync]);

  const handleClearStageOverlay = useCallback(() => {
    if (curtainMode !== 'none') {
      setCurtainMode('none');
      postSync({ type: 'CURTAIN', mode: 'none' });
    }
    if (pointerTool !== 'none') {
      if (pointerTool === 'laser') {
        setLaserPoint(null);
        postSync({
          type: 'LASER_MOVE',
          active: false,
          point: null,
          color: laserColor,
        });
      } else if (pointerTool === 'spotlight') {
        setSpotlightPoint(null);
        postSync({
          type: 'SPOTLIGHT_MOVE',
          active: false,
          point: null,
          radius: spotlightRadius,
        });
      }
      setPointerTool('none');
    }
    if (zoomMode || isZoomed(zoomState)) {
      setZoomMode(false);
      setZoomState(DEFAULT_ZOOM_STATE);
      postSync({ type: 'ZOOM_STATE', zoom: DEFAULT_ZOOM_STATE });
    }
  }, [curtainMode, pointerTool, spotlightRadius, laserColor, zoomMode, zoomState, postSync]);

  return {
    curtainMode,
    frozen,
    pointerTool,
    laserColor,
    penColor,
    penWidth,
    laserPoint,
    spotlightPoint,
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
