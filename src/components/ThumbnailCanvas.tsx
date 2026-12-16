import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PdfEngine } from '../core/pdf/PdfEngine.ts';
import type { CropRegion } from '../core/pdf/types.ts';

interface QueuedRenderJob {
  priority: number;
  seq: number;
  signal?: AbortSignal;
  run: () => Promise<void>;
  resolve: () => void;
  cleanupAbort?: () => void;
}

export class ThumbnailRenderQueue {
  private readonly maxConcurrency: number;
  private activeCount = 0;
  private seq = 0;
  private readonly pending: QueuedRenderJob[] = [];

  constructor(maxConcurrency = 3) {
    this.maxConcurrency = Math.max(1, Math.floor(maxConcurrency));
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  getPendingCount(): number {
    return this.pending.length;
  }

  enqueue(
    run: () => Promise<void>,
    options: { priority?: number; signal?: AbortSignal } = {},
  ): Promise<void> {
    const { priority = 0, signal } = options;
    if (signal?.aborted) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      const job: QueuedRenderJob = {
        priority: Number.isFinite(priority) ? priority : 0,
        seq: (this.seq += 1),
        signal,
        run,
        resolve,
      };

      if (signal) {
        const onAbort = () => {
          const idx = this.pending.indexOf(job);
          if (idx >= 0) {
            this.pending.splice(idx, 1);
            job.cleanupAbort?.();
            job.resolve();
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
        job.cleanupAbort = () => {
          signal.removeEventListener('abort', onAbort);
        };
      }

      // Insert maintaining ascending (priority, seq) order so visible rows run first
      let insertAt = this.pending.length;
      for (let i = 0; i < this.pending.length; i += 1) {
        const cur = this.pending[i]!;
        if (job.priority < cur.priority || (job.priority === cur.priority && job.seq < cur.seq)) {
          insertAt = i;
          break;
        }
      }
      this.pending.splice(insertAt, 0, job);
      this.drain();
    });
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift()!;
      job.cleanupAbort?.();
      if (job.signal?.aborted) {
        job.resolve();
        continue;
      }

      this.activeCount += 1;
      void Promise.resolve()
        .then(() => job.run())
        .catch(() => {
          // Individual render cancellations/errors are handled inside job.run
        })
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          job.resolve();
          this.drain();
        });
    }
  }
}

export const defaultThumbnailRenderQueue = new ThumbnailRenderQueue(3);

interface CachedThumbEntry {
  canvas: HTMLCanvasElement;
  cssWidth: number;
  cssHeight: number;
}

const MAX_THUMBNAIL_CACHE_ENTRIES = 48;
const thumbnailCache = new Map<string, CachedThumbEntry>();

function touchThumbnailCache(key: string, entry: CachedThumbEntry): void {
  const existing = thumbnailCache.get(key);
  if (existing) {
    thumbnailCache.delete(key);
    if (existing.canvas !== entry.canvas) {
      existing.canvas.width = 0;
      existing.canvas.height = 0;
    }
  }
  thumbnailCache.set(key, entry);
  while (thumbnailCache.size > MAX_THUMBNAIL_CACHE_ENTRIES) {
    const oldestKey = thumbnailCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = thumbnailCache.get(oldestKey);
    thumbnailCache.delete(oldestKey);
    if (oldest) {
      oldest.canvas.width = 0;
      oldest.canvas.height = 0;
    }
  }
}

export function clearThumbnailCache(): void {
  for (const entry of thumbnailCache.values()) {
    entry.canvas.width = 0;
    entry.canvas.height = 0;
  }
  thumbnailCache.clear();
}

export interface ThumbnailCanvasProps {
  engine: PdfEngine | null;
  deckId: string | null;
  pageNumber: number;
  cropRegion: CropRegion;
  targetWidth?: number;
  targetHeight?: number;
  renderPriority?: number;
  renderQueue?: ThumbnailRenderQueue;
  testId: string;
  ariaLabel: string;
  onClick?: () => void;
}

