# 設計調査: NotionライクなUXが実現できていない原因と改善設計

Status: Investigation / 2026-07
Owner: vaulter (editor)
対象読者: フロントエンド / エディタ実装担当

> 目的は「Notionっぽい見た目」ではなく、**Markdown互換を保ったまま「Notionと同等レベルの編集体験」**を実現すること。
> 本書は既存コードの精読に基づく事実整理と、A/B/C の3段階改善案・推奨・ロードマップを提示する。Notion/Obsidian の内部は公開情報と観測可能な挙動ベースで比較する（内部ソースの断定はしない）。

---

## 0. 結論(先出し)

- 現状は **Markdown Source を単一の真実とし、CodeMirror がソーステキストを編集する「source-first」設計**。WYSIWYG(render-first)ではない。
- Notionとの最大の乖離は見た目ではなく **「編集面が2つに割れている」** こと:
  - `locked`(読み) = react-markdown による**別レンダラの読み取り専用ビュー**
  - `unlocked`(編集) = CodeMirror の**ソースエディタ**
  - この2モード制が「単一の常時編集面」というNotionの核と根本的に矛盾している。
- 付随して **レンダリングパイプラインが二重**(CodeMirror live-preview と react-markdown)、**編集単位が block ではなく行/文字**、**block affordance(handle/insert/drag)がエディタ側に存在しない**、**slashが block変換でなくテキスト補完**、**paste変換なし**、といった構造的欠落がある。
- CodeMirror 6 は Obsidian Live Preview と同じ土台であり、**方向性は正しい**。不足しているのは「単一面への統合」と「state駆動の block widget/overlay 層」。
- 推奨は **案B(単一 Live Preview 面への統合＋block gutter overlay)を段階実装し、必要に応じて案C(block-model)へ発展**。

---

## 1. 現状アーキテクチャ

### 1.1 コンポーネント責務

```mermaid
flowchart TD
  subgraph Server[Next.js Server Component]
    Page["note/[...path]/page.tsx<br/>GitHubから本文取得(rawBody)"]
  end
  subgraph Client[Client]
    NV["note-view.tsx (1115行)<br/>状態コンテナ / 真実の保持者"]
    subgraph Modes[排他の2モード]
      RV["MarkdownView (markdown-view.tsx)<br/>react-markdown 読み取り専用"]
      ED["MarkdownEditor (markdown-editor.tsx)<br/>CodeMirror 6 ソース編集"]
    end
    TB["MarkdownToolbar"]
    LP["live-preview.ts<br/>ViewPlugin: inline marker 非表示"]
    TW["table-widget.ts<br/>StateField: table block widget"]
    TE["table-edit.ts / blocks.ts / table.ts<br/>純ロジック(parse/format/move)"]
  end
  API["/api/github/file (PUT)<br/>/api/workspace/rename-note (batch)"]
  GH[(GitHub repo<br/>= 永続ストア)]

  Page -- rawBody --> NV
  NV -- "draft(=Markdown string)" --> ED
  NV -- "transformWikiSyntax(draft)" --> RV
  ED --- LP
  ED --- TW
  TW --- TE
  NV -- "autosave(debounce 1.5s)" --> API --> GH
  GH -. "router.refresh() 再取得" .-> Page
```

