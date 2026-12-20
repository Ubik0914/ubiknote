# サービス名を UbikNote にする — 改名の範囲

Status: 人が見る名前・色・アイコン・アプリ自身の設定フォルダ 実施済み / 内部識別子 未着手 / 2026-11-21
Owner: vaulter
Scope: 「Websidian」という名前の置き換えと、イメージカラーの紫→赤。
どこを変え、どこを**変えてはいけない**か

この文書は旧 `rename-to-flint.md` を置き換える。
名前は Flint ではなく UbikNote になった。区分と判断はそのまま引き継いでいる。

---

## 0. 結論

**人が見る名前だけを変える。** 保存済みのデータが指している名前は変えない。

リポジトリ全体で `websidian` は今も1,500箇所を超える。
だが「名前」と「識別子」と「保存済みデータの鍵」は別物で、
3つ目を変えると既存の利用者が壊れる。

---

## 1. 変えたもの（人が見る名前）

`Websidian` を `UbikNote` に置換。**162箇所・125ファイル**。

一致の条件は「前後が ASCII の英数字・下線でないこと」。
`\bWebsidian\b` では足りなかった。
Python の `\b` は日本語の文字も単語文字として扱うため、
`Websidianがそこから読み書きする` のように仮名が続く箇所に当たらない。
最初の走査はこれで7箇所を取りこぼし、
`docs/gitlab-backup.md` の5箇所が残った。

ASCII 境界にすると、`loadWebsidianConfig` や `WebsidianSettings` のような
識別子には当たらない。置換前に実際の一致箇所を目で確認し、
すべてが画面文言・文書・コメントであることを確かめた。

履歴として旧名が残るべき場所は戻した。
`design-philosophy/decision-records.md` の DR-12 は
「Websidian から改名する」と決めたときの記録で、
ここを UbikNote にすると起きていないことを書いた記録になる。

- **`lib/seo/site.ts`**：**中身：** `SITE_NAME`。タイトル・OG・JSON-LD の大元
- **`app/layout.tsx`**：**中身：** iOS の `appleWebApp.title`
- **`app/manifest.ts`**：**中身：** PWA の `name` / `short_name`
- **`app/docs/layout.tsx`**：**中身：** ドキュメントサイトのタイトル
- **`app/login/page.tsx`・`app/contact/page.tsx`・`app/n-back/page.tsx`**：**中身：** 画面の文言
- **`components/docs/docs-topbar.tsx`・`docs-footer.tsx`**：**中身：** ドキュメントサイトの見出しと脚
- **`components/root-redirect.tsx`**：**中身：** 権限が無いときの案内文
- **`components/workspace-shell.tsx`**：**中身：** ブラウザタブのタイトル
- **`lib/github/repos.ts`**：**中身：** **新しく作るワークスペースの README に書かれる文**
- **`app/api/github/workspace-settings/route.ts`**：**中身：** **設定保存時のコミットメッセージ**
- **`docs/*.md`・`README.md`・`PROJECT_OVERVIEW.md`**：**中身：** 文書
- **`tools/android/twa-manifest.json`**：**中身：** Android の TWA
- **`.websidian/themes/*/manifest.json`（41ファイル）**：**中身：** テーマの作者表記

あわせて変えたもの:

- `package.json` の `name`（`websidian` → `axisnote`）
- 外部へ出す User-Agent すべて
  - `auth.ts`・`lib/auth/refresh.ts`・`lib/github/client.ts`・`lib/github/batch.ts`・
    `lib/github/bulk-read.ts`・`lib/github/file.ts`・
    `app/api/workspace/gitlab-backup/route.ts` の `"websidian"`
  - `app/api/link-preview/route.ts` の `"websidian-link-preview"`
  - `app/api/url-to-markdown/route.ts` の `"websidian-import"`
  - `lib/mcp/tools.ts` の `"websidian-mcp"`

### イメージカラー 紫 → 赤

紫はブランド面（ランディング・サインイン・ドキュメント）にしか無い。
アプリ本体のアクセントは青で、これは利用者がテーマで変えられるもの。
今回は**ブランド面だけ**を赤にした。

- **`html.wsd-docs`（globals.css）**：**変えたもの：** `--wsd-accent-400..700` と `--wsd-link` / `--wsd-accent` を Tailwind violet の4段から red の同じ4段へ
- **同上**：**変えたもの：** ドキュメント上端の光（`.wsd-docs-ground`）
- **`.wsd-cta`**：**変えたもの：** ボタンのガラスの色
- **`.wsd-cta-ring`**：**変えたもの：** 縁を回る光と、減光設定時の静止リング
- **`@keyframes wsdLpTitle`**：**変えたもの：** 見出しが分裂する暖色側のゴースト。寒色側のシアンは残す。赤の補色で、色収差として読めるのはこの対比があるため
- **`components/welcome/beams.tsx`**：**変えたもの：** ビーム6本。冷たい縁取りは藍から深いワインレッドへ。役目は「光が落ちていく先」で、緋色より冷たい色であればよい
- **`app/welcome/page.tsx`・`app/login/page.tsx`**：**変えたもの：** フォーカスリング `violet-300/400` → `red-300/400`

