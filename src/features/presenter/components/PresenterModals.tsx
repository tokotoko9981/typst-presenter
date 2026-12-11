import { lazy, Suspense, useRef } from 'react';
import { ThumbnailCanvas } from '../../../components/ThumbnailCanvas.tsx';
import type { TranslationDict } from '../../../core/i18n/translations.ts';
import type { PdfEngine } from '../../../core/pdf/PdfEngine.ts';
import type { CropRegion, LoadedDeckMeta, OutlineNode } from '../../../core/pdf/types.ts';
import type { QrOverlayState } from '../../../core/sync/types.ts';
import {
  exportRehearsalReportCsv,
  exportRehearsalReportMarkdown,
  type RehearsalReport,
} from '../../../core/timer/RehearsalTracker.ts';
import type { HelpModalTab } from '../HelpModal.tsx';
import type { PresenterModalKind } from '../hooks/usePresenterShortcuts.ts';
import type { AppUpdaterController } from '../hooks/useAppUpdater.ts';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap.ts';
import type { useTypstLiveCompile } from '../hooks/useTypstLiveCompile.ts';

const HelpModal = lazy(() =>
  import('../HelpModal.tsx').then((m) => ({ default: m.HelpModal })),
);
const NotesImportModal = lazy(() =>
  import('../NotesImportModal.tsx').then((m) => ({ default: m.NotesImportModal })),
);
const RehearsalStatsModal = lazy(() =>
  import('../RehearsalStatsModal.tsx').then((m) => ({ default: m.RehearsalStatsModal })),
);
const UiGuideOverlay = lazy(() =>
  import('../UiGuideOverlay.tsx').then((m) => ({ default: m.UiGuideOverlay })),
);
const QrOverlayModal = lazy(() =>
  import('./QrOverlayModal.tsx').then((m) => ({ default: m.QrOverlayModal })),
);
const TypstCompileDrawer = lazy(() =>
  import('./TypstCompileDrawer.tsx').then((m) => ({ default: m.TypstCompileDrawer })),
);

export interface PresenterModalsProps {
  t: TranslationDict;
  activeModal: PresenterModalKind;
  helpInitialTab: HelpModalTab;
  meta: LoadedDeckMeta | null;
  engine: PdfEngine | null;
  currentPage: number;
  slideRegion: CropRegion;
  qrOverlay: QrOverlayState;
  rehearsalReport: RehearsalReport | null;
  tauriMode?: boolean;
  updater?: AppUpdaterController;
  typstLive: ReturnType<typeof useTypstLiveCompile>;
  closeGuardModalOpen: boolean;
  onCloseModal: () => void;
  onNavigateToSlide: (page: number) => void;
  onChooseNotesFile: () => void;
  onDropNotesFile: (file: File) => void;
  onImportEmbeddedNotes: () => void;
  onDownloadText: (filename: string, content: string, mimeType: string) => void;
  onChangeQrUrl: (nextUrl: string) => void;
  onChangeQrLabel: (nextLabel: string) => void;
  onToggleQrOnAudience: () => void;
  onApplyActualAsTargets: (targets: Record<number, number>) => void;
  onCloseGuardKeepPresenting: () => void;
  onCloseGuardForceExit: () => void;
}

