import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkTypstCli,
  getPlatformInfo,
  isTauriRuntime,
  listTypstFonts,
  onTypstCompileResult,
  pickDirectory,
  pickTypstBinary,
  pickTypstFile,
  readCompiledPdf,
  startTypstWatch,
  stopTypstWatch,
  type TypstCliStatus,
  type TypstCompileOptions,
} from '../../../core/platform/DesktopBridge.ts';
import { storageService } from '../../../core/storage/StorageService.ts';
import type { TypstCompileOptionPreset } from '../../../core/storage/types.ts';
import {
  parseTypstDiagnostics,
  type TypstDiagnostic,
} from '../../../core/typst/typstDiagnostics.ts';
import {
  detectHostOs,
  type TypstHostOs,
} from '../../../core/typst/typstInstallCommands.ts';
import {
  formatDisplayPath,
  getParentDirectory,
  normalizePathForStorageKey,
} from '../../../core/typst/typstPathUtils.ts';
import {
  parseTypstPdfpcQueryJson,
  type TypstPdfpcQueryResult,
} from '../../../core/typst/typstPdfpcParser.ts';
import {
  suggestTypstRootForDiagnostics,
  type TypstRootSuggestion,
} from '../../../core/typst/typstRootSuggestion.ts';

export type TypstBuildStatus = 'idle' | 'compiling' | 'ok' | 'error';

export interface UseTypstLiveCompileOptions {
  onCompiledPdf: (
    bytes: ArrayBuffer,
    fileName: string,
    queryResult: TypstPdfpcQueryResult | null,
  ) => Promise<void> | void;
}

interface CompileOptionValues {
  rootDir: string;
  inputsText: string;
  fontPathsText: string;
}

export const COMPILE_OPTIONS_PERSIST_DEBOUNCE_MS = 250;

export function parseOptionLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function parsePathOptionLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => formatDisplayPath(s).trim())
    .filter((s) => s.length > 0);
}

