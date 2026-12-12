// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import type {
  AppUpdateHandle,
  TypstCliStatus,
  TypstCompileResultEvent,
} from '../../src/core/platform/DesktopBridge.ts';
import { DEFAULT_PREFS, storageService } from '../../src/core/storage/StorageService.ts';
import type { StoredDeckRecord } from '../../src/core/storage/types.ts';
import { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import type { InkStroke, SyncMessage } from '../../src/core/sync/types.ts';
import { AudienceView } from '../../src/features/audience/AudienceView.tsx';
import {
  PresenterNotifications,
  type PresenterNotificationsProps,
} from '../../src/features/presenter/components/PresenterNotifications.tsx';
import {
  useAppUpdater,
  type AppUpdaterController,
} from '../../src/features/presenter/hooks/useAppUpdater.ts';
import { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

vi.mock('../../src/components/SlideStage.tsx', () => ({
  SlideStage: (props: {
    deckId: string | null;
    pageNumber: number;
    strokes?: InkStroke[];
    curtainMode?: string;
  }) => (
    <div
      data-testid="mock-slide-stage"
      data-deck-id={props.deckId ?? ''}
      data-page-number={String(props.pageNumber)}
      data-stroke-ids={(props.strokes ?? []).map((s) => `${s.id}:${s.points.length}`).join(',')}
      data-curtain-mode={props.curtainMode ?? 'none'}
    />
  ),
}));

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setMockTauriInvoke(
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null,
) {
  const win = window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  };
  if (invoke) {
    win.__TAURI_INTERNALS__ = { invoke };
  } else {
    delete win.__TAURI_INTERNALS__;
  }
}

function emitCompileResult(event: TypstCompileResultEvent) {
  window.dispatchEvent(new CustomEvent('tauri-mock:typst-compile-result', { detail: event }));
}

function makeLoadedMeta(deckId: string, fileName = `${deckId}.pdf`, numPages = 8): LoadedDeckMeta {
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

function makeSnapshotMessage(
  overrides: Partial<Extract<SyncMessage, { type: 'STATE_SNAPSHOT' }>> = {},
): Extract<SyncMessage, { type: 'STATE_SNAPSHOT' }> {
  return {
    type: 'STATE_SNAPSHOT',
    deckId: 'deck-live',
    fileName: 'deck-live.pdf',
    currentPage: 5,
    totalPages: 8,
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
    ...overrides,
  };
}

function createUpdaterMock(overrides: Partial<AppUpdaterController> = {}): AppUpdaterController {
  return {
    status: 'idle',
    availableUpdate: null,
    progressPercent: null,
    errorMessage: null,
    blockedReasons: [],
    dismissed: false,
    canInstallNow: true,
    safetyReasons: [],
    checkForUpdates: vi.fn(async () => null),
    installAndRestart: vi.fn(async () => true),
    dismissBanner: vi.fn(),
    ...overrides,
  };
}

function createFakeUpdateHandle(version = '0.7.2'): AppUpdateHandle {
  return {
    currentVersion: '0.7.1',
    version,
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
}

function renderNotifications(overrides: Partial<PresenterNotificationsProps> = {}) {
  const props: PresenterNotificationsProps = {
    t: TRANSLATIONS.en,
    errorMessage: null,
    infoMessage: null,
    popupBlockedUrl: null,
    showSplitSuggestionBanner: false,
    onDismissError: vi.fn(),
    onDismissInfo: vi.fn(),
    onDismissPopupBlocked: vi.fn(),
    onApplySplitHorizontal: vi.fn(),
    onDismissSplitSuggestion: vi.fn(),
    ...overrides,
  };
  return render(<PresenterNotifications {...props} />);
}

describe('PR-7.5 Patch B: AudienceView sync race, DECK_READY rewind & stroke cleanup', () => {
  beforeEach(() => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'getSessionSnapshot').mockResolvedValue(null);
    vi.spyOn(storageService, 'getDeck').mockImplementation(async (id) => makeStoredDeck(id));
    vi.spyOn(PdfEngine.prototype, 'loadDeck').mockImplementation(async (_bytes, fileName) =>
      makeLoadedMeta(fileName.replace('.pdf', ''), fileName, 8),
    );
    vi.spyOn(PdfEngine.prototype, 'isLoaded').mockReturnValue(true);
    vi.spyOn(PdfEngine.prototype, 'destroy').mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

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

  it('[P0-2] ignores late IndexedDB getSessionSnapshot when live STATE_SNAPSHOT already arrived', async () => {
    const bridge = captureSyncBridge();
    const idbSnapDeferred = createDeferred<Awaited<ReturnType<typeof storageService.getSessionSnapshot>>>();
    vi.spyOn(storageService, 'getSessionSnapshot').mockReturnValueOnce(idbSnapDeferred.promise);

    const { getByTestId } = render(<AudienceView />);

    // Live STATE_SNAPSHOT arrives before IndexedDB snapshot resolves
    act(() => {
      bridge.emit(
        makeSnapshotMessage({
          deckId: 'deck-live',
          fileName: 'deck-live.pdf',
          currentPage: 6,
          curtainMode: 'none',
        }),
      );
    });

    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-live-/);
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '6');
    });

    // Stale IndexedDB snapshot resolves late -> must NOT overwrite live deck, page, or curtain
    await act(async () => {
      idbSnapDeferred.resolve({
        sessionId: 'default',
        deckId: 'deck-stale',
        fileName: 'deck-stale.pdf',
        currentPage: 2,
        totalPages: 8,
        cropMode: 'full',
        swapSplitHalves: false,
        curtainMode: 'black',
        frozen: false,
        updatedAt: Date.now() - 60_000,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-live-/);
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '6');
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-curtain-mode', 'none');
  });

  it('[P0-2] ignores late IndexedDB snapshot after live deck close (STATE_SNAPSHOT deckId: null)', async () => {
    const bridge = captureSyncBridge();
    const idbSnapDeferred = createDeferred<Awaited<ReturnType<typeof storageService.getSessionSnapshot>>>();
    vi.spyOn(storageService, 'getSessionSnapshot').mockReturnValueOnce(idbSnapDeferred.promise);

    const { queryByTestId } = render(<AudienceView />);

    act(() => {
      bridge.emit(
        makeSnapshotMessage({
          deckId: null,
          fileName: null,
          currentPage: 1,
          totalPages: 0,
        }),
      );
    });

    await act(async () => {
      idbSnapDeferred.resolve({
        sessionId: 'default',
        deckId: 'deck-stale',
        fileName: 'deck-stale.pdf',
        currentPage: 3,
        totalPages: 8,
        cropMode: 'full',
        swapSplitHalves: false,
        curtainMode: 'none',
        frozen: false,
        updatedAt: Date.now() - 10_000,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(queryByTestId('mock-slide-stage')).toBeNull();
  });

  it('[P0-2] still restores IndexedDB snapshot when only HELLO/HEARTBEAT control messages arrived', async () => {
    const bridge = captureSyncBridge();
    const idbSnapDeferred = createDeferred<Awaited<ReturnType<typeof storageService.getSessionSnapshot>>>();
    vi.spyOn(storageService, 'getSessionSnapshot').mockReturnValueOnce(idbSnapDeferred.promise);

    const { getByTestId } = render(<AudienceView />);

    act(() => {
      bridge.emit({ type: 'HELLO', role: 'presenter', clientId: 'p1', ts: 1 });
      bridge.emit({ type: 'HEARTBEAT', role: 'presenter', clientId: 'p1', ts: 2 });
    });

    await act(async () => {
      idbSnapDeferred.resolve({
        sessionId: 'default',
        deckId: 'deck-restored',
        fileName: 'deck-restored.pdf',
        currentPage: 4,
        totalPages: 8,
        cropMode: 'full',
        swapSplitHalves: false,
        curtainMode: 'none',
        frozen: false,
        updatedAt: Date.now(),
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-restored-/);
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '4');
    });
  });

  it('[P1-5] preserves synced page when DECK_READY arrives after STATE_SNAPSHOT for the same deck', async () => {
    const bridge = captureSyncBridge();
    const { getByTestId } = render(<AudienceView />);

    act(() => {
      bridge.emit(
        makeSnapshotMessage({
          deckId: 'deck-recent',
          fileName: 'deck-recent.pdf',
          currentPage: 5,
        }),
      );
    });

    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-recent-/);
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '5');
    });

    // Follow-up DECK_READY for the same deck must NOT rewind page 5 -> page 1
    act(() => {
      bridge.emit({
        type: 'DECK_READY',
        deckId: 'deck-recent',
        fileName: 'deck-recent.pdf',
        byteLength: 8,
      });
    });

    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '5');
  });

  it('[P1-5] clears strokesByPageRef across deck switch (DECK_READY / STATE_SNAPSHOT) and deck close', async () => {
    const bridge = captureSyncBridge();
    const { getByTestId } = render(<AudienceView />);

    // Load deck-A and draw strokes on page 2
    act(() => {
      bridge.emit({ type: 'DECK_READY', deckId: 'deck-A', fileName: 'deck-A.pdf', byteLength: 8 });
    });
    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-A-/);
    });

    act(() => {
      bridge.emit({ type: 'NAVIGATE', page: 2 });
      bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('a-p2', 2, 3) });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 'a-p2:3');

    // 1. Switch to deck-B via DECK_READY -> strokes from deck-A must be cleared
    act(() => {
      bridge.emit({ type: 'DECK_READY', deckId: 'deck-B', fileName: 'deck-B.pdf', byteLength: 8 });
    });
    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-B-/);
      expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-page-number', '1');
    });

    act(() => {
      bridge.emit({ type: 'NAVIGATE', page: 2 });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', '');

    // Add a stroke on deck-B page 2, then switch to deck-C via STATE_SNAPSHOT
    act(() => {
      bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('b-p2', 2, 4) });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 'b-p2:4');

    act(() => {
      bridge.emit(
        makeSnapshotMessage({
          deckId: 'deck-C',
          fileName: 'deck-C.pdf',
          currentPage: 1,
          strokesForPage: [],
        }),
      );
    });
    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-C-/);
    });

    act(() => {
      bridge.emit({ type: 'NAVIGATE', page: 2 });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', '');

    // 2. Add a stroke on deck-C page 2, close deck via STATE_SNAPSHOT(deckId: null), then reopen deck-C
    act(() => {
      bridge.emit({ type: 'STROKE_ADD', stroke: makeStroke('c-p2', 2, 2) });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', 'c-p2:2');

    act(() => {
      bridge.emit(
        makeSnapshotMessage({
          deckId: null,
          fileName: null,
          currentPage: 1,
          totalPages: 0,
          strokesForPage: [],
        }),
      );
    });

    act(() => {
      bridge.emit({ type: 'DECK_READY', deckId: 'deck-C', fileName: 'deck-C.pdf', byteLength: 8 });
    });
    await waitFor(() => {
      expect(getByTestId('mock-slide-stage').getAttribute('data-deck-id')).toMatch(/^deck-C-/);
    });

    act(() => {
      bridge.emit({ type: 'NAVIGATE', page: 2 });
    });
    expect(getByTestId('mock-slide-stage')).toHaveAttribute('data-stroke-ids', '');
  });
});

