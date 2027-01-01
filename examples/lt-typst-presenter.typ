// Build: typst compile --root . examples/lt-typst-presenter.typ examples/lt-typst-presenter.pdf
#import "@preview/polylux:0.4.0": *
#import "../typst/package/lib.typ": enable-presenter-notes, presenter-config, speaker-note

// =============================================================================
// Typst Presenter 公式サンプル & LT デッキ（v1.0.0）
// - 完全モノクロ暗色基調・単一フォント・余白重視
// - typst/package/lib.typ による単一 PDF ノート埋め込み対応
// =============================================================================

#let mainfont = ("UD Digi Kyokasho NK", "BIZ UDPGothic", "Meiryo", "Yu Gothic")
#let codefont = ("Consolas", "DejaVu Sans Mono", "BIZ UDGothic", "UD Digi Kyokasho NK")

#let bg-color = eastern.darken(75%)
#let fg-color = white
#let muted-color = white.darken(35%)
#let rule-color = white.darken(50%)

#set document(
  title: "Typst Presenter — Typst & 汎用PDF対応のローカル2画面プレゼンアプリ",
  author: "Typst Presenter",
)
#set text(font: mainfont, lang: "ja", size: 20pt, fill: fg-color)
#set par(leading: 0.68em)
#set page(
  paper: "presentation-16-9",
  margin: (x: 1.8cm, y: 1.3cm),
  fill: bg-color,
)
#set list(spacing: 0.65em)
#show link: underline

#set table(
  inset: (y: 0.56em, x: 0.55em),
  stroke: (x: none, y: 1pt + rule-color),
)
#show table.cell.where(y: 0): set text(fill: muted-color)

#show raw: set text(font: codefont)
#show raw.where(block: true): it => block(
  fill: rgb("#1d2433"),
  inset: 12pt,
  radius: 5pt,
  width: 100%,
  text(fill: rgb("#e6ebf2"), size: 14.5pt, it),
)

#show: enable-presenter-notes
#presenter-config(
  duration: 5,
  last-minutes: 1,
  qr-url: "https://github.com/tokotoko9981/typst-presenter",
  qr-label: "Typst Presenter Repository",
)

#let slide_header(body) = {
  grid(
    columns: (1fr, auto),
    align: (horizon + left, horizon + right),
    heading(level: 1, text(size: 0.95em, body)),
    text(size: 0.95em, fill: muted-color)[#context counter(page).display("1")],
  )
  v(-0.25em)
  line(length: 100%, stroke: 1pt + rule-color)
  v(0.45em)
}

// ===== Slide 1: 表紙 =====
#slide[
  #align(horizon + center)[
    #text(size: 1.9em, weight: "bold")[Typst Presenter]
    #v(0.6em)
    #text(size: 1.15em)[Typst と汎用 PDF に対応したローカル完結 2 画面プレゼンアプリ]
    #v(1.2em)
    #text(size: 0.9em)[v1.0.0 — Web / PWA / Tauri v2 Desktop]
  ]
  #speaker-note(
    target: 20,
    "### オープニング（0:00 - 0:20）\n\n- こんにちは。本日はローカル完結型の 2 画面プレゼンアプリ **Typst Presenter v1.0.0** を 5 分間でご紹介します。\n- Web ブラウザ版・オフライン PWA・Tauri v2 デスクトップ版で動作します。\n- タイマーの開始ボタンや `Space` キーで進行でき、`I` キーで操作ガイド、`?` キーでヘルプを確認できます。",
  )
]

