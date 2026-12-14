import { useEffect, useRef } from 'react';
import type { CurtainMode, PointerTool } from '../../../core/sync/types.ts';
import type { HelpModalTab } from '../HelpModal.tsx';
import { ESCAPE_LAYER_PRIORITY, useEscapeLayer } from './useEscapeLayer.ts';
import type { PresenterCommand, PresenterCommandSource } from './usePresenterController.ts';

export type PresenterModalKind =
  | 'none'
  | 'grid'
  | 'outline'
  | 'help'
  | 'stats'
  | 'notes-import'
  | 'ui-guide'
  | 'qr';

function isEditableActiveElement(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const active = document.activeElement;
  return (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLElement && active.isContentEditable)
  );
}

export interface UsePresenterShortcutsOptions {
  numPages: number | null;
  currentPage: number;
  isEditingNotes: boolean;
  activeModal: PresenterModalKind;
  typstDrawerOpen?: boolean;
  onCloseTypstDrawer?: () => void;
  closeGuardModalOpen?: boolean;
  onCloseCloseGuardModal?: () => void;
  curtainMode: CurtainMode;
  pointerTool: PointerTool;
  zoomMode?: boolean;
  zoomScale?: number;
  dispatchCommand: (cmd: PresenterCommand, source?: PresenterCommandSource) => void;
  onSaveNotesEditor: () => Promise<void> | void;
  onSetActiveModal: React.Dispatch<React.SetStateAction<PresenterModalKind>>;
  onSetHelpInitialTab: (tab: HelpModalTab) => void;
  onOpenNotesEditor: () => void;
}

