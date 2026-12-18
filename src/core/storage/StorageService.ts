import {
  clampPaneSplitRatio,
  DEFAULT_PANE_SPLIT_RATIO,
} from '../layout/paneSplit.ts';
import {
  DEFAULT_READING_SPEED_PRESET,
  normalizeReadingSpeedPreset,
} from '../notes/readingTime.ts';
import type { CropMode } from '../pdf/types.ts';
import {
  formatDisplayPath,
  normalizePathForStorageKey,
} from '../typst/typstPathUtils.ts';
import type {
  DeckNotesBundle,
  PresenterPrefs,
  StorageWriteError,
  StoredDeckBlob,
  StoredDeckMeta,
  StoredDeckRecord,
  TypstCompileOptionPreset,
} from './types.ts';

export const DB_NAME = 'typst-presenter-db';
export const DB_VERSION = 2;
export const STORE_LEGACY_DECKS = 'decks';
export const STORE_DECK_META = 'deck_meta';
export const STORE_DECK_BLOBS = 'deck_blobs';
const STORE_NOTES = 'notes';
const STORE_PREFS = 'prefs';
const STORE_SESSIONS = 'sessions';
export const MAX_STORED_DECKS = 5;
export const MAX_TYPST_COMPILE_OPTION_ENTRIES = 50;

export interface StoredSessionSnapshot {
  sessionId: string;
  deckId: string | null;
  fileName: string | null;
  currentPage: number;
  totalPages: number;
  cropMode: CropMode;
  swapSplitHalves: boolean;
  curtainMode: 'none' | 'black' | 'white';
  frozen: boolean;
  audienceProgressBar?: boolean;
  updatedAt: number;
}

const DEFAULT_TYPST_COMPILE_OPTIONS: TypstCompileOptionPreset = {
  rootDir: '',
  inputsText: '',
  fontPathsText: '',
  updatedAt: 0,
};

export function sanitizeTypstCompileOptionPreset(raw: unknown): TypstCompileOptionPreset {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TYPST_COMPILE_OPTIONS };
  }
  const obj = raw as Record<string, unknown>;
  const rootDir = typeof obj.rootDir === 'string' ? formatDisplayPath(obj.rootDir).trim() : '';
  const inputsText = typeof obj.inputsText === 'string' ? obj.inputsText.trim() : '';
  const fontPathsText = typeof obj.fontPathsText === 'string' ? obj.fontPathsText.trim() : '';
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
      ? obj.updatedAt
      : 0;
  return {
    rootDir,
    inputsText,
    fontPathsText,
    updatedAt,
  };
}

export function sanitizeTypstCompileOptionsByFile(
  raw: unknown,
): Record<string, TypstCompileOptionPreset> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const deduped = new Map<string, TypstCompileOptionPreset>();
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizePathForStorageKey(rawKey);
    if (!key) continue;
    const preset = sanitizeTypstCompileOptionPreset(rawVal);
    const existing = deduped.get(key);
    if (!existing || preset.updatedAt >= existing.updatedAt) {
      deduped.set(key, preset);
    }
  }

  const sorted = Array.from(deduped.entries())
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, MAX_TYPST_COMPILE_OPTION_ENTRIES);

  const result: Record<string, TypstCompileOptionPreset> = {};
  for (const [key, preset] of sorted) {
    result[key] = preset;
  }
  return result;
}

export const DEFAULT_PREFS: PresenterPrefs = {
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
  chimeEnabled: false,
  chimeVolume: 0.7,
  audienceProgressBar: false,
  shareNotesByPageLabel: true,
  paneSplitRatio: DEFAULT_PANE_SPLIT_RATIO,
  readingSpeedPreset: DEFAULT_READING_SPEED_PRESET,
  typstBinaryPath: '',
  typstCompileOptions: { ...DEFAULT_TYPST_COMPILE_OPTIONS },
  typstCompileOptionsByFile: {},
};

export function clampNoteFontSize(px: number): number {
  if (!Number.isFinite(px)) return DEFAULT_PREFS.noteFontSizePx;
  return Math.max(12, Math.min(40, Math.round(px)));
}

function clampFiniteNumber(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, raw));
}

