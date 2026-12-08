import fs from 'node:fs';
import path from 'node:path';
import { createRef } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/core/i18n/I18nContext.tsx';
import { TRANSLATIONS } from '../../src/core/i18n/translations.ts';
import {
  createEmptyNotesBundle,
  exportNotesToMarkdown,
  mergeHotReloadNotesBundle,
  parseJsonOrPdfpcSidecar,
  parseMarkdownSidecar,
} from '../../src/core/notes/NotesManager.ts';
import { parseNotesAttachments } from '../../src/core/pdf/extractors.ts';
import { isValidQrUrl, MAX_QR_URL_LENGTH, sanitizeQrUrl } from '../../src/core/qr/qrUrl.ts';
import { AudienceView } from '../../src/features/audience/AudienceView.tsx';
import { QrOverlayModal } from '../../src/features/presenter/components/QrOverlayModal.tsx';
import {
  SpeakerNotesPanel,
  type SpeakerNotesPanelProps,
} from '../../src/features/presenter/components/SpeakerNotesPanel.tsx';

function renderNotesPanel(markdown: string) {
  const props: SpeakerNotesPanelProps = {
    locale: 'en',
    t: TRANSLATIONS.en,
    exportMenuRef: createRef<HTMLDivElement>(),
    readingTimeBtnRef: createRef<HTMLButtonElement>(),
    slideTargetInputText: '',
    isEditingNotes: false,
    draftNoteText: '',
    currentSlideMarkdown: markdown,
    noteFontSizePx: 16,
    exportMenuOpen: false,
    hasLinkedNotesSource: false,
    hasRepeatedLabels: false,
    shareNotesByPageLabel: true,
    resolvedNoteGroupLabel: '1',
    resolvedNoteSubIndex: 1,
    resolvedNoteSubCount: 1,
    resolvedNoteInheritedFromPage: null,
    currentReadingCjkChars: 0,
    currentReadingLatinWords: 5,
    currentReadingEstimatedSeconds: 2,
    readingTimePopoverOpen: false,
    onAdjustFontSize: vi.fn(),
    onChangeSlideTargetInput: vi.fn(),
    onCommitSlideTargetInput: vi.fn(),
    onOpenNotesEditor: vi.fn(),
    onSaveNotesEditor: vi.fn(),
    onChangeDraftNoteText: vi.fn(),
    onOpenNotesImport: vi.fn(),
    onImportEmbeddedNotes: vi.fn(),
    onToggleExportMenu: vi.fn(),
    onCloseExportMenu: vi.fn(),
    onOverwriteLinkedMarkdown: vi.fn(),
    onExportNotes: vi.fn(),
    onChangeShareNotesByPageLabel: vi.fn(),
    onToggleReadingTimePopover: vi.fn(),
  };

  return render(<SpeakerNotesPanel {...props} />);
}

