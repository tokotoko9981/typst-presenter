# Typst Universe (`@preview/presenter-notes`) 公開手順メモ

`typst/package/` は Typst Universe（`typst/packages` リポジトリ）の `packages/preview/presenter-notes/0.1.0/` へそのままコピーして PR 提出できる構成になっています。外部リポジトリへの PR 提出はユーザー確認後に手動で行ってください。

---

## 1. パッケージ構成（`typst/package/`）

- `typst.toml`: パッケージマニフェスト（`name = "presenter-notes"`, `version = "0.1.0"`, `compiler = "0.14.0"`, `license = "MIT"`）
- `lib.typ`: 本体実装（パッケージルート外 `../` への参照なし）
- `README.md`: 英語パッケージドキュメント（Quick Start / Polylux・Touying 併用 / API）
- `LICENSE`: MIT License
- `template/main.typ`: テンプレート雛形（`typst.toml` の `exclude` により現在はライブラリ単体パッケージ構成。テンプレート付き公開にする場合は下記手順で `thumbnail.png` を生成）

リポジトリ内の既存参照（`typst/presenter-notes.typ`）は `#import "package/lib.typ": ...` の薄い互換 shim として維持しています。

---

## 2. ローカル `@local` インストール検証（任意）

`typst/package/` を Typst のローカルパッケージディレクトリへ配置して `#import "@local/presenter-notes:0.1.0": ...` で動作確認できます。

- **Windows**: `%APPDATA%\typst\packages\local\presenter-notes\0.1.0\`
- **macOS**: `~/Library/Application Support/typst/packages/local/presenter-notes/0.1.0/`
- **Linux**: `~/.local/share/typst/packages/local/presenter-notes/0.1.0/`

---

## 3. `typst/packages` への PR 提出チェックリスト

1. `typst/packages` をフォークし、`packages/preview/presenter-notes/0.1.0/` へ `typst/package/` の内容をコピーする。
2. テンプレート付きパッケージ（`typst init @preview/presenter-notes:0.1.0` 対応）にする場合：
   - `typst compile --pages 1 template/main.typ thumbnail.png` でサムネイルを生成する（`@local` 経由または公開前検証用パスでビルド）。
   - `typst.toml` の `exclude` から `"template/"` を外し、`[template]` セクション（`path = "template"`, `entrypoint = "main.typ"`, `thumbnail = "thumbnail.png"`）を追加する。
3. ライブラリ単体で公開する場合は、`template/` ディレクトリをコピー対象から除外した状態（現行の `typst.toml` のまま）で PR を作成する。
4. `typst/packages` の PR テンプレートと自動チェック（パッケージサイズ・ライセンス・メタデータ・コンパイル）を通過させる。
