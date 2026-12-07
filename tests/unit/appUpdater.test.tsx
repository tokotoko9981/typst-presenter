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

function createFakeUpdate(version = '0.7.0'): AppUpdateHandle {
  return {
    currentVersion: '0.6.3',
    version,
    body: 'Release notes',
    downloadAndInstall: vi.fn(async (onProgress) => {
      onProgress?.({ event: 'Started', contentLength: 200 });
      onProgress?.({ event: 'Progress', chunkLength: 100 });
      onProgress?.({ event: 'Progress', chunkLength: 100 });
      onProgress?.({ event: 'Finished' });
    }),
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

  it('blocks installAndRestart while presenting, and runs onBeforeRelaunch before relaunch when safe', async () => {
    const update = createFakeUpdate('0.7.0');
    const checkImpl = vi.fn().mockResolvedValue(update);
    const callOrder: string[] = [];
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
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();

    // Safe once audience window disconnects
    rerender({ audienceConnected: false });
    await act(async () => {
      installed = await result.current.installAndRestart();
    });
    expect(installed).toBe(true);
    expect(result.current.progressPercent).toBe(100);
    expect(result.current.status).toBe('installing');
    expect(callOrder).toEqual(['before-relaunch', 'relaunch']);
  });

  it('persists dismissed update version in sessionStorage', async () => {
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

  it('prevents concurrent installAndRestart calls and surfaces download errors cleanly', async () => {
    let rejectDownload!: (err: Error) => void;
    const update: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      downloadAndInstall: vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectDownload = reject;
          }),
      ),
    };
    const checkImpl = vi.fn().mockResolvedValue(update);
    const relaunchImpl = vi.fn();

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 10_000,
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
    expect(update.downloadAndInstall).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectDownload(new Error('signature mismatch'));
      const firstResult = await firstPromise;
      expect(firstResult).toBe(false);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('signature mismatch');
    expect(relaunchImpl).not.toHaveBeenCalled();
  });
});
