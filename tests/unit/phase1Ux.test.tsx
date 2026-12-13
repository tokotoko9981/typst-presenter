import { useCallback } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import type { CurtainMode, PointerTool } from '../../src/core/sync/types.ts';
import { AudienceView } from '../../src/features/audience/AudienceView.tsx';
import { UiGuideOverlay } from '../../src/features/presenter/UiGuideOverlay.tsx';
import {
  BlackoutScreenIcon,
  WhiteoutScreenIcon,
} from '../../src/features/presenter/components/CurtainIcons.tsx';
import type { PresenterCommand } from '../../src/features/presenter/hooks/usePresenterController.ts';
import {
  usePresenterShortcuts,
  type PresenterModalKind,
} from '../../src/features/presenter/hooks/usePresenterShortcuts.ts';

function ShortcutHarness(props: {
  numPages?: number | null;
  currentPage?: number;
  isEditingNotes?: boolean;
  activeModal?: PresenterModalKind;
  closeGuardModalOpen?: boolean;
  onCloseCloseGuardModal?: () => void;
  curtainMode?: CurtainMode;
  pointerTool?: PointerTool;
  onNavigateToSlide?: (page: number) => void;
  onSaveNotesEditor?: () => void;
  onSetActiveModal?: (val: unknown) => void;
  onToggleCurtain?: (target: 'black' | 'white') => void;
  onClearStageOverlay?: () => void;
  onClearInk?: () => void;
}) {
  const dispatchCommand = useCallback(
    (cmd: PresenterCommand) => {
      switch (cmd.type) {
        case 'navigate':
          props.onNavigateToSlide?.(cmd.page);
          break;
        case 'toggleCurtain':
          props.onToggleCurtain?.(cmd.mode);
          break;
        case 'clearStageOverlay':
          props.onClearStageOverlay?.();
          break;
        case 'clearInk':
          props.onClearInk?.();
          break;
        default:
          break;
      }
    },
    [
      props.onNavigateToSlide,
      props.onToggleCurtain,
      props.onClearStageOverlay,
      props.onClearInk,
    ],
  );

  usePresenterShortcuts({
    numPages: props.numPages ?? 5,
    currentPage: props.currentPage ?? 3,
    isEditingNotes: props.isEditingNotes ?? false,
    activeModal: props.activeModal ?? 'none',
    closeGuardModalOpen: props.closeGuardModalOpen ?? false,
    onCloseCloseGuardModal: props.onCloseCloseGuardModal,
    curtainMode: props.curtainMode ?? 'none',
    pointerTool: props.pointerTool ?? 'none',
    dispatchCommand,
    onSaveNotesEditor: props.onSaveNotesEditor ?? vi.fn(),
    onSetActiveModal: (props.onSetActiveModal ?? vi.fn()) as React.Dispatch<
      React.SetStateAction<PresenterModalKind>
    >,
    onSetHelpInitialTab: vi.fn(),
    onOpenNotesEditor: vi.fn(),
  });
  return <input data-testid="editable-input" aria-label="test input" />;
}

