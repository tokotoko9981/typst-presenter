// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import type { AppUpdateHandle } from '../../src/core/platform/DesktopBridge.ts';
import { ThemeProvider } from '../../src/core/theme/ThemeContext.tsx';

const mockSetCloseGuard = vi.fn<(enabled: boolean) => Promise<void>>(async () => {});
const mockStopTypstWatch = vi.fn(async () => {});
const mockCheckForAppUpdate = vi.fn<() => Promise<AppUpdateHandle | null>>(async () => null);
const mockRelaunchApp = vi.fn(async () => {});
const mockIsAnyWindowFullscreen = vi.fn<() => Promise<boolean>>(async () => false);
let mockFullscreenListeners: Array<(isFullscreen: boolean) => void> = [];
const mockListenWindowFullscreenChanged = vi.fn<
  (handler: (isFullscreen: boolean) => void) => Promise<() => void>
>(async (handler) => {
  mockFullscreenListeners.push(handler);
  return () => {
    mockFullscreenListeners = mockFullscreenListeners.filter((fn) => fn !== handler);
  };
});

vi.mock('../../src/core/platform/DesktopBridge.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/platform/DesktopBridge.ts')>();
  return {
    ...actual,
    setCloseGuard: (...args: Parameters<typeof actual.setCloseGuard>) => mockSetCloseGuard(...args),
    stopTypstWatch: (...args: Parameters<typeof actual.stopTypstWatch>) => mockStopTypstWatch(...args),
    checkForAppUpdate: () => mockCheckForAppUpdate(),
    relaunchApp: () => mockRelaunchApp(),
    isAnyWindowFullscreen: () => mockIsAnyWindowFullscreen(),
    listenWindowFullscreenChanged: (handler: (isFullscreen: boolean) => void) =>
      mockListenWindowFullscreenChanged(handler),
  };
});

import { usePresenterController } from '../../src/features/presenter/hooks/usePresenterController.ts';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>{children}</I18nProvider>
    </ThemeProvider>
  );
}

function setTauriRuntime(enabled: boolean) {
  const w = window as unknown as { __TAURI_INTERNALS__?: { invoke: unknown } };
  if (enabled) {
    w.__TAURI_INTERNALS__ = { invoke: vi.fn() };
  } else {
    delete w.__TAURI_INTERNALS__;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFullscreenListeners = [];
  mockIsAnyWindowFullscreen.mockResolvedValue(false);
  mockSetCloseGuard.mockResolvedValue(undefined);
  mockStopTypstWatch.mockResolvedValue(undefined);
  mockCheckForAppUpdate.mockResolvedValue(null);
  mockRelaunchApp.mockResolvedValue(undefined);
  setTauriRuntime(true);
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: null,
  });
});

afterEach(() => {
  cleanup();
  setTauriRuntime(false);
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: null,
  });
});

