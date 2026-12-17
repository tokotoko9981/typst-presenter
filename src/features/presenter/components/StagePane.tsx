import type { RefObject } from 'react';
import {
  BarChart3,
  ChevronDown,
  Crosshair,
  Eye,
  EyeOff,
  Focus,
  LayoutGrid,
  ListTree,
  Minus,
  PenTool,
  Plus,
  QrCode,
  Snowflake,
  Trash2,
  Undo2,
  ZoomIn,
} from 'lucide-react';
import { SlideStage } from '../../../components/SlideStage.tsx';
import type { Locale, TranslationDict } from '../../../core/i18n/translations.ts';
import type { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import type { CropRegion, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import type {
  CurtainMode,
  InkStroke,
  NormalizedPoint,
  PointerTool,
  QrOverlayState,
  ZoomState,
} from '../../../core/sync/types.ts';
import { isZoomed, zoomAtPoint } from '../../../core/zoom/zoomMath.ts';
import { BlackoutScreenIcon, WhiteoutScreenIcon } from './CurtainIcons.tsx';

const ICON_BTN_CLASS =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-transparent bg-transparent text-[var(--tp-text-primary)] transition-colors hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] disabled:pointer-events-none disabled:opacity-40';

const PEN_COLOR_SWATCHES = [
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
  { id: 'yellow', label: 'Yellow', hex: '#facc15' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
  { id: 'white', label: 'White', hex: '#ffffff' },
] as const;

export interface StagePaneProps {
  t: TranslationDict;
  locale: Locale;
  engine: PdfEngine;
  meta: LoadedDeckMeta;
  currentPage: number;
  slideRegion: CropRegion;
  audienceConnected: boolean;
  curtainMode: CurtainMode;
  frozen: boolean;
  qrOverlay: QrOverlayState;
  zoomState: ZoomState;
  zoomMode: boolean;
  pointerTool: PointerTool;
  penColor: string;
  penWidth: number;
  laserColor: string;
  laserPoint?: NormalizedPoint | null;
  spotlightPoint?: NormalizedPoint | null;
  spotlightRadius: number;
  strokes: InkStroke[];
  inkVisible: boolean;
  laserMenuOpen: boolean;
  laserMenuBtnRef: RefObject<HTMLButtonElement | null>;
  onToggleQrOnAudience: () => void;
  onZoomChange: (next: ZoomState) => void;
  onResetZoom: () => void;
  onNavigatePage: (page: number) => void;
  onLaserMove: (pt: NormalizedPoint | null) => void;
  onSpotlightMove: (pt: NormalizedPoint | null) => void;
  onSpotlightRadiusDelta: (delta: number) => void;
  onHoverPointChange: (pt: NormalizedPoint | null) => void;
  onStrokeLiveUpdate: (stroke: InkStroke) => void;
  onStrokeCommit: (stroke: InkStroke) => void;
  onSelectPenColor: (hex: string) => void;
  onAdjustPenSize: (delta: number) => void;
  onUndoStroke: () => void;
  onClearInk: () => void;
  onToggleInkVisibility: () => void;
  onToggleCurtain: (mode: 'black' | 'white') => void;
  onToggleFreeze: () => void;
  onToggleTool: (tool: Exclude<PointerTool, 'none'>) => void;
  onToggleLaserColorMenu: () => void;
  onToggleZoomMode: () => void;
  onToggleQrModal: () => void;
  onToggleGridModal: () => void;
  onToggleOutlineModal: () => void;
  onToggleStatsModal: () => void;
}

export function StagePane({
  t,
  locale,
  engine,
  meta,
  currentPage,
  slideRegion,
  audienceConnected,
  curtainMode,
  frozen,
  qrOverlay,
  zoomState,
  zoomMode,
  pointerTool,
  penColor,
  penWidth,
  laserColor,
  laserPoint,
  spotlightPoint,
  spotlightRadius,
  strokes,
  inkVisible,
  laserMenuOpen,
  laserMenuBtnRef,
  onToggleQrOnAudience,
  onZoomChange,
  onResetZoom,
  onNavigatePage,
  onLaserMove,
  onSpotlightMove,
  onSpotlightRadiusDelta,
  onHoverPointChange,
  onStrokeLiveUpdate,
  onStrokeCommit,
  onSelectPenColor,
  onAdjustPenSize,
  onUndoStroke,
  onClearInk,
  onToggleInkVisibility,
  onToggleCurtain,
  onToggleFreeze,
  onToggleTool,
  onToggleLaserColorMenu,
  onToggleZoomMode,
  onToggleQrModal,
  onToggleGridModal,
  onToggleOutlineModal,
  onToggleStatsModal,
}: StagePaneProps) {
  const tallyTone =
    curtainMode === 'black' || curtainMode === 'white' || frozen
      ? 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-panel)] text-[var(--tp-warn)]'
      : audienceConnected
        ? 'border-[var(--tp-info-border)] bg-[var(--tp-bg-panel)] text-[var(--tp-info)]'
        : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-muted)]';
  const tallyDot =
    curtainMode === 'black' || curtainMode === 'white' || frozen
      ? 'bg-[var(--tp-warn-dot)]'
      : audienceConnected
        ? 'bg-[var(--tp-info-dot)]'
        : 'bg-[var(--tp-text-muted)]/50';
  const tallyLabel =
    curtainMode === 'black'
      ? t.tallyBlackout
      : curtainMode === 'white'
        ? t.tallyWhiteout
        : frozen
          ? t.tallyFrozen
          : audienceConnected
            ? t.onAirLabel
            : t.tallyOffline;
  const tallyTitle =
    curtainMode === 'black'
      ? locale === 'ja'
        ? '黒画面カーテンで聴衆画面を遮断中 (B / Esc で解除)'
        : 'Blackout curtain active on Audience (press B or Esc to clear)'
      : curtainMode === 'white'
        ? locale === 'ja'
          ? '白画面カーテンで聴衆画面を遮断中 (W / Esc で解除)'
          : 'Whiteout curtain active on Audience (press W or Esc to clear)'
        : frozen
          ? locale === 'ja'
            ? '聴衆画面を現在のスライドで固定中 (F で解除)'
            : 'Audience display frozen on current slide (press F to unfreeze)'
          : audienceConnected
            ? locale === 'ja'
              ? '聴衆ウィンドウへ送出中'
              : 'Sending live output to Audience window'
            : locale === 'ja'
              ? '聴衆ウィンドウ未接続（右上の「聴衆画面」ボタンで開きます）'
              : 'Audience window disconnected (click Audience at top-right to open)';

  const hasStrokes = strokes.length > 0;
  const showContextBar =
    pointerTool === 'pen' || pointerTool === 'spotlight' || hasStrokes || !inkVisible;

  return (
    <div
      data-testid="pane-left"
      className="relative flex min-h-[280px] min-w-0 flex-col overflow-hidden bg-[var(--tp-bg-canvas)] lg:min-h-0"
    >
      {/* Status & Slide Strip */}
      <div
        data-testid="stage-tally-bar"
        title={tallyTitle}
        className={`flex h-6 shrink-0 items-center justify-between border-b px-2.5 text-[11px] font-medium ${tallyTone}`}
      >
        <span className="inline-flex items-center gap-1.5">
          {(curtainMode !== 'none' || frozen || audienceConnected) && (
            <>
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${tallyDot}`} />
              <span>{tallyLabel}</span>
            </>
          )}
        </span>
        <span className="font-mono text-[10px] tabular-nums">
          {t.slideLabel} {String(currentPage).padStart(2, '0')} / {String(meta.numPages).padStart(2, '0')}
        </span>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-2 pt-2 pb-10">
        {(qrOverlay.visible || zoomMode || isZoomed(zoomState)) && (
          <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-1.5">
            {qrOverlay.visible ? (
              <div
                data-testid="presenter-qr-active-badge"
                className="pointer-events-auto flex items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--tp-text-primary)]"
              >
                <QrCode className="h-3 w-3 text-[var(--tp-ok)]" aria-hidden="true" />
                <span>{t.qrActiveBadge}</span>
                <button
                  type="button"
                  onClick={onToggleQrOnAudience}
                  className="ml-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]"
                >
                  {t.dismiss}
                </button>
              </div>
            ) : (
              <span />
            )}
            {(zoomMode || isZoomed(zoomState)) && (
              <div
                data-testid="zoom-hud"
                className="pointer-events-auto flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] text-[var(--tp-text-primary)]"
              >
            <span className="font-mono font-semibold tabular-nums">
              {zoomState.scale.toFixed(1)}x
            </span>
            <button
              type="button"
              aria-label={t.zoomOutBtn}
              title={t.zoomOutBtn}
              onClick={() =>
                onZoomChange(zoomAtPoint(zoomState, zoomState.scale / 1.25, 0.5, 0.5))
              }
              className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-0.5 hover:bg-[var(--tp-bg-hover)]"
            >
              -
            </button>
            <button
              type="button"
              aria-label={t.zoomInBtn}
              title={t.zoomInBtn}
              onClick={() =>
                onZoomChange(zoomAtPoint(zoomState, zoomState.scale * 1.25, 0.5, 0.5))
              }
              className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 py-0.5 hover:bg-[var(--tp-bg-hover)]"
            >
              +
            </button>
            <button
              type="button"
              data-testid="zoom-reset-button"
              onClick={onResetZoom}
              className="rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-hover)] px-1.5 py-0.5 font-medium text-[var(--tp-text-primary)]"
            >
              {t.zoomResetBtn}
            </button>
              </div>
            )}
          </div>
        )}

        <SlideStage
          engine={engine}
          deckId={meta.deckId}
          pageNumber={currentPage}
          cropRegion={slideRegion}
          canvasTestId="presenter-slide-canvas"
          stageTestId="presenter-stage"
          interactive={true}
          showLinks={true}
          pointerTool={pointerTool}
          penColor={penColor}
          penWidth={penWidth}
          laserColor={laserColor}
          laserPoint={laserPoint}
          spotlightPoint={spotlightPoint}
          spotlightRadius={spotlightRadius}
          strokes={strokes}
          inkVisible={inkVisible}
          curtainMode={curtainMode}
          isAudience={false}
          zoomState={zoomState}
          zoomMode={zoomMode}
          onZoomChange={onZoomChange}
          onNavigatePage={onNavigatePage}
          onSwipeNext={() => {
            if (currentPage < meta.numPages) onNavigatePage(currentPage + 1);
          }}
          onSwipePrev={() => {
            if (currentPage > 1) onNavigatePage(currentPage - 1);
          }}
          onLaserMove={onLaserMove}
          onSpotlightMove={onSpotlightMove}
          onSpotlightRadiusDelta={onSpotlightRadiusDelta}
          onHoverPointChange={onHoverPointChange}
          onStrokeLiveUpdate={onStrokeLiveUpdate}
          onStrokeCommit={onStrokeCommit}
        />
      </div>

      {/* Contextual Tool Expansion Bar (Only when Pen, Spotlight, or active page strokes) */}
      {showContextBar && (
        <div
          data-testid="stage-context-bar"
          className="absolute inset-x-0 bottom-9 z-20 flex h-8 items-center justify-between gap-2 overflow-x-auto border-t border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div className="flex shrink-0 items-center gap-2">
            {pointerTool === 'pen' && (
              <>
                <div
                  role="group"
                  title={t.inkColorsLabel}
                  aria-label={t.ariaInkColors}
                  className="flex items-center gap-1"
                >
                  {PEN_COLOR_SWATCHES.map((swatch) => {
                    const selected = penColor === swatch.hex;
                    const isWhite = swatch.id === 'white';
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        data-testid={`pen-color-${swatch.id}`}
                        aria-label={`Ink color ${swatch.label}`}
                        aria-pressed={selected}
                        title={swatch.label}
                        onClick={() => onSelectPenColor(swatch.hex)}
                        style={{ backgroundColor: swatch.hex }}
                        className={`h-3.5 w-3.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
                          selected
                            ? 'scale-110 border-[var(--tp-text-primary)] ring-1 ring-[var(--tp-text-primary)]'
                            : isWhite
                              ? 'border-[var(--tp-border-strong)] opacity-95 hover:opacity-100'
                              : 'border-[var(--tp-border-strong)] opacity-85 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>

                <span className="h-4 w-px bg-[var(--tp-border-hairline)]" aria-hidden="true" />

                <div
                  role="group"
                  title={t.penWidthLabel}
                  aria-label={t.ariaPenWidth}
                  className="flex h-5 shrink-0 items-center overflow-hidden rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)]"
                >
                  <button
                    type="button"
                    aria-label={t.ariaPenSizeDown}
                    title={t.penMinus}
                    onClick={() => onAdjustPenSize(-0.004)}
                    className="inline-flex h-full w-5 items-center justify-center text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
                  >
                    <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                  <span
                    aria-hidden="true"
                    className="flex h-full w-4 items-center justify-center bg-[var(--tp-bg-canvas)]"
                  >
                    <span
                      style={{
                        backgroundColor: penColor,
                        width: `${Math.max(4, Math.min(10, Math.round(penWidth * 550 + 3)))}px`,
                        height: `${Math.max(4, Math.min(10, Math.round(penWidth * 550 + 3)))}px`,
                      }}
                      className={`rounded-full ${
                        penColor.toLowerCase() === '#ffffff' ? 'ring-1 ring-[var(--tp-border-strong)]' : ''
                      }`}
                    />
                  </span>
                  <button
                    type="button"
                    aria-label={t.ariaPenSizeUp}
                    title={t.penPlus}
                    onClick={() => onAdjustPenSize(0.004)}
                    className="inline-flex h-full w-5 items-center justify-center text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
                  >
                    <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </div>
              </>
            )}

            {pointerTool === 'spotlight' && (
              <div
                role="group"
                title={t.spotlightSizeLabel}
                aria-label={t.ariaSpotlightRadius}
                className="flex h-5 shrink-0 items-center overflow-hidden rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)]"
              >
                <button
                  type="button"
                  data-testid="spotlight-size-down"
                  aria-label={t.ariaSpotlightSizeDown}
                  title={`${t.spotMinus} (${Math.round(spotlightRadius * 100)}%)`}
                  onClick={() => onSpotlightRadiusDelta(-0.04)}
                  className="inline-flex h-full w-5 items-center justify-center text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
                >
                  <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
                <span
                  data-testid="spotlight-radius-readout"
                  aria-hidden="true"
                  className="inline-flex h-full min-w-[30px] items-center justify-center bg-[var(--tp-bg-canvas)] px-1 font-mono text-[10px] font-semibold text-[var(--tp-text-primary)] tabular-nums"
                >
                  {Math.round(spotlightRadius * 100)}%
                </span>
                <button
                  type="button"
                  data-testid="spotlight-size-up"
                  aria-label={t.ariaSpotlightSizeUp}
                  title={`${t.spotPlus} (${Math.round(spotlightRadius * 100)}%)`}
                  onClick={() => onSpotlightRadiusDelta(0.04)}
                  className="inline-flex h-full w-5 items-center justify-center text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
                >
                  <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {(pointerTool === 'pen' || hasStrokes || !inkVisible) && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label={t.undoBtn}
                title={t.undoBtn}
                onClick={onUndoStroke}
                className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t.clearInkBtn}
                title={t.clearInkBtn}
                onClick={onClearInk}
                className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="toggle-ink-visibility"
                aria-label={t.inkBtn}
                title={t.inkBtn}
                aria-pressed={inkVisible}
                onClick={onToggleInkVisibility}
                className={`inline-flex h-6 w-6 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
                  inkVisible
                    ? 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]'
                    : 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)]'
                }`}
              >
                {inkVisible ? (
                  <Eye className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 36px Stage Control Dock */}
      <div
        data-testid="stage-dock"
        className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-x-auto border-t border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* Group 1: Stage Curtains & Freeze */}
        <div
          data-coachmark-group="stage"
          data-coachmark-block="stage-curtain"
          aria-label={t.uiGuideStageCurtain}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap"
        >
          <button
            type="button"
            aria-label={t.blackoutBtn}
            title={t.blackoutBtn}
            aria-pressed={curtainMode === 'black'}
            onClick={() => onToggleCurtain('black')}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              curtainMode === 'black'
                ? 'border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <BlackoutScreenIcon />
          </button>

          <button
            type="button"
            aria-label={t.whiteoutBtn}
            title={t.whiteoutBtn}
            aria-pressed={curtainMode === 'white'}
            onClick={() => onToggleCurtain('white')}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              curtainMode === 'white'
                ? 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <WhiteoutScreenIcon />
          </button>

          <button
            type="button"
            aria-label={t.freezeBtn}
            title={t.freezeBtn}
            aria-pressed={frozen}
            onClick={onToggleFreeze}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              frozen
                ? 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Group 2: Pointer, Spotlight, Zoom & Pen */}
        <div
          data-coachmark-group="stage"
          data-coachmark-block="stage-pointer"
          aria-label={t.uiGuideStagePointer}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap"
        >
          <div
            className={`flex h-7 shrink-0 items-center overflow-hidden rounded-[2px] border transition-colors ${
              pointerTool === 'laser'
                ? 'border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)]'
                : 'border-transparent bg-transparent hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <button
              type="button"
              aria-label={t.laserBtn}
              title={t.laserBtn}
              aria-pressed={pointerTool === 'laser'}
              onClick={() => onToggleTool('laser')}
              className={`relative inline-flex h-full w-7 shrink-0 items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
                pointerTool === 'laser'
                  ? 'bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)]'
                  : 'text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span
                aria-hidden="true"
                style={{ backgroundColor: laserColor }}
                className="absolute right-0.5 bottom-0.5 h-1.5 w-1.5 rounded-full"
              />
            </button>
            <button
              ref={laserMenuBtnRef}
              type="button"
              data-testid="laser-color-menu-button"
              aria-label={t.laserColorMenuTooltip}
              title={t.laserColorMenuTooltip}
              aria-haspopup="menu"
              aria-expanded={laserMenuOpen}
              onClick={onToggleLaserColorMenu}
              className={`inline-flex h-full w-4 shrink-0 items-center justify-center text-[var(--tp-text-muted)] hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
                pointerTool === 'laser' ? 'border-l border-[var(--tp-danger-border)]' : ''
              }`}
            >
              <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            aria-label={t.spotlightBtn}
            title={t.spotlightBtn}
            aria-pressed={pointerTool === 'spotlight'}
            onClick={() => onToggleTool('spotlight')}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              pointerTool === 'spotlight'
                ? 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <Focus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="zoom-toggle-button"
            aria-label={t.zoomBtn}
            title={t.zoomBtn}
            aria-pressed={zoomMode || isZoomed(zoomState)}
            onClick={onToggleZoomMode}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              zoomMode || isZoomed(zoomState)
                ? 'border-[var(--tp-text-primary)] bg-[var(--tp-text-primary)] text-[var(--tp-bg-canvas)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t.penBtn}
            title={t.penBtn}
            aria-pressed={pointerTool === 'pen'}
            onClick={() => onToggleTool('pen')}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              pointerTool === 'pen'
                ? 'border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Group 3: QR / Grid / Outline / Stats */}
        <div
          data-coachmark-group="stage"
          data-coachmark-block="stage-views"
          aria-label={t.uiGuideStageViews}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap"
        >
          <button
            type="button"
            data-testid="qr-overlay-button"
            aria-label={t.qrBtn}
            title={t.qrBtn}
            aria-pressed={qrOverlay.visible}
            onClick={onToggleQrModal}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
              qrOverlay.visible
                ? 'border-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-ok)]'
                : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t.gridAria}
            title={t.gridBtn}
            onClick={onToggleGridModal}
            className={ICON_BTN_CLASS}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t.outlineBtn}
            title={t.outlineBtn}
            onClick={onToggleOutlineModal}
            className={ICON_BTN_CLASS}
          >
            <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="open-stats-button"
            aria-label={t.statsBtn}
            title={t.statsBtn}
            onClick={onToggleStatsModal}
            className={ICON_BTN_CLASS}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
