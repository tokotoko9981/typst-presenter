import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type Dispatch,
  type DragEvent as ReactDragEvent,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  FileWatchService,
  isFileSystemAccessSupported,
  pickPdfFileHandle,
  type WatchStatus,
} from '../../../core/files/FileWatchService.ts';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import {
  createEmptyNotesBundle,
  mergeHotReloadNotesBundle,
} from '../../../core/notes/NotesManager.ts';
import { isSameLogicalSlide } from '../../../core/notes/logicalSlides.ts';
import type { DeckNotesBundle } from '../../../core/notes/types.ts';
import { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import { sanitizeQrUrl } from '../../../core/qr/qrUrl.ts';
import type { CropMode, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import { resolveSplitCropRegions } from '../../../core/pdf/viewportMath.ts';
import { readLocalBinaryFile } from '../../../core/platform/DesktopBridge.ts';
import type { LaunchFileRequest } from '../../../core/platform/types.ts';
import {
  clampNoteFontSize,
  DEFAULT_PREFS,
  storageService,
} from '../../../core/storage/StorageService.ts';
import type { PresenterPrefs, StoredDeckMeta } from '../../../core/storage/types.ts';
import type { InkStroke, QrOverlayState, SyncMessage } from '../../../core/sync/types.ts';
import {
  mergeEmbeddedWithTypstQuery,
  type TypstPdfpcQueryResult,
} from '../../../core/typst/typstPdfpcParser.ts';
import type { PresenterSnapshotState } from './useAudienceSync.ts';
import { deriveDurationMinutesFromSlides } from './useSpeakerNotes.ts';
import { useTypstLiveCompile } from './useTypstLiveCompile.ts';

export interface DeckLoaderBridge {
  t: TranslationDict;
  frozen: boolean;
  strokesByPage: Record<number, InkStroke[]>;
  shareNotesByPageLabel: boolean;
  notesBundleRef: MutableRefObject<DeckNotesBundle | null>;
  postSync: (msg: SyncMessage) => void;
  broadcastStateSnapshot: (override?: Partial<PresenterSnapshotState>) => void;
  restoreTimerPrefs: (prefs: PresenterPrefs) => void;
  restoreAnnotationPrefs: (prefs: PresenterPrefs) => void;
  restoreNotesPrefs: (prefs: PresenterPrefs) => void;
  restorePaneSplitRatio: (ratio: number | undefined) => void;
  applyCountdownMinutes: (minutes: number) => void;
  applyLastMinutesWarning: (minutes: number) => void;
  resetTimer: () => void;
  onNavigateSlideTimer: (
    targetPage: number,
    keepSlideTimer: boolean,
    isDifferentPage: boolean,
  ) => void;
  recordRemotePageChange: (targetPage: number) => void;
  resetRehearsalTracker: (page: number) => void;
  resetZoomLocal: () => void;
  handleResetZoom: () => void;
  setStrokesByPage: Dispatch<SetStateAction<Record<number, InkStroke[]>>>;
  setQrOverlay: Dispatch<SetStateAction<QrOverlayState>>;
  setNotesBundle: Dispatch<SetStateAction<DeckNotesBundle | null>>;
  setNoteFontSizePx: (px: number) => void;
  setIsEditingNotes: (editing: boolean) => void;
  clearLinkedNotesSource: () => void;
  applySidecarContent: (
    text: string,
    sidecarName: string,
    targetDeckId: string,
    targetFileName: string,
    totalDeckPages?: number,
  ) => Promise<DeckNotesBundle & { applied?: boolean }>;
  handleSidecarFile: (file: File) => Promise<void>;
  setExportMenuOpen: (open: boolean) => void;
  closeAllModals: () => void;
  setInfoMessage: (msg: string | null) => void;
  setErrorMessage: (msg: string | null) => void;
}

function filterStrokesForPageCount(
  strokes: Record<number, InkStroke[]>,
  numPages: number,
): Record<number, InkStroke[]> {
  const next: Record<number, InkStroke[]> = {};
  for (const [pageKey, list] of Object.entries(strokes)) {
    const p = Number.parseInt(pageKey, 10);
    if (Number.isInteger(p) && p >= 1 && p <= numPages && list.length > 0) {
      next[p] = list;
    }
  }
  return next;
}

export function useDeckLoader(bridgeRef: MutableRefObject<DeckLoaderBridge | null>) {
  const engineRef = useRef<PdfEngine | null>(null);
  const fileWatchRef = useRef<FileWatchService | null>(null);
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null);

  if (!engineRef.current) {
    engineRef.current = new PdfEngine();
  }
  if (!fileWatchRef.current) {
    fileWatchRef.current = new FileWatchService();
  }

  const [meta, setMeta] = useState<LoadedDeckMeta | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [jumpInputText, setJumpInputText] = useState<string>('1');
  const [cropMode, setCropMode] = useState<CropMode>('full');
  const [swapSplitHalves, setSwapSplitHalves] = useState<boolean>(false);
  const [splitBannerDismissed, setSplitBannerDismissed] = useState<boolean>(false);
  const [recentDecks, setRecentDecks] = useState<StoredDeckMeta[]>([]);
  const [fsAccessSupported] = useState<boolean>(() => isFileSystemAccessSupported());
  const [pdfWatchStatus, setPdfWatchStatus] = useState<WatchStatus>(() =>
    fileWatchRef.current!.getPdfStatus(),
  );

  const metaRef = useRef<LoadedDeckMeta | null>(meta);
  metaRef.current = meta;
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;
  const cropModeRef = useRef<CropMode>(cropMode);
  cropModeRef.current = cropMode;
  const swapSplitHalvesRef = useRef<boolean>(swapSplitHalves);
  swapSplitHalvesRef.current = swapSplitHalves;
  const splitBannerDismissedRef = useRef<boolean>(splitBannerDismissed);
  splitBannerDismissedRef.current = splitBannerDismissed;
  const deckOpSeqRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const typstCompiledHandlerRef = useRef<
    ((bytes: ArrayBuffer, fileName: string, queryResult: TypstPdfpcQueryResult | null) => Promise<void>) | null
  >(null);

  const typstLive = useTypstLiveCompile({
    onCompiledPdf: async (bytes, fileName, queryResult) => {
      if (typstCompiledHandlerRef.current) {
        await typstCompiledHandlerRef.current(bytes, fileName, queryResult);
      }
    },
  });

  const refreshRecentDecks = useCallback(async () => {
    const list = await storageService.listDecks();
    setRecentDecks(list);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribeStorageError = storageService.onStorageError((err) => {
      if (err.code === 'QUOTA_EXCEEDED') {
        bridgeRef.current?.setErrorMessage(
          'Storage quota exceeded: unable to persist deck data locally.',
        );
      }
    });
    return () => {
      mountedRef.current = false;
      unsubscribeStorageError();
      deckOpSeqRef.current += 1;
      fileWatchRef.current?.stopAll();
      void engineRef.current?.destroy();
    };
  }, [bridgeRef]);

  // Restore preferences & most recent deck from IndexedDB on initial mount
  useEffect(() => {
    let mounted = true;
    const opSeq = ++deckOpSeqRef.current;
    void (async () => {
      const deps = bridgeRef.current;
      if (!deps) return;
      const prefs = await storageService.getPrefs();
      if (!mounted || deckOpSeqRef.current !== opSeq) return;
      deps.restoreNotesPrefs(prefs);
      deps.restoreTimerPrefs(prefs);
      deps.restoreAnnotationPrefs(prefs);
      deps.restorePaneSplitRatio(prefs.paneSplitRatio);

      const decks = await storageService.listDecks();
      if (!mounted || deckOpSeqRef.current !== opSeq) return;
      setRecentDecks(decks);

      const recent = prefs.activeDeckId
        ? (await storageService.getDeck(prefs.activeDeckId)) ??
          (await storageService.getMostRecentDeck())
        : null;
      if (
        !mounted ||
        deckOpSeqRef.current !== opSeq ||
        !recent ||
        !recent.bytes ||
        recent.bytes.byteLength === 0
      ) {
        return;
      }

      try {
        const loadedMeta = await engineRef.current!.loadDeck(recent.bytes, recent.fileName);
        if (!mounted || deckOpSeqRef.current !== opSeq) return;
        const latestDeps = bridgeRef.current;
        if (!latestDeps) return;
        const restoredPage = Math.max(
          1,
          Math.min(loadedMeta.numPages, recent.currentPage ?? 1),
        );
        const restoredCrop = recent.cropMode ?? 'full';
        const restoredSwap = Boolean(recent.swapSplitHalves);

        setMeta(loadedMeta);
        setCurrentPage(restoredPage);
        setJumpInputText(String(restoredPage));
        setCropMode(restoredCrop);
        setSwapSplitHalves(restoredSwap);
        setSplitBannerDismissed(Boolean(recent.splitBannerDismissed));
        latestDeps.resetRehearsalTracker(restoredPage);

        const savedNotes = await storageService.getNotes(loadedMeta.deckId);
        if (!mounted || deckOpSeqRef.current !== opSeq) return;
        let activeNotes = savedNotes;
        if (!activeNotes) {
          activeNotes = createEmptyNotesBundle(
            loadedMeta.deckId,
            loadedMeta.fileName,
            loadedMeta.extractedNotes,
            loadedMeta.extractedPdfpcConfig,
            loadedMeta.extractedSlideTargets,
          );
          await storageService.saveNotes(activeNotes);
          if (!mounted || deckOpSeqRef.current !== opSeq) return;
        }
        latestDeps.setNotesBundle(activeNotes);
        const restoredQrUrl = sanitizeQrUrl(activeNotes.qrUrl);
        if (restoredQrUrl) {
          latestDeps.setQrOverlay({
            visible: false,
            url: restoredQrUrl,
            label: activeNotes.qrLabel ?? '',
          });
        }

        const derivedMin = deriveDurationMinutesFromSlides(activeNotes.slides);
        if (
          prefs.countdownMinutes === DEFAULT_PREFS.countdownMinutes &&
          derivedMin !== undefined &&
          activeNotes.globalTargetSeconds === DEFAULT_PREFS.countdownMinutes * 60
        ) {
          latestDeps.applyCountdownMinutes(derivedMin);
          const updatedBundle = { ...activeNotes, globalTargetSeconds: derivedMin * 60 };
          latestDeps.setNotesBundle(updatedBundle);
          await storageService.saveNotes(updatedBundle);
        } else if (
          prefs.countdownMinutes === DEFAULT_PREFS.countdownMinutes &&
          activeNotes.globalTargetSeconds > 0 &&
          activeNotes.globalTargetSeconds !== DEFAULT_PREFS.countdownMinutes * 60
        ) {
          const bundleMin = Math.max(1, Math.round(activeNotes.globalTargetSeconds / 60));
          latestDeps.applyCountdownMinutes(bundleMin);
        }
      } catch {
        // Ignore corrupt cached deck on startup
      }
    })();

    return () => {
      mounted = false;
    };
  }, [bridgeRef]);

  const navigateToSlide = useCallback(
    (targetPage: number) => {
      const currentMeta = metaRef.current;
      const deps = bridgeRef.current;
      if (!currentMeta || !deps) return;
      const clamped = Math.max(1, Math.min(currentMeta.numPages, Math.trunc(targetPage)));
      if (!Number.isFinite(clamped)) return;

      const prevPage = currentPageRef.current;
      const keepSlideTimer = isSameLogicalSlide(
        prevPage,
        clamped,
        currentMeta.pageLabels,
        currentMeta.numPages,
        deps.shareNotesByPageLabel,
      );
      deps.onNavigateSlideTimer(clamped, keepSlideTimer, clamped !== prevPage);

      currentPageRef.current = clamped;
      setCurrentPage(clamped);
      setJumpInputText(String(clamped));

      void storageService.updateDeckState(currentMeta.deckId, { currentPage: clamped });

      if (!deps.frozen) {
        deps.postSync({
          type: 'NAVIGATE',
          page: clamped,
          strokesForPage: deps.strokesByPage[clamped] ?? [],
        });
        deps.handleResetZoom();
      } else {
        deps.resetZoomLocal();
      }
    },
    [bridgeRef],
  );

  const applyRemotePageTarget = useCallback(
    (target: number) => {
      const currentMeta = metaRef.current;
      const deps = bridgeRef.current;
      if (!currentMeta || !deps) return;
      const prevPage = currentPageRef.current;
      if (target === prevPage) return;

      const keepSlideTimer = isSameLogicalSlide(
        prevPage,
        target,
        currentMeta.pageLabels,
        currentMeta.numPages,
        deps.shareNotesByPageLabel,
      );
      deps.onNavigateSlideTimer(target, keepSlideTimer, true);

      currentPageRef.current = target;
      setCurrentPage(target);
      setJumpInputText(String(target));
      void storageService.updateDeckState(currentMeta.deckId, { currentPage: target });

      if (!deps.frozen) {
        deps.handleResetZoom();
      } else {
        deps.resetZoomLocal();
      }
    },
    [bridgeRef],
  );

  const navigateRemoteDelta = useCallback(
    (delta: number) => {
      const currentMeta = metaRef.current;
      if (!currentMeta) return;
      const target = Math.max(1, Math.min(currentMeta.numPages, currentPageRef.current + delta));
      applyRemotePageTarget(target);
    },
    [applyRemotePageTarget],
  );

  const navigateRemoteEdge = useCallback(
    (edge: 'first' | 'last') => {
      const currentMeta = metaRef.current;
      if (!currentMeta) return;
      const target = edge === 'first' ? 1 : currentMeta.numPages;
      applyRemotePageTarget(target);
    },
    [applyRemotePageTarget],
  );

  const commitSlideJump = useCallback(
    (raw: string) => {
      const currentMeta = metaRef.current;
      if (!currentMeta) return;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= currentMeta.numPages) {
        navigateToSlide(parsed);
      } else {
        setJumpInputText(String(currentPageRef.current));
      }
    },
    [navigateToSlide],
  );

  const ingestPdfBytes = useCallback(
    async (
      bytes: ArrayBuffer,
      fileName: string,
      pairedSidecar?: { text: string; name: string },
      extraTypstQuery?: TypstPdfpcQueryResult | null,
      options?: { keepPdfWatch?: boolean },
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

      const opSeq = ++deckOpSeqRef.current;
      try {
        const clonedForStorage = bytes.slice(0);
        const rawMeta = await engineRef.current!.loadDeck(bytes, fileName);
        if (deckOpSeqRef.current !== opSeq) return;
        const mergedEmbedded = mergeEmbeddedWithTypstQuery(
          rawMeta.extractedNotes,
          rawMeta.extractedSlideTargets,
          rawMeta.extractedPdfpcConfig,
          extraTypstQuery,
        );
        const loadedMeta: LoadedDeckMeta = {
          ...rawMeta,
          extractedNotes: mergedEmbedded.notes,
          ...(mergedEmbedded.targets ? { extractedSlideTargets: mergedEmbedded.targets } : {}),
          ...(mergedEmbedded.pdfpcConfig
            ? { extractedPdfpcConfig: mergedEmbedded.pdfpcConfig }
            : {}),
        };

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
        if (deckOpSeqRef.current !== opSeq) return;
        await storageService.savePrefs({ activeDeckId: loadedMeta.deckId });
        if (deckOpSeqRef.current !== opSeq) return;
        await refreshRecentDecks();
        if (deckOpSeqRef.current !== opSeq) return;

        let bundle = await storageService.getNotes(loadedMeta.deckId);
        if (deckOpSeqRef.current !== opSeq) return;
        let applyDefaultMetadata = !pairedSidecar;

        if (pairedSidecar) {
          const baseForSidecar =
            bundle ??
            createEmptyNotesBundle(
              loadedMeta.deckId,
              loadedMeta.fileName,
              loadedMeta.extractedNotes,
              loadedMeta.extractedPdfpcConfig,
              loadedMeta.extractedSlideTargets,
            );
          deps.notesBundleRef.current = baseForSidecar;
          try {
            const appliedResult = await deps.applySidecarContent(
              pairedSidecar.text,
              pairedSidecar.name,
              loadedMeta.deckId,
              loadedMeta.fileName,
              loadedMeta.numPages,
            );
            if (deckOpSeqRef.current !== opSeq) return;
            const { applied: _applied, ...cleanBundle } = appliedResult;
            void _applied;
            bundle = cleanBundle;
            if (Object.keys(cleanBundle.slides).length === 0 && Object.keys(baseForSidecar.slides).length > 0) {
              applyDefaultMetadata = true;
            } else if (Object.keys(cleanBundle.slides).length === 0) {
              deps.setNotesBundle(cleanBundle);
            }
          } catch (sidecarErr) {
            if (deckOpSeqRef.current !== opSeq) return;
            applyDefaultMetadata = true;
            deps.setErrorMessage(
              `${deps.t.msgPairedSidecarParseFailed} "${pairedSidecar.name}" (${
                sidecarErr instanceof Error ? sidecarErr.message : String(sidecarErr)
              }).`,
            );
          }
        }

        if (applyDefaultMetadata) {
          if (!bundle) {
            bundle = createEmptyNotesBundle(
              loadedMeta.deckId,
              loadedMeta.fileName,
              loadedMeta.extractedNotes,
              loadedMeta.extractedPdfpcConfig,
              loadedMeta.extractedSlideTargets,
            );
            await storageService.saveNotes(bundle);
            if (deckOpSeqRef.current !== opSeq) return;
          }

          const derivedFromSlides = deriveDurationMinutesFromSlides(bundle.slides);
          const embeddedOrDerivedDuration =
            loadedMeta.extractedPdfpcConfig?.durationMinutes ??
            (bundle.globalTargetSeconds !== DEFAULT_PREFS.countdownMinutes * 60
              ? Math.max(1, Math.round(bundle.globalTargetSeconds / 60))
              : derivedFromSlides);

          if (embeddedOrDerivedDuration !== undefined) {
            deps.applyCountdownMinutes(embeddedOrDerivedDuration);
            await storageService.savePrefs({
              countdownMinutes: embeddedOrDerivedDuration,
            });
            if (deckOpSeqRef.current !== opSeq) return;
            if (bundle.globalTargetSeconds !== embeddedOrDerivedDuration * 60) {
              bundle = { ...bundle, globalTargetSeconds: embeddedOrDerivedDuration * 60 };
              await storageService.saveNotes(bundle);
              if (deckOpSeqRef.current !== opSeq) return;
            }
          }
          if (loadedMeta.extractedPdfpcConfig?.lastMinutes !== undefined) {
            deps.applyLastMinutesWarning(loadedMeta.extractedPdfpcConfig.lastMinutes);
          }
          if (loadedMeta.extractedPdfpcConfig?.noteFontSize) {
            const clampedFont = clampNoteFontSize(loadedMeta.extractedPdfpcConfig.noteFontSize);
            deps.setNoteFontSizePx(clampedFont);
          }
          deps.setNotesBundle(bundle);
          const bundleQrUrl = sanitizeQrUrl(bundle.qrUrl);
          if (bundleQrUrl) {
            deps.setQrOverlay({
              visible: false,
              url: bundleQrUrl,
              label: bundle.qrLabel ?? '',
            });
          }
        }

        if (deckOpSeqRef.current !== opSeq) return;
        deps.postSync({
          type: 'DECK_READY',
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
        });
      } catch (err) {
        if (deckOpSeqRef.current !== opSeq) return;
        deps.setErrorMessage(
          `${deps.t.msgPdfLoadFailed} "${fileName}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [bridgeRef, refreshRecentDecks],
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
        const mergedEmbedded = mergeEmbeddedWithTypstQuery(
          rawMeta.extractedNotes,
          rawMeta.extractedSlideTargets,
          rawMeta.extractedPdfpcConfig,
          extraTypstQuery,
        );
        const loadedMeta: LoadedDeckMeta = {
          ...rawMeta,
          extractedNotes: mergedEmbedded.notes,
          ...(mergedEmbedded.targets ? { extractedSlideTargets: mergedEmbedded.targets } : {}),
          ...(mergedEmbedded.pdfpcConfig
            ? { extractedPdfpcConfig: mergedEmbedded.pdfpcConfig }
            : {}),
        };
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
    [bridgeRef, refreshRecentDecks],
  );

  typstCompiledHandlerRef.current = async (bytes, fileName, queryResult) => {
    if (!metaRef.current) {
      await ingestPdfBytes(bytes, fileName, undefined, queryResult);
    } else {
      await hotReloadPdfBytes(bytes, fileName, queryResult);
    }
  };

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
  }, [bridgeRef, ingestPdfBytes, hotReloadPdfBytes]);

  const handleOpenRecentDeck = useCallback(
    async (deckId: string) => {
      const deps = bridgeRef.current;
      if (!deps) return;
      const opSeq = ++deckOpSeqRef.current;
      deps.setErrorMessage(null);
      deps.setInfoMessage(null);
      const record = await storageService.getDeck(deckId);
      if (deckOpSeqRef.current !== opSeq) return;
      if (!record || !record.bytes || record.bytes.byteLength === 0) {
        deps.setErrorMessage(deps.t.msgStoredDeckMissing);
        await refreshRecentDecks();
        return;
      }

      if (fileWatchRef.current) {
        fileWatchRef.current.stopPdfWatch();
        setPdfWatchStatus(fileWatchRef.current.getPdfStatus());
      }

      try {
        const loadedMeta = await engineRef.current!.loadDeck(record.bytes, record.fileName);
        if (deckOpSeqRef.current !== opSeq) return;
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
        if (deckOpSeqRef.current !== opSeq) return;
        await storageService.savePrefs({ activeDeckId: loadedMeta.deckId });
        if (deckOpSeqRef.current !== opSeq) return;
        await refreshRecentDecks();
        if (deckOpSeqRef.current !== opSeq) return;

        const savedNotes = await storageService.getNotes(loadedMeta.deckId);
        if (deckOpSeqRef.current !== opSeq) return;
        let activeNotes = savedNotes;
        if (!activeNotes) {
          activeNotes = createEmptyNotesBundle(
            loadedMeta.deckId,
            loadedMeta.fileName,
            loadedMeta.extractedNotes,
            loadedMeta.extractedPdfpcConfig,
            loadedMeta.extractedSlideTargets,
          );
          await storageService.saveNotes(activeNotes);
          if (deckOpSeqRef.current !== opSeq) return;
        }
        deps.setNotesBundle(activeNotes);
        const switchedQrUrl = sanitizeQrUrl(activeNotes.qrUrl);
        if (switchedQrUrl) {
          deps.setQrOverlay({
            visible: false,
            url: switchedQrUrl,
            label: activeNotes.qrLabel ?? '',
          });
        }

        const derivedMin = deriveDurationMinutesFromSlides(activeNotes.slides);
        const targetMin =
          activeNotes.globalTargetSeconds !== DEFAULT_PREFS.countdownMinutes * 60
            ? Math.max(1, Math.round(activeNotes.globalTargetSeconds / 60))
            : derivedMin;
        if (targetMin !== undefined) {
          deps.applyCountdownMinutes(targetMin);
          await storageService.savePrefs({ countdownMinutes: targetMin });
          if (deckOpSeqRef.current !== opSeq) return;
          if (activeNotes.globalTargetSeconds !== targetMin * 60) {
            const updatedBundle = { ...activeNotes, globalTargetSeconds: targetMin * 60 };
            deps.setNotesBundle(updatedBundle);
            await storageService.saveNotes(updatedBundle);
            if (deckOpSeqRef.current !== opSeq) return;
          }
        }

        if (deckOpSeqRef.current !== opSeq) return;
        deps.postSync({
          type: 'DECK_READY',
          deckId: loadedMeta.deckId,
          fileName: loadedMeta.fileName,
          byteLength: loadedMeta.byteLength,
        });
      } catch (err) {
        if (deckOpSeqRef.current !== opSeq) return;
        deps.setErrorMessage(
          `${deps.t.msgRestoreRecentDeckFailed} "${record.fileName}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [bridgeRef, refreshRecentDecks],
  );

  const handleDeleteRecentDeck = useCallback(
    async (deckId: string) => {
      await storageService.deleteDeck(deckId);
      await refreshRecentDecks();
    },
    [refreshRecentDecks],
  );

  const handleCloseDeck = useCallback(async () => {
    deckOpSeqRef.current += 1;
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
    await storageService.savePrefs({ activeDeckId: null });
    await refreshRecentDecks();
  }, [bridgeRef, refreshRecentDecks, typstLive]);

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
        deps?.setErrorMessage(`${deps.t.msgEmptyPdfNamed} "${file.name}" (0 bytes).`);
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
          deps.setErrorMessage(`${deps.t.msgEmptyPdfNamed} "${pdfFile.name}" (0 bytes).`);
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
    [bridgeRef, ingestPdfBytes],
  );

  const handleSelectCropMode = useCallback(
    (nextMode: CropMode) => {
      cropModeRef.current = nextMode;
      setCropMode(nextMode);
      if (metaRef.current) {
        void storageService.updateDeckState(metaRef.current.deckId, { cropMode: nextMode });
      }
      bridgeRef.current?.postSync({
        type: 'CROP_MODE',
        cropMode: nextMode,
        swapSplitHalves: swapSplitHalvesRef.current,
      });
    },
    [bridgeRef],
  );

  const handleToggleSwapSplit = useCallback(() => {
    if (cropModeRef.current === 'full') return;
    const nextSwap = !swapSplitHalvesRef.current;
    swapSplitHalvesRef.current = nextSwap;
    setSwapSplitHalves(nextSwap);
    if (metaRef.current) {
      void storageService.updateDeckState(metaRef.current.deckId, { swapSplitHalves: nextSwap });
    }
    bridgeRef.current?.postSync({
      type: 'CROP_MODE',
      cropMode: cropModeRef.current,
      swapSplitHalves: nextSwap,
    });
  }, [bridgeRef]);

  const handleDismissSplitSuggestion = useCallback(() => {
    splitBannerDismissedRef.current = true;
    setSplitBannerDismissed(true);
    if (metaRef.current) {
      void storageService.updateDeckState(metaRef.current.deckId, {
        splitBannerDismissed: true,
      });
    }
  }, []);

  const { slideRegion } = resolveSplitCropRegions(cropMode, swapSplitHalves);
  const showSplitSuggestionBanner =
    Boolean(meta) &&
    meta!.suggestedCropMode === 'split-horizontal' &&
    cropMode === 'full' &&
    !splitBannerDismissed;

  return {
    engine: engineRef.current,
    pdfFileInputRef,
    meta,
    currentPage,
    jumpInputText,
    setJumpInputText,
    cropMode,
    swapSplitHalves,
    recentDecks,
    fsAccessSupported,
    pdfWatchStatus,
    typstLive,
    slideRegion,
    showSplitSuggestionBanner,
    navigateToSlide,
    navigateRemoteDelta,
    navigateRemoteEdge,
    commitSlideJump,
    handleLaunchFileRequest,
    handleToggleWatchPdf,
    handleOpenRecentDeck,
    handleDeleteRecentDeck,
    handleCloseDeck,
    handleLoadSampleDeck,
    handlePdfFileChange,
    handleDrop,
    handleSelectCropMode,
    handleToggleSwapSplit,
    handleDismissSplitSuggestion,
  };
}