// ===== Slide 2: 課題 =====
#slide[
  #slide_header("課題: PDF ビューア単体で発表するときの制約")

  標準の PDF ビューアだけでは本番運営の情報が分断される。
  #v(0.5em)

  - 発表者用の原稿やタイマーを別ウィンドウ・別端末へ分ける必要がある
  - 次のスライドの事前確認や、聴衆画面の一時固定ができない
  - レーザーポインターや手書きで注目箇所を強調できない

  #v(0.9em)
  #align(center)[
    #rect(
      inset: (x: 1.3em, y: 0.75em),
      stroke: 1.5pt + white.darken(20%),
      radius: 5pt,
    )[
      視線と操作が複数画面へ分散 → *進行のズレや時間配分の崩れを招く*
    ]
  ]
  #speaker-note(
    target: 30,
    "### 課題：PDF ビューア単体での発表（0:20 - 0:50）\n\n- 結論から言うと、標準の PDF ビューアだけでは本番中の情報管理が分散してしまいます。\n- 手元で原稿を読むには別ウィンドウやスマホを並べる必要があり、タイマーも別アプリで計測しがちです。次のスライドの事前確認や聴衆画面の一時固定も行えません。\n- さらにレーザーや手書き強調も使えないため、発表中に視線があちこちへ散り、操作ミスや時間配分の崩れを招きます。",
  )
]

// ===== Slide 3: 解決策 =====
#slide[
  #slide_header("解決策: スライド PDF と発表者原稿の疎結合")
  #v(0.3em)

  #align(center)[
    #rect(
      width: 92%,
      inset: (x: 1.2em, y: 0.85em),
      stroke: 1.5pt + white.darken(20%),
      radius: 5pt,
    )[
      #align(center)[
        任意のスライド PDF ＋ Markdown・pdfpc・単一 .typ 原稿 \
        ↓ \
        *外部送信なしのローカル 2 画面コンソールで統合表示*
      ]
    ]
  ]

  #v(0.9em)
  - Typst・Marp・Slidev・Beamer・PowerPoint から出力した PDF をそのまま使える
  - 単一 .typ 原稿（スターター 3 種同梱）ならノート埋め込みと直接コンパイルに対応
  #speaker-note(
    target: 35,
    "### 解決策：PDF と Markdown 原稿の疎結合（0:50 - 1:25）\n\n- そこで本アプリでは、投影するスライドを PDF、手元で読む原稿を Markdown・pdfpc・単一 `.typ` 埋め込みとして統合しました。\n- Typst に加え Marp・Slidev・Beamer・PowerPoint などの PDF をそのまま読み込め、Plain・Polylux・Touying のスターター 3 種も同梱しています。\n- 外部サーバーへ一切送信せず、Web・PWA・デスクトップ版でローカル完結するため安心して運用できます。",
  )
]

// ===== Slide 4: 機能 1 2 画面同期と計器盤型コンソール =====
#slide[
  #slide_header("機能 1: 2 画面リアルタイム同期と計器盤型コンソール")

  #set text(size: 18pt)
  #table(
    columns: (0.85fr, 2.05fr),
    align: (left + horizon, left + horizon),
    table.header([構成要素], [役割と特徴]),
    [計器盤型 UI・配色], [40px 1 段バー・PGM タリー・Standby 再開・色覚配慮モード],
    [聴衆用ディスプレイ], [純黒背景にスライドのみ映し、外部モニタ自動配置・全画面対応],
    [低遅延ローカル同期], [BroadcastChannel で遷移・カーテン・拡大・QR・描線を同期],
    [IndexedDB v2 永続化], [メタと PDF を分離保存して F5 復旧し、直近 5 件を即時再開],
  )
  #speaker-note(
    target: 35,
    "### 機能 1：2 画面リアルタイム同期と計器盤型コンソール（1:25 - 2:00）\n\n- 1 つ目の機能は、放送スイッチャー型の 1 段 40px マスターバーと計器盤 UI による 2 画面同期です。\n- 左ペイン上端の PGM タリー帯で送出状態を一目で確認でき、メニューから色覚配慮モードやペイン比率調整を行えます。\n- BroadcastChannel 同期はバックグラウンド時の状態揺らぎを抑えており、IndexedDB v2 の分離保存で F5 更新からの復旧や Standby 画面の直近 5 件再開も高速です。",
  )
]

