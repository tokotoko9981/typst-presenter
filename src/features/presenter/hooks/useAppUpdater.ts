import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkForAppUpdate,
  isTauriRuntime,
  relaunchApp,
  type AppUpdateHandle,
} from '../../../core/platform/DesktopBridge.ts';
import {
  evaluateUpdateSafety,
  type UpdateBlockReason,
} from '../../../core/platform/updaterSafety.ts';

export type AppUpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'installing'
  | 'error';

export const DISMISSED_UPDATE_VERSION_KEY = 'tp-dismissed-update-version';

export interface UseAppUpdaterOptions {
  timerRunning: boolean;
  audienceConnected: boolean;
  isFullscreen: boolean;
  onBeforeRelaunch?: () => Promise<void> | void;
  startupDelayMs?: number;
  checkImpl?: () => Promise<AppUpdateHandle | null>;
  relaunchImpl?: () => Promise<void>;
}

function readDismissedVersion(): string | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(DISMISSED_UPDATE_VERSION_KEY)
      : null;
  } catch {
    return null;
  }
}

function writeDismissedVersion(version: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DISMISSED_UPDATE_VERSION_KEY, version);
    }
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

export function useAppUpdater({
  timerRunning,
  audienceConnected,
  isFullscreen,
  onBeforeRelaunch,
  startupDelayMs = 3000,
  checkImpl = checkForAppUpdate,
  relaunchImpl = relaunchApp,
}: UseAppUpdaterOptions) {
  const [status, setStatus] = useState<AppUpdaterStatus>('idle');
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateHandle | null>(null);
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockedReasons, setBlockedReasons] = useState<UpdateBlockReason[]>([]);
  const [dismissed, setDismissed] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const safetyRef = useRef({ timerRunning, audienceConnected, isFullscreen });
  safetyRef.current = { timerRunning, audienceConnected, isFullscreen };
  const onBeforeRelaunchRef = useRef(onBeforeRelaunch);
  onBeforeRelaunchRef.current = onBeforeRelaunch;
  const checkImplRef = useRef(checkImpl);
  checkImplRef.current = checkImpl;
  const relaunchImplRef = useRef(relaunchImpl);
  relaunchImplRef.current = relaunchImpl;
  const availableUpdateRef = useRef<AppUpdateHandle | null>(availableUpdate);
  availableUpdateRef.current = availableUpdate;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Silent startup check (desktop only, skipped if presenting/connected/fullscreen)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) return;
      const safety = evaluateUpdateSafety(safetyRef.current);
      if (!safety.safe) return;

      void (async () => {
        try {
          const found = await checkImplRef.current();
          if (!mountedRef.current || !found) return;
          const previouslyDismissed = readDismissedVersion();
          setAvailableUpdate(found);
          setStatus('available');
          setDismissed(previouslyDismissed === found.version);
        } catch {
          // Startup checks fail silently (offline or signing key not yet configured)
        }
      })();
    }, startupDelayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [startupDelayMs]);

  const checkForUpdates = useCallback(async () => {
    if (!isTauriRuntime()) return null;
    setStatus('checking');
    setErrorMessage(null);
    setBlockedReasons([]);
    setDismissed(false);

    try {
      const found = await checkImplRef.current();
      if (!mountedRef.current) return null;
      if (found) {
        setAvailableUpdate(found);
        setStatus('available');
        return found;
      }
      setAvailableUpdate(null);
      setStatus('up-to-date');
      return null;
    } catch (err) {
      if (!mountedRef.current) return null;
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, []);

  const installAndRestart = useCallback(async () => {
    const update = availableUpdateRef.current;
    if (!update || !isTauriRuntime()) return false;

    const safety = evaluateUpdateSafety(safetyRef.current);
    if (!safety.safe) {
      setBlockedReasons(safety.reasons);
      return false;
    }

    setBlockedReasons([]);
    setErrorMessage(null);
    setStatus('downloading');
    setProgressPercent(0);

    let totalBytes = 0;
    let downloadedBytes = 0;

    try {
      await update.downloadAndInstall((progress) => {
        if (!mountedRef.current) return;
        if (progress.event === 'Started') {
          totalBytes = progress.contentLength ?? 0;
          downloadedBytes = 0;
          setProgressPercent(totalBytes > 0 ? 0 : null);
        } else if (progress.event === 'Progress') {
          downloadedBytes += progress.chunkLength ?? 0;
          if (totalBytes > 0) {
            setProgressPercent(Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)));
          }
        } else if (progress.event === 'Finished') {
          setProgressPercent(100);
        }
      });

      if (!mountedRef.current) return false;
      setStatus('installing');

      // Disable CloseGuardState & stop Typst file watch BEFORE relaunching so CloseRequested never blocks restart.
      await onBeforeRelaunchRef.current?.();
      await relaunchImplRef.current();
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, []);

  const dismissBanner = useCallback(() => {
    const ver = availableUpdateRef.current?.version;
    if (ver) {
      writeDismissedVersion(ver);
    }
    setDismissed(true);
  }, []);

  const safety = evaluateUpdateSafety({ timerRunning, audienceConnected, isFullscreen });

  return {
    status,
    availableUpdate,
    progressPercent,
    errorMessage,
    blockedReasons,
    dismissed,
    canInstallNow: safety.safe,
    safetyReasons: safety.reasons,
    checkForUpdates,
    installAndRestart,
    dismissBanner,
  };
}
