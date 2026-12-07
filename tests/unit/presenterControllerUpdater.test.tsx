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

vi.mock('../../src/core/platform/DesktopBridge.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/platform/DesktopBridge.ts')>();
  return {
    ...actual,
    setCloseGuard: (...args: Parameters<typeof actual.setCloseGuard>) => mockSetCloseGuard(...args),
    stopTypstWatch: (...args: Parameters<typeof actual.stopTypstWatch>) => mockStopTypstWatch(...args),
    checkForAppUpdate: () => mockCheckForAppUpdate(),
    relaunchApp: () => mockRelaunchApp(),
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
  it('disables close guard and stops Typst watch before relaunching', async () => {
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
      downloadAndInstall: vi.fn(async () => {
        order.push('downloadAndInstall');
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
    expect(order[0]).toBe('downloadAndInstall');
    expect(order[order.length - 1]).toBe('relaunchApp');
    expect(order.slice(1, -1)).toEqual(
      expect.arrayContaining(['setCloseGuard(false)', 'stopTypstWatch']),
    );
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
});
