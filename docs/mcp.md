---
title: AI 連携（MCP）
group: AI 連携
order: 1
description: Claude などの AI クライアントからノートを読み書きできるようにする方法です。
---

## 接続手順

1. AI クライアントのカスタムコネクタに UbikNote の MCP サーバーの URL を追加します。Claude では設定の「コネクタ」→「カスタムコネクタを追加」です

   ```
   https://note.ubikgear.com/api/mcp
   ```

2. GitHub でサインインします
3. 同意画面でつなぐワークスペースを 1 つ選びます

同意画面で「Allow changes to this workspace's protocols」を選択すると AI が[運用ルール](/docs/workspace-protocol)も編集できます。

## 利用できる操作

| できること | ツールの例 |
| --- | --- |
| ノートを検索して読む | `search_notes`・`read_note`・`backlinks` |
| ノートを記述する・修正する・移動する | `write_note`・`edit_notes`・`move_note` |
| 変更を取り消す | `undo_change` |
| タグや種類で整理する | `find_notes`・`set_meta` |
| タスクを扱う | `list_tasks`・`complete_task` |
| Web ページや画像を取り込む | `fetch_page`・`save_image` |
| 運用ルールを閲覧する・修正する | `get_workspace_protocol`・`update_protocol` |

> [!info]- すべてのツール
> | 分類 | ツール | 内容 |
> | --- | --- | --- |
> | 検索する | `search_notes` | 本文からノートを探し当たった行と行番号を返す |
> | | `list_notes` | ノートのパスを一覧する |
> | | `read_note` | ノート 1 件を版の番号を添えて読む |
> | | `backlinks` | そのノートにリンクしているノートを検索する |
> | | `note_history` | ノート 1 件の最近の変更を一覧する |
> | | `list_tasks` | タスクの走査を有効にしたフォルダ（[タスク](/docs/tasks)）からタスク（`- [ ]`）を一覧する |
> | 記述する | `write_note` | ノート 1 件を作成するまたは上書きする |
> | | `append_note` | ノート 1 件の末尾に書き足す（なければ作る） |
> | | `edit_notes` | 複数の変更を 1 コミットでまとめて行う |
> | | `move_note` | ノート 1 件を移動・名前変更する |
> | | `delete_note` | ノート 1 件を削除する |
> | | `undo_change` | 変更 1 件を取り消す |
> | | `complete_task` | タスク 1 件のチェックを付ける・解除する |
> | | `set_note_meta` | ノート 1 件の frontmatter を編集する |
> | | `replace_in_notes` | 複数のノートをまとめて置換する |
> | メタ情報 | `list_meta` | タグ一覧（件数つき）・`type`／`status` の値・タグのないノート数 |
> | | `find_notes` | タグ・`type`・`status`・フォルダ・未タグ・関連で絞ってノートを検索する |
> | | `set_meta` | 複数ノートのタグ・`type`・`status`・関連を 1 コミットで付ける |
> | 外部 | `fetch_page` | Web ページ 1 枚を取得して Markdown で返す |
> | | `save_image` | 画像 1 枚をワークスペースに保存する |
> | プロトコル | `get_workspace_protocol` | 有効なプロトコルを優先される順に 1 つの Markdown で返す |
> | | `list_protocols` | プロトコルの一覧を返す。種類・状態・適用範囲・ノートのパス・言葉で絞り込める |
> | | `get_protocol` | プロトコル 1 件を版と本文つきで返す |
> | | `create_protocol` | プロトコルを作成する（変更を許可した接続だけ。下の 2 つも同じ） |
> | | `update_protocol` | プロトコルを更新する |
> | | `delete_protocol` | プロトコルを削除する |
> | | `validate_protocol` | 全体の問題を調べる。保存前のプロトコルも確認できる |
> | | `get_protocol_metadata` | `protocol_version`・`content_hash` などのメタデータを返す |

## AI への指示

つないだときワークスペースのルールが AI に渡されます。

| ワークスペース | 渡されるもの |
| --- | --- |
| [運用ルール](/docs/workspace-protocol)がある | 有効な運用ルール（16 KB まで） |
| 運用ルールがない | `.workspace-md/rules.md`・`AGENTS.md`・`CLAUDE.md` のうち最初に見つかったファイル（8 KB まで） |

会話の中の利用者の指示は渡されたルールより優先されます。
