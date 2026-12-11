# Typst Presenter デスクトップアプリ（Tauri v2）ビルド・リリースガイド

`typst-presenter`（アプリ表示名: Typst Presenter）は、Web / PWA（プログレッシブ Web アプリ）版に加えて Tauri v2 によるネイティブデスクトップアプリ構成を備えています。デスクトップ版では、OS ネイティブのマルチディスプレイ検出、聴衆ウィンドウ（`audience`）の物理モニタ自動配置、フルスクリーン制御を利用できます。

---

## 1. ビルド前提条件

Web / PWA 版の開発は Node.js 22 以上のみで実行できます。デスクトップバイナリのローカルビルドにのみ、Rust stable（`rustup` / `rustc` / `cargo`）と各 OS のネイティブ依存が必要です。ローカル環境に Rust が未導入の場合は、GitHub Actions（[`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml)）でクロスプラットフォームのビルドとリリース配布を行えます。

### Windows

1. Microsoft Visual Studio C++ Build Tools: Visual Studio Installer で「C++ によるデスクトップ開発（Desktop development with C++）」ワークロード（MSVC：Microsoft Visual C++ コンパイラおよび Windows SDK）を導入します。
2. Microsoft Edge WebView2: Windows 11 では標準搭載です。Windows 10 等で未導入の場合のみ Microsoft 公式の WebView2 Evergreen Bootstrapper を導入してください。
3. Rust (`rustup`): `rustup-init.exe` 等から `stable` ツールチェイン（`x86_64-pc-windows-msvc`）を導入します。

### macOS

1. Xcode Command Line Tools:
   ```bash
   xcode-select --install
   ```
2. Rust (`rustup`): Apple Silicon / Intel 両対応でビルドする場合は、クロスコンパイル用ターゲットを追加します。
   ```bash
   rustup target add aarch64-apple-darwin
   rustup target add x86_64-apple-darwin
   ```

### Linux（Ubuntu 22.04 基準）

`libwebkit2gtk-4.1-dev` をはじめとするシステム依存パッケージを導入します（[`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml) と同一構成）。

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  patchelf \
  build-essential \
  curl \
  wget \
  file \
  libxdo-dev \
  libssl-dev
```

---

## 2. ローカル開発・ビルド手順

Rust と各 OS の依存が揃った環境でリポジトリルートから実行します。

```bash
# 1. フロントエンド依存のインストール（pdfjs-dist アセットコピーを含む）
npm ci

# 2. （アイコン SVG を変更した場合）PWA & Tauri アイコンの再生成
npm run icons:generate

# 3. Tauri デスクトップアプリのローカル開発起動
npm run tauri:dev

# 4. 本番用デスクトップインストーラー / バイナリのビルド
npm run tauri:build
```

- `npm run tauri:dev` は [`scripts/run-tauri.mjs`](../scripts/run-tauri.mjs) 経由で `node_modules/@tauri-apps/cli` に固定したローカルの Tauri CLI を `dev` サブコマンドで直接起動し、`~/.cargo/bin` へのパスを補完します。実行前に `src-tauri/tauri.conf.json` の開発ポート（`5173`）が空いているかを確認し、`beforeDevCommand`（`npm run dev`, `http://localhost:5173`）と Tauri ウィンドウを起動します。
- `npm run tauri:build` も [`scripts/run-tauri.mjs`](../scripts/run-tauri.mjs) 経由でローカル固定版の `@tauri-apps/cli` に `build` を渡して実行します。`beforeBuildCommand`（`npm run build`）で `dist/` を生成したあと、OS ごとのインストーラー・バンドルを `src-tauri/target/release/bundle/` 配下に出力します。
- フロントエンド（[`src/core/platform/DesktopBridge.ts`](../src/core/platform/DesktopBridge.ts)）は Tauri コマンド呼び出しに `window.__TAURI_INTERNALS__?.invoke`、イベント購読に `@tauri-apps/api/event` を使用します。ブラウザ実行時は Web Window Management API（`getScreenDetails`）および `window.open()` へ自動フォールバックします。

---

## 3. `src-tauri/` 構成ファイルの概要

