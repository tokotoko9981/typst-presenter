# Typst Presenter (`typst-presenter`)

Typst で作成した発表用 PDF スライド（Touying や Polylux など）を中心に、Marp・Slidev・LaTeX Beamer・PowerPoint / Keynote などの汎用 PDF スライドにも対応するローカル完結型の 2 画面プレゼンテーションコンソールです。Web ブラウザ版、PWA（プログレッシブ Web アプリ）版、および Tauri v2 デスクトップ版で動作します。

- Repository: <https://github.com/tokotoko9981/typst-presenter>
- Web / PWA (GitHub Pages): <https://tokotoko9981.github.io/typst-presenter/>
- Desktop Releases (Windows / macOS / Linux): <https://github.com/tokotoko9981/typst-presenter/releases>

---

## クイックスタート（発表者向け）

1. スライドを開く: 上部の「開く」ボタンまたは待機画面（Standby）から PDF ファイルを選択またはドロップします。動作をすぐ試したい場合は「サンプル読込」をクリックしてください。Tauri デスクトップ版で `typst` CLI が導入されている場合は、ボタンから `.typ` ファイルを直接開けます。
2. 聴衆ウィンドウを開く: 右上のディスプレイ選択と「聴衆画面」ボタンで投影用ウィンドウを開きます。聴衆ウィンドウ側では `F` キーまたはダブルクリックで全画面を切り替えられます。
3. 操作方法を確認する: 発表者コンソール上で `I` キーを押すと各パネルの役割を示す UI 操作ガイド、`?` キーを押すとショートカット一覧・ノート書式のリファレンスが開きます。

---

## 主な機能

### 1. 2 画面同期とマルチディスプレイ対応（発表者コンソール・聴衆用ディスプレイ）

- 発表者画面（`#/`）と聴衆用画面（`#/audience?session=<id>`）を、同一オリジン上のローカル通信（`BroadcastChannel`）とブラウザ保存領域（`IndexedDB`）で同期します。外部サーバーへスライドやノートを送信しません。
- Tauri v2 デスクトップ版では OS ネイティブのディスプレイ一覧と再検出アイコンにより、外部プロジェクターや副ディスプレイへ聴衆ウィンドウを自動配置して全画面投影できます。
- ブラウザ実行時は Window Management API（`getScreenDetails`）に対応し、未対応ブラウザでは標準ポップアップ（`window.open`）へフォールバックします。ポップアップがブロックされた場合は URL コピー付き通知トーストから手動で開くか、1 画面のまま発表を継続できます。
- 発表者画面・聴衆画面を `F5` で再読み込みしても直近のスライド位置・分割クロップ設定・カーテン状態を復元します。待機画面（Standby）の「最近開いた資料」から直近 5 件をワンクリックで再開・削除できます。

### 2. 発表者ノートの表示・編集・自動抽出・目標時間見積もり

- 発表者側にのみ Markdown 形式の発表者ノートを整形表示します。
- インライン編集（`E` キー）、文字サイズ調整（`A-` / `A+`）、スライドごとの目標時間（`目標 <秒>`）設定、および原稿文字数からの目標時間自動見積もり（日本語・英語の速度プリセット対応）を備え、ブラウザ内に自動保存します。
- 外部ノートファイル（`.md` / `.markdown` / `.json` / `.pdfpc` v2）の取り込みと、エクスポートメニューからの書き出し（Markdown `.md` / JSON / `.pdfpc`）、ローカル `.md` への直接上書き保存に対応します。Markdown 書き出し時は先頭 YAML メタデータ（YAML frontmatter: `duration` / `lastMinutes`（分単位）、`noteFontSize`、`qrUrl`、`qrLabel`）を保持します。
- PDF 埋め込みノート・単一 `.typ` 対応: 同梱の [`typst/package/lib.typ`](./typst/package/lib.typ)（リポジトリ内互換 shim: [`typst/presenter-notes.typ`](./typst/presenter-notes.typ)）が提供する `#show: enable-presenter-notes` / `#presenter-config` / `#speaker-note` による `#pdf.attach` 埋め込みや PDF 注釈（`Text` / `FreeText`）を抽出します（自分のスライドフォルダへ単体コピーして使う場合は `typst/package/lib.typ` を利用してください）。デスクトップ版（`typst` CLI 導入時）では `typst query` による Polylux / Touying の `<pdfpc>` ラベル抽出にも対応します。
- Marp / Slidev 原稿 `.md` のノート抽出: 書き出した PDF と組み合わせて `.md` 原稿を読み込むと、設定行（`paginate:`, `theme:`, `layout:`, `<!--fit-->` 等）を除外し、HTML コメントおよび `<!-- note: ... -->`・`<!-- target: 秒 -->` をノートとして抽出します。元原稿の本文破壊を防ぐため、直接上書き保存はブロックされます。

