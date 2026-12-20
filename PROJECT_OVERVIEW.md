# UbikNote（Vaulter）- プロジェクト概要

## 📋 プロジェクト概要

**UbikNote** は、GitHubリポジトリに保存されたMarkdownノートをWebエディタで読み書きできるアプリケーションです。GitHubに認証し、リポジトリを選択して、ブラウザからMarkdownノートの読み書きができます。編集内容は自動的にGitコミットとしてリポジトリに保存されます。

### 🎯 主な特徴

- **GitHub認証**: GitHub Appを使用したセキュアな認証
- **ブラウザベースのエディタ**: CodeMirror 6を使用した高機能なMarkdownエディタ
- **自動コミット**: 保存時に自動的にGitコミットが作成される
- **ローカルVault**: サインインなしでブラウザ内（IndexedDB）にノートを保存可能
- **Markdownレンダリング**: GFM、Wiki link、Mermaid図、KaTeX数式に対応
- **ファイル管理**: ツリービューからの作成・削除・移動が可能
- **コマンドパレット**: ファジー検索でファイルを素早く検索
- **複数テーマ対応**: 40以上の色テーマから選択可能

## 📁 プロジェクト構成

```
/
├── app/                    # Next.js App Router - ページとレイアウト
├── components/             # React コンポーネント
├── lib/                    # ユーティリティとビジネスロジック
│   ├── github/            # GitHub API 関連
│   ├── security/          # セキュリティ関連（認可、レート制限）
│   ├── vault/             # Vault の主要ロジック
│   └── auth/              # 認証関連
├── docs/                   # プロジェクトドキュメント
├── .github/               # GitHub Actions設定
├── auth.ts                # NextAuth.js (Auth.js) 設定
├── next.config.ts         # Next.js 設定
└── README.md              # メインの説明書
```

## 🔐 セキュリティ

セキュリティは設計の中核です：

- **トークンはサーバーサイドのみ**: GitHubアクセストークンはブラウザに送信されず、Auth.jsの暗号化されたJWT（セッションクッキー）のみに保存
- **リポジトリ許可リスト**: 各APIルートが対象リポジトリの検証を実施
- **Markdownのみ書き込み可能**: 保護されたファイル（`.github/`、設定ファイルなど）への書き込みは拒否
- **レート制限**: ユーザー単位の書き込み予算（30/分）と バッチ上限
- **監査ログ**: すべてのコミット操作をJSON形式でログに記録
- **サインアウト時のトークン失効**: サインアウト時にGitHub側でトークンを失効させる

詳細は [docs/security.md](./docs/security.md) を参照してください。

## 🛠️ 技術スタック

| 分類 | 技術 |
| --- | --- |
| **フレームワーク** | Next.js 16.2.6 (App Router) |
| **言語** | TypeScript |
| **認証** | Auth.js (NextAuth v5.0.0-beta.31) |
| **エディタ** | CodeMirror 6 |
| **スタイリング** | Tailwind CSS 4 |
| **Markdownレンダリング** | react-markdown, remark, rehype |
| **テスト** | Vitest |
| **デプロイ** | Vercel |

## 📚 ドキュメント

| ドキュメント | 内容 |
| --- | --- |
| [README.md](./README.md) | メインの説明書（概要・始め方） |
| [developer/](./developer/) | 開発者向けの説明書（セットアップ・構成・テスト） |
| [docs/overview.md](./docs/overview.md) | 概要（日本語） |
| [docs/architecture.md](./docs/architecture.md) | アーキテクチャ設計 |
| [docs/security.md](./docs/security.md) | セキュリティ詳細 |
| [docs/github-backend.md](./docs/github-backend.md) | GitHub APIバックエンド |
| [docs/rendering.md](./docs/rendering.md) | Markdownレンダリング |
| [docs/local-vault.md](./docs/local-vault.md) | ローカルVault実装 |
| [docs/dev.md](./docs/dev.md) | 開発ガイド |
| [docs/design/](./docs/design/) | UIデザイン関連 |

## 🚀 クイックスタート

### 環境構築

```bash
# 依存パッケージのインストール
npm install

# 環境変数の設定
cp .env.example .env.local
# .env.local を編集して以下を設定：
# - AUTH_SECRET (generate with: npx auth secret)
# - AUTH_GITHUB_ID, AUTH_GITHUB_SECRET
# - AUTH_URL
```

### 開発サーバー起動

```bash
npm run dev
```

ブラウザで http://localhost:3000 を開いてください。

### チェック実行

本番にプッシュする前に、以下を実行してください：

```bash
npm run lint       # ESLint チェック
npm run typecheck  # TypeScript チェック
npm test           # Vitest ユニットテスト
npm run build      # 本番ビルド
```

## 🔧 環境変数

