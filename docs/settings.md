---
title: 設定
group: カスタマイズ
order: 1
description: 設定で変更できる項目とその保存先です。
---

`⌘,` で開きます。変更は下の「保存」か `⌘S` でワークスペースに保存されほかの端末にも反映されます。

## 一般と外観

| 項目 | キー | 値 | 初め |
| --- | --- | --- | --- |
| 言語 | `language` | auto・en・ja | auto |
| 日付の書き方 | `dateFormat` | `YYYY-MM-DD` など | 言語に合わせる |
| テーマ | `cssTheme` | [テーマ](/docs/themes) | Default |
| 背景写真 | `backgroundImage` | ワークスペースの画像 | なし |
| 背景写真の上の色の濃さ | `backgroundVeil` | 0〜100% | 72% |

ライトとダークは画面の切り替えボタンで変更します。

## 文字

| 項目 | キー | 値 | 初め |
| --- | --- | --- | --- |
| インターフェース | `interfaceFont` | 一覧のフォント | Default |
| 本文 | `noteFont` | 一覧のフォント | Default |
| 等幅（コード・frontmatter） | `codeFont` | 一覧のフォント | Default |
| 本文のサイズ | `noteFontSize` | 13〜22px（この端末のみ） | 16 |
| 行間 | `noteLineHeight` | 120〜220% | 170 |
| コードブロックの行間 | — | 100〜220% 5 刻み（この端末のみ） | 本文の行間と同じ |
| ノートの幅 | `noteWidth` | 40〜100% 5 刻み（PC のみ） | 100 |

フォントの一覧では各フォントがそのフォントで表示されます。選択している間は画面がそのフォントに変更されます。

> [!info]- 選択できるフォント
> | 種類 | フォント |
> | --- | --- |
> | 端末のフォント | Default・Gothic・Mincho・Serif・Rounded・Humanist・Geometric・Classic・Slab・Condensed・Handwriting・Elegant・Monospace・Typewriter・Hack Nerd Font |
> | 日本語 Web フォント | Noto Sans JP・Noto Serif JP・BIZ UDPGothic・BIZ UDPMincho・Zen Kaku Gothic New・Zen Maru Gothic・Zen Old Mincho・Shippori Mincho・M PLUS 1・M PLUS Rounded 1c・Kosugi Maru・Sawarabi Mincho・Klee One・Yomogi・DotGothic16 |
> | 欧文 Web フォント | Inter・Atkinson Hyperlegible・Lora・Merriweather・Source Serif 4・Literata |
> | 等幅 Web フォント | JetBrains Mono・Fira Code・IBM Plex Mono・Source Code Pro |
>
> Web フォントは選択したときだけ Google Fonts から読み込まれます。

手元のフォントファイル（.ttf・.otf・.woff・.woff2 10 MB まで）は「フォントファイルを追加」でワークスペースに追加できます。

## 保存とノートの置き場所

| 項目 | キー | 値 | 初め |
| --- | --- | --- | --- |
| 自動保存までの時間 | `autosaveDelayMs` | 1〜60 秒 | 5 秒 |
| 保存後に閲覧モードへ | `readAfterSave` | オン・オフ | オン |
| 無題ノートの名前 | `untitledName` | 本文の 1 行目・日時 | 本文の 1 行目 |
| コミットの説明 | `commitMessageFormat` | 書式 | 決まった書式 |
| 新規ノートの場所 | `noteFolder` | フォルダ | 開いているフォルダ |
| 取り込んだページの場所 | `importFolder` | フォルダ | 開いているフォルダ |
| クイックキャプチャの場所 | `captureFolder` | フォルダ | `Inbox` |
| 添付ファイルの場所 | `attachmentFolder` | フォルダ | `.media` |
| アーカイブの場所 | `archiveFolder` | フォルダ | `.archive` |
| 既定のテンプレート | `defaultTemplate` | テンプレートのパス | なし |

## ファイル一覧とホーム

| 項目 | キー | 値 | 初め |
| --- | --- | --- | --- |
| 検索の並び順 | `searchSort` | 名前・最近開いた順・最近更新された順 | 名前 |
| ツリーに表示する | `showDotDirs`・`showImages`・`showClaudeMd` | オン・オフ | オフ |
| `.html` をページとして表示 | `showHtml` | オン・オフ | オン |

[ホーム](/docs/notes-board)に出すセクションと並び順も選択できます。ホームの設定は端末ごとに保存されます。

## プロパティ

ノートに追加できるプロパティの項目と値の種類（テキスト・リスト・選択肢）を指定します（[名前とプロパティ](/docs/editing-title#プロパティ)）。項目を削除してもノートは変更されません。

## 共有

| 項目 | キー | 結果 |
| --- | --- | --- |
| 公開の読み取り専用 | `publicReadonly` | GitHub App をインストールしていない人もサインインすれば読める |
| GitLab退避コピー | — | [GitLab退避コピー](/docs/gitlab-backup) |

書き込める GitHub のワークスペースでだけ表示されます。

## ベータ機能

試験中の機能です。見た目や動きが変更されることがあります。

| 機能 | できること |
| --- | --- |
| [今日のノート](/docs/daily-note) | 日付ごとに 1 枚のノートを開く |
| [Dataview](/docs/dataview) | クエリでノートを表や一覧にまとめる |
| [データベースビュー](/docs/database-views) | ノートを表やボードに並べて書き換える |

オンにする手順は次のとおりです。

1. 設定の左下のビルド番号を 7 回押します
2. 表示された「Beta」で「ベータ機能」をオンにします

## 記法の無効化

利用しない記法を停止できます。停止した記法は記述した文字のまま表示されます。設定画面にはない項目なので `.workspace-md/settings.json` に直接書きます。

```json
{ "disabledMarkdownFeatures": ["mermaid", "math"] }
```

> [!info]- 停止できる記法の名前
> | モード | 名前 |
> | --- | --- |
> | 閲覧モード | `gfm`・`math`・`breaks`・`table-lists`・`callouts`・`note-embeds`・`block-refs`・`mark`・`mermaid`・`drawio`・`dataview`・`link-cards`・`sandbox`・`highlight` |
> | 編集モード | `tables`・`word-motion`・`footnotes`・`fences`・`fence-autoclose`・`headings`・`blank-lines`・`live-preview`・`link-paste`・`html-paste` |

## 保存場所

| ファイル | 中身 |
| --- | --- |
| `.workspace-md/settings.json` | 設定 |
| `.workspace-md/appearance.json` | テーマ |
| `.workspace-md/keybindings.json` | キーの割り当て |

ファイルを直接書き換えてもかまいません。正しくない値は初めの値として扱われます。