- ****State / 真実****：**実体：** `note-view.tsx` の `draft: string` / **責務：** 現在の本文Markdownを保持。全編集はこの1文字列へ収束 / **事実(コード)：** `useState(rawBody)` (`note-view.tsx:80`)
- ****CodeMirror****：**実体：** `markdown-editor.tsx` / **責務：** ソーステキストの編集。1度だけ生成し以後は命令的に操作 / **事実(コード)：** `EditorView` を `useEffect([])`内で生成 (`:292`)
- ****Markdown Parser****：**実体：** `@codemirror/lang-markdown` (編集時) / `remark-*` (読み時) / **責務：** **2系統**。編集側はCM内蔵Lezer、読み側はremark(mdast) / **事実(コード)：** `markdown({base:markdownLanguage})` (`:360`) / `remarkGfm` 他
- ****Markdown Renderer****：**実体：** (a) live-preview decorations + table widget (b) react-markdown / **責務：** **2系統**。(a)は marker隠し+table のみ、(b)は全要素 / **事実(コード)：** `livePreview()`/`tableWidgets()` (`:363-364`) / `MarkdownView`
- ****React****：**実体：** `note-view` / `markdown-view` / toolbar / **責務：** モード切替・chrome・読みビュー描画。CM内部には介入しない / **事実(コード)：** `{locked ? <MarkdownView/> : <MarkdownEditor/>}` (`:1015`)
- ****保存フロー****：**実体：** `commitSave` → fetch → GitHub / **責務：** debounce autosave → `PUT /api/github/file`。楽観スナップショット + `router.refresh()` / **事実(コード)：** `:643` `commitSave`, `:200` autosaveTimer, `:775` `router.refresh()`

### 1.2 保存フロー(詳細)

1. 編集 → `updateListener` が `onChange(doc.toString())` (`:373`) → `note-view` の `setDraft`。
2. `draft` 変化 → autosave effect が 1500ms debounce (`:200`) → `commitSave(path,{autosave:true})`。
3. `commitSave` → `PUT /api/github/file`(本文) または rename時は `POST /api/workspace/rename-note`(batch put+delete)。
4. 成功 → `savedSnapshot`(楽観値)を保持しつつ `router.refresh()` でServer Component再実行→再取得 (`:775`,`:795`)。GitHubの結果整合性の遅延を `savedSnapshot` で吸収 (`:141-150`)。

> **重要**: 保存は「Markdown文字列のコミット」。編集モデルが文字列である以上、保存は素直だが、**編集体験(block操作)とは無関係の層**。ここはNotion差の主因ではない。

---

## 2. 編集モデル(正確な説明)

**現状は完全に `Markdown Source → CodeMirror → (部分)Render` の source-first。**

```
Markdown(draft: string)  ← 単一の真実
      │  CodeMirrorがテキストとして編集(行/文字)
      ▼
CodeMirror doc(= 同じMarkdown文字列)
      │  ├─ live-preview: カーソル行以外の inline marker(#, *, `)を Decoration.replace({})で隠す
      │  ├─ table-widget: カーソルが乗っていない table を block widgetで描画、乗ると素のソースに戻す
      │  └─ syntaxHighlighting: 見出し等をCSSでスケール
      ▼
