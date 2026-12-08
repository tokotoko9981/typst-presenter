import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkForAppUpdate,
  relaunchApp,
  type AppUpdateHandle,
} from '../../src/core/platform/DesktopBridge.ts';
import { evaluateUpdateSafety } from '../../src/core/platform/updaterSafety.ts';
import {
  DISMISSED_UPDATE_VERSION_KEY,
  useAppUpdater,
} from '../../src/features/presenter/hooks/useAppUpdater.ts';

function setTauriMock(enabled: boolean) {
  const win = window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } };
  if (enabled) {
    win.__TAURI_INTERNALS__ = { invoke: vi.fn() };
  } else {
    delete win.__TAURI_INTERNALS__;
  }
}

function createFakeUpdate(version = '0.7.0', callOrder?: string[]): AppUpdateHandle {
  return {
    currentVersion: '0.6.3',
    version,
    body: 'Release notes',
    download: vi.fn(async (onProgress) => {
      callOrder?.push('download');
      onProgress?.({ event: 'Started', contentLength: 200 });
      onProgress?.({ event: 'Progress', chunkLength: 100 });
      onProgress?.({ event: 'Progress', chunkLength: 100 });
      onProgress?.({ event: 'Finished' });
    }),
    install: vi.fn(async () => {
      callOrder?.push('install');
    }),
    close: vi.fn(async () => {}),
  };
}

describe('evaluateUpdateSafety', () => {
  it('returns safe only when timer, audience, and fullscreen are all inactive', () => {
    expect(
      evaluateUpdateSafety({ timerRunning: false, audienceConnected: false, isFullscreen: false }),
    ).toEqual({ safe: true, reasons: [] });

    expect(
      evaluateUpdateSafety({ timerRunning: true, audienceConnected: false, isFullscreen: false }),
    ).toEqual({ safe: false, reasons: ['timer-running'] });

    expect(
      evaluateUpdateSafety({ timerRunning: true, audienceConnected: true, isFullscreen: true }),
    ).toEqual({
      safe: false,
      reasons: ['timer-running', 'audience-connected', 'fullscreen'],
    });
  });
});

describe('DesktopBridge updater no-op outside Tauri', () => {
  afterEach(() => {
    setTauriMock(false);
  });

  it('returns null / resolves cleanly in Web/PWA runtime', async () => {
    setTauriMock(false);
    expect(await checkForAppUpdate()).toBeNull();
    await expect(relaunchApp()).resolves.toBeUndefined();
  });
});