describe('usePresenterController updater wiring', () => {
  it('disables close guard and stops Typst watch after download and before install/relaunch', async () => {
    const order: string[] = [];
    mockSetCloseGuard.mockImplementation(async (enabled?: boolean) => {
      if (enabled === false) {
        order.push('setCloseGuard(false)');
      }
    });
    mockStopTypstWatch.mockImplementation(async () => {
      order.push('stopTypstWatch');
    });
    mockRelaunchApp.mockImplementation(async () => {
      order.push('relaunchApp');
    });

    const fakeUpdate: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      download: vi.fn(async () => {
        order.push('download');
      }),
      install: vi.fn(async () => {
        order.push('install');
      }),
      close: vi.fn(async () => {}),
    };
    mockCheckForAppUpdate.mockResolvedValue(fakeUpdate);

    const { result } = renderHook(() => usePresenterController(), { wrapper });

    await act(async () => {
      await result.current.updater.checkForUpdates();
    });

    expect(result.current.updater.status).toBe('available');
    expect(result.current.updater.canInstallNow).toBe(true);

    order.length = 0;
    let ok = false;
    await act(async () => {
      ok = await result.current.updater.installAndRestart();
    });

    expect(ok).toBe(true);
    expect(mockSetCloseGuard).toHaveBeenCalledWith(false);
    expect(mockStopTypstWatch).toHaveBeenCalledTimes(1);
    expect(mockRelaunchApp).toHaveBeenCalledTimes(1);
    expect(order[0]).toBe('download');
    expect(order.slice(-2)).toEqual(['install', 'relaunchApp']);
    expect(order.slice(1, -2)).toEqual(
      expect.arrayContaining(['setCloseGuard(false)', 'stopTypstWatch']),
    );
  });

  it('restores guardEnabled and CloseGuard when install() or relaunch() fails', async () => {
    const installFailUpdate: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.0',
      download: vi.fn(async () => {}),
      install: vi.fn(async () => {
        throw new Error('install error');
      }),
      close: vi.fn(async () => {}),
    };
    mockCheckForAppUpdate.mockResolvedValueOnce(installFailUpdate);

    const { result } = renderHook(() => usePresenterController(), { wrapper });

    act(() => {
      result.current.desktop.setGuardEnabled(true);
    });
    expect(result.current.desktop.guardEnabled).toBe(true);

    await act(async () => {
      await result.current.updater.checkForUpdates();
    });

    mockSetCloseGuard.mockClear();
    await act(async () => {
      const ok = await result.current.updater.installAndRestart();
      expect(ok).toBe(false);
    });

    expect(result.current.desktop.guardEnabled).toBe(true);
    expect(mockSetCloseGuard).toHaveBeenCalledWith(false);
    expect(mockSetCloseGuard).toHaveBeenLastCalledWith(true);

    // Also verify rollback when relaunchApp() fails
    const relaunchFailUpdate: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.1',
      download: vi.fn(async () => {}),
      install: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    mockCheckForAppUpdate.mockResolvedValueOnce(relaunchFailUpdate);
    mockRelaunchApp.mockRejectedValueOnce(new Error('relaunch error'));

    await act(async () => {
      await result.current.updater.checkForUpdates();
    });

    mockSetCloseGuard.mockClear();
    await act(async () => {
      const ok = await result.current.updater.installAndRestart();
      expect(ok).toBe(false);
    });

    expect(result.current.desktop.guardEnabled).toBe(true);
    expect(mockSetCloseGuard).toHaveBeenCalledWith(false);
    expect(mockSetCloseGuard).toHaveBeenLastCalledWith(true);

    // When guardEnabled was false before install, rollback keeps it false
    act(() => {
      result.current.desktop.setGuardEnabled(false);
    });
    const guardOffFailUpdate: AppUpdateHandle = {
      currentVersion: '0.6.3',
      version: '0.7.2',
      download: vi.fn(async () => {}),
      install: vi.fn(async () => {
        throw new Error('install error while guard off');
      }),
      close: vi.fn(async () => {}),
    };
    mockCheckForAppUpdate.mockResolvedValueOnce(guardOffFailUpdate);

    await act(async () => {
      await result.current.updater.checkForUpdates();
    });

    mockSetCloseGuard.mockClear();
    await act(async () => {
      const ok = await result.current.updater.installAndRestart();
      expect(ok).toBe(false);
    });

    expect(result.current.desktop.guardEnabled).toBe(false);
    expect(mockSetCloseGuard).not.toHaveBeenCalledWith(true);
  });

  it('tracks document fullscreenchange events for updater safety', () => {
    const { result } = renderHook(() => usePresenterController(), { wrapper });

    expect(result.current.updater.canInstallNow).toBe(true);
    expect(result.current.updater.safetyReasons).toEqual([]);

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: document.documentElement,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(result.current.updater.canInstallNow).toBe(false);
    expect(result.current.updater.safetyReasons).toContain('fullscreen');
  });

  it('tracks native Tauri fullscreen state via isAnyWindowFullscreen and window-fullscreen-changed even when DOM fullscreen is false', async () => {
    mockIsAnyWindowFullscreen.mockResolvedValueOnce(true);

    const { result } = renderHook(() => usePresenterController(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });

    expect(document.fullscreenElement).toBeNull();
    expect(result.current.updater.canInstallNow).toBe(false);
    expect(result.current.updater.safetyReasons).toContain('fullscreen');

    // Native fullscreen exits via window-fullscreen-changed event
    act(() => {
      for (const listener of mockFullscreenListeners) {
        listener(false);
      }
    });

    expect(result.current.updater.canInstallNow).toBe(true);
    expect(result.current.updater.safetyReasons).toEqual([]);

    // Native fullscreen re-enters via window-fullscreen-changed event
    act(() => {
      for (const listener of mockFullscreenListeners) {
        listener(true);
      }
    });

    expect(result.current.updater.canInstallNow).toBe(false);
    expect(result.current.updater.safetyReasons).toContain('fullscreen');
  });
});