「なんとなく整形されて見えるソース」
```

- `Render → Markdown同期`(WYSIWYGのcontentEditableを編集し、そこからMarkdownを再生成)は**存在しない**。
- `locked`(読み)時の react-markdown 描画は **完全に別レンダラ**で、**編集不可**(`editable={false}`)。ここを編集してMarkdownへ戻す経路は無い。
- つまり「render上で編集」できるのは、CodeMirror内の table widget が**ソースを書き換える**限定的ケースのみ(`table-widget.ts` の `applyEdit`)。それ以外の block(見出し/リスト/引用/画像/callout)は render上の直接操作を持たない。

**結果**: Notionの「描画されたものをそのまま触る」体験に対し、本実装は「ソースを、部分的に整形して見せている」段階。ここが体験差の出発点。

---

## 3. Notionとの差分

- ****編集単位****：**現在(vaulter)：** 行/文字(CodeMirror text range) / **Notion：** **Block**(段落・見出し・リスト項目・table等が第一級オブジェクト)
- ****描画単位****：**現在(vaulter)：** (編集)行のdecoration + table widget / (読み)react-markdownのDOM。**2系統** / **Notion：** 単一の block ツリーを常時レンダリング
- ****カーソル****：**現在(vaulter)：** text caret(offset)。widget内は独自DOM、`atomicRanges`未使用でwidget跨ぎが不定 / **Notion：** block内テキストcaret + block境界の扱いが一貫
- ****Block****：**現在(vaulter)：** 概念として無い。行レンジのヒューリスティック(`blocks.ts`,`findTableBlock`)で近似。**安定IDなし** / **Notion：** 各blockに安定ID。移動/参照/コメントの基盤
- ****Selection****：**現在(vaulter)：** text selection のみ(`drawSelection`)。複数選択は`allowMultipleSelections`だが**block選択は無い** / **Notion：** text選択 + **block選択**(block単位で複数選択・drag)
- ****Undo****：**現在(vaulter)：** CodeMirror history(文字編集単位)。table +行等の programmatic dispatchも1エントリ / **Notion：** block操作単位でまとまる(block移動=1 undo)
- ****Drag****：**現在(vaulter)：** **編集面に無い**(読みビューに実装後 #228 で撤去)。ソース上のD&Dは未実装 / **Notion：** block handle(⋮⋮)から常時drag並べ替え
- ****Table****：**現在(vaulter)：** 編集時のみ widget化(+行/+列, caret侵入でソース復帰)。読みは静的 / **Notion：** 常時インタラクティブ(セル編集・行列操作・型)
- ****Paste****：**現在(vaulter)：** **変換なし**(CM既定=素テキストをソースへ) / **Notion：** HTML/リッチ貼付を block へ変換
- ****Hover****：**現在(vaulter)：** 編集面に block hover UI 無し(table barのみ)。読みビューのhoverは撤去済 / **Notion：** 各blockに hover で handle/+ が出る gutter

---

## 4. UXを阻害している根本原因

各原因に「なぜ起きるか / ユーザー影響 / 修正難易度」を付す。

### R1. 編集面が2モードに分裂している(最重要)
- **なぜ**: `note-view` が `{locked ? <MarkdownView(react-markdown, 読取専用)> : <MarkdownEditor(CodeMirror)>}` と排他描画 (`:1015`)。`locked`は既定ON、⌘⇧Rで切替。
- **影響**: Notionの「常時同じ面で見た目のまま編集」が原理的に不可能。読みでは触れず、編集ではソースが露出。block affordance(handle/+/drag)は「読みビューに置くと読取専用と矛盾」→撤去(#228)、table widgetは「編集モードのみ」と、機能がモードに分散して一貫しない。
- **難易度**: 高(設計変更)。

### R2. レンダリングパイプラインが二重
- **なぜ**: 編集=CM live-preview decorations、読み=react-markdown(remark/rehype)。別実装 (`live-preview.ts` vs `markdown-view.tsx`)。
- **影響**: 出力が食い違う(編集面はimage/mermaid/math/calloutをwidget化せず、marker隠しとtableのみ)。二重保守。live previewが「中途半端」に見える。
- **難易度**: 高。

### R3. Markdown/テキスト中心で block モデルが無い
- **なぜ**: CMの基本単位はtext(line/offset)。block操作は行レンジ推定(`blocks.ts` `moveBlock`, `findTableBlock`)で再構成。**安定 block ID が無い**。
- **影響**: loose list/ネストで境界が崩れ得る。drag/handle/選択が近似で、Notionの確実さに届かない。block参照/コメント等の発展余地も塞がる。
- **難易度**: 高(モデル導入)。

### R4. CodeMirror widget/decoration の制約
- **なぜ**: 行を跨ぐ block widget は **StateField/facet でしか提供できない**(ViewPlugin不可、#230で判明)。widgetは**素のDOM**(React不可)。`atomicRanges`未設定でcaretがwidget内に入り得る。
- **影響**: リッチな in-editor UI(hover handle, menu)を作るのにReactの資産が使えず、命令的DOM+手動listenerになる(現に table barは手書きDOM `table-widget.ts`)。実装が重く壊れやすい。
- **難易度**: 中(パターン確立で回避可能, §5/§6参照)。

### R5. React ↔ CodeMirror の責務分離が場当たり
- **なぜ**: エディタは1度生成し命令的に操作、`value`は全文replace差分で同期 (`:412`)、drag stateはモジュールグローバル(過去実装)、widgetは命令的DOM。橋渡し(portal等)の共通基盤が無い。
- **影響**: in-editorのReact UI(slash menu, hover, handle)を足すたびに独自配線。状態がReact/CM/DOMに散る。
- **難易度**: 中。

### R6. Selection/Caret が text-only(block選択が無い)
- **なぜ**: `drawSelection`はtext range。block選択の概念/facetが無い。
- **影響**: 「blockを掴んで複数選択→drag/削除」ができない。Notionの基本操作が欠落。
- **難易度**: 中〜高。

### R7. Block affordance(handle/insert/drag)が編集面に無い
- **なぜ**: 読みビュー(react-markdown)に実装後、読取専用と矛盾するため撤去(#228)。編集面(CM)には未移植。
- **影響**: hover gutter(⋮⋮ / +)というNotionの中核操作系が編集中に一切出ない。
- **難易度**: 中(§5のwidget/overlayパターンで実装可)。

### R8. Slash が block変換でなくテキスト補完
- **なぜ**: `slashComplete`はCMの`autocompletion` override。`/`後にmarkdown接頭辞を挿入するだけ(`:757`, `icons:false`, フラット, 既存blockの「変換」不可)。
- **影響**: Notionの「/ で block生成・型変換・リッチメニュー(icon/プレビュー/グループ)」に対し貧弱。
- **難易度**: 中(menuはReact portalで刷新可)。

### R9. Paste変換が無い
- **なぜ**: paste handlerが存在しない(grep結果0)。CM既定=素テキストをソースへ。
- **影響**: HTML/表/リストのリッチ貼付が崩れる。Notion移行体験を大きく損なう。
- **難易度**: 中(`EditorView.domEventHandlers({paste})` + HTML→md変換)。

### R10. Undoがblock非対応
- **なぜ**: CM historyは文字編集単位。table +行等の全ブロックreplaceも1エントリだが、block移動/型変換のsemantic groupingは無い。
- **影響**: 操作とundo粒度がずれ、Notionの「1操作=1undo」感に届かない。
- **難易度**: 中(transaction annotation/`isolateHistory`で調整可)。

---

## 5. CodeMirror 6 の制約(事実整理)

今回の #229→#230 の失敗(ViewPluginでblock widgetを出そうとして描画されず、StateField化で解決)を含め、要点を整理する。

- ****Block Widget****：**制約/仕様：** 行を跨ぐ/縦レイアウトを変える decoration(block widget, 改行をまたぐreplace)は **StateField/facet 経由でのみ提供可**。ViewPluginの`decorations`は inline・レイアウト安定なもの限定。理由: viewport/height計算がplugin実行前にblock情報を必要とするため。 / **設計への含意：** table等の block widgetは必ず state(field)で提供。#230の教訓。
- ****Decoration****：**制約/仕様：** 4種: `mark`(inline装飾)/`replace`(範囲置換, `block:true`で行跨ぎ)/`line`(行属性)/`widget`(点挿入)。`RangeSetBuilder`は昇順追加必須、重複不可。 / **設計への含意：** 種別に応じ提供元(field/plugin)を選ぶ。table/画像/calloutは replace+widget+block。
- ****WidgetType****：**制約/仕様：** `toDOM()`は**素のHTMLElement**。差分は`eq()`、更新は`updateDOM()`。Reactは直接使えない。`ignoreEvent()`でwidget内イベントをCMに横取りさせない。`estimatedHeight`/measureで動的高さ対応。 / **設計への含意：** Reactを使うなら **createPortalでwidget DOMへ描画**する橋を用意(§6のObsidian/各種CM+React事例)。
- ****ViewPlugin****：**制約/仕様：** viewport/DOMに近い処理。inline decorations可。**block/height変化decorationは不可**。 / **設計への含意：** hover等の一時装飾やイベントに使う。構造decorationはfieldへ。
- ****StateField****：**制約/仕様：** `create/update(tr)/provide`。transactionで純粋更新。`provide: f => EditorView.decorations.from(f)` でdecoration facetへ。 / **設計への含意：** block widget・block選択・block範囲はfieldで持つ。
- ****Transaction****：**制約/仕様：** 状態変更の唯一経路(changes/selection/effects/annotations)。widgetからの編集も`view.dispatch`。`isolateHistory`/annotationでundo粒度制御。 / **設計への含意：** block操作を1 transaction/1 undoにまとめる設計が可能。
- ****Selection****：**制約/仕様：** `EditorSelection`(複数range)。`allowMultipleSelections`必要。**block選択は非ネイティブ**(自前facet/fieldで表現し、装飾で可視化)。 / **設計への含意：** block選択は独自state + line decoration + キーマップで実装。
- ****DOM Event****：**制約/仕様：** CMがcontentEditableを所有。`EditorView.domEventHandlers`で介入。widget内は`ignoreEvent`と自前listenerで制御。`atomicRanges`でreplaced範囲をcaret移動から原子扱いに。 / **設計への含意：** handle/drag/pasteはdomEventHandlers。widget内クリックはignoreEvent+listener。table widgetに`atomicRanges`追加でcaret跨ぎを安定化。

> **結論**: 「CodeMirrorでは無理」な事項は無い。Obsidian Live Preview と同型の**state駆動 block widget + Reactブリッジ(portal) + 独自block選択**で、要求機能はすべて実装可能。制約は「提供元(field vs plugin)」と「widget=素DOM」の2点で、いずれも既知の回避パターンがある。

---

## 6. Obsidian はどう実現しているか(参考設計)

観測・公開情報ベース(内部ソースの断定はしない)。

- **土台**: Obsidian のエディタは **CodeMirror 6**。本プロジェクトと同じ。
- **Live Preview**: 「編集ビュー」の中に **Source mode / Live Preview** の2サブモードがあり、Reading view(完全読取)は別。Live Previewは**単一面**で、
  - syntax tree(Lezer)から **decorationを state で構築**し、block(見出し/引用/callout/table/embed/math/image/code)を widget 描画。
  - **カーソルがそのlineに入ると、その要素だけ素のMarkdownソースを表示**(reveal-on-caret)。本プロジェクトの table-widget と**同一パターン**。
  - replaced範囲は **atomic range** 化してcaret移動を安定化。
- **Table編集**: tableは interactive widget。セルは編集可能で、編集結果を**ソースMarkdownへ書き戻す**。行列操作UIも widget 内。→ 我々の table-widget の完成形。
- **Block編集/handle**: gutter/handleやdrag並べ替えはCM上の**行(block)単位の座標**に対して overlay/decoration で実現。
- **Widget内リッチUI**: widgetは素DOMだが、Obsidianは内部Componentで描画(Reactではないが、"widget=素DOM上に自前UI"という構造は同じ)。**Reactスタックなら createPortal でwidget DOMにReactを流し込む**のが定石。
- **Source切替**: 「編集ビューでcaretが要素に入る→ソース、出る→widget」を全blockで一貫適用。モード切替(読み/編集)は**面の入れ替えではなく、同一面内のdecoration差分**。

**採用すべき設計**:
1. **単一 Live Preview 面**(読み用の別react-markdownを編集導線から外す)。
2. **全block を state駆動 widget 化 + reveal-on-caret + atomicRanges**(tableで実証済みパターンの横展開)。
3. **widget/overlayへ React を portal で注入**する共通ブリッジ。
4. **block選択・block gutter(handle/+/drag)** を独自 state + overlay で追加。

---

## 7. 根本改善案 A / B / C

> 場当たり修正は不可。3段階を提示し比較する。

### 案A: 最小修正(2モード維持のまま編集面を強化)
- 内容: `locked`読みビューはそのまま。**編集(CM)面に live-preview を拡充**(image/callout/math/mermaidもwidget化)し、**block gutter(hover handle + insert + drag)をCM widget/overlayで追加**、slashをReact portalメニュー化、paste変換を追加。table widgetは継続。
- メリット: 既存構造を壊さず着手可能。段階リリース容易。低リスク。
- デメリット: **R1(2モード分裂)が残る**=Notion核の「常時同一面」は未達。読み/編集の一貫性ギャップは残存。
- 工数: 中(2〜4週相当) / 保守性: 中(二重レンダラ継続) / **UX改善量: 中**。

### 案B: 中規模改善(単一 Live Preview 面へ統合) ★推奨
- 内容:
  1. **編集導線を単一のCM Live Preview面に統合**。react-markdownは「純Readingモード(印刷/エクスポート/公開プレビュー)」専用に格下げし、通常の閲覧⇄編集は**同一CM面のdecoration差分**で表現(lock=全widget/caret無効, edit=reveal-on-caret)。
  2. **block affordance層**: 行(block)座標に対する **React overlay(portal)** で hover handle(⋮⋮)/insert(+)/drag を実装。dragはソース行レンジ移動(`blocks.ts` `moveBlock`を再利用)。
  3. **block widget を横展開**(table実証パターン): image/callout/math/mermaid/hr/embed。全て state field + atomicRanges。
  4. **slash → block変換メニュー**(React portal, icon/グループ/プレビュー, 既存block型変換も)。
  5. **paste変換**(HTML→md)。
  6. 軽量な **block選択**(handleクリックで行レンジ選択→drag/削除)。
- メリット: **R1/R2/R7/R8/R9を一挙に解消**。単一面=Notion核。CM6継続でObsidian同型=実績あり。段階実装可。
- デメリット: overlay座標同期・reveal-on-caretの詰めが必要。初期実装量は大。
- 工数: 大(6〜10週相当) / 保守性: 中〜高(レンダラ一本化) / **UX改善量: 大**。

### 案C: 理想設計(block-model エディタ)
- 内容: Markdown ⇄ **AST(mdast/remark)** ⇄ **Block Tree(安定ID付き)** を中核に据え、各blockを**React block**として描画。テキスト編集は block内の CM6 ミニインスタンス or 単一CM+block decoration。**block選択/drag/undoをblock操作単位で一級化**。Markdownは**シリアライズ形式**として round-trip(remark stringify)。
- メリット: Notionと**同型の内部モデル**。block参照/コメント/同期など将来機能の基盤。UX最大。
- デメリット: 事実上エディタ全面再構築。Markdown round-trip の情報欠落(空白/整形)対策が要る。初期リスク特大。
- 工数: 特大(数ヶ月) / 保守性: 高(レイヤ分離明確)だが構築コスト大 / **UX改善量: 最大**。

### 比較表

- **2モード分裂(R1)解消**：**案A 最小：** ✗ / **案B 統合(推奨)：** ◎ / **案C block-model：** ◎
- **二重レンダラ(R2)解消**：**案A 最小：** ✗ / **案B 統合(推奨)：** ○(編集面一本化) / **案C block-model：** ◎
- **block affordance(R7)**：**案A 最小：** ○ / **案B 統合(推奨)：** ◎ / **案C block-model：** ◎
- **block選択/drag(R6)**：**案A 最小：** △ / **案B 統合(推奨)：** ○ / **案C block-model：** ◎
- **Markdown互換**：**案A 最小：** ◎ / **案B 統合(推奨)：** ◎ / **案C block-model：** ○(round-trip注意)
- **工数**：**案A 最小：** 中 / **案B 統合(推奨)：** 大 / **案C block-model：** 特大
- **リスク**：**案A 最小：** 低 / **案B 統合(推奨)：** 中 / **案C block-model：** 高
- **保守性**：**案A 最小：** 中 / **案B 統合(推奨)：** 中〜高 / **案C block-model：** 高
- **UX改善量**：**案A 最小：** 中 / **案B 統合(推奨)：** 大 / **案C block-model：** 最大

---

## 8. 推奨案と理想アーキテクチャ

### 8.1 推奨: **案B を段階実装し、Cへ発展余地を残す**
理由:
- Notionとの最大差 **R1(2モード)** を解くのは B/C のみ。C は多月規模・高リスクのため、まず **B で単一面を確立**(最大の体験ゲイン)し、必要になった時点で block-model(C) へ寄せる。
- CM6 は Obsidian Live Preview の実績土台。**tableで実証済みの state-widget + reveal-on-caret パターンを横展開**するのが最短かつ低リスク。
- Markdown互換(git/差分/相互運用)を維持できる。

### 8.2 理想アーキテクチャ図(Bの到達形 / Cへの橋)

```mermaid
flowchart TD
  MD["Markdown(draft) = 単一の真実 / git保存"]
  MD --> DOC["CodeMirror 6 doc(text = Markdown)"]

  subgraph CM["単一 Live Preview 面(CM6)"]
    DEC["Decoration層(StateField)<br/>block widget: table/image/callout/math/mermaid/hr<br/>inline marker 非表示 / reveal-on-caret / atomicRanges"]
    SEL["Selection層<br/>text選択 + block選択(独自field)"]
  end
  DOC --> DEC
  DOC --> SEL

  subgraph OVL["React Overlay(portal, block座標に追従)"]
    HANDLE["Block gutter: ⋮⋮ handle / + insert"]
    DND["Drag & Drop(行レンジ移動 = blocks.moveBlock)"]
    SLASH["Slash / Block変換メニュー"]
    HOVER["Hover UI / Block menu"]
  end
  DEC -. "block座標(coordsAtPos)" .-> OVL
  OVL -. "view.dispatch(transaction)" .-> DOC

  DOC -->|"doc.toString()"| SER["Markdown"]
  SER -->|"autosave(debounce)"| API["/api/github/file"] --> GH[(GitHub)]

  MD -. "純Readingモード(印刷/公開のみ)" .-> RM["react-markdown(編集導線からは分離)"]

  %% Cへの発展
  DOC -. "将来: remark/mdast" .-> AST["AST → Block Tree(安定ID)"]
