import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedDeckMeta } from '../../src/core/pdf/types.ts';
import { TRANSLATIONS, type Locale } from '../../src/core/i18n/translations.ts';
import { DEFAULT_PREFS, storageService } from '../../src/core/storage/StorageService.ts';
import {
  useSpeakerNotes,
  type SpeakerNotesTimerBridge,
} from '../../src/features/presenter/hooks/useSpeakerNotes.ts';

function createDeckMeta(overrides: Partial<LoadedDeckMeta> = {}): LoadedDeckMeta {
  return {
    deckId: 'deck-export-toast',
    fileName: 'talk.pdf',
    byteLength: 1024,
    numPages: 3,
    pageLabels: null,
    firstPageAspectRatio: 16 / 9,
    suggestedCropMode: 'full',
    outline: [],
    extractedNotes: {},
    ...overrides,
  };
}

describe('useSpeakerNotes handleExportNotes completion toast', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(storageService, 'saveNotes').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'savePrefs').mockResolvedValue(DEFAULT_PREFS);
    URL.createObjectURL = vi.fn(() => 'blob:mock-export-url');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  function setupHook(locale: Locale) {
    const timerBridgeRef: { current: SpeakerNotesTimerBridge } = {
      current: {
        countdownMinutes: 15,
        lastMinutesWarning: 3,
        applyCountdownMinutes: vi.fn(),
        applyLastMinutesWarning: vi.fn(),
      },
    };
    const tauriModeRef = { current: true };
    const setQrOverlay = vi.fn();
    const setInfoMessage = vi.fn();
    const setErrorMessage = vi.fn();
    const onCloseReadingTimePopover = vi.fn();

    const hook = renderHook(() =>
      useSpeakerNotes({
        locale,
        t: TRANSLATIONS[locale],
        meta: createDeckMeta(),
        currentPage: 1,
        timerBridgeRef,
        tauriModeRef,
        fsAccessSupported: false,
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

  it.each([
    { format: 'md' as const, expectedFile: 'talk-notes.md' },
    { format: 'json' as const, expectedFile: 'talk-notes.json' },
    { format: 'pdfpc' as const, expectedFile: 'talk.pdfpc' },
  ])(
    'shows English completion toast with exported filename for $format export',
    ({ format, expectedFile }) => {
      const { result, setInfoMessage } = setupHook('en');

      act(() => {
        result.current.handleExportNotes(format);
      });

      expect(setInfoMessage).toHaveBeenCalledTimes(1);
      expect(setInfoMessage).toHaveBeenCalledWith(
        `${TRANSLATIONS.en.msgExportNotesSuccess} ${expectedFile}`,
      );
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { format: 'md' as const, expectedFile: 'talk-notes.md' },
    { format: 'json' as const, expectedFile: 'talk-notes.json' },
    { format: 'pdfpc' as const, expectedFile: 'talk.pdfpc' },
  ])(
    'shows Japanese completion toast with exported filename for $format export',
    ({ format, expectedFile }) => {
      const { result, setInfoMessage } = setupHook('ja');

      act(() => {
        result.current.handleExportNotes(format);
      });

      expect(setInfoMessage).toHaveBeenCalledTimes(1);
      expect(setInfoMessage).toHaveBeenCalledWith(
        `${TRANSLATIONS.ja.msgExportNotesSuccess} ${expectedFile}`,
      );
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    },
  );

  it('shows error toast and clears info toast when export download fails', () => {
    URL.createObjectURL = vi.fn(() => {
      throw new Error('disk full');
    });
    const { result, setInfoMessage, setErrorMessage } = setupHook('en');

    act(() => {
      result.current.handleExportNotes('md');
    });

    expect(setInfoMessage).toHaveBeenCalledWith(null);
    expect(setErrorMessage).toHaveBeenLastCalledWith(
      `${TRANSLATIONS.en.msgExportNotesFailed} (disk full).`,
    );
  });
});
