# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Next.js 16 (App Router, standalone) full-stack admin panel for Telegram channels. Author rich posts (Tiptap), publish/schedule to one or more channels, manage users/templates/stats. Talks to Telegram via the Bot API; media in MinIO (S3-compatible); state in PostgreSQL. **No Redis, no queue, no third-party auth SaaS** — scheduling is a per-minute cron hitting an HTTP endpoint.

## Commands

```bash
# local dev (needs Postgres + MinIO up + .env configured)
docker compose up -d                # postgres + minio (+ minio-init bucket)
npm run db:migrate                  # prisma migrate dev (interactive! non-TTY → use: npx prisma db push)
npm run dev

npm run build                       # next build (output: standalone → .next/standalone)
npm run typecheck                   # tsc --noEmit   (always run after schema/dep changes)
npm run lint                        # eslint
npm run test                        # vitest run
npx vitest run lib/telegram/payload.test.ts   # single test file

# prod stack (builds the app image + db + minio + migrate + cron)
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

E2E / smoke helpers live in `scripts/` (run with `TG_TOKEN=… TG_CHAT=… TG_UID=… node scripts/e2e-*.mjs`). They forge a valid Telegram login hash (we hold the bot token) instead of using the browser widget.

## Architecture

**Auth & gating** — `proxy.ts` (Next 16 renamed `middleware.ts` → `proxy.ts`) gates every non-public path with a `jose` HS256 session cookie. The cookie's `sub` is the **User row PK**, not the Telegram id (`Post.authorId` is a FK to `User.id`). Route handlers re-derive identity via `currentUser()` (`lib/auth/session.ts`) — request headers are never trusted. Whitelist login: only `ADMIN_TELEGRAM_ID` (bootstrap) or an existing `User` row may sign in; editors are invited at `/settings/users`. For local dev the Telegram Login Widget can't run (Telegram rejects the `localhost` origin), so `/api/auth/dev-login` mints an admin session when `ALLOW_DEV_LOGIN=true` (double-gated: `NODE_ENV!=="production"` AND the flag → 404 in prod). Login verification uses the env `TELEGRAM_BOT_TOKEN`; channel-bound tokens are separate (per-channel).

**Content → publish pipeline** — Tiptap JSON is the canonical source (`Post.contentJson`). Flow: `lib/telegram/payload.ts` `buildSendDescriptor()` (validates limits, picks method by media **count**: `sendMessage`/`sendPhoto`/`sendVideo`/`sendMediaGroup`) → `lib/telegram/publish.ts` `publishPost()` (dispatch) → `lib/posts/settle.ts` `settlePublish()` (status flip + PostLog + channel invalidation). All three are shared by the synchronous publish route, retry, and the cron worker (DRY). Formatting is **`parse_mode: HTML`** via `lib/telegram/html-serializer.ts` (Tiptap → Telegram HTML subset) — there is deliberately **no UTF-16 MessageEntity/offset code**. `lib/telegram/client.ts` is a thin HTTP wrapper with **zero business logic**; all error classification lives once in `lib/telegram/errors.ts` (shared by binding + publish + cron).

**Multi-channel** — `BotConfig` is multi-row (one per bound channel, each with its own AES-encrypted bot token). `Post.channelId` targets a channel; publish/cron/retract/in-place-edit resolve the post's own channel (`decryptToken(post.channel.botTokenEnc)`). Deleting a channel nulls `channelId` on its posts.

**Scheduling** — `POST /api/cron/publish-due-posts` claims due posts with `SELECT … FOR UPDATE SKIP LOCKED` (flip to `SENDING` inside the claim tx), sends each outside the tx with ≥1s spacing, defers on 429 (`retry_after`). It's authed by `x-cron-secret` (no cookie) → must be whitelisted in `proxy.ts` (`/api/cron` is public there). The prod compose runs a sidecar `cron` container that curls it every minute.

**Media** — MinIO is **private**; the browser never reaches it. `/api/media/file?key=` proxies reads (for the editor preview), and publish/edit fetch object bytes from MinIO and send to Telegram as multipart (`attach://`). `lib/media/storage-adapter.ts` is the seam (`MEDIA_STORAGE_DRIVER=s3`; only MinIO implemented).