export function sanitizePresenterPrefs(raw: unknown): PresenterPrefs {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const sanitized: PresenterPrefs = {
    noteFontSizePx: clampNoteFontSize(
      typeof obj.noteFontSizePx === 'number' ? obj.noteFontSizePx : DEFAULT_PREFS.noteFontSizePx,
    ),
    autoStartTimerOnFirstNav:
      typeof obj.autoStartTimerOnFirstNav === 'boolean'
        ? obj.autoStartTimerOnFirstNav
        : DEFAULT_PREFS.autoStartTimerOnFirstNav,
    countdownMinutes: Math.round(
      clampFiniteNumber(obj.countdownMinutes, DEFAULT_PREFS.countdownMinutes, 1, 600),
    ),
    lastMinutesWarning: Math.round(
      clampFiniteNumber(obj.lastMinutesWarning, DEFAULT_PREFS.lastMinutesWarning, 0, 120),
    ),
    endTimeHHMM: typeof obj.endTimeHHMM === 'string' ? obj.endTimeHHMM : DEFAULT_PREFS.endTimeHHMM,
    laserColor:
      typeof obj.laserColor === 'string' && obj.laserColor.trim().length > 0
        ? obj.laserColor.trim()
        : DEFAULT_PREFS.laserColor,
    penColor:
      typeof obj.penColor === 'string' && obj.penColor.trim().length > 0
        ? obj.penColor.trim()
        : DEFAULT_PREFS.penColor,
    penWidth: clampFiniteNumber(obj.penWidth, DEFAULT_PREFS.penWidth, 0.001, 0.1),
    spotlightRadius: clampFiniteNumber(
      obj.spotlightRadius,
      DEFAULT_PREFS.spotlightRadius,
      0.04,
      0.5,
    ),
    activeDeckId:
      typeof obj.activeDeckId === 'string' && obj.activeDeckId.length > 0 ? obj.activeDeckId : null,
    chimeEnabled:
      typeof obj.chimeEnabled === 'boolean' ? obj.chimeEnabled : DEFAULT_PREFS.chimeEnabled,
    chimeVolume: clampFiniteNumber(obj.chimeVolume, DEFAULT_PREFS.chimeVolume ?? 0.7, 0, 1),
    audienceProgressBar:
      typeof obj.audienceProgressBar === 'boolean'
        ? obj.audienceProgressBar
        : DEFAULT_PREFS.audienceProgressBar,
    shareNotesByPageLabel:
      typeof obj.shareNotesByPageLabel === 'boolean'
        ? obj.shareNotesByPageLabel
        : DEFAULT_PREFS.shareNotesByPageLabel,
    paneSplitRatio: clampPaneSplitRatio(
      typeof obj.paneSplitRatio === 'number' ? obj.paneSplitRatio : DEFAULT_PANE_SPLIT_RATIO,
    ),
    readingSpeedPreset: normalizeReadingSpeedPreset(obj.readingSpeedPreset),
    typstBinaryPath: typeof obj.typstBinaryPath === 'string' ? obj.typstBinaryPath.trim() : '',
    typstCompileOptions: sanitizeTypstCompileOptionPreset(obj.typstCompileOptions),
    typstCompileOptionsByFile: sanitizeTypstCompileOptionsByFile(obj.typstCompileOptionsByFile),
  };

  if (obj.locale === 'ja' || obj.locale === 'en') {
    sanitized.locale = obj.locale;
  }
  if (obj.theme === 'dark' || obj.theme === 'light') {
    sanitized.theme = obj.theme;
  }
  if (typeof obj.colorblindSafe === 'boolean') {
    sanitized.colorblindSafe = obj.colorblindSafe;
  }
  if (typeof obj.showSlidePacingBar === 'boolean') {
    sanitized.showSlidePacingBar = obj.showSlidePacingBar;
  }
  if (typeof obj.showCurrentClock === 'boolean') {
    sanitized.showCurrentClock = obj.showCurrentClock;
  }

  return sanitized;
}

function clonePrefs(prefs: PresenterPrefs): PresenterPrefs {
  return sanitizePresenterPrefs(prefs);
}

