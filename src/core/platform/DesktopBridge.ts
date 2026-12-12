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

export type {
  AppUpdateHandle,
  AppUpdateProgress,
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

function getTauriInvoke(): TauriInvokeFn | null {
  if (!isTauriRuntime()) {
    return null;
  }
  return <T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> =>
    tauriCoreInvoke<T>(command, args);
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

export function isTauriRuntime(): boolean {
  return tauriCoreIsTauri() || hasTauriInternalsInvoke();
}

export function supportsWebScreenDetails(): boolean {
  return typeof getDesktopGlobals()?.getScreenDetails === 'function';
}

export async function listAvailableMonitors(): Promise<MonitorDescriptor[]> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const monitors = await invoke<unknown>('list_monitors');
      if (!Array.isArray(monitors)) {
        return [];
      }
      return monitors.map((item, idx) =>
        normalizeTauriMonitor((item ?? {}) as TauriMonitorPayload, idx),
      );
    } catch {
      return [];
    }
  }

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

export async function launchAudienceDisplay(
  options: LaunchAudienceOptions,
): Promise<LaunchAudienceResult> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke('open_audience_window', {
        sessionId: options.sessionId,
        monitorIndex: options.monitorIndex ?? null,
        fullscreen: options.fullscreen ?? true,
      });
      activeWebAudienceWindow = null;
      return { opened: true, mode: 'tauri' };
    } catch {
      return { opened: false, mode: 'tauri' };
    }
  }

  if (typeof window === 'undefined') {
    return {
      opened: false,
      mode: 'web-popup',
      popupBlockedUrl: options.audienceUrl,
    };
  }

  const windowName = `typst-audience-${options.sessionId}`;

  if (supportsWebScreenDetails()) {
    const monitors = await listAvailableMonitors();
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
}

export async function closeAudienceDisplay(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke('close_audience_window');
      activeWebAudienceWindow = null;
      return true;
    } catch {
      return false;
    }
  }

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
}

export async function setAudienceWindowFullscreen(fullscreen: boolean): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke('set_audience_fullscreen', { fullscreen });
      return true;
    } catch {
      return false;
    }
  }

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
}

export async function getAudienceWindowFullscreen(): Promise<boolean | null> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return null;
  }
  try {
    const result = await invoke<boolean>('is_audience_fullscreen');
    return Boolean(result);
  } catch {
    return null;
  }
}

export async function isAnyWindowFullscreen(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return false;
  }
  try {
    const result = await invoke<boolean>('is_any_window_fullscreen');
    return Boolean(result);
  } catch {
    return false;
  }
}

export async function getPlatformInfo(): Promise<PlatformInfo | null> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return null;
  }
  try {
    return await invoke<PlatformInfo>('get_platform_info');
  } catch {
    return null;
  }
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

export async function checkTypstCli(typstPath?: string): Promise<TypstCliStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const trimmedPath = typstPath?.trim() ?? '';
  try {
    return trimmedPath
      ? await invoke<TypstCliStatus>('check_typst_cli', { typstPath: trimmedPath })
      : await invoke<TypstCliStatus>('check_typst_cli');
  } catch (err) {
    return {
      available: false,
      version: null,
      path: trimmedPath || null,
      source: trimmedPath ? 'custom' : 'auto',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listTypstFonts(
  fontPaths?: string[],
  typstPath?: string,
): Promise<string[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  const trimmedPath = typstPath?.trim() ?? '';
  return await invoke<string[]>('list_typst_fonts', {
    fontPaths: fontPaths && fontPaths.length > 0 ? fontPaths : null,
    ...(trimmedPath ? { typstPath: trimmedPath } : {}),
  });
}

export async function pickTypstFile(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return await invoke<string | null>('pick_typst_file');
}

export async function pickTypstBinary(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return await invoke<string | null>('pick_typst_binary');
}

export interface PickDirectoryOptions {
  title?: string;
  defaultPath?: string;
}

export async function pickDirectory(
  options?: PickDirectoryOptions,
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const picked = await invoke<string | null>('pick_directory', {
      title: options?.title ?? null,
      defaultPath: options?.defaultPath ?? null,
    });
    if (typeof picked !== 'string') return null;
    const formatted = formatDisplayPath(picked).trim();
    return formatted.length > 0 ? formatted : null;
  } catch {
    return null;
  }
}

export async function startTypstWatch(
  filePath: string,
  options?: TypstCompileOptions,
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Typst live watch is only available in the desktop app.');
  }
  await invoke('start_typst_watch', {
    filePath,
    options: options ?? null,
  });
}

export async function stopTypstWatch(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('stop_typst_watch');
}

export async function readCompiledPdf(): Promise<ArrayBuffer> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Compiled PDF IPC is only available in the desktop app.');
  }
  const raw = await invoke<unknown>('read_compiled_pdf');
  return toArrayBuffer(raw);
}

export async function pickNotesFilePath(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return await invoke<string | null>('pick_notes_file');
}

export async function readLocalTextFile(path: string): Promise<string> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Local file read is only available in the desktop app.');
  }
  return await invoke<string>('read_local_text_file', { path });
}

export async function writeLocalTextFile(path: string, content: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Local file write is only available in the desktop app.');
  }
  await invoke('write_local_text_file', { path, content });
}

export async function readLocalBinaryFile(path: string): Promise<ArrayBuffer> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Local binary read is only available in the desktop app.');
  }
  const raw = await invoke<unknown>('read_local_binary_file', { path });
  return toArrayBuffer(raw);
}

export async function getLaunchFile(): Promise<LaunchFileRequest | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<LaunchFileRequest | null>('get_launch_file');
  } catch {
    return null;
  }
}

export async function setCloseGuard(enabled: boolean): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('set_close_guard', { enabled });
  } catch {
    // Ignore when running outside Tauri or older mock
  }
}

export async function forceCloseApp(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('force_close_app');
}

async function subscribeTauriEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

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

export function onTypstCompileResult(
  handler: (payload: TypstCompileResultEvent) => void,
): Promise<() => void> {
  return subscribeTauriEvent<TypstCompileResultEvent>('typst-compile-result', handler);
}

export function onCloseGuardBlocked(handler: () => void): Promise<() => void> {
  return subscribeTauriEvent<unknown>('close-guard-blocked', () => handler());
}

export function onOpenLaunchFile(handler: (payload: LaunchFileRequest) => void): Promise<() => void> {
  return subscribeTauriEvent<LaunchFileRequest>('open-launch-file', handler);
}

export function listenWindowFullscreenChanged(
  handler: (isFullscreen: boolean) => void,
): Promise<() => void> {
  return subscribeTauriEvent<boolean>('window-fullscreen-changed', (payload) => {
    handler(Boolean(payload));
  });
}

export async function checkForAppUpdate(): Promise<AppUpdateHandle | null> {
  if (!isTauriRuntime()) return null;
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
}

export async function relaunchApp(): Promise<void> {
  if (!isTauriRuntime()) return;
  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}
