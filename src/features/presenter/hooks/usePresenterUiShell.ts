import { useCallback, useEffect, useRef, useState } from 'react';
import type { HelpModalTab } from '../HelpModal.tsx';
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
    const handleEsc = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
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
    const handleEsc = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setMasterMenuOpen(false);
        setOpenFileMenuOpen(false);
        setTimerSettingsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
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
    const handleEsc = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLaserMenuAnchor(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
    };
  }, [laserMenuAnchor]);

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
