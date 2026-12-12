import type { ZoomState } from '../sync/types.ts';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

export const DEFAULT_ZOOM_STATE: ZoomState = {
  scale: 1,
  panX: 0,
  panY: 0,
};

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value === Number.POSITIVE_INFINITY) return max;
  if (value === Number.NEGATIVE_INFINITY) return min;
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function isZoomed(zoom: ZoomState): boolean {
  return Number.isFinite(zoom.scale) && zoom.scale > 1.001;
}

export function clampZoomState(zoom: ZoomState): ZoomState {
  const rawScale = Number.isFinite(zoom.scale) ? clamp(zoom.scale, MIN_ZOOM, MAX_ZOOM) : MIN_ZOOM;
  const scale = rawScale <= 1.005 ? 1 : Number(rawScale.toFixed(4));
  if (scale <= 1) {
    return DEFAULT_ZOOM_STATE;
  }
  const maxPan = (scale - 1) / 2;
  const panX = Number(clamp(zoom.panX, -maxPan, maxPan).toFixed(4));
  const panY = Number(clamp(zoom.panY, -maxPan, maxPan).toFixed(4));
  return { scale, panX, panY };
}

/**
 * Computes the next ZoomState while keeping the normalized slide point (normX, normY)
 * anchored under the cursor.
 */
export function zoomAtPoint(
  current: ZoomState,
  targetScale: number,
  normX: number,
  normY: number,
): ZoomState {
  const safeCurrent = clampZoomState(current);
  const clampedTarget = clamp(targetScale, MIN_ZOOM, MAX_ZOOM);
  const isZoomingOutNearMin = targetScale < safeCurrent.scale && clampedTarget <= 1.025;
  const nextScale =
    clampedTarget <= 1.005 || isZoomingOutNearMin ? 1 : Number(clampedTarget.toFixed(4));
  if (nextScale <= 1) {
    return DEFAULT_ZOOM_STATE;
  }

  const cx = clamp01(normX) - 0.5;
  const cy = clamp01(normY) - 0.5;
  const ratio = nextScale / safeCurrent.scale;

  const panX = cx - (cx - safeCurrent.panX) * ratio;
  const panY = cy - (cy - safeCurrent.panY) * ratio;

  return clampZoomState({
    scale: nextScale,
    panX,
    panY,
  });
}

export function panByNormalizedDelta(
  current: ZoomState,
  deltaNormX: number,
  deltaNormY: number,
): ZoomState {
  const safeCurrent = clampZoomState(current);
  if (!isZoomed(safeCurrent)) {
    return DEFAULT_ZOOM_STATE;
  }
  return clampZoomState({
    scale: safeCurrent.scale,
    panX: safeCurrent.panX + deltaNormX,
    panY: safeCurrent.panY + deltaNormY,
  });
}

export interface RelativeZoomTransform {
  relScale: number;
  deltaPanX: number;
  deltaPanY: number;
  isExact: boolean;
}

export function computeRelativeZoomTransform(
  live: ZoomState,
  rendered: ZoomState,
): RelativeZoomTransform {
  const safeLiveScale = Number.isFinite(live.scale) && live.scale > 0 ? live.scale : 1;
  const safeLivePanX = Number.isFinite(live.panX) ? live.panX : 0;
  const safeLivePanY = Number.isFinite(live.panY) ? live.panY : 0;
  const safeRenderedScale =
    Number.isFinite(rendered.scale) && rendered.scale > 0 ? rendered.scale : 1;
  const safeRenderedPanX = Number.isFinite(rendered.panX) ? rendered.panX : 0;
  const safeRenderedPanY = Number.isFinite(rendered.panY) ? rendered.panY : 0;

  const rawRelScale = safeLiveScale / safeRenderedScale;
  const relScale = Number.isFinite(rawRelScale) && rawRelScale > 0 ? rawRelScale : 1;
  const rawDeltaPanX = safeLivePanX - relScale * safeRenderedPanX;
  const rawDeltaPanY = safeLivePanY - relScale * safeRenderedPanY;
  const deltaPanX = Number.isFinite(rawDeltaPanX) ? rawDeltaPanX : 0;
  const deltaPanY = Number.isFinite(rawDeltaPanY) ? rawDeltaPanY : 0;
  const isExact =
    Math.abs(relScale - 1) < 1e-4 &&
    Math.abs(deltaPanX) < 1e-4 &&
    Math.abs(deltaPanY) < 1e-4;
  return { relScale, deltaPanX, deltaPanY, isExact };
}

/**
 * Computes a continuous multiplicative zoom factor from a WheelEvent's deltaY,
 * deltaMode, and ctrlKey (pinch-to-zoom) state.
 */
export function computeWheelZoomFactor(
  deltaY: number,
  deltaMode = 0,
  ctrlKey = false,
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return 1;
  }
  let deltaPx = deltaY;
  if (deltaMode === 1) {
    deltaPx = deltaY * 32;
  } else if (deltaMode === 2) {
    deltaPx = deltaY * 240;
  }
  const clampedPx = clamp(deltaPx, -240, 240);
  const sensitivity = ctrlKey ? 0.006 : 0.0018;
  return Math.exp(-clampedPx * sensitivity);
}

/**
 * Linearly interpolates between current and target ZoomState, preserving
 * cursor-anchored pan trajectories and clamping bounds without prematurely snapping
 * small intermediate zoom-in frames back to 1.0.
 */
export function lerpZoomState(
  current: ZoomState,
  target: ZoomState,
  alpha: number,
): ZoomState {
  const safeAlpha = clamp(alpha, 0, 1);
  if (safeAlpha >= 1) {
    return clampZoomState(target);
  }
  const scale = current.scale + (target.scale - current.scale) * safeAlpha;
  const panX = current.panX + (target.panX - current.panX) * safeAlpha;
  const panY = current.panY + (target.panY - current.panY) * safeAlpha;

  if (target.scale <= 1 && scale <= 1.005) {
    return DEFAULT_ZOOM_STATE;
  }
  const clampedScale = clamp(scale, MIN_ZOOM, MAX_ZOOM);
  if (clampedScale <= 1) {
    return DEFAULT_ZOOM_STATE;
  }
  const maxPan = (clampedScale - 1) / 2;
  return {
    scale: Number(clampedScale.toFixed(4)),
    panX: Number(clamp(panX, -maxPan, maxPan).toFixed(4)),
    panY: Number(clamp(panY, -maxPan, maxPan).toFixed(4)),
  };
}

/**
 * Returns true when two ZoomStates are visually indistinguishable.
 */
export function isZoomNearlyEqual(a: ZoomState, b: ZoomState): boolean {
  return (
    Math.abs(a.scale - b.scale) < 0.002 &&
    Math.abs(a.panX - b.panX) < 0.0005 &&
    Math.abs(a.panY - b.panY) < 0.0005
  );
}
