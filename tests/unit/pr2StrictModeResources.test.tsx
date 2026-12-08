import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChimeEngine } from '../../src/core/audio/ChimeEngine.ts';
import type { LaunchFileRequest } from '../../src/core/platform/types.ts';
import { useChimeAlerts } from '../../src/features/presenter/hooks/useChimeAlerts.ts';
import {
  resetInitialLaunchFileCacheForTests,
  useDesktopPlatform,
} from '../../src/features/presenter/hooks/useDesktopPlatform.ts';

const bridgeMocks = vi.hoisted(() => ({
  forceCloseApp: vi.fn(async () => {}),
  getLaunchFile: vi.fn<() => Promise<LaunchFileRequest | null>>(async () => null),
  isTauriRuntime: vi.fn(() => true),
  launchAudienceDisplay: vi.fn(async () => ({ opened: true, mode: 'tauri' as const })),
  listAvailableMonitors: vi.fn(async () => []),
  onCloseGuardBlocked: vi.fn(async () => () => {}),
  onOpenLaunchFile: vi.fn(async () => () => {}),
  selectDefaultAudienceMonitor: vi.fn(() => null),
  setCloseGuard: vi.fn(async (_enabled: boolean) => {}),
  supportsWebScreenDetails: vi.fn(() => false),
}));

vi.mock('../../src/core/platform/DesktopBridge.ts', () => bridgeMocks);

interface MockAudioContextInstance {
  id: number;
  state: string;
  currentTime: number;
  destination: Record<string, never>;
  oscillatorCount: number;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  createOscillator: () => {
    type: string;
    frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  };
  createGain: () => {
    gain: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
  };
}

function installMockAudioContext() {
  const instances: MockAudioContextInstance[] = [];
  const origAudio = (window as unknown as { AudioContext?: unknown }).AudioContext;

  function MockAudioContext() {
    const instance: MockAudioContextInstance = {
      id: instances.length + 1,
      state: 'running',
      currentTime: 1.0,
      destination: {},
      oscillatorCount: 0,
      resume: vi.fn(async () => {
        instance.state = 'running';
      }),
      close: vi.fn(async () => {
        instance.state = 'closed';
      }),
      createOscillator: () => {
        instance.oscillatorCount += 1;
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      },
      createGain: () => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }),
    };
    instances.push(instance);
    return instance;
  }

  (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

  return {
    instances,
    restore: () => {
      (window as unknown as { AudioContext?: unknown }).AudioContext = origAudio;
    },
  };
}

