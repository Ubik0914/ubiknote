# コード設計

命名・分割・状態・型・コメントについて、履歴とコードから読める癖。

---

## コメントは「何を」ではなく「なぜそれ以外ではないか」を書く {#comments}

このリポジトリで最も目立つ特徴。**コメントが長い。** そして長いのは説明ではなく、
**採用しなかった選択肢とその理由**が書いてあるから。

```ts
// lib/workspace/config-dir.ts
// それは `.websidian/` だった。このアプリの名前を付けたものだ。それは、誰かのノート
// リポジトリに座るフォルダの名前として間違っていた: Vault は一生のうちに複数のものから
// 開かれ、どれか1つのエディタの名前が付いたディレクトリは、別のものが来た瞬間に
// そのエディタの残骸として読める。
```

```ts
// lib/markdown/footnotes.ts
// 意図的に、文法拡張ではなくスキャンにしてある。Lezer のインラインパーサは徹底した
// 答えで、角かっこ1組にはずっと大がかりな機械だ。ここで欲しいのは、壊れたリンクに
// 見えなくなることと、クリックでどこかへ行くことで、可視行のスキャンはその両方をやる。
```

**読めること.**

- 読者は「なぜこうなっているか」を**後から聞けない**前提で書かれている
- 却下した案を名前で書く（Lezer パーサ、padding、`attachments/` に置く、など）
- **数字を添える**（「12MB の写真」「2,700行の依存」「11px のずれ」）

**適用条件.** 判断が1つ以上あった箇所。
**例外.** 自明な処理。履歴上、全行にコメントを付ける習慣は無い。

**強さ: 強** / 全体に一貫

---

## 名前は「それが何か」であって「何に使われるか」ではない {#naming}

**根拠.**

- `.websidian/` → `.workspace-md/` — 「**中に何が入っているか**を言う。
  誰が書いたかではなく」（[`config-dir.ts`](../lib/workspace/config-dir.ts)）
- `WORKSPACE_CONFIG_DIR` / `LEGACY_WORKSPACE_CONFIG_DIR` — 現役と歴史を名前で区別
- `resolveRepoAccess` / `checkRepoAccess` — 緩い判定と厳しい判定を
  **動詞で**区別（[architecture.md](architecture.md#access)）

`推定`: UI の id も同じ癖がある（`toolbar.item.daily`、`note-toolbar`、`sidebarRow`）。
機能名ではなく**置き場所と役割**で名付けている。

---

## 状態は「唯一の置き場所」を決めてから書く {#state}

**判断.** 同じ事実が2か所にあったら、片方を消す。

**根拠.**

- [#688](https://github.com/Ubik0914/vaulter/pull/688) — どのタブがアクティブかを
  保存しない。「**アドレスバーが既に言っている**ので、2か所で言うのは1か所多い」
- [`lib/workspace/toolbar-layout.ts`](../lib/workspace/toolbar-layout.ts) —
  2つの行の設定を**対で読む**。「片方の行だけを見ても、
  『向こうへ移したのか』『知らない id なのか』を区別できない」

**派生する癖: 派生値は state にしない.**
`workspace-shell.tsx` では、effect で `setState` する代わりに
描画時に導出する形へ直した経緯がある（React Compiler の lint が
`set-state-in-effect` を指摘した箇所）。
外から入ってくる値（アドレス）に反応するときだけ effect を使い、
理由をコメントに書いて `eslint-disable` する。

---

## 型は「取りうる状態」を減らすために使う {#types}

**根拠.**

- [`lib/workspace/daily-note.ts`](../lib/workspace/daily-note.ts) —
  `DailyNoteProblem = "unset" | "empty" | "escapes" | "not-markdown"`。
  失敗を**ひとつの boolean ではなく、区別できる4つ**にしてある。
  呼び出し側（シェル）はそのうち `unset` だけ別扱いにして設定画面を開く
- `dailyNoteAction()` の戻り値が `{kind:"open"|"create"|"unavailable"}` —
  **何をすべきか**を型で返し、呼び出し側に分岐の判断を残さない
- [#618](https://github.com/Ubik0914/vaulter/pull/618) — `SourceOfTruth` の3状態を
  **型ごと削除**。取りうる状態を減らすことが目的（[P7](principles.md#p7)）

---

## 入力は壊れている前提で読む {#parse}

**判断.** 永続層から読む値は、**古いバージョン・手書き・壊れたもの**が来る前提で
「必ず使える形」を返す。例外を投げない。

**根拠.**

- [`lib/docs/loader.ts`](../lib/docs/loader.ts) `parseDocsSettings` —
  「この app の他の設定ファイルと同じ流儀で寛容に。不正な JSON、`groupOrder` の欠落、
  文字列でない要素は空リストに落ち、**読み込みが失敗するのではなく**グループが
  アルファベット順に並ぶ」
- [`lib/workspace/toolbar-layout.ts`](../lib/workspace/toolbar-layout.ts) —
  知らない id は落とし、どの行にも無い id はホーム行へ足す（[P15](principles.md#p15)）
- `parseSettings` / `parseAppearance` / `parseNoteTabs`（撤回済み）も同じ形

**例外.** サーバー側の**セキュリティ判定**は寛容にしない。
`checkRepoAccess` は迷ったら拒否する（[P11](principles.md#p11)）。

---

## 関数分割の基準は「テストできるか」 {#split}

**判断.** 純粋にできる部分を切り出してテストし、DOM や React に触れる部分は
**ブラウザ実測**に回す。行数で割らない。

**根拠.**

- `lib/markdown/footnotes.ts` — `footnotesInLine` / `footnoteAt` /
  `footnoteCounterpart` にテスト、`footnoteMarks()` 拡張には無い。
  拡張のほうは `tools/perf/footnotes-e2e.mjs` が実測する
- `lib/workspace/note-tabs.ts`（撤回済み）— モデルに28件のテスト、
  行そのものは `tools/perf/note-tabs-e2e.mjs`
- PR [#168](https://github.com/Ubik0914/vaulter/pull/168) のコメント —
  「ドラッグ&ドロップ・ロングプレス・エディタ等の**対話ロジックの再構成**を伴い、
  リグレッションはユニットテスト/ビルドでは捕まりません。……
  ブラインドで分割するとデグレのリスクが高いと判断し着手を見送っています」

**これは「行数が多いファイルは悪」という原則では**ない。
`workspace-shell.tsx` は 4,177行あって、そのまま運用されている。

---

## CSS: 変数を公開の契約として扱う {#css}

**判断.** `--wsd-*` は**利用者が自分の Vault に書いたテーマから参照される**ので、
内部変数ではなく公開 API として扱う。

**根拠.**

- [`docs/design/rename-to-flint.md`](../docs/design/rename-to-flint.md) —
  改名してはいけないものとして `--wsd-*`（2,060箇所）と `websidian-prose` を挙げている
- 新しく足した変数にもフォールバックを置く（`var(--wsd-footnote, #71717a)`）—
  テーマが定義していなくても壊れない

**特異度の扱い.** CodeMirror が生成する1クラスのルールに勝つため、
**2クラスのセレクタを意図的に使う**例がある（`.cm-content .cm-footnote`）。
「`!important` ではなく特異度で勝つ」という選択。
