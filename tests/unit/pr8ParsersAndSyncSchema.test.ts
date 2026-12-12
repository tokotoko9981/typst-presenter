import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyNotesBundle,
  exportNotesToMarkdown,
  parseJsonOrPdfpcSidecar,
  parseMarkdownSidecar,
} from '../../src/core/notes/NotesManager.ts';
import { parseNotesAttachments } from '../../src/core/pdf/extractors.ts';
import { SyncBridge, isValidSyncMessage } from '../../src/core/sync/SyncBridge.ts';
import type { SyncMessage } from '../../src/core/sync/types.ts';

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('PR-8 Pillar 3: Parser unification, code-fence protection, frontmatter escaping & SyncBridge schema', () => {
  it('ignores <!-- slide: N --> and <!-- target: N --> inside Markdown fenced code blocks (``` and ~~~)', async () => {
    const md = [
      '<!-- slide: 1 -->',
      '<!-- target: 90 -->',
      'Intro note before fence.',
      '```markdown',
      '<!-- slide: 2 -->',
      '<!-- target: 999 -->',
      'Example syntax inside backtick fence',
      '```',
      '~~~html',
      '<!-- slide: 3 -->',
      '<!-- target: 888 -->',
      'Example inside tilde fence',
      '~~~',
      '',
      '---',
      '',
      '<!-- slide: 2 -->',
      'Real slide 2 note.',
    ].join('\n');

    const sidecar = parseMarkdownSidecar(md);
    expect(Object.keys(sidecar.slides).map(Number)).toEqual([1, 2]);
    expect(sidecar.slides[1]?.targetSeconds).toBe(90);
    expect(sidecar.slides[1]?.markdown).toContain('<!-- slide: 2 -->');
    expect(sidecar.slides[1]?.markdown).toContain('<!-- target: 999 -->');
    expect(sidecar.slides[1]?.markdown).toContain('<!-- slide: 3 -->');
    expect(sidecar.slides[2]?.markdown).toBe('Real slide 2 note.');
    expect(sidecar.slides[3]).toBeUndefined();

    // Embedded PDF attachment parser must behave identically
    const embedded = await parseNotesAttachments({
      getAttachments: async () => ({
        'notes.md': { filename: 'notes.md', content: encodeUtf8(md) },
      }),
    });
    expect(Object.keys(embedded.notes).map(Number)).toEqual([1, 2]);
    expect(embedded.targets?.[1]).toBe(90);
    expect(embedded.notes[1]).toContain('<!-- slide: 2 -->');
    expect(embedded.notes[2]).toBe('Real slide 2 note.');
  });

  it('safely escapes qrLabel (newlines, ---, quotes) and rounds targetSeconds to positive integers on Markdown export round-trip', () => {
    const bundle = createEmptyNotesBundle('deck-rt', 'rt.pdf');
    bundle.qrUrl = 'https://example.com/slides';
    bundle.qrLabel = 'Line 1\n---\n"Quoted" \\ Backslash';
    bundle.endTimeHHMM = '15:30';
    bundle.slides[1] = {
      markdown: 'Slide 1 content',
      targetSeconds: 45.7,
      updatedAt: 1,
      source: 'manual',
    };

    const exported = exportNotesToMarkdown(bundle, 1);
    expect(exported).toContain('<!-- target: 46 -->');
    // Frontmatter must not be prematurely terminated by raw --- inside qrLabel
    const reparsed = parseMarkdownSidecar(exported);
    expect(reparsed.qrUrl).toBe('https://example.com/slides');
    expect(reparsed.qrLabel).toBe('Line 1\n---\n"Quoted" \\ Backslash');
    expect(reparsed.endTimeHHMM).toBe('15:30');
    expect(reparsed.slides[1]?.targetSeconds).toBe(46);
    expect(reparsed.slides[1]?.markdown).toBe('Slide 1 content');
  });

  it('separates strict sidecar mode from lenient PDF attachment mode and fixes .pdfpc attachment endTime extraction', async () => {
    // Strict sidecar throws on invalid JSON, arrays, and non-notes objects
    expect(() => parseJsonOrPdfpcSidecar('{bad json', 'notes.json')).toThrow(/Invalid JSON/);
    expect(() => parseJsonOrPdfpcSidecar('["a","b"]', 'notes.json')).toThrow(/expected JSON object/);
    expect(() => parseJsonOrPdfpcSidecar('{"foo":"bar"}', 'notes.json')).toThrow(
      /Invalid notes JSON format/,
    );

    // .pdfpc attachment with endTime + invalid page indices (0, negative, unsafe huge int)
    const pdfpcJson = JSON.stringify({
      pdfpcFormat: 2,
      duration: 20,
      lastMinutes: 4,
      noteFontSize: 18,
      endTime: '17:45',
      pages: [
        { idx: 0, note: 'First slide note' },
        { idx: -1, note: 'Should be ignored' },
        { idx: Number.MAX_SAFE_INTEGER, note: 'Overflow idx + 1 ignored' },
      ],
    });

    const sidecarPdfpc = parseJsonOrPdfpcSidecar(pdfpcJson, 'talk.pdfpc');
    expect(sidecarPdfpc.durationMinutes).toBe(20);
    expect(sidecarPdfpc.endTimeHHMM).toBe('17:45');
    expect(Object.keys(sidecarPdfpc.slides).map(Number)).toEqual([1]);

    // Lenient PDF attachment skips broken JSON, extracts .pdfpc endTime, Presio, and array slides
    const embedded = await parseNotesAttachments({
      getAttachments: async () => ({
        'broken.json': { filename: 'broken.json', content: encodeUtf8('{invalid') },
        'talk.pdfpc': { filename: 'talk.pdfpc', content: encodeUtf8(pdfpcJson) },
        'notes-slide-2.json': {
          filename: 'notes-slide-2.json',
          content: encodeUtf8(JSON.stringify({ note: 'Presio slide 2', target: 75 })),
        },
        'array-slides.json': {
          filename: 'array-slides.json',
          content: encodeUtf8(
            JSON.stringify({
              slides: [
                { page: 3, markdown: 'Array slide 3', targetSeconds: 30 },
                { page: 0, markdown: 'Invalid page 0' },
                { page: Infinity, markdown: 'Invalid Infinity' },
              ],
            }),
          ),
        },
      }),
    });

    expect(embedded.pdfpcConfig?.endTimeHHMM).toBe('17:45');
    expect(embedded.pdfpcConfig?.durationMinutes).toBe(20);
    expect(embedded.notes[1]).toBe('First slide note');
    expect(embedded.notes[2]).toBe('Presio slide 2');
    expect(embedded.targets?.[2]).toBe(75);
    expect(embedded.notes[3]).toBe('Array slide 3');
    expect(embedded.targets?.[3]).toBe(30);
    expect(embedded.notes[0]).toBeUndefined();
  });

  it('validates SyncBridge runtime message schema (allowing optional/unknown fields) and deduplicates HEARTBEAT connection notifications', () => {
    // Valid messages (including unknown forward-compatible field)
    expect(
      isValidSyncMessage({
        type: 'NAVIGATE',
        page: 3,
        futureExtraField: 'ok',
      }),
    ).toBe(true);
    expect(
      isValidSyncMessage({
        type: 'HEARTBEAT',
        role: 'audience',
        clientId: 'aud-1',
        ts: Date.now(),
      }),
    ).toBe(true);

    // Invalid messages rejected
    expect(isValidSyncMessage(null)).toBe(false);
    expect(isValidSyncMessage({ type: 'UNKNOWN_FUTURE_TYPE' })).toBe(false);
    expect(isValidSyncMessage({ type: 'NAVIGATE', page: 0 })).toBe(false);
    expect(isValidSyncMessage({ type: 'NAVIGATE', page: Number.NaN })).toBe(false);
    expect(isValidSyncMessage({ type: 'CURTAIN', mode: 'red' })).toBe(false);
    expect(isValidSyncMessage({ type: 'ZOOM_STATE', zoom: { scale: '2', panX: 0, panY: 0 } })).toBe(
      false,
    );

    // Deduplicate notifyConnectionChange on repeated HEARTBEATs
    const channels: Array<{
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null;
      postMessage: (data: unknown) => void;
      close: () => void;
    }> = [];

    class MockBroadcastChannel {
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        channels.push(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name) {
            ch.onmessage?.({ data } as MessageEvent);
          }
        }
      }
      close() {
        const idx = channels.indexOf(this);
        if (idx >= 0) channels.splice(idx, 1);
      }
    }

    const origBC = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: MockBroadcastChannel,
    });

    try {
      const bridge = new SyncBridge('sess-pr8', 'presenter');
      const connSpy = vi.fn();
      const msgSpy = vi.fn();
      bridge.onConnectionChange(connSpy);
      bridge.onMessage(msgSpy);
      bridge.start();

      // Initial call: (false, 0)
      expect(connSpy).toHaveBeenCalledTimes(1);
      expect(connSpy).toHaveBeenLastCalledWith(false, 0);

      const peerCh = new MockBroadcastChannel('typst-presenter-sync-sess-pr8');

      // Malformed message is dropped before reaching listeners
      peerCh.postMessage({ type: 'NAVIGATE', page: -5 });
      expect(msgSpy).not.toHaveBeenCalled();

      // First HEARTBEAT transitions to (true, 1)
      const hb: SyncMessage = {
        type: 'HEARTBEAT',
        role: 'audience',
        clientId: 'aud-peer-1',
        ts: Date.now(),
      };
      peerCh.postMessage(hb);
      expect(connSpy).toHaveBeenCalledTimes(2);
      expect(connSpy).toHaveBeenLastCalledWith(true, 1);

      // Repeated HEARTBEATs from same peer must NOT re-fire connection listeners
      peerCh.postMessage({ ...hb, ts: Date.now() + 450 });
      peerCh.postMessage({ ...hb, ts: Date.now() + 900 });
      expect(connSpy).toHaveBeenCalledTimes(2);

      // Second distinct peer transitions count to (true, 2)
      peerCh.postMessage({ ...hb, clientId: 'aud-peer-2' });
      expect(connSpy).toHaveBeenCalledTimes(3);
      expect(connSpy).toHaveBeenLastCalledWith(true, 2);

      // BYE reduces count to (true, 1)
      peerCh.postMessage({
        type: 'BYE',
        role: 'audience',
        clientId: 'aud-peer-2',
        ts: Date.now(),
      });
      expect(connSpy).toHaveBeenCalledTimes(4);
      expect(connSpy).toHaveBeenLastCalledWith(true, 1);

      peerCh.close();
      bridge.destroy();
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: origBC,
      });
    }
  });
});
