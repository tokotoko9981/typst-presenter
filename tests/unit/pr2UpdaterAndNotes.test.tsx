// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import {
  createEmptyNotesBundle,
  exportNotesToMarkdown,
  exportNotesToPdfpc,
  MAX_EXPORT_SLIDE_PAGES,
} from '../../src/core/notes/NotesManager.ts';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import type { AppUpdateHandle } from '../../src/core/platform/DesktopBridge.ts';
import { DEFAULT_PREFS, storageService } from '../../src/core/storage/StorageService.ts';
import { useAppUpdater } from '../../src/features/presenter/hooks/useAppUpdater.ts';

const mockPickNotesFileHandle = vi.fn();
const mockPickNotesFilePath = vi.fn();
const mockReadLocalTextFile = vi.fn();
const mockWriteLocalTextFile = vi.fn();

vi.mock('../../src/core/files/FileWatchService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/files/FileWatchService.ts')>();
  return {
    ...actual,
    pickNotesFileHandle: (...args: unknown[]) => mockPickNotesFileHandle(...args),
  };
});

vi.mock('../../src/core/platform/DesktopBridge.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/platform/DesktopBridge.ts')>();
  return {
    ...actual,
    pickNotesFilePath: (...args: unknown[]) => mockPickNotesFilePath(...args),
    readLocalTextFile: (...args: unknown[]) => mockReadLocalTextFile(...args),
    writeLocalTextFile: (...args: unknown[]) => mockWriteLocalTextFile(...args),
  };
});

import {
  useSpeakerNotes,
  type SpeakerNotesTimerBridge,
} from '../../src/features/presenter/hooks/useSpeakerNotes.ts';

function setTauriMock(enabled: boolean) {
  const win = window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } };
  if (enabled) {
    win.__TAURI_INTERNALS__ = { invoke: vi.fn() };
  } else {
    delete win.__TAURI_INTERNALS__;
  }
}

function createDeckMeta(overrides: Partial<LoadedDeckMeta> = {}): LoadedDeckMeta {
  return {
    deckId: 'deck-pr2',
    fileName: 'slides.pdf',
    byteLength: 1024,
    numPages: 5,
    pageLabels: null,
    firstPageAspectRatio: 16 / 9,
    suggestedCropMode: 'full',
    outline: [],
    extractedNotes: {},
    ...overrides,
  };
}

