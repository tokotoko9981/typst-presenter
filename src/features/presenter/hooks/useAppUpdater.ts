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
  onRelaunchFailed?: () => Promise<void> | void;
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
  onRelaunchFailed,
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
  const checkingRef = useRef(false);
  const checkSeqRef = useRef(0);
  const installingRef = useRef(false);
  const manualInteractedRef = useRef(false);
  const downloadedHandleRef = useRef<AppUpdateHandle | null>(null);
  const installedHandleRef = useRef<AppUpdateHandle | null>(null);
  const dismissedVersionRef = useRef<string | null>(readDismissedVersion());
  const statusRef = useRef<AppUpdaterStatus>(status);
  statusRef.current = status;
  const safetyRef = useRef({ timerRunning, audienceConnected, isFullscreen });
  safetyRef.current = { timerRunning, audienceConnected, isFullscreen };
  const onBeforeRelaunchRef = useRef(onBeforeRelaunch);
  onBeforeRelaunchRef.current = onBeforeRelaunch;
  const onRelaunchFailedRef = useRef(onRelaunchFailed);
  onRelaunchFailedRef.current = onRelaunchFailed;
  const checkImplRef = useRef(checkImpl);
  checkImplRef.current = checkImpl;
  const relaunchImplRef = useRef(relaunchImpl);
  relaunchImplRef.current = relaunchImpl;
  const availableUpdateRef = useRef<AppUpdateHandle | null>(availableUpdate);
  availableUpdateRef.current = availableUpdate;

  const replaceAvailableUpdate = useCallback((next: AppUpdateHandle | null) => {
    const prev = availableUpdateRef.current;
    if (prev && prev !== next) {
      if (downloadedHandleRef.current === prev) {
        downloadedHandleRef.current = null;
      }
      if (installedHandleRef.current === prev) {
        installedHandleRef.current = null;
      } else {
        void prev.close?.().catch(() => {});
      }
    }
    if (!next) {
      downloadedHandleRef.current = null;
      installedHandleRef.current = null;
    }
    availableUpdateRef.current = next;
    setAvailableUpdate(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!installingRef.current) {
        const current = availableUpdateRef.current;
        if (current && installedHandleRef.current !== current) {
          void current.close?.().catch(() => {});
        }
      }
    };
  }, []);

  // Silent startup check (desktop only, skipped if presenting/connected/fullscreen or manual check started)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      if (!mountedRef.current || manualInteractedRef.current || checkingRef.current || installingRef.current) {
        return;
      }
      const safety = evaluateUpdateSafety(safetyRef.current);
      if (!safety.safe) return;

      const seq = ++checkSeqRef.current;
      void (async () => {
        try {
          const found = await checkImplRef.current();
          if (!mountedRef.current || manualInteractedRef.current || seq !== checkSeqRef.current) {
            void found?.close?.().catch(() => {});
            return;
          }
          if (!found) return;
          const previouslyDismissed = readDismissedVersion() ?? dismissedVersionRef.current;
          replaceAvailableUpdate(found);
          statusRef.current = 'available';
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
  }, [startupDelayMs, replaceAvailableUpdate]);

  const checkForUpdates = useCallback(async () => {
    if (!isTauriRuntime() || installingRef.current || checkingRef.current) return null;
    checkingRef.current = true;
    manualInteractedRef.current = true;
    const seq = ++checkSeqRef.current;
    statusRef.current = 'checking';
    setStatus('checking');
    setErrorMessage(null);
    setBlockedReasons([]);
    setDismissed(false);

    try {
      const found = await checkImplRef.current();
      if (!mountedRef.current || seq !== checkSeqRef.current) {
        void found?.close?.().catch(() => {});
        return null;
      }
      if (found) {
        replaceAvailableUpdate(found);
        statusRef.current = 'available';
        setStatus('available');
        return found;
      }
      replaceAvailableUpdate(null);
      statusRef.current = 'up-to-date';
      setStatus('up-to-date');
      return null;
    } catch (err) {
      if (!mountedRef.current || seq !== checkSeqRef.current) return null;
      statusRef.current = 'error';
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      checkingRef.current = false;
    }
  }, [replaceAvailableUpdate]);

  const installAndRestart = useCallback(async () => {
    const update = availableUpdateRef.current;
    if (!update || !isTauriRuntime() || installingRef.current || checkingRef.current) return false;

    const initialSafety = evaluateUpdateSafety(safetyRef.current);
    if (!initialSafety.safe) {
      setBlockedReasons(initialSafety.reasons);
      return false;
    }

    installingRef.current = true;
    manualInteractedRef.current = true;
    checkSeqRef.current += 1;
    setBlockedReasons([]);
    setErrorMessage(null);

    let beforeRelaunchRan = false;

    try {
      if (installedHandleRef.current !== update && downloadedHandleRef.current !== update) {
        statusRef.current = 'downloading';
        setStatus('downloading');
        setProgressPercent(0);

        let totalBytes = 0;
        let downloadedBytes = 0;

        await update.download((progress) => {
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

        downloadedHandleRef.current = update;
      }

      if (!mountedRef.current) return false;

      // Re-evaluate safety after download completes to prevent TOCTOU races if presentation started mid-download.
      const postDownloadSafety = evaluateUpdateSafety(safetyRef.current);
      if (!postDownloadSafety.safe) {
        statusRef.current = 'available';
        setStatus('available');
        setBlockedReasons(postDownloadSafety.reasons);
        return false;
      }

      statusRef.current = 'installing';
      setStatus('installing');
      setProgressPercent(100);

      // Disable CloseGuardState & stop Typst file watch BEFORE install() so Windows NSIS passive exit never blocks.
      // Mark beforeRelaunchRan before awaiting so partial side effects are still rolled back if onBeforeRelaunch throws.
      beforeRelaunchRan = true;
      await onBeforeRelaunchRef.current?.();

      if (installedHandleRef.current !== update) {
        await update.install();
        installedHandleRef.current = update;
        // Release the native update resource immediately after install succeeds; retries will only invoke relaunch.
        void update.close?.().catch(() => {});
      }
      await relaunchImplRef.current();
      return true;
    } catch (err) {
      if (beforeRelaunchRan) {
        try {
          await onRelaunchFailedRef.current?.();
        } catch {
          // Ignore rollback failure so original install/relaunch error is still surfaced
        }
      }
      if (!mountedRef.current) return false;
      setProgressPercent(null);
      statusRef.current = 'error';
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      installingRef.current = false;
      if (!mountedRef.current && installedHandleRef.current !== update) {
        void update.close?.().catch(() => {});
      }
    }
  }, []);

  const dismissBanner = useCallback(() => {
    if (statusRef.current === 'available') {
      const ver = availableUpdateRef.current?.version;
      if (ver) {
        dismissedVersionRef.current = ver;
        writeDismissedVersion(ver);
      }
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

export type AppUpdaterController = ReturnType<typeof useAppUpdater>;