```

要点:
- **単一面**: 通常の閲覧も編集も同一CM面。lock=reveal無効(全widget)、edit=reveal-on-caret。react-markdownは**純Reading専用**に隔離。
- **Decoration層(state)**: 全block widget + marker隠し + atomicRanges を StateField で提供(#230の教訓を全体適用)。
- **React Overlay(portal)**: block gutter/insert/drag/slash/hover を **React**で実装し、`view.coordsAtPos`/block行レンジからDOM座標を得て overlay 配置。操作は transaction で doc(=Markdown)へ反映。
- **block選択**: 独自 field + line decoration + キーマップ。handleクリックで block 行レンジを選択、drag/削除。
- **Markdownは常に真実**。将来 C 化する際は DOC の上に mdast/Block Tree を被せる(段階移行可能)。

---

## 9. 実装ロードマップ(Issue単位)

> 各Phaseは独立リリース可能。Phase1-2で「単一面の土台」、3-5で「Notion操作系」、6-8で「仕上げ」。

### Phase 0: 基盤(ブリッジと座標)
- [ ] **I-0.1 React-in-CodeMirror ブリッジ**: WidgetType/overlayへ `createPortal` でReactを注入する共通ユーティリティ(mount/unmount/更新)。
- [ ] **I-0.2 Block行レンジ提供層**: doc から top-level block の行レンジ+安定keyを算出する StateField(既存 `blocks.ts`/`findTableBlock` を統合・強化。loose list/ネスト対応)。
- [ ] **I-0.3 table widget を atomicRanges 化**(caret跨ぎ安定化。既存 `table-widget.ts` 拡張)。

### Phase 1: 単一 Live Preview 面への統合(最重要)
- [ ] **I-1.1 lock/edit を「面切替」から「同一CM面のdecoration差分」へ**: `note-view` の `{locked ? MarkdownView : MarkdownEditor}` を廃し、常にCM。lock時は reveal無効(全widget)+`readOnly`。
- [ ] **I-1.2 react-markdown を純Readingモードへ隔離**(印刷/公開プレビュー専用ルートに限定)。
- [ ] **I-1.3 live-preview widget 横展開**: image/callout/math/mermaid/hr を state-widget化(reveal-on-caret + atomicRanges)。

### Phase 2: Block Handle / Hover UI
- [ ] **I-2.1 Block gutter overlay**: 各blockのhoverで左ガターに ⋮⋮ handle を表示(React overlay, block座標追従)。
- [ ] **I-2.2 Hover block menu**: handleクリックで block操作メニュー(複製/削除/型変換)。

### Phase 3: Insert Button / Slash 刷新
- [ ] **I-3.1 Insert(+)ボタン**: ガターの + で下に空block挿入 → slashメニュー起動。
- [ ] **I-3.2 Slash を React portal メニュー化**: icon/グループ/プレビュー、既存blockの**型変換**対応(現 `slashComplete` を置換)。

### Phase 4: Drag & Drop(block並べ替え)
- [ ] **I-4.1 handleからdrag**: dropインジケータ + `blocks.moveBlock` で行レンジ移動(既存純ロジック再利用)。タッチ対応。
- [ ] **I-4.2 undo粒度**: drag/型変換を1 transaction/1 undo に(annotation)。

### Phase 5: Table 編集の完成
- [ ] **I-5.1 セル内編集をwidget上で**(現状は caret侵入でソース復帰。Obsidian式にwidgetセル編集→ソース書戻し)。
- [ ] **I-5.2 行/列の削除・並べ替えハンドル**(既存 +行/+列 に加える)。

### Phase 6: Selection(block選択)
- [ ] **I-6.1 block選択 state**: handleクリック/⇧クリックで block範囲選択(独自field + line decoration)。
- [ ] **I-6.2 block選択の操作**: 複数block drag/削除/複製、Escで解除。

### Phase 7: Paste / 相互運用
- [ ] **I-7.1 paste変換**: `domEventHandlers({paste})` で HTML→Markdown(表/リスト/見出し)。
- [ ] **I-7.2 画像貼付**: 画像paste→asset保存導線(既存 `/api/github/asset` と接続)。

### Phase 8: 仕上げ / 計測
- [ ] **I-8.1 caret/selection の見た目統一**(§theming, `--wsd-selection`活用)。
- [ ] **I-8.2 パフォーマンス**(大ノートでのdecoration再構築の差分化、viewport限定)。
- [ ] **I-8.3 E2E**(block操作/slash/drag/tableの回帰テスト)。

### 依存関係(要約)

```mermaid
flowchart LR
  P0[Phase0 基盤] --> P1[Phase1 単一面]
  P1 --> P2[Phase2 Handle/Hover]
  P2 --> P3[Phase3 Insert/Slash]
  P2 --> P4[Phase4 Drag]
  P1 --> P5[Phase5 Table完成]
  P2 --> P6[Phase6 Block選択]
  P1 --> P7[Phase7 Paste]
  P3 --> P8[Phase8 仕上げ]
  P4 --> P8
  P6 --> P8
