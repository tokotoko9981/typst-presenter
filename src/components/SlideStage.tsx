import { useRef, useState, type MutableRefObject } from 'react';
import { useI18n } from '../core/i18n/I18nContext.tsx';
import type { PdfEngine } from '../core/pdf/PdfEngine.ts';
import type { CropRegion } from '../core/pdf/types.ts';
import type {
  CurtainMode,
  InkStroke,
  NormalizedPoint,
  PointerTool,
  ZoomState,
} from '../core/sync/types.ts';
import { DEFAULT_ZOOM_STATE, isZoomed } from '../core/zoom/zoomMath.ts';
import { PdfLinkOverlay } from './slide-stage/PdfLinkOverlay.tsx';
import { LASER_COLOR_SWATCHES, parseHexRgb } from './slide-stage/overlayRenderer.ts';
import { useStageAnnotationsInput, type StageLiveOverlayControl } from './slide-stage/useStageAnnotationsInput.ts';
import { useStageViewportRender } from './slide-stage/useStageViewportRender.ts';
import { useStageZoomPan } from './slide-stage/useStageZoomPan.ts';

export { LASER_COLOR_SWATCHES, parseHexRgb, type StageLiveOverlayControl };

const EMPTY_STROKES: InkStroke[] = [];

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
  liveOverlayControlRef?: MutableRefObject<StageLiveOverlayControl | null>;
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
  strokes = EMPTY_STROKES,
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
  liveOverlayControlRef,
}: SlideStageProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const zoomLayerRef = useRef<HTMLDivElement | null>(null);
  const pdfLinkLayerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomDetailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [settledZoom, setSettledZoom] = useState<ZoomState | null>(null);
  const displayZoomRef = useRef<ZoomState>(zoomState);
  const drawOverlayRef = useRef<(z: ZoomState) => void>(() => {});
  const startPanDragRef = useRef<(clientX: number, clientY: number) => boolean>(() => false);

  const {
    renderKey,
    renderKeyRef,
    renderedSize,
    renderedSizeRef,
    links,
    detailRendered,
    detailRenderedRef,
    setDetailRendered,
  } = useStageViewportRender({
    engine,
    deckId,
    pageNumber,
    cropRegion,
    showLinks,
    settledZoom,
    containerRef,
    pdfCanvasRef,
    zoomDetailCanvasRef,
  });

  const {
    handleStageMouseDown,
    handleStageMouseMove,
    handleStageMouseLeave,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  } = useStageAnnotationsInput({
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
    onSwipeNext,
    onSwipePrev,
    onLaserMove,
    onSpotlightMove,
    onHoverPointChange,
    onStrokeCommit,
    onStrokeLiveUpdate,
    liveOverlayControlRef,
  });

  const { isPanning } = useStageZoomPan({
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
  });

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
        className="relative flex items-center justify-center overflow-hidden ring-1 ring-[var(--tp-border-hairline)]"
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
            className="block"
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

        {showLinks && (
          <PdfLinkOverlay
            pdfLinkLayerRef={pdfLinkLayerRef}
            links={links}
            pointerTool={pointerTool}
            onNavigatePage={onNavigatePage}
          />
        )}

        {/* Presenter stage curtain indicator */}
        {!isAudience && curtainMode !== 'none' && (
          <div
            data-testid="presenter-curtain-overlay"
            className={`pointer-events-none absolute inset-0 flex items-center justify-center ${
              curtainMode === 'black'
                ? 'bg-black/85 text-[#F2F4F7]'
                : 'bg-white/85 text-[#111317]'
            }`}
          >
            <span className="rounded-[2px] border border-current px-3 py-1 text-xs font-medium">
              {curtainMode === 'black' ? t.blackoutActive : t.whiteoutActive}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