// ===== Slide 5: 機能 2 発表者ノートと目標時間管理 =====
#slide[
  #slide_header("機能 2: 発表者ノートと目標時間管理")

  #grid(
    columns: (1.02fr, 0.98fr),
    gutter: 1.1em,
    align(left + horizon)[
      - 単一 .typ 埋め込みとスターター 3 種 \
        Plain・Polylux・Touying 雛形を同梱し、E キー編集と直接保存に対応

      - 多様な原稿と書き出し対応 \
        Markdown・Marp・Slidev・pdfpc・JSON 入出力（完了トースト通知）

      - 原稿文字数からの自動目標見積もり \
        日英の読み上げ速度から推奨秒数を算出して一括反映（A+ / A- 拡縮）
    ],
    align(left + horizon)[
      単一 .typ ノート埋め込み例
      #v(0.3em)
      #raw(
        block: true,
        "#import \"typst/package/lib.typ\": *\n#show: enable-presenter-notes\n#presenter-config(\n  duration: 5, last-minutes: 1,\n  qr-url: \"https://example.com\",\n)\n#speaker-note(target: 20)[\n  - 結論を先に述べる\n]",
      )
    ],
  )
  #speaker-note(
    target: 35,
    "### 機能 2：発表者ノートと目標時間管理（2:00 - 2:35）\n\n- 2 つ目は、発表者ノートと目標時間の管理機能です。\n- Typst の `typst/package/lib.typ` を使えば 1 つの PDF に原稿と目標秒数を埋め込め、同梱のスターター 3 種ですぐ始められます。外部 `.md` の `E` キー編集と直接上書き保存に加え、`.md`・`.json`・`.pdfpc` の書き出し完了トーストにも対応しました。\n- 原稿の文字数と英単語数から推奨秒数を自動見積もりして未設定スライドへ一括反映する機能も備えています。",
  )
]

// ===== Slide 6: 機能 3 発表中の強調とステージ制御 =====
#slide[
  #slide_header("機能 3: 発表中の強調とステージ制御")

  #set text(size: 18pt)
  #table(
    columns: (0.48fr, 0.65fr, 1.87fr),
    inset: (y: 0.44em, x: 0.45em),
    align: (center + horizon, left + horizon, left + horizon),
    table.header([キー], [機能], [発表中の活用場面]),
    [B / . / W], [黒・白画面], [質疑時に投影を隠し、プレゼンターリモコン操作にも対応],
    [F], [画面固定], [投影中のスライドを止めたまま手元だけ先送り確認],
    [L / D / S], [強調ツール], [3 色レーザー・5 色ペン（H 非表示 / C 消去）・スポット],
    [Z / 0], [部分拡大], [カーソル中心に最大 4 倍まで高精細拡大し図表を強調],
    [Q / G / O], [QR・一覧], [オフライン QR 投影、仮想化サムネイル一覧（G）・目次（O）],
  )

  #v(0.35em)
  - *安全設計*: 誤操作ガードはメニュー集約、IME 保護 Escape 解除と I / ? ガイドを統合
  #speaker-note(
    target: 40,
    "### 機能 3：強調ツールとステージ制御（2:35 - 3:15）\n\n- 3 つ目は、36px のステージ制御ドックから扱う強調ツールと安全設計です。\n- `B` / `.` の黒画面や `W` の白画面、`F` の画面固定に加え、`L` の 3 色レーザー、`D` の 5 色ペン、`S` のスポットライトを使えます。ツールバーは必要な時だけドック直上に展開します。\n- `Z` で最大 4 倍まで高精細拡大でき、`Q` で配布資料やリポジトリ URL の QR コードをオフライン投影、さらに `G` の仮想化サムネイル一覧やメニュー内の誤操作ガード、IME 保護付き Escape 段階解除で誤動作を防ぎます。",
  )
]

