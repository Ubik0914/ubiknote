---
title: タスク
group: 整理・検索
order: 6
description: ノートの中のチェックボックスをタスクとして一覧にする方法です。
---

ノートの `- [ ]` と `- [x]` の行がタスクです。閲覧モードでもチェックボックスを押せます。

## タスクの一覧表示

[Dataview](/docs/dataview) に `TASK` を記述すると複数のノートのタスクが 1 か所に並びます。

```dataview
TASK FROM "Projects" WHERE !completed
```

## AI からの操作

AI は MCP の `list_tasks` でタスクを一覧にし `complete_task` でチェックを付けられます（[AI 連携](/docs/mcp)）。

`list_tasks` が収集するのは `.meta` で許可したフォルダのノートだけです。

```json
{ "tasks": { "scan": "include" } }
```

このファイルを収集したいフォルダに `.meta` として置きます。収集するノートは 500 件までです。
