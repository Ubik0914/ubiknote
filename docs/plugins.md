---
title: 拡張（プラグイン）
group: カスタマイズ
order: 4
description: ワークスペースに配置したスクリプトでコードブロックの表示とコマンドを追加する方法です。
---

追加できるものは次の 2 つです。

| 追加できるもの | 内容 |
| --- | --- |
| コードブロックの描画 | ` ```bars ` のような自分で決めた名前のコードブロックをグラフや表に描き替える |
| コマンド | 検索（`⌘G`）で `>` を入力すると出る。開いているノートの内容をもとに結果を表示する |

拡張はノートを書き換えられず外部とも通信できません（[安全の仕組み](#安全の仕組み)）。

## 拡張の導入

1. ワークスペースに `.workspace-md/plugins/<id>/` を作り `manifest.json` と `main.js` を置く（`<id>` は英数字・`-`・`_`）
2. 設定の「拡張」を開くと置いた拡張が一覧に出る
3. 使う拡張のスイッチをオンにする

スイッチの状態は端末ごとに保存されワークスペースには書かれません。別の端末やブラウザではもう一度オンにします。

> [!example]- サンプル：横棒グラフ
> 次の 2 つのファイルを `.workspace-md/plugins/simple-chart/` に置き設定でオンにすると次の 2 つが使えます。
>
> - ` ```bars ` ブロック：`ラベル: 数値` の行が横棒グラフになる
> - コマンド「ノートの統計を表示」：開いているノートの文字数・行数・見出し・タスク・リンクの数を表示する
>
> `manifest.json`
>
> ```json
> {
>   "name": "Simple Chart",
>   "version": "1.0.0",
>   "description": "```bars ブロックを横棒グラフにし、開いているノートの文字数などを数えるコマンドを追加するサンプルです。",
>   "codeBlocks": ["bars"],
>   "commands": [{ "id": "note-stats", "title": "ノートの統計を表示" }]
> }
> ```
>
> `main.js`
>
> ```js
> // A sample UbikNote plugin. Copy this folder to `.workspace-md/plugins/simple-chart/`
> // in a workspace, then enable it in Settings → Plugins.
> //
> // ```bars
> // Apples: 12
> // Pears: 7
> // Plums: 3.5
> // ```
> 
> function el(tag, attrs, text) {
>   var node = document.createElement(tag);
>   for (var k in attrs || {}) node.setAttribute(k, attrs[k]);
>   if (text !== undefined) node.textContent = text;
>   return node;
> }
> 
> axisnote.registerCodeBlock("bars", function (source, root, ctx) {
>   var rows = source
>     .split("\n")
>     .map(function (line) {
>       var m = /^\s*(.+?)\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line);
>       return m ? { label: m[1], value: Number(m[2]) } : null;
>     })
>     .filter(Boolean);
>   if (rows.length === 0) {
>     root.appendChild(el("p", { style: "opacity:.6;font-size:13px" }, "「ラベル: 数値」の行を書くと、横棒グラフになります。"));
>     return;
>   }
>   var max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.value); })) || 1;
>   var bar = ctx.theme === "dark" ? "#60a5fa" : "#2563eb";
>   var table = el("div", { style: "display:grid;grid-template-columns:max-content 1fr max-content;gap:6px 10px;align-items:center;font-size:13px;padding:4px 0" });
>   rows.forEach(function (r) {
>     table.appendChild(el("span", {}, r.label));
>     var track = el("div", { style: "height:12px;border-radius:6px;background:rgba(127,127,127,.15)" });
>     track.appendChild(el("div", { style: "height:100%;border-radius:6px;background:" + bar + ";width:" + (Math.abs(r.value) / max) * 100 + "%" }));
>     table.appendChild(track);
>     table.appendChild(el("span", { style: "font-variant-numeric:tabular-nums;opacity:.7" }, String(r.value)));
>   });
>   root.appendChild(table);
> });
> 
> axisnote.registerCommand("note-stats", function (root, ctx) {
>   if (!ctx.note) {
>     root.appendChild(el("p", {}, "ノートを開いてから実行してください。"));
>     return;
>   }
>   var text = ctx.note.text;
>   var stats = [
>     ["ノート", ctx.note.path],
>     ["文字数", text.replace(/\s/g, "").length],
>     ["行数", text.split("\n").length],
>     ["見出し", (text.match(/^#{1,6}\s/gm) || []).length],
>     ["タスク（完了 / 全体）", (text.match(/^\s*[-*+] \[[xX]\]/gm) || []).length + " / " + (text.match(/^\s*[-*+] \[[ xX]\]/gm) || []).length],
>     ["リンク", (text.match(/\[\[[^\]]+\]\]/g) || []).length],
>   ];
>   var dl = el("dl", { style: "display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0;font-size:14px" });
>   stats.forEach(function (s) {
>     dl.appendChild(el("dt", { style: "opacity:.6" }, s[0]));
>     dl.appendChild(el("dd", { style: "margin:0;font-variant-numeric:tabular-nums;word-break:break-all" }, String(s[1])));
>   });
>   root.appendChild(dl);
> });
> ```

````
```bars
りんご: 12
なし: 7
すもも: 3.5
```
````

## manifest.json

拡張が追加するものを書きます。

```json
{
  "name": "Simple Chart",
  "version": "1.0.0",
  "description": "```bars ブロックを横棒グラフにします。",
  "codeBlocks": ["bars"],
  "commands": [{ "id": "note-stats", "title": "ノートの統計を表示" }]
}
```

| 項目 | 内容 |
| --- | --- |
| `name` | 設定とコマンドの一覧に出る名前。省くとフォルダ名 |
| `version`・`description` | 設定の一覧に出る。省ける |
| `codeBlocks` | 描画するコードブロックの名前。小文字の英字で始まり小文字の英数字と `-` だけ。`mermaid`・`drawio`・`dataview`・`embed`・`bookmark`・`sandbox` など UbikNote が描画する名前は利用できない |
| `commands` | コマンドの `id`（英数字・`-`・`_`）と一覧に出る `title` |

`codeBlocks` と `commands` は合わせて 1 つ以上必要でそれぞれ 20 個までです。書き方に誤りがあると設定の一覧に理由が表示されスイッチはオンにできません。

## main.js

`axisnote` に描画とコマンドの関数を登録します。

```js
axisnote.registerCodeBlock("bars", function (source, root, ctx) {
  // source: コードブロックの中身（文字列）
  // root:   描画先の要素
  // ctx:    { theme: "light" | "dark", lang, source }
  root.textContent = source.split("\n").length + " 行";
});

axisnote.registerCommand("note-stats", function (root, ctx) {
  // ctx.note: { path, text }（開いているノート。開いていないときは null）
  root.textContent = ctx.note ? ctx.note.text.length + " 文字" : "ノートを開いてください";
});
```

- 関数は `root` に要素を追加して結果を表示します。戻り値は使われず `Promise` を返すこともできます
- 例外が起きると描画先に「Plugin error:」と理由が表示されノートのほかの部分には影響しません
- `main.js` は 256 KB までです。ほかのファイルは読み込めないのでライブラリは 1 つのファイルにまとめます
- コードブロックは閲覧モードで描画され編集モードでは元のまま表示されます。コマンドの結果は画面中央のダイアログに表示されます
- 拡張を導入していない端末・オフにした端末・ドキュメントのページでは元のコードブロックがそのまま表示されます
- 描画先の高さは中身に合わせて変わり文字の色とフォントはノートと同じものが設定されています。ダークモードかどうかは `ctx.theme` で分かります

## 安全の仕組み

ワークスペースに書き込める人は誰でも拡張を配置できるので拡張は次の制限の中で動作します。

| 制限 | 内容 |
| --- | --- |
| オンにした端末でだけ動く | 配置しただけでは動作しない |
| 変更されたら止まる | オンにしたときの `manifest.json` と `main.js` の内容が記録されあとのコミットで変更されると停止して設定に「変更あり」と表示される。内容を確認してもう一度オンにする |
| アプリから切り離された枠で動作する | ` ```sandbox ` と同じく別のオリジンの iframe の中で動き UbikNote の画面・サインイン情報・ほかのノート・ブラウザのストレージに触れない（[表示の安全設計](/docs/rendering-safety)） |
| 外部と通信できない | 通信をすべて禁止する CSP が設定され `fetch`・外部の画像やスクリプト・フォームの送信はできない。画像は `data:` と `blob:` の URL だけ |
| 書き込めない | 渡されるのはコードブロックの中身と開いているノートの写しだけ。ワークスペースを変更する関数はない |

## 問題の確認

| 症状 | 確認すること |
| --- | --- |
| 一覧に出ない | `manifest.json` と `main.js` が `.workspace-md/plugins/<id>/` の直下にあるか。GitHub ではコミットがファイル一覧に反映されてから出る |
| 「読み込めません」と出る | 表示された理由に従って `manifest.json` を修正する |
| コードブロックが描画されない | 拡張がオンか「変更あり」になっていないか閲覧モードで見ているか |
| コマンドが出ない | 検索の先頭に `>` を入力したか。コマンドの名前・拡張の名前・`id` で検索できる |