function toDeckMeta(record: StoredDeckRecord | StoredDeckMeta): StoredDeckMeta {
  const byteLength =
    typeof record.byteLength === 'number' && Number.isFinite(record.byteLength) && record.byteLength >= 0
      ? record.byteLength
      : 'bytes' in record && record.bytes instanceof ArrayBuffer
        ? record.bytes.byteLength
        : 0;
  return {
    deckId: record.deckId,
    fileName: record.fileName,
    byteLength,
    lastOpenedAt: record.lastOpenedAt || Date.now(),
    ...(record.currentPage !== undefined ? { currentPage: record.currentPage } : {}),
    ...(record.cropMode !== undefined ? { cropMode: record.cropMode } : {}),
    ...(record.swapSplitHalves !== undefined ? { swapSplitHalves: record.swapSplitHalves } : {}),
    ...(record.splitBannerDismissed !== undefined
      ? { splitBannerDismissed: record.splitBannerDismissed }
      : {}),
  };
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function isClosingOrInvalidStateError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'InvalidStateError' || name === 'TransactionInactiveError';
}

export class StorageService {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly memDecks = new Map<string, StoredDeckRecord>();
  private readonly memNotes = new Map<string, DeckNotesBundle>();
  private memPrefs: PresenterPrefs = clonePrefs(DEFAULT_PREFS);
  private readonly memSessions = new Map<string, StoredSessionSnapshot>();
  private prefsWriteQueue: Promise<unknown> = Promise.resolve();
  private readonly deckStateQueues = new Map<string, Promise<unknown>>();
  private readonly errorListeners = new Set<(err: StorageWriteError) => void>();

  onStorageError(listener: (err: StorageWriteError) => void): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  private notifyStorageError(operation: string, error: unknown): void {
    const payload: StorageWriteError = {
      code: isQuotaExceededError(error) ? 'QUOTA_EXCEEDED' : 'WRITE_FAILED',
      operation,
      error,
    };
    for (const listener of this.errorListeners) {
      try {
        listener(payload);
      } catch {
        // Ignore listener errors so storage operations remain resilient.
      }
    }
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }

    let settled = false;
    let failedSync = false;
    let pending!: Promise<IDBDatabase | null>;

    const clearIfCurrent = () => {
      if (this.dbPromise === pending) {
        this.dbPromise = null;
      }
    };

