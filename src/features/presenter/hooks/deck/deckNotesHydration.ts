import type { MutableRefObject } from 'react';
import { createEmptyNotesBundle } from '../../../../core/notes/NotesManager.ts';
import type { DeckNotesBundle } from '../../../../core/notes/types.ts';
import type { LoadedDeckMeta } from '../../../../core/pdf/types.ts';
import { sanitizeQrUrl } from '../../../../core/qr/qrUrl.ts';
import {
  clampNoteFontSize,
  DEFAULT_PREFS,
  storageService,
} from '../../../../core/storage/StorageService.ts';
import type { InkStroke } from '../../../../core/sync/types.ts';
import {
  mergeEmbeddedWithTypstQuery,
  type TypstPdfpcQueryResult,
} from '../../../../core/typst/typstPdfpcParser.ts';
import type { DeckLoaderBridge } from '../useDeckLoader.ts';
import { deriveDurationMinutesFromSlides } from '../useSpeakerNotes.ts';

export function filterStrokesForPageCount(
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

export function mergeLoadedDeckMetaWithTypstQuery(
  rawMeta: LoadedDeckMeta,
  extraTypstQuery?: TypstPdfpcQueryResult | null,
): LoadedDeckMeta {
  const mergedEmbedded = mergeEmbeddedWithTypstQuery(
    rawMeta.extractedNotes,
    rawMeta.extractedSlideTargets,
    rawMeta.extractedPdfpcConfig,
    extraTypstQuery,
  );
  return {
    ...rawMeta,
    extractedNotes: mergedEmbedded.notes,
    ...(mergedEmbedded.targets ? { extractedSlideTargets: mergedEmbedded.targets } : {}),
    ...(mergedEmbedded.pdfpcConfig
      ? { extractedPdfpcConfig: mergedEmbedded.pdfpcConfig }
      : {}),
  };
}

export async function hydrateStartupDeckNotes({
  loadedMeta,
  prefsCountdownMinutes,
  bridgeRef,
  isCurrent,
}: {
  loadedMeta: LoadedDeckMeta;
  prefsCountdownMinutes: number;
  bridgeRef: MutableRefObject<DeckLoaderBridge | null>;
  isCurrent: () => boolean;
}): Promise<void> {
  const latestDeps = bridgeRef.current;
  if (!latestDeps) return;

  const savedNotes = await storageService.getNotes(loadedMeta.deckId);
  if (!isCurrent()) return;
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
    if (!isCurrent()) return;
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
    prefsCountdownMinutes === DEFAULT_PREFS.countdownMinutes &&
    derivedMin !== undefined &&
    activeNotes.globalTargetSeconds === DEFAULT_PREFS.countdownMinutes * 60
  ) {
    latestDeps.applyCountdownMinutes(derivedMin);
    const updatedBundle = { ...activeNotes, globalTargetSeconds: derivedMin * 60 };
    latestDeps.setNotesBundle(updatedBundle);
    await storageService.saveNotes(updatedBundle);
  } else if (
    prefsCountdownMinutes === DEFAULT_PREFS.countdownMinutes &&
    activeNotes.globalTargetSeconds > 0 &&
    activeNotes.globalTargetSeconds !== DEFAULT_PREFS.countdownMinutes * 60
  ) {
    const bundleMin = Math.max(1, Math.round(activeNotes.globalTargetSeconds / 60));
    latestDeps.applyCountdownMinutes(bundleMin);
  }
}

export async function hydrateRecentDeckNotes({
  loadedMeta,
  deps,
  isCurrent,
}: {
  loadedMeta: LoadedDeckMeta;
  deps: DeckLoaderBridge;
  isCurrent: () => boolean;
}): Promise<void> {
  const savedNotes = await storageService.getNotes(loadedMeta.deckId);
  if (!isCurrent()) return;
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
    if (!isCurrent()) return;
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
    if (!isCurrent()) return;
    if (activeNotes.globalTargetSeconds !== targetMin * 60) {
      const updatedBundle = { ...activeNotes, globalTargetSeconds: targetMin * 60 };
      deps.setNotesBundle(updatedBundle);
      await storageService.saveNotes(updatedBundle);
      if (!isCurrent()) return;
    }
  }
}

export async function hydrateIngestedDeckNotes({
  loadedMeta,
  pairedSidecar,
  deps,
  isCurrent,
}: {
  loadedMeta: LoadedDeckMeta;
  pairedSidecar?: { text: string; name: string };
  deps: DeckLoaderBridge;
  isCurrent: () => boolean;
}): Promise<void> {
  let bundle: DeckNotesBundle | null = await storageService.getNotes(loadedMeta.deckId);
  if (!isCurrent()) return;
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
      if (!isCurrent()) return;
      const { applied: _applied, ...cleanBundle } = appliedResult;
      void _applied;
      bundle = cleanBundle;
      if (
        Object.keys(cleanBundle.slides).length === 0 &&
        Object.keys(baseForSidecar.slides).length > 0
      ) {
        applyDefaultMetadata = true;
      } else if (Object.keys(cleanBundle.slides).length === 0) {
        deps.setNotesBundle(cleanBundle);
      }
    } catch (sidecarErr) {
      if (!isCurrent()) return;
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
      if (!isCurrent()) return;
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
      if (!isCurrent()) return;
      if (bundle.globalTargetSeconds !== embeddedOrDerivedDuration * 60) {
        bundle = { ...bundle, globalTargetSeconds: embeddedOrDerivedDuration * 60 };
        await storageService.saveNotes(bundle);
        if (!isCurrent()) return;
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
}