export function usePresenterShortcuts({
  numPages,
  currentPage,
  isEditingNotes,
  activeModal,
  typstDrawerOpen = false,
  onCloseTypstDrawer,
  closeGuardModalOpen = false,
  onCloseCloseGuardModal,
  curtainMode,
  pointerTool,
  zoomMode = false,
  zoomScale = 1,
  dispatchCommand,
  onSaveNotesEditor,
  onSetActiveModal,
  onSetHelpInitialTab,
  onOpenNotesEditor,
}: UsePresenterShortcutsOptions): void {
  const digitBufferRef = useRef<string>('');
  const digitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (digitTimeoutRef.current) {
        clearTimeout(digitTimeoutRef.current);
      }
    };
  }, []);

  useEscapeLayer(
    ESCAPE_LAYER_PRIORITY.CLOSE_GUARD,
    Boolean(closeGuardModalOpen && onCloseCloseGuardModal),
    () => {
      onCloseCloseGuardModal?.();
    },
  );

  useEscapeLayer(
    ESCAPE_LAYER_PRIORITY.DRAWER,
    Boolean(typstDrawerOpen && onCloseTypstDrawer),
    () => {
      onCloseTypstDrawer?.();
    },
  );

  useEscapeLayer(ESCAPE_LAYER_PRIORITY.MODAL, activeModal !== 'none', () => {
    onSetActiveModal('none');
  });

  useEscapeLayer(ESCAPE_LAYER_PRIORITY.INLINE_EDITOR, isEditingNotes, () => {
    void onSaveNotesEditor();
  });

  useEscapeLayer(
    ESCAPE_LAYER_PRIORITY.STAGE_OVERLAY,
    curtainMode !== 'none' || pointerTool !== 'none' || zoomMode || zoomScale > 1.001,
    () => {
      if (isEditableActiveElement()) {
        return false;
      }
      dispatchCommand({ type: 'clearStageOverlay' }, 'shortcut');
    },
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) {
        return;
      }

      const active = document.activeElement;
      const inEditable = isEditableActiveElement();

      if (inEditable || isEditingNotes) {
        return;
      }

      if (active instanceof HTMLElement && active.getAttribute('role') === 'separator') {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (closeGuardModalOpen || typstDrawerOpen) {
        return;
      }

      // When a modal is open, allow modal toggle/switch shortcuts and block background navigation/stage actions
      if (activeModal !== 'none') {
        const lower = e.key.toLowerCase();
        const allowModalSwitch =
          lower === 'g' ||
          lower === 'o' ||
          lower === 'q' ||
          lower === 'r' ||
          lower === 'i' ||
          e.key === '?';
        if (!allowModalSwitch) {
          return;
        }
      }

      // '0' resets zoom when no multi-digit slide jump is in progress and zoom is active
      if (e.key === '0' && digitBufferRef.current.length === 0 && (zoomMode || zoomScale > 1.001)) {
        e.preventDefault();
        dispatchCommand({ type: 'resetZoom' }, 'shortcut');
        return;
      }

      // Numeric direct slide jump buffer (e.g., '2' then 'Enter')
      if (/^[0-9]$/.test(e.key)) {
        digitBufferRef.current += e.key;
        if (digitTimeoutRef.current) clearTimeout(digitTimeoutRef.current);
        digitTimeoutRef.current = setTimeout(() => {
          digitBufferRef.current = '';
        }, 2000);
        return;
      }

      if (e.key === 'Enter' && digitBufferRef.current.length > 0) {
        e.preventDefault();
        const target = Number.parseInt(digitBufferRef.current, 10);
        digitBufferRef.current = '';
        if (numPages !== null && target >= 1 && target <= numPages) {
          dispatchCommand({ type: 'navigate', page: target }, 'shortcut');
        }
        return;
      }

      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ': {
          e.preventDefault();
          if (numPages !== null && currentPage < numPages) {
            dispatchCommand({ type: 'navigate', page: currentPage + 1 }, 'shortcut');
          }
          break;
        }
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp': {
          e.preventDefault();
          if (numPages !== null && currentPage > 1) {
            dispatchCommand({ type: 'navigate', page: currentPage - 1 }, 'shortcut');
          }
          break;
        }
        case 'Home': {
          e.preventDefault();
          if (numPages !== null && currentPage > 1) {
            dispatchCommand({ type: 'navigate', page: 1 }, 'shortcut');
          }
          break;
        }
        case 'End': {
          e.preventDefault();
          if (numPages !== null && currentPage < numPages) {
            dispatchCommand({ type: 'navigate', page: numPages }, 'shortcut');
          }
          break;
        }
        case 'b':
        case 'B':
        case '.': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleCurtain', mode: 'black' }, 'shortcut');
          break;
        }
        case 'w':
        case 'W': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleCurtain', mode: 'white' }, 'shortcut');
          break;
        }
        case 'f':
        case 'F': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleFreeze' }, 'shortcut');
          break;
        }
        case 'l':
        case 'L': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleTool', tool: 'laser' }, 'shortcut');
          break;
        }
        case 'd':
        case 'D': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleTool', tool: 'pen' }, 'shortcut');
          break;
        }
        case 's':
        case 'S': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleTool', tool: 'spotlight' }, 'shortcut');
          break;
        }
        case 'z':
        case 'Z': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleZoomMode' }, 'shortcut');
          break;
        }
        case 'c':
        case 'C': {
          e.preventDefault();
          dispatchCommand({ type: 'clearInk' }, 'shortcut');
          break;
        }
        case 'h':
        case 'H': {
          e.preventDefault();
          dispatchCommand({ type: 'toggleInkVisibility' }, 'shortcut');
          break;
        }
        case '[':
        case '{':
        case '「':
        case '［': {
          e.preventDefault();
          dispatchCommand({ type: 'adjustSpotlightRadius', delta: -0.04 }, 'shortcut');
          break;
        }
        case ']':
        case '}':
        case '」':
        case '］': {
          e.preventDefault();
          dispatchCommand({ type: 'adjustSpotlightRadius', delta: 0.04 }, 'shortcut');
          break;
        }
        case '+':
        case '=': {
          e.preventDefault();
          dispatchCommand({ type: 'adjustPenSize', delta: 0.004 }, 'shortcut');
          break;
        }
        case '-':
        case '_': {
          e.preventDefault();
          dispatchCommand({ type: 'adjustPenSize', delta: -0.004 }, 'shortcut');
          break;
        }
        case 'g':
        case 'G': {
          e.preventDefault();
          onSetActiveModal((prev) => (prev === 'grid' ? 'none' : 'grid'));
          break;
        }
        case 'o':
        case 'O': {
          e.preventDefault();
          onSetActiveModal((prev) => (prev === 'outline' ? 'none' : 'outline'));
          break;
        }
        case 'r':
        case 'R': {
          e.preventDefault();
          if (numPages !== null) {
            dispatchCommand({ type: 'openStatsModal' }, 'shortcut');
          }
          break;
        }
        case 'e':
        case 'E': {
          e.preventDefault();
          if (numPages !== null) onOpenNotesEditor();
          break;
        }
        case 'q':
        case 'Q': {
          e.preventDefault();
          onSetActiveModal((prev) => (prev === 'qr' ? 'none' : 'qr'));
          break;
        }
        case '?': {
          e.preventDefault();
          onSetHelpInitialTab('shortcuts');
          onSetActiveModal((prev) => (prev === 'help' ? 'none' : 'help'));
          break;
        }
        case 'i':
        case 'I': {
          e.preventDefault();
          onSetActiveModal((prev) => (prev === 'ui-guide' ? 'none' : 'ui-guide'));
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    numPages,
    currentPage,
    isEditingNotes,
    activeModal,
    typstDrawerOpen,
    closeGuardModalOpen,
    zoomMode,
    zoomScale,
    dispatchCommand,
    onSetActiveModal,
    onSetHelpInitialTab,
    onOpenNotesEditor,
  ]);
}
