import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../../core/i18n/I18nContext.tsx';

export type HelpModalTab = 'quickstart' | 'shortcuts' | 'formats';

export interface HelpModalProps {
  initialTab?: HelpModalTab;
  onClose: () => void;
}

const SNIPPET_MARKDOWN = `---
duration: 10
lastMinutes: 2
noteFontSize: 16
qrUrl: "https://example.com"
---

<!-- slide: 1 -->
<!-- target: 45 -->
Opening remarks for slide 1.

---

<!-- target: 60 -->
Next slide speaker note.`;

const SNIPPET_MARP = `---
marp: true
paginate: true
---

# Slide Title

<!--
note: Speaker note extracted cleanly.
-->
<!-- target: 45 -->`;

const SNIPPET_TYPST = `#import "presenter-notes.typ": *
#show: enable-presenter-notes
#presenter-config(
  duration: 10, last-minutes: 2,
  qr-url: "https://example.com",
)

#speaker-note(target: 45)[
  Opening remarks.
]`;

const SNIPPET_PDFPC = `{
  "pdfpcFormat": 2,
  "duration": 10,
  "lastMinutes": 2,
  "pages": [
    { "idx": 0, "note": "Slide 1 note" }
  ]
}`;

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[20px] items-center justify-center rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--tp-text-primary)]">
      {children}
    </kbd>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-1 py-0.2 font-mono text-[11px] text-[var(--tp-text-primary)]">
      {children}
    </code>
  );
}

