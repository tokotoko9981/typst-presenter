import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isTauriRuntime,
  onOpenLaunchFile,
} from '../../src/core/platform/DesktopBridge.ts';
import {
  detectNotesSourceFormat,
  evaluateDirectOverwrite,
  overwriteLinkedMarkdown,
} from '../../src/core/files/NotesFileSaver.ts';
import { clampZoomState, zoomAtPoint } from '../../src/core/zoom/zoomMath.ts';
import { computeTimerSnapshot } from '../../src/core/timer/TimerEngine.ts';
import { RehearsalTracker } from '../../src/core/timer/RehearsalTracker.ts';
import { parseTypstDiagnostics } from '../../src/core/typst/typstDiagnostics.ts';

interface MutableGlobalTauri {
  isTauri?: boolean;
  __TAURI_INTERNALS__?: {
    invoke?: unknown;
  };
}

function getMutableGlobal(): MutableGlobalTauri {
  return window as unknown as MutableGlobalTauri;
}

describe('PR-9: DesktopBridge hardening & core boundary guards', () => {
  beforeEach(() => {
    const win = getMutableGlobal();
    delete win.isTauri;
    delete win.__TAURI_INTERNALS__;
  });

  afterEach(() => {
    const win = getMutableGlobal();
    delete win.isTauri;
    delete win.__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('recognizes official @tauri-apps/api/core isTauri flag and disables tauri-mock:* DOM events in real Tauri runtime', async () => {
    const win = getMutableGlobal();
    expect(isTauriRuntime()).toBe(false);

    win.isTauri = true;
    expect(isTauriRuntime()).toBe(true);

    const received: Array<{ path: string; kind: string }> = [];
    const unlisten = await onOpenLaunchFile((req) => received.push(req));
    window.dispatchEvent(
      new CustomEvent('tauri-mock:open-launch-file', {
        detail: { path: '/spoofed/slides.typ', kind: 'typ' },
      }),
    );
    expect(received).toEqual([]);
    unlisten();
  });

  it('rejects unknown extensions in detectNotesSourceFormat and aborts writable when close() fails', async () => {
    expect(detectNotesSourceFormat('notes.md')).toBe('md');
    expect(detectNotesSourceFormat('notes.MARKDOWN')).toBe('md');
    expect(detectNotesSourceFormat('notes.txt')).toBe('unknown');
    expect(detectNotesSourceFormat('slides.pdfpc')).toBe('pdfpc');
    expect(detectNotesSourceFormat('notes.json')).toBe('json');
    expect(detectNotesSourceFormat('presentation.typ')).toBe('unknown');
    expect(detectNotesSourceFormat('archive.bin')).toBe('unknown');

    expect(
      evaluateDirectOverwrite({
        kind: 'tauri-path',
        fileName: 'presentation.typ',
        filePath: '/tmp/presentation.typ',
        format: 'unknown',
        isMarpOrSlidev: false,
      }),
    ).toEqual({ allowed: false, reason: 'non-markdown' });

    const abortSpy = vi.fn().mockResolvedValue(undefined);
    const closeSpy = vi.fn().mockRejectedValue(new Error('disk full on close'));
    const writeSpy = vi.fn().mockResolvedValue(undefined);
    await expect(
      overwriteLinkedMarkdown(
        {
          kind: 'fs-handle',
          fileName: 'notes.md',
          format: 'md',
          isMarpOrSlidev: false,
          handle: {
            name: 'notes.md',
            getFile: async () => new File([''], 'notes.md'),
            createWritable: async () => ({
              write: writeSpy,
              close: closeSpy,
              abort: abortSpy,
            }),
          },
        },
        '# Updated',
      ),
    ).rejects.toThrow('disk full on close');
    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(abortSpy).toHaveBeenCalledTimes(1);
  });

  it('clamps +Infinity targetScale to MAX_ZOOM instead of MIN_ZOOM in zoomAtPoint', () => {
    const zoomed = zoomAtPoint({ scale: 1, panX: 0, panY: 0 }, Number.POSITIVE_INFINITY, 0.5, 0.5);
    expect(zoomed.scale).toBe(4);
    expect(clampZoomState({ scale: Number.NaN, panX: Number.POSITIVE_INFINITY, panY: 0 })).toEqual({
      scale: 1,
      panX: 0,
      panY: 0,
    });
  });

  it('guards TimerEngine and RehearsalTracker against non-finite timestamps', () => {
    const snap = computeTimerSnapshot({
      running: true,
      accumulatedElapsedMs: 5000,
      lastResumeTimestampMs: Number.NaN,
      slideAccumulatedElapsedMs: 2000,
      slideLastResumeTimestampMs: Number.POSITIVE_INFINITY,
      countdownMinutes: 10,
      lastMinutesWarning: 2,
      nowMs: Number.NaN,
    });
    expect(Number.isFinite(snap.totalElapsedMs)).toBe(true);
    expect(Number.isFinite(snap.slideElapsedMs)).toBe(true);
    expect(snap.totalElapsedMs).toBe(5000);
    expect(snap.slideElapsedMs).toBe(2000);

    const tracker = new RehearsalTracker();
    tracker.start(1, 1000);
    tracker.pause(Number.NaN);
    const report = tracker.buildReport(2, {}, 2000);
    expect(Number.isFinite(report.totalActualSeconds)).toBe(true);
    expect(report.totalActualSeconds).toBeGreaterThanOrEqual(0);
  });

  it('preserves plain error/warning lines mixed with short-format diagnostics in parseTypstDiagnostics', () => {
    const stderr = [
      'slides.typ:10:5: error: unknown variable: foo',
      'warning: font family "MissingFont" not found',
      'error: failed to load external package',
    ].join('\n');
    const diags = parseTypstDiagnostics(stderr);
    expect(diags).toHaveLength(3);
    expect(diags[0]).toMatchObject({ file: 'slides.typ', line: 10, column: 5, severity: 'error' });
    expect(diags[1]).toMatchObject({
      severity: 'warning',
      message: 'font family "MissingFont" not found',
    });
    expect(diags[2]).toMatchObject({
      severity: 'error',
      message: 'failed to load external package',
    });
  });
});
