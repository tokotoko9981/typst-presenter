import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../core/i18n/I18nContext.tsx';
import { formatUpdateBlockReasons } from './components/PresenterNotifications.tsx';
import type { AppUpdaterController } from './hooks/useAppUpdater.ts';
import { useDialogFocusTrap } from './hooks/useDialogFocusTrap.ts';

export type HelpModalTab = 'quickstart' | 'shortcuts' | 'formats';

export interface HelpModalProps {
  initialTab?: HelpModalTab;
  tauriMode?: boolean;
  updater?: AppUpdaterController;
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
note: Speaker note for this slide.
-->
<!-- target: 45 -->`;

const SNIPPET_TYPST = `// Copy typst/package/lib.typ into your slide folder
#import "lib.typ": *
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

export function HelpModal({ initialTab = 'shortcuts', tauriMode = false, updater, onClose }: HelpModalProps) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<HelpModalTab>(initialTab);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<HelpModalTab, HTMLButtonElement | null>>>({});

  useDialogFocusTrap(dialogRef, true);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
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
              PDF ファイルを選択またはドロップして読み込みます。デスクトップ版では、上部「開く」メニューまたは待機画面から <Code>.typ</Code> ファイルを選択すると保存のたびに自動再コンパイルされます（別途 <Code>typst</Code> CLI が必要）。縦長スライド、異なる縦横比の混在、分割スライドのクロップ表示に対応します。
            </>
          ),
        },
        {
          num: '02',
          title: 'ノートと目標時間を準備',
          body: (
            <>
              Markdown、Marp / Slidev 原稿（書き出した PDF と併用）、<Code>.typ</Code> 埋め込みノート、<Code>.pdfpc</Code>、PDF 注釈を取り込むか、<Kbd>E</Kbd> キーで直接編集します。スライド別の目標秒数は手動入力のほか、ノート下部の「自動見積もり」から原稿文字数に応じて一括設定できます。
            </>
          ),
        },
        {
          num: '03',
          title: '聴衆画面を外部ディスプレイへ投影',
          body: (
            <>
              右上のディスプレイ選択と「聴衆画面」ボタンで投影用ウィンドウを開き、2 画面をローカル同期します。聴衆ウィンドウ側では <Kbd>F</Kbd> キーまたはダブルクリックで全画面を切り替えます。
            </>
          ),
        },
        {
          num: '04',
          title: '発表中の操作とリハーサル分析',
          body: (
            <>
              下部ドックまたはキーボードで黒画面・白画面・画面固定<span className="whitespace-nowrap">（<Kbd>B</Kbd> / <Kbd>W</Kbd> / <Kbd>F</Kbd>）</span>、ポインターと注釈<span className="whitespace-nowrap">（<Kbd>L</Kbd> / <Kbd>D</Kbd> / <Kbd>S</Kbd> / <Kbd>Z</Kbd>）</span>、Q&amp;A 用 QR コード投影<span className="whitespace-nowrap">（<Kbd>Q</Kbd>）</span>、リハーサル時間分析<span className="whitespace-nowrap">（<Kbd>R</Kbd>）</span>を操作します。Web 版の「自動更新」は外部の <Code>typst watch</Code> 等による PDF 更新を検知します。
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
              Select or drop a PDF file. In the Desktop app, open a <Code>.typ</Code> file from the Open menu or Standby screen to auto-recompile on save (requires <Code>typst</Code> CLI). Supports portrait slides, mixed aspect ratios, and split-page cropping.
            </>
          ),
        },
        {
          num: '02',
          title: 'Prepare Notes & Target Times',
          body: (
            <>
              Import Markdown, Marp / Slidev source (paired with an exported PDF), embedded <Code>.typ</Code> notes, <Code>.pdfpc</Code>, or PDF annotations, or press <Kbd>E</Kbd> to edit inline. Set per-slide target seconds manually or use Estimate at the bottom of the notes pane.
            </>
          ),
        },
        {
          num: '03',
          title: 'Open Audience Display',
          body: (
            <>
              Use the top-right display selector and Audience button to open the projector window with local dual-window sync. Inside the Audience window, press <Kbd>F</Kbd> or double-click for fullscreen.
            </>
          ),
        },
        {
          num: '04',
          title: 'Stage Controls & Rehearsal Stats',
          body: (
            <>
              Control blackout, whiteout, and freeze (<Kbd>B</Kbd> / <Kbd>W</Kbd> / <Kbd>F</Kbd>), pointer and ink tools (<Kbd>L</Kbd> / <Kbd>D</Kbd> / <Kbd>S</Kbd> / <Kbd>Z</Kbd>), Q&amp;A QR overlay (<Kbd>Q</Kbd>), and rehearsal stats (<Kbd>R</Kbd>) from the bottom dock or keyboard. Web Watch detects PDF updates written by external commands such as <Code>typst watch</Code>.
            </>
          ),
        },
      ];

  const shortcutCategories: Array<{
    title: string;
    items: Array<{ label: string; keys: string[]; sep?: string; note?: string }>;
  }> = [
    {
      title: t.helpShortcutsCatNav,
      items: [
        { label: isJa ? '次のスライド' : 'Next slide', keys: ['→', '↓', 'PgDn', 'Space'] },
        { label: isJa ? '前のスライド' : 'Previous slide', keys: ['←', '↑', 'PgUp'] },
        { label: isJa ? '最初 / 最後のスライド' : 'First / Last slide', keys: ['Home', 'End'] },
        {
          label: isJa ? '番号指定ジャンプ' : 'Direct slide jump',
          keys: ['0-9', 'Enter'],
          sep: '→',
        },
        { label: isJa ? 'スライド一覧グリッド' : 'Slide grid overview', keys: ['G'] },
        { label: isJa ? 'PDF 目次アウトライン' : 'PDF outline drawer', keys: ['O'] },
      ],
    },
    {
      title: t.helpShortcutsCatStage,
      items: [
        { label: isJa ? '黒画面カーテン' : 'Blackout curtain', keys: ['B', '.'] },
        { label: isJa ? '白画面カーテン' : 'Whiteout curtain', keys: ['W'] },
        {
          label: isJa ? '聴衆画面を固定（発表者側）' : 'Freeze audience display (Presenter)',
          keys: ['F'],
        },
        {
          label: isJa
            ? 'カーテン・ツール解除 / モーダルや編集を閉じる'
            : 'Clear curtains & tools / Close modal or editor',
          keys: ['Esc'],
        },
      ],
    },
    {
      title: t.helpShortcutsCatPointer,
      items: [
        { label: isJa ? 'レーザーポインター' : 'Laser pointer', keys: ['L'] },
        {
          label: isJa ? 'フリーハンドペン' : 'Freehand pen',
          keys: ['D'],
          note: isJa ? '太さ + / -' : 'width + / -',
        },
        {
          label: isJa ? 'スポットライト' : 'Spotlight',
          keys: ['S'],
          note: isJa ? '半径 [ / ]・ホイール・クリック固定' : 'radius [ / ] · wheel · click pin',
        },
        {
          label: isJa ? '拡大・パン' : 'Zoom & pan',
          keys: ['Z'],
          note: isJa ? 'ホイール拡大・ドラッグ移動・0 で解除' : 'wheel zoom · drag pan · 0 reset',
        },
        { label: isJa ? '現在の描線を消去' : 'Clear ink on slide', keys: ['C'] },
        { label: isJa ? '描線の表示 / 非表示' : 'Toggle ink visibility', keys: ['H'] },
      ],
    },
    {
      title: t.helpShortcutsCatTools,
      items: [
        { label: isJa ? '発表者ノート編集' : 'Edit speaker notes', keys: ['E'] },
        { label: isJa ? 'Q&A 用 QR コード投影' : 'Toggle Q&A QR overlay', keys: ['Q'] },
        { label: isJa ? 'リハーサル時間分析' : 'Rehearsal stats', keys: ['R'] },
        { label: isJa ? 'UI 操作ガイド' : 'UI controls guide', keys: ['I'] },
        { label: isJa ? 'ヘルプを開閉' : 'Toggle help reference', keys: ['?'] },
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
              スライド区切りは <Code>---</Code> または <Code>&lt;!-- slide: N --&gt;</Code>（1 始まり）で指定します
            </>,
            <>
              目標時間は <Code>&lt;!-- target: 45 --&gt;</Code>（秒単位）、先頭 YAML メタデータでは <Code>duration</Code> / <Code>lastMinutes</Code>（分単位）・<Code>noteFontSize</Code>・<Code>qrUrl</Code>・<Code>qrLabel</Code> を指定できます
            </>,
          ]
        : [
            <>
              Split slides with <Code>---</Code> or explicit <Code>&lt;!-- slide: N --&gt;</Code> (1-based)
            </>,
            <>
              Per-slide target <Code>&lt;!-- target: 45 --&gt;</Code> is in seconds; YAML frontmatter <Code>duration</Code> / <Code>lastMinutes</Code> are in minutes (plus <Code>noteFontSize</Code>, <Code>qrUrl</Code>, <Code>qrLabel</Code>)
            </>,
          ],
      snippet: SNIPPET_MARKDOWN,
    },
    {
      id: 'marp',
      title: isJa ? 'Marp / Slidev 原稿 (.md)' : 'Marp / Slidev Source (.md)',
      points: isJa
        ? [
            <>書き出した PDF と組み合わせて読み込み、設定行を除外して HTML コメントおよび <Code>&lt;!-- note: ... --&gt;</Code> / <Code>&lt;!-- target: N --&gt;</Code> をノートとして抽出します</>,
            <>元原稿の本文破壊を防ぐため、直接上書き保存はブロックされます</>,
          ]
        : [
            <>Pair with the exported PDF to strip slide directives and extract HTML comments, <Code>&lt;!-- note: ... --&gt;</Code>, and <Code>&lt;!-- target: N --&gt;</Code> as speaker notes</>,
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
              同梱ヘルパー <Code>typst/package/lib.typ</Code>（自分のスライドフォルダへ単体コピーして利用。<Code>typst/presenter-notes.typ</Code> はリポジトリ内互換 shim）の <Code>#show: enable-presenter-notes</Code>・<Code>#presenter-config(...)</Code>・<Code>#speaker-note(target:)[...]</Code> を使うと <Code>pdf.attach</Code> 経由で PDF に埋め込まれます
            </>,
            <>デスクトップ版（<Code>typst</Code> CLI 導入時）では <Code>typst query</Code> による Polylux / Touying の <Code>&lt;pdfpc&gt;</Code> ラベル抽出にも対応します。PDF 注釈（Text / FreeText）は Web・デスクトップ両対応です</>,
          ]
        : [
            <>
              Bundled helper <Code>typst/package/lib.typ</Code> (copy standalone into your slide folder; <Code>typst/presenter-notes.typ</Code> is an in-repo compatibility shim) embeds <Code>#show: enable-presenter-notes</Code>, <Code>#presenter-config(...)</Code>, and <Code>#speaker-note(target:)[...]</Code> into the PDF via <Code>pdf.attach</Code>
            </>,
            <>Desktop (<Code>typst</Code> CLI required) also extracts Polylux / Touying <Code>&lt;pdfpc&gt;</Code> labels via <Code>typst query</Code>; Text/FreeText PDF annotations work on both Web and Desktop</>,
          ],
      snippet: SNIPPET_TYPST,
    },
    {
      id: 'pdfpc',
      title: '.pdfpc (v2) / JSON',
      points: isJa
        ? [
            <>
              <Code>pdfpcFormat: 2</Code>（<Code>pages[].idx</Code> は 0 始まり、<Code>duration</Code> / <Code>lastMinutes</Code> は分単位）および本アプリで書き出した JSON 形式に対応します
            </>,
            <>編集結果は <Code>.md</Code> / <Code>.json</Code> / <Code>.pdfpc</Code> で書き出せます</>,
          ]
        : [
            <>
              Supports <Code>pdfpcFormat: 2</Code> (0-based <Code>pages[].idx</Code>, minutes for <Code>duration</Code> / <Code>lastMinutes</Code>) and Typst Presenter exported JSON
            </>,
            <>Export edited notes as <Code>.md</Code>, <Code>.json</Code>, or <Code>.pdfpc</Code></>,
          ],
      snippet: SNIPPET_PDFPC,
    },
  ];

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t.helpModalTitle}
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
              {isJa ? 'リファレンス' : 'REFERENCE'}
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
          aria-label={isJa ? 'ヘルプセクション' : 'Help sections'}
          className="flex items-center gap-6 border-b border-[var(--tp-border-hairline)] px-5 text-xs"
        >
          {(() => {
            const tabs: Array<[HelpModalTab, string]> = [
              ['quickstart', t.helpTabQuickStart],
              ['shortcuts', t.helpTabShortcuts],
              ['formats', t.helpTabFormats],
            ];
            return tabs.map(([tabId, label], idx) => {
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  ref={(el) => {
                    tabRefs.current[tabId] = el;
                  }}
                  id={`help-tab-${tabId}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`help-tabpanel-${tabId}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveTab(tabId)}
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (e.key === 'ArrowRight') {
                      nextIdx = (idx + 1) % tabs.length;
                    } else if (e.key === 'ArrowLeft') {
                      nextIdx = (idx - 1 + tabs.length) % tabs.length;
                    } else if (e.key === 'Home') {
                      nextIdx = 0;
                    } else if (e.key === 'End') {
                      nextIdx = tabs.length - 1;
                    }
                    if (nextIdx !== null) {
                      e.preventDefault();
                      const [nextTabId] = tabs[nextIdx]!;
                      setActiveTab(nextTabId);
                      tabRefs.current[nextTabId]?.focus();
                    }
                  }}
                  className={`-mb-px border-b-2 py-2.5 font-medium transition-colors ${
                    active
                      ? 'border-[var(--tp-text-primary)] text-[var(--tp-text-primary)]'
                      : 'border-transparent text-[var(--tp-text-muted)] hover:text-[var(--tp-text-primary)]'
                  }`}
                >
                  {label}
                </button>
              );
            });
          })()}
        </div>

        {/* Body */}
        <div
          role="tabpanel"
          id={`help-tabpanel-${activeTab}`}
          aria-labelledby={`help-tab-${activeTab}`}
          className="flex-1 overflow-y-auto text-xs"
        >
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
                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.note && (
                            <span className="text-[10px] text-[var(--tp-text-muted)]">
                              ({item.note})
                            </span>
                          )}
                          <span className="flex shrink-0 items-center gap-1">
                            {item.keys.map((k, idx) => (
                              <span key={k} className="flex items-center gap-1">
                                {idx > 0 && (
                                  <span className="text-[10px] text-[var(--tp-text-muted)]">
                                    {item.sep ?? '/'}
                                  </span>
                                )}
                                <Kbd>{k}</Kbd>
                              </span>
                            ))}
                          </span>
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
                        {isJa ? '記述例' : 'EXAMPLE'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(row.id, row.snippet)}
                        className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2 py-0.5 font-mono text-[10px] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)]"
                      >
                        {copiedId === row.id ? (
                          <Check className="h-2.5 w-2.5 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5 text-[var(--tp-text-muted)]" aria-hidden="true" />
                        )}
                        <span>{copiedId === row.id ? t.helpCopiedSnippet : t.helpCopySnippet}</span>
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

        {tauriMode && updater && (
          <div
            data-testid="help-updater-section"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tp-border-hairline)] bg-[var(--tp-bg-elevated)] px-5 py-2.5 text-xs"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-2">
                {updater.status === 'error' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
                ) : updater.status === 'up-to-date' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
                ) : updater.status === 'available' ? (
                  <Download className="h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)]" aria-hidden="true" />
                ) : (
                  <RefreshCw
                    className={`h-3.5 w-3.5 shrink-0 text-[var(--tp-text-muted)] ${
                      updater.status === 'checking' ||
                      updater.status === 'downloading' ||
                      updater.status === 'installing'
                        ? 'animate-spin'
                        : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 break-words text-[var(--tp-text-primary)]">
                  {updater.status === 'checking' && t.updaterChecking}
                  {updater.status === 'up-to-date' && t.updaterUpToDate}
                  {updater.status === 'available' && updater.availableUpdate && (
                    <>
                      {t.updaterAvailableTitle}{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        v{updater.availableUpdate.version}
                      </span>
                    </>
                  )}
                  {updater.status === 'downloading' && (
                    <>
                      {t.updaterDownloading}
                      {updater.progressPercent !== null ? (
                        <span className="ml-1.5 font-mono tabular-nums text-[var(--tp-text-muted)]">
                          {updater.progressPercent}%
                        </span>
                      ) : null}
                    </>
                  )}
                  {updater.status === 'installing' && t.updaterInstalling}
                  {updater.status === 'error' && (
                    <span className="text-red-700 dark:text-red-400">
                      {t.updaterErrorPrefix} {updater.errorMessage ?? ''}
                    </span>
                  )}
                  {updater.status === 'idle' && (
                    <span className="text-[var(--tp-text-muted)]">{t.updaterSectionLabel}</span>
                  )}
                </span>
              </div>

              {updater.status === 'available' && !updater.canInstallNow && updater.safetyReasons.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-400">
                  <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {t.updaterBlockedPrefix} {formatUpdateBlockReasons(updater.safetyReasons, t)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {updater.status === 'available' && updater.availableUpdate && (
                <button
                  type="button"
                  data-testid="help-install-update-button"
                  disabled={!updater.canInstallNow}
                  onClick={() => void updater.installAndRestart()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-[3px] border border-[var(--tp-border-strong)] bg-[var(--tp-bg-panel)] px-2.5 text-[11px] font-medium text-[var(--tp-text-primary)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>{t.updaterInstallRestartBtn}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="help-check-updates-button"
                disabled={
                  updater.status === 'checking' ||
                  updater.status === 'downloading' ||
                  updater.status === 'installing'
                }
                onClick={() => void updater.checkForUpdates()}
                className="inline-flex h-7 items-center gap-1.5 rounded-[3px] border border-[var(--tp-border-hairline)] bg-[var(--tp-bg-panel)] px-2.5 text-[11px] text-[var(--tp-text-primary)] hover:border-[var(--tp-border-strong)] hover:bg-[var(--tp-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3 w-3 text-[var(--tp-text-muted)] ${
                    updater.status === 'checking' ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{t.updaterCheckBtn}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
