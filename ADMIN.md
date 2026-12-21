# CalConne administrator guide

**English** | [日本語](ADMIN.ja.md)

[Start and sign in](README.md#node) · [Manage users](README.md#users) · [Recover admin access](#recovery) · [Reset the database](#reset) · [Back up and restore](SECURITY.md#backup)

<a id="audit"></a>

## Set up the auditor account

1. For a new installation, follow [first startup](README.md#node). For an upgrade, stop the server and [back up your data](SECURITY.md#backup) first. For Node.js, run `nvm use`, `npm run build` and `npm start` from the repository root. For Compose, run `docker compose up --build -d --wait`. Startup adds the required columns and tables. Existing standard rooms stay standard. **Do not run `db:reset` during an upgrade.**
2. The server operator should deliver the setup file securely to the designated auditor only. The default path is `server/data/initial-auditor.json` or `$CALCONNE_HOME/data/initial-auditor.json` with custom storage. For Compose, use `docker compose exec chat cat /var/lib/calconne/data/initial-auditor.json` in a private terminal. Avoid screen sharing and chat.
3. As the auditor, open **監査専用画面** on the sign-in page or navigate to `/?audit`. Select **初回設定**. Enter the file's `password` as the temporary password and `secret` as the secret key. Select **QRコードを表示** to display the QR code.
4. Scan the QR code with your authenticator. On the same device, add `secret` manually using time-based codes, SHA-1, six digits and a 30-second period. Keep an encrypted backup of the key where regular administrators cannot access it. Enter a new password of at least 12 characters twice. It must differ from the temporary password. Enter the six-digit code and select **設定を完了してログイン**. CalConne deletes the setup file on success. Remove any remaining copies and clear the terminal display.
5. For subsequent sign-ins, select **監査ログイン** and enter the password and an unused authenticator code. Sessions last up to 30 minutes. Signing in again revokes the previous session. Sign out before leaving your desk.

Each database has one auditor account. The admin panel and `npm run admin` cannot manage it. Naming an ordinary user `auditor` grants no audit privileges. Deleting the setup file does not regenerate it. If you lose it before enrollment, you need a secure copy.

### Review reports and identify an author

- **Administrators** who belong to a channel can open **管理者パネル → 通報・監査 → 更新** to see the report reason and message. Deleting a parent post also deletes its replies. Administrators cannot see the author or reporter ID, the auditor's reason or the lookup result.
- **The auditor** refreshes reports in the audit view, selects **投稿者の照会** on one report, enters a reason and selects **この投稿のみ特定する**. The result shows author information from the time of posting. Each lookup records the operator, message ID, channel ID, reason and timestamp. The auditor cannot chat, delete messages or manage users.

### Recover the auditor password or authenticator

1. An administrator verifies the auditor through a separate channel, opens **管理者パネル → 通報・監査 → リカバリーコードを発行** and delivers the code privately to the auditor. Recovery requires completed enrollment. The code expires after 10 minutes or five failed attempts. Issuing another code invalidates the previous one.
2. The auditor selects **パスワードの復旧** in the audit view, enters the recovery code and an unused authenticator code, then enters the new password twice. Never give an administrator your authenticator code or enrollment key.
3. Successful recovery invalidates the code and existing session. Sign in with the next authenticator code.

If the device is lost, enroll the backed-up key on a replacement device. Without that backup, an administrator alone cannot bypass the second factor. If the device was stolen, assume the key may be compromised, restrict access to the audit view and contact the server operator. Password recovery does not rotate the key.

## Temporary password records

When creating a user or selecting **仮PW発行** under **管理者パネル → ユーザー管理**, verify the person's identity and enter a reason of 1–500 characters. Keep passwords, authentication codes and identity document details out of this field.

SQLite stores the action, internal IDs and login IDs of the administrator and recipient, UTC timestamp and reason in `password_issue_audit_log`. The log excludes the password itself. If logging fails, issuance rolls back. Records survive account deletion. Restrict access to authorized operators.

<a id="recovery"></a>

## Recover administrator access

All administrators must use two-factor authentication. Promotion pauses chat and opens enrollment if needed. Existing enrollment carries over. Nobody can disable an administrator's second factor while the account holds that role. Demotion preserves enrollment.

If an administrator loses a device, another administrator must verify their identity, demote them to a regular user and choose **2段階認証解除**. Have the user enroll a replacement authenticator and confirm it works before restoring the role. If no other administrator is available, follow the steps below. The [auditor account](#audit) has a separate recovery process.

| Situation | Action |
| --- | --- |
| First startup | [Sign in as the initial administrator](README.md#node). The account already has admin privileges. |
| Another administrator can sign in | Ask them to use the [admin panel](README.md#users). |
| No administrator can sign in | A server operator can promote a trusted existing user who can sign in. |

The recovery menu changes roles only. If the original administrator forgot their password, the newly promoted administrator can select **仮PW発行**. This works for users of personal spaces and anonymous channels and preserves two-factor authentication. **Recovery does not require a database reset.**

### 1. Stop the server

Press `Ctrl+C` in the server terminal. Work on a machine with access to the server data. These steps apply to direct Node.js deployments. The tool does not connect to Docker named volumes.

### 2. Open the menu

Open a terminal in the directory containing `package.json`, `client/` and `server/`.

```bash
nvm use
npm run admin
```

Verify the database path displayed under **対象のDB**. The default is `server/data/calconne.db`. For custom storage, use the same absolute `CALCONNE_HOME` as the server. If the database is missing, the tool exits without creating one.

### 3. Select an action and account

```text
1. 管理者にする
2. 一般ユーザーに戻す
3. 終了する
```

1. Enter `1` to promote, `2` to demote or `3` to quit. Press Enter.
2. Enter a login ID such as `sample_user` or `@sample_user`. Display names are not searchable here.
3. Verify the display name, login ID and proposed change. Enter `y` and press Enter to confirm. Press Enter with an empty response to cancel.
4. Check the result. The tool exits after one change. Suspended accounts cannot be promoted. Promote another user before demoting the last administrator.

### 4. Restart

```bash
npm start
```

Follow the [sign-in instructions](README.md#node). Administrators see **管理者パネル** at the top. Once the original administrator can sign in again, select **一般に戻す** to remove any temporary admin privileges.

## Upgrade an existing installation

- [Back up the stopped service](SECURITY.md#backup) and upgrade the server and client together. Legacy sessions expire at first startup. Accounts, chat history and registration settings carry over.
- **Existing administrator passwords stay unchanged.** If you still use an old shared password, change it before allowing external connections. The server ignores the legacy `initialAdmin.password` setting.
- If no administrator exists and the configured login ID already belongs to a user, startup stops to avoid automatic promotion. Verify the user's identity and follow [administrator recovery](#recovery).
- Docker and direct Node.js installations use separate storage. Move the database and images together when switching.

<a id="reset"></a>

## Reset the database on Node.js (optional)

**Use this only to start over.** The new installation will have no previous users, messages, rooms or admin settings. Routine startups and upgrades do not require this step.

1. Stop `npm start` or `npm run dev` with `Ctrl+C` and verify the server has stopped.
2. Run these commands in the repository root. Use the server's usual `CALCONNE_HOME` if you changed it.

```bash
nvm use
npm run db:reset
```

3. Check the database path. Type **`RESET` in uppercase** and press Enter to move `data` and `uploads` aside together. Press Enter without typing anything to cancel.
4. Record the backup location, normally `server/backups/before-reset-…/`. Keep it private because it may contain temporary passwords and images. If an error occurs, check the original and backup directories before restarting.
5. Run `npm start` to create the database, initial administrator and auditor. Follow [first sign-in](README.md#node) to retrieve the new password.

To undo a reset, stop the server, move the new `server/data` and `server/uploads` somewhere safe, then restore both directories from the backup under `server/`. This does not affect Docker named volumes.

<a id="docker"></a>

## Docker Compose (optional)

Run these commands from the repository root and open [http://localhost:3000](http://localhost:3000). Compose stores data in a named volume.

```bash
docker compose up --build -d --wait
docker compose exec chat cat /var/lib/calconne/data/initial-admin.txt
```

Sign in as **`admin`** using the randomly generated temporary password from the second command. Keep the output private. Choose a new password of at least 12 characters. The server deletes the file after the initial password change. Scan the QR code and enter the six-digit code to complete administrator enrollment.

Registration starts closed. Create users in the admin panel or choose `invite` mode. Run `docker compose down` to stop the deployment. **Adding `-v` deletes the volume and its data.**

## Configuration

`server/config.json` contains public defaults. For private settings, copy it to the Git-ignored `server/config.local.json` and set `CALCONNE_CONFIG` to the absolute path. Registration mode and invite code apply during database initialization. Use the admin panel for later changes.

For direct Node.js deployments, `CALCONNE_HOME` sets the parent directory for `data` and `uploads`. Supplying `INITIAL_ADMIN_PASSWORD` on first setup skips the temporary password file. Remove the variable after account creation. See [compose.yaml](compose.yaml) for variables passed to the container.

| Key | Purpose | Example |
| --- | --- | --- |
| `port` | Listening port, overridden by `PORT` | `3000` |
| `clientOrigin` | Allowed origin. Defaults to port 3000 in production and 5173 in development on localhost. Set `CLIENT_ORIGIN` to the public URL when deploying. | `"http://localhost:5173"` |
| `registrationMode` | `open`, `invite` or `closed` | `"closed"` |
| `registrationInviteCode` | Initial organization code for `invite` mode. Generated if omitted. | `"ORG-XXXX-XXXX"` |
| `imageRetentionDays` | Days to retain images. Expired images and orphan files are cleaned up automatically. | `3` |
| `reactions` | Emoji available to both server and client | `["👍", "❤️", ...]` |
| `initialAdmin` | Initial account settings when there are no administrators | `{ loginId, displayName }` |