function formatCliStatus(status: TypstCliStatus | null): TypstCliStatus | null {
  if (!status) return null;
  if (!status.path) return status;
  const formatted = formatDisplayPath(status.path);
  return formatted === status.path ? status : { ...status, path: formatted };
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
  const [rootDir, setRootDirState] = useState<string>('');
  const [inputsText, setInputsTextState] = useState<string>('');
  const [fontPathsText, setFontPathsTextState] = useState<string>('');
  const [fonts, setFonts] = useState<string[]>([]);
  const [loadingFonts, setLoadingFonts] = useState<boolean>(false);
  const [checkingCli, setCheckingCli] = useState<boolean>(false);
  const [pickingBinary, setPickingBinary] = useState<boolean>(false);
  const [pickingFile, setPickingFile] = useState<boolean>(false);
  const [pickingRootDir, setPickingRootDir] = useState<boolean>(false);
  const [pickingFontPath, setPickingFontPath] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const latestBuildIdRef = useRef(0);
  const watchSessionRef = useRef(0);
  const watchStoppedRef = useRef(false);
  const cliCheckSeqRef = useRef(0);
  const fontsSeqRef = useRef(0);
  const prefsHydrationPromiseRef = useRef<Promise<void> | null>(null);

  const onCompiledPdfRef = useRef(onCompiledPdf);
  onCompiledPdfRef.current = onCompiledPdf;
  const cliStatusRef = useRef(cliStatus);
  cliStatusRef.current = cliStatus;
  const typstBinaryPathRef = useRef(typstBinaryPath);
  typstBinaryPathRef.current = typstBinaryPath;
  const watchedPathRef = useRef(watchedPath);
  watchedPathRef.current = watchedPath;
  const rootDirRef = useRef(rootDir);
  rootDirRef.current = rootDir;
  const inputsTextRef = useRef(inputsText);
  inputsTextRef.current = inputsText;
  const fontPathsTextRef = useRef(fontPathsText);
  fontPathsTextRef.current = fontPathsText;
  const optionsByFileRef = useRef<Record<string, TypstCompileOptionPreset>>({});
  const optionsTouchedRef = useRef(false);
  const lastWatchedKeyRef = useRef<string>('');
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPersistRef = useRef<{
    preset: TypstCompileOptionPreset;
    storageKey: string;
  } | null>(null);

  const pickingBinaryRef = useRef(false);
  const pickingFileRef = useRef(false);
  const pickingDirectoryRef = useRef(false);

  const flushPendingPersist = useCallback(() => {
    if (persistTimerRef.current !== null) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const pending = pendingPersistRef.current;
    pendingPersistRef.current = null;
    if (!pending) return;

    const write = async () => {
      if (prefsHydrationPromiseRef.current) {
        await prefsHydrationPromiseRef.current.catch(() => {});
      }
      if (pending.storageKey) {
        const nextMap: Record<string, TypstCompileOptionPreset> = {
          ...optionsByFileRef.current,
          [pending.storageKey]: pending.preset,
        };
        optionsByFileRef.current = nextMap;
        await Promise.resolve(
          storageService.savePrefs({
            typstCompileOptions: pending.preset,
            typstCompileOptionsByFile: nextMap,
          }),
        );
      } else {
        await Promise.resolve(
          storageService.savePrefs({
            typstCompileOptions: pending.preset,
          }),
        );
      }
    };

    void write().catch(() => {});
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    watchStoppedRef.current = false;
    return () => {
      flushPendingPersist();
      mountedRef.current = false;
      watchStoppedRef.current = true;
      watchSessionRef.current += 1;
      cliCheckSeqRef.current += 1;
      fontsSeqRef.current += 1;
      void Promise.resolve(stopTypstWatch()).catch(() => {});
    };
  }, [flushPendingPersist]);

  const persistCompileOptions = useCallback(
    (
      next: CompileOptionValues,
      filePathOverride?: string | null,
      options?: { immediate?: boolean },
    ) => {
      const preset: TypstCompileOptionPreset = {
        rootDir: formatDisplayPath(next.rootDir).trim(),
        inputsText: next.inputsText.trim(),
        fontPathsText: next.fontPathsText.trim(),
        updatedAt: Date.now(),
      };
      const targetPath = filePathOverride !== undefined ? filePathOverride : watchedPathRef.current;
      const storageKey = targetPath ? normalizePathForStorageKey(targetPath) : '';
      if (storageKey) {
        optionsByFileRef.current = {
          ...optionsByFileRef.current,
          [storageKey]: preset,
        };
      }

      if (
        pendingPersistRef.current &&
        pendingPersistRef.current.storageKey !== storageKey
      ) {
        flushPendingPersist();
      }

      pendingPersistRef.current = { preset, storageKey };

      if (options?.immediate) {
        flushPendingPersist();
        return;
      }

      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = setTimeout(() => {
        persistTimerRef.current = null;
        flushPendingPersist();
      }, COMPILE_OPTIONS_PERSIST_DEBOUNCE_MS);
    },
    [flushPendingPersist],
  );

  const setRootDir = useCallback(
    (nextRootDir: string) => {
      optionsTouchedRef.current = true;
      const formatted = formatDisplayPath(nextRootDir);
      rootDirRef.current = formatted;
      setRootDirState(formatted);
      persistCompileOptions({
        rootDir: formatted,
        inputsText: inputsTextRef.current,
        fontPathsText: fontPathsTextRef.current,
      });
    },
    [persistCompileOptions],
  );

  const setInputsText = useCallback(
    (nextInputsText: string) => {
      optionsTouchedRef.current = true;
      inputsTextRef.current = nextInputsText;
      setInputsTextState(nextInputsText);
      persistCompileOptions({
        rootDir: rootDirRef.current,
        inputsText: nextInputsText,
        fontPathsText: fontPathsTextRef.current,
      });
    },
    [persistCompileOptions],
  );

  const setFontPathsText = useCallback(
    (nextFontPathsText: string) => {
      optionsTouchedRef.current = true;
      fontPathsTextRef.current = nextFontPathsText;
      setFontPathsTextState(nextFontPathsText);
      persistCompileOptions({
        rootDir: rootDirRef.current,
        inputsText: inputsTextRef.current,
        fontPathsText: nextFontPathsText,
      });
    },
    [persistCompileOptions],
  );

  const refreshCliStatus = useCallback(async (overridePath?: string) => {
    if (!isTauriRuntime()) return null;
    const seq = ++cliCheckSeqRef.current;
    setCheckingCli(true);
    try {
      const effectivePath = (overridePath ?? typstBinaryPathRef.current).trim();
      const rawStatus = await checkTypstCli(effectivePath || undefined);
      if (!mountedRef.current || cliCheckSeqRef.current !== seq) {
        return null;
      }
      const status = formatCliStatus(rawStatus);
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

    const hydrationPromise = (async () => {
      const [prefs, platform] = await Promise.all([
        Promise.resolve(storageService.getPrefs()).catch(() => null),
        Promise.resolve(getPlatformInfo()).catch(() => null),
      ]);
      if (!active || !mountedRef.current) return;
      if (platform?.os) {
        setHostOs(
          detectHostOs(platform.os, typeof navigator !== 'undefined' ? navigator.userAgent : null),
        );
      }
      if (prefs?.typstCompileOptionsByFile && typeof prefs.typstCompileOptionsByFile === 'object') {
        const normalizedLoaded: Record<string, TypstCompileOptionPreset> = {};
        for (const [rawKey, preset] of Object.entries(prefs.typstCompileOptionsByFile)) {
          const key = normalizePathForStorageKey(rawKey);
          if (!key || !preset) continue;
          normalizedLoaded[key] = {
            rootDir: formatDisplayPath(preset.rootDir ?? '').trim(),
            inputsText: (preset.inputsText ?? '').trim(),
            fontPathsText: (preset.fontPathsText ?? '').trim(),
            updatedAt: preset.updatedAt ?? 0,
          };
        }
        optionsByFileRef.current = {
          ...normalizedLoaded,
          ...optionsByFileRef.current,
        };
      }
      if (!optionsTouchedRef.current && prefs?.typstCompileOptions) {
        const restoredRoot = formatDisplayPath(prefs.typstCompileOptions.rootDir ?? '').trim();
        const restoredInputs = (prefs.typstCompileOptions.inputsText ?? '').trim();
        const restoredFontPaths = (prefs.typstCompileOptions.fontPathsText ?? '').trim();
        rootDirRef.current = restoredRoot;
        inputsTextRef.current = restoredInputs;
        fontPathsTextRef.current = restoredFontPaths;
        setRootDirState(restoredRoot);
        setInputsTextState(restoredInputs);
        setFontPathsTextState(restoredFontPaths);
      }
      if (cliCheckSeqRef.current !== seq) return;
      const restoredPath = formatDisplayPath((prefs?.typstBinaryPath ?? '').trim());
      typstBinaryPathRef.current = restoredPath;
      setTypstBinaryPath(restoredPath);
    })();
    prefsHydrationPromiseRef.current = hydrationPromise;

    void (async () => {
      await hydrationPromise;
      if (!active || !mountedRef.current || cliCheckSeqRef.current !== seq) return;
      const rawStatus = await checkTypstCli(typstBinaryPathRef.current || undefined);
      if (!active || !mountedRef.current || cliCheckSeqRef.current !== seq) return;
      const status = formatCliStatus(rawStatus);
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

      const displayFilePath = formatDisplayPath(event.filePath);
      const displayKey = normalizePathForStorageKey(displayFilePath);
      if (displayKey) {
        lastWatchedKeyRef.current = displayKey;
      }
      watchedPathRef.current = displayFilePath;
      setWatchedPath(displayFilePath);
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
        setRawStderr(msg);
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
    (
      overrideTypstPath?: string,
      overrideOptions?: Partial<CompileOptionValues>,
    ): TypstCompileOptions => {
      const root = formatDisplayPath(overrideOptions?.rootDir ?? rootDirRef.current).trim();
      const inputs = parseOptionLines(overrideOptions?.inputsText ?? inputsTextRef.current);
      const fontPaths = parsePathOptionLines(
        overrideOptions?.fontPathsText ?? fontPathsTextRef.current,
      );
      const customTypstPath = formatDisplayPath(
        overrideTypstPath ?? typstBinaryPathRef.current,
      ).trim();
      return {
        ...(root ? { root } : {}),
        ...(inputs.length > 0 ? { inputs } : {}),
        ...(fontPaths.length > 0 ? { fontPaths } : {}),
        ...(customTypstPath ? { typstPath: customTypstPath } : {}),
      };
    },
    [],
  );

  const startWatchPath = useCallback(
    async (
      filePath: string,
      overrideTypstPath?: string,
      explicitOptions?: Partial<CompileOptionValues>,
    ) => {
      flushPendingPersist();
      const session = ++watchSessionRef.current;
      const prevWatchStopped = watchStoppedRef.current;
      watchStoppedRef.current = true;
      const displayFilePath = formatDisplayPath(filePath);
      const activeKey = watchedPathRef.current
        ? normalizePathForStorageKey(watchedPathRef.current)
        : '';
      const prevKey = activeKey || lastWatchedKeyRef.current;
      const nextKey = normalizePathForStorageKey(displayFilePath);
      const isSwitchingOrReopening = nextKey.length > 0 && nextKey !== activeKey;

      setBuildStatus('compiling');
      setRawStderr('');
      setDiagnostics([]);

      if (prefsHydrationPromiseRef.current) {
        await prefsHydrationPromiseRef.current.catch(() => {});
        if (!mountedRef.current || watchSessionRef.current !== session) {
          return false;
        }
      }

      let status: TypstCliStatus | null;
      try {
        status = await refreshCliStatus(overrideTypstPath);
      } catch (err) {
        if (mountedRef.current && watchSessionRef.current === session) {
          if (watchedPathRef.current && !prevWatchStopped) {
            watchStoppedRef.current = false;
          }
          const msg = err instanceof Error ? err.message : String(err);
          setBuildStatus('error');
          setRawStderr(msg);
          setDiagnostics([{ severity: 'error', message: msg, raw: msg }]);
          setDrawerOpen(true);
        }
        return false;
      }
      if (!mountedRef.current || watchSessionRef.current !== session) {
        return false;
      }
      if (status && !status.available) {
        if (watchedPathRef.current && !prevWatchStopped) {
          watchStoppedRef.current = false;
        }
        setBuildStatus('idle');
        setDrawerOpen(true);
        return false;
      }

      let effectiveOverride = explicitOptions;
      if (!explicitOptions && isSwitchingOrReopening) {
        const savedPreset = optionsByFileRef.current[nextKey];
        const hasManualOptionsWhileIdle = activeKey.length === 0 && optionsTouchedRef.current;
        if (savedPreset && !hasManualOptionsWhileIdle) {
          optionsTouchedRef.current = true;
          const restoredRoot = formatDisplayPath(savedPreset.rootDir ?? '').trim();
          const restoredInputs = (savedPreset.inputsText ?? '').trim();
          const restoredFontPaths = (savedPreset.fontPathsText ?? '').trim();
          rootDirRef.current = restoredRoot;
          inputsTextRef.current = restoredInputs;
          fontPathsTextRef.current = restoredFontPaths;
          setRootDirState(restoredRoot);
          setInputsTextState(restoredInputs);
          setFontPathsTextState(restoredFontPaths);
          effectiveOverride = {
            rootDir: restoredRoot,
            inputsText: restoredInputs,
            fontPathsText: restoredFontPaths,
          };
        } else if (
          activeKey.length > 0 ||
          !optionsTouchedRef.current ||
          (prevKey.length > 0 && prevKey !== nextKey && !optionsTouchedRef.current)
        ) {
          optionsTouchedRef.current = false;
          rootDirRef.current = '';
          inputsTextRef.current = '';
          fontPathsTextRef.current = '';
          setRootDirState('');
          setInputsTextState('');
          setFontPathsTextState('');
          effectiveOverride = {
            rootDir: '',
            inputsText: '',
            fontPathsText: '',
          };
        } else {
          const currentRoot = formatDisplayPath(rootDirRef.current).trim();
          const currentInputs = inputsTextRef.current.trim();
          const currentFontPaths = fontPathsTextRef.current.trim();
          if (currentRoot || currentInputs || currentFontPaths) {
            persistCompileOptions(
              {
                rootDir: currentRoot,
                inputsText: currentInputs,
                fontPathsText: currentFontPaths,
              },
              displayFilePath,
              { immediate: true },
            );
          }
        }
      }

      const prevWatchedPath = watchedPathRef.current;
      const prevLastWatchedKey = lastWatchedKeyRef.current;
      if (nextKey) {
        lastWatchedKeyRef.current = nextKey;
      }
      watchedPathRef.current = displayFilePath;
      setWatchedPath(displayFilePath);
      setBuildStatus('compiling');
      setRawStderr('');
      setDiagnostics([]);
      watchStoppedRef.current = false;
      try {
        await startTypstWatch(
          displayFilePath,
          buildCompileOptions(overrideTypstPath, effectiveOverride),
        );
        if (!mountedRef.current || watchSessionRef.current !== session || watchStoppedRef.current) {
          return false;
        }
        return true;
      } catch (err) {
        if (!mountedRef.current || watchSessionRef.current !== session || watchStoppedRef.current) {
          return false;
        }
        watchedPathRef.current = prevWatchedPath;
        lastWatchedKeyRef.current = prevLastWatchedKey;
        setWatchedPath(prevWatchedPath);
        if (!prevWatchedPath) {
          watchStoppedRef.current = prevWatchStopped;
        }
        const msg = err instanceof Error ? err.message : String(err);
        setBuildStatus('error');
        setRawStderr(msg);
        setDiagnostics([{ severity: 'error', message: msg, raw: msg }]);
        setDrawerOpen(true);
        return false;
      }
    },
    [buildCompileOptions, flushPendingPersist, persistCompileOptions, refreshCliStatus],
  );

  const applyTypstBinaryPath = useCallback(
    async (nextPath: string) => {
      const trimmed = formatDisplayPath(nextPath).trim();
      const applySeq = ++cliCheckSeqRef.current;
      typstBinaryPathRef.current = trimmed;
      setTypstBinaryPath(trimmed);
      await Promise.resolve(storageService.savePrefs({ typstBinaryPath: trimmed })).catch(() => {});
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
    } catch (err) {
      if (mountedRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setBuildStatus('error');
        setRawStderr(msg);
        setDiagnostics([{ severity: 'error', message: msg, raw: msg }]);
        setDrawerOpen(true);
      }
      return null;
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

  const pickRootDir = useCallback(
    async (title?: string) => {
      if (pickingDirectoryRef.current) return null;
      pickingDirectoryRef.current = true;
      setPickingRootDir(true);
      try {
        const defaultPath =
          rootDirRef.current.trim() ||
          getParentDirectory(watchedPathRef.current ?? '') ||
          undefined;
        const picked = await pickDirectory({
          title: title ?? 'Select Typst project root folder',
          defaultPath,
        });
        if (!picked || !mountedRef.current) {
          return null;
        }
        const formatted = formatDisplayPath(picked).trim();
        if (!formatted) {
          return null;
        }
        setRootDir(formatted);
        flushPendingPersist();
        return formatted;
      } finally {
        pickingDirectoryRef.current = false;
        if (mountedRef.current) {
          setPickingRootDir(false);
        }
      }
    },
    [flushPendingPersist, setRootDir],
  );

  const pickFontPath = useCallback(
    async (title?: string) => {
      if (pickingDirectoryRef.current) return null;
      pickingDirectoryRef.current = true;
      setPickingFontPath(true);
      try {
        const defaultPath = getParentDirectory(watchedPathRef.current ?? '') || undefined;
        const picked = await pickDirectory({
          title: title ?? 'Select Typst font folder',
          defaultPath,
        });
        if (!picked || !mountedRef.current) {
          return null;
        }
        const formatted = formatDisplayPath(picked).trim();
        if (!formatted) {
          return null;
        }
        const existing = parsePathOptionLines(fontPathsTextRef.current);
        const pickedKey = normalizePathForStorageKey(formatted);
        const alreadyIncluded = existing.some(
          (entry) => normalizePathForStorageKey(entry) === pickedKey,
        );
        if (!alreadyIncluded) {
          const currentRaw = fontPathsTextRef.current.trim();
          const nextText = currentRaw.length > 0 ? `${currentRaw}\n${formatted}` : formatted;
          setFontPathsText(nextText);
          flushPendingPersist();
        }
        return formatted;
      } finally {
        pickingDirectoryRef.current = false;
        if (mountedRef.current) {
          setPickingFontPath(false);
        }
      }
    },
    [flushPendingPersist, setFontPathsText],
  );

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
    } catch (err) {
      if (mountedRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setBuildStatus('error');
        setRawStderr(msg);
        setDiagnostics([{ severity: 'error', message: msg, raw: msg }]);
        setDrawerOpen(true);
      }
      return false;
    } finally {
      pickingFileRef.current = false;
      if (mountedRef.current) {
        setPickingFile(false);
      }
    }
  }, [refreshCliStatus, startWatchPath]);

  const recompileNow = useCallback(async () => {
    const target = watchedPathRef.current;
    if (!target) return;
    await startWatchPath(target);
  }, [startWatchPath]);

  const rootSuggestion = useMemo<TypstRootSuggestion | null>(() => {
    if (buildStatus !== 'error') return null;
    return suggestTypstRootForDiagnostics(diagnostics, rawStderr, watchedPath, rootDir);
  }, [buildStatus, diagnostics, rawStderr, watchedPath, rootDir]);

  const applySuggestedRootAndRecompile = useCallback(
    async (suggestedRoot: string) => {
      const formatted = formatDisplayPath(suggestedRoot).trim();
      if (!formatted) return false;
      const target = watchedPathRef.current;
      if (target) {
        setBuildStatus('compiling');
        setRawStderr('');
        setDiagnostics([]);
      }
      optionsTouchedRef.current = true;
      rootDirRef.current = formatted;
      setRootDirState(formatted);
      persistCompileOptions(
        {
          rootDir: formatted,
          inputsText: inputsTextRef.current,
          fontPathsText: fontPathsTextRef.current,
        },
        undefined,
        { immediate: true },
      );
      if (!target) return false;
      return await startWatchPath(target, undefined, {
        rootDir: formatted,
        inputsText: inputsTextRef.current,
        fontPathsText: fontPathsTextRef.current,
      });
    },
    [persistCompileOptions, startWatchPath],
  );

  const stopWatch = useCallback(async () => {
    flushPendingPersist();
    if (watchedPathRef.current) {
      const currentKey = normalizePathForStorageKey(watchedPathRef.current);
      if (currentKey) {
        lastWatchedKeyRef.current = currentKey;
      }
    }
    watchStoppedRef.current = true;
    watchSessionRef.current += 1;
    watchedPathRef.current = null;
    optionsTouchedRef.current = false;
    rootDirRef.current = '';
    inputsTextRef.current = '';
    fontPathsTextRef.current = '';
    if (mountedRef.current) {
      setWatchedPath(null);
      setRootDirState('');
      setInputsTextState('');
      setFontPathsTextState('');
      setBuildStatus('idle');
      setDiagnostics([]);
      setRawStderr('');
    }
    await stopTypstWatch();
  }, [flushPendingPersist]);

  const refreshFonts = useCallback(async () => {
    const seq = ++fontsSeqRef.current;
    setLoadingFonts(true);
    try {
      const customPath = typstBinaryPathRef.current.trim();
      const list = await listTypstFonts(
        parsePathOptionLines(fontPathsTextRef.current),
        customPath || undefined,
      );
      if (mountedRef.current && fontsSeqRef.current === seq) {
        setFonts(list);
      }
    } catch {
      if (mountedRef.current && fontsSeqRef.current === seq) {
        setFonts([]);
      }
    } finally {
      if (mountedRef.current && fontsSeqRef.current === seq) {
        setLoadingFonts(false);
      }
    }
  }, []);

  return {
    cliStatus,
    typstBinaryPath,
    hostOs,
    watchedPath,
    buildStatus,
    lastDurationMs,
    diagnostics,
    rawStderr,
    rootSuggestion,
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
    pickingRootDir,
    pickingFontPath,
    refreshCliStatus,
    applyTypstBinaryPath,
    pickTypstBinaryPath,
    clearTypstBinaryPath,
    pickRootDir,
    pickFontPath,
    pickAndStartWatch,
    startWatchPath,
    recompileNow,
    applySuggestedRootAndRecompile,
    stopWatch,
    refreshFonts,
  };
}