**In-place edit** — `POST /api/posts/[id]/edit-message` runs `editMessageText` (text) or `editMessageMedia` (single photo/video) so a published message updates **in place** (`message_id` unchanged). Albums (>1 media) and text↔media type swaps aren't editable in place → the route returns a "retract + republish" error.

**i18n** — `next-intl` v4 **non-routing** (locale from `locale` cookie → Accept-Language → default `zh`; `en`/`ru` ready). Messages are imported **statically** in `i18n/request.ts` so the standalone bundler traces them.

**Deployment** — multi-stage Dockerfile emits a `standalone` image. `NEXT_PUBLIC_*` are inlined at **build** time, so they're passed as Docker build args (one image per public domain). `docker-compose.prod.yml` takes an `${IMAGE_REGISTRY}` prefix for Docker-Hub-blocked environments (MinIO/mc stay on `quay.io` because the docker.io mirror is amd64-only).

## Invariants & gotchas (don't relearn these)

- `lib/telegram/client.ts` must stay free of business logic; error mapping stays single-source in `lib/telegram/errors.ts`.
- Session `sub` = **User PK**. Anywhere you compare ownership, use `BigInt(user.sub)` against `Post.authorId` (also a PK), never against `telegramId`.
- `JSON.stringify(BigInt)` throws. Convert at boundaries: `Number(x)` for `message_id`, `String(x)` for ids in JSON responses.
- Prisma `Bytes` returns `Uint8Array<ArrayBufferLike>`; `Blob`/`BodyInit`/Prisma input want `Uint8Array<ArrayBuffer>`. Build with `new Uint8Array(new ArrayBuffer(n)); v.set(src)` and let inference propagate (don't annotate the return as bare `Uint8Array` — it widens). See `lib/crypto.ts`, `lib/media/minio.ts`.
- Updating a relation field on `PostUpdateInput` uses `channel: { connect/disconnect }`, not the scalar `channelId`.
- Postgres **can ADD** enum values (`ALTER TYPE … ADD VALUE`, safe) but **cannot remove** them — leave unused enum variants in place. `prisma migrate dev` is interactive-only and hard-fails non-TTY (piping `y` doesn't help — it checks `isatty`); use `prisma db push` for dev schema tweaks.
- New cookie-less endpoints (e.g. webhooks) must be added to `proxy.ts`'s public list, else they 401 before the route runs.
- i18n messages: add new keys to **all three** `messages/{zh,en,ru}.json` (or accept that `en`/`ru` fall back to `zh`).

## Key locations

- `app/api/` — route handlers: `auth/{login,logout,dev-login}`, `posts` (CRUD) + `posts/[id]/{publish,retry,retract,schedule,edit-message}`, `channels`, `templates`, `media/{upload,file}`, `cron/publish-due-posts`.
- `app/` pages — `login`, `posts` (list + channel/status filter), `posts/[id]/{edit,history}`, `settings/{channels,users}`, `templates`, `stats`.
- `lib/telegram/` — `client`, `payload` (routing+limits), `publish` (dispatch), `html-serializer` (Tiptap→HTML + plain-text length), `errors` (shared map), `constraints`, `config` (login token + channel resolver).
- `lib/posts/settle.ts`, `lib/media/` (adapter + minio), `lib/auth/` (jwt/session/guards/telegram-verify), `lib/crypto.ts` (AES-GCM token), `lib/editor/schema.ts` (Tiptap extensions).
- `prisma/schema.prisma` — `User`, `BotConfig` (channels), `Post`, `PostLog`, `Template`.

## Workflow

Work on a feature branch off `main`; each milestone is a commit, then fast-forward merged to `main` and pushed. Never commit `.env` / `.env.production` (both gitignored); the real bot token stays out of git — verify with `git diff --cached | grep -c <token-id>` before committing.

@AGENTS.md
