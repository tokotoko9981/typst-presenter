import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginOption } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TAURI_REGISTER_SW_NOOP_SOURCE,
  TAURI_SW_KILL_SWITCH_SOURCE,
  createTauriSwKillSwitchPlugin,
  createViteConfig,
  isTauriBuildEnv,
} from '../../vite.config.ts';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

function flattenPluginNames(plugins: PluginOption[] | undefined): string[] {
  const names: string[] = [];
  const visit = (item: PluginOption): void => {
    if (!item || typeof item === 'boolean') return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
      return;
    }
    if (typeof item === 'object' && 'name' in item && typeof item.name === 'string') {
      names.push(item.name);
    }
  };
  for (const p of plugins ?? []) visit(p);
  return names;
}

function extractRustInitScript(): string {
  const libRs = readFileSync(path.join(REPO_ROOT, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const match = libRs.match(
    /pub\(crate\)\s+const\s+TAURI_DISABLE_SW_INIT_SCRIPT:\s*&str\s*=\s*r#"([\s\S]*?)"#;/,
  );
  if (!match?.[1]) {
    throw new Error('Failed to extract TAURI_DISABLE_SW_INIT_SCRIPT from src-tauri/src/lib.rs');
  }
  return match[1];
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe('Tauri desktop PWA Service Worker isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('detects Tauri build environments via TAURI_ENV_PLATFORM or TAURI_BUILD', () => {
    expect(isTauriBuildEnv({})).toBe(false);
    expect(isTauriBuildEnv({ TAURI_ENV_PLATFORM: '' })).toBe(false);
    expect(isTauriBuildEnv({ TAURI_BUILD: '0' })).toBe(false);
    expect(isTauriBuildEnv({ TAURI_ENV_PLATFORM: 'windows' })).toBe(true);
    expect(isTauriBuildEnv({ TAURI_ENV_PLATFORM: 'darwin' })).toBe(true);
    expect(isTauriBuildEnv({ TAURI_ENV_PLATFORM: 'linux' })).toBe(true);
    expect(isTauriBuildEnv({ TAURI_BUILD: '1' })).toBe(true);
    expect(isTauriBuildEnv({ TAURI_BUILD: 'true' })).toBe(true);
  });

  it('keeps VitePWA enabled for Web/PWA builds and swaps it for kill-switch in Tauri builds', () => {
    const webConfig = createViteConfig({});
    const webPlugins = flattenPluginNames(webConfig.plugins);
    expect(webPlugins.some((n) => n.startsWith('vite-plugin-pwa'))).toBe(true);
    expect(webPlugins).not.toContain('tauri-sw-kill-switch');

    const tauriConfig = createViteConfig({ TAURI_ENV_PLATFORM: 'windows' });
    const tauriPlugins = flattenPluginNames(tauriConfig.plugins);
    expect(tauriPlugins.some((n) => n.startsWith('vite-plugin-pwa'))).toBe(false);
    expect(tauriPlugins).toContain('tauri-sw-kill-switch');
  });

  it('emits self-destructing sw.js and no-op registerSW.js without touching IndexedDB/localStorage', () => {
    const emitted: Array<{ fileName: string; source: string }> = [];
    const plugin = createTauriSwKillSwitchPlugin();
    const generateBundle = plugin.generateBundle;
    expect(typeof generateBundle).toBe('function');

    if (typeof generateBundle === 'function') {
      generateBundle.call(
        {
          emitFile(asset: { fileName: string; source: string }) {
            emitted.push(asset);
          },
        } as never,
        {} as never,
        {} as never,
        false,
      );
    }

    expect(emitted.map((f) => f.fileName).sort()).toEqual(['registerSW.js', 'sw.js']);
    expect(TAURI_SW_KILL_SWITCH_SOURCE).toContain('skipWaiting');
    expect(TAURI_SW_KILL_SWITCH_SOURCE).toContain('caches.keys');
    expect(TAURI_SW_KILL_SWITCH_SOURCE).toContain('self.registration.unregister');
    expect(TAURI_SW_KILL_SWITCH_SOURCE).not.toContain('indexedDB');
    expect(TAURI_SW_KILL_SWITCH_SOURCE).not.toContain('localStorage');
    expect(TAURI_REGISTER_SW_NOOP_SOURCE).not.toContain('serviceWorker.register');
  });

  it('propagates TAURI_BUILD=1 from scripts/run-tauri.mjs', () => {
    const runTauriSrc = readFileSync(path.join(REPO_ROOT, 'scripts', 'run-tauri.mjs'), 'utf8');
    expect(runTauriSrc).toContain("TAURI_BUILD: '1'");
  });

  it('Rust js_init_script unregisters legacy SWs, clears CacheStorage, reloads once, and preserves IndexedDB/localStorage', async () => {
    const script = extractRustInitScript();
    const unregisterA = vi.fn().mockResolvedValue(true);
    const unregisterB = vi.fn().mockResolvedValue(true);
    const originalRegister = vi.fn().mockResolvedValue({});
    const getRegistrations = vi.fn().mockResolvedValue([
      { unregister: unregisterA },
      { unregister: unregisterB },
    ]);
    const cacheDelete = vi.fn().mockResolvedValue(true);
    const cacheKeys = vi.fn().mockResolvedValue(['workbox-precache-v2-http://tauri.localhost/']);
    const reload = vi.fn();

    const fakeSw: Record<string, unknown> = {
      register: originalRegister,
      getRegistrations,
    };
    const fakeLocalStorage = {
      clear: vi.fn(),
      removeItem: vi.fn(),
    };
    const fakeIndexedDB = {
      deleteDatabase: vi.fn(),
    };
    const store = new Map<string, string>();
    const fakeSessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };

    const runner = new Function('window', 'navigator', script);
    const fakeWindow = {
      caches: { keys: cacheKeys, delete: cacheDelete },
      location: { reload },
      sessionStorage: fakeSessionStorage,
      localStorage: fakeLocalStorage,
      indexedDB: fakeIndexedDB,
    };
    const fakeNavigator = { serviceWorker: fakeSw };

    // 1st run: legacy SW + cache exist -> unregister, delete cache, neutralize register, reload once
    runner(fakeWindow, fakeNavigator);
    await flushMicrotasks();

    expect(unregisterA).toHaveBeenCalledTimes(1);
    expect(unregisterB).toHaveBeenCalledTimes(1);
    expect(cacheDelete).toHaveBeenCalledWith('workbox-precache-v2-http://tauri.localhost/');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get('__tp_tauri_sw_cleanup_reloaded__')).toBe('1');
    expect(fakeLocalStorage.clear).not.toHaveBeenCalled();
    expect(fakeLocalStorage.removeItem).not.toHaveBeenCalled();
    expect(fakeIndexedDB.deleteDatabase).not.toHaveBeenCalled();

    // Verify register was neutralized so stale v0.5.0 registerSW.js cannot re-register
    await (fakeSw.register as (url: string) => Promise<unknown>)('./sw.js');
    expect(originalRegister).not.toHaveBeenCalled();

    // 2nd run with guard still set: even if something lingered, never infinite-loop reload
    runner(fakeWindow, fakeNavigator);
    await flushMicrotasks();
    expect(reload).toHaveBeenCalledTimes(1);

    // 3rd run when clean (no SW, no caches): clears guard and does not reload
    getRegistrations.mockResolvedValue([]);
    cacheKeys.mockResolvedValue([]);
    runner(fakeWindow, fakeNavigator);
    await flushMicrotasks();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.has('__tp_tauri_sw_cleanup_reloaded__')).toBe(false);
  });
});
