# CalConne の運用とセキュリティ

[English](SECURITY.md) | **日本語**

[起動手順](README.ja.md#node) ｜ [管理者向け手順](ADMIN.ja.md) ｜ [匿名性の範囲](#privacy) ｜ [バックアップ](#backup) ｜ [復元](#restore)

## 外部公開前

1. 初回セットアップをローカルで完了し、管理者のパスワードを変更して TOTP を設定します。旧版から更新する場合も既存の管理者、登録モード、招待コードを確認します。
2. 単一の Node.js プロセスで運用します。Compose は既定でホストの 127.0.0.1 のみにポートを公開します。外部アクセスは HTTPS 対応のリバースプロキシを経由させ、HTTP と WebSocket の両方を同じオリジンに転送します。専用ホスト名を使用してください。
3. 例として、ホスト上で Caddy を使う場合は下記のドメインを変更し、`CLIENT_ORIGIN=https://chat.example.org docker compose up -d --build` で反映します。末尾のスラッシュは省きます。HTTPS 設定時は Secure Cookie を使用します。プロキシ側でも通信量とリクエスト数を制限してください。

```caddyfile
chat.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

4. 既定では転送元ヘッダーを信頼しません。プロキシ経由では複数人が同じ IP 制限を共有する場合があります。直前の信頼できるプロキシの IP または CIDR だけをサーバーの `TRUST_PROXY` に設定できます。Compose の場合は環境変数をサービスに追加します。プロキシ側で転送ヘッダーを管理し、バックエンドへの直接アクセスを遮断してください。
5. `/health` の応答、ディスクの空き、エラー件数を監視します。画像は 1 件 5 MiB、1 人毎分 10 件、合計は既定で 1 GiB です。合計は `UPLOAD_QUOTA_BYTES` で変更できます。アップロード後にサーバーが再起動した場合、未送信の画像は再アップロードしてください。未送信ファイルは 24 時間経過後の定期処理で削除されます。

<a id="privacy"></a>

## 匿名性と個人スペースの保護範囲

**サーバーやデータベースへ直接アクセスできる運用者に対して、完全な匿名性やプライバシーは保証できません。** DB、ログ、バックアップを読める人は投稿者情報、TOTP登録キー、個人スペースの内容などにアクセスできる可能性があります。通常管理者にホストやバックアップへのアクセスを付与せず、監査担当者と役割を分けてください。

- 匿名投稿はチャット用データに共通の表示名とIDを使います。チャンネル作成者は招待管理のため参加者を確認できます。書き方、本文、リンク、投稿時刻、少人数での利用、オンライン状況からの推測は防げません。匿名チャンネルの画像は位置情報などの流出を防ぐため送信できません。
- 通報理由と本文は参加中の管理者と監査担当者が読めます。通報と投稿者情報の控えは、投稿、アカウント、ルームの削除後も残ります。通報・監査ログに自動削除期限はありません。運用前に利用目的と保存方針を定め、参加者に周知してください。ログは同じDBにあり、サーバー運用者による改変を防ぐ機能はありません。
- 集計では回答済みのユーザーIDと選択肢別の件数を別々に保存し、確定時に回答済みの記録を削除します。少人数の集計、特にDMでは公開結果と自分の回答から相手の選択を推測できます。厳密な秘密投票には向きません。
- 個人スペースの内容、画像、検索結果は所有者のセッションだけに返します。端末の共用、セッションの流出、本人による転載からは保護できません。管理者は個人スペースや匿名チャンネルの利用者にも仮パスワードを発行できます。発行理由は監査ログに記録されますが、管理者によるなりすましを防ぐことはできません。本人としてログインすると、個人スペースや匿名集計の作成状況が見えるため、管理者権限の付与を限定してください。監査用アカウントは仮パスワード発行の対象外です。
- [監査担当者の初回設定と復旧](ADMIN.ja.md#audit) を公開前に確認してください。監査用の認証情報、復旧コード、照会結果をログやチケットに残さないでください。復旧手順の参考資料は OWASP の [パスワード復旧](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) と [多要素認証](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) です。

## 過去ログと転送の公開範囲

履歴の取得時には接続中のルームと参加権限を確認します。投稿リンクを知っていても閲覧権限は付与されません。

転送・保存では、サーバーで元のルームの閲覧権限と転送先への投稿権限を確認します。DMや非公開ルームでも、参加者は他の人の投稿や返信をルーム外にコピーできます。コピーの送信者は転送した人です。匿名チャンネルは転送元・転送先のどちらにも指定できません。共通の配信データには転送元のルームIDや投稿IDを付けず、閲覧権限を確認して個別に返します。

転送先には独立した投稿と画像が作成されます。転送元の閲覧権限を失った後も、転送先の参加者はコピーを閲覧できます。元の投稿を削除してもコピーは残るため、元の投稿者は他の人が作成したコピーを元の投稿から取り消せません。本文や画像に含まれる名前、URL、機密情報などは自動で除去されません。本文中のメンションによる通知は転送時に再送しません。

## 二段階認証とログイン状態

通常アカウントのセッションと二段階認証の登録状態はSQLiteに保存されます。認証にはHttpOnly Cookieとブラウザの照合値の両方を使用します。同じブラウザで別アカウントにログインすると、先に開いたタブで「再ログインしてください」と表示されることがあります。複数の通常アカウントを同時に使う場合はブラウザのプロファイルを分けてください。二段階認証の登録が完了すると、登録前に発行されたほかのセッションは失効します。

<a id="backup"></a>

## バックアップ

DB にメッセージ、TOTP 秘密鍵、ユーザー情報が含まれます。エンドツーエンド暗号化はありません。運用者のアクセスを制限し、バックアップは暗号化したストレージに保管してください。設定とコードのバージョンも記録します。

管理者と監査担当者の初回設定後、仮パスワードと監査用の初期設定ファイルが削除されたことを確認します。旧版から更新する前は現行版のデータを先に退避してください。保存中の書き込みを避けるためサービスを停止し、SQLite の WAL を含む data と uploads を同じ時点で保存します。以下は Compose 用です。

```bash
umask 077
mkdir -p backups
archive="backups/calconne-$(date +%Y%m%d-%H%M%S).tar.gz"
docker compose stop chat
docker compose run --rm -T --no-deps chat tar -C /var/lib/calconne -czf - data uploads > "$archive"
tar -tzf "$archive" > /dev/null
docker compose start chat
```

バックアップに失敗した場合はそのファイルを復元に使わず、サービスの再開を確認してください。Node.js 直接起動の場合は停止後に `tar -C server -czf "$archive" data uploads` を使用します。保存先を変更している場合は server を実際の親ディレクトリに置き換えます。

<a id="restore"></a>

## 復元

既存データを上書きせず、空の保存先を使用します。信頼できるアーカイブだけを展開します。次の例では未使用の Compose プロジェクト名を選んでください。元の環境はそのまま残ります。

```bash
project="calconne-restore-$(date +%Y%m%d%H%M%S)"
docker compose -p "$project" build chat
docker compose -p "$project" run --rm -T --no-deps chat tar -C /var/lib/calconne -xzf - < "$archive"
docker compose -p "$project" run --rm -T --no-deps chat node -e '
  const db = new (require("node:sqlite").DatabaseSync)("/var/lib/calconne/data/calconne.db", {open:true});
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") process.exit(1);
  db.exec("DELETE FROM sessions");
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get("audit_account")) {
    db.exec("UPDATE audit_account SET session_hash=NULL, session_until=NULL, recovery_hash=NULL, recovery_until=NULL, attempts=0");
  }
  db.close();
'
CHAT_PORT=3300 CLIENT_ORIGIN=http://localhost:3300 docker compose -p "$project" up -d --wait
```

復元後は全員が再ログインします。管理者権限、登録モード、過去のメッセージ、保存期限内の画像を検証し、必要なパスワード変更と招待コードの再発行を行ってから切り替えます。直接起動では空のディレクトリに展開し、同様に整合性を検証して通常・監査セッションと監査復旧コードを無効化してから `CALCONNE_HOME` で指定します。