describe('Phase 1 UX — usePresenterShortcuts', () => {
  it('supports ., ArrowDown, ArrowUp, Home, and End navigation', () => {
    const onNavigateToSlide = vi.fn();
    const onToggleCurtain = vi.fn();

    render(
      <ShortcutHarness
        numPages={5}
        currentPage={3}
        onNavigateToSlide={onNavigateToSlide}
        onToggleCurtain={onToggleCurtain}
      />,
    );

    fireEvent.keyDown(window, { key: '.' });
    expect(onToggleCurtain).toHaveBeenCalledWith('black');

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(onNavigateToSlide).toHaveBeenCalledWith(4);

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(onNavigateToSlide).toHaveBeenCalledWith(2);

    fireEvent.keyDown(window, { key: 'Home' });
    expect(onNavigateToSlide).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: 'End' });
    expect(onNavigateToSlide).toHaveBeenCalledWith(5);
  });

  it('respects Escape priority: modal > notes editor > stage overlay, and ignores editable inputs', () => {
    const onSaveNotesEditor = vi.fn();
    const onSetActiveModal = vi.fn();
    const onClearStageOverlay = vi.fn();

    const { rerender } = render(
      <ShortcutHarness
        isEditingNotes={true}
        activeModal="help"
        curtainMode="black"
        onSaveNotesEditor={onSaveNotesEditor}
        onSetActiveModal={onSetActiveModal}
        onClearStageOverlay={onClearStageOverlay}
      />,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSetActiveModal).toHaveBeenCalledWith('none');
    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    rerender(
      <ShortcutHarness
        isEditingNotes={true}
        activeModal="none"
        curtainMode="black"
        onSaveNotesEditor={onSaveNotesEditor}
        onSetActiveModal={onSetActiveModal}
        onClearStageOverlay={onClearStageOverlay}
      />,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSaveNotesEditor).toHaveBeenCalledTimes(1);
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    rerender(
      <ShortcutHarness
        isEditingNotes={false}
        activeModal="none"
        curtainMode="black"
        pointerTool="laser"
        onSaveNotesEditor={onSaveNotesEditor}
        onSetActiveModal={onSetActiveModal}
        onClearStageOverlay={onClearStageOverlay}
      />,
    );

    const input = screen.getByTestId('editable-input');
    input.focus();
    fireEvent.keyDown(window, { key: '.' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    input.blur();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClearStageOverlay).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts and Escape during IME composition (isComposing / keyCode 229)', () => {
    const onNavigateToSlide = vi.fn();
    const onSaveNotesEditor = vi.fn();
    const onToggleCurtain = vi.fn();

    render(
      <ShortcutHarness
        isEditingNotes={true}
        onNavigateToSlide={onNavigateToSlide}
        onSaveNotesEditor={onSaveNotesEditor}
        onToggleCurtain={onToggleCurtain}
      />,
    );

    fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 229 });
    fireEvent.keyDown(window, { key: 'ArrowRight', isComposing: true });
    fireEvent.keyDown(window, { key: 'b', keyCode: 229 });

    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onNavigateToSlide).not.toHaveBeenCalled();
    expect(onToggleCurtain).not.toHaveBeenCalled();
  });

  it('blocks background navigation and stage shortcuts while a modal is open, while allowing own modal toggle', () => {
    const onNavigateToSlide = vi.fn();
    const onToggleCurtain = vi.fn();
    const onClearInk = vi.fn();
    const onSetActiveModal = vi.fn();

    render(
      <ShortcutHarness
        activeModal="qr"
        onNavigateToSlide={onNavigateToSlide}
        onToggleCurtain={onToggleCurtain}
        onClearInk={onClearInk}
        onSetActiveModal={onSetActiveModal}
      />,
    );

    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'b' });
    fireEvent.keyDown(window, { key: 'c' });

    expect(onNavigateToSlide).not.toHaveBeenCalled();
    expect(onToggleCurtain).not.toHaveBeenCalled();
    expect(onClearInk).not.toHaveBeenCalled();

    // Pressing modal toggle/switch keys ('q', 'o') still works
    fireEvent.keyDown(window, { key: 'q' });
    fireEvent.keyDown(window, { key: 'o' });
    expect(onSetActiveModal).toHaveBeenCalledTimes(2);
  });

  it('prioritizes closeGuardModalOpen on Escape and blocks all non-Escape shortcuts', () => {
    const onCloseCloseGuardModal = vi.fn();
    const onSaveNotesEditor = vi.fn();
    const onSetActiveModal = vi.fn();
    const onNavigateToSlide = vi.fn();

    render(
      <ShortcutHarness
        closeGuardModalOpen={true}
        isEditingNotes={true}
        activeModal="help"
        onCloseCloseGuardModal={onCloseCloseGuardModal}
        onSaveNotesEditor={onSaveNotesEditor}
        onSetActiveModal={onSetActiveModal}
        onNavigateToSlide={onNavigateToSlide}
      />,
    );

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: '?' });
    expect(onNavigateToSlide).not.toHaveBeenCalled();
    expect(onSetActiveModal).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseCloseGuardModal).toHaveBeenCalledTimes(1);
    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onSetActiveModal).not.toHaveBeenCalled();
  });
});

