import type { SyncMessage } from './types.ts';

const HEARTBEAT_INTERVAL_MS = 450;
const HEARTBEAT_REPLY_MIN_INTERVAL_MS = 350;
const PEER_TIMEOUT_MS = 1600;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isValidRole(value: unknown): value is 'presenter' | 'audience' {
  return value === 'presenter' || value === 'audience';
}

function isValidPoint(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const pt = value as Record<string, unknown>;
  return isFiniteNumber(pt.x) && isFiniteNumber(pt.y);
}

function isValidZoom(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const z = value as Record<string, unknown>;
  return isFiniteNumber(z.scale) && z.scale > 0 && isFiniteNumber(z.panX) && isFiniteNumber(z.panY);
}

function isValidQrOverlay(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const ov = value as Record<string, unknown>;
  return (
    typeof ov.visible === 'boolean' &&
    typeof ov.url === 'string' &&
    (ov.label === undefined || typeof ov.label === 'string')
  );
}

function isValidStroke(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const st = value as Record<string, unknown>;
  return (
    typeof st.id === 'string' &&
    isPositiveSafeInt(st.page) &&
    typeof st.color === 'string' &&
    isFiniteNumber(st.width) &&
    Array.isArray(st.points) &&
    st.points.every(isValidPoint)
  );
}

/**
 * Lightweight runtime schema guard for BroadcastChannel messages.
 * Validates required fields per known `msg.type` while tolerating optional/unknown fields
 * for forward compatibility across tabs/versions.
 */
export function isValidSyncMessage(raw: unknown): raw is SyncMessage {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const msg = raw as Record<string, unknown>;
  if (typeof msg.type !== 'string') {
    return false;
  }

  switch (msg.type) {
    case 'HELLO':
    case 'BYE':
    case 'HEARTBEAT':
      return (
        isValidRole(msg.role) &&
        typeof msg.clientId === 'string' &&
        msg.clientId.length > 0 &&
        isFiniteNumber(msg.ts)
      );
    case 'DECK_READY':
      return (
        typeof msg.deckId === 'string' &&
        typeof msg.fileName === 'string' &&
        isFiniteNumber(msg.byteLength) &&
        msg.byteLength >= 0
      );
    case 'STATE_SNAPSHOT':
      return (
        (msg.deckId === null || typeof msg.deckId === 'string') &&
        (msg.fileName === null || typeof msg.fileName === 'string') &&
        isFiniteNumber(msg.currentPage) &&
        isFiniteNumber(msg.totalPages) &&
        typeof msg.cropMode === 'string' &&
        typeof msg.swapSplitHalves === 'boolean' &&
        typeof msg.curtainMode === 'string' &&
        typeof msg.frozen === 'boolean' &&
        Array.isArray(msg.strokesForPage) &&
        msg.strokesForPage.every(isValidStroke) &&
        typeof msg.inkVisible === 'boolean' &&
        typeof msg.pointerTool === 'string' &&
        (msg.laserPoint === null || isValidPoint(msg.laserPoint)) &&
        (msg.spotlightPoint === null || isValidPoint(msg.spotlightPoint)) &&
        isFiniteNumber(msg.spotlightRadius) &&
        (msg.zoomState === undefined || isValidZoom(msg.zoomState)) &&
        (msg.qrOverlay === undefined || isValidQrOverlay(msg.qrOverlay))
      );
    case 'NAVIGATE':
      return isPositiveSafeInt(msg.page);
    case 'REQUEST_NAVIGATE':
      return msg.delta === -1 || msg.delta === 1;
    case 'REQUEST_ACTION':
      return (
        msg.action === 'first' ||
        msg.action === 'last' ||
        msg.action === 'toggle-blackout' ||
        msg.action === 'toggle-whiteout'
      );
    case 'CROP_MODE':
      return typeof msg.cropMode === 'string' && typeof msg.swapSplitHalves === 'boolean';
    case 'CURTAIN':
      return msg.mode === 'none' || msg.mode === 'black' || msg.mode === 'white';
    case 'FREEZE':
      return typeof msg.frozen === 'boolean';
    case 'LASER_MOVE':
      return typeof msg.active === 'boolean' && (msg.point === null || isValidPoint(msg.point));
    case 'SPOTLIGHT_MOVE':
      return (
        typeof msg.active === 'boolean' &&
        (msg.point === null || isValidPoint(msg.point)) &&
        isFiniteNumber(msg.radius)
      );
    case 'ZOOM_STATE':
      return isValidZoom(msg.zoom);
    case 'QR_OVERLAY':
      return isValidQrOverlay(msg.overlay);
    case 'PROGRESS_BAR':
      return typeof msg.visible === 'boolean';
    case 'STROKE_ADD':
    case 'STROKE_UPDATE':
      return isValidStroke(msg.stroke);
    case 'STROKE_UNDO':
    case 'STROKE_CLEAR':
      return isPositiveSafeInt(msg.page);
    case 'INK_VISIBILITY':
      return typeof msg.visible === 'boolean';
    default:
      return false;
  }
}

