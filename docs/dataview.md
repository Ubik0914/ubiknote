---
title: Dataview
group: 整理・検索
order: 5
description: クエリを記述して複数のノートの項目やタスクを表・一覧にまとめる機能です。
---

`dataview` のコードブロックに記述したクエリの結果が閲覧モードで表示されます。ベータ機能です（[ベータ機能](/docs/settings#ベータ機能)）。GitHub のワークスペースでだけ使えます。

## 構文

````md
```dataview
TABLE status, priority
FROM "Projects"
WHERE status = "active"
SORT priority ASC
```
````

| 最初の語 | 表示 |
| --- | --- |
| `TABLE 項目, 項目` | 表。1 列目はノートへのリンク |
| `LIST 項目` | ノート名の一覧 |
| `TASK` | `- [ ]` のタスクの一覧 |

## 句

| 句 | 意味 | 例 |
| --- | --- | --- |
| `FROM` | 対象のフォルダやタグ | `FROM "Projects" AND -#archive` |
| `WHERE` | 条件 | `WHERE status = "active"` |
| `SORT` | 並べ替え。`ASC` で昇順 `DESC` で降順 | `SORT priority ASC` |
| `GROUP BY` | 値ごとにまとめる | `GROUP BY status` |
| `LIMIT` | 件数の上限 | `LIMIT 10` |

## 条件

| 書き方 | 例 |
| --- | --- |
| 比較 | `=`・`!=`・`>`・`<`・`>=`・`<=` |
| 組み合わせ | `AND`・`OR`・`NOT`・`( )` |
| 含む | `tags contains "personal"` |
| 真偽 | `!completed` |
| 日付 | `date(today)`・`date(2026-12-01)` |

> [!info]- 関数
> | 関数 | 結果 |
> | --- | --- |
> | `contains(a, b)`・`icontains(a, b)` | a が b を含むか。`i` は大文字と小文字を区別しない |
> | `startswith(a, b)`・`endswith(a, b)` | 前・後ろが一致するか |
> | `lower(a)`・`upper(a)`・`length(a)` | 小文字・大文字・長さ |
> | `default(a, b)` | a が空なら b |

## 参照できる値

| 値 | 書き方 |
| --- | --- |
| frontmatter の項目 | `status: active` |
| 本文の項目 | `status:: active` または文中に `[status:: active]` |
| ファイルの情報 | `file.name`・`file.path`・`file.folder`・`file.tags`・`file.day` |
| タスクの情報 | `completed`・`text`・`line` |

項目名は大文字と小文字・空白と `_` と `-` を区別しません。

## 表の操作

| 操作 | 結果 |
| --- | --- |
| 列名を押す | 昇順・降順・元の順で並べ替える |
| 右上の「列」 | 表示する列を選択する |
| 「さらに表示」 | 続きの 200 件を出す |

> [!info]- 利用できない構文
> `FLATTEN`・`CALENDAR`・DataviewJS と `+`・`-` などの計算には対応していません。