describe('useAppUpdater', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    setTauriMock(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    setTauriMock(false);
    vi.restoreAllMocks();
  });

  it('does nothing on startup outside Tauri runtime', async () => {
    setTauriMock(false);
    const checkImpl = vi.fn().mockResolvedValue(createFakeUpdate());
    renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 100,
        checkImpl,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(checkImpl).not.toHaveBeenCalled();
  });

  it('suppresses silent startup check when presenting, and runs when idle', async () => {
    const checkImpl = vi.fn().mockResolvedValue(createFakeUpdate('0.7.0'));
    const blocked = renderHook(() =>
      useAppUpdater({
        timerRunning: true,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 100,
        checkImpl,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(checkImpl).not.toHaveBeenCalled();
    blocked.unmount();

    const idle = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 100,
        checkImpl,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(checkImpl).toHaveBeenCalledTimes(1);
    expect(idle.result.current.status).toBe('available');
    expect(idle.result.current.availableUpdate?.version).toBe('0.7.0');
    expect(idle.result.current.dismissed).toBe(false);
  });

  it('keeps startup check errors silent and surfaces manual check results', async () => {
    const checkImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('network timeout'));

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 100,
        checkImpl,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.errorMessage).toBeNull();

    await act(async () => {
      await result.current.checkForUpdates();
    });
    expect(result.current.status).toBe('up-to-date');

    await act(async () => {
      await result.current.checkForUpdates();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('network timeout');
  });

  it('blocks installAndRestart while presenting, and runs download -> onBeforeRelaunch -> install -> relaunch when safe', async () => {
    const callOrder: string[] = [];
    const update = createFakeUpdate('0.7.0', callOrder);
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onBeforeRelaunch = vi.fn(async () => {
      callOrder.push('before-relaunch');
    });
    const relaunchImpl = vi.fn(async () => {
      callOrder.push('relaunch');
    });

    const { result, rerender } = renderHook(
      (props: { audienceConnected: boolean }) =>
        useAppUpdater({
          timerRunning: false,
          audienceConnected: props.audienceConnected,
          isFullscreen: false,
          startupDelayMs: 10_000,
          onBeforeRelaunch,
          checkImpl,
          relaunchImpl,
        }),
      { initialProps: { audienceConnected: true } },
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });
    expect(result.current.status).toBe('available');

    // Blocked while audience window is connected
    let installed = true;
    await act(async () => {
      installed = await result.current.installAndRestart();
    });
    expect(installed).toBe(false);
    expect(result.current.blockedReasons).toEqual(['audience-connected']);
    expect(update.download).not.toHaveBeenCalled();
    expect(update.install).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();

    // Safe once audience window disconnects
    rerender({ audienceConnected: false });
    await act(async () => {
      installed = await result.current.installAndRestart();
    });
    expect(installed).toBe(true);
    expect(result.current.progressPercent).toBe(100);
    expect(result.current.status).toBe('installing');
    expect(callOrder).toEqual(['download', 'before-relaunch', 'install', 'relaunch']);
  });

  it('aborts install before onBeforeRelaunch/install/relaunch if presentation starts during download (TOCTOU) and skips re-download on retry', async () => {
    let resolveDownload!: () => void;
    const callOrder: string[] = [];
    const update: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      download: vi.fn(
        (onProgress) =>
          new Promise<void>((resolve) => {
            callOrder.push('download');
            onProgress?.({ event: 'Started', contentLength: 100 });
            resolveDownload = () => {
              onProgress?.({ event: 'Progress', chunkLength: 100 });
              onProgress?.({ event: 'Finished' });
              resolve();
            };
          }),
      ),
      install: vi.fn(async () => {
        callOrder.push('install');
      }),
      close: vi.fn(async () => {}),
    };
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onBeforeRelaunch = vi.fn(async () => {
      callOrder.push('before-relaunch');
    });
    const relaunchImpl = vi.fn(async () => {
      callOrder.push('relaunch');
    });

    const { result, rerender } = renderHook(
      (props: { timerRunning: boolean }) =>
        useAppUpdater({
          timerRunning: props.timerRunning,
          audienceConnected: false,
          isFullscreen: false,
          startupDelayMs: 10_000,
          onBeforeRelaunch,
          checkImpl,
          relaunchImpl,
        }),
      { initialProps: { timerRunning: false } },
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    let firstAttempt!: Promise<boolean>;
    act(() => {
      firstAttempt = result.current.installAndRestart();
    });
    expect(result.current.status).toBe('downloading');

    // Presenter starts timer while download is still in flight
    rerender({ timerRunning: true });

    let firstOk = true;
    await act(async () => {
      resolveDownload();
      firstOk = await firstAttempt;
    });

    expect(firstOk).toBe(false);
    expect(result.current.status).toBe('available');
    expect(result.current.blockedReasons).toEqual(['timer-running']);
    expect(onBeforeRelaunch).not.toHaveBeenCalled();
    expect(update.install).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();

    // Once timer stops, retrying installAndRestart skips download and runs install/relaunch
    rerender({ timerRunning: false });
    let secondOk = false;
    await act(async () => {
      secondOk = await result.current.installAndRestart();
    });

    expect(secondOk).toBe(true);
    expect(update.download).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['download', 'before-relaunch', 'install', 'relaunch']);
  });

  it('invokes onRelaunchFailed rollback when install() or relaunch() throws after onBeforeRelaunch', async () => {
    const installFailUpdate = createFakeUpdate('0.7.0');
    installFailUpdate.install = vi.fn().mockRejectedValue(new Error('installer failed'));
    const relaunchFailUpdate = createFakeUpdate('0.7.1');

    const checkImpl = vi
      .fn()
      .mockResolvedValueOnce(installFailUpdate)
      .mockResolvedValueOnce(relaunchFailUpdate);
    const onBeforeRelaunch = vi.fn(async () => {});
    const onRelaunchFailed = vi.fn(async () => {});
    const relaunchImpl = vi.fn().mockRejectedValue(new Error('relaunch failed'));

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        onBeforeRelaunch,
        onRelaunchFailed,
        checkImpl,
        relaunchImpl,
      }),
    );

    // Case 1: install() fails
    await act(async () => {
      await result.current.checkForUpdates();
    });
    let ok = true;
    await act(async () => {
      ok = await result.current.installAndRestart();
    });
    expect(ok).toBe(false);
    expect(onBeforeRelaunch).toHaveBeenCalledTimes(1);
    expect(onRelaunchFailed).toHaveBeenCalledTimes(1);
    expect(relaunchImpl).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('installer failed');

    // Case 2: relaunch() fails
    await act(async () => {
      await result.current.checkForUpdates();
    });
    await act(async () => {
      ok = await result.current.installAndRestart();
    });
    expect(ok).toBe(false);
    expect(onBeforeRelaunch).toHaveBeenCalledTimes(2);
    expect(relaunchFailUpdate.install).toHaveBeenCalledTimes(1);
    expect(relaunchImpl).toHaveBeenCalledTimes(1);
    expect(onRelaunchFailed).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('relaunch failed');
  });

  it('persists dismissed update version in sessionStorage only when status is available', async () => {
    const checkImpl = vi.fn().mockResolvedValue(createFakeUpdate('0.7.0'));
    const { result, unmount } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 50,
        checkImpl,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.dismissed).toBe(false);

    act(() => {
      result.current.dismissBanner();
    });
    expect(result.current.dismissed).toBe(true);
    expect(sessionStorage.getItem(DISMISSED_UPDATE_VERSION_KEY)).toBe('0.7.0');
    unmount();

    // Re-mounting in the same session keeps the same version dismissed
    const second = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 50,
        checkImpl,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(second.result.current.status).toBe('available');
    expect(second.result.current.dismissed).toBe(true);
  });

  it('does not record dismissed version in sessionStorage when dismissing an error banner', async () => {
    const failingUpdate = createFakeUpdate('0.7.0');
    failingUpdate.download = vi.fn().mockRejectedValue(new Error('download timeout'));
    const checkImpl = vi.fn().mockResolvedValue(failingUpdate);

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        checkImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });
    await act(async () => {
      await result.current.installAndRestart();
    });
    expect(result.current.status).toBe('error');

    act(() => {
      result.current.dismissBanner();
    });
    expect(result.current.dismissed).toBe(true);
    expect(sessionStorage.getItem(DISMISSED_UPDATE_VERSION_KEY)).toBeNull();
  });

  it('prevents concurrent checkForUpdates calls and discards stale startup check results', async () => {
    let resolveStartup!: (u: AppUpdateHandle | null) => void;
    let resolveManual!: (u: AppUpdateHandle | null) => void;
    const staleStartupUpdate = createFakeUpdate('0.7.0-rc1');
    const manualUpdate = createFakeUpdate('0.7.0');

    const checkImpl = vi
      .fn<() => Promise<AppUpdateHandle | null>>()
      .mockImplementationOnce(
        () =>
          new Promise<AppUpdateHandle | null>((resolve) => {
            resolveStartup = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<AppUpdateHandle | null>((resolve) => {
            resolveManual = resolve;
          }),
      );

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 50,
        checkImpl,
      }),
    );

    // Trigger silent startup check (in-flight)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(checkImpl).toHaveBeenCalledTimes(1);

    // Manual check starts while startup check is still in-flight; concurrent second manual check is suppressed
    let firstManual!: Promise<AppUpdateHandle | null>;
    let secondManualResult: AppUpdateHandle | null = manualUpdate;
    await act(async () => {
      firstManual = result.current.checkForUpdates();
      secondManualResult = await result.current.checkForUpdates();
    });
    expect(secondManualResult).toBeNull();
    expect(checkImpl).toHaveBeenCalledTimes(2);

    // Resolve manual check first
    await act(async () => {
      resolveManual(manualUpdate);
      await firstManual;
    });
    expect(result.current.status).toBe('available');
    expect(result.current.availableUpdate?.version).toBe('0.7.0');

    // Stale startup check resolves later: must be discarded and closed without overwriting state
    await act(async () => {
      resolveStartup(staleStartupUpdate);
      await Promise.resolve();
    });
    expect(staleStartupUpdate.close).toHaveBeenCalledTimes(1);
    expect(result.current.availableUpdate?.version).toBe('0.7.0');
  });

  it('defers update.close() until finally when unmounted during download', async () => {
    let resolveDownload!: () => void;
    const closeMock = vi.fn(async () => {});
    const update: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      download: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveDownload = resolve;
          }),
      ),
      install: vi.fn(async () => {}),
      close: closeMock,
    };
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onBeforeRelaunch = vi.fn(async () => {});
    const relaunchImpl = vi.fn(async () => {});

    const { result, unmount } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        onBeforeRelaunch,
        checkImpl,
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    let installPromise!: Promise<boolean>;
    act(() => {
      installPromise = result.current.installAndRestart();
    });

    // Unmount while download is in-flight: close() must not be called immediately
    unmount();
    expect(closeMock).not.toHaveBeenCalled();

    // Once download settles, finally closes the handle and skips install/relaunch
    await act(async () => {
      resolveDownload();
      const ok = await installPromise;
      expect(ok).toBe(false);
    });
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(onBeforeRelaunch).not.toHaveBeenCalled();
    expect(update.install).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();
  });

  it('prevents concurrent installAndRestart calls and surfaces download errors cleanly', async () => {
    let rejectDownload!: (err: Error) => void;
    const update: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      download: vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectDownload = reject;
          }),
      ),
      install: vi.fn(async () => {}),
    };
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onRelaunchFailed = vi.fn();
    const relaunchImpl = vi.fn();

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        onRelaunchFailed,
        checkImpl,
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    let firstPromise!: Promise<boolean>;
    let secondResult = true;
    await act(async () => {
      firstPromise = result.current.installAndRestart();
      secondResult = await result.current.installAndRestart();
    });
    expect(secondResult).toBe(false);
    expect(update.download).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectDownload(new Error('signature mismatch'));
      const firstResult = await firstPromise;
      expect(firstResult).toBe(false);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('signature mismatch');
    expect(onRelaunchFailed).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();
  });

  it('invokes onRelaunchFailed rollback when onBeforeRelaunch throws midway', async () => {
    const update = createFakeUpdate('0.7.1');
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onBeforeRelaunch = vi.fn(async () => {
      throw new Error('failed to disable close guard');
    });
    const onRelaunchFailed = vi.fn(async () => {});
    const relaunchImpl = vi.fn(async () => {});

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        onBeforeRelaunch,
        onRelaunchFailed,
        checkImpl,
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.installAndRestart();
    });

    expect(ok).toBe(false);
    expect(onBeforeRelaunch).toHaveBeenCalledTimes(1);
    expect(onRelaunchFailed).toHaveBeenCalledTimes(1);
    expect(update.install).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.progressPercent).toBeNull();
    expect(result.current.errorMessage).toBe('failed to disable close guard');
  });

  it('resets progressPercent to null when download fails after partial progress', async () => {
    const update: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.1',
      download: vi.fn(async (onProgress) => {
        onProgress?.({ event: 'Started', contentLength: 200 });
        onProgress?.({ event: 'Progress', chunkLength: 100 });
        throw new Error('connection reset');
      }),
      install: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const checkImpl = vi.fn().mockResolvedValue(update);

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        checkImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    await act(async () => {
      const ok = await result.current.installAndRestart();
      expect(ok).toBe(false);
    });

    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('connection reset');
    expect(result.current.progressPercent).toBeNull();
  });

  it('prevents double install() and closes the handle once when retrying after relaunch() failure', async () => {
    const callOrder: string[] = [];
    const update = createFakeUpdate('0.7.1', callOrder);
    const checkImpl = vi.fn().mockResolvedValue(update);
    const onBeforeRelaunch = vi.fn(async () => {
      callOrder.push('before-relaunch');
    });
    const onRelaunchFailed = vi.fn(async () => {
      callOrder.push('relaunch-failed');
    });
    const relaunchImpl = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('relaunch blocked'))
      .mockImplementationOnce(async () => {
        callOrder.push('relaunch');
      });

    const { result, unmount } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
        onBeforeRelaunch,
        onRelaunchFailed,
        checkImpl,
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    // First attempt: download + install succeed, relaunch throws
    let firstOk = true;
    await act(async () => {
      firstOk = await result.current.installAndRestart();
    });
    expect(firstOk).toBe(false);
    expect(update.download).toHaveBeenCalledTimes(1);
    expect(update.install).toHaveBeenCalledTimes(1);
    expect(update.close).toHaveBeenCalledTimes(1);
    expect(onRelaunchFailed).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('error');
    expect(result.current.progressPercent).toBeNull();

    // Retry: skips download and install, only runs onBeforeRelaunch + relaunch
    let secondOk = false;
    await act(async () => {
      secondOk = await result.current.installAndRestart();
    });
    expect(secondOk).toBe(true);
    expect(update.download).toHaveBeenCalledTimes(1);
    expect(update.install).toHaveBeenCalledTimes(1);
    expect(relaunchImpl).toHaveBeenCalledTimes(2);
    expect(callOrder).toEqual([
      'download',
      'before-relaunch',
      'install',
      'relaunch-failed',
      'before-relaunch',
      'relaunch',
    ]);

    // Unmount should not double-close an already closed handle
    unmount();
    expect(update.close).toHaveBeenCalledTimes(1);
  });
});
