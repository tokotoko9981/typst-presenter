// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import {
  pickDirectory,
  type TypstCliStatus,
  type TypstCompileResultEvent,
} from '../../src/core/platform/DesktopBridge.ts';
import {
  MAX_TYPST_COMPILE_OPTION_ENTRIES,
  StorageService,
  storageService,
} from '../../src/core/storage/StorageService.ts';
import type { TypstCompileOptionPreset } from '../../src/core/storage/types.ts';
import { parseTypstDiagnostics } from '../../src/core/typst/typstDiagnostics.ts';
import {
  formatDisplayPath,
  getParentDirectory,
  normalizePathForStorageKey,
} from '../../src/core/typst/typstPathUtils.ts';
import { suggestTypstRootForDiagnostics } from '../../src/core/typst/typstRootSuggestion.ts';
import {
  TypstCompileDrawer,
  type TypstCompileDrawerProps,
} from '../../src/features/presenter/components/TypstCompileDrawer.tsx';
import { useTypstLiveCompile } from '../../src/features/presenter/hooks/useTypstLiveCompile.ts';

function createDeferred<T>() {
  let resolveFn!: (value: T | PromiseLike<T>) => void;
  let rejectFn!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  return { promise, resolve: resolveFn, reject: rejectFn };
}

function setMockTauriInvoke(
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null,
) {
  const win = window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  };
  if (invoke) {
    win.__TAURI_INTERNALS__ = { invoke };
  } else {
    delete win.__TAURI_INTERNALS__;
  }
}

function emitCompileResult(event: TypstCompileResultEvent) {
  window.dispatchEvent(new CustomEvent('tauri-mock:typst-compile-result', { detail: event }));
}

function renderDrawer(overrides: Partial<TypstCompileDrawerProps> = {}) {
  const props: TypstCompileDrawerProps = {
    cliStatus: {
      available: true,
      version: 'typst 0.13.1',
      path: '/usr/bin/typst',
      source: 'auto',
      error: null,
    },
    typstBinaryPath: '',
    hostOs: 'windows',
    watchedPath: null,
    buildStatus: 'idle',
    lastDurationMs: null,
    diagnostics: [],
    rootDir: '',
    inputsText: '',
    fontPathsText: '',
    fonts: [],
    loadingFonts: false,
    onChangeRootDir: vi.fn(),
    onChangeInputsText: vi.fn(),
    onChangeFontPathsText: vi.fn(),
    onPickRootDir: vi.fn(),
    onPickFontPath: vi.fn(),
    onApplyRootSuggestion: vi.fn(),
    onApplyTypstBinaryPath: vi.fn(),
    onPickTypstBinary: vi.fn(),
    onClearTypstBinaryPath: vi.fn(),
    onRefreshCli: vi.fn(),
    onPickTypstFile: vi.fn(),
    onRecompile: vi.fn(),
    onStopWatch: vi.fn(),
    onRefreshFonts: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };

  render(
    <I18nProvider>
      <TypstCompileDrawer {...props} />
    </I18nProvider>,
  );
  return props;
}

describe('PR-7 Feature 4: typstPathUtils & diagnostics display path cleanup', () => {
  it('strips \\\\?\\ and converts \\\\?\\UNC\\ (case-insensitive) in formatDisplayPath', () => {
    expect(formatDisplayPath('\\\\?\\C:\\deck\\slides.typ')).toBe('C:\\deck\\slides.typ');
    expect(formatDisplayPath('\\\\?\\UNC\\server\\share\\slides.typ')).toBe(
      '\\\\server\\share\\slides.typ',
    );
    expect(formatDisplayPath('\\\\?\\unc\\server\\share\\slides.typ')).toBe(
      '\\\\server\\share\\slides.typ',
    );
    expect(formatDisplayPath('/Users/alice/slides.typ')).toBe('/Users/alice/slides.typ');
    expect(formatDisplayPath('')).toBe('');
  });

  it('normalizes Windows/UNC storage keys case-insensitively while preserving POSIX case', () => {
    expect(normalizePathForStorageKey('\\\\?\\C:\\Deck\\Slides.typ')).toBe('c:\\deck\\slides.typ');
    expect(normalizePathForStorageKey('c:/deck//slides.typ')).toBe('c:\\deck\\slides.typ');
    expect(normalizePathForStorageKey('\\\\?\\UNC\\Server\\Share\\Talk\\slides.typ')).toBe(
      '\\\\server\\share\\talk\\slides.typ',
    );
    expect(normalizePathForStorageKey('\\\\server\\share\\talk\\slides.typ\\')).toBe(
      '\\\\server\\share\\talk\\slides.typ',
    );
    expect(normalizePathForStorageKey('/Users/Alice/Talk.typ')).toBe('/Users/Alice/Talk.typ');
    expect(normalizePathForStorageKey('/Users/alice/Talk.typ')).not.toBe(
      normalizePathForStorageKey('/Users/Alice/Talk.typ'),
    );
  });

  it('computes parent directories accurately across Windows, UNC, and POSIX roots', () => {
    expect(getParentDirectory('C:\\a\\b\\c.typ')).toBe('C:\\a\\b');
    expect(getParentDirectory('\\\\?\\C:\\a\\b\\c.typ')).toBe('C:\\a\\b');
    expect(getParentDirectory('C:\\a')).toBe('C:\\');
    expect(getParentDirectory('C:\\')).toBeNull();

    expect(getParentDirectory('\\\\server\\share\\a\\b')).toBe('\\\\server\\share\\a');
    expect(getParentDirectory('\\\\?\\UNC\\server\\share\\a\\b')).toBe('\\\\server\\share\\a');
    expect(getParentDirectory('\\\\server\\share\\a')).toBe('\\\\server\\share');
    expect(getParentDirectory('\\\\server\\share')).toBeNull();

    expect(getParentDirectory('/a/b/c.typ')).toBe('/a/b');
    expect(getParentDirectory('/a')).toBe('/');
    expect(getParentDirectory('/')).toBeNull();
    expect(getParentDirectory('')).toBeNull();
  });

  it('strips \\\\?\\ and \\\\?\\UNC\\ in parseTypstDiagnostics', () => {
    const stderr = [
      '\\\\?\\C:\\deck\\slides.typ:12:5: error: unclosed delimiter',
      '\\\\?\\UNC\\nas\\talks\\deck.typ:4:1: warning: unused variable',
    ].join('\n');
    const diags = parseTypstDiagnostics(stderr);
    expect(diags).toHaveLength(2);
    expect(diags[0]?.file).toBe('C:\\deck\\slides.typ');
    expect(diags[1]?.file).toBe('\\\\nas\\talks\\deck.typ');
  });
});

