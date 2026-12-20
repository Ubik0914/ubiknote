---
title: 全体構成
group: 構成・運用
order: 3
description: ノートの保存とコミットがどう動くかの説明です。
---

## 構成

ノートの元になるデータは Markdown ファイルです。UbikNote はそのファイルを読み書き・検索・表示する画面と処理です。

| 項目 | 技術 |
| --- | --- |
| フレームワーク | Next.js（App Router）・TypeScript |
| 認証 | Auth.js（NextAuth v5）・GitHub App |
| UI | Tailwind CSS |
| エディター | CodeMirror 6 |
| Markdown | remark / rehype（GFM・frontmatter・Mermaid 対応） |
| ブラウザ内保存 | IndexedDB（/local 用） |
| ホスティング | Vercel |

コードは `app/`（画面と API）・`components/`（UI 部品）・`lib/`（GitHub 連携・認証・Markdown の変換）に分かれています。

## 読み書きの流れ

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant S as UbikNote のサーバー
  participant G as GitHub
  B->>S: ノートを開く
  S->>G: 本文とファイル一覧を取得
  G-->>B: 表示
  B->>S: 保存
  S->>S: 書き込み権限を確認
  S->>G: 1 コミットとして書き込む
  S->>S: 監査ログに記録
```

- GitHub との通信はすべてサーバーを通ります
- GitHub のアクセストークンはサーバーの中だけで使われブラウザには渡りません
- ローカルのワークスペースでは GitHub の代わりに PC のフォルダかブラウザの IndexedDB を読み書きします

## 保存とコミットのしくみ

GitHub のワークスペースでは 1 回の保存が 1 コミットになります（[保存と履歴](/docs/editing-save)）。

| しくみ | 理由 |
| --- | --- |
| 取得したときの版を添えて保存する | ほかで更新されていれば GitHub が保存を断り上書きを防止できる（[競合したとき](/docs/editing-save#競合時の選択)） |
| 名前の変更とリンクの書き換えを 1 コミットにする | 途中で失敗しても中途半端な状態が残らない |
| 保存の応答で画面を更新する | コミット直後の GitHub は古い内容を返すことがある |
| アクセス権の最終判断を GitHub に任せる | サーバーのキャッシュはインスタンス間で共有されない |

## 表示の高速化

最近開いたワークスペースのファイル一覧とノートは端末に一時保存されます。次に開いたときは一時保存を先に表示し GitHub から最新が届くと入れ替えます。

| 場面 | 閲覧できるまで |
| --- | --- |
| 初回 | 874ms |
| 2 回目以降 | 161ms |

GitHub の応答を 1 回 120ms とした環境で 5 回計った中央値です。一時保存は 1 週間で消去されます。