describe('PR-2 [H-05] useAppUpdater resilience', () => {
  beforeEach(() => {
    sessionStorage.clear();
    setTauriMock(true);
  });

  afterEach(() => {
    setTauriMock(false);
    vi.restoreAllMocks();
  });

  it('runs onRelaunchFailed rollback if onBeforeRelaunch throws and resets progressPercent to null', async () => {
    const update: AppUpdateHandle = {
      currentVersion: '0.7.0',
      version: '0.7.1',
      download: vi.fn(async (onProgress) => {
        onProgress?.({ event: 'Started', contentLength: 100 });
        onProgress?.({ event: 'Progress', chunkLength: 100 });
        onProgress?.({ event: 'Finished' });
      }),
      install: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const onBeforeRelaunch = vi.fn(async () => {
      throw new Error('partial pre-relaunch failure');
    });
    const onRelaunchFailed = vi.fn(async () => {});
    const relaunchImpl = vi.fn(async () => {});

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 60_000,
        onBeforeRelaunch,
        onRelaunchFailed,
        checkImpl: vi.fn().mockResolvedValue(update),
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    await act(async () => {
      const ok = await result.current.installAndRestart();
      expect(ok).toBe(false);
    });

    expect(onRelaunchFailed).toHaveBeenCalledTimes(1);
    expect(update.install).not.toHaveBeenCalled();
    expect(relaunchImpl).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.progressPercent).toBeNull();
  });

  it('resets progressPercent to null on mid-download failure and prevents double install on relaunch retry', async () => {
    let failDownloadOnce = true;
    const update: AppUpdateHandle = {
      currentVersion: '0.7.0',
      version: '0.7.1',
      download: vi.fn(async (onProgress) => {
        onProgress?.({ event: 'Started', contentLength: 100 });
        onProgress?.({ event: 'Progress', chunkLength: 60 });
        if (failDownloadOnce) {
          failDownloadOnce = false;
          throw new Error('socket hang up');
        }
        onProgress?.({ event: 'Progress', chunkLength: 40 });
        onProgress?.({ event: 'Finished' });
      }),
      install: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const relaunchImpl = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('relaunch denied'))
      .mockResolvedValueOnce(undefined);
    const onRelaunchFailed = vi.fn(async () => {});

    const { result } = renderHook(() =>
      useAppUpdater({
        timerRunning: false,
        audienceConnected: false,
        isFullscreen: false,
        startupDelayMs: 60_000,
        onRelaunchFailed,
        checkImpl: vi.fn().mockResolvedValue(update),
        relaunchImpl,
      }),
    );

    await act(async () => {
      await result.current.checkForUpdates();
    });

    // Attempt 1: download fails at 60% -> progressPercent must reset to null
    await act(async () => {
      expect(await result.current.installAndRestart()).toBe(false);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.progressPercent).toBeNull();
    expect(onRelaunchFailed).not.toHaveBeenCalled();

    // Attempt 2: download + install succeed, relaunch fails -> handle closed once, progress reset
    await act(async () => {
      expect(await result.current.installAndRestart()).toBe(false);
    });
    expect(update.install).toHaveBeenCalledTimes(1);
    expect(update.close).toHaveBeenCalledTimes(1);
    expect(onRelaunchFailed).toHaveBeenCalledTimes(1);
    expect(result.current.progressPercent).toBeNull();

    // Attempt 3: retry must NOT re-run install(), only relaunch()
    await act(async () => {
      expect(await result.current.installAndRestart()).toBe(true);
    });
    expect(update.install).toHaveBeenCalledTimes(1);
    expect(relaunchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('PR-2 [H-07] NotesManager large / sparse export safety', () => {
  it('handles 120,000+ slide entries without Math.max spread stack overflow', () => {
    const bundle = createEmptyNotesBundle('deck-huge', 'huge.pdf');
    for (let i = 1; i <= 120_000; i += 1) {
      bundle.slides[i] = { markdown: `Note ${i}`, updatedAt: 1 };
    }

    const md = exportNotesToMarkdown(bundle, 2);
    expect(md).toContain('<!-- slide: 1 -->');
    expect(md).toContain(`<!-- slide: ${MAX_EXPORT_SLIDE_PAGES} -->`);
    expect(md).not.toContain(`<!-- slide: ${MAX_EXPORT_SLIDE_PAGES + 1} -->`);

    const pdfpcJson = exportNotesToPdfpc(bundle, 2);
    const parsed = JSON.parse(pdfpcJson) as { pages: Array<{ idx: number; note: string }> };
    expect(parsed.pages.length).toBe(MAX_EXPORT_SLIDE_PAGES);
    expect(parsed.pages[parsed.pages.length - 1]?.idx).toBe(MAX_EXPORT_SLIDE_PAGES - 1);
  });

  it('caps huge slide numbers (10,001 / 10,000,000) and outputs sparse slides without freezing', () => {
    const bundle = createEmptyNotesBundle('deck-sparse', 'sparse.pdf');
    bundle.slides[1] = { markdown: 'Slide 1', updatedAt: 1 };
    bundle.slides[5_000] = { markdown: 'Sparse slide 5000', updatedAt: 1 };
    bundle.slides[10_001] = { markdown: 'Over limit 10001', updatedAt: 1 };
    bundle.slides[10_000_000] = { markdown: 'Astronomical slide', updatedAt: 1 };

    const md = exportNotesToMarkdown(bundle, 2);
    const slideHeaders = md.match(/<!-- slide: \d+ -->/g) ?? [];
    expect(slideHeaders).toEqual([
      '<!-- slide: 1 -->',
      '<!-- slide: 2 -->',
      '<!-- slide: 5000 -->',
    ]);
    expect(md).not.toContain('Over limit 10001');
    expect(md).not.toContain('Astronomical slide');

    const pdfpcJson = exportNotesToPdfpc(bundle, 2);
    const parsed = JSON.parse(pdfpcJson) as { pages: Array<{ idx: number; note: string }> };
    expect(parsed.pages.map((p) => p.idx)).toEqual([0, 1, 4999]);
    expect(parsed.pages[2]?.note).toBe('Sparse slide 5000');

    // Huge numPages itself is also clamped to MAX_EXPORT_SLIDE_PAGES
    const clampedPdfpc = exportNotesToPdfpc(
      createEmptyNotesBundle('deck-clamp', 'clamp.pdf'),
      10_000_000,
    );
    const parsedClamped = JSON.parse(clampedPdfpc) as { pages: unknown[] };
    expect(parsedClamped.pages.length).toBe(MAX_EXPORT_SLIDE_PAGES);
  });

  it('deduplicates non-canonical numeric keys (e.g. "5", "5 ", "05") when exporting', () => {
    const bundle = createEmptyNotesBundle('deck-dup-keys', 'dup.pdf');
    const rawSlides = bundle.slides as unknown as Record<string, { markdown: string; updatedAt: number }>;
    rawSlides['5'] = { markdown: 'Slide 5 note', updatedAt: 1 };
    rawSlides['5 '] = { markdown: 'Trailing space duplicate', updatedAt: 1 };
    rawSlides['05'] = { markdown: 'Leading zero duplicate', updatedAt: 1 };

    const md = exportNotesToMarkdown(bundle, 2);
    const slideHeaders = md.match(/<!-- slide: \d+ -->/g) ?? [];
    expect(slideHeaders).toEqual([
      '<!-- slide: 1 -->',
      '<!-- slide: 2 -->',
      '<!-- slide: 5 -->',
    ]);

    const pdfpcJson = exportNotesToPdfpc(bundle, 2);
    const parsed = JSON.parse(pdfpcJson) as { pages: Array<{ idx: number; note: string }> };
    expect(parsed.pages.map((p) => p.idx)).toEqual([0, 1, 4]);
  });
});

describe('PR-2 [H-07] useSpeakerNotes linkedNotesSource preservation on empty/0-note sidecar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(storageService, 'saveNotes').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'savePrefs').mockResolvedValue(DEFAULT_PREFS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupHook(options: { tauriMode?: boolean; fsAccessSupported?: boolean } = {}) {
    const timerBridgeRef: { current: SpeakerNotesTimerBridge } = {
      current: {
        countdownMinutes: 15,
        lastMinutesWarning: 3,
        applyCountdownMinutes: vi.fn(),
        applyLastMinutesWarning: vi.fn(),
      },
    };
    const tauriModeRef = { current: Boolean(options.tauriMode) };
    const setQrOverlay = vi.fn();
    const setInfoMessage = vi.fn();
    const setErrorMessage = vi.fn();
    const onCloseReadingTimePopover = vi.fn();

    const hook = renderHook(() =>
      useSpeakerNotes({
        locale: 'en',
        t: TRANSLATIONS.en,
        meta: createDeckMeta(),
        currentPage: 1,
        timerBridgeRef,
        tauriModeRef,
        fsAccessSupported: Boolean(options.fsAccessSupported),
        setQrOverlay,
        setInfoMessage,
        setErrorMessage,
        onCloseReadingTimePopover,
      }),
    );

    return {
      ...hook,
      setInfoMessage,
      setErrorMessage,
    };
  }

  it('returns applied: false for empty sidecar and preserves linkedNotesSource in Tauri mode', async () => {
    const { result, setErrorMessage } = setupHook({ tauriMode: true });

    // 1. Choose a valid sidecar file -> linkedNotesSource is set
    mockPickNotesFilePath.mockResolvedValueOnce('/tmp/valid-notes.md');
    mockReadLocalTextFile.mockResolvedValueOnce('<!-- slide: 1 -->\nValid presenter note');

    await act(async () => {
      await result.current.handleChooseNotesFile();
    });

    expect(result.current.linkedNotesSource).toMatchObject({
      kind: 'tauri-path',
      fileName: 'valid-notes.md',
      filePath: '/tmp/valid-notes.md',
    });
    expect(result.current.notesBundle?.slides[1]?.markdown).toBe('Valid presenter note');

    // 2. Choose an empty / 0-note sidecar -> applySidecarContent returns applied: false, linkedNotesSource stays intact
    mockPickNotesFilePath.mockResolvedValueOnce('/tmp/empty-notes.md');
    mockReadLocalTextFile.mockResolvedValueOnce('   \n\n  ');

    await act(async () => {
      await result.current.handleChooseNotesFile();
    });

    expect(result.current.linkedNotesSource).toMatchObject({
      kind: 'tauri-path',
      fileName: 'valid-notes.md',
      filePath: '/tmp/valid-notes.md',
    });
    expect(result.current.notesBundle?.slides[1]?.markdown).toBe('Valid presenter note');
    expect(setErrorMessage).toHaveBeenCalledWith(expect.stringContaining('empty-notes.md'));

    // Direct call to applySidecarContent verifies applied boolean
    let emptyRes!: Awaited<ReturnType<typeof result.current.applySidecarContent>>;
    await act(async () => {
      emptyRes = await result.current.applySidecarContent('', 'blank.md', 'deck-pr2', 'slides.pdf', 5);
    });
    expect(emptyRes.applied).toBe(false);

    let validRes!: Awaited<ReturnType<typeof result.current.applySidecarContent>>;
    await act(async () => {
      validRes = await result.current.applySidecarContent(
        '<!-- slide: 2 -->\nSecond slide note',
        'valid2.md',
        'deck-pr2',
        'slides.pdf',
        5,
      );
    });
    expect(validRes.applied).toBe(true);
    expect(validRes.slides[2]?.markdown).toBe('Second slide note');
  });

  it('preserves linkedNotesSource in File System Access API mode and handleSidecarFile when empty file is picked', async () => {
    const { result } = setupHook({ tauriMode: false, fsAccessSupported: true });

    const validHandle = {
      name: 'fs-valid.md',
      getFile: vi.fn(async () => ({
        text: async () => '<!-- slide: 1 -->\nFS Access note',
      })),
    };
    mockPickNotesFileHandle.mockResolvedValueOnce(validHandle);

    await act(async () => {
      await result.current.handleChooseNotesFile();
    });

    expect(result.current.linkedNotesSource).toMatchObject({
      kind: 'fs-handle',
      fileName: 'fs-valid.md',
    });

    // Picking an empty file via FS Access API must NOT overwrite linkedNotesSource
    const emptyHandle = {
      name: 'fs-empty.md',
      getFile: vi.fn(async () => ({
        text: async () => '',
      })),
    };
    mockPickNotesFileHandle.mockResolvedValueOnce(emptyHandle);

    await act(async () => {
      await result.current.handleChooseNotesFile();
    });

    expect(result.current.linkedNotesSource).toMatchObject({
      kind: 'fs-handle',
      fileName: 'fs-valid.md',
    });

    // Picking an empty file via fallback File input (handleSidecarFile) must NOT clear linkedNotesSource
    const emptyFile = {
      name: 'fallback-empty.md',
      text: async () => '   ',
    } as unknown as File;

    await act(async () => {
      await result.current.handleSidecarFile(emptyFile);
    });

    expect(result.current.linkedNotesSource).toMatchObject({
      kind: 'fs-handle',
      fileName: 'fs-valid.md',
    });

    // Picking a valid file via fallback File input DOES clear linkedNotesSource
    const validFile = {
      name: 'fallback-valid.md',
      text: async () => '<!-- slide: 1 -->\nReplaced note',
    } as unknown as File;

    await act(async () => {
      await result.current.handleSidecarFile(validFile);
    });

    expect(result.current.linkedNotesSource).toBeNull();
    expect(result.current.notesBundle?.slides[1]?.markdown).toBe('Replaced note');
  });
});
