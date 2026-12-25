@AGENTS.md

# Workflow

When a task's changes are complete and pushed, create a pull request and merge
it into `main` automatically — do not stop to ask for confirmation first.

If the branch's previous pull request has already been merged, restart the
branch from the latest `main` before opening the new pull request (a merged PR
is finished and must not be reused).

Keep the remote down to `main` and the branches of open pull requests. After a
pull request is merged or closed, delete its head branch, and delete any other
branch whose pull request has already been merged or closed. If the
environment refuses the deletion, list the leftover branches in the reply so
the owner can delete them.

# Writing Japanese text (docs, UI strings, commit and PR bodies)

Every Japanese text in this repository — `docs/*.md`, the Japanese strings in
`lib/i18n/messages.ts`, and Japanese PR descriptions — follows these rules:

- ユーザーが意思を持って行うことは能動態、システムが自動で行うことは受動態で書く
  - 例: 「利用者が金額を確定する」「確定すると、差分が記録される」
- 体言止めは箇条書き以外で使わない
- `docs/*.md` では読点「、」を使わない。名詞を並べるときは「・」でつなぎ、節の区切りは読点なしで続けるか文を分ける
- `docs/*.md` は音読みの漢語を基本にする。和語の動詞（要る・変える・消す・選ぶ・使う）は漢語（不要・変更・削除・選択・利用）で書く。画面の文言を「」で引用するときは画面のとおりに書く
- 比喩的なビジネス表現を使わず、具体的に書く。何が重要なのか、何を変更するのかが明確に分かる表現にする
  - 使わない言葉: 「本丸」「肝」「目玉」「柱」
- 一般的な業務文書で常用しない言葉は使わず、簡潔な言葉で書く
  - 使わない言葉（かっこ内は言い換えの例）:
    - 「正本」（元になるデータ、基準になるファイル）
    - 「導出」（計算する、求める、〜をもとに作る）
    - 「表出」（見つかる、表に出る）
    - 「退行」（デグレ、以前動いていた機能が動かなくなる）
    - 「帰結」（結果）
    - 「所与」（決まっている、前提の）
    - 「毀損」（損なう、下げる）
- 意味を推測させる表現は使わない
  - 抽象的な言葉で済ませず、何を、どうするのかを書く。抽象的な言葉の例: 「適切に」「効果的に」「様々な」「柔軟に」「しっかり」
  - 例: 「適切に設定する」ではなく「タイムアウトを30秒に設定する」と書く
  - 「重要です」と書くときは、何が起きるから重要なのかも書く
- 意味が変わらない範囲で、語数がなるべく少なくなるように書く。ただし、主語や条件など意味に必要な語は省かない
  - 「〜することができます」は「〜できます」と書く
  - 「確認を行う」は「確認する」のように、「〜を行う」を動詞にして書く
  - 「〜において」は「〜で」、「〜に関して」は「〜について」と書く
  - 「〜ということ」「〜という形で」のように、なくても意味が変わらない言葉は削る
- 同じ内容を何度も書かない。同じ内容を書くのは、本文と要点のまとめの2回までにする
  - 書き出しで、質問や依頼の内容を言い直さない
  - 本文が短いときは、要点のまとめを書かない
  - 文書の前の章で書いた内容はくり返さず、「前の章で挙げた〜」のように参照する
- 引用する原文（仕様書など）にこれらのルールに合わない表現があるときも、原文を書き換えずにそのまま引用する

# UI wording (Japanese strings on screen)

The Japanese strings in `lib/i18n/messages.ts` and any Japanese text written
directly in components follow these rules in addition to the ones above:

- UI文言は簡潔かつ中立的な書き言葉に統一する
- 口語表現・感嘆表現・不要な副詞（まだ・もう一度・すぐに・そのまま など）を使わない
- 見出し・ラベル・ステータスは原則として体言止めにする（例: 「読み込み中…」「背景写真なし」）
- ボタンは操作対象と動作を簡潔に示す（例: 「テンプレートを作成」「絞り込みを解除」「再試行」）
- 操作結果・エラー・案内には簡潔な敬体を使う（例: 「保存しました」「この端末にのみ適用されます。」）
- 過剰な敬語や冗長な説明を使わない
- 同一の概念には同一の用語を使う。用語は `docs/*.md` に合わせる（閲覧モード・書き出し・削除・ワークスペース・frontmatter など）
- エラーは発生した事象と必要な対処を書く（例: 「GitLab のプロジェクトが見つかりません。プロジェクト URL を確認してください。」）
- 親しみやすさよりも明瞭性・一貫性・可読性を優先する
- 画面の文言を変更したときは、その文言を「」や表で引用している `docs/*.md` も同じ変更で更新する
