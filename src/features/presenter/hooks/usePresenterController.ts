import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../core/i18n/I18nContext.tsx';
import type { SyncBridge } from '../../../core/sync/SyncBridge.ts';
import type { PointerTool, SyncMessage } from '../../../core/sync/types.ts';
import {
  isAnyWindowFullscreen,
  listenWindowFullscreenChanged,
  setCloseGuard,
} from '../../../core/platform/DesktopBridge.ts';
import { useTheme } from '../../../core/theme/ThemeContext.tsx';
import { useAppUpdater } from './useAppUpdater.ts';
import { useAudienceSync, type AudienceRemoteCommand } from './useAudienceSync.ts';
import { useDeckLoader, type DeckLoaderBridge } from './useDeckLoader.ts';
import { useDesktopPlatform } from './useDesktopPlatform.ts';
import { usePaneSplit } from './usePaneSplit.ts';
import { usePresenterShortcuts } from './usePresenterShortcuts.ts';
import { usePresenterUiShell } from './usePresenterUiShell.ts';
import { triggerTextDownload, useSpeakerNotes, type SpeakerNotesTimerBridge } from './useSpeakerNotes.ts';
import { useStageAnnotations } from './useStageAnnotations.ts';
import { useTimerAndRehearsal } from './useTimerAndRehearsal.ts';

export type PresenterCommandSource = 'ui' | 'shortcut' | 'audience-sync' | 'remote';

export type PresenterCommand =
  | { type: 'navigate'; page: number }
  | { type: 'navigateDelta'; delta: number }
  | { type: 'navigateFirst' }
  | { type: 'navigateLast' }
  | { type: 'toggleCurtain'; mode: 'black' | 'white' }
  | { type: 'toggleFreeze' }
  | { type: 'toggleTool'; tool: PointerTool }
  | { type: 'toggleZoomMode' }
  | { type: 'resetZoom' }
  | { type: 'clearStageOverlay' }
  | { type: 'clearInk' }
  | { type: 'toggleInkVisibility' }
  | { type: 'adjustSpotlightRadius'; delta: number }
  | { type: 'adjustPenSize'; delta: number }
  | { type: 'openStatsModal' };

