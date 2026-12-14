// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';
import { NotesImportModal } from '../../src/features/presenter/NotesImportModal.tsx';
import { RehearsalStatsModal } from '../../src/features/presenter/RehearsalStatsModal.tsx';
import { UiGuideOverlay } from '../../src/features/presenter/UiGuideOverlay.tsx';
import { PresenterModals } from '../../src/features/presenter/components/PresenterModals.tsx';
import { QrOverlayModal } from '../../src/features/presenter/components/QrOverlayModal.tsx';
import { ReadingTimePopover } from '../../src/features/presenter/components/ReadingTimePopover.tsx';
import { TypstCompileDrawer } from '../../src/features/presenter/components/TypstCompileDrawer.tsx';
import {
  ESCAPE_LAYER_PRIORITY,
  getActiveEscapeLayerCountForTest,
  resetEscapeLayersForTest,
  useEscapeLayer,
} from '../../src/features/presenter/hooks/useEscapeLayer.ts';
import {
  usePresenterShortcuts,
  type PresenterModalKind,
} from '../../src/features/presenter/hooks/usePresenterShortcuts.ts';
import { usePresenterUiShell } from '../../src/features/presenter/hooks/usePresenterUiShell.ts';
import type { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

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
  deckId: 'deck-escape-test',
  fileName: 'sample.pdf',
  byteLength: 1024,
  numPages: 3,
  pageLabels: null,
  firstPageAspectRatio: 16 / 9,
  suggestedCropMode: 'full',
  outline: [{ title: 'Intro', pageNumber: 1, items: [] }],
  extractedNotes: {},
};

afterEach(() => {
  cleanup();
  resetEscapeLayersForTest();
  vi.restoreAllMocks();
});

