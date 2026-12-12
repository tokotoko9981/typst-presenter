import type { ReadingSpeedPreset } from '../notes/readingTime.ts';
import type { CropMode } from '../pdf/types.ts';

export type SlideNoteSource = 'embedded' | 'sidecar' | 'manual';

export interface SlideNoteEntry {
  markdown: string;
  targetSeconds?: number;
  updatedAt: number;
  source?: SlideNoteSource;
}

export interface DeckNotesBundle {
  version: 1;
  deckId: string;
  fileName: string;
  globalTargetSeconds: number;
  lastMinutesWarning: number;
  /** @deprecated Kept for backward compatibility with older files; not applied to timer calculations. */
  endTimeHHMM?: string;
  qrUrl?: string;
  qrLabel?: string;
  noteFontSizePx: number;
  slides: Record<number, SlideNoteEntry>;
}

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
