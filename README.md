# tele-channel-pilot

Next.js-powered admin panel for Telegram channels. Compose rich posts (text,
albums, video, inline buttons), publish or schedule them, and manage users —
all through a web UI. Talks to Telegram via the Bot API; media stored in
MinIO (S3-compatible); state in PostgreSQL.

Stack: **Next.js 16 (App Router, standalone) · TypeScript · Prisma 6 ·
PostgreSQL · MinIO · Tiptap · next-intl**. No Redis, no BullMQ, no third-party
auth SaaS.

## Develop

```bash
# 1. start Postgres + MinIO
docker compose up -d

# 2. configure env
cp .env.example .env          # fill DATABASE_URL is preset; set TELEGRAM_BOT_TOKEN,
                              # ADMIN_TELEGRAM_ID, NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,
                              # NEXT_PUBLIC_APP_URL, and generate ENCRYPTION_KEY /
                              # SESSION_SECRET / CRON_SECRET

# 3. apply migrations + run
npm install
npm run db:migrate            # prisma migrate dev
npm run dev
```

> **Local login without the Telegram widget:** the Login Widget rejects the
> `localhost` origin (Telegram requires a real domain via BotFather `/setdomain`).
> For local dev you can bypass it — set `ALLOW_DEV_LOGIN="true"` in `.env`,
> restart `npm run dev`, then open `/login` and click **开发模式登录** (or visit
> `/api/auth/dev-login` directly). It mints an ADMIN session for
> `ADMIN_TELEGRAM_ID`. The route is double-gated (`NODE_ENV !== production` AND
> the flag) and returns 404 in production builds.

> **Time zone:** set `APP_TZ` (IANA name, default `Asia/Shanghai`). Scheduled
> times shown in the post list and the group-report "yesterday" / `generateAt`
> are computed in this zone regardless of the server's own zone (production
> containers run UTC). Times picked in the editor are interpreted in the
> browser's zone, as the `<input type="datetime-local">` always was.

Open http://localhost:3000 → log in with the admin Telegram account
(`ADMIN_TELEGRAM_ID`) → bind the bot at `/settings/bot` → create a post at
`/posts`. (In BotFather, `/setdomain` must allow your `NEXT_PUBLIC_APP_URL` host
for the Telegram Login Widget.)

Useful scripts in `scripts/`: `smoke-minio.mjs`, `e2e-*.mjs` (end-to-end checks
that exercise the real Telegram + MinIO + Postgres path).

### Import channel posts that predate the panel

Posts published before the panel existed — or by hand — have no local row, so
they cannot be edited from here. On `/posts` pick the channel and click
**导入频道已有消息**: the panel reads what was *forwarded* to that channel's bot
(the Bot API cannot read channel history; a forward carries the source post's
id and full content). So in Telegram: open the post → Forward → the publishing
bot (press Start once) → then click import. Several posts may be forwarded
before one click; albums must be forwarded whole.

Each forwarded post becomes a normal published post: edit it and push with
**原地更新到频道** (`message_id` unchanged). Its history starts with an
`IMPORT` entry naming the channel message it came from. Limits: the publishing bot must
have **no webhook** (its inbox is read with `getUpdates`), media must be ≤ 20MB
(the `getFile` download cap), only text / photo / video posts are supported, and
inline buttons on the original are not carried over.

### Find & replace

In the post editor, **替换** (right end of the toolbar) or `Ctrl/⌘+F` opens a
find-and-replace row: search text, replacement text, optional case matching and
**全部替换**. Formatting survives — text inside a link stays linked, and the
replacement takes the formatting of the first character it replaces. The whole
replacement is one undo step (`Ctrl/⌘+Z`) and autosaves like any other edit.

### Links in the editor

Linked text shows in blue with an underline — the same colour as in the
preview — so you can tell at a glance which words carry a link. Select the text
and use **Link** / **取消链接** in the toolbar to add or remove one.

### Concurrent editing

Saves are optimistic: the editor sends the version (`updatedAt`) it last saw,
and a save only lands while nobody else has saved since. If the post was changed
elsewhere (another tab, a script, an import), the tab stops autosaving and shows
an amber banner with two choices — **刷新页面，保留那边的修改** or
**用这里的内容覆盖** — and publishing / scheduling from the stale tab is
disabled until then. Publish, schedule and in-place update always save first
(even with nothing unsaved — that save is the version check), so what gets sent
is what is on screen, never a version the tab didn't know about.

## Deploy (Docker)

A self-contained production stack is in `docker-compose.prod.yml`: the Next.js
app (multi-stage standalone image), Postgres, MinIO, a one-shot Prisma
migrator, and a per-minute cron that fires the scheduler.

```bash
cp .env.production.example .env.production
# edit .env.production:
#   - set real secrets (POSTGRES_PASSWORD, ENCRYPTION_KEY, SESSION_SECRET,
#     CRON_SECRET, S3_SECRET_KEY)
#   - set TELEGRAM_BOT_TOKEN, ADMIN_TELEGRAM_ID
#   - set NEXT_PUBLIC_TELEGRAM_BOT_USERNAME and NEXT_PUBLIC_APP_URL to the
#     REAL public domain (these are baked into the image at BUILD time)

docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

The stack:
1. starts Postgres + MinIO, creates the media bucket,
2. runs `prisma migrate deploy` (one-shot `migrate` service),
3. starts the app on `${APP_PORT:-3000}`,
4. runs a `cron` container that calls `POST /api/cron/publish-due-posts` every
   minute (authenticated with `x-cron-secret`).

> `NEXT_PUBLIC_*` are inlined into the client bundle at **build** time, so the
> image must be rebuilt when the public domain or bot username changes — the
> compose file passes them as `build.args`.

First run: open the app URL, log in with the `ADMIN_TELEGRAM_ID` account, then
bind the bot + channel at `/settings/bot`. Invite more editors at
`/settings/users`.

### Notes
- Scheduled posts are picked up by the cron worker using
  `SELECT ... FOR UPDATE SKIP LOCKED` (no double-send across overlapping runs);
  429 rate limits defer the post by `retry_after` instead of failing.
- The bot token is AES-256-GCM encrypted at rest; the API never returns it.
- Authorization is enforced server-side (the proxy guard + per-route
  `currentUser()` checks), not just by hiding UI.

## Project layout

```
app/            routes (pages + API handlers)
components/     editor (Tiptap), EditClient, LocaleSwitcher, ImportChannelPosts
lib/telegram/   client (thin HTTP), payload (send routing), html-serializer,
                errors (shared map), publish (validate+dispatch), config,
                message-to-tiptap (inbound entities → Tiptap; import only)
lib/posts/      settlePublish (status + PostLog), claim (import forwarded
                channel posts that have no local row)
lib/media/      storage adapter + MinIO driver
lib/auth/       telegram hash verify, jose session, guards
prisma/         schema + migrations
i18n/ messages/ next-intl (non-routing; zh populated, en/ru ready)
```