### 3. 計器盤型タイマー・学会チャイム・リハーサル時間分析（`R` キー）

- タイマーペインでは残り時間（またはクリックで経過時間）を等幅数字で大きく表示し、直下の 1 行に現在時刻・副タイマー（経過 / 残り）・現在スライド経過時間を集約しています。
- 全体進行に対する水平ペースバーと、発表時間（分）・警告残り時間（分）・自動開始・学会チャイム（警告 1 鈴 / 終了 2 鈴 / 超過+1分 3 鈴、Web Audio API、初期値 OFF）を備えます。開始／一時停止は単一トグルボタンで操作し、詳細設定とチャイムテストはタイマー右上の `⚙` ボタン内に格納しています。
- リハーサル時間分析（`R` キー）では、各スライドの実測滞在時間・訪問回数・目標との差分を一覧表示します。段階表示ページ（同一 `pageLabels` を持つサブスライド群）を 1 つの論理スライドとして合算する切替や、「実測値を目標時間へ反映」、`.md` / `.csv` 形式のレポート出力に対応します。

### 4. ステージ制御（カーテン・ポインター・ズーム・QR・誤操作ガード）

- 左ペイン上端のタリー帯で聴衆画面の出力状態（`OFFLINE` / `ON AIR` / `FROZEN` / `BLACKOUT` / `WHITEOUT`）を色とラベルで表示し、左ペイン最下部の 36px ステージ制御ドックから操作します。
- 黒画面カーテン（`B` / `.`）・白画面カーテン（`W`）・画面固定（`F`: 聴衆画面を現在のスライドで固定したまま手元だけ別ページへ移動）を切り替えられます。
- レーザーポインター（`L`・赤 / 緑 / 青の 3 色切替）は画面比の異なるウィンドウ間でも正規化座標で同期します。
- スポットライト（`S`・クリックで固定、`[` / `]`・ホイールで半径調整）とフリーハンドペン（`D`・5 色・太さ `+/-`・戻す・消去 `C`・表示切替 `H`）は、使用中または描線保持時のみドック直上にツールバーを展開します。
- スライド拡大・パン（`Z`）ではカーソル位置を中心に最大 4 倍まで拡大し、高解像度再描画により数式や図表のぼやけを防ぎます（`0` / `Esc` / ページ送りで解除）。
- Q&A 用 QR コード投影（`Q`）は外部通信なしで SVG の QR コードを生成して聴衆画面へ表示します。誤操作ガード（`Guard`）を有効にすると、発表中の誤リロードやウィンドウ終了を確認ダイアログで防ぎます。

### 5. ライブコンパイルと PDF ホットリロード

- Tauri デスクトップ版（「開く」→「.typ を開く」または待機画面ボタン）: `typst` CLI で `.typ` ファイルを直接監視し、保存のたびに自動再コンパイルします。構文エラー時は直前の正常な PDF・ページ位置・描線を聴衆画面に維持したまま診断ドロワーへエラーを表示します（コンパイル保護）。
- Web 版（「メニュー」→「自動更新」、稼働中は `● LIVE` 表示）: Chromium 系ブラウザの File System Access API を使い、外部の `typst watch` 等で更新されたローカル PDF を自動検知して、現在のページ位置やノートを保ったまま再読込します。

