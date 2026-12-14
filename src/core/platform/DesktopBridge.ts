import {
  getPlatformAdapter,
  isTauriRuntime,
  selectDefaultAudienceMonitor,
  supportsWebScreenDetails,
  tauriAdapter,
  webAdapter,
  type PickDirectoryOptions,
  type PlatformAdapter,
} from './PlatformAdapter.ts';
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

export type { PickDirectoryOptions, PlatformAdapter };
export {
  getPlatformAdapter,
  isTauriRuntime,
  selectDefaultAudienceMonitor,
  supportsWebScreenDetails,
  tauriAdapter,
  webAdapter,
};

export function listAvailableMonitors(): Promise<MonitorDescriptor[]> {
  return getPlatformAdapter().listAvailableMonitors();
}

export function launchAudienceDisplay(
  options: LaunchAudienceOptions,
): Promise<LaunchAudienceResult> {
  return getPlatformAdapter().launchAudienceDisplay(options);
}

export function closeAudienceDisplay(): Promise<boolean> {
  return getPlatformAdapter().closeAudienceDisplay();
}

export function setAudienceWindowFullscreen(fullscreen: boolean): Promise<boolean> {
  return getPlatformAdapter().setAudienceWindowFullscreen(fullscreen);
}

export function getAudienceWindowFullscreen(): Promise<boolean | null> {
  return getPlatformAdapter().getAudienceWindowFullscreen();
}

export function isAnyWindowFullscreen(): Promise<boolean> {
  return getPlatformAdapter().isAnyWindowFullscreen();
}

export function getPlatformInfo(): Promise<PlatformInfo | null> {
  return getPlatformAdapter().getPlatformInfo();
}

export function checkTypstCli(typstPath?: string): Promise<TypstCliStatus | null> {
  return getPlatformAdapter().checkTypstCli(typstPath);
}

export function listTypstFonts(
  fontPaths?: string[],
  typstPath?: string,
): Promise<string[]> {
  return getPlatformAdapter().listTypstFonts(fontPaths, typstPath);
}

export function pickTypstFile(): Promise<string | null> {
  return getPlatformAdapter().pickTypstFile();
}

export function pickTypstBinary(): Promise<string | null> {
  return getPlatformAdapter().pickTypstBinary();
}

export function pickDirectory(options?: PickDirectoryOptions): Promise<string | null> {
  return getPlatformAdapter().pickDirectory(options);
}

export function startTypstWatch(
  filePath: string,
  options?: TypstCompileOptions,
): Promise<void> {
  return getPlatformAdapter().startTypstWatch(filePath, options);
}

export function stopTypstWatch(): Promise<void> {
  return getPlatformAdapter().stopTypstWatch();
}

export function readCompiledPdf(): Promise<ArrayBuffer> {
  return getPlatformAdapter().readCompiledPdf();
}

export function pickNotesFilePath(): Promise<string | null> {
  return getPlatformAdapter().pickNotesFilePath();
}

export function readLocalTextFile(path: string): Promise<string> {
  return getPlatformAdapter().readLocalTextFile(path);
}

export function writeLocalTextFile(path: string, content: string): Promise<void> {
  return getPlatformAdapter().writeLocalTextFile(path, content);
}

export function readLocalBinaryFile(path: string): Promise<ArrayBuffer> {
  return getPlatformAdapter().readLocalBinaryFile(path);
}

export function getLaunchFile(): Promise<LaunchFileRequest | null> {
  return getPlatformAdapter().getLaunchFile();
}

export function setCloseGuard(enabled: boolean): Promise<void> {
  return getPlatformAdapter().setCloseGuard(enabled);
}

export function forceCloseApp(): Promise<void> {
  return getPlatformAdapter().forceCloseApp();
}

export function onTypstCompileResult(
  handler: (payload: TypstCompileResultEvent) => void,
): Promise<() => void> {
  return getPlatformAdapter().onTypstCompileResult(handler);
}

export function onCloseGuardBlocked(handler: () => void): Promise<() => void> {
  return getPlatformAdapter().onCloseGuardBlocked(handler);
}

export function onOpenLaunchFile(handler: (payload: LaunchFileRequest) => void): Promise<() => void> {
  return getPlatformAdapter().onOpenLaunchFile(handler);
}

export function listenWindowFullscreenChanged(
  handler: (isFullscreen: boolean) => void,
): Promise<() => void> {
  return getPlatformAdapter().listenWindowFullscreenChanged(handler);
}

export function checkForAppUpdate(): Promise<AppUpdateHandle | null> {
  return getPlatformAdapter().checkForAppUpdate();
}

export function relaunchApp(): Promise<void> {
  return getPlatformAdapter().relaunchApp();
}