| 変数 | 説明 | 必須 |
| --- | --- | --- |
| `AUTH_SECRET` | セッション暗号化シークレット | ✅ |
| `AUTH_SECRET_PREVIOUS` | 前回のシークレット（ローテーション時のみ） | ❌ |
| `AUTH_GITHUB_ID` | GitHub App クライアント ID | ✅ |
| `AUTH_GITHUB_SECRET` | GitHub App クライアントシークレット | ✅ |
| `AUTH_URL` | アプリケーションURL（ローカル: `http://localhost:3000`） | ✅ |
| `BLOCK_DEFAULT_BRANCH_WRITES` | デフォルトブランチへの書き込みを拒否（true/false） | ❌ |
| `DISABLE_REPO_ALLOWLIST` | リポジトリ許可リストを無効化（dev のみ） | ❌ |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL（レート制限の共有化） | ❌ |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST Token | ❌ |

## 🔗 主要なルート

| パス | 用途 |
| --- | --- |
| `/` | ランディングページ |
| `/login` | GitHub サインイン |
| `/vaults` | リポジトリ一覧 |
| `/vault/[owner]/[repo]` | Vault シェル（ツリー＋ウェルカム） |
| `/workspace/note/[owner]/[repo]/[...path]` | ノート（表示/編集） |
| `/vault/[owner]/[repo]/new` | 新規ノート |
| `/local` | ローカル Vault（IndexedDB） |
| `/api/auth/[...nextauth]` | Auth.js エンドポイント |
| `/api/github/*` | GitHub API プロキシ |

## 📖 主要なコンポーネント

### エディタ関連
- `components/NoteEditor` - CodeMirror統合エディタ
- `components/MarkdownToolbar` - Markdown書式ツールバー
- `components/MarkdownRenderer` - Markdownレンダリング

### UI フレームワーク
- `components/VaultShell` - Vault全体のレイアウト
- `components/FileTree` - ファイルツリーサイドバー
- `components/Sidebar` - オプションサイドバー（アウトライン、プロパティ）
- `components/CommandPalette` - ⌘K/⌘G コマンドパレット

### ローカル Vault
- `lib/vault/local-store.ts` - IndexedDB実装
- `lib/vault/file-api.ts` - ローカルファイルAPI

### GitHub統合
- `lib/github/api.ts` - GitHub API クライアント
- `lib/security/repo-access.ts` - リポジトリアクセス制御
- `lib/auth/token.ts` - トークン管理

## 📋 チェックリスト

### 新しい機能を追加する場合

- [ ] ドキュメントを読む（特に [docs/architecture.md](./docs/architecture.md)）
- [ ] 関連する既存コンポーネント/ロジックを確認
- [ ] TypeScript型定義を適切に設定
- [ ] server-only制限を遵守（機密操作はサーバー側）
- [ ] テストを追加（`lib/**/*.test.ts`）
- [ ] ESLintとTypeCheckを実行
- [ ] 本番ビルドでテスト

### Vercelへのデプロイ

1. GitHub上でこのリポジトリをVercelにインポート
2. 環境変数を設定
3. GitHub Appのコールバック URLを本番ドメインに更新
4. ログドレインを設定（監査ログ保持用）
5. デプロイ実行

詳細は [developer/setup.md](./developer/setup.md#deploy-to-vercel) を参照してください。

## 🎓 関連リンク

- [GitHub Repository](https://github.com/ubik0914/vaulter)
- [Next.js ドキュメント](https://nextjs.org/)
- [Auth.js ドキュメント](https://authjs.dev/)
- [Tailwind CSS ドキュメント](https://tailwindcss.com/)
- [CodeMirror ドキュメント](https://codemirror.net/)

## 📝 ライセンス

**MIT ライセンス**です（[LICENSE](./LICENSE)）。フォークも改変も再配布も自由に行えます。

ただし MIT の許諾が及ばない点が 2 つあり、[NOTICE](./NOTICE) に明記しています。

- **名称とアイコンは許諾対象外**です。「UbikNote」の名前・アプリアイコン・ビジュアルアイデンティティは著作者に留保されます。フォークは独自の名前で公開してください。
- **著作者人格権（同一性保持権）はライセンスでは放棄できません**。日本法上、これは著作者に一身専属し契約で移転・放棄できないためです。改変・再配布そのものを妨げるものではなく、改変版を著作者自身の無改変の作品であるかのように提示する行為にのみ及びます。

著作者自身の言葉による説明は、利用規約（[docs/terms.md](./docs/terms.md)）の第9条にあります。

## 🤝 貢献

貢献を検討される場合は、以下をご確認ください：
1. 既存のドキュメント（特にセキュリティ関連）
2. 現在のアーキテクチャ設計
3. ESLint と TypeScript の要件
4. テストカバレッジの基準

---

**最終更新**: 2026年7月28日
