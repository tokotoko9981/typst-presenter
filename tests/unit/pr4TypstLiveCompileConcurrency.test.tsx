import { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  TypstCliStatus,
  TypstCompileResultEvent,
} from '../../src/core/platform/DesktopBridge.ts';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mockState = vi.hoisted(() => ({
  isTauri: true,
  compileListener: null as ((event: TypstCompileResultEvent) => void | Promise<void>) | null,
  unlistenMock: vi.fn(),
  checkTypstCli: vi.fn(),
  getPlatformInfo: vi.fn(),
  listTypstFonts: vi.fn(),
  pickTypstBinary: vi.fn(),
  pickTypstFile: vi.fn(),
  readCompiledPdf: vi.fn(),
  startTypstWatch: vi.fn(),
  stopTypstWatch: vi.fn(),
  getPrefs: vi.fn(),
  savePrefs: vi.fn(),
}));

vi.mock('../../src/core/platform/DesktopBridge.ts', () => ({
  isTauriRuntime: () => mockState.isTauri,
  checkTypstCli: (...args: unknown[]) => mockState.checkTypstCli(...args),
  getPlatformInfo: (...args: unknown[]) => mockState.getPlatformInfo(...args),
  listTypstFonts: (...args: unknown[]) => mockState.listTypstFonts(...args),
  onTypstCompileResult: (handler: (event: TypstCompileResultEvent) => void | Promise<void>) => {
    mockState.compileListener = handler;
    return Promise.resolve(mockState.unlistenMock);
  },
  pickDirectory: vi.fn().mockResolvedValue(null),
  pickTypstBinary: (...args: unknown[]) => mockState.pickTypstBinary(...args),
  pickTypstFile: (...args: unknown[]) => mockState.pickTypstFile(...args),
  readCompiledPdf: (...args: unknown[]) => mockState.readCompiledPdf(...args),
  startTypstWatch: (...args: unknown[]) => mockState.startTypstWatch(...args),
  stopTypstWatch: (...args: unknown[]) => mockState.stopTypstWatch(...args),
}));

vi.mock('../../src/core/storage/StorageService.ts', () => ({
  storageService: {
    getPrefs: (...args: unknown[]) => mockState.getPrefs(...args),
    savePrefs: (...args: unknown[]) => mockState.savePrefs(...args),
  },
}));

import { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

function makeEvent(overrides: Partial<TypstCompileResultEvent> = {}): TypstCompileResultEvent {
  return {
    buildId: 1,
    filePath: '/decks/talk.typ',
    fileName: 'talk.pdf',
    ok: true,
    durationMs: 42,
    byteLength: 4,
    stderr: '',
    exitCode: 0,
    pdfpcQueryJson: null,
    ...overrides,
  };
}

describe('[H-03] useTypstLiveCompile concurrency, session & lifecycle guards', () => {
  beforeEach(() => {
    mockState.isTauri = true;
    mockState.compileListener = null;
    mockState.unlistenMock.mockReset();
    mockState.checkTypstCli.mockReset().mockResolvedValue({
      available: true,
      version: 'typst 0.13.0',
      path: '/usr/bin/typst',
      source: 'auto',
      error: null,
    } satisfies TypstCliStatus);
    mockState.getPlatformInfo.mockReset().mockResolvedValue({
      runtime: 'tauri',
      os: 'linux',
      arch: 'x86_64',
      version: '0.7.0',
    });
    mockState.listTypstFonts.mockReset().mockResolvedValue([]);
    mockState.pickTypstBinary.mockReset().mockResolvedValue(null);
    mockState.pickTypstFile.mockReset().mockResolvedValue(null);
    mockState.readCompiledPdf.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3, 4]).buffer);
    mockState.startTypstWatch.mockReset().mockResolvedValue(undefined);
    mockState.stopTypstWatch.mockReset().mockResolvedValue(undefined);
    mockState.getPrefs.mockReset().mockResolvedValue({ typstBinaryPath: '' });
    mockState.savePrefs.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('discards out-of-order readCompiledPdf result from an older buildId and ignores stale events', async () => {
    const pdf1 = createDeferred<ArrayBuffer>();
    const pdf2 = createDeferred<ArrayBuffer>();
    mockState.readCompiledPdf
      .mockReturnValueOnce(pdf1.promise)
      .mockReturnValueOnce(pdf2.promise);

    const onCompiledPdf = vi.fn();
    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockState.compileListener).toBeTypeOf('function');

    // Emit build 1 (slow PDF read) then build 2 (fast PDF read)
    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = Promise.resolve(mockState.compileListener!(makeEvent({ buildId: 1, fileName: 'v1.pdf' })));
      p2 = Promise.resolve(mockState.compileListener!(makeEvent({ buildId: 2, fileName: 'v2.pdf' })));
    });

    const bytes2 = new Uint8Array([2, 2, 2]).buffer;
    const bytes1 = new Uint8Array([1, 1, 1]).buffer;

    // Build 2 resolves first
    await act(async () => {
      pdf2.resolve(bytes2);
      await p2;
    });

    expect(onCompiledPdf).toHaveBeenCalledTimes(1);
    expect(onCompiledPdf).toHaveBeenCalledWith(bytes2, 'v2.pdf', null);
    expect(result.current.buildStatus).toBe('ok');

    // Build 1 resolves later -> must be ignored
    await act(async () => {
      pdf1.resolve(bytes1);
      await p1;
    });

    expect(onCompiledPdf).toHaveBeenCalledTimes(1);
    expect(result.current.buildStatus).toBe('ok');

    // A late-arriving stale error event with buildId 1 must not clobber buildId 2 state
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({
          buildId: 1,
          ok: false,
          stderr: 'error: stale failure',
          durationMs: 999,
        }),
      );
    });

    expect(result.current.buildStatus).toBe('ok');
    expect(result.current.diagnostics).toEqual([]);
  });

  it('discards in-flight readCompiledPdf and late compile events after stopWatch()', async () => {
    const pendingPdf = createDeferred<ArrayBuffer>();
    mockState.readCompiledPdf.mockReturnValueOnce(pendingPdf.promise);

    const onCompiledPdf = vi.fn();
    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }));

    await act(async () => {
      await result.current.startWatchPath('/decks/talk.typ');
    });

    let eventPromise!: Promise<void>;
    await act(async () => {
      eventPromise = Promise.resolve(
        mockState.compileListener!(makeEvent({ buildId: 1, filePath: '/decks/talk.typ' })),
      );
    });

    // Stop watching while readCompiledPdf is still pending
    await act(async () => {
      await result.current.stopWatch();
    });

    expect(mockState.stopTypstWatch).toHaveBeenCalledTimes(1);
    expect(result.current.watchedPath).toBeNull();
    expect(result.current.buildStatus).toBe('idle');

    // Now the stale readCompiledPdf resolves -> must not reload or mutate state
    await act(async () => {
      pendingPdf.resolve(new Uint8Array([9, 9]).buffer);
      await eventPromise;
    });

    expect(onCompiledPdf).not.toHaveBeenCalled();
    expect(result.current.watchedPath).toBeNull();
    expect(result.current.buildStatus).toBe('idle');

    // A delayed compile event arriving after stopWatch must also be ignored
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 2, filePath: '/decks/talk.typ', fileName: 'late.pdf' }),
      );
    });

    expect(onCompiledPdf).not.toHaveBeenCalled();
    expect(result.current.watchedPath).toBeNull();
    expect(result.current.buildStatus).toBe('idle');
  });

  it('prevents stale refreshCliStatus response from overwriting a newer custom path check', async () => {
    const slowAutoCheck = createDeferred<TypstCliStatus>();
    const fastCustomCheck = createDeferred<TypstCliStatus>();

    // Initial mount check resolves immediately
    mockState.checkTypstCli
      .mockResolvedValueOnce({
        available: false,
        version: null,
        path: null,
        source: 'auto',
        error: 'not found',
      })
      .mockReturnValueOnce(slowAutoCheck.promise)
      .mockReturnValueOnce(fastCustomCheck.promise);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));

    await act(async () => {
      await Promise.resolve();
    });

    // Start slow refreshCliStatus (auto)
    let slowPromise!: Promise<TypstCliStatus | null>;
    let fastPromise!: Promise<TypstCliStatus | null>;
    await act(async () => {
      slowPromise = result.current.refreshCliStatus();
      fastPromise = result.current.applyTypstBinaryPath('/custom/bin/typst');
    });

    const customStatus: TypstCliStatus = {
      available: true,
      version: 'typst 0.14.0',
      path: '/custom/bin/typst',
      source: 'custom',
      error: null,
    };

    // Newer custom path check finishes first
    await act(async () => {
      fastCustomCheck.resolve(customStatus);
      await fastPromise;
    });

    expect(result.current.typstBinaryPath).toBe('/custom/bin/typst');
    expect(result.current.cliStatus).toEqual(customStatus);
    expect(result.current.checkingCli).toBe(false);

    // Older auto check finishes later -> must NOT overwrite customStatus
    await act(async () => {
      slowAutoCheck.resolve({
        available: false,
        version: null,
        path: null,
        source: 'auto',
        error: 'stale auto error',
      });
      const staleReturn = await slowPromise;
      expect(staleReturn).toBeNull();
    });

    expect(result.current.cliStatus).toEqual(customStatus);
    expect(result.current.typstBinaryPath).toBe('/custom/bin/typst');
    expect(mockState.savePrefs).toHaveBeenCalledWith({ typstBinaryPath: '/custom/bin/typst' });
  });

  it('calls stopTypstWatch on unmount and ignores in-flight async completions after unmount', async () => {
    const pendingPdf = createDeferred<ArrayBuffer>();
    mockState.readCompiledPdf.mockReturnValueOnce(pendingPdf.promise);

    const onCompiledPdf = vi.fn();
    const { unmount } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }));

    await act(async () => {
      await Promise.resolve();
    });

    let eventPromise!: Promise<void>;
    await act(async () => {
      eventPromise = Promise.resolve(mockState.compileListener!(makeEvent({ buildId: 1 })));
    });

    unmount();

    expect(mockState.stopTypstWatch).toHaveBeenCalledTimes(1);
    expect(mockState.unlistenMock).toHaveBeenCalledTimes(1);

    // Resolving after unmount must not invoke onCompiledPdf
    await act(async () => {
      pendingPdf.resolve(new Uint8Array([5, 6]).buffer);
      await eventPromise;
    });

    expect(onCompiledPdf).not.toHaveBeenCalled();
  });

  it('continues accepting typst-compile-result events after React.StrictMode remount', async () => {
    const onCompiledPdf = vi.fn();
    const bytes = new Uint8Array([7, 8, 9]).buffer;
    mockState.readCompiledPdf.mockResolvedValueOnce(bytes);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }), {
      wrapper: StrictMode,
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockState.compileListener).toBeTypeOf('function');

    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 1, filePath: '/decks/strict.typ', fileName: 'strict.pdf' }),
      );
    });

    expect(onCompiledPdf).toHaveBeenCalledTimes(1);
    expect(onCompiledPdf).toHaveBeenCalledWith(bytes, 'strict.pdf', null);
    expect(result.current.buildStatus).toBe('ok');
    expect(result.current.watchedPath).toBe('/decks/strict.typ');
  });

  it('discards old-session events arriving during startWatchPath refreshCliStatus and keeps buildId monotonic', async () => {
    const cliCheckForSwitch = createDeferred<TypstCliStatus>();
    const onCompiledPdf = vi.fn();

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf }));

    await act(async () => {
      await result.current.startWatchPath('/decks/old.typ');
    });

    const oldBytes = new Uint8Array([1, 0]).buffer;
    mockState.readCompiledPdf.mockResolvedValueOnce(oldBytes);
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 5, filePath: '/decks/old.typ', fileName: 'old.pdf' }),
      );
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(1);

    // Queue deferred CLI check for the upcoming switch to /decks/new.typ
    mockState.checkTypstCli.mockReturnValueOnce(cliCheckForSwitch.promise);

    // Begin switching to /decks/new.typ while refreshCliStatus is pending
    let switchPromise!: Promise<boolean>;
    await act(async () => {
      switchPromise = result.current.startWatchPath('/decks/new.typ');
    });

    // Old session emits a compile event while refreshCliStatus is still pending -> must be ignored
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 6, filePath: '/decks/old.typ', fileName: 'old-late.pdf' }),
      );
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(1);
    expect(mockState.readCompiledPdf).toHaveBeenCalledTimes(1);

    // Complete refreshCliStatus -> startTypstWatch runs for /decks/new.typ
    await act(async () => {
      cliCheckForSwitch.resolve({
        available: true,
        version: 'typst 0.13.0',
        path: '/usr/bin/typst',
        source: 'auto',
        error: null,
      });
      const started = await switchPromise;
      expect(started).toBe(true);
    });

    // A stale lower buildId (<= 5) must still be ignored because latestBuildIdRef is monotonic
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 4, filePath: '/decks/old.typ', fileName: 'stale.pdf' }),
      );
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(1);

    // New monotonic buildId from /decks/new.typ is accepted
    const newBytes = new Uint8Array([2, 0]).buffer;
    mockState.readCompiledPdf.mockResolvedValueOnce(newBytes);
    await act(async () => {
      await mockState.compileListener!(
        makeEvent({ buildId: 7, filePath: '/decks/new.typ', fileName: 'new.pdf' }),
      );
    });
    expect(onCompiledPdf).toHaveBeenCalledTimes(2);
    expect(onCompiledPdf).toHaveBeenLastCalledWith(newBytes, 'new.pdf', null);
    expect(result.current.watchedPath).toBe('/decks/new.typ');
  });
});