    pending = new Promise<IDBDatabase | null>((resolve) => {
      const failAsync = () => {
        if (settled) return;
        settled = true;
        clearIfCurrent();
        resolve(null);
      };

      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          const tx = req.transaction;
          const metaStore = db.objectStoreNames.contains(STORE_DECK_META)
            ? tx?.objectStore(STORE_DECK_META) ?? null
            : db.createObjectStore(STORE_DECK_META, { keyPath: 'deckId' });
          const blobStore = db.objectStoreNames.contains(STORE_DECK_BLOBS)
            ? tx?.objectStore(STORE_DECK_BLOBS) ?? null
            : db.createObjectStore(STORE_DECK_BLOBS, { keyPath: 'deckId' });
          if (!db.objectStoreNames.contains(STORE_NOTES)) {
            db.createObjectStore(STORE_NOTES, { keyPath: 'deckId' });
          }
          if (!db.objectStoreNames.contains(STORE_PREFS)) {
            db.createObjectStore(STORE_PREFS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
            db.createObjectStore(STORE_SESSIONS, { keyPath: 'sessionId' });
          }

          // Synchronous v1 -> v2 cursor migration (no Promise/await inside onupgradeneeded)
          if (db.objectStoreNames.contains(STORE_LEGACY_DECKS)) {
            if (tx && metaStore && blobStore) {
              const legacyStore = tx.objectStore(STORE_LEGACY_DECKS);
              const cursorReq = legacyStore.openCursor();
              cursorReq.onsuccess = () => {
                const cursor = cursorReq.result;
                if (cursor) {
                  const raw = cursor.value as Partial<StoredDeckRecord> | null;
                  if (raw && typeof raw.deckId === 'string' && raw.deckId.length > 0) {
                    const bytes = raw.bytes instanceof ArrayBuffer ? raw.bytes : null;
                    const meta: StoredDeckMeta = {
                      deckId: raw.deckId,
                      fileName: typeof raw.fileName === 'string' ? raw.fileName : 'presentation.pdf',
                      byteLength:
                        typeof raw.byteLength === 'number' && Number.isFinite(raw.byteLength)
                          ? raw.byteLength
                          : bytes?.byteLength ?? 0,
                      lastOpenedAt:
                        typeof raw.lastOpenedAt === 'number' && Number.isFinite(raw.lastOpenedAt)
                          ? raw.lastOpenedAt
                          : Date.now(),
                      ...(raw.currentPage !== undefined ? { currentPage: raw.currentPage } : {}),
                      ...(raw.cropMode !== undefined ? { cropMode: raw.cropMode } : {}),
                      ...(raw.swapSplitHalves !== undefined
                        ? { swapSplitHalves: raw.swapSplitHalves }
                        : {}),
                      ...(raw.splitBannerDismissed !== undefined
                        ? { splitBannerDismissed: raw.splitBannerDismissed }
                        : {}),
                    };
                    metaStore.put(meta);
                    if (bytes) {
                      const blob: StoredDeckBlob = { deckId: raw.deckId, bytes };
                      blobStore.put(blob);
                    }
                  }
                  if (typeof cursor.delete === 'function') {
                    cursor.delete();
                  } else if (raw && typeof raw.deckId === 'string') {
                    legacyStore.delete(raw.deckId);
                  }
                  cursor.continue();
                } else {
                  db.deleteObjectStore(STORE_LEGACY_DECKS);
                }
              };
            } else {
              db.deleteObjectStore(STORE_LEGACY_DECKS);
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (settled) {
            db.close();
            return;
          }
          settled = true;
          db.onversionchange = () => {
            db.close();
            clearIfCurrent();
          };
          db.onclose = () => {
            clearIfCurrent();
          };
          resolve(db);
        };
        req.onerror = failAsync;
        req.onblocked = failAsync;
      } catch {
        settled = true;
        failedSync = true;
        resolve(null);
      }
    });

    this.dbPromise = failedSync ? null : pending;
    return pending;
  }

