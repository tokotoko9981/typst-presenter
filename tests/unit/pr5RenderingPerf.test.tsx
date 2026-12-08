import { createRef, useRef } from 'react';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import type { SyncBridge } from '../../src/core/sync/SyncBridge.ts';
import type { InkStroke, SyncMessage } from '../../src/core/sync/types.ts';
import { DEFAULT_ZOOM_STATE } from '../../src/core/zoom/zoomMath.ts';
import { SlideStage } from '../../src/components/SlideStage.tsx';
import {
  SpeakerNotesPanel,
  type SpeakerNotesPanelProps,
} from '../../src/features/presenter/components/SpeakerNotesPanel.tsx';
import { TimerPacingPanel } from '../../src/features/presenter/components/TimerPacingPanel.tsx';
import { useAudienceSync } from '../../src/features/presenter/hooks/useAudienceSync.ts';
import {
  POINTER_SYNC_THROTTLE_MS,
  STROKE_LIVE_SYNC_THROTTLE_MS,
  useStageAnnotations,
} from '../../src/features/presenter/hooks/useStageAnnotations.ts';
import { useTimerAndRehearsal } from '../../src/features/presenter/hooks/useTimerAndRehearsal.ts';

const reactMarkdownSpy = vi.fn(({ children }: { children?: string }) => (
  <div data-testid="mock-react-markdown">{children}</div>
));

vi.mock('react-markdown', () => ({
  default: (props: { children?: string }) => reactMarkdownSpy(props),
}));

function installMockAudioContext() {
  const instances: Array<{ oscillatorCount: number; close: ReturnType<typeof vi.fn> }> = [];
  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    oscillatorCount = 0;
    close = vi.fn(() => {
      this.state = 'closed';
      return Promise.resolve();
    });
    resume = vi.fn(() => Promise.resolve());
    createGain = vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }));
    createOscillator = vi.fn(() => {
      this.oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    });
    constructor() {
      instances.push(this);
    }
  }

  const prev = (window as unknown as { AudioContext?: unknown }).AudioContext;
  (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;
  return {
    instances,
    restore: () => {
      (window as unknown as { AudioContext?: unknown }).AudioContext = prev;
    },
  };
}

function makeNotesProps(
  overrides: Partial<SpeakerNotesPanelProps> = {},
): SpeakerNotesPanelProps {
  return {
    locale: 'en',
    t: TRANSLATIONS.en,
    exportMenuRef: createRef<HTMLDivElement>(),
    readingTimeBtnRef: createRef<HTMLButtonElement>(),
    slideTargetInputText: '',
    isEditingNotes: false,
    draftNoteText: '',
    currentSlideMarkdown: '# Slide 1\n\nImportant talking point.',
    noteFontSizePx: 16,
    exportMenuOpen: false,
    hasLinkedNotesSource: false,
    hasRepeatedLabels: false,
    shareNotesByPageLabel: false,
    resolvedNoteGroupLabel: '1',
    resolvedNoteSubIndex: 1,
    resolvedNoteSubCount: 1,
    resolvedNoteInheritedFromPage: null,
    currentReadingCjkChars: 0,
    currentReadingLatinWords: 5,
    currentReadingEstimatedSeconds: 3,
    readingTimePopoverOpen: false,
    onAdjustFontSize: vi.fn(),
    onChangeSlideTargetInput: vi.fn(),
    onCommitSlideTargetInput: vi.fn(),
    onOpenNotesEditor: vi.fn(),
    onSaveNotesEditor: vi.fn(),
    onChangeDraftNoteText: vi.fn(),
    onOpenNotesImport: vi.fn(),
    onImportEmbeddedNotes: vi.fn(),
    onToggleExportMenu: vi.fn(),
    onCloseExportMenu: vi.fn(),
    onOverwriteLinkedMarkdown: vi.fn(),
    onExportNotes: vi.fn(),
    onChangeShareNotesByPageLabel: vi.fn(),
    onToggleReadingTimePopover: vi.fn(),
    ...overrides,
  };
}