describe('useEscapeLayer stack', () => {
  it('unwinds all 6 priority levels strictly 1 layer per Escape in priority order', () => {
    const order: string[] = [];

    function SixLayerHost() {
      const [closeGuard, setCloseGuard] = useState(true);
      const [popover, setPopover] = useState(true);
      const [drawer, setDrawer] = useState(true);
      const [modal, setModal] = useState(true);
      const [inlineEditor, setInlineEditor] = useState(true);
      const [stageOverlay, setStageOverlay] = useState(true);

      useEscapeLayer(ESCAPE_LAYER_PRIORITY.STAGE_OVERLAY, stageOverlay, () => {
        order.push('STAGE_OVERLAY');
        setStageOverlay(false);
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.INLINE_EDITOR, inlineEditor, () => {
        order.push('INLINE_EDITOR');
        setInlineEditor(false);
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, modal, () => {
        order.push('MODAL');
        setModal(false);
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.DRAWER, drawer, () => {
        order.push('DRAWER');
        setDrawer(false);
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, popover, () => {
        order.push('POPOVER');
        setPopover(false);
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.CLOSE_GUARD, closeGuard, () => {
        order.push('CLOSE_GUARD');
        setCloseGuard(false);
      });

      return <div data-testid="layer-count">{getActiveEscapeLayerCountForTest()}</div>;
    }

    render(<SixLayerHost />);
    expect(getActiveEscapeLayerCountForTest()).toBe(6);

    for (let i = 0; i < 6; i += 1) {
      fireEvent.keyDown(window, { key: 'Escape' });
    }

    expect(order).toEqual([
      'CLOSE_GUARD',
      'POPOVER',
      'DRAWER',
      'MODAL',
      'INLINE_EDITOR',
      'STAGE_OVERLAY',
    ]);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
  });

  it('closes equal-priority layers in LIFO order even when older layer re-renders with a new handler', () => {
    const closed: string[] = [];

    function LifoHost() {
      const [firstOpen, setFirstOpen] = useState(true);
      const [secondOpen, setSecondOpen] = useState(true);
      const [tick, setTick] = useState(0);

      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, firstOpen, () => {
        closed.push(`first-tick-${tick}`);
        setFirstOpen(false);
      });

      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, secondOpen, () => {
        closed.push('second');
        setSecondOpen(false);
      });

      return (
        <button type="button" data-testid="rerender-first" onClick={() => setTick((t) => t + 1)}>
          Rerender
        </button>
      );
    }

    render(<LifoHost />);

    // Re-render the component so the older layer gets a new inline handler closure;
    // LIFO registration order must still keep the second layer on top.
    fireEvent.click(screen.getByTestId('rerender-first'));

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toEqual(['second']);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toEqual(['second', 'first-tick-1']);
  });

  it('ignores IME composing events (isComposing / keyCode 229) and non-Escape keys', () => {
    const handler = vi.fn();

    function ImeHost() {
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, true, handler);
      return null;
    }

    render(<ImeHost />);

    const composingEvt = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(composingEvt);

    const keyCode229Evt = new KeyboardEvent('keydown', {
      key: 'Escape',
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(keyCode229Evt);

    const enterEvt = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(enterEvt);

    expect(handler).not.toHaveBeenCalled();
    expect(composingEvt.defaultPrevented).toBe(false);
    expect(keyCode229Evt.defaultPrevented).toBe(false);
    expect(enterEvt.defaultPrevented).toBe(false);
  });

  it('passes Escape down to lower layer when a handler returns false, and leaves defaultPrevented false if unhandled', () => {
    const lowerHandler = vi.fn();
    let shouldPassThrough = true;

    function PassThroughHost({ includeLower }: { includeLower: boolean }) {
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, true, () => {
        if (shouldPassThrough) {
          return false;
        }
      });
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, includeLower, lowerHandler);
      return null;
    }

    const { rerender } = render(<PassThroughHost includeLower={true} />);

    const evt1 = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(evt1);
    expect(lowerHandler).toHaveBeenCalledTimes(1);
    expect(evt1.defaultPrevented).toBe(true);

    rerender(<PassThroughHost includeLower={false} />);
    shouldPassThrough = true;
    const evt2 = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(evt2);
    expect(evt2.defaultPrevented).toBe(false);
  });

  it('attaches only a single window capture listener across multiple active layers and detaches when empty', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    function MultiHost({ open }: { open: boolean }) {
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, open, vi.fn());
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.DRAWER, open, vi.fn());
      useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, open, vi.fn());
      return null;
    }

    const { rerender, unmount } = render(<MultiHost open={true} />);
    const keydownAdds = addSpy.mock.calls.filter(
      ([type, , capture]) => type === 'keydown' && capture === true,
    );
    expect(keydownAdds).toHaveLength(1);
    expect(getActiveEscapeLayerCountForTest()).toBe(3);

    rerender(<MultiHost open={false} />);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
    const keydownRemoves = removeSpy.mock.calls.filter(
      ([type, , capture]) => type === 'keydown' && capture === true,
    );
    expect(keydownRemoves).toHaveLength(1);

    unmount();
  });

  it('closes real UI overlays (CloseGuard > Popover > Drawer > Modal) one layer per Escape', async () => {
    const events: string[] = [];

    function RealUiStackHost() {
      const [closeGuard, setCloseGuard] = useState(true);
      const [popover, setPopover] = useState(true);
      const [drawer, setDrawer] = useState(true);
      const [modal, setModal] = useState<'help' | 'none'>('help');

      return (
        <I18nProvider>
          <PresenterModals
            t={TRANSLATIONS.en}
            activeModal={modal}
            helpInitialTab="shortcuts"
            meta={SAMPLE_META}
            engine={null}
            currentPage={1}
            slideRegion="full"
            qrOverlay={{ url: '', label: '', visible: false }}
            rehearsalReport={null}
            typstLive={createStubTypstLive()}
            closeGuardModalOpen={closeGuard}
            onCloseModal={() => {
              events.push('modal');
              setModal('none');
            }}
            onNavigateToSlide={vi.fn()}
            onChooseNotesFile={vi.fn()}
            onDropNotesFile={vi.fn()}
            onImportEmbeddedNotes={vi.fn()}
            onDownloadText={vi.fn()}
            onChangeQrUrl={vi.fn()}
            onChangeQrLabel={vi.fn()}
            onToggleQrOnAudience={vi.fn()}
            onApplyActualAsTargets={vi.fn()}
            onCloseGuardKeepPresenting={() => {
              events.push('closeGuard');
              setCloseGuard(false);
            }}
            onCloseGuardForceExit={vi.fn()}
          />
          {drawer && (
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
              onClose={() => {
                events.push('drawer');
                setDrawer(false);
              }}
            />
          )}
          {popover && (
            <ReadingTimePopover
              anchor={{ top: 100, left: 100 }}
              anchorRef={{ current: null }}
              preset="normal"
              currentEstimate={{ cjkChars: 50, latinWords: 10, estimatedSeconds: 20 }}
              inheritedFromPage={null}
              missingEstimate={{ targets: {}, updatedCount: 0, totalEstimatedSeconds: 20 }}
              overwriteEstimate={{ targets: { 1: 20 }, updatedCount: 1, totalEstimatedSeconds: 20 }}
              onChangePreset={vi.fn()}
              onApplyCurrent={vi.fn()}
              onApplyMissing={vi.fn()}
              onApplyAll={vi.fn()}
              onClose={() => {
                events.push('popover');
                setPopover(false);
              }}
            />
          )}
        </I18nProvider>
      );
    }

    render(<RealUiStackHost />);

    // Wait for lazy HelpModal inside PresenterModals to mount and register its MODAL layer
    await waitFor(() => {
      expect(getActiveEscapeLayerCountForTest()).toBe(4);
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(events).toEqual(['closeGuard']);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(events).toEqual(['closeGuard', 'popover']);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(events).toEqual(['closeGuard', 'popover', 'drawer']);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(events).toEqual(['closeGuard', 'popover', 'drawer', 'modal']);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
  });

  it('closes individual migrated modal components on Escape via useEscapeLayer', () => {
    const onCloseHelp = vi.fn();
    const onCloseNotes = vi.fn();
    const onCloseStats = vi.fn();
    const onCloseGuide = vi.fn();
    const onCloseQr = vi.fn();

    render(
      <I18nProvider>
        <HelpModal initialTab="shortcuts" onClose={onCloseHelp} />
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseHelp).toHaveBeenCalledTimes(1);
    cleanup();

    render(
      <I18nProvider>
        <NotesImportModal
          hasDeck={true}
          embeddedNotesCount={0}
          onClose={onCloseNotes}
          onChooseNotesFile={vi.fn()}
          onDropNotesFile={vi.fn()}
          onImportEmbeddedNotes={vi.fn()}
          onDownloadTemplate={vi.fn()}
        />
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseNotes).toHaveBeenCalledTimes(1);
    cleanup();

    render(
      <I18nProvider>
        <RehearsalStatsModal
          report={{
            totalActualSeconds: 10,
            totalTargetSeconds: 20,
            slidesVisited: 1,
            totalPages: 1,
            slides: [{ page: 1, visits: 1, actualSeconds: 10, targetSeconds: 20, deltaSeconds: -10, status: 'ahead' }],
          }}
          deckFileName="test.pdf"
          onClose={onCloseStats}
          onJumpToSlide={vi.fn()}
          onApplyActualAsTargets={vi.fn()}
          onExportMarkdown={vi.fn()}
          onExportCsv={vi.fn()}
        />
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseStats).toHaveBeenCalledTimes(1);
    cleanup();

    render(
      <I18nProvider>
        <UiGuideOverlay onClose={onCloseGuide} />
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseGuide).toHaveBeenCalledTimes(1);
    cleanup();

    render(
      <I18nProvider>
        <QrOverlayModal
          url="https://example.com"
          label=""
          visibleOnAudience={false}
          onChangeUrl={vi.fn()}
          onChangeLabel={vi.fn()}
          onToggleAudience={vi.fn()}
          onClose={onCloseQr}
        />
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseQr).toHaveBeenCalledTimes(1);
  });

  it('closes all 5 usePresenterUiShell popovers in LIFO order, one per Escape', () => {
    const { result } = renderHook(() => usePresenterUiShell());

    act(() => {
      result.current.setExportMenuOpen(true);
    });
    act(() => {
      result.current.setMasterMenuOpen(true);
    });
    act(() => {
      result.current.setOpenFileMenuOpen(true);
    });
    act(() => {
      result.current.setTimerSettingsOpen(true);
    });
    act(() => {
      result.current.setLaserMenuAnchor({ top: 24, left: 48 });
    });

    expect(getActiveEscapeLayerCountForTest()).toBe(5);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.laserMenuAnchor).toBeNull();
    expect(result.current.timerSettingsOpen).toBe(true);
    expect(result.current.openFileMenuOpen).toBe(true);
    expect(result.current.masterMenuOpen).toBe(true);
    expect(result.current.exportMenuOpen).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.timerSettingsOpen).toBe(false);
    expect(result.current.openFileMenuOpen).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.openFileMenuOpen).toBe(false);
    expect(result.current.masterMenuOpen).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.masterMenuOpen).toBe(false);
    expect(result.current.exportMenuOpen).toBe(true);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(result.current.exportMenuOpen).toBe(false);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
  });

  it('fires each close handler only once under dual registration (usePresenterShortcuts + UI overlays)', () => {
    const onCloseGuard = vi.fn();
    const onCloseDrawer = vi.fn();
    const onCloseModal = vi.fn();

    function DualRegisteredHost() {
      const [closeGuard, setCloseGuard] = useState(true);
      const [drawer, setDrawer] = useState(true);
      const [modal, setModal] = useState<PresenterModalKind>('outline');

      const closeGuardHandler = () => {
        onCloseGuard();
        setCloseGuard(false);
      };
      const closeDrawerHandler = () => {
        onCloseDrawer();
        setDrawer(false);
      };
      const closeModalHandler = () => {
        onCloseModal();
        setModal('none');
      };

      usePresenterShortcuts({
        numPages: 3,
        currentPage: 1,
        isEditingNotes: false,
        activeModal: modal,
        typstDrawerOpen: drawer,
        onCloseTypstDrawer: closeDrawerHandler,
        closeGuardModalOpen: closeGuard,
        onCloseCloseGuardModal: closeGuardHandler,
        curtainMode: 'none',
        pointerTool: 'none',
        dispatchCommand: vi.fn(),
        onSaveNotesEditor: vi.fn(),
        onSetActiveModal: (next) => {
          if (next === 'none') {
            closeModalHandler();
          } else if (typeof next === 'function') {
            setModal(next);
          } else {
            setModal(next);
          }
        },
        onSetHelpInitialTab: vi.fn(),
        onOpenNotesEditor: vi.fn(),
      });

      return (
        <I18nProvider>
          <PresenterModals
            t={TRANSLATIONS.en}
            activeModal={modal}
            helpInitialTab="shortcuts"
            meta={SAMPLE_META}
            engine={null}
            currentPage={1}
            slideRegion="full"
            qrOverlay={{ url: '', label: '', visible: false }}
            rehearsalReport={null}
            typstLive={createStubTypstLive()}
            closeGuardModalOpen={closeGuard}
            onCloseModal={closeModalHandler}
            onNavigateToSlide={vi.fn()}
            onChooseNotesFile={vi.fn()}
            onDropNotesFile={vi.fn()}
            onImportEmbeddedNotes={vi.fn()}
            onDownloadText={vi.fn()}
            onChangeQrUrl={vi.fn()}
            onChangeQrLabel={vi.fn()}
            onToggleQrOnAudience={vi.fn()}
            onApplyActualAsTargets={vi.fn()}
            onCloseGuardKeepPresenting={closeGuardHandler}
            onCloseGuardForceExit={vi.fn()}
          />
          {drawer && (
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
              onClose={closeDrawerHandler}
            />
          )}
        </I18nProvider>
      );
    }

    render(<DualRegisteredHost />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseGuard).toHaveBeenCalledTimes(1);
    expect(onCloseDrawer).toHaveBeenCalledTimes(0);
    expect(onCloseModal).toHaveBeenCalledTimes(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseGuard).toHaveBeenCalledTimes(1);
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
    expect(onCloseModal).toHaveBeenCalledTimes(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseGuard).toHaveBeenCalledTimes(1);
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
    expect(onCloseModal).toHaveBeenCalledTimes(1);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
  });

  it('does not swallow Escape when optional close callbacks are omitted in usePresenterShortcuts', () => {
    const childCloseGuard = vi.fn();
    const childCloseDrawer = vi.fn();

    function OmittedCallbacksHost() {
      const [closeGuard, setCloseGuard] = useState(true);
      const [drawer, setDrawer] = useState(true);

      usePresenterShortcuts({
        numPages: 3,
        currentPage: 1,
        isEditingNotes: false,
        activeModal: 'none',
        typstDrawerOpen: drawer,
        closeGuardModalOpen: closeGuard,
        curtainMode: 'none',
        pointerTool: 'none',
        dispatchCommand: vi.fn(),
        onSaveNotesEditor: vi.fn(),
        onSetActiveModal: vi.fn(),
        onSetHelpInitialTab: vi.fn(),
        onOpenNotesEditor: vi.fn(),
      });

      return (
        <I18nProvider>
          <PresenterModals
            t={TRANSLATIONS.en}
            activeModal="none"
            helpInitialTab="shortcuts"
            meta={SAMPLE_META}
            engine={null}
            currentPage={1}
            slideRegion="full"
            qrOverlay={{ url: '', label: '', visible: false }}
            rehearsalReport={null}
            typstLive={createStubTypstLive()}
            closeGuardModalOpen={closeGuard}
            onCloseModal={vi.fn()}
            onNavigateToSlide={vi.fn()}
            onChooseNotesFile={vi.fn()}
            onDropNotesFile={vi.fn()}
            onImportEmbeddedNotes={vi.fn()}
            onDownloadText={vi.fn()}
            onChangeQrUrl={vi.fn()}
            onChangeQrLabel={vi.fn()}
            onToggleQrOnAudience={vi.fn()}
            onApplyActualAsTargets={vi.fn()}
            onCloseGuardKeepPresenting={() => {
              childCloseGuard();
              setCloseGuard(false);
            }}
            onCloseGuardForceExit={vi.fn()}
          />
          {drawer && (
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
              onClose={() => {
                childCloseDrawer();
                setDrawer(false);
              }}
            />
          )}
        </I18nProvider>
      );
    }

    render(<OmittedCallbacksHost />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(childCloseGuard).toHaveBeenCalledTimes(1);
    expect(childCloseDrawer).toHaveBeenCalledTimes(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(childCloseDrawer).toHaveBeenCalledTimes(1);
    expect(getActiveEscapeLayerCountForTest()).toBe(0);
  });
});