export function PresenterModals({
  t,
  activeModal,
  helpInitialTab,
  meta,
  engine,
  currentPage,
  slideRegion,
  qrOverlay,
  rehearsalReport,
  tauriMode = false,
  updater,
  typstLive,
  closeGuardModalOpen,
  onCloseModal,
  onNavigateToSlide,
  onChooseNotesFile,
  onDropNotesFile,
  onImportEmbeddedNotes,
  onDownloadText,
  onChangeQrUrl,
  onChangeQrLabel,
  onToggleQrOnAudience,
  onApplyActualAsTargets,
  onCloseGuardKeepPresenting,
  onCloseGuardForceExit,
}: PresenterModalsProps) {
  const gridDialogRef = useRef<HTMLDivElement>(null);
  const outlineDialogRef = useRef<HTMLDivElement>(null);
  const closeGuardDialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(gridDialogRef, activeModal === 'grid' && Boolean(meta));
  useDialogFocusTrap(outlineDialogRef, activeModal === 'outline');
  useDialogFocusTrap(closeGuardDialogRef, closeGuardModalOpen);

  const renderOutlineNodes = (nodes: OutlineNode[], depth = 0) => {
    return nodes.map((node, idx) => (
      <div key={`${depth}-${idx}-${node.title}`} className="flex flex-col">
        <button
          type="button"
          onClick={() => {
            if (node.pageNumber && node.pageNumber >= 1) {
              onNavigateToSlide(node.pageNumber);
              onCloseModal();
            }
          }}
          style={{ paddingLeft: `${12 + depth * 16}px` }}
          className="flex w-full items-center justify-between rounded-[2px] py-1.5 pr-3 text-left text-sm text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)]"
        >
          <span className="truncate">{node.title || t.untitledSection}</span>
          {node.pageNumber && (
            <span className="ml-2 shrink-0 font-mono text-xs tabular-nums text-[var(--tp-text-muted)]">
              p.{node.pageNumber}
            </span>
          )}
        </button>
        {node.items && node.items.length > 0 && renderOutlineNodes(node.items, depth + 1)}
      </div>
    ));
  };

  return (
    <>
      {/* Slide Grid Modal (G) */}
      {activeModal === 'grid' && meta && (
        <div
          ref={gridDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Slide grid overview"
          data-testid="slide-grid-dialog"
          className="fixed inset-0 z-40 flex flex-col bg-[var(--tp-bg-canvas)]/95 p-6 text-[var(--tp-text-primary)] backdrop-blur-sm"
        >
          <div className="mb-4 flex items-center justify-between border-b border-[var(--tp-border-hairline)] pb-3">
            <h2 className="text-base font-semibold tracking-tight text-[var(--tp-text-primary)]">
              {t.gridOverviewTitle}
            </h2>
            <button
              type="button"
              onClick={onCloseModal}
              className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-3 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
            >
              {t.closeEsc}
            </button>
          </div>
          <div className="grid flex-1 content-start grid-cols-3 gap-3 overflow-y-auto p-1 md:grid-cols-4">
            {Array.from({ length: meta.numPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                data-testid={`slide-grid-tile-${pageNum}`}
                aria-current={pageNum === currentPage ? 'page' : undefined}
                onClick={() => {
                  onNavigateToSlide(pageNum);
                  onCloseModal();
                }}
                className={`flex w-full cursor-pointer flex-col items-center border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tp-accent)] ${
                  pageNum === currentPage
                    ? 'border-[var(--tp-text-primary)] bg-[var(--tp-bg-elevated)]'
                    : 'border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] hover:border-[var(--tp-border-strong)]'
                }`}
              >
                <span className="flex h-36 w-full items-center justify-center overflow-hidden bg-[var(--tp-bg-canvas)]">
                  <ThumbnailCanvas
                    engine={engine}
                    deckId={meta.deckId}
                    pageNumber={pageNum}
                    cropRegion={slideRegion}
                    targetWidth={280}
                    targetHeight={136}
                    testId={`thumb-canvas-${pageNum}`}
                    ariaLabel={`Slide ${pageNum} thumbnail`}
                  />
                </span>
                <span className="mt-1.5 font-mono text-xs tabular-nums text-[var(--tp-text-muted)]">
                  {t.slideLabel} {pageNum}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Outline Drawer (O) */}
      {activeModal === 'outline' && (
        <div
          data-testid="outline-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onCloseModal();
            }
          }}
          className="fixed inset-0 z-40 flex bg-black/50"
        >
          <div
            ref={outlineDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Document outline"
            data-testid="outline-drawer"
            className="flex h-full w-80 max-w-full flex-col border-r border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] p-4 text-[var(--tp-text-primary)]"
          >
            <div className="mb-3 flex items-center justify-between border-b border-[var(--tp-border-hairline)] pb-2">
              <h2 className="text-sm font-semibold text-[var(--tp-text-primary)]">
                {t.outlineTitle}
              </h2>
              <button
                type="button"
                onClick={onCloseModal}
                className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2 py-0.5 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
              >
                {t.close}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {meta && meta.outline.length > 0 ? (
                renderOutlineNodes(meta.outline)
              ) : (
                <p className="py-6 text-center text-sm text-[var(--tp-text-muted)]">
                  {t.noOutlineAvailable}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Modals & Drawers */}
      <Suspense fallback={null}>
        {activeModal === 'notes-import' && (
          <NotesImportModal
            hasDeck={Boolean(meta)}
            embeddedNotesCount={Object.keys(meta?.extractedNotes ?? {}).length}
            onClose={onCloseModal}
            onChooseNotesFile={onChooseNotesFile}
            onDropNotesFile={onDropNotesFile}
            onImportEmbeddedNotes={onImportEmbeddedNotes}
            onDownloadTemplate={(content) => {
              onDownloadText('notes-template.md', content, 'text/markdown;charset=utf-8');
            }}
          />
        )}

        {activeModal === 'help' && (
          <HelpModal
            initialTab={helpInitialTab}
            tauriMode={tauriMode}
            updater={updater}
            onClose={onCloseModal}
          />
        )}

        {activeModal === 'ui-guide' && <UiGuideOverlay onClose={onCloseModal} />}

        {activeModal === 'qr' && (
          <QrOverlayModal
            url={qrOverlay.url}
            label={qrOverlay.label ?? ''}
            visibleOnAudience={qrOverlay.visible}
            onChangeUrl={onChangeQrUrl}
            onChangeLabel={onChangeQrLabel}
            onToggleAudience={onToggleQrOnAudience}
            onClose={onCloseModal}
          />
        )}

        {activeModal === 'stats' && meta && rehearsalReport && (
          <RehearsalStatsModal
            report={rehearsalReport}
            deckFileName={meta.fileName}
            pageLabels={meta.pageLabels}
            onClose={onCloseModal}
            onJumpToSlide={(page) => {
              onNavigateToSlide(page);
              onCloseModal();
            }}
            onApplyActualAsTargets={onApplyActualAsTargets}
            onExportMarkdown={() => {
              const baseName = (meta.fileName ?? 'deck').replace(/\.pdf$/i, '');
              const md = exportRehearsalReportMarkdown(rehearsalReport, meta.fileName);
              onDownloadText(
                `${baseName}-rehearsal-report.md`,
                md,
                'text/markdown;charset=utf-8',
              );
            }}
            onExportCsv={() => {
              const baseName = (meta.fileName ?? 'deck').replace(/\.pdf$/i, '');
              const csv = exportRehearsalReportCsv(rehearsalReport);
              onDownloadText(`${baseName}-rehearsal-report.csv`, csv, 'text/csv;charset=utf-8');
            }}
          />
        )}

        {typstLive.drawerOpen && (
          <TypstCompileDrawer
            cliStatus={typstLive.cliStatus}
            typstBinaryPath={typstLive.typstBinaryPath}
            hostOs={typstLive.hostOs}
            watchedPath={typstLive.watchedPath}
            buildStatus={typstLive.buildStatus}
            lastDurationMs={typstLive.lastDurationMs}
            diagnostics={typstLive.diagnostics}
            rootDir={typstLive.rootDir}
            inputsText={typstLive.inputsText}
            fontPathsText={typstLive.fontPathsText}
            fonts={typstLive.fonts}
            loadingFonts={typstLive.loadingFonts}
            checkingCli={typstLive.checkingCli}
            pickingBinary={typstLive.pickingBinary}
            pickingFile={typstLive.pickingFile}
            pickingRootDir={typstLive.pickingRootDir}
            pickingFontPath={typstLive.pickingFontPath}
            rootSuggestion={typstLive.rootSuggestion}
            onChangeRootDir={typstLive.setRootDir}
            onChangeInputsText={typstLive.setInputsText}
            onChangeFontPathsText={typstLive.setFontPathsText}
            onPickRootDir={() => void typstLive.pickRootDir()}
            onPickFontPath={() => void typstLive.pickFontPath()}
            onApplyRootSuggestion={(suggestedRoot) =>
              void typstLive.applySuggestedRootAndRecompile(suggestedRoot)
            }
            onApplyTypstBinaryPath={(path) => typstLive.applyTypstBinaryPath(path)}
            onPickTypstBinary={() => void typstLive.pickTypstBinaryPath()}
            onClearTypstBinaryPath={() => void typstLive.clearTypstBinaryPath()}
            onRefreshCli={() => typstLive.refreshCliStatus()}
            onPickTypstFile={() => void typstLive.pickAndStartWatch()}
            onRecompile={() => void typstLive.recompileNow()}
            onStopWatch={() => void typstLive.stopWatch()}
            onRefreshFonts={() => void typstLive.refreshFonts()}
            onClose={() => typstLive.setDrawerOpen(false)}
          />
        )}
      </Suspense>

      {/* Tauri Close Guard Confirmation Modal */}
      {closeGuardModalOpen && (
        <div
          ref={closeGuardDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={t.closeGuardModalTitle}
          data-testid="close-guard-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onCloseGuardKeepPresenting();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] p-5 text-[var(--tp-text-primary)]">
            <h2 className="text-sm font-semibold">{t.closeGuardModalTitle}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--tp-text-muted)]">
              {t.closeGuardModalDesc}
            </p>
            <div className="mt-4 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={onCloseGuardKeepPresenting}
                className="rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-3 py-1.5 font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)]"
              >
                {t.closeGuardKeepPresenting}
              </button>
              <button
                type="button"
                data-testid="close-guard-force-exit"
                onClick={onCloseGuardForceExit}
                className="rounded-[3px] border border-red-500/80 bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-500"
              >
                {t.closeGuardForceExit}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
