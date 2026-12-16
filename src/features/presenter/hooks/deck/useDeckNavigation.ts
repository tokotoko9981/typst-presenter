import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { isSameLogicalSlide } from '../../../../core/notes/logicalSlides.ts';
import type { LoadedDeckMeta } from '../../../../core/pdf/types.ts';
import { storageService } from '../../../../core/storage/StorageService.ts';
import type { DeckLoaderBridge } from '../useDeckLoader.ts';

export interface UseDeckNavigationParams {
  bridgeRef: MutableRefObject<DeckLoaderBridge | null>;
  metaRef: MutableRefObject<LoadedDeckMeta | null>;
  currentPageRef: MutableRefObject<number>;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  setJumpInputText: Dispatch<SetStateAction<string>>;
}

export function useDeckNavigation({
  bridgeRef,
  metaRef,
  currentPageRef,
  setCurrentPage,
  setJumpInputText,
}: UseDeckNavigationParams) {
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
    [bridgeRef, currentPageRef, metaRef, setCurrentPage, setJumpInputText],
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
        deps.postSync({
          type: 'NAVIGATE',
          page: target,
          strokesForPage: deps.strokesByPage[target] ?? [],
        });
        deps.handleResetZoom();
      } else {
        deps.resetZoomLocal();
      }
    },
    [bridgeRef, currentPageRef, metaRef, setCurrentPage, setJumpInputText],
  );

  const navigateRemoteDelta = useCallback(
    (delta: number) => {
      const currentMeta = metaRef.current;
      if (!currentMeta) return;
      const target = Math.max(1, Math.min(currentMeta.numPages, currentPageRef.current + delta));
      applyRemotePageTarget(target);
    },
    [applyRemotePageTarget, currentPageRef, metaRef],
  );

  const navigateRemoteEdge = useCallback(
    (edge: 'first' | 'last') => {
      const currentMeta = metaRef.current;
      if (!currentMeta) return;
      const target = edge === 'first' ? 1 : currentMeta.numPages;
      applyRemotePageTarget(target);
    },
    [applyRemotePageTarget, metaRef],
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
    [currentPageRef, metaRef, navigateToSlide, setJumpInputText],
  );

  return {
    navigateToSlide,
    navigateRemoteDelta,
    navigateRemoteEdge,
    commitSlideJump,
  };
}
