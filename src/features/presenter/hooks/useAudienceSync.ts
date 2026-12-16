import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import type { CropMode, LoadedDeckMeta } from '../../../core/pdf/types.ts';
import { storageService } from '../../../core/storage/StorageService.ts';
import { SyncBridge } from '../../../core/sync/SyncBridge.ts';
import type {
  CurtainMode,
  InkStroke,
  NormalizedPoint,
  PointerTool,
  QrOverlayState,
  SyncMessage,
  ZoomState,
} from '../../../core/sync/types.ts';

export interface PresenterSnapshotState {
  meta: LoadedDeckMeta | null;
  currentPage: number;
  cropMode: CropMode;
  swapSplitHalves: boolean;
  curtainMode: CurtainMode;
  frozen: boolean;
  strokesByPage: Record<number, InkStroke[]>;
  inkVisible: boolean;
  pointerTool: PointerTool;
  laserColor: string;
  laserPoint?: NormalizedPoint | null;
  spotlightPoint?: NormalizedPoint | null;
  laserPointRef?: MutableRefObject<NormalizedPoint | null>;
  spotlightPointRef?: MutableRefObject<NormalizedPoint | null>;
  spotlightRadius: number;
  zoomState: ZoomState;
  qrOverlay: QrOverlayState;
  audienceProgressBar: boolean;
}

export type AudienceSyncCommand =
  | { type: 'navigateDelta'; delta: number }
  | { type: 'navigateFirst' }
  | { type: 'navigateLast' }
  | { type: 'toggleCurtain'; mode: 'black' | 'white' };

export interface UseAudienceSyncOptions {
  sessionId: string;
  syncBridgeRef: MutableRefObject<SyncBridge | null>;
  snapshot: PresenterSnapshotState;
  onSyncCommand: (cmd: AudienceSyncCommand) => void;
}

