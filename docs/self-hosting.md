---
title: セルフホスト
group: 構成・運用
order: 1
description: UbikNote を自分のサーバーで動かす手順です。
---

UbikNote のコードは [GitHub](https://github.com/Ubik0914/ubiknote) で MIT ライセンスで公開しています。自分のドメインに配置して自分の GitHub App に接続できます。名前とアイコンは利用できません（[利用規約](/docs/terms#第9条-ライセンスと権利) 第9条）。

## 構成の前提

| 項目 | 内容 |
| --- | --- |
| フレームワーク | Next.js（App Router）・TypeScript |
| 認証 | Auth.js v5（GitHub App） |
| 実行環境 | Node.js（`.nvmrc` の版）。Vercel を想定 |
| データベース | なし |
| 共有ストア | 任意（Upstash Redis） |

## GitHub App の作成

通常の OAuth App ではなく GitHub App が必要です（理由は「[データとセキュリティ](/docs/security)」）。

1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App を開く
2. 次の値を入力する

   | 項目 | 値 |
   | --- | --- |
   | Homepage URL | アプリの URL |
   | Callback URL | `https://<ドメイン>/api/auth/callback/github`（ローカルは `http://localhost:3000/api/auth/callback/github`） |
   | Request user authorization (OAuth) during installation | オン |
   | Webhook | オフでよい |
   | Contents | Read & write（ノートの読み書き） |
   | Metadata | Read-only（リポジトリ情報の参照） |
   | Administration | Read & write（アプリ内でリポジトリを作成する場合だけ） |

3. 作成後 Client ID と Client Secret を控える
4. App を自分のアカウントにインストールし「Only select repositories」でノート用のリポジトリを選択する。この選択がサーバーが強制する許可リストになる

> [!note]
> 既存の App の権限を変更すると各インストールに「新しい権限を承認」の確認が出ます。承認されるまで新しい権限は効きません。

## 環境変数

`.env.example` を `.env.local` にコピーして埋めます。

| 変数 | 必須 | 内容 |
| --- | --- | --- |
| `AUTH_SECRET` | ○ | セッションなどの暗号鍵。`npx auth secret` で生成 |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | ○ | GitHub App の認証情報 |
| `AUTH_URL` | ○ | アプリの URL。MCP の OAuth の issuer にもなる。接続先の origin と一致させる |
| `AUTH_SECRET_PREVIOUS` |  | ローテーション中だけ設定する旧鍵 |
| `GITHUB_API_URL` / `GITHUB_WEB_URL` |  | GitHub Enterprise Server 用（API は通常 `https://<host>/api/v3`） |
| `GITHUB_APP_SLUG` |  | トップページと未接続のリポジトリの画面に App のインストールリンクを出す |
| `NEXT_PUBLIC_SITE_URL` |  | 検索エンジンに見せる URL（canonical・OG 画像・サイトマップ）。未設定なら `AUTH_URL` 次に Vercel の本番ドメイン |
| `BLOCK_DEFAULT_BRANCH_WRITES` |  | `true` で既定ブランチへの書き込みを 403 にする |
| `DISABLE_REPO_ALLOWLIST` |  | 開発専用。許可リストの検査を無効化。本番では設定しない |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` |  | 書き込みの回数制限 OAuth 認可コードの単回使用・同じノートを開いている人の表示をインスタンス間で共有する。[Web に公開](/docs/publish)したページの写しもここに保存する。本番環境で未設定のときは公開を利用できない |
| `ANDROID_PACKAGE_NAME` / `ANDROID_CERT_FINGERPRINTS` |  | Android アプリ用の `assetlinks.json` を生成 |
| `AXISNOTE_GH_TRACE` |  | `1` で GitHub 呼び出しのトレースを標準出力に出す |

> [!warning] `AUTH_SECRET` を使い回さない
> Production・Preview・Development の環境変数は個別に設定してください。

### Upstash の要否

共有ストアがないと次の 2 つはインスタンスごとの記憶になります。厳密さが必要なら設定します。Vercel KV など Upstash 互換の REST でも動作します。

| | ストアなし | ストアあり |
| --- | --- | --- |
| 書き込みの回数制限（30 回／分） | インスタンス数に比例して緩む | 全インスタンスで共有 |
| MCP の認可コードの単回使用 | 同じインスタンスに戻った再利用だけ拒否 | 厳密に 1 回だけ |
| ストアが落ちたとき | — | インスタンス内の方式へ自動で戻る |

## ローカル実行

```bash
npm install
cp .env.example .env.local   # 値を埋める
npm run dev                  # http://localhost:3000
```

公開する前に次の 4 つを確認します。CI（GitHub Actions）も `main` への push とすべての PR で同じことを実行します。

```bash
npm run lint       # ESLint
npm run typecheck  # next typegen のあと tsc --noEmit
npm test           # Vitest（node と dom の 2 プロジェクト）
npm run build      # 本番ビルド
```

## Vercel へのデプロイ

1. リポジトリを Vercel にインポートする
2. Project → Settings → Environment Variables に上の変数を入力する。`AUTH_URL` は本番のドメインにする
3. GitHub App の Callback URL を本番のドメインに更新する
4. ログドレインを付ける。書き込みごとの監査ログ（`type: "vaulter_audit"`）を消去されない形で保存できる
5. デプロイする（`next build` は Turbopack で動作する）

## シークレットのローテーション

> [!danger] `AUTH_SECRET` が漏れると
> `AUTH_SECRET` があればセッションの中の GitHub トークンも取得できます。定期的にまた漏えいが疑われたらすぐに入れ替えてください。

1. `AUTH_SECRET_PREVIOUS` に今の `AUTH_SECRET` の値を入力する
2. `AUTH_SECRET` を新しい値（`npx auth secret`）にする
3. デプロイする。既存のセッションは旧鍵で読まれ続け新しいセッションは新鍵で暗号化される
4. セッションの寿命（30 日）が過ぎたら `AUTH_SECRET_PREVIOUS` を削除してもう一度デプロイする

MCP の接続を個別に失効させる仕組みはないので接続していたクライアントはもう一度認可が必要です。

## 名前の変更

フォークを別の名前で公開する場合 `lib/branding.ts` の `BRAND` を編集します。製品名を記述している場所はこのファイルだけです。

| 項目 | 変更したときの影響 |
| --- | --- |
| `name`・`shortName`・`docsName`・`description`・`userAgent` | 画面・メタデータ・外部への User-Agent が変更されるだけで保存済みのデータには関係しない |
| `storagePrefix` | 各ブラウザに保存済みの表示設定が読まれなくなり一度だけ既定値に戻る |
| `appConfigDir` | デプロイ元リポジトリの設定ディレクトリも同じコミットで改名する必要がある |
| `auditType` | ログを検索する条件も変更する必要がある |

> [!warning] 保存先に関わる項目
> `storagePrefix`・`appConfigDir`・`auditType` を変更すると保存先が移り自動の移行はありません。

アイコンは `public/` の画像を差し替えます。ノートの側の設定ディレクトリ `.workspace-md/` は製品名に依存しないため改名しても変更されません。

## 運用の目安

| 目的 | 方法 |
| --- | --- |
| 書き込みの追跡 | ログドレインで `vaulter_audit` を保存。ユーザー・リポジトリ・ブランチ・パス・操作・前後のコミット・IP・UA を含み本文とトークンは含まない |
| GitHub の呼び出し回数と遅延の計測 | `AXISNOTE_GH_TRACE=1` または `tools/perf/` |
| 既定ブランチの保護 | `BLOCK_DEFAULT_BRANCH_WRITES=true`（編集用ブランチと PR の運用向け） |
| 非常停止 | GitHub 側で App のインストール解除・認可の取り消し。すべてのトークンがその場で失効 |

### 性能の計測（`tools/perf`）

アプリの速さは GitHub を何回・どの順で呼ぶかでほぼ決まります。`tools/perf/` は遅延を指定できる偽の GitHub を相手に本物のアプリを動かし呼び出しの数と直列か並列かを数えます。

```bash
tools/perf/run.sh after     # ビルド・計測・表の出力
tools/perf/serve.sh         # 計測用のサーバーだけを起動
```

トレースのログは所有者・リポジトリ・ブランチ・ファイルのパスをすべて伏せ字にしトークンと本文は一切含みません。