describe('[P0-05 & M-04] Frontend Web Security Hardening', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('[P0-05] Theme initialization script externalization', () => {
    it('loads external ./theme-init.js from index.html without inline script blocks', () => {
      const rootDir = process.cwd();
      const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
      const themeInitPath = path.join(rootDir, 'public', 'theme-init.js');

      expect(fs.existsSync(themeInitPath)).toBe(true);
      expect(indexHtml).toContain('<script src="./theme-init.js"></script>');
      // Every <script ...> tag in index.html must carry a src attribute (no inline script)
      const scriptTags = indexHtml.match(/<script\b[^>]*>/gi) ?? [];
      expect(scriptTags.length).toBeGreaterThanOrEqual(2);
      for (const tag of scriptTags) {
        expect(tag).toMatch(/\bsrc=/i);
      }
    });
  });

  describe('[M-04] qrUrl scheme and length validation', () => {
    it('accepts http/https URLs up to 2048 chars and rejects dangerous schemes or oversized URLs', () => {
      expect(sanitizeQrUrl('https://typst.app/docs')).toBe('https://typst.app/docs');
      expect(sanitizeQrUrl('  http://example.com/qna?id=1#top  ')).toBe(
        'http://example.com/qna?id=1#top',
      );
      expect(isValidQrUrl('HTTPS://EXAMPLE.COM/path')).toBe(true);

      const exactLimitUrl = 'https://example.com/' + 'a'.repeat(MAX_QR_URL_LENGTH - 20);
      expect(exactLimitUrl.length).toBe(MAX_QR_URL_LENGTH);
      expect(sanitizeQrUrl(exactLimitUrl)).toBe(exactLimitUrl);

      const overLimitUrl = exactLimitUrl + 'x';
      expect(overLimitUrl.length).toBe(MAX_QR_URL_LENGTH + 1);
      expect(sanitizeQrUrl(overLimitUrl)).toBeNull();

      expect(sanitizeQrUrl('javascript:alert(1)')).toBeNull();
      expect(sanitizeQrUrl('JAVASCRIPT:alert(1)')).toBeNull();
      expect(sanitizeQrUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
      expect(sanitizeQrUrl('file:///etc/passwd')).toBeNull();
      expect(sanitizeQrUrl('ftp://example.com/archive.zip')).toBeNull();
      expect(sanitizeQrUrl('https://example.com/line1\nline2')).toBeNull();
      expect(sanitizeQrUrl('')).toBeNull();
      expect(sanitizeQrUrl('   ')).toBeNull();
      expect(sanitizeQrUrl('not a url')).toBeNull();
    });

    it('rejects unsafe qrUrl across PDF attachment extractors and NotesManager import/merge/export', async () => {
      const encoder = new TextEncoder();
      const extractedBad = await parseNotesAttachments({
        getAttachments: async () => ({
          'notes.md': {
            filename: 'notes.md',
            content: encoder.encode(
              '---\nqrUrl: "javascript:alert(1)"\n---\n\n<!-- slide: 1 -->\nHello\n',
            ),
          },
          'meta.json': {
            filename: 'meta.json',
            content: encoder.encode(
              JSON.stringify({
                qrUrl: 'file:///etc/passwd',
                slides: { '1': 'Note' },
              }),
            ),
          },
        }),
      });
      expect(extractedBad.pdfpcConfig?.qrUrl).toBeUndefined();

      const parsedMdBad = parseMarkdownSidecar(
        '---\nqrUrl: "data:text/html,xss"\n---\n\n<!-- slide: 1 -->\nHi\n',
      );
      expect(parsedMdBad.qrUrl).toBeUndefined();

      const parsedJsonBad = parseJsonOrPdfpcSidecar(
        JSON.stringify({
          version: 1,
          qrUrl: 'javascript:void(0)',
          slides: { '1': 'Hi' },
        }),
        'notes.json',
      );
      expect(parsedJsonBad.qrUrl).toBeUndefined();

      const emptyBad = createEmptyNotesBundle('d1', 'deck.pdf', undefined, {
        qrUrl: 'javascript:alert(1)',
      });
      expect(emptyBad.qrUrl).toBeUndefined();

      const mergedBad = mergeHotReloadNotesBundle(
        {
          version: 1,
          deckId: 'd1',
          fileName: 'deck.pdf',
          globalTargetSeconds: 900,
          lastMinutesWarning: 3,
          noteFontSizePx: 16,
          qrUrl: 'file:///tmp/evil',
          slides: {},
        },
        {
          deckId: 'd2',
          fileName: 'deck.pdf',
          numPages: 1,
          extractedPdfpcConfig: { qrUrl: 'data:text/plain,bad' },
        },
      );
      expect(mergedBad.qrUrl).toBeUndefined();

      const exportedBad = exportNotesToMarkdown(
        {
          version: 1,
          deckId: 'd1',
          fileName: 'deck.pdf',
          globalTargetSeconds: 900,
          lastMinutesWarning: 3,
          noteFontSizePx: 16,
          qrUrl: 'javascript:alert(1)',
          slides: { 1: { markdown: 'Hello', updatedAt: 1, source: 'manual' } },
        },
        1,
      );
      expect(exportedBad).not.toContain('qrUrl');
    });
  });

  describe('[M-04] SpeakerNotesPanel Markdown hardening', () => {
    it('blocks external/data images and enforces target="_blank" rel="noopener noreferrer" with safe schemes on links', () => {
      const md = [
        '![External Tracker](https://evil.example/pixel.png)',
        '![](http://evil.example/unlabeled.jpg)',
        '![Data Image](data:image/svg+xml,<svg/>)',
        '[Safe HTTPS](https://typst.app)',
        '[Safe HTTP](http://example.com/slides)',
        '[Safe Mail](mailto:speaker@example.com)',
        '[Bad JS](javascript:alert(1))',
        '[Bad Data](data:text/html,<script>alert(1)</script>)',
        '[Bad File](file:///etc/passwd)',
      ].join('\n\n');

      const { container } = renderNotesPanel(md);
      const notesContent = screen.getByTestId('notes-content');

      // No <img> elements should be rendered at all
      expect(container.querySelectorAll('img').length).toBe(0);
      expect(notesContent.textContent).toContain('[External Tracker]');

      // Safe links get target="_blank" and rel="noopener noreferrer"
      const httpsLink = screen.getByRole('link', { name: 'Safe HTTPS' });
      expect(httpsLink.getAttribute('href')).toBe('https://typst.app');
      expect(httpsLink.getAttribute('target')).toBe('_blank');
      expect(httpsLink.getAttribute('rel')).toBe('noopener noreferrer');

      const httpLink = screen.getByRole('link', { name: 'Safe HTTP' });
      expect(httpLink.getAttribute('href')).toBe('http://example.com/slides');
      expect(httpLink.getAttribute('target')).toBe('_blank');
      expect(httpLink.getAttribute('rel')).toBe('noopener noreferrer');

      const mailLink = screen.getByRole('link', { name: 'Safe Mail' });
      expect(mailLink.getAttribute('href')).toBe('mailto:speaker@example.com');
      expect(mailLink.getAttribute('target')).toBe('_blank');
      expect(mailLink.getAttribute('rel')).toBe('noopener noreferrer');

      // Unsafe links must not be rendered as clickable anchors
      expect(screen.queryByRole('link', { name: 'Bad JS' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Bad Data' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Bad File' })).toBeNull();
      expect(notesContent.textContent).toContain('Bad JS');
    });
  });

  describe('[M-04] QrOverlayModal & AudienceView React <svg> rendering without dangerouslySetInnerHTML', () => {
    it('does not use dangerouslySetInnerHTML in QrOverlayModal.tsx or AudienceView.tsx', () => {
      const rootDir = process.cwd();
      const modalSrc = fs.readFileSync(
        path.join(rootDir, 'src/features/presenter/components/QrOverlayModal.tsx'),
        'utf8',
      );
      const audienceSrc = fs.readFileSync(
        path.join(rootDir, 'src/features/audience/AudienceView.tsx'),
        'utf8',
      );
      expect(modalSrc).not.toContain('dangerouslySetInnerHTML');
      expect(audienceSrc).not.toContain('dangerouslySetInnerHTML');
    });

    it('renders React <svg> for valid https URL and blocks javascript:/oversized URLs in QrOverlayModal', () => {
      const { rerender } = render(
        <I18nProvider>
          <QrOverlayModal
            url="https://typst.app"
            label="Slides"
            visibleOnAudience={false}
            onChangeUrl={vi.fn()}
            onChangeLabel={vi.fn()}
            onToggleAudience={vi.fn()}
            onClose={vi.fn()}
          />
        </I18nProvider>,
      );

      const preview = screen.getByTestId('qr-preview-svg');
      const svg = preview.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('role')).toBe('img');
      expect(svg?.querySelector('path')?.getAttribute('d')).toBeTruthy();
      expect(
        (screen.getByTestId('qr-toggle-audience-button') as HTMLButtonElement).disabled,
      ).toBe(false);

      // Invalid javascript: scheme disables toggle and hides QR preview
      rerender(
        <I18nProvider>
          <QrOverlayModal
            url="javascript:alert(1)"
            label="Bad"
            visibleOnAudience={false}
            onChangeUrl={vi.fn()}
            onChangeLabel={vi.fn()}
            onToggleAudience={vi.fn()}
            onClose={vi.fn()}
          />
        </I18nProvider>,
      );
      expect(screen.queryByTestId('qr-preview-svg')).toBeNull();
      expect(
        (screen.getByTestId('qr-toggle-audience-button') as HTMLButtonElement).disabled,
      ).toBe(true);

      // Oversized > 2048 char URL also blocked
      const tooLong = 'https://example.com/' + 'a'.repeat(MAX_QR_URL_LENGTH);
      rerender(
        <I18nProvider>
          <QrOverlayModal
            url={tooLong}
            label="Too Long"
            visibleOnAudience={false}
            onChangeUrl={vi.fn()}
            onChangeLabel={vi.fn()}
            onToggleAudience={vi.fn()}
            onClose={vi.fn()}
          />
        </I18nProvider>,
      );
      expect(screen.queryByTestId('qr-preview-svg')).toBeNull();
      expect(
        (screen.getByTestId('qr-toggle-audience-button') as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    it('renders React <svg> QR overlay in AudienceView for valid URL and rejects unsafe URLs', async () => {
      window.location.hash = '#/audience?session=qr-sec-test';

      const bcChannels: Array<{
        name: string;
        onmessage: ((ev: MessageEvent) => void) | null;
      }> = [];
      const OriginalBC = globalThis.BroadcastChannel;
      class MockBroadcastChannel {
        name: string;
        onmessage: ((ev: MessageEvent) => void) | null = null;
        constructor(name: string) {
          this.name = name;
          bcChannels.push(this);
        }
        postMessage(data: unknown) {
          for (const ch of bcChannels) {
            if (ch !== this && ch.name === this.name && ch.onmessage) {
              ch.onmessage({ data } as MessageEvent);
            }
          }
        }
        close() {}
      }
      globalThis.BroadcastChannel = MockBroadcastChannel as unknown as typeof BroadcastChannel;

      try {
        render(
          <I18nProvider>
            <AudienceView />
          </I18nProvider>,
        );

        const audienceChannel = bcChannels.find((c) => c.name.includes('qr-sec-test'));
        expect(audienceChannel).toBeDefined();

        // Send valid https QR overlay
        await act(async () => {
          audienceChannel!.onmessage?.({
            data: {
              sessionId: 'qr-sec-test',
              sender: 'presenter',
              timestamp: Date.now(),
              type: 'QR_OVERLAY',
              overlay: {
                visible: true,
                url: 'https://typst.app/docs',
                label: 'Handout',
              },
            },
          } as MessageEvent);
        });

        const overlay = screen.getByTestId('audience-qr-overlay');
        expect(overlay).toBeTruthy();
        const svgContainer = screen.getByTestId('audience-qr-svg');
        const svg = svgContainer.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.querySelector('path')?.getAttribute('d')).toBeTruthy();

        // Send unsafe javascript: QR overlay -> must not render
        await act(async () => {
          audienceChannel!.onmessage?.({
            data: {
              sessionId: 'qr-sec-test',
              sender: 'presenter',
              timestamp: Date.now(),
              type: 'QR_OVERLAY',
              overlay: {
                visible: true,
                url: 'javascript:alert(1)',
                label: 'Evil',
              },
            },
          } as MessageEvent);
        });

        expect(screen.queryByTestId('audience-qr-overlay')).toBeNull();
      } finally {
        globalThis.BroadcastChannel = OriginalBC;
      }
    });
  });
});
