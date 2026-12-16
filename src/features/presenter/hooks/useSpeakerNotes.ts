import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { pickNotesFileHandle } from '../../../core/files/FileWatchService.ts';
import { sanitizeQrUrl } from '../../../core/qr/qrUrl.ts';
import {
  detectNotesSourceFormat,
  evaluateDirectOverwrite,
  overwriteLinkedMarkdown,
  type LinkedNotesSource,
} from '../../../core/files/NotesFileSaver.ts';
import type { Locale, TranslationDict } from '../../../core/i18n/translations.ts';
import {
  createEmptyNotesBundle,
  exportNotesToJson,
  exportNotesToMarkdown,
  exportNotesToPdfpc,
  parseSidecarFileContent,
} from '../../../core/notes/NotesManager.ts';
import { hasRepeatedPageLabels, resolveNoteForPage } from '../../../core/notes/logicalSlides.ts';
import {
  DEFAULT_READING_SPEED_PRESET,
  estimateDeckTargetSeconds,
  estimateReadingSeconds,
  normalizeReadingSpeedPreset,
  type ReadingSpeedPreset,
} from '../../../core/notes/readingTime.ts';
import type { DeckNotesBundle } from '../../../core/notes/types.ts';
import type { LoadedDeckMeta } from '../../../core/pdf/types.ts';
import {
  pickNotesFilePath,
  readLocalTextFile,
  writeLocalTextFile,
} from '../../../core/platform/DesktopBridge.ts';
import {
  clampNoteFontSize,
  DEFAULT_PREFS,
  storageService,
} from '../../../core/storage/StorageService.ts';
import type { PresenterPrefs } from '../../../core/storage/types.ts';
import type { QrOverlayState } from '../../../core/sync/types.ts';

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  try {
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

export function deriveDurationMinutesFromSlides(
  slides: Record<number, { targetSeconds?: number }> | undefined,
): number | undefined {
  if (!slides) return undefined;
  let sumSeconds = 0;
  for (const entry of Object.values(slides)) {
    if (entry?.targetSeconds && Number.isFinite(entry.targetSeconds) && entry.targetSeconds > 0) {
      sumSeconds += entry.targetSeconds;
    }
  }
  if (sumSeconds <= 0) return undefined;
  return Math.max(1, Math.round(sumSeconds / 60));
}

export type ApplySidecarResult = DeckNotesBundle & { applied: boolean };

export interface SpeakerNotesTimerBridge {
  countdownMinutes: number;
  lastMinutesWarning: number;
  applyCountdownMinutes: (minutes: number) => void;
  applyLastMinutesWarning: (minutes: number) => void;
}

export interface UseSpeakerNotesOptions {
  locale: Locale;
  t: TranslationDict;
  meta: LoadedDeckMeta | null;
  currentPage: number;
  timerBridgeRef: MutableRefObject<SpeakerNotesTimerBridge>;
  tauriModeRef: MutableRefObject<boolean>;
  fsAccessSupported: boolean;
  setQrOverlay: Dispatch<SetStateAction<QrOverlayState>>;
  setInfoMessage: (msg: string | null) => void;
  setErrorMessage: (msg: string | null) => void;
  onCloseReadingTimePopover: () => void;
}

export function useSpeakerNotes({
  locale,
  t,
  meta,
  currentPage,
  timerBridgeRef,
  tauriModeRef,
  fsAccessSupported,
  setQrOverlay,
  setInfoMessage,
  setErrorMessage,
  onCloseReadingTimePopover,
}: UseSpeakerNotesOptions) {
  const sidecarFileInputRef = useRef<HTMLInputElement | null>(null);

  const [notesBundle, setNotesBundle] = useState<DeckNotesBundle | null>(null);
  const [noteFontSizePx, setNoteFontSizePx] = useState<number>(DEFAULT_PREFS.noteFontSizePx);
  const [isEditingNotes, setIsEditingNotes] = useState<boolean>(false);
  const [draftNoteText, setDraftNoteText] = useState<string>('');
  const [shareNotesByPageLabel, setShareNotesByPageLabel] = useState<boolean>(true);
  const [linkedNotesSource, setLinkedNotesSource] = useState<LinkedNotesSource | null>(null);
  const [slideTargetInputText, setSlideTargetInputText] = useState<string>('');
  const [readingSpeedPreset, setReadingSpeedPreset] = useState<ReadingSpeedPreset>(
    DEFAULT_READING_SPEED_PRESET,
  );

  const notesBundleRef = useRef<DeckNotesBundle | null>(notesBundle);
  notesBundleRef.current = notesBundle;
  const noteFontSizePxRef = useRef<number>(noteFontSizePx);
  noteFontSizePxRef.current = noteFontSizePx;
  const fontSizeOpSeqRef = useRef<number>(0);
  const metaRef = useRef<LoadedDeckMeta | null>(meta);
  metaRef.current = meta;

  const setNoteFontSizePxSynced = useCallback((px: number) => {
    noteFontSizePxRef.current = px;
    setNoteFontSizePx(px);
  }, []);

  const hasRepeatedLabels = useMemo(
    () => hasRepeatedPageLabels(meta?.pageLabels, meta?.numPages ?? 0),
    [meta?.pageLabels, meta?.numPages],
  );
  const resolvedNote = useMemo(
    () =>
      resolveNoteForPage(
        notesBundle?.slides,
        currentPage,
        meta?.pageLabels,
        meta?.numPages ?? 0,
        shareNotesByPageLabel,
      ),
    [notesBundle?.slides, currentPage, meta?.pageLabels, meta?.numPages, shareNotesByPageLabel],
  );
  const currentSlideEntry = resolvedNote.entry;
  const currentSlideMarkdown = currentSlideEntry?.markdown ?? '';
  const noteOwnerPage = resolvedNote.ownerPage;

  const targetSecondsByPage = useMemo(() => {
    const targets: Record<number, number | undefined> = {};
    if (notesBundle) {
      for (const [pageKey, entry] of Object.entries(notesBundle.slides)) {
        const pageNum = Number.parseInt(pageKey, 10);
        if (Number.isInteger(pageNum) && pageNum >= 1 && entry.targetSeconds !== undefined) {
          targets[pageNum] = entry.targetSeconds;
        }
      }
    }
    return targets;
  }, [notesBundle]);

  useEffect(() => {
    setSlideTargetInputText(
      currentSlideEntry?.targetSeconds ? String(currentSlideEntry.targetSeconds) : '',
    );
  }, [currentPage, currentSlideEntry?.targetSeconds]);

  const restoreNotesPrefs = useCallback((prefs: PresenterPrefs) => {
    setNoteFontSizePxSynced(clampNoteFontSize(prefs.noteFontSizePx));
    setShareNotesByPageLabel(prefs.shareNotesByPageLabel ?? true);
    setReadingSpeedPreset(normalizeReadingSpeedPreset(prefs.readingSpeedPreset));
  }, [setNoteFontSizePxSynced]);

  const updateGlobalTargetSeconds = useCallback((globalTargetSeconds: number) => {
    if (notesBundleRef.current) {
      const updatedBundle: DeckNotesBundle = {
        ...notesBundleRef.current,
        globalTargetSeconds,
      };
      setNotesBundle(updatedBundle);
      void storageService.saveNotes(updatedBundle);
    }
  }, []);

  const applySidecarContent = useCallback(
    async (
      text: string,
      sidecarName: string,
      targetDeckId: string,
      targetFileName: string,
      totalDeckPages?: number,
    ): Promise<ApplySidecarResult> => {
      const parsed = parseSidecarFileContent(text, sidecarName);
      const slideNums = Object.keys(parsed.slides)
        .map((k) => Number.parseInt(k, 10))
        .filter((n) => Number.isInteger(n) && n >= 1);
      const safeParsedQrUrl = sanitizeQrUrl(parsed.qrUrl);
      const parsedQrLabel =
        typeof parsed.qrLabel === 'string' && parsed.qrLabel.trim().length > 0
          ? parsed.qrLabel.trim()
          : undefined;
      const hasMeta =
        parsed.durationMinutes !== undefined ||
        parsed.lastMinutesWarning !== undefined ||
        parsed.noteFontSizePx !== undefined ||
        safeParsedQrUrl !== null ||
        parsedQrLabel !== undefined;

      if (slideNums.length === 0 && !hasMeta) {
        const fallbackBundle =
          notesBundleRef.current ??
          createEmptyNotesBundle(
            targetDeckId,
            targetFileName,
            metaRef.current?.extractedNotes,
            metaRef.current?.extractedPdfpcConfig,
          );
        setErrorMessage(`${t.msgSidecarNoNotesFound} (${sidecarName})`);
        return { ...fallbackBundle, applied: false };
      }

      const effectiveDuration =
        parsed.durationMinutes ?? deriveDurationMinutesFromSlides(parsed.slides);
      const nextDuration = effectiveDuration ?? timerBridgeRef.current.countdownMinutes;
      const nextWarning = parsed.lastMinutesWarning ?? timerBridgeRef.current.lastMinutesWarning;
      const nextFont = parsed.noteFontSizePx
        ? clampNoteFontSize(parsed.noteFontSizePx)
        : noteFontSizePxRef.current;

      if (effectiveDuration !== undefined) {
        timerBridgeRef.current.applyCountdownMinutes(effectiveDuration);
      }
      if (parsed.lastMinutesWarning !== undefined) {
        timerBridgeRef.current.applyLastMinutesWarning(parsed.lastMinutesWarning);
      }
      if (parsed.noteFontSizePx !== undefined) {
        setNoteFontSizePxSynced(nextFont);
      }

      await storageService.savePrefs({
        countdownMinutes: nextDuration,
        lastMinutesWarning: nextWarning,
        noteFontSizePx: nextFont,
      });

      const mergedSlides =
        slideNums.length > 0 ? parsed.slides : (notesBundleRef.current?.slides ?? {});
      const updatedBundle: DeckNotesBundle = {
        version: 1,
        deckId: targetDeckId,
        fileName: targetFileName,
        globalTargetSeconds: nextDuration * 60,
        lastMinutesWarning: nextWarning,
        ...(safeParsedQrUrl ? { qrUrl: safeParsedQrUrl } : {}),
        ...(parsedQrLabel ? { qrLabel: parsedQrLabel } : {}),
        noteFontSizePx: nextFont,
        slides: mergedSlides,
      };
      setNotesBundle(updatedBundle);
      await storageService.saveNotes(updatedBundle);
      if (safeParsedQrUrl || parsedQrLabel) {
        setQrOverlay((prev) => ({
          visible: prev.visible,
          url: safeParsedQrUrl ?? prev.url,
          label: parsedQrLabel ?? prev.label ?? '',
        }));
      }

      if (slideNums.length > 0) {
        let maxSlideNum = 0;
        for (const slideNum of slideNums) {
          if (slideNum > maxSlideNum) maxSlideNum = slideNum;
        }
        const exceedMsg =
          totalDeckPages !== undefined && maxSlideNum > totalDeckPages
            ? locale === 'ja'
              ? `（注意: PDF のページ数 ${totalDeckPages} を超えるノート ${maxSlideNum} が含まれています）`
              : ` (note: includes slide ${maxSlideNum}, which exceeds PDF page count ${totalDeckPages}).`
            : '';
        setInfoMessage(
          locale === 'ja'
            ? `${sidecarName} から ${slideNums.length} スライド分のノートを取り込みました${exceedMsg}`
            : `Imported notes for ${slideNums.length} slide(s) from "${sidecarName}"${exceedMsg}`,
        );
      } else if (hasMeta) {
        setInfoMessage(
          locale === 'ja'
            ? `${sidecarName} からタイマー／表示設定を取り込みました（既存ノートは維持しました）。`
            : `Imported timer/display metadata from "${sidecarName}" (existing notes kept).`,
        );
      }

      return { ...updatedBundle, applied: true };
    },
    [
      timerBridgeRef,
      setNoteFontSizePxSynced,
      locale,
      t,
      setQrOverlay,
      setInfoMessage,
      setErrorMessage,
    ],
  );

  const handleSidecarFile = useCallback(
    async (file: File) => {
      setErrorMessage(null);
      setInfoMessage(null);

      try {
        const text = await file.text();
        const currentMeta = metaRef.current;
        const result = await applySidecarContent(
          text,
          file.name,
          currentMeta?.deckId ?? 'unloaded-deck',
          currentMeta?.fileName ?? 'deck.pdf',
          currentMeta?.numPages,
        );
        if (result.applied) {
          setLinkedNotesSource(null);
        }
      } catch (err) {
        setInfoMessage(null);
        setErrorMessage(
          `${t.msgSidecarParseFailed} "${file.name}" (${
            err instanceof Error ? err.message : String(err)
          }).`,
        );
      }
    },
    [applySidecarContent, t.msgSidecarParseFailed, setErrorMessage, setInfoMessage],
  );

  const handleChooseNotesFile = useCallback(async () => {
    setErrorMessage(null);
    setInfoMessage(null);

    if (tauriModeRef.current) {
      try {
        const filePath = await pickNotesFilePath();
        if (!filePath) return;
        const text = await readLocalTextFile(filePath);
        const fileName = filePath.split(/[\\/]/).pop() || 'notes.md';
        const parsed = parseSidecarFileContent(text, fileName);
        const currentMeta = metaRef.current;
        const result = await applySidecarContent(
          text,
          fileName,
          currentMeta?.deckId ?? 'unloaded-deck',
          currentMeta?.fileName ?? 'deck.pdf',
          currentMeta?.numPages,
        );
        if (result.applied) {
          setLinkedNotesSource({
            kind: 'tauri-path',
            fileName,
            filePath,
            format: detectNotesSourceFormat(fileName),
            isMarpOrSlidev: Boolean(parsed.isMarpOrSlidev),
          });
        }
        return;
      } catch (err) {
        setErrorMessage(
          `${t.msgOpenNotesFailed} (${err instanceof Error ? err.message : String(err)}).`,
        );
        return;
      }
    }

    if (fsAccessSupported) {
      try {
        const handle = await pickNotesFileHandle();
        if (!handle) return;
        const file = await handle.getFile();
        const text = await file.text();
        const parsed = parseSidecarFileContent(text, handle.name);
        const currentMeta = metaRef.current;
        const result = await applySidecarContent(
          text,
          handle.name,
          currentMeta?.deckId ?? 'unloaded-deck',
          currentMeta?.fileName ?? 'deck.pdf',
          currentMeta?.numPages,
        );
        if (result.applied) {
          setLinkedNotesSource({
            kind: 'fs-handle',
            fileName: handle.name,
            handle,
            format: detectNotesSourceFormat(handle.name),
            isMarpOrSlidev: Boolean(parsed.isMarpOrSlidev),
          });
        }
        return;
      } catch (err) {
        setErrorMessage(
          `${t.msgOpenNotesFailed} (${err instanceof Error ? err.message : String(err)}).`,
        );
        return;
      }
    }

    sidecarFileInputRef.current?.click();
  }, [
    applySidecarContent,
    fsAccessSupported,
    tauriModeRef,
    t.msgOpenNotesFailed,
    setErrorMessage,
    setInfoMessage,
  ]);

  const handleSidecarFileChange = useCallback(
    async (e: ReactChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      await handleSidecarFile(file);
    },
    [handleSidecarFile],
  );

  const commitSlideTargetInput = useCallback(
    async (raw: string) => {
      if (!meta) return;
      const trimmed = raw.trim();
      const parsed = trimmed === '' ? 0 : Number.parseInt(trimmed, 10);
      const nextSeconds = Number.isFinite(parsed) && parsed > 0 ? Math.min(3600, parsed) : undefined;
      setSlideTargetInputText(nextSeconds !== undefined ? String(nextSeconds) : '');

      const baseBundle =
        notesBundle ??
        createEmptyNotesBundle(
          meta.deckId,
          meta.fileName,
          meta.extractedNotes,
          meta.extractedPdfpcConfig,
          meta.extractedSlideTargets,
        );
      const prevEntry = baseBundle.slides[noteOwnerPage] ?? currentSlideEntry;
      const nextEntry = {
        markdown: prevEntry?.markdown ?? '',
        ...(nextSeconds !== undefined ? { targetSeconds: nextSeconds } : {}),
        updatedAt: Date.now(),
        source: 'manual' as const,
      };
      const updatedBundle: DeckNotesBundle = {
        ...baseBundle,
        slides: {
          ...baseBundle.slides,
          [noteOwnerPage]: nextEntry,
        },
      };
      setNotesBundle(updatedBundle);
      await storageService.saveNotes(updatedBundle);
    },
    [meta, notesBundle, noteOwnerPage, currentSlideEntry],
  );

  const openNotesEditor = useCallback(() => {
    setDraftNoteText(currentSlideMarkdown);
    setIsEditingNotes(true);
  }, [currentSlideMarkdown]);

  const saveNotesEditor = useCallback(async () => {
    if (!meta) {
      setIsEditingNotes(false);
      return;
    }
    const baseBundle =
      notesBundle ??
      createEmptyNotesBundle(
        meta.deckId,
        meta.fileName,
        meta.extractedNotes,
        meta.extractedPdfpcConfig,
        meta.extractedSlideTargets,
      );
    const existingTarget =
      baseBundle.slides[noteOwnerPage]?.targetSeconds ?? currentSlideEntry?.targetSeconds;
    const updatedBundle: DeckNotesBundle = {
      ...baseBundle,
      slides: {
        ...baseBundle.slides,
        [noteOwnerPage]: {
          markdown: draftNoteText,
          ...(existingTarget !== undefined ? { targetSeconds: existingTarget } : {}),
          updatedAt: Date.now(),
          source: 'manual',
        },
      },
    };
    setNotesBundle(updatedBundle);
    setIsEditingNotes(false);
    await storageService.saveNotes(updatedBundle);
  }, [meta, notesBundle, noteOwnerPage, currentSlideEntry?.targetSeconds, draftNoteText]);

  const handleAdjustFontSize = useCallback(
    async (delta: number) => {
      const opSeq = ++fontSizeOpSeqRef.current;
      const nextPx = clampNoteFontSize(noteFontSizePxRef.current + delta);
      noteFontSizePxRef.current = nextPx;
      setNoteFontSizePx(nextPx);
      await storageService.savePrefs({ noteFontSizePx: nextPx });
      if (fontSizeOpSeqRef.current !== opSeq) return;
      const latestBundle = notesBundleRef.current;
      if (latestBundle) {
        const updated: DeckNotesBundle = {
          ...latestBundle,
          noteFontSizePx: noteFontSizePxRef.current,
        };
        notesBundleRef.current = updated;
        setNotesBundle(updated);
        await storageService.saveNotes(updated);
      }
    },
    [],
  );

  const handleImportEmbeddedNotes = useCallback(async () => {
    if (!meta) return;
    const extractedEntries = Object.entries(meta.extractedNotes ?? {});
    if (extractedEntries.length === 0) {
      setInfoMessage(t.msgNoEmbeddedNotes);
      return;
    }
    const freshBundle = createEmptyNotesBundle(
      meta.deckId,
      meta.fileName,
      meta.extractedNotes,
      meta.extractedPdfpcConfig,
      meta.extractedSlideTargets,
    );
    setNotesBundle(freshBundle);
    await storageService.saveNotes(freshBundle);
    setInfoMessage(
      locale === 'ja'
        ? `${extractedEntries.length} スライド分の埋め込みノートを取り込みました。`
        : `Imported embedded notes for ${extractedEntries.length} slide(s).`,
    );
  }, [meta, locale, t.msgNoEmbeddedNotes, setInfoMessage]);

  const handleExportNotes = useCallback(
    (format: 'md' | 'json' | 'pdfpc') => {
      setErrorMessage(null);
      const baseName = (meta?.fileName ?? 'deck').replace(/\.pdf$/i, '');
      const bundle =
        notesBundle ??
        createEmptyNotesBundle(meta?.deckId ?? 'deck', meta?.fileName ?? 'deck.pdf');
      const numPages = meta?.numPages ?? 1;

      try {
        let exportedFileName: string;
        if (format === 'md') {
          const content = exportNotesToMarkdown(bundle, numPages);
          exportedFileName = `${baseName}-notes.md`;
          triggerTextDownload(exportedFileName, content, 'text/markdown;charset=utf-8');
        } else if (format === 'json') {
          const content = exportNotesToJson(bundle);
          exportedFileName = `${baseName}-notes.json`;
          triggerTextDownload(exportedFileName, content, 'application/json;charset=utf-8');
        } else {
          const content = exportNotesToPdfpc(bundle, numPages, meta?.pageLabels);
          exportedFileName = `${baseName}.pdfpc`;
          triggerTextDownload(exportedFileName, content, 'application/json;charset=utf-8');
        }
        setInfoMessage(`${t.msgExportNotesSuccess} ${exportedFileName}`);
      } catch (err) {
        setInfoMessage(null);
        setErrorMessage(
          `${t.msgExportNotesFailed} (${err instanceof Error ? err.message : String(err)}).`,
        );
      }
    },
    [
      meta?.fileName,
      meta?.deckId,
      meta?.numPages,
      meta?.pageLabels,
      notesBundle,
      t.msgExportNotesSuccess,
      t.msgExportNotesFailed,
      setInfoMessage,
      setErrorMessage,
    ],
  );

  const handleOverwriteLinkedMarkdown = useCallback(async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    const evalResult = evaluateDirectOverwrite(linkedNotesSource);
    if (!evalResult.allowed) {
      if (evalResult.reason === 'marp-slidev-protected') {
        setErrorMessage(t.msgOverwriteMarpProtected);
        return;
      }
      handleExportNotes('md');
      return;
    }

    const bundle =
      notesBundle ??
      createEmptyNotesBundle(meta?.deckId ?? 'deck', meta?.fileName ?? 'deck.pdf');
    const content = exportNotesToMarkdown(bundle, meta?.numPages ?? 1);
    try {
      await overwriteLinkedMarkdown(linkedNotesSource, content, writeLocalTextFile);
      setInfoMessage(`${t.msgOverwriteMdSuccess} ${linkedNotesSource!.fileName}`);
    } catch (err) {
      setErrorMessage(
        `${t.msgOverwriteFailed} "${linkedNotesSource!.fileName}" (${
          err instanceof Error ? err.message : String(err)
        }).`,
      );
    }
  }, [
    linkedNotesSource,
    notesBundle,
    meta?.deckId,
    meta?.fileName,
    meta?.numPages,
    handleExportNotes,
    t.msgOverwriteMarpProtected,
    t.msgOverwriteMdSuccess,
    t.msgOverwriteFailed,
    setErrorMessage,
    setInfoMessage,
  ]);

  const handleApplyActualAsTargets = useCallback(
    async (targets: Record<number, number>) => {
      if (!meta) return;
      const baseBundle =
        notesBundle ??
        createEmptyNotesBundle(
          meta.deckId,
          meta.fileName,
          meta.extractedNotes,
          meta.extractedPdfpcConfig,
        );
      const now = Date.now();
      const nextSlides = { ...baseBundle.slides };
      let appliedCount = 0;

      for (const [pageStr, seconds] of Object.entries(targets)) {
        const pageNum = Number.parseInt(pageStr, 10);
        if (!Number.isInteger(pageNum) || pageNum < 1) continue;
        if (!Number.isFinite(seconds) || seconds <= 0) continue;
        const existing = nextSlides[pageNum];
        nextSlides[pageNum] = {
          markdown: existing?.markdown ?? '',
          targetSeconds: Math.round(seconds),
          updatedAt: now,
          source: 'manual',
        };
        appliedCount += 1;
      }

      const updatedBundle: DeckNotesBundle = {
        ...baseBundle,
        slides: nextSlides,
      };
      setNotesBundle(updatedBundle);
      await storageService.saveNotes(updatedBundle);
      setInfoMessage(
        locale === 'ja'
          ? `${appliedCount} スライド分の実測時間を目標時間へ反映しました。`
          : `Applied actual rehearsal times as slide targets for ${appliedCount} slide(s).`,
      );
    },
    [meta, notesBundle, locale, setInfoMessage],
  );

  const activeSlideScript = isEditingNotes ? draftNoteText : currentSlideMarkdown;
  const currentReadingEstimate = useMemo(
    () => estimateReadingSeconds(activeSlideScript, readingSpeedPreset),
    [activeSlideScript, readingSpeedPreset],
  );

  const missingReadingEstimate = useMemo(
    () =>
      estimateDeckTargetSeconds({
        totalPages: meta?.numPages ?? 0,
        slides: notesBundle?.slides,
        pageLabels: meta?.pageLabels,
        shareNotesByPageLabel,
        preset: readingSpeedPreset,
        mode: 'missing-only',
      }),
    [meta?.numPages, meta?.pageLabels, notesBundle?.slides, shareNotesByPageLabel, readingSpeedPreset],
  );

  const overwriteReadingEstimate = useMemo(
    () =>
      estimateDeckTargetSeconds({
        totalPages: meta?.numPages ?? 0,
        slides: notesBundle?.slides,
        pageLabels: meta?.pageLabels,
        shareNotesByPageLabel,
        preset: readingSpeedPreset,
        mode: 'overwrite-all',
      }),
    [meta?.numPages, meta?.pageLabels, notesBundle?.slides, shareNotesByPageLabel, readingSpeedPreset],
  );

  const handleChangeReadingSpeedPreset = useCallback((preset: ReadingSpeedPreset) => {
    setReadingSpeedPreset(preset);
    void storageService.savePrefs({ readingSpeedPreset: preset });
  }, []);

  const handleChangeShareNotesByPageLabel = useCallback((next: boolean) => {
    setShareNotesByPageLabel(next);
    void storageService.savePrefs({ shareNotesByPageLabel: next });
  }, []);

  const handleApplyEstimatedTargets = useCallback(
    async (targets: Record<number, number>) => {
      if (!meta) return;
      const entries = Object.entries(targets);
      if (entries.length === 0) {
        onCloseReadingTimePopover();
        return;
      }

      const baseBundle =
        notesBundle ??
        createEmptyNotesBundle(
          meta.deckId,
          meta.fileName,
          meta.extractedNotes,
          meta.extractedPdfpcConfig,
          meta.extractedSlideTargets,
        );
      const now = Date.now();
      const nextSlides = { ...baseBundle.slides };
      let appliedCount = 0;

      for (const [pageStr, seconds] of entries) {
        const pageNum = Number.parseInt(pageStr, 10);
        if (!Number.isInteger(pageNum) || pageNum < 1) continue;
        if (!Number.isFinite(seconds) || seconds <= 0) continue;
        const existing = nextSlides[pageNum];
        nextSlides[pageNum] = {
          markdown: existing?.markdown ?? '',
          targetSeconds: Math.round(seconds),
          updatedAt: now,
          source: 'manual',
        };
        appliedCount += 1;
      }

      const updatedBundle: DeckNotesBundle = {
        ...baseBundle,
        slides: nextSlides,
      };
      setNotesBundle(updatedBundle);
      if (targets[noteOwnerPage] !== undefined) {
        setSlideTargetInputText(String(targets[noteOwnerPage]));
      }
      onCloseReadingTimePopover();
      await storageService.saveNotes(updatedBundle);
      setInfoMessage(t.readingTimeAppliedToast.replace('{count}', String(appliedCount)));
    },
    [
      meta,
      notesBundle,
      noteOwnerPage,
      t.readingTimeAppliedToast,
      onCloseReadingTimePopover,
      setInfoMessage,
    ],
  );

  return {
    sidecarFileInputRef,
    notesBundle,
    setNotesBundle,
    notesBundleRef,
    noteFontSizePx,
    setNoteFontSizePx: setNoteFontSizePxSynced,
    isEditingNotes,
    setIsEditingNotes,
    draftNoteText,
    setDraftNoteText,
    shareNotesByPageLabel,
    linkedNotesSource,
    clearLinkedNotesSource: useCallback(() => setLinkedNotesSource(null), []),
    slideTargetInputText,
    setSlideTargetInputText,
    readingSpeedPreset,
    hasRepeatedLabels,
    resolvedNote,
    currentSlideEntry,
    currentSlideMarkdown,
    targetSecondsByPage,
    currentReadingEstimate,
    missingReadingEstimate,
    overwriteReadingEstimate,
    restoreNotesPrefs,
    updateGlobalTargetSeconds,
    applySidecarContent,
    handleSidecarFile,
    handleChooseNotesFile,
    handleSidecarFileChange,
    commitSlideTargetInput,
    openNotesEditor,
    saveNotesEditor,
    handleAdjustFontSize,
    handleImportEmbeddedNotes,
    handleExportNotes,
    handleOverwriteLinkedMarkdown,
    handleApplyActualAsTargets,
    handleChangeReadingSpeedPreset,
    handleChangeShareNotesByPageLabel,
    handleApplyEstimatedTargets,
  };
}