function mockCanvas2dContext() {
  const ctx = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
  };
  const spy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  return { ctx, spy };
}

describe('PR-5 Frontend Rendering Performance ([P0-07] & [H-12])', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
    reactMarkdownSpy.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('1. [P0-07] Timer tick isolation, TimerPacingPanel display, and chime thresholds', () => {
    it('does not re-render parent calling useTimerAndRehearsal every 200ms while updating TimerPacingPanel display and firing chime alerts', () => {
      const audioMock = installMockAudioContext();
      let parentRenderCount = 0;

      function TimerHarness() {
        parentRenderCount += 1;
        const timer = useTimerAndRehearsal({
          currentPage: 1,
          numPages: 5,
          currentSlideTargetSeconds: 60,
          targetSecondsByPage: { 1: 60 },
          statsModalOpen: false,
          onGlobalTargetSecondsChange: () => {},
        });
        const settingsRef = useRef<HTMLDivElement | null>(null);

        return (
          <div>
            <span data-testid="parent-running">{String(timer.timerRunning)}</span>
            <span data-testid="parent-last-bell">{timer.lastBell?.count ?? 'none'}</span>
            <button type="button" data-testid="enable-chime" onClick={timer.handleToggleChime}>
              chime
            </button>
            <button
              type="button"
              data-testid="set-short-duration"
              onClick={() => {
                timer.applyCountdownMinutes(2);
                timer.applyLastMinutesWarning(1);
              }}
            >
              short
            </button>
            <TimerPacingPanel
              t={TRANSLATIONS.en}
              timerSettingsRef={settingsRef}
              primaryTimerView={timer.primaryTimerView}
              timerClockState={timer.timerClockState}
              timerSnapshot={timer.timerSnapshot}
              nowTick={timer.nowTick}
              timerRunning={timer.timerRunning}
              countdownMinutes={timer.countdownMinutes}
              countdownInputText={timer.countdownInputText}
              lastMinutesWarning={timer.lastMinutesWarning}
              lastMinutesInputText={timer.lastMinutesInputText}
              autoStartTimerOnFirstNav={timer.autoStartTimerOnFirstNav}
              chimeEnabled={timer.chimeEnabled}
              chimeVolume={timer.chimeVolume}
              lastBellCount={timer.lastBell ? timer.lastBell.count : null}
              timerSettingsOpen={false}
              currentSlideTargetSeconds={60}
              onTogglePrimaryTimerView={timer.togglePrimaryTimerView}
              onToggleTimerSettings={() => {}}
              onChangeCountdownInput={timer.setCountdownInputText}
              onCommitDurationInput={timer.commitDurationInput}
              onChangeLastMinutesInput={timer.setLastMinutesInputText}
              onCommitWarningInput={timer.commitWarningInput}
              onChangeAutoStart={timer.handleChangeAutoStart}
              onToggleChime={timer.handleToggleChime}
              onRingManual={(count) => timer.ringManual(count)}
              onChangeChimeVolume={timer.handleChangeChimeVolume}
              onToggleTimerRunning={timer.timerRunning ? timer.pauseTimer : timer.startTimer}
              onResetTimer={timer.resetTimer}
            />
          </div>
        );
      }

      try {
        const view = render(<TimerHarness />);

        // Configure 2 min countdown, 1 min warning, enable chime, and start timer
        fireEvent.click(view.getByTestId('set-short-duration'));
        fireEvent.click(view.getByTestId('enable-chime'));
        fireEvent.click(view.getByTestId('timer-toggle-button'));

        expect(view.getByTestId('parent-running').textContent).toBe('true');
        expect(view.getByTestId('countdown-timer').textContent).toBe('02:00');
        expect(view.getByTestId('elapsed-timer').textContent).toBe('00:00');

        const rendersAfterStart = parentRenderCount;

        // Advance 10 seconds (50 x 200ms ticks): parent must NOT re-render,
        // while TimerPacingPanel updates its displayed countdown & elapsed seconds.
        act(() => {
          vi.advanceTimersByTime(10_000);
        });

        expect(parentRenderCount).toBe(rendersAfterStart);
        expect(view.getByTestId('countdown-timer').textContent).toBe('01:50');
        expect(view.getByTestId('elapsed-timer').textContent).toBe('00:10');
        expect(view.getByTestId('slide-elapsed').textContent).toBe('00:10');
        expect(view.getByTestId('parent-last-bell').textContent).toBe('none');

        // Advance another 50 seconds -> hits 1:00 warning threshold -> chime 1 rings!
        act(() => {
          vi.advanceTimersByTime(50_000);
        });

        expect(view.getByTestId('countdown-timer').textContent).toBe('01:00');
        expect(view.getByTestId('parent-last-bell').textContent).toBe('1');
        expect(audioMock.instances.length).toBeGreaterThanOrEqual(1);
        expect(audioMock.instances.at(-1)?.oscillatorCount).toBe(4);

        // Pausing updates timerRunning contract back to false
        fireEvent.click(view.getByTestId('timer-toggle-button'));
        expect(view.getByTestId('parent-running').textContent).toBe('false');
      } finally {
        audioMock.restore();
      }
    });

    it('does not rewind displayed elapsed/countdown time when timer settings change while running', () => {
      function SettingsWhileRunningHarness({ slideTarget }: { slideTarget?: number }) {
        const timer = useTimerAndRehearsal({
          currentPage: 1,
          numPages: 5,
          currentSlideTargetSeconds: slideTarget,
          targetSecondsByPage: { 1: slideTarget },
          statsModalOpen: false,
          onGlobalTargetSecondsChange: () => {},
        });
        const settingsRef = useRef<HTMLDivElement | null>(null);
        return (
          <div>
            <button
              type="button"
              data-testid="commit-duration-10"
              onClick={() => timer.commitDurationInput('10')}
            >
              10m
            </button>
            <button
              type="button"
              data-testid="commit-warning-2"
              onClick={() => timer.commitWarningInput('2')}
            >
              2m
            </button>
            <TimerPacingPanel
              t={TRANSLATIONS.en}
              timerSettingsRef={settingsRef}
              primaryTimerView={timer.primaryTimerView}
              timerClockState={timer.timerClockState}
              timerSnapshot={timer.timerSnapshot}
              nowTick={timer.nowTick}
              timerRunning={timer.timerRunning}
              countdownMinutes={timer.countdownMinutes}
              countdownInputText={timer.countdownInputText}
              lastMinutesWarning={timer.lastMinutesWarning}
              lastMinutesInputText={timer.lastMinutesInputText}
              autoStartTimerOnFirstNav={timer.autoStartTimerOnFirstNav}
              chimeEnabled={timer.chimeEnabled}
              chimeVolume={timer.chimeVolume}
              lastBellCount={timer.lastBell ? timer.lastBell.count : null}
              timerSettingsOpen={false}
              currentSlideTargetSeconds={slideTarget}
              onTogglePrimaryTimerView={timer.togglePrimaryTimerView}
              onToggleTimerSettings={() => {}}
              onChangeCountdownInput={timer.setCountdownInputText}
              onCommitDurationInput={timer.commitDurationInput}
              onChangeLastMinutesInput={timer.setLastMinutesInputText}
              onCommitWarningInput={timer.commitWarningInput}
              onChangeAutoStart={timer.handleChangeAutoStart}
              onToggleChime={timer.handleToggleChime}
              onRingManual={(count) => timer.ringManual(count)}
              onChangeChimeVolume={timer.handleChangeChimeVolume}
              onToggleTimerRunning={timer.timerRunning ? timer.pauseTimer : timer.startTimer}
              onResetTimer={timer.resetTimer}
            />
          </div>
        );
      }

      const view = render(<SettingsWhileRunningHarness slideTarget={60} />);
      fireEvent.click(view.getByTestId('timer-toggle-button'));

      // Advance 12 seconds
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      expect(view.getByTestId('elapsed-timer').textContent).toBe('00:12');
      expect(view.getByTestId('slide-elapsed').textContent).toBe('00:12');

      // Change slide target prop (mutates timerClockState without updating nowTick) -> must NOT rewind to 00:00
      view.rerender(<SettingsWhileRunningHarness slideTarget={90} />);
      expect(view.getByTestId('elapsed-timer').textContent).toBe('00:12');
      expect(view.getByTestId('slide-elapsed').textContent).toBe('00:12');

      // Commit countdown duration & warning changes while running -> elapsed stays 00:12, countdown reflects 10:00 - 00:12 = 09:48
      fireEvent.click(view.getByTestId('commit-duration-10'));
      expect(view.getByTestId('elapsed-timer').textContent).toBe('00:12');
      expect(view.getByTestId('countdown-timer').textContent).toBe('09:48');

      fireEvent.click(view.getByTestId('commit-warning-2'));
      expect(view.getByTestId('elapsed-timer').textContent).toBe('00:12');
      expect(view.getByTestId('countdown-timer').textContent).toBe('09:48');
    });
  });

  describe('2. [P0-07] SpeakerNotesPanel Markdown memoization', () => {
    it('does not re-parse ReactMarkdown when unrelated props change, and re-parses only when markdown changes', () => {
      const initialProps = makeNotesProps();
      const { rerender } = render(<SpeakerNotesPanel {...initialProps} />);

      expect(reactMarkdownSpy).toHaveBeenCalledTimes(1);

      // Re-render with unrelated prop changes (font size, menu open, reading stats, target input)
      rerender(
        <SpeakerNotesPanel
          {...makeNotesProps({
            noteFontSizePx: 20,
            exportMenuOpen: true,
            slideTargetInputText: '45',
            currentReadingEstimatedSeconds: 12,
          })}
        />,
      );
      expect(reactMarkdownSpy).toHaveBeenCalledTimes(1);

      // Re-render with identical markdown content again
      rerender(
        <SpeakerNotesPanel
          {...makeNotesProps({
            noteFontSizePx: 22,
            readingTimePopoverOpen: true,
          })}
        />,
      );
      expect(reactMarkdownSpy).toHaveBeenCalledTimes(1);

      // Re-render with changed markdown -> now ReactMarkdown re-parses
      rerender(
        <SpeakerNotesPanel
          {...makeNotesProps({
            currentSlideMarkdown: '# Slide 2\n\nUpdated notes body.',
          })}
        />,
      );
      expect(reactMarkdownSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('3. [P0-07] Laser/spotlight Ref isolation, trailing-edge throttling, and immediate null cancellation', () => {
    it('throttles LASER_MOVE and SPOTLIGHT_MOVE without re-rendering caller and cancels pending timers on null', () => {
      const posted: SyncMessage[] = [];
      let hookRenders = 0;

      const { result, unmount } = renderHook(() => {
        hookRenders += 1;
        return useStageAnnotations({
          currentPage: 1,
          hasMeta: true,
          postSync: (msg) => posted.push(msg),
          onCloseLaserMenu: () => {},
        });
      });

      // Enable laser tool
      act(() => {
        result.current.handleToggleTool('laser');
      });
      posted.length = 0;
      const rendersBeforeLaserMoves = hookRenders;

      // Rapid laser moves inside throttle window (POINTER_SYNC_THROTTLE_MS = 24ms)
      act(() => {
        vi.advanceTimersByTime(POINTER_SYNC_THROTTLE_MS + 1);
        result.current.handleLaserMove({ x: 0.1, y: 0.1 });
      });
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({ type: 'LASER_MOVE', active: true, point: { x: 0.1, y: 0.1 } });

      act(() => {
        vi.advanceTimersByTime(5);
        result.current.handleLaserMove({ x: 0.2, y: 0.2 });
        vi.advanceTimersByTime(5);
        result.current.handleLaserMove({ x: 0.3, y: 0.3 });
      });
      // Still throttled: no extra sync message yet, and zero parent re-renders
      expect(posted).toHaveLength(1);
      expect(hookRenders).toBe(rendersBeforeLaserMoves);
      expect(result.current.laserPointRef.current).toEqual({ x: 0.3, y: 0.3 });

      // Advance past throttle window -> trailing-edge sends the latest point (0.3, 0.3)
      act(() => {
        vi.advanceTimersByTime(POINTER_SYNC_THROTTLE_MS);
      });
      expect(posted).toHaveLength(2);
      expect(posted[1]).toMatchObject({ type: 'LASER_MOVE', active: true, point: { x: 0.3, y: 0.3 } });

      // Queue another throttled laser point, then immediately deactivate with null
      act(() => {
        vi.advanceTimersByTime(5);
        result.current.handleLaserMove({ x: 0.7, y: 0.7 });
      });
      expect(posted).toHaveLength(2);

      act(() => {
        result.current.handleLaserMove(null);
      });
      // null must be sent immediately
      expect(posted).toHaveLength(3);
      expect(posted[2]).toMatchObject({ type: 'LASER_MOVE', active: false, point: null });
      expect(result.current.laserPointRef.current).toBeNull();

      // Advance well past throttle window -> canceled timer must NOT resend (0.7, 0.7)
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(posted).toHaveLength(3);
      expect(hookRenders).toBe(rendersBeforeLaserMoves);

      // Spotlight throttling & null cancellation
      act(() => {
        result.current.handleToggleTool('spotlight');
      });
      posted.length = 0;
      const rendersBeforeSpotMoves = hookRenders;

      act(() => {
        vi.advanceTimersByTime(POINTER_SYNC_THROTTLE_MS + 1);
        result.current.handleSpotlightMove({ x: 0.4, y: 0.4 });
        vi.advanceTimersByTime(4);
        result.current.handleSpotlightMove({ x: 0.5, y: 0.5 });
        vi.advanceTimersByTime(4);
        result.current.handleSpotlightMove({ x: 0.6, y: 0.6 });
      });
      expect(posted).toHaveLength(1);
      expect(hookRenders).toBe(rendersBeforeSpotMoves);

      // Deactivating spotlight via null cancels pending (0.6, 0.6) and sends null immediately
      act(() => {
        result.current.handleSpotlightMove(null);
      });
      expect(posted).toHaveLength(2);
      expect(posted[1]).toMatchObject({ type: 'SPOTLIGHT_MOVE', active: false, point: null });

      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(posted).toHaveLength(2);
      expect(hookRenders).toBe(rendersBeforeSpotMoves);

      unmount();
    });

    it('reads live laserPointRef / spotlightPointRef values in useAudienceSync STATE_SNAPSHOT', () => {
      const posted: SyncMessage[] = [];
      const laserPointRef = { current: { x: 0.25, y: 0.75 } };
      const spotlightPointRef = { current: { x: 0.5, y: 0.5 } };
      const syncBridgeRef = { current: null as SyncBridge | null };

      const { result } = renderHook(() =>
        useAudienceSync({
          sessionId: 'pr5-sync-test',
          syncBridgeRef,
          snapshot: {
            meta: null,
            currentPage: 1,
            cropMode: 'full',
            swapSplitHalves: false,
            curtainMode: 'none',
            frozen: false,
            strokesByPage: {},
            inkVisible: true,
            pointerTool: 'laser',
            laserColor: '#ef4444',
            laserPoint: null,
            spotlightPoint: null,
            laserPointRef,
            spotlightPointRef,
            spotlightRadius: 0.16,
            zoomState: DEFAULT_ZOOM_STATE,
            qrOverlay: { visible: false, url: '', label: '' },
            audienceProgressBar: false,
          },
          onRemoteCommand: () => {},
        }),
      );

      // Spy on created SyncBridge.post
      const postSpy = vi.spyOn(syncBridgeRef.current!, 'post').mockImplementation((msg) => {
        posted.push(msg);
      });

      // Mutate refs without re-rendering
      laserPointRef.current = { x: 0.88, y: 0.12 };
      spotlightPointRef.current = { x: 0.33, y: 0.66 };

      act(() => {
        result.current.broadcastStateSnapshot();
      });

      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(posted[0]).toMatchObject({
        type: 'STATE_SNAPSHOT',
        laserPoint: { x: 0.88, y: 0.12 },
        spotlightPoint: { x: 0.33, y: 0.66 },
      });
    });
  });

  describe('4. [H-12] Pen drawing window listener stability, STROKE_UPDATE throttling, and full-point commit', () => {
    it('registers window mousemove listener once per stroke, throttles live updates, and commits all points cleanly', () => {
      const { spy: ctxSpy } = mockCanvas2dContext();
      const addSpy = vi.spyOn(window, 'addEventListener');
      const onStrokeLiveUpdate = vi.fn();
      const onStrokeCommit = vi.fn();

      const view = render(
        <I18nProvider>
          <SlideStage
            engine={null}
            deckId="deck-1"
            pageNumber={1}
            cropRegion="full"
            canvasTestId="presenter-slide-canvas"
            stageTestId="presenter-stage"
            interactive={true}
            pointerTool="pen"
            penColor="#ef4444"
            penWidth={0.01}
            onStrokeLiveUpdate={onStrokeLiveUpdate}
            onStrokeCommit={onStrokeCommit}
          />
        </I18nProvider>,
      );

      // Provide deterministic bounding rect on the PDF canvas for normalized coordinates
      const pdfCanvas = view.getByTestId('presenter-slide-canvas');
      vi.spyOn(pdfCanvas, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1000,
        height: 500,
        right: 1000,
        bottom: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect);

      const stage = view.getByTestId('presenter-stage');
      addSpy.mockClear();

      // Start drawing stroke
      fireEvent.mouseDown(stage, { button: 0, clientX: 100, clientY: 50 });

      // Immediate initial live update with first point
      expect(onStrokeLiveUpdate).toHaveBeenCalledTimes(1);
      expect(onStrokeLiveUpdate.mock.calls[0]?.[0].points).toHaveLength(1);

      // Dispatch 10 rapid mousemove events on window (every 5ms = 50ms total)
      for (let i = 1; i <= 10; i += 1) {
        act(() => {
          vi.advanceTimersByTime(5);
          fireEvent.mouseMove(window, { clientX: 100 + i * 20, clientY: 50 + i * 10 });
        });
      }

      // Window mousemove listener must be registered ONLY ONCE for the entire stroke
      const mouseMoveRegistrations = addSpy.mock.calls.filter(([eventName]) => eventName === 'mousemove');
      expect(mouseMoveRegistrations).toHaveLength(1);

      // Live updates must be throttled (far fewer than 11 total points)
      expect(onStrokeLiveUpdate.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(onStrokeLiveUpdate.mock.calls.length).toBeLessThanOrEqual(3);

      const liveCountBeforeCommit = onStrokeLiveUpdate.mock.calls.length;

      // Finish stroke via mouseup -> cancels pending throttle and commits all 11 points immediately
      fireEvent.mouseUp(window);

      expect(onStrokeCommit).toHaveBeenCalledTimes(1);
      const committed: InkStroke = onStrokeCommit.mock.calls[0]![0];
      expect(committed.points).toHaveLength(11);
      expect(committed.points[0]).toEqual({ x: 0.1, y: 0.1 });
      expect(committed.points[10]).toEqual({ x: 0.3, y: 0.3 });

      // Advancing timers after commit must NOT fire any stale trailing live update
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(onStrokeLiveUpdate).toHaveBeenCalledTimes(liveCountBeforeCommit);

      ctxSpy.mockRestore();
    });

    it('throttles STROKE_UPDATE in useStageAnnotations and cancels pending update on STROKE_ADD commit', () => {
      const posted: SyncMessage[] = [];
      const { result } = renderHook(() =>
        useStageAnnotations({
          currentPage: 1,
          hasMeta: true,
          postSync: (msg) => posted.push(msg),
          onCloseLaserMenu: () => {},
        }),
      );

      const baseStroke: InkStroke = {
        id: 'stroke-1',
        page: 1,
        color: '#ef4444',
        width: 0.01,
        points: [{ x: 0.1, y: 0.1 }],
      };

      act(() => {
        result.current.handleStrokeLiveUpdate(baseStroke);
        vi.advanceTimersByTime(10);
        result.current.handleStrokeLiveUpdate({
          ...baseStroke,
          points: [...baseStroke.points, { x: 0.2, y: 0.2 }],
        });
        vi.advanceTimersByTime(10);
        result.current.handleStrokeLiveUpdate({
          ...baseStroke,
          points: [...baseStroke.points, { x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }],
        });
      });

      // Only the leading update was sent; subsequent updates within 40ms are throttled
      expect(posted).toHaveLength(1);
      expect(posted[0]?.type).toBe('STROKE_UPDATE');

      // Commit before trailing timer fires -> cancels pending STROKE_UPDATE and sends STROKE_ADD
      const finalStroke: InkStroke = {
        ...baseStroke,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
          { x: 0.3, y: 0.3 },
          { x: 0.4, y: 0.4 },
        ],
      };
      act(() => {
        result.current.handleStrokeCommit(finalStroke);
      });

      expect(posted).toHaveLength(2);
      expect(posted[1]).toEqual({ type: 'STROKE_ADD', stroke: finalStroke });

      // Advancing past STROKE_LIVE_SYNC_THROTTLE_MS must NOT send any stale STROKE_UPDATE
      act(() => {
        vi.advanceTimersByTime(STROKE_LIVE_SYNC_THROTTLE_MS * 3);
      });
      expect(posted).toHaveLength(2);
    });

    it('finalizes active pen draft and cancels pending live updates on window.blur, page change, and tool switch', () => {
      const { spy: ctxSpy } = mockCanvas2dContext();
      const onStrokeLiveUpdate = vi.fn();
      const onStrokeCommit = vi.fn();

      const renderStage = (pageNumber: number, pointerTool: 'pen' | 'laser' | 'none') => (
        <I18nProvider>
          <SlideStage
            engine={null}
            deckId="deck-1"
            pageNumber={pageNumber}
            cropRegion="full"
            canvasTestId="presenter-slide-canvas"
            stageTestId="presenter-stage"
            interactive={true}
            pointerTool={pointerTool}
            penColor="#ef4444"
            penWidth={0.01}
            onStrokeLiveUpdate={onStrokeLiveUpdate}
            onStrokeCommit={onStrokeCommit}
          />
        </I18nProvider>
      );

      const view = render(renderStage(1, 'pen'));
      const pdfCanvas = view.getByTestId('presenter-slide-canvas');
      vi.spyOn(pdfCanvas, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1000,
        height: 500,
        right: 1000,
        bottom: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect);
      const stage = view.getByTestId('presenter-stage');

      // Case A: window.blur finalizes draft and cancels pending throttled live update
      fireEvent.mouseDown(stage, { button: 0, clientX: 100, clientY: 50 });
      act(() => {
        vi.advanceTimersByTime(10);
        fireEvent.mouseMove(window, { clientX: 200, clientY: 100 });
      });
      const liveBeforeBlur = onStrokeLiveUpdate.mock.calls.length;
      fireEvent(window, new Event('blur'));
      expect(onStrokeCommit).toHaveBeenCalledTimes(1);
      expect(onStrokeCommit.mock.calls[0]![0].points).toHaveLength(2);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(onStrokeLiveUpdate).toHaveBeenCalledTimes(liveBeforeBlur);

      // Case B: pageNumber change while drawing finalizes draft and cancels pending live update
      fireEvent.mouseDown(stage, { button: 0, clientX: 150, clientY: 75 });
      act(() => {
        vi.advanceTimersByTime(10);
        fireEvent.mouseMove(window, { clientX: 250, clientY: 125 });
      });
      const liveBeforePageSwitch = onStrokeLiveUpdate.mock.calls.length;
      view.rerender(renderStage(2, 'pen'));
      expect(onStrokeCommit).toHaveBeenCalledTimes(2);
      expect(onStrokeCommit.mock.calls[1]![0].page).toBe(1);
      expect(onStrokeCommit.mock.calls[1]![0].points).toHaveLength(2);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(onStrokeLiveUpdate).toHaveBeenCalledTimes(liveBeforePageSwitch);

      // Case C: switching pointerTool away from 'pen' finalizes draft and cancels pending live update
      fireEvent.mouseDown(stage, { button: 0, clientX: 300, clientY: 150 });
      act(() => {
        vi.advanceTimersByTime(10);
        fireEvent.mouseMove(window, { clientX: 400, clientY: 200 });
      });
      const liveBeforeToolSwitch = onStrokeLiveUpdate.mock.calls.length;
      view.rerender(renderStage(2, 'laser'));
      expect(onStrokeCommit).toHaveBeenCalledTimes(3);
      expect(onStrokeCommit.mock.calls[2]![0].points).toHaveLength(2);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(onStrokeLiveUpdate).toHaveBeenCalledTimes(liveBeforeToolSwitch);

      ctxSpy.mockRestore();
    });

    it('deactivates previous pointer tool before activating next tool and cancels pending STROKE_UPDATE on page change / overlay clear', () => {
      const posted: SyncMessage[] = [];
      const { result, rerender } = renderHook(
        ({ page }: { page: number }) =>
          useStageAnnotations({
            currentPage: page,
            hasMeta: true,
            postSync: (msg) => posted.push(msg),
            onCloseLaserMenu: () => {},
          }),
        { initialProps: { page: 1 } },
      );

      // Activate spotlight then switch directly to laser -> SPOTLIGHT_MOVE(null) must precede LASER_MOVE
      act(() => {
        result.current.handleToggleTool('spotlight');
      });
      posted.length = 0;

      act(() => {
        result.current.handleToggleTool('laser');
      });
      expect(posted).toHaveLength(2);
      expect(posted[0]).toMatchObject({ type: 'SPOTLIGHT_MOVE', active: false, point: null });
      expect(posted[1]).toMatchObject({ type: 'LASER_MOVE' });

      // Queue throttled STROKE_UPDATE then change page -> pending update must be canceled
      posted.length = 0;
      const stroke1: InkStroke = {
        id: 'stroke-page-1',
        page: 1,
        color: '#ef4444',
        width: 0.01,
        points: [{ x: 0.1, y: 0.1 }],
      };
      act(() => {
        result.current.handleStrokeLiveUpdate(stroke1);
        vi.advanceTimersByTime(10);
        result.current.handleStrokeLiveUpdate({
          ...stroke1,
          points: [...stroke1.points, { x: 0.2, y: 0.2 }],
        });
      });
      expect(posted).toHaveLength(1);

      rerender({ page: 2 });
      act(() => {
        vi.advanceTimersByTime(STROKE_LIVE_SYNC_THROTTLE_MS * 3);
      });
      expect(posted).toHaveLength(1);

      // Queue throttled STROKE_UPDATE then clear stage overlay -> pending update must be canceled
      posted.length = 0;
      act(() => {
        result.current.handleStrokeLiveUpdate({ ...stroke1, page: 2 });
        vi.advanceTimersByTime(10);
        result.current.handleStrokeLiveUpdate({
          ...stroke1,
          page: 2,
          points: [...stroke1.points, { x: 0.5, y: 0.5 }],
        });
      });
      expect(posted).toHaveLength(1);

      act(() => {
        result.current.handleClearStageOverlay();
      });
      const countAfterClear = posted.length;
      act(() => {
        vi.advanceTimersByTime(STROKE_LIVE_SYNC_THROTTLE_MS * 3);
      });
      expect(posted).toHaveLength(countAfterClear);
    });
  });
});
