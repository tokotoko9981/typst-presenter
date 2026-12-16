import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { useRef, type ChangeEvent, type DragEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileWatchService } from '../../src/core/files/FileWatchService.ts';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import { DEFAULT_PREFS, storageService } from '../../src/core/storage/StorageService.ts';
import type { StoredDeckRecord } from '../../src/core/storage/types.ts';
import { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import type { InkStroke, SyncMessage } from '../../src/core/sync/types.ts';
import { AudienceView } from '../../src/features/audience/AudienceView.tsx';
import {
  useDeckLoader,
  type DeckLoaderBridge,
} from '../../src/features/presenter/hooks/useDeckLoader.ts';

vi.mock('../../src/components/SlideStage.tsx', () => ({
  SlideStage: (props: {
    deckId: string | null;
    pageNumber: number;
    strokes?: InkStroke[];
  }) => (
    <div
      data-testid="mock-slide-stage"
      data-deck-id={props.deckId ?? ''}
      data-page-number={String(props.pageNumber)}
      data-stroke-ids={(props.strokes ?? []).map((s) => `${s.id}:${s.points.length}`).join(',')}
    />
  ),
}));

function makeLoadedMeta(deckId: string, fileName = `${deckId}.pdf`, numPages = 4): LoadedDeckMeta {
  return {
    deckId,
    fileName,
    byteLength: 16,
    numPages,
    pageLabels: null,
    firstPageAspectRatio: 16 / 9,
    suggestedCropMode: 'full',
    outline: [],
    extractedNotes: {},
  };
}

function makeStoredDeck(deckId: string, fileName = `${deckId}.pdf`): StoredDeckRecord {
  return {
    deckId,
    fileName,
    byteLength: 8,
    bytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]).buffer,
    lastOpenedAt: Date.now(),
    currentPage: 1,
    cropMode: 'full',
    swapSplitHalves: false,
    splitBannerDismissed: false,
  };
}

function makeStroke(id: string, page: number, pointCount = 2): InkStroke {
  return {
    id,
    page,
    color: '#ef4444',
    width: 3,
    points: Array.from({ length: pointCount }, (_, i) => ({ x: i * 0.1, y: i * 0.1 })),
  };
}

