export type ReadingSpeedPreset = 'slow' | 'normal' | 'fast';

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
