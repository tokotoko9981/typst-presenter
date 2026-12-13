import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fileWatchModule from '../../src/core/files/FileWatchService.ts';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { DeckNotesBundle } from '../../src/core/notes/types.ts';
import { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import { DEFAULT_PREFS, storageService } from '../../src/core/storage/StorageService.ts';
import type { PresenterPrefs } from '../../src/core/storage/types.ts';
import { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import type { InkStroke, SyncMessage } from '../../src/core/sync/types.ts';
import { parseTypstDiagnostics } from '../../src/core/typst/typstDiagnostics.ts';
import { AudienceView } from '../../src/features/audience/AudienceView.tsx';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';
import { PresenterModals } from '../../src/features/presenter/components/PresenterModals.tsx';
import { TypstCompileDrawer } from '../../src/features/presenter/components/TypstCompileDrawer.tsx';
import {
  useDeckLoader,
  type DeckLoaderBridge,
} from '../../src/features/presenter/hooks/useDeckLoader.ts';
import { useSpeakerNotes } from '../../src/features/presenter/hooks/useSpeakerNotes.ts';
import {
  parseOptionLines,
  parsePathOptionLines,
} from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

vi.mock('../../src/components/SlideStage.tsx', () => ({
  SlideStage: (props: { deckId: string | null; pageNumber: number }) => (
    <div
      data-testid="mock-slide-stage"
      data-deck-id={props.deckId ?? ''}
      data-page-number={String(props.pageNumber)}
    />
  ),
}));

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeLoadedMeta(deckId: string, fileName = `${deckId}.pdf`, numPages = 5): LoadedDeckMeta {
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
    recordRemotePageChange: vi.fn(),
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
      globalTargetSeconds: 600,
      lastMinutesWarning: 2,
      noteFontSizePx: 16,
      slides: {},
      applied: false,
    })),
    handleSidecarFile: vi.fn(async () => {}),
    setExportMenuOpen: vi.fn(),
    closeAllModals: vi.fn(),
    setInfoMessage: vi.fn(),
    setErrorMessage: vi.fn(),
    ...overrides,
  };
}

