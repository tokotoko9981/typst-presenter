import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  clampPaneSplitRatio,
  computeSplitRatioFromPointer,
  DEFAULT_PANE_SPLIT_RATIO,
  formatSplitFractions,
  getEffectiveSplitBounds,
  PANE_SPLIT_STEP,
  stepPaneSplitRatio,
} from '../../../core/layout/paneSplit.ts';
import { storageService } from '../../../core/storage/StorageService.ts';

export function usePaneSplit() {
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const paneSplitRatioRef = useRef<number>(DEFAULT_PANE_SPLIT_RATIO);
  const splitDragCleanupRef = useRef<(() => void) | null>(null);

  const [paneSplitRatio, setPaneSplitRatio] = useState<number>(DEFAULT_PANE_SPLIT_RATIO);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  paneSplitRatioRef.current = paneSplitRatio;

  useEffect(() => {
    return () => {
      splitDragCleanupRef.current?.();
      splitDragCleanupRef.current = null;
    };
  }, []);

  const restorePaneSplitRatio = useCallback((rawRatio: number | undefined) => {
    const restored = clampPaneSplitRatio(rawRatio ?? DEFAULT_PANE_SPLIT_RATIO);
    paneSplitRatioRef.current = restored;
    setPaneSplitRatio(restored);
  }, []);

  const commitPaneSplitRatio = useCallback((nextRatio: number) => {
    const clamped = clampPaneSplitRatio(nextRatio);
    paneSplitRatioRef.current = clamped;
    setPaneSplitRatio(clamped);
    void storageService.savePrefs({ paneSplitRatio: clamped });
  }, []);

  const handleSplitPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    splitDragCleanupRef.current?.();

    setIsDraggingSplit(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors in synthetic test environments
    }

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const updateFromClientX = (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next = computeSplitRatioFromPointer(clientX, rect.left, rect.width);
      paneSplitRatioRef.current = next;
      setPaneSplitRatio(next);
    };

    const onPointerMove = (ev: PointerEvent) => {
      updateFromClientX(ev.clientX);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      setIsDraggingSplit(false);
      splitDragCleanupRef.current = null;
    };

    const onPointerUp = (ev: PointerEvent) => {
      updateFromClientX(ev.clientX);
      cleanup();
      void storageService.savePrefs({ paneSplitRatio: paneSplitRatioRef.current });
    };

    splitDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }, []);

  const handleSplitDoubleClick = useCallback(() => {
    commitPaneSplitRatio(DEFAULT_PANE_SPLIT_RATIO);
  }, [commitPaneSplitRatio]);

  const handleSplitKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const containerWidth = splitContainerRef.current?.getBoundingClientRect().width;
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          e.stopPropagation();
          commitPaneSplitRatio(
            stepPaneSplitRatio(paneSplitRatioRef.current, -PANE_SPLIT_STEP, containerWidth),
          );
          break;
        case 'ArrowRight':
          e.preventDefault();
          e.stopPropagation();
          commitPaneSplitRatio(
            stepPaneSplitRatio(paneSplitRatioRef.current, PANE_SPLIT_STEP, containerWidth),
          );
          break;
        case 'Home':
          e.preventDefault();
          e.stopPropagation();
          commitPaneSplitRatio(getEffectiveSplitBounds(containerWidth).min);
          break;
        case 'End':
          e.preventDefault();
          e.stopPropagation();
          commitPaneSplitRatio(getEffectiveSplitBounds(containerWidth).max);
          break;
        case '0':
        case 'Enter':
          e.preventDefault();
          e.stopPropagation();
          commitPaneSplitRatio(DEFAULT_PANE_SPLIT_RATIO);
          break;
        default:
          break;
      }
    },
    [commitPaneSplitRatio],
  );

  const { leftFr, rightFr, leftPercent } = formatSplitFractions(paneSplitRatio);

  return {
    splitContainerRef,
    paneSplitRatio,
    isDraggingSplit,
    leftFr,
    rightFr,
    leftPercent,
    restorePaneSplitRatio,
    handleSplitPointerDown,
    handleSplitDoubleClick,
    handleSplitKeyDown,
  };
}
