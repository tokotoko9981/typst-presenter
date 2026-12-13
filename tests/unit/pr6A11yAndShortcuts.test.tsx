import { useCallback, useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import type { CurtainMode, PointerTool } from '../../src/core/sync/types.ts';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';
import { NextSlidePreviewPanel } from '../../src/features/presenter/components/NextSlidePreviewPanel.tsx';
import { PresenterModals } from '../../src/features/presenter/components/PresenterModals.tsx';
import { TypstCompileDrawer } from '../../src/features/presenter/components/TypstCompileDrawer.tsx';
import { useDialogFocusTrap } from '../../src/features/presenter/hooks/useDialogFocusTrap.ts';
import type { PresenterCommand } from '../../src/features/presenter/hooks/usePresenterController.ts';
import {
  usePresenterShortcuts,
  type PresenterModalKind,
} from '../../src/features/presenter/hooks/usePresenterShortcuts.ts';
import type { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

function ShortcutTestHarness(props: {
  numPages?: number | null;
  currentPage?: number;
  isEditingNotes?: boolean;
  activeModal?: PresenterModalKind;
  typstDrawerOpen?: boolean;
  onCloseTypstDrawer?: () => void;
  closeGuardModalOpen?: boolean;
  onCloseCloseGuardModal?: () => void;
  curtainMode?: CurtainMode;
  pointerTool?: PointerTool;
  onNavigateToSlide?: (page: number) => void;
  onSaveNotesEditor?: () => void;
  onSetActiveModal?: React.Dispatch<React.SetStateAction<PresenterModalKind>>;
  onToggleCurtain?: (target: 'black' | 'white') => void;
  onToggleFreeze?: () => void;
  onClearStageOverlay?: () => void;
  onClearInk?: () => void;
  onOpenStatsModal?: () => void;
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
        case 'toggleFreeze':
          props.onToggleFreeze?.();
          break;
        case 'clearStageOverlay':
          props.onClearStageOverlay?.();
          break;
        case 'clearInk':
          props.onClearInk?.();
          break;
        case 'openStatsModal':
          props.onOpenStatsModal?.();
          break;
        default:
          break;
      }
    },
    [
      props.onNavigateToSlide,
      props.onToggleCurtain,
      props.onToggleFreeze,
      props.onClearStageOverlay,
      props.onClearInk,
      props.onOpenStatsModal,
    ],
  );

  usePresenterShortcuts({
    numPages: props.numPages ?? 6,
    currentPage: props.currentPage ?? 2,
    isEditingNotes: props.isEditingNotes ?? false,
    activeModal: props.activeModal ?? 'none',
    typstDrawerOpen: props.typstDrawerOpen ?? false,
    onCloseTypstDrawer: props.onCloseTypstDrawer,
    closeGuardModalOpen: props.closeGuardModalOpen ?? false,
    onCloseCloseGuardModal: props.onCloseCloseGuardModal,
    curtainMode: props.curtainMode ?? 'none',
    pointerTool: props.pointerTool ?? 'none',
    dispatchCommand,
    onSaveNotesEditor: props.onSaveNotesEditor ?? vi.fn(),
    onSetActiveModal: props.onSetActiveModal ?? vi.fn(),
    onSetHelpInitialTab: vi.fn(),
    onOpenNotesEditor: vi.fn(),
  });
  return null;
}

function StatefulGridHarness() {
  const [activeModal, setActiveModal] = useState<PresenterModalKind>('none');
  usePresenterShortcuts({
    numPages: 6,
    currentPage: 1,
    isEditingNotes: false,
    activeModal,
    curtainMode: 'none',
    pointerTool: 'none',
    dispatchCommand: vi.fn(),
    onSaveNotesEditor: vi.fn(),
    onSetActiveModal: setActiveModal,
    onSetHelpInitialTab: vi.fn(),
    onOpenNotesEditor: vi.fn(),
  });
  return <div data-testid="active-modal-state">{activeModal}</div>;
}

