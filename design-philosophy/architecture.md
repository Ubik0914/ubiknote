# アーキテクチャ

境界・依存・データの流れについて、履歴から読める判断。

---

## 層の分け方

```
app/            ルート。サーバーコンポーネントが取得し、クライアントへ渡す
components/     画面。103ファイル
lib/markdown/   Markdown とエディタの純粋ロジック + CodeMirror 拡張（69）
lib/workspace/  ワークスペースの規則（94）
lib/github/     GitHub API の口（27）
lib/security/   アクセス制御・レート制限・監査（10）
tools/perf/     本物のアプリに対する実測（23）
```

テストは 127 ファイル。**`lib/` の純粋関数にテストがあり、`components/` にはほぼ無い。**
代わりに `tools/perf/` のブラウザ実測が画面側を受け持つ（[P4](principles.md#p4)）。

### 読めること

- **純粋な規則は `lib/` に、DOM と React は `components/` に。**
  `lib/markdown/*.ts` には CodeMirror 拡張も入るが、その中でも
  「どこで止まるか」のような純粋関数は分けてテストされている
  （例: [`lib/markdown/footnotes.ts`](../lib/markdown/footnotes.ts) の
  `footnotesInLine` / `footnoteCounterpart` にはテストがあり、
  `footnoteMarks()` 拡張そのものには無い）
- **大きいファイルは残っている。** `workspace-shell.tsx` は 4,177行。
  分割の試みは [#190/#191/#197/#198/#199/#200](https://github.com/Ubik0914/vaulter/pull/200)
  で 1,697→1,011行まで進んだが、その後また育った。
  `事実`: 分割は「安全に抽出できる範囲」に限って行われ、
  ジェスチャ・ドラッグなど**テストの無い対話ロジックには触れない**方針が
  PR #168 のコメントに明記されている

---

## 循環依存は「契約の型」を間に置いて切る {#cycles}

**判断.** A が B を import し、B が A の中の1つだけを必要とするとき、
**その1つを第3のモジュールへ出す**。インターフェースのための新しいファイルを恐れない。

**根拠.**

- [`components/header-slot-context.tsx`](../components/header-slot-context.tsx) —
  「`note-view.tsx` はこのモジュールのフックを1つ必要としただけで**2,700行の依存**を得て、
  `shell → note-view → shell` の循環ができた（#468）」
- [`components/workspace-operations.ts`](../components/workspace-operations.ts) —
  「**2,500行のファイルツリーが 2,700行のシェルに依存するようになった**のがこれ。
  それぞれが同じコールバックの形を手書きで持っていた。`PerformOperation` が唯一のもの」
- [`components/settings-row.tsx`](../components/settings-row.tsx) —
  「シェルから import すると循環になる。シェルがそのパネルを描くので」

---

## 葉モジュール: 何も import しないファイルを作る {#leaf}

**判断.** 複数の層が同じ定数を必要とするなら、**何も import しないファイル**に置く。

**根拠.**

- [`lib/workspace/config-dir.ts`](../lib/workspace/config-dir.ts) —
  「**意図的に何も import していない**。`lib/workspace/path.ts` が書き込みポリシーの
  例外のためにこれらの名前を必要とし、葉モジュールであることがそれを循環にしない
  （`templates.ts` が1つである理由と同じ）」
- [`lib/workspace/templates.ts`](../lib/workspace/templates.ts) — 同じ理由

---

## サーバーとクライアントの線

**判断.** 取得はサーバー、対話はクライアント。
**ただし「今の時刻」はクライアント。**

**根拠.**

- [`lib/workspace/daily-note.ts`](../lib/workspace/daily-note.ts) —
  「ブラウザで展開する。サーバーではない。**どの日かを決める時計は、本人が見ているもの**
  でなければならない。サーバーは UTC で、日本では毎日9時間ずれる。
  日次ノートにとってそれは、毎晩この機能が丸ごと間違っているということ」
- [`lib/workspace/template-vars.ts`](../lib/workspace/template-vars.ts) — 同じ判断
- 逆に、[#698](https://github.com/Ubik0914/vaulter/pull/698) では
  **ロケールをサーバーで決めている** — `navigator` を描画中に読むと
  サーバーとクライアントで食い違い、hydration mismatch になるため

`推定`: 「どちらで決めるか」は一般則ではなく、**ずれたときに何が壊れるか**で決めている。
時計はずれると機能が無意味になる → クライアント。ロケールはずれると hydration が壊れる → サーバー。

---

## 読みと書きで、アクセス判定の関数を分ける {#access}

**判断.** 同じ「権限がある」でも、**読みの緩い判定と書きの厳しい判定を別の関数にする**。
呼び分けの間違いが起きないように、緩いほうを書き込み経路から**到達不能にする**。

**根拠.** [`lib/security/repo-access.ts`](../lib/security/repo-access.ts)

- `resolveRepoAccess` — 公開リポジトリ + `publicReadonly` なら `mode: "readonly"` を返す
- `checkRepoAccess` — 「**公開の読み取り専用経路を決して通さない**ので、
  これを呼ぶ書き込みルートは読み取り専用の閲覧者に対して fail closed になる」

---

## データの流れ: 永続層を3つに分ける {#persistence}

| どこ | 何 | 理由 |
| --- | --- | --- |
| GitHub リポジトリ | ノート本体 | 正本（[P14](principles.md#p14)） |
| `.workspace-md/` | ワークスペースの設定・壁紙 | Vault に付いて全端末へ行く |
| `localStorage` | その端末の作業状態 | その browser がどこまで行ったか |

**判断の記録.**

- [`lib/workspace/background.ts`](../lib/workspace/background.ts) —
  壁紙を Vault に置く理由: 「リポジトリに入っているものはどの端末からも同じに見える。
  スマホで開いても同じ写真が出るし、1年後も残っている（誰かがコミットしたファイルなので）」
- [`lib/workspace/config-dir.ts`](../lib/workspace/config-dir.ts) —
  `.workspace-md` が**アプリ名を含まない**理由（[P14](principles.md#p14)）
- [#688](https://github.com/Ubik0914/vaulter/pull/688)（撤回済み）—
  タブは `localStorage`。「**その browser がどこまで行ったか**であって、
  Vault が全端末へ運ぶものではない」

**アドレスバーも状態の置き場所として数える.**
#688 は「どのタブがアクティブか」を**保存しなかった** —
「アドレスバーが既に言っているので、2か所で言うのは1か所多い」。

---

## 外部サービスは「写し」であって切り替え先ではない {#backup}

[#618](https://github.com/Ubik0914/vaulter/pull/618) —
GitLab バックアップから promotion（正本の切り替え）モデルを削除。
「写しは写し。そこから読むものは無く、promote されるものも無く、
書ける2つ目の面も無い」。残したのは「**自分のコミットを持つバックアップは上書きではなく拒否**」
という規則だけ（[P12](principles.md#p12)）。

GitHub が止まったときの答えは「アプリ内に切り替えスイッチ」ではなく
「**ふつうの Git リポジトリなので clone して Obsidian や VS Code で開けばいい**」。

`推定`: 「アプリが無くてもデータが生き残る」ことを、機能で担保するのではなく
**保存形式の選択**（ただの Markdown、ただの Git）で担保している。
