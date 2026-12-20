---
title: Markdown 記法
group: 編集
order: 3
description: ノートに記述できる記法とその表示です。
---

## 文字の飾り

| 書き方 | 表示 | キー |
| --- | --- | --- |
| `**太字**` | **太字** | `⌘B` |
| `*斜体*` | *斜体* | `⌘I` |
| `~~打ち消し~~` | ~~打ち消し~~ | `⌘⇧X` |
| `==ハイライト==` | ==ハイライト== | `⌘⇧H` |
| `` `コード` `` | `コード` | `⌘E` |
| `$E = mc^2$` | $E = mc^2$ | |

## 見出しと段落

```
# 見出し 1
## 見出し 2

1 行目
2 行目

次の段落
```

- 見出しは 6 段まで記述できます
- 1 回の改行はそのまま改行になります
- 空行を挟むと段落が分かれます

## リスト

```
- 箇条書き
  - 入れ子
1. 番号付き
- [ ] タスク
- [x] 終わったタスク
```

- 箇条書き
  - 入れ子
1. 番号付き
- [ ] タスク
- [x] 終わったタスク

タスクのチェックボックスは閲覧モードでも押せます（[タスク](/docs/tasks)）。

## 引用とコールアウト

```
> 引用した文

> [!tip] タイトル
> コールアウトの本文
```

> 引用した文

> [!tip] タイトル
> コールアウトの本文

- `[!種類]-` で閉じた状態 `[!種類]+` で開いた状態になりタイトルを押すと開閉します
- Obsidian と同じ書き方です

> [!info]- コールアウトの種類
> | 種類 | 別名 | 色 |
> | --- | --- | --- |
> | note | | 青 |
> | abstract | summary, tldr | 水色 |
> | info | | 青 |
> | todo | | 青 |
> | tip | hint, important | 水色 |
> | success | check, done | 緑 |
> | question | help, faq | オレンジ |
> | warning | caution, attention | オレンジ |
> | failure | fail, missing | 赤 |
> | danger | error | 赤 |
> | bug | | 赤 |
> | example | | 紫 |
> | quote | cite | 灰色 |
>
> 知らない種類は note の色で表示されます。

## リンク

| 書き方 | 結果 |
| --- | --- |
| `[表示名](https://example.com)` | Web ページへのリンク |
| `https://example.com` | Web ページへのリンク |
| `[[ノート名]]` | ノートへのリンク |
| `[[ノート名\|表示名]]` | 表示名を変更したノートへのリンク |
| `[[ノート名#見出し]]` | 見出しへのリンク |
| `[[ノート名#^名前]]` | 段落へのリンク |

- 閲覧モードでリンクにカーソルを乗せるとリンク先の冒頭が表示されます
- リンク先のノートがない場合は文字として表示されます
- frontmatter の `aliases` に記述した別名でもそのノートへリンクできます

> [!info]- 段落に名前を付ける
> 段落の行末に ` ^名前` を記述すると `[[ノート#^名前]]` でその段落へリンクできます。
>
> ```
> ここが結論です。 ^claim1
>
> [[会議メモ#^claim1]]
> ```
>
> - 名前に利用できるのは英数字と `-` です
> - 「⠿」のメニューの「ブロックへのリンクをコピー」で名前の付いたリンクをコピーできます

## 画像と埋め込み

| 書き方 | 結果 |
| --- | --- |
| `![[画像.png]]` | ワークスペースの画像 |
| `![説明](https://…/画像.png)` | Web の画像 |
| `![[ノート名]]` | ノートの本文が表示される |
| `![[ノート名#見出し]]` | その見出しの節が表示される |

