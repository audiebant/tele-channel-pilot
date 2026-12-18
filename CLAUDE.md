# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Next.js 16 (App Router, standalone) full-stack admin panel for Telegram channels, plus a **group report pipeline** (chat messages → AI draft → AI image → post). Author rich posts (Tiptap), publish/schedule to one or more channels, manage users/templates/stats. Talks to Telegram via the Bot API; media in MinIO (S3-compatible); state in PostgreSQL. **No Redis, no queue, no third-party auth SaaS** — scheduling and periodic work are per-minute crons hitting HTTP endpoints.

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

**Auth & gating** — `proxy.ts` (Next 16 renamed `middleware.ts` → `proxy.ts`) gates every non-public path with a `jose` HS256 session cookie. The cookie's `sub` is the **User row PK**, not the Telegram id (`Post.authorId` is a FK to `User.id`). Route handlers re-derive identity via `currentUser()` (`lib/auth/session.ts`) — request headers are never trusted.

Two login methods, both mints the same session: (1) Telegram Login Widget — only `ADMIN_TELEGRAM_ID` (bootstrap) or an existing `User` row may sign in; editors are invited at `/settings/users`; (2) **username/password** — `POST /api/auth/password-login` (`lib/auth/password.ts` scrypt, `lib/auth/attempt-limiter.ts` 5 fails/15min per username). `User.telegramId` is nullable: Telegram-only, password-only (`username`+`passwordHash`), and dual accounts coexist. For local dev the Telegram Login Widget can't run (Telegram rejects the `localhost` origin), so `/api/auth/dev-login` mints an admin session when `ALLOW_DEV_LOGIN=true` (double-gated: `NODE_ENV!=="production"` AND the flag → 404 in prod).

**Content → publish pipeline** — Tiptap JSON is the canonical source (`Post.contentJson`). Flow: `lib/telegram/payload.ts` `buildSendDescriptor()` (validates limits, picks method by media **count**: `sendMessage`/`sendPhoto`/`sendVideo`/`sendMediaGroup`) → `lib/telegram/publish.ts` `publishPost()` (dispatch) → `lib/posts/settle.ts` `settlePublish()` (status flip + PostLog + channel invalidation). All three are shared by the synchronous publish route, retry, and the cron worker (DRY); the retry route passes `action: "RETRY"` so the history tells a resend from the first publish, everyone else logs `PUBLISH`. Formatting is **`parse_mode: HTML`** via `lib/telegram/html-serializer.ts` (Tiptap → Telegram HTML subset) — outbound there is deliberately **no UTF-16 MessageEntity/offset code** (the one inbound exception is post import below). `lib/telegram/client.ts` is a thin HTTP wrapper with **zero business logic**; all error classification lives once in `lib/telegram/errors.ts` (shared by binding + publish + cron).

**Group report pipeline** (`lib/group-report/` + `app/api/group-report/` + `app/group-report/`) — a second business domain that **reuses the publish machine without touching it**:
- Collection is decoupled behind `GroupMessageSource` (`sources/`): `manual-import-source` (paste text/JSON) and `telegram-bot-source` (reads the webhook-filled `GroupMessage` pool). The Telegram webhook `POST /api/group-report/webhook/[id]` is the only non-cron public API path (proxy-skipped; self-auths via `X-Telegram-Bot-Api-Secret-Token` === `SourceConfig.secretToken`). `SourceConfig` is a **separate trust domain from `BotConfig`** — reading a group as a member vs. posting to a channel are different identities; zero FKs between them.
- `GroupReport` is an 8-state machine: `IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY → SUBMITTED → PUBLISHED / FAILED` (FAILED from any AI step, retryable per step via the `errorCode` prefix: `AI_*`/`IMAGE_*`/`POST_*`). The three steps live once in `lib/group-report/pipeline.ts` and are driven by BOTH the manual UI routes and the auto driver — one code path.
- AI is an env-driven OpenAI-compatible client (`AI_*`/`IMAGE_*` env; defaults: GLM `glm-5.2` + `glm-image`, whose response URL is a 30-day temp link → bytes are downloaded server-side immediately). Prompts/provider params are **versioned** in `GroupPromptVersion` (save = new version + activate; rollback = activate old row; `/group-report/prompts`).
- **`to-post-adapter.ts` is the ONLY bridge to the publish domain**: one `prisma.post.create({status:"SCHEDULED", …})` inside the caller's transaction, captionDoc republished verbatim (re-validated, never rebuilt — what the operator confirmed is what ships). The existing cron publishes from there. Fire-and-forget is closed by the write-back cron.
- Daily unattended reports: `POST /api/cron/auto-group-reports` slices yesterday's pool per auto-enabled source, claims the day by INSERT (`@@unique([sourceConfigId, periodStart])` IS the Phase-6 dedup), runs the pipeline, and authors as the seeded **system User** (`telegramId = 0` — can never log in).
- The business clock is `APP_TZ` (`lib/time.ts`), never the server's: "yesterday" (`dailyPeriod`), the `generateAt` gate (`isDueAt`), and the transcript's timestamps all read it — prod containers run UTC. The pool read is capped on both ends: `telegram-bot-source` takes the newest `FETCH_MAX` (5000) raw rows; `buildGroupReportContext` keeps the newest `TRANSCRIPT_MAX` (2000), orders chronologically, and opens the transcript with `（共 N 条，仅统计最近 2000 条）` when it dropped any.

