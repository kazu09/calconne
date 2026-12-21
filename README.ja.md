# CalConne (Beta)

[English](README.md) | **日本語**

> **Status: Beta (`v0.1.0-beta.1`)**
> 現在開発中のベータ版です。仕様や DB スキーマは予告なく変更される可能性があります。

**CalConne** は、Vue 3 + TypeScript + Express 5 + Socket.IO + SQLite（Node.js 組み込み `node:sqlite`）で構築されたリアルタイムチャットアプリケーションです。
グループチャット・DM・スレッド・TOTP 2段階認証・管理者パネルなど、小規模チームや身内・社内利用を想定した機能を一通り備えています。

---

[管理者パネルの使い方](#users) ｜ [nvm で起動](#node) ｜ [サーバー管理者向け手順](ADMIN.ja.md) ｜ [DB の初期化](ADMIN.ja.md#reset)

## チャットを使う方へ

管理者から案内された URL をブラウザで開き、ログインIDとパスワードを入力します。仮パスワードを受け取った場合は、ログイン後に自分のパスワードを設定します。参加するだけなら Node.js のインストールもコマンド操作も不要です。

### 匿名チャンネル

管理者は「チャットルーム → ＋ 作成」で「匿名チャンネルとして作成」を選び、フレンドを招待します。既存ルームの種類は変更できません。参加者の投稿と返信は一律「匿名」と表示され、リアクションは件数だけが見えます。入力中表示、入退室の投稿、メンション通知、画像添付は無効です。名前や連絡先を本文に書かないでください。

問題のある投稿や返信は「通報」から理由を添えて送ります。参加中の管理者は「管理者パネル → 通報・監査」で内容を確認して削除できます。一般の参加者は匿名投稿の編集・削除ができません。通報された投稿の本人確認には[監査専用画面](ADMIN.ja.md#audit)と照会理由が必要です。[匿名性の範囲](SECURITY.ja.md#privacy)を利用前に確認してください。

### 集計

1. 通常ルーム、DM、匿名チャンネルの入力欄で「集計」を押し、質問と異なる選択肢を2〜4件入力して投稿します。
2. メッセージ内で1つ選んで「回答」を押します。作成者を含め1人1回で、回答の変更はできません。途中結果は作成者にも表示されません。
3. 作成者が「集計結果」を押して確認すると、締め切りと同時に票数・割合・合計を別のメッセージとして投稿します。割合は小数第1位に丸め、0票ならすべて0%です。過去の結果は質問文や「集計結果」で検索し、該当する投稿を選んで表示できます。

回答は常に匿名です。通常ルームとDMでは作成者名が表示されます。集計の投稿は編集・取り消しができません。匿名チャンネルでは管理者による削除の対象になります。

### 個人スペース

「個人スペース → ＋ 作成」で用途ごとに名前を付けます。スマートフォンでは「☰ ルーム・個人スペース・DM」から一覧を開きます。名前の変更は「ルーム編集」、削除は一覧のごみ箱から行います。投稿・編集・削除・スレッド・書式・コードブロック・リンク・画像・ピン留め・検索を自分だけで使えます。招待、集計、未読件数、通知はありません。添付画像にはほかのルームと同じ保存期限があります。

パスワードを忘れた場合は、登録済みの認証アプリで再設定するか、管理者に仮パスワードの発行を依頼できます。個人スペースの所有や匿名チャンネルの利用による発行制限はありません。

### 過去ログと最新の投稿

ルームとスレッドは最新の50件から表示します。上にスクロールするか「過去のメッセージを読み込む」を押すと、50件ずつさかのぼれます。過去ログを読んでいる間は「↓ 最新へ」に新着件数が表示されます。検索結果やピン留めから、まだ読み込んでいない投稿にも移動できます。

### 転送と個人スペースへの保存

投稿や返信の「共有」を開きます。他の人の投稿も転送・保存できます。転送先には転送した人の名前と「転送されたメッセージ」が表示されます。集計と匿名チャンネルは対象外です。

- 「転送」で別の通常ルームまたはDMを選び、「転送する」を押します。**転送先の参加者全員が、元のルームやDMに参加していなくても本文と画像を読めます。** 非公開ルーム、DM、個人スペースから共有するときは内容と宛先を確認してください。
- 「個人スペースに保存」で自分の別の個人スペースを選び、「保存する」を押します。保存先がない場合はサイドバーから作成してください。
- コピーには返信やリアクションは含まれません。元の投稿の編集・削除はコピーに反映されません。画像には通常の保存期限が適用されます。
- 「元の投稿を見る」は、元の投稿を閲覧できる人だけに表示されます。通常ルームでは、他の人の投稿でも「投稿リンクをコピー」で参加者に場所を伝えられます。リンクだけでは本文や画像はコピーされません。

<a id="node"></a>

## サーバーを起動する（nvm・Node.js 24）

**通常の起動は `npm start` です。** Docker は任意です。macOS・Linux で [nvm](https://github.com/nvm-sh/nvm#installing-and-updating) を用意してください。

CalConne の保存先で、`package.json` と `client`、`server` フォルダが並んでいる場所を開きます。以下のコマンドはすべて、その場所でターミナルを開いて実行してください。

### 初回の準備と本番起動

```bash
nvm install
nvm use
npm run setup
npm run build
npm start
```

起動したターミナルを開いたまま、ブラウザで **[http://localhost:3000](http://localhost:3000)** を開きます。画面と API は同じポートで動きます。停止するときは `Ctrl+C` を押します。インターネットに公開する前に [HTTPS とバックアップの設定](SECURITY.ja.md) を確認してください。

### ログイン

- 既存の DB がある場合は、これまでのアカウントでログインします。初期化は不要です。
- 新しい環境では初回起動時に DB と管理者 **`admin`** が自動作成されます。同じフォルダでもう一つターミナルを開き、次を実行して仮パスワードを確認します。

```bash
cat server/data/initial-admin.txt
```

初回ログイン後、仮パスワードを再入力して12文字以上の新しいパスワードを設定します。変更後に仮パスワードファイルは削除されます。新規登録は既定で停止中です。管理者パネルでユーザーを作成できます。

**管理者と監査担当者は二段階認証が必須、一般ユーザーは任意です。** 管理者は仮パスワード変更後、または管理者への昇格時に未設定なら、画面のQRコードを認証アプリで読み取り、6桁コードを入力してください。同じ端末なら「同じ端末で設定する場合」を開いてキーを手動登録できます。設定完了までチャットや管理者機能は利用できません。次回ログインからはパスワードに加えて認証コードを入力します。

新規・更新ともに初回起動時に監査用アカウントが1つ作成されます。公開前に [監査担当者の初回設定](ADMIN.ja.md#audit) を完了してください。既存のDBを初期化する必要はありません。

### 2回目以降

```bash
nvm use
npm start
```

更新したソースを反映するには、停止後に `npm run build` を実行してから再起動します。依存関係も変わった場合はビルド前に `npm run setup` を実行します。

### 開発するときだけ

`npm start` を停止してから以下を実行します。1つのターミナルで API と開発画面が起動し、コードの変更が反映されます。

```bash
npm run dev
```

開発画面は **[http://localhost:5173](http://localhost:5173)**、API はポート 3000 です。`Ctrl+C` で両方を停止します。**通常起動と開発起動は既定で同じ DB を使います。** 開発データを分ける場合は `CALCONNE_HOME="$HOME/.calconne-dev" npm run dev` のように保存先を指定してください。

### コマンド一覧

| 目的 | コマンド |
| --- | --- |
| 依存パッケージを一括インストール | `npm run setup` |
| 本番用にビルド | `npm run build` |
| 通常起動 | `npm start` |
| 開発用に同時起動 | `npm run dev` |
| [管理者の復旧](ADMIN.ja.md#recovery) | `npm run admin` |
| [DB と画像を退避して初期化](ADMIN.ja.md#reset) | `npm run db:reset`（確認あり） |
| サーバーの自動テスト | `npm test` |
| 型チェック | `npm run type-check` |
| コード検査・整形 | `npm run lint` ・ `npm run format` |
| コード検査、ビルド、テストをまとめて実行 | `npm run check` |

[サーバーの設定・更新・Docker の手順](ADMIN.ja.md) ｜ [バックアップと復元](SECURITY.ja.md)

<a id="users"></a>

## 画面でユーザーを管理する

1. 管理者でログインし、画面上部の **管理者パネル** を開きます。
2. **ユーザー管理** を選び、ログインIDまたは表示名で検索します。
3. 対象者の `@ログインID` を確認して、目的に合ったボタンを押します。新規作成と仮パスワード再発行には理由の入力が必要です。

| やりたいこと | ボタン |
| --- | --- |
| 新しいアカウントを作る | ＋ ユーザー作成 |
| 管理者権限を付ける | 管理者にする |
| 管理者権限を外す | 一般に戻す |
| パスワードを忘れた人に仮パスワードを渡す | 仮PW発行（理由必須） |
| アカウントを停止・再開する | 利用停止・停止解除 |

自分自身の権限はこの画面では変更できません。ほかの管理者に依頼してください。全員が管理者パネルを開けない場合は、サーバー管理者が [復旧手順](ADMIN.ja.md#recovery) を確認してください。

## 主な機能

### チャット・コミュニケーション
- **グループチャットルーム & 1対1 ダイレクトメッセージ（DM）**
  - ルームの作成・メンバー追加・退出、フレンドとの DM 開始
- **スレッド返信（Slack 風サイドパネル）**
  - 任意のメッセージに対して右側のスレッドパネルで返信可能（リッチテキスト・メンション・画像添付・スレッド内入力中表示に対応）
- **メッセージ操作**
  - メッセージの編集・削除、重要なメッセージの **ピン留め**（上部バーから該当メッセージへジャンプ）
  - 絵文字リアクション、入力中インジケーター、ルーム内メッセージ検索
  - 未読数バッジ & **アクティビティドロワー**（自分宛てメンションや通知を一覧表示）
- **リッチテキスト & 画像共有**
  - 太字・斜体・文字色・背景色・リンク・引用（`>`）・インラインコード・コードブロック（コピーボタン付き）
  - 画像添付機能（認証トークン＋ルーム閲覧権限チェック付きの保護配信 `/api/uploads/:filename`、保持日数経過後の自動削除）
  - HTML 直接描画（`v-html`）を使わない AST ベースの安全なレンダリング
- **メンション機能**
  - `@loginId` による個人メンション、`@all` / `@here` による全体メンション
  - ルームごとのカスタムメンショングループの作成・編集・削除

### フレンド & プライバシー
- **招待コード制フレンド申請**
  - ランダムな招待コード（`CC-XXXX-XXXX`）の発行・コピー・再発行
  - `@ユーザーID` でのフレンド申請受付 ON/OFF 切替（デフォルト OFF）
  - フレンド申請のレート制限、ユーザーブロック／ブロック解除

### 認証・セキュリティ・管理者機能
- **アカウント認証 & 2段階認証（TOTP）**
  - Node.js `crypto.scrypt` によるパスワードハッシュ化
  - Google Authenticator / 1Password 等の認証アプリを使った 2段階認証（QR コード登録・2FA ログイン・6桁コードによるパスワード再設定）
  - 管理者発行の仮パスワードによる初回ログイン時の強制パスワード変更
- **管理者パネル**
  - **お知らせ配信**: 全ユーザー向けメンテナンス通知などの作成・削除
  - **ユーザー管理**: ユーザー一覧・オンライン状態・2段階認証設定状況の確認、管理者権限の付与／剥奪、BAN／解除、一般ユーザーの2段階認証の強制解除、仮パスワード発行、管理者による新規ユーザー作成
  - **登録・組織設定**: 新規登録モード切替（`open` 誰でも登録可 / `invite` 組織招待コード必須 / `closed` 管理者作成のみ）

### カスタマイズ & 通知
- カラーテーマ切替（イエロー系ベースなど複数テーマ・ユーザーごとに DB 保存）
- メッセージ送信キー設定（`Enter` 送信 / `Ctrl(Cmd)+Enter` 送信）
- デスクトップ通知（ブラウザ通知）＆通知音の ON/OFF 切替

---

## 技術スタック

| 領域 | 技術 |
| --- | --- |
| フロントエンド | Vue 3, TypeScript, Vite 8, Bootstrap 5 (`bootstrap-vue-next`), Socket.IO Client |
| バックエンド | Node.js 24+, Express 5, TypeScript (`tsx`), Socket.IO, `node:sqlite`, `qrcode` |
| 型共有 | `shared/types.ts`（サーバー・クライアント単一ソース） |

---

## ディレクトリ構成

```text
calconne/
├── .nvmrc
├── shared/
│   └── types.ts                # サーバー・クライアント共通の型定義
├── server/
│   ├── config.json             # サーバー設定ファイル
│   ├── data/                   # SQLite DB ファイル（Git 管理外）
│   ├── uploads/                # 添付画像保存先（Git 管理外）
│   └── src/
│       ├── index.ts            # サーバー起動エントリポイント
│       ├── config.ts           # config.json ローダー
│       ├── db/                 # SQLite スキーマ・マイグレーション・リポジトリ
│       ├── lib/                # パスワードハッシュ・TOTP 2FA・画像保存・レート制限
│       ├── services/           # 認証・セッション・メンション処理
│       ├── routes/             # REST API（認証・保護付き画像配信）
│       ├── socket/             # Socket.IO ハンドラ（ルーム・メッセージ・フレンド・管理）
│       └── scripts/            # CLI ユーティリティ（管理者権限設定など）
└── client/
    └── src/
        ├── App.vue             # アプリケーションシェル
        ├── main.ts             # エントリポイント
        ├── api/                # HTTP API クライアント
        ├── composables/        # Socket.IO 接続・セッション状態管理
        ├── components/
        │   ├── auth/           # ログイン・登録・強制パスワード変更
        │   ├── layout/         # ヘッダー・サイドバー
        │   ├── chat/           # メッセージ一覧・入力フォーム・スレッド・画像表示
        │   └── modals/         # 設定・管理者パネル・アクティビティ
        ├── styles/             # テーマ CSS
        ├── types/              # フロント固有型（shared/types.ts を再エクスポート）
        └── utils/              # リッチテキスト解析・通知・アバター色
```

---

## DB 設計（SQLite）

ローカル SQLite（`server/data/calconne.db` / `WAL` モード・外部キー制約有効）を使用し、起動時に [server/src/db/schema.ts](server/src/db/schema.ts) によってテーブル作成と非破壊マイグレーションを自動実行します。

### ER 図

```mermaid
erDiagram
    users ||--o{ sessions : "has"
    users ||--o{ friendships : "requester / addressee"
    users ||--o{ user_blocks : "blocker / blocked"
    users ||--o{ room_participants : "joins"
    rooms ||--o{ room_participants : "has"
    rooms ||--o{ messages : "contains"
    messages ||--o{ messages : "thread replies (parent_message_id)"
    messages ||--o{ message_reactions : "has"
    users ||--o{ message_reactions : "reacts"
    users ||--o{ room_reads : "tracks unread"
    rooms ||--o{ room_reads : "read state"
    rooms ||--o{ room_mention_groups : "defines"
    room_mention_groups ||--o{ room_mention_group_members : "includes"
    users ||--o{ room_mention_group_members : "member of"
    users ||--o{ activities : "receives"
```

### テーブル一覧

| テーブル名 | 役割 | 主なカラム |
| --- | --- | --- |
| `users` | ユーザーアカウント・プロフィール・認証情報 | `id`, `login_id`, `display_name`, `avatar_color`, `theme`, `role`, `friend_code`, `allow_id_friend_request`, `is_banned`, `totp_secret`, `totp_enabled`, `must_change_password`, `password_hash` |
| `password_issue_audit_log` | 管理者による仮パスワードの発行記録 | `action`, `operator_id`, `target_id`, `created_at`, `reason` |
| `audit_account` | 監査専用の認証・復旧 | `singleton`, `password_hash`, `secret`, `session_hash`, `recovery_hash` |
| `anonymous_authors`, `anonymous_reports`, `reported_authors`, `audit_log` | 投稿者の対応、通報時点の記録、照会履歴 | `message_id` |
| `polls`, `poll_voters`, `poll_results` | 集計、回答済みの記録、確定結果 | `message_id` |
| `sessions` | セッショントークンのハッシュ管理（有効期限 30 日） | `token`, `user_id`, `created_at`, `expires_at` |
| `friendships` | フレンド申請・承認関係 | `id`, `requester_id`, `addressee_id`, `status` (`pending` / `accepted`) |
| `user_blocks` | ユーザーブロック関係 | `blocker_id`, `blocked_id`, `created_at` |
| `rooms` | グループルームおよび 1対1 DM | `id`, `name`, `mode`（standard / anonymous / personal）,  `type` (`group` / `dm`), `is_private`, `created_by`, `dm_key` |
| `room_participants` | ルーム参加メンバー（多対多） | `room_id`, `user_id` |
| `messages` | メッセージ・スレッド返信・ピン留め・画像参照 | `id`, `room_id`, `type` (`chat` / `system`), `text`, `image_url`, `image_expired`, `edited_at`, `parent_message_id`, `pinned_at`, `pinned_by`, `sender_id` |
| `message_forwards` | 転送・保存したコピーと元投稿の対応 | `message_id`, `source_id` |
| `message_reactions` | メッセージへの絵文字リアクション | `message_id`, `user_id`, `emoji`, `created_at` |
| `room_reads` | ルームごとの最終閲覧時刻（未読件数算出用） | `user_id`, `room_id`, `last_read_at` |
| `room_mention_groups` | ルーム固有のカスタムメンショングループ | `id`, `room_id`, `handle`, `created_by` |
| `room_mention_group_members` | メンショングループ所属ユーザー | `group_id`, `user_id` |
| `activities` | ユーザー宛て通知・アクティビティ履歴 | `id`, `user_id`, `kind`, `actor_name`, `room_id`, `message_id`, `summary`, `is_read` |
| `announcements` | 管理者からの全体お知らせ・メンテナンス告知 | `id`, `title`, `body`, `severity` (`info` / `warning` / `maintenance`), `is_active` |
| `app_settings` | アプリ全体設定（登録モード・組織招待コード等） | `key`, `value`, `updated_at` |

---

## API / 通信設計

認証・アカウント操作・画像アップロード／保護配信は REST API、リアルタイムのチャット・ルーム・フレンド・管理操作は Socket.IO（接続時と通信中にセッションを検証）で処理します。

保護された操作は HttpOnly Cookie とログイン応答の照合値の両方を使います。HTTP では `Authorization: Bearer <照合値>`、Socket.IO では `auth.token` で照合値を渡します。旧クライアントとは互換性がありません。

### REST API

| メソッド & パス | 認証 | 用途 |
| --- | --- | --- |
| `GET /health` | 不要 | ヘルスチェック |
| `GET /api/auth/policy` | 不要 | 新規登録モード（`open` / `invite` / `closed`）の取得 |
| `POST /api/auth/register` | 不要 | 新規アカウント登録 |
| `POST /api/auth/login` | 不要 | ログイン（2FA 有効時は TOTP コード検証あり） |
| `GET /api/auth/me` | 必要 | 現在のログインユーザー情報取得 |
| `POST /api/auth/logout` | 必要 | ログアウト（セッション破棄） |
| `POST /api/auth/change-password` | 必要 | パスワード変更（初回強制変更含む） |
| `POST /api/auth/reset-password-totp` | 不要 | 認証アプリの 6 桁コードによるパスワード再設定 |
| `POST /api/auth/totp/setup` / `enable` / `disable` | 必要 | TOTP 2段階認証の QR 発行・有効化・無効化 |
| `POST /api/auth/delete-account` | 必要 | アカウント削除 |
| `/api/audit/admin/reports`（GET）、`/api/audit/admin/recovery`（POST） | 管理者 | 参加中の通報一覧、復旧コード発行 |
| `POST /api/audit/setup` | 初回の仮パスワードとシークレットキー | 登録用QRコードの表示 |
| `POST /api/audit/login`、`POST /api/audit/recover` | 監査用の認証情報とTOTP | ログイン、パスワード再設定 |
| `/api/audit/reports`（GET）、`/api/audit/identify`・`/api/audit/logout`（POST） | 監査専用 | 通報一覧、1件の照会、ログアウト |
| `POST /api/uploads/image` | 必要 | 画像アップロード（`server/uploads/` に保存） |
| `GET /api/uploads/:filename` | 必要 | 権限チェック付き画像配信（所属ルームの画像のみ返却） |

### Socket.IO イベント（主な系統）

- **セッション・ユーザー設定**: `session:init`, `user:update-profile`, `user:update-theme`, `user:regenerate-friend-code`, `user:update-friend-privacy`, `user:block` / `user:unblock`
- **フレンド・DM**: `friend:request` / `accept` / `reject` / `remove`, `dm:open`
- **ルーム・メンショングループ**: `room:create` / `join` / `rename` / `invite` / `remove-member` / `leave` / `delete`, `mention-group:save` / `delete`
- **メッセージ・スレッド**: `message:send` / `edit` / `delete` / `react` / `pin` / `search`, `thread:load`, `typing:update`, `activity:mark-read`
- 履歴の取得には `message:history`、転送と保存には `message:forward`、閲覧可能な元投稿の照会には `message:sources` を使います。
- 匿名投稿の通報には `message:report`、集計には `poll:create`、`poll:vote`、`poll:close` を使います。`poll:state` は接続本人の作成・回答状況だけを返します。
- **管理者操作**: `admin:list-users`, `admin:set-role`, `admin:set-banned`, `admin:reset-totp`, `admin:reset-password`, `admin:create-user`, `admin:get-registration-policy` / `update-registration-policy`, `announcement:create` / `toggle` / `delete`

---

## ベータ版の注意点・今後の予定

- **モバイル向けレスポンシブ UI** は今後対応予定です（現在はデスクトップ幅での利用を前提としています）。
- インターネット上に公開して運用する場合は、リバースプロキシ（Nginx / Caddy 等）による **HTTPS 化**、強力な初期パスワードへの変更、定期バックアップなどの運用対策を行ってください。

---

## ライセンス

[MIT License](LICENSE)
