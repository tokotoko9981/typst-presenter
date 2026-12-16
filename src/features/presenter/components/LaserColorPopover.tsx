import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { LASER_COLOR_SWATCHES } from '../../../components/SlideStage.tsx';
import type { TranslationDict } from '../../../core/i18n/translations.ts';

const POPOVER_ESTIMATED_WIDTH_PX = 216;
const POPOVER_ESTIMATED_HEIGHT_PX = 36;
const VIEWPORT_MARGIN_PX = 8;

export interface LaserColorPopoverProps {
  t: TranslationDict;
  anchor: { top: number; left: number };
  anchorRef?: RefObject<HTMLButtonElement | null>;
  laserColor: string;
  popoverRef: RefObject<HTMLDivElement | null>;
  onSelectColor: (hex: string) => void;
}

export function LaserColorPopover({
  t,
  anchor,
  anchorRef,
  laserColor,
  popoverRef,
  onSelectColor,
}: LaserColorPopoverProps) {
  const [liveAnchor, setLiveAnchor] = useState(anchor);
  const [measuredWidth, setMeasuredWidth] = useState(POPOVER_ESTIMATED_WIDTH_PX);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    setLiveAnchor(anchor);
  }, [anchor]);

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      const rect = anchorRef?.current?.getBoundingClientRect();
      if (rect) {
        setLiveAnchor({
          top: Math.max(VIEWPORT_MARGIN_PX, Math.round(rect.top - POPOVER_ESTIMATED_HEIGHT_PX)),
          left: Math.round(rect.left - 32),
        });
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [anchorRef]);

  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const width = Math.ceil(el.getBoundingClientRect().width);
    if (width > 0 && Math.abs(width - measuredWidth) > 2) {
      setMeasuredWidth(width);
    }
  }, [popoverRef, measuredWidth, t.laserColorRed, t.laserColorGreen, t.laserColorBlue]);

  const maxLeft = Math.max(VIEWPORT_MARGIN_PX, viewport.w - measuredWidth - VIEWPORT_MARGIN_PX);
  const clampedLeft = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxLeft, liveAnchor.left));
  const maxTop = Math.max(VIEWPORT_MARGIN_PX, viewport.h - POPOVER_ESTIMATED_HEIGHT_PX - VIEWPORT_MARGIN_PX);
  const clampedTop = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxTop, liveAnchor.top));

  return (
    <div
      ref={popoverRef}
      role="menu"
      data-testid="laser-color-popover"
      aria-label={t.laserColorMenuTooltip}
      style={{ top: `${clampedTop}px`, left: `${clampedLeft}px` }}
      className="fixed z-30 flex items-center gap-1.5 border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5"
    >
      {LASER_COLOR_SWATCHES.map((swatch) => {
        const selected = laserColor.toLowerCase() === swatch.hex.toLowerCase();
        const label =
          swatch.id === 'red'
            ? t.laserColorRed
            : swatch.id === 'green'
              ? t.laserColorGreen
              : t.laserColorBlue;
        return (
          <button
            key={swatch.id}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            data-testid={`laser-color-${swatch.id}`}
            aria-label={label}
            title={label}
            onClick={() => onSelectColor(swatch.hex)}
            className={`inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
              selected
                ? 'border-[var(--tp-text-primary)] bg-[var(--tp-bg-hover)] text-[var(--tp-text-primary)]'
                : 'border-transparent text-[var(--tp-text-muted)] hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)]'
            }`}
          >
            <span
              aria-hidden="true"
              style={{ backgroundColor: swatch.hex }}
              className="h-2.5 w-2.5 rounded-full"
            />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
