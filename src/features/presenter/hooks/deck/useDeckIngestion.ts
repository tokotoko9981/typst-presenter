import {
  useCallback,
  type ChangeEvent as ReactChangeEvent,
  type Dispatch,
  type DragEvent as ReactDragEvent,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { FileWatchService, WatchStatus } from '../../../../core/files/FileWatchService.ts';
import { mergeHotReloadNotesBundle } from '../../../../core/notes/NotesManager.ts';
import type { PdfEngine } from '../../../../core/pdf/PdfEngine.ts';
import type { CropMode, LoadedDeckMeta } from '../../../../core/pdf/types.ts';
import { readLocalBinaryFile } from '../../../../core/platform/DesktopBridge.ts';
import type { LaunchFileRequest } from '../../../../core/platform/types.ts';
import { sanitizeQrUrl } from '../../../../core/qr/qrUrl.ts';
import { storageService } from '../../../../core/storage/StorageService.ts';
import type { TypstPdfpcQueryResult } from '../../../../core/typst/typstPdfpcParser.ts';
import type { DeckLoaderBridge } from '../useDeckLoader.ts';
import type { useTypstLiveCompile } from '../useTypstLiveCompile.ts';
import {
  filterStrokesForPageCount,
  hydrateIngestedDeckNotes,
  hydrateRecentDeckNotes,
  mergeLoadedDeckMetaWithTypstQuery,
} from './deckNotesHydration.ts';

export interface UseDeckIngestionParams {
  bridgeRef: MutableRefObject<DeckLoaderBridge | null>;
  engineRef: MutableRefObject<PdfEngine | null>;
  fileWatchRef: MutableRefObject<FileWatchService | null>;
  metaRef: MutableRefObject<LoadedDeckMeta | null>;
  currentPageRef: MutableRefObject<number>;
  cropModeRef: MutableRefObject<CropMode>;
  swapSplitHalvesRef: MutableRefObject<boolean>;
  splitBannerDismissedRef: MutableRefObject<boolean>;
  deckOpSeqRef: MutableRefObject<number>;
  typstLive: ReturnType<typeof useTypstLiveCompile>;
  setMeta: Dispatch<SetStateAction<LoadedDeckMeta | null>>;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  setJumpInputText: Dispatch<SetStateAction<string>>;
  setCropMode: Dispatch<SetStateAction<CropMode>>;
  setSwapSplitHalves: Dispatch<SetStateAction<boolean>>;
  setSplitBannerDismissed: Dispatch<SetStateAction<boolean>>;
  setPdfWatchStatus: Dispatch<SetStateAction<WatchStatus>>;
  refreshRecentDecks: () => Promise<void>;
}

export function useDeckIngestion({
  bridgeRef,
  engineRef,
  fileWatchRef,
  metaRef,
  currentPageRef,
  cropModeRef,
  swapSplitHalvesRef,
  splitBannerDismissedRef,
  deckOpSeqRef,
  typstLive,
  setMeta,
  setCurrentPage,
  setJumpInputText,
  setCropMode,
  setSwapSplitHalves,
  setSplitBannerDismissed,
  setPdfWatchStatus,
  refreshRecentDecks,
}: UseDeckIngestionParams) {
  const ingestPdfBytes = useCallback(
    async (
      bytes: ArrayBuffer,
      fileName: string,
      pairedSidecar?: { text: string; name: string },
      extraTypstQuery?: TypstPdfpcQueryResult | null,
      options?: { keepPdfWatch?: boolean; keepTypstWatch?: boolean },
    ): Promise<void> => {
      const deps = bridgeRef.current;
      if (!deps) return;
      deps.setErrorMessage(null);
      deps.setInfoMessage(null);

      if (!bytes || bytes.byteLength === 0) {
        deps.setErrorMessage(deps.t.msgEmptyPdf);
        return;
      }

      if (!options?.keepPdfWatch && fileWatchRef.current) {
        fileWatchRef.current.stopPdfWatch();
        setPdfWatchStatus(fileWatchRef.current.getPdfStatus());
      }
      if (!options?.keepTypstWatch) {
        void typstLive.stopWatch();
      }

      const opSeq = ++deckOpSeqRef.current;
      const isCurrent = () => deckOpSeqRef.current === opSeq;

      try {
        const clonedForStorage = bytes.slice(0);
        const rawMeta = await engineRef.current!.loadDeck(bytes, fileName);
        if (!isCurrent()) return;
        const loadedMeta = mergeLoadedDeckMetaWithTypstQuery(rawMeta, extraTypstQuery);

        deps.clearLinkedNotesSource();
        deps.notesBundleRef.current = null;
        deps.setNotesBundle(null);
        setMeta(loadedMeta);
        setCurrentPage(1);
        setJumpInputText('1');
        setCropMode('full');
        setSwapSplitHalves(false);
        setSplitBannerDismissed(false);
        deps.setStrokesByPage({});
        deps.setIsEditingNotes(false);
        deps.resetZoomLocal();
        deps.resetRehearsalTracker(1);

        await storageService.saveDeck({
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
          bytes: clonedForStorage,
          lastOpenedAt: Date.now(),
          currentPage: 1,
          cropMode: 'full',
          swapSplitHalves: false,
          splitBannerDismissed: false,
        });
        if (!isCurrent()) return;
        await storageService.savePrefs({ activeDeckId: loadedMeta.deckId });
        if (!isCurrent()) return;
        await refreshRecentDecks();
        if (!isCurrent()) return;

        await hydrateIngestedDeckNotes({
          loadedMeta,
          pairedSidecar,
          deps,
          isCurrent,
        });
        if (!isCurrent()) return;

        deps.postSync({
          type: 'DECK_READY',
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
        });
      } catch (err) {
        if (!isCurrent()) return;
        deps.setErrorMessage(
          `${deps.t.msgPdfLoadFailed} "${fileName}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [
      bridgeRef,
      deckOpSeqRef,
      engineRef,
      fileWatchRef,
      refreshRecentDecks,
      setCropMode,
      setCurrentPage,
      setJumpInputText,
      setMeta,
      setPdfWatchStatus,
      setSplitBannerDismissed,
      setSwapSplitHalves,
      typstLive,
    ],
  );

  const hotReloadPdfBytes = useCallback(
    async (
      bytes: ArrayBuffer,
      fileName: string,
      extraTypstQuery?: TypstPdfpcQueryResult | null,
    ): Promise<void> => {
      const deps = bridgeRef.current;
      if (!deps) return;
      deps.setErrorMessage(null);
      if (!bytes || bytes.byteLength === 0) {
        return;
      }
      const opSeq = ++deckOpSeqRef.current;
      try {
        const clonedForStorage = bytes.slice(0);
        const rawMeta = await engineRef.current!.loadDeck(bytes, fileName);
        if (deckOpSeqRef.current !== opSeq) return;
        const loadedMeta = mergeLoadedDeckMetaWithTypstQuery(rawMeta, extraTypstQuery);
        const latestDeps = bridgeRef.current ?? deps;
        const initialNotesRef = latestDeps.notesBundleRef.current;
        const prevBundle =
          initialNotesRef ?? (await storageService.getNotes(loadedMeta.deckId));
        if (deckOpSeqRef.current !== opSeq) return;
        const mergedNotesAtStart = mergeHotReloadNotesBundle(prevBundle, {
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          numPages: loadedMeta.numPages,
          extractedNotes: loadedMeta.extractedNotes,
          extractedTargets: loadedMeta.extractedSlideTargets,
          extractedPdfpcConfig: loadedMeta.extractedPdfpcConfig,
        });
        await storageService.saveNotes(mergedNotesAtStart);
        if (deckOpSeqRef.current !== opSeq) return;

        const hadMetaAtSave = metaRef.current !== null;
        const savedPage = Math.max(
          1,
          Math.min(loadedMeta.numPages, hadMetaAtSave ? currentPageRef.current : 1),
        );
        const savedCropMode: CropMode = hadMetaAtSave ? cropModeRef.current : 'full';
        const savedSwap = hadMetaAtSave ? swapSplitHalvesRef.current : false;
        const savedSplitDismissed = hadMetaAtSave ? splitBannerDismissedRef.current : false;

        await storageService.saveDeck({
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
          bytes: clonedForStorage,
          lastOpenedAt: Date.now(),
          currentPage: savedPage,
          cropMode: savedCropMode,
          swapSplitHalves: savedSwap,
          splitBannerDismissed: savedSplitDismissed,
        });
        if (deckOpSeqRef.current !== opSeq) return;
        await storageService.savePrefs({ activeDeckId: loadedMeta.deckId });
        if (deckOpSeqRef.current !== opSeq) return;
        await refreshRecentDecks();
        if (deckOpSeqRef.current !== opSeq) return;

        // Re-read latest state/refs after all async awaits so concurrent user actions are not reverted
        const finalDeps = bridgeRef.current ?? latestDeps;
        const hadMetaNow = metaRef.current !== null;
        const latestPage = hadMetaNow ? currentPageRef.current : 1;
        const finalPage = Math.max(1, Math.min(loadedMeta.numPages, latestPage));
        const finalCropMode: CropMode = hadMetaNow ? cropModeRef.current : 'full';
        const finalSwap = hadMetaNow ? swapSplitHalvesRef.current : false;
        const finalSplitDismissed = hadMetaNow ? splitBannerDismissedRef.current : false;

        if (
          finalPage !== savedPage ||
          finalCropMode !== savedCropMode ||
          finalSwap !== savedSwap ||
          finalSplitDismissed !== savedSplitDismissed
        ) {
          void storageService.updateDeckState(loadedMeta.deckId, {
            currentPage: finalPage,
            cropMode: finalCropMode,
            swapSplitHalves: finalSwap,
            splitBannerDismissed: finalSplitDismissed,
          });
        }

        const latestNotesRef = finalDeps.notesBundleRef.current;
        const finalNotes =
          latestNotesRef && latestNotesRef !== initialNotesRef
            ? mergeHotReloadNotesBundle(latestNotesRef, {
                deckId: loadedMeta.deckId,
                fileName: loadedMeta.fileName,
                numPages: loadedMeta.numPages,
                extractedNotes: loadedMeta.extractedNotes,
                extractedTargets: loadedMeta.extractedSlideTargets,
                extractedPdfpcConfig: loadedMeta.extractedPdfpcConfig,
              })
            : mergedNotesAtStart;
        if (finalNotes !== mergedNotesAtStart) {
          void storageService.saveNotes(finalNotes);
        }

        const updatedQrUrl = sanitizeQrUrl(finalNotes.qrUrl);
        if (updatedQrUrl) {
          finalDeps.setQrOverlay((prev) => ({
            visible: prev.visible,
            url: updatedQrUrl,
            label: finalNotes.qrLabel ?? prev.label ?? '',
          }));
        }

        if (finalPage !== latestPage) {
          finalDeps.setIsEditingNotes(false);
        }
        metaRef.current = loadedMeta;
        currentPageRef.current = finalPage;
        cropModeRef.current = finalCropMode;
        swapSplitHalvesRef.current = finalSwap;
        splitBannerDismissedRef.current = finalSplitDismissed;

        setMeta(loadedMeta);
        setCurrentPage(finalPage);
        if (finalPage !== latestPage || !hadMetaNow) {
          setJumpInputText(String(finalPage));
        }
        setCropMode(finalCropMode);
        setSwapSplitHalves(finalSwap);
        setSplitBannerDismissed(finalSplitDismissed);
        finalDeps.setStrokesByPage((prev) =>
          filterStrokesForPageCount(prev, loadedMeta.numPages),
        );
        finalDeps.setNotesBundle(finalNotes);

        const finalStrokesForBroadcast = filterStrokesForPageCount(
          finalDeps.strokesByPage,
          loadedMeta.numPages,
        );
        finalDeps.postSync({
          type: 'DECK_READY',
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
        });
        finalDeps.broadcastStateSnapshot({
          meta: loadedMeta,
          currentPage: finalPage,
          cropMode: finalCropMode,
          swapSplitHalves: finalSwap,
          strokesByPage: finalStrokesForBroadcast,
        });
      } catch (err) {
        if (deckOpSeqRef.current !== opSeq) return;
        deps.setErrorMessage(
          `${deps.t.msgPdfReloadFailed} "${fileName}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [
      bridgeRef,
      cropModeRef,
      currentPageRef,
      deckOpSeqRef,
      engineRef,
      metaRef,
      refreshRecentDecks,
      setCropMode,
      setCurrentPage,
      setJumpInputText,
      setMeta,
      setSplitBannerDismissed,
      setSwapSplitHalves,
      splitBannerDismissedRef,
      swapSplitHalvesRef,
    ],
  );

  const handleLaunchFileRequest = useCallback(
    async (req: LaunchFileRequest) => {
      if (req.kind === 'typ') {
        await typstLive.startWatchPath(req.path);
      } else if (req.kind === 'pdf') {
        try {
          const bytes = await readLocalBinaryFile(req.path);
          const fileName = req.path.split(/[\\/]/).pop() || 'deck.pdf';
          await ingestPdfBytes(bytes, fileName);
        } catch (err) {
          const latestDeps = bridgeRef.current;
          latestDeps?.setErrorMessage(
            `${latestDeps.t.msgLaunchPdfOpenFailed} "${req.path}" (${
              err instanceof Error ? err.message : String(err)
            }).`,
          );
        }
      }
    },
    [bridgeRef, ingestPdfBytes, typstLive],
  );

  const handleOpenRecentDeck = useCallback(
    async (deckId: string) => {
      const deps = bridgeRef.current;
      if (!deps) return;
      const opSeq = ++deckOpSeqRef.current;
      const isCurrent = () => deckOpSeqRef.current === opSeq;

      deps.setErrorMessage(null);
      deps.setInfoMessage(null);
      const record = await storageService.getDeck(deckId);
      if (!isCurrent()) return;
      if (!record || !record.bytes || record.bytes.byteLength === 0) {
        deps.setErrorMessage(deps.t.msgStoredDeckMissing);
        await refreshRecentDecks();
        return;
      }

      if (fileWatchRef.current) {
        fileWatchRef.current.stopPdfWatch();
        setPdfWatchStatus(fileWatchRef.current.getPdfStatus());
      }
      void typstLive.stopWatch();

      try {
        const loadedMeta = await engineRef.current!.loadDeck(record.bytes, record.fileName);
        if (!isCurrent()) return;
        const restoredPage = Math.max(
          1,
          Math.min(loadedMeta.numPages, record.currentPage ?? 1),
        );
        const restoredCrop = record.cropMode ?? 'full';
        const restoredSwap = Boolean(record.swapSplitHalves);
        const restoredDismissed = Boolean(record.splitBannerDismissed);

        deps.clearLinkedNotesSource();
        currentPageRef.current = restoredPage;
        setMeta(loadedMeta);
        setCurrentPage(restoredPage);
        setJumpInputText(String(restoredPage));
        setCropMode(restoredCrop);
        setSwapSplitHalves(restoredSwap);
        setSplitBannerDismissed(restoredDismissed);
        deps.setStrokesByPage({});
        deps.setIsEditingNotes(false);
        deps.resetRehearsalTracker(restoredPage);

        await storageService.updateDeckState(loadedMeta.deckId, {
          lastOpenedAt: Date.now(),
          currentPage: restoredPage,
          cropMode: restoredCrop,
          swapSplitHalves: restoredSwap,
          splitBannerDismissed: restoredDismissed,
        });
        if (!isCurrent()) return;
        await storageService.savePrefs({ activeDeckId: loadedMeta.deckId });
        if (!isCurrent()) return;
        await refreshRecentDecks();
        if (!isCurrent()) return;

        await hydrateRecentDeckNotes({ loadedMeta, deps, isCurrent });
        if (!isCurrent()) return;

        deps.postSync({
          type: 'DECK_READY',
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
        });
      } catch (err) {
        if (!isCurrent()) return;
        deps.setErrorMessage(
          `${deps.t.msgRestoreRecentDeckFailed} "${record.fileName}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [
      bridgeRef,
      currentPageRef,
      deckOpSeqRef,
      engineRef,
      fileWatchRef,
      refreshRecentDecks,
      setCropMode,
      setCurrentPage,
      setJumpInputText,
      setMeta,
      setPdfWatchStatus,
      setSplitBannerDismissed,
      setSwapSplitHalves,
      typstLive,
    ],
  );

  const handleDeleteRecentDeck = useCallback(
    async (deckId: string) => {
      await storageService.deleteDeck(deckId);
      await refreshRecentDecks();
    },
    [refreshRecentDecks],
  );

  const handleCloseDeck = useCallback(async () => {
    const opSeq = ++deckOpSeqRef.current;
    const isCurrent = () => deckOpSeqRef.current === opSeq;
    const deps = bridgeRef.current;
    fileWatchRef.current?.stopPdfWatch();
    if (fileWatchRef.current) {
      setPdfWatchStatus(fileWatchRef.current.getPdfStatus());
    }
    void typstLive.stopWatch();
    deps?.resetTimer();
    deps?.clearLinkedNotesSource();
    setMeta(null);
    deps?.setNotesBundle(null);
    deps?.setIsEditingNotes(false);
    deps?.setExportMenuOpen(false);
    deps?.closeAllModals();
    deps?.setInfoMessage(null);
    deps?.setErrorMessage(null);
    await engineRef.current?.destroy();
    if (!isCurrent()) return;
    await storageService.savePrefs({ activeDeckId: null });
    if (!isCurrent()) return;
    await refreshRecentDecks();
  }, [
    bridgeRef,
    deckOpSeqRef,
    engineRef,
    fileWatchRef,
    refreshRecentDecks,
    setMeta,
    setPdfWatchStatus,
    typstLive,
  ]);

  const handleLoadSampleDeck = useCallback(async () => {
    const deps = bridgeRef.current;
    if (!deps) return;
    deps.setErrorMessage(null);
    try {
      const baseUrl = import.meta.env.BASE_URL.endsWith('/')
        ? import.meta.env.BASE_URL
        : `${import.meta.env.BASE_URL}/`;
      const [pdfRes, notesRes] = await Promise.all([
        fetch(`${baseUrl}sample-deck.pdf`),
        fetch(`${baseUrl}sample-notes.md`).catch(() => null),
      ]);
      if (!pdfRes.ok) {
        throw new Error(`HTTP ${pdfRes.status}`);
      }
      const pdfBytes = await pdfRes.arrayBuffer();
      const mdText = notesRes && notesRes.ok ? await notesRes.text() : undefined;
      await ingestPdfBytes(
        pdfBytes,
        'sample-deck.pdf',
        mdText ? { text: mdText, name: 'sample-notes.md' } : undefined,
      );
    } catch (err) {
      deps.setErrorMessage(
        `${deps.t.msgSampleLoadFailed} (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
  }, [bridgeRef, ingestPdfBytes]);

  const handlePdfFileChange = useCallback(
    async (e: ReactChangeEvent<HTMLInputElement>) => {
      const deps = bridgeRef.current;
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (file.size === 0) {
        deps?.setErrorMessage(`${deps.t.msgEmptyPdfNamed} "${file.name}" (0 bytes)`);
        return;
      }
      let buf: ArrayBuffer;
      try {
        buf = await file.arrayBuffer();
      } catch (err) {
        deps?.setErrorMessage(
          `${deps.t.msgPdfReadFailed} "${file.name}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
        return;
      }
      await ingestPdfBytes(buf, file.name);
    },
    [bridgeRef, ingestPdfBytes],
  );

  const handleDrop = useCallback(
    async (e: ReactDragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const deps = bridgeRef.current;
      if (!deps) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;

      const pdfFile = files.find(
        (f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
      );
      const sidecarFile = files.find((f) =>
        /\.(md|markdown|json|pdfpc)$/i.test(f.name.toLowerCase()),
      );

      if (pdfFile) {
        if (pdfFile.size === 0) {
          deps.setErrorMessage(`${deps.t.msgEmptyPdfNamed} "${pdfFile.name}" (0 bytes)`);
          return;
        }
        let buf: ArrayBuffer;
        try {
          buf = await pdfFile.arrayBuffer();
        } catch (err) {
          deps.setErrorMessage(
            `${deps.t.msgPdfReadFailed} "${pdfFile.name}" (${
              err instanceof Error ? err.message : String(err)
            }).`,
          );
          return;
        }
        let sidecarText: string | undefined;
        if (sidecarFile) {
          try {
            sidecarText = await sidecarFile.text();
          } catch (err) {
            deps.setErrorMessage(
              `${deps.t.msgNotesReadFailed} "${sidecarFile.name}" (${
                err instanceof Error ? err.message : String(err)
              }).`,
            );
            return;
          }
        }
        await ingestPdfBytes(
          buf,
          pdfFile.name,
          sidecarFile && sidecarText !== undefined
            ? { text: sidecarText, name: sidecarFile.name }
            : undefined,
        );
      } else if (sidecarFile && metaRef.current) {
        await deps.handleSidecarFile(sidecarFile);
      } else if (sidecarFile && !metaRef.current) {
        deps.setInfoMessage(null);
        deps.setErrorMessage(deps.t.msgNotesNeedPdfFirst);
      } else {
        deps.setInfoMessage(null);
        deps.setErrorMessage(deps.t.msgUnsupportedDrop);
      }
    },
    [bridgeRef, ingestPdfBytes, metaRef],
  );

  return {
    ingestPdfBytes,
    hotReloadPdfBytes,
    handleLaunchFileRequest,
    handleOpenRecentDeck,
    handleDeleteRecentDeck,
    handleCloseDeck,
    handleLoadSampleDeck,
    handlePdfFileChange,
    handleDrop,
  };
}