```

---

## 付録: 主要な事実の出典(コード位置)

- 2モード排他描画: `components/note-view.tsx:1015` `{locked ? <MarkdownView/> : <MarkdownEditor/>}`
- 真実=Markdown文字列: `components/note-view.tsx:80` `useState(rawBody)`；`:373` `onChange(doc.toString())`
- 読み側レンダラ: `components/note-view.tsx:529` `transformWikiSyntax(draft)` → `MarkdownView`(react-markdown)
- 編集側「render」: `components/markdown-editor.tsx:363` `tableWidgets()`, `:364` `livePreview()`
- live-previewはinline markerのみ: `lib/markdown/live-preview.ts:1-6`(block widget非対応の明記)
- block widgetはStateField必須(#230): `lib/markdown/table-widget.ts`(ViewPlugin→StateFieldへ修正)
- slashはテキスト補完: `components/markdown-editor.tsx:757` `slashComplete`, `:731` `BLOCK_CHOICES`
- paste handler無し: リポジトリ内 grep 0件
- block handle/insert/drag(編集面)無し: 同上 0件；読みビュー実装は #228 で撤去
- atomicRanges 未使用: リポジトリ内 grep 0件
- 保存: `components/note-view.tsx:643` `commitSave` → `PUT /api/github/file`；`:775/:795` `router.refresh()`
