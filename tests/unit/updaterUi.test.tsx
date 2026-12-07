// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { AppUpdateHandle } from '../../src/core/platform/DesktopBridge.ts';
import { MasterBar, type MasterBarProps } from '../../src/features/presenter/components/MasterBar.tsx';
import {
  PresenterNotifications,
  type PresenterNotificationsProps,
} from '../../src/features/presenter/components/PresenterNotifications.tsx';
import { HelpModal } from '../../src/features/presenter/HelpModal.tsx';
import type { AppUpdaterController } from '../../src/features/presenter/hooks/useAppUpdater.ts';

function createUpdaterMock(overrides: Partial<AppUpdaterController> = {}): AppUpdaterController {
  return {
    status: 'idle',
    availableUpdate: null,
    progressPercent: null,
    errorMessage: null,
    blockedReasons: [],
    dismissed: false,
    canInstallNow: true,
    safetyReasons: [],
    checkForUpdates: vi.fn(async () => null),
    installAndRestart: vi.fn(async () => true),
    dismissBanner: vi.fn(),
    ...overrides,
  };
}

function createFakeUpdateHandle(version = '0.7.0'): AppUpdateHandle {
  return {
    currentVersion: '0.6.3',
    version,
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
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

function renderMasterBar(overrides: Partial<MasterBarProps> = {}) {
  const props: MasterBarProps = {
    t: TRANSLATIONS.en,
    locale: 'en',
    theme: 'dark',
    meta: null,
    currentPage: 1,
    jumpInputText: '1',
    cropMode: 'full',
    audienceProgressBar: true,
    tauriMode: false,
    fsAccessSupported: false,
    webScreenDetailsSupported: false,
    pdfWatchStatus: { active: false, fileName: null, lastUpdatedAt: null, reloadCount: 0, error: null },
    typstWatchedPath: null,
    typstBuildStatus: 'idle',
    typstCliUnavailable: false,
    monitors: [],
    selectedMonitorIndex: undefined,
    audienceConnected: false,
    guardEnabled: false,
    activeModal: 'none',
    masterMenuOpen: true,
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

afterEach(() => {
  cleanup();
});

describe('PresenterNotifications updater banner', () => {
  it('does not render updater banner when idle, checking, up-to-date, or dismissed', () => {
    const { rerender } = renderNotifications({ updater: createUpdaterMock({ status: 'idle' }) });
    expect(screen.queryByTestId('updater-banner')).not.toBeInTheDocument();

    rerender(
      <PresenterNotifications
        t={TRANSLATIONS.en}
        errorMessage={null}
        infoMessage={null}
        popupBlockedUrl={null}
        showSplitSuggestionBanner={false}
        onDismissError={vi.fn()}
        onDismissInfo={vi.fn()}
        onDismissPopupBlocked={vi.fn()}
        onApplySplitHorizontal={vi.fn()}
        onDismissSplitSuggestion={vi.fn()}
        updater={createUpdaterMock({ status: 'checking' })}
      />,
    );
    expect(screen.queryByTestId('updater-banner')).not.toBeInTheDocument();

    rerender(
      <PresenterNotifications
        t={TRANSLATIONS.en}
        errorMessage={null}
        infoMessage={null}
        popupBlockedUrl={null}
        showSplitSuggestionBanner={false}
        onDismissError={vi.fn()}
        onDismissInfo={vi.fn()}
        onDismissPopupBlocked={vi.fn()}
        onApplySplitHorizontal={vi.fn()}
        onDismissSplitSuggestion={vi.fn()}
        updater={createUpdaterMock({ status: 'up-to-date' })}
      />,
    );
    expect(screen.queryByTestId('updater-banner')).not.toBeInTheDocument();

    rerender(
      <PresenterNotifications
        t={TRANSLATIONS.en}
        errorMessage={null}
        infoMessage={null}
        popupBlockedUrl={null}
        showSplitSuggestionBanner={false}
        onDismissError={vi.fn()}
        onDismissInfo={vi.fn()}
        onDismissPopupBlocked={vi.fn()}
        onApplySplitHorizontal={vi.fn()}
        onDismissSplitSuggestion={vi.fn()}
        updater={createUpdaterMock({
          status: 'available',
          availableUpdate: createFakeUpdateHandle('0.7.0'),
          dismissed: true,
        })}
      />,
    );
    expect(screen.queryByTestId('updater-banner')).not.toBeInTheDocument();
  });

  it('renders available update banner with manual install and dismiss actions', () => {
    const updater = createUpdaterMock({
      status: 'available',
      availableUpdate: createFakeUpdateHandle('0.7.0'),
      canInstallNow: true,
    });
    renderNotifications({ updater });

    const banner = screen.getByTestId('updater-banner');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent('v0.7.0');

    const installBtn = screen.getByTestId('updater-install-button');
    expect(installBtn).toBeEnabled();
    fireEvent.click(installBtn);
    expect(updater.installAndRestart).toHaveBeenCalledTimes(1);

    const dismissBtn = screen.getByTestId('updater-dismiss-button');
    fireEvent.click(dismissBtn);
    expect(updater.dismissBanner).toHaveBeenCalledTimes(1);
  });

  it('disables install button and displays block reasons while presenting', () => {
    const updater = createUpdaterMock({
      status: 'available',
      availableUpdate: createFakeUpdateHandle('0.7.0'),
      canInstallNow: false,
      safetyReasons: ['timer-running', 'audience-connected'],
    });
    renderNotifications({ updater });

    expect(screen.getByTestId('updater-install-button')).toBeDisabled();
    const reasonEl = screen.getByTestId('updater-blocked-reason');
    expect(reasonEl).toHaveTextContent(TRANSLATIONS.en.updaterBlockTimerRunning);
    expect(reasonEl).toHaveTextContent(TRANSLATIONS.en.updaterBlockAudienceConnected);
  });

  it('clears block warning once presentation ends even if stale blockedReasons exist', () => {
    const updater = createUpdaterMock({
      status: 'available',
      availableUpdate: createFakeUpdateHandle('0.7.0'),
      canInstallNow: true,
      safetyReasons: [],
      blockedReasons: ['timer-running'],
    });
    renderNotifications({ updater });

    expect(screen.getByTestId('updater-install-button')).toBeEnabled();
    expect(screen.queryByTestId('updater-blocked-reason')).not.toBeInTheDocument();
  });

  it('renders indeterminate progress bar when downloading with unknown content length', () => {
    renderNotifications({
      updater: createUpdaterMock({
        status: 'downloading',
        availableUpdate: createFakeUpdateHandle('0.7.0'),
        progressPercent: null,
      }),
    });

    expect(screen.getByTestId('updater-progress-indeterminate')).toBeInTheDocument();
    expect(screen.queryByTestId('updater-progress-bar')).not.toBeInTheDocument();
  });

  it('renders download progress percentage and installing state', () => {
    const { rerender } = renderNotifications({
      updater: createUpdaterMock({
        status: 'downloading',
        availableUpdate: createFakeUpdateHandle('0.7.0'),
        progressPercent: 42,
      }),
    });

    expect(screen.getByTestId('updater-banner')).toHaveTextContent('42%');
    expect(screen.queryByTestId('updater-dismiss-button')).not.toBeInTheDocument();

    rerender(
      <PresenterNotifications
        t={TRANSLATIONS.ja}
        errorMessage={null}
        infoMessage={null}
        popupBlockedUrl={null}
        showSplitSuggestionBanner={false}
        onDismissError={vi.fn()}
        onDismissInfo={vi.fn()}
        onDismissPopupBlocked={vi.fn()}
        onApplySplitHorizontal={vi.fn()}
        onDismissSplitSuggestion={vi.fn()}
        updater={createUpdaterMock({
          status: 'installing',
          availableUpdate: createFakeUpdateHandle('0.7.0'),
          progressPercent: 100,
        })}
      />,
    );
    expect(screen.getByTestId('updater-banner')).toHaveTextContent(TRANSLATIONS.ja.updaterInstalling);
  });

  it('renders error banner with retry and dismiss actions', () => {
    const updater = createUpdaterMock({
      status: 'error',
      errorMessage: 'Network timeout',
    });
    renderNotifications({ updater });

    expect(screen.getByTestId('updater-banner')).toHaveTextContent('Network timeout');
    fireEvent.click(screen.getByTestId('updater-retry-button'));
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('updater-dismiss-button'));
    expect(updater.dismissBanner).toHaveBeenCalledTimes(1);
  });
});

describe('MasterBar desktop updater menu item', () => {
  it('hides manual update check item in web runtime (tauriMode=false)', () => {
    renderMasterBar({
      tauriMode: false,
      updaterStatus: 'idle',
      onCheckForUpdates: vi.fn(),
    });
    expect(screen.queryByTestId('menu-check-updates-button')).not.toBeInTheDocument();
  });

  it('shows manual update check item in Tauri runtime and triggers checkForUpdates', () => {
    const onCheckForUpdates = vi.fn();
    renderMasterBar({
      tauriMode: true,
      updaterStatus: 'available',
      updaterAvailableVersion: '0.7.0',
      onCheckForUpdates,
    });

    const btn = screen.getByTestId('menu-check-updates-button');
    expect(btn).toBeEnabled();
    expect(btn).toHaveTextContent('v0.7.0');
    fireEvent.click(btn);
    expect(onCheckForUpdates).toHaveBeenCalledTimes(1);
  });

  it('disables menu check button while checking', () => {
    renderMasterBar({
      tauriMode: true,
      updaterStatus: 'checking',
      onCheckForUpdates: vi.fn(),
    });
    expect(screen.getByTestId('menu-check-updates-button')).toBeDisabled();
  });
});

describe('HelpModal desktop updater footer', () => {
  it('hides updater footer in web runtime (tauriMode=false)', () => {
    render(
      <I18nProvider>
        <HelpModal onClose={vi.fn()} tauriMode={false} updater={createUpdaterMock()} />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('help-updater-section')).not.toBeInTheDocument();
  });

  it('shows updater footer in Tauri runtime with check and blocked install states', () => {
    const updater = createUpdaterMock({
      status: 'available',
      availableUpdate: createFakeUpdateHandle('0.7.0'),
      canInstallNow: false,
      safetyReasons: ['fullscreen'],
    });
    render(
      <I18nProvider>
        <HelpModal onClose={vi.fn()} tauriMode={true} updater={updater} />
      </I18nProvider>,
    );

    const section = screen.getByTestId('help-updater-section');
    expect(section).toBeInTheDocument();
    expect(section).toHaveTextContent('v0.7.0');
    expect(screen.getByTestId('help-install-update-button')).toBeDisabled();

    fireEvent.click(screen.getByTestId('help-check-updates-button'));
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});