describe('PR-7 Feature 2: DesktopBridge.pickDirectory', () => {
  afterEach(() => {
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
  });

  it('returns null outside Tauri runtime', async () => {
    setMockTauriInvoke(null);
    await expect(pickDirectory({ title: 'Pick folder' })).resolves.toBeNull();
  });

  it('invokes pick_directory with nullable options and formats Windows extended prefixes', async () => {
    const invoke = vi.fn().mockResolvedValue('\\\\?\\C:\\Projects\\MyDeck');
    setMockTauriInvoke(invoke);

    const res = await pickDirectory({
      title: 'Select root',
      defaultPath: 'C:\\Projects',
    });

    expect(invoke).toHaveBeenCalledWith(
      'pick_directory',
      {
        title: 'Select root',
        defaultPath: 'C:\\Projects',
      },
      undefined,
    );
    expect(res).toBe('C:\\Projects\\MyDeck');

    invoke.mockResolvedValueOnce('\\\\?\\UNC\\server\\share\\fonts');
    await expect(pickDirectory()).resolves.toBe('\\\\server\\share\\fonts');
    expect(invoke).toHaveBeenLastCalledWith(
      'pick_directory',
      {
        title: null,
        defaultPath: null,
      },
      undefined,
    );
  });

  it('returns null when pick_directory returns empty string or throws', async () => {
    const invoke = vi.fn().mockResolvedValueOnce('   ').mockRejectedValueOnce(new Error('dialog failed'));
    setMockTauriInvoke(invoke);

    await expect(pickDirectory()).resolves.toBeNull();
    await expect(pickDirectory()).resolves.toBeNull();
  });
});

describe('PR-7 Feature 1: StorageService compile options persistence & 50-entry LRU', () => {
  it('sanitizes compile options, deduplicates Windows keys, and evicts oldest entries past 50', async () => {
    const svc = new StorageService();
    const byFile: Record<string, TypstCompileOptionPreset> = {};
    for (let i = 1; i <= 55; i += 1) {
      byFile[`/decks/file-${i}.typ`] = {
        rootDir: `\\\\?\\C:\\root-${i}`,
        inputsText: `idx=${i}`,
        fontPathsText: `./fonts-${i}`,
        updatedAt: i * 1000,
      };
    }
    // Duplicate Windows path with extended prefix & different case (newer timestamp wins)
    byFile['\\\\?\\C:\\Decks\\Main.typ'] = {
      rootDir: 'C:\\older-root',
      inputsText: '',
      fontPathsText: '',
      updatedAt: 90_000,
    };
    byFile['c:/decks/main.typ'] = {
      rootDir: '\\\\?\\C:\\newer-root',
      inputsText: 'lang=ja',
      fontPathsText: 'C:\\fonts',
      updatedAt: 95_000,
    };

    const saved = await svc.savePrefs({
      typstCompileOptions: {
        rootDir: '\\\\?\\C:\\workspace',
        inputsText: 'theme=dark',
        fontPathsText: './fonts',
        updatedAt: 99_000,
      },
      typstCompileOptionsByFile: byFile,
    });

    expect(saved.typstCompileOptions?.rootDir).toBe('C:\\workspace');
    const keys = Object.keys(saved.typstCompileOptionsByFile ?? {});
    expect(keys).toHaveLength(MAX_TYPST_COMPILE_OPTION_ENTRIES);
    expect(saved.typstCompileOptionsByFile?.['c:\\decks\\main.typ']?.rootDir).toBe('C:\\newer-root');
    // Oldest entries (1..6) should have been evicted while 55 and main.typ remain
    expect(saved.typstCompileOptionsByFile?.['/decks/file-1.typ']).toBeUndefined();
    expect(saved.typstCompileOptionsByFile?.['/decks/file-55.typ']?.rootDir).toBe('C:\\root-55');
  });

  it('maintains backward compatibility when legacy prefs omit typstCompileOptions', async () => {
    const svc = new StorageService();
    const prefs = await svc.getPrefs();
    expect(prefs.typstCompileOptions).toEqual({
      rootDir: '',
      inputsText: '',
      fontPathsText: '',
      updatedAt: 0,
    });
    expect(prefs.typstCompileOptionsByFile).toEqual({});
  });
});