// ===== Slide 7: 機能 4 デュアルペーシングとリハーサル分析 =====
#slide[
  #slide_header("機能 4: デュアルペーシングとリハーサル分析")
  #v(0.25em)

  計器盤型タイマーと全体・スライド別の 2 本のペースバーで進行を可視化できる。
  #v(0.55em)

  - 全体と現在スライドを独立した 3 状態ペースバーで表示（色覚配慮パターン対応）
  - 発表時間・警告残り・学会チャイム（1・2・3 鈴）を設定ポップオーバーへ集約
  - 同一論理スライド内のサブスライド移動ではスライドタイマーを継続計測
  - R キーで滞在時間・訪問回数・目標差分を一覧化し、目標反映や MD / CSV 出力
  #speaker-note(
    target: 35,
    "### 機能 4：デュアルペーシングとリハーサル分析（3:15 - 3:50）\n\n- 4 つ目は、計器盤型タイマーのデュアルペーシングバーと `R` キーのリハーサル分析です。\n- 全体進行と現在スライドを独立した 3 状態のペースバーで表示し、色覚配慮モードではパターン表示にも対応します。設定や学会形式の 1・2・3 鈴チャイムは右上の設定ポップオーバーへ整理しました。\n- サブスライド間はタイマーを継続しつつ、練習後は `R` キーで論理スライド合算の滞在時間を確認し、目標への反映や Markdown / CSV 出力が行えます。",
  )
]

// ===== Slide 8: 機能 5 Typst ライブコンパイルとデスクトップ配布 =====
#slide[
  #slide_header("機能 5: Typst ライブコンパイルとデスクトップ配布")
  #v(0.25em)

  制作中のライブ更新から本番運用・安全なアップデートまで一貫して扱える。
  #v(0.55em)

  - Tauri / Rust で .typ を監視コンパイル（パス指定・`--root` 記憶・安全検証）
  - *Live Compile Guard*: 構文エラー時も直前の正常状態（PDF・描線）を維持
  - Web 版 Watch PDF 更新、Touying 横長分割・サイズ混在 PDF も自動最適化
  - Tauri 版は minisign 署名＋発表中保護付きの*手動承認式自動更新*に対応
  #speaker-note(
    target: 40,
    "### 機能 5：Typst ライブコンパイルとデスクトップ配布（3:50 - 4:30）\n\n- 5 つ目は、Tauri / Rust の `.typ` ライブコンパイルと安全なデスクトップ配布です。\n- カスタム `typst` パス指定やファイル別の `--root` 記憶、許可パス検証付き監視を備え、Live Compile Guard により構文エラー時も直前の正常な PDF と描線を壊さず診断ドロワーだけにエラーを表示します。\n- Web 版は Watch PDF と Touying 自動分割に対応し、Tauri 版は minisign 署名と発表中保護を備えた手動承認式の自動更新に対応しています。",
  )
]

// ===== Slide 9: まとめ =====
#slide[
  #slide_header("まとめ: Typst と汎用 PDF の発表体験を 1 つに")

  - 単一 .typ 原稿から汎用 PDF までローカル完結で統合し、*発表中の視線分散を解消*
  - 計器盤 UI・デュアルペーシング・強調ツール・リハーサル分析を v1.0.0 で統合
  - Web 即試用、オフライン PWA、手動承認更新の Tauri デスクトップ版を用意

  #v(1.6em)
  #align(center)[
    #text(size: 1.3em, weight: "bold")[ご清聴ありがとうございました]
    #v(0.4em)
    お手元のスライド PDF または .typ ファイルを読み込んですぐにお試しいただけます
  ]
  #speaker-note(
    target: 30,
    "### まとめ（4:30 - 5:00）\n\n- 最後にまとめです。Typst Presenter v1.0.0 は、単一 `.typ` 原稿や汎用 PDF、発表原稿、デュアルペーシング、強調ツールをローカルの計器盤画面へ統合しました。\n- 画面内の `I` キー操作ガイドや `?` キーヘルプを参照しながら、Web・PWA・手動承認式自動更新対応の Tauri デスクトップ版ですぐに運用できます。\n- ぜひお手元の PDF や `.typ` ファイルを読み込んでお試しください。ご清聴ありがとうございました。",
  )
]
