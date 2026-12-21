# CalConne security and operations

**English** | [日本語](SECURITY.ja.md)

[Getting started](README.md#node) · [Administrator guide](ADMIN.md) · [Privacy limits](#privacy) · [Backup](#backup) · [Restore](#restore)

## Before exposing the server to the internet

1. Complete setup locally. Change the administrator password and enroll in TOTP. When upgrading, review the existing administrators, registration mode and invite code.
2. Run one Node.js process. Compose binds to `127.0.0.1` on the host by default. Use a dedicated hostname and an HTTPS reverse proxy that forwards HTTP and WebSocket traffic to the same origin.
3. For Caddy on the host, replace the example domain below and run `CLIENT_ORIGIN=https://chat.example.org docker compose up -d --build` with your own origin, without a trailing slash. CalConne uses Secure cookies when configured for HTTPS. Limit traffic volume and request rates at the proxy.

```caddyfile
chat.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

4. The server ignores forwarded headers by default. Behind a proxy, users may share an IP rate limit. Set `TRUST_PROXY` only to the IP address or CIDR of the trusted proxy immediately in front of the server. With Compose, add the variable to the service environment. Configure the proxy to control forwarded headers and block direct access to the backend.
5. Monitor `/health`, available disk space and errors. Image limits are 5 MiB per file, 10 uploads per user per minute and 1 GiB of total storage by default. Adjust total storage with `UPLOAD_QUOTA_BYTES`. If the server restarts before an uploaded image is sent, upload it again. Periodic cleanup removes unsent files after 24 hours.

<a id="privacy"></a>

## Privacy limits

**CalConne cannot guarantee anonymity or privacy against operators with direct server or database access.** People with access to the database, logs or backups may see authorship records, TOTP enrollment keys and personal content. Keep host access, application administration and auditing separate. Restrict access to backups.

- **Anonymous channels** use a shared display name and ID in chat data. Channel creators can see members to manage invitations. Writing style, message content, links, timing, small groups and online status can reveal identity. Image uploads are disabled to reduce metadata leaks such as location.
- **Reports** include the message and reason. Administrators who belong to the channel and the auditor can read them. Reports and associated author records survive deletion of the post, account or room. Reports and audit logs have no automatic expiration. Define and communicate their purpose and retention policy before launch. The logs share the application database and a host operator can alter them.
- **Polls** store voter IDs separately from counts per option. Closing a poll removes participation records. In small groups, especially DMs, people may infer another person's vote from their own answer and the published totals. Avoid these polls for strict secret ballots.
- **Personal spaces** return messages, images and search results only to the owner's session. Shared devices, stolen sessions and voluntary forwarding can expose content. Administrators can issue temporary passwords to users of personal spaces and anonymous channels. Logging the reason does not prevent impersonation. Anyone who signs in as the user can see their spaces and which anonymous polls they created. Limit administrator privileges. Administrators cannot issue temporary passwords for the auditor.
- Review [auditor enrollment and recovery](ADMIN.md#audit) before launch. Keep audit credentials, recovery codes and identification results out of logs and tickets. See the OWASP guides on [password recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) and [multifactor authentication](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).

## Message history and forwarding

History requests require an active connection to the room and permission to read it. A message link alone grants no access.

When someone forwards or saves a message, the server checks read access at the source and posting rights at the destination. Members can copy other people's posts and replies outside private rooms and DMs. The copy appears under the forwarder's name. Anonymous channels cannot be the source or destination. Broadcasts omit the original room and message IDs. The server returns those IDs separately to authorized readers.

**Forwarding creates an independent message and image.** Destination members can still read copies after losing access to the original. Deleting the original cannot recall copies made by others. Names, URLs and sensitive information in text or images remain visible. Forwarding does not resend mention alerts.

## Two-factor authentication and sessions

SQLite stores regular account sessions and two-factor enrollment. Authentication combines an HttpOnly cookie with a browser-held verification value. Signing in to another account in the same browser may cause an earlier tab to display **再ログインしてください** (please sign in again). Use separate browser profiles for simultaneous accounts. Completing enrollment invalidates other sessions issued before enrollment.

<a id="backup"></a>

## Back up your data

The database contains messages, TOTP secrets and user details. CalConne does not provide end-to-end encryption. Restrict operator access, store backups on encrypted storage and record the configuration and code version.

After administrator and auditor setup, verify that both initial credential files have been removed. Back up the current installation before upgrades. Stop writes by stopping the service. Capture `data` (including the SQLite WAL) and `uploads` together. For Docker Compose, use the following commands.

```bash
umask 077
mkdir -p backups
archive="backups/calconne-$(date +%Y%m%d-%H%M%S).tar.gz"
docker compose stop chat
docker compose run --rm -T --no-deps chat tar -C /var/lib/calconne -czf - data uploads > "$archive"
tar -tzf "$archive" > /dev/null
docker compose start chat
```

If a backup fails, discard the failed archive and verify that the service has restarted. For direct Node.js deployments, set `archive` as above, stop the server and run `tar -C server -czf "$archive" data uploads`. Replace `server` with your storage root if customized. Verify the archive and restart the server.

<a id="restore"></a>

## Restore from a backup

Use an empty destination and a trusted archive. Set `archive` to the backup file. The Compose example uses a separate project to preserve the original installation. Verify that the generated project name is unused before continuing.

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

Everyone must sign in again. Before switching over, verify administrator privileges, registration settings, message history and unexpired images. Change passwords and reissue invite codes as needed.

For direct Node.js deployments, extract into an empty directory, perform the same integrity check and revoke regular sessions, auditor sessions and auditor recovery codes. Set `CALCONNE_HOME` to the restored directory before starting the server.
