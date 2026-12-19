// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { PdfEngine } from '../../src/core/pdf/PdfEngine.ts';
import type { AppUpdateHandle } from '../../src/core/platform/DesktopBridge.ts';
import { applyColorblindToDocument } from '../../src/core/theme/ThemeContext.tsx';
import type { TimerSnapshot } from '../../src/core/timer/types.ts';
import { DEFAULT_ZOOM_STATE } from '../../src/core/zoom/zoomMath.ts';
import { MasterBar, type MasterBarProps } from '../../src/features/presenter/components/MasterBar.tsx';
import {
  PresenterNotifications,
  type PresenterNotificationsProps,
} from '../../src/features/presenter/components/PresenterNotifications.tsx';
import {
  SpeakerNotesPanel,
  type SpeakerNotesPanelProps,
} from '../../src/features/presenter/components/SpeakerNotesPanel.tsx';
import { StagePane, type StagePaneProps } from '../../src/features/presenter/components/StagePane.tsx';
import {
  TimerPacingPanel,
  type TimerPacingPanelProps,
} from '../../src/features/presenter/components/TimerPacingPanel.tsx';
import type { AppUpdaterController } from '../../src/features/presenter/hooks/useAppUpdater.ts';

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

function renderStagePane(overrides: Partial<StagePaneProps> = {}) {
  const props: StagePaneProps = {
    t: TRANSLATIONS.en,
    locale: 'en',
    engine: createFakeEngine(),
    meta: {
      deckId: 'deck-1',
      fileName: 'sample.pdf',
      byteLength: 1024,
      numPages: 10,
      pageLabels: null,
      firstPageAspectRatio: 16 / 9,
      suggestedCropMode: 'full',
      outline: [],
      extractedNotes: {},
    },
    currentPage: 1,
    slideRegion: 'full',
    audienceConnected: false,
    curtainMode: 'none',
    frozen: false,
    qrOverlay: { visible: false, url: '' },
    zoomState: DEFAULT_ZOOM_STATE,
    zoomMode: false,
    pointerTool: 'none',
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

function renderMasterBar(overrides: Partial<MasterBarProps> = {}) {
  const props: MasterBarProps = {
    t: TRANSLATIONS.en,
    locale: 'en',
    theme: 'light',
    meta: {
      deckId: 'deck-1',
      fileName: 'sample.pdf',
      byteLength: 1024,
      numPages: 10,
      pageLabels: null,
      firstPageAspectRatio: 16 / 9,
      suggestedCropMode: 'full',
      outline: [],
      extractedNotes: {},
    },
    currentPage: 1,
    jumpInputText: '1',
    cropMode: 'full',
    audienceProgressBar: true,
    tauriMode: false,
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
    monitors: [],
    selectedMonitorIndex: undefined,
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
    currentSlideMarkdown: 'Sample speaker notes',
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
    currentReadingLatinWords: 3,
    currentReadingEstimatedSeconds: 2,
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

function renderNotifications(overrides: Partial<PresenterNotificationsProps> = {}) {
  const props: PresenterNotificationsProps = {
    t: TRANSLATIONS.en,
    errorMessage: null,
    infoMessage: null,
    popupBlockedUrl: null,
    showSplitSuggestionBanner: false,
    onDismissError: vi.fn(),
    onDismissInfo: vi.fn(),
    onDismissPopupBlocked: vi.fn(),
    onApplySplitHorizontal: vi.fn(),
    onDismissSplitSuggestion: vi.fn(),
    ...overrides,
  };
  return render(<PresenterNotifications {...props} />);
}

afterEach(() => {
  cleanup();
});

describe('PR-6 [M-08] DESIGN.md token & utility compliance', () => {
  it('uses #0B0C0E instead of #020617 in vite.config.ts PWA manifest and CurtainIcons.tsx', () => {
    const src = readSource('vite.config.ts');
    expect(src).not.toContain('#020617');
    expect(src).toContain("theme_color: '#0B0C0E'");
    expect(src).toContain("background_color: '#0B0C0E'");

    const iconSrc = readSource('src/features/presenter/components/CurtainIcons.tsx');
    expect(iconSrc).not.toContain('#020617');
    expect(iconSrc).toContain('fill="#0B0C0E"');
  });

  it('removes forbidden slate-*, shadow*, and rounded-2xl utilities from AudienceView, SlideStage, PdfLinkOverlay, and ThumbnailCanvas', () => {
    const targetFiles = [
      'src/features/audience/AudienceView.tsx',
      'src/components/SlideStage.tsx',
      'src/components/slide-stage/PdfLinkOverlay.tsx',
      'src/components/ThumbnailCanvas.tsx',
    ];

    for (const relPath of targetFiles) {
      const src = readSource(relPath);
      expect(src, `${relPath} must not contain slate-*`).not.toMatch(/\bslate-/);
      expect(src, `${relPath} must not contain shadow classes`).not.toMatch(/\bshadow(?:-[\w[\]/]+)?\b/);
      expect(src, `${relPath} must not contain rounded-2xl`).not.toContain('rounded-2xl');
    }
  });
});

describe('PR-6 [H-15] Light-theme WCAG AA signal contrast', () => {
  it('eliminates low-contrast light-mode signal text classes in presenter panels', () => {
    const signalFiles = [
      'src/features/presenter/components/TimerPacingPanel.tsx',
      'src/features/presenter/components/PresenterNotifications.tsx',
      'src/features/presenter/components/StagePane.tsx',
      'src/features/presenter/components/MasterBar.tsx',
      'src/features/presenter/components/StandbyView.tsx',
    ];

    for (const relPath of signalFiles) {
      const src = readSource(relPath);
      expect(src, `${relPath} should not use light-mode text-amber-500/600/700`).not.toMatch(
        /(?<!dark:)text-amber-(500|600|700)\b/,
      );
      expect(src, `${relPath} should not use light-mode text-emerald-500/600/700`).not.toMatch(
        /(?<!dark:)text-emerald-(500|600|700)\b/,
      );
      expect(src, `${relPath} should not use light-mode text-red-500/600`).not.toMatch(
        /(?<!dark:)text-red-(500|600)\b/,
      );
    }
  });

  it('applies WCAG AA light-theme signal classes in TimerPacingPanel while preserving data-pacing', () => {
    renderTimerPanel({
      timerRunning: true,
      chimeEnabled: true,
      timerSnapshot: createTimerSnapshot({
        running: true,
        remainingMs: 30_000,
        lastMinutesWarning: true,
        pacingStatus: 'warning',
      }),
    });

    expect(screen.queryByTestId('timer-warning-badge')).toBeNull();
    expect(screen.queryByTestId('timer-warning-marker')).toBeNull();
    expect(screen.queryByTestId('slide-warning-marker')).toBeNull();
    expect(screen.getByTestId('chime-active-indicator')).toHaveClass('text-[var(--tp-info)]');
    expect(screen.getByTestId('countdown-timer')).toHaveClass('text-[var(--tp-warn)]');
    expect(screen.getByTestId('timer-toggle-button')).toHaveClass('text-[var(--tp-ok)]');
    expect(screen.getByTestId('pacing-badge')).toHaveAttribute('data-pacing', 'warning');

    cleanup();
    renderTimerPanel({
      timerSnapshot: createTimerSnapshot({
        remainingMs: -5_000,
        pacingStatus: 'overtime',
      }),
    });
    expect(screen.getByTestId('countdown-timer')).toHaveClass('text-[var(--tp-danger)]');
    expect(screen.getByTestId('pacing-badge')).toHaveAttribute('data-pacing', 'overtime');
  });

  it('applies WCAG AA light-theme signal classes in PresenterNotifications', () => {
    const updater: AppUpdaterController = {
      status: 'available',
      availableUpdate: {
        currentVersion: '0.7.0',
        version: '0.7.1',
        download: vi.fn(async () => {}),
        install: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
      } as AppUpdateHandle,
      progressPercent: null,
      errorMessage: null,
      blockedReasons: ['timer-running'],
      dismissed: false,
      canInstallNow: false,
      safetyReasons: ['timer-running'],
      checkForUpdates: vi.fn(async () => null),
      installAndRestart: vi.fn(async () => true),
      dismissBanner: vi.fn(),
    };

    renderNotifications({
      errorMessage: 'Compile failed',
      updater,
    });

    const errText = screen.getByText('Compile failed');
    expect(errText).toHaveClass('text-[var(--tp-danger)]');
    expect(screen.getByTestId('updater-blocked-reason')).toHaveClass('text-[var(--tp-warn)]');
  });

  it('applies WCAG AA light-theme signal classes in StagePane and keeps stage-context-bar bottom-9', () => {
    renderStagePane({
      frozen: true,
      pointerTool: 'pen',
      curtainMode: 'black',
      qrOverlay: { visible: true, url: 'https://example.com' },
    });

    expect(screen.getByTestId('stage-tally-bar')).toHaveClass('text-[var(--tp-warn)]');
    expect(screen.getByTestId('stage-context-bar')).toHaveClass('bottom-9');
    expect(screen.getByTestId('qr-overlay-button')).toHaveClass('text-[var(--tp-info)]');
    expect(screen.getByRole('button', { name: TRANSLATIONS.en.blackoutBtn })).toHaveClass(
      'text-[var(--tp-warn)]',
    );
    expect(screen.getByRole('button', { name: TRANSLATIONS.en.penBtn })).toHaveClass(
      'text-[var(--tp-info)]',
    );

    cleanup();
    renderStagePane({ audienceConnected: true });
    expect(screen.getByTestId('stage-tally-bar')).toHaveClass('text-[var(--tp-info)]');
  });

  it('applies WCAG AA light-theme signal classes and narrow-width layout in MasterBar', () => {
    renderMasterBar({
      audienceConnected: true,
      guardEnabled: true,
      masterMenuOpen: true,
      tauriMode: true,
      typstWatchedPath: '/tmp/slides.typ',
      typstBuildStatus: 'error',
    });

    const toolbar = screen.getByRole('toolbar', { name: 'Presenter controls' });
    expect(toolbar).toHaveClass('h-10');
    expect(screen.getByTestId('guard-active-indicator')).toHaveClass('text-[var(--tp-info)]');
    const guardMenuItem = screen.getByTestId('guard-toggle');
    expect(guardMenuItem).toHaveAttribute('role', 'menuitemcheckbox');
    expect(guardMenuItem).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('typst-status-badge')).toHaveClass('text-[var(--tp-danger)]');
    expect(screen.getByTestId('audience-status').closest('button')).toHaveClass('text-[var(--tp-info)]');
  });
});

describe('PR-6 [H-15] Narrow-width clipping prevention in SpeakerNotesPanel', () => {
  it('applies min-w-0 and truncate to the SpeakerNotesPanel header title and shrink-0 to controls', () => {
    renderSpeakerNotes();

    const title = screen.getByText(TRANSLATIONS.en.speakerNotesTitle);
    expect(title).toHaveClass('min-w-0', 'truncate');

    const editBtn = screen.getByRole('button', { name: TRANSLATIONS.en.editNotesBtn });
    expect(editBtn).toHaveClass('shrink-0');
    expect(editBtn.parentElement).toHaveClass('shrink-0');
  });
});

describe('Colorblind-safe mode (lightweight ON/OFF customization)', () => {
  afterEach(() => {
    delete document.documentElement.dataset.colorblind;
  });

  it('defines light and dark CUD token overrides and pacing bar pattern classes in src/index.css', () => {
    const css = readSource('src/index.css');
    expect(css).toContain('html[data-colorblind="true"]');
    expect(css).toContain('html.dark[data-colorblind="true"]');
    expect(css).toContain('.tp-bar-warning');
    expect(css).toContain('.tp-bar-overtime');
  });

  it('toggles document.documentElement.dataset.colorblind via applyColorblindToDocument', () => {
    applyColorblindToDocument(true);
    expect(document.documentElement.dataset.colorblind).toBe('true');

    applyColorblindToDocument(false);
    expect(document.documentElement.dataset.colorblind).toBeUndefined();
  });

  it('renders colorblind-toggle menuitemcheckbox in MasterBar and invokes onToggleColorblindSafe', () => {
    const onToggle = vi.fn();
    renderMasterBar({
      masterMenuOpen: true,
      colorblindSafe: false,
      onToggleColorblindSafe: onToggle,
    });

    const toggleItem = screen.getByTestId('colorblind-toggle');
    expect(toggleItem).toHaveAttribute('role', 'menuitemcheckbox');
    expect(toggleItem).toHaveAttribute('aria-checked', 'false');
    expect(toggleItem).toHaveTextContent('OFF');

    fireEvent.click(toggleItem);
    expect(onToggle).toHaveBeenCalledTimes(1);

    cleanup();
    renderMasterBar({
      masterMenuOpen: true,
      colorblindSafe: true,
      onToggleColorblindSafe: onToggle,
    });
    const activeItem = screen.getByTestId('colorblind-toggle');
    expect(activeItem).toHaveAttribute('aria-checked', 'true');
    expect(activeItem).toHaveTextContent('ON');
  });

  it('applies non-color pattern hook classes on TimerPacingPanel bars only in warning and overtime states', () => {
    const { container: okContainer } = renderTimerPanel({
      timerSnapshot: createTimerSnapshot({ pacingStatus: 'on-track' }),
    });
    expect(okContainer.querySelector('.tp-bar-warning')).toBeNull();
    expect(okContainer.querySelector('.tp-bar-overtime')).toBeNull();
    cleanup();

    const { container: warnContainer } = renderTimerPanel({
      timerSnapshot: createTimerSnapshot({
        remainingMs: 30_000,
        lastMinutesWarning: true,
        pacingStatus: 'warning',
      }),
    });
    expect(warnContainer.querySelector('.tp-bar-warning')).not.toBeNull();
    expect(warnContainer.querySelector('.tp-bar-overtime')).toBeNull();
    cleanup();

    const { container: overContainer } = renderTimerPanel({
      timerSnapshot: createTimerSnapshot({
        remainingMs: -5_000,
        pacingStatus: 'overtime',
      }),
    });
    expect(overContainer.querySelector('.tp-bar-overtime')).not.toBeNull();
  });

  it('toggles per-slide pacing bar and current clock visibility via TimerPacingPanel settings', () => {
    const onChangeShowSlidePacingBar = vi.fn();
    const onChangeShowCurrentClock = vi.fn();

    renderTimerPanel({
      timerSettingsOpen: true,
      showSlidePacingBar: true,
      showCurrentClock: true,
      onChangeShowSlidePacingBar,
      onChangeShowCurrentClock,
      timerSnapshot: createTimerSnapshot({
        slideTargetMs: 60_000,
        slideElapsedMs: 15_000,
        slidePacingStatus: 'on-track',
      }),
    });

    expect(screen.getByTestId('wall-clock')).toBeInTheDocument();
    expect(screen.getByTestId('slide-pacing-bar')).toBeInTheDocument();

    const slideBarCheckbox = screen.getByTestId('toggle-slide-pacing-bar');
    const clockCheckbox = screen.getByTestId('toggle-current-clock');
    expect(slideBarCheckbox).toBeChecked();
    expect(clockCheckbox).toBeChecked();

    fireEvent.click(slideBarCheckbox);
    fireEvent.click(clockCheckbox);
    expect(onChangeShowSlidePacingBar).toHaveBeenCalledWith(false);
    expect(onChangeShowCurrentClock).toHaveBeenCalledWith(false);

    cleanup();
    renderTimerPanel({
      showSlidePacingBar: false,
      showCurrentClock: false,
      timerSnapshot: createTimerSnapshot({
        slideTargetMs: 60_000,
        slideElapsedMs: 75_000,
        slidePacingStatus: 'overtime',
      }),
    });

    expect(screen.queryByTestId('wall-clock')).toBeNull();
    expect(screen.queryByTestId('slide-pacing-bar')).toBeNull();
    expect(screen.getByTestId('pacing-badge')).toBeInTheDocument();
    const slideElapsed = screen.getByTestId('slide-elapsed');
    expect(slideElapsed).toBeInTheDocument();
    expect(slideElapsed.className).toContain('text-[var(--tp-text-primary)]');
    expect(slideElapsed.className).not.toContain('text-[var(--tp-danger)]');
  });
});
