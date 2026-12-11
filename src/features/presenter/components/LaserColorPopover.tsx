import type { RefObject } from 'react';
import { LASER_COLOR_SWATCHES } from '../../../components/SlideStage.tsx';
import type { TranslationDict } from '../../../core/i18n/translations.ts';

export interface LaserColorPopoverProps {
  t: TranslationDict;
  anchor: { top: number; left: number };
  laserColor: string;
  popoverRef: RefObject<HTMLDivElement | null>;
  onSelectColor: (hex: string) => void;
}

export function LaserColorPopover({
  t,
  anchor,
  laserColor,
  popoverRef,
  onSelectColor,
}: LaserColorPopoverProps) {
  return (
    <div
      ref={popoverRef}
      role="menu"
      data-testid="laser-color-popover"
      aria-label={t.laserColorMenuTooltip}
      style={{ top: `${anchor.top}px`, left: `${anchor.left}px` }}
      className="fixed z-30 flex items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5"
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
            className={`inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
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