describe('PR-10 Pre-refactor essentials', () => {
  beforeEach(() => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'listDecks').mockResolvedValue([]);
    vi.spyOn(storageService, 'getDeck').mockResolvedValue(null);
    vi.spyOn(storageService, 'getMostRecentDeck').mockResolvedValue(null);
    vi.spyOn(storageService, 'getNotes').mockResolvedValue(null);
    vi.spyOn(storageService, 'saveNotes').mockResolvedValue();
    vi.spyOn(storageService, 'saveDeck').mockResolvedValue();
    vi.spyOn(storageService, 'savePrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'updateDeckState').mockResolvedValue();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('1. useDeckLoader watch unmount guard & hot-reload race safety', () => {
    it('does not start FileWatchService polling if unmounted while pickPdfFileHandle is pending', async () => {
      const deferredHandle = makeDeferred<FileSystemFileHandle | null>();
      const pickSpy = vi
        .spyOn(fileWatchModule, 'pickPdfFileHandle')
        .mockReturnValue(deferredHandle.promise);
      const watchPdfSpy = vi
        .spyOn(fileWatchModule.FileWatchService.prototype, 'watchPdf')
        .mockResolvedValue();

      const bridge = makeBridge();
      const { result, unmount } = renderHook(() => {
        const ref = useRef<DeckLoaderBridge | null>(bridge);
        ref.current = bridge;
        return useDeckLoader(ref);
      });

      let togglePromise!: Promise<void>;
      await act(async () => {
        togglePromise = result.current.handleToggleWatchPdf();
        await Promise.resolve();
      });

      expect(pickSpy).toHaveBeenCalledTimes(1);
      unmount();

      await act(async () => {
        deferredHandle.resolve({
          name: 'slides.pdf',
          kind: 'file',
          getFile: vi.fn(),
        } as unknown as FileSystemFileHandle);
        await togglePromise;
      });

      expect(watchPdfSpy).not.toHaveBeenCalled();
    });

    it('preserves user page, cropMode, and ink changes made during hotReloadPdfBytes awaits', async () => {
      const metaV1 = makeLoadedMeta('deck-v1', 'slides.pdf', 5);
      const metaV2 = makeLoadedMeta('deck-v2', 'slides.pdf', 5);
      const loadDeckSpy = vi
        .spyOn(PdfEngine.prototype, 'loadDeck')
        .mockResolvedValueOnce(metaV1)
        .mockResolvedValueOnce(metaV2);
      vi.spyOn(PdfEngine.prototype, 'destroy').mockResolvedValue();

      let capturedOnChange: ((bytes: ArrayBuffer, fileName: string) => void | Promise<void>) | null = null;
      vi.spyOn(fileWatchModule, 'pickPdfFileHandle').mockResolvedValue({
        name: 'slides.pdf',
        kind: 'file',
      } as unknown as FileSystemFileHandle);
      vi.spyOn(fileWatchModule.FileWatchService.prototype, 'watchPdf').mockImplementation(
        async (_handle, onChange) => {
          capturedOnChange = onChange;
          await onChange(new Uint8Array([1, 2, 3, 4]).buffer, 'slides.pdf');
        },
      );

      let strokesState: Record<number, InkStroke[]> = {};
      const setStrokesByPage = vi.fn(
        (
          updater:
            | Record<number, InkStroke[]>
            | ((prev: Record<number, InkStroke[]>) => Record<number, InkStroke[]>),
        ) => {
          strokesState = typeof updater === 'function' ? updater(strokesState) : updater;
          bridge.strokesByPage = strokesState;
        },
      );
      const bridge = makeBridge({ setStrokesByPage });

      const { result } = renderHook(() => {
        const ref = useRef<DeckLoaderBridge | null>(bridge);
        ref.current = bridge;
        return useDeckLoader(ref);
      });

      // First callback ingests deck-v1
      await act(async () => {
        await result.current.handleToggleWatchPdf();
      });
      expect(result.current.meta?.deckId).toBe('deck-v1');
      expect(result.current.currentPage).toBe(1);
      expect(capturedOnChange).not.toBeNull();

      // Pause saveDeck during hot reload to simulate user actions mid-await
      const saveDeckDeferred = makeDeferred<void>();
      vi.spyOn(storageService, 'saveDeck').mockReturnValueOnce(saveDeckDeferred.promise);

      let reloadPromise!: Promise<void>;
      await act(async () => {
        reloadPromise = Promise.resolve(capturedOnChange!(new Uint8Array([5, 6, 7, 8]).buffer, 'slides.pdf'));
        await Promise.resolve();
        await Promise.resolve();
      });

      // User navigates to page 4, switches cropMode, and draws an ink stroke while IDB saveDeck is awaiting
      const newStroke: InkStroke = {
        id: 'stroke-mid-reload',
        page: 4,
        color: '#ef4444',
        width: 3,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
        ],
      };
      act(() => {
        result.current.navigateToSlide(4);
        result.current.handleSelectCropMode('split-horizontal');
        setStrokesByPage((prev) => ({ ...prev, 4: [newStroke] }));
      });

      await act(async () => {
        saveDeckDeferred.resolve();
        await reloadPromise;
      });

      expect(loadDeckSpy).toHaveBeenCalledTimes(2);
      expect(result.current.meta?.deckId).toBe('deck-v2');
      expect(result.current.currentPage).toBe(4);
      expect(result.current.cropMode).toBe('split-horizontal');
      expect(strokesState[4]).toHaveLength(1);
      expect(strokesState[4]![0]!.id).toBe('stroke-mid-reload');
      expect(storageService.updateDeckState).toHaveBeenCalledWith(
        'deck-v2',
        expect.objectContaining({
          currentPage: 4,
          cropMode: 'split-horizontal',
        }),
      );
    });
  });

  describe('2. useSpeakerNotes stale metaRef & rapid font-size adjustment', () => {
    it('reads latest metaRef after await in handleSidecarFile and handleChooseNotesFile', async () => {
      const saveNotesSpy = vi.spyOn(storageService, 'saveNotes').mockResolvedValue();
      const deferredText = makeDeferred<string>();

      const metaA = makeLoadedMeta('deck-A', 'a.pdf', 3);
      const metaB = makeLoadedMeta('deck-B', 'b.pdf', 6);

      const timerBridgeRef = {
        current: {
          countdownMinutes: 10,
          lastMinutesWarning: 2,
          applyCountdownMinutes: vi.fn(),
          applyLastMinutesWarning: vi.fn(),
        },
      };
      const tauriModeRef = { current: false };

      const { result, rerender } = renderHook(
        ({ meta }: { meta: LoadedDeckMeta | null }) =>
          useSpeakerNotes({
            locale: 'en',
            t: TRANSLATIONS.en,
            meta,
            currentPage: 1,
            timerBridgeRef,
            tauriModeRef,
            fsAccessSupported: true,
            setQrOverlay: vi.fn(),
            setInfoMessage: vi.fn(),
            setErrorMessage: vi.fn(),
            onCloseReadingTimePopover: vi.fn(),
          }),
        { initialProps: { meta: metaA } },
      );

      const fakeFile = {
        name: 'notes.md',
        text: () => deferredText.promise,
      } as unknown as File;

      let sidecarPromise!: Promise<void>;
      act(() => {
        sidecarPromise = result.current.handleSidecarFile(fakeFile);
      });

      // Deck switches from A -> B while file.text() is pending
      rerender({ meta: metaB });

      await act(async () => {
        deferredText.resolve('<!-- slide: 1 -->\nUpdated note for B');
        await sidecarPromise;
      });

      expect(saveNotesSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          deckId: 'deck-B',
          fileName: 'b.pdf',
        }),
      );

      // Also verify handleChooseNotesFile (File System Access path) uses latest metaRef after await
      const deferredNotesHandle = makeDeferred<fileWatchModule.WritableFileHandleLike | null>();
      vi.spyOn(fileWatchModule, 'pickNotesFileHandle').mockReturnValue(deferredNotesHandle.promise);
      const metaC = makeLoadedMeta('deck-C', 'c.pdf', 4);

      let choosePromise!: Promise<void>;
      act(() => {
        choosePromise = result.current.handleChooseNotesFile();
      });

      rerender({ meta: metaC });

      await act(async () => {
        deferredNotesHandle.resolve({
          name: 'chosen.md',
          kind: 'file',
          getFile: async () =>
            ({
              text: async () => '<!-- slide: 1 -->\nChosen note for C',
            }) as File,
        } as unknown as fileWatchModule.WritableFileHandleLike);
        await choosePromise;
      });

      expect(saveNotesSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          deckId: 'deck-C',
          fileName: 'c.pdf',
        }),
      );
    });

    it('accumulates rapid handleAdjustFontSize calls using latest ref and avoids stale overwrite', async () => {
      const savePrefsDeferred1 = makeDeferred<PresenterPrefs>();
      const savePrefsDeferred2 = makeDeferred<PresenterPrefs>();
      const savePrefsDeferred3 = makeDeferred<PresenterPrefs>();
      vi.spyOn(storageService, 'savePrefs')
        .mockReturnValueOnce(savePrefsDeferred1.promise)
        .mockReturnValueOnce(savePrefsDeferred2.promise)
        .mockReturnValueOnce(savePrefsDeferred3.promise);
      const saveNotesSpy = vi.spyOn(storageService, 'saveNotes').mockResolvedValue();

      const timerBridgeRef = {
        current: {
          countdownMinutes: 10,
          lastMinutesWarning: 2,
          applyCountdownMinutes: vi.fn(),
          applyLastMinutesWarning: vi.fn(),
        },
      };
      const tauriModeRef = { current: false };
      const meta = makeLoadedMeta('deck-font', 'font.pdf', 2);

      const { result } = renderHook(() =>
        useSpeakerNotes({
          locale: 'en',
          t: TRANSLATIONS.en,
          meta,
          currentPage: 1,
          timerBridgeRef,
          tauriModeRef,
          fsAccessSupported: false,
          setQrOverlay: vi.fn(),
          setInfoMessage: vi.fn(),
          setErrorMessage: vi.fn(),
          onCloseReadingTimePopover: vi.fn(),
        }),
      );

      const initialBundle: DeckNotesBundle = {
        version: 1,
        deckId: 'deck-font',
        fileName: 'font.pdf',
        globalTargetSeconds: 600,
        lastMinutesWarning: 2,
        noteFontSizePx: 16,
        slides: {},
      };
      act(() => {
        result.current.setNotesBundle(initialBundle);
      });

      let p1!: Promise<void>;
      let p2!: Promise<void>;
      let p3!: Promise<void>;
      act(() => {
        p1 = result.current.handleAdjustFontSize(2);
        p2 = result.current.handleAdjustFontSize(2);
        p3 = result.current.handleAdjustFontSize(2);
      });

      expect(result.current.noteFontSizePx).toBe(22);

      // Resolve out of order: p3 first, then stale p1 and p2
      await act(async () => {
        savePrefsDeferred3.resolve({ ...DEFAULT_PREFS, noteFontSizePx: 22 });
        await p3;
        savePrefsDeferred1.resolve({ ...DEFAULT_PREFS, noteFontSizePx: 18 });
        savePrefsDeferred2.resolve({ ...DEFAULT_PREFS, noteFontSizePx: 20 });
        await Promise.all([p1, p2]);
      });

      expect(result.current.noteFontSizePx).toBe(22);
      expect(result.current.notesBundle?.noteFontSizePx).toBe(22);
      expect(saveNotesSpy).toHaveBeenCalledTimes(1);
      expect(saveNotesSpy).toHaveBeenCalledWith(
        expect.objectContaining({ noteFontSizePx: 22 }),
      );
    });
  });

  describe('3. parseOptionLines & parsePathOptionLines newline-based parsing', () => {
    it('preserves commas and semicolons inside --input values and font paths', () => {
      expect(parseOptionLines('tags=a,b,c\nexpr=foo;bar\r\n  theme=dark  \n\n')).toEqual([
        'tags=a,b,c',
        'expr=foo;bar',
        'theme=dark',
      ]);

      expect(
        parsePathOptionLines(
          '\\\\?\\C:\\Users\\Alice, Bob\\fonts\n/opt/fonts;extra/noto\r\n  ./local,fonts  ',
        ),
      ).toEqual(['C:\\Users\\Alice, Bob\\fonts', '/opt/fonts;extra/noto', './local,fonts']);
    });

    it('renders textarea inputs for multi-line --input and --font-path in TypstCompileDrawer', () => {
      render(
        <I18nProvider>
          <TypstCompileDrawer
            onClose={vi.fn()}
            cliStatus={{ available: true, version: '0.14.2', path: '/usr/bin/typst', error: null }}
            typstBinaryPath=""
            hostOs="linux"
            checkingCli={false}
            pickingBinary={false}
            pickingFile={false}
            pickingRootDir={false}
            pickingFontPath={false}
            watchedPath={null}
            buildStatus="idle"
            lastDurationMs={null}
            diagnostics={[]}
            rootDir=""
            inputsText={'tags=a,b\nlang=ja'}
            fontPathsText={'/fonts,extra\n./fonts'}
            fonts={[]}
            loadingFonts={false}
            rootSuggestion={null}
            onApplyTypstBinaryPath={vi.fn()}
            onPickTypstBinary={vi.fn()}
            onClearTypstBinaryPath={vi.fn()}
            onRefreshCli={vi.fn()}
            onPickTypstFile={vi.fn()}
            onStopWatch={vi.fn()}
            onRecompile={vi.fn()}
            onChangeRootDir={vi.fn()}
            onPickRootDir={vi.fn()}
            onChangeInputsText={vi.fn()}
            onChangeFontPathsText={vi.fn()}
            onPickFontPath={vi.fn()}
            onApplyRootSuggestion={vi.fn()}
            onRefreshFonts={vi.fn()}
          />
        </I18nProvider>,
      );

      expect(screen.getByTestId('typst-input-vars-input').tagName).toBe('TEXTAREA');
      expect(screen.getByTestId('typst-font-path-input').tagName).toBe('TEXTAREA');
    });
  });

  describe('4. parseTypstDiagnostics preserves hints and unstructured errors alongside warnings', () => {
    it('does not drop hint lines or unstructured error lines when a warning line matches', () => {
      const stderr = [
        'slides.typ:4:1: warning: unused variable',
        'slides.typ:4:1: hint: prefix with an underscore to silence this warning',
        'hint: check your template imports',
        "thread 'main' panicked at 'unexpected internal failure'",
      ].join('\n');

      const diags = parseTypstDiagnostics(stderr);
      expect(diags).toHaveLength(4);
      expect(diags[0]).toMatchObject({
        file: 'slides.typ',
        line: 4,
        column: 1,
        severity: 'warning',
        message: 'unused variable',
      });
      expect(diags[1]).toMatchObject({
        file: 'slides.typ',
        line: 4,
        column: 1,
        severity: 'warning',
        message: 'hint: prefix with an underscore to silence this warning',
      });
      expect(diags[2]).toMatchObject({
        severity: 'warning',
        message: 'hint: check your template imports',
      });
      expect(diags[3]).toMatchObject({
        severity: 'error',
        message: "thread 'main' panicked at 'unexpected internal failure'",
      });
    });
  });

  describe('6. WAI-ARIA fixes (HelpModal tabs, OutlineDrawer disabled items, AudienceView progressbar)', () => {
    it('wires tablist/tab/tabpanel ARIA attributes and arrow/Home/End keyboard navigation in HelpModal', () => {
      render(
        <I18nProvider>
          <HelpModal initialTab="quickstart" onClose={vi.fn()} />
        </I18nProvider>,
      );

      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(3);

      const [tabQuick, tabShortcuts, tabFormats] = tabs;
      expect(tabQuick).toHaveAttribute('id', 'help-tab-quickstart');
      expect(tabQuick).toHaveAttribute('aria-selected', 'true');
      expect(tabQuick).toHaveAttribute('aria-controls', 'help-tabpanel-quickstart');
      expect(tabQuick).toHaveAttribute('tabindex', '0');
      expect(tabShortcuts).toHaveAttribute('tabindex', '-1');

      const panel1 = screen.getByRole('tabpanel');
      expect(panel1).toHaveAttribute('id', 'help-tabpanel-quickstart');
      expect(panel1).toHaveAttribute('aria-labelledby', 'help-tab-quickstart');

      // ArrowRight -> shortcuts
      fireEvent.keyDown(tabQuick!, { key: 'ArrowRight' });
      expect(tabShortcuts).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabShortcuts);
      expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'help-tabpanel-shortcuts');
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'help-tab-shortcuts');

      // End -> formats
      fireEvent.keyDown(tabShortcuts!, { key: 'End' });
      expect(tabFormats).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabFormats);

      // ArrowRight wraps around -> quickstart
      fireEvent.keyDown(tabFormats!, { key: 'ArrowRight' });
      expect(tabQuick).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabQuick);

      // ArrowLeft wraps around -> formats
      fireEvent.keyDown(tabQuick!, { key: 'ArrowLeft' });
      expect(tabFormats).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabFormats);

      // Home -> quickstart
      fireEvent.keyDown(tabFormats!, { key: 'Home' });
      expect(tabQuick).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabQuick);
    });

    it('disables OutlineDrawer items whose pageNumber is null and keeps valid items clickable', () => {
      const onNavigateToSlide = vi.fn();
      const onCloseModal = vi.fn();
      const metaWithOutline: LoadedDeckMeta = {
        ...makeLoadedMeta('deck-outline', 'outline.pdf', 4),
        outline: [
          {
            title: 'Part I (Section Header Only)',
            pageNumber: null,
            items: [{ title: 'Chapter 1', pageNumber: 2, items: [] }],
          },
        ],
      };

      render(
        <PresenterModals
          t={TRANSLATIONS.en}
          activeModal="outline"
          helpInitialTab="shortcuts"
          meta={metaWithOutline}
          typstLive={{ drawerOpen: false } as unknown as Parameters<typeof PresenterModals>[0]['typstLive']}
          engine={new PdfEngine()}
          currentPage={1}
          slideRegion="full"
          qrOverlay={{ visible: false, url: '', label: '' }}
          rehearsalReport={null}
          closeGuardModalOpen={false}
          onCloseModal={onCloseModal}
          onNavigateToSlide={onNavigateToSlide}
          onChooseNotesFile={vi.fn()}
          onDropNotesFile={vi.fn()}
          onImportEmbeddedNotes={vi.fn()}
          onDownloadText={vi.fn()}
          onChangeQrUrl={vi.fn()}
          onChangeQrLabel={vi.fn()}
          onToggleQrOnAudience={vi.fn()}
          onApplyActualAsTargets={vi.fn()}
          onCloseGuardKeepPresenting={vi.fn()}
          onCloseGuardForceExit={vi.fn()}
        />,
      );

      const disabledBtn = screen.getByRole('button', { name: 'Part I (Section Header Only)' });
      expect(disabledBtn).toBeDisabled();
      fireEvent.click(disabledBtn);
      expect(onNavigateToSlide).not.toHaveBeenCalled();

      const validBtn = screen.getByRole('button', { name: /Chapter 1/ });
      expect(validBtn).not.toBeDisabled();
      fireEvent.click(validBtn);
      expect(onNavigateToSlide).toHaveBeenCalledWith(2);
      expect(onCloseModal).toHaveBeenCalledTimes(1);
    });

    it('does not nest AudienceView role="progressbar" inside an aria-hidden="true" ancestor', async () => {
      const listeners: Array<(msg: SyncMessage) => void> = [];
      vi.spyOn(SyncBridge.prototype, 'start').mockImplementation(() => {});
      vi.spyOn(SyncBridge.prototype, 'destroy').mockImplementation(() => {});
      vi.spyOn(SyncBridge.prototype, 'onMessage').mockImplementation((cb) => {
        listeners.push(cb);
        return () => {};
      });
      vi.spyOn(SyncBridge.prototype, 'post').mockImplementation(() => {});
      vi.spyOn(PdfEngine.prototype, 'loadDeck').mockResolvedValue(
        makeLoadedMeta('deck-aud', 'aud.pdf', 4),
      );
      vi.spyOn(storageService, 'getDeck').mockResolvedValue({
        deckId: 'deck-aud',
        fileName: 'aud.pdf',
        byteLength: 8,
        bytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]).buffer,
        lastOpenedAt: Date.now(),
        currentPage: 2,
        cropMode: 'full',
        swapSplitHalves: false,
        splitBannerDismissed: false,
      });

      render(
        <I18nProvider>
          <AudienceView />
        </I18nProvider>,
      );

      act(() => {
        for (const cb of listeners) {
          cb({
            type: 'STATE_SNAPSHOT',
            deckId: 'deck-aud',
            fileName: 'aud.pdf',
            currentPage: 2,
            totalPages: 4,
            cropMode: 'full',
            swapSplitHalves: false,
            curtainMode: 'none',
            frozen: false,
            strokesForPage: [],
            inkVisible: true,
            pointerTool: 'none',
            laserPoint: null,
            spotlightPoint: null,
            spotlightRadius: 120,
            audienceProgressBar: true,
          });
        }
      });

      const bar = await waitFor(() => screen.getByTestId('audience-progress-bar'));
      expect(bar).toHaveAttribute('role', 'progressbar');
      expect(bar.closest('[aria-hidden="true"]')).toBeNull();
    });
  });
});