export function HelpModal({ initialTab = 'shortcuts', onClose }: HelpModalProps) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<HelpModalTab>(initialTab);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const isJa = locale === 'ja';

  const quickStartRows: Array<{ num: string; title: string; body: ReactNode }> = isJa
    ? [
        {
          num: '01',
          title: '資料を開く（.pdf / .typ）',
          body: (
            <>
              PDF または <Code>.typ</Code>（Tauri デスクトップ版は直接コンパイル監視に対応）を選択・ドロップ。縦型・混在サイズ・ノート分割クロップにも対応。
            </>
          ),
        },
        {
          num: '02',
          title: 'ノートと目標時間を準備',
          body: (
            <>
              Markdown / Marp・Slidev / 単一 <Code>.typ</Code> 埋め込み / <Code>.pdfpc</Code> / PDF 注釈を取り込むか、<Kbd>E</Kbd> キーでインライン編集。ノート下部の自動見積もりやスライド別目標秒数を設定。
            </>
          ),
        },
        {
          num: '03',
          title: '聴衆画面を外部ディスプレイへ投影',
          body: (
            <>
              右上の出力セレクタと聴衆画面ボタンで 2 画面同期。聴衆ウィンドウ単体では <Kbd>F</Kbd> またはダブルクリックで全画面化。
            </>
          ),
        },
        {
          num: '04',
          title: '本番ステージ制御とリハーサル分析',
          body: (
            <>
              下部ドックまたはショートカットでカーテン（<Kbd>B</Kbd> / <Kbd>W</Kbd> / <Kbd>F</Kbd>）、ポインター＆注釈（<Kbd>L</Kbd> / <Kbd>D</Kbd> / <Kbd>S</Kbd> / <Kbd>Z</Kbd>）、Q&amp;A QR（<Kbd>Q</Kbd>）、分析モーダル（<Kbd>R</Kbd>）を運用。
            </>
          ),
        },
      ]
    : [
        {
          num: '01',
          title: 'Open Deck (.pdf / .typ)',
          body: (
            <>
              Select or drop a PDF or <Code>.typ</Code> file (Tauri Desktop supports live compile watch). Supports portrait, mixed aspect ratios, and split-page cropping.
            </>
          ),
        },
        {
          num: '02',
          title: 'Prepare Notes & Target Times',
          body: (
            <>
              Import Markdown, Marp/Slidev, single <Code>.typ</Code> attachments, <Code>.pdfpc</Code>, or PDF annotations, or press <Kbd>E</Kbd> to edit inline. Configure per-slide targets or auto-estimate from script length.
            </>
          ),
        },
        {
          num: '03',
          title: 'Route Audience Display',
          body: (
            <>
              Use the top-right display router and Audience button for local dual-window sync. Inside the Audience window, press <Kbd>F</Kbd> or double-click for fullscreen.
            </>
          ),
        },
        {
          num: '04',
          title: 'Stage Control & Rehearsal Stats',
          body: (
            <>
              Control curtains (<Kbd>B</Kbd> / <Kbd>W</Kbd> / <Kbd>F</Kbd>), pointer &amp; ink tools (<Kbd>L</Kbd> / <Kbd>D</Kbd> / <Kbd>S</Kbd> / <Kbd>Z</Kbd>), Q&amp;A QR (<Kbd>Q</Kbd>), and rehearsal analytics (<Kbd>R</Kbd>) from the stage dock or keyboard.
            </>
          ),
        },
      ];

  const shortcutCategories: Array<{
    title: string;
    items: Array<{ label: string; keys: string[] }>;
  }> = [
    {
      title: t.helpShortcutsCatNav,
      items: [
        { label: isJa ? '次のスライド' : 'Next slide', keys: ['→', '↓', 'PgDn', 'Space'] },
        { label: isJa ? '前のスライド' : 'Previous slide', keys: ['←', '↑', 'PgUp'] },
        { label: isJa ? '最初 / 最後のスライド' : 'First / Last slide', keys: ['Home', 'End'] },
        { label: isJa ? '番号指定ジャンプ' : 'Direct slide jump', keys: ['1-9', 'Enter'] },
        { label: isJa ? 'スライド一覧グリッド' : 'Slide grid overview', keys: ['G', 'Tab'] },
        { label: isJa ? 'PDF 目次アウトライン' : 'PDF outline drawer', keys: ['O'] },
      ],
    },
    {
      title: t.helpShortcutsCatStage,
      items: [
        { label: isJa ? '黒画面カーテン' : 'Blackout curtain', keys: ['B', '.'] },
        { label: isJa ? '白画面カーテン' : 'Whiteout curtain', keys: ['W'] },
        { label: isJa ? '聴衆画面固定 (Freeze)' : 'Freeze audience display', keys: ['F'] },
        { label: isJa ? '解除 / モーダルを閉じる' : 'Clear tool / Close modal', keys: ['Esc'] },
      ],
    },
    {
      title: t.helpShortcutsCatPointer,
      items: [
        { label: isJa ? 'レーザーポインター' : 'Laser pointer', keys: ['L'] },
        { label: isJa ? 'フリーハンドペン（太さ調整）' : 'Freehand pen (width)', keys: ['D', '+', '-'] },
        { label: isJa ? 'スポットライト（半径調整）' : 'Spotlight (radius / wheel)', keys: ['S', '[', ']'] },
        { label: isJa ? '拡大・パン / リセット' : 'Zoom & pan / Reset', keys: ['Z', '0'] },
        { label: isJa ? '現在の描線を消去' : 'Clear ink on slide', keys: ['C'] },
        { label: isJa ? '描線の表示 / 非表示' : 'Toggle ink visibility', keys: ['H'] },
      ],
    },
    {
      title: t.helpShortcutsCatTools,
      items: [
        { label: isJa ? '発表者ノート編集' : 'Edit speaker notes', keys: ['E'] },
        { label: isJa ? 'Q&A QR コード投影' : 'Toggle Q&A QR overlay', keys: ['Q'] },
        { label: isJa ? 'リハーサル時間分析' : 'Rehearsal stats', keys: ['R'] },
        { label: isJa ? 'UI パネル配線ガイド' : 'UI panel map overlay', keys: ['I'] },
        { label: isJa ? 'ヘルプモーダル開閉' : 'Open help reference', keys: ['?'] },
      ],
    },
  ];

  const formatRows: Array<{ id: string; title: string; points: ReactNode[]; snippet: string }> = [
    {
      id: 'md',
      title: 'Markdown (.md / .markdown)',
      points: isJa
        ? [
            <>
              スライド区切り：<Code>---</Code> または明示的 <Code>&lt;!-- slide: N --&gt;</Code>（1 始まり）
            </>,
            <>
              目標秒数：<Code>&lt;!-- target: 45 --&gt;</Code>／先頭 YAML：<Code>duration</Code>, <Code>lastMinutes</Code>, <Code>noteFontSize</Code>, <Code>qrUrl</Code>, <Code>qrLabel</Code>
            </>,
          ]
        : [
            <>
              Slide breaks: <Code>---</Code> or explicit <Code>&lt;!-- slide: N --&gt;</Code> (1-based)
            </>,
            <>
              Per-slide target: <Code>&lt;!-- target: 45 --&gt;</Code> · Frontmatter: <Code>duration</Code>, <Code>lastMinutes</Code>, <Code>noteFontSize</Code>, <Code>qrUrl</Code>, <Code>qrLabel</Code>
            </>,
          ],
      snippet: SNIPPET_MARKDOWN,
    },
    {
      id: 'marp',
      title: isJa ? 'Marp / Slidev 原稿 (.md)' : 'Marp / Slidev Source (.md)',
      points: isJa
        ? [
            <>スライド設定ディレクティブやフロントマターを自動除外し、HTML コメントおよび <Code>&lt;!-- note: ... --&gt;</Code> / <Code>&lt;!-- target: N --&gt;</Code> を抽出</>,
            <>元原稿の本文破壊を防ぐため、直接上書き保存はブロックされます</>,
          ]
        : [
            <>Strips slide directives &amp; frontmatter, extracting HTML comments, <Code>&lt;!-- note: ... --&gt;</Code>, and <Code>&lt;!-- target: N --&gt;</Code></>,
            <>Direct overwrite is blocked to prevent corrupting slide source files</>,
          ],
      snippet: SNIPPET_MARP,
    },
    {
      id: 'typst',
      title: isJa ? '単一 .typ（直接コンパイル / #pdf.attach）' : 'Single .typ (Direct Compile / #pdf.attach)',
      points: isJa
        ? [
            <>
              <Code>typst/presenter-notes.typ</Code>：<Code>#show: enable-presenter-notes</Code>、<Code>#presenter-config(...)</Code>、<Code>#speaker-note(target:)[...]</Code> → <Code>pdf.attach</Code> 埋込
            </>,
            <>Polylux / Touying の <Code>&lt;pdfpc&gt;</Code> ラベル（<Code>typst query</Code>）および PDF 注釈（Text / FreeText）にも対応</>,
          ]
        : [
            <>
              <Code>typst/presenter-notes.typ</Code>: <Code>#show: enable-presenter-notes</Code>, <Code>#presenter-config(...)</Code>, <Code>#speaker-note(target:)[...]</Code> embedded via <Code>pdf.attach</Code>
            </>,
            <>Also supports Polylux / Touying <Code>&lt;pdfpc&gt;</Code> labels (<Code>typst query</Code>) and Text/FreeText PDF annotations</>,
          ],
      snippet: SNIPPET_TYPST,
    },
    {
      id: 'pdfpc',
      title: '.pdfpc (v2) / JSON',
      points: isJa
        ? [
            <>
              <Code>pdfpcFormat: 2</Code>（<Code>pages[].idx</Code>, <Code>note</Code>, <Code>duration</Code>, <Code>lastMinutes</Code>, <Code>noteFontSize</Code>）および独自 <Code>DeckNotesBundle</Code> JSON に対応
            </>,
            <>編集結果は <Code>.md</Code> / <Code>.json</Code> / <Code>.pdfpc</Code> で書き出し可能</>,
          ]
        : [
            <>
              Supports <Code>pdfpcFormat: 2</Code> (<Code>pages[].idx</Code>, <Code>note</Code>, <Code>duration</Code>, <Code>lastMinutes</Code>, <Code>noteFontSize</Code>) and <Code>DeckNotesBundle</Code> JSON
            </>,
            <>Export edited notes as <Code>.md</Code>, <Code>.json</Code>, or <Code>.pdfpc</Code></>,
          ],
      snippet: SNIPPET_PDFPC,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts help"
      data-testid="help-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-[2px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] text-[var(--tp-text-primary)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--tp-border-hairline)] px-5 py-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--tp-text-primary)]">
              {t.helpModalTitle}
            </h2>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--tp-text-muted)]">
              REFERENCE
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1 text-xs text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
          >
            {t.closeEsc}
          </button>
        </div>

        {/* Underline Tabs */}
        <div
          role="tablist"
          aria-label="Guide sections"
          className="flex items-center gap-6 border-b border-[var(--tp-border-hairline)] px-5 text-xs"
        >
          {(
            [
              ['quickstart', t.helpTabQuickStart],
              ['shortcuts', t.helpTabShortcuts],
              ['formats', t.helpTabFormats],
            ] as Array<[HelpModalTab, string]>
          ).map(([tabId, label]) => {
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tabId)}
                className={`-mb-px border-b-2 py-2.5 font-medium transition ${
                  active
                    ? 'border-[var(--tp-text-primary)] text-[var(--tp-text-primary)]'
                    : 'border-transparent text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto text-xs">
          {activeTab === 'quickstart' && (
            <div className="divide-y divide-[var(--tp-border-hairline)]">
              {quickStartRows.map((row) => (
                <div
                  key={row.num}
                  className="grid grid-cols-12 items-start gap-3 px-5 py-3.5"
                >
                  <div className="col-span-1 font-mono text-xs font-semibold tabular-nums text-[var(--tp-text-muted)]">
                    {row.num}
                  </div>
                  <div className="col-span-4 font-semibold text-[var(--tp-text-primary)]">
                    {row.title}
                  </div>
                  <div className="col-span-7 leading-relaxed text-[var(--tp-text-muted)]">
                    {row.body}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'shortcuts' && (
            <div className="divide-y divide-[var(--tp-border-hairline)]">
              {shortcutCategories.map((cat) => (
                <div key={cat.title} className="px-5 py-3">
                  <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--tp-text-muted)]">
                    {cat.title}
                  </div>
                  <div className="divide-y divide-[var(--tp-border-hairline)] border border-[var(--tp-border-hairline)]">
                    {cat.items.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between gap-4 bg-[var(--tp-bg-elevated)]/40 px-3 py-1.5"
                      >
                        <span className="text-[var(--tp-text-primary)]">{item.label}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          {item.keys.map((k, idx) => (
                            <span key={k} className="flex items-center gap-1">
                              {idx > 0 && (
                                <span className="text-[10px] text-[var(--tp-text-muted)]">/</span>
                              )}
                              <Kbd>{k}</Kbd>
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <div className="bg-[var(--tp-bg-elevated)]/40 px-5 py-2.5 font-mono text-[11px] text-[var(--tp-text-muted)]">
                {t.helpAudienceNote}
              </div>
            </div>
          )}

          {activeTab === 'formats' && (
            <div className="divide-y divide-[var(--tp-border-hairline)]">
              {formatRows.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-1 gap-4 px-5 py-4 md:grid-cols-12"
                >
                  <div className="md:col-span-5">
                    <h3 className="font-mono text-xs font-semibold text-[var(--tp-text-primary)]">
                      {row.title}
                    </h3>
                    <ul className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed text-[var(--tp-text-muted)]">
                      {row.points.map((pt, i) => (
                        <li key={i}>• {pt}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="md:col-span-7">
                    <div className="flex items-center justify-between border border-b-0 border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-2.5 py-1">
                      <span className="font-mono text-[10px] uppercase text-[var(--tp-text-muted)]">
                        EXAMPLE
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(row.id, row.snippet)}
                        className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 font-mono text-[10px] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                      >
                        {copiedId === row.id ? (
                          <Check className="h-2.5 w-2.5 text-emerald-500" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                        )}
                        <span>{copiedId === row.id ? t.copiedTemplateBtn : t.helpCopySnippet}</span>
                      </button>
                    </div>
                    <pre className="overflow-x-auto border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--tp-text-primary)]">
                      {row.snippet}
                    </pre>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