### 6. ナビゲーション・分割クロップ・ペイン比率調整・オフライン PWA

- サムネイル一覧グリッド（`G`）、PDF 見出しアウトライン（`O`）、PDF 内部リンク／外部 URL クリック、数字キー `0-9` + `Enter` 直接ジャンプ、左右ペイン境界のドラッグ比率調整に対応します。
- 1 ページにスライドとノートを並べて出力する Touying / Polylux 形式の横長分割 PDF（縦横比 2.4 超）を自動検出し、`Full` / `Split L|R` / `Split T|B` / 左右・上下入替（`メニュー` 内）を切り替えられます。同一 `pageLabels` を持つサブスライド間のノート共有とタイマー継続にも対応します。
- `vite-plugin-pwa` と同梱 `pdfjs/` アセットにより、初回読込後（またはアプリ導入後）はネットワーク接続なしで動作します。Web 版は [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) で GitHub Pages へ自動デプロイされます。

---

## ブラウザ互換性・デスクトップ版起動時の注意

### ブラウザ機能対応表

| 機能 | Chromium 系（Chrome / Edge / Brave 等） | Firefox / Safari | Tauri v2 デスクトップ版 |
| --- | --- | --- | --- |
| 基本プレゼン機能（PDF 表示・ノート・タイマー・レーザー・スポットライト・ペン・PWA） | 対応 | 対応 | 対応 |
| 「自動更新」PDF ホットリロード（File System Access API） | 対応 | 非対応（手動ファイル再読込へフォールバック） | WebView の File System Access API 実装に準拠（`.typ` ファイルはネイティブ監視に対応） |
| マルチディスプレイ自動配置 | 対応（Window Management API `getScreenDetails`） | 標準ポップアップ（`window.open`）へフォールバック | ネイティブ OS API で自動配置・全画面制御 |

### 未署名デスクトップバイナリの起動について（Windows / macOS）

GitHub Releases で配布している Tauri v2 デスクトップバイナリには、現時点でコード署名（Windows 証明書 / Apple Developer ID 公証）を付与していません。初回起動時に OS の保護機能が警告を表示する場合があります。

- **Windows（Microsoft Defender SmartScreen）**: 「Windows によって PC が保護されました」と表示された場合は、「詳細情報」→「実行」を選択してください。
- **macOS（Gatekeeper）**: 「開発元を検証できないため開けません」と表示された場合は、アプリを右クリック（または Control + クリック）して「開く」を選択するか、システム設定の「プライバシーとセキュリティ」から「このまま開く」を許可してください（必要に応じて `xattr -cr "/Applications/Typst Presenter.app"` を実行）。

---

## 開発・ビルド・テスト手順

### Web / PWA 開発とテスト

```bash
# 依存インストール（pdfjs-dist アセットを public/pdfjs/ へ自動コピー）
npm ci

# 開発サーバーの起動 (http://localhost:5173)
npm run dev

# 型チェックと本番ビルド (dist/ 生成)
npm run typecheck
npm run build

# ユニットテストの実行 (Vitest)
npm test

# Playwright E2E テストの実行
npm run test:e2e

# PWA & Tauri 用アイコンの生成 (public/icon.svg -> PNG / ICO)
npm run icons:generate
```

### Tauri v2 デスクトップアプリ

ローカル開発・ビルドには Rust ツールチェイン（`rustc` / `cargo`）と各 OS のネイティブ依存が必要です。手順の詳細は [docs/DESKTOP_RELEASE.md](./docs/DESKTOP_RELEASE.md) を参照してください。

```bash
# Tauri デスクトップアプリのローカル開発起動
npm run tauri:dev

# Tauri デスクトップアプリのローカルビルド
npm run tauri:build
```

---

## サンプル資料（`examples/`）

