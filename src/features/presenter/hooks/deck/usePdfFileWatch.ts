import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  FileWatchService,
  pickPdfFileHandle,
  type WatchStatus,
} from '../../../../core/files/FileWatchService.ts';
import type { LoadedDeckMeta } from '../../../../core/pdf/types.ts';
import type { TypstPdfpcQueryResult } from '../../../../core/typst/typstPdfpcParser.ts';
import type { DeckLoaderBridge } from '../useDeckLoader.ts';

export interface UsePdfFileWatchParams {
  bridgeRef: MutableRefObject<DeckLoaderBridge | null>;
  fileWatchRef: MutableRefObject<FileWatchService | null>;
  metaRef: MutableRefObject<LoadedDeckMeta | null>;
  mountedRef: MutableRefObject<boolean>;
  setPdfWatchStatus: Dispatch<SetStateAction<WatchStatus>>;
  ingestPdfBytes: (
    bytes: ArrayBuffer,
    fileName: string,
    pairedSidecar?: { text: string; name: string },
    extraTypstQuery?: TypstPdfpcQueryResult | null,
    options?: { keepPdfWatch?: boolean },
  ) => Promise<void>;
  hotReloadPdfBytes: (
    bytes: ArrayBuffer,
    fileName: string,
    extraTypstQuery?: TypstPdfpcQueryResult | null,
  ) => Promise<void>;
}

export function usePdfFileWatch({
  bridgeRef,
  fileWatchRef,
  metaRef,
  mountedRef,
  setPdfWatchStatus,
  ingestPdfBytes,
  hotReloadPdfBytes,
}: UsePdfFileWatchParams) {
  const stopPdfWatch = useCallback(() => {
    const watcher = fileWatchRef.current;
    if (!watcher) return;
    watcher.stopPdfWatch();
    setPdfWatchStatus(watcher.getPdfStatus());
  }, [fileWatchRef, setPdfWatchStatus]);

  const handleToggleWatchPdf = useCallback(async () => {
    const watcher = fileWatchRef.current;
    const deps = bridgeRef.current;
    if (!watcher || !deps) return;

    if (watcher.getPdfStatus().active) {
      watcher.stopPdfWatch();
      setPdfWatchStatus(watcher.getPdfStatus());
      deps.setInfoMessage(deps.t.msgWatchStopped);
      return;
    }

    deps.setErrorMessage(null);
    try {
      const handle = await pickPdfFileHandle();
      if (!mountedRef.current || !handle) {
        return;
      }
      let isFirstCallback = true;
      await watcher.watchPdf(
        handle,
        async (bytes, fileName) => {
          if (!mountedRef.current) {
            watcher.stopPdfWatch();
            return;
          }
          const latestDeps = bridgeRef.current ?? deps;
          const wasFirst = isFirstCallback;
          isFirstCallback = false;
          if (wasFirst && !metaRef.current) {
            await ingestPdfBytes(bytes, fileName, undefined, undefined, { keepPdfWatch: true });
            if (!mountedRef.current) return;
            latestDeps.setInfoMessage(`${latestDeps.t.msgWatchingPdf} ${fileName}`);
            return;
          }
          await hotReloadPdfBytes(bytes, fileName);
          if (!mountedRef.current) return;
          latestDeps.setInfoMessage(
            wasFirst
              ? `${latestDeps.t.msgWatchingPdf} ${fileName}`
              : `${latestDeps.t.msgAutoReloadedPdf} ${fileName}`,
          );
        },
        (status) => {
          if (!mountedRef.current) {
            watcher.stopPdfWatch();
            return;
          }
          setPdfWatchStatus(status);
          if (status.error) {
            const latestDeps = bridgeRef.current ?? deps;
            latestDeps.setErrorMessage(`${latestDeps.t.msgWatchFailed} (${status.error}).`);
          }
        },
      );
      if (!mountedRef.current) {
        watcher.stopPdfWatch();
      }
    } catch (err) {
      if (!mountedRef.current) return;
      deps.setErrorMessage(
        `${deps.t.msgWatchStartFailed} (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
  }, [
    bridgeRef,
    fileWatchRef,
    hotReloadPdfBytes,
    ingestPdfBytes,
    metaRef,
    mountedRef,
    setPdfWatchStatus,
  ]);

  return {
    stopPdfWatch,
    handleToggleWatchPdf,
  };
}
