// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import type { RehearsalReport } from '../../src/core/timer/RehearsalTracker.ts';
import type { TimerSnapshot } from '../../src/core/timer/types.ts';
import { DEFAULT_ZOOM_STATE } from '../../src/core/zoom/zoomMath.ts';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';
import { RehearsalStatsModal } from '../../src/features/presenter/RehearsalStatsModal.tsx';
import { LaserColorPopover } from '../../src/features/presenter/components/LaserColorPopover.tsx';
import { MasterBar, type MasterBarProps } from '../../src/features/presenter/components/MasterBar.tsx';
import { PresenterModals } from '../../src/features/presenter/components/PresenterModals.tsx';
import { QrOverlayModal } from '../../src/features/presenter/components/QrOverlayModal.tsx';
import { ReadingTimePopover } from '../../src/features/presenter/components/ReadingTimePopover.tsx';
import {
  SpeakerNotesPanel,
  type SpeakerNotesPanelProps,
} from '../../src/features/presenter/components/SpeakerNotesPanel.tsx';
import { StagePane, type StagePaneProps } from '../../src/features/presenter/components/StagePane.tsx';
import {
  TimerPacingPanel,
  type TimerPacingPanelProps,
} from '../../src/features/presenter/components/TimerPacingPanel.tsx';
import { useDialogFocusTrap } from '../../src/features/presenter/hooks/useDialogFocusTrap.ts';
import { usePresenterUiShell } from '../../src/features/presenter/hooks/usePresenterUiShell.ts';
import type { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

const ROOT = resolve(process.cwd());

function readSource(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

function createFakeEngine(): PdfEngine {
  return {
    isLoaded: () => false,
    renderPageToCanvas: vi.fn(async () => null),
    prefetchAdjacentPages: vi.fn(),
    extractPageLinks: vi.fn(async () => []),
    releaseCanvas: vi.fn(),
  } as unknown as PdfEngine;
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
  deckId: 'deck-pr75',
  fileName: 'sample.pdf',
  byteLength: 1024,
  numPages: 3,
  pageLabels: null,
  firstPageAspectRatio: 16 / 9,
  suggestedCropMode: 'full',
  outline: [{ title: 'Introduction', pageNumber: 1, items: [] }],
  extractedNotes: {},
};

function createTimerSnapshot(overrides: Partial<TimerSnapshot> = {}): TimerSnapshot {
  return {
    running: false,
    totalElapsedMs: 60_000,
    slideElapsedMs: 10_000,
    slideTargetMs: 60_000,
    countdownTargetMs: 600_000,
    remainingMs: 540_000,
    pacingStatus: 'on-track',
    lastMinutesWarning: false,
    ...overrides,
  };
}

function renderTimerPanel(overrides: Partial<TimerPacingPanelProps> = {}) {
  const props: TimerPacingPanelProps = {
    t: TRANSLATIONS.en,
    timerSettingsRef: createRef<HTMLDivElement>(),
    primaryTimerView: 'remaining',
    timerSnapshot: createTimerSnapshot(),
    nowTick: Date.now(),
    timerRunning: false,
    countdownMinutes: 10,
    countdownInputText: '10',
    lastMinutesWarning: 2,
    lastMinutesInputText: '2',
    autoStartTimerOnFirstNav: false,
    chimeEnabled: false,
    chimeVolume: 0.5,
    lastBellCount: null,
    timerSettingsOpen: false,
    currentSlideTargetSeconds: undefined,
    onTogglePrimaryTimerView: vi.fn(),
    onToggleTimerSettings: vi.fn(),
    onChangeCountdownInput: vi.fn(),
    onCommitDurationInput: vi.fn(),
    onChangeLastMinutesInput: vi.fn(),
    onCommitWarningInput: vi.fn(),
    onChangeAutoStart: vi.fn(),
    onToggleChime: vi.fn(),
    onRingManual: vi.fn(),
    onChangeChimeVolume: vi.fn(),
    onToggleTimerRunning: vi.fn(),
    onResetTimer: vi.fn(),
    ...overrides,
  };
  return render(<TimerPacingPanel {...props} />);
}

function renderMasterBar(overrides: Partial<MasterBarProps> = {}) {
  const props: MasterBarProps = {
    t: TRANSLATIONS.en,
    locale: 'en',
    theme: 'dark',
    meta: SAMPLE_META,
    currentPage: 1,
    jumpInputText: '1',
    cropMode: 'full',
    audienceProgressBar: true,
    tauriMode: true,
    fsAccessSupported: false,
    webScreenDetailsSupported: false,
    pdfWatchStatus: {
      active: false,
      fileName: null,
      lastUpdatedAt: null,
      reloadCount: 0,
      error: null,
    },
    typstWatchedPath: null,
    typstBuildStatus: 'idle',
    typstCliUnavailable: false,
    monitors: [{ index: 0, name: 'Main', width: 1920, height: 1080, x: 0, y: 0, scaleFactor: 1, isPrimary: true, source: 'tauri' }],
    selectedMonitorIndex: 0,
    audienceConnected: false,
    guardEnabled: false,
    activeModal: 'none',
    masterMenuOpen: false,
    openFileMenuOpen: false,
    masterMenuRef: createRef<HTMLDivElement>(),
    openFileMenuRef: createRef<HTMLDivElement>(),
    onToggleMasterMenu: vi.fn(),
    onCloseMasterMenu: vi.fn(),
    onToggleOpenFileMenu: vi.fn(),
    onCloseOpenFileMenu: vi.fn(),
    onCloseDeck: vi.fn(),
    onLoadSampleDeck: vi.fn(),
    onToggleWatchPdf: vi.fn(),
    onSelectCropMode: vi.fn(),
    onToggleSwapSplit: vi.fn(),
    onToggleAudienceProgressBar: vi.fn(),
    onOpenTypstDrawer: vi.fn(),
    onTriggerPdfPicker: vi.fn(),
    onPickTypstFile: vi.fn(),
    onNavigateToSlide: vi.fn(),
    onChangeJumpInput: vi.fn(),
    onCommitSlideJump: vi.fn(),
    onSelectMonitorIndex: vi.fn(),
    onRefreshMonitors: vi.fn(),
    onLaunchAudienceWindow: vi.fn(),
    onToggleGuard: vi.fn(),
    onToggleUiGuide: vi.fn(),
    onToggleHelp: vi.fn(),
    onToggleTheme: vi.fn(),
    onToggleLocale: vi.fn(),
    ...overrides,
  };
  return render(<MasterBar {...props} />);
}

function renderSpeakerNotes(overrides: Partial<SpeakerNotesPanelProps> = {}) {
  const props: SpeakerNotesPanelProps = {
    locale: 'en',
    t: TRANSLATIONS.en,
    exportMenuRef: createRef<HTMLDivElement>(),
    readingTimeBtnRef: createRef<HTMLButtonElement>(),
    slideTargetInputText: '',
    isEditingNotes: false,
    draftNoteText: '',
    currentSlideMarkdown: '# Heading\n\n- bullet item\n\n`code` [link](https://example.com)',
    noteFontSizePx: 14,
    exportMenuOpen: false,
    hasLinkedNotesSource: false,
    hasRepeatedLabels: false,
    shareNotesByPageLabel: false,
    resolvedNoteGroupLabel: '1',
    resolvedNoteSubIndex: 1,
    resolvedNoteSubCount: 1,
    resolvedNoteInheritedFromPage: null,
    currentReadingCjkChars: 0,
    currentReadingLatinWords: 5,
    currentReadingEstimatedSeconds: 3,
    readingTimePopoverOpen: false,
    onAdjustFontSize: vi.fn(),
    onChangeSlideTargetInput: vi.fn(),
    onCommitSlideTargetInput: vi.fn(),
    onOpenNotesEditor: vi.fn(),
    onSaveNotesEditor: vi.fn(),
    onChangeDraftNoteText: vi.fn(),
    onOpenNotesImport: vi.fn(),
    onImportEmbeddedNotes: vi.fn(),
    onToggleExportMenu: vi.fn(),
    onCloseExportMenu: vi.fn(),
    onOverwriteLinkedMarkdown: vi.fn(),
    onExportNotes: vi.fn(),
    onChangeShareNotesByPageLabel: vi.fn(),
    onToggleReadingTimePopover: vi.fn(),
    ...overrides,
  };
  return render(<SpeakerNotesPanel {...props} />);
}

function renderStagePane(overrides: Partial<StagePaneProps> = {}) {
  const props: StagePaneProps = {
    t: TRANSLATIONS.en,
    locale: 'en',
    engine: createFakeEngine(),
    meta: SAMPLE_META,
    currentPage: 1,
    slideRegion: 'full',
    audienceConnected: false,
    curtainMode: 'none',
    frozen: false,
    qrOverlay: { visible: false, url: '' },
    zoomState: DEFAULT_ZOOM_STATE,
    zoomMode: false,
    pointerTool: 'pen',
    penColor: '#ef4444',
    penWidth: 0.008,
    laserColor: '#ef4444',
    laserPoint: null,
    spotlightPoint: null,
    spotlightRadius: 0.16,
    strokes: [],
    inkVisible: true,
    laserMenuOpen: false,
    laserMenuBtnRef: createRef<HTMLButtonElement>(),
    onToggleQrOnAudience: vi.fn(),
    onZoomChange: vi.fn(),
    onResetZoom: vi.fn(),
    onNavigatePage: vi.fn(),
    onLaserMove: vi.fn(),
    onSpotlightMove: vi.fn(),
    onSpotlightRadiusDelta: vi.fn(),
    onHoverPointChange: vi.fn(),
    onStrokeLiveUpdate: vi.fn(),
    onStrokeCommit: vi.fn(),
    onSelectPenColor: vi.fn(),
    onAdjustPenSize: vi.fn(),
    onUndoStroke: vi.fn(),
    onClearInk: vi.fn(),
    onToggleInkVisibility: vi.fn(),
    onToggleCurtain: vi.fn(),
    onToggleFreeze: vi.fn(),
    onToggleTool: vi.fn(),
    onToggleLaserColorMenu: vi.fn(),
    onToggleZoomMode: vi.fn(),
    onToggleQrModal: vi.fn(),
    onToggleGridModal: vi.fn(),
    onToggleOutlineModal: vi.fn(),
    onToggleStatsModal: vi.fn(),
    ...overrides,
  };
  return render(
    <I18nProvider>
      <StagePane {...props} />
    </I18nProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PR-7.5 P0-1: Global :focus-visible & HelpModal transition-colors', () => {
  it('defines light/dark --tp-accent tokens and explicit solid :focus-visible outline in src/index.css', () => {
    const css = readSource('src/index.css');
    expect(css).toMatch(/:root[\s\S]*--tp-accent:/);
    expect(css).toMatch(/html\.dark[\s\S]*--tp-accent:/);
    expect(css).toMatch(/:focus-visible\s*\{[\s\S]*outline:\s*2px solid var\(--tp-accent\)/);
    expect(css).toMatch(/:focus-visible\s*\{[\s\S]*outline-style:\s*solid/);
  });

  it('uses transition-colors instead of bare transition on HelpModal tab buttons', () => {
    render(
      <I18nProvider>
        <HelpModal initialTab="shortcuts" onClose={vi.fn()} />
      </I18nProvider>,
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBe(3);
    for (const tab of tabs) {
      expect(tab).toHaveClass('transition-colors');
      expect(tab.className.split(/\s+/)).not.toContain('transition');
    }
  });
});

describe('PR-7.5 P0-1 / P1-4: Visible focus indicators & overflow-clipped ring-inset', () => {
  it('restores visible focus styling on TimerPacingPanel primary readout, MasterBar monitor-select, and SpeakerNotesPanel textarea', () => {
    renderTimerPanel();
    const timerBtn = screen.getByTestId('countdown-timer').closest('button');
    expect(timerBtn).toBeTruthy();
    expect(timerBtn).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-[var(--tp-accent)]');

    cleanup();
    renderMasterBar();
    const monitorSelect = screen.getByTestId('monitor-select');
    expect(monitorSelect).toHaveClass(
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
    expect(screen.getByTestId('refresh-monitors-button')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
    const audienceBtn = screen.getByTestId('audience-status').closest('button');
    expect(audienceBtn).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );

    cleanup();
    renderSpeakerNotes({ isEditingNotes: true, draftNoteText: 'Draft' });
    const textarea = screen.getByLabelText('Speaker notes editor');
    expect(textarea).toHaveClass(
      'focus:border-[var(--tp-accent)]',
      'focus:ring-2',
      'focus:ring-inset',
    );
  });

  it('applies high-contrast accent focus styles to dark-theme inputs in QrOverlayModal and MasterBar', () => {
    render(
      <I18nProvider>
        <QrOverlayModal
          url="https://example.com"
          label="Slides"
          visibleOnAudience={false}
          onChangeUrl={vi.fn()}
          onChangeLabel={vi.fn()}
          onToggleAudience={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('qr-url-input')).toHaveClass(
      'focus:border-[var(--tp-accent)]',
      'focus:ring-2',
    );
    expect(screen.getByTestId('qr-label-input')).toHaveClass(
      'focus:border-[var(--tp-accent)]',
      'focus:ring-2',
    );

    cleanup();
    renderMasterBar();
    const jumpInput = screen.getByLabelText('Jump to slide');
    expect(jumpInput).toHaveClass('focus:border-[var(--tp-accent)]', 'focus:ring-2');
  });

  it('applies focus-visible:ring-inset inside overflow containers (StagePane, RehearsalStatsModal, OutlineDrawer)', () => {
    renderStagePane({ pointerTool: 'pen' });
    expect(screen.getByTestId('pen-color-red')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
    expect(screen.getByLabelText('Pen size -')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
    expect(screen.getByTestId('laser-color-menu-button')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
    expect(screen.getByTestId('zoom-toggle-button')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );

    cleanup();
    const report: RehearsalReport = {
      totalPages: 2,
      slidesVisited: 1,
      totalActualSeconds: 30,
      totalTargetSeconds: 60,
      slides: [
        {
          page: 1,
          visits: 1,
          actualSeconds: 30,
          targetSeconds: 60,
          deltaSeconds: -30,
          status: 'ahead',
        },
      ],
    };
    render(
      <I18nProvider>
        <RehearsalStatsModal
          report={report}
          deckFileName="sample.pdf"
          onClose={vi.fn()}
          onJumpToSlide={vi.fn()}
          onApplyActualAsTargets={vi.fn()}
          onExportMarkdown={vi.fn()}
          onExportCsv={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('rehearsal-slide-row-1')).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );

    cleanup();
    render(
      <I18nProvider>
        <PresenterModals
          t={TRANSLATIONS.en}
          activeModal="outline"
          helpInitialTab="shortcuts"
          meta={SAMPLE_META}
          engine={null}
          currentPage={1}
          slideRegion="full"
          qrOverlay={{ url: '', label: '', visible: false }}
          rehearsalReport={null}
          typstLive={createStubTypstLive()}
          closeGuardModalOpen={false}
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
          onCloseGuardKeepPresenting={vi.fn()}
          onCloseGuardForceExit={vi.fn()}
        />
      </I18nProvider>,
    );
    const outlineBtn = screen.getByRole('button', { name: /Introduction/ });
    expect(outlineBtn).toHaveClass(
      'focus-visible:outline-none',
      'focus-visible:ring-2',
      'focus-visible:ring-inset',
      'focus-visible:ring-[var(--tp-accent)]',
    );
  });
});

describe('PR-7.5 P1-1 / P1-2: Layering (z-30) & auto-closing popovers on modal open', () => {
  it('elevates MasterBar header to z-30 and unifies popovers at z-30 (below z-40 modals)', () => {
    renderMasterBar();
    const header = screen.getByTestId('master-bar');
    expect(header).toHaveClass('z-30');
    expect(header).not.toHaveClass('z-20');

    cleanup();
    render(
      <LaserColorPopover
        t={TRANSLATIONS.en}
        anchor={{ top: 100, left: 100 }}
        laserColor="#ef4444"
        popoverRef={createRef<HTMLDivElement>()}
        onSelectColor={vi.fn()}
      />,
    );
    const laserPopover = screen.getByTestId('laser-color-popover');
    expect(laserPopover).toHaveClass('z-30');
    expect(laserPopover).not.toHaveClass('z-50');

    cleanup();
    render(
      <I18nProvider>
        <ReadingTimePopover
          anchor={{ top: 100, left: 100 }}
          anchorRef={createRef<HTMLButtonElement>()}
          preset="normal"
          currentEstimate={{ cjkChars: 100, latinWords: 10, estimatedSeconds: 30 }}
          inheritedFromPage={null}
          missingEstimate={{ targets: {}, updatedCount: 0, totalEstimatedSeconds: 30 }}
          overwriteEstimate={{ targets: { 1: 30 }, updatedCount: 1, totalEstimatedSeconds: 30 }}
          onChangePreset={vi.fn()}
          onApplyCurrent={vi.fn()}
          onApplyMissing={vi.fn()}
          onApplyAll={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );
    const rtPopover = screen.getByTestId('reading-time-popover');
    expect(rtPopover).toHaveClass('z-30');
    expect(rtPopover).not.toHaveClass('z-50');

    cleanup();
    renderTimerPanel({ timerSettingsOpen: true });
    const timerPopover = screen.getByTestId('timer-settings-popover');
    expect(timerPopover).toHaveClass('z-30');
    expect(timerPopover).not.toHaveClass('z-40');
  });

  it('closes all popovers when a modal opens so the first Escape closes the foreground modal', () => {
    const onModalClosedByEsc = vi.fn();

    function PopoverModalHarness() {
      const ui = usePresenterUiShell();
      return (
        <div>
          <button
            type="button"
            data-testid="open-all-popovers"
            onClick={() => {
              ui.setExportMenuOpen(true);
              ui.setMasterMenuOpen(true);
              ui.setOpenFileMenuOpen(true);
              ui.setTimerSettingsOpen(true);
              ui.setLaserMenuAnchor({ top: 10, left: 10 });
              ui.setReadingTimeAnchor({ top: 20, left: 20 });
            }}
          >
            Open Popovers
          </button>
          <button
            type="button"
            data-testid="open-help-modal"
            onClick={() => ui.setActiveModal('help')}
          >
            Open Help
          </button>
          <div data-testid="popover-states">
            {JSON.stringify({
              exportMenuOpen: ui.exportMenuOpen,
              masterMenuOpen: ui.masterMenuOpen,
              openFileMenuOpen: ui.openFileMenuOpen,
              timerSettingsOpen: ui.timerSettingsOpen,
              laserOpen: ui.laserMenuAnchor !== null,
              readingTimeOpen: ui.readingTimeAnchor !== null,
              activeModal: ui.activeModal,
            })}
          </div>
          {ui.activeModal === 'help' && (
            <HelpModal
              initialTab="shortcuts"
              onClose={() => {
                onModalClosedByEsc();
                ui.setActiveModal('none');
              }}
            />
          )}
        </div>
      );
    }

    render(
      <I18nProvider>
        <PopoverModalHarness />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId('open-all-popovers'));
    expect(JSON.parse(screen.getByTestId('popover-states').textContent ?? '{}')).toEqual({
      exportMenuOpen: true,
      masterMenuOpen: true,
      openFileMenuOpen: true,
      timerSettingsOpen: true,
      laserOpen: true,
      readingTimeOpen: true,
      activeModal: 'none',
    });

    fireEvent.click(screen.getByTestId('open-help-modal'));
    expect(JSON.parse(screen.getByTestId('popover-states').textContent ?? '{}')).toEqual({
      exportMenuOpen: false,
      masterMenuOpen: false,
      openFileMenuOpen: false,
      timerSettingsOpen: false,
      laserOpen: false,
      readingTimeOpen: false,
      activeModal: 'help',
    });

    // First Escape closes HelpModal directly (not stolen by any background popover)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onModalClosedByEsc).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('help-modal')).toBeNull();
  });
});

describe('PR-7.5 P1-3: SpeakerNotesPanel Markdown typography', () => {
  it('removes dead prose classes from notes-content and defines lightweight Markdown CSS rules in src/index.css', () => {
    renderSpeakerNotes();
    const notesContent = screen.getByTestId('notes-content');
    expect(notesContent).not.toHaveClass('prose', 'prose-sm', 'dark:prose-invert');

    const css = readSource('src/index.css');
    expect(css).toContain('[data-testid="notes-content"] h1');
    expect(css).toContain('[data-testid="notes-content"] ul');
    expect(css).toContain('[data-testid="notes-content"] ol');
    expect(css).toContain('[data-testid="notes-content"] code');
    expect(css).toContain('[data-testid="notes-content"] pre');
    expect(css).toContain('[data-testid="notes-content"] blockquote');
    expect(css).toContain('[data-testid="notes-content"] a');
    expect(css).toContain('[data-testid="notes-content"] p');
  });
});

describe('PR-7.5 P1-4: OutlineDrawer backdrop & useDialogFocusTrap IME / fallback restore', () => {
  it('renders OutlineDrawer with backdrop and closes on outside click (not inside click)', () => {
    const onCloseModal = vi.fn();
    render(
      <I18nProvider>
        <PresenterModals
          t={TRANSLATIONS.en}
          activeModal="outline"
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
          onNavigateToSlide={vi.fn()}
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

    const drawer = screen.getByTestId('outline-drawer');
    const backdrop = screen.getByTestId('outline-drawer-backdrop');

    fireEvent.click(drawer);
    expect(onCloseModal).not.toHaveBeenCalled();

    fireEvent.click(backdrop);
    expect(onCloseModal).toHaveBeenCalledTimes(1);
  });

  it('ignores Tab / Shift+Tab during IME composition in useDialogFocusTrap', () => {
    function ImeDialogHost() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogFocusTrap(ref, true);
      return (
        <div ref={ref} role="dialog" aria-modal="true" data-testid="ime-dialog">
          <button type="button" data-testid="ime-first">
            First
          </button>
          <button type="button" data-testid="ime-last">
            Last
          </button>
        </div>
      );
    }

    render(<ImeDialogHost />);
    const first = screen.getByTestId('ime-first');
    expect(document.activeElement).toBe(first);

    const composingEvt = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    document.dispatchEvent(composingEvt);
    expect(composingEvt.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);

    const keyCode229Evt = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
      keyCode: 229,
    });
    document.dispatchEvent(keyCode229Evt);
    expect(keyCode229Evt.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it('falls back to fallbackFocusRef or master-bar button when trigger element is unmounted before dialog closes', () => {
    function UnmountedTriggerHost({ useExplicitFallback }: { useExplicitFallback: boolean }) {
      const [menuOpen, setMenuOpen] = useState(true);
      const [dialogOpen, setDialogOpen] = useState(false);
      const dialogRef = useRef<HTMLDivElement>(null);
      const explicitFallbackRef = useRef<HTMLButtonElement>(null);

      useDialogFocusTrap(
        dialogRef,
        dialogOpen,
        useExplicitFallback ? { fallbackFocusRef: explicitFallbackRef } : undefined,
      );

      return (
        <div>
          <header data-testid="master-bar" role="toolbar">
            <button type="button" data-testid="master-bar-first-btn">
              Menu
            </button>
          </header>
          <button ref={explicitFallbackRef} type="button" data-testid="explicit-fallback-btn">
            Fallback
          </button>
          {menuOpen && (
            <button
              type="button"
              data-testid="ephemeral-menuitem"
              onClick={() => {
                setMenuOpen(false);
                setDialogOpen(true);
              }}
            >
              Open Drawer
            </button>
          )}
          {dialogOpen && (
            <div ref={dialogRef} role="dialog" aria-modal="true" data-testid="ephemeral-dialog">
              <button type="button" data-testid="close-ephemeral" onClick={() => setDialogOpen(false)}>
                Close
              </button>
            </div>
          )}
        </div>
      );
    }

    // Case 1: default fallback -> [data-testid="master-bar"] button
    render(<UnmountedTriggerHost useExplicitFallback={false} />);
    const trigger1 = screen.getByTestId('ephemeral-menuitem');
    trigger1.focus();
    act(() => {
      fireEvent.click(trigger1);
    });
    expect(screen.queryByTestId('ephemeral-menuitem')).toBeNull();
    act(() => {
      fireEvent.click(screen.getByTestId('close-ephemeral'));
    });
    expect(document.activeElement).toBe(screen.getByTestId('master-bar-first-btn'));

    // Case 2: explicit fallbackFocusRef
    cleanup();
    render(<UnmountedTriggerHost useExplicitFallback={true} />);
    const trigger2 = screen.getByTestId('ephemeral-menuitem');
    trigger2.focus();
    act(() => {
      fireEvent.click(trigger2);
    });
    act(() => {
      fireEvent.click(screen.getByTestId('close-ephemeral'));
    });
    expect(document.activeElement).toBe(screen.getByTestId('explicit-fallback-btn'));
  });
});
