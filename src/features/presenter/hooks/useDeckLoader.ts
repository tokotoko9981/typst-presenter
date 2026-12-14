import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  FileWatchService,
  isFileSystemAccessSupported,
  type WatchStatus,
} from '../../../core/files/FileWatchService.ts';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { DeckNotesBundle } from '../../../core/notes/types.ts';
import { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import type { CropMode, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import { resolveSplitCropRegions } from '../../../core/pdf/viewportMath.ts';
import { storageService } from '../../../core/storage/StorageService.ts';
import type { PresenterPrefs, StoredDeckMeta } from '../../../core/storage/types.ts';
import type { InkStroke, QrOverlayState, SyncMessage } from '../../../core/sync/types.ts';
import type { TypstPdfpcQueryResult } from '../../../core/typst/typstPdfpcParser.ts';
import { hydrateStartupDeckNotes } from './deck/deckNotesHydration.ts';
import { useDeckIngestion } from './deck/useDeckIngestion.ts';
import { useDeckNavigation } from './deck/useDeckNavigation.ts';
import { usePdfFileWatch } from './deck/usePdfFileWatch.ts';
import type { PresenterSnapshotState } from './useAudienceSync.ts';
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
    const isCurrent = () => mounted && deckOpSeqRef.current === opSeq;
    void (async () => {
      const deps = bridgeRef.current;
      if (!deps) return;
      const prefs = await storageService.getPrefs();
      if (!isCurrent()) return;
      deps.restoreNotesPrefs(prefs);
      deps.restoreTimerPrefs(prefs);
      deps.restoreAnnotationPrefs(prefs);
      deps.restorePaneSplitRatio(prefs.paneSplitRatio);

      const decks = await storageService.listDecks();
      if (!isCurrent()) return;
      setRecentDecks(decks);

      const recent = prefs.activeDeckId
        ? (await storageService.getDeck(prefs.activeDeckId)) ??
          (await storageService.getMostRecentDeck())
        : null;
      if (
        !isCurrent() ||
        !recent ||
        !recent.bytes ||
        recent.bytes.byteLength === 0
      ) {
        return;
      }

      try {
        const loadedMeta = await engineRef.current!.loadDeck(recent.bytes, recent.fileName);
        if (!isCurrent()) return;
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

        await hydrateStartupDeckNotes({
          loadedMeta,
          prefsCountdownMinutes: prefs.countdownMinutes,
          bridgeRef,
          isCurrent,
        });
      } catch {
        // Ignore corrupt cached deck on startup
      }
    })();

    return () => {
      mounted = false;
    };
  }, [bridgeRef]);

  const {
    navigateToSlide,
    navigateRemoteDelta,
    navigateRemoteEdge,
    commitSlideJump,
  } = useDeckNavigation({
    bridgeRef,
    metaRef,
    currentPageRef,
    setCurrentPage,
    setJumpInputText,
  });

  const {
    ingestPdfBytes,
    hotReloadPdfBytes,
    handleLaunchFileRequest,
    handleOpenRecentDeck,
    handleDeleteRecentDeck,
    handleCloseDeck,
    handleLoadSampleDeck,
    handlePdfFileChange,
    handleDrop,
  } = useDeckIngestion({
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
  });

  useLayoutEffect(() => {
    typstCompiledHandlerRef.current = async (bytes, fileName, queryResult) => {
      if (!metaRef.current) {
        await ingestPdfBytes(bytes, fileName, undefined, queryResult);
      } else {
        await hotReloadPdfBytes(bytes, fileName, queryResult);
      }
    };
  }, [ingestPdfBytes, hotReloadPdfBytes]);

  const { handleToggleWatchPdf } = usePdfFileWatch({
    bridgeRef,
    fileWatchRef,
    metaRef,
    mountedRef,
    setPdfWatchStatus,
    ingestPdfBytes,
    hotReloadPdfBytes,
  });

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
