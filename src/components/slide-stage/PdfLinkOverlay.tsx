import type { CSSProperties, RefObject } from 'react';
import type { PdfLinkAnnotation } from '../../core/pdf/types.ts';
import type { PointerTool } from '../../core/sync/types.ts';

export interface PdfLinkOverlayProps {
  pdfLinkLayerRef: RefObject<HTMLDivElement | null>;
  links: PdfLinkAnnotation[];
  pointerTool: PointerTool;
  onNavigatePage?: (targetPage: number) => void;
}

export function PdfLinkOverlay({
  pdfLinkLayerRef,
  links,
  pointerTool,
  onNavigatePage,
}: PdfLinkOverlayProps) {
  if (links.length === 0) {
    return null;
  }

  return (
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
        const style: CSSProperties = {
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
              className={`absolute block cursor-pointer rounded-[2px] transition-colors hover:outline hover:outline-1 hover:outline-[var(--tp-info-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tp-accent)] ${linkPointerClass}`}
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
              className={`absolute block cursor-pointer rounded-[2px] transition-colors hover:outline hover:outline-1 hover:outline-[var(--tp-info-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tp-accent)] ${linkPointerClass}`}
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
  );
}
