@AGENTS.md

# Project state — handoff for a fresh session

_Last updated: 2026-10-27._

**MeYouSocial Publisher** (the product, renamed from Publish on 2026-09-22 — since 2026-09-09 **MeYouSocial** is the family brand for this app and its siblings; names live in `src/lib/product.ts`) is a multi-tenant AI content engine: it turns research into content, publishes
it, and measures what happened — for several companies on one install. (It began as CreateUp, a
YouTube research/scripting tool, and absorbed Spark's blog/SEO pipeline. Older docs and some
code comments still say "CreateUp"; the product is MeYouSocial Publisher.)

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4, Prisma 6 + PostgreSQL,
Auth.js v5 (JWT). Hosted on **Railway**; `prisma migrate deploy` runs on boot.

**Full detail lives in `docs/MEYOUSOCIAL-PLAN.md`.** Read that before a big change.

**Current work: the audit plan** `docs/AUDIT-2026-10-25.md` (local, untracked) — its Progress
section says what has shipped and what is next; the verify-before-push recipe is
`.claude/skills/meyousocial` §7. Shipped rules are indexed below and spelled out in
`docs/INVARIANTS.md`.

⚠ **Resuming costs context — read narrowly.** To pick up where the last session left off, read
**only the newest two or three dated entries at the top of §3 (`## 3. NEXT`)** of
`MEYOUSOCIAL-NEXT-SESSION.local.md`; they are newest-first and the current one is usually
10–15 lines. Do **not** read that file whole: it is ~3,650 lines (~68K tokens) and **holds live
credentials** (Railway token, DB connection string, `TOKEN_ENCRYPTION_KEY`, Zernio webhook
secret), which do not belong in a context window. Same for `docs/AUDIT-2026-10-25.md` (~41K
tokens) — read its Progress section, not the file. Go deeper only when the task actually needs it.

## ⚠ Two repos — every push goes to BOTH

```bash
npm run push        # from Bash with a long timeout, or in the background: a watched push takes ~4 min
```

