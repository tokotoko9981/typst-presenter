import type { RefObject } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileCode2,
  FolderOpen,
  History,
  Menu,
  Moon,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sun,
  Tag,
} from 'lucide-react';
import type { WatchStatus } from '../../../core/files/FileWatchService.ts';
import type { Locale, TranslationDict } from '../../../core/i18n/translations.ts';
import type { CropMode, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import type { MonitorDescriptor } from '../../../core/platform/types.ts';
import type { Theme } from '../../../core/theme/ThemeContext.tsx';
import type { PresenterModalKind } from '../hooks/usePresenterShortcuts.ts';
import type { AppUpdaterStatus } from '../hooks/useAppUpdater.ts';
import type { TypstBuildStatus } from '../hooks/useTypstLiveCompile.ts';

const ICON_BTN_CLASS =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-transparent bg-transparent text-[var(--tp-text-primary)] transition-colors hover:bg-[var(--tp-bg-hover)] disabled:pointer-events-none disabled:opacity-40';

const NEUTRAL_BTN_CLASS =
  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[2px] border border-transparent bg-transparent px-1.5 text-xs font-medium text-[var(--tp-text-primary)] transition-colors hover:bg-[var(--tp-bg-hover)] disabled:pointer-events-none disabled:opacity-40 min-[860px]:px-2';

export interface MasterBarProps {
  t: TranslationDict;
  locale: Locale;
  theme: Theme;
  meta: LoadedDeckMeta | null;
  currentPage: number;
  jumpInputText: string;
  cropMode: CropMode;
  audienceProgressBar: boolean;
  tauriMode: boolean;
  fsAccessSupported: boolean;
  webScreenDetailsSupported: boolean;
  pdfWatchStatus: WatchStatus;
  typstWatchedPath: string | null;
  typstBuildStatus: TypstBuildStatus;
  typstCliUnavailable: boolean;
  monitors: MonitorDescriptor[];
  selectedMonitorIndex: number | undefined;
  audienceConnected: boolean;
  guardEnabled: boolean;
  activeModal: PresenterModalKind;
  masterMenuOpen: boolean;
  openFileMenuOpen: boolean;
  masterMenuRef: RefObject<HTMLDivElement | null>;
  openFileMenuRef: RefObject<HTMLDivElement | null>;
  onToggleMasterMenu: () => void;
  onCloseMasterMenu: () => void;
  onToggleOpenFileMenu: () => void;
  onCloseOpenFileMenu: () => void;
  onCloseDeck: () => void;
  onLoadSampleDeck: () => void;
  onToggleWatchPdf: () => void;
  onSelectCropMode: (mode: CropMode) => void;
  onToggleSwapSplit: () => void;
  onToggleAudienceProgressBar: () => void;
  onOpenTypstDrawer: () => void;
  onTriggerPdfPicker: () => void;
  onPickTypstFile: () => void;
  onNavigateToSlide: (page: number) => void;
  onChangeJumpInput: (value: string) => void;
  onCommitSlideJump: (raw: string) => void;
  onSelectMonitorIndex: (index: number | undefined) => void;
  onRefreshMonitors: () => void;
  onLaunchAudienceWindow: () => void;
  onToggleGuard: () => void;
  onToggleUiGuide: () => void;
  onToggleHelp: () => void;
  updaterStatus?: AppUpdaterStatus;
  updaterAvailableVersion?: string | null;
  onCheckForUpdates?: () => void;
  onToggleTheme: () => void;
  colorblindSafe?: boolean;
  onToggleColorblindSafe?: () => void;
  onToggleLocale: () => void;
}

export function MasterBar({
  t,
  locale,
  theme,
  meta,
  currentPage,
  jumpInputText,
  cropMode,
  audienceProgressBar,
  tauriMode,
  fsAccessSupported,
  webScreenDetailsSupported,
  pdfWatchStatus,
  typstWatchedPath,
  typstBuildStatus,
  typstCliUnavailable,
  monitors,
  selectedMonitorIndex,
  audienceConnected,
  guardEnabled,
  activeModal,
  masterMenuOpen,
  openFileMenuOpen,
  masterMenuRef,
  openFileMenuRef,
  onToggleMasterMenu,
  onCloseMasterMenu,
  onToggleOpenFileMenu,
  onCloseOpenFileMenu,
  onCloseDeck,
  onLoadSampleDeck,
  onToggleWatchPdf,
  onSelectCropMode,
  onToggleSwapSplit,
  onToggleAudienceProgressBar,
  onOpenTypstDrawer,
  onTriggerPdfPicker,
  onPickTypstFile,
  onNavigateToSlide,
  onChangeJumpInput,
  onCommitSlideJump,
  onSelectMonitorIndex,
  onRefreshMonitors,
  onLaunchAudienceWindow,
  onToggleGuard,
  onToggleUiGuide,
  onToggleHelp,
  updaterStatus = 'idle',
  updaterAvailableVersion = null,
  onCheckForUpdates,
  onToggleTheme,
  colorblindSafe = false,
  onToggleColorblindSafe,
  onToggleLocale,
}: MasterBarProps) {
  const showTypstBadge =
    tauriMode && (Boolean(typstWatchedPath) || typstBuildStatus === 'error' || typstCliUnavailable);
  const typstHasError = typstBuildStatus === 'error' || typstCliUnavailable;

  return (
    <header
      data-testid="master-bar"
      role="toolbar"
      aria-label={t.ariaPresenterControls}
      className="relative z-30 flex h-10 shrink-0 items-center justify-between gap-1 border-b border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 text-xs text-[var(--tp-text-primary)] select-none min-[860px]:gap-2 min-[860px]:px-2"
    >
      {/* Left: Input Menu, File Open & Live Watch Status */}
      <div className="flex min-w-0 shrink items-center gap-1 whitespace-nowrap min-[860px]:shrink-0 min-[860px]:gap-1.5">
        {/* Master Menu Dropdown (History, Crop, Sample, Watch PDF) */}
        <div ref={masterMenuRef} className="relative">
          <button
            type="button"
            data-testid="master-menu-button"
            data-coachmark-group="sys"
            data-coachmark-block="sys-input"
            aria-haspopup="menu"
            aria-expanded={masterMenuOpen}
            aria-label={t.masterMenuAria}
            title={t.masterMenuAria}
            onClick={onToggleMasterMenu}
            className={NEUTRAL_BTN_CLASS}
          >
            <Menu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden min-[860px]:inline">{t.masterMenuBtn}</span>
          </button>

          {masterMenuOpen && (
            <div
              role="menu"
              aria-label={t.masterMenuAria}
              className="absolute top-full left-0 z-30 mt-px w-64 border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] py-1 text-xs text-[var(--tp-text-primary)]"
            >
              {meta && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="close-deck-button"
                  onClick={() => {
                    onCloseMasterMenu();
                    onCloseDeck();
                  }}
                  className="flex w-full items-center gap-2 border-b border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                >
                  <History className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                  <span>{t.recentDecksTooltip}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                data-testid="menu-sample-button"
                onClick={() => {
                  onCloseMasterMenu();
                  onLoadSampleDeck();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                <span>{t.loadSampleDeck}</span>
              </button>

              {fsAccessSupported && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="watch-pdf-button"
                  aria-pressed={pdfWatchStatus.active}
                  onClick={() => {
                    onCloseMasterMenu();
                    onToggleWatchPdf();
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                >
                  <span className="flex items-center gap-2">
                    <Radio
                      className={`h-3.5 w-3.5 shrink-0 ${
                        pdfWatchStatus.active ? 'text-[var(--tp-ok)]' : 'text-[var(--tp-text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{pdfWatchStatus.active ? t.stopWatch : t.watchPdf}</span>
                  </span>

                </button>
              )}

              <div className="mt-1 border-t border-[var(--tp-border-hairline)] px-3 py-2">
                <div className="mb-1 text-[11px] font-medium text-[var(--tp-text-muted)]">
                  {t.cropModeLabel}
                </div>
                <div className="flex items-center gap-1">
                  <select
                    aria-label={t.ariaCropMode}
                    data-testid="crop-mode-select"
                    title={t.cropSelectTooltip}
                    value={cropMode}
                    onChange={(e) => onSelectCropMode(e.target.value as CropMode)}
                    className="h-7 flex-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1.5 text-xs text-[var(--tp-text-primary)]"
                  >
                    <option value="full">{t.cropFull}</option>
                    <option value="split-horizontal">{t.cropSplitHorizontal}</option>
                    <option value="split-vertical">{t.cropSplitVertical}</option>
                  </select>
                  <button
                    type="button"
                    aria-label={t.swapHalves}
                    title={t.swapHalves}
                    disabled={cropMode === 'full'}
                    onClick={onToggleSwapSplit}
                    className={ICON_BTN_CLASS}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                data-testid="audience-progress-toggle"
                aria-label={t.progressBarToggle}
                aria-checked={audienceProgressBar}
                onClick={onToggleAudienceProgressBar}
                className="flex w-full items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
              >
                <span className="truncate">{t.progressBarToggle}</span>
                <span
                  className={`font-mono text-[10px] font-semibold uppercase ${
                    audienceProgressBar ? 'text-[var(--tp-ok)]' : 'text-[var(--tp-text-muted)]'
                  }`}
                >
                  {audienceProgressBar ? 'ON' : 'OFF'}
                </span>
              </button>

              {onToggleColorblindSafe && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  data-testid="colorblind-toggle"
                  aria-label={t.colorblindToggle}
                  title={t.colorblindToggleTooltip}
                  aria-checked={colorblindSafe}
                  onClick={onToggleColorblindSafe}
                  className="flex w-full items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                >
                  <span className="truncate">{t.colorblindToggle}</span>
                  <span
                    className={`shrink-0 font-mono text-[10px] font-semibold uppercase ${
                      colorblindSafe ? 'text-[var(--tp-ok)]' : 'text-[var(--tp-text-muted)]'
                    }`}
                  >
                    {colorblindSafe ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              <button
                type="button"
                role="menuitemcheckbox"
                data-testid="guard-toggle"
                aria-label={t.guardBtn}
                title={t.guardBtn}
                aria-checked={guardEnabled}
                onClick={onToggleGuard}
                className="flex w-full items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {guardEnabled ? (
                    <ShieldCheck
                      className="h-3.5 w-3.5 shrink-0 text-[var(--tp-warn)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Shield
                      className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">{t.guardShortBtn}</span>
                </span>
                <span
                  className={`shrink-0 font-mono text-[10px] font-semibold uppercase ${
                    guardEnabled ? 'text-[var(--tp-warn)]' : 'text-[var(--tp-text-muted)]'
                  }`}
                >
                  {guardEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              {tauriMode && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseMasterMenu();
                    onOpenTypstDrawer();
                  }}
                  className="flex w-full items-center gap-2 border-t border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                  <span>{t.typstDrawerTitle}</span>
                </button>
              )}

              {tauriMode && onCheckForUpdates && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-check-updates-button"
                  disabled={
                    updaterStatus === 'checking' ||
                    updaterStatus === 'downloading' ||
                    updaterStatus === 'installing'
                  }
                  onClick={() => onCheckForUpdates()}
                  className="flex w-full items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)] ${
                        updaterStatus === 'checking' ||
                        updaterStatus === 'downloading' ||
                        updaterStatus === 'installing'
                          ? 'animate-spin'
                          : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {updaterStatus === 'checking'
                        ? t.updaterChecking
                        : updaterStatus === 'downloading'
                          ? t.updaterDownloading
                          : updaterStatus === 'installing'
                            ? t.updaterInstalling
                            : t.updaterCheckBtn}
                    </span>
                  </span>
                  {updaterStatus === 'available' && updaterAvailableVersion && (
                    <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-[var(--tp-ok)]">
                      v{updaterAvailableVersion}
                    </span>
                  )}
                  {updaterStatus === 'up-to-date' && (
                    <span className="shrink-0 font-mono text-[10px] text-[var(--tp-text-muted)]">
                      {t.updaterUpToDate}
                    </span>
                  )}
                  {updaterStatus === 'error' && (
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-[var(--tp-danger)]">
                      ERR
                    </span>
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Open File (.pdf / .typ) */}
        <div ref={openFileMenuRef} className="relative">
          {tauriMode ? (
            <>
              <button
                type="button"
                data-testid="open-file-button"
                data-coachmark-group="sys"
                data-coachmark-block="sys-input"
                aria-haspopup="menu"
                aria-expanded={openFileMenuOpen}
                title={t.openFileTooltip}
                aria-label={t.openFileTooltip}
                onClick={onToggleOpenFileMenu}
                className={NEUTRAL_BTN_CLASS}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden min-[860px]:inline">{t.openFileMenuBtn}</span>
                <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
              </button>
              {openFileMenuOpen && (
                <div
                  role="menu"
                  aria-label={t.openFileTooltip}
                  className="absolute top-full left-0 z-30 mt-px w-48 border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] py-1 text-xs text-[var(--tp-text-primary)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onCloseOpenFileMenu();
                      onTriggerPdfPicker();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                    <span>{t.openPdf}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="open-typst-button"
                    onClick={() => {
                      onCloseOpenFileMenu();
                      onPickTypstFile();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--tp-bg-hover)]"
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                    <span>{t.openTypstBtn}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              data-testid="open-file-button"
              data-coachmark-group="sys"
              data-coachmark-block="sys-input"
              onClick={onTriggerPdfPicker}
              title={t.openPdf}
              aria-label={t.openPdf}
              className={NEUTRAL_BTN_CLASS}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden min-[860px]:inline">{t.openFileMenuBtn}</span>
            </button>
          )}
        </div>

        {/* Live Watch / Typst Status Indicator (Only when active or error) */}
        {showTypstBadge && (
          <button
            type="button"
            data-testid="typst-status-badge"
            onClick={onOpenTypstDrawer}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[2px] border px-2 text-[11px] font-semibold transition-colors ${
              typstHasError
                ? 'border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)] hover:bg-[var(--tp-bg-hover)]'
                : typstBuildStatus === 'compiling'
                  ? 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)] hover:bg-[var(--tp-bg-hover)]'
                  : 'border-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-ok)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                typstHasError
                  ? 'bg-[var(--tp-danger-dot)]'
                  : typstBuildStatus === 'compiling'
                    ? 'bg-[var(--tp-warn-dot)]'
                    : 'bg-[var(--tp-ok-dot)]'
              }`}
            />
            <span>
              {typstHasError
                ? t.typstStatusError
                : typstBuildStatus === 'compiling'
                  ? t.typstStatusCompiling
                  : t.liveBadgeLabel}
            </span>
          </button>
        )}

        {!tauriMode && pdfWatchStatus.active && (
          <button
            type="button"
            data-testid="live-watch-indicator"
            title={`${t.stopWatch}: ${pdfWatchStatus.fileName ?? 'PDF'}`}
            aria-label={t.stopWatch}
            onClick={onToggleWatchPdf}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[2px] border border-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] px-2 font-mono text-[11px] font-semibold text-[var(--tp-ok)] transition-colors hover:bg-[var(--tp-bg-hover)]"
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--tp-ok-dot)]" />
            <span>{t.liveBadgeLabel}</span>
          </button>
        )}

        {meta && (
          <span
            title={meta.fileName}
            className="hidden max-w-[160px] truncate font-mono text-[11px] text-[var(--tp-text-muted)] xl:inline-block"
          >
            {meta.fileName}
          </span>
        )}
      </div>

      {/* Center: Slide Navigation & Numeric Counter (Hidden Controls in Standby) */}
      <div className="flex min-w-0 shrink-0 items-center justify-center">
        {meta ? (
          <div
            data-coachmark-group="sys"
            data-coachmark-block="sys-nav"
            aria-label={t.uiGuideSysNav}
            className="flex items-center gap-1"
          >
            <button
              type="button"
              disabled={currentPage <= 1}
              aria-label={t.prevSlideTooltip}
              title={t.prevSlideTooltip}
              onClick={() => onNavigateToSlide(currentPage - 1)}
              className={ICON_BTN_CLASS}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div
              data-testid="slide-counter"
              title={t.jumpInputTooltip}
              className="flex h-7 items-center gap-1 px-1 font-mono text-xs tabular-nums text-[var(--tp-text-primary)]"
            >
              <input
                type="number"
                aria-label={t.ariaJumpToSlide}
                min={1}
                max={meta.numPages}
                value={jumpInputText}
                onChange={(e) => onChangeJumpInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    onCommitSlideJump(jumpInputText);
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                onBlur={() => onCommitSlideJump(jumpInputText)}
                className="w-8 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-1 py-0.5 text-center font-mono text-xs tabular-nums text-[var(--tp-text-primary)] focus:border-[var(--tp-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--tp-accent)]/40 min-[860px]:w-9"
              />
              <span className="text-[var(--tp-text-muted)]">/ {meta.numPages}</span>
              <span className="sr-only">
                {currentPage} / {meta.numPages}
              </span>
            </div>

            <button
              type="button"
              disabled={currentPage >= meta.numPages}
              aria-label={t.nextSlideTooltip}
              title={t.nextSlideTooltip}
              onClick={() => onNavigateToSlide(currentPage + 1)}
              className={ICON_BTN_CLASS}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Right: Coupled Output Routing UI + Utilities */}
      <div className="flex min-w-0 shrink items-center gap-1 whitespace-nowrap min-[860px]:shrink-0 min-[860px]:gap-1.5">
        {/* Coupled Display Routing Group: [DISPLAY ▾ | ↻ | ● Audience / ON AIR] */}
        <div
          data-coachmark-group="sys"
          data-coachmark-block="sys-output"
          aria-label={t.uiGuideSysOutput}
          className="inline-flex h-7 items-center overflow-hidden rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)]"
        >
          {(tauriMode || monitors.length > 0) && (
            <select
              data-testid="monitor-select"
              title={t.monitorSelectTooltip}
              aria-label={t.ariaTargetDisplay}
              value={selectedMonitorIndex !== undefined ? String(selectedMonitorIndex) : ''}
              onChange={(e) => {
                const raw = e.target.value;
                onSelectMonitorIndex(raw === '' ? undefined : Number.parseInt(raw, 10));
              }}
              className="h-full max-w-[76px] truncate bg-transparent px-1.5 text-xs text-[var(--tp-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] min-[860px]:max-w-[116px] min-[860px]:px-2"
            >
              {monitors.length === 0 ? (
                <option value="">{t.defaultDisplay}</option>
              ) : (
                monitors.map((m) => (
                  <option key={m.index} value={m.index}>
                    {m.name} ({m.width}x{m.height}){m.isPrimary ? ` ${t.primaryTag}` : ''}
                  </option>
                ))
              )}
            </select>
          )}

          {(tauriMode || monitors.length > 0 || webScreenDetailsSupported) && (
            <button
              type="button"
              data-testid="refresh-monitors-button"
              aria-label={t.refreshDisplaysAria}
              title={t.refreshDisplaysAria}
              onClick={onRefreshMonitors}
              className="inline-flex h-full w-7 items-center justify-center border-l border-[var(--tp-border-hairline)] text-[var(--tp-text-muted)] transition-colors hover:bg-[var(--tp-bg-hover)] hover:text-[var(--tp-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            title={`${t.launchAudienceWindow} (${t.audienceStatusTooltip})`}
            aria-label={t.launchAudienceWindow}
            onClick={onLaunchAudienceWindow}
            className={`inline-flex h-full items-center gap-1.5 px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] min-[860px]:px-2.5 ${
              tauriMode || monitors.length > 0 || webScreenDetailsSupported
                ? 'border-l border-[var(--tp-border-hairline)]'
                : ''
            } ${
              audienceConnected
                ? 'bg-[var(--tp-bg-elevated)] text-[var(--tp-info)] hover:bg-[var(--tp-bg-hover)]'
                : 'text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
            }`}
          >
            <span
              data-testid="audience-status"
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  audienceConnected ? 'bg-[var(--tp-info-dot)]' : 'bg-[var(--tp-border-strong)]'
                }`}
              />
              <span>{audienceConnected ? t.onAirLabel : t.audienceShortBtn}</span>
              <span className="sr-only">
                {audienceConnected ? t.audienceConnected : t.audienceDisconnected}
              </span>
            </span>
          </button>
        </div>

        {/* Active Guard Compact Indicator (toggled via Master Menu) */}
        {guardEnabled && (
          <button
            type="button"
            data-testid="guard-active-indicator"
            aria-label={t.guardBtn}
            title={t.guardBtn}
            onClick={onToggleMasterMenu}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)] transition-colors hover:bg-[var(--tp-bg-hover)]"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}

        {/* UI Guide Overlay (I) */}
        <button
          type="button"
          data-testid="ui-guide-overlay-toggle"
          data-coachmark-group="sys"
          data-coachmark-block="sys-util"
          aria-label={t.uiGuideBtn}
          title={t.uiGuideBtn}
          aria-pressed={activeModal === 'ui-guide'}
          onClick={onToggleUiGuide}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border font-mono text-xs font-semibold transition-colors ${
            activeModal === 'ui-guide'
              ? 'border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-primary)]'
              : 'border-transparent bg-transparent text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]'
          }`}
        >
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {/* Help Modal (?) */}
        <button
          type="button"
          data-testid="help-button"
          data-coachmark-group="sys"
          data-coachmark-block="sys-util"
          aria-label={t.helpBtn}
          title={t.helpBtn}
          onClick={onToggleHelp}
          className={ICON_BTN_CLASS}
        >
          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {/* Direct Theme & Language Toggles */}
        <button
          type="button"
          data-testid="theme-toggle"
          data-coachmark-group="sys"
          data-coachmark-block="sys-util"
          aria-label={theme === 'dark' ? t.themeToLight : t.themeToDark}
          title={theme === 'dark' ? t.themeToLight : t.themeToDark}
          onClick={onToggleTheme}
          className={ICON_BTN_CLASS}
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          data-testid="locale-toggle"
          data-coachmark-group="sys"
          data-coachmark-block="sys-util"
          aria-label={t.localeToggleTitle}
          title={t.localeToggleTitle}
          onClick={onToggleLocale}
          className="inline-flex h-7 shrink-0 items-center justify-center rounded-[2px] border border-transparent bg-transparent px-1.5 font-mono text-[11px] font-semibold text-[var(--tp-text-primary)] transition-colors hover:bg-[var(--tp-bg-hover)]"
        >
          {locale === 'ja' ? 'JP' : 'EN'}
        </button>
      </div>
    </header>
  );
}