export function useAudienceSync({
  sessionId,
  syncBridgeRef,
  snapshot,
  onSyncCommand,
}: UseAudienceSyncOptions) {
  const [audienceConnected, setAudienceConnected] = useState<boolean>(false);

  const snapshotRef = useRef<PresenterSnapshotState>(snapshot);
  const onSyncCommandRef = useRef(onSyncCommand);

  useLayoutEffect(() => {
    snapshotRef.current = snapshot;
    onSyncCommandRef.current = onSyncCommand;
  });

  const broadcastStateSnapshot = useCallback(
    (override?: Partial<PresenterSnapshotState>) => {
      const s: PresenterSnapshotState = override
        ? { ...snapshotRef.current, ...override }
        : snapshotRef.current;
      const bridge = syncBridgeRef.current;
      const pageStrokes = s.strokesByPage[s.currentPage] ?? [];
      const resolvedLaserPoint =
        override && 'laserPoint' in override
          ? (override.laserPoint ?? null)
          : s.laserPointRef
            ? s.laserPointRef.current
            : (s.laserPoint ?? null);
      const resolvedSpotlightPoint =
        override && 'spotlightPoint' in override
          ? (override.spotlightPoint ?? null)
          : s.spotlightPointRef
            ? s.spotlightPointRef.current
            : (s.spotlightPoint ?? null);
      if (bridge) {
        bridge.post({
          type: 'STATE_SNAPSHOT',
          deckId: s.meta?.deckId ?? null,
          fileName: s.meta?.fileName ?? null,
          currentPage: s.currentPage,
          totalPages: s.meta?.numPages ?? 0,
          cropMode: s.cropMode,
          swapSplitHalves: s.swapSplitHalves,
          curtainMode: s.curtainMode,
          frozen: s.frozen,
          strokesForPage: pageStrokes,
          inkVisible: s.inkVisible,
          pointerTool: s.pointerTool,
          laserColor: s.laserColor,
          laserPoint: resolvedLaserPoint,
          spotlightPoint: resolvedSpotlightPoint,
          spotlightRadius: s.spotlightRadius,
          zoomState: s.zoomState,
          qrOverlay: s.qrOverlay,
          audienceProgressBar: s.audienceProgressBar,
        });
      }
      void storageService.saveSessionSnapshot({
        sessionId,
        deckId: s.meta?.deckId ?? null,
        fileName: s.meta?.fileName ?? null,
        currentPage: s.currentPage,
        totalPages: s.meta?.numPages ?? 0,
        cropMode: s.cropMode,
        swapSplitHalves: s.swapSplitHalves,
        curtainMode: s.curtainMode,
        frozen: s.frozen,
        audienceProgressBar: s.audienceProgressBar,
        updatedAt: Date.now(),
      });
    },
    [sessionId, syncBridgeRef],
  );

  // Initialize SyncBridge
  useEffect(() => {
    const bridge = new SyncBridge(sessionId, 'presenter');
    syncBridgeRef.current = bridge;

    const unsubConn = bridge.onConnectionChange((connected) => {
      setAudienceConnected(connected);
    });

    const unsubMsg = bridge.onMessage((msg: SyncMessage) => {
      if (msg.type === 'HELLO' && msg.role === 'audience') {
        broadcastStateSnapshot();
      } else if (msg.type === 'REQUEST_NAVIGATE') {
        onSyncCommandRef.current({ type: 'navigateDelta', delta: msg.delta });
      } else if (msg.type === 'REQUEST_ACTION') {
        if (msg.action === 'first') {
          onSyncCommandRef.current({ type: 'navigateFirst' });
        } else if (msg.action === 'last') {
          onSyncCommandRef.current({ type: 'navigateLast' });
        } else if (msg.action === 'toggle-blackout') {
          onSyncCommandRef.current({ type: 'toggleCurtain', mode: 'black' });
        } else if (msg.action === 'toggle-whiteout') {
          onSyncCommandRef.current({ type: 'toggleCurtain', mode: 'white' });
        }
      }
    });

    bridge.start();

    return () => {
      unsubConn();
      unsubMsg();
      bridge.destroy();
      syncBridgeRef.current = null;
    };
  }, [sessionId, syncBridgeRef, broadcastStateSnapshot]);

  const persistSnapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistSessionSnapshotNow = useCallback(() => {
    if (persistSnapshotTimerRef.current !== null) {
      clearTimeout(persistSnapshotTimerRef.current);
      persistSnapshotTimerRef.current = null;
    }
    const s = snapshotRef.current;
    void storageService.saveSessionSnapshot({
      sessionId,
      deckId: s.meta?.deckId ?? null,
      fileName: s.meta?.fileName ?? null,
      currentPage: s.currentPage,
      totalPages: s.meta?.numPages ?? 0,
      cropMode: s.cropMode,
      swapSplitHalves: s.swapSplitHalves,
      curtainMode: s.curtainMode,
      frozen: s.frozen,
      audienceProgressBar: s.audienceProgressBar,
      updatedAt: Date.now(),
    });
  }, [sessionId]);

  const schedulePersistSessionSnapshot = useCallback(() => {
    if (persistSnapshotTimerRef.current !== null) {
      clearTimeout(persistSnapshotTimerRef.current);
    }
    persistSnapshotTimerRef.current = setTimeout(() => {
      persistSnapshotTimerRef.current = null;
      persistSessionSnapshotNow();
    }, 150);
  }, [persistSessionSnapshotNow]);

  useEffect(() => {
    const flushOnHide = () => {
      if (persistSnapshotTimerRef.current !== null) {
        persistSessionSnapshotNow();
      }
    };
    window.addEventListener('pagehide', flushOnHide);
    return () => {
      window.removeEventListener('pagehide', flushOnHide);
      if (persistSnapshotTimerRef.current !== null) {
        clearTimeout(persistSnapshotTimerRef.current);
        persistSnapshotTimerRef.current = null;
      }
    };
  }, [persistSessionSnapshotNow]);

  const prevCoreSyncKeyRef = useRef<string | null>(null);

  // Broadcast full snapshot when core state changes; for page-only changes, NAVIGATE already synced
  // so we coalesce the IDB session snapshot write to avoid double IDB writes on rapid navigation.
  useEffect(() => {
    const coreKey = [
      snapshot.meta?.deckId ?? '',
      snapshot.cropMode,
      snapshot.swapSplitHalves ? '1' : '0',
      snapshot.curtainMode,
      snapshot.frozen ? '1' : '0',
      snapshot.inkVisible ? '1' : '0',
      snapshot.laserColor,
      snapshot.audienceProgressBar ? '1' : '0',
    ].join('|');

    if (prevCoreSyncKeyRef.current === coreKey) {
      schedulePersistSessionSnapshot();
      return;
    }
    prevCoreSyncKeyRef.current = coreKey;
    if (persistSnapshotTimerRef.current !== null) {
      clearTimeout(persistSnapshotTimerRef.current);
      persistSnapshotTimerRef.current = null;
    }
    broadcastStateSnapshot();
  }, [
    snapshot.meta?.deckId,
    snapshot.currentPage,
    snapshot.cropMode,
    snapshot.swapSplitHalves,
    snapshot.curtainMode,
    snapshot.frozen,
    snapshot.inkVisible,
    snapshot.laserColor,
    snapshot.audienceProgressBar,
    broadcastStateSnapshot,
    schedulePersistSessionSnapshot,
  ]);

  return {
    audienceConnected,
    broadcastStateSnapshot,
  };
}