function makeBridge(overrides: Partial<DeckLoaderBridge> = {}): DeckLoaderBridge {
  return {
    t: TRANSLATIONS.en,
    frozen: false,
    strokesByPage: {},
    shareNotesByPageLabel: false,
    notesBundleRef: { current: null },
    postSync: vi.fn(),
    broadcastStateSnapshot: vi.fn(),
    restoreTimerPrefs: vi.fn(),
    restoreAnnotationPrefs: vi.fn(),
    restoreNotesPrefs: vi.fn(),
    restorePaneSplitRatio: vi.fn(),
    applyCountdownMinutes: vi.fn(),
    applyLastMinutesWarning: vi.fn(),
    resetTimer: vi.fn(),
    onNavigateSlideTimer: vi.fn(),
    resetRehearsalTracker: vi.fn(),
    resetZoomLocal: vi.fn(),
    handleResetZoom: vi.fn(),
    setStrokesByPage: vi.fn(),
    setQrOverlay: vi.fn(),
    setNotesBundle: vi.fn(),
    setNoteFontSizePx: vi.fn(),
    setIsEditingNotes: vi.fn(),
    clearLinkedNotesSource: vi.fn(),
    applySidecarContent: vi.fn(async () => ({
      version: 1 as const,
      deckId: 'stub',
      fileName: 'stub.pdf',
      globalTargetSeconds: 900,
      lastMinutesWarning: 3,
      noteFontSizePx: 16,
      slides: {},
    })),
    handleSidecarFile: vi.fn(async () => {}),
    setExportMenuOpen: vi.fn(),
    closeAllModals: vi.fn(),
    setInfoMessage: vi.fn(),
    setErrorMessage: vi.fn(),
    ...overrides,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('PR-2 Sync & Deck Lifecycle (Worker A)', () => {
  beforeEach(() => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'listDecks').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSessionSnapshot').mockResolvedValue(null);
    vi.spyOn(storageService, 'getDeck').mockResolvedValue(null);
    vi.spyOn(storageService, 'getMostRecentDeck').mockResolvedValue(null);
    vi.spyOn(storageService, 'saveDeck').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'savePrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'getNotes').mockResolvedValue(null);
    vi.spyOn(storageService, 'saveNotes').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'updateDeckState').mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('[H-01] AudienceView sync, stroke filtering, race prevention & error state', () => {
    function captureSyncBridge() {
      let handler: ((msg: SyncMessage) => void) | null = null;
      vi.spyOn(SyncBridge.prototype, 'start').mockImplementation(() => {});
      vi.spyOn(SyncBridge.prototype, 'destroy').mockImplementation(() => {});
      vi.spyOn(SyncBridge.prototype, 'onMessage').mockImplementation((cb) => {
        handler = cb;
        return () => {
          if (handler === cb) handler = null;
        };
      });
      return {
        emit(msg: SyncMessage) {
          if (!handler) throw new Error('SyncBridge listener not registered');
          handler(msg);
        },
      };
    }

    it('applies STROKE_ADD/UPDATE/UNDO/CLEAR only when unfrozen and matching displayedPageRef after navigation', async () => {
      const bridge = captureSyncBridge();
      vi.spyOn(storageService, 'getDeck').mockResolvedValue(makeStoredDeck('deck-1'));
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockResolvedValue(makeLoadedMeta('deck-1', 'deck-1.pdf', 4));
      vi.spyOn(PdfEngine.prototype, 'isLoaded').mockReturnValue(true);

      const { getByTestId } = render(<AudienceView />);

      act(() => {
        bridge.emit({
          type: 'DECK_READY',
          deckId: 'deck-1',
          fileName: 'deck-1.pdf',
          byteLength: 8,
        });
      });

      await waitFor(() => {
        expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '1');
      });

      // Navigate from page 1 -> page 2
      act(() => {
        bridge.emit({ type: 'NAVIGATE', page: 2, strokesForPage: [] });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '2');

      // Matching page (page 2): STROKE_ADD & STROKE_UPDATE reflect immediately
      act(() => {
        bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('s2-a', 2, 2) });
        bridge.emit({ type: 'STROKE_UPDATE', stroke: makeStroke('s2-a', 2, 5) });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-a:5');

      // Non-matching page (page 1 & page 3): ADD/UPDATE/UNDO/CLEAR must NOT overwrite displayed page 2 strokes
      act(() => {
        bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('s1-a', 1, 2) });
        bridge.emit({ type: 'STROKE_UPDATE', stroke: makeStroke('s1-a', 1, 4) });
        bridge.emit({ type: 'STROKE_UNDO', page: 1 });
        bridge.emit({ type: 'STROKE_CLEAR', page: 3 });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-a:5');

      // Freeze audience on page 2: STROKE_ADD/UPDATE/UNDO/CLEAR on page 2 must NOT mutate displayed strokes while frozen
      act(() => {
        bridge.emit({ type: 'FREEZE', frozen: true });
        bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('s2-b', 2, 3) });
        bridge.emit({ type: 'STROKE_UPDATE', stroke: makeStroke('s2-b', 2, 6) });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-a:5');

      act(() => {
        bridge.emit({ type: 'STROKE_UNDO', page: 2 });
        bridge.emit({ type: 'STROKE_CLEAR', page: 2 });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-a:5');

      // Unfreeze: displayed strokes catch up to latest page 2 state (cleared)
      act(() => {
        bridge.emit({ type: 'FREEZE', frozen: false });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', '');

      // Unfrozen page 2: ADD -> ADD -> UNDO -> CLEAR work accurately
      act(() => {
        bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('s2-c', 2, 2) });
        bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('s2-d', 2, 2) });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-c:2,s2-d:2');

      act(() => {
        bridge.emit({ type: 'STROKE_UNDO', page: 2 });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 's2-c:2');

      act(() => {
        bridge.emit({ type: 'STROKE_CLEAR', page: 2 });
      });
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', '');
    });

    it('prevents ping-pong race when consecutive distinct deckIds arrive out of order', async () => {
      const bridge = captureSyncBridge();
      const deckADeferred = createDeferred<StoredDeckRecord | null>();
      const deckBDeferred = createDeferred<StoredDeckRecord | null>();

      vi.spyOn(storageService, 'getDeck').mockImplementation((id) => {
        if (id === 'deck-A') return deckADeferred.promise;
        if (id === 'deck-B') return deckBDeferred.promise;
        return Promise.resolve(null);
      });

      const loadDeckSpy = vi
        .spyOn(PdfEngine.prototype, 'loadDeck')
        .mockImplementation(async (_bytes, fileName) =>
          makeLoadedMeta(fileName.replace('.pdf', ''), fileName, 3),
        );

      const { getByTestId } = render(<AudienceView />);

      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-A', fileName: 'deck-A.pdf', byteLength: 8 });
      });
      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-B', fileName: 'deck-B.pdf', byteLength: 8 });
      });

      // Deck B completes first
      await act(async () => {
        deckBDeferred.resolve(makeStoredDeck('deck-B'));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-B-/);
      });

      // Stale Deck A resolves late: must NOT call loadDeck or overwrite deck-B
      await act(async () => {
        deckADeferred.resolve(makeStoredDeck('deck-A'));
        await Promise.resolve();
      });

      expect(loadDeckSpy).toHaveBeenCalledTimes(1);
      expect(loadDeckSpy).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'deck-B.pdf', { skipMetadataExtraction: true, precomputedDeckId: 'deck-B' });
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-B-/);
    });

    it('re-issues engine.loadDeck when deck-A re-arrives while deck-B is still in flight (no stale fast-path return)', async () => {
      const bridge = captureSyncBridge();
      const deckBLoadDeferred = createDeferred<LoadedDeckMeta>();
      let loadCall = 0;

      vi.spyOn(storageService, 'getDeck').mockImplementation(async (id) => {
        if (id === 'deck-A') return makeStoredDeck('deck-A');
        if (id === 'deck-B') return makeStoredDeck('deck-B');
        return null;
      });

      const loadDeckSpy = vi
        .spyOn(PdfEngine.prototype, 'loadDeck')
        .mockImplementation((_bytes, fileName) => {
          loadCall += 1;
          if (fileName === 'deck-B.pdf') {
            return deckBLoadDeferred.promise;
          }
          return Promise.resolve(makeLoadedMeta('deck-A', 'deck-A.pdf', 3));
        });
      vi.spyOn(PdfEngine.prototype, 'isLoaded').mockReturnValue(true);

      const { getByTestId } = render(<AudienceView />);

      // 1. Load deck-A to completion
      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-A', fileName: 'deck-A.pdf', byteLength: 8 });
      });
      await waitFor(() => {
        expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-A-/);
      });
      expect(loadDeckSpy).toHaveBeenCalledTimes(1);

      // 2. Start loading deck-B (in-flight inside engine.loadDeck)
      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-B', fileName: 'deck-B.pdf', byteLength: 8 });
      });
      await waitFor(() => {
        expect(loadDeckSpy).toHaveBeenCalledTimes(2);
      });
      expect(loadDeckSpy).toHaveBeenNthCalledWith(2, expect.any(ArrayBuffer), 'deck-B.pdf', { skipMetadataExtraction: true, precomputedDeckId: 'deck-B' });

      // 3. deck-A re-arrives before deck-B completes -> must NOT fast-path return; must re-issue loadDeck for deck-A
      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-A', fileName: 'deck-A.pdf', byteLength: 8 });
      });
      await waitFor(() => {
        expect(loadDeckSpy).toHaveBeenCalledTimes(3);
      });
      expect(loadDeckSpy).toHaveBeenNthCalledWith(3, expect.any(ArrayBuffer), 'deck-A.pdf', { skipMetadataExtraction: true, precomputedDeckId: 'deck-A' });

      // 4. Late deck-B resolution must be ignored
      await act(async () => {
        deckBLoadDeferred.resolve(makeLoadedMeta('deck-B', 'deck-B.pdf', 4));
        await Promise.resolve();
      });
      expect(loadCall).toBe(3);
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-A-/);
    });

    it('shows DESIGN.md-compliant error state after 8 failed retries and clears it on next load or deck close', async () => {
      vi.useFakeTimers();
      const bridge = captureSyncBridge();
      const getDeckSpy = vi.spyOn(storageService, 'getDeck').mockResolvedValue(null);
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockResolvedValue(makeLoadedMeta('deck-ok'));

      const { queryByTestId, getByTestId } = render(<AudienceView />);

      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-missing', fileName: 'missing.pdf', byteLength: 8 });
      });

      // Advance through all 7 retry sleeps (8 total attempts)
      for (let i = 0; i < 8; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(85);
        });
      }

      expect(getDeckSpy).toHaveBeenCalledTimes(8);
      const alertEl = getByTestId('audience-load-error');
      expect(alertEl).toHaveAttribute('role', 'alert');
      expect(alertEl.className).not.toMatch(/slate-/);
      expect(alertEl.textContent).not.toMatch(/[\u{1F300}-\u{1FAFF}\u26A0\u274C]/u);

      // Starting a new valid deck load clears the error immediately and loads the slide
      getDeckSpy.mockResolvedValue(makeStoredDeck('deck-ok'));
      await act(async () => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-ok', fileName: 'deck-ok.pdf', byteLength: 8 });
        await Promise.resolve();
      });

      expect(queryByTestId('audience-load-error')).toBeNull();
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-ok-/);

      // Trigger another 8-retry failure, then verify STATE_SNAPSHOT(deckId: null) clears audience-load-error
      getDeckSpy.mockResolvedValue(null);
      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-missing-2', fileName: 'missing2.pdf', byteLength: 8 });
      });
      for (let i = 0; i < 8; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(85);
        });
      }
      expect(getByTestId('audience-load-error')).toBeInTheDocument();

      act(() => {
        bridge.emit({
          type: 'STATE_SNAPSHOT',
          deckId: null,
          fileName: null,
          currentPage: 1,
          totalPages: 0,
          cropMode: 'full',
          swapSplitHalves: false,
          curtainMode: 'none',
          frozen: false,
          inkVisible: true,
          strokesForPage: [],
          pointerTool: 'none',
          laserPoint: null,
          spotlightPoint: null,
          spotlightRadius: 0.16,
        });
      });
      expect(queryByTestId('audience-load-error')).toBeNull();
    });

    it('calls engine.destroy() on STATE_SNAPSHOT with deckId: null and on unmount', async () => {
      const bridge = captureSyncBridge();
      const destroySpy = vi.spyOn(PdfEngine.prototype, 'destroy').mockResolvedValue(undefined);
      vi.spyOn(storageService, 'getDeck').mockResolvedValue(makeStoredDeck('deck-1'));
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockResolvedValue(makeLoadedMeta('deck-1'));

      const { getByTestId, queryByTestId, unmount } = render(<AudienceView />);

      act(() => {
        bridge.emit({ type: 'DECK_READY', deckId: 'deck-1', fileName: 'deck-1.pdf', byteLength: 8 });
      });
      await waitFor(() => {
        expect(getByTestId('mock-slide-stage')).toBeInTheDocument();
      });

      // Close deck via STATE_SNAPSHOT deckId: null
      act(() => {
        bridge.emit({
          type: 'STATE_SNAPSHOT',
          deckId: null,
          fileName: null,
          currentPage: 1,
          totalPages: 0,
          cropMode: 'full',
          swapSplitHalves: false,
          curtainMode: 'none',
          frozen: false,
          inkVisible: true,
          strokesForPage: [],
          pointerTool: 'none',
          laserPoint: null,
          spotlightPoint: null,
          spotlightRadius: 0.16,
        });
      });

      expect(queryByTestId('mock-slide-stage')).toBeNull();
      expect(destroySpy).toHaveBeenCalledTimes(1);

      unmount();
      expect(destroySpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('[H-04 & M-02] useDeckLoader race guards, error handling, watch cleanup & StrictMode lifecycle', () => {
    it('suppresses stale error banner and stale DECK_READY when a newer deck operation overtakes an in-flight load', async () => {
      const bridge = makeBridge();
      const firstLoad = createDeferred<LoadedDeckMeta>();
      const secondLoad = createDeferred<LoadedDeckMeta>();

      let loadCall = 0;
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockImplementation(() => {
        loadCall += 1;
        return loadCall === 1 ? firstLoad.promise : secondLoad.promise;
      });

      const { result } = renderHook(() => {
        const ref = useRef<DeckLoaderBridge | null>(bridge);
        ref.current = bridge;
        return useDeckLoader(ref);
      });

      const makeFileEvent = (name: string) =>
        ({
          target: {
            files: [
              {
                name,
                size: 8,
                arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
              },
            ],
            value: 'fake',
          },
        }) as unknown as ChangeEvent<HTMLInputElement>;

      // Start first load (will be superseded and reject)
      let p1!: Promise<void>;
      act(() => {
        p1 = result.current.handlePdfFileChange(makeFileEvent('stale.pdf'));
      });

      // Start second load while first is still in flight
      let p2!: Promise<void>;
      act(() => {
        p2 = result.current.handlePdfFileChange(makeFileEvent('fresh.pdf'));
      });

      await act(async () => {
        secondLoad.resolve(makeLoadedMeta('deck-fresh', 'fresh.pdf', 3));
        await p2;
      });

      // Reject superseded first load -> must NOT call setErrorMessage with stale error or post stale DECK_READY
      await act(async () => {
        firstLoad.reject(new Error('PdfEngine: loadDeck aborted or superseded.'));
        await p1;
      });

      const errorCalls = vi.mocked(bridge.setErrorMessage).mock.calls.map(([arg]) => arg).filter(Boolean);
      expect(errorCalls).toEqual([]);

      const deckReadyCalls = vi
        .mocked(bridge.postSync)
        .mock.calls.map(([msg]) => msg)
        .filter((m) => m.type === 'DECK_READY');
      expect(deckReadyCalls).toHaveLength(1);
      expect(deckReadyCalls[0]).toMatchObject({ type: 'DECK_READY', deckId: 'deck-fresh' });
      expect(result.current.meta?.deckId).toBe('deck-fresh');
    });

    it('suppresses stale DECK_READY when handleCloseDeck overtakes handleOpenRecentDeck mid-await', async () => {
      const bridge = makeBridge();
      const updateDeckStateDeferred = createDeferred<void>();

      vi.spyOn(storageService, 'getDeck').mockResolvedValue(makeStoredDeck('recent-1'));
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockResolvedValue(makeLoadedMeta('recent-1'));
      vi.spyOn(storageService, 'updateDeckState').mockImplementation(
        () => updateDeckStateDeferred.promise,
      );

      const { result } = renderHook(() => {
        const ref = useRef<DeckLoaderBridge | null>(bridge);
        ref.current = bridge;
        return useDeckLoader(ref);
      });

      let openPromise!: Promise<void>;
      act(() => {
        openPromise = result.current.handleOpenRecentDeck('recent-1');
      });

      await waitFor(() => {
        expect(storageService.updateDeckState).toHaveBeenCalledTimes(1);
      });

      // Close deck before updateDeckState resolves
      await act(async () => {
        await result.current.handleCloseDeck();
      });

      // Resolve updateDeckState late -> must bail out before postSync(DECK_READY)
      await act(async () => {
        updateDeckStateDeferred.resolve();
        await openPromise;
      });

      expect(bridge.postSync).not.toHaveBeenCalled();
      expect(result.current.meta).toBeNull();
    });

    it('suppresses stale error banner and stale DECK_READY when hotReloadPdfBytes is overtaken by a newer operation', async () => {
      const bridge = makeBridge();
      const hotReloadLoad = createDeferred<LoadedDeckMeta>();
      let loadCall = 0;

      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockImplementation((_bytes, fileName) => {
        loadCall += 1;
        if (loadCall === 1) {
          return Promise.resolve(makeLoadedMeta('watched-v1', fileName, 3));
        }
        return hotReloadLoad.promise;
      });

      let watchCallback!: (bytes: ArrayBuffer, fileName: string) => Promise<void>;
      vi.spyOn(FileWatchService.prototype, 'watchPdf').mockImplementation(
        async (_handle, onUpdate) => {
          watchCallback = onUpdate as (bytes: ArrayBuffer, fileName: string) => Promise<void>;
          await watchCallback(new Uint8Array([1, 2, 3]).buffer, 'watched.pdf');
        },
      );

      const origPicker = (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
      (window as { showOpenFilePicker?: unknown }).showOpenFilePicker = vi.fn(async () => [
        {
          name: 'watched.pdf',
          getFile: async () => ({
            lastModified: 1,
            size: 3,
            arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
            text: async () => '',
          }),
        },
      ]);

      try {
        const { result } = renderHook(() => {
          const ref = useRef<DeckLoaderBridge | null>(bridge);
          ref.current = bridge;
          return useDeckLoader(ref);
        });

        // 1. Initial watched load succeeds
        await act(async () => {
          await result.current.handleToggleWatchPdf();
        });
        vi.mocked(bridge.postSync).mockClear();
        vi.mocked(bridge.broadcastStateSnapshot).mockClear();
        vi.mocked(bridge.setErrorMessage).mockClear();

        // 2. Trigger hotReloadPdfBytes via watch callback (deferred mid-loadDeck)
        let hotReloadPromise!: Promise<void>;
        act(() => {
          hotReloadPromise = watchCallback(new Uint8Array([4, 5, 6]).buffer, 'watched.pdf');
        });
        await waitFor(() => {
          expect(loadCall).toBe(2);
        });

        // 3. Overtake with handleCloseDeck before hotReload finishes
        await act(async () => {
          await result.current.handleCloseDeck();
        });

        // 4. Superseded hotReload rejects -> must NOT set error banner or emit stale DECK_READY
        await act(async () => {
          hotReloadLoad.reject(new Error('PdfEngine: loadDeck aborted or superseded.'));
          await hotReloadPromise;
        });

        const nonNullErrors = vi
          .mocked(bridge.setErrorMessage)
          .mock.calls.map(([arg]) => arg)
          .filter(Boolean);
        expect(nonNullErrors).toEqual([]);
        expect(bridge.postSync).not.toHaveBeenCalled();
        expect(bridge.broadcastStateSnapshot).not.toHaveBeenCalled();
        expect(result.current.meta).toBeNull();
      } finally {
        if (origPicker === undefined) {
          delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
        } else {
          (window as { showOpenFilePicker?: unknown }).showOpenFilePicker = origPicker;
        }
      }
    });

    it('catches file.arrayBuffer() and sidecarFile.text() rejections in handlePdfFileChange and handleDrop', async () => {
      const bridge = makeBridge();
      const { result } = renderHook(() => {
        const ref = useRef<DeckLoaderBridge | null>(bridge);
        ref.current = bridge;
        return useDeckLoader(ref);
      });

      // 1. handlePdfFileChange arrayBuffer() rejection
      const failingInputEvent = {
        target: {
          files: [
            {
              name: 'broken.pdf',
              size: 10,
              arrayBuffer: async () => {
                throw new Error('Disk read error');
              },
            },
          ],
          value: 'x',
        },
      } as unknown as ChangeEvent<HTMLInputElement>;

      await act(async () => {
        await expect(result.current.handlePdfFileChange(failingInputEvent)).resolves.toBeUndefined();
      });
      expect(bridge.setErrorMessage).toHaveBeenLastCalledWith(
        expect.stringContaining('Failed to read PDF file "broken.pdf" (Disk read error)'),
      );

      // 2. handleDrop pdfFile.arrayBuffer() rejection
      const failingDropPdf = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        dataTransfer: {
          files: [
            {
              name: 'drop-broken.pdf',
              type: 'application/pdf',
              size: 10,
              arrayBuffer: async () => {
                throw new Error('Permission denied');
              },
            },
          ],
        },
      } as unknown as DragEvent<HTMLElement>;

      await act(async () => {
        await expect(result.current.handleDrop(failingDropPdf)).resolves.toBeUndefined();
      });
      expect(bridge.setErrorMessage).toHaveBeenLastCalledWith(
        expect.stringContaining('Failed to read PDF file "drop-broken.pdf" (Permission denied)'),
      );

      // 3. handleDrop sidecarFile.text() rejection
      const failingDropSidecar = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        dataTransfer: {
          files: [
            {
              name: 'ok.pdf',
              type: 'application/pdf',
              size: 10,
              arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
            },
            {
              name: 'bad-notes.md',
              type: 'text/markdown',
              size: 10,
              text: async () => {
                throw new Error('Encoding error');
              },
            },
          ],
        },
      } as unknown as DragEvent<HTMLElement>;

      await act(async () => {
        await expect(result.current.handleDrop(failingDropSidecar)).resolves.toBeUndefined();
      });
      expect(bridge.setErrorMessage).toHaveBeenLastCalledWith(
        expect.stringContaining('Failed to read notes file "bad-notes.md" (Encoding error)'),
      );
    });

    it('[M-02] stops old PDF watch when opening a new PDF, but preserves watch during watch-triggered load/hot-reload', async () => {
      const bridge = makeBridge();
      const stopPdfWatchSpy = vi.spyOn(FileWatchService.prototype, 'stopPdfWatch');
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockImplementation(async (_bytes, fileName) =>
        makeLoadedMeta(fileName.replace('.pdf', ''), fileName, 2),
      );

      let watchCallback!: (bytes: ArrayBuffer, fileName: string) => Promise<void>;
      vi.spyOn(FileWatchService.prototype, 'watchPdf').mockImplementation(
        async (_handle, onUpdate) => {
          watchCallback = onUpdate as (bytes: ArrayBuffer, fileName: string) => Promise<void>;
          await watchCallback(new Uint8Array([1, 2, 3]).buffer, 'watched.pdf');
        },
      );

      const origPicker = (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
      (window as { showOpenFilePicker?: unknown }).showOpenFilePicker = vi.fn(async () => [
        {
          name: 'watched.pdf',
          getFile: async () => ({
            lastModified: 1,
            size: 3,
            arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
            text: async () => '',
          }),
        },
      ]);

      try {
        const { result } = renderHook(() => {
          const ref = useRef<DeckLoaderBridge | null>(bridge);
          ref.current = bridge;
          return useDeckLoader(ref);
        });

        // 1. Start watching on empty screen -> initial ingestPdfBytes must NOT stopPdfWatch
        await act(async () => {
          await result.current.handleToggleWatchPdf();
        });
        expect(stopPdfWatchSpy).not.toHaveBeenCalled();

        // 2. Subsequent hot-reload callback -> must NOT stopPdfWatch
        await act(async () => {
          await watchCallback(new Uint8Array([4, 5, 6]).buffer, 'watched.pdf');
        });
        expect(stopPdfWatchSpy).not.toHaveBeenCalled();

        // 3. Opening a different PDF via file picker -> MUST call stopPdfWatch
        const fileEvent = {
          target: {
            files: [
              {
                name: 'other.pdf',
                size: 4,
                arrayBuffer: async () => new Uint8Array([9, 8, 7, 6]).buffer,
              },
            ],
            value: '',
          },
        } as unknown as ChangeEvent<HTMLInputElement>;

        await act(async () => {
          await result.current.handlePdfFileChange(fileEvent);
        });
        expect(stopPdfWatchSpy).toHaveBeenCalledTimes(1);
      } finally {
        if (origPicker === undefined) {
          delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
        } else {
          (window as { showOpenFilePicker?: unknown }).showOpenFilePicker = origPicker;
        }
      }
    });

    it('calls engine.destroy() on handleCloseDeck and unmount, and remains usable across React StrictMode remount', async () => {
      const bridge = makeBridge();
      const destroySpy = vi.spyOn(PdfEngine.prototype, 'destroy');

      const loadDeckSpy = vi
        .spyOn(PdfEngine.prototype, 'loadDeck')
        .mockResolvedValue(makeLoadedMeta('strict-deck', 'strict.pdf', 2));

      const { result, unmount } = renderHook(
        () => {
          const ref = useRef<DeckLoaderBridge | null>(bridge);
          ref.current = bridge;
          return useDeckLoader(ref);
        },
        { reactStrictMode: true },
      );

      await act(async () => {
        await Promise.resolve();
      });

      // StrictMode mount -> cleanup (calls destroy) -> remount
      expect(destroySpy).toHaveBeenCalledTimes(1);
      expect(result.current.engine).toBeInstanceOf(PdfEngine);

      // Loading a deck after StrictMode remount succeeds cleanly
      const fileEvent = {
        target: {
          files: [
            {
              name: 'strict.pdf',
              size: 4,
              arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer,
            },
          ],
          value: '',
        },
      } as unknown as ChangeEvent<HTMLInputElement>;

      await act(async () => {
        await result.current.handlePdfFileChange(fileEvent);
      });
      expect(loadDeckSpy).toHaveBeenCalledTimes(1);
      expect(result.current.meta?.fileName).toBe('strict.pdf');

      // handleCloseDeck calls engine.destroy()
      await act(async () => {
        await result.current.handleCloseDeck();
      });
      expect(destroySpy).toHaveBeenCalledTimes(2);
      expect(result.current.meta).toBeNull();

      // Unmount calls engine.destroy()
      unmount();
      expect(destroySpy).toHaveBeenCalledTimes(3);
    });
  });
});
