# Typst Presenter Starter Templates

単一 `.typ` ファイルだけでスピーカーノート・目標時間・タイマー設定を PDF へ埋め込めるスターターテンプレートです（要 Typst `0.14.0` 以上）。

| テンプレート | 用途・特徴 | 外部パッケージ |
| --- | --- | --- |
| [`plain-starter.typ`](./plain-starter.typ) | 標準 Typst のみの最小構成。オフライン環境でそのままコンパイル可能 | なし |
| [`polylux-starter.typ`](./polylux-starter.typ) | `#pause` / `#uncover` による段階表示付き Polylux 構成 | `@preview/polylux:0.4.0` |
| [`touying-starter.typ`](./touying-starter.typ) | Touying `simple-theme` 構成（Touying 側の `#speaker-note` との衝突を避けるため `speaker-note as tp-note` でエイリアス） | `@preview/touying:0.6.1` |

## コンパイル例（リポジトリルートから実行）

```bash
typst compile --root . examples/starters/plain-starter.typ plain-starter.pdf
typst compile --root . examples/starters/polylux-starter.typ polylux-starter.pdf
typst compile --root . examples/starters/touying-starter.typ touying-starter.pdf
```

Tauri デスクトップ版で直接開く場合は、Typst ライブコンパイルドロワーの `--root` にリポジトリルート（または `presenter-notes.typ` を含む共通親ディレクトリ）を指定してください。
