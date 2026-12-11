import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DB_VERSION,
  MAX_STORED_DECKS,
  STORE_DECK_BLOBS,
  STORE_DECK_META,
  STORE_LEGACY_DECKS,
  StorageService,
  sanitizePresenterPrefs,
} from '../../src/core/storage/StorageService.ts';
import type { StorageWriteError, StoredDeckRecord } from '../../src/core/storage/types.ts';

interface MockStoreData {
  keyPath: string;
  records: Map<string, Record<string, unknown>>;
}

interface MockIdbOptions {
  initialVersion?: number;
  initialStores?: Record<string, { keyPath: string; records: Array<Record<string, unknown>> }>;
  failPutOnceWithQuota?: boolean;
  failAllPutsWithQuota?: boolean;
  abortReadTx?: boolean;
  onTransactionCreated?: (storeNames: string[], mode: string) => void;
}

function createInMemoryIndexedDb(options: MockIdbOptions = {}) {
  const stores = new Map<string, MockStoreData>();
  if (options.initialStores) {
    for (const [name, def] of Object.entries(options.initialStores)) {
      const records = new Map<string, Record<string, unknown>>();
      for (const rec of def.records) {
        const key = String(rec[def.keyPath]);
        records.set(key, { ...rec });
      }
      stores.set(name, { keyPath: def.keyPath, records });
    }
  }

  let currentVersion = options.initialVersion ?? 0;
  let quotaFailedOnce = false;
  const txLog: Array<{ storeNames: string[]; mode: string }> = [];

  function makeStoreProxy(name: string, tx: {
    error: unknown;
    oncomplete: ((ev: Event) => void) | null;
    onerror: ((ev: Event) => void) | null;
    onabort: ((ev: Event) => void) | null;
    _pending: number;
    _failed: boolean;
    _scheduleFinish: () => void;
    _fail: (err: unknown) => void;
  }) {
    const getStore = (): MockStoreData => {
      const s = stores.get(name);
      if (!s) throw new Error(`ObjectStore not found: ${name}`);
      return s;
    };

    const runAsync = <T,>(fn: () => T) => {
      const req: {
        result?: T;
        error?: unknown;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
      } = {
        onsuccess: null,
        onerror: null,
      };
      tx._pending += 1;
      queueMicrotask(() => {
        if (tx._failed) {
          tx._pending -= 1;
          return;
        }
        try {
          req.result = fn();
          req.onsuccess?.({ target: req } as unknown as Event);
        } catch (err) {
          req.error = err;
          tx.error = err;
          req.onerror?.({ target: req } as unknown as Event);
          tx._fail(err);
        } finally {
          tx._pending -= 1;
          tx._scheduleFinish();
        }
      });
      return req;
    };

    return {
      get: (key: string) =>
        runAsync(() => {
          const rec = getStore().records.get(String(key));
          return rec ? { ...rec } : undefined;
        }),
      getAll: () =>
        runAsync(() => Array.from(getStore().records.values()).map((r) => ({ ...r }))),
      getAllKeys: () => runAsync(() => Array.from(getStore().records.keys())),
      put: (value: Record<string, unknown>) =>
        runAsync(() => {
          if (options.failAllPutsWithQuota) {
            const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
            throw err;
          }
          if (options.failPutOnceWithQuota && !quotaFailedOnce) {
            quotaFailedOnce = true;
            const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
            throw err;
          }
          const store = getStore();
          const key = String(value[store.keyPath]);
          store.records.set(key, { ...value });
          return key;
        }),
      delete: (key: string) =>
        runAsync(() => {
          getStore().records.delete(String(key));
          return undefined;
        }),
      openCursor: () => {
        const req: {
          result: {
            value: Record<string, unknown>;
            delete: () => unknown;
            continue: () => void;
          } | null;
          error?: unknown;
          onsuccess: ((ev: Event) => void) | null;
          onerror: ((ev: Event) => void) | null;
        } = {
          result: null,
          onsuccess: null,
          onerror: null,
        };
        const entries = Array.from(getStore().records.entries());
        let index = 0;

        const emitNext = () => {
          tx._pending += 1;
          queueMicrotask(() => {
            if (tx._failed) {
              tx._pending -= 1;
              return;
            }
            if (index >= entries.length) {
              req.result = null;
              req.onsuccess?.({ target: req } as unknown as Event);
              tx._pending -= 1;
              tx._scheduleFinish();
              return;
            }
            const [key, val] = entries[index]!;
            index += 1;
            req.result = {
              value: { ...val },
              delete: () =>
                runAsync(() => {
                  getStore().records.delete(key);
                  return undefined;
                }),
              continue: () => {
                emitNext();
              },
            };
            req.onsuccess?.({ target: req } as unknown as Event);
            tx._pending -= 1;
            tx._scheduleFinish();
          });
        };

        emitNext();
        return req;
      },
    };
  }

  function createTransaction(
    storeNamesArg: string | string[],
    mode: string,
    onDone?: () => void,
  ) {
    const storeNames = Array.isArray(storeNamesArg) ? storeNamesArg : [storeNamesArg];
    txLog.push({ storeNames, mode });
    options.onTransactionCreated?.(storeNames, mode);

    const tx = {
      error: null as unknown,
      oncomplete: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
      onabort: null as ((ev: Event) => void) | null,
      _pending: 0,
      _failed: false,
      _finished: false,
      _fail(err: unknown) {
        if (this._failed || this._finished) return;
        this._failed = true;
        this._finished = true;
        this.error = err;
        this.onerror?.({ target: this } as unknown as Event);
        this.onabort?.({ target: this } as unknown as Event);
      },
      _scheduleFinish() {
        queueMicrotask(() => {
          if (this._finished || this._failed || this._pending > 0) return;
          this._finished = true;
          this.oncomplete?.({ target: this } as unknown as Event);
          onDone?.();
        });
      },
      abort() {
        this._fail(Object.assign(new Error('Transaction aborted'), { name: 'AbortError' }));
      },
      objectStore(name: string) {
        if (!storeNames.includes(name)) {
          throw new Error(`Store ${name} not in transaction [${storeNames.join(', ')}]`);
        }
        return makeStoreProxy(name, this);
      },
    };

    if (mode === 'readonly' && options.abortReadTx) {
      queueMicrotask(() => {
        tx.abort();
      });
    }

    return tx;
  }

  let activeUpgradeTx: ReturnType<typeof createTransaction> | null = null;

  const db = {
    get objectStoreNames() {
      const names = Array.from(stores.keys());
      return {
        contains: (name: string) => stores.has(name),
        length: names.length,
        [Symbol.iterator]: () => names[Symbol.iterator](),
      };
    },
    createObjectStore(name: string, opts: { keyPath: string }) {
      stores.set(name, { keyPath: opts.keyPath, records: new Map() });
      return activeUpgradeTx ? activeUpgradeTx.objectStore(name) : {};
    },
    deleteObjectStore(name: string) {
      stores.delete(name);
    },
    transaction(storeNames: string | string[], mode = 'readonly') {
      return createTransaction(storeNames, mode);
    },
    close: vi.fn(),
    onversionchange: null as (() => void) | null,
  };

  const indexedDBMock = {
    open(_name: string, version = 1) {
      const req: {
        result: typeof db;
        transaction: ReturnType<typeof createTransaction> | null;
        error: unknown;
        onupgradeneeded: ((ev: Event) => void) | null;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
        onblocked: ((ev: Event) => void) | null;
      } = {
        result: db,
        transaction: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      queueMicrotask(() => {
        if (version > currentVersion) {
          const allNames = Array.from(
            new Set([
              ...stores.keys(),
              STORE_LEGACY_DECKS,
              STORE_DECK_META,
              STORE_DECK_BLOBS,
              'notes',
              'prefs',
              'sessions',
            ]),
          );
          const upgradeTx = createTransaction(allNames, 'versionchange', () => {
            activeUpgradeTx = null;
            currentVersion = version;
            req.onsuccess?.({ target: req } as unknown as Event);
          });
          activeUpgradeTx = upgradeTx;
          req.transaction = upgradeTx;
          try {
            req.onupgradeneeded?.({ target: req } as unknown as Event);
            upgradeTx._scheduleFinish();
          } catch (err) {
            req.error = err;
            req.onerror?.({ target: req } as unknown as Event);
          }
        } else {
          req.onsuccess?.({ target: req } as unknown as Event);
        }
      });

      return req;
    },
  };

  return { indexedDBMock, stores, txLog, db };
}

function makeDeck(id: string, lastOpenedAt: number, size = 16): StoredDeckRecord {
  const bytes = new Uint8Array(size);
  bytes.fill(id.charCodeAt(id.length - 1));
  return {
    deckId: id,
    fileName: `${id}.pdf`,
    bytes: bytes.buffer,
    byteLength: size,
    lastOpenedAt,
    currentPage: 1,
    cropMode: 'full',
  };
}

describe('PR-8 Pillar 1: IndexedDB v1 -> v2 split, atomic Tx, orphan sweep & error handling', () => {
  const originalIndexedDb = globalThis.indexedDB;

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: originalIndexedDb,
    });
    vi.restoreAllMocks();
  });

  it('migrates legacy v1 decks store to deck_meta + deck_blobs via synchronous cursor chain and deletes legacy store', async () => {
    const legacy1 = makeDeck('legacy-1', 1000, 24);
    const legacy2 = makeDeck('legacy-2', 2000, 32);
    const { indexedDBMock, stores } = createInMemoryIndexedDb({
      initialVersion: 1,
      initialStores: {
        [STORE_LEGACY_DECKS]: {
          keyPath: 'deckId',
          records: [
            legacy1 as unknown as Record<string, unknown>,
            legacy2 as unknown as Record<string, unknown>,
          ],
        },
      },
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    expect(DB_VERSION).toBe(2);
    const svc = new StorageService();
    const list = await svc.listDecks();

    // Legacy store must be removed after cursor migration
    expect(stores.has(STORE_LEGACY_DECKS)).toBe(false);
    expect(stores.has(STORE_DECK_META)).toBe(true);
    expect(stores.has(STORE_DECK_BLOBS)).toBe(true);

    expect(list.map((d) => d.deckId)).toEqual(['legacy-2', 'legacy-1']);
    expect(list[0]?.byteLength).toBe(32);
    expect('bytes' in (list[0] ?? {})).toBe(false);

    const loaded = await svc.getDeck('legacy-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.bytes.byteLength).toBe(24);
    expect(loaded?.fileName).toBe('legacy-1.pdf');
  });

  it('enforces LRU cap (5 decks) and sweeps orphan blobs in a single readwrite transaction', async () => {
    const { indexedDBMock, stores, txLog } = createInMemoryIndexedDb({
      initialVersion: 2,
      initialStores: {
        [STORE_DECK_META]: { keyPath: 'deckId', records: [] },
        [STORE_DECK_BLOBS]: {
          keyPath: 'deckId',
          records: [{ deckId: 'orphan-blob', bytes: new ArrayBuffer(8) }],
        },
        notes: { keyPath: 'deckId', records: [] },
        prefs: { keyPath: 'id', records: [] },
        sessions: { keyPath: 'sessionId', records: [] },
      },
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    const svc = new StorageService();
    for (let i = 1; i <= 7; i += 1) {
      await svc.saveDeck(makeDeck(`deck-${i}`, i * 1000, 10 + i));
    }

    expect(stores.get(STORE_DECK_META)!.records.size).toBe(MAX_STORED_DECKS);
    expect(stores.get(STORE_DECK_BLOBS)!.records.size).toBe(MAX_STORED_DECKS);
    expect(stores.get(STORE_DECK_BLOBS)!.records.has('orphan-blob')).toBe(false);
    expect(stores.get(STORE_DECK_META)!.records.has('deck-1')).toBe(false);
    expect(stores.get(STORE_DECK_META)!.records.has('deck-2')).toBe(false);
    expect(stores.get(STORE_DECK_META)!.records.has('deck-7')).toBe(true);

    // saveDeck must use a single readwrite transaction spanning both stores
    const saveTxs = txLog.filter(
      (t) =>
        t.mode === 'readwrite' &&
        t.storeNames.includes(STORE_DECK_META) &&
        t.storeNames.includes(STORE_DECK_BLOBS),
    );
    expect(saveTxs.length).toBe(7);
  });

  it('serializes updateDeckState on deck_meta only without touching deck_blobs and prevents lost updates', async () => {
    const { indexedDBMock, txLog } = createInMemoryIndexedDb({
      initialVersion: 2,
      initialStores: {
        [STORE_DECK_META]: { keyPath: 'deckId', records: [] },
        [STORE_DECK_BLOBS]: { keyPath: 'deckId', records: [] },
        notes: { keyPath: 'deckId', records: [] },
        prefs: { keyPath: 'id', records: [] },
        sessions: { keyPath: 'sessionId', records: [] },
      },
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    const svc = new StorageService();
    await svc.saveDeck(makeDeck('deck-serial', 1000, 64));
    txLog.length = 0;

    await Promise.all([
      svc.updateDeckState('deck-serial', { currentPage: 5 }),
      svc.updateDeckState('deck-serial', { cropMode: 'split-horizontal', swapSplitHalves: true }),
      svc.updateDeckState('deck-serial', { lastOpenedAt: 9999 }),
    ]);

    // None of the updateDeckState transactions should touch deck_blobs
    expect(txLog.every((t) => !t.storeNames.includes(STORE_DECK_BLOBS))).toBe(true);
    expect(txLog.every((t) => t.storeNames.length === 1 && t.storeNames[0] === STORE_DECK_META)).toBe(
      true,
    );

    const deck = await svc.getDeck('deck-serial');
    expect(deck?.currentPage).toBe(5);
    expect(deck?.cropMode).toBe('split-horizontal');
    expect(deck?.swapSplitHalves).toBe(true);
    expect(deck?.lastOpenedAt).toBe(9999);
    expect(deck?.bytes.byteLength).toBe(64);
  });

  it('handles readonly tx.onabort without hanging and falls back to memDecks in getMostRecentDeck', async () => {
    const { indexedDBMock } = createInMemoryIndexedDb({
      initialVersion: 2,
      initialStores: {
        [STORE_DECK_META]: { keyPath: 'deckId', records: [] },
        [STORE_DECK_BLOBS]: { keyPath: 'deckId', records: [] },
        notes: { keyPath: 'deckId', records: [] },
        prefs: { keyPath: 'id', records: [] },
        sessions: { keyPath: 'sessionId', records: [] },
      },
      abortReadTx: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    const svc = new StorageService();
    await svc.saveDeck(makeDeck('mem-fallback', 5000, 20));

    // All read methods must settle cleanly on aborted readonly transactions
    const recent = await svc.getMostRecentDeck();
    expect(recent?.deckId).toBe('mem-fallback');
    expect(await svc.getDeck('mem-fallback')).not.toBeNull();
    expect((await svc.listDecks()).length).toBe(1);
    expect(await svc.getNotes('mem-fallback')).toBeNull();
    expect(await svc.getSessionSnapshot('s1')).toBeNull();
    expect((await svc.getPrefs()).countdownMinutes).toBe(15);
  });

  it('notifies onStorageError when QuotaExceededError persists after eviction retry', async () => {
    const { indexedDBMock } = createInMemoryIndexedDb({
      initialVersion: 2,
      initialStores: {
        [STORE_DECK_META]: { keyPath: 'deckId', records: [] },
        [STORE_DECK_BLOBS]: { keyPath: 'deckId', records: [] },
        notes: { keyPath: 'deckId', records: [] },
        prefs: { keyPath: 'id', records: [] },
        sessions: { keyPath: 'sessionId', records: [] },
      },
      failAllPutsWithQuota: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    const svc = new StorageService();
    const errors: StorageWriteError[] = [];
    const unsub = svc.onStorageError((err) => errors.push(err));

    await svc.saveDeck(makeDeck('quota-fail', 1000, 32));
    unsub();

    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0]?.code).toBe('QUOTA_EXCEEDED');
    expect(errors[0]?.operation).toBe('saveDeck');
  });

  it('sanitizes all getPrefs fields and strips internal IndexedDB id key', async () => {
    const { indexedDBMock } = createInMemoryIndexedDb({
      initialVersion: 2,
      initialStores: {
        [STORE_DECK_META]: { keyPath: 'deckId', records: [] },
        [STORE_DECK_BLOBS]: { keyPath: 'deckId', records: [] },
        notes: { keyPath: 'deckId', records: [] },
        prefs: {
          keyPath: 'id',
          records: [
            {
              id: 'global',
              noteFontSizePx: 999,
              countdownMinutes: -5,
              lastMinutesWarning: 999,
              penWidth: Number.NaN,
              spotlightRadius: 9,
              chimeVolume: -1,
              paneSplitRatio: 0.99,
              locale: 'fr',
              theme: 'sepia',
            },
          ],
        },
        sessions: { keyPath: 'sessionId', records: [] },
      },
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: indexedDBMock,
    });

    const svc = new StorageService();
    const prefs = await svc.getPrefs();
    expect('id' in (prefs as unknown as Record<string, unknown>)).toBe(false);
    expect(prefs.noteFontSizePx).toBe(40);
    expect(prefs.countdownMinutes).toBe(1);
    expect(prefs.lastMinutesWarning).toBe(120);
    expect(prefs.penWidth).toBe(0.008);
    expect(prefs.spotlightRadius).toBe(0.5);
    expect(prefs.chimeVolume).toBe(0);
    expect(prefs.locale).toBeUndefined();
    expect(prefs.theme).toBeUndefined();

    // Direct sanitizer check
    const direct = sanitizePresenterPrefs({ id: 'global', locale: 'ja', theme: 'light' });
    expect('id' in (direct as unknown as Record<string, unknown>)).toBe(false);
    expect(direct.locale).toBe('ja');
    expect(direct.theme).toBe('light');
  });
});
