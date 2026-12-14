import { invoke as tauriCoreInvoke, isTauri as tauriCoreIsTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { formatDisplayPath } from '../typst/typstPathUtils.ts';
import type {
  AppUpdateHandle,
  LaunchAudienceOptions,
  LaunchAudienceResult,
  LaunchFileRequest,
  MonitorDescriptor,
  PlatformInfo,
  TypstCliStatus,
  TypstCompileOptions,
  TypstCompileResultEvent,
} from './types.ts';

type TauriInvokeFn = <T = unknown>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

interface TauriMonitorPayload {
  index?: number;
  name?: string | null;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  scaleFactor?: number;
  scale_factor?: number;
  isPrimary?: boolean;
  is_primary?: boolean;
}

interface ScreenDetailedLike {
  left?: number;
  top?: number;
  availLeft?: number;
  availTop?: number;
  width?: number;
  height?: number;
  availWidth?: number;
  availHeight?: number;
  devicePixelRatio?: number;
  isPrimary?: boolean;
  label?: string;
}

interface ScreenDetailsLike {
  screens?: readonly ScreenDetailedLike[];
}

interface DesktopWindowGlobals {
  __TAURI_INTERNALS__?: {
    invoke?: TauriInvokeFn;
  };
  getScreenDetails?: () => Promise<ScreenDetailsLike>;
}

export interface PickDirectoryOptions {
  title?: string;
  defaultPath?: string;
}

export interface PlatformAdapter {
  readonly kind: 'tauri' | 'web';
  listAvailableMonitors(): Promise<MonitorDescriptor[]>;
  launchAudienceDisplay(options: LaunchAudienceOptions): Promise<LaunchAudienceResult>;
  closeAudienceDisplay(): Promise<boolean>;
  setAudienceWindowFullscreen(fullscreen: boolean): Promise<boolean>;
  getAudienceWindowFullscreen(): Promise<boolean | null>;
  isAnyWindowFullscreen(): Promise<boolean>;
  getPlatformInfo(): Promise<PlatformInfo | null>;
  checkTypstCli(typstPath?: string): Promise<TypstCliStatus | null>;
  listTypstFonts(fontPaths?: string[], typstPath?: string): Promise<string[]>;
  pickTypstFile(): Promise<string | null>;
  pickTypstBinary(): Promise<string | null>;
  pickDirectory(options?: PickDirectoryOptions): Promise<string | null>;
  startTypstWatch(filePath: string, options?: TypstCompileOptions): Promise<void>;
  stopTypstWatch(): Promise<void>;
  readCompiledPdf(): Promise<ArrayBuffer>;
  pickNotesFilePath(): Promise<string | null>;
  readLocalTextFile(path: string): Promise<string>;
  writeLocalTextFile(path: string, content: string): Promise<void>;
  readLocalBinaryFile(path: string): Promise<ArrayBuffer>;
  getLaunchFile(): Promise<LaunchFileRequest | null>;
  setCloseGuard(enabled: boolean): Promise<void>;
  forceCloseApp(): Promise<void>;
  onTypstCompileResult(handler: (payload: TypstCompileResultEvent) => void): Promise<() => void>;
  onCloseGuardBlocked(handler: () => void): Promise<() => void>;
  onOpenLaunchFile(handler: (payload: LaunchFileRequest) => void): Promise<() => void>;
  listenWindowFullscreenChanged(handler: (isFullscreen: boolean) => void): Promise<() => void>;
  checkForAppUpdate(): Promise<AppUpdateHandle | null>;
  relaunchApp(): Promise<void>;
}

let activeWebAudienceWindow: Window | null = null;

function getDesktopGlobals(): DesktopWindowGlobals | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window as unknown as DesktopWindowGlobals;
}

function hasTauriInternalsInvoke(): boolean {
  return typeof getDesktopGlobals()?.__TAURI_INTERNALS__?.invoke === 'function';
}

export function isTauriRuntime(): boolean {
  return tauriCoreIsTauri() || hasTauriInternalsInvoke();
}

export function supportsWebScreenDetails(): boolean {
  return typeof getDesktopGlobals()?.getScreenDetails === 'function';
}

