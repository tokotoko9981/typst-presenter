// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { ThemeProvider } from '../../src/core/theme/ThemeContext.tsx';
import type { AudienceSyncCommand } from '../../src/features/presenter/hooks/useAudienceSync.ts';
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
});
