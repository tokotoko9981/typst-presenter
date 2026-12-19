import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  FolderOpen,
  Loader2,
  RefreshCw,
  Square,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../../../core/i18n/I18nContext.tsx';
import type { TypstCliStatus } from '../../../core/platform/DesktopBridge.ts';
import type { TypstDiagnostic } from '../../../core/typst/typstDiagnostics.ts';
import {
  getTypstInstallCommands,
  type TypstHostOs,
} from '../../../core/typst/typstInstallCommands.ts';
import { formatDisplayPath } from '../../../core/typst/typstPathUtils.ts';
import type { TypstRootSuggestion } from '../../../core/typst/typstRootSuggestion.ts';
import type { TypstBuildStatus } from '../hooks/useTypstLiveCompile.ts';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap.ts';
import { ESCAPE_LAYER_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer.ts';

export interface TypstCompileDrawerProps {
  cliStatus: TypstCliStatus | null;
  typstBinaryPath: string;
  hostOs: TypstHostOs;
  watchedPath: string | null;
  buildStatus: TypstBuildStatus;
  lastDurationMs: number | null;
  diagnostics: TypstDiagnostic[];
  rootDir: string;
  inputsText: string;
  fontPathsText: string;
  fonts: string[];
  loadingFonts: boolean;
  checkingCli?: boolean;
  pickingBinary?: boolean;
  pickingFile?: boolean;
  pickingRootDir?: boolean;
  pickingFontPath?: boolean;
  rootSuggestion?: TypstRootSuggestion | null;
  onChangeRootDir: (val: string) => void;
  onChangeInputsText: (val: string) => void;
  onChangeFontPathsText: (val: string) => void;
  onPickRootDir?: () => void;
  onPickFontPath?: () => void;
  onApplyRootSuggestion?: (suggestedRoot: string) => void;
  onApplyTypstBinaryPath: (val: string) => Promise<TypstCliStatus | null | void> | void;
  onPickTypstBinary: () => void;
  onClearTypstBinaryPath: () => void;
  onRefreshCli: () => Promise<TypstCliStatus | null | void> | void;
  onPickTypstFile: () => void;
  onRecompile: () => void;
  onStopWatch: () => void;
  onRefreshFonts: () => void;
  onClose: () => void;
}

export function TypstCompileDrawer({
  cliStatus,
  typstBinaryPath,
  hostOs,
  watchedPath,
  buildStatus,
  lastDurationMs,
  diagnostics,
  rootDir,
  inputsText,
  fontPathsText,
  fonts,
  loadingFonts,
  checkingCli = false,
  pickingBinary = false,
  pickingFile = false,
  pickingRootDir = false,
  pickingFontPath = false,
  rootSuggestion = null,
  onChangeRootDir,
  onChangeInputsText,
  onChangeFontPathsText,
  onPickRootDir,
  onPickFontPath,
  onApplyRootSuggestion,
  onApplyTypstBinaryPath,
  onPickTypstBinary,
  onClearTypstBinaryPath,
  onRefreshCli,
  onPickTypstFile,
  onRecompile,
  onStopWatch,
  onRefreshFonts,
  onClose,
}: TypstCompileDrawerProps) {
  const { locale, t } = useI18n();
  const [binaryPathDraft, setBinaryPathDraft] = useState(typstBinaryPath);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [applyingBinary, setApplyingBinary] = useState(false);
  const [applyFeedback, setApplyFeedback] = useState<'applied' | null>(null);
  const [recheckFeedback, setRecheckFeedback] = useState<'checked' | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const applyTimerRef = useRef<number | null>(null);
  const recheckTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(dialogRef, true, { initialFocus: 'container' });

  const installPlan = useMemo(() => getTypstInstallCommands(hostOs), [hostOs]);

  useEffect(() => {
    setBinaryPathDraft(typstBinaryPath);
  }, [typstBinaryPath]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (applyTimerRef.current !== null) {
        window.clearTimeout(applyTimerRef.current);
      }
      if (recheckTimerRef.current !== null) {
        window.clearTimeout(recheckTimerRef.current);
      }
    };
  }, []);

  const handleApplyBinary = async () => {
    if (applyingBinary || checkingCli) return;
    setApplyingBinary(true);
    setApplyFeedback(null);
    try {
      const result = await onApplyTypstBinaryPath(binaryPathDraft);
      if (!mountedRef.current) return;
      if (!result || result.available) {
        setApplyFeedback('applied');
        if (applyTimerRef.current !== null) {
          window.clearTimeout(applyTimerRef.current);
        }
        applyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setApplyFeedback(null);
          }
        }, 1800);
      }
    } finally {
      if (mountedRef.current) {
        setApplyingBinary(false);
      }
    }
  };

  const handleRefreshCli = async () => {
    if (checkingCli) return;
    setRecheckFeedback(null);
    const result = await onRefreshCli();
    if (!mountedRef.current) return;
    if (!result || result.available) {
      setRecheckFeedback('checked');
      if (recheckTimerRef.current !== null) {
        window.clearTimeout(recheckTimerRef.current);
      }
      recheckTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setRecheckFeedback(null);
        }
      }, 1400);
    }
  };

  useEscapeLayer(ESCAPE_LAYER_PRIORITY.DRAWER, true, onClose);

  const handleCopyCommand = async (id: string, command: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(command);
      }
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      // Ignore clipboard write errors in restricted contexts
    }
  };

  const hasCustomPath = typstBinaryPath.trim().length > 0 || binaryPathDraft.trim().length > 0;
  const isBinaryAuthError = Boolean(
    cliStatus?.error && /Custom Typst binary is not authorized/i.test(cliStatus.error),
  );
  const binaryPlaceholder =
    hostOs === 'windows' ? 'C:\\Users\\you\\bin\\typst.exe' : '/usr/local/bin/typst';
  const displayCliPath = cliStatus?.path ? formatDisplayPath(cliStatus.path) : null;
  const displayWatchedPath = watchedPath ? formatDisplayPath(watchedPath) : null;
  const displayRootDir = formatDisplayPath(rootDir);
  const pickingAnyDirectory = pickingRootDir || pickingFontPath;
  const disableRootSuggestionApply = buildStatus === 'compiling' || checkingCli;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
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
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--tp-border-hairline)] px-5 py-3">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-[var(--tp-text-muted)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">{t.typstDrawerTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            {t.closeEsc}
          </button>
        </div>

        <div className="flex-1 divide-y divide-[var(--tp-border-hairline)] overflow-x-hidden overflow-y-auto text-xs">
          {/* CLI Detection & Custom Binary Path */}
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <Terminal className="h-3.5 w-3.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                <span>{t.typstCliStatusLabel}</span>
                {cliStatus?.source && (
                  <span
                    data-testid="typst-cli-source-badge"
                    className="rounded-[2px] bg-[var(--tp-bg-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--tp-text-muted)]"
                  >
                    {cliStatus.source === 'custom' ? t.typstCliSourceCustom : t.typstCliSourceAuto}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="typst-cli-recheck-btn"
                disabled={checkingCli}
                onClick={() => void handleRefreshCli()}
                className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {recheckFeedback === 'checked' && !checkingCli ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--tp-ok)]" aria-hidden="true" />
                    <span>{t.typstCliCheckedBadge}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw
                      className={`h-3 w-3 ${checkingCli ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{checkingCli ? t.typstBinaryCheckingBtn : t.typstCliRecheck}</span>
                  </>
                )}
              </button>
            </div>

            {cliStatus?.available ? (
              <div className="flex items-center gap-1.5 text-[var(--tp-ok)]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate font-mono" title={displayCliPath ?? undefined}>
                  {cliStatus.version ?? 'typst'} {displayCliPath ? `(${displayCliPath})` : ''}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {cliStatus?.error && (
                  <div
                    data-testid="typst-cli-error"
                    className="space-y-2 rounded-[2px] border border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] px-2.5 py-2 text-[11px]"
                  >
                    {isBinaryAuthError ? (
                      <>
                        <p className="leading-relaxed text-[var(--tp-text-primary)]">
                          {t.typstBinaryReauthGuide}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={pickingBinary}
                            onClick={onPickTypstBinary}
                            className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <FolderOpen className="h-3 w-3" aria-hidden="true" />
                            <span>{t.typstBinaryBrowseBtn}</span>
                          </button>
                          <button
                            type="button"
                            data-testid="typst-binary-use-auto-btn"
                            onClick={() => {
                              setBinaryPathDraft('');
                              onClearTypstBinaryPath();
                            }}
                            className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                          >
                            <span>{t.typstBinaryUseAutoBtn}</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="font-mono break-all [overflow-wrap:anywhere] text-[var(--tp-danger)]">
                        {cliStatus.error}
                      </div>
                    )}
                  </div>
                )}

                {!isBinaryAuthError && (
                  <>
                    <p className="text-[var(--tp-warn)]">{t.typstCliMissingGuide}</p>

                    {/* Primary OS Install Command */}
                    <div className="flex items-center justify-between gap-2 border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] px-2.5 py-1.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-[var(--tp-text-muted)]">
                          {installPlan.primary.label}
                        </div>
                        <code
                          data-testid="typst-install-primary-command"
                          className="block truncate font-mono text-[11px] text-[var(--tp-text-primary)]"
                        >
                          {installPlan.primary.command}
                        </code>
                      </div>
                      <button
                        type="button"
                        data-testid="typst-install-copy-primary"
                        onClick={() =>
                          void handleCopyCommand(installPlan.primary.id, installPlan.primary.command)
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                      >
                        {copiedId === installPlan.primary.id ? (
                          <>
                            <Check className="h-3 w-3 text-[var(--tp-ok)]" aria-hidden="true" />
                            <span>{t.typstInstallCopiedBtn}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>{t.typstInstallCopyBtn}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Alternate OS / Package Manager Commands */}
                    <details className="border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)]">
                      <summary className="cursor-pointer select-none px-2.5 py-1.5 text-[11px] font-medium text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]">
                        {t.typstInstallOtherOptions}
                      </summary>
                      <div className="space-y-1.5 border-t border-[var(--tp-border-hairline)] p-2">
                        {installPlan.alternatives.map((opt) => (
                          <div
                            key={opt.id}
                            className="flex items-center justify-between gap-2 border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] px-2 py-1"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] text-[var(--tp-text-muted)]">
                                {opt.label}
                              </div>
                              <code className="block truncate font-mono text-[11px] text-[var(--tp-text-primary)]">
                                {opt.command}
                              </code>
                            </div>
                            <button
                              type="button"
                              data-testid={`typst-install-copy-${opt.id}`}
                              onClick={() => void handleCopyCommand(opt.id, opt.command)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                            >
                              {copiedId === opt.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[var(--tp-ok)]" aria-hidden="true" />
                                  <span>{t.typstInstallCopiedBtn}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  <span>{t.typstInstallCopyBtn}</span>
                                </>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    </details>
                  </>
                )}
              </div>
            )}

            {/* Custom Binary Path Selector */}
            <div className="space-y-1 pt-1">
              <label
                htmlFor="typst-binary-path-input"
                className="block text-[11px] text-[var(--tp-text-muted)]"
              >
                {t.typstBinaryPathLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="typst-binary-path-input"
                  data-testid="typst-binary-path-input"
                  type="text"
                  value={binaryPathDraft}
                  onChange={(e) => setBinaryPathDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleApplyBinary();
                    }
                  }}
                  placeholder={binaryPlaceholder}
                  className="min-w-0 flex-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--tp-text-primary)]"
                />
                <button
                  type="button"
                  data-testid="typst-binary-browse-btn"
                  disabled={pickingBinary}
                  onClick={onPickTypstBinary}
                  title={t.typstBinaryBrowseBtn}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pickingBinary ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderOpen className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{pickingBinary ? t.typstDialogOpeningBtn : t.typstBinaryBrowseBtn}</span>
                </button>
                <button
                  type="button"
                  data-testid="typst-binary-apply-btn"
                  disabled={applyingBinary || checkingCli}
                  onClick={() => void handleApplyBinary()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {applyingBinary || checkingCli ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span>{t.typstBinaryCheckingBtn}</span>
                    </>
                  ) : applyFeedback === 'applied' ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--tp-ok)]" aria-hidden="true" />
                      <span>{t.typstBinaryAppliedBtn}</span>
                    </>
                  ) : (
                    <span>{t.typstBinaryApplyBtn}</span>
                  )}
                </button>
                {hasCustomPath && (
                  <button
                    type="button"
                    data-testid="typst-binary-clear-btn"
                    onClick={() => {
                      setBinaryPathDraft('');
                      onClearTypstBinaryPath();
                    }}
                    className="shrink-0 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] text-[var(--tp-text-muted)] hover:border-[var(--tp-border-strong)] hover:text-[var(--tp-text-primary)]"
                  >
                    {t.typstBinaryClearBtn}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Active Watch & Actions */}
          <div className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[var(--tp-text-muted)]">
                  {t.typstWatchedFileLabel}
                </div>
                <div
                  data-testid="typst-watched-path"
                  title={displayWatchedPath ?? undefined}
                  className="mt-0.5 truncate font-mono text-[var(--tp-text-primary)]"
                >
                  {displayWatchedPath ?? t.typstNoFileSelected}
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
                data-testid="typst-drawer-open-file-btn"
                disabled={pickingFile}
                onClick={onPickTypstFile}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pickingFile && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{pickingFile ? t.typstDialogOpeningBtn : t.openTypstBtn}</span>
              </button>
              {watchedPath && (
                <>
                  <button
                    type="button"
                    onClick={onRecompile}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5 font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.typstRecompileBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStopWatch}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] px-2.5 py-1.5 font-medium text-[var(--tp-danger)] hover:bg-[var(--tp-bg-hover)]"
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
              {buildStatus !== 'idle' && (
                <span
                  data-build-status={buildStatus}
                  className={`rounded-[2px] px-2 py-0.5 text-[10px] font-semibold ${
                    buildStatus === 'error'
                      ? 'border border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)]'
                      : buildStatus === 'ok'
                        ? 'border border-[var(--tp-ok-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-ok)]'
                        : 'bg-[var(--tp-bg-hover)] text-[var(--tp-text-muted)]'
                  }`}
                >
                  {buildStatus === 'error'
                    ? t.typstBuildError
                    : buildStatus === 'ok'
                      ? t.typstBuildOk
                      : t.typstBuildCompiling}
                </span>
              )}
            </div>

            {buildStatus === 'error' && (
              <div className="mb-2 flex items-start gap-2 border border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] px-2.5 py-2 text-[11px] text-[var(--tp-warn)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.typstLiveGuardNotice}</span>
              </div>
            )}

            {buildStatus === 'error' && rootSuggestion && (
              <div
                data-testid="typst-root-suggestion-box"
                className="mb-2 space-y-2 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2.5 py-2 text-[11px]"
              >
                <div className="font-semibold text-[var(--tp-text-primary)]">
                  {t.typstRootSuggestionTitle}
                </div>
                <p className="text-[var(--tp-text-muted)]">{t.typstRootSuggestionDesc}</p>
                <div className="flex items-center justify-between gap-2 border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] px-2 py-1">
                  <code
                    data-testid="typst-root-suggestion-path"
                    title={rootSuggestion.suggestedRoot}
                    className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--tp-text-primary)]"
                  >
                    {rootSuggestion.suggestedRoot}
                  </code>
                  <button
                    type="button"
                    data-testid="typst-apply-root-suggestion-btn"
                    disabled={disableRootSuggestionApply}
                    onClick={() => onApplyRootSuggestion?.(rootSuggestion.suggestedRoot)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>{t.typstRootSuggestionApplyBtn}</span>
                  </button>
                </div>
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
                    className={`rounded-[2px] border p-2 font-mono text-[11px] break-words [overflow-wrap:anywhere] ${
                      d.severity === 'error'
                        ? 'border-[var(--tp-danger-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-danger)]'
                        : 'border-[var(--tp-warn-border)] bg-[var(--tp-bg-elevated)] text-[var(--tp-warn)]'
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
            <div className="space-y-0.5">
              <label
                htmlFor="typst-root-input"
                className="block text-[11px] text-[var(--tp-text-muted)]"
              >
                --root
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="typst-root-input"
                  data-testid="typst-root-input"
                  type="text"
                  value={displayRootDir}
                  onChange={(e) => onChangeRootDir(e.target.value)}
                  placeholder="/path/to/project-root"
                  className="min-w-0 flex-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  data-testid="typst-root-browse-btn"
                  disabled={pickingAnyDirectory}
                  onClick={() => onPickRootDir?.()}
                  aria-label={t.typstRootBrowseAria}
                  title={t.typstRootBrowseAria}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pickingRootDir ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderOpen className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{pickingRootDir ? t.typstDialogOpeningBtn : t.typstBinaryBrowseBtn}</span>
                </button>
              </div>
            </div>
            <label className="block">
              <span className="text-[11px] text-[var(--tp-text-muted)]">
                {locale === 'ja'
                  ? `--input（${t.typstOptionInputHint}）`
                  : `--input (${t.typstOptionInputHint})`}
              </span>
              <textarea
                data-testid="typst-input-vars-input"
                rows={2}
                value={inputsText}
                onChange={(e) => onChangeInputsText(e.target.value)}
                placeholder={"theme=dark\nlang=ja"}
                className="mt-0.5 w-full resize-y rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
              />
            </label>
            <div className="space-y-0.5">
              <label
                htmlFor="typst-font-path-input"
                className="block text-[11px] text-[var(--tp-text-muted)]"
              >
                {locale === 'ja'
                  ? `--font-path（${t.typstOptionFontPathHint}）`
                  : `--font-path (${t.typstOptionFontPathHint})`}
              </label>
              <div className="flex items-center gap-1.5">
                <textarea
                  id="typst-font-path-input"
                  data-testid="typst-font-path-input"
                  rows={2}
                  value={fontPathsText}
                  onChange={(e) => onChangeFontPathsText(e.target.value)}
                  placeholder="./fonts"
                  className="min-w-0 flex-1 resize-y rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  data-testid="typst-font-path-browse-btn"
                  disabled={pickingAnyDirectory}
                  onClick={() => onPickFontPath?.()}
                  aria-label={t.typstFontPathBrowseAria}
                  title={t.typstFontPathBrowseAria}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-1 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pickingFontPath ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderOpen className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{pickingFontPath ? t.typstDialogOpeningBtn : t.typstBinaryBrowseBtn}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Available Fonts */}
          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{t.typstFontsTitle}</span>
              <button
                type="button"
                disabled={loadingFonts}
                onClick={onRefreshFonts}
                className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:opacity-50"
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