describe('PR-7 Feature 3: suggestTypstRootForDiagnostics', () => {
  it('ignores unrelated syntax errors and plain missing file errors', () => {
    expect(
      suggestTypstRootForDiagnostics(
        [{ severity: 'error', message: 'unclosed delimiter', raw: 'slides.typ:1:1: error: unclosed delimiter' }],
        'slides.typ:1:1: error: unclosed delimiter',
        '/work/repo/decks/slides.typ',
        '',
      ),
    ).toBeNull();

    expect(
      suggestTypstRootForDiagnostics(
        [
          {
            severity: 'error',
            message: 'file not found (searched at /work/repo/decks/missing.typ)',
            raw: 'slides.typ:2:1: error: file not found',
          },
        ],
        'file not found (searched at /work/repo/decks/missing.typ)',
        '/work/repo/decks/slides.typ',
        '',
      ),
    ).toBeNull();
  });

  it('suggests N levels up when ../ or ..\\ traversal appears in diagnostics', () => {
    const suggestion = suggestTypstRootForDiagnostics(
      [
        {
          severity: 'error',
          message: 'cannot read file outside of project root',
          raw: '\\\\?\\C:\\work\\repo\\decks\\q1\\slides.typ:1:9: error: cannot read file outside of project root (../../shared/lib.typ)',
        },
      ],
      'cannot read file outside of project root: ../../shared/lib.typ',
      '\\\\?\\C:\\work\\repo\\decks\\q1\\slides.typ',
      '',
    );
    expect(suggestion).not.toBeNull();
    expect(suggestion?.suggestedRoot).toBe('C:\\work\\repo');
    expect(suggestion?.levelsUp).toBe(2);
  });

  it('climbs one level above currentRootDir when no ../ is present and currentRootDir is an ancestor', () => {
    const suggestion = suggestTypstRootForDiagnostics(
      [{ severity: 'error', message: 'access denied', raw: 'error: access denied' }],
      'error: access denied',
      '/work/repo/decks/talk/slides.typ',
      '/work/repo/decks',
    );
    expect(suggestion).not.toBeNull();
    expect(suggestion?.suggestedRoot).toBe('/work/repo');
  });

  it('climbs one extra level if computed candidate equals currentRootDir and returns null at root', () => {
    const climbed = suggestTypstRootForDiagnostics(
      [
        {
          severity: 'error',
          message: 'cannot escape project root: ../common.typ',
          raw: 'error: cannot escape project root: ../common.typ',
        },
      ],
      '',
      '/work/repo/slides/talk.typ',
      '/work/repo',
    );
    expect(climbed?.suggestedRoot).toBe('/work');

    const atRoot = suggestTypstRootForDiagnostics(
      [{ severity: 'error', message: 'access denied', raw: 'error: access denied' }],
      'error: access denied',
      'C:\\talk\\slides.typ',
      'C:\\',
    );
    expect(atRoot).toBeNull();
  });
  it('rejects filesystem root, home directories, and traversals exceeding 4 levels up', () => {
    // Home directory POSIX (/home/alice) & macOS (/Users/alice) & Windows (C:\Users\alice)
    expect(
      suggestTypstRootForDiagnostics(
        [{ severity: 'error', message: 'cannot escape project root: ../secret.typ', raw: '' }],
        '',
        '/home/alice/slides/talk.typ',
        '',
      ),
    ).toBeNull();
    expect(
      suggestTypstRootForDiagnostics(
        [{ severity: 'error', message: 'cannot escape project root: ../secret.typ', raw: '' }],
        '',
        '/Users/alice/slides/talk.typ',
        '',
      ),
    ).toBeNull();
    expect(
      suggestTypstRootForDiagnostics(
        [{ severity: 'error', message: 'cannot escape project root: ..\\secret.typ', raw: '' }],
        '',
        'C:\\Users\\alice\\slides\\talk.typ',
        '',
      ),
    ).toBeNull();

    // Exceeds 4 levels up (5 levels)
    expect(
      suggestTypstRootForDiagnostics(
        [{ severity: 'error', message: 'cannot read file outside of project root: ../../../../../lib.typ', raw: '' }],
        '',
        '/work/a/b/c/d/e/f/slides.typ',
        '',
      ),
    ).toBeNull();
  });
});