- ノートの埋め込みは 1 行に単独で記述した場合だけ表示されます
- 埋め込みの中の埋め込みは 3 段まで表示されます
- YouTube や X の投稿は URL を貼って「埋め込み」を選択すると表示されます（[取り込み](/docs/capture-url#url-の貼り付け)）

## 表

```
| 名前 | 数 |
| :--- | ---: |
| りんご | 3 |
```

| 名前 | 数 |
| :--- | ---: |
| りんご | 3 |

`:---` で左寄せ `---:` で右寄せ `:---:` で中央寄せになります。

## コードブロックと図

````
```js
console.log("hello");
```
````

言語名を記述すると色分けされます。次の言語名ではコードの代わりに結果が表示されます。

| 言語名 | 表示 |
| --- | --- |
| `mermaid` | 図 |
| `drawio` | draw.io の図 |
| `sandbox` | HTML を動かした結果 |
| `embed` | YouTube・X などの埋め込み |
| `dataview` | ノートの一覧（[Dataview](/docs/dataview)） |
| `base` | ノートの表・ボード（[一覧表示](/docs/database-views)） |

> [!info]- draw.io の図
> draw.io の「Extras ▸ Edit Diagram」で表示される XML を貼ります。四角・楕円・ひし形・矢印・ラベルに対応しています。
>
> ```drawio
> <mxGraphModel>
>   <root>
>     <mxCell id="0"/>
>     <mxCell id="1" parent="0"/>
>     <mxCell id="c" value="ノート" style="ellipse;fillColor=#dae8fc;strokeColor=#6c8ebf" vertex="1" parent="1"><mxGeometry x="240" y="120" width="120" height="60" as="geometry"/></mxCell>
>     <mxCell id="a" value="Mermaid" style="rounded=1;fillColor=#d5e8d4;strokeColor=#82b366" vertex="1" parent="1"><mxGeometry x="40" y="20" width="120" height="44" as="geometry"/></mxCell>
>     <mxCell id="b" value="draw.io" style="rounded=1;fillColor=#ffe6cc;strokeColor=#d79b00" vertex="1" parent="1"><mxGeometry x="40" y="220" width="120" height="44" as="geometry"/></mxCell>
>     <mxCell id="d" value="KaTeX" style="rounded=1;fillColor=#fff2cc;strokeColor=#d6b656" vertex="1" parent="1"><mxGeometry x="440" y="120" width="120" height="44" as="geometry"/></mxCell>
>     <mxCell id="e1" edge="1" parent="1" source="c" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
>     <mxCell id="e2" edge="1" parent="1" source="c" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
>     <mxCell id="e3" edge="1" parent="1" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
>   </root>
> </mxGraphModel>
> ```

> [!info]- HTML を動かす（sandbox）
> 枠の中のスクリプトはノートやアカウントに触れられません（[表示の安全設計](/docs/rendering-safety)）。
>
> ```sandbox
> <style>
>   .box { font: 600 15px/1.5 system-ui; padding: 14px 16px; border-radius: 10px;
>          background: linear-gradient(135deg,#6366f1,#ec4899); color: #fff; }
> </style>
> <div class="box">スタイルもスクリプトも、ここでは生きています。</div>
> ```

## 数式

```
$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$
```

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

文の中では `$…$` で囲みます。

## 脚注と出典

```
その根拠は弱い[^1]。

[^1]: 出典が 1 件しかない。
```

- 閲覧モードでは `[^1]` が `[1]` になり注記はノートの最後に並びます
- `[1]` を押すと注記へ移動します
- 注記の `↩` を押すと元の場所へ戻ります

> [!info]- `[1]` だけで出典を参照する
> 本文に `[1]` と記述すると閲覧モードで押したときに出典へ移動します。移動する先は次の順で検索されます。
>
> 1. `[1]` で始まる行
> 2. 「出典」「参考」「References」などの見出しの下の番号付きリストの 1 番目
> 3. 脚注の `[^1]`

## frontmatter とタグ

```
---
tags: [仕事, アイデア]
aliases: [別名]
status: draft
---
```

- frontmatter は閲覧モードでは表示されません。タイトルを押すと一覧で編集できます（[名前とプロパティ](/docs/editing-title#プロパティ)）
- タグは本文に `#タグ` と記述しても付けられます

## 記号のエスケープ

記号の前に `\` を記述すると記号のまま表示されます。

| 書き方 | 表示 |
| --- | --- |
| `\*太字にしない\*` | \*太字にしない\* |
| `\# 見出しにしない` | \# 見出しにしない |
