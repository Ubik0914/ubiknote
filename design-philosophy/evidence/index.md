# 根拠の索引

原則・判断記録と、PR・コミット・ファイルの対応表。
[principles.md](../principles.md) と [decision-records.md](../decision-records.md) の
すべての主張は、ここから元の履歴へ辿れる。

---

## 調査した範囲

| | |
| --- | --- |
| リポジトリ | `Ubik0914/vaulter` |
| コミット | 1,020 件（2026-05-27 〜 2026-11-04） |
| PR | #1 〜 #698 のうち 639 件（612 が `Ubik0914`、27 が dependabot） |
| PR の状態 | マージ済み 621 / 未マージ 18 |
| ソースツリー | `app/` `components/`（103）`lib/`（markdown 69・workspace 94・github 27・security 10）`tools/perf/`（23）テスト 127 |
| ドキュメント | `README.md`、`CLAUDE.md`、`AGENTS.md`、`docs/`、`docs/design/`、`tools/perf/README.md` |

`git clone` は 50 コミットの shallow だったため、`git fetch --unshallow` で全履歴を取得した上で集計している。

---

## 調査できなかった範囲（重要）

ここに書くことは、**この文書集の信頼度を直接左右する**。

| 調べられなかったもの | 実際の数 | 影響 |
| --- | --- | --- |
| GitHub のコードレビューコメント | **0 件** | 「レビューで何を指摘したか」は一切分からない |
| PR 本文のうち、あなた自身が書いたもの | 612 件中 **482 件（79%）に Claude のフッタ**がある | 本文の言葉は、あなたの判断を Claude が代筆したものとして読むしかない |
| あなたの声が明確な issue/PR コメント | 667 件中あなたのものが 20 件、うち 19 件に Claude フッタ。**明確に素の声は1件**（[#308](https://github.com/Ubik0914/vaulter/pull/308) の「あと、なんかフォルダー作るボタン無くなってるのでサイドメニューに復活させておいてください。」） | 指示の原文はリポジトリにほぼ残っていない |
| チャット・口頭での指示履歴 | リポジトリ外。**このセッション分を除いて参照できない** | 「なぜそう言ったか」の一次資料が無い |
| 個別ファイルの diff | 全件は読んでいない（主題ごとにサンプリング） | 小さな実装上の癖は取りこぼしている可能性がある |
| 未マージで閉じた PR（18件） | 個別には調べていない | 「やろうとしてやめたこと」の一部が抜けている |
| dependabot PR（27件） | 意図的に除外 | 設計判断を含まないため |

**この制約から導いた読み方.**
本文の散文は代筆が多いので、**撤回・削除・二度目の拒否**という
「コードの動きそのもの」を最強の根拠として扱っている
（[README.md](../README.md#先に読むべき注意書き) の根拠の階層）。

---

## 原則 → 根拠

| 原則 | 主な PR / ファイル | 確認回数 | 強さ |
| --- | --- | --- | --- |
| [P1](../principles.md#p1) 概念が二重になったら片方を消す | [#216](https://github.com/Ubik0914/vaulter/pull/216) [#243](https://github.com/Ubik0914/vaulter/pull/243) [#286](https://github.com/Ubik0914/vaulter/pull/286) [#618](https://github.com/Ubik0914/vaulter/pull/618) | 4 | 強 |
| [P2](../principles.md#p2) 戻すことを恥としない | [#342](https://github.com/Ubik0914/vaulter/pull/342) [#400](https://github.com/Ubik0914/vaulter/pull/400) [#464](https://github.com/Ubik0914/vaulter/pull/464) [#689](https://github.com/Ubik0914/vaulter/pull/689) | 4 | 強 |
| [P3](../principles.md#p3) タブはこのアプリに合わない | [#243](https://github.com/Ubik0914/vaulter/pull/243)、[#688](https://github.com/Ubik0914/vaulter/pull/688)→[#689](https://github.com/Ubik0914/vaulter/pull/689) | 2（独立した機会） | 強 |
| [P4](../principles.md#p4) 推論ではなく実測で決める | [#342](https://github.com/Ubik0914/vaulter/pull/342) の drift 表、[`tools/perf/`](../../tools/perf/README.md) 23 ファイル | 168 PR 本文が計測に言及 | 強 |
| [P5](../principles.md#p5) 機能を消すときは権限と外部通信も畳む | [#606](https://github.com/Ubik0914/vaulter/pull/606)（CSP `camera=()`）[#216](https://github.com/Ubik0914/vaulter/pull/216)（Issues 権限） | 2 | 強 |
| [P6](../principles.md#p6) 走っていないコードは負債 | [#530](https://github.com/Ubik0914/vaulter/pull/530) [#606](https://github.com/Ubik0914/vaulter/pull/606) | 2 | 強 |
| [P7](../principles.md#p7) 詰まりうる状態を作らない | [#618](https://github.com/Ubik0914/vaulter/pull/618) [#202](https://github.com/Ubik0914/vaulter/pull/202) [#698](https://github.com/Ubik0914/vaulter/pull/698) | 3 | 強 |
| [P8](../principles.md#p8) クロムを削る | [#205](https://github.com/Ubik0914/vaulter/pull/205) [#273](https://github.com/Ubik0914/vaulter/pull/273) [#306](https://github.com/Ubik0914/vaulter/pull/306) [#459](https://github.com/Ubik0914/vaulter/pull/459) [#501](https://github.com/Ubik0914/vaulter/pull/501) [#503](https://github.com/Ubik0914/vaulter/pull/503) [#530](https://github.com/Ubik0914/vaulter/pull/530) | 7+ | 強 |
| [P9](../principles.md#p9) モバイルで先に決める | [#459](https://github.com/Ubik0914/vaulter/pull/459) → [#501](https://github.com/Ubik0914/vaulter/pull/501)、[#583](https://github.com/Ubik0914/vaulter/pull/583) | 3 | 中 |
| [P10](../principles.md#p10) 読むと書くで文字が動かない | [#370](https://github.com/Ubik0914/vaulter/pull/370) [#205](https://github.com/Ubik0914/vaulter/pull/205) | 2 | 中 |
| [P11](../principles.md#p11) 安全は path と権限で塞ぐ | [#63](https://github.com/Ubik0914/vaulter/pull/63) のコメント、[#68](https://github.com/Ubik0914/vaulter/pull/68) [#69](https://github.com/Ubik0914/vaulter/pull/69) [#72](https://github.com/Ubik0914/vaulter/pull/72)、[`lib/security/repo-access.ts`](../../lib/security/repo-access.ts) | 4 | 強 |
| [P12](../principles.md#p12) 壊すより拒否する | [#618](https://github.com/Ubik0914/vaulter/pull/618) [#90](https://github.com/Ubik0914/vaulter/pull/90) | 2 | 中 |
| [P13](../principles.md#p13) PR は戻せる単位 | [#689](https://github.com/Ubik0914/vaulter/pull/689)、[`docs/design/rename-to-flint.md`](../../docs/design/rename-to-flint.md)、`CLAUDE.md` | 2（反例 [#464](https://github.com/Ubik0914/vaulter/pull/464) [#370](https://github.com/Ubik0914/vaulter/pull/370) を明記） | 中 |
| [P14](../principles.md#p14) すでに誰かの手元にある名前は変えない | [`docs/design/rename-to-flint.md`](../../docs/design/rename-to-flint.md)（`--wsd-*` 2,060箇所）、[`lib/workspace/config-dir.ts`](../../lib/workspace/config-dir.ts) | 2 | 強 |
| [P15](../principles.md#p15) 下位互換は読みで吸収する | [`lib/workspace/config-dir.ts`](../../lib/workspace/config-dir.ts)、[`lib/workspace/toolbar-layout.ts`](../../lib/workspace/toolbar-layout.ts)、[`lib/docs/loader.ts`](../../lib/docs/loader.ts) | 3 | 中 |
| [P16](../principles.md#p16) 消す前に導線を確かめる | [#315](https://github.com/Ubik0914/vaulter/pull/315) [#306](https://github.com/Ubik0914/vaulter/pull/306) | 2 | 中 |

---

## 判断記録 → 根拠

| 記録 | PR / ファイル |
| --- | --- |
| [DR-01](../decision-records.md) クイックメモ廃止 | [#216](https://github.com/Ubik0914/vaulter/pull/216) |
| DR-02 タブを2度作って2度消した | [#243](https://github.com/Ubik0914/vaulter/pull/243)、[#688](https://github.com/Ubik0914/vaulter/pull/688) → [#689](https://github.com/Ubik0914/vaulter/pull/689) |
| DR-03 設定ディレクトリをアプリ名から切り離す | [`lib/workspace/config-dir.ts`](../../lib/workspace/config-dir.ts) |
| DR-04 promotion モデル削除 | [#618](https://github.com/Ubik0914/vaulter/pull/618) |
| DR-05 死んだコードの監査 | [#530](https://github.com/Ubik0914/vaulter/pull/530) [#606](https://github.com/Ubik0914/vaulter/pull/606) |
| DR-06 ヘッダーバーを3回で消す | [#459](https://github.com/Ubik0914/vaulter/pull/459) [#501](https://github.com/Ubik0914/vaulter/pull/501) [#503](https://github.com/Ubik0914/vaulter/pull/503) |
| DR-07 実測で修正を捨てた | [#341](https://github.com/Ubik0914/vaulter/pull/341) → [#342](https://github.com/Ubik0914/vaulter/pull/342) |
| DR-08 path と権限で塞いで main 直コミットを許す | [#63](https://github.com/Ubik0914/vaulter/pull/63) [#68](https://github.com/Ubik0914/vaulter/pull/68) [#69](https://github.com/Ubik0914/vaulter/pull/69) [#72](https://github.com/Ubik0914/vaulter/pull/72) |
| DR-09 脚注アンカーを2回で直す | [#693](https://github.com/Ubik0914/vaulter/pull/693) → [#696](https://github.com/Ubik0914/vaulter/pull/696) → [#697](https://github.com/Ubik0914/vaulter/pull/697) |
| DR-10 空リポジトリを申し出にする | [#698](https://github.com/Ubik0914/vaulter/pull/698) |
| DR-11 ツールバーを1つのプールにする | [#306](https://github.com/Ubik0914/vaulter/pull/306) [#315](https://github.com/Ubik0914/vaulter/pull/315) [#501](https://github.com/Ubik0914/vaulter/pull/501) [#686](https://github.com/Ubik0914/vaulter/pull/686) [#691](https://github.com/Ubik0914/vaulter/pull/691) |
| DR-12 改名の範囲を実装前に書く | [#695](https://github.com/Ubik0914/vaulter/pull/695)、[`docs/design/rename-to-flint.md`](../../docs/design/rename-to-flint.md) |

---

## コード側の根拠（引用したファイル）

| ファイル | どの主張の根拠か |
| --- | --- |
| [`lib/workspace/config-dir.ts`](../../lib/workspace/config-dir.ts) | P14 / P15 / 葉モジュール / コメントの書き方 |
| [`lib/workspace/templates.ts`](../../lib/workspace/templates.ts) | 葉モジュール |
| [`lib/workspace/toolbar-layout.ts`](../../lib/workspace/toolbar-layout.ts) | P15 / 状態の唯一の置き場所 / 寛容なパース |
| [`lib/workspace/daily-note.ts`](../../lib/workspace/daily-note.ts) | 型で状態を減らす / 時計はクライアント |
| [`lib/workspace/background.ts`](../../lib/workspace/background.ts) | 永続層の3分割 |
| [`lib/markdown/footnotes.ts`](../../lib/markdown/footnotes.ts) | コメントの書き方 / テスト可能性で分割 |
| [`lib/workspace/template-vars.ts`](../../lib/workspace/template-vars.ts) | 時計はクライアント |
| [`lib/docs/loader.ts`](../../lib/docs/loader.ts) | 寛容なパース |
| [`lib/security/repo-access.ts`](../../lib/security/repo-access.ts) | P11 / 読みと書きで関数を分ける |
| [`components/header-slot-context.tsx`](../../components/header-slot-context.tsx) | 循環依存を契約の型で切る |
| [`components/workspace-operations.ts`](../../components/workspace-operations.ts) | 同上 |
| [`components/settings-row.tsx`](../../components/settings-row.tsx) | 同上 |
| [`tools/perf/README.md`](../../tools/perf/README.md) | P4 / 計測の作り方 |
| [`docs/design/rename-to-flint.md`](../../docs/design/rename-to-flint.md) | P13 / P14 / DR-12 |
| `CLAUDE.md` / `AGENTS.md` | 自動マージ / 開発プロセス |
| [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) | マージ前のゲート |

---

## 集計の内訳（主張の裏付け）

**主題ごとの PR 数**（タイトル・本文のキーワード一致。重複カウントあり）

| 主題 | 件数 |
| --- | --- |
| sidebar / shell | 301 |
| file tree | 286 |
| rendering | 206 |
| editor | 195 |
| mobile | 188 |
| settings | 162 |
| github / commit | 126 |
| search | 120 |
| security | 107 |
| docs | 105 |
| mcp | 94 |
| perf | 67 |

**言葉の出現**

| 数えたもの | 件数 |
| --- | --- |
| 却下した案に言及する PR 本文 | 269 |
| 計測・実測に言及する PR 本文 | 168 |
| 撤回・削除を示すタイトル | 612 件中 61 |
| 直近200コミットのメッセージ本文 | 6,312 行（1コミットあたり約30行） |

`推定` と書いた箇所は、**この集計からは直接出てこない解釈**である。
`事実` と書いた箇所は、上の表か、リンク先の PR・ファイルで確認できる。

---

## 未解決の疑問点

履歴からは**答えが出なかった**もの。

1. **`workspace-shell.tsx` を 4,177 行のまま運用しているのは方針か、順番待ちか。**
   [#190〜#200](https://github.com/Ubik0914/vaulter/pull/200) で 1,697→1,011 行まで分割が進み、その後また育っている。
   [#168](https://github.com/Ubik0914/vaulter/pull/168) のコメントは「テストの無い対話ロジックには触れない」と言っているが、
   「触れるためにテストを足す」という選択が検討されたかは履歴に無い。
2. **未マージで閉じた 18 件は、何を拒否したのか。**
   個別に調べていない。P2（戻す）P3（タブ）の裏付けが増えるか、
   別の原則が出てくるかは未確認。
3. **i18n の扱いに一貫した方針があるか。**
   空リポジトリの最初のノート名が閲覧者の言語で変わる（`Welcome.md` / `はじめに.md`）一方、
   脚注の見出しは英語の `Footnotes` 固定。どちらが意図かは履歴に無い。
4. **`--wsd-*` を公開 API とする判断は、どこで決まったか。**
   [`rename-to-flint.md`](../../docs/design/rename-to-flint.md) に結論はあるが、
   そう決めた PR が見つかっていない（最初から前提として扱われている）。
5. **「0 件のレビュー」は方針か結果か。**
   1人開発である以上レビュー相手がいないだけとも読めるが、
   その場合に品質をどう担保するかは CI と撤回のしやすさに委ねられている（[P2](../principles.md#p2) / [P4](../principles.md#p4)）。
   明文の記述は無い。
