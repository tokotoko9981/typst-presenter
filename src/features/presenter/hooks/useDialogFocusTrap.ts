import { useEffect, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
  '[contenteditable=""]',
].join(', ');

function isVisibleAndFocusable(el: HTMLElement, container: HTMLElement): boolean {
  if (el.getAttribute('tabindex') === '-1') {
    return false;
  }
  if ('disabled' in el && (el as HTMLButtonElement).disabled) {
    return false;
  }

  let current: HTMLElement | null = el;
  while (current && current !== container) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return false;
    }

    const parent: HTMLElement | null = current.parentElement;
    if (
      parent &&
      parent.tagName === 'DETAILS' &&
      !(parent as HTMLDetailsElement).open &&
      current.tagName !== 'SUMMARY'
    ) {
      return false;
    }

    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }

    current = parent;
  }

  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => isVisibleAndFocusable(el, container));
}

const activeTrapStack: HTMLElement[] = [];

function pushActiveTrap(container: HTMLElement): void {
  const existingIdx = activeTrapStack.indexOf(container);
  if (existingIdx !== -1) {
    activeTrapStack.splice(existingIdx, 1);
  }
  activeTrapStack.push(container);
}

function removeActiveTrap(container: HTMLElement): void {
  const idx = activeTrapStack.indexOf(container);
  if (idx !== -1) {
    activeTrapStack.splice(idx, 1);
  }
}

function canRestoreFocus(el: HTMLElement | null): el is HTMLElement {
  if (!el || typeof document === 'undefined' || !document.contains(el)) {
    return false;
  }
  if ('disabled' in el && (el as HTMLButtonElement).disabled) {
    return false;
  }
  return typeof el.focus === 'function';
}

export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
): void {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    pushActiveTrap(container);

    const activeOnOpen =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousFocus =
      activeOnOpen && !container.contains(activeOnOpen) ? activeOnOpen : null;

    if (!container.hasAttribute('tabindex')) {
      container.setAttribute('tabindex', '-1');
    }

    if (!activeOnOpen || !container.contains(activeOnOpen)) {
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0]!.focus();
      } else {
        container.focus();
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') {
        return;
      }

      const currentContainer = containerRef.current;
      if (!currentContainer || activeTrapStack[activeTrapStack.length - 1] !== currentContainer) {
        return;
      }

      const focusables = getFocusableElements(currentContainer);
      if (focusables.length === 0) {
        e.preventDefault();
        currentContainer.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      if (e.shiftKey) {
        if (
          !active ||
          !currentContainer.contains(active) ||
          active === first ||
          active === currentContainer
        ) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !currentContainer.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      removeActiveTrap(container);
      document.removeEventListener('keydown', handleKeyDown);
      if (canRestoreFocus(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [containerRef, isOpen]);
}