export class SyncBridge {
  readonly sessionId: string;
  readonly role: 'presenter' | 'audience';
  readonly clientId: string;

  private channel: BroadcastChannel | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly peers = new Map<string, number>();
  private readonly messageListeners = new Set<(msg: SyncMessage) => void>();
  private readonly connectionListeners = new Set<(connected: boolean, count: number) => void>();
  private lastConnectedState = false;
  private lastPeerCount = 0;
  private lastHeartbeatSentAt = -Infinity;

  constructor(sessionId: string, role: 'presenter' | 'audience') {
    this.sessionId = sessionId;
    this.role = role;
    this.clientId = `${role}-${Math.random().toString(36).slice(2, 10)}`;
  }

  start(): void {
    if (this.channel) return;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(`typst-presenter-sync-${this.sessionId}`);
        this.channel.onmessage = (event: MessageEvent<unknown>) => {
          const msg = event.data;
          if (!isValidSyncMessage(msg)) return;
          this.handleIncoming(msg);
        };
      } catch {
        this.channel = null;
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.handleUnload);
      window.addEventListener('pagehide', this.handleUnload);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    const now = Date.now();
    this.lastHeartbeatSentAt = now;
    this.post({
      type: 'HELLO',
      role: this.role,
      clientId: this.clientId,
      ts: now,
    });

    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
      this.pruneStalePeers();
    }, HEARTBEAT_INTERVAL_MS);
  }

  private sendHeartbeat(now = Date.now()): void {
    this.lastHeartbeatSentAt = now;
    this.post({
      type: 'HEARTBEAT',
      role: this.role,
      clientId: this.clientId,
      ts: now,
    });
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.sendHeartbeat();
    }
  };

  private readonly handleUnload = (): void => {
    this.post({
      type: 'BYE',
      role: this.role,
      clientId: this.clientId,
      ts: Date.now(),
    });
  };

  private handleIncoming(msg: SyncMessage): void {
    const targetRole = this.role === 'presenter' ? 'audience' : 'presenter';

    if (msg.type === 'HELLO' || msg.type === 'HEARTBEAT') {
      if (msg.role === targetRole) {
        const now = Date.now();
        this.peers.set(msg.clientId, now);
        this.notifyConnectionChange();
        if (
          msg.type === 'HELLO' ||
          now - this.lastHeartbeatSentAt >= HEARTBEAT_REPLY_MIN_INTERVAL_MS
        ) {
          // Reply immediately on HELLO, and rate-limited pong on HEARTBEAT so
          // background-throttled tabs stay steadily connected without flickering.
          this.sendHeartbeat(now);
        }
      }
    } else if (msg.type === 'BYE') {
      if (msg.role === targetRole) {
        this.peers.delete(msg.clientId);
        this.notifyConnectionChange();
      }
    }

    for (const listener of this.messageListeners) {
      listener(msg);
    }
  }

  private pruneStalePeers(): void {
    const now = Date.now();
    let changed = false;
    for (const [id, lastSeen] of this.peers.entries()) {
      if (now - lastSeen > PEER_TIMEOUT_MS) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.notifyConnectionChange();
    }
  }

  private notifyConnectionChange(): void {
    const count = this.peers.size;
    const connected = count > 0;
    if (connected !== this.lastConnectedState || count !== this.lastPeerCount) {
      this.lastConnectedState = connected;
      this.lastPeerCount = count;
      for (const cb of this.connectionListeners) {
        cb(connected, count);
      }
    }
  }

  post(msg: SyncMessage): void {
    if (!this.channel) return;
    try {
      this.channel.postMessage(msg);
    } catch {
      // Ignore postMessage errors if channel closed
    }
  }

  onMessage(cb: (msg: SyncMessage) => void): () => void {
    this.messageListeners.add(cb);
    return () => {
      this.messageListeners.delete(cb);
    };
  }

  onConnectionChange(cb: (connected: boolean, count: number) => void): () => void {
    this.connectionListeners.add(cb);
    cb(this.peers.size > 0, this.peers.size);
    return () => {
      this.connectionListeners.delete(cb);
    };
  }

  isConnected(): boolean {
    return this.peers.size > 0;
  }

  destroy(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.handleUnload);
      window.removeEventListener('pagehide', this.handleUnload);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.handleUnload();
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // Ignore close errors
      }
      this.channel = null;
    }
    this.peers.clear();
    this.lastConnectedState = false;
    this.lastPeerCount = 0;
    this.lastHeartbeatSentAt = -Infinity;
    this.messageListeners.clear();
    this.connectionListeners.clear();
  }
}
