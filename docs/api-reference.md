---
title: API リファレンス
group: 構成・運用
order: 5
description: UbikNote の画面が利用するサーバー API の一覧です。
---

どの API もセッション cookie かトークンでの認証が必要です。AI クライアントからは [MCP](/docs/mcp) を利用してください。

## 共通のガード

書き込み系の API は次の順でガードを通ります。

```
1. 同一オリジン（Sec-Fetch-Site / Origin）  →  403
2. セッション                              →  401
3. GitHub トークン（JWT 内）                →  401
4. 回数制限                                →  429
5. 本文の JSON 解析                         →  400
6. owner / repo の指定                      →  400
7. リポジトリの許可リスト                    →  403
8. 既定ブランチの書き込み可否                →  403
```

| 項目 | 内容 |
| --- | --- |
| 書き込みの予算 | 30 回／分／ユーザー。ファイルの保存・削除・バッチ・取り消し・アップロード・設定・リポジトリ作成・名前変更で共有 |
| 書き込めるもの | `.md` と `.meta` 画像のアップロード。保護されたパスは拒否 |
| 読み取り | 許可リストに入っているか公開の読み取り専用ワークスペースであること |
| GitHub のエラー | 回数制限 → 429＋`Retry-After` 権限なし → 403 なし → 404 認証失敗 → 401 |
| 期限切れ | セッションが期限切れだと API は 401（JSON）ページはログイン画面へ |
| 監査 | 書き込みは 1 パスごとに `vaulter_audit` の JSON を 1 行出力 |

## GitHub のプロキシ `/api/github/*`

| パス | メソッド | 内容 | 主な制限 |
| --- | --- | --- | --- |
| `tree` | GET | ファイルツリー。GitHub が途中で切った場合はフォルダごとに読み直す。読み直しても足りないときだけ `truncated` が true | 読み取り専用も可 |
| `file` | GET | 本文・blob の sha・最終コミットの sha | — |
| `file` | PUT | 保存＝コミット | 1 MiB。`expectedSha`・`baseCommitSha`・`ifAbsent`・`parentCommitSha` |
| `file` | DELETE | ノート・画像の削除 | 保護されたパスは不可 |
| `batch` | POST | 複数の操作を 1 コミットに | 50 操作・本文の合計 1 MiB・フォルダ操作は 1,000 ファイル |
| `revert` | POST | コミットの取り消し（新しいコミット） | 親が 1 つのコミットのみ。保護されたパスに触れる場合は拒否 |
| `upload` | POST | 画像の新規コミット | 10 MiB・png/jpg/jpeg/gif/webp/avif/bmp・上書き不可 |
| `asset` | GET | 画像などの配信（サーバー経由） | 1 時間の private キャッシュ・サンドボックス CSP |
| `recent-files` | GET | 直近 50 コミットから「パス → 更新日時」 | 60 秒キャッシュ・10 回／分 |
| `repos` | GET | リポジトリ一覧と App の接続状況（`connected`） | 最大 1,000 件 |
| `repos` | POST | リポジトリを作成し App に追加し README を配置する | 名前は 100 文字以下・`[A-Za-z0-9._-]` |
| `workspace-settings` | PUT | `.workspace-md/` の設定をコミット | 未知のキーは破棄 |

### 保存（`file` の PUT）の挙動

- `expectedSha`: 取得した時点の blob の sha。変更されていれば 409 で書き込みません。
- `baseCommitSha`: 取得した時点のコミット。それ以降に同じパスへのコミットがあれば 409（`stale-base`）で競合したコミットの一覧を返します。
- `ifAbsent`: 新規作成のみ。既にあれば 409。
- `parentCommitSha`: 現在のブランチ先頭がこれと一致するときだけ直前のコミットを置き換えます（自動保存のコミットを 1 つにまとめる）。一致しなければ新しいコミットを積みます。

### バッチの操作

| 操作 | 内容 |
| --- | --- |
| `put` | 作成・更新（`ifAbsent` も可） |
| `delete` | ファイルの削除 |
| `move` | ファイルの移動 |
| `move-dir` | フォルダの移動（サーバーがツリーを展開する） |
| `delete-dir` | フォルダの削除 |