export function selectDefaultAudienceMonitor(
  monitors: MonitorDescriptor[],
): MonitorDescriptor | null {
  if (monitors.length === 0) {
    return null;
  }
  const firstNonPrimary = monitors.find((monitor) => !monitor.isPrimary);
  if (firstNonPrimary) {
    return firstNonPrimary;
  }
  return monitors.find((monitor) => monitor.isPrimary) ?? monitors[0] ?? null;
}

function normalizeTauriMonitor(raw: TauriMonitorPayload, fallbackIndex: number): MonitorDescriptor {
  const index = typeof raw.index === 'number' && Number.isFinite(raw.index) ? raw.index : fallbackIndex;
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  const scaleCandidate = raw.scaleFactor ?? raw.scale_factor;
  const scaleFactor =
    typeof scaleCandidate === 'number' && Number.isFinite(scaleCandidate) && scaleCandidate > 0
      ? scaleCandidate
      : 1;

  return {
    index,
    name: rawName.length > 0 ? rawName : `Display ${index + 1}`,
    x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : 0,
    y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : 0,
    width: typeof raw.width === 'number' && Number.isFinite(raw.width) ? raw.width : 0,
    height: typeof raw.height === 'number' && Number.isFinite(raw.height) ? raw.height : 0,
    scaleFactor,
    isPrimary: Boolean(raw.isPrimary ?? raw.is_primary),
    source: 'tauri',
  };
}

function normalizeWebScreen(raw: ScreenDetailedLike, index: number): MonitorDescriptor {
  const rawLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
  const x = Number.isFinite(raw.left)
    ? Number(raw.left)
    : Number.isFinite(raw.availLeft)
      ? Number(raw.availLeft)
      : 0;
  const y = Number.isFinite(raw.top)
    ? Number(raw.top)
    : Number.isFinite(raw.availTop)
      ? Number(raw.availTop)
      : 0;
  const width = Number.isFinite(raw.width)
    ? Number(raw.width)
    : Number.isFinite(raw.availWidth)
      ? Number(raw.availWidth)
      : 1280;
  const height = Number.isFinite(raw.height)
    ? Number(raw.height)
    : Number.isFinite(raw.availHeight)
      ? Number(raw.availHeight)
      : 720;
  const scaleFactor =
    typeof raw.devicePixelRatio === 'number' &&
    Number.isFinite(raw.devicePixelRatio) &&
    raw.devicePixelRatio > 0
      ? raw.devicePixelRatio
      : 1;

  return {
    index,
    name: rawLabel.length > 0 ? rawLabel : `Display ${index + 1}`,
    x,
    y,
    width,
    height,
    scaleFactor,
    isPrimary: Boolean(raw.isPrimary),
    source: 'web-screen-details',
  };
}

function toArrayBuffer(payload: unknown): ArrayBuffer {
  if (payload instanceof ArrayBuffer) {
    return payload;
  }
  if (ArrayBuffer.isView(payload)) {
    const copy = new Uint8Array(payload.byteLength);
    copy.set(new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength));
    return copy.buffer;
  }
  if (Array.isArray(payload)) {
    return new Uint8Array(payload.map((n) => Number(n) & 0xff)).buffer;
  }
  throw new Error('Unexpected binary IPC payload.');
}

async function subscribeTauriEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  let unlistenTauri: (() => void) | null = null;
  try {
    unlistenTauri = await listen<T>(eventName, (event) => {
      handler(event.payload);
    });
  } catch {
    // Fallback to DOM CustomEvent when running under lightweight mocked __TAURI_INTERNALS__
  }

  // Never register DOM `tauri-mock:*` listeners inside a real Tauri runtime
  // (`isTauri() === true`) or when native `@tauri-apps/api/event` `listen()` succeeded.
  const allowMockDomFallback = !tauriCoreIsTauri() && unlistenTauri === null;
  const domListener = allowMockDomFallback
    ? (ev: Event) => {
        const custom = ev as CustomEvent<T>;
        handler(custom.detail);
      }
    : null;
  if (domListener && typeof window !== 'undefined') {
    window.addEventListener(`tauri-mock:${eventName}`, domListener);
  }

  return () => {
    try {
      unlistenTauri?.();
    } catch {
      // Ignore cleanup error
    }
    if (domListener && typeof window !== 'undefined') {
      window.removeEventListener(`tauri-mock:${eventName}`, domListener);
    }
  };
}

