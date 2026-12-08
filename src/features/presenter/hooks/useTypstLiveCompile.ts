import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkTypstCli,
  getPlatformInfo,
  isTauriRuntime,
  listTypstFonts,
  onTypstCompileResult,
  pickTypstBinary,
  pickTypstFile,
  readCompiledPdf,
  startTypstWatch,
  stopTypstWatch,
  type TypstCliStatus,
  type TypstCompileOptions,
} from '../../../core/platform/DesktopBridge.ts';
import { storageService } from '../../../core/storage/StorageService.ts';
import {
  parseTypstDiagnostics,
  type TypstDiagnostic,
} from '../../../core/typst/typstDiagnostics.ts';
import {
  detectHostOs,
  type TypstHostOs,
} from '../../../core/typst/typstInstallCommands.ts';
import {
  parseTypstPdfpcQueryJson,
  type TypstPdfpcQueryResult,
} from '../../../core/typst/typstPdfpcParser.ts';

export type TypstBuildStatus = 'idle' | 'compiling' | 'ok' | 'error';

export interface UseTypstLiveCompileOptions {
  onCompiledPdf: (
    bytes: ArrayBuffer,
    fileName: string,
    queryResult: TypstPdfpcQueryResult | null,
  ) => Promise<void> | void;
}

function parseOptionLines(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function useTypstLiveCompile({ onCompiledPdf }: UseTypstLiveCompileOptions) {
  const [cliStatus, setCliStatus] = useState<TypstCliStatus | null>(null);
  const [typstBinaryPath, setTypstBinaryPath] = useState<string>('');
  const [hostOs, setHostOs] = useState<TypstHostOs>(() =>
    detectHostOs(null, typeof navigator !== 'undefined' ? navigator.userAgent : null),
  );
  const [watchedPath, setWatchedPath] = useState<string | null>(null);
  const [buildStatus, setBuildStatus] = useState<TypstBuildStatus>('idle');
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [diagnostics, setDiagnostics] = useState<TypstDiagnostic[]>([]);
  const [rawStderr, setRawStderr] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [rootDir, setRootDir] = useState<string>('');
  const [inputsText, setInputsText] = useState<string>('');
  const [fontPathsText, setFontPathsText] = useState<string>('');
  const [fonts, setFonts] = useState<string[]>([]);
  const [loadingFonts, setLoadingFonts] = useState<boolean>(false);
  const [checkingCli, setCheckingCli] = useState<boolean>(false);
  const [pickingBinary, setPickingBinary] = useState<boolean>(false);
  const [pickingFile, setPickingFile] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const latestBuildIdRef = useRef(0);
  const watchSessionRef = useRef(0);
  const watchStoppedRef = useRef(false);
  const cliCheckSeqRef = useRef(0);

  const onCompiledPdfRef = useRef(onCompiledPdf);
  onCompiledPdfRef.current = onCompiledPdf;
  const cliStatusRef = useRef(cliStatus);
  cliStatusRef.current = cliStatus;
  const typstBinaryPathRef = useRef(typstBinaryPath);
  typstBinaryPathRef.current = typstBinaryPath;
  const watchedPathRef = useRef(watchedPath);
  watchedPathRef.current = watchedPath;
  const pickingBinaryRef = useRef(false);
  const pickingFileRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    watchStoppedRef.current = false;
    return () => {
      mountedRef.current = false;
      watchStoppedRef.current = true;
      watchSessionRef.current += 1;
      cliCheckSeqRef.current += 1;
      void Promise.resolve(stopTypstWatch()).catch(() => {});
    };
  }, []);

  const refreshCliStatus = useCallback(async (overridePath?: string) => {
    if (!isTauriRuntime()) return null;
    const seq = ++cliCheckSeqRef.current;
    setCheckingCli(true);
    try {
      const effectivePath = (overridePath ?? typstBinaryPathRef.current).trim();
      const status = await checkTypstCli(effectivePath || undefined);
      if (!mountedRef.current || cliCheckSeqRef.current !== seq) {
        return null;
      }
      cliStatusRef.current = status;
      setCliStatus(status);
      return status;
    } finally {
      if (mountedRef.current && cliCheckSeqRef.current === seq) {
        setCheckingCli(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const seq = ++cliCheckSeqRef.current;
    void (async () => {
      const [prefs, platform] = await Promise.all([
        storageService.getPrefs().catch(() => null),
        getPlatformInfo().catch(() => null),
      ]);
      if (!active || !mountedRef.current) return;
      if (platform?.os) {
        setHostOs(
          detectHostOs(platform.os, typeof navigator !== 'undefined' ? navigator.userAgent : null),
        );
      }
      if (cliCheckSeqRef.current !== seq) return;
      const restoredPath = (prefs?.typstBinaryPath ?? '').trim();
      typstBinaryPathRef.current = restoredPath;
      setTypstBinaryPath(restoredPath);
      const status = await checkTypstCli(restoredPath || undefined);
      if (!active || !mountedRef.current || cliCheckSeqRef.current !== seq) return;
      cliStatusRef.current = status;
      setCliStatus(status);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void onTypstCompileResult(async (event) => {
      if (!active || !mountedRef.current || watchStoppedRef.current) return;
      const eventSession = watchSessionRef.current;
      const eventBuildId =
        typeof event.buildId === 'number' && Number.isFinite(event.buildId)
          ? event.buildId
          : latestBuildIdRef.current + 1;
      if (eventBuildId <= latestBuildIdRef.current) return;
      latestBuildIdRef.current = eventBuildId;

      watchedPathRef.current = event.filePath;
      setWatchedPath(event.filePath);
      setLastDurationMs(event.durationMs);

      if (!event.ok) {
        setBuildStatus('error');
        setRawStderr(event.stderr);
        setDiagnostics(parseTypstDiagnostics(event.stderr));
        return;
      }

      setBuildStatus('ok');
      setRawStderr(event.stderr);
      setDiagnostics(event.stderr ? parseTypstDiagnostics(event.stderr) : []);

      try {
        const pdfBytes = await readCompiledPdf();
        if (
          !active ||
          !mountedRef.current ||
          watchStoppedRef.current ||
          watchSessionRef.current !== eventSession ||
          latestBuildIdRef.current !== eventBuildId
        ) {
          return;
        }
        const queryResult = event.pdfpcQueryJson
          ? parseTypstPdfpcQueryJson(event.pdfpcQueryJson)
          : null;
        await onCompiledPdfRef.current(pdfBytes, event.fileName, queryResult);
      } catch (err) {
        if (
          !active ||
          !mountedRef.current ||
          watchStoppedRef.current ||
          watchSessionRef.current !== eventSession ||
          latestBuildIdRef.current !== eventBuildId
        ) {
          return;
        }
        setBuildStatus('error');
        const msg = err instanceof Error ? err.message : String(err);
        setDiagnostics([
          {
            severity: 'error',
            message: msg,
            raw: msg,
          },
        ]);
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
  }, []);

  const buildCompileOptions = useCallback(
    (overrideTypstPath?: string): TypstCompileOptions => {
      const root = rootDir.trim();
      const inputs = parseOptionLines(inputsText);
      const fontPaths = parseOptionLines(fontPathsText);
      const customTypstPath = (overrideTypstPath ?? typstBinaryPathRef.current).trim();
      return {
        ...(root ? { root } : {}),
        ...(inputs.length > 0 ? { inputs } : {}),
        ...(fontPaths.length > 0 ? { fontPaths } : {}),
        ...(customTypstPath ? { typstPath: customTypstPath } : {}),
      };
    },
    [rootDir, inputsText, fontPathsText],
  );

  const startWatchPath = useCallback(
    async (filePath: string, overrideTypstPath?: string) => {
      const session = ++watchSessionRef.current;
      watchStoppedRef.current = true;

      const status = await refreshCliStatus(overrideTypstPath);
      if (!mountedRef.current || watchSessionRef.current !== session) {
        return false;
      }
      if (status && !status.available) {
        setDrawerOpen(true);
        return false;
      }
      watchedPathRef.current = filePath;
      setWatchedPath(filePath);
      setBuildStatus('compiling');
      watchStoppedRef.current = false;
      try {
        await startTypstWatch(filePath, buildCompileOptions(overrideTypstPath));
        if (!mountedRef.current || watchSessionRef.current !== session || watchStoppedRef.current) {
          return false;
        }
        return true;
      } catch (err) {
        if (!mountedRef.current || watchSessionRef.current !== session || watchStoppedRef.current) {
          return false;
        }
        const msg = err instanceof Error ? err.message : String(err);
        setBuildStatus('error');
        setDiagnostics([{ severity: 'error', message: msg, raw: msg }]);
        setDrawerOpen(true);
        return false;
      }
    },
    [buildCompileOptions, refreshCliStatus],
  );

  const applyTypstBinaryPath = useCallback(
    async (nextPath: string) => {
      const trimmed = nextPath.trim();
      const applySeq = ++cliCheckSeqRef.current;
      typstBinaryPathRef.current = trimmed;
      setTypstBinaryPath(trimmed);
      await storageService.savePrefs({ typstBinaryPath: trimmed }).catch(() => {});
      if (!mountedRef.current || cliCheckSeqRef.current !== applySeq) {
        return null;
      }
      const status = await refreshCliStatus(trimmed);
      if (!mountedRef.current || !status) {
        return status;
      }
      if (status.available && watchedPathRef.current) {
        await startWatchPath(watchedPathRef.current, trimmed);
      }
      return status;
    },
    [refreshCliStatus, startWatchPath],
  );

  const pickTypstBinaryPath = useCallback(async () => {
    if (pickingBinaryRef.current) return null;
    pickingBinaryRef.current = true;
    setPickingBinary(true);
    try {
      const picked = await pickTypstBinary();
      if (!picked || !mountedRef.current) {
        return null;
      }
      return await applyTypstBinaryPath(picked);
    } finally {
      pickingBinaryRef.current = false;
      if (mountedRef.current) {
        setPickingBinary(false);
      }
    }
  }, [applyTypstBinaryPath]);

  const clearTypstBinaryPath = useCallback(async () => {
    return await applyTypstBinaryPath('');
  }, [applyTypstBinaryPath]);

  const pickAndStartWatch = useCallback(async () => {
    if (pickingFileRef.current) return false;
    pickingFileRef.current = true;
    setPickingFile(true);
    try {
      if (!cliStatusRef.current?.available) {
        const status = await refreshCliStatus();
        if (!mountedRef.current) {
          return false;
        }
        if (status && !status.available) {
          setDrawerOpen(true);
          return false;
        }
      }
      const picked = await pickTypstFile();
      if (!picked || !mountedRef.current) {
        return false;
      }
      return await startWatchPath(picked);
    } finally {
      pickingFileRef.current = false;
      if (mountedRef.current) {
        setPickingFile(false);
      }
    }
  }, [refreshCliStatus, startWatchPath]);

  const recompileNow = useCallback(async () => {
    if (!watchedPath) return;
    await startWatchPath(watchedPath);
  }, [watchedPath, startWatchPath]);

  const stopWatch = useCallback(async () => {
    watchStoppedRef.current = true;
    watchSessionRef.current += 1;
    watchedPathRef.current = null;
    if (mountedRef.current) {
      setWatchedPath(null);
      setBuildStatus('idle');
      setDiagnostics([]);
      setRawStderr('');
    }
    await stopTypstWatch();
  }, []);

  const refreshFonts = useCallback(async () => {
    setLoadingFonts(true);
    try {
      const customPath = typstBinaryPathRef.current.trim();
      const list = await listTypstFonts(
        parseOptionLines(fontPathsText),
        customPath || undefined,
      );
      if (mountedRef.current) {
        setFonts(list);
      }
    } catch {
      if (mountedRef.current) {
        setFonts([]);
      }
    } finally {
      if (mountedRef.current) {
        setLoadingFonts(false);
      }
    }
  }, [fontPathsText]);

  return {
    cliStatus,
    typstBinaryPath,
    hostOs,
    watchedPath,
    buildStatus,
    lastDurationMs,
    diagnostics,
    rawStderr,
    drawerOpen,
    setDrawerOpen,
    rootDir,
    setRootDir,
    inputsText,
    setInputsText,
    fontPathsText,
    setFontPathsText,
    fonts,
    loadingFonts,
    checkingCli,
    pickingBinary,
    pickingFile,
    refreshCliStatus,
    applyTypstBinaryPath,
    pickTypstBinaryPath,
    clearTypstBinaryPath,
    pickAndStartWatch,
    startWatchPath,
    recompileNow,
    stopWatch,
    refreshFonts,
  };
}
