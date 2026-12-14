import type { InkStroke, NormalizedPoint, PointerTool, ZoomState } from '../../core/sync/types.ts';
import { isZoomed } from '../../core/zoom/zoomMath.ts';

export const LASER_COLOR_SWATCHES = [
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
] as const;

export const LASER_TRAIL_TTL_MS = 150;

export interface LaserTrailSample {
  x: number;
  y: number;
  ts: number;
}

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

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  if (val <= 0) return 0;
  if (val >= 1) return 1;
  return val;
}

export function clearCanvasBuffer(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  if (canvas.width !== 0) canvas.width = 0;
  if (canvas.height !== 0) canvas.height = 0;
}

export interface RenderOverlayParams {
  overlay: HTMLCanvasElement;
  renderedWidth: number;
  renderedHeight: number;
  zoom: ZoomState;
  pointerTool: PointerTool;
  laserColor: string;
  spotlightRadius: number;
  interactive: boolean;
  inkVisible: boolean;
  strokes: InkStroke[];
  draftStroke: InkStroke | null;
  liveSpotlightPoint: NormalizedPoint | null;
  liveLaserPoint: NormalizedPoint | null;
  laserTrail: readonly LaserTrailSample[];
  overlayDirty: boolean;
}

/**
 * Render spotlight mask, pen strokes, and laser pointer onto the HiDPI overlay canvas.
 * Returns the updated `overlayDirty` state.
 */
export function renderStageOverlay({
  overlay,
  renderedWidth,
  renderedHeight,
  zoom,
  pointerTool,
  laserColor,
  spotlightRadius,
  interactive,
  inkVisible,
  strokes,
  draftStroke,
  liveSpotlightPoint,
  liveLaserPoint,
  laserTrail,
  overlayDirty,
}: RenderOverlayParams): boolean {
  const w = Number.isFinite(renderedWidth) ? Math.max(1, renderedWidth) : 640;
  const h = Number.isFinite(renderedHeight) ? Math.max(1, renderedHeight) : 360;
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5);
  const pixelW = Math.max(1, Math.round(w * dpr));
  const pixelH = Math.max(1, Math.round(h * dpr));
  if (overlay.width !== pixelW) overlay.width = pixelW;
  if (overlay.height !== pixelH) overlay.height = pixelH;

  const activeSpotlight =
    pointerTool === 'spotlight' ? (liveSpotlightPoint ?? { x: 0.5, y: 0.5 }) : liveSpotlightPoint;
  const hasSpotlight = Boolean(
    activeSpotlight && (pointerTool === 'spotlight' || liveSpotlightPoint !== null),
  );
  const hasInk = inkVisible && (strokes.length > 0 || draftStroke !== null);
  const hasLaser = Boolean(liveLaserPoint && (pointerTool === 'laser' || !interactive));

  if (!hasSpotlight && !hasInk && !hasLaser) {
    if (!overlayDirty) {
      return false;
    }
    const ctx = overlay.getContext('2d');
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pixelW, pixelH);
    }
    return false;
  }

  const ctx = overlay.getContext('2d');
  if (!ctx) return overlayDirty;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pixelW, pixelH);
  ctx.save();
  ctx.scale(dpr, dpr);
  if (isZoomed(zoom)) {
    const safePanX = Number.isFinite(zoom.panX) ? zoom.panX : 0;
    const safePanY = Number.isFinite(zoom.panY) ? zoom.panY : 0;
    ctx.translate(w * (0.5 + safePanX), h * (0.5 + safePanY));
    ctx.scale(zoom.scale, zoom.scale);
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
    const drawStroke = (stroke: InkStroke) => {
      if (!stroke.points || stroke.points.length === 0) return;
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
    };
    for (const stroke of strokes) {
      drawStroke(stroke);
    }
    if (draftStroke) {
      drawStroke(draftStroke);
    }
  }

  // 3. Laser pointer with auto-fading trail & borderless radial glow
  if (hasLaser && liveLaserPoint) {
    const lx = clamp01(liveLaserPoint.x) * w;
    const ly = clamp01(liveLaserPoint.y) * h;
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
      const trail = laserTrail.filter((item) => now - item.ts <= LASER_TRAIL_TTL_MS);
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
  return true;
}
