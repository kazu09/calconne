# CalConne の運用とセキュリティ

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

## バックアップ

DB にメッセージ、TOTP 秘密鍵、ユーザー情報が含まれます。エンドツーエンド暗号化はありません。運用者のアクセスを制限し、バックアップは暗号化したストレージに保管してください。設定とコードのバージョンも記録します。

初回パスワード変更後に実行します。保存中の書き込みを避けるためサービスを停止し、SQLite の WAL を含む data と uploads を同じ時点で保存します。以下は Compose 用です。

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
  db.close();
'
CHAT_PORT=3300 CLIENT_ORIGIN=http://localhost:3300 docker compose -p "$project" up -d --wait
```

復元後は全員が再ログインします。管理者権限、登録モード、過去のメッセージ、保存期限内の画像を検証し、必要なパスワード変更と招待コードの再発行を行ってから切り替えます。直接起動では空のディレクトリに展開し、同様に整合性を検証してセッションを削除してから `CALCONNE_HOME` で指定します。