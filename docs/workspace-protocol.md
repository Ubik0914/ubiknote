---
title: Workspace Protocol
group: AI 連携
order: 2
description: ワークスペースの運用ルールを登録し人と AI の両方に同じルールを守らせる機能です。
---

ノートの名前の付け方 AI に守らせる手順・記述してはいけないことなどをルールとして登録します。登録したルールは MCP でつないだ AI に渡されます。

## ルールの登録

ナビゲーションの「プロトコル」を開きます。

| 画面 | できること |
| --- | --- |
| 一覧 | ルールを種類・状態・言葉で絞り込む。全体に問題がないかを確認する |
| 詳細 | 本文と更新履歴を確認する。編集・アーカイブ・削除をする |
| 編集 | 名前・種類・適用範囲・優先度・状態・本文を記述して保存する |

`CLAUDE.md` か `AGENTS.md` があるワークスペースでは一覧の「CLAUDE.md を取り込む」でその内容をそのままルールにできます。

## ルールの種類

| `type` | 用途 |
| --- | --- |
| `core` | ワークスペース全体の基本原則 |
| `instruction` | AI や人への指示 |
| `constraint` | 禁止事項 |
| `workflow` | 作業の手順 |
| `reference` | 参考情報 |

AI に渡されるのは状態が `active`（有効）のルールだけです。

## 優先順位

上から順に優先されます。

1. 会話の中の利用者の指示
2. 適用範囲が狭いルール（`Daily/2026/` は `Daily/` より `Daily/` は `/` より優先）
3. 優先度の数字が大きいルール

適用範囲と優先度がどちらも同じルールは順位が決まらないため一覧に表示されます。どちらかの優先度を変更してください。

> [!note] ルールは権限ではありません
> 本文は AI への説明です。停止する必要がある操作はルールとは別にサーバーの書き込み制限で停止できます。

## 権限

| 操作 | 必要なもの |
| --- | --- |
| 閲覧する | ワークスペースを閲覧する権限 |
| 画面から変える | ワークスペースへの書き込み権限 |
| AI から変える | 書き込み権限と MCP の同意画面での許可 |

## 開発者向け

> [!info]- ルールのファイル
> ルール 1 件が `.workspace-md/protocols/<id>.md` に保存されます。GitHub では保存のたびに 1 コミットになります。
>
> ```markdown
> ---
> name: ノートの名前の付け方
> type: constraint
> description: 名前は主題を表す名詞にする
> scope: /
> priority: 50
> status: active
> version: 3
> created_at: "2026-12-19T00:00:00.000Z"
> updated_at: "2026-12-19T00:00:00.000Z"
> ---
> - ノートの名前は、主題を表す名詞にする
> - 日付だけの名前は付けない
> ```
>
> | 項目 | 内容 | 決まり |
> | --- | --- | --- |
> | `name` | 名前 | 1 行・80 文字まで |
> | `type` | 種類（下の表） | 英小文字・数字・`-` の 32 文字まで |
> | `description` | 概要 | 1 行・300 文字まで |
> | `content` | 本文 | Markdown で 32 KB まで |
> | `scope` | 適用範囲 | `/` はワークスペース全体 `Daily/` のようなフォルダはその下のノート |
> | `priority` | 優先度 | 0〜100 の整数。既定は 50 |
> | `status` | 状態 | `active`（有効）・`draft`（下書き）・`archived`（アーカイブ）。適用されるのは `active` だけ |
> | `version` | 版 | 保存するたびに 1 つ増える |
> | `created_at`・`updated_at` | 作成日時・更新日時 | — |

> [!info]- 全体のメタデータ
> | 値 | 内容 |
> | --- | --- |
> | `schema_version` | ファイル形式の版（現在は 1） |
> | `protocol_version` | `content_hash` の先頭 12 文字。どれか 1 つでもプロトコルが変更されると変更される |
> | `updated_at` | いちばん新しい `updated_at` |
> | `content_hash` | 全プロトコルを id 順に並べたテキストの SHA-256。内容が壊れていないかを確認する値で誰が記述したかは保証しない |
> | `status` | `ok`・`warning`・`error`・`empty` |

> [!info]- MCP の Resources
> | URI | 形式 | 内容 |
> | --- | --- | --- |
> | `workspace://{workspace_id}/protocol` | `text/markdown` | 有効なプロトコルを優先される順に並べた文書 |
> | `workspace://{workspace_id}/protocols` | `application/json` | 全プロトコルの項目と版（本文なし） |
> | `workspace://{workspace_id}/protocols/{protocol_id}` | `text/markdown` | プロトコル 1 件のファイル |
> | `workspace://{workspace_id}/protocol/metadata` | `application/json` | メタデータ |

> [!info]- MCP のツール
> | ツール | 入力 | 出力 |
> | --- | --- | --- |
> | `get_workspace_protocol` | なし | `protocol_version`・`status`・有効な件数の 1 行と `…/protocol` と同じ Markdown |
> | `list_protocols` | `type`・`status`・`scope`・`path`・`query`（すべて省略可） | `protocols`（本文なし）・`protocol_version`・`issues` |
> | `get_protocol` | `id` | プロトコルのすべての項目と本文 |
> | `create_protocol` | `name`・`type`・`content`（必須）ほかの項目 | `protocol`（`version: 1`）・`protocol_version`・`issues` |
> | `update_protocol` | `id`・`expected_version`（必須）変更する項目 | `changed`・`protocol`・`protocol_version`・`issues` |
> | `delete_protocol` | `id`・`expected_version` | `deleted`・`protocol_version` |
> | `validate_protocol` | なしまたは保存前の項目（変更を確認するときは `id` も） | `valid`・`fields`・`status`・`issues`。何も保存しない |
> | `get_protocol_metadata` | なし | メタデータ |
>
> 作成・更新・削除は同意画面で変更を許可した接続だけが利用できます。`update_protocol` と `delete_protocol` では閲覧したときの版を `expected_version` で渡します。

> [!info]- エラーのとき
> | 場面 | 返されるもの |
> | --- | --- |
> | `expected_version` が今の版と違う | 今の版。読み直してから変更する |
> | 入力が間違っている | 間違っている項目と理由 |
> | 変更を許可されていない接続から書き込んだ | 接続し直す方法 |
> | 既定ブランチへの書き込みを停止しているデプロイ | 書き込めないこと |
>
> 書き込みはすべて 1 コミットになり監査ログに残ります。MCP のリクエストは 1 分 120 回までです。
