import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearThumbnailCache,
  ThumbnailCanvas,
  ThumbnailRenderQueue,
} from '../../src/components/ThumbnailCanvas.tsx';
import { PdfEngine, type PdfPageLike } from '../../src/core/pdf/PdfEngine.ts';
import { isValidSyncMessage, SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import { computeTimerSnapshot } from '../../src/core/timer/TimerEngine.ts';
import { useDesktopPlatform } from '../../src/features/presenter/hooks/useDesktopPlatform.ts';

class MockBroadcastChannel {
  static channels = new Map<string, Set<MockBroadcastChannel>>();
  readonly name: string;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;

  constructor(name: string) {
    this.name = name;
    let set = MockBroadcastChannel.channels.get(name);
    if (!set) {
      set = new Set();
      MockBroadcastChannel.channels.set(name, set);
    }
    set.add(this);
  }

  postMessage(data: unknown): void {
    const peers = MockBroadcastChannel.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer !== this && peer.onmessage) {
        peer.onmessage({ data } as MessageEvent<unknown>);
      }
    }
  }

  close(): void {
    MockBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset(): void {
    MockBroadcastChannel.channels.clear();
  }
}

describe('PR-4 Performance & Coverage Hardening', () => {
  afterEach(() => {
    clearThumbnailCache();
    MockBroadcastChannel.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('ThumbnailCanvas renderPriority decoupling', () => {
    it('does not cancel or re-render when only renderPriority changes', async () => {
      const queue = new ThumbnailRenderQueue(2);
      const renderPageToCanvas = vi.fn(async () => ({
        cssWidth: 280,
        cssHeight: 136,
        pageNumber: 1,
      }));
      const mockEngine = {
        isLoaded: () => true,
        renderPageToCanvas,
        releaseCanvas: vi.fn(),
      } as unknown as PdfEngine;

      const { rerender, unmount } = render(
        <ThumbnailCanvas
          engine={mockEngine}
          deckId="deck-scroll"
          pageNumber={1}
          cropRegion="full"
          renderPriority={3}
          renderQueue={queue}
          testId="thumb-scroll-1"
          ariaLabel="Slide 1 thumbnail"
        />,
      );

      await waitFor(() => {
        expect(renderPageToCanvas).toHaveBeenCalledTimes(1);
      });

      // Simulate scrolling changing renderPriority multiple times
      rerender(
        <ThumbnailCanvas
          engine={mockEngine}
          deckId="deck-scroll"
          pageNumber={1}
          cropRegion="full"
          renderPriority={1}
          renderQueue={queue}
          testId="thumb-scroll-1"
          ariaLabel="Slide 1 thumbnail"
        />,
      );
      rerender(
        <ThumbnailCanvas
          engine={mockEngine}
          deckId="deck-scroll"
          pageNumber={1}
          cropRegion="full"
          renderPriority={0}
          renderQueue={queue}
          testId="thumb-scroll-1"
          ariaLabel="Slide 1 thumbnail"
        />,
      );

      await new Promise((r) => setTimeout(r, 20));
      expect(renderPageToCanvas).toHaveBeenCalledTimes(1);
      unmount();
    });
  });

  describe('PdfEngine lightweight Audience load & prefetch preservation', () => {
    it('skips outline/labels/annotations and reuses precomputedDeckId when skipMetadataExtraction is true', async () => {
      const getPageLabels = vi.fn(async () => ['1', '2']);
      const getOutline = vi.fn(async () => []);
      const getPage = vi.fn();

      const engine = new PdfEngine({
        pdfjs: {
          getDocument: () => ({
            promise: Promise.resolve({
              numPages: 2,
              getPageLabels,
              getPage,
              getOutline,
              getDestination: async () => null,
              getPageIndex: async () => -1,
              cleanup: async () => {},
              destroy: async () => {},
            }),
            destroy: async () => {},
          }),
        },
        disableWorker: true,
      });

      const meta = await engine.loadDeck(new Uint8Array([1, 2, 3, 4]), 'slides.pdf', {
        skipMetadataExtraction: true,
        precomputedDeckId: 'precomputed-audience-id',
      });

      expect(meta.deckId).toBe('precomputed-audience-id');
      expect(meta.numPages).toBe(2);
      expect(getPageLabels).not.toHaveBeenCalled();
      expect(getOutline).not.toHaveBeenCalled();
      expect(getPage).not.toHaveBeenCalled();
      await engine.destroy();
    });

    it('preserves in-flight desired prefetch entry when prefetchAdjacentPages is called again', async () => {
      let resolvePage2: (() => void) | null = null;
      const makePage = (idx: number): PdfPageLike => ({
        getViewport: () => ({
          width: 800,
          height: 450,
          scale: 1,
          convertToViewportPoint: (x: number, y: number) => [x, y],
        }),
        render: ({ canvas }) => {
          if (canvas) {
            canvas.width = 800;
            canvas.height = 450;
          }
          if (idx === 1 && !resolvePage2) {
            return {
              promise: new Promise<void>((resolve) => {
                resolvePage2 = resolve;
              }),
              cancel: vi.fn(),
            };
          }
          return { promise: Promise.resolve(), cancel: vi.fn() };
        },
        getAnnotations: async () => [],
        cleanup: vi.fn(),
      });

      const pages = [makePage(0), makePage(1), makePage(2)];
      const engine = new PdfEngine({
        pdfjs: {
          getDocument: () => ({
            promise: Promise.resolve({
              numPages: 3,
              getPageLabels: async () => null,
              getPage: async (n: number) => pages[n - 1]!,
              getOutline: async () => null,
              getDestination: async () => null,
              getPageIndex: async () => -1,
              cleanup: async () => {},
              destroy: async () => {},
            }),
            destroy: async () => {},
          }),
        },
        disableWorker: true,
      });

      await engine.loadDeck(new Uint8Array([9, 8, 7]), 'prefetch-keep.pdf', {
        skipMetadataExtraction: true,
        precomputedDeckId: 'prefetch-keep-id',
      });

      const opts = { targetWidth: 800, targetHeight: 450, dpr: 1, cropRegion: 'full' as const };
      engine.prefetchAdjacentPages(1, opts);
      await waitFor(() => {
        expect(resolvePage2).toBeTypeOf('function');
      });

      // Calling prefetchAdjacentPages again for same desired key must not discard the in-flight render
      engine.prefetchAdjacentPages(1, opts);
      resolvePage2!();
      await waitFor(() => {
        expect(engine.hasPrefetchedPage(2)).toBe(true);
      });
      await engine.destroy();
    });
  });

  describe('useDesktopPlatform Web beforeunload guard', () => {
    it('registers and removes beforeunload guard in Web mode based on guardEnabled', () => {
      const { result, unmount } = renderHook(() =>
        useDesktopPlatform({
          sessionId: 'sess-guard-test',
          audienceOpenFailedMessage: 'Failed',
          onBroadcastSnapshot: vi.fn(),
          onCloseGuardBlockedModal: vi.fn(),
          onPopupBlockedUrl: vi.fn(),
          onErrorMessage: vi.fn(),
          onLaunchFile: vi.fn(async () => {}),
        }),
      );

      // Initially disabled: beforeunload should not be prevented
      const evOff = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evOff);
      expect(evOff.defaultPrevented).toBe(false);

      // Enable guard -> beforeunload must call preventDefault
      act(() => {
        result.current.setGuardEnabled(true);
      });
      const evOn = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evOn);
      expect(evOn.defaultPrevented).toBe(true);

      // Disable guard -> beforeunload no longer prevented
      act(() => {
        result.current.setGuardEnabled(false);
      });
      const evOffAgain = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evOffAgain);
      expect(evOffAgain.defaultPrevented).toBe(false);

      unmount();
    });
  });

  describe('SyncBridge pruneStalePeers & malformed payload rejection', () => {
    const origBC = globalThis.BroadcastChannel;

    beforeEach(() => {
      MockBroadcastChannel.reset();
      (globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel =
        MockBroadcastChannel;
    });

    afterEach(() => {
      (globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = origBC;
    });

    it('marks peer disconnected after PEER_TIMEOUT_MS without heartbeats', () => {
      vi.useFakeTimers();
      const presenter = new SyncBridge('prune-sess', 'presenter');
      const audience = new SyncBridge('prune-sess', 'audience');

      const states: Array<{ connected: boolean; count: number }> = [];
      presenter.onConnectionChange((connected, count) => {
        states.push({ connected, count });
      });

      presenter.start();
      audience.start();
      expect(presenter.isConnected()).toBe(true);

      // Simulate audience crashing without sending BYE (close its channel & stop its timer)
      const audienceInternal = audience as unknown as {
        channel: MockBroadcastChannel | null;
        heartbeatTimer: ReturnType<typeof setInterval> | null;
      };
      if (audienceInternal.heartbeatTimer) {
        clearInterval(audienceInternal.heartbeatTimer);
        audienceInternal.heartbeatTimer = null;
      }
      audienceInternal.channel?.close();
      audienceInternal.channel = null;

      // Advance past PEER_TIMEOUT_MS (1600ms) + heartbeat interval (450ms)
      vi.advanceTimersByTime(2250);
      expect(presenter.isConnected()).toBe(false);
      expect(states.some((s) => s.connected === false && s.count === 0)).toBe(true);

      presenter.destroy();
    });

    it('rejects malformed SyncMessage payloads', () => {
      expect(isValidSyncMessage(null)).toBe(false);
      expect(isValidSyncMessage({ type: 'UNKNOWN_TYPE' })).toBe(false);
      expect(isValidSyncMessage({ type: 'NAVIGATE', page: 0 })).toBe(false);
      expect(isValidSyncMessage({ type: 'ZOOM_STATE', zoom: { scale: 0, panX: 0, panY: 0 } })).toBe(
        false,
      );
      expect(
        isValidSyncMessage({
          type: 'QR_OVERLAY',
          overlay: { visible: true, url: 'https://example.com', label: 123 },
        }),
      ).toBe(false);
      expect(
        isValidSyncMessage({
          type: 'STROKE_ADD',
          stroke: { id: 's1', page: 1, color: '#f00', width: 2, points: [{ x: Number.NaN, y: 0 }] },
        }),
      ).toBe(false);
    });
  });

  describe('TimerEngine pacingStatus boundary coverage', () => {
    const base = {
      running: true,
      accumulatedElapsedMs: 10_000,
      lastResumeTimestampMs: null,
      slideLastResumeTimestampMs: null,
      countdownMinutes: 10,
      lastMinutesWarning: 2,
      nowMs: 100_000,
    };

    it('covers idle, ahead, on-track, warning, and overtime boundaries with slideTargetSeconds', () => {
      // idle
      expect(
        computeTimerSnapshot({
          ...base,
          running: false,
          accumulatedElapsedMs: 0,
          slideAccumulatedElapsedMs: 0,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('idle');

      // ahead: <= 40% (40_000ms of 100_000ms)
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 40_000,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('ahead');

      // on-track: > 40% and < 80%
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 40_001,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('on-track');
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 79_999,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('on-track');

      // warning: >= 80% and <= 100%
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 80_000,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('warning');
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 100_000,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('warning');

      // overtime: > 100%
      expect(
        computeTimerSnapshot({
          ...base,
          slideAccumulatedElapsedMs: 100_001,
          slideTargetSeconds: 100,
        }).pacingStatus,
      ).toBe('overtime');
    });

    it('covers global on-track, warning (lastMinutesWarning), and overtime when no slideTargetSeconds', () => {
      // 10 min = 600_000ms, warning = 2 min = 120_000ms
      expect(
        computeTimerSnapshot({
          ...base,
          accumulatedElapsedMs: 479_999,
          slideAccumulatedElapsedMs: 0,
        }).pacingStatus,
      ).toBe('on-track');

      expect(
        computeTimerSnapshot({
          ...base,
          accumulatedElapsedMs: 480_000,
          slideAccumulatedElapsedMs: 0,
        }).pacingStatus,
      ).toBe('warning');

      expect(
        computeTimerSnapshot({
          ...base,
          accumulatedElapsedMs: 600_001,
          slideAccumulatedElapsedMs: 0,
        }).pacingStatus,
      ).toBe('overtime');
    });
  });
});
