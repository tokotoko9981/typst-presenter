import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlideStage } from '../../src/components/SlideStage.tsx';
import { ThumbnailCanvas } from '../../src/components/ThumbnailCanvas.tsx';
import {
  overwriteLinkedMarkdown,
  type LinkedNotesSource,
} from '../../src/core/files/NotesFileSaver.ts';
import { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import {
  StorageService,
  type StoredSessionSnapshot,
} from '../../src/core/storage/StorageService.ts';
import type { DeckNotesBundle } from '../../src/core/storage/types.ts';
import { computeRelativeZoomTransform } from '../../src/core/zoom/zoomMath.ts';

const ORIGINAL_INDEXED_DB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const ORIGINAL_GET_CONTEXT = HTMLCanvasElement.prototype.getContext;
const ORIGINAL_RESIZE_OBSERVER = globalThis.ResizeObserver;

function makeNotesBundle(deckId: string): DeckNotesBundle {
  return {
    version: 1,
    deckId,
    fileName: `${deckId}.pdf`,
    globalTargetSeconds: 900,
    lastMinutesWarning: 3,
    noteFontSizePx: 16,
    slides: {
      1: { markdown: 'hello', updatedAt: Date.now() },
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  HTMLCanvasElement.prototype.getContext = ORIGINAL_GET_CONTEXT;
  globalThis.ResizeObserver = ORIGINAL_RESIZE_OBSERVER;
  if (ORIGINAL_INDEXED_DB) {
    Object.defineProperty(globalThis, 'indexedDB', ORIGINAL_INDEXED_DB);
  } else {
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
  }
});

describe('PR-1 Data Safety & Reliability', () => {
  describe('[P0-01] PdfEngine atomic swap on loadDeck', () => {
    it('keeps existing loaded document intact when subsequent loadDeck fails (corrupt, encrypted, 0-page) and swaps atomically on success', async () => {
      const docADestroy = vi.fn(async () => {});
      const taskADestroy = vi.fn(async () => {});
      const docARender = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));

      const corruptTaskDestroy = vi.fn(async () => {});
      const encryptedTaskDestroy = vi.fn(async () => {});
      const zeroPageDocDestroy = vi.fn(async () => {});
      const zeroPageTaskDestroy = vi.fn(async () => {});

      const docBDestroy = vi.fn(async () => {});
      const taskBDestroy = vi.fn(async () => {});
      const docBRender = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));

      type Mode = 'docA' | 'corrupt' | 'encrypted' | 'zero-page' | 'docB';
      let mode: Mode = 'docA';

      const makePage = (renderFn: typeof docARender) => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 800 * scale,
          height: 450 * scale,
        }),
        render: renderFn,
        getAnnotations: async () => [],
        cleanup: vi.fn(),
      });

      const engine = new PdfEngine({
        pdfjs: {
          getDocument() {
            if (mode === 'docA') {
              return {
                promise: Promise.resolve({
                  numPages: 2,
                  getPageLabels: async () => ['A1', 'A2'],
                  getOutline: async () => null,
                  getAttachments: async () => null,
                  getPage: async () => makePage(docARender),
                  cleanup: async () => {},
                  destroy: docADestroy,
                }),
                destroy: taskADestroy,
              };
            }
            if (mode === 'corrupt') {
              return {
                promise: Promise.reject(new Error('Invalid PDF structure')),
                destroy: corruptTaskDestroy,
              };
            }
            if (mode === 'encrypted') {
              const pwErr = new Error('No password given');
              pwErr.name = 'PasswordException';
              return {
                promise: Promise.reject(pwErr),
                destroy: encryptedTaskDestroy,
              };
            }
            if (mode === 'zero-page') {
              return {
                promise: Promise.resolve({
                  numPages: 0,
                  getPageLabels: async () => [],
                  getOutline: async () => null,
                  getAttachments: async () => null,
                  getPage: async () => makePage(docARender),
                  cleanup: async () => {},
                  destroy: zeroPageDocDestroy,
                }),
                destroy: zeroPageTaskDestroy,
              };
            }
            return {
              promise: Promise.resolve({
                numPages: 3,
                getPageLabels: async () => ['B1', 'B2', 'B3'],
                getOutline: async () => null,
                getAttachments: async () => null,
                getPage: async () => makePage(docBRender),
                cleanup: async () => {},
                destroy: docBDestroy,
              }),
              destroy: taskBDestroy,
            };
          },
        } as never,
      });

      const fakeCtx = {
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn(),
      };
      HTMLCanvasElement.prototype.getContext = vi.fn(() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;

      try {
        const metaA = await engine.loadDeck(new Uint8Array([1, 2, 3]), 'deck-a.pdf');
        expect(metaA.fileName).toBe('deck-a.pdf');
        expect(engine.isLoaded()).toBe(true);

        // 1. Corrupt PDF fails without harming docA
        mode = 'corrupt';
        await expect(engine.loadDeck(new Uint8Array([4, 5, 6]), 'corrupt.pdf')).rejects.toThrow(
          'Invalid PDF structure',
        );
        expect(engine.isLoaded()).toBe(true);
        expect(engine.getDocumentMeta()?.fileName).toBe('deck-a.pdf');
        expect(docADestroy).not.toHaveBeenCalled();
        expect(taskADestroy).not.toHaveBeenCalled();
        expect(corruptTaskDestroy).toHaveBeenCalledTimes(1);

        // 2. Encrypted PDF fails without harming docA
        mode = 'encrypted';
        await expect(engine.loadDeck(new Uint8Array([7, 8, 9]), 'secret.pdf')).rejects.toThrow(
          'No password given',
        );
        expect(engine.isLoaded()).toBe(true);
        expect(engine.getDocumentMeta()?.fileName).toBe('deck-a.pdf');
        expect(docADestroy).not.toHaveBeenCalled();
        expect(encryptedTaskDestroy).toHaveBeenCalledTimes(1);

        // 3. 0-page PDF fails without harming docA
        mode = 'zero-page';
        await expect(engine.loadDeck(new Uint8Array([10, 11, 12]), 'empty.pdf')).rejects.toThrow(
          '0 pages',
        );
        expect(engine.isLoaded()).toBe(true);
        expect(engine.getDocumentMeta()?.fileName).toBe('deck-a.pdf');
        expect(docADestroy).not.toHaveBeenCalled();
        expect(zeroPageDocDestroy).toHaveBeenCalledTimes(1);
        expect(zeroPageTaskDestroy).toHaveBeenCalledTimes(1);

        // Rendering with docA still works after all failed loads
        const canvasA = document.createElement('canvas');
        const resA = await engine.renderPageToCanvas(1, canvasA, {
          targetWidth: 640,
          targetHeight: 360,
          dpr: 1,
          cropRegion: 'full',
        });
        expect(resA).not.toBeNull();
        expect(docARender).toHaveBeenCalled();

        // 4. Valid docB succeeds and tears down docA atomically
        mode = 'docB';
        const metaB = await engine.loadDeck(new Uint8Array([13, 14, 15]), 'deck-b.pdf');
        expect(metaB.fileName).toBe('deck-b.pdf');
        expect(metaB.numPages).toBe(3);
        expect(engine.getDocumentMeta()?.fileName).toBe('deck-b.pdf');
        expect(docADestroy).toHaveBeenCalledTimes(1);
        expect(taskADestroy).toHaveBeenCalledTimes(1);

        const canvasB = document.createElement('canvas');
        const resB = await engine.renderPageToCanvas(1, canvasB, {
          targetWidth: 640,
          targetHeight: 360,
          dpr: 1,
          cropRegion: 'full',
        });
        expect(resB).not.toBeNull();
        expect(docBRender).toHaveBeenCalled();
      } finally {
        await engine.destroy();
        expect(docBDestroy).toHaveBeenCalledTimes(1);
        expect(taskBDestroy).toHaveBeenCalledTimes(1);
      }
    });
  });

  describe('[P0-02] SlideStage & ThumbnailCanvas canvas release', () => {
    it('releases offscreenCanvas on SlideStage render completion, zoom detail render, and unmount', async () => {
      class MockResizeObserver {
        private cb: ResizeObserverCallback;
        constructor(cb: ResizeObserverCallback) {
          this.cb = cb;
        }
        observe(target: Element) {
          Object.defineProperty(target, 'clientWidth', { configurable: true, value: 800 });
          Object.defineProperty(target, 'clientHeight', { configurable: true, value: 450 });
          target.getBoundingClientRect = () =>
            ({
              width: 800,
              height: 450,
              top: 0,
              left: 0,
              right: 800,
              bottom: 450,
              x: 0,
              y: 0,
              toJSON: () => ({}),
            }) as DOMRect;
          this.cb([], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      }
      globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

      const fakeCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        setTransform: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      };
      HTMLCanvasElement.prototype.getContext = vi.fn(() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;

      const renderedCanvases: HTMLCanvasElement[] = [];
      const releasedCanvases: HTMLCanvasElement[] = [];

      const mockEngine = {
        isLoaded: () => true,
        renderPageToCanvas: vi.fn(
          async (
            _pageNumber: number,
            canvas: HTMLCanvasElement,
            options: { signal?: AbortSignal },
          ) => {
            renderedCanvases.push(canvas);
            if (options.signal?.aborted) return null;
            canvas.width = 640;
            canvas.height = 360;
            return { cssWidth: 640, cssHeight: 360, pixelWidth: 640, pixelHeight: 360 };
          },
        ),
        prefetchAdjacentPages: vi.fn(),
        extractPageLinks: vi.fn(async () => []),
        releaseCanvas: vi.fn((canvas: HTMLCanvasElement) => {
          releasedCanvases.push(canvas);
        }),
      } as unknown as PdfEngine;

      const { rerender, unmount } = render(
        <SlideStage
          engine={mockEngine}
          deckId="deck-1"
          pageNumber={1}
          cropRegion="full"
          curtainMode="none"
          canvasTestId="stage-canvas"
          stageTestId="stage-root"
          zoomState={{ scale: 1, panX: 0, panY: 0 }}
        />,
      );

      await waitFor(() => {
        expect(renderedCanvases.length).toBeGreaterThanOrEqual(1);
      });

      rerender(
        <SlideStage
          engine={mockEngine}
          deckId="deck-1"
          pageNumber={1}
          cropRegion="full"
          curtainMode="none"
          canvasTestId="stage-canvas"
          stageTestId="stage-root"
          zoomState={{ scale: 2, panX: 0, panY: 0 }}
        />,
      );

      await waitFor(
        () => {
          expect(renderedCanvases.length).toBeGreaterThanOrEqual(2);
          for (const c of renderedCanvases) {
            expect(releasedCanvases).toContain(c);
          }
        },
        { timeout: 2000 },
      );

      unmount();

      for (const c of renderedCanvases) {
        const count = releasedCanvases.filter((r) => r === c).length;
        expect(count).toBe(1);
      }
    });

    it('releases ThumbnailCanvas on unmount without releasing on page change', async () => {
      const releaseCanvas = vi.fn();
      const renderPageToCanvas = vi.fn(async () => ({
        cssWidth: 160,
        cssHeight: 90,
        pixelWidth: 160,
        pixelHeight: 90,
      }));
      const mockEngine = {
        isLoaded: () => true,
        renderPageToCanvas,
        releaseCanvas,
      } as unknown as PdfEngine;

      const { rerender, unmount, getByTestId } = render(
        <ThumbnailCanvas
          engine={mockEngine}
          deckId="deck-1"
          pageNumber={1}
          cropRegion="full"
          testId="thumb-1"
          ariaLabel="Slide 1"
        />,
      );

      const canvas = getByTestId('thumb-1') as HTMLCanvasElement;
      await waitFor(() => {
        expect(renderPageToCanvas).toHaveBeenCalledTimes(1);
      });

      rerender(
        <ThumbnailCanvas
          engine={mockEngine}
          deckId="deck-1"
          pageNumber={2}
          cropRegion="full"
          testId="thumb-1"
          ariaLabel="Slide 2"
        />,
      );
      await waitFor(() => {
        expect(renderPageToCanvas).toHaveBeenCalledTimes(2);
      });
      expect(releaseCanvas).not.toHaveBeenCalled();

      unmount();
      expect(releaseCanvas).toHaveBeenCalledTimes(1);
      expect(releaseCanvas).toHaveBeenCalledWith(canvas);
    });
  });

  describe('[P0-03] NotesFileSaver write failure abort & permission check', () => {
    it('calls abort() and never calls close() when writable.write() throws, preserving original error', async () => {
      const writeErr = new Error('Disk full');
      const abort = vi.fn(async () => {
        throw new Error('Abort secondary failure');
      });
      const close = vi.fn(async () => {});
      const write = vi.fn(async () => {
        throw writeErr;
      });

      const source: LinkedNotesSource = {
        kind: 'fs-handle',
        fileName: 'notes.md',
        format: 'md',
        isMarpOrSlidev: false,
        handle: {
          name: 'notes.md',
          getFile: vi.fn(),
          queryPermission: vi.fn(async () => 'granted' as const),
          createWritable: vi.fn(async () => ({ write, close, abort })),
        },
      };

      await expect(overwriteLinkedMarkdown(source, '# Notes')).rejects.toThrow('Disk full');
      expect(write).toHaveBeenCalledWith('# Notes');
      expect(abort).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
    });

    it('calls close() and never calls abort() when writable.write() succeeds', async () => {
      const abort = vi.fn(async () => {});
      const close = vi.fn(async () => {});
      const write = vi.fn(async () => {});

      const source: LinkedNotesSource = {
        kind: 'fs-handle',
        fileName: 'notes.md',
        format: 'md',
        isMarpOrSlidev: false,
        handle: {
          name: 'notes.md',
          getFile: vi.fn(),
          queryPermission: vi.fn(async () => 'granted' as const),
          createWritable: vi.fn(async () => ({ write, close, abort })),
        },
      };

      await overwriteLinkedMarkdown(source, '# Updated');
      expect(write).toHaveBeenCalledWith('# Updated');
      expect(close).toHaveBeenCalledTimes(1);
      expect(abort).not.toHaveBeenCalled();
    });

    it('throws immediately without createWritable when queryPermission is not granted and requestPermission is absent', async () => {
      const createWritable = vi.fn();
      const source: LinkedNotesSource = {
        kind: 'fs-handle',
        fileName: 'notes.md',
        format: 'md',
        isMarpOrSlidev: false,
        handle: {
          name: 'notes.md',
          getFile: vi.fn(),
          queryPermission: vi.fn(async () => 'prompt' as const),
          createWritable,
        },
      };

      await expect(overwriteLinkedMarkdown(source, '# Blocked')).rejects.toThrow(
        'Write permission denied',
      );
      expect(createWritable).not.toHaveBeenCalled();
    });
  });

  describe('[P0-04 前半] StorageService tx.onabort and openDb retry', () => {
    it('settles saveNotes, savePrefs, and saveSessionSnapshot when tx.onabort fires', async () => {
      const abortedTx = () => {
        const tx: {
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          objectStore: () => {
            put: () => void;
            get: () => {
              result: unknown;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            };
          };
        } = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            put: () => {
              queueMicrotask(() => tx.onabort?.());
            },
            get: () => {
              const req = {
                result: undefined,
                onsuccess: null as (() => void) | null,
                onerror: null as (() => void) | null,
              };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
          }),
        };
        return tx;
      };

      const fakeDb = {
        objectStoreNames: { contains: () => true },
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => abortedTx()),
        close: vi.fn(),
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
      };

      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: {
          open: vi.fn(() => {
            const req: {
              result: unknown;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
              onblocked: (() => void) | null;
              onupgradeneeded: (() => void) | null;
            } = {
              result: fakeDb,
              onsuccess: null,
              onerror: null,
              onblocked: null,
              onupgradeneeded: null,
            };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          }),
        },
      });

      const service = new StorageService();
      const notesBundle = makeNotesBundle('d1');
      const snapshot: StoredSessionSnapshot = {
        sessionId: 's1',
        deckId: 'd1',
        fileName: 'deck.pdf',
        currentPage: 1,
        totalPages: 5,
        cropMode: 'full',
        swapSplitHalves: false,
        curtainMode: 'none',
        frozen: false,
        updatedAt: Date.now(),
      };

      await expect(service.saveNotes(notesBundle)).resolves.toBeUndefined();
      await expect(service.savePrefs({ noteFontSizePx: 20 })).resolves.toMatchObject({
        noteFontSizePx: 20,
      });
      await expect(service.saveSessionSnapshot(snapshot)).resolves.toBeUndefined();
    });

    it('resets dbPromise after openDb error/blocked/throw and retries on subsequent call', async () => {
      let attempt = 0;
      const putSpy = vi.fn();

      const fakeDb = {
        objectStoreNames: { contains: () => true },
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => {
          const tx = {
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
            objectStore: () => ({
              put: (...args: unknown[]) => {
                putSpy(...args);
                queueMicrotask(() => tx.oncomplete?.());
              },
            }),
          };
          return tx;
        }),
        close: vi.fn(),
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
      };

      const openSpy = vi.fn(() => {
        attempt += 1;
        if (attempt === 1) {
          throw new Error('Sync open failure');
        }
        const req = {
          result: fakeDb,
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onblocked: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
        };
        if (attempt === 2) {
          queueMicrotask(() => req.onerror?.());
        } else if (attempt === 3) {
          queueMicrotask(() => req.onblocked?.());
        } else {
          queueMicrotask(() => req.onsuccess?.());
        }
        return req;
      });

      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: { open: openSpy },
      });

      const service = new StorageService();
      const bundle = makeNotesBundle('d-retry');

      await service.saveNotes(bundle);
      await service.saveNotes(bundle);
      await service.saveNotes(bundle);
      expect(putSpy).not.toHaveBeenCalled();

      await service.saveNotes(bundle);
      expect(openSpy).toHaveBeenCalledTimes(4);
      expect(putSpy).toHaveBeenCalledTimes(1);
    });

    it('closes leaked DB on delayed onsuccess after onblocked without clobbering newer openDb', async () => {
      const staleClose = vi.fn();
      const freshClose = vi.fn();
      const putSpy = vi.fn();

      const staleDb = {
        objectStoreNames: { contains: () => true },
        createObjectStore: vi.fn(),
        transaction: vi.fn(),
        close: staleClose,
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
      };
      const freshDb = {
        objectStoreNames: { contains: () => true },
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => {
          const tx = {
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
            objectStore: () => ({
              put: (...args: unknown[]) => {
                putSpy(...args);
                queueMicrotask(() => tx.oncomplete?.());
              },
            }),
          };
          return tx;
        }),
        close: freshClose,
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
      };

      type ReqLike = {
        result: unknown;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
        onupgradeneeded: (() => void) | null;
      };
      const reqs: ReqLike[] = [];
      const openSpy = vi.fn(() => {
        const idx = reqs.length;
        const req: ReqLike = {
          result: idx === 0 ? staleDb : freshDb,
          onsuccess: null,
          onerror: null,
          onblocked: null,
          onupgradeneeded: null,
        };
        reqs.push(req);
        if (idx === 0) {
          queueMicrotask(() => req.onblocked?.());
        } else {
          queueMicrotask(() => req.onsuccess?.());
        }
        return req;
      });

      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: { open: openSpy },
      });

      const service = new StorageService();
      const bundle = makeNotesBundle('d-race');

      // 1st attempt is blocked
      await service.saveNotes(bundle);
      // 2nd attempt opens freshDb
      await service.saveNotes(bundle);
      expect(putSpy).toHaveBeenCalledTimes(1);

      // Delayed onsuccess/onerror from 1st blocked request must close staleDb and NOT clear freshDb
      reqs[0]?.onsuccess?.();
      reqs[0]?.onerror?.();
      expect(staleClose).toHaveBeenCalledTimes(1);
      expect(freshClose).not.toHaveBeenCalled();

      // 3rd call reuses freshDb without re-opening
      await service.saveNotes(bundle);
      expect(openSpy).toHaveBeenCalledTimes(2);
      expect(putSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('[H-06] Finite guards in zoomMath and SlideStage overlay', () => {
    it('returns finite RelativeZoomTransform for NaN, Infinity, 0, and negative scales', () => {
      const badCases = [
        {
          live: { scale: Number.NaN, panX: Number.NaN, panY: Number.POSITIVE_INFINITY },
          rendered: { scale: 1, panX: 0, panY: 0 },
        },
        {
          live: { scale: 2, panX: 0.25, panY: -0.25 },
          rendered: { scale: 0, panX: Number.NEGATIVE_INFINITY, panY: Number.NaN },
        },
        {
          live: { scale: -3, panX: Number.POSITIVE_INFINITY, panY: Number.NEGATIVE_INFINITY },
          rendered: { scale: -1, panX: 0.5, panY: 0.5 },
        },
        {
          live: { scale: Number.POSITIVE_INFINITY, panX: 1, panY: 1 },
          rendered: { scale: Number.MIN_VALUE, panX: 1e308, panY: -1e308 },
        },
      ];

      for (const { live, rendered } of badCases) {
        const res = computeRelativeZoomTransform(live, rendered);
        expect(Number.isFinite(res.relScale)).toBe(true);
        expect(res.relScale).toBeGreaterThan(0);
        expect(Number.isFinite(res.deltaPanX)).toBe(true);
        expect(Number.isFinite(res.deltaPanY)).toBe(true);
        expect(typeof res.isExact).toBe('boolean');
      }
    });

    it('does not throw TypeError in createRadialGradient when SlideStage receives NaN/Infinity spotlight or laser values', async () => {
      const gradientCalls: number[][] = [];
      const strictCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        setTransform: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        createRadialGradient: vi.fn(
          (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
            const args = [x0, y0, r0, x1, y1, r1];
            if (args.some((n) => !Number.isFinite(n))) {
              throw new TypeError('Failed to execute createRadialGradient: non-finite value');
            }
            gradientCalls.push(args);
            return { addColorStop: vi.fn() };
          },
        ),
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      };
      HTMLCanvasElement.prototype.getContext = vi.fn(() => strictCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;

      expect(() => {
        render(
          <SlideStage
            engine={null}
            deckId="deck-1"
            pageNumber={1}
            cropRegion="full"
            curtainMode="none"
            canvasTestId="stage-nan-canvas"
            stageTestId="stage-nan-root"
            spotlightPoint={{ x: Number.NaN, y: Number.POSITIVE_INFINITY }}
            spotlightRadius={Number.NaN}
            laserPoint={{ x: Number.NEGATIVE_INFINITY, y: Number.NaN }}
          />,
        );
      }).not.toThrow();

      await act(async () => {
        await Promise.resolve();
      });

      expect(gradientCalls.length).toBeGreaterThanOrEqual(2);
      for (const args of gradientCalls) {
        expect(args.every((n) => Number.isFinite(n))).toBe(true);
      }
    });

    it('sanitizes non-finite panX/panY in SlideStage zoom CSS transform', () => {
      const { getByTestId } = render(
        <SlideStage
          engine={null}
          deckId="deck-1"
          pageNumber={1}
          cropRegion="full"
          curtainMode="none"
          canvasTestId="stage-zoom-nan-canvas"
          stageTestId="stage-zoom-nan-root"
          zoomState={{ scale: 2, panX: Number.NaN, panY: Number.POSITIVE_INFINITY }}
        />,
      );

      const zoomLayer = getByTestId('slide-zoom-layer');
      expect(zoomLayer.style.transform).not.toContain('NaN');
      expect(zoomLayer.style.transform).not.toContain('Infinity');
      expect(zoomLayer.getAttribute('data-zoom-pan-x')).toBe('0.000');
      expect(zoomLayer.getAttribute('data-zoom-pan-y')).toBe('0.000');
    });
  });
});
