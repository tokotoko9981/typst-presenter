import type { CSSProperties } from 'react';
import { MAX_PANE_SPLIT_RATIO, MIN_PANE_SPLIT_RATIO } from '../../core/layout/paneSplit.ts';
import type { InkStroke } from '../../core/sync/types.ts';

const EMPTY_STROKES: InkStroke[] = [];
import { LaserColorPopover } from './components/LaserColorPopover.tsx';
import { MasterBar } from './components/MasterBar.tsx';
import { NextSlidePreviewPanel } from './components/NextSlidePreviewPanel.tsx';
import { PresenterModals } from './components/PresenterModals.tsx';
import { PresenterNotifications } from './components/PresenterNotifications.tsx';
import { ReadingTimePopover } from './components/ReadingTimePopover.tsx';
import { SpeakerNotesPanel } from './components/SpeakerNotesPanel.tsx';
import { StagePane } from './components/StagePane.tsx';
import { StandbyView } from './components/StandbyView.tsx';
import { TimerPacingPanel } from './components/TimerPacingPanel.tsx';
import { usePresenterController } from './hooks/usePresenterController.ts';

export function PresenterConsole() {
  const {
    locale,
    toggleLocale,
    t,
    theme,
    toggleTheme,
    colorblindSafe,
    toggleColorblindSafe,
    ui,
    paneSplit,
    deck,
    stage,
    notes,
    timer,
    sync,
    desktop,
    updater,
    dispatchCommand,
    handleOpenStatsModal,
    handleToggleLaserColorMenu,
    handleToggleReadingTimePopover,
    triggerTextDownload,
  } = usePresenterController();

  return (
    <main
      data-testid="presenter-shell"
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => void deck.handleDrop(e)}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--tp-bg-canvas)] text-[var(--tp-text-primary)]"
    >
      {/* Hidden persistent file inputs for PDF & Sidecar uploads */}
      <input
        ref={deck.pdfFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        data-testid="pdf-file-input"
        onChange={(e) => void deck.handlePdfFileChange(e)}
        className="sr-only"
      />
      <input
        ref={notes.sidecarFileInputRef}
        type="file"
        accept=".md,.markdown,.json,.pdfpc"
        data-testid="sidecar-file-input"
        onChange={(e) => void notes.handleSidecarFileChange(e)}
        className="sr-only"
      />

      {/* Master Bar: Single-Row 40px Broadcast Switcher Console */}
      <MasterBar
        t={t}
        locale={locale}
        theme={theme}
        meta={deck.meta}
        currentPage={deck.currentPage}
        jumpInputText={deck.jumpInputText}
        cropMode={deck.cropMode}
        audienceProgressBar={stage.audienceProgressBar}
        tauriMode={desktop.tauriMode}
        fsAccessSupported={deck.fsAccessSupported}
        webScreenDetailsSupported={desktop.webScreenDetailsSupported}
        pdfWatchStatus={deck.pdfWatchStatus}
        typstWatchedPath={deck.typstLive.watchedPath}
        typstBuildStatus={deck.typstLive.buildStatus}
        typstCliUnavailable={Boolean(
          deck.typstLive.cliStatus && !deck.typstLive.cliStatus.available,
        )}
        monitors={desktop.monitors}
        selectedMonitorIndex={desktop.selectedMonitorIndex}
        audienceConnected={sync.audienceConnected}
        guardEnabled={desktop.guardEnabled}
        activeModal={ui.activeModal}
        masterMenuOpen={ui.masterMenuOpen}
        openFileMenuOpen={ui.openFileMenuOpen}
        masterMenuRef={ui.masterMenuRef}
        openFileMenuRef={ui.openFileMenuRef}
        onToggleMasterMenu={() => {
          ui.setMasterMenuOpen((prev) => !prev);
          ui.setOpenFileMenuOpen(false);
        }}
        onCloseMasterMenu={() => ui.setMasterMenuOpen(false)}
        onToggleOpenFileMenu={() => {
          ui.setOpenFileMenuOpen((prev) => !prev);
          ui.setMasterMenuOpen(false);
        }}
        onCloseOpenFileMenu={() => ui.setOpenFileMenuOpen(false)}
        onCloseDeck={() => void deck.handleCloseDeck()}
        onLoadSampleDeck={() => void deck.handleLoadSampleDeck()}
        onToggleWatchPdf={() => void deck.handleToggleWatchPdf()}
        onSelectCropMode={deck.handleSelectCropMode}
        onToggleSwapSplit={deck.handleToggleSwapSplit}
        onToggleAudienceProgressBar={stage.handleToggleAudienceProgressBar}
        onOpenTypstDrawer={() => deck.typstLive.setDrawerOpen(true)}
        onTriggerPdfPicker={() => deck.pdfFileInputRef.current?.click()}
        onPickTypstFile={() => void deck.typstLive.pickAndStartWatch()}
        onNavigateToSlide={(page) => dispatchCommand({ type: 'navigate', page }, 'ui')}
        onChangeJumpInput={deck.setJumpInputText}
        onCommitSlideJump={deck.commitSlideJump}
        onSelectMonitorIndex={desktop.setSelectedMonitorIndex}
        onRefreshMonitors={() => void desktop.refreshMonitors()}
        onLaunchAudienceWindow={() => void desktop.handleLaunchAudienceWindow()}
        onToggleGuard={() => desktop.setGuardEnabled((prev) => !prev)}
        onToggleUiGuide={() =>
          ui.setActiveModal((prev) => (prev === 'ui-guide' ? 'none' : 'ui-guide'))
        }
        onToggleHelp={() => {
          ui.setHelpInitialTab('shortcuts');
          ui.setActiveModal((prev) => (prev === 'help' ? 'none' : 'help'));
        }}
        updaterStatus={updater.status}
        updaterAvailableVersion={updater.availableUpdate?.version ?? null}
        onCheckForUpdates={() => void updater.checkForUpdates()}
        onToggleTheme={toggleTheme}
        colorblindSafe={colorblindSafe}
        onToggleColorblindSafe={toggleColorblindSafe}
        onToggleLocale={toggleLocale}
      />

      {/* Fixed Reading Time Estimator Popover */}
      {ui.readingTimeAnchor && deck.meta && (
        <ReadingTimePopover
          anchor={ui.readingTimeAnchor}
          anchorRef={ui.readingTimeBtnRef}
          preset={notes.readingSpeedPreset}
          currentEstimate={notes.currentReadingEstimate}
          inheritedFromPage={notes.resolvedNote.inheritedFromPage}
          missingEstimate={notes.missingReadingEstimate}
          overwriteEstimate={notes.overwriteReadingEstimate}
          onChangePreset={notes.handleChangeReadingSpeedPreset}
          onApplyCurrent={() => {
            if (notes.currentReadingEstimate.estimatedSeconds > 0) {
              void notes.handleApplyEstimatedTargets({
                [notes.resolvedNote.ownerPage]: notes.currentReadingEstimate.estimatedSeconds,
              });
            }
          }}
          onApplyMissing={() =>
            void notes.handleApplyEstimatedTargets(notes.missingReadingEstimate.targets)
          }
          onApplyAll={() =>
            void notes.handleApplyEstimatedTargets(notes.overwriteReadingEstimate.targets)
          }
          onClose={() => ui.setReadingTimeAnchor(null)}
        />
      )}

      {/* Fixed Laser Color Popover */}
      {ui.laserMenuAnchor && (
        <LaserColorPopover
          t={t}
          anchor={ui.laserMenuAnchor}
          anchorRef={ui.laserMenuBtnRef}
          laserColor={stage.laserColor}
          popoverRef={ui.laserPopoverRef}
          onSelectColor={stage.handleSelectLaserColor}
        />
      )}

      {/* Non-intrusive Floating Notifications (Zero Layout Push) */}
      <PresenterNotifications
        t={t}
        errorMessage={ui.errorMessage}
        infoMessage={ui.infoMessage}
        popupBlockedUrl={ui.popupBlockedUrl}
        showSplitSuggestionBanner={deck.showSplitSuggestionBanner}
        updater={desktop.tauriMode ? updater : undefined}
        onDismissError={() => ui.setErrorMessage(null)}
        onDismissInfo={() => ui.setInfoMessage(null)}
        onDismissPopupBlocked={() => ui.setPopupBlockedUrl(null)}
        onApplySplitHorizontal={() => deck.handleSelectCropMode('split-horizontal')}
        onDismissSplitSuggestion={deck.handleDismissSplitSuggestion}
      />

      {/* Main Content Area: Standby vs Active 1px-Tiled Workspace */}
      {!deck.meta ? (
        <StandbyView
          t={t}
          tauriMode={desktop.tauriMode}
          fsAccessSupported={deck.fsAccessSupported}
          pdfWatchActive={deck.pdfWatchStatus.active}
          recentDecks={deck.recentDecks}
          onTriggerPdfPicker={() => deck.pdfFileInputRef.current?.click()}
          onPickTypstFile={() => void deck.typstLive.pickAndStartWatch()}
          onLoadSampleDeck={deck.handleLoadSampleDeck}
          onToggleWatchPdf={() => void deck.handleToggleWatchPdf()}
          onOpenQuickGuide={() => {
            ui.setHelpInitialTab('quickstart');
            ui.setActiveModal('help');
          }}
          onOpenRecentDeck={(deckId) => void deck.handleOpenRecentDeck(deckId)}
          onDeleteRecentDeck={(deckId) => void deck.handleDeleteRecentDeck(deckId)}
        />
      ) : (
        <div
          ref={paneSplit.splitContainerRef}
          data-testid="pane-split-container"
          style={
            {
              '--presenter-left-fr': paneSplit.leftFr,
              '--presenter-right-fr': paneSplit.rightFr,
            } as CSSProperties
          }
          className="presenter-split-layout flex-1 overflow-y-auto bg-[var(--tp-bg-canvas)] lg:overflow-hidden"
        >
          {/* Left / Center: PGM Tally Bar + Current Slide Stage + Context Bar + 36px Stage Dock */}
          <StagePane
            t={t}
            locale={locale}
            engine={deck.engine}
            meta={deck.meta}
            currentPage={deck.currentPage}
            slideRegion={deck.slideRegion}
            audienceConnected={sync.audienceConnected}
            curtainMode={stage.curtainMode}
            frozen={stage.frozen}
            qrOverlay={stage.qrOverlay}
            zoomState={stage.zoomState}
            zoomMode={stage.zoomMode}
            pointerTool={stage.pointerTool}
            penColor={stage.penColor}
            penWidth={stage.penWidth}
            laserColor={stage.laserColor}
            spotlightRadius={stage.spotlightRadius}
            strokes={stage.strokesByPage[deck.currentPage] ?? EMPTY_STROKES}
            inkVisible={stage.inkVisible}
            laserMenuOpen={ui.laserMenuAnchor !== null}
            laserMenuBtnRef={ui.laserMenuBtnRef}
            onToggleQrOnAudience={stage.handleToggleQrOnAudience}
            onZoomChange={stage.handleZoomChange}
            onResetZoom={() => dispatchCommand({ type: 'resetZoom' }, 'ui')}
            onNavigatePage={(page) => dispatchCommand({ type: 'navigate', page }, 'ui')}
            onLaserMove={stage.handleLaserMove}
            onSpotlightMove={stage.handleSpotlightMove}
            onSpotlightRadiusDelta={(delta) =>
              dispatchCommand({ type: 'adjustSpotlightRadius', delta }, 'ui')
            }
            onHoverPointChange={stage.handleHoverPointChange}
            onStrokeLiveUpdate={stage.handleStrokeLiveUpdate}
            onStrokeCommit={stage.handleStrokeCommit}
            onSelectPenColor={stage.handleSelectPenColor}
            onAdjustPenSize={(delta) => dispatchCommand({ type: 'adjustPenSize', delta }, 'ui')}
            onUndoStroke={stage.handleUndoStroke}
            onClearInk={() => dispatchCommand({ type: 'clearInk' }, 'ui')}
            onToggleInkVisibility={() => dispatchCommand({ type: 'toggleInkVisibility' }, 'ui')}
            onToggleCurtain={(mode) => dispatchCommand({ type: 'toggleCurtain', mode }, 'ui')}
            onToggleFreeze={() => dispatchCommand({ type: 'toggleFreeze' }, 'ui')}
            onToggleTool={(tool) => dispatchCommand({ type: 'toggleTool', tool }, 'ui')}
            onToggleLaserColorMenu={handleToggleLaserColorMenu}
            onToggleZoomMode={() => dispatchCommand({ type: 'toggleZoomMode' }, 'ui')}
            onToggleQrModal={() => ui.setActiveModal((prev) => (prev === 'qr' ? 'none' : 'qr'))}
            onToggleGridModal={() =>
              ui.setActiveModal((prev) => (prev === 'grid' ? 'none' : 'grid'))
            }
            onToggleOutlineModal={() =>
              ui.setActiveModal((prev) => (prev === 'outline' ? 'none' : 'outline'))
            }
            onToggleStatsModal={handleOpenStatsModal}
          />

          {/* 1px Hairline Draggable Pane Divider */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t.paneSplitHandleAria}
            aria-valuemin={Math.round(MIN_PANE_SPLIT_RATIO * 100)}
            aria-valuemax={Math.round(MAX_PANE_SPLIT_RATIO * 100)}
            aria-valuenow={paneSplit.leftPercent}
            title={t.paneSplitHandleTitle}
            tabIndex={0}
            data-testid="pane-split-handle"
            data-split-ratio={paneSplit.paneSplitRatio.toFixed(2)}
            onPointerDown={paneSplit.handleSplitPointerDown}
            onDoubleClick={paneSplit.handleSplitDoubleClick}
            onKeyDown={paneSplit.handleSplitKeyDown}
            className={`group relative z-10 -mx-[2px] hidden w-[5px] shrink-0 cursor-col-resize select-none items-center justify-center focus:outline-none lg:flex`}
          >
            <div
              className={`h-full w-px transition-colors ${
                paneSplit.isDraggingSplit
                  ? 'bg-[var(--tp-text-primary)]'
                  : 'bg-[var(--tp-border-hairline)] group-hover:bg-[var(--tp-border-strong)] group-focus-visible:bg-[var(--tp-text-primary)]'
              }`}
            />
          </div>

          {/* Right Column: 1px-Tiled Next Preview + Timer Instrument + Speaker Notes */}
          <div
            data-testid="pane-right"
            className="flex min-w-0 flex-col border-t border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] lg:overflow-hidden lg:border-t-0"
          >
            {/* Top row of right column: Next Slide Preview & Timer Instrument Panel */}
            <div className="grid grid-cols-12 items-stretch border-b border-[var(--tp-border-hairline)]">
              {/* Next Slide Preview (Tightly fitted, zero dead whitespace) */}
              <NextSlidePreviewPanel
                t={t}
                engine={deck.engine}
                deckId={deck.meta.deckId}
                currentPage={deck.currentPage}
                numPages={deck.meta.numPages}
                slideRegion={deck.slideRegion}
                onNavigateToSlide={(page) => dispatchCommand({ type: 'navigate', page }, 'ui')}
              />

              {/* Timer & Pacing Instrument Panel */}
              <TimerPacingPanel
                t={t}
                timerSettingsRef={ui.timerSettingsRef}
                primaryTimerView={timer.primaryTimerView}
                timerClockState={timer.timerClockState}
                timerSnapshot={timer.timerSnapshot}
                nowTick={timer.nowTick}
                timerRunning={timer.timerRunning}
                countdownMinutes={timer.countdownMinutes}
                countdownInputText={timer.countdownInputText}
                lastMinutesWarning={timer.lastMinutesWarning}
                lastMinutesInputText={timer.lastMinutesInputText}
                autoStartTimerOnFirstNav={timer.autoStartTimerOnFirstNav}
                showSlidePacingBar={timer.showSlidePacingBar}
                showCurrentClock={timer.showCurrentClock}
                chimeEnabled={timer.chimeEnabled}
                chimeVolume={timer.chimeVolume}
                lastBellCount={timer.lastBell ? timer.lastBell.count : null}
                timerSettingsOpen={ui.timerSettingsOpen}
                currentSlideTargetSeconds={notes.currentSlideEntry?.targetSeconds}
                onTogglePrimaryTimerView={timer.togglePrimaryTimerView}
                onToggleTimerSettings={() => ui.setTimerSettingsOpen((prev) => !prev)}
                onChangeCountdownInput={timer.setCountdownInputText}
                onCommitDurationInput={timer.commitDurationInput}
                onChangeLastMinutesInput={timer.setLastMinutesInputText}
                onCommitWarningInput={timer.commitWarningInput}
                onChangeAutoStart={timer.handleChangeAutoStart}
                onChangeShowSlidePacingBar={timer.handleChangeShowSlidePacingBar}
                onChangeShowCurrentClock={timer.handleChangeShowCurrentClock}
                onToggleChime={timer.handleToggleChime}
                onRingManual={(count) => timer.ringManual(count)}
                onChangeChimeVolume={timer.handleChangeChimeVolume}
                onToggleTimerRunning={timer.timerRunning ? timer.pauseTimer : timer.startTimer}
                onResetTimer={timer.resetTimer}
              />
            </div>

            {/* Speaker Notes Panel (Slimmed Header & Footer) */}
            <SpeakerNotesPanel
              locale={locale}
              t={t}
              exportMenuRef={ui.exportMenuRef}
              readingTimeBtnRef={ui.readingTimeBtnRef}
              slideTargetInputText={notes.slideTargetInputText}
              isEditingNotes={notes.isEditingNotes}
              draftNoteText={notes.draftNoteText}
              currentSlideMarkdown={notes.currentSlideMarkdown}
              noteFontSizePx={notes.noteFontSizePx}
              exportMenuOpen={ui.exportMenuOpen}
              hasLinkedNotesSource={Boolean(notes.linkedNotesSource)}
              hasRepeatedLabels={notes.hasRepeatedLabels}
              shareNotesByPageLabel={notes.shareNotesByPageLabel}
              resolvedNoteGroupLabel={notes.resolvedNote.group.label}
              resolvedNoteSubIndex={notes.resolvedNote.group.subIndex}
              resolvedNoteSubCount={notes.resolvedNote.group.subCount}
              resolvedNoteInheritedFromPage={notes.resolvedNote.inheritedFromPage}
              currentReadingCjkChars={notes.currentReadingEstimate.cjkChars}
              currentReadingLatinWords={notes.currentReadingEstimate.latinWords}
              currentReadingEstimatedSeconds={notes.currentReadingEstimate.estimatedSeconds}
              readingTimePopoverOpen={ui.readingTimeAnchor !== null}
              onAdjustFontSize={(delta) => void notes.handleAdjustFontSize(delta)}
              onChangeSlideTargetInput={notes.setSlideTargetInputText}
              onCommitSlideTargetInput={(raw) => void notes.commitSlideTargetInput(raw)}
              onOpenNotesEditor={notes.openNotesEditor}
              onSaveNotesEditor={() => void notes.saveNotesEditor()}
              onChangeDraftNoteText={notes.setDraftNoteText}
              onOpenNotesImport={() => ui.setActiveModal('notes-import')}
              onImportEmbeddedNotes={() => void notes.handleImportEmbeddedNotes()}
              onToggleExportMenu={() => ui.setExportMenuOpen((prev) => !prev)}
              onCloseExportMenu={() => ui.setExportMenuOpen(false)}
              onOverwriteLinkedMarkdown={() => void notes.handleOverwriteLinkedMarkdown()}
              onExportNotes={notes.handleExportNotes}
              onChangeShareNotesByPageLabel={notes.handleChangeShareNotesByPageLabel}
              onToggleReadingTimePopover={handleToggleReadingTimePopover}
            />
          </div>
        </div>
      )}

      {/* Slide Grid, Outline, Lazy Modals & Close Guard Modal */}
      <PresenterModals
        t={t}
        activeModal={ui.activeModal}
        helpInitialTab={ui.helpInitialTab}
        meta={deck.meta}
        engine={deck.engine}
        currentPage={deck.currentPage}
        slideRegion={deck.slideRegion}
        qrOverlay={stage.qrOverlay}
        rehearsalReport={timer.rehearsalReport}
        tauriMode={desktop.tauriMode}
        updater={updater}
        typstLive={deck.typstLive}
        closeGuardModalOpen={ui.closeGuardModalOpen}
        onCloseModal={() => ui.setActiveModal('none')}
        onNavigateToSlide={(page) => dispatchCommand({ type: 'navigate', page }, 'ui')}
        onChooseNotesFile={() => void notes.handleChooseNotesFile()}
        onDropNotesFile={(file) => void notes.handleSidecarFile(file)}
        onImportEmbeddedNotes={() => void notes.handleImportEmbeddedNotes()}
        onDownloadText={triggerTextDownload}
        onChangeQrUrl={stage.handleChangeQrUrl}
        onChangeQrLabel={stage.handleChangeQrLabel}
        onToggleQrOnAudience={stage.handleToggleQrOnAudience}
        onApplyActualAsTargets={(targets) => void notes.handleApplyActualAsTargets(targets)}
        onCloseGuardKeepPresenting={() => ui.setCloseGuardModalOpen(false)}
        onCloseGuardForceExit={() => {
          ui.setCloseGuardModalOpen(false);
          desktop.setGuardEnabled(false);
          desktop.handleForceCloseApp();
        }}
      />
    </main>
  );
}
