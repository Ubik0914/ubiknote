---
title: テーマ
group: カスタマイズ
order: 2
description: 画面の色を 41 種類のテーマから選ぶか自分で作成する方法です。
---

## テーマ一覧

設定の「外観」で選択します。一覧の項目にカーソルを合わせると画面がそのテーマに変更されます。どのテーマにもライトとダークがあります。

> [!abstract]- 選択できるテーマ（41 種類）
> Andromeda / Ayu / Ayu Mirage / Catppuccin / Catppuccin Frappé / Catppuccin Macchiato / Charcoal / Cobalt2 / Dark Modern / Dracula / Ember / Everforest / Flexoki / Graphite / Gruvbox / Gruvbox Material / Harbor / Harbor Dusk / Horizon / Kanagawa / Monokai / Night Owl / Nightfox / Nord / One Dark / Oxocarbon / Palenight / Poimandres / Quiet Light / Rosé Pine / Rosé Pine Moon / Slate / Solarized / Spectrum / SynthWave '84 / Terracotta / Tokyo Night / Tokyo Night Moon / Tokyo Night Storm / Tomorrow / Workbench

## カスタムテーマ

設定の「外観」の「カスタムテーマを作成」で自分のテーマを作成できます。

1. 「新しいテーマ」を選択して名前を入力します
2. ライトとダークのそれぞれで色を選択します。選択した色は横のプレビューにすぐ反映されます
3. 「保存」を押し「このテーマを使用」を押します

「使用中のテーマから始める」を押すといま使っているテーマの色から始められます。

- 選択できる色は背景・文字・メインカラー（ボタンや選択している項目）・リンク・見出し・強調・枠線・補助の文字・コードの背景・エラー・警告・成功の 12 色です
- サイドバーの濃淡やボタンの明暗は選択した色から作られます
- 文字と背景のコントラストが 4.5:1 より低い場合はそのことが表示されます
- テーマは `.workspace-md/themes/<名前>/` に保存されるのでほかの端末でも利用できます

## テーマ作成者向け

`theme.css` を直接書いてテーマを作成する場合の情報です。

### テーマのファイル

```
.workspace-md/themes/<名前>/
├── manifest.json   名前と色
└── theme.css       ライト用の .theme-<名前> と、ダーク用の .theme-<名前>.dark
```

`theme.css` で読み込まれるのは決まった変数と 16 進数の色だけです。ほかのルール・セレクタ・`url()`・`@import` は読み込まれません。

自分で動かしている場合は `.axisnote/themes/` にテーマを置き `app/globals.css` の `@import` とテーマの一覧に追加するとすべての利用者が選択できるテーマになります。

### 動きの速さ

`theme.css` で次の変数を編集するとアプリ全体の動きの速さが変更されます。

| 変数 | 既定 | 使いどころ |
| --- | --- | --- |
| `--wsd-dur-1` | 120ms | 移動しないもの（ポインタが乗ったときの色や影） |
| `--wsd-dur-2` | 180ms | ほとんどの出入り |
| `--wsd-dur-3` | 240ms | シート・引き出し・パネル |
| `--wsd-dur-4` | 320ms | 画面を横切るもの |
| `--wsd-ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | 出てくるもの（ほぼすべて） |
| `--wsd-ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | 去っていくもの |
| `--wsd-ease-io` | `cubic-bezier(0.4, 0, 0.6, 1)` | 自分で往復するもの |

```css
/* ゆっくり動くテーマ */
.theme-slow {
  --wsd-dur-1: 200ms;
  --wsd-dur-2: 320ms;
  --wsd-dur-3: 420ms;
  --wsd-dur-4: 560ms;
}
```

OS で「視差効果を減らす」をオンにしている場合は長さの変数がすべて 1ms になり動きがなくなります。

### 画面の色の役割

画面の灰色は役割ごとの変数で決まります。`--color-zinc-50`〜`950` を編集すると画面全体の灰色が役割の変数を編集するとその役割の色だけが変更されます。どちらも `html.theme-…` と `html.theme-….dark` の両方に記述します。

> [!abstract]- 役割の変数の一覧（24 個）
> | 役割 | 変数 | 使いどころ | 既定（ライト／ダーク） |
> | --- | --- | --- | --- |
> | 文字 | `--wsd-ink-strong` | 題名などいちばん濃い文字 | 900／50 |
> |  | `--wsd-ink` | ふつうの文字 | 900／100 |
> |  | `--wsd-ink-soft` | 本文より一段弱い文字 | 700／300 |
> |  | `--wsd-ink-secondary` | 補足の文字 | 600／400 |
> |  | `--wsd-ink-muted` | 説明や件数などの控えめな文字 | 500／400 |
> |  | `--wsd-ink-faint` | アイコンや目立たせない文字 | 400／500 |
> |  | `--wsd-ink-label` | 設定の行の見出しやメニューの項目 | 700／200 |
> |  | `--wsd-ink-detail` | 表の見出しなど補足の中で目立たせる文字 | 600／300 |
> |  | `--wsd-ink-hint` | 空のときの案内や選択できない項目 | 400／600 |
> |  | `--wsd-ink-quiet` | パスや件数・ショートカットなど行の横に添える文字 | 400／400 |
> |  | `--wsd-ink-dim` | `--wsd-ink-quiet` より一段濃い添え書き | 500／500 |
> | 線 | `--wsd-line` | 枠線 | 200／700 |
> |  | `--wsd-line-subtle` | 区切り線 | 200／800 |
> |  | `--wsd-line-strong` | 塗りの上でも表示される枠線 | 300／600 |
> |  | `--wsd-line-control` | 入力欄や選択欄の枠線 | 300／700 |
> | 塗り | `--wsd-fill` | 選択中や押下中の行の背景 | 100／800 |
> |  | `--wsd-fill-soft` | ポインタを重ねた行の背景 | 50／800 |
> |  | `--wsd-fill-strong` | 読み込み中の仮表示やスライダーの溝 | 200／800 |
> | 面 | `--wsd-surface` | カードやダイアログの地 | 白／900 |
> |  | `--wsd-surface-raised` | カードの上に出るメニューの地 | 白／800 |
> |  | `--wsd-surface-deep` | いちばん奥のパネルの地 | 白／950 |
> |  | `--wsd-inverse` | 濃い地に白い文字のボタン | 900／白 |
> |  | `--wsd-inverse-hover` | そのボタンにポインタを重ねたとき | 700／200 |
> |  | `--wsd-on-inverse` | そのボタンの文字 | 白／900 |

役割の変数をまだ使っていない画面もあります。そのためいまは zinc の段階を編集するほうが広い範囲の色が変更されます。