**Multi-channel** — `BotConfig` is multi-row (one per bound channel, each with its own AES-encrypted bot token). `Post.channelId` targets a channel; publish/cron/retract/in-place-edit resolve the post's own channel (`decryptToken(post.channel.botTokenEnc)`). Deleting a channel nulls `channelId` on its posts.

**Scheduling / crons** — three self-authed endpoints (`x-cron-secret`, no cookie → whitelisted in `proxy.ts` under `/api/cron`): `publish-due-posts` (claims due posts with `SELECT … FOR UPDATE SKIP LOCKED`, flip to `SENDING` in the claim tx, sends outside the tx with ≥1s spacing, defers on 429), `sync-group-reports` (settles `SUBMITTED` reports from their Post's terminal status — the write-back), and `auto-group-reports` (daily reports; prod cron curls it with `-m 300` because AI calls are minutes-long). The prod compose runs a sidecar `cron` container curling all three every minute.

**Media** — MinIO is **private**; the browser never reaches it. `/api/media/file?key=` proxies reads (for the editor preview), and publish/edit fetch object bytes from MinIO and send to Telegram as multipart (`attach://`). `lib/media/storage-adapter.ts` is the seam (`MEDIA_STORAGE_DRIVER=s3`; only MinIO implemented). Object keys are minted by `lib/media/mint-key.ts` (shared by upload + AI image storage).

**In-place edit** — `POST /api/posts/[id]/edit-message` runs `editMessageText` (text) or `editMessageMedia` (a photo, a video, or each message of an album — caption on the first, an explicit empty caption on the rest) so the published messages update **in place** (`message_id`s unchanged). Telegram can neither change a message's type nor add/remove messages, so media count ≠ `telegramMessageIds.length` → the route returns a "retract + republish" error. Retract is `deleteMessage` per id; whatever Telegram won't delete stays on the row (`RETRACT FAILURE`), so a half-done retract can simply be retried.

**Find & replace** (editor) — `lib/editor/find-replace.ts` is pure JSON→JSON: each textblock is flattened to single characters that carry their marks, so a match may straddle two runs (bold `综` + plain `合`); the replacement wears the marks of the first character it covers, `\n` in the replacement becomes a `hardBreak`, attributes (hrefs) are never touched, and blocks without a match come back by identity. `components/editor/FindReplace.tsx` applies it in ONE `setContent` transaction (a single undo step), opened by the toolbar's **替换** button or Ctrl/Cmd+F inside the editor, pre-filled from the selection. A batch edit of a stored post reuses `replaceText` on `contentJson`.

**Post import** (`lib/posts/claim.ts` + `POST /api/posts/import` + `components/ImportChannelPosts.tsx`) — gives channel posts that predate the panel (or were posted by hand, so have no `Post` row) a local row, which is what makes them editable in place. The Bot API can't read channel history, so the operator **forwards** the post to the publishing bot; a forward carries `forward_origin { chat, message_id }` plus the full content. The route reads that bot's `getUpdates` inbox **for every channel bound to the same token** (`bindingsOfBot` — the inbox belongs to the bot, not to a channel), creates a normal `PUBLISHED` Post per forwarded post (entities → Tiptap via `lib/telegram/message-to-tiptap.ts`; media `getFile` → download ≤20MB → MinIO, so "MediaRef == MinIO object" holds), and **confirms the whole inbox only after processing, and only when nothing is left worth a retry**. Failures come in two classes: *rejected* (unsupported type, >20MB, unbound channel, already exists) is reported and consumed — re-forward after fixing; *retryable* (rate limit, download, storage, DB) keeps the inbox unconfirmed so the next click retries it. A confirmed forward is gone for good: a locally deleted row can't be resurrected. Dedup = a live row in the same channel whose `telegramMessageIds` holds any of the forwarded messages (`hasSome` — a re-forward may carry one part of an album). Publish / edit-message / settle / retract carry no "imported" branch.
- Each claimed post opens its history with an `IMPORT` PostLog row (`errorMessage` = `频道消息 <id>` — the table's de-facto detail column, as `SCHEDULE` stores its time there). That row is **bookkeeping: written after the post has committed and never allowed to undo it** — a failed write leaves the post imported and puts a `note` on that line of the report instead. Rejected / skipped forwards can't be logged (`PostLog` needs a `postId`); the import report is their only record. `DELETE` and `BIND` have no writers on purpose — a deleted post's history page redirects away, so a `DELETE` row would be unreachable — and `LogAction` is add-only (Postgres can't drop enum values).

**i18n** — `next-intl` v4 **non-routing** (locale from `locale` cookie → Accept-Language → default `zh`; `en`/`ru` ready). Messages are imported **statically** in `i18n/request.ts` so the standalone bundler traces them. Pages outside `/login` hardcode Chinese by convention.

**Deployment** — multi-stage Dockerfile emits a `standalone` image. `NEXT_PUBLIC_*` are inlined at **build** time, so they're passed as Docker build args (one image per public domain). `docker-compose.prod.yml` takes an `${IMAGE_REGISTRY}` prefix for Docker-Hub-blocked environments (MinIO/mc stay on `quay.io`).

## Invariants & gotchas (don't relearn these)

- `lib/telegram/client.ts` must stay free of business logic; error mapping stays single-source in `lib/telegram/errors.ts`.
- Telegram's HTML has **no `<br>`** (`Unsupported start tag "br"` — every post with a soft line break used to fail at publish). The whole tag set is `b i u s code pre a span.tg-spoiler`; a `hardBreak` leaves as a plain `\n`, which is what the plain-text length always counted. The serializer test pins the set. The posts preview (`MessagePreview`) renders that same wire HTML, so its container needs `whitespace-pre-wrap` — a browser collapses `\n`, and dropping the class squishes every line break together.
- **Group-report firewall**: nothing under `lib/group-report/`, `app/api/group-report/`, `app/group-report/` may import the send pipeline. Self-check before committing changes there: `grep -rn "telegram/publish\|posts/settle\|telegram/client" lib/group-report/ app/api/group-report/ app/group-report/` — output must be empty (pure `lib/telegram/constraints.ts` / `html-serializer.ts` are the sanctioned exceptions). The existing publish pipeline stays zero-diff.
- Session `sub` = **User PK**. Anywhere you compare ownership, use `BigInt(user.sub)` against `Post.authorId` (also a PK), never against `telegramId`.
- `JSON.stringify(BigInt)` throws. Convert at boundaries: `Number(x)` for `message_id`, `String(x)` for ids in JSON responses.
- Prisma `Bytes` returns `Uint8Array<ArrayBufferLike>`; `Blob`/`BodyInit`/Prisma input want `Uint8Array<ArrayBuffer>`. Build with `new Uint8Array(new ArrayBuffer(n)); v.set(src)` and let inference propagate (don't annotate the return as bare `Uint8Array` — it widens). See `lib/crypto.ts`, `lib/media/minio.ts`.
- Updating a relation field on `PostUpdateInput` uses `channel: { connect/disconnect }`, not the scalar `channelId`.
- Postgres **can ADD** enum values (`ALTER TYPE … ADD VALUE`, safe) but **cannot remove** them — leave unused enum variants in place. `prisma migrate dev` is interactive-only and hard-fails non-TTY (piping `y` doesn't help — it checks `isatty`); use `migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url … --script` to generate migration SQL in non-TTY sessions, then `migrate deploy`.
- Prisma `@updatedAt` is **client-side only** — the DB column has no default. Raw SQL INSERTs into `User`/`Post`/`GroupReport` must set `"updatedAt"` explicitly (or the insert fails NOT NULL).
- New cookie-less endpoints (webhooks, crons, auth) must be added to `proxy.ts`'s public list (`PUBLIC_PATHS` or the prefix skips), else they 401 before the route runs.
- `redirect()` in server actions **throws** `NEXT_REDIRECT` — never place it inside a `.catch()` that swallows, or the redirect silently dies (see `createUser` in `app/settings/users/page.tsx` for the capture-then-branch pattern).
- i18n messages: add new keys to **all three** `messages/{zh,en,ru}.json` (or accept that `en`/`ru` fall back to `zh`).
- **Post import is `getUpdates`-based**: it only works while the publishing bot has **no webhook** (with one, `getUpdates` answers 409 — the group-report bots are separate tokens for exactly this reason). Never "probe" a bot's inbox with a made-up `offset`: any offset confirms every pending update below it.
- A forward does not carry the original's inline buttons, and only text/photo/video posts are importable (albums forwarded whole) — other types are reported as skipped. An in-place edit of an imported post therefore removes any buttons that exist on Telegram. One import per bot at a time (an in-process set — two readers of one inbox would both create rows; a multi-instance deployment would need this moved to the DB). One pass reads **one page** (≤100 updates): a second page's `offset` would confirm the first before it is processed, so the report's `more` tells the operator to click again.
- Postgres composite uniques treat NULLs as distinct — that's why nullable `User.username`/`telegramId`, `GroupMessage.externalId`, and `GroupReport.periodStart` can coexist with unique indexes. Don't "fix" this with sentinel values.
- Saving a post (`PUT /api/posts/[id]`) is **optimistic**: the editor sends the `updatedAt` it last saw, and the save only lands while the row is still there; otherwise **409** with the current `updatedAt`, row untouched. A save **without** `updatedAt` is unconditional on purpose (the e2e scripts rely on it) — a script that PUTs a post still overwrites an open tab's edits without warning. In `EditClient` "dirty" is derived (editor snapshot ≠ last successful save), never a flag: opening a page saves nothing, saves are serialized (each carries the version the previous one left), and a 409 stops the autosave behind a banner (reload / overwrite). Publish/retry/schedule/edit-message save first — always, even with nothing unsaved: the save **is** the version check, so a tab that merely loaded an older version is refused instead of sending content it isn't showing — and after the action they adopt the row's `updatedAt` + status instead of flipping status locally. Known gap: the cron (or any other writer) rewriting the row while a tab is open still trips the banner; that is honest (the status did change) — reload.

- **Tiptap ships no styles, and Tailwind's preflight makes `<a>` inherit the text colour** — linked text was indistinguishable from plain text in the editor until `.tiptap :where(a)` in `app/globals.css` gave it the preview's blue + underline. A link **wraps** its spoiler text (`<a><span class="tg-spoiler">` — Link has priority 1000, so it is the outer mark), and an ancestor's underline is painted under its descendants, hence `a:has(.tg-spoiler)` drops the underline. All editor styling lives in the `Tiptap editor` block of `globals.css`; there are no Tiptap classes to fall back on.

## Key locations

- `app/api/` — route handlers: `auth/{login,logout,dev-login,password-login}`, `posts` (CRUD) + `posts/import` + `posts/[id]/{publish,retry,retract,schedule,edit-message}`, `channels`, `templates`, `media/{upload,file}`, `cron/{publish-due-posts,sync-group-reports,auto-group-reports}`, `group-report/{runs,runs/[id]/{analyze,generate-image,publish},prompts,sources,webhook}`.
- `app/` pages — `login`, `posts` (list + channel/status filter), `posts/[id]/{edit,history}`, `settings/{channels,users}`, `templates`, `stats`, `group-report` (+ `[id]` detail, `sources`, `prompts`).
- `lib/telegram/` — `client`, `payload` (routing+limits), `publish` (dispatch), `html-serializer` (Tiptap→HTML + plain-text length), `message-to-tiptap` (inbound entities → Tiptap; import only), `errors` (shared map), `constraints`, `config`.
- `lib/group-report/` — `pipeline` (shared steps), `to-post-adapter` (the only ACL), `run-state-machine`, `write-back`, `auto-driver`, `prompt-config` + `prompts` (versioned), `analysis-provider` / `image-provider` / `openai-compat`, `sources/` (MessageSource seam + `normalize`), `draft-constraints` (caption build+validate: the ≤1024 limit is enforced at draft time, never at publish).
- `lib/posts/` — `settle.ts`, `claim.ts` (post import).
- `lib/media/` (adapter + minio + mint-key), `lib/auth/` (jwt/session/guards/telegram-verify/password/attempt-limiter), `lib/crypto.ts` (AES-GCM token), `lib/editor/` (`schema.ts` Tiptap extensions, `find-replace.ts` pure find & replace).
- `prisma/schema.prisma` — `User`, `BotConfig` (channels), `Post`, `PostLog`, `Template`, `GroupMessage`, `GroupReport`, `GroupReportImage`, `GroupPromptVersion`, `SourceConfig`.

## Workflow

Work on a feature branch off `main`; each milestone is a commit, then fast-forward merged to `main` and pushed. Never commit `.env` / `.env.production` (both gitignored); the real bot token stays out of git — verify with `git diff --cached | grep -c <token-id>` before committing.

Spec for the group-report domain (phases, invariants, decisions) lives in `docs/specs/group-report/` — treat `design.md` as the authority when extending that domain.

@AGENTS.md