describe('PR-7 Integration: useTypstLiveCompile options persistence, pickers & root suggestion', () => {
  let invokeMock: ReturnType<typeof vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>>;
  let getPrefsSpy: ReturnType<typeof vi.spyOn>;
  let savePrefsSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'windows', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return {
          available: true,
          version: 'typst 0.13.1',
          path: '\\\\?\\C:\\Tools\\typst.exe',
          source: 'auto',
          error: null,
        } satisfies TypstCliStatus;
      }
      if (cmd === 'start_typst_watch' || cmd === 'stop_typst_watch') {
        return undefined;
      }
      return null;
    });
    setMockTauriInvoke(invokeMock);

    getPrefsSpy = vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      typstBinaryPath: '',
      typstCompileOptions: {
        rootDir: '\\\\?\\C:\\SavedRoot',
        inputsText: 'theme=dark',
        fontPathsText: 'C:\\SavedFonts',
        updatedAt: 1000,
      },
      typstCompileOptionsByFile: {
        'c:\\decks\\b\\slides.typ': {
          rootDir: 'C:\\DecksBRoot',
          inputsText: 'deck=b',
          fontPathsText: 'C:\\FontsB',
          updatedAt: 2000,
        },
      },
    });
    savePrefsSpy = vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));
  });

  afterEach(() => {
    cleanup();
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
  });

  it('restores saved compile options on mount, formats extended paths, and restores per-file presets on file switch', async () => {
    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.cliStatus?.path).toBe('C:\\Tools\\typst.exe');
    expect(result.current.rootDir).toBe('C:\\SavedRoot');
    expect(result.current.inputsText).toBe('theme=dark');
    expect(result.current.fontPathsText).toBe('C:\\SavedFonts');

    // Switch to Deck B -> restores Deck B saved preset and passes it to start_typst_watch
    await act(async () => {
      await result.current.startWatchPath('\\\\?\\C:\\Decks\\B\\slides.typ');
    });

    expect(result.current.watchedPath).toBe('C:\\Decks\\B\\slides.typ');
    expect(result.current.rootDir).toBe('C:\\DecksBRoot');
    expect(result.current.inputsText).toBe('deck=b');
    expect(result.current.fontPathsText).toBe('C:\\FontsB');
    expect(invokeMock).toHaveBeenCalledWith(
      'start_typst_watch',
      {
        filePath: 'C:\\Decks\\B\\slides.typ',
        options: {
          root: 'C:\\DecksBRoot',
          inputs: ['deck=b'],
          fontPaths: ['C:\\FontsB'],
        },
      },
      undefined,
    );
  });

  it('does not overwrite user-edited options if initial getPrefs resolves later', async () => {
    const deferredPrefs = createDeferred<Awaited<ReturnType<typeof storageService.getPrefs>>>();
    getPrefsSpy.mockReturnValueOnce(deferredPrefs.promise);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));

    act(() => {
      result.current.setRootDir('C:\\ManualRoot');
    });

    await act(async () => {
      deferredPrefs.resolve({
        noteFontSizePx: 16,
        autoStartTimerOnFirstNav: false,
        countdownMinutes: 15,
        lastMinutesWarning: 3,
        endTimeHHMM: '',
        laserColor: '#ef4444',
        penColor: '#ef4444',
        penWidth: 0.008,
        spotlightRadius: 0.16,
        activeDeckId: null,
        typstCompileOptions: {
          rootDir: 'C:\\StaleRoot',
          inputsText: 'stale=1',
          fontPathsText: '',
          updatedAt: 500,
        },
        typstCompileOptionsByFile: {},
      });
      await Promise.resolve();
    });

    expect(result.current.rootDir).toBe('C:\\ManualRoot');
  });

  it('guards pickRootDir/pickFontPath against concurrent double-opening and deduplicates font paths', async () => {
    const firstPick = createDeferred<string | null>();
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'windows', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return {
          available: true,
          version: 'typst 0.13.1',
          path: 'C:\\Tools\\typst.exe',
          source: 'auto',
          error: null,
        } satisfies TypstCliStatus;
      }
      if (cmd === 'pick_directory') {
        return firstPick.promise;
      }
      return undefined;
    });

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    let pRoot!: Promise<string | null>;
    let pSecond!: Promise<string | null>;
    await act(async () => {
      pRoot = result.current.pickRootDir();
      pSecond = result.current.pickFontPath();
    });

    expect(result.current.pickingRootDir).toBe(true);
    expect(result.current.pickingFontPath).toBe(false);
    await expect(pSecond).resolves.toBeNull();

    await act(async () => {
      firstPick.resolve('\\\\?\\C:\\PickedRoot');
      await pRoot;
    });

    expect(result.current.pickingRootDir).toBe(false);
    expect(result.current.rootDir).toBe('C:\\PickedRoot');

    // Now test pickFontPath append & deduplication
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'pick_directory') return '\\\\?\\C:\\NewFonts';
      return undefined;
    });

    await act(async () => {
      await result.current.pickFontPath();
    });
    expect(result.current.fontPathsText).toBe('C:\\SavedFonts\nC:\\NewFonts');

    // Picking same folder again with different case should not duplicate
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'pick_directory') return 'c:/newfonts';
      return undefined;
    });
    await act(async () => {
      await result.current.pickFontPath();
    });
    expect(result.current.fontPathsText).toBe('C:\\SavedFonts\nC:\\NewFonts');
    expect(savePrefsSpy).toHaveBeenCalled();
  });

  it('computes rootSuggestion on outside-root compile error and applies + recompiles in one click', async () => {
    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Clear saved root to simulate fresh project
    act(() => {
      result.current.setRootDir('');
    });

    await act(async () => {
      await result.current.startWatchPath('\\\\?\\C:\\Work\\Repo\\Decks\\slides.typ');
    });

    await act(async () => {
      emitCompileResult({
        buildId: 1,
        filePath: '\\\\?\\C:\\Work\\Repo\\Decks\\slides.typ',
        fileName: 'slides.pdf',
        ok: false,
        durationMs: 12,
        byteLength: 0,
        stderr:
          '\\\\?\\C:\\Work\\Repo\\Decks\\slides.typ:1:9: error: cannot read file outside of project root (../shared/lib.typ)',
        exitCode: 1,
        pdfpcQueryJson: null,
      });
    });

    expect(result.current.buildStatus).toBe('error');
    expect(result.current.rootSuggestion?.suggestedRoot).toBe('C:\\Work\\Repo');

    await act(async () => {
      await result.current.applySuggestedRootAndRecompile(
        result.current.rootSuggestion!.suggestedRoot,
      );
    });

    expect(result.current.rootDir).toBe('C:\\Work\\Repo');
    expect(invokeMock).toHaveBeenLastCalledWith(
      'start_typst_watch',
      {
        filePath: 'C:\\Work\\Repo\\Decks\\slides.typ',
        options: expect.objectContaining({
          root: 'C:\\Work\\Repo',
        }),
      },
      undefined,
    );
  });
});