describe('Phase 1 UX — CurtainIcons', () => {
  it('renders crisp Blackout (B with center bar) and Whiteout (W) SVG icons', () => {
    const { container } = render(
      <div>
        <BlackoutScreenIcon />
        <WhiteoutScreenIcon />
      </div>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    expect(container.innerHTML).toContain('H5.8');
  });
});

describe('Phase 1 UX — UiGuideOverlay (Pattern C)', () => {
  const mockRect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;

  it('merges controls sharing data-coachmark-block into one pill and handles close interactions', () => {
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <div>
          <button
            type="button"
            data-coachmark-group="row2"
            data-coachmark-block="stage-curtain"
            aria-label="Blackout (B)"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => mockRect(200, 44, 28, 28);
            }}
          >
            B
          </button>
          <button
            type="button"
            data-coachmark-group="row2"
            data-coachmark-block="stage-curtain"
            aria-label="Whiteout (W)"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => mockRect(232, 44, 28, 28);
            }}
          >
            W
          </button>
          <button
            type="button"
            data-coachmark-group="row1"
            data-coachmark-block="deck-files"
            aria-label="Open PDF"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => mockRect(20, 6, 80, 28);
            }}
          >
            Open
          </button>
          <UiGuideOverlay onClose={onClose} />
        </div>
      </I18nProvider>,
    );

    const pills = screen.getAllByTestId('ui-guide-pill');
    expect(pills).toHaveLength(2);
    expect(pills.map((p) => p.dataset.block).sort()).toEqual(['deck-files', 'stage-curtain']);

    // Clicking inside bottom legend bar should NOT close
    fireEvent.click(screen.getByText(/UI Controls Guide|ボタン説明オーバーレイ/));
    expect(onClose).not.toHaveBeenCalled();

    // Pressing Escape closes
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking backdrop closes
    fireEvent.click(screen.getByTestId('ui-guide-overlay'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps top-right SYS callouts clear of the TIMER panel box', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const timerBox = { left: 967, top: 40, width: 313, height: 165 };
    render(
      <I18nProvider>
        <div>
          <div
            data-coachmark-group="sys"
            data-coachmark-block="sys-output"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => mockRect(940, 6, 170, 28);
            }}
          >
            Output
          </div>
          <div
            data-coachmark-group="sys"
            data-coachmark-block="sys-util"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => mockRect(1120, 6, 150, 28);
            }}
          >
            Util
          </div>
          <section
            data-coachmark-group="timer"
            data-coachmark-block="timer-instrument"
            ref={(el) => {
              if (el) {
                el.getBoundingClientRect = () =>
                  mockRect(timerBox.left, timerBox.top, timerBox.width, timerBox.height);
              }
            }}
          >
            Timer
          </section>
          <UiGuideOverlay onClose={() => {}} />
        </div>
      </I18nProvider>,
    );

    const pills = screen.getAllByTestId('ui-guide-pill');
    const sysPills = pills.filter((p) => p.dataset.group === 'sys');
    expect(sysPills).toHaveLength(2);
    for (const pill of sysPills) {
      const left = Number.parseFloat(pill.style.left);
      const top = Number.parseFloat(pill.style.top);
      const maxWidth = Number.parseFloat(pill.style.maxWidth);
      const right = left + maxWidth;
      const bottom = top + 24;
      const overlapsTimer =
        left < timerBox.left + timerBox.width &&
        right > timerBox.left &&
        top < timerBox.top + timerBox.height &&
        bottom > timerBox.top;
      expect(overlapsTimer).toBe(false);
    }
  });
});

describe('Phase 1 UX — AudienceView fullscreen, idle cursor, and key forwarding', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: null,
    });
  });

  it('hides fullscreen-prompt when fullscreen and auto-hides idle cursor after 2.5s', () => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: null,
    });

    render(
      <I18nProvider>
        <AudienceView />
      </I18nProvider>,
    );

    expect(screen.getByTestId('fullscreen-prompt')).toBeInTheDocument();
    const shell = screen.getByTestId('audience-shell');
    expect(shell).toHaveAttribute('data-cursor-hidden', 'false');

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: document.documentElement,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(screen.queryByTestId('fullscreen-prompt')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(shell).toHaveAttribute('data-cursor-hidden', 'true');
    expect(shell.className).toContain('cursor-none');

    act(() => {
      fireEvent.mouseMove(window);
    });
    expect(shell).toHaveAttribute('data-cursor-hidden', 'false');

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: null,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(screen.getByTestId('fullscreen-prompt')).toBeInTheDocument();
  });

  it('forwards presenter remote keys from AudienceView via SyncBridge', () => {
    const postSpy = vi.spyOn(SyncBridge.prototype, 'post').mockImplementation(() => {});

    render(
      <I18nProvider>
        <AudienceView />
      </I18nProvider>,
    );

    fireEvent.keyDown(window, { key: 'PageDown' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'PageUp' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'Home' });
    fireEvent.keyDown(window, { key: 'End' });
    fireEvent.keyDown(window, { key: '.' });
    fireEvent.keyDown(window, { key: 'w' });

    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_NAVIGATE', delta: 1 });
    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_NAVIGATE', delta: -1 });
    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_ACTION', action: 'first' });
    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_ACTION', action: 'last' });
    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_ACTION', action: 'toggle-blackout' });
    expect(postSpy).toHaveBeenCalledWith({ type: 'REQUEST_ACTION', action: 'toggle-whiteout' });
  });

  it('toggles Tauri native fullscreen via F and exits on Escape', async () => {
    const invokeMock = vi.fn().mockImplementation(async (cmd: string) => {
      if (cmd === 'is_audience_fullscreen') return false;
      return undefined;
    });
    (
      window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invokeMock } }
    ).__TAURI_INTERNALS__ = { invoke: invokeMock };

    try {
      render(
        <I18nProvider>
          <AudienceView />
        </I18nProvider>,
      );

      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        fireEvent.keyDown(window, { key: 'f' });
        await Promise.resolve();
      });
      expect(invokeMock).toHaveBeenCalledWith('set_audience_fullscreen', { fullscreen: true }, undefined);

      await act(async () => {
        fireEvent.keyDown(window, { key: 'Escape' });
        await Promise.resolve();
      });
      expect(invokeMock).toHaveBeenCalledWith('set_audience_fullscreen', { fullscreen: false }, undefined);
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });
});
