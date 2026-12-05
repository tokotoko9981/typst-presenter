import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, FileCode2, RefreshCw, Square, Terminal, X } from 'lucide-react';
import { useI18n } from '../../../core/i18n/I18nContext.tsx';
import type { TypstCliStatus } from '../../../core/platform/DesktopBridge.ts';
import type { TypstDiagnostic } from '../../../core/typst/typstDiagnostics.ts';
import type { TypstBuildStatus } from '../hooks/useTypstLiveCompile.ts';

export interface TypstCompileDrawerProps {
  cliStatus: TypstCliStatus | null;
  watchedPath: string | null;
  buildStatus: TypstBuildStatus;
  lastDurationMs: number | null;
  diagnostics: TypstDiagnostic[];
  rootDir: string;
  inputsText: string;
  fontPathsText: string;
  fonts: string[];
  loadingFonts: boolean;
  onChangeRootDir: (val: string) => void;
  onChangeInputsText: (val: string) => void;
  onChangeFontPathsText: (val: string) => void;
  onRefreshCli: () => void;
  onPickTypstFile: () => void;
  onRecompile: () => void;
  onStopWatch: () => void;
  onRefreshFonts: () => void;
  onClose: () => void;
}

export function TypstCompileDrawer({
  cliStatus,
  watchedPath,
  buildStatus,
  lastDurationMs,
  diagnostics,
  rootDir,
  inputsText,
  fontPathsText,
  fonts,
  loadingFonts,
  onChangeRootDir,
  onChangeInputsText,
  onChangeFontPathsText,
  onRefreshCli,
  onPickTypstFile,
  onRecompile,
  onStopWatch,
  onRefreshFonts,
  onClose,
}: TypstCompileDrawerProps) {
  const { locale, t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.typstDrawerTitle}
      data-testid="typst-compile-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex justify-end bg-black/60"
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] px-5 py-3">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-[var(--tp-text-muted)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">{t.typstDrawerTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeEsc}
            className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] p-1 text-[var(--tp-text-muted)] hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[var(--tp-border-hairline)] overflow-y-auto text-xs">
          {/* CLI Detection */}
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <Terminal className="h-3.5 w-3.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                <span>{t.typstCliStatusLabel}</span>
              </div>
              <button
                type="button"
                onClick={onRefreshCli}
                className="inline-flex items-center gap-1 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>{t.typstCliRecheck}</span>
              </button>
            </div>
            {cliStatus?.available ? (
              <div className="mt-1.5 flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate font-mono">
                  {cliStatus.version ?? 'typst'} {cliStatus.path ? `(${cliStatus.path})` : ''}
                </span>
              </div>
            ) : (
              <div className="mt-2 space-y-2 text-amber-600 dark:text-amber-300">
                <p>{t.typstCliMissingGuide}</p>
                <pre className="overflow-x-auto border border-amber-500/40 bg-[var(--tp-bg-canvas)] p-2 font-mono text-[11px] text-[var(--tp-text-primary)]">
                  {`winget install Typst.Typst\nbrew install typst\ncargo install typst-cli`}
                </pre>
              </div>
            )}
          </div>

          {/* Active Watch & Actions */}
          <div className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[var(--tp-text-muted)]">
                  {t.typstWatchedFileLabel}
                </div>
                <div className="mt-0.5 truncate font-mono text-[var(--tp-text-primary)]">
                  {watchedPath ?? t.typstNoFileSelected}
                </div>
              </div>
              {lastDurationMs !== null && (
                <span className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 font-mono text-[11px] tabular-nums">
                  {lastDurationMs}ms
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onPickTypstFile}
                className="rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
              >
                {t.openTypstBtn}
              </button>
              {watchedPath && (
                <>
                  <button
                    type="button"
                    onClick={onRecompile}
                    className="inline-flex items-center gap-1 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5 font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.typstRecompileBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStopWatch}
                    className="inline-flex items-center gap-1 rounded-[3px] border border-red-500/70 bg-red-500/15 px-2.5 py-1.5 font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>{t.typstStopWatchBtn}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Compile Guard & Diagnostics */}
          <div className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">{t.typstDiagnosticsTitle}</span>
              <span
                data-build-status={buildStatus}
                className={`rounded-[2px] border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  buildStatus === 'error'
                    ? 'border-red-500/70 bg-red-500/15 text-red-600 dark:text-red-400'
                    : buildStatus === 'ok'
                      ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] text-[var(--tp-text-muted)]'
                }`}
              >
                {buildStatus === 'error'
                  ? t.typstBuildError
                  : buildStatus === 'ok'
                    ? t.typstBuildOk
                    : buildStatus === 'compiling'
                      ? t.typstBuildCompiling
                      : t.typstBuildIdle}
              </span>
            </div>

            {buildStatus === 'error' && (
              <div className="mb-2 flex items-start gap-2 border border-amber-500/60 bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.typstLiveGuardNotice}</span>
              </div>
            )}

            {diagnostics.length === 0 ? (
              <p className="text-[11px] text-[var(--tp-text-muted)]">
                {t.typstNoDiagnostics}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {diagnostics.map((d, idx) => (
                  <li
                    key={`${idx}-${d.line ?? 0}-${d.message}`}
                    data-testid="typst-diagnostic-item"
                    className={`border p-2 font-mono text-[11px] ${
                      d.severity === 'error'
                        ? 'border-red-500/70 bg-red-500/10 text-red-600 dark:text-red-300'
                        : 'border-amber-500/70 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {(d.file || d.line !== undefined) && (
                      <div className="mb-0.5 font-semibold">
                        {d.file ?? ''}
                        {d.line !== undefined ? `:${d.line}` : ''}
                        {d.column !== undefined ? `:${d.column}` : ''}
                      </div>
                    )}
                    <div>{d.message}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Compile Options */}
          <div className="space-y-2.5 p-4">
            <div className="font-semibold">{t.typstOptionsTitle}</div>
            <label className="block">
              <span className="text-[11px] text-[var(--tp-text-muted)]">--root</span>
              <input
                type="text"
                value={rootDir}
                onChange={(e) => onChangeRootDir(e.target.value)}
                placeholder="/path/to/project-root"
                className="mt-0.5 w-full rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[var(--tp-text-muted)]">
                {locale === 'ja'
                  ? `--input（${t.typstOptionInputHint}）`
                  : `--input (${t.typstOptionInputHint})`}
              </span>
              <input
                type="text"
                value={inputsText}
                onChange={(e) => onChangeInputsText(e.target.value)}
                placeholder="theme=dark, lang=ja"
                className="mt-0.5 w-full rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[var(--tp-text-muted)]">
                {locale === 'ja'
                  ? `--font-path（${t.typstOptionFontPathHint}）`
                  : `--font-path (${t.typstOptionFontPathHint})`}
              </span>
              <input
                type="text"
                value={fontPathsText}
                onChange={(e) => onChangeFontPathsText(e.target.value)}
                placeholder="./fonts"
                className="mt-0.5 w-full rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
              />
            </label>
          </div>

          {/* Available Fonts */}
          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{t.typstFontsTitle}</span>
              <button
                type="button"
                disabled={loadingFonts}
                onClick={onRefreshFonts}
                className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:opacity-50"
              >
                {loadingFonts ? '...' : t.typstLoadFontsBtn}
              </button>
            </div>
            {fonts.length > 0 && (
              <div className="mt-2 max-h-36 overflow-y-auto border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-2 font-mono text-[11px]">
                {fonts.map((f) => (
                  <div key={f} className="truncate">
                    {f}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