function FocusTrapTestDialog({
  open,
  empty = false,
  onClose,
}: {
  open: boolean;
  empty?: boolean;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(containerRef, open);
  if (!open) return null;
  return (
    <div ref={containerRef} role="dialog" aria-modal="true" data-testid="trap-dialog">
      {!empty && (
        <>
          <button type="button" data-testid="trap-first">
            First
          </button>
          <button type="button" disabled data-testid="trap-disabled">
            Disabled
          </button>
          <button type="button" hidden data-testid="trap-hidden">
            Hidden
          </button>
          <input type="text" data-testid="trap-middle" aria-label="Middle input" />
          <button type="button" data-testid="trap-last" onClick={onClose}>
            Last
          </button>
        </>
      )}
    </div>
  );
}

function FocusTrapHost({ empty = false }: { empty?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" data-testid="trigger-btn" onClick={() => setOpen(true)}>
        Open Dialog
      </button>
      <FocusTrapTestDialog open={open} empty={empty} onClose={() => setOpen(false)} />
    </div>
  );
}

function createStubTypstLive(): ReturnType<typeof useTypstLiveCompile> {
  return {
    drawerOpen: false,
    setDrawerOpen: vi.fn(),
    cliStatus: null,
    typstBinaryPath: '',
    hostOs: 'linux',
    watchedPath: null,
    buildStatus: 'idle',
    lastDurationMs: null,
    diagnostics: [],
    rootDir: '',
    inputsText: '',
    fontPathsText: '',
    fonts: [],
    loadingFonts: false,
    checkingCli: false,
    pickingBinary: false,
    pickingFile: false,
    setRootDir: vi.fn(),
    setInputsText: vi.fn(),
    setFontPathsText: vi.fn(),
    applyTypstBinaryPath: vi.fn(),
    pickTypstBinaryPath: vi.fn(),
    clearTypstBinaryPath: vi.fn(),
    refreshCliStatus: vi.fn(),
    pickAndStartWatch: vi.fn(),
    recompileNow: vi.fn(),
    stopWatch: vi.fn(),
    refreshFonts: vi.fn(),
  } as unknown as ReturnType<typeof useTypstLiveCompile>;
}

const SAMPLE_META: LoadedDeckMeta = {
  deckId: 'deck-pr6',
  fileName: 'sample.pdf',
  byteLength: 1024,
  numPages: 3,
  pageLabels: null,
  firstPageAspectRatio: 16 / 9,
  suggestedCropMode: 'full',
  outline: [],
  extractedNotes: {},
};

describe('PR-6 A11y & Shortcuts', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('does not open or toggle Slide Grid on Tab / Shift+Tab, and toggles Slide Grid on G', () => {
    render(<StatefulGridHarness />);

    expect(screen.getByTestId('active-modal-state').textContent).toBe('none');

    fireEvent.keyDown(window, { key: 'Tab' });
    expect(screen.getByTestId('active-modal-state').textContent).toBe('none');

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(screen.getByTestId('active-modal-state').textContent).toBe('none');

    fireEvent.keyDown(window, { key: 'g' });
    expect(screen.getByTestId('active-modal-state').textContent).toBe('grid');

    // Tab must not close or switch modals while Slide Grid is open
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(screen.getByTestId('active-modal-state').textContent).toBe('grid');

    fireEvent.keyDown(window, { key: 'G' });
    expect(screen.getByTestId('active-modal-state').textContent).toBe('none');
  });

  it('lists only G (not Tab) for Slide grid overview in HelpModal shortcuts tab', () => {
    render(
      <I18nProvider>
        <HelpModal initialTab="shortcuts" onClose={vi.fn()} />
      </I18nProvider>,
    );

    const dialog = screen.getByTestId('help-modal');
    const kbds = Array.from(dialog.querySelectorAll('kbd')).map((el) => el.textContent);
    expect(kbds).toContain('G');
    expect(kbds).not.toContain('Tab');
  });

  it('blocks global shortcuts while TypstCompileDrawer is open and closes drawer on Escape', () => {
    const onNavigateToSlide = vi.fn();
    const onToggleCurtain = vi.fn();
    const onToggleFreeze = vi.fn();
    const onSetActiveModal = vi.fn();
    const onOpenStatsModal = vi.fn();
    const onClearInk = vi.fn();
    const onCloseTypstDrawer = vi.fn();

    render(
      <ShortcutTestHarness
        typstDrawerOpen={true}
        onCloseTypstDrawer={onCloseTypstDrawer}
        onNavigateToSlide={onNavigateToSlide}
        onToggleCurtain={onToggleCurtain}
        onToggleFreeze={onToggleFreeze}
        onSetActiveModal={onSetActiveModal}
        onOpenStatsModal={onOpenStatsModal}
        onClearInk={onClearInk}
      />,
    );

    for (const key of ['ArrowRight', 'ArrowLeft', ' ', 'b', 'w', 'f', 'g', 'o', 'q', 'r', '?', 'i', 'c']) {
      fireEvent.keyDown(window, { key });
    }
    fireEvent.keyDown(window, { key: '3' });
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onNavigateToSlide).not.toHaveBeenCalled();
    expect(onToggleCurtain).not.toHaveBeenCalled();
    expect(onToggleFreeze).not.toHaveBeenCalled();
    expect(onSetActiveModal).not.toHaveBeenCalled();
    expect(onOpenStatsModal).not.toHaveBeenCalled();
    expect(onClearInk).not.toHaveBeenCalled();

    // IME composing Escape must still be ignored
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 229 });
    expect(onCloseTypstDrawer).not.toHaveBeenCalled();

    // Non-composing Escape closes the drawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseTypstDrawer).toHaveBeenCalledTimes(1);
  });

  it('enforces Escape priority: closeGuardModalOpen > typstDrawerOpen > activeModal > isEditingNotes > stage overlay', () => {
    const onCloseCloseGuardModal = vi.fn();
    const onCloseTypstDrawer = vi.fn();
    const onSetActiveModal = vi.fn();
    const onSaveNotesEditor = vi.fn();
    const onClearStageOverlay = vi.fn();

    const baseProps = {
      onCloseCloseGuardModal,
      onCloseTypstDrawer,
      onSetActiveModal,
      onSaveNotesEditor,
      onClearStageOverlay,
    };

    const { rerender } = render(
      <ShortcutTestHarness
        {...baseProps}
        closeGuardModalOpen={true}
        typstDrawerOpen={true}
        activeModal="help"
        isEditingNotes={true}
        curtainMode="black"
      />,
    );

    // 1. closeGuardModalOpen wins over everything
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseCloseGuardModal).toHaveBeenCalledTimes(1);
    expect(onCloseTypstDrawer).not.toHaveBeenCalled();
    expect(onSetActiveModal).not.toHaveBeenCalled();
    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    // 2. typstDrawerOpen wins over activeModal, isEditingNotes, overlay
    rerender(
      <ShortcutTestHarness
        {...baseProps}
        closeGuardModalOpen={false}
        typstDrawerOpen={true}
        activeModal="help"
        isEditingNotes={true}
        curtainMode="black"
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseTypstDrawer).toHaveBeenCalledTimes(1);
    expect(onSetActiveModal).not.toHaveBeenCalled();
    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    // 3. activeModal wins over isEditingNotes and overlay
    rerender(
      <ShortcutTestHarness
        {...baseProps}
        closeGuardModalOpen={false}
        typstDrawerOpen={false}
        activeModal="help"
        isEditingNotes={true}
        curtainMode="black"
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSetActiveModal).toHaveBeenCalledWith('none');
    expect(onSaveNotesEditor).not.toHaveBeenCalled();
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    // 4. isEditingNotes wins over overlay
    rerender(
      <ShortcutTestHarness
        {...baseProps}
        closeGuardModalOpen={false}
        typstDrawerOpen={false}
        activeModal="none"
        isEditingNotes={true}
        curtainMode="black"
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSaveNotesEditor).toHaveBeenCalledTimes(1);
    expect(onClearStageOverlay).not.toHaveBeenCalled();

    // 5. stage overlay clears last
    rerender(
      <ShortcutTestHarness
        {...baseProps}
        closeGuardModalOpen={false}
        typstDrawerOpen={false}
        activeModal="none"
        isEditingNotes={false}
        curtainMode="black"
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClearStageOverlay).toHaveBeenCalledTimes(1);
  });

  it('useDialogFocusTrap moves initial focus, wraps Tab / Shift+Tab, and restores focus on close', () => {
    render(<FocusTrapHost />);

    const trigger = screen.getByTestId('trigger-btn');
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    const first = screen.getByTestId('trap-first');
    const last = screen.getByTestId('trap-last');
    expect(document.activeElement).toBe(first);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab from last wraps to first
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    // Closing dialog restores focus to trigger
    fireEvent.click(last);
    expect(screen.queryByTestId('trap-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('useDialogFocusTrap focuses container when no focusable children exist and keeps focus trapped', () => {
    render(<FocusTrapHost empty={true} />);

    const trigger = screen.getByTestId('trigger-btn');
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByTestId('trap-dialog');
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(dialog);
  });

  it('renders Slide Grid tiles as keyboard-accessible <button type="button"> elements', () => {
    const onNavigateToSlide = vi.fn();
    const onCloseModal = vi.fn();

    render(
      <I18nProvider>
        <PresenterModals
          t={TRANSLATIONS.en}
          activeModal="grid"
          helpInitialTab="shortcuts"
          meta={SAMPLE_META}
          engine={null}
          currentPage={1}
          slideRegion="full"
          qrOverlay={{ url: '', label: '', visible: false }}
          rehearsalReport={null}
          typstLive={createStubTypstLive()}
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
        />
      </I18nProvider>,
    );

    const tile2 = screen.getByTestId('slide-grid-tile-2');
    expect(tile2.tagName).toBe('BUTTON');
    expect(tile2).toHaveAttribute('type', 'button');

    const tile1 = screen.getByTestId('slide-grid-tile-1');
    expect(tile1).toHaveAttribute('aria-current', 'page');

    tile2.focus();
    expect(document.activeElement).toBe(tile2);
    fireEvent.click(tile2);
    expect(onNavigateToSlide).toHaveBeenCalledTimes(1);
    expect(onNavigateToSlide).toHaveBeenCalledWith(2);
    expect(onCloseModal).toHaveBeenCalledTimes(1);
  });

  it('renders NextSlidePreviewPanel clickable area as <button type="button"> and navigates on activation', () => {
    const onNavigateToSlide = vi.fn();

    const { rerender } = render(
      <NextSlidePreviewPanel
        t={TRANSLATIONS.en}
        engine={null}
        deckId="deck-pr6"
        currentPage={1}
        numPages={3}
        slideRegion="full"
        onNavigateToSlide={onNavigateToSlide}
      />,
    );

    const nextBtn = screen.getByTestId('next-slide-preview-button');
    expect(nextBtn.tagName).toBe('BUTTON');
    expect(nextBtn).toHaveAttribute('type', 'button');
    expect(screen.getByTestId('next-slide-canvas')).toBeTruthy();

    nextBtn.focus();
    expect(document.activeElement).toBe(nextBtn);
    fireEvent.click(nextBtn);
    expect(onNavigateToSlide).toHaveBeenCalledTimes(1);
    expect(onNavigateToSlide).toHaveBeenCalledWith(2);

    // Final slide shows end-of-presentation instead of a button
    rerender(
      <NextSlidePreviewPanel
        t={TRANSLATIONS.en}
        engine={null}
        deckId="deck-pr6"
        currentPage={3}
        numPages={3}
        slideRegion="full"
        onNavigateToSlide={onNavigateToSlide}
      />,
    );

    expect(screen.queryByTestId('next-slide-preview-button')).toBeNull();
    expect(screen.getByTestId('end-of-presentation')).toBeTruthy();
  });

  it('closes only CloseGuard (not underlying TypstCompileDrawer) on Escape when both are mounted', () => {
    const onCancelCloseGuard = vi.fn();
    const onCloseTypstDrawer = vi.fn();

    render(
      <I18nProvider>
        <>
          <TypstCompileDrawer
            cliStatus={null}
            typstBinaryPath=""
            hostOs="linux"
            watchedPath={null}
            buildStatus="idle"
            lastDurationMs={null}
            diagnostics={[]}
            rootDir=""
            inputsText=""
            fontPathsText=""
            fonts={[]}
            loadingFonts={false}
            onChangeRootDir={vi.fn()}
            onChangeInputsText={vi.fn()}
            onChangeFontPathsText={vi.fn()}
            onApplyTypstBinaryPath={vi.fn()}
            onPickTypstBinary={vi.fn()}
            onClearTypstBinaryPath={vi.fn()}
            onRefreshCli={vi.fn()}
            onPickTypstFile={vi.fn()}
            onRecompile={vi.fn()}
            onStopWatch={vi.fn()}
            onRefreshFonts={vi.fn()}
            onClose={onCloseTypstDrawer}
          />
          <ShortcutTestHarness
            typstDrawerOpen={true}
            onCloseTypstDrawer={onCloseTypstDrawer}
            closeGuardModalOpen={true}
            onCloseCloseGuardModal={onCancelCloseGuard}
          />
        </>
      </I18nProvider>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancelCloseGuard).toHaveBeenCalledTimes(1);
    expect(onCloseTypstDrawer).not.toHaveBeenCalled();
  });

  it('keeps Tab/Shift+Tab isolated to the topmost stacked dialog and restores trapping to the underlying dialog on close', () => {
    function StackedDialogsHost() {
      const [topOpen, setTopOpen] = useState(false);
      const baseRef = useRef<HTMLDivElement>(null);
      const topRef = useRef<HTMLDivElement>(null);
      useDialogFocusTrap(baseRef, true);
      useDialogFocusTrap(topRef, topOpen);

      return (
        <div>
          <div ref={baseRef} role="dialog" aria-modal="true" data-testid="base-dialog">
            <button type="button" data-testid="base-first">
              Base First
            </button>
            <button type="button" data-testid="base-open-top" onClick={() => setTopOpen(true)}>
              Open Top
            </button>
          </div>
          {topOpen && (
            <div ref={topRef} role="dialog" aria-modal="true" data-testid="top-dialog">
              <button type="button" data-testid="top-first">
                Top First
              </button>
              <button type="button" data-testid="top-second" onClick={() => setTopOpen(false)}>
                Top Second
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<StackedDialogsHost />);

    const baseFirst = screen.getByTestId('base-first');
    const baseOpenTop = screen.getByTestId('base-open-top');
    expect(document.activeElement).toBe(baseFirst);

    baseOpenTop.focus();
    fireEvent.click(baseOpenTop);

    const topFirst = screen.getByTestId('top-first');
    const topSecond = screen.getByTestId('top-second');
    expect(document.activeElement).toBe(topFirst);

    // Tab from top-first to top-second must NOT be hijacked by the background dialog trap
    const nonWrapEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(nonWrapEvent);
    expect(nonWrapEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(topFirst);

    // Shift+Tab from top-first wraps to top-second
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(topSecond);

    // Tab from top-second wraps back to top-first
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(topFirst);

    // Close top dialog -> focus restores to baseOpenTop, and base dialog resumes Tab wrapping
    fireEvent.click(topSecond);
    expect(screen.queryByTestId('top-dialog')).toBeNull();
    expect(document.activeElement).toBe(baseOpenTop);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(baseFirst);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(baseOpenTop);
  });
});