移動先がすでにあるときは 409。`overwrite` を付けると上書きします。フォルダ操作で保護されたファイルは残され `skipped` に載ります。

## ワークスペース `/api/workspace/*`

| パス | メソッド | 内容 | 主な制限 |
| --- | --- | --- | --- |
| `rename-note` | POST | 名前の変更と他のノートのリンクの書き換えを同じコミットで | 走査 500 ノート・256 KiB 超は除外・更新 100 件か 2 MB を超えるとリンク更新だけ省略 |
| `search-index` | GET | 全文検索の目録（パスと sha） | 800 ファイル・256 KiB／ファイル・60 回／分 |
| `search-index` | POST | 未取得の blob の本文 | 10 回／分・sha は 40 桁の 16 進 |
| `presence` | POST | 同じノートを開いている人の報告と一覧。`leave: true` で抜ける。書き込み権限のある人だけ | 30 回／分・45 秒で失効 |

## そのほか

| パス | 内容 | 制限 |
| --- | --- | --- |
| `/api/link-preview` | URL のタイトル・説明・画像（ブックマーク用） | 30 回／分・512 KiB・6 秒 |
| `/api/url-to-markdown` | Web 記事の本文を Markdown に | 10 回／分・1,500 KiB・12 秒 |
| `/api/mcp` | MCP サーバー（JSON-RPC・Bearer） | 120 回／分・1 MiB |
| `/api/auth/*` | Auth.js のエンドポイント | — |

## OAuth と MCP の入口

| パス | 内容 |
| --- | --- |
| `/.well-known/oauth-authorization-server` | 認可サーバーのメタデータ（RFC 8414） |
| `/.well-known/oauth-protected-resource` | 保護リソースのメタデータ（RFC 9728） |
| `/oauth/register` | 動的クライアント登録（20 回／分／IP）。リダイレクト URI は最大 10 件で https かループバックの http のみ |
| `/oauth/authorize` | 同意画面。接続するワークスペースを 1 つ選ぶ |
| `/oauth/token` | トークンの発行・更新（60 回／分／IP）。PKCE（S256）必須 |
| `/.well-known/assetlinks.json` | Android アプリ用。環境変数が揃っているときだけ返す |

| トークン | 有効期間 |
| --- | --- |
| 認可コード | 60 秒（単回使用） |
| アクセストークン | 1 時間（中の GitHub トークンの残りが短ければそれに合わせる） |
| リフレッシュトークン | 30 日 |

トークンはすべて暗号化した自己完結型の値として発行します。個別の失効操作には対応しておらず GitHub 側での失効・サインアウト・`AUTH_SECRET` の変更によって一括で無効化します。

## SEO・PWA・補助ページ

| パス | 内容 |
| --- | --- |
| `/manifest.webmanifest` | PWA の定義（standalone・縦向き） |
| `/robots.txt` | `/api/`・`/local`・`/login`・`/oauth/`・`/offline`・`/workspace/` を拒否 |
| `/sitemap.xml` | `/docs`・各ドキュメント・`/contact` |
| `/opengraph-image` | サイトの OG 画像 |
| `/og/docs/[slug]` | 各ドキュメントの OG 画像（日本語フォントの部分集合を取得して描画） |
| `/offline` | オフライン時の画面 |

## 旧パスの転送

`/vaults` → `/workspaces`・`/vault/*` → `/workspace/*`・`/api/vault/*` → `/api/workspace/*`・`/api/github/vault-settings` → `/api/github/workspace-settings`・`/docs/local-vault` → `/docs/local-workspace`。いずれも恒久（308）です。存在しないパスへのアクセスは `/docs` へ転送されます。

## セキュリティヘッダー

| ヘッダー | 値 |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'`・`frame-ancestors 'none'`（`/local` と `/workspace` の画面は `'self'`）・`object-src 'none'`・`frame-src` は埋め込みの許可リストのみ |
| `Strict-Transport-Security` | 1 年・サブドメイン含む |
| `X-Frame-Options` | `DENY`（`/local` と `/workspace` の画面は `SAMEORIGIN`） |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | カメラ・マイク・位置情報はいずれも不許可 |
