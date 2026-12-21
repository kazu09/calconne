# CalConne (Beta)

**English** | [日本語](README.ja.md)

CalConne is a self-hosted, real-time chat app for small teams and private groups. Run it with Node.js and SQLite on a single server. Members only need a browser.

[Start the server](#node) · [Manage users](#users) · [Administrator guide](ADMIN.md) · [Security and backups](SECURITY.md)

> **Beta `v0.1.0-beta.1`** — Features and the database schema may change without notice. The app interface is in Japanese. This guide includes the Japanese labels for key controls.

<a id="node"></a>

## Start the server with Node.js 24

Install [nvm](https://github.com/nvm-sh/nvm#installing-and-updating) on macOS or Linux. Open a terminal in the repository root, where `package.json`, `client/` and `server/` are located. Run all commands from this directory. [Docker Compose](ADMIN.md#docker) is optional.

### First production start

```bash
nvm install
nvm use
npm run setup
npm run build
npm start
```

Keep the terminal open and visit **[http://localhost:3000](http://localhost:3000)**. The web app and API share one port. Press `Ctrl+C` to stop the server. Review [HTTPS and backups](SECURITY.md) before making the server publicly accessible.

### Sign in

If you have an existing database, use your current account. **You do not need to reset the database.**

On a new installation, CalConne creates the database and the **`admin`** account automatically. Open a second terminal in the repository root to read the temporary password.

```bash
cat server/data/initial-admin.txt
```

Sign in, re-enter the temporary password and choose a new password of at least 12 characters. CalConne removes the password file after the change. Registration is closed by default. You can create accounts in the [admin panel](#users).

**Two-factor authentication is required for administrators and the auditor.** Other users can opt in. After changing your temporary password or receiving admin privileges, scan the QR code with an authenticator app and enter the six-digit code if you have not already enrolled. On the same device, open **同じ端末で設定する場合** to enter the key manually. Enrollment unlocks chat and admin controls. Future sign-ins require your password and a fresh code.

On first startup after installation or upgrade, CalConne creates a single auditor account if one does not exist. Complete [auditor setup](ADMIN.md#audit) before opening access to users.

### Subsequent starts

```bash
nvm use
npm start
```

After source changes, stop the server and run `npm run build` before restarting. If dependencies have changed, run `npm run setup` before the build.

### Development

Stop the production server, then start the API and the development UI together with live updates.

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The API uses port 3000. Press `Ctrl+C` to stop both processes. **Development and production share the same database by default.** To keep development data separate, run `CALCONNE_HOME="$HOME/.calconne-dev" npm run dev`. Changing the data directory leaves the ports unchanged.

### Commands

| Task | Command |
| --- | --- |
| Install all dependencies | `npm run setup` |
| Build for production | `npm run build` |
| Start the production server | `npm start` |
| Start development servers | `npm run dev` |
| [Recover administrator access](ADMIN.md#recovery) | `npm run admin` |
| [Move existing data aside and reset](ADMIN.md#reset) | `npm run db:reset` (requires confirmation) |
| Run server tests | `npm test` |
| Check types | `npm run type-check` |
| Lint or format code | `npm run lint` or `npm run format` |
| Lint, build and test | `npm run check` |

## Using CalConne

Open the URL provided by your administrator. Enter your login ID and password. If you received a temporary password, choose a new one when prompted. You can use chat without installing Node.js or running commands.

### Anonymous channels

Administrators can open **チャットルーム → ＋ 作成**, select **匿名チャンネルとして作成** and invite friends. Existing rooms keep their original type. Posts and replies appear under **匿名** (Anonymous). Reactions show counts only. Typing indicators, join and leave messages, mention alerts and image uploads are disabled. Avoid identifying yourself in the text.

Choose **通報** to report a post or reply and provide a reason. Administrators who belong to the channel can review reports and delete posts under **管理者パネル → 通報・監査**. Regular members cannot edit or delete anonymous posts. Only the [auditor](ADMIN.md#audit) can identify a reported author through the app, one report at a time, with a recorded reason. Read the [privacy limits](SECURITY.md#privacy) before posting.

### Anonymous polls

1. Choose **集計** in a room, DM or anonymous channel. Enter a question and two to four distinct options.
2. Select one answer and press **回答**. Each user, including the creator, can vote once. Votes are final. Nobody sees interim results.
3. Only the creator can select **集計結果** and confirm. This closes voting and posts a separate snapshot with counts, percentages and the total. Percentages are rounded to one decimal place. With no votes, every option shows 0%. Search by question or **集計結果** to find past results.

Votes are anonymous. Standard rooms and DMs show the creator's name. Creators cannot edit or withdraw poll messages. Administrators can delete them in anonymous channels.

### Personal spaces

Select **個人スペース → ＋ 作成** and name each space. On mobile, open **☰ ルーム・個人スペース・DM** first. Use **ルーム編集** to rename a space or the trash icon to delete it.

Only the owner can read, post, edit, delete, search and pin messages. Threads, formatting, code blocks, links and images work as in chat. The same image retention period applies. Personal spaces have no invitations, polls, unread counts or notifications.

If you forget your password, use your enrolled authenticator or ask an administrator for a temporary password. Using personal spaces or anonymous channels does not prevent recovery.

### Message history

Rooms and threads open at the latest 50 messages. Scroll up or select **過去のメッセージを読み込む** to load 50 more. **↓ 最新へ** shows the new message count and returns you to the latest post. Search results and pins can take you to older messages outside the loaded history.

### Forward or save a message

Choose **共有** on a post or reply, including someone else's. Polls and anonymous channels are excluded. Copies display the name of the person who forwarded them and the label **転送されたメッセージ**.

- Select **転送**, choose another standard room or DM and press **転送する**. **Everyone at the destination can read the text and see the image, even without access to the original.** Check the audience before sharing from a private room, DM or personal space.
- Select **個人スペースに保存**, choose a different personal space and press **保存する**. Create a space in the sidebar first if necessary.
- Copies exclude replies and reactions. Editing or deleting the original leaves copies intact. Images expire on the normal schedule.
- **元の投稿を見る** opens the original for authorized readers. In standard rooms, **投稿リンクをコピー** lets you share a link with members without copying the content.

<a id="users"></a>

## Manage users

Sign in as an administrator and open **管理者パネル → ユーザー管理**. Search by login ID or display name, then verify the account's `@loginId` before choosing an action.

| Action | Button |
| --- | --- |
| Create an account | ＋ ユーザー作成 |
| Grant administrator privileges | 管理者にする |
| Return to a regular user | 一般に戻す |
| Issue a temporary password | 仮PW発行 |
| Suspend or reactivate an account | 利用停止 / 停止解除 |

Account creation and temporary password issuance require a reason. Ask another administrator to change your own role. If no administrator can sign in, see [administrator recovery](ADMIN.md#recovery).

## More features

- **Chat** — Create rooms, invite friends, leave rooms and start one-to-one DMs. Reply in a side panel with formatting, mentions, images and typing indicators. Edit, delete, pin, react and search. Unread badges and the activity drawer track mentions and notifications.
- **Formatting** — Bold, italics, text and background colors, links, quotes (`>`), inline code and code blocks with a copy button. The renderer uses a syntax tree instead of `v-html`. Image downloads require authentication and room access.
- **Mentions** — Use `@loginId`, `@all`, `@here` or custom groups managed per room.
- **Friends** — Copy or regenerate a random `CC-XXXX-XXXX` friend code. Requests by login ID are off by default. Requests are rate-limited. Users can block and unblock accounts.
- **Authentication** — Password hashing uses Node.js `crypto.scrypt`. TOTP apps such as Google Authenticator and 1Password support QR enrollment, sign-in and password recovery.
- **Administration** — Publish and remove announcements, check online and two-factor status, reset two-factor authentication for regular users and control registration. Choose `open` for public signup, `invite` for an organization code or `closed` for admin-created accounts.
- **Preferences** — Choose a theme saved to your account, send with `Enter` or `Ctrl/Cmd+Enter`, and toggle desktop notifications and sounds.

## Technology

| Layer | Tools |
| --- | --- |
| Client | Vue 3, TypeScript, Vite 8, Bootstrap 5 (`bootstrap-vue-next`), Socket.IO Client |
| Server | Node.js 24+, Express 5, TypeScript (`tsx`), Socket.IO, `node:sqlite`, `qrcode` |
| Shared types | [shared/types.ts](shared/types.ts) |

## Project layout

```text
calconne/
├── .nvmrc
├── shared/
│   └── types.ts                # Shared types
├── server/
│   ├── config.json             # Server configuration
│   ├── data/                   # SQLite data (ignored by Git)
│   ├── uploads/                # Images (ignored by Git)
│   └── src/
│       ├── index.ts            # Server entry point
│       ├── config.ts           # Configuration loader
│       ├── db/                 # Schema, migrations and repositories
│       ├── lib/                # Passwords, TOTP, uploads and rate limits
│       ├── services/           # Authentication, sessions and mentions
│       ├── routes/             # HTTP routes and image access
│       ├── socket/             # Socket.IO event handlers
│       └── scripts/            # CLI tools
└── client/
    └── src/
        ├── App.vue             # Application shell
        ├── main.ts             # Client entry point
        ├── api/                # HTTP client
        ├── composables/        # Socket.IO and session state
        ├── components/
        │   ├── auth/           # Login, registration and password changes
        │   ├── layout/         # Header and sidebar
        │   ├── chat/           # Messages, composer, threads and images
        │   └── modals/         # Settings, administration and activity
        ├── styles/             # Theme CSS
        ├── types/              # Client types and shared exports
        └── utils/              # Rich text, notifications and avatar colors
```

## SQLite database

The server stores data in `server/data/calconne.db` by default, with WAL mode and foreign keys enabled. On startup, [schema.ts](server/src/db/schema.ts) creates tables and applies migrations while preserving existing data.

### Entity relationships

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

### Tables

| Table | Purpose | Key columns |
| --- | --- | --- |
| `users` | Accounts, profiles and credentials | `id`, `login_id`, `display_name`, `avatar_color`, `theme`, `role`, `friend_code`, `allow_id_friend_request`, `is_banned`, `totp_secret`, `totp_enabled`, `must_change_password`, `password_hash` |
| `password_issue_audit_log` | Temporary password issuance | `action`, `operator_id`, `target_id`, `created_at`, `reason` |
| `audit_account` | Auditor authentication and recovery | `singleton`, `password_hash`, `secret`, `session_hash`, `recovery_hash` |
| `anonymous_authors`, `anonymous_reports`, `reported_authors`, `audit_log` | Anonymous authors, report snapshots and lookups | `message_id` |
| `polls`, `poll_voters`, `poll_results` | Polls, participation and results | `message_id` |
| `sessions` | Session token hashes (30-day lifetime) | `token`, `user_id`, `created_at`, `expires_at` |
| `friendships` | Friend requests and friendships | `id`, `requester_id`, `addressee_id`, `status` (`pending` / `accepted`) |
| `user_blocks` | Blocked accounts | `blocker_id`, `blocked_id`, `created_at` |
| `rooms` | Group rooms and DMs | `id`, `name`, `mode` (standard / anonymous / personal), `type` (`group` / `dm`), `is_private`, `created_by`, `dm_key` |
| `room_participants` | Room membership | `room_id`, `user_id` |
| `messages` | Posts, replies, pins and image references | `id`, `room_id`, `type` (`chat` / `system`), `text`, `image_url`, `image_expired`, `edited_at`, `parent_message_id`, `pinned_at`, `pinned_by`, `sender_id` |
| `message_forwards` | Copies and their originals | `message_id`, `source_id` |
| `message_reactions` | Emoji reactions | `message_id`, `user_id`, `emoji`, `created_at` |
| `room_reads` | Read positions for unread counts | `user_id`, `room_id`, `last_read_at` |
| `room_mention_groups` | Room mention groups | `id`, `room_id`, `handle`, `created_by` |
| `room_mention_group_members` | Mention group membership | `group_id`, `user_id` |
| `activities` | Activity and notifications | `id`, `user_id`, `kind`, `actor_name`, `room_id`, `message_id`, `summary`, `is_read` |
| `announcements` | Announcements and maintenance notices | `id`, `title`, `body`, `severity` (`info` / `warning` / `maintenance`), `is_active` |
| `app_settings` | Registration and organization settings | `key`, `value`, `updated_at` |

## API and real-time events

HTTP handles authentication, accounts and images. Socket.IO handles live chat, rooms, friendships and administration. The server checks sessions when connecting and during use.

Protected operations require an HttpOnly cookie and the verification value returned at login. Send the value as `Authorization: Bearer <value>` over HTTP or `auth.token` over Socket.IO. Older clients are incompatible.

### REST API

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /health` | Public | Health check |
| `GET /api/auth/policy` | Public | Registration mode |
| `POST /api/auth/register` | Registration policy | Create account |
| `POST /api/auth/login` | Credentials | Sign in with TOTP if enabled |
| `GET /api/auth/me` | Signed in | Current account |
| `POST /api/auth/logout` | Signed in | Revoke session |
| `POST /api/auth/change-password` | Signed in | Change password, including on first login |
| `POST /api/auth/reset-password-totp` | Six-digit TOTP | Reset password |
| `POST /api/auth/totp/setup` / `enable` / `disable` | Signed in | Generate QR code or manage TOTP |
| `POST /api/auth/delete-account` | Signed in | Delete account |
| `GET /api/audit/admin/reports`, `POST /api/audit/admin/recovery` | Admin | View reports in joined channels or issue a recovery code |
| `POST /api/audit/setup` | Temporary password and secret key | Display enrollment QR code |
| `POST /api/audit/login`, `POST /api/audit/recover` | Auditor credentials and TOTP | Sign in or reset password |
| `GET /api/audit/reports`, `POST /api/audit/identify`, `POST /api/audit/logout` | Auditor | List reports, identify one author or sign out |
| `POST /api/uploads/image` | Signed in | Upload an image to `server/uploads/` |
| `GET /api/uploads/:filename` | Room member | Retrieve an authorized image |

### Main Socket.IO events

- **Sessions and preferences** — `session:init`, `user:update-profile`, `user:update-theme`, `user:regenerate-friend-code`, `user:update-friend-privacy`, `user:block` / `user:unblock`
- **Friends and DMs** — `friend:request` / `accept` / `reject` / `remove`, `dm:open`
- **Rooms and mention groups** — `room:create` / `join` / `rename` / `invite` / `remove-member` / `leave` / `delete`, `mention-group:save` / `delete`
- **Messages and threads** — `message:send` / `edit` / `delete` / `react` / `pin` / `search`, `thread:load`, `typing:update`, `activity:mark-read`
- **Administration** — `admin:list-users`, `admin:set-role`, `admin:set-banned`, `admin:reset-totp`, `admin:reset-password`, `admin:create-user`, `admin:get-registration-policy` / `update-registration-policy`, `announcement:create` / `toggle` / `delete`
- **History and sharing** — `message:history` loads pages, `message:forward` creates copies and `message:sources` returns accessible originals.
- **Reports and polls** — `message:report`, `poll:create`, `poll:vote`, `poll:close`. The `poll:state` event only returns the current user's creation and voting status.

## Beta notes

Mobile layouts are still evolving. Before public deployment, set a strong administrator password, enable HTTPS through a reverse proxy such as Caddy or Nginx and schedule [regular backups](SECURITY.md#backup).

## License

[MIT License](LICENSE)
