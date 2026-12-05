import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTimerAndRehearsal } from '../../src/features/presenter/hooks/useTimerAndRehearsal.ts';

describe('useTimerAndRehearsal — StrictMode & boundaries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not double-add elapsed time when pausing under React StrictMode', () => {
    const onGlobalTargetSecondsChange = vi.fn();
    const { result } = renderHook(
      () =>
        useTimerAndRehearsal({
          currentPage: 1,
          numPages: 5,
          currentSlideTargetSeconds: 60,
          targetSecondsByPage: { 1: 60 },
          statsModalOpen: false,
          onGlobalTargetSecondsChange,
        }),
      {
        wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
      },
    );

    act(() => {
      result.current.startTimer();
    });

    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    act(() => {
      result.current.pauseTimer();
    });

    // Under StrictMode, elapsedMs must stay 5_000 (not doubled to 10_000)
    expect(result.current.timerSnapshot.totalElapsedMs).toBe(5_000);
    expect(result.current.timerSnapshot.slideElapsedMs).toBe(5_000);
    expect(result.current.timerRunning).toBe(false);
  });

  it('clamps duration and warning inputs and reverts invalid input', () => {
    const onGlobalTargetSecondsChange = vi.fn();
    const { result } = renderHook(() =>
      useTimerAndRehearsal({
        currentPage: 1,
        numPages: 5,
        currentSlideTargetSeconds: undefined,
        targetSecondsByPage: {},
        statsModalOpen: false,
        onGlobalTargetSecondsChange,
      }),
    );

    act(() => {
      result.current.commitDurationInput('999');
    });
    expect(result.current.countdownMinutes).toBe(600);
    expect(onGlobalTargetSecondsChange).toHaveBeenCalledWith(600 * 60);

    act(() => {
      result.current.commitDurationInput('abc');
    });
    expect(result.current.countdownMinutes).toBe(600);
    expect(result.current.countdownInputText).toBe('600');

    act(() => {
      result.current.commitWarningInput('200');
    });
    expect(result.current.lastMinutesWarning).toBe(120);

    act(() => {
      result.current.commitWarningInput('-5');
    });
    expect(result.current.lastMinutesWarning).toBe(120);
    expect(result.current.lastMinutesInputText).toBe('120');
  });
});