describe('PR-2 StrictMode & resource management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetInitialLaunchFileCacheForTests();
    bridgeMocks.isTauriRuntime.mockReturnValue(true);
    bridgeMocks.supportsWebScreenDetails.mockReturnValue(false);
    bridgeMocks.listAvailableMonitors.mockResolvedValue([]);
    bridgeMocks.onCloseGuardBlocked.mockResolvedValue(() => {});
    bridgeMocks.onOpenLaunchFile.mockResolvedValue(() => {});
    bridgeMocks.launchAudienceDisplay.mockResolvedValue({ opened: true, mode: 'tauri' });
    bridgeMocks.setCloseGuard.mockResolvedValue(undefined);
    bridgeMocks.getLaunchFile.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('useDesktopPlatform', () => {
    it('delivers one-shot getLaunchFile exactly once under React StrictMode without losing it', async () => {
      const launchReq: LaunchFileRequest = { path: '/tmp/talk.pdf', kind: 'pdf' };
      let consumed = false;
      bridgeMocks.getLaunchFile.mockImplementation(async () => {
        if (consumed) return null;
        consumed = true;
        return launchReq;
      });

      const onLaunchFile = vi.fn(async () => {});

      renderHook(
        () =>
          useDesktopPlatform({
            sessionId: 'sess-strict',
            audienceOpenFailedMessage: 'failed',
            onBroadcastSnapshot: vi.fn(),
            onCloseGuardBlockedModal: vi.fn(),
            onPopupBlockedUrl: vi.fn(),
            onErrorMessage: vi.fn(),
            onLaunchFile,
          }),
        {
          wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
        },
      );

      await waitFor(() => {
        expect(onLaunchFile).toHaveBeenCalledTimes(1);
      });
      expect(onLaunchFile).toHaveBeenCalledWith(launchReq);
      expect(bridgeMocks.getLaunchFile).toHaveBeenCalledTimes(1);
    });

    it('reuses cached getLaunchFile promise when first mount unmounts before resolution and remounts', async () => {
      const launchReq: LaunchFileRequest = { path: '/tmp/slides.typ', kind: 'typ' };
      let resolveLaunchFile!: (value: LaunchFileRequest | null) => void;
      const pendingLaunch = new Promise<LaunchFileRequest | null>((resolve) => {
        resolveLaunchFile = resolve;
      });

      let callCount = 0;
      bridgeMocks.getLaunchFile.mockImplementation(() => {
        callCount += 1;
        return callCount === 1 ? pendingLaunch : Promise.resolve(null);
      });

      const onLaunchFile1 = vi.fn(async () => {});
      const hook1 = renderHook(() =>
        useDesktopPlatform({
          sessionId: 'sess-1',
          audienceOpenFailedMessage: 'failed',
          onBroadcastSnapshot: vi.fn(),
          onCloseGuardBlockedModal: vi.fn(),
          onPopupBlockedUrl: vi.fn(),
          onErrorMessage: vi.fn(),
          onLaunchFile: onLaunchFile1,
        }),
      );

      await waitFor(() => {
        expect(bridgeMocks.getLaunchFile).toHaveBeenCalledTimes(1);
      });

      // Unmount first instance while getLaunchFile() is still pending
      hook1.unmount();

      const onLaunchFile2 = vi.fn(async () => {});
      renderHook(() =>
        useDesktopPlatform({
          sessionId: 'sess-2',
          audienceOpenFailedMessage: 'failed',
          onBroadcastSnapshot: vi.fn(),
          onCloseGuardBlockedModal: vi.fn(),
          onPopupBlockedUrl: vi.fn(),
          onErrorMessage: vi.fn(),
          onLaunchFile: onLaunchFile2,
        }),
      );

      await act(async () => {
        resolveLaunchFile(launchReq);
        await pendingLaunch;
      });

      await waitFor(() => {
        expect(onLaunchFile2).toHaveBeenCalledTimes(1);
      });
      expect(onLaunchFile2).toHaveBeenCalledWith(launchReq);
      expect(onLaunchFile1).not.toHaveBeenCalled();
      expect(bridgeMocks.getLaunchFile).toHaveBeenCalledTimes(1);
    });

    it('calls setCloseGuard(false) and clears pending broadcast setTimeout on unmount', async () => {
      vi.useFakeTimers();
      const onBroadcastSnapshot = vi.fn();
      const onPopupBlockedUrl = vi.fn();

      const { result, unmount } = renderHook(() =>
        useDesktopPlatform({
          sessionId: 'sess-unmount',
          audienceOpenFailedMessage: 'failed',
          onBroadcastSnapshot,
          onCloseGuardBlockedModal: vi.fn(),
          onPopupBlockedUrl,
          onErrorMessage: vi.fn(),
          onLaunchFile: vi.fn(async () => {}),
        }),
      );

      act(() => {
        result.current.setGuardEnabled(true);
      });
      expect(bridgeMocks.setCloseGuard).toHaveBeenLastCalledWith(true);

      await act(async () => {
        await result.current.handleLaunchAudienceWindow();
      });
      expect(onPopupBlockedUrl).toHaveBeenCalledWith(null);

      // Unmount before the 150ms broadcast timer fires
      unmount();

      expect(bridgeMocks.setCloseGuard).toHaveBeenLastCalledWith(false);

      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(onBroadcastSnapshot).not.toHaveBeenCalled();
    });
  });

  describe('useChimeAlerts', () => {
    it('recreates ChimeEngine after StrictMode mount -> cleanup -> remount and plays normally', () => {
      const audioMock = installMockAudioContext();
      try {
        const { result, rerender } = renderHook(
          (props: { remainingMs: number; running: boolean }) =>
            useChimeAlerts({
              enabled: true,
              volume: 0.7,
              running: props.running,
              remainingMs: props.remainingMs,
              lastMinutesWarning: 1,
              countdownMinutes: 5,
              resetToken: 0,
            }),
          {
            initialProps: { remainingMs: 120_000, running: true },
            wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
          },
        );

        // Immediately after StrictMode mount -> cleanup -> remount, manual chime must still work
        let played = false;
        act(() => {
          played = result.current.ringManual(1);
        });
        expect(played).toBe(true);
        expect(audioMock.instances.length).toBeGreaterThanOrEqual(1);
        expect(audioMock.instances.at(-1)?.oscillatorCount).toBe(4);

        // Threshold chime also rings cleanly on the recreated engine
        rerender({ remainingMs: 50_000, running: true });
        expect(result.current.lastBell?.count).toBe(1);
        expect(audioMock.instances.at(-1)?.oscillatorCount).toBe(8);
      } finally {
        audioMock.restore();
      }
    });
  });

  describe('ChimeEngine', () => {
    it('creates a new AudioContext on ring() after dispose()', () => {
      const audioMock = installMockAudioContext();
      try {
        const engine = new ChimeEngine();
        expect(engine.ring(1, 0.7)).toBe(true);
        expect(audioMock.instances).toHaveLength(1);
        const firstCtx = audioMock.instances[0]!;
        expect(firstCtx.oscillatorCount).toBe(4);

        engine.dispose();
        expect(firstCtx.close).toHaveBeenCalledTimes(1);
        expect(firstCtx.state).toBe('closed');

        expect(engine.ring(1, 0.7)).toBe(true);
        expect(audioMock.instances).toHaveLength(2);
        const secondCtx = audioMock.instances[1]!;
        expect(secondCtx).not.toBe(firstCtx);
        expect(secondCtx.state).toBe('running');
        expect(secondCtx.oscillatorCount).toBe(4);
      } finally {
        audioMock.restore();
      }
    });

    it('recreates AudioContext when existing context state becomes closed', () => {
      const audioMock = installMockAudioContext();
      try {
        const engine = new ChimeEngine();
        expect(engine.ring(1, 0.7)).toBe(true);
        expect(audioMock.instances).toHaveLength(1);
        const firstCtx = audioMock.instances[0]!;

        // Simulate external/browser AudioContext closure without calling dispose()
        firstCtx.state = 'closed';

        expect(engine.ring(2, 0.7)).toBe(true);
        expect(audioMock.instances).toHaveLength(2);
        const secondCtx = audioMock.instances[1]!;
        expect(secondCtx).not.toBe(firstCtx);
        expect(secondCtx.state).toBe('running');
        // 2 strikes * 4 partials = 8 oscillators on the new context
        expect(secondCtx.oscillatorCount).toBe(8);
        // Closed context was never reused
        expect(firstCtx.oscillatorCount).toBe(4);
      } finally {
        audioMock.restore();
      }
    });
  });
});