describe('PR-7 UI: TypstCompileDrawer display cleanup, folder pickers & root suggestion panel', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('formats extended paths in UI, wires folder browse buttons, and disables both while picking', () => {
    const props = renderDrawer({
      cliStatus: {
        available: true,
        version: 'typst 0.13.1',
        path: '\\\\?\\C:\\Tools\\typst.exe',
        source: 'auto',
        error: null,
      },
      watchedPath: '\\\\?\\UNC\\nas\\talks\\slides.typ',
      rootDir: '\\\\?\\C:\\Work\\Repo',
      fontPathsText: 'C:\\Fonts',
    });

    expect(screen.getByTestId('typst-watched-path').textContent).toBe(
      '\\\\nas\\talks\\slides.typ',
    );
    expect(screen.getByText(/C:\\Tools\\typst\.exe/)).toBeInTheDocument();
    expect((screen.getByTestId('typst-root-input') as HTMLInputElement).value).toBe(
      'C:\\Work\\Repo',
    );
    expect((screen.getByTestId('typst-font-path-input') as HTMLInputElement).value).toBe(
      'C:\\Fonts',
    );

    fireEvent.click(screen.getByTestId('typst-root-browse-btn'));
    fireEvent.click(screen.getByTestId('typst-font-path-browse-btn'));
    expect(props.onPickRootDir).toHaveBeenCalledTimes(1);
    expect(props.onPickFontPath).toHaveBeenCalledTimes(1);

    cleanup();
    renderDrawer({ pickingRootDir: true });
    expect((screen.getByTestId('typst-root-browse-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('typst-font-path-browse-btn') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows root suggestion box on error and triggers one-click apply & recompile', () => {
    const onApplyRootSuggestion = vi.fn();
    renderDrawer({
      buildStatus: 'error',
      rootSuggestion: {
        suggestedRoot: 'C:\\Work\\Repo',
        levelsUp: 1,
        matchedReason: 'access denied',
      },
      onApplyRootSuggestion,
    });

    expect(screen.getByTestId('typst-root-suggestion-box')).toBeInTheDocument();
    expect(screen.getByTestId('typst-root-suggestion-path').textContent).toBe('C:\\Work\\Repo');

    fireEvent.click(screen.getByTestId('typst-apply-root-suggestion-btn'));
    expect(onApplyRootSuggestion).toHaveBeenCalledWith('C:\\Work\\Repo');
  });

  it('keeps TypstCompileDrawer compliant with DESIGN.md (no slate-* classes)', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/features/presenter/components/TypstCompileDrawer.tsx'),
      'utf8',
    );
    expect(src).not.toMatch(/\bslate-/);
  });
});

describe('PR-7 Round 1 fixes (Major 1-5 & Minor 1-4)', () => {
  afterEach(() => {
    cleanup();
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
  });

  it('[Minor-4] normalizes consecutive POSIX slashes in getParentDirectory', () => {
    expect(getParentDirectory('/a//b')).toBe('/a');
    expect(getParentDirectory('/a///b///')).toBe('/a');
    expect(getParentDirectory('///')).toBeNull();
  });

  it('[Minor-1] climbs above currentRootDir when ../ candidate is narrower than currentRootDir', () => {
    const suggestion = suggestTypstRootForDiagnostics(
      [
        {
          severity: 'error',
          message: 'cannot read file outside of project root: ../common.typ',
          raw: 'error: cannot read file outside of project root: ../common.typ',
        },
      ],
      'cannot read file outside of project root: ../common.typ',
      '/work/repo/a/b/slides.typ',
      '/work/repo',
    );
    // ../ from /work/repo/a/b yields /work/repo/a, which is deeper than currentRootDir /work/repo
    // -> must climb one level above /work/repo to /work
    expect(suggestion?.suggestedRoot).toBe('/work');
  });

  it('[Major-3 & Minor-3] serializes concurrent StorageService.savePrefs writes and merges typstCompileOptionsByFile', async () => {
    const svc = new StorageService();
    await svc.saveTypstCompileOptions(
      { rootDir: '/projA', inputsText: 'a=1', fontPathsText: '', updatedAt: 1000 },
      '/projA/slides.typ',
    );
    await Promise.all([
      svc.saveTypstCompileOptions(
        { rootDir: '/projB', inputsText: 'b=2', fontPathsText: '', updatedAt: 2000 },
        '/projB/slides.typ',
      ),
      svc.saveTypstCompileOptions(
        { rootDir: '/projC', inputsText: 'c=3', fontPathsText: '', updatedAt: 3000 },
        '/projC/slides.typ',
      ),
    ]);

    const prefs = await svc.getPrefs();
    expect(prefs.typstCompileOptionsByFile?.['/projA/slides.typ']?.rootDir).toBe('/projA');
    expect(prefs.typstCompileOptionsByFile?.['/projB/slides.typ']?.rootDir).toBe('/projB');
    expect(prefs.typstCompileOptionsByFile?.['/projC/slides.typ']?.rootDir).toBe('/projC');
  });

  it('[Major-1] waits for initial getPrefs hydration before startWatchPath resolves per-file options', async () => {
    const deferredPrefs = createDeferred<Awaited<ReturnType<typeof storageService.getPrefs>>>();
    vi.spyOn(storageService, 'getPrefs').mockReturnValueOnce(deferredPrefs.promise);
    vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return { available: true, version: 'typst 0.13.1', path: '/usr/bin/typst', source: 'auto', error: null };
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));

    // Call startWatchPath BEFORE getPrefs() has resolved
    let watchPromise!: Promise<boolean>;
    act(() => {
      watchPromise = result.current.startWatchPath('/repo/deck/slides.typ');
    });

    // start_typst_watch must not have been invoked yet while hydration is pending
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'start_typst_watch')).toBe(false);

    await act(async () => {
      deferredPrefs.resolve({
        noteFontSizePx: 16,
        autoStartTimerOnFirstNav: false,
        countdownMinutes: 15,
        lastMinutesWarning: 3,
        endTimeHHMM: '',
        laserColor: '#ef4444',
        penColor: '#ef4444',
        penWidth: 0.008,
        spotlightRadius: 0.16,
        activeDeckId: null,
        typstBinaryPath: '',
        typstCompileOptions: { rootDir: '', inputsText: '', fontPathsText: '', updatedAt: 0 },
        typstCompileOptionsByFile: {
          '/repo/deck/slides.typ': {
            rootDir: '/repo',
            inputsText: 'mode=release',
            fontPathsText: '/repo/fonts',
            updatedAt: 5000,
          },
        },
      });
      await watchPromise;
    });

    expect(invokeMock).toHaveBeenCalledWith(
      'start_typst_watch',
      {
        filePath: '/repo/deck/slides.typ',
        options: {
          root: '/repo',
          inputs: ['mode=release'],
          fontPaths: ['/repo/fonts'],
        },
      },
      undefined,
    );
  });

  it('[Major-2] resets stale rootDir on unregistered file switch and on unrelated first-open global root', async () => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      typstBinaryPath: '',
      typstCompileOptions: {
        rootDir: '/unrelated-project',
        inputsText: '',
        fontPathsText: '',
        updatedAt: 1000,
      },
      typstCompileOptionsByFile: {
        '/projA/slides.typ': {
          rootDir: '/projA',
          inputsText: 'env=a',
          fontPathsText: '/projA/fonts',
          updatedAt: 2000,
        },
      },
    });
    vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return { available: true, version: 'typst 0.13.1', path: '/usr/bin/typst', source: 'auto', error: null };
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.rootDir).toBe('/unrelated-project');

    // First open of unregistered file outside /unrelated-project -> must reset rootDir to ''
    await act(async () => {
      await result.current.startWatchPath('/other/talk/slides.typ');
    });
    expect(result.current.rootDir).toBe('');
    expect(invokeMock).toHaveBeenLastCalledWith(
      'start_typst_watch',
      {
        filePath: '/other/talk/slides.typ',
        options: {},
      },
      undefined,
    );

    // Switch to registered /projA/slides.typ -> restores projA options
    await act(async () => {
      await result.current.startWatchPath('/projA/slides.typ');
    });
    expect(result.current.rootDir).toBe('/projA');
    expect(result.current.inputsText).toBe('env=a');

    // Switch to unregistered /projB/slides.typ -> resets options cleanly
    await act(async () => {
      await result.current.startWatchPath('/projB/slides.typ');
    });
    expect(result.current.rootDir).toBe('');
    expect(result.current.inputsText).toBe('');
    expect(result.current.fontPathsText).toBe('');
    expect(invokeMock).toHaveBeenLastCalledWith(
      'start_typst_watch',
      {
        filePath: '/projB/slides.typ',
        options: {},
      },
      undefined,
    );
  });

  it('[Major-3 & Minor-2] preserves existing per-file map on early edit and persists pre-entered options on first unregistered open', async () => {
    const deferredPrefs = createDeferred<Awaited<ReturnType<typeof storageService.getPrefs>>>();
    vi.spyOn(storageService, 'getPrefs').mockReturnValueOnce(deferredPrefs.promise);
    const savePrefsSpy = vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return { available: true, version: 'typst 0.13.1', path: '/usr/bin/typst', source: 'auto', error: null };
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));

    // Edit before getPrefs() finishes
    act(() => {
      result.current.setRootDir('/manual-root');
    });

    await act(async () => {
      deferredPrefs.resolve({
        noteFontSizePx: 16,
        autoStartTimerOnFirstNav: false,
        countdownMinutes: 15,
        lastMinutesWarning: 3,
        endTimeHHMM: '',
        laserColor: '#ef4444',
        penColor: '#ef4444',
        penWidth: 0.008,
        spotlightRadius: 0.16,
        activeDeckId: null,
        typstBinaryPath: '',
        typstCompileOptions: { rootDir: '/old', inputsText: '', fontPathsText: '', updatedAt: 100 },
        typstCompileOptionsByFile: {
          '/existing/deck.typ': {
            rootDir: '/existing',
            inputsText: 'k=v',
            fontPathsText: '',
            updatedAt: 200,
          },
        },
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    // Open an unregistered file with manually configured /manual-root -> persists under both existing & new key
    await act(async () => {
      await result.current.startWatchPath('/manual-root/sub/slides.typ');
      await Promise.resolve();
    });

    const lastCallArg = savePrefsSpy.mock.calls.at(-1)?.[0];
    expect(lastCallArg?.typstCompileOptionsByFile?.['/existing/deck.typ']?.rootDir).toBe('/existing');
    expect(lastCallArg?.typstCompileOptionsByFile?.['/manual-root/sub/slides.typ']?.rootDir).toBe(
      '/manual-root',
    );
  });

  it('[Major-4 & Major-5] clears rawStderr on failure/recompile, closes rootSuggestion immediately on apply, and passes picker titles [Minor-3]', async () => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      typstBinaryPath: '',
      typstCompileOptions: { rootDir: '', inputsText: '', fontPathsText: '', updatedAt: 0 },
      typstCompileOptionsByFile: {},
    });
    vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const pendingCli = createDeferred<TypstCliStatus>();
    let holdCli = false;
    let failStartWatch = false;
    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        if (holdCli) return pendingCli.promise;
        return { available: true, version: 'typst 0.13.1', path: '/usr/bin/typst', source: 'auto', error: null };
      }
      if (cmd === 'start_typst_watch') {
        if (failStartWatch) throw new Error('watch failed');
        return undefined;
      }
      if (cmd === 'pick_directory') {
        return '/work/fonts';
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // [Minor-3] Picker passes title
    await act(async () => {
      await result.current.pickFontPath();
    });
    expect(invokeMock).toHaveBeenCalledWith(
      'pick_directory',
      {
        title: 'Select Typst font folder',
        defaultPath: null,
      },
      undefined,
    );

    await act(async () => {
      await result.current.startWatchPath('/work/repo/decks/slides.typ');
    });

    // Trigger outside-root error -> rootSuggestion appears
    await act(async () => {
      emitCompileResult({
        buildId: 1,
        filePath: '/work/repo/decks/slides.typ',
        fileName: 'slides.pdf',
        ok: false,
        durationMs: 10,
        byteLength: 0,
        stderr: 'error: cannot read file outside of project root (../shared.typ)',
        exitCode: 1,
        pdfpcQueryJson: null,
      });
    });
    expect(result.current.rootSuggestion?.suggestedRoot).toBe('/work/repo');

    // [Major-5] While refreshCliStatus is pending during apply, rootSuggestion must close immediately
    holdCli = true;
    let applyPromise!: Promise<boolean>;
    act(() => {
      applyPromise = result.current.applySuggestedRootAndRecompile('/work/repo');
    });
    expect(result.current.buildStatus).toBe('compiling');
    expect(result.current.rawStderr).toBe('');
    expect(result.current.rootSuggestion).toBeNull();

    // [Major-4] If startTypstWatch fails with unrelated error, rawStderr is replaced and rootSuggestion stays null
    failStartWatch = true;
    await act(async () => {
      pendingCli.resolve({
        available: true,
        version: 'typst 0.13.1',
        path: '/usr/bin/typst',
        source: 'auto',
        error: null,
      });
      await applyPromise;
    });
    expect(result.current.buildStatus).toBe('error');
    expect(result.current.rawStderr).toBe('watch failed');
    expect(result.current.rootSuggestion).toBeNull();

    // [Major-5] Drawer disables suggestion button when checkingCli is true
    renderDrawer({
      buildStatus: 'error',
      checkingCli: true,
      rootSuggestion: {
        suggestedRoot: '/work/repo',
        levelsUp: 1,
        matchedReason: 'access denied',
      },
    });
    expect((screen.getByTestId('typst-apply-root-suggestion-btn') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe('PR-7 Edge-Case Regressions: stopWatch isolation, quoted/whitespace paths, and debounced persistence', () => {
  afterEach(() => {
    vi.useRealTimers();
    setMockTauriInvoke(null);
    vi.restoreAllMocks();
    cleanup();
  });

  it('handles leading-whitespace \\\\?\\ paths and Windows "Copy as path" quoted paths while preserving in-progress typing', () => {
    expect(formatDisplayPath('  \\\\?\\C:\\Users\\me\\slides.typ  ')).toBe(
      'C:\\Users\\me\\slides.typ',
    );
    expect(formatDisplayPath('  \\\\?\\UNC\\server\\share\\slides.typ  ')).toBe(
      '\\\\server\\share\\slides.typ',
    );
    expect(formatDisplayPath('"C:\\Users\\me\\My Project"')).toBe('C:\\Users\\me\\My Project');
    expect(formatDisplayPath('  "\\\\?\\C:\\Users\\me\\My Project"  ')).toBe(
      'C:\\Users\\me\\My Project',
    );
    expect(formatDisplayPath("  '\\\\?\\UNC\\server\\share\\dir'  ")).toBe(
      '\\\\server\\share\\dir',
    );
    expect(formatDisplayPath('""')).toBe('');
    // Preserve trailing space during normal typing
    expect(formatDisplayPath('C:\\My ')).toBe('C:\\My ');

    expect(normalizePathForStorageKey('  "\\\\?\\C:\\Users\\Me\\My Project\\"  ')).toBe(
      'c:\\users\\me\\my project',
    );
    expect(getParentDirectory('  "C:\\Users\\Me\\My Project\\slides.typ"  ')).toBe(
      'C:\\Users\\Me\\My Project',
    );
  });

  it('prevents A -> stopWatch -> B from leaking or persisting A options into unregistered file B, while restoring A on reopen', async () => {
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      typstBinaryPath: '',
      typstCompileOptions: { rootDir: '', inputsText: '', fontPathsText: '', updatedAt: 0 },
      typstCompileOptionsByFile: {},
    });

    const savePrefsSpy = vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'windows', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return { available: true, version: 'typst 0.13.1', path: 'C:\\typst.exe', source: 'auto', error: null };
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Open file A and configure --root (quoted path) + inputs
    await act(async () => {
      await result.current.startWatchPath('C:\\Work\\ProjectA\\decks\\a.typ');
    });
    act(() => {
      result.current.setRootDir('  "\\\\?\\C:\\Work\\ProjectA"  ');
      result.current.setInputsText('theme=dark');
    });
    expect(result.current.rootDir).toBe('C:\\Work\\ProjectA');

    // Stop watching A (flushes A's pending persist and clears active inputs)
    await act(async () => {
      await result.current.stopWatch();
      await Promise.resolve();
    });
    expect(result.current.watchedPath).toBeNull();
    expect(result.current.rootDir).toBe('');
    expect(result.current.inputsText).toBe('');

    const saveCountAfterStop = savePrefsSpy.mock.calls.length;

    // Open unregistered file B -> must NOT inherit A's --root/inputs and must NOT persist under B
    await act(async () => {
      await result.current.startWatchPath('C:\\Other\\b.typ');
      await Promise.resolve();
    });

    expect(result.current.rootDir).toBe('');
    expect(result.current.inputsText).toBe('');
    expect(invokeMock).toHaveBeenLastCalledWith(
      'start_typst_watch',
      {
        filePath: 'C:\\Other\\b.typ',
        options: {},
      },
      undefined,
    );
    expect(savePrefsSpy).toHaveBeenCalledTimes(saveCountAfterStop);
    for (const call of savePrefsSpy.mock.calls) {
      expect(call[0]?.typstCompileOptionsByFile?.['c:\\other\\b.typ']).toBeUndefined();
    }

    // Reopening file A restores A's saved options
    await act(async () => {
      await result.current.startWatchPath('C:\\Work\\ProjectA\\decks\\a.typ');
    });
    expect(result.current.rootDir).toBe('C:\\Work\\ProjectA');
    expect(result.current.inputsText).toBe('theme=dark');
  });

  it('debounces rapid persistCompileOptions writes and flushes pending edits on unmount', async () => {
    vi.useFakeTimers();
    vi.spyOn(storageService, 'getPrefs').mockResolvedValue({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      typstBinaryPath: '',
      typstCompileOptions: { rootDir: '', inputsText: '', fontPathsText: '', updatedAt: 0 },
      typstCompileOptionsByFile: {},
    });

    const savePrefsSpy = vi.spyOn(storageService, 'savePrefs').mockImplementation(async (patch) => ({
      noteFontSizePx: 16,
      autoStartTimerOnFirstNav: false,
      countdownMinutes: 15,
      lastMinutesWarning: 3,
      endTimeHHMM: '',
      laserColor: '#ef4444',
      penColor: '#ef4444',
      penWidth: 0.008,
      spotlightRadius: 0.16,
      activeDeckId: null,
      ...patch,
    }));

    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === 'get_platform_info') {
        return { runtime: 'tauri', os: 'linux', arch: 'x86_64', version: '0.7.1' };
      }
      if (cmd === 'check_typst_cli') {
        return { available: true, version: 'typst 0.13.1', path: '/usr/bin/typst', source: 'auto', error: null };
      }
      return undefined;
    });
    setMockTauriInvoke(invokeMock);

    const { result, unmount } = renderHook(() => useTypstLiveCompile({ onCompiledPdf: vi.fn() }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.startWatchPath('/work/proj/slides.typ');
    });
    savePrefsSpy.mockClear();

    // Rapid keystrokes should not trigger immediate writes
    act(() => {
      result.current.setRootDir('/w');
      result.current.setRootDir('/wo');
      result.current.setRootDir('/work');
      result.current.setRootDir('/work/proj');
    });
    expect(savePrefsSpy).not.toHaveBeenCalled();

    // Advancing past debounce coalesces into a single savePrefs call
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(savePrefsSpy).toHaveBeenCalledTimes(1);
    expect(
      savePrefsSpy.mock.calls[0]?.[0]?.typstCompileOptionsByFile?.['/work/proj/slides.typ']?.rootDir,
    ).toBe('/work/proj');

    // Pending edit flushed on unmount
    savePrefsSpy.mockClear();
    act(() => {
      result.current.setInputsText('draft=true');
    });
    expect(savePrefsSpy).not.toHaveBeenCalled();

    await act(async () => {
      unmount();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(savePrefsSpy).toHaveBeenCalledTimes(1);
    expect(
      savePrefsSpy.mock.calls[0]?.[0]?.typstCompileOptionsByFile?.['/work/proj/slides.typ']
        ?.inputsText,
    ).toBe('draft=true');
  });
});
