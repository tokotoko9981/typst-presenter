import { useMemo } from 'react';
import { getQrMatrix } from '../core/qr/qrSvg.ts';

export interface QrCodeSvgProps {
  value: string;
  className?: string;
  'aria-label'?: string;
}

/**
 * Renders a QR code directly as a React `<svg>` element from `getQrMatrix`
 * without using `dangerouslySetInnerHTML`.
 */
export function QrCodeSvg({ value, className, 'aria-label': ariaLabel }: QrCodeSvgProps) {
  const { size, pathData } = useMemo(() => {
    const matrix = getQrMatrix(value);
    const dim = matrix.length;
    if (dim === 0) {
      return { size: 0, pathData: '' };
    }
    const segments: string[] = [];
    for (let y = 0; y < dim; y += 1) {
      const row = matrix[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x += 1) {
        if (row[x]) {
          segments.push(`M${x} ${y}h1v1h-1z`);
        }
      }
    }
    return { size: dim, pathData: segments.join('') };
  }, [value]);

  if (size === 0 || pathData.length === 0) {
    return null;
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={ariaLabel ?? `QR code for ${value}`}
      className={className}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={pathData} fill="#0f172a" />
    </svg>
  );
}
