import { useCallback, useEffect, useRef, useState } from 'react';
import {
  forceCloseApp,
  getLaunchFile,
  isTauriRuntime,
  launchAudienceDisplay,
  listAvailableMonitors,
  onCloseGuardBlocked,
  onOpenLaunchFile,
  selectDefaultAudienceMonitor,
  setCloseGuard,
  supportsWebScreenDetails,
} from '../../../core/platform/DesktopBridge.ts';
import type { LaunchFileRequest, MonitorDescriptor } from '../../../core/platform/types.ts';

let initialLaunchFilePromise: Promise<LaunchFileRequest | null> | null = null;
let initialLaunchFileDelivered = false;

function getCachedInitialLaunchFile(): Promise<LaunchFileRequest | null> {
  if (!initialLaunchFilePromise) {
    initialLaunchFilePromise = getLaunchFile().catch(() => null);
  }
  return initialLaunchFilePromise;
}

/** @internal Reset module-level launch-file cache between unit tests. */
export function resetInitialLaunchFileCacheForTests(): void {
  initialLaunchFilePromise = null;
  initialLaunchFileDelivered = false;
}

export interface UseDesktopPlatformOptions {
  sessionId: string;
  audienceOpenFailedMessage: string;
  onBroadcastSnapshot: () => void;
  onCloseGuardBlockedModal: () => void;
  onPopupBlockedUrl: (url: string | null) => void;
  onErrorMessage: (message: string) => void;
  onLaunchFile: (req: LaunchFileRequest) => Promise<void>;
}

export function useDesktopPlatform({
  sessionId,
  audienceOpenFailedMessage,
  onBroadcastSnapshot,
  onCloseGuardBlockedModal,
  onPopupBlockedUrl,
  onErrorMessage,
  onLaunchFile,
}: UseDesktopPlatformOptions) {
  const [tauriMode] = useState<boolean>(() => isTauriRuntime());
  const [webScreenDetailsSupported] = useState<boolean>(() => supportsWebScreenDetails());
  const [monitors, setMonitors] = useState<MonitorDescriptor[]>([]);
  const [selectedMonitorIndex, setSelectedMonitorIndex] = useState<number | undefined>(undefined);
  const [guardEnabled, setGuardEnabled] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const broadcastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onLaunchFileRef = useRef(onLaunchFile);
  onLaunchFileRef.current = onLaunchFile;
  const onCloseGuardBlockedRef = useRef(onCloseGuardBlockedModal);
  onCloseGuardBlockedRef.current = onCloseGuardBlockedModal;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (broadcastTimerRef.current !== null) {
        clearTimeout(broadcastTimerRef.current);
        broadcastTimerRef.current = null;
      }
      if (tauriMode) {
        void setCloseGuard(false);
      }
    };
  }, [tauriMode]);

  const refreshMonitors = useCallback(async () => {
    const found = await listAvailableMonitors();
    if (!mountedRef.current) return;
    setMonitors(found);
    setSelectedMonitorIndex((prev) => {
      if (prev !== undefined && found.some((m) => m.index === prev)) {
        return prev;
      }
      return selectDefaultAudienceMonitor(found)?.index;
    });
  }, []);

  useEffect(() => {
    void refreshMonitors();
  }, [refreshMonitors]);

  useEffect(() => {
    if (tauriMode) {
      void setCloseGuard(guardEnabled);
    }
    if (!guardEnabled) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [guardEnabled, tauriMode]);

  useEffect(() => {
    if (!tauriMode) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void onCloseGuardBlocked(() => {
      if (active) {
        onCloseGuardBlockedRef.current();
      }
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [tauriMode]);

  useEffect(() => {
    if (!tauriMode) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void (async () => {
      unlisten = await onOpenLaunchFile((req) => {
        if (active) {
          void onLaunchFileRef.current(req);
        }
      });
      if (!active) {
        unlisten();
        return;
      }
      if (initialLaunchFileDelivered) return;
      const req = await getCachedInitialLaunchFile();
      if (!active || !req || initialLaunchFileDelivered) return;
      initialLaunchFileDelivered = true;
      await onLaunchFileRef.current(req);
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  }, [tauriMode]);

  const handleLaunchAudienceWindow = useCallback(async () => {
    const base = window.location.href.split('#')[0] ?? window.location.origin + '/';
    const url = `${base}#/audience?session=${encodeURIComponent(sessionId)}`;
    const result = await launchAudienceDisplay({
      sessionId,
      audienceUrl: url,
      monitorIndex: selectedMonitorIndex,
      fullscreen: isTauriRuntime() && monitors.length > 1,
    });
    if (!mountedRef.current) return;
    if (!result.opened && result.popupBlockedUrl) {
      onPopupBlockedUrl(result.popupBlockedUrl);
    } else if (result.opened) {
      onPopupBlockedUrl(null);
      if (broadcastTimerRef.current !== null) {
        clearTimeout(broadcastTimerRef.current);
      }
      broadcastTimerRef.current = setTimeout(() => {
        broadcastTimerRef.current = null;
        if (mountedRef.current) {
          onBroadcastSnapshot();
        }
      }, 150);
    } else {
      onErrorMessage(audienceOpenFailedMessage);
    }
  }, [
    audienceOpenFailedMessage,
    monitors.length,
    onBroadcastSnapshot,
    onErrorMessage,
    onPopupBlockedUrl,
    selectedMonitorIndex,
    sessionId,
  ]);

  const handleForceCloseApp = useCallback(() => {
    void forceCloseApp();
  }, []);

  return {
    tauriMode,
    webScreenDetailsSupported,
    monitors,
    selectedMonitorIndex,
    setSelectedMonitorIndex,
    guardEnabled,
    setGuardEnabled,
    refreshMonitors,
    handleLaunchAudienceWindow,
    handleForceCloseApp,
  };
}
