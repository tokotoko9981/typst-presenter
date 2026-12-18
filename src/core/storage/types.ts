import type {
  DeckNotesBundle,
  ReadingSpeedPreset,
  SlideNoteEntry,
  SlideNoteSource,
} from '../notes/types.ts';
import type { CropMode } from '../pdf/types.ts';

export type {
  DeckNotesBundle,
  ReadingSpeedPreset,
  SlideNoteEntry,
  SlideNoteSource,
};

export interface StoredDeckMeta {
  deckId: string;
  fileName: string;
  byteLength: number;
  lastOpenedAt: number;
  currentPage?: number;
  cropMode?: CropMode;
  swapSplitHalves?: boolean;
  splitBannerDismissed?: boolean;
}

export interface StoredDeckBlob {
  deckId: string;
  bytes: ArrayBuffer;
}

export interface StoredDeckRecord extends StoredDeckMeta {
  bytes: ArrayBuffer;
}

export type StorageWriteErrorCode = 'QUOTA_EXCEEDED' | 'WRITE_FAILED';

export interface StorageWriteError {
  code: StorageWriteErrorCode;
  operation: string;
  error: unknown;
}

export interface TypstCompileOptionPreset {
  rootDir: string;
  inputsText: string;
  fontPathsText: string;
  updatedAt: number;
}

export interface PresenterPrefs {
  noteFontSizePx: number;
  autoStartTimerOnFirstNav: boolean;
  countdownMinutes: number;
  lastMinutesWarning: number;
  /** @deprecated Kept for backward compatibility; not applied to timer calculations. */
  endTimeHHMM: string;
  laserColor: string;
  penColor: string;
  penWidth: number;
  spotlightRadius: number;
  activeDeckId: string | null;
  locale?: 'ja' | 'en';
  theme?: 'dark' | 'light';
  colorblindSafe?: boolean;
  showSlidePacingBar?: boolean;
  showCurrentClock?: boolean;
  chimeEnabled?: boolean;
  chimeVolume?: number;
  audienceProgressBar?: boolean;
  shareNotesByPageLabel?: boolean;
  paneSplitRatio?: number;
  readingSpeedPreset?: ReadingSpeedPreset;
  typstBinaryPath?: string;
  typstCompileOptions?: TypstCompileOptionPreset;
  typstCompileOptionsByFile?: Record<string, TypstCompileOptionPreset>;
}
