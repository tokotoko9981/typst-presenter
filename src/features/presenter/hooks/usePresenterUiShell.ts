import { useCallback, useEffect, useRef, useState } from 'react';
import type { HelpModalTab } from '../HelpModal.tsx';
import { ESCAPE_LAYER_PRIORITY, useEscapeLayer } from './useEscapeLayer.ts';
import type { PresenterModalKind } from './usePresenterShortcuts.ts';

export interface LaserMenuAnchor {
  top: number;
  left: number;
}

export interface ReadingTimeAnchor {
  top: number;
  left: number;
  triggerTop?: number;
  triggerRight?: number;
}

export function usePresenterUiShell() {
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const masterMenuRef = useRef<HTMLDivElement | null>(null);
  const openFileMenuRef = useRef<HTMLDivElement | null>(null);
  const timerSettingsRef = useRef<HTMLDivElement | null>(null);
  const laserMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const laserPopoverRef = useRef<HTMLDivElement | null>(null);
  const readingTimeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [activeModal, setActiveModal] = useState<PresenterModalKind>('none');
  const [helpInitialTab, setHelpInitialTab] = useState<HelpModalTab>('shortcuts');
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [masterMenuOpen, setMasterMenuOpen] = useState<boolean>(false);
  const [openFileMenuOpen, setOpenFileMenuOpen] = useState<boolean>(false);
  const [timerSettingsOpen, setTimerSettingsOpen] = useState<boolean>(false);
  const [laserMenuAnchor, setLaserMenuAnchor] = useState<LaserMenuAnchor | null>(null);
  const [readingTimeAnchor, setReadingTimeAnchor] = useState<ReadingTimeAnchor | null>(null);
  const [closeGuardModalOpen, setCloseGuardModalOpen] = useState<boolean>(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [popupBlockedUrl, setPopupBlockedUrl] = useState<string | null>(null);

  const closeAllPopovers = useCallback(() => {
    setExportMenuOpen(false);
    setMasterMenuOpen(false);
    setOpenFileMenuOpen(false);
    setTimerSettingsOpen(false);
    setLaserMenuAnchor(null);
    setReadingTimeAnchor(null);
  }, []);

  useEffect(() => {
    if (activeModal !== 'none' || closeGuardModalOpen) {
      closeAllPopovers();
    }
  }, [activeModal, closeGuardModalOpen, closeAllPopovers]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!masterMenuOpen && !openFileMenuOpen && !timerSettingsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (masterMenuOpen && masterMenuRef.current && !masterMenuRef.current.contains(target)) {
        setMasterMenuOpen(false);
      }
      if (
        openFileMenuOpen &&
        openFileMenuRef.current &&
        !openFileMenuRef.current.contains(target)
      ) {
        setOpenFileMenuOpen(false);
      }
      if (
        timerSettingsOpen &&
        timerSettingsRef.current &&
        !timerSettingsRef.current.contains(target)
      ) {
        setTimerSettingsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [masterMenuOpen, openFileMenuOpen, timerSettingsOpen]);

  useEffect(() => {
    if (!infoMessage) return;
    const timer = window.setTimeout(() => {
      setInfoMessage(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [infoMessage]);

  useEffect(() => {
    if (!laserMenuAnchor) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        laserPopoverRef.current?.contains(target) ||
        laserMenuBtnRef.current?.contains(target)
      ) {
        return;
      }
      setLaserMenuAnchor(null);
    };
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [laserMenuAnchor]);

  useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, exportMenuOpen, () => {
    setExportMenuOpen(false);
  });
  useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, masterMenuOpen, () => {
    setMasterMenuOpen(false);
  });
  useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, openFileMenuOpen, () => {
    setOpenFileMenuOpen(false);
  });
  useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, timerSettingsOpen, () => {
    setTimerSettingsOpen(false);
  });
  useEscapeLayer(ESCAPE_LAYER_PRIORITY.POPOVER, laserMenuAnchor !== null, () => {
    setLaserMenuAnchor(null);
  });

  return {
    exportMenuRef,
    masterMenuRef,
    openFileMenuRef,
    timerSettingsRef,
    laserMenuBtnRef,
    laserPopoverRef,
    readingTimeBtnRef,
    activeModal,
    setActiveModal,
    helpInitialTab,
    setHelpInitialTab,
    exportMenuOpen,
    setExportMenuOpen,
    masterMenuOpen,
    setMasterMenuOpen,
    openFileMenuOpen,
    setOpenFileMenuOpen,
    timerSettingsOpen,
    setTimerSettingsOpen,
    laserMenuAnchor,
    setLaserMenuAnchor,
    readingTimeAnchor,
    setReadingTimeAnchor,
    closeGuardModalOpen,
    setCloseGuardModalOpen,
    closeAllPopovers,
    infoMessage,
    setInfoMessage,
    errorMessage,
    setErrorMessage,
    popupBlockedUrl,
    setPopupBlockedUrl,
  };
}
