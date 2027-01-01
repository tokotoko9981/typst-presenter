# SignPath Foundation OSS コード署名申請準備ガイド

本ドキュメントは、Typst Presenter の Windows デスクトップインストーラー（`.exe` / `.msi`）に対して [SignPath Foundation](https://signpath.org/) の OSS 無料コード署名プログラムを申請するための要件チェックリスト、申請フォーム下書き、および将来のリリースワークフロー設計メモをまとめたものです。

---

## 1. SignPath Foundation OSS 要件チェックリスト

| 要件 | 現状 | 根拠・対応箇所 |
| --- | --- | --- |
| 公開 OSS リポジトリ | 充足 | <https://github.com/tokotoko9981/typst-presenter> |
| OSI 承認ライセンス | 充足 | [`LICENSE`](../LICENSE)（MIT License） |
| 非商用・無償配布 | 充足 | GitHub Pages / GitHub Releases で無償公開 |
| 正式リリース・CI ビルド実績 | 充足 | `v0.6.1`〜`v0.7.2` を [`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml) で自動ビルド・配布済み（最新公開 `v0.7.2` 17 アセット）。`v1.0.0`（`4765eee`）は CI `53150555452`（4/4 PASS）・Pages `53150555642`（2/2 PASS）・`Release Desktop App` `53151327437`（17/17 アセット生成）通過済みで先行公開準備中（公開後に利用実績・外部言及を積んで SignPath へ申請し、`v1.0.1` 以降で Authenticode 署名を導入予定） |
| セキュリティ報告窓口 | 充足 | [`SECURITY.md`](../SECURITY.md) |
| 行動規範（Code of Conduct） | 充足 | [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) |
| コード署名ポリシーの明示 | 充足 | [`README.md`](../README.md#code-signing-policy)（`## Code signing policy`） |
| プライバシー・テレメトリ方針 | 充足 | テレメトリ・利用統計・個人データ・プレゼン内容の外部送信なし。デスクトップ版は起動時・手動確認時に GitHub Releases の `latest.json` のみ参照し、更新適用は明示承認後のみ実行（Web/PWA 版・オフライン環境では更新通信なし、`README.md` / `SECURITY.md` に明記） |
| GitHub Actions からのビルド再現性 | 充足 | `npm ci` + `Cargo.lock` 固定、`windows-latest` 上でクリーンビルド |

---

## 2. チームロール定義（SignPath 規定）

SignPath Foundation の OSS プログラムでは、以下のロールとビルドポリシーを明示します。

- **Committers / Authors**: `@tokotoko9981`（プロジェクトメンテナー）
- **Reviewers / Approvers**: `@tokotoko9981`（単独メンテナーの OSS プロジェクトとして、署名対象は `v*` タグから GitHub Actions でクリーンビルドされた成果物に限定し、SignPath 側で承認ステップを経由して署名）
- **Build System**: GitHub Actions（[`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml)）

---

## 3. 申請フォーム下書き（英語・提出用）

SignPath Foundation OSS プログラム（要件: <https://signpath.org/terms> / 概要: <https://signpath.org/about/>・<https://signpath.io/solutions/open-source-community>）へ申請する際の下書きです。提出前に連絡先メールアドレスと最新リリースバージョン（現行公開 `v0.7.2` / 公開準備中 `v1.0.0`）を確認してください。

- **Project Name**: `Typst Presenter`
- **Project Website / Repository**: `https://github.com/tokotoko9981/typst-presenter`
- **License**: `MIT`
- **Project Description**:
  > Typst Presenter is a free, open-source, local-first dual-screen presentation console designed for Typst slides (Touying, Polylux, and plain Typst) as well as standard PDF decks. Built with React, TypeScript, and Tauri v2, it provides multi-display audience projection, speaker notes, pacing timers, stage annotations, and optional local Typst live compilation without transmitting user slides or notes to external servers.
- **Target Artifacts**:
  > Windows desktop installers (`.exe` NSIS setup and `.msi` installer) built from source via GitHub Actions (`.github/workflows/release-desktop.yml`) on tagged releases (`v*`).
- **Code Signing Policy URL**:
  > `https://github.com/tokotoko9981/typst-presenter#code-signing-policy`
- **Privacy / Telemetry Statement**:
  > Typst Presenter processes all slides, speaker notes, and annotations locally and never transmits telemetry, usage analytics, personal data, or presentation content to external servers. On startup (and on manual check), the desktop app only fetches `latest.json` from GitHub Releases to check for the latest version; downloading, installing, and restarting update binaries only run after explicit user approval. The Web/PWA build and offline environments perform no update network requests, and no other network connections are made unless explicitly requested by the user (e.g., opening an external link inside a PDF).

---

## 4. 将来の `.github/workflows/release-desktop.yml` 連携設計メモ

SignPath Foundation の承認後に Windows コード署名を組み込む際は、**Tauri Updater の署名（`.sig` / `latest.json`）との実行順序**に注意する必要があります。

### 最重要制約: Authenticode 署名 → Tauri Updater 署名の順序厳守

Windows Authenticode 署名は `.exe` / `.msi` ファイルのバイナリ内容自体を変更します。そのため、Tauri Updater 用の署名ファイル（`.sig`）と `latest.json` を先に生成してしまうと、Authenticode 署名後にハッシュ・署名が不一致となり、自動更新が失敗します。

必ず以下の順序でパイプラインを構成します。

1. **`windows-latest` で未署名インストーラーをビルド**:
   - `tauri build` を実行し、`src-tauri/target/release/bundle/nsis/*.exe` および `msi/*.msi` を生成する。
2. **SignPath へ署名リクエストを送信し、署名済みバイナリを取得**:
   - GitHub Actions 監査ログ評価用に [SignPath GitHub App](https://github.com/apps/signpath) を対象リポジトリへ導入したうえで、`signpath/github-action-submit-signing-request` 等を用いて未署名インストーラーを提出し、承認完了後に Authenticode 署名済みの `.exe` / `.msi` を取得する。
3. **署名済みバイナリに対して Tauri Updater 署名（`.sig` / `latest.json`）を生成**:
   - Authenticode 署名済みの `.exe` / `.msi` を入力として `tauri signer sign` を実行し、対応する `.sig` と `latest.json` の Windows エントリを生成する。
4. **GitHub Release へアップロード**:
   - Authenticode 署名済みインストーラー、`.sig`、および `latest.json` を GitHub Release へ添付する。

### 承認後に登録する GitHub Actions Secrets（予定）

- `SIGNPATH_API_TOKEN`
- `SIGNPATH_ORGANIZATION_ID`
- `SIGNPATH_PROJECT_SLUG`
- `SIGNPATH_SIGNING_POLICY_SLUG`

### 承認後の `README.md` 更新事項

SignPath Foundation の審査を通過し署名済みバイナリの配布を開始したタイミングで、`README.md` の `## Code signing policy` に以下の一文（SignPath 規定クレジット）を明記します。

> Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).
