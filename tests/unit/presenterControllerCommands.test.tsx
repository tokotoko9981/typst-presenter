// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import type { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import { DEFAULT_ZOOM_STATE } from '../../src/core/sync/types.ts';
import { ThemeProvider } from '../../src/core/theme/ThemeContext.tsx';
import {
  useAudienceSync,
  type AudienceSyncCommand,
  type PresenterSnapshotState,
} from '../../src/features/presenter/hooks/useAudienceSync.ts';
import {
  usePresenterController,
  type PresenterCommandSource,
} from '../../src/features/presenter/hooks/usePresenterController.ts';
import { resetEscapeLayersForTest } from '../../src/features/presenter/hooks/useEscapeLayer.ts';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>{children}</I18nProvider>
    </ThemeProvider>
  );
}

function strictWrapper({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <ThemeProvider>
        <I18nProvider>{children}</I18nProvider>
      </ThemeProvider>
    </StrictMode>
  );
}

afterEach(() => {
  cleanup();
  resetEscapeLayersForTest();
  vi.restoreAllMocks();
});

describe('usePresenterController command routing & invariants', () => {
  it('excludes remote from PresenterCommandSource and keeps controller/console free of render-time ref writes and onShortcut* wrappers', () => {
    // Type-level check: only 'ui' and 'shortcut' are assignable to PresenterCommandSource
    const uiSource: PresenterCommandSource = 'ui';
    const shortcutSource: PresenterCommandSource = 'shortcut';
    expect([uiSource, shortcutSource]).toEqual(['ui', 'shortcut']);
    // @ts-expect-error 'remote' must not be part of PresenterCommandSource
    const invalidRemote: PresenterCommandSource = 'remote';
    expect(invalidRemote).toBe('remote');

    const controllerSrc = readFileSync(
      resolve(process.cwd(), 'src/features/presenter/hooks/usePresenterController.ts'),
      'utf8',
    );
    expect(controllerSrc).not.toMatch(/\bonShortcut[A-Z]/);
    expect(controllerSrc).not.toContain('guardEnabledRef');
    expect(controllerSrc).not.toContain('AudienceRemoteCommand');
    expect(controllerSrc).not.toContain("'remote'");
    expect(controllerSrc).not.toContain("'audience-sync'");
    expect(controllerSrc).not.toContain('laserPoint: stage.laserPointRef.current');
    expect(controllerSrc).not.toContain('spotlightPoint: stage.spotlightPointRef.current');

    const consoleSrc = readFileSync(
      resolve(process.cwd(), 'src/features/presenter/PresenterConsole.tsx'),
      'utf8',
    );
    expect(consoleSrc).not.toContain('useEffect');
  });

  it('dispatches UI and shortcut commands cleanly without audience-sync branches', () => {
    const { result } = renderHook(() => usePresenterController(), { wrapper });

    // toggleCurtain & toggleFreeze & clearStageOverlay
    act(() => {
      result.current.dispatchCommand({ type: 'toggleCurtain', mode: 'black' }, 'ui');
    });
    expect(result.current.stage.curtainMode).toBe('black');

    act(() => {
      result.current.dispatchCommand({ type: 'toggleCurtain', mode: 'white' }, 'shortcut');
    });
    expect(result.current.stage.curtainMode).toBe('white');

    act(() => {
      result.current.dispatchCommand({ type: 'toggleFreeze' }, 'ui');
    });
    expect(result.current.stage.frozen).toBe(true);

    act(() => {
      result.current.dispatchCommand({ type: 'toggleTool', tool: 'pen' }, 'shortcut');
    });
    expect(result.current.stage.pointerTool).toBe('pen');

    const prevPenWidth = result.current.stage.penWidth;
    act(() => {
      result.current.dispatchCommand({ type: 'adjustPenSize', delta: 0.004 }, 'shortcut');
    });
    expect(result.current.stage.penWidth).toBeGreaterThan(prevPenWidth);

    act(() => {
      result.current.dispatchCommand({ type: 'toggleInkVisibility' }, 'ui');
    });
    expect(result.current.stage.inkVisible).toBe(false);

    act(() => {
      result.current.dispatchCommand({ type: 'toggleTool', tool: 'spotlight' }, 'ui');
    });
    const prevSpotRadius = result.current.stage.spotlightRadius;
    act(() => {
      result.current.dispatchCommand({ type: 'adjustSpotlightRadius', delta: 0.04 }, 'shortcut');
    });
    expect(result.current.stage.spotlightRadius).toBeGreaterThan(prevSpotRadius);

    act(() => {
      result.current.dispatchCommand({ type: 'toggleZoomMode' }, 'shortcut');
    });
    expect(result.current.stage.zoomMode).toBe(true);

    act(() => {
      result.current.dispatchCommand({ type: 'resetZoom' }, 'ui');
    });
    expect(result.current.stage.zoomMode).toBe(false);

    act(() => {
      result.current.dispatchCommand({ type: 'clearInk' }, 'ui');
      result.current.dispatchCommand({ type: 'clearStageOverlay' }, 'shortcut');
    });
    expect(result.current.stage.curtainMode).toBe('none');
    expect(result.current.stage.pointerTool).toBe('none');

    act(() => {
      result.current.dispatchCommand({ type: 'openStatsModal' }, 'shortcut');
    });
    expect(result.current.ui.activeModal).toBe('stats');

    // Navigation commands should be safe no-ops when no deck is loaded
    act(() => {
      result.current.dispatchCommand({ type: 'navigate', page: 2 }, 'ui');
      result.current.dispatchCommand({ type: 'navigateDelta', delta: 1 }, 'shortcut');
      result.current.dispatchCommand({ type: 'navigateFirst' }, 'ui');
      result.current.dispatchCommand({ type: 'navigateLast' }, 'shortcut');
    });
    expect(result.current.deck.currentPage).toBe(1);
  });

  it('handles AudienceSyncCommand via handleAudienceSyncCommand separately from dispatchCommand', () => {
    const { result } = renderHook(() => usePresenterController(), { wrapper });

    const toggleBlack: AudienceSyncCommand = { type: 'toggleCurtain', mode: 'black' };
    act(() => {
      result.current.handleAudienceSyncCommand(toggleBlack);
    });
    expect(result.current.stage.curtainMode).toBe('black');

    const toggleWhite: AudienceSyncCommand = { type: 'toggleCurtain', mode: 'white' };
    act(() => {
      result.current.handleAudienceSyncCommand(toggleWhite);
    });
    expect(result.current.stage.curtainMode).toBe('white');

    // Navigation commands safely no-op without deck
    act(() => {
      result.current.handleAudienceSyncCommand({ type: 'navigateDelta', delta: 1 });
      result.current.handleAudienceSyncCommand({ type: 'navigateFirst' });
      result.current.handleAudienceSyncCommand({ type: 'navigateLast' });
    });
    expect(result.current.deck.currentPage).toBe(1);
  });

  it('routes keyboard shortcuts directly through dispatchCommand inside StrictMode and clears overlay on Escape', () => {
    const { result } = renderHook(() => usePresenterController(), { wrapper: strictWrapper });

    act(() => {
      fireEvent.keyDown(window, { key: 'b' });
    });
    expect(result.current.stage.curtainMode).toBe('black');

    act(() => {
      fireEvent.keyDown(window, { key: 'l' });
    });
    expect(result.current.stage.pointerTool).toBe('laser');

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.stage.curtainMode).toBe('none');
    expect(result.current.stage.pointerTool).toBe('none');
  });

  it('auto-closes all open popovers inside usePresenterController when Typst drawer opens', () => {
    const { result } = renderHook(() => usePresenterController(), { wrapper });

    act(() => {
      result.current.ui.setExportMenuOpen(true);
      result.current.ui.setMasterMenuOpen(true);
      result.current.ui.setOpenFileMenuOpen(true);
      result.current.ui.setTimerSettingsOpen(true);
      result.current.ui.setLaserMenuAnchor({ top: 10, left: 10 });
      result.current.ui.setReadingTimeAnchor({ top: 20, left: 20 });
    });

    expect(result.current.ui.exportMenuOpen).toBe(true);
    expect(result.current.ui.masterMenuOpen).toBe(true);

    act(() => {
      result.current.deck.typstLive.setDrawerOpen(true);
    });

    expect(result.current.ui.exportMenuOpen).toBe(false);
    expect(result.current.ui.masterMenuOpen).toBe(false);
    expect(result.current.ui.openFileMenuOpen).toBe(false);
    expect(result.current.ui.timerSettingsOpen).toBe(false);
    expect(result.current.ui.laserMenuAnchor).toBeNull();
    expect(result.current.ui.readingTimeAnchor).toBeNull();
  });

  it('delivers SyncBridge REQUEST_NAVIGATE and REQUEST_ACTION messages to the latest onSyncCommand callback', () => {
    const channels: Array<{
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null;
      postMessage: (data: unknown) => void;
      close: () => void;
    }> = [];

    class MockBroadcastChannel {
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        channels.push(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name) {
            ch.onmessage?.({ data } as MessageEvent);
          }
        }
      }
      close() {
        const idx = channels.indexOf(this);
        if (idx >= 0) channels.splice(idx, 1);
      }
    }

    const origBC = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: MockBroadcastChannel,
    });

    const receivedFirst: AudienceSyncCommand[] = [];
    const receivedUpdated: AudienceSyncCommand[] = [];
    const syncBridgeRef = { current: null as SyncBridge | null };
    const snapshot: PresenterSnapshotState = {
      meta: null,
      currentPage: 1,
      cropMode: 'full',
      swapSplitHalves: false,
      curtainMode: 'none',
      frozen: false,
      strokesByPage: {},
      inkVisible: true,
      pointerTool: 'none',
      laserColor: '#ef4444',
      spotlightRadius: 0.16,
      zoomState: DEFAULT_ZOOM_STATE,
      qrOverlay: { visible: false, url: '', label: '' },
      audienceProgressBar: false,
    };

    try {
      const { rerender, unmount } = renderHook(
        ({ onSyncCommand }: { onSyncCommand: (cmd: AudienceSyncCommand) => void }) =>
          useAudienceSync({
            sessionId: 'pr1-sync-cmd',
            syncBridgeRef,
            snapshot,
            onSyncCommand,
          }),
        {
          initialProps: {
            onSyncCommand: (cmd: AudienceSyncCommand) => {
              receivedFirst.push(cmd);
            },
          },
        },
      );

      const peer = new MockBroadcastChannel('typst-presenter-sync-pr1-sync-cmd');
      act(() => {
        peer.postMessage({ type: 'REQUEST_NAVIGATE', delta: 1 });
        peer.postMessage({ type: 'REQUEST_NAVIGATE', delta: -1 });
        peer.postMessage({ type: 'REQUEST_ACTION', action: 'first' });
        peer.postMessage({ type: 'REQUEST_ACTION', action: 'last' });
        peer.postMessage({ type: 'REQUEST_ACTION', action: 'toggle-blackout' });
        peer.postMessage({ type: 'REQUEST_ACTION', action: 'toggle-whiteout' });
      });

      expect(receivedFirst).toEqual([
        { type: 'navigateDelta', delta: 1 },
        { type: 'navigateDelta', delta: -1 },
        { type: 'navigateFirst' },
        { type: 'navigateLast' },
        { type: 'toggleCurtain', mode: 'black' },
        { type: 'toggleCurtain', mode: 'white' },
      ]);

      // Re-render with a new callback and verify useLayoutEffect keeps onSyncCommandRef fresh
      rerender({
        onSyncCommand: (cmd: AudienceSyncCommand) => {
          receivedUpdated.push(cmd);
        },
      });
      act(() => {
        peer.postMessage({ type: 'REQUEST_NAVIGATE', delta: 1 });
      });

      expect(receivedFirst).toHaveLength(6);
      expect(receivedUpdated).toEqual([{ type: 'navigateDelta', delta: 1 }]);

      peer.close();
      unmount();
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: origBC,
      });
    }
  });
});