`npm run push` (`scripts/push.mts`, 2026-11-23) waits while Railway is still deploying the last push,
then runs `git push origin main; git push deploy main:main`, then watches the new deploy until Railway
posts its status. ⚠ Don't push by hand within a few minutes of another push: a push that lands while
the previous deploy builds gets one of the two marked "Deployment failed" (cea7f51 on 11-01, 3306b23 on
11-23, 34 s after another session's a0bebb3). It refuses when either remote has commits this checkout
lacks (another session pushed: `git pull --rebase <remote> main` first). `--dry-run` says what it
would do; `--no-watch` returns after the pushes; `--no-wait` skips the wait for a deploy known to be stuck.

`origin` = `igrant9679/MeYouSocial` (canonical). `deploy` = `sgrant5724/spark`, which is what
Railway actually builds from. Push only to `origin` and nothing deploys. The usernames are
embedded in the remote URLs on purpose — Git Credential Manager juggles two accounts and drops
403s without them. On WINAI5 (since 2026-12-07) both remotes push as **igrant9679**, which is a
collaborator with write access on `sgrant5724/spark`: `origin` = `https://igrant9679@github.com/igrant9679/MeYouSocial.git`,
`deploy` = `https://igrant9679@github.com/sgrant5724/spark.git`. A new machine needs the `deploy`
remote added (`git remote add deploy <that URL>`); it is not in a fresh clone.

## How to work here
- Read `AGENTS.md` (above): this is Next.js 16 — check `node_modules/next/dist/docs/` before
  writing framework code; don't trust training-data assumptions.
- **Windows machine.** Node is at `C:\Program Files\nodejs`. In PowerShell, `npx`/`node` may not
  be on PATH — prefix with `$env:Path = "C:\Program Files\nodejs;" + $env:Path` or call
  `node node_modules\typescript\bin\tsc --noEmit` directly. `python`/`python3` and `uv`/`uvx`
  are installed (real Python 3.12.10).
- Before committing: `tsc --noEmit` clean, then `npm run build`. Commit + push only when asked.
- **Never write migration SQL with PowerShell `Out-File`/`>`** — Windows PowerShell 5.1 emits a
  UTF-8 BOM and Postgres fails the migration with `syntax error at or near "﻿"` (cost a failed
  deploy on 2026-07-22; recovery is `prisma migrate resolve --rolled-back <name>` against
  `DATABASE_PUBLIC_URL` of the `Postgres-Qsxl` service, then redeploy). Use
  `[System.IO.File]::WriteAllText(path, $sql, (New-Object System.Text.UTF8Encoding $false))`.
- **Never delete, rename or edit a migration once it has been pushed.** Production has run it, and a fresh database
  needs it to reach the next one; undo a change with a new migration. Deleting `20260818120000_org_description_blocks`
  left empty databases unable to start until 2026-11-21. The replay check runs on a local throwaway Postgres
  (`npx prisma dev`), recipe in `docs/INVARIANTS.md` → "Every migration stays".
- **Commit messages with quotes need `git commit -F <file>`** — a PowerShell 5.1 here-string
  (`@'…'@`) passed to `git commit -m` breaks on double quotes in the body and git reads the
  remainder as a pathspec. Write the message to a scratch file and use `-F`.
- Throwaway probes go in `scripts/_tmp-*.mts`, run with `npx tsx`, and are **deleted after** —
  they otherwise fail `tsc --noEmit` on the next run.
- No billing/credits/payments anywhere in the app (per spec). Access = roles + optional soft limits.

## ⚠ NEVER TRUST `models.list()` ON THE GOOGLE KEY — probe first

Three separate model ids have been advertised by the API and then 404'd when called:

| Advertised | Reality |
| --- | --- |
| `gemini-2.5-pro` / `gemini-2.5-flash` | 404 "no longer available to new users" |
| `imagen-4.0-generate-001` (+ `-ultra`, `-fast`) | 404 "no longer available to new users" |
| `gemini-3.1-flash` | 404 "not found for generateContent" |
| `veo-3.0-generate-001` (the documented id) | 404 "not supported for predictLongRunning" (found 2026-08-03, cost a failed render row + a failure email) |

`MODEL_MAP` in `src/lib/llm/google.ts` routes every gemini id to the `-latest` aliases for this
reason. **Probe a model against the live key before shipping it.** Known-good today:
`gemini-flash-latest` / `gemini-pro-latest` (text + vision), `gemini-3.1-flash-image`
(image output via `generateContent`), `gpt-image-1` (OpenAI images), `gpt-4o-mini` (OpenAI vision),
~~`veo-3.1-fast-generate-preview`~~ — ⚠ **Google SHUT DOWN the Veo 3.1 preview models on 2026-10-22**; video is
`gemini-omni-1.2-flash` through the Interactions API since 2026-11-24 (`lib/video/omni.ts`; PROVEN the same night by
a real render on LSI's key — 4 s, 720×1280 MP4 in ~35 s, stored to Drive; `VIDEO_MODEL` overrides the id).

## ⚠ Mock fallbacks are the #1 source of confusion

Several subsystems degrade to a mock rather than failing. That keeps the app usable without keys,
but it means **bad output can look like real output**. Rules learned the hard way:

- **Default every `USE_MOCK_*` flag to FALSE**, so a key pasted in the admin UI activates the real
  provider with no redeploy. `USE_MOCK_YOUTUBE` and `USE_MOCK_IMAGES` both once defaulted true and
  silently beat a working paid key.
- **A mock must be nameable.** `ImageGenResult.provider` / `VideoRenderResult.provider` carry the
  provider name so the UI can say "this is a placeholder" — and stop saying it once it isn't.
- **Never invent a number.** A blank is not a zero: `value: null` renders as a dash with a reason.
  Outlier ratios are measured or absent. Three separate PRNG-derived "outlier" figures have been
  found and removed.

## Architecture quick map
- **LLM router** `src/lib/llm/` — provider-agnostic `llm.complete()/stream()`. Real providers
  (anthropic, google) are wrapped with a 45s timeout + transparent **fallback to mock** on any
  error. Keys resolved by `src/lib/llm/keys.ts`. ⚠ OpenAI is NOT wired as a text provider — it's
  used for images and vision only.
  ⚠ **`LLMResponse.provider` is stamped by the ROUTER, not the provider** — the fallback is the
  whole point, so the provider you *asked* for is not evidence of who replied, and mock prose is
  fluent. Any surface putting generated text in front of a person must check it. ⚠ A small
  `maxTokens` returns **empty** text from `gemini-2.5-pro`: it is a reasoning model and spends the
  budget before emitting anything — don't cap a probe and conclude the provider is broken.
  ⚠ **The Claude names are a map** (`anthropic.ts` `MODEL_MAP`, on the 5.5 models since 2026-11-17). Those models
  refuse `temperature`, think inside `max_tokens` (the adapter adds 4096 on top of a caller's cap) and take
  `output_config.effort`; a model a provider no longer serves is a 404 the Inbox names (`RefusalKind "model"`).
  ⚠ **Model tiers** (`tiers.ts`, off by default, Settings → Workspace): a BLANK model is resolved to the workspace's
  default and then to the tier of the call's `purpose` (Light / Standard = the default / Best). **Never pass the
  workspace's or platform's default, or a model id you name, as `model`** — end the chain in `?? ""`; the prebuild
  check `scripts/check-model-callers.mts` fails otherwise. DeepSeek (`deepseek.ts`) is Light-only and called only
  for a workspace whose admin allowed it; picking it makes one real test call (`probe.ts`).
- **Settings / multi-tenancy** `src/lib/settings.ts` — resolution is **`WorkspaceSetting` → (shareable keys
  only) the row another workspace shares, `KeyShare` → global `Setting` → env var** (30s cache). Each company brings its own keys; a platform row back-fills
  every workspace, which is usually not what you want. ⚠ **`PLATFORM_MANAGED_KEYS` is the deliberate
  exception** — those skip the workspace layer on read and only `isPlatformOperator` can write them,
  so one shared credential serves every tenant and no stale per-workspace row can shadow it.
  `api_key:youtube` is the only member: the **Data** API key takes the channel as an argument and
  reads public data, so it isn't channel-bound. ⚠ Quota is per **Cloud project**, so sharing pools
  it — one tenant can exhaust another. Never add `youtube_oauth:*` here; that half IS per-channel.
- **Images** `src/lib/images/` — `gpt-image-1` (hand-written REST) or `gemini-3.1-flash-image`
  (via `@google/genai`), chosen by `image:provider` (`auto|mock|openai|google`). Bytes are written
  into StorageProvider so URLs are ours and permanent; dimensions are parsed from the bytes, not
  echoed from the request. A selected real provider that fails **throws** rather than substituting
  a placeholder. **Post** pictures all go through `lib/social/post-image.ts` `renderPostImage` (a style from
  `lib/social/image-styles.ts`, and the branded frame `lib/images/social-frame.ts` typesets over the text-free
  render — the model never draws words); settings under Brand → Post images.
- **Vision** `src/lib/vision.ts` — `fetchReferenceImage()` (YouTube link → `i.ytimg.com`, direct
  image URLs, else null) + `describeImageStyle()`. Used by Thumbnail Studio's Clone so it actually
  looks at the reference instead of guessing from the URL string.
- **Video** `src/lib/video/` — Google **Gemini Omni Flash** (`omni.ts`, `POST /v1beta/interactions`, since 2026-11-24 — Veo's
  previews were shut down 22 Oct 2026; Google's Flow runs on Omni and has no API), `video:provider` (`auto|mock|google`; a
  stored `veo` reads as google). Reference images per board, start/end pictures per scene. The provider returns
  a **bare** Gemini Files URI (never key-appended — that would leak the key through the UI and DB)
  which expires in ~2 days and isn't publicly readable, so `persistRenderOutput` re-fetches it with
  an `x-goog-api-key` header and writes the bytes into StorageProvider; `VideoRender.storedUrl` is
  the durable copy the UI prefers. Proven by real renders (Veo 2026-08-03; Omni 2026-11-24 and an
  Extend 2026-11-25, all stored to Drive); a failed persist leaves `storedUrl` null on purpose so the
  UI warns about expiry. A free-trial workspace renders only the named mock (`onFreeTrial`).
- **Social** `src/lib/zernio/` + `src/lib/social/` — Zernio publishes to 15 networks; one post fans
  out to N `SocialPostTarget`s, each with independent status. Slots are **wall clock** (weekday +
  minute) so 09:00 survives DST; only `social/slots.ts` converts. Since 2026-08-04 also:
  **Campaigns** (named series, own utm_campaign at send), **slot categories** (one matching rule,
  `pickFreeSlot` — own category → general → any, so nothing strands), **evergreen recycling**
  (`social/evergreen.ts`: clones a posted source into free slots after its cooldown; OPT-IN via
  `social:evergreen_fill`, clones carry `recycledFromId` and are never themselves evergreen), an
  **approval workflow** (`social:require_approval`: pending/changes posts can't be sent, scheduled,
  queued or dragged — enforced in publish + the sweep's claim, not just the UI; ⚠ the sweep's
  filter is `OR [null, "approved"]`, never `notIn` — SQL NOT IN drops NULL rows and would silently
  stop every normal post), and **CSV import** (`actions/social-workflow.ts`).
- **Email** `src/lib/unipile/` — ⚠ **Railway blocks outbound SMTP** (587/465/2525 all ETIMEDOUT),
  so a connected mailbox over HTTPS is the only way real mail leaves this host. `src/lib/email/`
  still holds the nodemailer path for installs that can use it. Don't delete unipile.
- **Storage** `src/lib/storage/` — local or Google Drive (`storage:backend`). Drive OAuth scope is
  `drive.file` and must stay (non-sensitive, no Google verification). Served by session-gated
  routes `/uploads/<key>` and `/api/files/<key>` — nothing is public.
- **Motif tone engine** `src/lib/motifs.ts` — the 7 Motifs are versioned DB rows per workspace, not
  hard-coded prompt text. `motifPromptFor()` renders a post's weighted blend. Every new generation
  surface should inject it plus `brandGuardrailBlock()`. Admin UI: `/blog/brand`.
- **Public URL** `src/lib/public-url.ts` — derives the origin from the request host, so **custom
  domains need no env changes**. Auth.js has `trustHost: true`.
- **Hover help** `src/components/HelpTip.tsx` + `src/lib/help-tips.ts` — pure CSS (`group-hover` /
  `group-focus-within`), so it drops into server components with no JS. ⚠ `type="button"` is
  load-bearing (these sit in forms); never nest one in a `<label>` or `<a>`; and inside an
  `overflow-x-auto` strip use a native `title` instead, because overflow clips the bubble.
- **Background jobs** `src/lib/jobs/` — **durable Postgres queue** (`Job` table). Jobs survive a
  redeploy: the worker in `instrumentation.ts` requeues rows left `running` with a stale `claimedAt`
  (a killed container), and `progress()` doubles as the heartbeat that keeps a long job from being
  requeued underneath itself. Claiming is `UPDATE … WHERE state='queued'`, so multi-replica sweeping
  is safe. ⚠ Handlers register as a side effect of importing an action module, so the worker calls
  `registerAllJobs()` explicitly — without it a claimed row finds no handler. ⚠ `JOB_BACKEND=redis`
  is an obsolete alias for `db`: **no Redis queue ever existed**, yet it was set in production and
  read by nothing, so every redeploy silently destroyed queued and running jobs. Redis is for the
  sweep *locks* only.
- **AI assist** `src/lib/assist/fields.ts` (registry) · `src/app/actions/assist.ts` · `src/components/AiAssist.tsx`
  — draft buttons on description fields. The client sends a field **key**, never a prompt, so a
  browser can't spend the workspace's LLM budget on arbitrary instructions. It **proposes** (Use it /
  Discard / Try again) and never overwrites until accepted. ⚠ Accepting assigns through the
  **prototype's value setter** — React's `_valueTracker` swallows an input event it thinks is
  unchanged, so `el.value = …` leaves a *controlled* field's state stale and the next keystroke
  reverts it. ⚠ Model resolution is `channel → workspace → env`, then `resolveUsableModel()`; skipping
  the workspace tier sent a fully-configured workspace to a provider it had no key for and silently
  to the mock. ⚠ It **refuses** rather than drafting from nothing (the company name is not grounding —
  that produced "LSI Media is a company."). Fields that must stay unassisted: expert intake answers,
  voice training samples, and anything that is a list.
- **Key format validation** `src/lib/key-format.ts` — refuses a URL, whitespace, an email or a value
  under 20 chars at save time, plus a wrong prefix where the vendor's format is stable (`sk-ant-`,
  `sk-`, `xai-`, `sk_`, `tvly-`). ⚠ **Google is deliberately exempt**: Gemini keys are documented as
  `AIza`, and the key in live use starts `AQ.` — a real key a strict check would have refused. The
  admin page also flags a *stored* value that fails, since save-time checks can't see old mistakes.
- **Content-size zoom** `src/lib/ui-size.ts` — `zoom` on `<body>` (1 / 1.1 / 1.22). ⚠ Always set
  `--ui-zoom` alongside it: `.min-h-screen` is overridden (unlayered) to `calc(100vh / var(--ui-zoom))`
  so viewport-sized boxes stay one viewport after scaling. Standard size is a genuine no-op.
- **Live sources (Reach)** `src/lib/reach/` — the hosted port of Agent-Reach: `readLink()` (page via Jina → Exa →
  own fetch, Reddit via Exa, GitHub API, YouTube captions via the player API), `webSearch()` (Exa, keyless fallback for
  `lib/search`), `searchSocial()` (public posts on Threads, Quora, HN, Bluesky, LinkedIn, Medium, YouTube, Pinterest —
  post-shaped links only, two searches), `listen()` (what people are discussing, numbered, channels in turns). Every idea
  format listens through ONE pass, `lib/idea-listening.ts` (articles, social, video — evidence on each idea). Ordered backends, one result shape, a health row
  per channel (`ReachHealth`). ⚠ Never add a channel that needs someone's own login/cookies. Its text is outside text:
  `quoteForPrompt` + `QUOTED_MATERIAL_RULE` in prompts, `outside` on assistant tools.
- **Elsie** — one name for the assistant (`src/lib/assistant/`, `components/AssistantDock.tsx` — her pane, floating or at
  the side of the page, cookie `mys_elsie`) and the guided tour (`components/Elsie.tsx`, the header's "Tour" switch).
  Her suggestions are data, not a model call: `src/lib/elsie/suggestions.ts` (the Inbox's decisions + open
  recommendations, per-person dismissals in `ElsieDismissal`), served by `/api/elsie`. File, URL and event names still
  say "assistant". What she knows about the customer is `lib/assistant/customer-brief.ts`: stored rows read back, each
  line marked described / AI draft / measured — ⚠ never a model's summary, never a customer's own words, and it rides
  after the cached prompt. Shown to people on Brand (`/brand#customers`).
- **Left nav** `src/components/LeftRailNav.tsx` — active route via shared `isNavActive()`. Since 2026-12-05 ONE narrow
  rail at every width (88 px since 2026-12-10, 76 before; an icon with its name under it in `text-xs`); nothing folds. ⚠ An entry's explanation is a native
  `title` — the rail scrolls, and a scrolling box clips a CSS bubble drawn outside it.
- **Stages are named by FORMAT** (2026-11-19, the owner's "Name by format"): the rail reads Research · Ideas ·
  **Articles** (`/publish`) · **Social posts** (`/distribute`) · **Video** (`/studio`, only while the studio is shown) ·
  Measure. Drafts / Publish / Distribute are gone as names — `/drafts` redirects to Articles. ⚠ Never name a stage
  after a step again, and never write "Distribute →", "Publish →" or "Drafts →" in copy. The prebuild check
  `scripts/check-retired-names.mts` fails the build on these and every other retired name; a rename that retires a
  name adds a line to its `RETIRED` list in the same commit.
- **What's new** `src/lib/whats-new.ts` — ONE dated list of changes people can see. It feeds the Inbox's "What's new" card
  (per person, 30 days, after they joined, until "Got it"), the "new" mark on the strip of the page it is about (`href`, plus `on`; `npm run eval:whats-new`), the Help's What's new category and Elsie's "What changed
  recently". ⚠ A change people will notice adds its entry there in the same commit, beside the Help and Elsie's knowledge.
- **Stage strip** `src/lib/stages.ts` + `src/components/StageStrip.tsx` — each stage's tabs, as data. Since 2026-11-17
  Settings and Measure are GROUPED (Production too since 2026-12-10, under Video; Social posts was too, until 2026-12-05: it is ONE row again, and a tab marked
  `more` sits under the strip's More menu at every width above a phone — on one, More wears its name, since 2026-12-11): a tab may carry `group`, `stageEntries()` folds the list into the
  first row, and the second row lists the pages of the group you are in. ⚠ Pages kept their names and URLs — a new
  page goes into a group (or stands alone) in `stages.ts` and appears in the strip, Ctrl+K, the Help map and the
  Settings index by itself; never render `group` by hand, and never give a tab a name a stage or group already has.
  ⚠ The strip is `sticky -top-6` (2026-12-08): a sticky box stops at `<main>`'s padding edge (`p-6`), so at `top-0` it
  sat 24 px down and the page showed above it. ⚠ Since 2026-12-10 (the owner's "too small") its tabs are `text-sm` in
  44 px rows and it MEASURES itself into `--strip-h` on `<html>`; a sticky box under it uses the `under-strip` utility
  (`top: calc(var(--strip-h) - 1.5rem)`, globals.css) — never a fixed `top-N`, which breaks the next time the strip changes.
- **Theming** `src/app/globals.css` — light/dark via `data-theme`. Per-hue tokens `--<hue>`,
  `--<hue>-soft`, `--<hue>-on`; dark mode derives soft/on via `color-mix`, so **use the tokens, not
  raw hex** (`scripts/check-type-colors.mts` refuses raw hex and `text-[Npx]` in `.tsx`; the type scale is
  text-micro 10 · 2xs 11 · xs 12 · sm 14 · base 16 · lg 18 · xl 20 · 2xl 24). ⚠ **Text and icons in a hue use
  `--<hue>-on`, never the bare `--<hue>`**, and white on a hue sits on `--accent-strong`: `scripts/check-contrast.mts`
  (prebuild) fails the build when any text pair is under 4.5:1 in light or dark (INVARIANTS "Text people can read"). ⚠ `.btn` / `.card` are **unlayered** and beat Tailwind utilities — a bare `hidden` on a
  `.btn` does nothing; use `!`-marked utilities.
- **Type** (2026-11-03, the owner's call) — one face, **Plus Jakarta Sans** (`--font-sans`; the files are the
  app's own, `src/app/fonts` — never `next/font/google`, a fault there fails the build, `check:image`).
  ⚠ `font-mono` is the app's **display style** for headings, labels, chips and numbers, and is NOT a
  monospace any more (`--font-mono` points at Jakarta). Real code gets IBM Plex Mono through
  `--font-code`: `pre`, `code`, `kbd`, `samp`, `textarea.font-mono` and `.font-code` — use `.font-code` for
  anything that must line up character by character.
- **Shared UI** `SubmitButton`, `MobileNav`, `ChannelSwitcher`, `ValidatedInput`, `DeleteButton`
  (one registry in `src/lib/deletable.ts`, one action, 15 kinds — don't add bespoke delete actions).

## Admin surfaces (Settings → the admin tabs; there is no "Publish Admin" any more)
⚠ **2026-09-20 (audit B1.4): the operator pages kept every `/admin/*` URL and lost their own
nav.** `AdminSubNav` is deleted, `stageFor()` maps `/admin/*` to `/setup`, and the StageStrip
renders them as Settings tabs — gated by an `admin` / `operator` flag decided on the server in
`app/(app)/layout.tsx`. That flag is COSMETIC: `admin/layout.tsx` still does
`requireRole("ADMIN")`, `/admin/workspaces` keeps its own operator check, and the
platform-key gating stays in `actions/api-keys.ts`. `/admin` itself redirects to `/setup/people`.
Don't move the page files — roughly thirty actions `redirect()` to `/admin/*` URLs.

Pages, under Settings' groups since 2026-11-17 (AI & keys · Workspace · People & access): **Keys**
(`/admin/api-keys`: LLM, search, images, video, TTS, storage) · **Usage** (`/admin/usage`, with `/admin/limits`
riding it) · **Workspace** (`/admin/settings`) · **Email** (`/admin/email`) · **Analytics** (`/admin/analytics`) ·
**Jobs** · **API tokens** · **Audit log**. Not tabs, reached from the pages that own them:
`/admin/connections` (from Settings → Connections), `/admin/channels` (Channels rail entry),
`/admin/workspaces` (operator only). All configurable in-app without touching Railway.

## ⚠ Invariants — read `docs/INVARIANTS.md` before changing these areas

These are rules already shipped and verified; breaking one is a regression. The full text
of each lives in `docs/INVARIANTS.md` — read the relevant section before touching that
area, rather than loading all of them into every session.

- Nav invariants after the 2026-09-20 UX audit
- Topics are the spine — 2026-09-21 — design doc "Topics as the spine"
- Socialmonials parity — 2026-10-17 — the team's white-label posting tool, brought in
- Security invariants — 2026-10-25, audit Phase 0 — `docs/AUDIT-2026-10-25.md`
- One actor at a time — 2026-10-26, audit Phase 1, first part
- Times, mail and the engine's failures — 2026-10-27, audit Phase 2, first part
- What reaches people is real, and nobody's edit is undone — 2026-10-27, audit Phase 2, second part
- One set of network rules; the queue keeps its places — 2026-10-27, audit Phase 2, social group
- Every link goes somewhere this person can open — 2026-10-27, audit Phase 2, shell and assistant group
- Ideas get made, and Intel's numbers are real and dated — 2026-10-27, audit Phase 2, ideas group
- Models that can write, limits that hold, keys that stay — 2026-10-28, audit Phase 2, settings group
- The studio writes only what a model wrote, and stops when told — 2026-10-28, audit Phase 2, video studio group
- Reports say only what was measured; a refusing provider is named — 2026-10-28, audit Phase 3, part 1
- Windows end where the data does; rates have honest bases — 2026-10-28, audit Phase 3, part 2a
- The audit, Topics and recommendations tell the truth about time — 2026-10-28, audit Phase 3, part 2b
- Shell copy says what was checked — 2026-10-28, audit Phase 3, part 3a
- Help, dates, outliers and the assistant stay current — 2026-10-28, audit Phase 3, parts 3b and 4
- Speed: no server code in the browser, quiet pollers, warm pages — 2026-10-28, audit Phase 4, part a
- Heavy pages: Engage keeps its lists, the board drops its panels — 2026-10-28, audit Phase 4, part b
- Lint is clean — keep it so — 2026-10-28, audit Phase 4, part c
- The engine checks in; buttons say what happened — 2026-10-28, audit Phase 5, wave 1, part a
- Outliers show their base; Research rows and the header are quieter — 2026-10-28, audit Phase 5, wave 1, part b
- One date style; the sync names what it couldn't match — 2026-10-28, audit Phase 5, wave 1, part c
- Connecting checks it's the right site — 2026-10-28, audit Phase 5, wave 1, part d
- The kill switch is visible; the board can be searched — 2026-10-28, audit Phase 5, wave 2, part a
- Triage many at once; approvals scale and talk — 2026-10-28, audit Phase 5, wave 2, part b
- The queue can be rearranged; the calendar shows everything — 2026-10-28, audit Phase 5, wave 2, part c
- One range for Measure; one shell poll; links are checked at build — 2026-10-28, audit Phase 5, wave 2, part d
- The Inbox can be snoozed and shared out — 2026-10-28, audit Phase 5, wave 2, part e1
- The assistant's proposals are cards with a bound Yes — 2026-10-28, audit Phase 5, wave 2, part e2
- Articles have a real publishing calendar — 2026-10-28, audit Phase 5, wave 2, part e3
- Who did what is visible; admins hear about security changes — 2026-10-28, audit Phase 5, security part 1
- Rate limits and security headers — 2026-10-29, audit Phase 5, security part 2
- API tokens, key history, idle members — 2026-10-29, audit Phase 5, security part 3
- Incident mode; shared accounts wait for the operator — 2026-10-29, audit Phase 5, security part 4
- Stored files have an owner — 2026-10-29, audit Phase 5, security part 5; the operator's back-fill page (Settings → File owners) — 2026-11-24
- Two-factor sign-in — 2026-10-29, audit Phase 5, security part 6
- Every stored secret is on the keyring — 2026-10-31, audit Phase 5, security part 7
- Deleting a workspace keeps it for 30 days — 2026-11-01, audit Phase 5, security part 8
- Who may join, how they sign in, when idle access ends — 2026-11-01, audit Phase 5, security part 9
- Ideas: drafting order, Not yet, stale flags, lane health — 2026-11-01, audit Phase 5, growth part a
- Pause the social queue only; failed sends are told at once — 2026-11-01, audit Phase 5, growth part b
- Polling backs off; long strips fold; the Inbox streams; notices roll up — 2026-11-01, audit Phase 5, growth part c
- Articles: overlap checks, complete structured data, website health — 2026-11-01, audit Phase 5, growth part d
- Recommendations have a lifecycle; CTR and weighted position; the autonomy preview — 2026-11-01, audit Phase 5, growth part e
- Ideas in spreadsheets; people basics; contextual help — 2026-11-01, audit Phase 5, growth part f
- The assistant's run history and conversations — 2026-11-01, audit Phase 5, growth part g
- Discover any format per Topic; post lists on phones; the bundle check — 2026-11-01, audit Phase 5, growth part h
- Saved hashtag sets and snippets — 2026-11-01, audit Phase 5, growth part i
- Connections: needed vs optional, and whose key — 2026-11-01, audit Phase 5, growth part j
- The video studio is read-only for viewers — 2026-11-01, audit Phase 5, growth part k
- Wide report tables become cards on phones — 2026-11-01, audit Phase 5, growth part l
- Each project has an upload checklist; its page is read-only for viewers — 2026-11-01, audit Phase 5, growth part m
- Research reports you can use; generated blocks say who wrote them — 2026-11-01, audit Phase 5, growth part n
- Every report table downloads as CSV — 2026-11-01, audit Phase 5, growth part o
- Viewers get a read-only assistant — 2026-11-01, audit Phase 5, growth part p
- Posting slots follow the data — 2026-11-01, audit Phase 5, growth part q
- The public topic form has controls — 2026-11-01, audit Phase 5, growth part r
- Unfinished channels can be resumed or let go; a dial says who starts one — 2026-11-01, audit Phase 5, growth part s
- Research ideas can take a remixed title — 2026-11-01, audit Phase 5, growth part t
- Topics can be renamed, merged and safely deleted — 2026-11-01, audit Phase 5, growth part u
- The background queue has a page; a job that gives up says so — 2026-11-01, audit Phase 5, growth part v
- A rejection can say why, be undone, and steer discovery — 2026-11-01, audit Phase 5, growth part w
- Notifications open, filter, page and span workspaces — 2026-11-01, audit Phase 5, growth part x
- The sweep says what it will do next — 2026-11-01, audit Phase 5, growth part y
- Articles losing clicks become refresh ideas — 2026-11-01, audit Phase 5, growth part z
- A teleprompter driven by words per minute and the keyboard — 2026-11-01, audit Phase 5, growth part aa
- The Articles list filters, pages and acts in bulk — 2026-11-01, audit Phase 5, growth part ab
- The Sent list shows results; top performers can be reposted or made evergreen — 2026-11-01, audit Phase 5, growth part ac
- The script editor has an outline: sections, retention markers, find and replace — 2026-11-01, audit Phase 5, growth part ad
- Evergreen has controls and a library — 2026-11-01, audit Phase 5, growth part ae
- Duplicate ideas are flagged across formats and can be merged — 2026-11-01, audit Phase 5, growth part af
- Each article has a Performance tab — 2026-11-01, audit Phase 5, growth part ag
- Readability coaching per section — 2026-11-01, audit Phase 5, growth part ah
- Each campaign has its own page — 2026-11-01, audit Phase 5, growth part ai
- Ideas have detail pages — 2026-11-01, audit Phase 5, growth part aj
- Search anomalies reach the Inbox and the digest — 2026-11-01, audit Phase 5, growth part ak
- Social CSV import: template, dry run, timezone and media — 2026-11-01, audit Phase 5, growth part al
- Keywords edit in place and in bulk; ideas from keywords get real titles — 2026-11-01, audit Phase 5, growth part am
- RSS feeds filter by words, take the article's picture, and target default accounts — 2026-11-01, audit Phase 5, growth part an
- Article versions say who made them and can be compared before a restore; colour tokens are checked at build — 2026-11-02, audit Phase 5, growth part ao
- Articles preview their Google result and social cards as the fields are typed — 2026-11-02, audit Phase 5, growth part ap
- Automation shows a week of engine cycles, quiet runs folded and silences marked — 2026-11-02, audit Phase 5, growth part aq
- Dials say who changed them and what they were — 2026-11-02, audit Phase 5, growth part ar
- Posts can be saved as templates and copied to another workspace — 2026-11-02, audit Phase 5, growth part as
- The workspace switcher shows what waits elsewhere and keeps your place — 2026-11-02, audit Phase 5, growth part at; "N need you" there and on the operator console is the Inbox's own number (`inboxNumber` over `getInboxLists`, kept 30 s, forgotten on a switch), never the strip's badges added up — 2026-12-14, the owner's "Yes, fix it" (31 in the menu, 4 in the Inbox)
- Charts mark what happened: publishes, sends, automation changes and notes — 2026-11-02, audit Phase 5, growth part au
- Research suggests Topics for the outliers no Topic covers — 2026-11-02, audit Phase 5, growth part av
- The site's internal links are an inventory: who links to whom, orphans, offers both ways — 2026-11-02, audit Phase 5, growth part aw
- Review comments quote the text, @mention people, and can hold final approval — 2026-11-02, audit Phase 5, growth part ax
- Renders run in the background, show each scene as it goes, and re-render one scene — 2026-11-02, audit Phase 5, growth part ay
- Measure opens on every channel at once, and goals say whether the period is on pace — 2026-11-03, audit Phase 5, growth part az
- Personal settings: say what happened, a zone to read in, an email change that's proven, and deleting yourself — 2026-11-03, audit Phase 5, growth part ba
- Script versions compare like articles, and the editor never writes over a newer text — 2026-11-03, audit Phase 5, growth part bb
- Topics compare side by side, week by week and item by item — 2026-11-03, audit Phase 5, growth part bc
- A new workspace can start from one the operator runs — an allowlist travels, nothing else — 2026-11-03, audit Phase 5, growth part bd
- The operator sees every tenant's health on one page — 2026-11-03, audit Phase 5, growth part be
- The operator can look at a tenant read-only, and the tenant sees it — 2026-11-03, audit Phase 5, growth part bf
- A link-in-bio page lists what was already posted, tagged as its own source — 2026-11-03, audit Phase 5, growth part bg
- The composer previews and counts what will be sent; X is counted the way X counts — 2026-11-03, audit Phase 5, growth part bh
- Discovery learns from approval rates: each Topic's run asks for more or fewer, within bounds — 2026-11-03, audit Phase 5, growth part bi
- Outside text can't drive the assistant, and its safety rules are checked by a script — 2026-11-03, audit Phase 5, growth part bj
- Every AI call names what it was for; tokens per reply; a budget that warns; money only at the operator's prices — 2026-11-03, audit Phase 5, growth part bk
- The assistant's writes can be undone for ten minutes — only by their person, only if untouched since — 2026-11-03, audit Phase 5, growth part bl
- The dock shows each assistant step as it runs, and Stop ends a turn between steps — 2026-11-03, audit Phase 5, growth part bm
- The assistant's prompt is cached, and what scrolls out of its window is summarised, not lost — 2026-11-03, audit Phase 5, growth part bn
- Elsie can be resumed where "Not now" left her — her button still only turns her off and on — 2026-11-03, audit Phase 5, growth part bo
- Phones get bottom tabs, a header with Ask and the bell, and the engine and Elsie in the drawer — 2026-11-03, audit Phase 5, growth part bp
- The app's map in the help and the assistant is built from the rail and the stages, and a check keeps it so — 2026-11-03, audit Phase 5, growth part bq
- Ctrl+K searches pages, content and Help from anywhere, and never offers a page you can't open — 2026-11-03, audit Phase 5, growth part br
- Intel re-reads competitor channels every week by itself, and listing uploads skips a lookup — 2026-11-03, audit Phase 5, growth part bs
- A connected site gets 16 months of search history, pulled in the background — 2026-11-03, audit Phase 5, growth part bt
- Brand is one page for who the company is — each field has one editor — 2026-11-03, audit Phase 5, growth part bu
- A leg that lost access gets Reconnect and retry — and goes again only on evidence of the reconnect — 2026-11-03, audit Phase 5, growth part bv
- Stored is not shown: after a publish the live page's share-card tags are read and checked — 2026-11-03, audit Phase 5, growth part bw
- A project carries its YouTube upload; a Topic counts its own videos before any keyword match — 2026-11-03, audit Phase 5, growth part bx
- The Ideas board scales: 20 cards a column, a paged table, one Topic picker — 2026-11-03, audit Phase 5, growth part by
- What people searched is a 28-day snapshot, replaced whole; keywords rank by it — 2026-11-03, audit Phase 5, growth part bz
- Voice profiles and audience avatars keep versions; re-training applies the model's answer or nothing — 2026-11-03, audit Phase 5, growth part ca
- The visits social brought are a 28-day GA4 snapshot, social rows only, replaced whole — 2026-11-03, audit Phase 5, growth part cb
- Caption Studio: a holiday library dated by rule, past days marked, one caption rewritten at a time — 2026-11-03, audit Phase 5, growth part cc
- Experts are real people linked to Topics; personas never speak; drafted answers wait — 2026-11-03, audit Phase 5, growth part cd
- The article editor inserts images, tables and internal links, takes Markdown, and has shortcuts — 2026-11-03, audit Phase 5, growth part ce
- An article's images can come from the device or Media — cropped to spec, the OG branded — 2026-11-03, audit Phase 5, growth part cf
- An article previews inside a real page of the site, nothing there runs; a route's own CSP is never overwritten — 2026-11-03, audit Phase 5, growth part cg
- A report can be emailed on a schedule — to members only, through the workspace's mailbox, never "sent" when it went nowhere — 2026-11-03, audit Phase 5, growth part ch
- Engage is a team inbox — threads have owners, saved replies, a 24-hour countdown, editors' public replies wait for an admin — 2026-11-03, audit Phase 5, growth part ci
- Videos: captions follow the voice, download as SRT/VTT, burn in on request; each channel has a voice — 2026-11-03, audit Phase 5, growth part cj
- A script's marked shots become Assets on its project; the Film Queue lists what's left to film — 2026-11-03, audit Phase 5, growth part ck
- A long script can be cut into a Short: its own script and a 9:16 storyboard in the pipeline — 2026-11-03, audit Phase 5, growth part cl
- A live article's edits go to its WordPress post after a diff against what the site says now — 2026-11-03, audit Phase 5, growth part cm
- A report can be shared read-only with someone without an account; report PDFs are white-labelled — 2026-11-03, audit Phase 5, growth part cn
- A client can approve or send back a held post through a one-answer link, without an account — 2026-11-03, audit Phase 5, growth part co
- Retiring or merging an article comes with a redirect checklist; a refresh is re-reviewed against the live post — 2026-11-03, audit Phase 5, growth part cp
- A take can be recorded at the teleprompter and lands in Assets on the project — 2026-11-03, audit Phase 5, growth part cq
- Posts carry videos, checked by what Media measured; Post now holds its claim; a form upload may be 64 MB — 2026-11-03, audit Phase 5, growth part cr
- Attached files are read, and can be 2,500 MB — in pieces, never in memory — 2026-11-05, audit Phase 5, growth part cs
- A draft a person parked stays parked — the engine never queues a held post — 2026-11-06, audit SOC-04 / E-SOC-01, growth part ct
- The team's tracker: buttons say what happened, dropdowns keep what was saved, an AI refusal is named — 2026-11-06, growth part cu
- Video costs only at the operator's price, asked before it's spent, metered in seconds — 2026-11-06, audit E-VID-06, growth part cv
- A project's video can go to YouTube — asked first, in pieces, resumable — 2026-11-06, audit E-VID-03, growth part cw
- A thumbnail test rotates on the live video and is scored by YouTube's reach reports — 2026-11-06, audit E-VID-05, growth part cx
- The audit's loose ends: one live job per thing, events once and in order, clips to length, ranges per view — 2026-11-07, audit ENG-22 / SOC-15 / VID-11 / MEA-11 / PRF-02 / SET-04, growth part cy
- One type scale and the theme's colours, checked at build — 2026-11-07, the team tracker's "cluttered colours and fonts", growth part cz
- Live sources (Reach): pages, Reddit, GitHub and YouTube captions feed search, research and ideas — 2026-11-09, the owner's order to integrate Agent-Reach, growth part da
- Public social posts join Reach: Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube, Pinterest — 2026-11-10, the owner's "Yes, add them", growth part db
- Social and video ideas listen too — every idea format is grounded in live discussions — 2026-11-11, the owner's "Yes, do that", growth part dc
- A failed draft says why and never links to a deleted article — 2026-11-13, the owner's 404 from the header pill
- A key can be shared between two workspaces — a pointer, by an admin of both — 2026-11-15, the owner's "build it in Publisher too"
- Elsie is the assistant and the guide — her pane can stay at the side and suggests from data — 2026-11-16, the owner's "Elsie pane", growth part de
- Claude names point at models Anthropic serves; a retired model is named — 2026-11-17, the owner's "Yes, build it", model plan Phase 1
- Model tiers: the kind of job picks the model, a person's choice always wins, DeepSeek is Light-only and opt-in — 2026-11-17, the owner's "Model tiers", growth part df
- The three long strips are grouped: a first row of groups, a second row of the group's pages; one calendar with a switch — 2026-11-17, the owner's "Yes, regroup tabs", growth part dg
- Elsie's customer brief is read from rows, never written by a model — 2026-11-17, the owner's "build the customer brief for Elsie", model plan Phase 4
- Approvals is a Distribute tab — a social post's pages are all in one stage — 2026-11-18, the owner's "Yes, move it"
- A reply that isn't the protocol is never shown to a person — 2026-11-18, the owner's "Yes, fix and push", found testing Elsie as an admin
- Posts and articles share one calendar grid — an article is a read-only mark at its instant — 2026-11-18, the owner's "Yes, build it"
- The tabs say "article", and the Help follows the app — 2026-11-19, the owner's "Yes, tidy up"
- A record from another of your workspaces offers the switch, never a bare 404 — 2026-11-19, the owner's 404 on an LSI draft; every record page the same evening
- The stages are named by format: Articles, Social posts, Video — 2026-11-19, the owner's "Name by format"
- Every migration stays: an empty database replays them all — 2026-11-21, the owner's "Yes, fix the migrations"
- A post previews as posted, suggests its hashtags, and takes a link — 2026-11-21, the owner's "click to preview it so I see exactly what it looks like as posted"; the engine's posts get the same hashtags and a post's page previews too — 2026-11-22
- A retired name stops the build — 2026-11-21, the owner's "The Help check"
- What's new: one dated list, a card on the Inbox until each person says "Got it" — 2026-11-22, the owner's "Yes, build it"
- Text people can read: 4.5:1 in light and dark, checked at build — 2026-11-22, the owner's "Yes, build it"
- One workspace can take another's look, never its identity — 2026-11-22, the owner's Demo Workspace order
- A leg Zernio is still sending is not a failure — 2026-11-23, the owner's "Yes, fix it" (LSI's 19 Nov Instagram leg)
- Post images have a style, and can wear a branded frame Publisher typesets — 2026-11-23, the owner's "Yes, build both"; your own photos get Add frame — 2026-11-24
- Article Social Share: one post per article, when it goes live, as the dial says — 2026-11-23, the owner's "Article Social Share function"
- The app's own posts reach Instagram and Pinterest when a picture is coming, and wait for it — 2026-11-23, the owner's "Yes, build it"
- A send that got no answer is looked up in Zernio's list — and "not there" needs proof — 2026-11-23, the owner's "Yes, build it" (CommunityForce's 23 Oct post)
- AI video is Gemini Omni Flash: Veo's previews are gone; references, start/end pictures, scenes to 15 s — 2026-11-24, the owner's "Yes, do it here" (Google Flow support)
- A finished scene can be extended — continued by Google to 30 s, measured, joined if need be — 2026-11-25, the owner's "continue"
- Scripts on pages run only with the page's nonce — `src/proxy.ts`; a proxy cuts bodies over `proxyClientMaxBodySize` — 2026-11-24, the owner's "Yes, build CSP"
- Posts the engine writes end in whole sentences — rewritten once, else closing sentences dropped, else not stored (`lib/social/fit-post.ts`) — 2026-11-24, the owner's "Fix both"
- The site audit reads one site like a search engine — robots.txt obeyed, every hop vetted, health = pages with no error, page speed on the platform's Google key: `lib/site-audit/`, Measure → Site audit — 2026-12-01, the owner's "Build site audit"
- Ticked posts stay ticked across the Social posts tabs — one set per list in sessionStorage, pruned when a post leaves the list, hidden ticks counted on the bar (`lib/social/ticked-posts.ts`, `RememberTicks`); the editor returns to the list it was opened from (`lib/social/list-back.ts`) — 2026-12-04, the owner's "I lose my selected posts when I switch between the tabs"
- The work comes first: a 76 px rail (icon + name) at every width, Social posts one row of tabs with More (`StageTab.more`), Compose message first with ONE send button (`when` is a hidden input; a new post starts on Add to queue), an article opens on its text, Video folds rare settings — 2026-12-05, the owner's "Roll it out throughout the app"
- Ideas opens on the board: one head line (`IdeasHead` — More, and ONE New idea button whose arrow holds Discover, Generate 10 video ideas and Import), one toolbar line (`SoftGetForm`; chips keep the whole view; several channels' chips appear only once Video or one of them is picked), Stalled / Duplicates chips (`?stalled=1`, `?dup=1`; IDE-05's reasons show with Stalled on), the bulk bar hidden until a tick and floating at the foot — 2026-12-05, the owner's "Ideas board"
- Ideas review: `/ideas/review` (the Review tab; the board's "Review N discovered") shows the Discovered ideas one at a time — list, the idea with Approve / Draft now / Not yet / Reject, its evidence; it owns no data (the board's loader and actions, state in the address: `lib/ideas-review.ts`), "Not yet" writes nothing and is never a snooze, the two draft actions take `back` only from this screen (`reviewReturn`), keys press buttons (`IdeaReviewKeys`) — 2026-12-05, the "Ideas review" mock-up, the owner's "proceed on all the way thru"
- Research is one search with two panes: `/research` searches what is already stored (indexed videos, saved sources, bookmarks — never YouTube or the web; places are chips, `lib/research-search.ts`, the view is the address), a pressed result opens beside the list with ONE primary button, Make an idea (`ideaFromResearchAction` + `sourceId` / `typed` / `back`, `back` only for `/research` via `researchReturn`); an unmeasured figure sorts last; it owns no data — 2026-12-05, the "Research search" mock-up, the owner's "proceed on all the way thru"
- Competitors is one table with ONE Track a channel button: `/channels/[id]/competitors` joins each tracked channel to what Intel read (`lib/competitors-list.ts`: the average is over the LAST read, outliers over read uploads of the last 30 days, a dash with its reason, an unmeasured row sorts last); tracking READS the channel into Intel (`addCompetitorAction`, real YouTube key only; `readCompetitorAction` for a row never read); a YouTube refusal is named, never the error page; `back` only for this page (`competitorsReturn`); it owns no data — 2026-12-05, the "Competitors" mock-up, the owner's "proceed on all the way thru"
- Deep research: the report is the page, its sources in a folding column: `/channels/[id]/research` (the Research strip's Deep research tab) opens on the newest report (`lib/deep-research.ts`: the view is the address — `focus`, `q`, `open=saved`); a report stores the number each source was GIVEN to the model under (`webSources[].n`), and a `[n]` in the text links to that source's row ONLY when every stored entry has its own number (`parseGiven` / `citable` / `linkCitations` — older reports stay plain and say so); the report and its sources are outside text (`MarkdownMessage`, no raw HTML; links http(s) only); ONE primary button — Make N ideas from this report (ticked `pick` indexes, `pickSuggested`, never a title from the browser) while the report still suggests one, else Run deep research; a failed run saves nothing, names why and returns the question; Delete asks first; it owns no data — 2026-12-05, the "Deep research" mock-up, the owner's "proceed on all the way thru"
- The Inbox is one queue: `/inbox` opens on **Needs you** — everything waiting on a person as ONE list, oldest first (`lib/inbox-queue.ts` `buildQueue`: yours, then what a higher role decides, then what moves on by itself), one item open (`components/InboxItem.tsx`) with ONE main button whose words follow the item; the page's one number is `waitingOnYou`; state is the address (`at`, `did`, `only`, `view`), actions take `back` only for `/inbox` (`inboxReturn`) and a refusal is said; keys press buttons (`InboxKeys`: a n u j k; on a post A asks first and a second A within 6 s approves — `data-inbox-confirm`, `secondPress` in `lib/inbox-keys.ts`, the owner's "Yes, add it") — the override ("Override and move it on", was "Advance anyway") and Send it again are never the main button and never on a key; Not now is the snooze; reading-only matter is the second tab, **How things are**; What's new is one folded line; it owns no data; questions are cut and counted by ARTICLE (`pickQuestionArticles`, 12), so the number is the list plus its foot, and the row of buttons stays in sight from `sm` (`sm:sticky sm:-top-6`, `<main>`'s padding) — 2026-12-06, the "Inbox" mock-up, the owner's "Build Inbox"; the last two the owner's "Yes, fix both" after the look at production
- Settings is one list: `/setup` shows 24 settings in five groups, each with what it is set to now, and a box that finds one by any word (`lib/settings-list.ts`, pure; `npm run eval:settings-list`); a small one changes in place under its row (Change, a sentence saying what it will do, Save, then "X is now: Y." with Undo), posting to the action that already owns the key with `back=/setup` + `row` + `was` (`settingsDoneUrl`; `back` only exactly `/setup`), a larger one is a page opened from its row; New ideas / Drafts / Social posts are Off or On because the engine treats assisted and auto alike there; Needs attention above, ONE Pause everything, **Every Settings page** kept at the foot; it owns no data (new writers only `setSocialPerWeekAction`, `renameWorkspaceAction`) — 2026-12-06, the "Settings" mock-up, the owner's "Build Settings"
- Measure is one summary: `/measure` shows four figures against the period before (a dash with its reason; posts and videos against the period's median), ONE chart of the figure picked (weekly bars to 120 days, four-week beyond, 12–26 bars, an unmeasured bar empty with a dash, letters P/S/A/N over bars), and **What worked, and what is slipping** — the best 8 per format, then each slipping article once with its numbers (`lib/measure-summary.ts`, pure; `npm run eval:measure-summary`; reads in `lib/measure-data.ts`, YouTube from the stored audit only); a row's next step is More like this (a title box, `makeMoreLikeThisAction` measures again and makes a Discovered idea whose angle is the numbers) or Make a refresh idea; the view is the address (`show`, `only`, `more`, `goals`, `made` — links leave `made` behind), actions take `back` only for `/measure` (`measureReturn`); goals, By channel and Notes on the chart beside; ONE primary button (Create a report / Open Reports); it owns no data — 2026-12-06, the "Measure" mock-up, the owner's "Build Measure"
- Brand is one page with one Save: `/brand` shows seven groups (Colours and type `#identity`, Logo and footer, Post images, Company, What makes us different `#different` — old `#context` —, Products and services, Documents the writing draws on), each a one-line summary and In place / Missing, opened one at a time; ONE Save changes posts only what changed (`lib/brand-summary.ts`, pure; `npm run eval:brand-summary`; `savePayload` → `saveBrandAction` → `lib/brand-save.ts`, everything checked before one transaction; an editor changes Company only, and a save touching an admin's group is refused whole); beside them the post picture (the real frame with the page's unsaved values, `frameDetails` overrides) and **What the writer is told** — byte for byte the prompt, since `brandContextBlock` and the drafter's company line render through the pure `lib/brand-context-text.ts`; Kept elsewhere, used here links Tone & motifs, Topics, Experts, Keywords, accounts and the app's colour and logo; Save is dispatched in `startTransition` so React's form reset can't drop a chosen file; it owns no data — 2026-12-06, the "Brand" mock-up, the owner's "Build Brand"
- Channels is one list, a channel one page with one Save: `/channels` lists finished channels with "N of 4 in place" (about, voice, audience, memory — `partsInPlace`), a button per missing part, Use this channel, ONE New channel, Unfinished channels folded at the foot; `/channels/[id]` has seven groups (About the channel `#about`, Voice, Audience, Memory, Scripts start from `#defaults`, Thumbnails, Suggestions from viewers `#suggestions` — admin) and ONE Save changes posting only what changed (`lib/channel-summary.ts`, pure; `npm run eval:channel-summary`; `savePayload` → `saveChannelAction` → `lib/channel-save.ts`, checked first, one transaction; "What sets it apart" can never be emptied — a channel without it is a draft); beside them **What the script writer is told**, word for word `systemForOutline`; channel memory reaches every script path (run, stream, builder); the voice is told in plain words, description first, the script's own voice else the default (`lib/voice-brief.ts`, `npm run eval:voice-brief` — every path pasted the stored JSON, whose first 600 characters were the setup's starting settings); the voice and audience tools, Templates and the suggestions queue stay pages; it owns no data — 2026-12-07, the "Channels" and "One channel" mock-ups, the owner's "Build Channels"; Link and retrain retrains the channel's DEFAULT voice and only a trained answer replaces it, kept as a version ("As it was" + the retrain, by who) — a failed retrain leaves a trained voice as it was, never a second default (`lib/voice-retrain.ts`, the `onboarding.voice` job); the channel in use is never an unfinished one (`pickActiveChannel`: the picked finished channel, else the oldest finished, else none — Scripts and Thumbnails then link `/channels#unfinished`) — the owner's "continue" the same day
- Help is one search with the answer beside it, the owner's guide one part at a time: `/help` searches every answer in `lib/help.ts` (`lib/help-search.ts`, pure; `npm run eval:help` — every word in any order and ending, best fit first: the phrase in the question, its words, the tags), groups them by topic and opens ONE beside the list; the view is the address (`q`, `cat`, `a`; typing replaces it, opening pushes); an answer's id is the old `#faq-…` anchor (`answerId`), so old links open and Ctrl+K links to `?a=` — reword an answer, never its question, and an answer moved to another topic lists `movedFrom` so its old links still open it; What's new's notes come after every answer in a search and in Ctrl+K (`notesLast`); What's new is a tab (`?cat=whats-new`); ONE primary Ask Elsie that fills her box and never sends (`assistant:draft`, `AskElsieButton`); Tours Elsie can give (`offeredTours`, the rail from `railFor` shared with the layout; Take it awaits `startTourAction` before `elsie:tour`); `/help/guide?part=<slug>` draws `lib/help-guide.ts` (nine parts, a step's page a role can't open says whose it is; `check-routes` checks every step); they own no data — 2026-12-07, the "Help" and "The owner's guide" mock-ups, the owner's "Build Help"
- Queue · Sent · Drafts is one list: `components/PostList.tsx` draws a head line (ONE New post), one toolbar line (`PostListToolbar`: search, a chip per type with counts that follow the other filters, Filters folding Category / Social profile / Source, the Order), Queue and Sent in weeks (`weekGroup`, the posting time zone), one ⋯ per row (`RowMenu`; `rowMenu` is evaluated against the old icons' conditions — a redesign moves functions, it never adds or removes one), the bulk bar only once something is ticked (`RememberTicks` `bar`, sticky under the strip from md), Drafts saying why a draft can't go out with the scheduling rules (`problemsForPosts` → `problemLine`), the pager Sooner / Later on Queue; the decisions are pure in `lib/social/post-list-view.ts` (`npm run eval:post-list`) — 2026-12-08, the "Queue / Sent / Drafts" mock-up, the owner's "Build Queue, Sent, Drafts"
- The stage strip sits flush with `<main>`'s top (`sticky -top-6`; a sticky box under it uses `under-strip`, the strip's measured `--strip-h` − 24 px, since 2026-12-10), and Help files an answer under what it is about (a moved answer lists `movedFrom`) — 2026-12-08, the owner's "Fix all five" after the look at Queue · Sent · Drafts on production
- Approvals is one review screen: `/social/approvals` lists the held posts (waiting, then sent back; the soonest asked-for time first, `orderHeld`) and opens ONE (`open` in the address, `pickOpen`) with Approve the one primary · For a time… · Request changes · Ask a client (`ApprovalActions`, one panel at a time), drawn as each network shows it (`PostPreviewPane`, split out of the preview dialog) with its comments; deciding opens the next (`nextAfter`); actions take `back` only for `/social/approvals` (`approvalsReturn`, after the Inbox's); `openActions` = the old post card's functions under its conditions (`lib/social/approvals-view.ts`, `npm run eval:approvals`); the bar for ticked posts only once something is ticked; client links made on the post, their record folded at the foot (`ApprovalLinks`); the editor and Duplicate come back to it (`approvals` in `list-back.ts`) — 2026-12-08, the "Approvals" mock-up, the owner's "Build Approvals"
- The Calendar is one screen: `/social/calendar` has ONE line of controls (`CalendarToolbar`: stepper, Month · Week · Agenda, Show, Filters), the drafts with no time in one line above the grid (`draftLine`, Queue all under its old condition), and a post pressed on the grid or the agenda opens beside it (`CalendarPanel`: Move to — the chip's old date box, ticked posts along by the same days and minutes —, Edit, Post now, ⋯ Queue / Cancel / Duplicate / Delete; a held post opens on Approvals); `panelActions` = the old post card's functions under its conditions (`lib/social/calendar-view.ts`, `npm run eval:calendar`); the view is the address (`view`, `at`, `open`, filters; `calendarHref` is also every action's `back` — Queue, Queue all and Submit for approval take one now, `backWithFlash`); the ticked bar floats at the foot — 2026-12-08, the "Calendar" mock-up, the owner's "Build Calendar"
- Engage is one screen: `/social/engage` lists messages, the comments on our posts and reviews as ONE list, newest first (`lib/social/engage-view.ts` `buildRows`; chips All · Messages · Comments on posts · Reviews with counts that follow the network and Assigned to me, `chipCounts`; a Network picker that says what each network lacks, `netOptions`), and the row pressed opens beside it with its reply box — nothing opens by itself, a thread is read live only when opened; the view is the address (`show`, `net`, `mine`, and the old `dm`/`post` + `acct`, new `review`; `engageHref` is also every action's `back`, `engageReturn` accepts only `/social/engage`); `replyMode`, `deleteMode`, `canAssign`, `stateButtons` = the old page's controls under its conditions (`npm run eval:engage`); Set aside closes the item into the folded Set aside group (`asideBack`), and read / set aside end when something newer arrives there (`lib/social/item-state.ts`); a network that can't be read says so, never an empty list (`listNotes`); it owns no data — 2026-12-08, the "Engage" mock-up, the owner's "Build Engage"
- Media is one screen: `/social/media` shows the library as a grid (the newest 120 — `shownNote` says when there are more), ONE primary Add to the library (unfolds the upload, `add=1`; unfolded by itself on an empty library), the picture pressed opens beside it (`open`, looked up on its own when older than the 120) with Name, Description, Save, Use in a new post and Delete; ticks bring a floating bar (`MediaTickBar`, the same GET form to Compose, which takes the first 4); a name that is only the storage address (Compose's `gdrive:…`) is "No name yet" (`nameFor` — the alt text and the delete's notice too); the decisions are pure in `lib/social/media-view.ts` (`npm run eval:media`; `pictureParts` = the old tile's controls by role); actions take `back` only for `/social/media` (`mediaReturn`); it owns no data — 2026-12-09, the "Media" mock-up, the owner's "Build Media"
- Articles is three screens: `/publish` (ONE New article, the steps as tiles, Needs doing with one next step a row, Final approval, Published), `/blog` board or list with one toolbar (the view is the address, `allHref`; ticks bring `TickedBar`), and `/blog/[id]` with the text first and eight folded groups beside it, one open at a time, ONE Save in a sticky head (`SaveBar`; settings join `#article-form` by `form=`; never `form.id` — the form has an input named `id`), heavy parts drawn only for their `?open=`, every old `?tab=` opening what it became (`openFromAddress`); the decisions pure in `lib/articles-view.ts` (`npm run eval:articles`) — 2026-12-09, the "Articles" mock-ups, the owner's "Build Articles"
- Video is two screens: `/studio` lists the scripts in draft from every channel (a Channel picker with two or more, chips All / No words yet / Written, ONE button a row — Open, or Write it — renders running below, ONE New script), and `/scripts/[id]` is one page with the words first (Plan · Script · Shots a switch above them; the outline, the folded chat and versions beside; More holds Cut a Short, Track, Builder mode, Start over…; Publish the one filled button, else Run the agent); `headButtons` = the old header's conditions, every old `?tab=` opens what it became (`viewFromAddress` / `foldFromAddress`); the decisions pure in `lib/video-view.ts` (`npm run eval:video`) — 2026-12-09, the "Video" mock-ups, the owner's "Ok continue"
- Video's tabs are one screen each: Scripts (search, a chip per status, one button a row), the builder (its ten steps a row on top, the step's action filled until done, then Next), Thumbnails (the form beside what was made), Renders (chips, one button a render, ⋯ the rest — `renderControls` = the old row's buttons under the old conditions, `?watch=` opens a cut under its row) and Production as a strip GROUP of nine pages (Board's card button Move to <next>, ⋯ Open the project / Topic / Delete — `cardControls`; New project opens the quick-add, `?add=1`); the decisions pure in `lib/video-tabs-view.ts` (`npm run eval:video-tabs`); a script's spoken length is `spokenWords` (`lib/script-outline.ts`) everywhere — the outline, the editor and the stored `durationSeconds`; the strip's tabs, the Inbox's tabs and the rail's names read at `text-sm` / `text-xs` (rail 88 px) — 2026-12-10, the "Video's tabs" mock-ups, the owner's "Mock up the Video tabs and keep going" and "Both the Top menus and the left Navigation items font look too small"
- A video made here goes into a social post with one press: **Use in a post** on a finished render (its page, ⋯ on Renders) and a finished branded short keeps it in Media (once per file, measured, typed from the bytes) and opens Compose at `?media=<id>`; a multi-scene board posts only its assembled cut (its `storedUrl` is scene 1), never a provider's address or the mock (`lib/video-to-post.ts`, `npm run eval:video-to-post`) — 2026-12-11, the owner's "Yes, build it"
- Sending a post says what each network answered: Post now, Publish now, Retry and Elsie read the post back after `publishSocialPost` and show `sendNotice` (`lib/social/send-notice.ts`, `npm run eval:send-notice`) — never a fixed "Published"; a pending leg is still being sent and one with no answer may have posted, neither is "not posted"; `?flash=` / `?flashErr=` are drawn by the layout's `FlashBanner` only, never by a page as well — 2026-12-12, the owner's "Fix the messages"
- An article's social variant goes out once: the post it becomes carries `externalId` `social-variant:<id>` and the variant's state is read from that post (`lib/social/variant-share.ts`, `npm run eval:variant-share`) — Post now only where `canPost`, a refused one goes again as the same post, no answer is never ready to send, Regenerate keeps what is or may be out — 2026-12-12, the owner's "Yes, fix it"
- An AI app can look up, add and draft; a person decides: `POST /api/mcp` (MCP, both protocol eras; `lib/mcp/`, `npm run eval:mcp`) takes a workspace API token or the token of an app an admin signed in — never a cookie — and runs Elsie's tools through `runTool`; every tool is on ONE list in `lib/mcp/offer.ts` (`LOOK_UPS` · `MAKES` · `KEPT_BACK`, a new one fails the eval until listed); posts are always `pending` / `source: "agent"`; `notUnattended` ones are refused under full autonomy; a call answers in 40 s or says "still working" and the repeat joins it; a tool never runs a page's action — 2026-12-12, the owner's "Yes, build it"
- An AI app signs in (OAuth 2.1, so ChatGPT's own app connects): the app sends a person to `/connect`, an ADMIN picks one workspace and Read only or Read and write, and what they said yes to is an `ApiToken` row with no token of its own (`clientId` set; `lib/mcp/{clients,signin,metadata}.ts`, `npm run eval:mcp-signin`) — the page leads with the SITE the app returns to, never the name it gives; `mysa_` tokens last an hour and open `/api/mcp` only, never `/api/v1`; a code or renewal used twice ends the connection; the addresses an app discovers are in `.well-known` and are on the host it called — 2026-12-12, the owner's "Yes, build it"
- Videos from Producer Studio arrive as posts that wait for approval: `POST /api/v1/social-posts` (write token) fetches the video only from Producer's address (https, no redirects, 60 MB = `VIDEO_BYTES`), keeps it in Media, makes a post to every connected account with `approval: "pending"` always and `source: "producer"`; `SocialPost.externalId` makes a repeat send answer with the same post (`lib/producer-intake.ts`, `npm run eval:producer-intake`) — 2026-12-11, Producer's roadmap step 12
- Producer Studio is told how its videos did: `GET /api/v1/social-posts/results?ids=producer:…` (read token, at most 100, this workspace's posts only), per account the newest reading and the first one a week after posting, an unreported figure null and never 0 (`lib/producer-results.ts`, `npm run eval:producer-results`); a contract with Producer, so add fields, never rename one — 2026-12-14, Producer's roadmap step 19
- Producer sends pictures too, and reads the queue: the same POST takes `pictures` (sizes → Producer addresses) + `kind` instead of `videoUrl`, JPEG/PNG, 8 MB each, 32 at most; each network gets its size or is left out with why (`PICTURE_NETWORKS`, `pictureLegs`); `GET /api/v1/social-posts/queue` (read token) gives what is scheduled and what waits for approval, no account ids or media (`lib/producer-queue.ts`, `npm run eval:producer-queue`) — 2026-12-16, Producer's roadmap step 24
- "Will it publish?" has one answer: `publishStops` (`lib/blog-checks.ts`) — the failing required checks, or under an override only what it can't cover (a [NEEDS SOURCE] marker, no text) — read by `publishCore`, the cycle, every page, notice and preview through `stopsPublishing` / `publishHold` (`lib/blog-gates.ts`); the words are `cantOverrideLine`, `heldLine`, `gateLine`, `overrideCovers` (`lib/articles-view.ts`); never test for a marker beside it — 2026-12-14, the owner's "Yes, fix both" (LSI's article that said "Goes out on Wednesday" and couldn't)
- Every writer is told the date: `lib/prompt-date.ts` (`npm run eval:prompt-date`) — `postDateRule` (today, and the next free slot `likelySendTime` reads without reserving), `todayRule`, `ideaDateRule`, `nowLine` for Elsie; a post is read back (`settleDay` / `wrongDay`): one that says it is a special day that isn't on when it goes out is rewritten once, else not stored; a new prompt that writes for readers carries one of these — 2026-12-14, the owner's "Yes, fix both" (the "It's Giving Tuesday" post of 13 Dec)
- A form field shows its edges: ONE base rule in `globals.css` (`@layer base`; 1 px `--line-2`, 8 px corners, padding, `--bg`; a disabled one `--panel`; `::file-selector-button` a button) gives every input, dropdown and text area its outline, and a field's own utilities win — `border-0` is the one way out, for a field whose box draws the outline, and `scripts/check-fields.mts` (prebuild, `npm run check:fields`) keeps the list of those; never `border-none` or a bare `bg-transparent` on a field — 2026-12-14, the owner's "Make Publisher's form fields visible in light mode"
- The header is one line from 900 px: the engine pill gives way, not the row — `EngineStatus` in the header is `basis-32 grow-[100] max-w-[22rem] min-w-0` (a wrapping line counts it at 8 rem; its sentence truncates); `flex-wrap` stays as the fallback (never `nowrap` / `overflow-hidden`: the avatar and the menus); "+ Channel" from `@6xl`, "Manage channels" from `@min-[100rem]`, the words Search / Tour from `@5xl`, Ctrl K from 84 rem, Resume tour from 90 rem — 2026-12-10, the owner's "Yes, fix the header"
- Articles' Audit, Website and Calendar are one screen each: Audit's chips and a post opened beside the list (Make a rewrite/merge/retire idea opens the next; `back` only via `auditReturn`), Website's five groups one open at a time (`?open=`; `#health`, `#internal-links` kept), the Calendar's article opened beside the month (`?open=`; Give it a day / Take it off = the old chip's date box and ✕); controls = the old pages' conditions (`lib/articles-tabs-view.ts`, `npm run eval:articles-tabs`); WordPress titles decoded (`decodeEntities`) — 2026-12-10, the "Articles' tabs" mock-ups, the owner's "Articles' three tabs"
- Social posts' Overview, Captions, Evergreen and RSS are one screen each: the Overview's figures open their lists and the first fix the role can follow is its ONE filled button (else New post), the next 5 sends; Captions' special days are rows with Pick / Edit (`?edit=`) and an **Add days** menu (`RowMenu text`); Evergreen and RSS open the post or feed pressed beside the list (`open`), Evergreen says why due posts wait (`slotWait`: paused, no slots, no free slot in 7 days), RSS actions return to their feed (`rssBack`); controls = the old pages' conditions (`lib/social/more-tabs-view.ts`, `npm run eval:social-more`) — 2026-12-11, the owner's "Social posts' last four"
- Intel, Bookmarks, Topics, Keywords and Experts are one screen each: Intel one search line (Filters folded) and one list with Videos / Channels chips, a miss offering to index from YouTube; Bookmarks and Topics open the row pressed beside the list (Bookmarks the first by itself); Keywords' ONE filled button is the next step, More the rest, ticked rows bring the bar (boxes join `#kw-bulk` by `form=`; `TickedBar` counts them); Topic and keyword actions return to the same view (`topicsReturn`, `keywordsReturn`); controls = the old pages' conditions (`lib/research-tabs-view.ts`, `npm run eval:research-tabs`) — 2026-12-11, the owner's "start with 1. Research and Ideas remaining tabs"
- Measure's pages are one screen each: Reports, Insights (one section by chip, Recommendations first while any is open, the one pressed beside the list), Article analytics (chips over one table, Record one day and Protect beside it, returning through `analyticsReturn` with `flash` / `flashErr`; snapshot days read in UTC), Social performance (status chips, the post pressed as its card), YouTube audit and Site audit (sections by chip; a finding opens beside the list) and By Topic; controls = the old pages' conditions (`lib/measure-tabs-view.ts`, `npm run eval:measure-tabs`) — 2026-12-11, the owner's "2. Measures"
- Production's pages, Tone & motifs and Settings' pages are one screen each (2026-12-11, "3. Smaller leftovers"): Production's eight pages draw their own head line (ProductionHead deleted; no page gutter, like the board), Writer's Room/Film Queue open the project pressed beside the list, editor-only controls show to editors only; Tone & motifs shows one section by chip (`?show=`, actions land on their own section via `toneDone`); the 23 Settings pages share the head line with one filled button each. Pure in `lib/production-tabs-view.ts` + `lib/tone-view.ts` (`npm run eval:production-tabs`). INVARIANTS: "Production's pages, Tone & motifs and Settings' pages are one screen each".
- What the content earned (roadmap step 1): GA4 key events on the visits that BEGAN on an article (`landings` / `conversions` / `keySessions`; a site that marks none is null, never 0 — `lib/key-events.ts`), each keyword's position per complete week (`KeywordWeek`, `lib/keyword-positions.ts`: Keywords' Week column, Measure's movers, the Inbox when one falls off page one; volumes monthly), every page's Search Console numbers with Google's AI figures (`SearchPage`, `scope: "generativeAi"` in its own try) and the AI assistants' visits (`AiVisit`, `lib/ai-search.ts`), read by the content audit too; `npm run eval:content-earned` — 2026-12-17, the owner's "Approved, start step 1"
- Clients and teams in the loop (roadmap step 2): a client approves an article through a link (`article-approval`; the engine never publishes it while the link is open — `waitingForClient` in `publishCandidates`; Send back holds it in review by the required `client-changes` check; Approve counts only where `articles:client_final` is ticked), notices go to Slack (a pasted webhook, sealed) and Telegram (ONE platform bot, `api_key:telegram` platform-managed; a chat connects only by a spent one-time code at `/api/telegram`) once per event after the bell's dedupe, never a person's own; notice emails open `/notifications/open/<row>`; `npm run eval:team-chats`, `eval:client-article`, `eval:step2-db` (throwaway DB only) — 2026-12-18, the owner's "Start step 2"
- Safe to leave alone (roadmap step 3): the engine publishes articles only inside the publishing hours (`autopilot:publish_hours`, `lib/publish-hours.ts`; unset = 08:00–17:00 where a publish day is set; a person's time always goes), a second writer takes a REFUSED call on the workspace's own keys only (`ai:second_model`, `getOwnSetting` never reads a global row; `lib/llm/second-writer.ts`; the Inbox still names the refusal), and the Made with AI dial sets each network's label through Zernio (`social:made_with_ai`, `aiLabelFields`); `npm run eval:safe-alone`, `eval:step3-db` (throwaway DB only) — 2026-12-18, the owner's "Start step 3"
- Moving between sections keeps your place: Compose and the post editor keep what is being written in the browser (`lib/social/composer-keep.ts`; a sent post is let go unless Compose came back with `?err=`; the editor's changes come back only onto the same `updatedAt`; every field a person changes is composer STATE), no `loading.tsx` under `(app)` — the page stays, faded, while the pressed tab/rail entry is lit (`lib/nav-pending.ts`, `NavPendingVeil`) — and a post's editor lights the tab it came from (`editorTab`); `npm run eval:keep-smooth` — 2026-12-18, the owner's "Yes, fix all three"
- Get found (`lib/get-found.ts`, pure; `npm run eval:get-found`): A. the live page's `<title>` and meta description are read after each publish and weekly against what was sent (`judgeSeoHead`, `lib/live-seo.ts`) — ONE Inbox item, Articles → Website `#live-seo`, an admin's Re-send for all of them; B. weekly URL Inspection per live article (`search:index_status`, `lib/analytics/url-inspection.ts`) — a refusal is "not known", never "not indexed"; `*_UNSPECIFIED` is never a block; Results, Measure's "N of M in Google", the Inbox after 14 days; C. Keywords `#nearly` (positions 8–20 with 20+ appearances, or page one with 50+ and no click), one button a row through `createRefreshIdea`, keywords unseen 8 weeks marked; D. `ga4:site_check` each sync — wrong site / no web stream / thin reach the Inbox, Settings → Analytics `#ga4-site` lists events with leads first, a refused Search Console names the grant — 2026-12-19, the owner's "Approve A to D"
- Get found, part E (`lib/what-to-write.ts`, pure; `npm run eval:what-to-write`; reads in `lib/what-to-write-data.ts`): keyword difficulty (DataForSEO Labs, with every volume refresh; +10 / 0 / −10 in idea scores, never "competition") and "People also ask" (SERP advanced, a person's press, kept on the `Keyword`, ideas from the KEPT list, the outline writer told as outside text) — difficulty from DataForSEO only, the questions from SerpApi first, else DataForSEO (`getQuestionsSource`, 2026-12-21); every lookup counted per UTC month against an admin's cap (`search_data:monthly_cap`, Settings → Keys `#search-data-caps`) — 2026-12-20, the owner's "Approve part E"
- Every network gets a full post (roadmap step 4; `npm run eval:full-post`, `eval:step4-db` on a throwaway DB): a long post goes out as a thread on X, Threads and Bluesky, cut only by `threadFor` (`lib/social/thread.ts`) for the count, the preview, the rules and the send alike; a failed thread always reads as "may have posted" (`legFailure`); YouTube title, Pinterest board / title / link (an admin's usual board per account), a Reel's title in `SocialPostTarget.options`, sent only by `buildPlatformData`; Reddit left out (shut out of Zernio); Engage reads YouTube comments through Zernio and answers ONE comment (`to=`), naming accounts it couldn't read; a script's promotion posts open Compose (`lib/script-promo.ts`), its blog version becomes one article — 2026-12-25, the owner's "Start step 4"
- Articles are read against the brand rules too: a breach is the required check `brand-rules` (`lib/article-brand.ts`, `npm run eval:article-brand`; `lib/article-brand-read.ts`), shown on the article with the rule and the sentence, covered by an admin's override; read by the minute pass, else `readArticleNow` before `publishHold` on every way to publish; no AI answer holds nothing and is in the audit log — 2026-12-30, the owner's five next steps
- Posts are read against the company's own rules, and a claim gets Find a source (`npm run eval:brand-check`, `eval:find-source`, `eval:brand-source-db` on a throwaway DB): `BrandKit.toneGuardrails` parted by `rulesFrom`; a breach waits on Approvals with the rule and the post's own words (`lib/social/brand-hold.ts`: the writers, the minute pass, else the send; `SocialPost.brandCheck`), an admin's yes outranks it (`approvedCheck`, `decided`), a fixed text goes back by itself, no AI answer = sent unread and said in the audit log; Find a source (`lib/find-source.ts`, `BlogCitation.found`) offers a page only with a passage really on it and verifies nothing — 2026-12-26, the owner's "Start brand check" and "give me a way to "find" a source"
- More websites and tools (roadmap step 5; `npm run eval:seo-write`, `eval:api` in prebuild, `eval:step5-db` on a throwaway DB): Rank Math, SEOPress and All in One SEO take their SEO fields at their own addresses after the post (`lib/wp-seo-write.ts`; Rank Math only "took" them, the live page is the proof); `/api/v1/articles` lists, reads and starts a draft that waits for a person; the list at `/api/v1` is `lib/api-catalog.ts` and must match the routes; Settings → Other tools (`lib/outgoing/`) sends a signed notice when an article or post goes out or fails — a new way to publish or settle one calls `tellArticlePublished` / `tellArticleFailed` / `tellPostSettled` — 2026-12-26, the owner's "Start step 5"
- Trial reels on Instagram: a tick on the Instagram card for a post with ONE video (`options.instagram.trial`, sent as Zernio's `trialParams`); one that can't be a trial is refused, since Instagram would post it to followers without an error (`trialProblem`); a leg's format is named by `formatLabel`; whether a file is a video is `videosAmong`, never the key's extension (Drive keys have none) — 2026-12-26, the owner's "Build it"
- Polls (LinkedIn, X), a PDF on LinkedIn, collaborators and tagged people on Instagram: `lib/social/post-extras.ts` (pure, `npm run eval:post-extras`), kept in the leg's `options`; a leg's files are `legFiles(options, files)` — none with a poll, the PDF alone — and with a poll on any leg the post names no files and each other leg names its own; `options.instagram` alone doesn't mean a Trial reel (`?.trial`); a PDF's key comes only from the server (`storeDocument`) — 2026-12-30, the owner's five next steps
- Followers are a LEVEL (`lib/social/follower-growth.ts`, pure, `npm run eval:followers`; `lib/social/followers.ts`; `FollowerReading`, one a day per account): growth is one reading taken from another since the period's start, never a sum, and an account first counted inside the period grew only since then; a network's all-0 answer is no count; Measure's Followers figure, Social performance, the report's `followers` block, Elsie; `npm run eval:followers-db` (throwaway DB only) — 2026-12-28, the owner's "Start follower growth"
- One page for each client: Settings → Clients gives a client ONE standing address, `/c/<token>` (signed under its own key; Make a new link or removal ends it), listing the posts and articles an admin SENT them (ShareLinks with `clientId`, answered at `/a/<token>`, then back) and the reports ticked for them; nothing appears by itself; `ReportSchedule.clients` mails a report to a client with an email only while that report is ticked (`mayReceive`, re-read each send); a client is emailed when something waits, and reminded once, only where an admin ticked it (`notifySince`, `lib/client-notices.ts`, `npm run eval:client-notices`; each link claimed before its email, a failed one never retried) — 2026-12-30; `npm run eval:client-pages`, `eval:client-pages-db` (throwaway DB only) — 2026-12-27, the owner's "Start the one page for each client"
- Zernio's API version 2 sits behind four switches, all on version 1 until the operator moves one (Settings → Connections; `zernio:v2`, `lib/zernio/version.ts`): reading, Engage and connecting, notices, sending; `npm run eval:zernio-v2`, `eval:zernio-v2-db` (throwaway DB only). A new post option goes into `V2_OPTIONS` or version 2 refuses the whole post; a send with no answer is finished on the version it went out on, and looked up by our post id before it is repeated (`SocialPostTarget.sendAttempt`); a workspace listens to one version's notices — 2026-12-26, the owner's "Build all four"
- Production is built from the `Dockerfile` and starts with `npm run start:production` (migrations, seed, app): a start command on Railway runs without a shell and replaces the image's, so never chain with `&&` there; a build sees a service variable only through `ARG`; the health check (`/`) and restart policy are on Railway's dashboard, and `railway.json` is gone for good; `npm run check:image` (prebuild) — 2026-12-14, the owner's "move production off railway.json"
- A setting to change is a small header button like Resume tour (`components/HeaderNudge.tsx`; words from 90 rem, the icon and its title below; the drawer on phones), never a band across every page — bands are for states (paused, incident, support view, trial, hold); first user: the operator's two-factor — 2026-12-11, the owner's "these type of config notices should all be like that"
- The site's SEO plugin is checked, and Squirrly sites get Publisher's helper plugin: the REST index's namespaces say which plugin runs (`lib/wp-seo-detect.ts`, read on every probe, connect and landing Save; `npm run eval:seo-detect`), How articles land warns when the choice differs, and `wordpress/publisher-seo-fields` registers seven `_publisher_seo_*` keys and feeds Squirrly's filters at priority 50 — its zip is `npm run make:wp-helper`, rerun with any change to the plugin; a plugin switch keeps no old field names (`overridesFromForm`) — 2026-12-10, the owner's "Yes, build both" after LSI's "0 of 6 arrived"
- A focus keyword is comma-separated phrases: `kw-title`, `kw-body` and the score's keyword part find ANY one (`focusPhrases` / `phraseFound` in `lib/blog-checks.ts`; a one-phrase keyword reads as before; `npm run eval:blog-checks`) — never compare the raw `focusKeyword` in a check — 2026-12-09, the owner's "Yes, fix it" (LSI's article held in review by a two-phrase keyword)
- The product mark is the P on a coral tile, drawn from ONE file: `lib/brand-mark.ts` feeds `BrandLogo`, `app/icon.tsx`, `app/apple-icon.tsx`, and `npm run make:icons` (favicon.ico + `public/brand/publisher-mark.*`) — change it there and rerun the script in the same commit; signed in, the rail's top is always this mark and a workspace's own logo sits beside its name in the header — 2026-12-09, the owner's logo files and "Feel free to make any changes to the logo even color changes"
- The window never scrolls: `<main>` is `relative`, so an absolutely placed box in a page (`sr-only` inputs) can't escape its scrolling and stretch the document — 2026-12-04, the owner's "The screen scrolling isn't working properly"
- One mailbox can send every workspace's notification email: `email:platform_sender` (operator, Settings → Email), read by `notificationSender` in `lib/unipile/accounts.ts` — 2026-11-30, the owner's "used for notifications for all workspaces"; since 2026-12-05 it can serve only the workspaces ticked (`workspaceIds`, `platformServes`), the rest as if unset
- OpenRouter writes too: `openrouter:<id>` models, own key → share → the platform's shared key (operator pastes; never read it); pickers offer only structured-capable models; a platform default for workspaces with no model or key of their own; OpenRouter's reported cost in `UsageLog.costMicros` — 2026-11-27, the owner's OpenRouter decisions
- A paying member's workspace runs on its own AI keys (`lib/own-key.ts`, `needsOwnKey`: an active `MembershipGrant` with access "workspace" and no `trialEndsAt`): `getApiKey` gives it only its own or a shared key (YouTube excepted), and with none the routers throw `OwnKeyNeededError`, never the mock — neither a pause nor a hold, so publishing, queueing and sending go on; the engine's writing steps and the jobs on `WAITS_FOR_OWN_KEY` (`lib/jobs`) wait — a new job that writes with AI goes on that list, and a button that queues one asks `ownKeyStop` first; `npm run eval:own-key` (throwaway DB only) — 2026-12-29, the owner's "Build it"
- A signed-up workspace makes at most so many web searches a month on the platform's Tavily, Serper or Exa key (`lib/search-allowance.ts`; the operator's number on Settings → Sign-ups, 500 unless changed): counted before each is sent (`takeSearch`), then the free search answers, never the placeholder; its own or a shared key comes first and isn't counted, and the operator's own workspaces aren't either; `npm run eval:search-allowance` (throwaway DB only) — 2026-12-30, the owner's five next steps
- A signed-up workspace gets a first-day list at the top of its admins' Inbox (`lib/first-day.ts`, `npm run eval:first-day`): each step ticked by what the workspace has, never by a press; hidden per person (`start:first-day` in `ElsieDismissal`) — 2026-12-30, the owner's "Yes"
- A workspace signs up two ways: a free trial in Publisher (`/signup`, Settings → New workspace; OFF until the operator sets days on Settings → Sign-ups, 14 suggested), a meyousocial.com membership (`POST /api/membership/events`, signed; contract `docs/WEBSITE-SIGNUP-INTEGRATION.md`); a trial that ends or runs out, or a lapsed membership, HOLDS the workspace (`lib/workspace-hold.ts`; its tokens and signed-in apps are turned away too: `/api/v1` 423, `/api/mcp` 403) — `isGloballyPaused` includes holds, `isPauseSwitchOn` is the switch alone — 2026-11-26, the owner's "sign up a new workspace from the website and from within the app itself"
- A signed-up workspace can be emailed before it stops (`lib/member-notices.ts`, `npm run eval:member-notices`, `eval:member-notices-db` on a throwaway DB): OFF until the operator turns it on (Settings → Sign-ups, `signup:member_notices_since`; it writes to people outside the team); a few days before a trial ends, at 80% of its allowance, when paused, and one reminder to a member who hasn't joined; each once by a `MemberNotice` row made before the email, a pause older than the switch is never written about — 2026-12-30, the owner's "proceed"
- Articles, ideas, posts and captions are written in the workspace's language (`Workspace.defaultLanguage`, Settings → Workspace; `lib/writing-language.ts`, `npm run eval:writing-language`, `eval:writing-language-db` on a throwaway DB): ONE seam, the AI router, tells every job whose purpose is marked in `FOR_READERS` — a new purpose is placed there, no call site names a language, English adds nothing; a text that exists keeps its own language; scripts follow the channel's; reading ease and passive voice are read in English only (`looksEnglish`), words are counted by `countWords` and addresses made by `slugOf` — 2026-12-30, the owner's "proceed"
- An article can be made in another language: the **Another language** card on its page starts the `blog.translate` job (`lib/translate-article.ts`; pure half `lib/translate-text.ts`, `npm run eval:translate`, `eval:translate-db` on a throwaway DB), which writes a NEW article (`language`, `translationOfId` = the first one, one per language) that stays in `drafting` until a person sends it to review; all or nothing — a piece that lost a tag, an address or a [NEEDS SOURCE] marker is asked for once more, then nothing is made — 2026-12-30, the owner's "proceed"
- An article's email to subscribers: the **Email to subscribers** card writes subject lines, a preview line and a short email on a person's press, kept in `BlogPost.newsletter`, edited there and copied into the company's own email tool once the article is live (`lib/newsletter-text.ts` pure, `npm run eval:newsletter`; `lib/newsletter.ts`, `eval:newsletter-db` on a throwaway DB); Publisher never sends it, the link is added in code, and a write never moves the article's `updatedAt`; the visits email brought are GA4's email rows, a 28-day snapshot replaced whole (`lib/email-visits.ts`, `npm run eval:email-visits`; Results and the card), every email's and never "this email's" — 2026-12-30, the owner's "What's the next enhancement? Choose it yourself and build it"
- What a post's picture shows is kept with the stored file (`StoredObject.altText`) and sent with it as alt text: a box per picture in Compose and the editor (`components/PictureWords.tsx`), **Describe it** on a press only (`lib/social/picture-words.ts` pure, `npm run eval:picture-words`; `picture-words-data.ts`, `eval:picture-words-db` on a throwaway DB); slides and a frame's headline fill it themselves; the brand check, the preview and a client's approval page read it through `withPictures` / `wordsOf`; only the workspace that owns a file can describe it — 2026-12-31, the owner's "Read what you've done so far as a careful reviewer would"
- Slides to swipe from an article: the **Slides to swipe** card writes 3 to 10 slides on a person's press (`lib/slides-text.ts` pure, `npm run eval:slides`; `lib/slides.ts`, `eval:slides-db` on a throwaway DB), kept in `BlogPost.slides`, drawn by us in the brand's colours (`lib/images/slides.ts`), never by an image model; **Make a draft post** makes one held draft per set of slides (`externalId` `slides:<article>:<hash>`), the PDF on LinkedIn and pictures elsewhere (`slideLegs` over `PICTURE_NETWORKS`), left-out networks named; only the article's backed words reach the writer; letters the server's font lacks are refused; more than 4 pictures on X or Bluesky is a `legProblem` — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- An article's questions can go to someone without an account (`lib/ask-expert.ts` pure, `npm run eval:ask-expert`; `lib/ask-expert-data.ts`, `eval:ask-expert-db` on a throwaway DB): an admin makes a link (`ShareLink` kind `article-questions`, page `/q/<token>`) and sends it themselves; the person sees the title and the questions, never the article or the notes on it; the answers wait in `BlogFinding.suggested` and in the question's boxes under their name, read by no writer until an editor saves them, and unchanged words are banked as that person's (`saidBy`) — 2026-12-30, the owner's "How could this be better for the people who use it?"
- One link can cover several articles, for the questions (`/q/<token>`) and the website hand-off (`/w/<token>`): each article keeps its own `ShareLink`, those made together share `groupId`, the first one's id, whose address is the one to send and must keep opening the rest after its own article is done (`lib/link-group.ts` pure, `npm run eval:link-group`; `lib/link-group-data.ts`, `eval:link-group-db` on a throwaway DB); nothing is ticked by itself — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- An article's questions are looked up in the company's own pages on an editor's press (`lib/find-answers.ts` pure, `npm run eval:find-answers`; `lib/find-answers-run.ts`, `eval:find-answers-db` on a throwaway DB): its website, Brand's documents and products and its experts' earlier answers, never an article Publisher published; a box gets the source's exact words with the source named, kept in `BlogFinding.suggested` as `found`, and nothing is saved until a person does; found words are never a person's answer (`answeredBy`) — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- What nobody can back comes out of the article: **Nobody can back this up** under an open question or an unverified claim (`lib/take-out.ts` pure, `npm run eval:take-out`; `lib/take-out-run.ts`, `eval:take-out-db` on a throwaway DB) shows every place that rests on it, title and search texts too, struck out; a second press takes out exactly what was shown, keeps a version and closes the item; it only takes away, never a new figure, link or rewrite, and a heading, title or search text that is only the claim gets new words OFFERED in a box, put in only as a person sends them (`Left.then` / `put`, `reworded`); Dismiss and Drop leave the sentence and say so; of equal cells only the one shown is changed (`Edit.only`) — 2026-12-31, the owner's "Fix what you find, then take the next step"
- A fresh article draft is read for made-up claims before it is kept (`lib/draft-claims.ts` pure, `npm run eval:draft-claims`; `lib/draft-claims-run.ts`, `eval:draft-claims-db` on a throwaway DB): a figure, study, quotation or client story nobody gave the writer is marked [NEEDS SOURCE], or taken out when only the company could know it (listed in Review; the raw draft is a version); what Brand and the experts say counts as given; no AI answer = all marked, nothing taken out; never run it on a stored article; a post the engine writes is rewritten once without it, else not stored (`settleInvented`) — 2026-12-31, the owner's "choose the improvement that is worth most and make it"
- A notice closes itself once its matter is settled (`lib/notice-settle.ts` pure, `npm run eval:notice-settle`; `lib/notice-settle-run.ts`, `eval:notice-settle-db` on a throwaway DB): the post was approved, the article published, the claim sourced, the same said again; `Notification.settled` keeps the reason and nothing is deleted; news (comments, decisions, security) waits for the person; a new kind that asks for something gets its rule there; the red "N elsewhere" is what needs the person, never unread notices with it — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- A search description is whole, never cut at a number of characters: `settleDescription` / `settleTitle` (`lib/search-text.ts` pure, `npm run eval:search-text`), asked for once more when it is too long; the stored ones that break off are listed on Articles and under an article's Search (`lib/broken-descriptions.ts`, `eval:search-text-db` on a throwaway DB), changed only by a press; `generateSeoMetaCore` never changes a live article's slug — 2026-12-31, the owner's "choose the improvement that is worth most and make it"
- Articles that state a figure, a study or a client story with no source are listed, never changed: **Statements with no source** on Articles and in an article's Review (`unsourcedIn` in `lib/draft-claims.ts`, `lib/unsourced.ts`, `npm run eval:unsourced-db` on a throwaway DB), no AI; a person says "It needs a source" (a claim) or "It's fine" (never listed again); a new way to drop a claim writes `fineClaims`, or the sentence comes back; the title and search texts are listed when only they state it (`unsourcedFields`); what is listed is left out of every post, post idea and email written from the article (`backedBody` and `backedTitle`, `lib/unsourced.ts` — never read `body` for those) — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- A video script lists what it states and nobody gave its writer (`lib/script-claims.ts` pure, `npm run eval:script-claims`; `lib/script-claims-run.ts`, `eval:script-claims-db` on a throwaway DB): read from the words at each opening, no AI; the title and outline vouch for nothing; a person says "It's fine" or "Say it without this" (one sentence, read back, a version kept); everything written FROM a script reads `backedScript`, never `body`; video ideas, remixed titles and the builder's titles and hooks that state a made-up figure are not kept — 2026-12-31, the owner's "What's next?"
- An open idea whose title or reason states a figure, study or result nobody has a source for is marked: the board's **No source** chip (`?bare=1`), Review and the idea's page (`lib/idea-claims.ts` pure, `npm run eval:idea-claims`; `lib/idea-claims-run.ts`, `eval:idea-claims-db` on a throwaway DB); it only points, never hides, blocks or rejects; a person presses "Say it without this" (one short AI call, read back), "It's fine" or types new words; ideas a person typed are not read; discovery keeps no article or post idea with a made-up title (`keptIdea`) — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- Brand finds the company's figures on its own website: **Find figures on our website** in What makes us different (`lib/site-facts.ts` pure, `npm run eval:site-facts`; `lib/site-facts-run.ts`, `eval:site-facts-db` on a throwaway DB; `POST /api/brand/site-facts`, admin) offers what up to 12 own pages state, the page's words whole and unchanged, no AI; exact figures are left out as a product screen's sample data unless the sentence is about the company; a person adds each and Save keeps it — 2026-12-31, the owner's "How could this be better for the people who use it?"
- A finished article no website connection can publish waits in the Inbox (**For your website**), and an admin can send it to whoever runs the site (`lib/web-handoff.ts` pure, `npm run eval:web-handoff`; `lib/web-handoff-data.ts`, `eval:web-handoff-db` on a throwaway DB): a `ShareLink` of kind `article-handoff`, page `/w/<token>`, no account, with the text, the Google texts and the picture to copy; they say where it went live (`ShareLink.answerNote`), which publishes NOTHING — an admin checks the page and presses Mark as published; the file is made in one place (`lib/article-file.ts`) — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- An article's day when a person puts it on the website is a reminder, never "publishes" (`handDay`, `daySet`, `openFor` in `lib/web-handoff.ts` pure, `npm run eval:web-handoff`; `tellDaysThatCame` and `handArticle` in `lib/web-handoff-data.ts`, `eval:web-handoff-db` on a throwaway DB): the admins are told once when it comes; a day taken off by an edit is kept in the audit row and offered again (`lostDay`, `lib/blog-gates.ts`), never put back by itself; a new way to set `scheduledAt` asks `handArticle` and says `daySet` — 2026-12-31, the owner's "choose the improvement that is worth most and make it"
- Publisher finds a hand-placed article on the company's own website (`lib/seen-live.ts` pure, `npm run eval:seen-live`; `lib/seen-live-run.ts`, `eval:seen-live-db` on a throwaway DB): every three hours while one waits under For your website, or on **Look on our website**; at least 70% of its own sentences must stand on the page (all of them for a new version), never the name alone; it fills in the address and names the first sentence that differs, and an admin still checks and presses Mark as published; kept in the `site:seen_live` row by the text it compared, a person's answer through the link comes first, only the company's own site is read; a page that gave no answer isn't gone, a new version isn't there while the page still says what it took out (`staleOn`), and an editor's find is told to the admins (`lookNow`) — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- The post writer reads the company's own feed (`lib/social/feed-memory.ts` pure, `npm run eval:feed-memory`; `lib/social/feed-memory-data.ts`, `eval:feed-memory-db` on a throwaway DB): every writer of posts and post ideas is told the 12 latest posts and up to 3 that did well (twice the median and 5 engagements, of 12+ measured), a post repeating a recent one's words is written once more (`settleRepeats`), nearly the same twice is not stored; an example shows how, never what — it is no source; Social performance `#examples` lists them, Leave it out takes one out — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- An approved idea whose post or article couldn't be used rests, then stops (`lib/idea-tries.ts` pure, `npm run eval:idea-tries`; `lib/idea-tries-run.ts`, `eval:idea-tries-db` on a throwaway DB): each failed try is an audit row with its reason (`UNUSABLE`), the engine waits 1 day, then 3, then leaves it to a person, and the ideas behind it get their turn; new words, a fresh approval or "It's fine" start it again, Draft now always works; the card, the Stalled chip, the idea's page and its history say why; no answer from the AI is never held against an idea; discovery that kept nothing isn't repeated for a day (`dryCells`, `articlesToAsk`) — 2026-12-31, the owner's "Read what you've done so far as a careful reviewer would"
- A caption that states a figure, study or customer result nobody gave the AI stays in its Caption Studio batch until a person ticks "It's true, keep it", changes it or has it rewritten (`lib/caption-studio/claims.ts` pure, `npm run eval:caption-claims`; `flagBatch` in `generate.ts`, `eval:caption-claims-db` on a throwaway DB); what a person types is theirs, never asked about; every draft button (`draftFieldAction`, `adds`) and Tailor per network (`added`) name such sentences beside the proposal and hold nothing — a made-up figure accepted into Brand would count as a fact from then on — 2026-12-31, the owner's "What's next?"
- An approved idea says its place in line and about which day the engine writes it (`lib/idea-turns.ts` pure, `npm run eval:idea-turns`; `lib/idea-turns-run.ts`, `eval:idea-turns-db` on a throwaway DB): waiting for the weekly number is the engine's pace (`Blocker.pace`), never "stalled" and never an Inbox warning — ask `isHeld`, not whether a blocker exists; what can't be written as it stands (`ideaStops`: a site change, a refresh of a protected, retired or unlinked article, or of one in review) is passed over by everything that takes ideas in turn; the Inbox speaks up only for `stuckIdeas`; the social line's order is `SOCIAL_LINE` / `SOCIAL_ORDER`, read by the writer too; what waits in Engage is worded by `repliesWaiting`, where only a Facebook or Instagram MESSAGE has the 24-hour limit — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- A direct message is a notice at once, and a Facebook or Instagram one nobody has answered gets one last call before its 24 hours are over (`lib/social/message-notices.ts` pure, `npm run eval:message-notices`; `lib/social/message-notices-run.ts`, `eval:message-notices-db` on a throwaway DB): kind `message`, sent from `recordInbox` to whoever has the thread, else every editor and admin; one unread notice per person and thread; three hours before the end, or 17:00 when that falls at night; no email by default, never to Slack or Telegram; a reply in Engage marks the arrivals seen (`markAnswered`), which closes the notice; a comment under one of our posts (`post_comment`: one notice per post, counted; no alert by default) and a review (`customer_review`: alerts) are told the same way, with no last call; reviews are also looked for hourly (`lib/social/review-watch.ts`) — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- A pressed button that asks an AI ends with a sentence: what it made, or why it made nothing (`pressSays`, `noAnswerSays`, `PAUSED_SAYS` in `lib/press-says.ts`; `npm run eval:press-says` reads every action); a form that refuses typed words answers too, never `.success) return;`; an action asks `aiStop` / `stopWithoutAi` before it stores, looks up or asks anything (paused, on hold or no key of its own ends in a sentence, never the error page); an answer to a question settled meanwhile goes to the Experts profile (`late`); a WordPress connection is stored only when its test passes; never a bare `return;` once the AI was asked or because everything is paused, a picture or voice that fails is caught and said, and the stand-in's text is never kept; a rewritten section keeps its pictures (`keepFromSection`, `lib/richtext.ts`) and title ideas read `backedBody` — 2026-12-31, the owner's "Read what you've done so far as a careful reviewer would"
- What is typed and not saved stays in this browser tab (`lib/typed-keep.ts` pure, `npm run eval:typed-keep`): an uncontrolled form says `data-keep="<what>:<its id>"` (`components/TypedKeeper.tsx`, one per shell, before the page), a page with one draft and one Save calls `useKeptDraft` (Brand, a channel); saved words never come back, older words never go over what somebody saved since, another person signing in gets none; a new page with a large text box says `data-keep` or stands on the eval's list with its reason; never on a form with a password or key; ⚠ never change the address while a press runs, or Next throws its answer away (`lib/press-pending.ts`) — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- A reply being written in Engage is kept in the browser tab until it is sent, and a refused one comes back into the box, still answering the same comment (`lib/social/reply-keep.ts` pure, `npm run eval:engage`); words that went out never come back; every `InboxReply` names `keepAs` and `outcome` — 2026-12-31, the owner's "Look for bugs, rough edges and missing cases in what you built lately, and fix them"
- The Inbox lists what waits in every workspace: a third tab, **All workspaces** (`/inbox?view=all`, for someone in two or more; `lib/inbox-everywhere.ts` pure, `npm run eval:inbox-everywhere`), counts nothing of its own (`buildQueue` + `waitingOnYou` per workspace), never reads one that is on hold or asks for two-factor the person lacks (the doors of `requireMembership`), and a row switches there and opens the item; the red "N elsewhere" opens it — 2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it"
- Engage says what is really there: a new comment moves its post up with its words, a list that couldn't be read is never an empty one, marks go up to when the page was drawn (`drawnAt`), and a waiting reply whose words changed can't be approved (`changedSince`) — 2026-12-31, the owner's "Look for bugs, rough edges and missing cases"
- A workspace can lend a connected social account to another one of the same company (`lib/social/account-shares.ts`, `npm run eval:account-shares-db` on a throwaway DB): a `ZernioAccount` row with `sharedFromId`, a pointer, started only by an admin of both and ended from either side; a post goes out through the LENDER's Zernio connection, looked up at every send (`routesFor`, `SocialPostTarget.sentVia`); what reads, answers or deletes at a network uses `OWN`, what picks accounts without a person uses `PICKABLE` (a borrowed one only if an admin ticked it) — 2026-12-31, the owner's "I also want to be able to share Connected accounts and other settings"
- Two workspaces on one shared account keep clear of each other (`lib/social/next-door.ts` pure, `npm run eval:next-door`; `lib/social/next-door-data.ts`, in `eval:account-shares-db`): each calendar shows the other's scheduled posts there, read-only, the words only to members of both; every slot is taken through `claimFree` with `near`, an hour away unless that is over a week later; a time a person picks stands, and Compose and the calendar's panel say when it is close — 2026-12-31, the owner's "Fix what you find, then take the next step"
- A workspace can use another one's settings, of the same company (`lib/settings-groups.ts` pure, the allowlist; `lib/settings-shares.ts`, `npm run eval:settings-shares-db` on a throwaway DB): five groups as `KeyShare` rows `settings:<group>`, pointers, started only by an admin of both and ended from either side; while it lasts the GIVER's choice counts over the own one, which is kept and comes back; `getSetting` does it, the Tone guardrails through `houseRules` (`lib/house-rules.ts` — never read `BrandKit.toneGuardrails` elsewhere); an action that writes such a key asks `heldLine` first, and its page draws `HeldNote` in place of the control — 2026-12-31, the owner's "I also want to be able to share Connected accounts and other settings"
- Engage reads only the workspace's own accounts, also when several workspaces use one Zernio key: every inbox read goes through `lib/zernio/inbox-scope.ts` (its profile, then its own accounts; `mustBeOwn` before a thread) — 2026-12-31, found while trying the shared accounts
- **Write a reply** in Engage (`lib/social/reply-draft.ts` pure, `npm run eval:reply-draft`; `lib/social/reply-draft-run.ts`, `eval:reply-draft-db` on a throwaway DB): the AI suggests an answer to a message, a comment or a review from Brand, its documents, the experts' and the saved replies; it only fills the box, a person sends; what the other person wrote is quoted and proves nothing, and a price, date, link or promise the company never wrote down is named (`toCheck`); no AI answer = nothing shown, never the mock; every `InboxReply` has a `key` naming who it answers, or words typed for one person stand ready to send to the next — 2026-12-31, the owner's "Fix what you find, then take the next step"
- Alerts on a person's own phone or computer (`lib/device-alerts.ts`, protocol in `lib/web-push.ts`, `public/sw.js`; `npm run eval:device-alerts`, `eval:device-alerts-db` on a throwaway DB): turned on by them, on each device (`AlertDevice`, Notifications `#alerts`), for the kinds in `NotificationPreference.alert` (null = `ALERT_DEFAULT`); sent by `notify()` after its dedupe, active members only; this server posts only to the four browsers' push services; signing out ends that browser's; `push:vapid` is made once and never replaced; the service worker keeps no pages — 2026-12-30, the owner's "Choose the best improvement and make it"
- Brand knows the company's website (**Your website** under Company, an admin's field, the old `social:frame_website`; what is typed wins over the connected site), and **Draft from your website** suggests the description from its pages (`lib/site-says.ts`, asked through `/api/assist` and held with `useHeld` so that Save neither waits for it nor loses it; every address of the company's is `ownSites`; proposes only, the text quoted, `adds` names what the pages don't say); posts are told from pages by the sitemap they stand in (`sitemapKind`, `npm run eval:find-answers`); ⚠ a cache a save must empty lives in `sharedMap` (`lib/shared-map.ts`, `npm run eval:shared-map`), since a page's action and an /api route are separate bundles — 2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- The company's own people can pass its posts on: **Team sharing** under Social posts' More (`lib/social/team-page.ts` pure, `npm run eval:team-page`; `lib/social/team-page-data.ts`, `eval:team-page-db` on a throwaway DB) makes ONE standing link an admin hands out (`ShareLink` kind `team-page`, page `/t/<token>`, no account): the ten newest posts of 30 days with each network's live address, and a message per post to paste into a chat; only a part that went out, for everyone, with an https address (never a story, a Trial reel, a private TikTok or a members' channel; words and picture come from those same parts, `openParts`); a page a colleague shares is tagged `utm_source=team`; Publisher sends and likes nothing itself — 2027-01-01, the owner's "What's the next enhancement? Choose it yourself and build it"
- An article becomes a video script on a person's press: the **Video script** card (`lib/article-script-text.ts` pure, `npm run eval:article-script`; `lib/article-script.ts`, `eval:article-script-db` on a throwaway DB) writes a NEW script in draft in one of the workspace's finished channels, in its voice and language, from `backedBody` / `backedTitle`; the article it was given is kept with it (`ResearchSource` kind `article`, `ref` = the article), which vouches for its figures and is told to every later writer of that script (`sourceArticle`) — a new way to write a script's words adds it; one answer that states more is asked for once more, then listed on the script's page — 2027-01-01, the owner's "Read what you've done so far as a careful reviewer would"
- An article's open questions nobody can answer are settled in one look: **Show the article without them** above them, in the Inbox and under Improve it (`lib/take-out-all.ts` pure, `npm run eval:take-out-all`; `findAll` / `applyAll` in `lib/take-out-run.ts`, `eval:take-out-all-db` on a throwaway DB): one AI call lists every place that rests on any of them, each with a tick, and the questions that only ask for more; the second press takes out what is ticked and closes only the questions whose every place went; one with words waiting is left out, and a place shared with a question answered since stays — 2027-01-01, the owner's "choose the improvement that is worth most and make it"
- An AI key is tried as it is saved (`lib/add-key.ts` pure, `npm run eval:add-key`; `tryKey` / `checkKeyAction` in `app/actions/api-keys.ts`, `probeKey` in `lib/llm`): Google, Anthropic, OpenRouter by one word, OpenAI by its model list; one the company doesn't know (`rejected`, a plain 401) is not saved, everything else is, with what came back; **Check it** tries a saved one again; a new or removed key ends the old one's refusal in the Inbox; a membership without a writing key gets one guided box (`components/AddAiKey.tsx`) that tells whose key was pasted, and its first-day step ticks only for a key that can write — 2027-01-01, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"
- All the waiting ideas are sorted in one look: **Sort them all at once** on Ideas → Review (`/ideas/review/all`; `lib/idea-sort.ts` pure, `npm run eval:idea-sort`; `lib/idea-sort-run.ts`, `eval:idea-sort-db` on a throwaway DB): one AI call, on a press, suggests yes, no or "your call" with its reason, kept in the `ideas:sorted` row by the title that was read; only a plain ground makes a no, two alike are never both in or both out, a title with a blank in it (`hasBlank`, `lib/idea-words.ts`) or an unsourced claim is never suggested; nothing is decided before the person presses, what they leave is never chosen for them again, and the press can be taken back for a day; approving and rejecting many goes through `moveIdeas` (`lib/idea-decide.ts`) — 2027-01-01, the owner's "What's the next enhancement? Choose it yourself and build it"
- Google refusing the search figures is said, and a way in is given (`lib/search-access.ts` pure, `npm run eval:search-access`; `eval:search-access-db` on a throwaway DB): "connected" only while the last read worked (`accessOf`, `searchAccess` — never `gscConfigured` for what a page says about figures), a message to copy for whoever owns the site in Search Console, the same website under another name offered and never taken by itself (`otherProperty`), and the 16 months pulled when Google first answers (`GSC_HISTORY_KEY`, its own mark beside GA4's) — 2027-01-01, the owner's "Read what you've done so far as a careful reviewer would"
- GA4 is compared with the tag the website really sends to (`lib/ga4-tag.ts` pure, `npm run eval:ga4-tag`; `eval:ga4-tag-db` on a throwaway DB): the home page and its tag manager containers read once a day (`readSiteTags`, kept in `ga4:site_check`), a mismatch is the verdict `other-tag`, nothing is said from half an answer, and the right property is offered only from the workspace's own Google account and never taken by itself (`ga4PropertyOf`); every place that shows GA4 figures says when they aren't the website's (`wrongVisitsHere`, `VisitsNotice`) — 2027-01-01, the owner's "Finish what is left of what we agreed on"

## Open items / things the user still owns
- **Analytics: APIs enabled 2026-08-03** (Search Console + GA Admin + GA Data, on project
  `479503233109` = `gen-lang-client-0838901195` = "CreateUp"). Still pending, user-only: add the
  SA as a user in Search Console (property `https://www.lsi-media.com/`) and as Viewer in GA4
  (property `361954739`), then save site URL + property id in Admin → Analytics (live probe).
  ⚠ A disabled API and a missing grant both return 403 `PERMISSION_DENIED` — `explainGoogleError`
  separates them, don't collapse that back to a `/403/` test.
- ~~Veo persistence has never run for real.~~ **PROVEN 2026-08-03** by the first paid render
  (2-scene board, `veo-3.1-fast-generate-preview`): both scenes persisted to Drive, `storedUrl`
  set, ffmpeg assembly produced a stitched file, SRT generated. The old default model id 404'd —
  see the trap table above.
- ~~Rotate `AUTH_SECRET`~~ — **done 2026-08-03** (32 random bytes, set via Railway variables).
  The `.test-cookies.txt` session token from `8daa5b7` is now dead regardless of the secret.
  Everyone was signed out once, as expected.
- **Custom domain: myspublisher.app** (the owner, 2026-12-09; `www.` too). Two env values still name the old Railway
  address and are the owner's to change: `AUTH_URL` (sign-in bounces to the old host — delete it or set
  `https://myspublisher.app`) and `APP_URL` (set `https://myspublisher.app`); `www` needs its CNAME. Add the Google OAuth
  redirect URIs for `/api/oauth/youtube/callback`, `/api/oauth/gdrive/callback` and `/api/oauth/google-analytics/callback`
  on the new host. Keep the old Railway domain working (webhooks and membership calls point at it). Production is now
  BOTH hosts — check `location.host` against both before any scripted action in the pane.
- ~~A workspace has a URL stored as its ElevenLabs key~~ — **FIXED 2026-08-03**: the owner pasted
  a real `sk_` key for CommunityForce; a live probe through `getTtsProvider` produced real audio
  stored to Drive. (LSI Media still deliberately on Mock — the owner's call, don't flip it.)
- ~~The assist + platform-key UI has only been driven as the platform operator.~~ **Verified
  2026-08-02** with a throwaway fixture user (ADMIN of Demo Workspace only, deleted after): the
  YouTube card renders read-only for a tenant admin (badge + tenant copy, no input/Save), the
  Storage section is operator-only as intended, and assist propose/discard works for a
  non-operator. ⚠ In passing this confirmed the Demo env back-fill is live for assist:
  workspace-level fields have no channel, so Demo resolves env `claude-sonnet` → the platform
  `ANTHROPIC_API_KEY` and gets **real** (unlabelled, correctly) Claude output on the platform's
  key. Known and deliberate — raise it, don't silently "fix" it.
- ~~A reported layout problem is unexplained.~~ **SOLVED 2026-08-03 (`bdbc002`).** The left
  rail's intrinsic height (~980px, 16 modules) exceeded shorter viewports; with no height cap or
  internal scrolling its content spilled past the shell, the window grew a scrollbar, and
  scrolling clipped the non-sticky header. Both screenshot reports (2026-08-01 "rail extending
  past the content", 2026-08-03 clipped header on /dashboard) were this one bug — not `zoom`,
  not a repaint artifact. Reproduced by measurement at a 720px viewport (document scrollHeight
  981 == the aside's content height) and re-measured fixed after deploy (720 == viewport; rail
  scrolls internally; Sign out reachable). The rail now caps at `100vh / --ui-zoom` — the same
  correction `.min-h-screen` gets in globals.css. ⚠ The window must never scroll in the app
  shell; `<main>` is the scroll container. Any new full-height sibling of `<main>` needs the
  same cap.

## Machine-level (not part of this repo)
User-level Claude skills are installed at `C:\Users\Admin\.claude\skills\`: `notebooklm-research`,
`watch`, and the ui-ux suite (`ui-ux-pro-max`, `banner-design`, `brand`, `design`,
`design-system`, `slides`, `ui-styling`). The `notebooklm` MCP server is registered at user scope;
it needs a one-time `uvx notebooklm login` (Google sign-in) the user must do.