ポインタ下のグリッドはパールのままにした。赤にすると紫のときと同じ問題
（画面のほとんどが同じ色相になり、点いたことが分からない）が再発する。

### 変わらないもの（コードには無い）

公開 URL は環境変数（`NEXT_PUBLIC_SITE_URL` / `AUTH_URL` / Vercel）から来る。
ドメインを変えるならデプロイ側の作業。この文書の範囲外。

---

## 2. 変えないもの（変えると既存の利用者が壊れる）

ここが本題。**どれも「すでに誰かの手元にある名前」**で、
改名は移行ではなく破壊になる。

- **`localStorage` の `websidian:*`**：**数：** 50鍵 / **変えてはいけない理由：** 端末ごとの設定（サイドバー幅・テーマ・ツールバーの並び・下書き）。改名＝**全員の設定が初期化**
- **CSS 変数 `--wsd-*`**：**数：** 1,199箇所 / **変えてはいけない理由：** **利用者が自分の Vault に書いた CSS テーマが参照している**（`docs/themes.md`）。改名＝全テーマが壊れる
- **CSS クラス `websidian-prose`**：**数：** 149箇所 / **変えてはいけない理由：** 同上。テーマが本文を狙うための名前
- **Cookie `wsd-last-backend`**：**数：** 1 / **変えてはいけない理由：** 既に発行済み。改名＝全員が一度「どちらでもない」状態に戻る
- **Service Worker の `CACHE_VERSION = "websidian-v3"`**：**数：** 1 / **変えてはいけない理由：** 改名しても自己回復はするが、全員のオフラインキャッシュを一度捨てることになる。得が無い
- **`LEGACY_WORKSPACE_CONFIG_DIR = ".websidian"`**：**数：** 1 / **変えてはいけない理由：** **利用者のリポジトリに実在する古いフォルダ名**。読み取りと移行のためだけに残っている歴史的な名前で、現在の名前ではない

なお Vault 側の設定フォルダは既に `.workspace-md/` で、アプリ名から切り離してある
（`lib/workspace/config-dir.ts` にその判断の理由が書いてある）。**ここは改名不要。**

---

## 3. アプリ自身の設定フォルダ（実施済み）

利用者がまだ自分だけなので、保留していた `.websidian/` → `.axisnote/` を行った。

- **ディレクトリ**：**中身：** `.websidian/` → `.axisnote/`。テーマ41個と `settings.json`・`appearance.json`・`keybindings.json`
- **`lib/websidian/config.ts`**：**中身：** `WEBSIDIAN_DIR` → `APP_CONFIG_DIR`。新しい名前を先に見て、無ければ旧名を見る
- **`app/globals.css`**：**中身：** テーマの `@import` 41本の参照先
- **`next.config.ts`**：**中身：** `outputFileTracingIncludes`。**ここを忘れると本番でテーマが同梱されない。** typecheck も test も通り、ビルドだけが落ちた
- **`.axisnote/.app-owned`**：**中身：** 削除。下記のとおり不要になった

### 衝突が消えた

アプリ自身の設定フォルダと、Vault の**旧**設定フォルダが同じ `.websidian/` で、
区別のために目印ファイル `.app-owned` を置いていた。
名前が別になったので、取り違えようがない。

`config-dir.ts` の `APP_CONFIG_MARKER` と判定そのものは残してある。
改名前のチェックアウトや自己ホストには `.websidian/` が残っており、
それを Workspace として開いたときは同じ危険が残るため。
下の後方互換が効く相手が、まさにその人たち。

### 後方互換

`.axisnote/` が無ければ `.websidian/` を読む。
`lib/websidian/config.test.ts` に4件の検査を置いた。
現行名・旧名・両方ある場合・どちらも無い場合。
フォールバックを外すと旧名の1件だけが落ちることを確認済み。

### 内部の名前（#890 で改めた）

`lib/websidian/` は `lib/axisnote/` に移し、`loadWebsidianConfig`・`WebsidianSettings` などの識別子は `loadAppConfig`・`AppSettings` に改めた。製品名は `lib/branding.ts` にだけ書く決まり（#472）なので、識別子には製品名を入れていない。

コードに `websidian` が残るのは、保存済みのデータを読み続けるための次の名前だけである。名前を変えると、利用者の端末やリポジトリにあるデータが読めなくなる。

- **localStorage のキーの接頭辞 `websidian:`**：設定・閲覧の記録などが、改名前の端末に残っている
- **IndexedDB の `websidian-local`・`websidian-local-fs`・`websidian-search`**：ローカルワークスペースのノート、フォルダの許可、検索の索引が入っている
- **設定フォルダ `.websidian/`**：改名前のリポジトリにある設定を読む（`LEGACY_WORKSPACE_CONFIG_DIR`）
- **CSS クラス `websidian-prose`**：利用者のカスタムテーマがこのクラスを指定している
- **Cookie `websidian-gitlab-backup`**：名前を変えると、登録済みの GitLab バックアップがすべて解除される

---

## 4. 残っている作業（コードの外）

この文書はコードの範囲だけを扱う。
ドメイン・GitHub OAuth App・Vercel プロジェクト名・ストア掲載など、
リポジトリの外にある名前は別に棚卸ししてある。
