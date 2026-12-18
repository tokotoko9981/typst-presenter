export type Locale = 'ja' | 'en';

export const LOCALE_STORAGE_KEY = 'typst-presenter-locale';

export function detectInitialLocale(): Locale {
  try {
    const saved =
      typeof localStorage !== 'undefined' ? localStorage.getItem(LOCALE_STORAGE_KEY) : null;
    if (saved === 'ja' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    if (navigator.language.toLowerCase().startsWith('ja')) {
      return 'ja';
    }
  }
  return 'en';
}

export interface TranslationDict {
  // Brand & Top Toolbar
  openPdf: string;
  loadSampleDeck: string;
  recentDecksTooltip: string;
  watchPdf: string;
  stopWatch: string;
  defaultDisplay: string;
  primaryTag: string;
  refreshDisplaysAria: string;
  audienceShortBtn: string;
  launchAudienceWindow: string;
  audienceConnected: string;
  audienceDisconnected: string;
  prevSlideTooltip: string;
  nextSlideTooltip: string;
  cropFull: string;
  cropSplitHorizontal: string;
  cropSplitVertical: string;
  swapHalves: string;
  blackoutBtn: string;
  whiteoutBtn: string;
  freezeBtn: string;
  laserBtn: string;
  laserColorMenuTooltip: string;
  laserColorRed: string;
  laserColorGreen: string;
  laserColorBlue: string;
  zoomBtn: string;
  zoomResetBtn: string;
  zoomInBtn: string;
  zoomOutBtn: string;
  qrBtn: string;
  qrModalTitle: string;
  qrModalDesc: string;
  qrUrlLabel: string;
  qrCaptionLabel: string;
  qrCaptionPlaceholder: string;
  qrEmptyPreview: string;
  qrShowOnAudience: string;
  qrHideFromAudience: string;
  qrActiveBadge: string;
  progressBarToggle: string;
  colorblindToggle: string;
  colorblindToggleTooltip: string;
  showSlidePacingBarToggle: string;
  showCurrentClockToggle: string;
  chimeLabel: string;
  chimeToggleTooltip: string;
  chimeVolumeLabel: string;
  chimeTest1Label: string;
  chimeRing3Label: string;
  penBtn: string;
  spotlightBtn: string;
  spotMinus: string;
  spotPlus: string;
  spotlightSizeLabel: string;
  penMinus: string;
  penPlus: string;
  penWidthLabel: string;
  inkColorsLabel: string;
  jumpInputTooltip: string;
  cropSelectTooltip: string;
  monitorSelectTooltip: string;
  audienceStatusTooltip: string;
  slideTargetTooltip: string;
  undoBtn: string;
  clearInkBtn: string;
  inkBtn: string;
  guardBtn: string;
  guardShortBtn: string;
  statsBtn: string;
  gridBtn: string;
  gridAria: string;
  outlineBtn: string;
  helpBtn: string;
  uiGuideBtn: string;
  uiGuideHeaderTitle: string;
  uiGuideCloseHint: string;
  uiGuideBlockDeckFiles: string;
  uiGuideBlockAudienceDisplay: string;
  uiGuideBlockAppSettings: string;
  uiGuideBlockSlideNav: string;
  quickGuideBtn: string;
  localeToggleTitle: string;
  themeToLight: string;
  themeToDark: string;
  dismiss: string;
  close: string;
  closeEsc: string;

  // Banners
  popupBlockedPrefix: string;
  copyUrl: string;
  splitDetectedMessage: string;
  applySplitLR: string;
  blackoutActive: string;
  whiteoutActive: string;

  // Onboarding & Quick Start
  onboardingDropTitle: string;
  onboardingDropDesc: string;
  onboardingSupports: string;
  choosePdfFile: string;
  recentDecksTitle: string;
  openRecent: string;
  deleteRecent: string;

  // Right Panels: Next Slide & Timer
  nextSlide: string;
  slideLabel: string;
  finalSlide: string;
  endOfPresentation: string;
  elapsed: string;
  remaining: string;
  warn: string;
  autoStart: string;
  start: string;
  pause: string;
  reset: string;
  durationMin: string;
  warningMin: string;

  // Speaker Notes Panel
  speakerNotesTitle: string;
  targetLabel: string;
  secondsUnit: string;
  fontDecreaseTooltip: string;
  fontIncreaseTooltip: string;
  editNotesBtn: string;
  saveNotesBtn: string;
  importNotesBtn: string;
  importEmbeddedBtn: string;
  exportNotesBtn: string;
  exportMdItem: string;
  exportJsonItem: string;
  exportPdfpcItem: string;
  notesEditorPlaceholder: string;
  noNotesPlaceholder: string;
  quickImportHintBtn: string;
  quickEditHintBtn: string;

  // Notes Import Modal
  notesImportTitle: string;
  notesImportSubtitle: string;
  notesDropzoneTitle: string;
  notesDropzoneHint: string;
  chooseNotesFile: string;
  importEmbeddedSectionTitle: string;
  importEmbeddedReadyDesc: string;
  importEmbeddedNoneDesc: string;
  formatGuideTitle: string;
  formatBulletMarkdown: string;
  formatBulletExplicit: string;
  formatBulletMarpSlidev: string;
  formatBulletPdfpc: string;
  formatBulletPairDrop: string;
  copyTemplateBtn: string;
  copiedTemplateBtn: string;
  downloadTemplateBtn: string;

  // Help / Quick Start Modal
  helpModalTitle: string;
  helpTabQuickStart: string;
  helpTabShortcuts: string;
  helpTabFormats: string;

  // Grid & Outline Modals
  gridOverviewTitle: string;
  outlineTitle: string;
  noOutlineAvailable: string;
  untitledSection: string;

  // Rehearsal Stats Modal
  rehearsalTitle: string;
  presentationFallback: string;
  totalDeltaPrefix: string;
  totalActual: string;
  totalTarget: string;
  noTargetsSet: string;
  visitedSlides: string;
  coverageSuffix: string;
  noTimingData: string;
  visitSingular: string;
  visitPlural: string;
  applyActualAsTargets: string;
  exportReportMd: string;
  exportReportCsv: string;
  rehearsalGroupLogical: string;
  rehearsalGroupPhysical: string;
  pacingOnTrack: string;
  pacingAhead: string;
  pacingWarning: string;
  pacingOvertime: string;
  pacingNoTarget: string;
  pacingUnmeasured: string;

  // Audience View
  audienceStandbyTitle: string;
  audienceStandbySubtitle: string;
  audienceLoadErrorTitle: string;
  audienceLoadErrorDesc: string;
  audienceLoadErrorHint: string;
  fullscreenPrompt: string;

  // Status & Error Messages
  msgWatchStopped: string;
  msgNoEmbeddedNotes: string;
  msgUnsupportedDrop: string;
  msgNotesNeedPdfFirst: string;
  msgSidecarNoNotesFound: string;
  msgAudienceOpenFailed: string;
  msgStoredDeckMissing: string;
  msgEmptyPdf: string;

  // Phase 3: Typst Live Compile, Logical Slides, Direct MD Save & Close Guard
  openTypstBtn: string;
  typstDrawerTitle: string;
  typstCliStatusLabel: string;
  typstCliRecheck: string;
  typstCliMissingGuide: string;
  typstCliSourceCustom: string;
  typstCliSourceAuto: string;
  typstBinaryPathLabel: string;
  typstBinaryBrowseBtn: string;
  typstBinaryApplyBtn: string;
  typstBinaryAppliedBtn: string;
  typstBinaryCheckingBtn: string;
  typstBinaryClearBtn: string;
  typstBinaryReauthGuide: string;
  typstBinaryUseAutoBtn: string;
  typstDialogOpeningBtn: string;
  typstCliCheckedBadge: string;
  typstInstallCopyBtn: string;
  typstInstallCopiedBtn: string;
  typstInstallOtherOptions: string;
  typstWatchedFileLabel: string;
  typstNoFileSelected: string;
  typstRecompileBtn: string;
  typstStopWatchBtn: string;
  typstDiagnosticsTitle: string;
  typstLiveGuardNotice: string;
  typstNoDiagnostics: string;
  typstOptionsTitle: string;
  typstFontsTitle: string;
  typstLoadFontsBtn: string;
  typstStatusError: string;
  typstStatusCompiling: string;
  typstBuildIdle: string;
  typstBuildCompiling: string;
  typstBuildOk: string;
  typstBuildError: string;
  typstOptionInputHint: string;
  typstOptionFontPathHint: string;
  typstRootBrowseAria: string;
  typstFontPathBrowseAria: string;
  typstRootSuggestionTitle: string;
  typstRootSuggestionDesc: string;
  typstRootSuggestionApplyBtn: string;
  logicalShareLabel: string;
  logicalInheritedFrom: string;
  overwriteNotesMdItem: string;
  msgOverwriteMdSuccess: string;
  msgExportNotesSuccess: string;
  msgExportNotesFailed: string;
  msgOverwriteMarpProtected: string;
  closeGuardModalTitle: string;
  closeGuardModalDesc: string;
  closeGuardKeepPresenting: string;
  closeGuardForceExit: string;
  formatBulletTypstSingle: string;
  paneSplitHandleAria: string;
  paneSplitHandleTitle: string;
  readingTimeBtnTooltip: string;
  readingTimeBtnLabel: string;
  readingTimeEstimatePrefix: string;
  readingTimeDeckTotalLabel: string;
  readingTimeUnitSlides: string;
  readingTimeEmptyCount: string;
  readingTimePopoverAria: string;
  readingTimeTitle: string;
  readingSpeedSlow: string;
  readingSpeedNormal: string;
  readingSpeedFast: string;
  readingTimeNoScript: string;
  readingTimeApplyCurrent: string;
  readingTimeApplyMissing: string;
  readingTimeApplyAll: string;
  readingTimeAppliedToast: string;
  msgWatchingPdf: string;
  msgAutoReloadedPdf: string;
  msgWatchFailed: string;
  msgWatchStartFailed: string;
  msgSampleLoadFailed: string;
  msgSidecarParseFailed: string;
  msgOpenNotesFailed: string;
  msgOverwriteFailed: string;
  msgEmptyPdfNamed: string;
  msgPairedSidecarParseFailed: string;
  msgPdfLoadFailed: string;
  msgPdfReloadFailed: string;
  msgLaunchPdfOpenFailed: string;
  msgRestoreRecentDeckFailed: string;
  msgPdfReadFailed: string;
  msgNotesReadFailed: string;

  // Design Refresh Phase 1: Master Bar & Standby
  masterMenuBtn: string;
  masterMenuAria: string;
  openFileMenuBtn: string;
  openFileTooltip: string;
  onAirLabel: string;
  liveBadgeLabel: string;
  cropModeLabel: string;

  // Phase 2 & 3: Tally, Timer Instrument, Technical HUD & Reference Help
  tallyOffline: string;
  tallyFrozen: string;
  tallyBlackout: string;
  tallyWhiteout: string;
  timerSettingsTitle: string;
  timerSettingsAria: string;
  timerPrimarySwapTitle: string;
  timerShortClock: string;
  timerShortElapsed: string;
  timerShortRemaining: string;
  timerShortSlide: string;
  uiGuideSysInput: string;
  uiGuideSysNav: string;
  uiGuideSysOutput: string;
  uiGuideSysUtil: string;
  uiGuideStageCurtain: string;
  uiGuideStagePointer: string;
  uiGuideStageViews: string;
  uiGuideTimerInstrument: string;
  uiGuideNoteControls: string;
  helpAudienceNote: string;
  helpShortcutsCatNav: string;
  helpShortcutsCatStage: string;
  helpShortcutsCatPointer: string;
  helpShortcutsCatTools: string;
  helpCopySnippet: string;
  helpCopiedSnippet: string;
  updaterSectionLabel: string;
  updaterCheckBtn: string;
  updaterChecking: string;
  updaterUpToDate: string;
  updaterAvailableTitle: string;
  updaterInstallRestartBtn: string;
  updaterDownloading: string;
  updaterInstalling: string;
  updaterLaterBtn: string;
  updaterRetryBtn: string;
  updaterErrorPrefix: string;
  updaterBlockedPrefix: string;
  updaterBlockTimerRunning: string;
  updaterBlockAudienceConnected: string;
  updaterBlockFullscreen: string;
  pacingWarningLineTooltip: string;
  pacingBarTooltip: string;
  slidePacingBarLabel: string;
  slidePacingBarTooltip: string;
  ariaPresenterControls: string;
  ariaCropMode: string;
  ariaJumpToSlide: string;
  ariaTargetDisplay: string;
  ariaDropPdfHere: string;
  ariaRecentDecks: string;
  ariaTimerPanel: string;
  ariaCountdownDuration: string;
  ariaLastMinutesWarning: string;
  ariaAutoStartTimer: string;
  ariaElapsedTime: string;
  ariaInkColors: string;
  ariaPenWidth: string;
  ariaPenSizeDown: string;
  ariaPenSizeUp: string;
  ariaSpotlightRadius: string;
  ariaSpotlightSizeDown: string;
  ariaSpotlightSizeUp: string;
}

export const TRANSLATIONS: Record<Locale, TranslationDict> = {
  en: {
    openPdf: 'Open PDF',
    loadSampleDeck: 'Open Sample Deck',
    recentDecksTooltip: 'Recent Decks',
    watchPdf: 'Watch',
    stopWatch: 'Watching',
    defaultDisplay: 'Default Display',
    primaryTag: '[Primary]',
    refreshDisplaysAria: 'Refresh displays',
    audienceShortBtn: 'Audience',
    launchAudienceWindow: 'Launch Audience Window',
    audienceConnected: 'Connected',
    audienceDisconnected: 'Disconnected',
    prevSlideTooltip: 'Previous (←)',
    nextSlideTooltip: 'Next (→)',
    cropFull: 'Full',
    cropSplitHorizontal: 'Split L|R',
    cropSplitVertical: 'Split T|B',
    swapHalves: 'Swap Split Halves',
    blackoutBtn: 'Blackout (B)',
    whiteoutBtn: 'Whiteout (W)',
    freezeBtn: 'Freeze Audience (F)',
    laserBtn: 'Laser Pointer (L)',
    laserColorMenuTooltip: 'Laser Pointer Color (Red / Green / Blue)',
    laserColorRed: 'Red',
    laserColorGreen: 'Green',
    laserColorBlue: 'Blue',
    zoomBtn: 'Zoom & Pan (Z)',
    zoomResetBtn: 'Reset (0)',
    zoomInBtn: 'Zoom in',
    zoomOutBtn: 'Zoom out',
    qrBtn: 'Q&A QR Code Overlay (Q)',
    qrModalTitle: 'Q&A QR Code Overlay',
    qrModalDesc: 'Generate an offline QR code for handouts or links and project it onto the Audience display.',
    qrUrlLabel: 'Target URL / Text',
    qrCaptionLabel: 'Caption (optional)',
    qrCaptionPlaceholder: 'e.g. Slides & Code',
    qrEmptyPreview: 'Enter a URL above to preview QR code.',
    qrShowOnAudience: 'Show on Audience',
    qrHideFromAudience: 'Hide from Audience',
    qrActiveBadge: 'QR Active',
    progressBarToggle: 'Audience Progress Bar',
    colorblindToggle: 'Colorblind-safe mode',
    colorblindToggleTooltip: 'Use a colorblind-safe palette and pattern cues on pacing bars',
    showSlidePacingBarToggle: 'Show per-slide pacing bar',
    showCurrentClockToggle: 'Show current clock',
    chimeLabel: 'Chime',
    chimeToggleTooltip: 'Toggle conference timer chime (1=warn, 2=end, 3=+1m)',
    chimeVolumeLabel: 'Chime volume',
    chimeTest1Label: 'Test 1-bell',
    chimeRing3Label: 'Ring 3-bell (finish)',
    penBtn: 'Pen (D)',
    spotlightBtn: 'Spotlight (S)',
    spotMinus: 'Smaller Spotlight ([)',
    spotPlus: 'Larger Spotlight (])',
    spotlightSizeLabel: 'Spotlight Size ([ / ])',
    penMinus: 'Thinner Pen (-)',
    penPlus: 'Thicker Pen (+)',
    penWidthLabel: 'Pen Width (- / +)',
    inkColorsLabel: 'Ink Colors (Red/Blue/Yellow/Green/White)',
    jumpInputTooltip: 'Jump to Slide Number (Enter)',
    cropSelectTooltip: 'Page Split',
    monitorSelectTooltip: 'Audience Target Display',
    audienceStatusTooltip: 'Audience Sync Connection',
    slideTargetTooltip: 'Target Seconds for This Slide',
    undoBtn: 'Undo Stroke',
    clearInkBtn: 'Clear Ink (C)',
    inkBtn: 'Toggle Ink Visibility (H)',
    guardBtn: 'Prevent accidental exit or reload while presenting',
    guardShortBtn: 'Prevent Exit & Reload',
    statsBtn: 'Rehearsal Stats (R)',
    gridBtn: 'Slide Grid (G)',
    gridAria: 'Thumbnail Overview (G)',
    outlineBtn: 'Outline (O)',
    helpBtn: 'Help & Shortcuts (?)',
    uiGuideBtn: 'Show UI Guide (I)',
    uiGuideHeaderTitle: 'UI Controls Guide (I)',
    uiGuideCloseHint: 'Click anywhere or press Esc / I to close',
    uiGuideBlockDeckFiles: 'Deck & Watch (Open / Sample / Recent / Watch)',
    uiGuideBlockAudienceDisplay: 'Audience Window, Monitor, QR & Progress Bar',
    uiGuideBlockAppSettings: 'Theme, Language, UI Guide (I) & Help (?)',
    uiGuideBlockSlideNav: 'Slide Navigation & Direct Jump',
    quickGuideBtn: 'Help (?)',
    localeToggleTitle: 'Switch language (JP / EN)',
    themeToLight: 'Switch to Light Mode',
    themeToDark: 'Switch to Dark Mode',
    dismiss: 'Dismiss',
    close: 'Close',
    closeEsc: 'Close (Esc)',

    popupBlockedPrefix: 'Popup blocked. Open this Audience URL manually:',
    copyUrl: 'Copy URL',
    splitDetectedMessage: 'Wide split-page PDF detected. Split left and right?',
    applySplitLR: 'Apply Split L|R',
    blackoutActive: 'Blackout Active (B)',
    whiteoutActive: 'Whiteout Active (W)',

    onboardingDropTitle: 'Typst Presenter',
    onboardingDropDesc:
      'Drop a slide PDF here, or select a file (Desktop also supports opening .typ via button).',
    onboardingSupports:
      'Typst, Marp, Beamer, PowerPoint/Keynote PDFs · Markdown/pdfpc notes · local 2-window sync.',
    choosePdfFile: 'Choose PDF File',
    recentDecksTitle: 'Recent Decks',
    openRecent: 'Open',
    deleteRecent: 'Delete',

    nextSlide: 'Next Slide',
    slideLabel: 'Slide',
    finalSlide: 'Final Slide',
    endOfPresentation: 'End of Presentation',
    elapsed: 'Elapsed',
    remaining: 'Remaining',
    warn: 'Warning',
    autoStart: 'Auto-start',
    start: 'Start',
    pause: 'Pause',
    reset: 'Reset',
    durationMin: 'Duration (min)',
    warningMin: 'Warning (min)',

    speakerNotesTitle: 'Speaker Notes',
    targetLabel: 'Target',
    secondsUnit: 's',
    fontDecreaseTooltip: 'Decrease font size (A-)',
    fontIncreaseTooltip: 'Increase font size (A+)',
    editNotesBtn: 'Edit Notes (E)',
    saveNotesBtn: 'Save',
    importNotesBtn: 'Import Notes',
    importEmbeddedBtn: 'Import Embedded Notes',
    exportNotesBtn: 'Export',
    exportMdItem: 'Markdown (.md)',
    exportJsonItem: 'JSON (.json)',
    exportPdfpcItem: 'pdfpc (.pdfpc)',
    notesEditorPlaceholder: 'Enter Markdown speaker notes for this slide...',
    noNotesPlaceholder: 'No speaker notes for this slide.',
    quickImportHintBtn: 'Import Notes...',
    quickEditHintBtn: 'Write Note (E)',

    notesImportTitle: 'Import Speaker Notes',
    notesImportSubtitle: 'Load a script file or extract embedded PDF notes.',
    notesDropzoneTitle: 'Drop a notes file (.md, .markdown, .json, .pdfpc)',
    notesDropzoneHint: 'You can also drop a PDF and notes file together anywhere in the window.',
    chooseNotesFile: 'Choose Notes File',
    importEmbeddedSectionTitle: 'Embedded PDF Notes (#pdf.attach / Annotations)',
    importEmbeddedReadyDesc: 'Embedded notes were detected in this PDF.',
    importEmbeddedNoneDesc: 'No embedded notes found on load (click to re-scan).',
    formatGuideTitle: 'Supported Formats',
    formatBulletMarkdown:
      'Markdown: Split slides with ---, or assign pages with <!-- slide: N -->.',
    formatBulletExplicit:
      'Target seconds: Add <!-- target: 45 --> inside a slide note to set pacing.',
    formatBulletMarpSlidev:
      'Marp / Slidev .md: Directives are stripped and HTML comments become slide notes.',
    formatBulletPdfpc:
      'JSON / .pdfpc: Standard pdfpc v2 files and Typst Presenter exported JSON work directly.',
    formatBulletPairDrop:
      'Pair drop: Drop slides.pdf and notes.md together in one drag.',
    copyTemplateBtn: 'Copy .md Template',
    copiedTemplateBtn: 'Copied',
    downloadTemplateBtn: 'Download .md Template',

    helpModalTitle: 'Help & Shortcuts',
    helpTabQuickStart: 'Quick Start',
    helpTabShortcuts: 'Shortcuts',
    helpTabFormats: 'Notes Format',



    gridOverviewTitle: 'Slide Grid Overview (G)',
    outlineTitle: 'Outline (O)',
    noOutlineAvailable: 'No outline found in this PDF.',
    untitledSection: 'Untitled section',

    rehearsalTitle: 'Rehearsal Timing Analytics',
    presentationFallback: 'Presentation',
    totalDeltaPrefix: 'Total Delta:',
    totalActual: 'Total Actual',
    totalTarget: 'Total Target',
    noTargetsSet: 'No targets set',
    visitedSlides: 'Visited Slides',
    coverageSuffix: '% coverage',
    noTimingData: 'No slide timing data recorded yet.',
    visitSingular: 'visit',
    visitPlural: 'visits',
    applyActualAsTargets: 'Apply Actual as Targets',
    exportReportMd: 'Export Report (.md)',
    exportReportCsv: 'Export Report (.csv)',
    rehearsalGroupLogical: 'Logical Slides',
    rehearsalGroupPhysical: 'Physical Pages',
    pacingOnTrack: 'On track',
    pacingAhead: 'Ahead',
    pacingWarning: 'Warning',
    pacingOvertime: 'Overtime',
    pacingNoTarget: 'No target',
    pacingUnmeasured: 'Unmeasured',

    audienceStandbyTitle: 'Typst Presenter — Audience Display',
    audienceStandbySubtitle: 'Standby — Waiting for slides from Presenter Console...',
    audienceLoadErrorTitle: 'Slide Load Failed',
    audienceLoadErrorDesc: 'Could not load the presentation slides from local storage.',
    audienceLoadErrorHint: 'Re-open the PDF from the Presenter Console to retry.',
    fullscreenPrompt: 'Click or press F for Fullscreen',

    msgWatchStopped: 'Stopped watching PDF file.',
    msgNoEmbeddedNotes: 'No embedded notes found in this PDF.',
    msgUnsupportedDrop:
      'Unsupported file type. Drop a .pdf deck or notes file (.md, .markdown, .json, .pdfpc).',
    msgNotesNeedPdfFirst:
      'Open a PDF first, or drop a PDF and notes file together.',
    msgSidecarNoNotesFound:
      'No speaker notes found in that file; existing notes were kept.',
    msgAudienceOpenFailed: 'Error: Failed to open Audience display window.',
    msgStoredDeckMissing: 'Error: Stored deck is no longer available.',
    msgEmptyPdf: 'Error: Empty or invalid PDF file (0 bytes).',

    openTypstBtn: 'Open .typ',
    typstDrawerTitle: 'Typst Live Compile & Diagnostics',
    typstCliStatusLabel: 'Typst CLI',
    typstCliRecheck: 'Re-check',
    typstCliMissingGuide:
      'typst CLI was not found on PATH or standard install locations. Install Typst using one of the commands below:',
    typstCliSourceCustom: 'Custom',
    typstCliSourceAuto: 'Auto',
    typstBinaryPathLabel: 'Custom typst binary path (optional)',
    typstBinaryBrowseBtn: 'Browse',
    typstBinaryApplyBtn: 'Apply',
    typstBinaryAppliedBtn: 'Applied',
    typstBinaryCheckingBtn: 'Checking...',
    typstBinaryClearBtn: 'Clear',
    typstBinaryReauthGuide:
      'For security, re-select this custom typst binary via Browse after restarting, or switch back to auto-detection.',
    typstBinaryUseAutoBtn: 'Use Auto-Detect',
    typstDialogOpeningBtn: 'Opening...',
    typstCliCheckedBadge: 'Verified',
    typstInstallCopyBtn: 'Copy',
    typstInstallCopiedBtn: 'Copied',
    typstInstallOtherOptions: 'Other install commands',
    typstWatchedFileLabel: 'Watched .typ File',
    typstNoFileSelected: 'No .typ file selected',
    typstRecompileBtn: 'Recompile',
    typstStopWatchBtn: 'Stop Watch',
    typstDiagnosticsTitle: 'Compiler Diagnostics',
    typstLiveGuardNotice:
      'Compile protection active: holding the last valid slide, page, and ink on screen.',
    typstNoDiagnostics: 'No compiler errors or warnings.',
    typstOptionsTitle: 'Compile Options',
    typstFontsTitle: 'Available Typst Fonts',
    typstLoadFontsBtn: 'Load Fonts',
    typstStatusError: 'Typst Error',
    typstStatusCompiling: 'Compiling…',
    typstBuildIdle: 'Idle',
    typstBuildCompiling: 'Compiling…',
    typstBuildOk: 'OK',
    typstBuildError: 'Error',
    typstOptionInputHint: 'key=value, one per line',
    typstOptionFontPathHint: 'one path per line',
    typstRootBrowseAria: 'Browse project root folder',
    typstFontPathBrowseAria: 'Browse font folder',
    typstRootSuggestionTitle: 'Suggested --root for parent directory import',
    typstRootSuggestionDesc:
      'Typst blocked reading a file outside the current project root. Apply this ancestor directory as --root and recompile:',
    typstRootSuggestionApplyBtn: 'Apply & Recompile',
    logicalShareLabel: 'Share subslide notes',
    logicalInheritedFrom: 'Inherited from p.',
    overwriteNotesMdItem: 'Overwrite linked .md',
    msgOverwriteMdSuccess: 'Overwrote linked Markdown notes:',
    msgExportNotesSuccess: 'Exported notes:',
    msgExportNotesFailed: 'Error: Failed to export notes',
    msgOverwriteMarpProtected:
      'Direct overwrite is blocked for Marp/Slidev source files to protect slide content. Export as a separate file instead.',
    closeGuardModalTitle: 'Exit & Reload Prevention Active',
    closeGuardModalDesc:
      'Exit protection is on to prevent closing the app by mistake. Close anyway?',
    closeGuardKeepPresenting: 'Keep Presenting',
    closeGuardForceExit: 'Disable & Exit',
    formatBulletTypstSingle:
      'Single .typ file (Desktop): supports typst/package/lib.typ (#speaker-note / #presenter-config) or Polylux / Touying <pdfpc>.',
    paneSplitHandleAria: 'Resize presenter panes',
    paneSplitHandleTitle: 'Drag to resize panes (double-click to reset)',
    readingTimeBtnTooltip: 'Auto-estimate target time from script length',
    readingTimeBtnLabel: 'Estimate',
    readingTimeEstimatePrefix: 'Est.',
    readingTimeDeckTotalLabel: 'Deck total',
    readingTimeUnitSlides: 'slides',
    readingTimeEmptyCount: 'No script',
    readingTimePopoverAria: 'Target time estimator',
    readingTimeTitle: 'Estimate Target Time',
    readingSpeedSlow: 'Slow',
    readingSpeedNormal: 'Standard',
    readingSpeedFast: 'Fast',
    readingTimeNoScript: 'No script text on this slide',
    readingTimeApplyCurrent: 'Apply to this slide',
    readingTimeApplyMissing: 'Fill unset slides',
    readingTimeApplyAll: 'Overwrite all slides',
    readingTimeAppliedToast: 'Estimated target time applied to {count} slide(s).',
    msgWatchingPdf: 'Watching for changes:',
    msgAutoReloadedPdf: 'Auto-reloaded',
    msgWatchFailed: 'Error: File watch failed',
    msgWatchStartFailed: 'Error: Failed to start PDF watch',
    msgSampleLoadFailed: 'Error: Failed to load sample deck',
    msgSidecarParseFailed: 'Error: Failed to parse notes file',
    msgOpenNotesFailed: 'Error: Failed to open notes file',
    msgOverwriteFailed: 'Error: Failed to overwrite file',
    msgEmptyPdfNamed: 'Error: Empty PDF file',
    msgPairedSidecarParseFailed: 'Error: PDF loaded, but failed to parse sidecar',
    msgPdfLoadFailed: 'Error: Failed to load invalid or corrupt PDF',
    msgPdfReloadFailed: 'Error: Failed to reload PDF',
    msgLaunchPdfOpenFailed: 'Error: Failed to open launch PDF',
    msgRestoreRecentDeckFailed: 'Error: Failed to restore recent deck',
    msgPdfReadFailed: 'Error: Failed to read PDF file',
    msgNotesReadFailed: 'Error: Failed to read notes file',

    masterMenuBtn: 'Menu',
    masterMenuAria: 'Source & layout menu',
    openFileMenuBtn: 'Open',
    openFileTooltip: 'Open slide file (.pdf / .typ)',
    onAirLabel: 'ON AIR',
    liveBadgeLabel: 'LIVE',
    cropModeLabel: 'Page Split',

    tallyOffline: 'OFFLINE',
    tallyFrozen: 'FROZEN',
    tallyBlackout: 'BLACKOUT',
    tallyWhiteout: 'WHITEOUT',
    timerSettingsTitle: 'Timer & Chime Settings',
    timerSettingsAria: 'Open timer and chime settings',
    timerPrimarySwapTitle: 'Click to swap Remaining / Elapsed',
    timerShortClock: 'Clock',
    timerShortElapsed: 'Elapsed',
    timerShortRemaining: 'Left',
    timerShortSlide: 'Slide',
    uiGuideSysInput: 'Menu · Open File',
    uiGuideSysNav: 'Slide Nav & Jump',
    uiGuideSysOutput: 'Display & Audience',
    uiGuideSysUtil: 'Guide · Help · Theme/Lang',
    uiGuideStageCurtain: 'Blackout · Whiteout · Freeze',
    uiGuideStagePointer: 'Laser · Spotlight · Zoom · Pen',
    uiGuideStageViews: 'QR · Grid · Outline · Stats',
    uiGuideTimerInstrument: 'Timer & Pace Bar',
    uiGuideNoteControls: 'Font · Target · Edit · Import/Export',
    helpAudienceNote: 'In the Audience window, press F or double-click to toggle fullscreen.',
    helpShortcutsCatNav: 'Navigation',
    helpShortcutsCatStage: 'Stage Control',
    helpShortcutsCatPointer: 'Pointer & Annotations',
    helpShortcutsCatTools: 'Notes & Tools',
    helpCopySnippet: 'Copy',
    helpCopiedSnippet: 'Copied',
    updaterSectionLabel: 'App updates',
    updaterCheckBtn: 'Check for updates',
    updaterChecking: 'Checking for updates...',
    updaterUpToDate: 'Up to date',
    updaterAvailableTitle: 'Update available',
    updaterInstallRestartBtn: 'Download & Restart',
    updaterDownloading: 'Downloading update...',
    updaterInstalling: 'Installing & restarting...',
    updaterLaterBtn: 'Later',
    updaterRetryBtn: 'Retry',
    updaterErrorPrefix: 'Update failed:',
    updaterBlockedPrefix: 'Restart paused while presenting:',
    updaterBlockTimerRunning: 'Timer running',
    updaterBlockAudienceConnected: 'Audience display connected',
    updaterBlockFullscreen: 'Fullscreen active',
    pacingWarningLineTooltip: 'Warning line ({min} min remaining)',
    pacingBarTooltip: 'Overall talk progress (amber line = {min} min left)',
    slidePacingBarLabel: 'Current slide target progress',
    slidePacingBarTooltip: 'Current slide progress (warns at {sec}s left)',
    ariaPresenterControls: 'Presenter controls',
    ariaCropMode: 'Page split',
    ariaJumpToSlide: 'Jump to slide',
    ariaTargetDisplay: 'Target display',
    ariaDropPdfHere: 'Drop PDF file here',
    ariaRecentDecks: 'Recent decks',
    ariaTimerPanel: 'Timer panel',
    ariaCountdownDuration: 'Countdown duration (min)',
    ariaLastMinutesWarning: 'Last minutes warning',
    ariaAutoStartTimer: 'Auto-start timer',
    ariaElapsedTime: 'Elapsed time',
    ariaInkColors: 'Ink colors',
    ariaPenWidth: 'Pen width',
    ariaPenSizeDown: 'Pen size -',
    ariaPenSizeUp: 'Pen size +',
    ariaSpotlightRadius: 'Spotlight radius',
    ariaSpotlightSizeDown: 'Spotlight size -',
    ariaSpotlightSizeUp: 'Spotlight size +',
  },

  ja: {
    openPdf: 'PDF を開く',
    loadSampleDeck: 'サンプルを開く',
    recentDecksTooltip: '最近開いた資料',
    watchPdf: '自動更新',
    stopWatch: '自動更新中',
    defaultDisplay: '既定ディスプレイ',
    primaryTag: '[メイン]',
    refreshDisplaysAria: '外部ディスプレイを再検出',
    audienceShortBtn: '聴衆画面',
    launchAudienceWindow: '聴衆ウィンドウを開く',
    audienceConnected: '接続中',
    audienceDisconnected: '未接続',
    prevSlideTooltip: '前へ (←)',
    nextSlideTooltip: '次へ (→)',
    cropFull: '全体表示',
    cropSplitHorizontal: '左右分割 L|R',
    cropSplitVertical: '上下分割 T|B',
    swapHalves: '分割の左右/上下を入替',
    blackoutBtn: '黒画面 (B)',
    whiteoutBtn: '白画面 (W)',
    freezeBtn: '画面固定 (F)',
    laserBtn: 'レーザー (L)',
    laserColorMenuTooltip: 'レーザー色切替 (赤 / 緑 / 青)',
    laserColorRed: '赤',
    laserColorGreen: '緑',
    laserColorBlue: '青',
    zoomBtn: '拡大・移動 (Z)',
    zoomResetBtn: 'リセット (0)',
    zoomInBtn: '拡大',
    zoomOutBtn: '縮小',
    qrBtn: 'Q&A 用 QR コード投影 (Q)',
    qrModalTitle: 'Q&A 用 QR コード投影',
    qrModalDesc: '外部通信なしで QR コードを生成し、聴衆画面へ投影します。',
    qrUrlLabel: 'リンク URL / テキスト',
    qrCaptionLabel: 'キャプション (任意)',
    qrCaptionPlaceholder: '例: 資料・リポジトリ',
    qrEmptyPreview: 'URL またはテキストを入力すると QR コードをプレビューします。',
    qrShowOnAudience: '聴衆画面に表示',
    qrHideFromAudience: '聴衆画面から消す',
    qrActiveBadge: 'QR 投影中',
    progressBarToggle: '聴衆画面のプログレスバー',
    colorblindToggle: '色覚対応モード',
    colorblindToggleTooltip: '色覚多様性に配慮した配色とバーのパターン表示に切り替えます',
    showSlidePacingBarToggle: 'スライド別ペースバーを表示',
    showCurrentClockToggle: '現在時刻を表示',
    chimeLabel: 'チャイム',
    chimeToggleTooltip: '学会チャイムを切替（警告: 1鈴 / 終了: 2鈴 / +1分: 3鈴）',
    chimeVolumeLabel: 'チャイム音量',
    chimeTest1Label: '1鈴をテスト再生',
    chimeRing3Label: '3鈴を手動再生（発表終了）',
    penBtn: 'ペン (D)',
    spotlightBtn: 'スポットライト (S)',
    spotMinus: 'スポットライトを縮小 ([)',
    spotPlus: 'スポットライトを拡大 (])',
    spotlightSizeLabel: 'スポットライトのサイズ ([ / ])',
    penMinus: 'ペンを細く (-)',
    penPlus: 'ペンを太く (+)',
    penWidthLabel: 'ペンの太さ (- / +)',
    inkColorsLabel: 'ペンの色（赤・青・黄・緑・白）',
    jumpInputTooltip: 'ページ番号で移動 (数字 + Enter)',
    cropSelectTooltip: 'ページ分割',
    monitorSelectTooltip: '聴衆用の投影先ディスプレイ',
    audienceStatusTooltip: '聴衆画面との接続状態',
    slideTargetTooltip: 'このスライドの目標時間 (秒)',
    undoBtn: '直前の手書きを取り消す',
    clearInkBtn: '手書きを消去 (C)',
    inkBtn: '手書きの表示切替 (H)',
    guardBtn: '発表中の終了・再読み込みを防止',
    guardShortBtn: '終了・再読み込みを防止',
    statsBtn: 'リハーサル時間分析 (R)',
    gridBtn: 'スライド一覧 (G)',
    gridAria: '一覧サムネイル (G)',
    outlineBtn: '目次 (O)',
    helpBtn: 'ヘルプ・ショートカット (?)',
    uiGuideBtn: '操作ガイドを表示 (I)',
    uiGuideHeaderTitle: 'UI 操作ガイド (I)',
    uiGuideCloseHint: '画面クリックまたは Esc / I で閉じる',
    uiGuideBlockDeckFiles: 'PDF 読込・サンプル・履歴・自動更新',
    uiGuideBlockAudienceDisplay: '投影先・聴衆画面・QR・プログレスバー',
    uiGuideBlockAppSettings: 'テーマ・言語・操作ガイド (I)・ヘルプ (?)',
    uiGuideBlockSlideNav: 'スライド前後移動・番号ジャンプ',
    quickGuideBtn: 'ヘルプ (?)',
    localeToggleTitle: '表示言語を切替 (JP / EN)',
    themeToLight: 'ライトモードへ切替',
    themeToDark: 'ダークモードへ切替',
    dismiss: '閉じる',
    close: '閉じる',
    closeEsc: '閉じる (Esc)',

    popupBlockedPrefix: 'ポップアップがブロックされました。次の URL を手動で開いてください:',
    copyUrl: 'URL をコピー',
    splitDetectedMessage: '左右 2 画面の横長 PDF を検出しました。左右分割に切り替えますか？',
    applySplitLR: '左右分割を適用',
    blackoutActive: '黒画面中 (B)',
    whiteoutActive: '白画面中 (W)',

    onboardingDropTitle: 'Typst Presenter',
    onboardingDropDesc:
      'スライド PDF をここへドロップするか、ファイルを選択します（デスクトップ版はボタンから .typ も開けます）。',
    onboardingSupports:
      'Typst・Marp・Beamer・PowerPoint・Keynote の PDF、Markdown・pdfpc ノート、2 画面同期に対応。',
    choosePdfFile: 'PDF ファイルを選択',
    recentDecksTitle: '最近開いた資料',
    openRecent: '開く',
    deleteRecent: '削除',

    nextSlide: '次のスライド',
    slideLabel: 'スライド',
    finalSlide: '最終スライド',
    endOfPresentation: 'プレゼン終了',
    elapsed: '経過時間',
    remaining: '残り時間',
    warn: '警告',
    autoStart: 'スライド移動で自動開始',
    start: '開始',
    pause: '一時停止',
    reset: 'リセット',
    durationMin: '発表時間 (分)',
    warningMin: '警告 (残り分)',

    speakerNotesTitle: '発表者ノート',
    targetLabel: '目標',
    secondsUnit: '秒',
    fontDecreaseTooltip: '文字サイズ縮小 (A-)',
    fontIncreaseTooltip: '文字サイズ拡大 (A+)',
    editNotesBtn: 'ノート編集 (E)',
    saveNotesBtn: '保存',
    importNotesBtn: 'ノート読み込み',
    importEmbeddedBtn: '埋込ノート取込',
    exportNotesBtn: '書き出し',
    exportMdItem: 'Markdown (.md)',
    exportJsonItem: 'JSON (.json)',
    exportPdfpcItem: 'pdfpc (.pdfpc)',
    notesEditorPlaceholder: 'このスライドの発表者ノートを Markdown で入力...',
    noNotesPlaceholder: 'このスライドにはまだ発表者ノートがありません。',
    quickImportHintBtn: 'ノートを取り込む...',
    quickEditHintBtn: 'ノートを書く (E)',

    notesImportTitle: '発表者ノートを読み込む',
    notesImportSubtitle: '原稿ファイルを取り込むか、PDF 内の埋め込みノートを抽出します。',
    notesDropzoneTitle: 'ノートファイルをここへドロップ (.md, .markdown, .json, .pdfpc)',
    notesDropzoneHint: 'PDF とノートファイルを同時に画面へドロップしてまとめて読み込むこともできます。',
    chooseNotesFile: 'ノートファイルを選択',
    importEmbeddedSectionTitle: 'PDF 埋め込みノート（#pdf.attach / PDF 注釈）',
    importEmbeddedReadyDesc: '現在の PDF から埋め込みノートが検出されています。',
    importEmbeddedNoneDesc: '自動検出された埋め込みノートはありません（再スキャンできます）。',
    formatGuideTitle: '対応フォーマット',
    formatBulletMarkdown:
      'Markdown: --- でページ区切り、または <!-- slide: 1 --> でページ番号を指定します。',
    formatBulletExplicit:
      '目標秒数: ノート内に <!-- target: 45 --> を書くと、タイマー目安に反映されます。',
    formatBulletMarpSlidev:
      'Marp / Slidev .md: 書式指定を除外し、HTML コメント部分をスライド別に抽出します。',
    formatBulletPdfpc:
      'JSON / .pdfpc: pdfpc v2 ファイルと、本アプリで書き出した JSON をそのまま読み込めます。',
    formatBulletPairDrop:
      '同時ドロップ: slides.pdf と notes.md を選択して一度にドロップできます。',
    copyTemplateBtn: '.md テンプレートをコピー',
    copiedTemplateBtn: 'コピー済',
    downloadTemplateBtn: '.md テンプレートを保存',

    helpModalTitle: 'ヘルプ・ショートカット',
    helpTabQuickStart: '使い方',
    helpTabShortcuts: 'ショートカット',
    helpTabFormats: 'ノート書式',



    gridOverviewTitle: 'スライド一覧 (G)',
    outlineTitle: '目次 (O)',
    noOutlineAvailable: 'この PDF には見出しアウトラインがありません。',
    untitledSection: '無題のセクション',

    rehearsalTitle: 'リハーサル時間分析',
    presentationFallback: 'プレゼンテーション',
    totalDeltaPrefix: '目標との差:',
    totalActual: '実測合計',
    totalTarget: '目標合計',
    noTargetsSet: '目標未設定',
    visitedSlides: '表示済みスライド',
    coverageSuffix: '% 到達',
    noTimingData: 'まだスライド滞在時間の記録がありません。',
    visitSingular: '回',
    visitPlural: '回',
    applyActualAsTargets: '実測値を目標時間へ反映',
    exportReportMd: 'レポート保存 (.md)',
    exportReportCsv: 'レポート保存 (.csv)',
    rehearsalGroupLogical: 'スライド単位で合算',
    rehearsalGroupPhysical: 'ページごとに表示',
    pacingOnTrack: '順調',
    pacingAhead: '余裕',
    pacingWarning: '残りわずか',
    pacingOvertime: '超過',
    pacingNoTarget: '目標なし',
    pacingUnmeasured: '未計測',

    audienceStandbyTitle: 'Typst Presenter — 聴衆用ディスプレイ',
    audienceStandbySubtitle: '待機中 — 発表者画面でスライドを開くと表示されます。',
    audienceLoadErrorTitle: 'スライド読込エラー',
    audienceLoadErrorDesc: 'ローカルストレージからスライドを読み込めませんでした。',
    audienceLoadErrorHint: '発表者画面から PDF を開き直して再試行してください。',
    fullscreenPrompt: 'クリックまたは F キーで全画面',

    msgWatchStopped: 'PDF の自動更新を停止しました。',
    msgNoEmbeddedNotes: 'この PDF には埋め込みノートが見つかりませんでした。',
    msgUnsupportedDrop:
      '未対応の形式です。.pdf またはノートファイル (.md, .markdown, .json, .pdfpc) をドロップしてください。',
    msgNotesNeedPdfFirst:
      '先に PDF を開くか、PDF とノートファイルを同時にドロップしてください。',
    msgSidecarNoNotesFound:
      'ノートを検出できなかったため、既存のノートを保持しました。',
    msgAudienceOpenFailed: 'エラー: 聴衆用ウィンドウを開けませんでした。',
    msgStoredDeckMissing: 'エラー: 保存されていた資料を読み込めませんでした。',
    msgEmptyPdf: 'エラー: 空の PDF ファイル (0 bytes) です。',

    openTypstBtn: '.typ を開く',
    typstDrawerTitle: 'Typst ライブコンパイル & 診断',
    typstCliStatusLabel: 'Typst CLI 状態',
    typstCliRecheck: '再確認',
    typstCliMissingGuide:
      'PATH および標準のインストール先に typst CLI が見つかりません。以下のいずれかでインストールしてください:',
    typstCliSourceCustom: 'カスタム',
    typstCliSourceAuto: '自動検出',
    typstBinaryPathLabel: 'typst バイナリパス（任意）',
    typstBinaryBrowseBtn: '参照',
    typstBinaryApplyBtn: '適用',
    typstBinaryAppliedBtn: '適用済',
    typstBinaryCheckingBtn: '確認中...',
    typstBinaryClearBtn: 'クリア',
    typstBinaryReauthGuide:
      'セキュリティ保護のため、再起動後は「参照」から typst を選び直すか、「自動検出に戻す」を押してください。',
    typstBinaryUseAutoBtn: '自動検出に戻す',
    typstDialogOpeningBtn: '開いています...',
    typstCliCheckedBadge: '確認済',
    typstInstallCopyBtn: 'コピー',
    typstInstallCopiedBtn: 'コピー済',
    typstInstallOtherOptions: 'その他のインストール方法',
    typstWatchedFileLabel: '監視中の .typ ファイル',
    typstNoFileSelected: '.typ ファイル未選択',
    typstRecompileBtn: '再コンパイル',
    typstStopWatchBtn: '監視停止',
    typstDiagnosticsTitle: 'コンパイル診断',
    typstLiveGuardNotice:
      'コンパイル保護中: 直前の正常なスライド・ページ位置・手書きを維持中。',
    typstNoDiagnostics: 'コンパイルエラー・警告はありません。',
    typstOptionsTitle: 'コンパイルオプション',
    typstFontsTitle: '利用可能な Typst フォント',
    typstLoadFontsBtn: 'フォント一覧を取得',
    typstStatusError: 'Typst エラー',
    typstStatusCompiling: 'コンパイル中…',
    typstBuildIdle: '待機中',
    typstBuildCompiling: 'コンパイル中…',
    typstBuildOk: '正常',
    typstBuildError: 'エラー',
    typstOptionInputHint: 'key=value、1行に1件',
    typstOptionFontPathHint: '1行に1パス',
    typstRootBrowseAria: 'プロジェクトルートフォルダを選択',
    typstFontPathBrowseAria: 'フォントフォルダを選択',
    typstRootSuggestionTitle: '親ディレクトリ参照エラーに対する --root 候補',
    typstRootSuggestionDesc:
      'プロジェクトルート外のファイル参照がブロックされました。以下の親ディレクトリを --root に設定して再コンパイルできます:',
    typstRootSuggestionApplyBtn: '適用して再コンパイル',
    logicalShareLabel: 'サブスライド間でノート共有',
    logicalInheritedFrom: '共有元: p.',
    overwriteNotesMdItem: '元の .md へ直接上書き',
    msgOverwriteMdSuccess: '元の Markdown ノートを上書き保存しました:',
    msgExportNotesSuccess: 'ノートを書き出しました:',
    msgExportNotesFailed: 'エラー: ノートの書き出しに失敗しました',
    msgOverwriteMarpProtected:
      'Marp/Slidev 原稿の本文破壊を防ぐため、元の .md への直接上書きはブロックされました。別ファイルとして書き出してください。',
    closeGuardModalTitle: '終了・再読み込み防止が有効です',
    closeGuardModalDesc:
      '発表中に誤って終了しないよう保護しています。このままアプリを終了しますか？',
    closeGuardKeepPresenting: '発表を続ける',
    closeGuardForceExit: '保護を解除して終了',
    formatBulletTypstSingle:
      '単一 .typ 原稿（デスクトップ版）: typst/package/lib.typ（#speaker-note / #presenter-config）または Polylux / Touying の <pdfpc> に対応します。',
    paneSplitHandleAria: 'スライドとノート領域の幅を調整',
    paneSplitHandleTitle: 'ドラッグで幅を調整（ダブルクリックで初期比率にリセット）',
    readingTimeBtnTooltip: '原稿文字数から目標時間を自動見積もり',
    readingTimeBtnLabel: '時間見積もり',
    readingTimeEstimatePrefix: '目安',
    readingTimeDeckTotalLabel: '全スライド合計',
    readingTimeUnitSlides: '枚',
    readingTimeEmptyCount: '原稿なし',
    readingTimePopoverAria: '目標時間の自動見積もり',
    readingTimeTitle: '目標時間の自動見積もり',
    readingSpeedSlow: 'ゆっくり',
    readingSpeedNormal: '標準',
    readingSpeedFast: '早め',
    readingTimeNoScript: 'このスライドに原稿がありません',
    readingTimeApplyCurrent: 'このスライドに適用',
    readingTimeApplyMissing: '未設定のみ一括適用',
    readingTimeApplyAll: '全スライドへ上書き適用',
    readingTimeAppliedToast: '目標時間の自動見積もりを {count} スライドに反映しました。',
    msgWatchingPdf: 'PDF の自動更新を開始しました:',
    msgAutoReloadedPdf: '自動再読込しました:',
    msgWatchFailed: 'エラー: PDF の自動更新に失敗しました',
    msgWatchStartFailed: 'エラー: PDF の自動更新を開始できませんでした',
    msgSampleLoadFailed: 'エラー: サンプル資料の読み込みに失敗しました',
    msgSidecarParseFailed: 'エラー: ノートファイルの解析に失敗しました',
    msgOpenNotesFailed: 'エラー: ノートファイルを開けませんでした',
    msgOverwriteFailed: 'エラー: ファイルの上書き保存に失敗しました',
    msgEmptyPdfNamed: 'エラー: 空の PDF ファイルです:',
    msgPairedSidecarParseFailed: 'エラー: PDF は読み込みましたが、同時ドロップされたノートの解析に失敗しました',
    msgPdfLoadFailed: 'エラー: 無効または破損した PDF の読み込みに失敗しました',
    msgPdfReloadFailed: 'エラー: PDF の再読み込みに失敗しました',
    msgLaunchPdfOpenFailed: 'エラー: 起動指定 PDF を開けませんでした',
    msgRestoreRecentDeckFailed: 'エラー: 履歴の資料を復元できませんでした',
    msgPdfReadFailed: 'エラー: PDF ファイルの読み込みに失敗しました',
    msgNotesReadFailed: 'エラー: ノートファイルの読み込みに失敗しました',

    masterMenuBtn: 'メニュー',
    masterMenuAria: '入力・表示メニュー',
    openFileMenuBtn: '開く',
    openFileTooltip: 'スライドを開く (.pdf / .typ)',
    onAirLabel: '投影中',
    liveBadgeLabel: '自動更新中',
    cropModeLabel: 'ページ分割',

    tallyOffline: '未接続',
    tallyFrozen: '画面固定',
    tallyBlackout: '黒画面',
    tallyWhiteout: '白画面',
    timerSettingsTitle: 'タイマー・チャイム設定',
    timerSettingsAria: 'タイマー・チャイム設定を開く',
    timerPrimarySwapTitle: 'クリックで残り時間 / 経過時間を切替',
    timerShortClock: '時刻',
    timerShortElapsed: '経過',
    timerShortRemaining: '残り',
    timerShortSlide: 'スライド',
    uiGuideSysInput: 'メニュー・資料を開く',
    uiGuideSysNav: 'スライド移動・番号ジャンプ',
    uiGuideSysOutput: '出力先・聴衆画面',
    uiGuideSysUtil: 'ガイド・ヘルプ・テーマ/言語',
    uiGuideStageCurtain: '黒画面・白画面・画面固定',
    uiGuideStagePointer: 'レーザー・スポットライト・拡大・ペン',
    uiGuideStageViews: 'QR・一覧・目次・分析',
    uiGuideTimerInstrument: 'タイマー・ペースバー',
    uiGuideNoteControls: '文字サイズ・目標秒数・編集・取込/書出',
    helpAudienceNote: '聴衆ウィンドウ側では F キーまたはダブルクリックで全画面を切り替えます。',
    helpShortcutsCatNav: 'ナビゲーション',
    helpShortcutsCatStage: 'ステージ制御',
    helpShortcutsCatPointer: 'ポインター・注釈',
    helpShortcutsCatTools: 'ノート・ツール',
    helpCopySnippet: 'コピー',
    helpCopiedSnippet: 'コピー済',
    updaterSectionLabel: 'アプリのアップデート',
    updaterCheckBtn: 'アップデートを確認',
    updaterChecking: 'アップデートを確認中...',
    updaterUpToDate: '最新バージョンです',
    updaterAvailableTitle: '新しいバージョンがあります',
    updaterInstallRestartBtn: 'ダウンロードして再起動',
    updaterDownloading: 'アップデートをダウンロード中...',
    updaterInstalling: 'インストールして再起動中...',
    updaterLaterBtn: '後で',
    updaterRetryBtn: '再試行',
    updaterErrorPrefix: 'アップデートエラー:',
    updaterBlockedPrefix: '発表中のため再起動を保留中:',
    updaterBlockTimerRunning: 'タイマー計測中',
    updaterBlockAudienceConnected: '聴衆画面が接続中',
    updaterBlockFullscreen: 'フルスクリーン中',
    pacingWarningLineTooltip: '残り {min} 分の警告ライン',
    pacingBarTooltip: '発表全体の進捗バー（黄色線＝残り {min} 分の警告ライン）',
    slidePacingBarLabel: '現在のスライドの目標進捗',
    slidePacingBarTooltip: '現在のスライドの進捗バー（残り {sec} 秒で警告）',
    ariaPresenterControls: '発表者コントロール',
    ariaCropMode: 'ページ分割',
    ariaJumpToSlide: 'スライド番号へ移動',
    ariaTargetDisplay: '投影先ディスプレイ',
    ariaDropPdfHere: 'PDF ファイルをここへドロップ',
    ariaRecentDecks: '最近開いた資料',
    ariaTimerPanel: 'タイマーパネル',
    ariaCountdownDuration: '発表時間 (分)',
    ariaLastMinutesWarning: '警告 (残り分)',
    ariaAutoStartTimer: 'スライド移動でタイマー自動開始',
    ariaElapsedTime: '経過時間',
    ariaInkColors: 'ペンの色',
    ariaPenWidth: 'ペンの太さ',
    ariaPenSizeDown: 'ペンを細く',
    ariaPenSizeUp: 'ペンを太く',
    ariaSpotlightRadius: 'スポットライトのサイズ',
    ariaSpotlightSizeDown: 'スポットライトを縮小',
    ariaSpotlightSizeUp: 'スポットライトを拡大',
  },
};