export const tauriAdapter: PlatformAdapter = {
  kind: 'tauri',

  async listAvailableMonitors(): Promise<MonitorDescriptor[]> {
    try {
      const monitors = await tauriCoreInvoke<unknown>('list_monitors');
      if (!Array.isArray(monitors)) {
        return [];
      }
      return monitors.map((item, idx) =>
        normalizeTauriMonitor((item ?? {}) as TauriMonitorPayload, idx),
      );
    } catch {
      return [];
    }
  },

  async launchAudienceDisplay(options: LaunchAudienceOptions): Promise<LaunchAudienceResult> {
    try {
      await tauriCoreInvoke('open_audience_window', {
        sessionId: options.sessionId,
        monitorIndex: options.monitorIndex ?? null,
        fullscreen: options.fullscreen ?? true,
      });
      activeWebAudienceWindow = null;
      return { opened: true, mode: 'tauri' };
    } catch {
      return { opened: false, mode: 'tauri' };
    }
  },

  async closeAudienceDisplay(): Promise<boolean> {
    try {
      await tauriCoreInvoke('close_audience_window');
      activeWebAudienceWindow = null;
      return true;
    } catch {
      return false;
    }
  },

  async setAudienceWindowFullscreen(fullscreen: boolean): Promise<boolean> {
    try {
      await tauriCoreInvoke('set_audience_fullscreen', { fullscreen });
      return true;
    } catch {
      return false;
    }
  },

  async getAudienceWindowFullscreen(): Promise<boolean | null> {
    try {
      const result = await tauriCoreInvoke<boolean>('is_audience_fullscreen');
      return Boolean(result);
    } catch {
      return null;
    }
  },

  async isAnyWindowFullscreen(): Promise<boolean> {
    try {
      const result = await tauriCoreInvoke<boolean>('is_any_window_fullscreen');
      return Boolean(result);
    } catch {
      return false;
    }
  },

  async getPlatformInfo(): Promise<PlatformInfo | null> {
    try {
      return await tauriCoreInvoke<PlatformInfo>('get_platform_info');
    } catch {
      return null;
    }
  },

  async checkTypstCli(typstPath?: string): Promise<TypstCliStatus | null> {
    const trimmedPath = typstPath?.trim() ?? '';
    try {
      return trimmedPath
        ? await tauriCoreInvoke<TypstCliStatus>('check_typst_cli', { typstPath: trimmedPath })
        : await tauriCoreInvoke<TypstCliStatus>('check_typst_cli');
    } catch (err) {
      return {
        available: false,
        version: null,
        path: trimmedPath || null,
        source: trimmedPath ? 'custom' : 'auto',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async listTypstFonts(fontPaths?: string[], typstPath?: string): Promise<string[]> {
    const trimmedPath = typstPath?.trim() ?? '';
    return await tauriCoreInvoke<string[]>('list_typst_fonts', {
      fontPaths: fontPaths && fontPaths.length > 0 ? fontPaths : null,
      ...(trimmedPath ? { typstPath: trimmedPath } : {}),
    });
  },

  async pickTypstFile(): Promise<string | null> {
    return await tauriCoreInvoke<string | null>('pick_typst_file');
  },

  async pickTypstBinary(): Promise<string | null> {
    return await tauriCoreInvoke<string | null>('pick_typst_binary');
  },

  async pickDirectory(options?: PickDirectoryOptions): Promise<string | null> {
    try {
      const picked = await tauriCoreInvoke<string | null>('pick_directory', {
        title: options?.title ?? null,
        defaultPath: options?.defaultPath ?? null,
      });
      if (typeof picked !== 'string') return null;
      const formatted = formatDisplayPath(picked).trim();
      return formatted.length > 0 ? formatted : null;
    } catch {
      return null;
    }
  },

  async startTypstWatch(filePath: string, options?: TypstCompileOptions): Promise<void> {
    await tauriCoreInvoke('start_typst_watch', {
      filePath,
      options: options ?? null,
    });
  },

  async stopTypstWatch(): Promise<void> {
    await tauriCoreInvoke('stop_typst_watch');
  },

  async readCompiledPdf(): Promise<ArrayBuffer> {
    const raw = await tauriCoreInvoke<unknown>('read_compiled_pdf');
    return toArrayBuffer(raw);
  },

  async pickNotesFilePath(): Promise<string | null> {
    return await tauriCoreInvoke<string | null>('pick_notes_file');
  },

  async readLocalTextFile(path: string): Promise<string> {
    return await tauriCoreInvoke<string>('read_local_text_file', { path });
  },

  async writeLocalTextFile(path: string, content: string): Promise<void> {
    await tauriCoreInvoke('write_local_text_file', { path, content });
  },

  async readLocalBinaryFile(path: string): Promise<ArrayBuffer> {
    const raw = await tauriCoreInvoke<unknown>('read_local_binary_file', { path });
    return toArrayBuffer(raw);
  },

  async getLaunchFile(): Promise<LaunchFileRequest | null> {
    try {
      return await tauriCoreInvoke<LaunchFileRequest | null>('get_launch_file');
    } catch {
      return null;
    }
  },

  async setCloseGuard(enabled: boolean): Promise<void> {
    try {
      await tauriCoreInvoke('set_close_guard', { enabled });
    } catch {
      // Ignore when running outside Tauri or older mock
    }
  },

  async forceCloseApp(): Promise<void> {
    await tauriCoreInvoke('force_close_app');
  },

  onTypstCompileResult(handler: (payload: TypstCompileResultEvent) => void): Promise<() => void> {
    return subscribeTauriEvent<TypstCompileResultEvent>('typst-compile-result', handler);
  },

  onCloseGuardBlocked(handler: () => void): Promise<() => void> {
    return subscribeTauriEvent<unknown>('close-guard-blocked', () => handler());
  },

  onOpenLaunchFile(handler: (payload: LaunchFileRequest) => void): Promise<() => void> {
    return subscribeTauriEvent<LaunchFileRequest>('open-launch-file', handler);
  },

  listenWindowFullscreenChanged(handler: (isFullscreen: boolean) => void): Promise<() => void> {
    return subscribeTauriEvent<boolean>('window-fullscreen-changed', (payload) => {
      handler(Boolean(payload));
    });
  },

  async checkForAppUpdate(): Promise<AppUpdateHandle | null> {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return null;
    return {
      currentVersion: update.currentVersion,
      version: update.version,
      date: update.date,
      body: update.body,
      download: async (onProgress) => {
        await update.download((ev) => {
          if (!onProgress) return;
          if (ev.event === 'Started') {
            onProgress({ event: 'Started', contentLength: ev.data.contentLength });
          } else if (ev.event === 'Progress') {
            onProgress({ event: 'Progress', chunkLength: ev.data.chunkLength });
          } else if (ev.event === 'Finished') {
            onProgress({ event: 'Finished' });
          }
        });
      },
      install: async () => {
        await update.install();
      },
      close: typeof update.close === 'function' ? () => update.close() : undefined,
    };
  },

  async relaunchApp(): Promise<void> {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  },
};

export const webAdapter: PlatformAdapter = {
  kind: 'web',

  async listAvailableMonitors(): Promise<MonitorDescriptor[]> {
    const getScreenDetails = getDesktopGlobals()?.getScreenDetails;
    if (typeof getScreenDetails !== 'function') {
      return [];
    }

    try {
      const details = await getScreenDetails();
      if (!details || !Array.isArray(details.screens)) {
        return [];
      }
      return details.screens.map((screen, idx) => normalizeWebScreen(screen ?? {}, idx));
    } catch {
      return [];
    }
  },

  async launchAudienceDisplay(options: LaunchAudienceOptions): Promise<LaunchAudienceResult> {
    if (typeof window === 'undefined') {
      return {
        opened: false,
        mode: 'web-popup',
        popupBlockedUrl: options.audienceUrl,
      };
    }

    const windowName = `typst-audience-${options.sessionId}`;

    if (supportsWebScreenDetails()) {
      const monitors = await webAdapter.listAvailableMonitors();
      if (monitors.length > 0) {
        const targetMonitor =
          options.monitorIndex !== undefined
            ? monitors.find((monitor) => monitor.index === options.monitorIndex) ??
              selectDefaultAudienceMonitor(monitors)
            : selectDefaultAudienceMonitor(monitors);

        if (targetMonitor) {
          const features = [
            `left=${Math.round(targetMonitor.x)}`,
            `top=${Math.round(targetMonitor.y)}`,
            `width=${Math.round(targetMonitor.width)}`,
            `height=${Math.round(targetMonitor.height)}`,
            'popup=yes',
          ].join(',');
          const popup = window.open(options.audienceUrl, windowName, features);
          if (!popup || popup.closed) {
            activeWebAudienceWindow = null;
            return {
              opened: false,
              mode: 'web-multi-screen',
              popupBlockedUrl: options.audienceUrl,
            };
          }
          activeWebAudienceWindow = popup;
          try {
            popup.focus?.();
          } catch {
            // Ignore focus restrictions across browser contexts
          }
          return { opened: true, mode: 'web-multi-screen' };
        }
      }
    }

    const popup = window.open(options.audienceUrl, windowName, 'width=1280,height=720');
    if (!popup || popup.closed) {
      activeWebAudienceWindow = null;
      return {
        opened: false,
        mode: 'web-popup',
        popupBlockedUrl: options.audienceUrl,
      };
    }

    activeWebAudienceWindow = popup;
    try {
      popup.focus?.();
    } catch {
      // Ignore focus restrictions across browser contexts
    }
    return { opened: true, mode: 'web-popup' };
  },

  async closeAudienceDisplay(): Promise<boolean> {
    if (activeWebAudienceWindow && !activeWebAudienceWindow.closed) {
      try {
        activeWebAudienceWindow.close();
        activeWebAudienceWindow = null;
        return true;
      } catch {
        activeWebAudienceWindow = null;
        return false;
      }
    }

    activeWebAudienceWindow = null;
    return false;
  },

  async setAudienceWindowFullscreen(fullscreen: boolean): Promise<boolean> {
    if (activeWebAudienceWindow && !activeWebAudienceWindow.closed) {
      try {
        const doc = activeWebAudienceWindow.document;
        if (!doc) {
          return false;
        }
        if (fullscreen) {
          if (typeof doc.documentElement?.requestFullscreen === 'function') {
            await doc.documentElement.requestFullscreen();
            return true;
          }
          return false;
        }
        if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
          return true;
        }
        return false;
      } catch {
        return false;
      }
    }

    return false;
  },

  async getAudienceWindowFullscreen(): Promise<boolean | null> {
    return null;
  },

  async isAnyWindowFullscreen(): Promise<boolean> {
    return false;
  },

  async getPlatformInfo(): Promise<PlatformInfo | null> {
    return null;
  },

  async checkTypstCli(): Promise<TypstCliStatus | null> {
    return null;
  },

  async listTypstFonts(): Promise<string[]> {
    return [];
  },

  async pickTypstFile(): Promise<string | null> {
    return null;
  },

  async pickTypstBinary(): Promise<string | null> {
    return null;
  },

  async pickDirectory(): Promise<string | null> {
    return null;
  },

  async startTypstWatch(): Promise<void> {
    throw new Error('Typst live watch is only available in the desktop app.');
  },

  async stopTypstWatch(): Promise<void> {},

  async readCompiledPdf(): Promise<ArrayBuffer> {
    throw new Error('Compiled PDF IPC is only available in the desktop app.');
  },

  async pickNotesFilePath(): Promise<string | null> {
    return null;
  },

  async readLocalTextFile(): Promise<string> {
    throw new Error('Local file read is only available in the desktop app.');
  },

  async writeLocalTextFile(): Promise<void> {
    throw new Error('Local file write is only available in the desktop app.');
  },

  async readLocalBinaryFile(): Promise<ArrayBuffer> {
    throw new Error('Local binary read is only available in the desktop app.');
  },

  async getLaunchFile(): Promise<LaunchFileRequest | null> {
    return null;
  },

  async setCloseGuard(): Promise<void> {},

  async forceCloseApp(): Promise<void> {},

  async onTypstCompileResult(): Promise<() => void> {
    return () => {};
  },

  async onCloseGuardBlocked(): Promise<() => void> {
    return () => {};
  },

  async onOpenLaunchFile(): Promise<() => void> {
    return () => {};
  },

  async listenWindowFullscreenChanged(): Promise<() => void> {
    return () => {};
  },

  async checkForAppUpdate(): Promise<AppUpdateHandle | null> {
    return null;
  },

  async relaunchApp(): Promise<void> {},
};

export function getPlatformAdapter(): PlatformAdapter {
  return isTauriRuntime() ? tauriAdapter : webAdapter;
}