- [`examples/lt-typst-presenter.typ`](./examples/lt-typst-presenter.typ) / [`examples/lt-typst-presenter.pdf`](./examples/lt-typst-presenter.pdf) / [`examples/lt-typst-presenter-notes.md`](./examples/lt-typst-presenter-notes.md): Typst Presenter 紹介用の 9 枚構成・5 分間 LT（ライトニングトーク）スライドおよび発表者ノートです。アプリ内の「サンプル読込」から [`public/sample-deck.pdf`](./public/sample-deck.pdf) と [`public/sample-notes.md`](./public/sample-notes.md) として読み込めます。
- [`examples/starters/`](./examples/starters/README.md): 単一 `.typ` 原稿ですぐに始められるスターターテンプレート 3 種（依存なし Plain / Polylux / Touying）。

---

## 主な変更履歴

- **v1.0.0（安定版リリース・アーキテクチャ刷新 ＆ 品質最終硬化）**: ホットリロード世代保護・ファイル監視アンマウント解放・ノート編集 stale closure 解消・`--input`/`--font-path` 改行区切り化・Typst 診断行順序保持・WAI-ARIA 是正（PR-10 / #39）、`useEscapeLayer` による全 UI の Escape 優先度／LIFO／IME 統合およびコントローラ整理・`'remote'` 撤廃・`AudienceSyncCommand` 改名（PR-V1-1 / #40）、`SlideStage`（5 分割）・`useDeckLoader`（4 分割）・Rust `typst/`（6 分割＋`WatchSignal::Stop` 即時監視終了）の責務分離および `PlatformAdapter` ファサード化・`notes ↔ storage` 循環依存（M-12）完全解消（PR-V1-2 / #41）、動的 `import()` 対応の循環ガード硬化・分割先モジュール静的検査追従・未使用ブリッジ整理（PR-V1-3 / #42）、ならびに 4 色セマンティックトークン統一・UI ガイド／モーダル整理・デュアルペーシングバー＆色覚配慮モード・`SyncBridge` バックグラウンドハートビート安定化（#52 / #53 / #54）を完了。
- **v0.7.2（パフォーマンス・ストレージ・CI 基盤・アクセシビリティ強化）**: グローバル `:focus-visible` フォーカスリング・`MasterBar` z-index／Escape レイヤー統一・`AudienceView` 起動時同期レース解消・`start_typst_watch` 許可パス／UNC／symlink 検証（PR-7.5 / #35）、IndexedDB v1→v2 メタ／バイナリ分離（原子 LRU・`deck_blobs` 非接触状態更新）・Slide Grid 仮想化＆roving `tabIndex` キーボード操作・サムネイル並列制限・ノートパーサ統合＆SyncBridge スキーマ正規化（PR-8 / #36）、および Rust CI 2-OS マトリクス化（Ubuntu 22.04 / Windows）・`DesktopBridge` `@tauri-apps/api/core` 移行＆`tauri-mock:*` 本番無効化・Playwright E2E `page.clock` 決定論化・Rust 一時 PDF 分離／出力上限・境界値ガード（PR-9 / #37）を実施。
- **v0.7.1（品質・セキュリティ・性能・Typst UX 強化）**: PDF/Canvas メモリリーク・ファイル保存保全・IndexedDB ハング修正（PR-1）、聴衆同期・フック・Updater 異常系強化（PR-2）、CI/リリース署名ワークフロー硬化（PR-3）、Tauri CSP 有効化・権限最小化・Rust Typst 並行性修正（PR-4）、タイマー／ポインター／インク同期・バンドル最適化（PR-5）、ショートカット統一・モーダルフォーカストラップ・コントラスト／i18n 整合（PR-6）、および Typst `--root` 等コンパイルオプションのファイル別永続化・フォルダピッカー・親参照 `--root` 自動提案・Windows 拡張パス／引用符パス整理・監視重複防止（PR-7 & #33）を実施。
- **v0.7.0（Phase 6B Typst 連携拡充 ＆ 手動承認式自動更新）**: カスタム `typst` バイナリパス指定・OS 別インストールコマンドコピー、Plain / Polylux / Touying の単一ファイルスターター雛形 3 種、`@preview/presenter-notes` パッケージ構造整備（後方互換 shim 付き）、SignPath OSS 署名申請準備、および Tauri v2 `tauri-plugin-updater` による発表中保護付き手動承認式自動更新（非侵襲更新バナー・手動確認 UI・minisign 署名配信）を追加。
- **v0.6.3（操作性・ファイル保護パッチ）**: 日本語 IME 変換中の `Escape`/`Enter` 誤動作防止、`Escape` 段階解除とモーダル表示中の背後ショートカット貫通防止、右下通知バナーとノート下部ボタンの重なり解消、別デッキ切替時のノート誤上書き防止、設定のみサイドカー／同時ドロップ時のノート保護、および Desktop 版 `.typ` 監視フィルタ・Freeze 中ズーム維持の改善。
- **v0.6.2（Phase 6A 品質・保守性強化）**: マスターバーのテーマ／言語切替昇格とタリー色統一、GitHub Actions フル CI 化（Frontend / Rust / Playwright E2E・Node 22 対応）、未使用翻訳キー整理・遅延読込・Vite チャンク分割、および `PresenterConsole.tsx` のコンポーネント／フック分割（5,055 行 → 422 行・`PresenterCommandDispatcher` 導入）。
- **v0.6.0〜v0.6.1（UI 全面刷新・[DESIGN.md](./DESIGN.md)）**: 放送スイッチャー／ステージ計器盤型の 1px タイリング構成（40px 単段マスターバー、Standby 画面、非侵襲トースト、PGM タリー帯、36px ステージ制御ドック、計器盤タイマー、モノクロ HUD 型 UI 操作ガイド、技術リファレンス型ヘルプ）へ刷新。
- **Phase 4（v0.4.x〜v0.5.0）**: 公式サンプル刷新、原稿文字数からの目標時間自動見積もり、左右ペイン分割比率のドラッグ調整。
- **Phase 3（v0.4.0）**: Tauri v2 デスクトップ `.typ` 直接コンパイル監視とコンパイル保護、単一 `.typ` 原稿対応、論理スライド合算。
- **Phase 2（v0.3.0）**: 学会チャイム（Web Audio API）、スライド拡大・パン（`Z`）、レーザー色切替、隣接ページ先読み、Q&A 用 QR コード投影、2px プログレスバー。
- **Phase 1（v0.2.1）**: 黒画面アイコン改善、プレゼンターリモコン互換ショートカット、聴衆画面フルスクリーン時 UI 非表示、基盤整理。