describe('PR-7.5 Patch B: useTypstLiveCompile restart leak & CLI failure event recovery', () => {
  afterEach(() => {
    cleanup();
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
  });

  it('[P1-6] does not leak or persist previous --root/--input/--font-path onto an unregistered file after restart', async () => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      ...DEFAULT_PREFS,
      typstBinaryPath: '',
      typstCompileOptions: {
        rootDir: '/workspace/projA',
        inputsText: 'secret=fromA',
        fontPathsText: '/workspace/projA/fonts',
        updatedAt: 1000,
      },
      typstCompileOptionsByFile: {
        '/workspace/projA/slides.typ': {
          rootDir: '/workspace/projA',
          inputsText: 'secret=fromA',
          fontPathsText: '/workspace/projA/fonts',
          updatedAt: 1000,
        },
      },
    });
    const savePrefsSpy = vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      ...DEFAULT_PREFS,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return {
          available: true,
          version: 'typst 0.13.1',
          path: '/usr/bin/typst',
          source: 'auto',
          error: null,
        } satisfies TypstCliStatus;
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Hydrated global options appear before opening any file
    expect(result.current.inputsText).toBe('secret=fromA');
    expect(result.current.fontPathsText).toBe('/workspace/projA/fonts');

    // Open an unregistered file even inside /workspace/projA without manually editing options
    await act(async () => {
      await result.current.startWatchPath('/workspace/projA/new-talk/slides.typ');
      await Promise.resolve();
    });

    expect(result.current.rootDir).toBe('');
    expect(result.current.inputsText).toBe('');
    expect(result.current.fontPathsText).toBe('');
    expect(invokeMock).toHaveBeenLastCalledWith(
      'start_typst_watch',
      {
        filePath: '/workspace/projA/new-talk/slides.typ',
        options: {},
      },
      undefined,
    );
    // Must NOT persist leaked options under the unregistered file key
    expect(savePrefsSpy).not.toHaveBeenCalled();

    // Switching to the registered file still restores its dedicated preset
    await act(async () => {
      await result.current.startWatchPath('/workspace/projA/slides.typ');
    });
    expect(result.current.rootDir).toBe('/workspace/projA');
    expect(result.current.inputsText).toBe('secret=fromA');
    expect(result.current.fontPathsText).toBe('/workspace/projA/fonts');
  });

  it('[P1-6] resumes receiving compile events if CLI check fails during recompile while watcher is active', async () => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({ ...DEFAULT_PREFS });
    vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      ...DEFAULT_PREFS,
      ...patch,
    }));

    let cliMode: 'ok' | 'unavailable' | 'throw' = 'ok';
    const compiledBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        if (cliMode === 'throw') {
          throw new Error('temporary CLI check failure');
        }
        if (cliMode === 'unavailable') {
          return {
            available: false,
            version: null,
            path: null,
            source: 'auto',
            error: 'typst not found',
          } satisfies TypstCliStatus;
        }
        return {
          available: true,
          version: 'typst 0.13.1',
          path: '/usr/bin/typst',
          source: 'auto',
          error: null,
        } satisfies TypstCliStatus;
      }
      if (cmd === 'read_compiled_pdf') {
        return Array.from(new Uint8Array(compiledBytes));
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const onCompiledPdf = vi.fn();
    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      const started = await result.current.startWatchPath('/decks/talk.typ');
      expect(started).toBe(true);
    });

    // 1. CLI check returns available: false during recompileNow()
    cliMode = 'unavailable';
    await act(async () => {
      await result.current.recompileNow();
    });
    expect(result.current.drawerOpen).toBe(true);

    // Rust watcher is still running -> subsequent compile event must still be processed
    await act(async () => {
      emitCompileResult({
        buildId: 1,
        filePath: '/decks/talk.typ',
        fileName: 'talk.pdf',
        ok: true,
        durationMs: 25,
        byteLength: 4,
        stderr: '',
        exitCode: 0,
        pdfpcQueryJson: null,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(1);
    expect(result.current.buildStatus).toBe('ok');

    // 2. CLI check throws during recompileNow() (checkTypstCli normalizes to available: false) -> subsequent compile event must still be processed
    cliMode = 'throw';
    await act(async () => {
      await result.current.recompileNow();
    });
    expect(result.current.buildStatus).toBe('idle');
    expect(result.current.cliStatus?.available).toBe(false);
    expect(result.current.cliStatus?.error).toBeTruthy();

    await act(async () => {
      emitCompileResult({
        buildId: 2,
        filePath: '/decks/talk.typ',
        fileName: 'talk.pdf',
        ok: true,
        durationMs: 30,
        byteLength: 4,
        stderr: '',
        exitCode: 0,
        pdfpcQueryJson: null,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(2);
    expect(result.current.buildStatus).toBe('ok');

    // 3. After explicit stopWatch(), a failed startWatchPath must keep events suppressed
    await act(async () => {
      await result.current.stopWatch();
    });
    cliMode = 'unavailable';
    await act(async () => {
      const started = await result.current.startWatchPath('/decks/talk.typ');
      expect(started).toBe(false);
    });
    await act(async () => {
      emitCompileResult({
        buildId: 3,
        filePath: '/decks/talk.typ',
        fileName: 'talk.pdf',
        ok: true,
        durationMs: 15,
        byteLength: 4,
        stderr: '',
        exitCode: 0,
        pdfpcQueryJson: null,
      });
      await Promise.resolve();
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(2);
  });
});

describe('PR-7.5 Patch B: PresenterNotifications updater retry routing (P1-8)', () => {
  afterEach(() => {
    cleanup();
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
  });

  it('[P1-8] calls installAndRestart on retry when availableUpdate is present, and disables retry when blocked', () => {
    const updater = createUpdaterMock({
      status: 'error',
      availableUpdate: createFakeUpdateHandle('0.7.2'),
      errorMessage: 'Relaunch failed',
      canInstallNow: true,
    });
    const { rerender } = renderNotifications({ updater });

    const retryBtn = screen.getByTestId('updater-retry-button');
    expect(retryBtn).toBeEnabled();
    fireEvent.click(retryBtn);
    expect(updater.installAndRestart).toHaveBeenCalledTimes(1);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();

    // While presenting (canInstallNow: false), retry install/relaunch button must be disabled
    rerender(
      <PresenterNotifications
        t={TRANSLATIONS.en}
        errorMessage={null}
        infoMessage={null}
        popupBlockedUrl={null}
        showSplitSuggestionBanner={false}
        onDismissError={vi.fn()}
        onDismissInfo={vi.fn()}
        onDismissPopupBlocked={vi.fn()}
        onApplySplitHorizontal={vi.fn()}
        onDismissSplitSuggestion={vi.fn()}
        updater={createUpdaterMock({
          status: 'error',
          availableUpdate: createFakeUpdateHandle('0.7.2'),
          errorMessage: 'Relaunch failed',
          canInstallNow: false,
          safetyReasons: ['timer-running'],
        })}
      />,
    );
    expect(screen.getByTestId('updater-retry-button')).toBeDisabled();
  });

  it('[P1-8] retries relaunch without re-downloading or re-installing when install succeeded but relaunch failed', async () => {
    setMockTauriInvoke(vi.fn(async () => null));
    const fakeHandle = createFakeUpdateHandle('0.7.2');
    const checkImpl = vi.fn(async () => fakeHandle);
    const relaunchImpl = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('relaunch denied'))
      .mockResolvedValueOnce(undefined);

    function Harness() {
      const updater = useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 60_000,
        checkImpl,
        relaunchImpl,
      });
      return (
        <div>
          <button
            type="button"
            data-testid="trigger-check"
            onClick={() => void updater.checkForUpdates()}
          >
            Check
          </button>
          <PresenterNotifications
            t={TRANSLATIONS.en}
            errorMessage={null}
            infoMessage={null}
            popupBlockedUrl={null}
            showSplitSuggestionBanner={false}
            updater={updater}
            onDismissError={vi.fn()}
            onDismissInfo={vi.fn()}
            onDismissPopupBlocked={vi.fn()}
            onApplySplitHorizontal={vi.fn()}
            onDismissSplitSuggestion={vi.fn()}
          />
        </div>
      );
    }

    render(<Harness />);

    fireEvent.click(screen.getByTestId('trigger-check'));
    await waitFor(() => {
      expect(screen.getByTestId('updater-install-button')).toBeInTheDocument();
    });

    // 1st attempt: download + install succeed, relaunch fails -> error banner shown
    fireEvent.click(screen.getByTestId('updater-install-button'));
    await waitFor(() => {
      expect(screen.getByTestId('updater-retry-button')).toBeInTheDocument();
    });
    expect(fakeHandle.download).toHaveBeenCalledTimes(1);
    expect(fakeHandle.install).toHaveBeenCalledTimes(1);
    expect(relaunchImpl).toHaveBeenCalledTimes(1);

    // Click Retry on error banner -> must invoke relaunch directly via installAndRestart without re-downloading/re-installing
    fireEvent.click(screen.getByTestId('updater-retry-button'));
    await waitFor(() => {
      expect(relaunchImpl).toHaveBeenCalledTimes(2);
    });
    expect(fakeHandle.download).toHaveBeenCalledTimes(1);
    expect(fakeHandle.install).toHaveBeenCalledTimes(1);
    expect(checkImpl).toHaveBeenCalledTimes(1);
  });
});