| ファイル | 役割 |
| --- | --- |
| [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml) | クレート名 `typst-presenter`（`v0.7.1`, MIT）、ライブラリ `typst_presenter_lib`（`staticlib`, `cdylib`, `rlib`）、`tauri` v2・`tauri-plugin-dialog`・`tauri-plugin-single-instance`・`tauri-plugin-updater` v2・`tauri-plugin-process` v2（デスクトップ限定）・`notify`・`serde`・`serde_json`・`tauri-build` v2 の依存定義 |
| [`src-tauri/build.rs`](../src-tauri/build.rs) | `tauri_build::build()` によるビルド時スキーマ・リソース生成 |
| [`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json) | Tauri v2 設定。`productName: "Typst Presenter"`, `identifier: "io.github.tokotoko9981.typst-presenter"`, メインウィンドウ `main`（`1440x900`・最小 `1024x680`）、`app.security.csp`（`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost blob: data:`, `object-src 'none'`, `frame-ancestors 'none'` 等）、`frontendDist: "../dist"`、`bundle.createUpdaterArtifacts: true`、`plugins.updater`（GitHub Releases `latest.json` エンドポイント + minisign 公開鍵）、アイコン 6 ファイル構成（`.icns` 含む）、Windows NSIS（`installMode: "currentUser"`, `English` / `Japanese`） |
| [`src-tauri/capabilities/default.json`](../src-tauri/capabilities/default.json) | `main` ウィンドウのみに限定した最小権限セット（`core:event:allow-listen`, `core:event:allow-unlisten`）。ウィンドウ操作・ダイアログは Rust 側コマンド経由で実行 |
| [`src-tauri/capabilities/audience.json`](../src-tauri/capabilities/audience.json) | `audience` ウィンドウ向けの最小権限セット（`permissions: []`） |
| [`src-tauri/capabilities/updater.json`](../src-tauri/capabilities/updater.json) | `main` ウィンドウのみに限定した Updater / 再起動権限（`updater:default`, `process:allow-restart`, `core:resources:allow-close`）。聴衆ウィンドウ（`audience`）へは付与しない |
| [`src-tauri/src/main.rs`](../src-tauri/src/main.rs) | エントリーポイント。Release ビルド時の Windows コンソール非表示設定と `typst_presenter_lib::run()` 呼び出し |
| [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs) | 単一インスタンス制御（`tauri-plugin-single-instance`）・`tauri-plugin-updater`・`tauri-plugin-process`・`CloseGuardState`・`TypstWatchState`・`AllowedPathsState`・`LaunchFileState` 初期化とコマンド登録 |
| `src-tauri/src/commands/*` | `window.rs`（マルチディスプレイ・聴衆ウィンドウ制御・OS ネイティブフルスクリーン検知・終了ガード）、`typst.rs`（OS 標準パス補完付き `typst` CLI 検出・フォルダ選択・許可パス検証付き監視・ライブコンパイル）、`files.rs`（起動引数・`AllowedPathsState` による許可パス検証付きローカル `.md`/バイナリ読み書き） |
| `src-tauri/icons/*` | `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.png`, `icon.ico` |

### `src-tauri/src/commands/` の主な登録コマンド

- `window.rs`: `list_monitors`, `open_audience_window`, `close_audience_window`, `set_audience_fullscreen`, `is_audience_fullscreen`, `is_any_window_fullscreen`（全ウィンドウの OS ネイティブフルスクリーン検知・発表中アップデート保護に使用）, `get_platform_info`, `set_close_guard`, `force_close_app`
- `typst.rs`: `check_typst_cli`, `list_typst_fonts`, `pick_typst_file`, `pick_typst_binary`, `pick_directory`, `start_typst_watch`, `stop_typst_watch`, `read_compiled_pdf`
- `files.rs`: `get_launch_file`, `pick_notes_file`, `read_local_text_file`, `write_local_text_file`, `read_local_binary_file`

---

## 4. GitHub Actions によるリリース自動化

### デスクトップ版クロスプラットフォームリリース（`.github/workflows/release-desktop.yml`）

[`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml) は `v*` タグの push（または Actions タブからの `workflow_dispatch`）で起動し、まず `verify` ジョブでマニフェスト・タグのバージョン一致、署名シークレット設定、Frontend 型チェック・ユニットテスト、Rust テストを検証します。通過後、`publish-tauri` ジョブで以下の 4 ターゲットを並列ビルドして GitHub Release にアップロードします。

- Windows: `windows-latest`
- Linux: `ubuntu-22.04`（`libwebkit2gtk-4.1-dev` 等を自動インストール）
- macOS (Apple Silicon): `macos-latest` (`--target aarch64-apple-darwin`)
- macOS (Intel): `macos-latest` (`--target x86_64-apple-darwin`)

ワークフロー内では `npm ci` で導入したローカル固定版の `@tauri-apps/cli` を使用し、`npx --no-install tauri icon public/icon-512.png` で各 OS 向けアイコン（macOS `.icns` 等を含む）を生成したうえで、コミット SHA 固定の `tauri-apps/tauri-action`（`projectPath: '.'`, `tauriScript: npx --no-install tauri`）により `Typst Presenter v__VERSION__` のリリースを作成・添付します。

#### 自動更新（`tauri-plugin-updater`）の署名・`latest.json` 生成

`src-tauri/tauri.conf.json` で `bundle.createUpdaterArtifacts: true` と `plugins.updater.pubkey`（minisign 公開鍵）を有効化しており、リリースビルド時は秘密鍵で生成された署名ファイル（`.sig`）と更新マニフェスト `latest.json` が各プラットフォーム向けインストーラーとともにアップロードされます。

- **必須 GitHub Repository Secrets**（Settings → Secrets and variables → Actions）:
  - `TAURI_SIGNING_PRIVATE_KEY`: minisign 秘密鍵（`~/.tauri/typst-presenter.key` の内容）
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: 鍵生成時に設定したパスワード
- **鍵ペアの生成（初回または鍵ローテーション時のみ、リポジトリ外に保存）**:
  ```bash
  npx --yes @tauri-apps/cli@2 signer generate -w ~/.tauri/typst-presenter.key
  ```
  生成された `.key.pub` の内容を `src-tauri/tauri.conf.json` の `plugins.updater.pubkey` に設定し、`.key` 本体（秘密鍵）は絶対にリポジトリへコミットしないでください。なお、ローカル環境で `npm run tauri:build` を実行する際も環境変数 `TAURI_SIGNING_PRIVATE_KEY`（および必要に応じて `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）の指定が必要です。
- **将来の Authenticode 署名（SignPath）との併用順序**:
  Windows コード署名を組み込む場合は、必ず **未署名ビルド → Authenticode 署名 → 署名済みバイナリに対する Tauri Updater 署名（`.sig` / `latest.json`）生成** の順序を厳守してください。

#### Draft リリース（`releaseDraft: true`）による検証フロー

初回検証時の誤公開を防ぐため、ワークフローのデフォルトは **`releaseDraft: true`** に設定されています。

1. [`package.json`](../package.json)・[`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json)・[`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml) の `version`（例: `0.7.0`）が公開したいバージョンと一致していることを確認し、必要なら更新してコミットします。
2. 対応する `v*` タグを作成してプッシュします（または Actions タブから `workflow_dispatch` を手動実行します）。
   ```bash
   git tag -a v0.7.0 -m "Release v0.7.0"
   git push origin v0.7.0
   ```
3. GitHub の Actions タブで `Release Desktop App`（`publish-tauri`）の 4 ターゲットすべてが成功したことを確認します。
4. Releases ページに作成された Draft（下書き）リリースを開き、Windows / macOS（arm64 & x64）/ Linux のインストーラー、対応する `.sig` ファイル、および `latest.json` が揃っていることと実機で起動・更新検証できることを確認したうえで、「Publish release」をクリックして公開します。
5. 自動公開へ切り替えたい場合は、検証完了後に `.github/workflows/release-desktop.yml` の `releaseDraft: true` を `releaseDraft: false` へ変更してください。

---

## 5. GitHub Pages への Web / PWA 自動デプロイ（`.github/workflows/deploy.yml`）

Web ブラウザ版およびオフラインインストール可能な PWA 版は、[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) によって GitHub Pages（<https://tokotoko9981.github.io/typst-presenter/>）へ静的ホスティングされます。

- トリガー: `main` ブランチへの push、および手動実行（`workflow_dispatch`）。
- ビルド処理: リポジトリルートで `npm ci` → `npm run build`（`vite.config.ts` の `base: './'` と `vite-plugin-pwa` により、`pdfjs/` アセットとサンプル資料を同梱した `dist/` を生成）を実行し、`actions/upload-pages-artifact`（`path: dist`）と `actions/deploy-pages` で `github-pages` 環境へ公開します。
- 初回設定: GitHub リポジトリの「Settings → Pages → Build and deployment → Source」を「GitHub Actions」に設定しておく必要があります。

---

## 6. 継続的インテグレーション（`.github/workflows/ci.yml`）

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) は `main` ブランチへの push および Pull Request ごとに、**Frontend（型チェック・ユニットテスト・本番ビルド）**・**Rust（Tauri ユニットテスト）**・**Playwright E2E（`--workers=1`）** の 3 ジョブを並列実行して品質を検証します。

Windows コード署名（SignPath Foundation OSS 申請）に関する準備状況と将来のリリース連携設計は [`docs/SIGNPATH_APPLICATION.md`](./SIGNPATH_APPLICATION.md) を参照してください。