function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem('typst-presenter-session-id');
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = `sess-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('typst-presenter-session-id', created);
    return created;
  } catch {
    return 'default';
  }
}

export function usePresenterController() {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const [sessionId] = useState<string>(() => getOrCreateSessionId());

  const syncBridgeRef = useRef<SyncBridge | null>(null);
  const deckBridgeRef = useRef<DeckLoaderBridge | null>(null);
  const tauriModeRef = useRef<boolean>(false);

  const postSync = useCallback((msg: SyncMessage) => {
    syncBridgeRef.current?.post(msg);
  }, []);

  const ui = usePresenterUiShell();
  const paneSplit = usePaneSplit();
  const deck = useDeckLoader(deckBridgeRef);

  const closeLaserMenu = useCallback(() => {
    ui.setLaserMenuAnchor(null);
  }, [ui.setLaserMenuAnchor]);

  const closeReadingTimePopover = useCallback(() => {
    ui.setReadingTimeAnchor(null);
  }, [ui.setReadingTimeAnchor]);

  const stage = useStageAnnotations({
    currentPage: deck.currentPage,
    hasMeta: Boolean(deck.meta),
    postSync,
    onCloseLaserMenu: closeLaserMenu,
  });

  const timerBridgeRef = useRef<SpeakerNotesTimerBridge>({
    applyCountdownMinutes: () => {},
    applyLastMinutesWarning: () => {},
    countdownMinutes: 15,
    lastMinutesWarning: 3,
  });

  const notes = useSpeakerNotes({
    locale,
    t,
    meta: deck.meta,
    currentPage: deck.currentPage,
    timerBridgeRef,
    tauriModeRef,
    fsAccessSupported: deck.fsAccessSupported,
    setQrOverlay: stage.setQrOverlay,
    setInfoMessage: ui.setInfoMessage,
    setErrorMessage: ui.setErrorMessage,
    onCloseReadingTimePopover: closeReadingTimePopover,
  });

  const timer = useTimerAndRehearsal({
    currentPage: deck.currentPage,
    numPages: deck.meta?.numPages ?? 0,
    currentSlideTargetSeconds: notes.currentSlideEntry?.targetSeconds,
    targetSecondsByPage: notes.targetSecondsByPage,
    statsModalOpen: ui.activeModal === 'stats',
    onGlobalTargetSecondsChange: notes.updateGlobalTargetSeconds,
  });

  timerBridgeRef.current = {
    applyCountdownMinutes: timer.applyCountdownMinutes,
    applyLastMinutesWarning: timer.applyLastMinutesWarning,
    countdownMinutes: timer.countdownMinutes,
    lastMinutesWarning: timer.lastMinutesWarning,
  };

  const handleOpenStatsModal = useCallback(() => {
    timer.refreshNowTick();
    ui.setActiveModal((prev) => (prev === 'stats' ? 'none' : 'stats'));
  }, [timer.refreshNowTick, ui.setActiveModal]);

  const dispatchCommand = useCallback(
    (cmd: PresenterCommand, source: PresenterCommandSource = 'ui') => {
      switch (cmd.type) {
        case 'navigate':
          deck.navigateToSlide(cmd.page);
          break;
        case 'navigateDelta':
          if (source === 'audience-sync') {
            deck.navigateRemoteDelta(cmd.delta);
          } else {
            deck.navigateToSlide(deck.currentPage + cmd.delta);
          }
          break;
        case 'navigateFirst':
          if (source === 'audience-sync') {
            deck.navigateRemoteEdge('first');
          } else {
            deck.navigateToSlide(1);
          }
          break;
        case 'navigateLast':
          if (source === 'audience-sync') {
            deck.navigateRemoteEdge('last');
          } else if (deck.meta) {
            deck.navigateToSlide(deck.meta.numPages);
          }
          break;
        case 'toggleCurtain':
          stage.handleToggleCurtain(cmd.mode);
          break;
        case 'toggleFreeze':
          stage.handleToggleFreeze();
          break;
        case 'toggleTool':
          stage.handleToggleTool(cmd.tool);
          break;
        case 'toggleZoomMode':
          stage.handleToggleZoomMode();
          break;
        case 'resetZoom':
          stage.handleResetZoom();
          break;
        case 'clearStageOverlay':
          stage.handleClearStageOverlay();
          break;
        case 'clearInk':
          stage.handleClearInk();
          break;
        case 'toggleInkVisibility':
          stage.handleToggleInkVisibility();
          break;
        case 'adjustSpotlightRadius':
          stage.handleAdjustSpotlightRadius(cmd.delta);
          break;
        case 'adjustPenSize':
          stage.handleAdjustPenSize(cmd.delta);
          break;
        case 'openStatsModal':
          handleOpenStatsModal();
          break;
      }
    },
    [
      deck.navigateToSlide,
      deck.navigateRemoteDelta,
      deck.navigateRemoteEdge,
      deck.currentPage,
      deck.meta,
      stage.handleToggleCurtain,
      stage.handleToggleFreeze,
      stage.handleToggleTool,
      stage.handleToggleZoomMode,
      stage.handleResetZoom,
      stage.handleClearStageOverlay,
      stage.handleClearInk,
      stage.handleToggleInkVisibility,
      stage.handleAdjustSpotlightRadius,
      stage.handleAdjustPenSize,
      handleOpenStatsModal,
    ],
  );

  const handleRemoteCommand = useCallback(
    (cmd: AudienceRemoteCommand) => {
      dispatchCommand(cmd, 'audience-sync');
    },
    [dispatchCommand],
  );

  const sync = useAudienceSync({
    sessionId,
    syncBridgeRef,
    snapshot: {
      meta: deck.meta,
      currentPage: deck.currentPage,
      cropMode: deck.cropMode,
      swapSplitHalves: deck.swapSplitHalves,
      curtainMode: stage.curtainMode,
      frozen: stage.frozen,
      strokesByPage: stage.strokesByPage,
      inkVisible: stage.inkVisible,
      pointerTool: stage.pointerTool,
      laserColor: stage.laserColor,
      laserPoint: stage.laserPointRef.current,
      spotlightPoint: stage.spotlightPointRef.current,
      laserPointRef: stage.laserPointRef,
      spotlightPointRef: stage.spotlightPointRef,
      spotlightRadius: stage.spotlightRadius,
      zoomState: stage.zoomState,
      qrOverlay: stage.qrOverlay,
      audienceProgressBar: stage.audienceProgressBar,
    },
    onRemoteCommand: handleRemoteCommand,
  });

  const desktop = useDesktopPlatform({
    sessionId,
    audienceOpenFailedMessage: t.msgAudienceOpenFailed,
    onBroadcastSnapshot: sync.broadcastStateSnapshot,
    onCloseGuardBlockedModal: () => ui.setCloseGuardModalOpen(true),
    onPopupBlockedUrl: ui.setPopupBlockedUrl,
    onErrorMessage: ui.setErrorMessage,
    onLaunchFile: deck.handleLaunchFileRequest,
  });

  tauriModeRef.current = desktop.tauriMode;

  const [domFullscreen, setDomFullscreen] = useState<boolean>(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  const [nativeFullscreen, setNativeFullscreen] = useState<boolean>(false);
  const isFullscreen = domFullscreen || nativeFullscreen;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFullscreenChange = () => {
      setDomFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!desktop.tauriMode) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    const refreshNativeFullscreen = () => {
      void isAnyWindowFullscreen().then((fs) => {
        if (active) {
          setNativeFullscreen(fs);
        }
      });
    };

    refreshNativeFullscreen();

    void listenWindowFullscreenChanged((fs) => {
      if (active) {
        setNativeFullscreen(fs);
      }
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    window.addEventListener('resize', refreshNativeFullscreen);
    window.addEventListener('focus', refreshNativeFullscreen);

    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener('resize', refreshNativeFullscreen);
      window.removeEventListener('focus', refreshNativeFullscreen);
    };
  }, [desktop.tauriMode]);

  const guardEnabledRef = useRef<boolean>(desktop.guardEnabled);
  guardEnabledRef.current = desktop.guardEnabled;
  const preRelaunchGuardRef = useRef<boolean>(false);

  const handleBeforeUpdaterRelaunch = useCallback(async () => {
    preRelaunchGuardRef.current = guardEnabledRef.current;
    desktop.setGuardEnabled(false);
    await Promise.allSettled([
      setCloseGuard(false),
      deck.typstLive.stopWatch(),
    ]);
  }, [desktop.setGuardEnabled, deck.typstLive.stopWatch]);

  const handleUpdaterRelaunchFailed = useCallback(async () => {
    const prev = preRelaunchGuardRef.current;
    desktop.setGuardEnabled(prev);
    await setCloseGuard(prev);
  }, [desktop.setGuardEnabled]);

  const updater = useAppUpdater({
    timerRunning: timer.timerRunning,
    audienceConnected: sync.audienceConnected,
    isFullscreen,
    onBeforeRelaunch: handleBeforeUpdaterRelaunch,
    onRelaunchFailed: handleUpdaterRelaunchFailed,
  });

  deckBridgeRef.current = {
    t,
    frozen: stage.frozen,
    strokesByPage: stage.strokesByPage,
    shareNotesByPageLabel: notes.shareNotesByPageLabel,
    notesBundleRef: notes.notesBundleRef,
    postSync,
    broadcastStateSnapshot: sync.broadcastStateSnapshot,
    restoreTimerPrefs: timer.restoreTimerPrefs,
    restoreAnnotationPrefs: stage.restoreAnnotationPrefs,
    restoreNotesPrefs: notes.restoreNotesPrefs,
    restorePaneSplitRatio: paneSplit.restorePaneSplitRatio,
    applyCountdownMinutes: timer.applyCountdownMinutes,
    applyLastMinutesWarning: timer.applyLastMinutesWarning,
    resetTimer: timer.resetTimer,
    onNavigateSlideTimer: timer.onNavigateSlideTimer,
    recordRemotePageChange: timer.recordRemotePageChange,
    resetRehearsalTracker: timer.resetRehearsalTracker,
    resetZoomLocal: stage.resetZoomLocal,
    handleResetZoom: stage.handleResetZoom,
    setStrokesByPage: stage.setStrokesByPage,
    setQrOverlay: stage.setQrOverlay,
    setNotesBundle: notes.setNotesBundle,
    setNoteFontSizePx: notes.setNoteFontSizePx,
    setIsEditingNotes: notes.setIsEditingNotes,
    clearLinkedNotesSource: notes.clearLinkedNotesSource,
    applySidecarContent: notes.applySidecarContent,
    handleSidecarFile: notes.handleSidecarFile,
    setExportMenuOpen: ui.setExportMenuOpen,
    closeAllModals: () => ui.setActiveModal('none'),
    setInfoMessage: ui.setInfoMessage,
    setErrorMessage: ui.setErrorMessage,
  };

  const onShortcutNavigate = useCallback(
    (page: number) => dispatchCommand({ type: 'navigate', page }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutOpenStats = useCallback(
    () => dispatchCommand({ type: 'openStatsModal' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutToggleCurtain = useCallback(
    (mode: 'black' | 'white') => dispatchCommand({ type: 'toggleCurtain', mode }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutToggleFreeze = useCallback(
    () => dispatchCommand({ type: 'toggleFreeze' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutToggleTool = useCallback(
    (tool: PointerTool) => dispatchCommand({ type: 'toggleTool', tool }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutToggleZoomMode = useCallback(
    () => dispatchCommand({ type: 'toggleZoomMode' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutResetZoom = useCallback(
    () => dispatchCommand({ type: 'resetZoom' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutClearStageOverlay = useCallback(
    () => dispatchCommand({ type: 'clearStageOverlay' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutClearInk = useCallback(
    () => dispatchCommand({ type: 'clearInk' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutToggleInkVisibility = useCallback(
    () => dispatchCommand({ type: 'toggleInkVisibility' }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutAdjustSpotlightRadius = useCallback(
    (delta: number) => dispatchCommand({ type: 'adjustSpotlightRadius', delta }, 'shortcut'),
    [dispatchCommand],
  );
  const onShortcutAdjustPenSize = useCallback(
    (delta: number) => dispatchCommand({ type: 'adjustPenSize', delta }, 'shortcut'),
    [dispatchCommand],
  );
  const onCloseCloseGuardModal = useCallback(
    () => ui.setCloseGuardModalOpen(false),
    [ui.setCloseGuardModalOpen],
  );
  const onCloseTypstDrawer = useCallback(
    () => deck.typstLive.setDrawerOpen(false),
    [deck.typstLive.setDrawerOpen],
  );

  // Focus-safe global keyboard shortcuts routed through PresenterCommandDispatcher
  usePresenterShortcuts({
    numPages: deck.meta?.numPages ?? null,
    currentPage: deck.currentPage,
    isEditingNotes: notes.isEditingNotes,
    activeModal: ui.activeModal,
    typstDrawerOpen: deck.typstLive.drawerOpen,
    onCloseTypstDrawer,
    closeGuardModalOpen: ui.closeGuardModalOpen,
    onCloseCloseGuardModal,
    curtainMode: stage.curtainMode,
    pointerTool: stage.pointerTool,
    zoomMode: stage.zoomMode,
    zoomScale: stage.zoomState.scale,
    onNavigateToSlide: onShortcutNavigate,
    onSaveNotesEditor: notes.saveNotesEditor,
    onSetActiveModal: ui.setActiveModal,
    onSetHelpInitialTab: ui.setHelpInitialTab,
    onOpenStatsModal: onShortcutOpenStats,
    onOpenNotesEditor: notes.openNotesEditor,
    onToggleCurtain: onShortcutToggleCurtain,
    onToggleFreeze: onShortcutToggleFreeze,
    onToggleTool: onShortcutToggleTool,
    onToggleZoomMode: onShortcutToggleZoomMode,
    onResetZoom: onShortcutResetZoom,
    onClearStageOverlay: onShortcutClearStageOverlay,
    onClearInk: onShortcutClearInk,
    onToggleInkVisibility: onShortcutToggleInkVisibility,
    onAdjustSpotlightRadius: onShortcutAdjustSpotlightRadius,
    onAdjustPenSize: onShortcutAdjustPenSize,
  });

  const handleToggleLaserColorMenu = useCallback(() => {
    if (ui.laserMenuAnchor) {
      ui.setLaserMenuAnchor(null);
      return;
    }
    const rect = ui.laserMenuBtnRef.current?.getBoundingClientRect();
    if (rect) {
      ui.setLaserMenuAnchor({
        top: Math.max(8, Math.round(rect.top - 36)),
        left: Math.max(8, Math.round(rect.left - 32)),
      });
    }
  }, [ui.laserMenuAnchor, ui.setLaserMenuAnchor, ui.laserMenuBtnRef]);

  const handleToggleReadingTimePopover = useCallback(() => {
    if (ui.readingTimeAnchor) {
      ui.setReadingTimeAnchor(null);
      return;
    }
    const rect = ui.readingTimeBtnRef.current?.getBoundingClientRect();
    if (rect) {
      ui.setReadingTimeAnchor({
        top: Math.round(rect.bottom + 6),
        left: Math.round(rect.left),
        triggerTop: Math.round(rect.top),
        triggerRight: Math.round(rect.right),
      });
    }
  }, [ui.readingTimeAnchor, ui.setReadingTimeAnchor, ui.readingTimeBtnRef]);

  return {
    locale,
    toggleLocale,
    t,
    theme,
    toggleTheme,
    ui,
    paneSplit,
    deck,
    stage,
    notes,
    timer,
    sync,
    desktop,
    updater,
    dispatchCommand,
    handleOpenStatsModal,
    handleToggleLaserColorMenu,
    handleToggleReadingTimePopover,
    triggerTextDownload,
  };
}