  private async runDeckWriteTx(
    db: IDBDatabase,
    meta: StoredDeckMeta,
    blob: StoredDeckBlob,
    evictAllOthers: boolean,
  ): Promise<{ ok: boolean; error?: unknown }> {
    return new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
      let finished = false;
      const finish = (ok: boolean, error?: unknown) => {
        if (finished) return;
        finished = true;
        resolve({ ok, error });
      };
      try {
        const tx = db.transaction([STORE_DECK_META, STORE_DECK_BLOBS], 'readwrite');
        const metaStore = tx.objectStore(STORE_DECK_META);
        const blobStore = tx.objectStore(STORE_DECK_BLOBS);

        const putAll = () => {
          metaStore.put(meta);
          blobStore.put(blob);

          const getAllReq = metaStore.getAll();
          getAllReq.onsuccess = () => {
            const all = ((getAllReq.result as StoredDeckMeta[]) ?? []).slice();
            all.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
            const maxKeep = evictAllOthers ? 1 : MAX_STORED_DECKS;
            const keepIds = new Set<string>();
            if (evictAllOthers) {
              keepIds.add(meta.deckId);
              for (const item of all) {
                if (item.deckId !== meta.deckId) {
                  metaStore.delete(item.deckId);
                  blobStore.delete(item.deckId);
                }
              }
            } else {
              const kept = all.slice(0, maxKeep);
              for (const item of kept) {
                keepIds.add(item.deckId);
              }
              for (const old of all.slice(maxKeep)) {
                metaStore.delete(old.deckId);
                blobStore.delete(old.deckId);
              }
            }

            if (typeof blobStore.getAllKeys === 'function') {
              const keysReq = blobStore.getAllKeys();
              keysReq.onsuccess = () => {
                const blobKeys = (keysReq.result as IDBValidKey[]) ?? [];
                for (const key of blobKeys) {
                  if (typeof key === 'string' && !keepIds.has(key)) {
                    blobStore.delete(key);
                  }
                }
              };
            }
          };
        };

        if (evictAllOthers) {
          const existingMetaReq = metaStore.getAllKeys?.();
          if (existingMetaReq) {
            existingMetaReq.onsuccess = () => {
              for (const key of (existingMetaReq.result as IDBValidKey[]) ?? []) {
                if (typeof key === 'string' && key !== meta.deckId) {
                  metaStore.delete(key);
                  blobStore.delete(key);
                }
              }
              putAll();
            };
          } else {
            putAll();
          }
        } else {
          putAll();
        }

        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
        tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
      } catch (err) {
        finish(false, err);
      }
    });
  }

  async saveDeck(record: StoredDeckRecord): Promise<void> {
    const clonedBytes = record.bytes.slice(0);
    const entry: StoredDeckRecord = {
      ...record,
      byteLength: record.byteLength || clonedBytes.byteLength,
      bytes: clonedBytes,
      lastOpenedAt: record.lastOpenedAt || Date.now(),
    };

    this.memDecks.set(entry.deckId, entry);
    this.evictMemDecks();

    const meta = toDeckMeta(entry);
    const blob: StoredDeckBlob = { deckId: entry.deckId, bytes: clonedBytes };

    let db = await this.openDb();
    if (!db) return;

    let result = await this.runDeckWriteTx(db, meta, blob, false);
    if (!result.ok && isClosingOrInvalidStateError(result.error)) {
      this.dbPromise = null;
      db = await this.openDb();
      if (db) {
        result = await this.runDeckWriteTx(db, meta, blob, false);
      }
    }

    if (!result.ok && isQuotaExceededError(result.error) && db) {
      // Aggressive eviction retry: clear older decks and retry saving the new deck once
      for (const existingId of Array.from(this.memDecks.keys())) {
        if (existingId !== entry.deckId) {
          this.memDecks.delete(existingId);
        }
      }
      result = await this.runDeckWriteTx(db, meta, blob, true);
    }

    if (!result.ok) {
      this.notifyStorageError('saveDeck', result.error);
    }
  }

  async updateDeckState(
    deckId: string,
    patch: Partial<
      Pick<
        StoredDeckMeta,
        'currentPage' | 'cropMode' | 'swapSplitHalves' | 'splitBannerDismissed' | 'lastOpenedAt'
      >
    >,
  ): Promise<void> {
    const prevQueue = this.deckStateQueues.get(deckId) ?? Promise.resolve();
    const run = async (): Promise<void> => {
      const nextTimestamp = patch.lastOpenedAt ?? Date.now();
      const memExisting = this.memDecks.get(deckId);
      if (memExisting) {
        this.memDecks.set(deckId, {
          ...memExisting,
          ...patch,
          lastOpenedAt: nextTimestamp,
        });
      }

      const db = await this.openDb();
      if (!db) return;

      const writeOnce = (targetDb: IDBDatabase) =>
        new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
          let finished = false;
          const finish = (ok: boolean, error?: unknown) => {
            if (finished) return;
            finished = true;
            resolve({ ok, error });
          };
          try {
            const tx = targetDb.transaction(STORE_DECK_META, 'readwrite');
            const metaStore = tx.objectStore(STORE_DECK_META);
            const getReq = metaStore.get(deckId);
            getReq.onsuccess = () => {
              const existing = getReq.result as StoredDeckMeta | undefined;
              if (!existing) return;
              const updatedMeta: StoredDeckMeta = {
                ...toDeckMeta(existing),
                ...patch,
                lastOpenedAt: nextTimestamp,
              };
              metaStore.put(updatedMeta);
            };
            getReq.onerror = () => {
              finish(false, getReq.error ?? new Error('IDB get error'));
            };
            tx.oncomplete = () => finish(true);
            tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
            tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
          } catch (err) {
            finish(false, err);
          }
        });

      let result = await writeOnce(db);
      if (!result.ok && isClosingOrInvalidStateError(result.error)) {
        this.dbPromise = null;
        const retryDb = await this.openDb();
        if (retryDb) {
          result = await writeOnce(retryDb);
        }
      }
      if (!result.ok) {
        this.notifyStorageError('updateDeckState', result.error);
      }
    };

    const queued = prevQueue.then(run, run);
    const cleanup = queued.then(
      () => undefined,
      () => undefined,
    );
    this.deckStateQueues.set(deckId, cleanup);
    try {
      await queued;
    } finally {
      if (this.deckStateQueues.get(deckId) === cleanup) {
        this.deckStateQueues.delete(deckId);
      }
    }
  }

  private evictMemDecks(): void {
    if (this.memDecks.size <= MAX_STORED_DECKS) return;
    const sorted = Array.from(this.memDecks.values()).sort(
      (a, b) => b.lastOpenedAt - a.lastOpenedAt,
    );
    for (const old of sorted.slice(MAX_STORED_DECKS)) {
      this.memDecks.delete(old.deckId);
    }
  }

  async getDeck(deckId: string): Promise<StoredDeckRecord | null> {
    const db = await this.openDb();
    if (!db) {
      return this.memDecks.get(deckId) ?? null;
    }

    return new Promise<StoredDeckRecord | null>((resolve) => {
      let settled = false;
      const done = (value: StoredDeckRecord | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fallback = () => done(this.memDecks.get(deckId) ?? null);
      try {
        const tx = db.transaction([STORE_DECK_META, STORE_DECK_BLOBS], 'readonly');
        const metaStore = tx.objectStore(STORE_DECK_META);
        const blobStore = tx.objectStore(STORE_DECK_BLOBS);

        let metaResult: StoredDeckMeta | null | undefined;
        let blobResult: StoredDeckBlob | null | undefined;
        let metaDone = false;
        let blobDone = false;

        const maybeResolve = () => {
          if (!metaDone || !blobDone) return;
          if (metaResult && blobResult && blobResult.bytes instanceof ArrayBuffer) {
            done({
              ...toDeckMeta(metaResult),
              bytes: blobResult.bytes,
            });
          } else {
            fallback();
          }
        };

        const metaReq = metaStore.get(deckId);
        metaReq.onsuccess = () => {
          metaResult = (metaReq.result as StoredDeckMeta | undefined) ?? null;
          metaDone = true;
          maybeResolve();
        };
        metaReq.onerror = fallback;

        const blobReq = blobStore.get(deckId);
        blobReq.onsuccess = () => {
          blobResult = (blobReq.result as StoredDeckBlob | undefined) ?? null;
          blobDone = true;
          maybeResolve();
        };
        blobReq.onerror = fallback;

        tx.onerror = fallback;
        tx.onabort = fallback;
      } catch {
        fallback();
      }
    });
  }

  private getMostRecentMemDeck(): StoredDeckRecord | null {
    const all = Array.from(this.memDecks.values());
    all.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    return all[0] ?? null;
  }

  async getMostRecentDeck(): Promise<StoredDeckRecord | null> {
    const db = await this.openDb();
    if (!db) {
      return this.getMostRecentMemDeck();
    }

    const latestMeta = await new Promise<StoredDeckMeta | null | 'error'>((resolve) => {
      let settled = false;
      const done = (value: StoredDeckMeta | null | 'error') => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      try {
        const tx = db.transaction(STORE_DECK_META, 'readonly');
        const store = tx.objectStore(STORE_DECK_META);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = ((req.result as StoredDeckMeta[]) ?? []).slice();
          all.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
          done(all[0] ?? null);
        };
        req.onerror = () => done('error');
        tx.onerror = () => done('error');
        tx.onabort = () => done('error');
      } catch {
        done('error');
      }
    });

    if (latestMeta === 'error') {
      return this.getMostRecentMemDeck();
    }
    if (!latestMeta) {
      return this.getMostRecentMemDeck();
    }
    return this.getDeck(latestMeta.deckId);
  }

  async listDecks(): Promise<StoredDeckMeta[]> {
    const sortDesc = (decks: Iterable<StoredDeckMeta>): StoredDeckMeta[] =>
      Array.from(decks)
        .map((d) => toDeckMeta(d))
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));

    const db = await this.openDb();
    if (!db) {
      return sortDesc(this.memDecks.values());
    }

    return new Promise<StoredDeckMeta[]>((resolve) => {
      let settled = false;
      const done = (value: StoredDeckMeta[]) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fallback = () => done(sortDesc(this.memDecks.values()));
      try {
        const tx = db.transaction(STORE_DECK_META, 'readonly');
        const store = tx.objectStore(STORE_DECK_META);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = (req.result as StoredDeckMeta[]) ?? [];
          done(sortDesc(all));
        };
        req.onerror = fallback;
        tx.onerror = fallback;
        tx.onabort = fallback;
      } catch {
        fallback();
      }
    });
  }

  async deleteDeck(deckId: string): Promise<void> {
    this.memDecks.delete(deckId);

    const db = await this.openDb();
    if (db) {
      const result = await new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
        let finished = false;
        const finish = (ok: boolean, error?: unknown) => {
          if (finished) return;
          finished = true;
          resolve({ ok, error });
        };
        try {
          const tx = db.transaction([STORE_DECK_META, STORE_DECK_BLOBS], 'readwrite');
          const metaStore = tx.objectStore(STORE_DECK_META);
          const blobStore = tx.objectStore(STORE_DECK_BLOBS);
          metaStore.delete(deckId);
          blobStore.delete(deckId);

          // Sweep any orphan blobs/metas atomically in the same transaction
          if (
            typeof metaStore.getAllKeys === 'function' &&
            typeof blobStore.getAllKeys === 'function'
          ) {
            const metaKeysReq = metaStore.getAllKeys();
            metaKeysReq.onsuccess = () => {
              const validIds = new Set<string>();
              for (const key of (metaKeysReq.result as IDBValidKey[]) ?? []) {
                if (typeof key === 'string' && key !== deckId) {
                  validIds.add(key);
                }
              }
              const blobKeysReq = blobStore.getAllKeys();
              blobKeysReq.onsuccess = () => {
                for (const key of (blobKeysReq.result as IDBValidKey[]) ?? []) {
                  if (typeof key === 'string' && !validIds.has(key)) {
                    blobStore.delete(key);
                  }
                }
              };
            };
          }

          tx.oncomplete = () => finish(true);
          tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
          tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
        } catch (err) {
          finish(false, err);
        }
      });
      if (!result.ok) {
        this.notifyStorageError('deleteDeck', result.error);
      }
    }

    const prefs = await this.getPrefs();
    if (prefs.activeDeckId === deckId) {
      await this.savePrefs({ activeDeckId: null });
    }
  }

  async saveNotes(bundle: DeckNotesBundle): Promise<void> {
    this.memNotes.set(bundle.deckId, bundle);
    const db = await this.openDb();
    if (!db) return;

    const result = await new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
      let finished = false;
      const finish = (ok: boolean, error?: unknown) => {
        if (finished) return;
        finished = true;
        resolve({ ok, error });
      };
      try {
        const tx = db.transaction(STORE_NOTES, 'readwrite');
        tx.objectStore(STORE_NOTES).put(bundle);
        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
        tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
      } catch (err) {
        finish(false, err);
      }
    });
    if (!result.ok) {
      this.notifyStorageError('saveNotes', result.error);
    }
  }

  async getNotes(deckId: string): Promise<DeckNotesBundle | null> {
    const db = await this.openDb();
    if (!db) {
      return this.memNotes.get(deckId) ?? null;
    }

    return new Promise<DeckNotesBundle | null>((resolve) => {
      let settled = false;
      const done = (value: DeckNotesBundle | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fallback = () => done(this.memNotes.get(deckId) ?? null);
      try {
        const tx = db.transaction(STORE_NOTES, 'readonly');
        const req = tx.objectStore(STORE_NOTES).get(deckId);
        req.onsuccess = () => {
          done((req.result as DeckNotesBundle | undefined) ?? this.memNotes.get(deckId) ?? null);
        };
        req.onerror = fallback;
        tx.onerror = fallback;
        tx.onabort = fallback;
      } catch {
        fallback();
      }
    });
  }

  async savePrefs(patch: Partial<PresenterPrefs>): Promise<PresenterPrefs> {
    const run = async (): Promise<PresenterPrefs> => {
      const current = await this.getPrefs();
      const mergedByFile =
        patch.typstCompileOptionsByFile !== undefined
          ? {
              ...(current.typstCompileOptionsByFile ?? {}),
              ...patch.typstCompileOptionsByFile,
            }
          : current.typstCompileOptionsByFile;
      const updated = sanitizePresenterPrefs({
        ...current,
        ...patch,
        typstCompileOptions:
          patch.typstCompileOptions !== undefined
            ? patch.typstCompileOptions
            : current.typstCompileOptions,
        typstCompileOptionsByFile: mergedByFile,
      });
      this.memPrefs = clonePrefs(updated);

      const db = await this.openDb();
      if (!db) return clonePrefs(updated);

      const result = await new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
        let finished = false;
        const finish = (ok: boolean, error?: unknown) => {
          if (finished) return;
          finished = true;
          resolve({ ok, error });
        };
        try {
          const tx = db.transaction(STORE_PREFS, 'readwrite');
          tx.objectStore(STORE_PREFS).put({ id: 'global', ...updated });
          tx.oncomplete = () => finish(true);
          tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
          tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
        } catch (err) {
          finish(false, err);
        }
      });
      if (!result.ok) {
        this.notifyStorageError('savePrefs', result.error);
      }
      return clonePrefs(updated);
    };

    const queued = this.prefsWriteQueue.then(run, run);
    this.prefsWriteQueue = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued;
  }

  async saveTypstCompileOptions(
    preset: TypstCompileOptionPreset,
    filePath?: string | null,
  ): Promise<PresenterPrefs> {
    const sanitized = sanitizeTypstCompileOptionPreset(preset);
    const key = filePath ? normalizePathForStorageKey(filePath) : '';
    if (key) {
      return await this.savePrefs({
        typstCompileOptions: sanitized,
        typstCompileOptionsByFile: { [key]: sanitized },
      });
    }
    return await this.savePrefs({
      typstCompileOptions: sanitized,
    });
  }

  async getPrefs(): Promise<PresenterPrefs> {
    const db = await this.openDb();
    if (!db) return clonePrefs(this.memPrefs);

    return new Promise<PresenterPrefs>((resolve) => {
      let settled = false;
      const done = (value: PresenterPrefs) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fallback = () => done(clonePrefs(this.memPrefs));
      try {
        const tx = db.transaction(STORE_PREFS, 'readonly');
        const req = tx.objectStore(STORE_PREFS).get('global');
        req.onsuccess = () => {
          if (req.result && typeof req.result === 'object') {
            const sanitized = sanitizePresenterPrefs(req.result);
            this.memPrefs = clonePrefs(sanitized);
            done(clonePrefs(sanitized));
          } else {
            fallback();
          }
        };
        req.onerror = fallback;
        tx.onerror = fallback;
        tx.onabort = fallback;
      } catch {
        fallback();
      }
    });
  }

  async saveSessionSnapshot(snapshot: StoredSessionSnapshot): Promise<void> {
    this.memSessions.set(snapshot.sessionId, snapshot);
    const db = await this.openDb();
    if (!db) return;

    const result = await new Promise<{ ok: boolean; error?: unknown }>((resolve) => {
      let finished = false;
      const finish = (ok: boolean, error?: unknown) => {
        if (finished) return;
        finished = true;
        resolve({ ok, error });
      };
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readwrite');
        tx.objectStore(STORE_SESSIONS).put(snapshot);
        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false, tx.error ?? new Error('IDB transaction error'));
        tx.onabort = () => finish(false, tx.error ?? new Error('IDB transaction aborted'));
      } catch (err) {
        finish(false, err);
      }
    });
    if (!result.ok) {
      this.notifyStorageError('saveSessionSnapshot', result.error);
    }
  }

  async getSessionSnapshot(sessionId: string): Promise<StoredSessionSnapshot | null> {
    const db = await this.openDb();
    if (!db) return this.memSessions.get(sessionId) ?? null;

    return new Promise<StoredSessionSnapshot | null>((resolve) => {
      let settled = false;
      const done = (value: StoredSessionSnapshot | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fallback = () => done(this.memSessions.get(sessionId) ?? null);
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readonly');
        const req = tx.objectStore(STORE_SESSIONS).get(sessionId);
        req.onsuccess = () => {
          done(
            (req.result as StoredSessionSnapshot | undefined) ??
              this.memSessions.get(sessionId) ??
              null,
          );
        };
        req.onerror = fallback;
        tx.onerror = fallback;
        tx.onabort = fallback;
      } catch {
        fallback();
      }
    });
  }
}

export const storageService = new StorageService();