---

## Code signing policy

- **Current status**: Desktop installers published on GitHub Releases are currently unsigned; we are preparing an application to the [SignPath Foundation](https://signpath.org/) free open-source code signing program for Windows installers. See [`docs/SIGNPATH_APPLICATION.md`](./docs/SIGNPATH_APPLICATION.md) for the checklist and planned signing workflow.
- **Privacy & local-first policy**: Slides, speaker notes, timer state, and annotations are processed strictly locally; no telemetry, usage analytics, personal data, or presentation content is ever transmitted to external servers. On startup (and when manually triggered by the user), the desktop app only fetches `latest.json` from GitHub Releases to check for available updates; downloading, installing, and restarting for an update only occur after explicit user approval. The Web/PWA build and offline environments perform no update network requests, and no other network connections are made unless explicitly requested by the user (for example, opening an external link inside a PDF).
- **Team roles (SignPath policy)**:
  - **Authors / Committers**: `@tokotoko9981`
  - **Reviewers**: `@tokotoko9981`
  - **Approvers**: `@tokotoko9981` (single-maintainer OSS project; planned signing requests are restricted to clean GitHub Actions builds triggered from `v*` tags via [`.github/workflows/release-desktop.yml`](./.github/workflows/release-desktop.yml) and require manual approval in SignPath before signing)
- **Security & build provenance**: All official release binaries are built cleanly from public source via GitHub Actions (`.github/workflows/release-desktop.yml`). Vulnerability reporting guidelines are documented in [`SECURITY.md`](./SECURITY.md) and community standards in [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

---

## License

本プロジェクトは MIT License のもとで公開されています。詳細は [`LICENSE`](./LICENSE) を参照してください。
