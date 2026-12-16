import { describe, expect, it } from 'vitest';
import {
  createEmptyNotesBundle,
  exportNotesToPdfpc,
  parseJsonOrPdfpcSidecar,
  parseMarkdownSidecar,
} from '../../src/core/notes/NotesManager.ts';
import { isValidSyncMessage } from '../../src/core/sync/SyncBridge.ts';

describe('PR-3: Notes parser & pdfpc export boundaries', () => {
  it('does not swallow slide 1 when plain Markdown starts with --- without YAML keys', () => {
    const md = ['---', 'Slide 1 talking points', '---', 'Slide 2 talking points'].join('\n');
    const parsed = parseMarkdownSidecar(md);
    // Leading --- creates an empty leading part before the first HR, and slide 1/2 content is preserved
    const allTexts = Object.values(parsed.slides).map((s) => s.markdown);
    expect(allTexts).toContain('Slide 1 talking points');
    expect(allTexts).toContain('Slide 2 talking points');
  });

  it('rejects corrupted JSON where slides is not an object or array in strict mode', () => {
    expect(() => parseJsonOrPdfpcSidecar(JSON.stringify({ slides: 'corrupt' }), 'bad.json')).toThrow(
      /slides/i,
    );
    expect(() => parseJsonOrPdfpcSidecar(JSON.stringify({ slides: null }), 'null.json')).toThrow(
      /slides/i,
    );
    expect(() => parseJsonOrPdfpcSidecar(JSON.stringify({ slides: 123 }), 'num.json')).toThrow(
      /slides/i,
    );
  });

  it('guards non-finite globalTargetSeconds in exportNotesToPdfpc', () => {
    const bundle = createEmptyNotesBundle('deck-1', 'slides.pdf');
    bundle.globalTargetSeconds = Number.NaN;
    bundle.lastMinutesWarning = Number.NaN;
    const pdfpc = JSON.parse(exportNotesToPdfpc(bundle, 2));
    expect(Number.isFinite(pdfpc.duration)).toBe(true);
    expect(pdfpc.duration).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(pdfpc.lastMinutes)).toBe(true);
  });
});

describe('PR-3: SyncBridge strict payload validation', () => {
  it('rejects malformed stroke points, invalid qrOverlay.label, and non-positive zoom scale', () => {
    expect(
      isValidSyncMessage({
        type: 'STROKE_ADD',
        stroke: { id: 's1', page: 1, color: '#f00', width: 0.01, points: [{ x: Number.NaN, y: 0.5 }] },
      }),
    ).toBe(false);

    expect(
      isValidSyncMessage({
        type: 'QR_OVERLAY',
        overlay: { visible: true, url: 'https://example.com', label: 12345 },
      }),
    ).toBe(false);

    expect(
      isValidSyncMessage({
        type: 'ZOOM_STATE',
        zoom: { scale: 0, panX: 0, panY: 0 },
      }),
    ).toBe(false);

    expect(
      isValidSyncMessage({
        type: 'STATE_SNAPSHOT',
        deckId: 'd1',
        fileName: 'a.pdf',
        currentPage: 1,
        totalPages: 5,
        cropMode: 'full',
        swapSplitHalves: false,
        curtainMode: 'none',
        frozen: false,
        strokesForPage: [{ id: 'bad', page: 0, color: '#fff', width: 1, points: [] }],
        inkVisible: true,
        pointerTool: 'none',
        laserPoint: null,
        spotlightPoint: null,
        spotlightRadius: 0.15,
      }),
    ).toBe(false);
  });
});