export function ThumbnailCanvas({
  engine,
  deckId,
  pageNumber,
  cropRegion,
  targetWidth = 320,
  targetHeight = 180,
  renderPriority = 0,
  renderQueue = defaultThumbnailRenderQueue,
  testId,
  ariaLabel,
  onClick,
}: ThumbnailCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ width: number; height: number } | null>(null);

  // Measure parent container synchronously before paint to eliminate initial double-render
  useLayoutEffect(() => {
    const parent = canvasRef.current?.parentElement;
    if (!parent) return;

    const measure = () => {
      const rect = parent.getBoundingClientRect();
      const w = Math.floor(rect.width || parent.clientWidth || 0);
      const h = Math.floor(rect.height || parent.clientHeight || 0);
      if (w > 24 && h > 24) {
        const nextW = Math.max(48, w - 4);
        const nextH = Math.max(48, h - 4);
        setBoxSize((prev) =>
          prev && prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH },
        );
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(parent);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const renderTargetWidth = boxSize ? boxSize.width : targetWidth;
  const renderTargetHeight = boxSize ? boxSize.height : targetHeight;
  const renderPriorityRef = useRef<number>(renderPriority);
  renderPriorityRef.current = renderPriority;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!engine || !deckId || !engine.isLoaded() || !canvas || pageNumber < 1) {
      return;
    }

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const cacheKey = `${deckId}|${pageNumber}|${cropRegion}|${renderTargetWidth}x${renderTargetHeight}|${dpr.toFixed(2)}`;
    const cached = thumbnailCache.get(cacheKey);
    if (cached && cached.canvas.width > 0 && cached.canvas.height > 0) {
      const ctx = canvas.getContext('2d');
      if (ctx && typeof ctx.drawImage === 'function') {
        canvas.width = cached.canvas.width;
        canvas.height = cached.canvas.height;
        canvas.style.width = `${cached.cssWidth}px`;
        canvas.style.height = `${cached.cssHeight}px`;
        canvas.style.aspectRatio = `${cached.cssWidth} / ${cached.cssHeight}`;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(cached.canvas, 0, 0);
        touchThumbnailCache(cacheKey, cached);
        return;
      }
    }

    const controller = new AbortController();

    void renderQueue.enqueue(
      async () => {
        if (controller.signal.aborted || !engine.isLoaded()) {
          return;
        }
        try {
          const res = await engine.renderPageToCanvas(pageNumber, canvas, {
            targetWidth: renderTargetWidth,
            targetHeight: renderTargetHeight,
            dpr,
            cropRegion,
            signal: controller.signal,
          });
          if (res && !controller.signal.aborted) {
            canvas.style.aspectRatio = `${res.cssWidth} / ${res.cssHeight}`;
            if (canvas.width > 0 && canvas.height > 0 && typeof document !== 'undefined') {
              const snapshot = document.createElement('canvas');
              snapshot.width = canvas.width;
              snapshot.height = canvas.height;
              const snapCtx = snapshot.getContext('2d');
              if (snapCtx && typeof snapCtx.drawImage === 'function') {
                snapCtx.drawImage(canvas, 0, 0);
                touchThumbnailCache(cacheKey, {
                  canvas: snapshot,
                  cssWidth: res.cssWidth,
                  cssHeight: res.cssHeight,
                });
              }
            }
          }
        } catch {
          // Ignore cancelled render
        }
      },
      {
        priority: renderPriorityRef.current,
        signal: controller.signal,
      },
    );

    return () => {
      controller.abort();
    };
  }, [
    engine,
    deckId,
    pageNumber,
    cropRegion,
    renderTargetWidth,
    renderTargetHeight,
    renderQueue,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!engine || !canvas) {
      return;
    }
    return () => {
      engine.releaseCanvas(canvas);
    };
  }, [engine]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={testId}
      aria-label={ariaLabel}
      onClick={onClick}
      className="block max-h-full max-w-full shrink-0 cursor-pointer border border-[var(--tp-border-hairline)]"
    />
  );
}
