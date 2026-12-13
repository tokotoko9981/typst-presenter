import { useLayoutEffect, useRef, type MutableRefObject } from 'react';

export const ESCAPE_LAYER_PRIORITY = {
  CLOSE_GUARD: 100,
  POPOVER: 80,
  DRAWER: 60,
  MODAL: 40,
  INLINE_EDITOR: 20,
  STAGE_OVERLAY: 10,
} as const;

export type EscapeLayerHandler = (event: KeyboardEvent) => boolean | void;

interface EscapeLayerEntry {
  id: number;
  priority: number;
  order: number;
  handlerRef: MutableRefObject<EscapeLayerHandler>;
}

const activeLayers: EscapeLayerEntry[] = [];
let nextId = 1;
let nextOrder = 1;
let isListenerAttached = false;

function handleWindowEscapeCapture(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return;
  }
  if (event.key !== 'Escape') {
    return;
  }

  const ordered = [...activeLayers].sort((a, b) => {
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    return b.order - a.order;
  });

  for (const layer of ordered) {
    const result = layer.handlerRef.current(event);
    if (result === false) {
      continue;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
}

function attachWindowListener(): void {
  if (isListenerAttached || typeof window === 'undefined') {
    return;
  }
  window.addEventListener('keydown', handleWindowEscapeCapture, true);
  isListenerAttached = true;
}

function detachWindowListener(): void {
  if (!isListenerAttached || typeof window === 'undefined') {
    return;
  }
  window.removeEventListener('keydown', handleWindowEscapeCapture, true);
  isListenerAttached = false;
}

function registerEscapeLayer(
  priority: number,
  handlerRef: MutableRefObject<EscapeLayerHandler>,
): number {
  const id = nextId++;
  const order = nextOrder++;
  activeLayers.push({ id, priority, order, handlerRef });
  if (activeLayers.length === 1) {
    attachWindowListener();
  }
  return id;
}

function unregisterEscapeLayer(id: number): void {
  const idx = activeLayers.findIndex((entry) => entry.id === id);
  if (idx !== -1) {
    activeLayers.splice(idx, 1);
  }
  if (activeLayers.length === 0) {
    detachWindowListener();
  }
}

/**
 * Registers an Escape key handler in the centralized capture-phase layer stack.
 * Higher `priority` runs first; equal priorities run in LIFO registration order.
 * Returning `false` from `handler` passes the Escape event to the next lower layer.
 */
export function useEscapeLayer(
  priority: number,
  enabled: boolean,
  handler: EscapeLayerHandler,
): void {
  const handlerRef = useRef<EscapeLayerHandler>(handler);

  useLayoutEffect(() => {
    handlerRef.current = handler;
  });

  useLayoutEffect(() => {
    if (!enabled) {
      return;
    }
    const id = registerEscapeLayer(priority, handlerRef);
    return () => {
      unregisterEscapeLayer(id);
    };
  }, [priority, enabled]);
}

/**
 * Clears all registered Escape layers and detaches the global listener (for tests).
 */
export function resetEscapeLayersForTest(): void {
  activeLayers.length = 0;
  nextOrder = 1;
  detachWindowListener();
}

/**
 * Returns the number of currently active Escape layers (for tests).
 */
export function getActiveEscapeLayerCountForTest(): number {
  return activeLayers.length;
}
