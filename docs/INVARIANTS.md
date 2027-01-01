# Invariants — shipped rules that must not regress

_Split out of `CLAUDE.md` on 2026-10-30 so a fresh session does not load ~18K tokens of
history before starting work. `CLAUDE.md` carries a one-line index of everything here._

Each section records behaviour that was audited, fixed and verified. Read the relevant one
before changing code in that area.

## ⚠ Nav invariants after the 2026-09-20 UX audit
- **The rail is 12 entries, not 14.** `Review` and `Publish Admin` are gone. Review WAS the Inbox
  — both rendered the same `<NeedsYouGroups>` — so `/review` redirects to `/inbox`, and its tabs
  (Approvals, Audit) are Publish's. (2026-11-18: Approvals is Distribute's now — see the last section. Audit stays.)
- **One Articles page.** `/blog` takes `?view=board` (default) or `?view=list`; `/blog/board`
  redirects. `stages.ts` has ONE Drafts tab for it, with `also: ["/blog/board"]`.
- **Every retired URL still resolves** via a page-level `redirect()` — there is no `redirects()`
  block in `next.config.ts` and never has been. `/dashboard`, `/review`, `/blog/board`, `/admin`,
  `/blog/automation`, `/blog/settings`, `/social`, `/social/settings`.
- **One "Ask" at any width**: header button `md:` and up, floating dock pill below it. The stage
  Ask drawer is deleted. `.btn` is unlayered, so the header button needs `!hidden md:!inline-flex`.
- **Empty states go through `components/EmptyState.tsx`** — one sentence saying WHY, and at most
  one primary button. `action={null}` with a `note` when the viewer genuinely can't act.

## ⚠ Topics are the spine (2026-09-21 — design doc "Topics as the spine")
- **Topics live under Ideas** (`/ideas/topics`, per-Topic page `/ideas/topics/[id]`), not Brand.
  Brand keeps a one-line pointer with `id="topics"`. The actions stayed in `actions/brand-hub.ts`
  and redirect through `topicBack()` — pass a hidden `back` field, held to `/ideas*` or `/brand*`.
- **Three idea tables, one board.** `BlogIdea` (article), `Idea` (video), `SocialIdea` (social) —
  `lib/ideas-board.ts` renders them as Topic LANES. Don't merge the tables; don't add a fourth
  vocabulary. The "No topic yet" lane is `topicId: null` EXPLICITLY (NOT/notIn drops NULLs).
- **Every engine-written idea carries a Topic.** Ideation runs per Topic × format through
  `lib/ideation.ts` (`runIdeation`, emptiest cells first, bounded per call); the unfocused
  `discoverIdeasCore(ws, null)` is the fallback for a workspace with no Topics only. Video ideas
  are tagged at birth by keyword match (`lib/topic-match.ts`) — computed, labelled, never stored
  as a fact elsewhere.
- **Counts across all three formats**: the `/ideas` badge (`stage-counts.ts`), the Inbox
  "ideas to triage" card and pipeline strip (`home.ts`). A video idea's "discovered" is `new`.
- **A social post starts as an idea.** Sweep step 3 in `blog-autopilot.ts` is ideation
  (`social/ideation.ts`: per Topic, and a published article's angles) → the gate
  (`ideas:social_gate`, `social/gate.ts`: `auto` default approves the ENGINE's own ideas in the
  same sweep; `human` leaves them on the board; a person's ideas always wait for that person) →
  drafting (`social/drafting.ts`: one approved idea per sweep → a post, written exactly as
  autogen wrote it, same weekly quota). `social/autogen.ts` (Topic rotation) and
  `generateVariantsCore` are the ROLLBACK behind `social:source = rotation` — set only by an
  operator, never from the UI. Full autonomy sets the gate to `auto` and snapshots it.
- **Measure → Topics** (`lib/topic-measure.ts`, `/measure/topics`): every cell measured or a
  dash with the reason; YouTube numbers are matched to a Topic BY KEYWORD (`kw`) because no
  link exists from a render to the uploaded video — labelled, never stored.

## ⚠ Socialmonials parity (2026-10-17 — the team's white-label posting tool, brought in)
- **`platformSpecificData` is built ONLY in `lib/social/platform-options.ts`** (`buildPlatformData`).
  Zernio stores unknown keys silently, so every field there is one docs.zernio.com documents:
  `firstComment` (Facebook, Instagram, LinkedIn, YouTube — not Stories, not X, not TikTok),
  `tiktokSettings` (privacy has NO default by TikTok's rules; duet/stitch/AI flag only for video),
  `contentType` (story/reel). "Move link to first comment" runs AFTER UTM tagging.
- **Optimal = the measured best time only** (`lib/social/optimal.ts` over `best-time.ts`), else the
  composer says why. Never a guessed hour.
- **Watermark** is composited at SEND onto the uploaded copy (`lib/social/watermark.ts`); the
  stored original is untouched. Client components import positions from `watermark-options.ts`
  — importing `watermark.ts` pulls `sharp` into the browser bundle and the build fails.
- **Categories** are a workspace list (`social:categories`, `lib/social/categories.ts`), still the
  slot lane. **`SocialPost.source`** is stamped on every creation path; `post-lists.ts` derives it
  for older rows. Queue/Sent/Drafts: one component, `components/PostList.tsx` — laid out as one list since 2026-12-08
  (see "Queue · Sent · Drafts is one list").
- **⚠ Full autonomy auto-queues every UNSCHEDULED draft** (blog-autopilot 3¾). Anything that
  saves date-bound drafts (Caption Studio) keeps `scheduledAt` on the draft — a draft with a time
  is never auto-queued, the same convention the approval workflow uses for held posts.
- **Caption Studio** (`/social/captions`, `lib/caption-studio/*`, `actions/caption-studio.ts`):
  the team's "Caption Prompts & Scenarios" doc — special days (SpecialDay rows; pasted dates are
  never guessed, rolled-forward ones are unverified), weekly campaign, from image descriptions,
  event countdown. Output is a CaptionBatch reviewed before any post exists; flags come from
  `checks.ts` and are shown, never auto-fixed. X gets the batch's short version or is left off.

## ⚠ Security invariants (2026-10-25, audit Phase 0 — `docs/AUDIT-2026-10-25.md`)
- **Fail closed on config.** `AUTH_SECRET` has no default (empty → Auth.js refuses requests);
  `USE_MOCK_LLM` defaults to false. Never reintroduce a fallback secret or a mock-by-default flag.
- **Sign-up is by invitation** unless `ALLOW_OPEN_SIGNUP=true` (default off). The form also opens
  for the very first account on an empty install. An invitation is claimed ONLY with its token
  (`/signup?invite=…`, `/invitations/<token>` signed in as the invited address) or after the address
  is verified (`verifyEmailAction`). Never claim by typed email. All three doors go through
  `lib/invitations.ts` `claimInvitation` — atomic, and it never lowers an existing active role.
  Revoking/removing a member withdraws their pending invitations.
- **Stored HTML is stripped of executable markup** by `lib/html-safety.ts` `stripExecutableHtml`:
  on body save (both actions), in the rich editor's seed, in `renderForPublish` and both exports,
  and first inside `sanitizeRichHtml`. It is a denylist that keeps sections/styles/ids — don't swap
  it for the allowlist on the body. ⚠ The Write/Edit tools turn ` `-style escapes into literal
  characters; that file uses numeric code-point checks on purpose.
- **Assistant confirmations**: a proposal runs only when the whole reply is a bare yes
  (`isAffirmative`), expires after 15 minutes, and is claimed atomically from the thread before it
  runs. `schedule_article` is ADMIN-only; tool times without a zone are read in the posting timezone.
- **Tenant boundaries on shared platform accounts**: only the operator adopts unclaimed Unipile
  mailboxes; the hosted-auth callback needs the single-use `<workspaceId>:<nonce>` it was issued
  and never reassigns an owned account. Analytics never falls back to the shared platform service
  account unless the operator lists the workspace in the platform Setting
  `analytics:platform_sa_workspaces`; site/property/OAuth identity keys are workspace-only
  (`WORKSPACE_ONLY_KEYS` in `lib/settings.ts`). YouTube/Analytics OAuth `state` is a single-use
  nonce (`lib/google/oauth-state.ts`). SMTP save/test reuse a stored password only from the
  workspace's own row with the same host+user, and refuse private hosts (`lib/net/public-host.ts`).

## ⚠ One actor at a time (2026-10-26, audit Phase 1, first part)
- **Article publishing is claimed**: `publishCore` moves the post final_approval/published →
  `"publishing"` with a conditional update before anything touches WordPress, releases it on every
  failure, and refuses any post that already has a `wpPostId`. Before creating it asks
  `wpFindRecentPostBySlug` (same slug + title, modified in the last 2 h) and adopts that post, so a
  create that timed out after succeeding isn't repeated. A claim older than 15 minutes is released by
  the sweep (`releaseStalePublishClaims`). "publishing" is a transient BlogPost status — lists may not
  show it.
- **One autopilot cycle per workspace**: `runAutopilotCycle` takes the lock
  `autopilot-cycle:<workspaceId>` for every entry point (sweep, "Run cycle now", the assistant); a
  second caller gets `skipped: "busy"`.
- **Social sends are claimed**: only the scheduler passes `{ claimed: true }`; every other
  `publishSocialPost` caller claims draft/scheduled/failed/partial → publishing atomically and stops if
  it loses. A post with no targets goes back to draft instead of sending. The scheduled-send sweep
  skips globally paused workspaces.
- `lib/redis.ts` resets `authed` with every new socket — a dropped connection used to leave every lock
  "unavailable" until a restart.
- **Article ideas become articles only through `draftIdeaCore`** (`lib/idea-drafting.ts`) — the sweep,
  Draft now, Auto-draft approved and the assistant. It claims the idea (conditional update), copies the
  Topic, audience, tier and motifs into the post and gives the writer the angle. `ideaChange()` decides
  what an idea means: a **refresh** (has `refreshPostId`) revises that published post in place —
  `refreshStartedAt` set, back through review, and its publish **updates the same WordPress post**
  (`wpUpdatePost`; the publish sweep picks refreshes up too). A typed "Refresh: / Rewrite: <title>"
  idea is linked to its article by exact bare title (`linkRefreshTargets`, lib/idea-drafting.ts — one
  published article, case and quotes aside; a person's own `refreshPostId` is never replaced) and
  becomes a refresh. **Retire / Merge, or a Refresh / Rewrite matching no article (or more than one),
  are site changes** a person makes in WordPress — never drafted. Rescoring keeps a refresh idea's
  `refreshPostId`.
- **Renders are claimed** queued → rendering; a retry skips scenes already `done` with output; a render
  stuck in "rendering" over an hour is released to **failed** (not queued — a person retries it).
- **The global pause is enforced at the routers**: `llm.complete/stream` and `images.generate` throw
  `GenerationPausedError` for a paused workspace. Only the assistant's own conversation passes
  `allowWhilePaused`; its tools are gated in `runTool`, where a tool marked `deescalates` (unschedule,
  reject, autonomy/function off, the pause itself) still runs. Paused workspaces' jobs wait unclaimed and
  the sweep skips them; the evergreen recycler skips them.
- **Assistant "draft" tools ask first when the engine would ship the result** (`confirmWhen`):
  draft_social_post and draft_article under full autonomy; advance_article and answer/dismiss_finding
  when publishing is on auto.
- The pause and full-autonomy forms post the state they mean (`intent`); a stale tab can't flip them
  back. `enableFullAutonomy` is a no-op when already on, so the restore point survives.
- **Any fetch of an outside address goes through `safeFetch`** (`lib/net/safe-fetch.ts`): public hosts
  only, every redirect hop re-checked. Stored files are served with `nosniff` + a sandbox CSP, and
  logos are PNG/JPEG/WebP only (an SVG can carry script).
- Assets have an owner (`Asset.workspaceId`); every asset read and write filters on it. Ids taken from
  a form (upload chat/script/channel, task project/assignee, bookmark targets, script template/voice)
  are checked against the workspace before the write.
- **A script is snapshotted before anything overwrites it** (`snapshotScript`, `lib/script-versions.ts`)
  — regenerate, stream, the agent, the builder — and every snapshot can be viewed and restored. "▶
  Produce video" is gone: it re-ran the writing agent and made no video.
- Zernio: `ensureZernioProfile` never adopts another workspace's `ws_*` profile, and adopts an unclaimed
  one only on the workspace's own key.
- **An approval covers what was reviewed** (2026-10-27, Phase 1 third part): with `social:require_approval`
  on, a non-admin's edit that changes an approved post's text, media, first comment or networks sends
  it back to pending (and so does scheduling a post nobody reviewed — the calendar drag and the
  assistant's queue/schedule tools refuse it like the Queue button). An auto-image landing on a post a
  reviewer approved re-pends it. RSS drafts are stamped pending while the workflow is on. The
  scheduled-send sweep still sends `approval = null` — engine posts carry null and the engine's own
  idea gate governs them. ⚠ The hold state (SOC-04) is still NOT built — don't add one without the owner.
- **A dated draft keeps its date**: Queue all drafts / bulk Queue schedule a draft that has a
  `scheduledAt` AT that time (skipped once past); only undated drafts take slots. Caption Studio never
  saves a special-day or countdown caption without its time and skips one whose day has passed.
- **Social sends**: the Zernio request id is built from STORAGE KEYS (upload URLs change per attempt);
  a 200 replay keeps each leg's own status; a timeout/abort is recorded as "may have posted anyway" and
  Retry warns (`lib/social/unknown-outcome.ts`). `reconcileStuckSocialPosts` (social sweep) settles posts
  quiet in "publishing" for 15 min from `GET /posts/{id}` (probed 2026-10-27) — it never sends.
- **An article's approval covers its words** (ART-09/21): "Advance anyway" is pinned to `gateOverrideHash`
  (md5 of the body); `returnToReviewAfterEdit` (lib/blog-gates.ts) sends a final-approval article back to
  review — clearing `scheduledAt` and the override (`CLEAR_APPROVAL`) — after Save, autosave, version
  restore, Regenerate, the craft/optimize buttons and the assistant's set_article_fields, and turns an
  edit to a live WordPress article into a refresh. Back out of final approval clears them too. Regenerate
  on a live article revises it (refresh brief). "Live" is `refreshableLive`: on WordPress through the
  app, or published by hand with a `publishedUrl` (2026-10-31, `cea7f51`) — only one marked published
  with no link is refused. A hand refresh goes out via Download HTML + "Mark as refreshed", which keeps
  the original `publishedAt`, clears `refreshStartedAt` and audits `blog.refreshed_manually`;
  `publishCore`, the publish action and the sweep refuse to send a hand refresh (`refreshStartedAt` set,
  `wpPostId` null) to WordPress, which would make a second article at a new URL.
- **Held articles are named** (ART-08): auto-review takes the least recently reviewed (`autoReviewedAt`),
  sets aside day-held claims before taking three, and the publish step runs `blockingChecks` before picking
  two (skips workspaces with no WordPress); /publish and the Inbox show the failing check at final approval.
- **Article variants post through the social pipeline** (ART-11): ADMIN, article published with its URL;
  `postSocialVariantAction` creates a SocialPost and calls `publishSocialPost` (claim, UTM, guards). One variant, one
  post since 2026-12-12 — "An article's social variant goes out once".

## ⚠ Times, mail and the engine's failures (2026-10-27, audit Phase 2, first part)
- **A typed date-time is wall clock in the POSTING timezone** (`social:timezone`), never the server's UTC:
  `parseZonedInput` / `toZonedInput` in `lib/social/slots.ts` — the composer and edit page, the article
  schedule, CSV import (one shape only, `2026-12-11 09:00`; `11/12/2026` is refused, not guessed) and the
  assistant all go through it, and the fields are labelled with the zone. The calendar drag still sends an
  instant computed in the browser — that one is right as it is.
- **App mail (reset, verification) leaves from a mailbox of the person's OWN workspace** (`appEmailFor`,
  `lib/email`) — never another company's. No mailbox → mock, and the forgot page says to ask an admin.
  Admins have **Reset link** on Settings → People (`lib/password-reset.ts`): refused for yourself, the
  platform operator, and anyone who also belongs to a workspace the admin doesn't administer — a reset
  link IS the account. Token helpers live outside the "use server" file on purpose.
- **A mocked send is not a delivery**: `notify()` stamps `emailedAt` only on mail that left; the digest
  records `notify.digest_undeliverable` (once a day) instead of `digest_sent`. `publish_failed` is deduped
  per entity + title for 24 h (`DEDUPE_HOURS` in `lib/notify.ts`).
- **Analytics sources sync independently** (`lib/analytics/sync.ts`): a failed source keeps its earlier
  numbers, the other replaces its own; pages are fetched in full (`gscQueryAll` / `ga4RunReportAll`) and URL
  variants of one post ADD. The last outcome per source is `analytics:sync_status` — the Analytics tab
  shows it, Insights names a failing sync instead of "connect", the Inbox warns after two failures.
- **The daily AI budget gates generating only**, counts only unattended work (`actorId: null` — so
  `blog.draft_generated` / `social.variants_generated` now carry the person who asked) from midnight in the
  posting timezone. Publishing, advancing and queueing run regardless; the report says `budgetReached`.
- **Each autopilot step runs on its own** (`step()` in `runAutopilotCycleUnlocked`): a throw is recorded in
  `failedSteps` and `autopilot:cycle_status`; the Inbox warns after two cycles. A throw inside drafting
  puts the idea back like a refusal (reason `error`).
- **Job retries back off** (`Job.runAfter`: 1, 4, 16 min ±20%). The sweep skips a job until then.

## ⚠ What reaches people is real, and nobody's edit is undone (2026-10-27, audit Phase 2, second part)
- **A placeholder is never stored as output.** The agent job, onboarding (voice, audience, starter ideas)
  and the canvas chat resolve a model the workspace can reach (`resolveUsableModel`), give long output
  `timeoutMs`, and stop on `provider === "mock"` before writing — the agent run fails naming the step;
  the chat stores a "(No answer…)" line; onboarding keeps its baseline, which is flagged `placeholder: true`
  and labelled on the audience page. Starter ideas are JSON with a seed number: an idea carries the outlier
  figure of the seed IT adapts or none, and real ideas replace the five generic ones.
- **Uploads**: images are captioned by a vision model (`askAboutImage`) or stored without a caption and
  said so; PDF and Word are refused (no parser installed) instead of stored as a stub. Chat context items
  are read (`fetchPageText`, the research row's content) or labelled unreadable. Mock search is labelled.
- **Conversations load the NEWEST N messages** (desc + take + reverse) — assistant turn, dock reload, canvas
  chat, the script page's chat pane.
- **The article editor never writes over text it didn't start from** (ART-01/03): `BlogBodyEditor` gets
  `serverHash` (bodyHash of the stored body) and sends `baseHash` with autosave and Save; the server refuses a
  stale base, keeps the person's text as the version "your edit, kept — the article changed elsewhere", and
  the editor offers Load the latest / Keep mine. A new stored body with nothing unsaved is simply loaded.
  Pending typing is flushed on unmount and when the tab hides; leaving with unsaved text warns; a failed
  autosave says so. Each AI draft is kept as a version.
- **Source markers** (ART-19/20): ONE tolerant pattern (`markerRegex` / `countMarkers` / `hasMarker` in
  `lib/citations-extract.ts`) — [Needs Source], [NEEDS SOURCE: …], [NEEDS CITATION], [citation needed] — used
  by the gate, the extractor, auto-review and the slop check. `syncMarkerRows` (lib/citation-rows.ts) gives
  every marker its citation row on every edit (it runs inside `returnToReviewAfterEdit`). publishCore and
  the hand-off publish refuse a body that still has a marker, override or not.
- **WordPress images** (ART-06): featured, OG and inline app images go to the media library
  (`uploadImageToWp`, `rewriteInlineImages`); the SEO plugin only ever gets a PUBLIC og:image
  (`publishReport.ogImageUrl`), inline uploads are remembered per stored file (`Setting wp:media:<ws>:<key>`).
- **A draft hand-off isn't live** (ART-10): publishedUrl stays null (the draft link is `publishReport.draftLink`);
  Approve & publish / Publish now runs `publishWordPressDraftCore` — status set on the site, read back, and
  only `publish` makes it published. Publish labels hand-off rows. A refresh at final approval goes through
  publishCore (it used to fall through to a bare status flip).
- **No WordPress, no bare flip** (ART-12): the editor shows Download HTML + Mark as published; the live
  URL is required (`markPublishedManuallyAction`, `back=editor` returns to the article).

## ⚠ One set of network rules; the queue keeps its places (2026-10-27, audit Phase 2, social group)
- **Network rules live in `lib/social/validate.ts`** (`legProblem` / `postProblems` / `scheduleRefusal`): YouTube and a
  Facebook Reel need a VIDEO (`requiresVideo` — the app attaches images only, so the composer marks them "not available
  yet"); Instagram, TikTok, Pinterest, Snapchat and Stories need an image; TikTok needs a chosen audience; and each
  network's character limit. Every path that schedules asks `scheduleRefusal` — composer and edit saves (not drafts),
  the calendar drag, Queue, Queue all, bulk Queue, Approve (approves but keeps it a draft, saying why), the assistant's
  queue/schedule, and full autonomy's auto-queue (skips it; reads 100 drafts, queues up to 10). The SEND checks each leg
  on its TAGGED text: a refused leg fails with its reason and the rest go; with nothing left Zernio isn't called, not even
  to upload images. Drafts are exempt everywhere (SOC-19).
- **An unreadable image stops the send** (SOC-09): `makeUploader` throws on a failed storage read, so every leg fails
  naming the file, and Retry works. It used to post text-only and mark the legs posted.
- **The assistant's draft_social_post writes Zernio's account id** and the account name (SOC-07), not our row id.
- **Webhook** (SOC-15): only post.published / post.failed / post.partial change anything. A partial is settled leg by leg
  from `GET /posts/{id}` (`settleLegsFromZernio`), and a posted leg is never moved back. A workspace can set its own
  `zernio:webhook_secret` (Settings → Connections, beside its own key); a delivery verified by it touches only that
  workspace. The route answers 503 only when there is no secret anywhere.
- **Slots are claimed, not read** (SOC-16): `claimFree` reserves the workspace-minute (Redis `SET NX`, 3 min; a process
  map without Redis). Queue, Queue all, bulk, autonomy and evergreen all go through it, looking through 2000 slot instants.
- **`SocialPost.timeChosen`** (migration `20261028100000_social_post_time_chosen`): true when a person picked the moment
  (schedule, optimal, the drag, a dated CSV row, Caption Studio's dated captions), false when the queue placed it.
  Removing a slot or changing the posting timezone moves only `timeChosen: false` posts. A new zone re-anchors them to the
  same local time (the checkbox is on by default; one whose new time has passed goes back to drafts). A removed slot sends
  them back to Approvals only when `require_approval` is on, otherwise to drafts. Older rows default to false, so they are
  treated as queue-placed, which is how everything was treated before.
- **Editing keeps per-network fields** (SOC-18): a network with its own first comment or images opens customized, so its
  fields are submitted; "Use base" clears that network's own images (`perNetworkMarks` + `custom_<P>`). A stored Reel stays
  selectable in the dropdown — a disabled option isn't submitted, and a save would have made it a feed post.
- **Sent posts are the record** (SOC-20): deleting goes through the registry kind `socialPost` (DeleteButton confirmation,
  audited) and only for `DELETABLE_POST_STATUSES` (draft, scheduled, failed); `deleteSocialPostAction` is gone.
  `/social/[id]` is the read-only post page: each network's status, link and error, with Retry failed and Duplicate.
  The editor redirects sent posts there, and Sent rows have Retry on failed and partial posts.

## ⚠ Every link goes somewhere this person can open (2026-10-27, audit Phase 2, shell and assistant group)
- **`lib/role-links.ts` is the map of role-gated pages** (`roleNeededFor` / `canFollow` / `whoCanFix`): ADMIN = `/admin/*`
  and `/setup/people`; EDITOR = the social pages (compose, calendar, approvals, engage, performance, a post's edit page),
  `/assistant*`, `onboarding/channel/new`; everything else is any member. ⚠ It MIRRORS the page gates — a page that changes
  its `requireRole` must change here too. Surfaces that link across roles ask it and, when the answer is no, say who can
  act (`components/RoleLink.tsx`, or plain text) instead of a button that bounces to /forbidden: the Inbox's condition
  cards and pipeline strip, Settings (no People tab or card link for non-admins; Connections rows), Distribute, Help and
  the owner's guide, and the stage strip, which drops tabs the role can't open (Compose, Calendar… for a viewer).
- **"N things need you" counts only what this person can act on** (`getInboxData(…, { admin, editor })`): post approvals
  and invitations are an admin's, article work an editor's; a viewer's is zero. A condition only an admin can fix doesn't
  make the header say something needs you.
- **The assistant is for editors and admins** (ENG-17): viewers get no rail entry, Ask button or dock; `/assistant` tells
  them why; `/api/assistant` answers a viewer with a JSON 403 (it used to redirect, and the dock parsed /forbidden as JSON).
- **The dock's conversation is per workspace AND person** (ENG-18): localStorage `mys.assistant.thread:<ws>:<user>` (the old
  unscoped key is removed on load), the dock is keyed by workspace so a switch remounts it, and a send to a conversation
  that's gone starts a new one with that message.
- **Header pollers read the ACTIVE workspace** (ENG-19): `activeWorkspaceIdFor(userId)` in `lib/acl.ts` (the cookie, else
  the first membership — `requireMembership`'s choice) for `/api/ticker` and `/api/ai-activity`; EngineStatus is keyed by
  workspace.
- **An article that passes every check at review has "Move to final approval"** on its Inbox card (SHL-06, editors,
  `advanceBlogStatusAction` with its own server-side gate). Without full autonomy nothing moves it on by itself, and the
  card says so; under full autonomy it neither counts in the Inbox nor turns the Drafts badge red.
- **Elsie** (SHL-08): steps anchor only on real elements — `npm run check:guide` (`scripts/check-guide-anchors.mts`) fails
  when an anchor exists nowhere or a route/link is missing or redirect-only; run it after renaming a rail entry or moving
  a page. `stepVisible` skips setup steps for non-admins, rail anchors not on THIS person's rail (Settings, Channels and
  Brand are admin-only), routes/links their role can't open, and studio steps while the studio is off. A route that
  redirects no longer strands her: she navigates once and then looks on the page she landed on. Her keys (arrows, Escape)
  are live only while her popup is on screen.
- **A member of nothing can always sign out** (SHL-11) — the operator's "Create your workspace" form too.

## ⚠ Ideas get made, and Intel's numbers are real and dated (2026-10-27, audit Phase 2, ideas group)
- **Every "Discover" goes through `discoverIdeasAction`** (IDE-03): Articles' buttons (`discoverBlogIdeasAction`) delegate
  to it with `formats=article, back=/blog` — per Topic, the manual ceiling, the person recorded. Don't call
  `discoverIdeasCore` from a button again (six untagged ideas a press, recorded as the sweep).
- **Approved ideas say what's holding them** (IDE-05): `lib/idea-blockers.ts` `draftingBlockers` names why the engine
  won't draft approved articles or social posts by itself (AUTOPILOT off, paused, the function's mode manual, the daily
  budget, the weekly cap, `social:autogen` off, the rotation rollback, no text-capable account). It MIRRORS the sweep's
  checks in `blog-autopilot.ts` and `social/drafting.ts` — keep them in step. The board shows "Approved, but not being made"
  and no longer promises the engine will make them. (Since 2026-12-05 it shows it when the toolbar's **Stalled** chip is
  on, and the chip and the head's sentence are there whenever something is held — see "Ideas opens on the board".)
- **Social ideas have Draft now** (`draftSocialIdeaNowAction` → `draftSocialIdeaNow`): the sweep's own writer
  (`writePostFromIdea`), without the autogen switch or the weekly quota (a person asked); it saves a DRAFT for them (no
  slot), `createdById` set, approval pending unless an admin pressed it. The idea is claimed in the write (conditional
  update after the post exists; the loser's post is deleted). A person's draft counts toward the weekly quota (volume),
  not the daily budget (`actorId` set).
- **Intel re-reads what it measures** (IDE-11): `lib/intel-index.ts` `indexIntelChannel` (moved out of the "use server"
  file — exports there are browser-callable) refreshes channel counts and every video's views/likes/comments/ratios with
  `IntelVideo.measuredAt` (migration `20261028110000_intel_measured_api_cache`). The channel page has "Re-read from
  YouTube" (`reindexIntelChannelAction`, ~4 units). "Outlier videos" is published in the last 30 days.
- **Unmeasured is a dash** (IDE-12): `formatNum(null)` is "—" everywhere; uploads/week is computed from upload dates at
  index — since 2026-12-11 `uploadsPerWeek` (`lib/intel-cadence.ts`, `npm run eval:intel-cadence`): the uploads listed
  over the time from the oldest of them to the read, at least one day, null under two dated uploads. ⚠ Never divide by
  the newest-to-oldest span again: uploads put up seconds apart showed 139,569.2 a week on CommunityForce's Intel; the
  stored figures were worked out again by migration `20261211120000_intel_uploads_per_week` (checked against the
  function on 70 made-up channels in a throwaway Postgres). Velocity was never computed — its filter, "Hot new channels" and the stat box are gone (the
  `velocity:` search token is ignored); comments are read (`commentCount`).
- **YouTube quota** (IDE-13): every Intel action that calls YouTube is EDITOR+, the competitor search is editors-only;
  `ytGet` meters each call into `UsageLog` (`action: "youtube.api"`, `tokens` = units: search 100, else 1), shown on
  Settings → Usage; `searchChannels` is cached per workspace and query for 24 h in `ApiCache`.

## ⚠ Models that can write, limits that hold, keys that stay (2026-10-28, audit Phase 2, settings group)
- **The router resolves every call's model** (SET-01): `llm.complete` / `llm.stream` run `resolveUsableModel` first,
  so a stored choice whose provider isn't wired or keyed (GPT, DeepSeek, Grok, Kimi, MiniMax, a keyless Claude, the
  mock) writes with the first reachable model instead of the mock. The reply's `model` is the one that ran. A BLANK
  model means inherit: the workspace's `defaultModel`, then `DEFAULT_LLM_MODEL` — the studio's chains end in `""` (they
  ended in `"claude-sonnet"`, so a channel on "Workspace default" never got it). Don't add `?? "claude-sonnet"` back.
- **Pickers offer only what can run**: `PICKABLE_MODELS` (lib/llm/models.ts — Anthropic and Google, no mock, no
  legacy alias) through `modelChoices()` with key status, rendered by `components/ModelOptions.tsx` (keyless options
  disabled; a choice stored before this stays listed and selectable, marked, with `ModelChoiceNote` saying what
  writes instead). Every save path calls `modelChoiceProblem(next, ws, current)` — an unchanged stored value passes, so
  an unrelated save never fails or silently changes it. The four pickers: workspace, channel, article, script.
  Wiring another provider = add it to `TEXT_PROVIDERS` + `getProvider` + `PROVIDER_LABEL`.
- **Soft limits are enforced where things are made** (SET-02): `lib/soft-limits.ts` `softLimitProblem(kind, ws, user)`
  — scripts (every `db.script.create` a person triggers, the API answers 429, the assistant's tools refuse),
  thumbnail sets (`thumbnail.brainstorm`/`thumbnail.clone` UsageLog rows), Agent Mode runs (`agent.run` row written
  at launch), channels (the workspace's). Per person, per UTC calendar month; the engine (no person) is held by the
  daily AI budget instead. A new creation path must ask it first.
- **Every AI call is metered** (`lib/usage-meter.ts` `meterAi`, from the two routers): `UsageLog` `ai.text` / `ai.image`
  with `provider`, `model`, `inputTokens`, `outputTokens` (migration `20261028120000_usage_provider_tokens`, plus the
  `[workspaceId, action, createdAt]` index). Mock replies are rows too (provider `mock`) — Usage names them as
  placeholders. Usage shows per provider/model, articles/social/images, and each limit against the busiest PERSON
  (it compared workspace totals with per-person caps); it links to Limits. No dollar figures — no price table is kept.
- **Save never clears a key** (SET-05): `saveApiKeyAction` / `saveSearchKeyAction` refuse an empty field; Remove key
  (`intent=remove`) only asks (`?confirmRemove=<id>`), `intent=remove-confirmed` clears. Works without JavaScript.

## ⚠ The studio writes only what a model wrote, and stops when told (2026-10-28, audit Phase 2, video studio group)
- **Placeholders are refused before they're written** (VID-05): `lib/studio-ai.ts` `placeholderProblem(res, outcome)` —
  every studio action that stores model text (canvas outline/script/humanize/improve, builder steps, promo assets,
  research reports, cloned templates, thumbnail concepts) checks it and redirects with `flashErr`, writing nothing.
  Long calls pass `STUDIO_TIMEOUT_MS` (the router's 45 s default turned long scripts into mock text). Thumbnail
  concepts are checked BEFORE the four paid image renders.
- **Templates and brand reach the prompts** (VID-13): `templateBlock(template)` renders a template's sections, timing,
  beats and pacing (cloned templates' `ai` JSON or built-ins' `sections`), not just its name. Thumbnails add the
  channel's `thumbnailConfig` (palette, typography, face position, style notes) and honour its
  `limitThumbnailsPerMonth`.
- **The script editor saves what's on screen first** (VID-06): Humanize and Improve `flush()` before calling the
  server (Improve's offsets are into the SAVED body); the editor is keyed on the row's `updatedAt`, so a server
  rewrite remounts it on the new text; unsaved typing is flushed on hide/unmount; a failed save shows "not saved".
- **A cancel holds** (VID-07, VID-09): the agent job claims `queued|running → running` conditionally, checks for a
  cancel after every model call BEFORE writing, and its finish/fail updates are conditional on `running` — a
  cancelled run is never overwritten. One run per script at a time. Renders: `cancelRenderAction` (queued or
  rendering → failed, "Cancelled by …"); `processRenderCore` re-checks `rendering` before each scene and its done/failed
  writes are conditional. `components/AutoRefresh.tsx` refreshes /videos and the storyboard while anything renders.
- **Veo lengths are 4, 6 or 8 s** (VID-11): `snapSceneSeconds` (lib/captions.ts) snaps on READ in `parseScenes`, the
  scene editor is a 4/6/8 select, and the length is SENT (`durationSeconds`) — it never was, so clips, SRT and cost
  disagreed. Packaging (VID-12) takes published posts with NO render, newest first, and moves past a failure.
- **No invented production numbers** (VID-08): "Sync stats now" wrote views/retention from a hash of the project id
  — it now refuses (a project isn't linked to its YouTube video); the project page shows none; onboarding ignores
  ChannelStat rows without a real 11-character video id (every existing row is one of those inventions). Chapters
  are COMPUTED from the script's headings at 150 wpm (`chaptersFromScript`). CTR scoring sends the rendered image to
  a vision model (`askAboutImage`); no image, no vision key or no number = no score (it stored 50).
- **Builder section regenerate splices** (VID-15) into the CURRENT body by the section's heading, sending that
  section's text; a heading changed on the Canvas is refused. Clone-from-URL (VID-14) reads a `watch?v=` /
  `youtu.be` / `shorts` link as THAT video and refuses with no transcript.
- **Task board** (VID-16): keyed on the tasks it's given (server changes show), a failed move rolls back
  (`moveTaskAction` returns `{ ok }`); `closeStaleAutoTasks` (lib/auto-tasks.ts, run by the cycle and the Tasks
  page) closes Review/Images/Render-failed auto-tasks the pipeline has moved past, matched by the link in their
  description. Teleprompter (VID-17): fixed-height `h-dvh` root + `min-h-0` scroller; stops at the end.

## ⚠ Reports say only what was measured; a refusing provider is named (2026-10-28, audit Phase 3, part 1)
- **`postPerformance` lists PUBLISHED posts unless told otherwise** (MEA-01, MEA-09, SHL-04) — newest published first;
  pass `status: "any"` for every status. The opt-in filter was the documented trap: the client PDF said "Nothing
  published yet", Measure counted drafts as tracked posts, the Inbox's Results were all dashes.
- **Compliance is counted, not asserted** (MEA-02): `lib/report-facts.ts` `complianceFacts` / `overrideSentence` — how
  many published posts went out under an admin override (the `blog.gate_overridden` audit row; the post's own
  override fields clear on edit). Never print a fixed "100% passed" again. Search Console is stated from the
  config and the last sync (`searchConsoleLine`, MEA-03).
- **Unmeasured is null, everywhere a sum is shown** (MEA-04): `homeStats.clicksThisWeek` is `number | null`;
  `sumMeasured()` for tiles; Insights' search metrics are null when no snapshot carried them; weekly series are
  labelled by the week's start date (not W1…W8) and the PDF prints "not measured" for an unmeasured week.
- **Social follow-through is SocialIdea → SocialPost** (MEA-08): a published post counts when a social post made
  from it went out (`posted`/`partial`; old SocialVariant rows still count). The report's social table reads
  `SocialPostTarget` legs per network.
- **Read pages read for everyone** (MEA-10): Social performance is `requireMembership`; its actions and each card's
  buttons are editors' (`PostCard readOnly`). Don't put `requireRole` on a page that only shows things.
- **A provider refusing a workspace's calls reaches the Inbox** (found 2026-10-28: LSI's Google credits ran out and
  the engine went quiet for days): `lib/llm/provider-health.ts` — the router records 402/credits, 429/quota and
  401/403/bad-key refusals per workspace and provider (`llm:refusal:<provider>`, at most one write per 10 min), a
  success clears it, and `lib/home.ts` shows "<Provider> is refusing this workspace's AI calls". Timeouts aren't
  refusals.

## ⚠ Windows end where the data does; rates have honest bases (2026-10-28, audit Phase 3, part 2a)
- **Per-post figures are 28-day windows** (MEA-14): `postPerformance` gives the impression-weighted position
  (`weightedPosition`) of the 28 days ending at the post's latest reading, `prevPosition` for the 28 before, and
  `clicks` summed over the window (`WINDOW_DAYS`). Single-day positions made "biggest movers" the noisiest days.
  `homeStats.avgPosition` is the same weighting over the workspace's last 28 days.
- **Like with like** (MEA-11): `publishedLastMonth` counts the SAME elapsed days of last month; weekly series end
  at the last day that has data (Search Console lags ~2 days), not "now".
- **Bases** (MEA-15): no cadence change on a zero earlier half; social impressions are impressions (reach no longer
  stands in) and the rate pairs engagement with impressions per reading; best time counts POSTS, not network legs;
  pipeline velocity is the median over ideas whose post published in the window (refresh ideas excluded, also
  from the funnel); the budget block is `generationsToday` against `DAILY_AI_BUDGET`. `sumOrNull` drops undefined.
- **A typed reading is one named day** (MEA-17): the manual entry has a date (default yesterday) and is refused
  where Search Console or GA4 already recorded that day for the post.
- **Posting timezone, said** (MEA-20): `lib/zoned-dates.ts` — `zonedMonthStart`, `zonedDayStart`,
  `formatZonedMoment` ("28 Oct, 00:50 EDT"). Month boundaries and printed engine times use the workspace's
  posting timezone and name it.

## ⚠ The audit, Topics and recommendations tell the truth about time (2026-10-28, audit Phase 3, part 2b)
- **YouTube audit** (MEA-12): cached per window AND connected channel (`youtube:audit:<days>:<channel>`); connected
  but no access token = an error saying the sign-in was refused (it read "not connected"); a failure is cached 10
  minutes (`youtube:audit_error:…`) so views don't re-run ~10 calls; `AuditVideo.reportPending` marks uploads
  inside the ~2-day Analytics lag with no row (a dash, not 0).
- **Topics** (MEA-13): the out rate is ONE cohort — of what was made in the window, how much is out (it divided
  everything published in the window by what was made in it, passed 100%, and could auto-raise a Topic's
  priority); clamped to 100. Measure → Topics names each column's window (counts all time; clicks, views and
  engagement over the range; position latest).
- **Recommendations** (MEA-16): each sweep RESOLVES open findings whose rule didn't fire (or fired with a different
  fingerprint — a bucket change), except rules that threw; `openRecommendations` sorts warning → opportunity →
  info (it sorted the strings, info first). Status values: open | accepted | dismissed | applied | resolved.

## ⚠ Shell copy says what was checked (2026-10-28, audit Phase 3, part 3a)
- **Connections is resolved like the providers** (SET-04): search/voice/video/YouTube keys fall back to the platform
  and env as the providers do; Writing counts only Claude/Gemini keys and shows "partial" while a provider is
  refusing calls (`providerRefusals`); storage reads `getStorageBackendSetting()` and flags local disk; mailboxes
  count only `status: connected`; analytics uses `gscConfigured` / `ga4Configured` (service accounts count).
- **Automation speaks plainly** (SET-13): function labels, not `fn=mode` tokens; the last cycle is summarised from
  its CycleReport (`cycleSummary`) in the posting zone; every mode/target/SEO/pause change redirects with a
  confirmation; mode buttons carry `aria-pressed`.
- **`stop(name)`** (lib/sentence.ts) adds the full stop only when the name doesn't already end one (SET-14).
- **Words from the actual condition** (SHL-12): the Inbox says "Everything is paused" when it is (never "The engine is
  running" then) and doesn't promise a digest without a connected mailbox; `/forbidden` takes `?need=ADMIN|EDITOR`
  (requireRole) or `?why=operator|member` and says which.
- **The engine pill** (SHL-03) shows the time today, "yesterday HH:MM", else "N days ago"; the ticker and feed name
  auto-advance, social posts written/queued, social ideation, holds and failures.
- **Inbox counts are totals** (SHL-05): `InboxData.counts` per group (images and claims filtered BEFORE the list is
  cut, with one query each for their audit records); groups show "Showing N of M".

## ⚠ Help, dates, outliers and the assistant stay current (2026-10-28, audit Phase 3, parts 3b and 4)
- **Help reads the navigation** (SHL-14): the guide's stage tabs come from `STAGES[...].tabs(...)` (`tabsOf`); when a
  page moves, fix Help's quick starts, shortcuts and the FAQ in lib/help.ts too — old paths there (Blog → Automation,
  Social → Workflow, Topics in Brand, a Review stage) were wrong for weeks.
- **One day format** (SHL-15): `formatDay(date, tz?)` → "28 Oct 2026"; moments via `formatZonedMoment` in the
  posting timezone. Don't print `toISOString().slice(...)` or a bare `toLocaleString()` to a person.
- **Outliers** (IDE-09, IDE-10): `OUTLIER_MIN_VIEWS` (1,000) — the indexer stores no score under it, averages Shorts
  and long-form separately and needs 3 of a format; lists filter on views; `outlierBand(null)` is "not scored".
  Research matches every indexed outlier per Topic and shows each group's true count. (Since 2026-12-05 the groups
  are the Topic filter under More filters; its counts are still over the whole set — "Research is one search".)
- **Social copy** (SOC-27): Approvals says whether new posts queue (auto-queue) or wait; Engage's unread list is
  "Not marked seen yet"; Distribute's queue count is a count query, not the 10 listed.
- **Assistant** (ENG-30): its example prompts are swapped for this workspace's held article, approved idea and
  Topic (`examplesFor`); keep every example backed by a tool that does it; the app map names social ideas,
  Topics and today's Distribute and Measure tabs.

## ⚠ Speed: no server code in the browser, quiet pollers, warm pages (2026-10-28, audit Phase 4, part a)
- **The platform list is `lib/zernio/platforms.ts`, import-free** (PRF-03): `lib/social/networks` (used by the composer,
  calendar and editor) imported it from `lib/zernio`, which pulls in `node:crypto` and the settings/database layer —
  every such page shipped a ~500 KB crypto polyfill, twice. A client component must never import `lib/zernio` (or
  anything that reaches `node:*`); "use server" action files are fine — the browser gets references, not code.
  After the change no chunk in `.next/static/chunks` contains pbkdf2.
- **Header pollers back off** (ENG-29): AiActivity polls every 5 s while something runs or right after a click or
  submit, otherwise the gap doubles to a minute; one chain at a time (a run number); nothing while the tab is hidden.
  EngineStatus skips its minute while hidden.
- **Per-request and short caches** (SHL-20): `getCurrentUser` is React `cache()` — once per render (server actions
  run outside the render scope and read fresh); `stripCounts` is cached 10 s per workspace in-process, so a badge
  can lag a click or two.
- **Routes are warmed at boot** (PRF-01): `instrumentation.ts` requests `WARM_ROUTES` once, signed out, 5 s after a
  production start, and logs `[warm] N of 31 routes answered`. Add a page there when it becomes a common landing.

## ⚠ Heavy pages: Engage keeps its lists, the board drops its panels (2026-10-28, audit Phase 4, part b)
- **Engage's three lists are kept between visits** (SOC-26, `lib/zernio/inbox-cache.ts`): conversations, posts with
  comments, and reviews live in `ApiCache` (`zernio:inbox:<ws>:<list>:<net|all>`, one-day expiry). Under two minutes
  old → served as is; older or marked stale → served at once and re-read in `after()`; no copy or `?fresh=1` (Refresh
  now) → read before rendering. A failed read keeps the copy and the page names the failure. The open thread (messages
  or comments) is always read live. `markInboxStale(ws)` runs after a DM reply, a review reply, a comment, a comment
  delete and every inbox webhook delivery — a new write path into the Zernio inbox must call it too. Freshness lives in
  the JSON (`readAt`, `stale`), never in `expiresAt`: other ApiCache writers purge expired rows.
- **An article idea's tags and merge are on `/ideas/article/[id]`** (IDE-20, editors; role-links lists it): every
  board card carried that form plus a list of every other open idea and 60 site pages. The card links there; the
  actions take `back=edit` and redirect with a flash (the board's inline use had none).
- **The board reads open ideas apart from closed ones** (IDE-20): up to 200 discovered/approved per table, priority
  (or outlier score) `nulls: "last"`, plus the 60 most recently changed closed ones. Header counts still come from
  `groupBy` over everything. Postgres sorts NULL FIRST under DESC — always say `nulls: "last"` on a nullable rank.
- **Performance pages its history** (PRF-02): 25 a page (`?page=`), total from a count query.

## ⚠ Lint is clean — keep it so (2026-10-28, audit Phase 4, part c)
- **`npx eslint .` reports no errors** (PRF-04; it was 59 — 48 at the audit). Run it with tsc before a commit.
- **Apostrophes in JSX text are `&apos;`** (react/no-unescaped-entities) — the usual way the count grows back.
- **"Now" in a server render comes from `lib/request-time.ts`** (`requestNow`, `daysAgo`): reading the clock once per
  request is right on the server, but the React Compiler's purity rule can't tell a server component from a
  client one. Client components keep the clock in state (SocialCalendar's `useMinuteClock`) and check "has it
  passed" in the handler (`hasPassed`).
- **No components created inside a component** (react-hooks/static-components): the editor's toolbar `Tool`, the
  Inbox's `FollowLink`, RSS's `ModeSelect`, Analytics' `Status` / `CredLine` are module-level. A component made
  during render is a new type each render, so React remounts it.
- **Refs are written in `useLayoutEffect`, not during render** (BlogBodyEditor's `latest`, RichTextEditor's
  `handlersRef`); the editor's seed is `useState(html)`. Elsie stores the popup's measured height with its
  position. SocialCalendar's mount flag is `useSyncExternalStore` (false for the server render and hydration).
- **Deliberate exceptions say why, in place**: Elsie's two layout steps and PostingSchedule's browser-only zone
  read keep `setState` in an effect; post-card images stay `<img>` (stored files are session-gated, and
  next/image's optimiser fetches without the session). `_name` bindings are allowed by the lint config.

## ⚠ The engine checks in; buttons say what happened (2026-10-28, audit Phase 5, wave 1, part a)
- **Every cycle that runs writes a check-in** (E-ENG-03, `lib/engine-heartbeat.ts`, WorkspaceSetting
  `autopilot:heartbeat`): idle, paused or busy — so "nothing to do" and "not running" differ. `runAutopilotCycle`
  writes it after the lock. The header pill turns red with "No check-in since …" after two hours (`SILENCE_MS`), its
  panel and Automation show the last check-in, and the Inbox warns (not while paused or with AUTOPILOT=off). The
  words live in import-free `lib/heartbeat-note.ts` because the pill is a client component.
- **Today's AI allowance is visible** (E-ENG-06): Automation shows "N of 20 unattended runs, resets at midnight
  <zone>"; the Inbox says when it's used. Only unattended work counts (`generationsToday`).
- **"Approved, but not being made" links to the dial** (E-IDE-05): `draftingBlockers` returns `{ text, href? }`.
  (Shown with the Stalled chip on, since 2026-12-05.)
- **Quick additions report back** (E-ART-19): Add FAQ, Add key takeaways, Suggest internal links and Link it
  redirect to `?tab=optimize` with `flash`/`flashErr` — already there, paused, protected, no site pages, the AI gave a
  placeholder (`placeholderProblem`), nothing usable, or what was added. A placeholder no longer wipes saved link
  suggestions.

## ⚠ Outliers show their base; Research rows and the header are quieter (2026-10-28, audit Phase 5, wave 1, part b)
- **One outlier chip** (E-IDE-11, `components/OutlierChip.tsx`): the multiple, its band when asked, and the views it
  rests on where the row doesn't show them (video idea cards read their seed's views — the board includes
  `sourceVideo.views`). No score reads "not scored": Intel printed a missing score as "0.0x" and four places as a
  bare "x". Don't format `outlierScore` by hand again.
- **Research rows: one "Make it an idea" button** (E-IDE-12): `ResearchIdeaForm compact` is a `<details>` with the
  format and Topic inside (it opens without JavaScript); the video page keeps the full form. Since 2026-12-05 the
  rows that carry it are Bookmarks' — Research's own search has ONE Make an idea button, in its pane.
- **The header is calmer** (E-SHL-04): role, email, settings and Sign out are behind the avatar
  (`components/AccountMenu.tsx`, closes on navigation, click-away and Escape); "+ Channel" shows only to editors
  whose studio shows (`studioState().show`).

## ⚠ One date style; the sync names what it couldn't match (2026-10-28, audit Phase 5, wave 1, part c)
- **Dates go through `lib/zoned-dates.ts`** (E-SHL-16): `formatZonedMoment(at, tz)` for a moment ("28 Oct, 09:46 EDT")
  in the posting zone, `formatDay` / `formatShortDay` for a date (UTC unless a zone is given — a stored date-only value
  never moves a day). Raw `toISOString().slice(...)`, zone-less `toLocaleString` and en-US dates were swept from the
  assistant, audit, experts, the editor's comments and versions, brand, Drafts, scripts, YouTube, Keywords, Settings,
  production pages, the report's feed, the Analytics tab and the Inbox's cards. `zoneLabel` takes the first locale
  with a real abbreviation (en-GB alone printed New York as "GMT-4").
- **Unmatched pages are kept** (E-MEA-10, `analytics:unmatched`): each sync that read anything stores the 15 busiest
  pages that matched no post (URL variants added, Search Console's full address kept). The Analytics tab lists them
  with their traffic; a full address can be linked to a PUBLISHED article with NO live URL
  (`linkUnmatchedPageAction`, ADMIN, audited) — an existing URL is never replaced, and a GA4-only path can't be linked.

## ⚠ Connecting checks it's the right site (2026-10-28, audit Phase 5, wave 1, part d)
- **Site checks at connect** (E-MEA-11, `lib/analytics/site-check.ts`): Google's verify only proves access, so a
  property of another website verifies fine and then reports its traffic (CF's wrong GA4 property). Saving Search
  Console compares the site with this workspace's website; saving GA4 reads the property's web streams (Analytics
  Admin API) and compares those. The website is INFERRED — the WordPress connection, else the host most published
  articles live on, else site pages — so a mismatch is a warning on the tab, never a refusal; no evidence, or an
  unreadable Admin API, means no warning rather than a guess.
- **YouTube says what was connected**: the connect message names the channel's public video count, and says plainly
  when it's zero (LSI connected an empty channel). `youtubeConnectedMessage` in lib/youtube/oauth.ts.

## ⚠ The kill switch is visible; the board can be searched (2026-10-28, audit Phase 5, wave 2, part a)
- **The pause shows on every page** (E-ENG-14): a red line under the header in `(app)/layout.tsx` while
  `isGloballyPaused` — admins get "Resume on Automation", others are told an admin can.
- **Unschedule all social posts** (E-ENG-14, `unscheduleAllSocialAction`, ADMIN, asks first via
  `?confirmUnschedule=1`, audited `social.unscheduled_all`): scheduled → draft, KEEPING `scheduledAt` — a dated
  draft is never auto-queued, even under full autonomy, and Queue all restores it at its time while still ahead.
  Posts already `publishing` are left alone; articles aren't touched (the confirmation says how to hold them). This
  is not the SOC-04 hold state — that still waits on the owner.
- **Board search, Topic filter and order** (E-IDE-02): `/ideas?q=&topic=<id|none>&sort=priority|newest|source`,
  applied in the queries (`loadIdeasBoard`); a Topic shows only its lane, a search hides lanes it emptied, header
  counts stay whole-board. The per-Topic page links to its lane. E-ART-01 (safe editing) shipped as ART-01/03.

## ⚠ Triage many at once; approvals scale and talk (2026-10-28, audit Phase 5, wave 2, part b)
- **Bulk triage on the board** (E-IDE-01, `actions/ideas-bulk.ts` `bulkIdeasAction`, editors): each selectable card has
  `<input name="sel" value="<format>:<id>" form="idea-bulk">` — the toolbar (`components/IdeaTriage.tsx`) is that form, so the
  cards stay server-rendered and their own forms untouched. Approve / Reject / Tag (or "no Topic") / Delete (asks first;
  the server wants `confirm=yes`). Each table keeps its OWN open states (`RULES`, mirrored by the page's `canSelect`): a drafted
  or merged article, a scripting video, a drafted social idea is never selectable or moved; approvals and rejections are
  audited per idea with `bulk: true`, a delete once as `ideas.bulk_deleted`. It returns to the same view (`back`, held to /ideas).
  Keys (never while typing): j/k move between visible cards (`data-idea-card`), x ticks, a/r press the card's own
  `data-key` button, ? lists them. A lane has "Select all N open" (`data-lane-toggle`).
- **Approvals scale** (E-SOC-02): `approvePost` / `requestChanges` in `actions/social-workflow.ts` are the ONE path for the
  card buttons, "For a time…" and `bulkReviewSocialAction` (ADMIN; pending posts tick into `components/ApprovalBar.tsx`).
  Both claim the decision in a conditional update, so a second reviewer changes nothing; the bulk path decides PENDING
  posts only (`from`), so a stale tick can't approve one a reviewer just sent back. A reviewer's time (`at`, read in
  the posting zone) must be ahead and wins over the requested time and the queue (`timeChosen: true`, kept even when a
  network rule leaves it a draft). A bulk send-back needs a note; it goes to each author.
- **Each post has a review thread** (`SocialPostComment`, migration `20261028130000_social_post_comments`): Request changes
  writes its note there (`kind: "changes"`) as well as `reviewNote`; `addSocialPostCommentAction` (editors) notifies whoever is
  on the thread, else the admins. Shown on Approvals and the post's edit page (`PostThread`, `lib/social/post-comments.ts`).
  No edit or delete — it's the review record. The assistant's own approve tool (lib/assistant/tools.ts) is separate.

## ⚠ The queue can be rearranged; the calendar shows everything (2026-10-28, audit Phase 5, wave 2, part c)
- **Queue tools** (E-SOC-05, `bulkPostsAction` ops `shift` / `moveto` / `reslot` / `shuffle` in `actions/social-lists.ts`, editors):
  only `status: "scheduled"` posts move (never one `publishing`), only to a moment over a minute ahead, each update
  conditional on the post still being scheduled. Shift and Move-to-day keep each post's WALL-CLOCK time in the posting
  zone (`zonedParts` → `zonedTimeToUtc`, so 09:00 survives a clock change) and mark it `timeChosen: true`; Re-slot puts
  them in the earliest free slots in their current order (`claimNextFreeSlot`, `timeChosen: false`); Shuffle reorders
  the same times (each time keeps its own `timeChosen`). `swapQueuedPostsAction` (the rows' earlier/later buttons)
  swaps two posts' times in one transaction, conditional on both still holding the times the page showed. All
  audited `social.queue_rearranged`.
- **The calendar shows everything** (E-SOC-12): `CalendarPost.kind` is scheduled | proposed (a draft with a time) |
  held (pending or changes — dashed amber, not draggable, links to Approvals) | draft (the tray). Pending posts are read
  for the calendar only; the page's Drafts list still leaves them to Approvals. Filters (network, category,
  campaign, "show proposed and held") are client-side and mirrored in the URL (`net`, `cat`, `camp`, `ghosts=0`).
  Ticked chips move together: drag one and the rest shift by the same days (a day drop) or the same delta (an
  exact drop), one server call each; a refused one goes back. ⚠ Keep the filter a module-level function and the
  derived lists in `useMemo` — the React Compiler lint refuses memos built on a closure.

## ⚠ One range for Measure; one shell poll; links are checked at build (2026-10-28, audit Phase 5, wave 2, part d)
- **One date range** (E-MEA-01, `lib/measure-range.ts`, `components/RangePicker.tsx`, `actions/measure.ts`): presets 7/28/90/365,
  custom whole days in the posting zone (both ends included, at most 730), and `compare=1`. URL first (`range`, `from`,
  `to`, `compare`), then the cookie `mys.measure_range` the picker sets (so tabs keep it without their links carrying it),
  then 90 days. On Measure, Insights (each ranged figure gets its previous-period line; cadence and WIP say they read
  now), Topics, Social performance and the YouTube audit (nearest of its windows, said). `MetricsRange` has an
  optional `until`, and every collector filters through `within(range)` — a new collector must too, or a custom range
  and the previous period silently run to now. Reports keep their own per-report ranges. Since 2026-12-06 Measure's
  Summary draws the picker as four preset buttons and Other dates (`MeasurePeriod`, the same action and cookie) and
  always compares with the period before.
- **One shell poll** (E-SHL-01): `/api/shell` (and `/api/ticker`, its old name) returns the engine pill's events and
  state, the unread count and the strip's badges for the ACTIVE workspace; `components/ShellPoll.tsx` publishes the
  layout's values, then polls every minute while visible, into `lib/shell-live.ts` (import-free) — EngineStatus,
  `UnreadBell` and StageStrip read it with `useSyncExternalStore`. An answer for another workspace is ignored. AiActivity
  keeps its own seconds-long poll. Elsie's count still comes with the layout.
- **Links are checked at build** (E-SHL-02, `scripts/check-routes.mts`, `npm run check:routes`, run by `prebuild` with
  check:guide — so Railway's build fails on a broken link): every rail entry, stage tab, Help and Inbox link and Elsie step
  must land on a page that isn't redirect-only, and `roleNeededFor` must equal the page's gate (its own requireRole or
  a layout's; comments are ignored). A page that turns a role away with a message instead says `// gate: EDITOR` (the
  assistant does).

## ⚠ The Inbox can be snoozed and shared out (2026-10-28, audit Phase 5, wave 2, part e1)
- **Snooze** (E-SHL-03, `InboxSnooze`, migration `20261028140000_inbox_snooze_assign`): a day, three days or a week, this
  person's Inbox only. A snoozed item leaves the lists AND the true counts (so the header stops counting it) and is
  listed under "Snoozed" with Bring it back. **Assign to me** (`InboxAssignment`, one person per item, everyone sees it;
  anyone can take it over, only the holder lets go). Actions in `actions/inbox.ts` (editors); item keys from
  `inboxKey` in `lib/inbox.ts` — `post:` `article:` `image:` `citation:` `invite:`. Pass `userId` to `getInboxData` for
  snoozes to apply (the assistant's calls don't).
- **One card per article**: a held article's open questions fold into its card; the question cards are for articles
  that aren't held. **Waiting on an admin**: for anyone but an admin, post approval sits at the bottom under that
  heading. A cut list links to its full page where there is one ("see all").
- **The route check depends on nothing but the tree**: routes are matched most-specific first, as Next.js does —
  first-match in directory order passed on Windows and failed both Railway builds of part d (Linux readdir order
  resolved /social/approvals to /social/[id]). `CHECK_ROUTES_REVERSE=1` walks backwards to prove it.

## ⚠ The assistant's proposals are cards with a bound Yes (2026-10-28, audit Phase 5, wave 2, part e2)
- **Server-built confirm cards** (E-ENG-01, `lib/assistant/preview.ts` `buildPreview`, `components/ConfirmCard.tsx`): a
  proposal's card shows the tool, the post's real text, networks and time in the posting zone (from `postId`), the
  article, its state and live URL and its featured image (from `articleId`), a parsed `at`, and the other arguments —
  built from the database, never from the model's description. The `confirm` step carries `nonce`, `preview` and
  `expiresAt` (15 minutes); the dock and the thread page draw the same card.
- **A Yes is bound to its proposal**: the card's Yes sends `confirm: <nonce>` (dock → `/api/assistant`, thread page → a
  hidden field); a nonce for another card runs nothing and keeps the waiting proposal; a nonce with nothing waiting is
  told so — both answered in code, not by the model. A typed bare yes still answers the waiting proposal.
- **Checked again before running**: on yes the preview is rebuilt (and the role re-checked); a post or article gone,
  a post already sent, or a time now past means `not run: …`. A proposal whose preview already has a problem isn't
  made (`not proposed: …`). New tool arguments a card should show: name them `postId` / `articleId` / `at` / `text`.

## ⚠ Articles have a real publishing calendar (2026-10-28, audit Phase 5, wave 2, part e3)
- **`/blog/calendar`** (E-ART-07, Publish → Blog calendar, `components/ArticleCalendar.tsx`): a month (`?month=YYYY-MM`) laid
  out on the SERVER in the posting timezone — published articles at their time, scheduled ones, each week's publish day
  (`autopilot:publish_day`) — with articles at final approval and no time underneath. Every scheduled or waiting article
  names what would stop it publishing: `blockingChecks`, and "no website connected" (with a banner) when there's no
  WordPress. Admins drag one to a day, use its date field, or ✕ it off.
- **`rescheduleArticleAction(id, day | null)`** (`actions/article-calendar.ts`, ADMIN, final approval only — setting the time
  is the approval to publish): the browser sends a posting-zone DAY; the server keeps the article's time of day there
  (09:00 when it had none), refuses a day that has passed, audits `blog.scheduled` / `blog.unscheduled` (`via: calendar`)
  and notifies like the editor's Schedule.

## ⚠ Who did what is visible; admins hear about security changes (2026-10-28, audit Phase 5, security part 1)
- **Audit log** (E-SEC-05, Settings → Audit log, `/admin/audit-log`, `lib/audit-log.ts`): filter by person (or "the engine" =
  `actorId: null`), action prefix, entity type and whole posting-zone days; a person's activity summary; CSV of the same
  view at `/admin/audit-log/export` (≤10,000 rows; ⚠ a route handler isn't covered by the admin layout, so it calls
  `requireRole("ADMIN")` itself; `csvCell` defuses a leading = + - @).
- **Security notices** (E-SEC-12, `lib/security-notices.ts`, notification kind `security`, admins only, emailed by default):
  sent FROM `writeAudit`, so every path that records `membership.role_changed`, `membership.added`/`invited` as ADMIN,
  `membership.entered`, `api_key.saved`/`removed` or `integration.adopted` tells every other admin. A new security-relevant
  action needs its audit row and a line in `securityTitle`. Key saves are now audited at all — name and a 10-hex sha256
  fingerprint, never the key; People invitations are audited like the assistant's.
- **Editing banner and stale-tab guard** (E-SEC-13): admin pages say "Editing <workspace>" with its id. Server actions
  write to the ACTIVE workspace (cookie), so when the shell poll answers for another workspace (a switch in a second tab)
  `publishStale` fires and `components/WorkspaceGuard.tsx` covers the page until reload — on every app page, not only
  admin ones. (Forms don't carry the workspace id; the guard is the protection.)
- **Roles** (E-SEC-17, Settings → Roles, `/setup/roles`, any member): a capability table and the role-gated pages from
  `ROLE_PAGES` in `lib/role-links.ts` — keep the table's claims true when a gate changes.

## ⚠ Rate limits and security headers (2026-10-29, audit Phase 5, security part 2)
- **Rate limits** (E-SEC-10, `lib/rate-limit.ts` `hit(name, id)` → `{ ok, retryAfter }`; fixed windows in Redis, in-process
  without it; never throws): sign-in 30/min per address and 10/min per account (a limited try fails like a wrong
  password, in `authorize`), sign-up 10/min per address, reset requests 10/min per address and 3 per 15 min per account
  (same "check your email" screen either way), reset/verify tokens 20/min per address, verification resends 3 per
  15 min, webhooks `RATE_LIMIT_PER_MINUTE`×5 per address (429 + Retry-After before any secret is checked), `/api/v1`
  `RATE_LIMIT_PER_MINUTE` per person. The address is the first `x-forwarded-for` hop (Railway's proxy). A new public
  or auth endpoint should take a limit too.
- **Security headers on every response** (E-SEC-02, `next.config.ts` `headers()`): CSP `object-src 'none'; base-uri 'self';
  frame-ancestors 'self'`, X-Frame-Options SAMEORIGIN, nosniff, strict-origin-when-cross-origin, Permissions-Policy with
  camera/microphone/geolocation/payment off. Scripts on pages are held to a per-request nonce by `src/proxy.ts` since
  2026-11-24 (section "Scripts on pages run only with the page's nonce"); style/connect stay open. ⚠ Corrected 2026-11-03
  (growth part cg): "stored files keep their own sandbox CSP on top" was FALSE — a next.config header replaces the same
  header from a route, so the general CSP overwrote it. The CSP now skips `OWN_CSP_PATHS` and those routes send a
  complete policy (`lib/csp.ts`; see the cg section). Every raw-HTML render is a sanitised body or a fixed string; the brand colour is hex-checked.
- **Safe fetching** (E-SEC-01): the video assembler's clip download goes through `safeFetch` too; the remaining raw
  fetches are provider-returned outputs (Veo) or fixed Google endpoints.

## ⚠ API tokens, key history, idle members (2026-10-29, audit Phase 5, security part 3)
- **`/api/v1` takes a workspace token** (E-SEC-16, `ApiToken`, migration `20261029090000_api_tokens`, Settings → API tokens,
  `/admin/api-tokens`, ADMIN): `Authorization: Bearer mys_…`, read or read-and-write; only the sha256 is stored and the token is
  shown once, in the form's answer. Every v1 route asks `apiCaller(req, "read" | "write")` (`lib/api-auth.ts`) — a token acts
  as the admin who made it, a revoked one is a 401 at once, a read token writing is a 403, `lastUsedAt` is written at most
  once a minute; a signed-in session still works (write needs an editor). Made and revoked tokens are audited and tell the
  other admins (`securityTitle`). A new v1 route must go through `apiCaller`, never `auth()` alone (`eval:mcp-signin` checks each).
  ⚠ **A workspace on hold answers 423** (2026-12-12, the owner's "Yes, fix it"; `closedTo`, shared with `/api/mcp`) with the
  hold's own sentence, to its tokens and its signed-in members — the operator's excepted, as on the pages. Until then a token
  went on reading a paused workspace, and Producer Studio could still send it videos. ⚠ Not 403: Producer reads a 401 or 403 as a bad token and tells
  its person to make a new one; any other 4xx it shows in our words.
- **Each key shows its history** (E-SEC-03, `lib/key-history.ts` from the `api_key.saved`/`removed` audit rows): who saved it,
  when, its age and fingerprint — never the key; over 180 days it says to consider replacing it; a key saved before key
  changes were recorded says so. **Rotation checklist** (`rotationChecklistAction`, `security:rotation_since`): after a leak,
  start one and each stored key ticks off once it's been replaced since. There is no live "test the key" button — it would
  spend the tenant's credits.
- **Access review** (E-SEC-18): `getCurrentUser` refreshes `User.lastActivityAt` at most hourly; People flags active members
  not seen in 60+ days (`IDLE_DAYS`) — or never signed in, counted from joining. Nothing is revoked automatically.

## ⚠ Incident mode; shared accounts wait for the operator (2026-10-29, audit Phase 5, security part 4)
- **Incident mode** (E-SEC-06, Settings → Incident, `/admin/incident`, operator only, `actions/incident.ts`, `lib/incident.ts`): the
  operator writes what happened and picks steps — sign everyone out, void open invitations (expired, rows kept), revoke every
  API token, disconnect YouTube and Analytics sign-ins (`RECONNECT_KEYS`; Drive storage is left alone) — each with its count
  shown first, behind a confirmation. Every workspace's audit log gets `security.incident_declared` with its own counts (so its
  admins are told) and admins see a red banner until the operator ends it (`security.incident_ended`; nothing is undone).
- **Signing everyone out is a moment, not a list** (`security:sessions_valid_after`, platform Setting): the jwt callback in
  `auth.ts` stamps `signedInAt` at sign-in and returns null (Auth.js clears the cookie) for a session signed in before that
  moment — sessions from before the check existed carry no stamp and count as old. 30 s settings cache, so it lands within
  that window on every replica. With no moment set it does nothing, so deploying it signed nobody out.
- **Unclaimed accounts** (E-SEC-15, `/admin/unclaimed`, from Workspaces, `lib/unclaimed-accounts.ts`): mailboxes on the shared
  Unipile team and profiles on the PLATFORM Zernio key that no workspace owns. The operator assigns each (re-read at assign
  time, audited `integration.adopted`, so the workspace's admins hear). A profile named `ws_<id>` goes back only to that
  workspace; one whose workspace is deleted is never assignable; a workspace with its own Zernio key or a profile can't take
  one. ⚠ **Refresh from Unipile no longer adopts unclaimed mailboxes for anyone** — the operator's refresh used to pull them into
  whatever workspace the cookie said.

## ⚠ Stored files have an owner (2026-10-29, audit Phase 5, security part 5)
- **`storage.put(name, data, type, owner)` — `owner` is required** (E-SEC-11, `OwnedStorage` in `lib/storage/index.ts`): the
  workspace whose members may open the file, recorded as a `StoredObject` row (migration `20261029110000_stored_object_owner`,
  `recordOwner` in `lib/storage/owners.ts`). Pass `null` only for a file that belongs to no workspace. Every caller passes
  its workspace — uploads, media, social and caption images, logos, brand documents, generated images, voiceovers, Veo
  output, assembled and branded videos. The providers themselves (`localProvider`, `gdriveProvider`) don't record owners;
  never call their `put` from feature code.
- **`/uploads/<key>` and `/api/files/<key>` ask `mayOpen`**: an owned file opens for active members of its workspace (any of
  them, whichever workspace is active) and the platform operator; anyone else gets 404 (not 403 — no confirmation it
  exists), checked before Drive is called. ⚠ **Files stored before 2026-10-29 have no owner row and keep the old rule** (any
  signed-in member; keys are unguessable). Owners were deliberately NOT back-filled — guessing the owner of LSI's and
  CF's files from references could lock a tenant out of its own images; a back-fill is the operator's call.
- **The back-fill, the operator's call** (2026-11-24, the owner's "Yes, dry run"): Settings → **File owners**
  (`/admin/file-owners`, operator only). `planOwnerBackfill` (`lib/storage/owner-backfill.ts`) READS every place a
  workspace's rows point at a stored file — workspace logo, brand logo URL, Media library, brand documents, posts and
  their per-network media, post templates, article images and pictures inside article bodies, video assets, research
  files, renders, branded shorts, thumbnails, YouTube uploads, audience avatars, the swipe file — and traces each to its
  workspace (its own `workspaceId`, its channel's, or its post's). A file with no owner row used by exactly ONE
  workspace is a candidate; used by two or more it's ambiguous and left alone; one nothing references isn't seen
  (storage isn't listed) and keeps the old rule. A file owned by one workspace but used only by another is listed,
  never changed. Reading the page writes nothing. **Give them owners** (a tick, then `applyFileOwnersAction`) re-plans
  and writes rows with `skipDuplicates`, so a row written meanwhile is never replaced; audited `storage.owners_backfilled`
  in each workspace. ⚠ A new place that stores a file reference must be added to `collectRefs`, or its pre-10-29 files
  read as unreferenced (safe: they keep the old rule, but aren't offered).

## ⚠ Two-factor sign-in (2026-10-29, audit Phase 5, security part 6)
- **TOTP on node:crypto** (E-SEC-07, `lib/totp.ts` — checked against RFC 6238's vectors; no dependency) and `lib/two-factor.ts`:
  the secret is stored AES-GCM encrypted (`blog-crypto`, TOKEN_ENCRYPTION_KEY) on `User.totpSecret`; `totpEnabledAt` means on;
  `totpLastStep` is claimed in a conditional update so a code works once; `totpRecovery` holds ten sha256 hashes, each removed
  (conditionally) as it's used. Migration `20261029120000_two_factor`.
- **Sign-in is two steps**: `authorize` throws `SecondFactorRequired` (a `CredentialsSignin` with `code = "second_factor"`) when
  the password is right and two-factor is on — so posting a password straight to `/api/auth/callback/credentials` never makes a
  session. The sign-in page catches it, sets `mys.2fa_pending` (a five-minute HMAC token naming the user, path `/signin`) and asks
  for the code; step two calls `signIn("credentials", { pending, code })`. Codes are rate-limited (`totpPerUser`, 10 per 5 min).
  ⚠ Google SSO (if ever enabled) doesn't ask for the code — Google's own two-factor applies there.
- **Set up at `/account/two-factor`** — in the `(auth)` group, OUTSIDE the app shell, because a workspace that requires it
  (`security:require_2fa_admins`, People → "Require it"; the admin must have it on first) sends its admins there from
  `requireMembership` — every page, action and route — until it's on. Editors and viewers aren't held. An admin can't turn it
  off while a workspace they administer requires it. ⚠ New recovery codes reach the page through a two-minute, encrypted,
  httpOnly cookie scoped to it (`CODES_COOKIE`) and a redirect to `?codes=1` — NOT useActionState: the page re-renders into its
  "on" branch and threw the client state (and the codes) away before anyone saw them.
- People shows "two-factor on" / "no two-factor" (admins); the platform operator gets **Turn off two-factor** for someone who
  lost their phone and codes (`resetTwoFactorAction`). Turning it off, a reset and the requirement changing are audited in each
  workspace the person belongs to and sent to its admins. The operator's own account gets an amber nudge — NOT forced: the
  audit asked for "required for the operator"; forcing it is the owner's call.


## ⚠ Every stored secret is on the keyring (2026-10-31, audit Phase 5, security part 7)
- **`lib/keyring.ts`** (E-SEC-04): `TOKEN_ENCRYPTION_KEY` is the current key (new secrets are written with it);
  `TOKEN_ENCRYPTION_KEY_PREVIOUS` (comma-separated) holds older keys that are still READ, never written. A key's id is
  the first 8 hex of `sha256("mys-keyring:" + key)` — nothing else to configure. `blog-crypto`'s `encryptSecret` now
  writes `{kid, iv, tag, data}`; a value from before has no `kid` and is opened by trying each key (GCM's tag decides).
- **Secret settings are sealed at rest by the db client** (`lib/db.ts`, a `$extends` query hook on Setting and
  WorkspaceSetting): keys matching `isSecretSetting` — `api_key:*`, `email:smtp`, `*:api_key`, `*:client_secret`,
  `*:webhook_secret`, `*:service_account`, `*:password` — are stored `enc:v1:<kid>:<iv>:<tag>:<data>` on every
  create / update / upsert / createMany / updateMany, and every read returns the plain value. So `getSetting`, the pages
  that query the tables directly and the webhook's secret scan all see plain text unchanged. A plain row from before
  reads as it is (read-both); `*:refresh_token` rows stay their callers' sealed JSON. ⚠ Don't filter a secret setting
  by `value` in a `where` (it's ciphertext in the table); `value: { not: "" }` is fine. ⚠ `baseDb` is the client
  WITHOUT the hook — only for the keyring sweep and the Auth.js adapter; never read a secret through it.
- **A secret no configured key opens reads as not set** (`""`, logged once per key id) — never as ciphertext handed to a
  provider. With no `TOKEN_ENCRYPTION_KEY` at all, secret settings are written plain (as before) with a warning, and
  `encryptSecret` refuses (WordPress, Google sign-ins and two-factor can't be saved).
- **Settings → Keyring** (`/admin/keyring`, operator only; `lib/keyring-sweep.ts`): counts per place (settings, Google
  sign-ins, WordPress passwords, two-factor secrets) by state — current key / older key / no key id yet / not encrypted /
  can't be read (listed with workspace, setting name and key id; never a value) — and **Re-encrypt** behind a tick. Each
  row is replaced only if it still holds the value that was read (a save in between wins and is counted); affected
  workspaces get a `security.keyring_reencrypted` audit row (no notice — no key changed). ⚠ **The operator runs it, never
  an agent**: it rewrites LSI's and CF's secrets. Until it's run, production's existing keys stay plain text.
- **Rotation**: current key → `TOKEN_ENCRYPTION_KEY_PREVIOUS`, new key → `TOKEN_ENCRYPTION_KEY`, deploy, Re-encrypt,
  then drop the old key once no row shows it ("nothing uses it — safe to remove" on the page). Removing a key in use
  makes those secrets unreadable; they'd have to be entered again.

## ⚠ Deleting a workspace keeps it for 30 days (2026-11-01, audit Phase 5, security part 8)
- **Soft delete** (E-SEC-14, `lib/workspace-lifecycle.ts`, migration `20261031100000_workspace_soft_delete`): both delete
  paths — an admin's Settings → Delete (the registry's `workspace.remove`) and the operator's Workspaces → Delete — call
  `softDeleteWorkspace`: `deletedAt`, `deletedById`, `purgeAfter` = +`RESTORE_DAYS` (30), the engine's global pause ON with
  the earlier state kept in `pausedBeforeDelete`. Audited once as `workspace.deleted` (the registry's `auditsItself` skips
  `entity.deleted`); its other admins get a security notice; a tenant admin's delete tells the operator (`tellOperator`: an
  Inbox notification in a live workspace of theirs, emailed per preferences).
- **A deleted workspace is no one's to open**: `getCurrentUser` includes only memberships of live workspaces, so
  requireMembership, the switcher, file access (`mayOpen`) and every page skip it; `activeWorkspaceIdFor`, Settings'
  own workspace list and app mail's mailbox choice (`appEmailFor`) filter `workspace: { deletedAt: null }` too — ⚠ so must
  any new query of a person's memberships. Its API
  tokens are refused (`apiCaller`), its invitations can't be claimed or shown, nobody can be added or entered into it, and
  the unclaimed-accounts queue won't give it anything. A member whose only workspace it was lands on /onboarding/workspace,
  which names it and the restore deadline. Sweeps that list workspaces take `deletedAt: null` (analytics, autopilot,
  digest, rollup, recommendations, account health, social performance); the pause stops the per-entity ones (social
  publish, jobs). ⚠ A new sweep that lists workspaces must filter `deletedAt: null` too.
- **Restore** (operator, Workspaces → Deleted): clears the fields and puts the pause back as it was; tokens and invitations
  work again. Refused once a purge has started.
- **Purge** (the metrics sweep's `purgeDueWorkspaces` after `purgeAfter`, or the operator's typed "Purge now"), claimed by a
  conditional `purgeStartedAt` (re-runnable after an hour if it died): Google refresh tokens revoked (`oauth2.googleapis.com/
  revoke`; 400 = already invalid, counted done), Unipile mailboxes DELETEd at the platform's Unipile, the Zernio profile
  DELETEd at the platform's Zernio — ⚠ unless the workspace has its own Zernio key (that account is the company's; left
  alone and said so), stored files removed (`storage.remove`, local unlink or Drive DELETE), then the rows. Every step is
  attempted and recorded (`workspaces:purged`, last 50) for the Purged list and the operator's notice. ⚠ `StoredObject.
  workspaceId` is now nullable with SetNull: a file whose removal failed outlives the workspace with no owner and only the
  operator can open it — never the legacy "any signed-in member" rule (that's for files with NO row).
- **Export** (`/api/workspaces/[id]/export`): the workspace's admins (live) or the operator (any, deleted included) get one
  streamed JSON file — every model with a `workspaceId` (from Prisma's DMMF, caches and the job queue left out) plus its
  channels' rows, members with their email. Never a secret: password/token/secret fields dropped by name, secret settings
  `[not exported]`. Linked from Settings → Workspace, the delete copy and the Deleted list; audited `workspace.exported`.

## ⚠ Who may join, how they sign in, when idle access ends (2026-11-01, audit Phase 5, security part 9)
- **`lib/access-policy.ts`** (E-SEC-08, E-SEC-18), set on Settings → People → Access (`saveAccessPolicyAction`, admins;
  audited `security.access_policy_changed`, which tells the other admins):
  - `security:allowed_domains` — invitations and new members only at these domains (`joinRefusal`): the People invite,
    the assistant's `invite_member`, the operator's add-member and **`claimInvitation`** (an invitation from before the rule
    is held to it). Existing members outside are flagged on People, never removed. An admin must keep their own domain in.
  - `security:require_google_signin` — only when the install has Google SSO (`ENABLE_GOOGLE_SSO` + client id/secret):
    `authorize`'s password path throws `GoogleSignInRequired` (`code = "use_google"`) for anyone actively in a live
    workspace that requires it; the sign-in page says to use Google. ⚠ The platform operator is exempt — the way back in.
    Off on this install today (SSO isn't enabled), so the box is disabled with the reason.
  - `security:auto_expire_days` (60/90/180, off by default) — `expireIdleMembers`, in the metrics sweep: active EDITORs
    and VIEWERs whose last activity (or joining, if never seen) is older are revoked (`membership.expired`, admins told).
    ⚠ Never an ADMIN (a workspace can't lock itself out) and never the operator.
- SAML / per-workspace identity providers are NOT built (E-SEC-08's "later"); Google is the install's one SSO.

## ⚠ Ideas: drafting order, Not yet, stale flags, lane health (2026-11-01, audit Phase 5, growth part a)
- **Priority is the lever** (E-IDE-08): `DRAFT_ORDER` (lib/idea-drafting.ts) — highest `priority` first, unscored last, then
  the longest-waiting — is what the autopilot and Auto-draft approved use; the board numbers approved articles the same way
  ("next in line", "#2 in line", with a day since 2026-12-31; a site change takes no place). Discovery's `ideationCells` sorts emptiest-first WEIGHTED by
  the Topic's priority (`open / (1 + priority)`), so a priority-2 Topic is kept three times as full as a priority-0 one.
- **Not yet** (E-IDE-25): an approved article or social idea goes back to Discovered without being rejected (audited
  `ideas.snoozed` / `social.idea_snoozed`; a social idea's `approvedAt` is cleared).
- **Stale triage** (E-IDE-23, lib/home.ts — so the Inbox AND the digest): the triage card adds "· N waiting more than a
  week" (discovered and untouched 7+ days — `updatedAt`, so a "Not yet" restarts the clock); a WARN card "N approved ideas aren't being made" (since 2026-12-31 only `stuckIdeas`, "An approved idea says when its turn comes") names the drafting blocker when
  there is one. ⚠ An article idea keeps no approval time — its `updatedAt` stands in (any edit resets it).
- **Lane health** (E-IDE-20, lib/lane-health.ts) in each Topic lane's header: last idea, approval rate (approved / drafted /
  merged out of all decided), articles published + social posts sent under the Topic, and the 7+-day backlog in amber.

## ⚠ Pause the social queue only; failed sends are told at once (2026-11-01, audit Phase 5, growth part b)
- **Social queue pause** (E-SOC-06, `lib/social/queue-pause.ts`, Settings → Automation → Social queue, admins):
  `social:queue_paused` = `{since, by, note}`. `publishDueSocialPosts` skips those workspaces alongside the global pause, and
  the evergreen recycler adds nothing to them; articles, discovery and every other dial carry on. Shown on Automation, the
  Queue page and as a WARN Inbox card. ⚠ **Resume** asks what to do with posts whose time passed while paused (they'd all go
  out at once): "put them in the next free slots" (default — `claimNextFreeSlot` in order, `timeChosen` false; one with no
  free slot goes back to Drafts with its time, never out) or "send them now". The setting is cleared only after the moves.
- **Failure alerts** (E-SOC-22, `lib/social/send-alerts.ts`): every place a post's status is rolled up from its legs — the
  send, the stuck-send reconciler and the Zernio webhook — calls `alertSendFailure`: a `publish_failed` notification to
  admins and editors linking the post (to retry), and when a leg's error reads like a lost connection an `account_broken`
  one linking Connections. Both de-duplicated for a day by notify (`DEDUPE_HOURS`; reconnect per network). Never throws.

## ⚠ Polling backs off; long strips fold; the Inbox streams; notices roll up (2026-11-01, audit Phase 5, growth part c)
- **Poll pacing** (E-PRF-04, `components/poll-pace.ts`): `pollDelay(base)` — base while someone's using the page, ×4
  after 5 idle minutes, ×10 after 30 (input anywhere counts). ShellPoll (`/api/shell`) and AutoRefresh schedule with it via
  `setTimeout`, never poll a hidden tab, and read at once on becoming visible or on the first input after an idle spell.
  The script agent panel skips hidden ticks. ⚠ A new poller uses `pollDelay` and checks `document.hidden`.
- **Stage strip "More ▾"** (E-SHL-13): a stage with more than `INLINE + 1` (7) tabs shows the first 6 inline between
  phone and `xl` widths and folds the rest into a More menu with their badges summed (red if any is urgent); the tab
  you're on is never folded; phones keep the scrolling row and `xl` shows everything.
- **The Inbox streams** (E-SHL-14): Results (the weekly series and post performance, its slowest reads) is an async
  section behind `<Suspense>` so the cards that need someone arrive first. (Its own `loading.tsx` skeleton went on
  2026-12-18 with every other one: the page you're on stays until the next is ready — "No blank page between sections".)
- **Notification roll-ups** (E-ENG-18, lib/notify.ts): `DEDUPE_HOURS` covers approvals, decisions, schedules, publishes and
  failed generations as well as failures — one item per kind, thing and title a day. A repeated failure
  (`publish_failed`, `generation_failed`, `account_broken`) updates the item already there — "(repeated N times today)",
  back to unread, no second email. Past 3 different failed generations in a day, further ones roll into one "Several AI
  generations failed today" item (`entityId rollup:<date>`). `security`, `comment` and `assigned` are never folded.

## ⚠ Articles: overlap checks, complete structured data, website health (2026-11-01, audit Phase 5, growth part d)
- **Overlap** (E-ART-13, `lib/blog-overlap.ts`): the editor's checks add two ADVISORY rows — another article in the
  workspace on the same focus keyword (case and spacing aside) or the same slug, named with its stage. Never part of the
  gate: they're appended after `gatesSatisfied` reads the list.
- **Structured data** (E-ART-14, `lib/blog-jsonld.ts`): Article gets `image` (only a public http(s) URL — never app
  storage), `dateModified` (never before it went live), `mainEntityOfPage`, and the article's expert (`smeProfileId`) as a
  `Person` author working for the organisation; a `BreadcrumbList` (site home → article) once it has a public URL; FAQPage
  as before. ⚠ The JSON is embedded in a `<script>`, so every `<` is written `<` — a title can't close the tag.
  Publishing passes the public OG image, the expert and the WordPress base URL; the HTML export passes the expert.
- **Website health** (E-ART-16, `lib/wp-health.ts`): the read-only `/users/me` probe runs with the analytics sweep and on
  Website → Health → Test now (admins); `wordpress:last_probe` keeps `{at, ok, detail, fails}`. ⚠ The connection reads
  "error" only after TWO failures in a row (one blip never flags it), and its admins get one `account_broken` notice on the
  flip; recovery clears it at once. Publishing doesn't read `status`. The card also shows the latest `publishReport`: SEO
  fields stored of sent, featured image, body images, categories/tags the site didn't have.

## ⚠ Recommendations have a lifecycle; CTR and weighted position; the autonomy preview (2026-11-01, audit Phase 5, growth part e)
- **Recommendation lifecycle** (E-MEA-13): each open card says how long it's been open; **Snooze a week**
  (`snoozeRecommendationAction`, editors) sets `status: "snoozed"` — suppressed while `updatedAt` is within `SNOOZE_DAYS`
  (7); after that, a finding still true WAKES the same row (back to open, first-seen kept) instead of creating another;
  one whose condition cleared is resolved like an open one. The resolved list now includes `resolved` ("cleared on its
  own") and snoozed rows (with the day they may return), each with its open → closed dates.
- **Search metrics** (E-MEA-16, `collectPerformance`): `search_ctr` = clicks ÷ impressions over snapshots that carry
  both (null, not 0, when none do); `avg_position` is impression-weighted as Search Console averages it, a plain mean
  (said so in its evidence) only when no snapshot has impressions. GA4 conversions are NOT synced yet.
- **Autonomy preview** (E-SET-06, `autonomyPreview`): beside the full-autonomy switch, off → each row turning it on
  changes (functions to auto from their current mode, queue-on-approval, the social idea gate); on → what switching off
  puts back, from the snapshot taken when it went on. Rows that wouldn't change are left out.

## ⚠ Ideas in spreadsheets; people basics; contextual help (2026-11-01, audit Phase 5, growth part f)
- **CSV** (E-IDE-24, `lib/csv.ts`): RFC 4180 with a BOM. ⚠ A cell starting `= + - @` (or tab/CR) is exported with a
  leading apostrophe so a spreadsheet can't run it as a formula; import strips it back. `/api/ideas/export?kind=articles |
  social | keywords` (any member, active workspace). `importIdeasCsvAction` (editors; 1 MB, 500 rows): articles need a
  `title` column — they arrive as **Discovered** (approval stays a person's), Topic matched by name (unknown → no Topic,
  named in the flash), `priority` 0–100 kept, duplicates of open ideas skipped; keywords need `phrase` (tier/intent/
  cluster/notes read). Audited `ideas.imported`. Controls in a "Spreadsheet" disclosure on Keywords; on Ideas (since
  2026-12-05) the downloads are under the head's More menu and the import is one of New idea's ways.
- **People** (E-SET-02): the invite field takes up to 20 addresses (commas, spaces, lines) — each checked against the
  workspace's domains, its own invitation, email and audit; the flash names who wasn't invited and why. Pending invitations
  show "expired" (rose) or "tomorrow / in N days" (amber within two days), **Resend** (same link, seven more days,
  `membership.invite_resent`) and **Copy link**. A revoked member has **Reinstate** (the role they had), audited as
  `membership.added` (via reinstated) so an admin coming back tells the other admins.
- **Contextual help** (E-SHL-11): each stage strip ends with a "?" to its Help category (`HELP_FOR` in StageStrip); Help
  takes `?cat=` and `?q=`, every answer is `<details id="faq-<cat>-<slug of question>">` with a # link and opens on its
  hash; "/" focuses the search unless someone is typing.

## ⚠ The assistant's run history and conversations (2026-11-01, audit Phase 5, growth part g)
- **Run history** (E-ENG-10, `/assistant/history`): every `assistant.tool_run` (write tools only — reads change
  nothing): when, who (admins see the workspace; editors their own), the tool, its arguments summarised, done / failed
  with the error, and the conversation — linked only when it's the viewer's own (threads are private). `ToolContext`
  carries `threadId`; `runTool` records it as the audit row's `entityId` and in `meta`. Filter by tool or failures.
- **Conversations** (E-ENG-11): `/assistant` lists your own 30 most recent, searchable over titles AND message text
  (`?tq=`); rename and delete (with a tick) via `actions/assistant-threads.ts`, both scoped to `userId`. Deleting keeps
  the run history. The dock starts a NEW conversation when the remembered one has been idle over 6 hours
  (`IDLE_FRESH_MS`, unless a proposal is waiting) and says so; its header has a picker of recent conversations
  (`GET /api/assistant` returns them; a thread's GET returns `updatedAt`).

## ⚠ Discover any format per Topic; post lists on phones; the bundle check (2026-11-01, audit Phase 5, growth part h)
- **Discover** (E-IDE-07): the board's Discover takes a format — article, social post, or both — and a Topic (or the
  emptiest), all through `discoverIdeasAction` → `runIdeation`. When every Topic is at the manual ceiling for ARTICLES
  the article choices are disabled but social stays (each format's ceiling is its own, enforced in `runIdeation`).
- **Phone lists** (E-SOC-13, components/PostList.tsx): below `md` the Queue / Sent / Drafts table renders each row as a
  card (`max-md:` classes on table, rows and cells; the header hidden); nothing changed at `md` and up. Since 2026-12-08
  the rows are grid/flex, not a table ("Queue · Sent · Drafts is one list"); below `md` a row is still a card.
- **Bundle check** (E-PRF-03, `scripts/check-bundle.mts`, `postbuild` — so Railway's build runs it too): fails the build
  when a client chunk in `.next/static/chunks` carries the Node crypto polyfill (`createECDH`/`secp256k1`), the Prisma
  client, or a server secret's name, when any chunk passes 600 KB, or the total passes 4 MB (2026-11-01: largest 228 KB,
  total 1.25 MB). ⚠ If it fires, find the client component that imports server code — don't raise the budget to pass.

## ⚠ Saved hashtag sets and snippets (2026-11-01, audit Phase 5, growth part i)
- **`SocialSnippet`** (E-SOC-10, migration `20261101090000_social_snippets`): `name`, `body`, optional `category` (null =
  offered for every post), per workspace, up to 100. Managed on Distribute → Compose ("Saved hashtag sets and
  snippets", `actions/social-snippets.ts`, editors). The composer (new and edit) shows an **Insert** chip per snippet whose
  category is empty or matches the post's category; a click puts the text at the cursor, or at the end (a multi-line
  snippet on a new paragraph). Caption Studio doesn't offer them yet.

## ⚠ Connections: needed vs optional, and whose key (2026-11-01, audit Phase 5, growth part j)
- **`ConnRow.required`** (E-SET-03, lib/setup-status.ts): `REQUIRED` = writing (LLM), live web search, images and social
  accounts — the daily loop stops without them. Only those count in Connections' "N things the loop needs are missing"
  and the Settings overview's "N missing"; the rest are "optional extras not set up". Each row shows "needed" / "optional".
- **`ConnRow.source`**: for key-backed rows that are connected, whose key it reads — "this workspace's key", "the
  platform's key" or "the server's environment" (`keySource`, the same order the providers resolve). The assistant's
  `list_connections` says both. ⚠ A new connection row decides `required` by adding its key to `REQUIRED` or not.
- No live Test button (E-SEC-03's reason stands: it would spend tenants' credits).

## ⚠ The video studio is read-only for viewers (2026-11-01, audit Phase 5, growth part k)
- **E-VID-12**: viewers read the studio instead of meeting controls that bounce them to /forbidden. Script page: no
  Builder link, agent, Track in production, Start over, title/model/template form or snapshot restore — the Plan tab shows
  the answers and outline as text and the Script tab the script as text (the editor autosaves, so it's never a viewer's);
  a "Read-only" note in the toolbar. Production board: no New project, advance, topic form or delete. Thumbnails: the
  concepts made so far, not the tools or delete. Every action keeps its own `requireRole("EDITOR")` — this hides, the
  actions refuse. The Videos pages already gated their controls.

## ⚠ Wide report tables become cards on phones (2026-11-01, audit Phase 5, growth part l)
- **E-MEA-20**: Measure → Topics (11 columns) and the YouTube video table render below `md` as one card per row of
  "label: value" lines — each `<td>` carries `data-label` and a `max-md:before:content-[attr(data-label)]` class, the
  header row is hidden, the row is a block. ⚠ A column added to either table needs its `data-label` too, or its phone
  line has no name. Unchanged at `md` and up.
- **The Measure range picker fits a phone**: below `md` its two date inputs take their own row and shrink to share it
  (`max-md:flex-1 max-md:min-w-0`) — at natural width they ran 11px past a 375px screen and `<main>` scrolled sideways.

## ⚠ Each project has an upload checklist; its page is read-only for viewers (2026-11-01, audit Phase 5, growth part m)
- **E-VID-04**: `ContentProject.uploadChecklist` (JSON `{ step: { at, by } }`, migration `20261101120000_upload_checklist`)
  holds seven steps — Script final, Recorded, Edited, Thumbnail, Title/description/tags, Captions, Uploaded
  (`lib/upload-checklist.ts` `UPLOAD_STEPS`). Every tick is a person's: nothing records filming or captions and a
  script's status never leaves "draft", so the app ticks nothing itself. The Thumbnail step shows "n made in the
  studio" as a HINT (thumbnails on the project's script), never as a tick. `readChecklist` drops unknown or malformed
  entries, so a bad stored value reads as nothing ticked.
- **`setUploadStepAction`** (EDITOR) takes the direction (`done` 1/0), so a double submit lands where it was aimed, and
  writes conditionally on the JSON it read (up to three tries) — two editors ticking different steps at once both stick.
- The board card's "Upload n/7 →" is the link to `/production/projects/[id]`, which the board never had. All seven
  ticked with the status not Published → a nudge to set it.
- **The project page is read-only for viewers** (E-VID-12, missed by part k): status and target date as text; no
  status, date, merit, keyword, repurpose or SOP forms; the checklist without tick buttons.

## ⚠ Research reports you can use; generated blocks say who wrote them (2026-11-01, audit Phase 5, growth part n)
- **E-IDE-15**: a deep-research report (`ResearchSource.kind = "ai_research"`) renders through `MarkdownMessage` (no raw
  HTML); other sources stay as extracted text. New reports store `writtenBy` (a provenance stamp) and `webSources`
  (JSON `[{ title, url }]` of the web results the model was given, http(s) only — filtered again on read; since
  2026-12-05 each entry also carries `n`, the number it was given to the model under: see the Deep research section
  at the end of this file). "Make ideas
  from this report" (`ideasFromReportAction`, EDITOR) turns the report's own **Suggested angles** list into `new` ideas
  on its channel — parsed by `lib/report-angles.ts` `anglesFromReport`, not asked of a model again, so it costs nothing
  and makes nothing when the report has no such list. A title the channel already has is skipped and the flash says so.
  ⚠ `anglesFromReport` reads TWO shapes (2026-12-05), because models write both: a LIST where each item is an angle,
  and BLOCKS where each angle has a line of its own ("**Angle 1: Title**", a deeper heading, or one of two or more bare
  bold lines) and the list under it is its details. Blocks are read only when an angle's own line comes BEFORE the first
  list item, so a list means what it always did. Found on production the day the page listed the suggestions: a real
  report's four angles, three detail bullets each, were offered as eight ideas titled "*Inspiration:* …". The old button
  would have made those eight without showing them. Both shapes are in `scripts/deep-research-eval.mts`; a new shape a
  model writes goes there first.
  The research page is read-only for viewers (no run, star, delete or make-ideas) and dates use `formatZonedMoment`.
- **E-VID-13 provenance**: `lib/provenance.ts` `passStamp(res)` = `"provider|model|ISO"`, where provider is the one that
  ANSWERED (the router's stamp, fallback included). `Script.outlineBy` / `Script.bodyBy` are written by every model
  write — canvas outline/script/humanize/improve, builder draft and section regenerate, the agent job's six steps, the
  streaming route — and cleared by a restore (of the part restored) and by Start over. `components/ProvenanceChip.tsx`
  shows the model's label, or amber **"Mock — AI unavailable"**; no stamp → no chip (text from before stamps claims
  nothing — never guessed from the model a person picked). Migration `20261101130000_generated_provenance`.
- **The streaming route refuses the mock** (a VID-05 gap): `llm.stream` had no way to say who answered, so
  `/api/scripts/[id]/generate` saved mock prose as the outline or script. `LLMRequest.answeredBy` is now filled by the
  router (provider + model it picked) and flipped to `"mock"` by the fallback wrapper; the route runs
  `placeholderProblem` before writing and ends with `event: error` + the reason, which `StreamButton` shows instead of
  going quiet. ⚠ Any new streaming write must pass `answeredBy` and check it the same way.

## ⚠ Every report table downloads as CSV (2026-11-01, audit Phase 5, growth part o)
- **E-MEA-02**: `components/CsvButton.tsx` sits over each report table — Measure overview (articles, last 28 days),
  Measure → Topics, the YouTube videos table, Insights (Topics, By network), Blog analytics, Blog report (Top content)
  and the Reports blocks (content, social by network, topics). The table carries `data-csv="<key>"`; the button
  serializes what the table SHOWS through `lib/csv.ts` `toCsv` (BOM, RFC 4180
  quoting, formula-looking cells prefixed with `'`), so the file can't disagree with the page. A dash cell exports
  **blank** — unmeasured is never 0 or "—" in a sheet. A multi-row header is laid out as a grid (row/col spans), so
  each column is named once and in full ("Articles: Out / made") and lines up with its cells — taking only the last
  header row shifted every Topics column. `print:hidden`. ⚠ A new report table gets `data-csv` and a
  `CsvButton`; a cell whose value is only a bar or an icon exports blank. XLSX would need a new dependency — the
  owner's call, not done.

## ⚠ Viewers get a read-only assistant (2026-11-01, audit Phase 5, growth part p)
- **E-ENG-15**: the Ask dock and `/api/assistant` admit every member. A viewer's turn may call only
  `VIEWER_TOOLS` (lib/assistant/tools.ts) — in-app reads like pipeline_status, inbox_items, list_* and
  results_summary — and each must ALSO be `readOnly`; `toolAllowedFor(tool, role)` checks both. NOT a viewer's: the
  read tools that spend outside credits (search_web, read_web_page, analyze_youtube_video, intel_*, research_competitor,
  youtube_audit) and the ones that show settings (settings_status, connections_status). It is enforced in four places:
  the tool manual the model is shown, before a call can become a proposal (so a viewer never gets a Yes card), when an
  earlier proposal is confirmed, and in `runTool`. A viewer's prompt says they're a viewer and to name who can make a
  change. The dock says it only looks things up and has no link to `/assistant`, which stays EDITOR (its viewer message
  points at the Ask button); the run history stays EDITOR. ⚠ A new read tool is an editor's until it's added to
  `VIEWER_TOOLS` on purpose.

## ⚠ Posting slots follow the data (2026-11-01, audit Phase 5, growth part q)
- **E-SOC-18, edit in place**: each slot's time on Settings → Schedule opens a small editor (time, day, category) →
  `updatePostingSlotAction` (ADMIN). A category-only edit just saves. A move refuses a time another slot has, writes
  conditionally on the slot still being where it was read, and the posts the QUEUE put in it move WITH it
  (`lib/social/slots.ts` `moveQueuedPosts`: same week, new weekday and time; a post whose new moment has passed goes
  back to drafts; hand-timed posts — `timeChosen` — keep their moment). Audited as `social.slot_moved`.
- **"Fill from best times"** (`addBestTimeSlotsAction`) adds a general slot at every measured best time without one,
  recomputed on the server from `analyseBestTimes` — refuses with the analysis's own reason when the evidence is thin.
- **Underperforming slots**: an enabled slot whose hour bucket is in the judged `worst` list gets "Your Tue 09:00 slot
  posts at a time that measures 0.7×" and, while a better unslotted time exists, "Move it to Wed 14:00 (1.6×)" — one
  suggestion per slot, so two slots are never sent to the same time.

## ⚠ The public topic form has controls (2026-11-01, audit Phase 5, growth part r)
- **E-SET-08**: `Channel.submissionsOpen` (default true — the old behaviour) and `Channel.submitSlug` (unique across the
  install; migration `20261101140000_submission_form_controls`). `/submit/<slug-or-id>` resolves through
  `lib/submit-form.ts` `channelForSubmit` (slug first) and refuses a channel whose workspace is soft-deleted — the form
  ignored security part 8 before. Closed → the page says so with no fields, and a post from an old tab is told
  `error=closed` and stores nothing.
- **Spam**: an off-screen honeypot field (`website`, `aria-hidden`, `tabIndex=-1`) — a bot that fills it is thanked and
  nothing is stored; and `rate-limit.ts` `submitPerIp` (5 per address per channel per 10 minutes; the honeypot is
  checked first and doesn't count) → `error=slow` with a sentence.
- **Notice**: each stored suggestion → `notify` kind `submission` (admins and editors, in-app; email off by default),
  deduped per channel per day with the repeat count on the one item.
- **Controls** are ADMIN: open/closed and the address, since 2026-12-07 in the channel page's **Suggestions from
  viewers** group (`#suggestions`), written by the page's one Save (`lib/channel-save.ts`; `saveSubmitFormAction` is
  gone, the Submissions page keeps the queue and links there). `slugProblem` (`lib/submit-slug.ts`)
  refuses anything but 3–40 lowercase letters/digits/dashes and anything shaped like a record id (it could shadow
  another channel's `/submit/<id>`); a taken slug is refused by name.

## ⚠ Unfinished channels can be resumed or let go; a dial says who starts one (2026-11-01, audit Phase 5, growth part s)
- **E-SET-09**: a channel is a DRAFT until wizard step 4 saves `differentiation` (that step starts the voice,
  audience and ideas jobs). `lib/channel-drafts.ts` `draftChannels` lists them with `resume` (the first step not done:
  2 while still "Untitled channel", 3 with no competitors, else 4), `empty` (nothing hangs off it but competitors) and
  `stale` (empty and untouched for `STALE_DRAFT_DAYS` = 7). The wizard's first page shows "Unfinished channels" with
  Resume and, for empty drafts only, Discard (`discardDraftChannelAction`, conditional on still being a draft,
  audited); an admin gets "Clear n older than 7 days" (`clearStaleDraftChannelsAction`). A draft with content goes
  through the usual admin channel delete.
- **Who may start channels** — `channels:creators` on Settings → Workspace: empty = editors and admins (as before),
  `admins` = admins only. `mayCreateChannels` gates the wizard page (an editor is told why), `startOnboardingAction`,
  every later step (`requireOwn` — continuing is starting) and Discard.

## ⚠ Research ideas can take a remixed title (2026-11-01, audit Phase 5, growth part t)
- **E-IDE-21**: Research's idea form (`ResearchIdeaForm`, wherever it has Topics) carries `TitleRemix`: "Remix the
  title for the Topic" → `remixTitlesAction(videoId, topicId)` (EDITOR; video and Topic workspace-scoped; refuses
  without a Topic) → `lib/title-remix.ts` `remixTitles` asks for three titles that keep the hook and change the
  subject, refuses the mock's answer (`placeholderProblem`), and `parseRemixes` strips list furniture and quotes and
  drops the original and repeats (max 3). Picking one fills the form's hidden `title`; "Keep the original" clears it.
- `ideaFromResearchAction` stores the picked title (article, video or social hook) and keeps the competitor's own title
  in the angle as the evidence ("… with “<their title>” — this title keeps its hook on a new subject"); no pick = the
  original title, as before. Without JavaScript the form still works.

## ⚠ Topics can be renamed, merged and safely deleted (2026-11-01, audit Phase 5, growth part u)
- **E-IDE-06, rename** (EDITOR): `updateTopicAction` takes an optional `name`; a name another Topic here already has —
  compared case-insensitively — is refused with "merge into it instead" rather than tripping the unique index.
- **Merge** (ADMIN, `mergeTopicAction` → `lib/topic-ops.ts` `mergeTopics`): one transaction re-tags every relation —
  BlogPost, BlogIdea, SocialIdea, Idea, VideoRender, ContentProject, SocialPost and RssFeed (a plain `topicId` column,
  no relation) — unions the related phrases (plus the merged Topic's name), keeps the higher priority, deletes the
  merged Topic, and is audited `topic.merged`. ⚠ A new model with a `topicId` must join the merge list and the delete.
- **Delete** went from a bespoke EDITOR action to the DeleteButton registry: kind `topic`, ADMIN. It takes the TAG off
  (relations SetNull; RssFeed cleared by hand) and deletes no content, so the button carries a `warning` with the counts
  — not the registry's "Also deleted" impact list, which would say the opposite of what happens.

## ⚠ The background queue has a page; a job that gives up says so (2026-11-01, audit Phase 5, growth part v)
- **E-ENG-17**: Settings → **Jobs** (`/admin/jobs`, ADMIN via admin/layout) lists THIS workspace's jobs
  (`lib/jobs/admin.ts` `jobsOverview`): "Needs a look" = running, retrying (queued with attempts > 0) and failed this
  week; Waiting / Running / Failed (7 days) / Done (24 h) tabs with counts. Rows use people's labels (`JOB_LABELS`; an
  unknown name shows raw), tries n/max, the next-try time for a backed-off retry, the error and a running job's progress.
- **Retry** (`retryJobAction`): failed → queued with attempts 0 and no wait, conditional on still being failed;
  **Cancel** (`cancelJobAction`): QUEUED only → failed "Cancelled by <name>". A running job isn't cancelled here — its
  handler owns stopping it (the agent and renders have their own Cancel). Both audited (`job.retried`, `job.cancelled`).
- **The give-up notice**: when a job uses its last attempt (a handler's final throw, or a stalled run out of
  attempts) `noticeGaveUp` in `lib/jobs/index.ts` sends notify kind `job_failed` — ADMINS only, in-app, one item per
  job kind a day with the repeat count — linking to `/admin/jobs?state=failed`. A failure with attempts left tells
  nobody. ⚠ A new job name gets a `JOB_LABELS` entry.

## ⚠ A rejection can say why, be undone, and steer discovery (2026-11-01, audit Phase 5, growth part w)
- **E-IDE-18**: `BlogIdea.rejectReason` / `SocialIdea.rejectReason` (migration `20261101150000_idea_reject_reason`),
  keys from `lib/reject-reasons.ts` `REJECT_REASONS` (off_brand, duplicate, too_broad, wrong_audience). A reason can
  ride the reject itself (`reason` on the status form) or be added after; ANY other status move clears it.
- **The just-rejected bar** on the Ideas board (`justRejected`): this person's rejections from the last two minutes that
  are still rejected, read from the audit rows every reject path writes (card, key press, bulk bar — social rows now
  record `meta.from` too), so no path needs a redirect. Each row has **Undo** (`undoRejectAction`: back to `from`,
  discovered or approved, only if still rejected; audited as a restore) and the four reasons (`setRejectReasonAction`,
  only on a still-rejected idea). Rejected cards show their reason.
- **Discovery hears it**: article (`discoverIdeasCore`) and social (`discoverSocialIdeasCore`) prompts get
  `rejectedLine` — the 20 newest rejected titles with "[reason]" — as "propose nothing like them", on top of the old
  "avoid duplicating" list. Video ideas (archived, not rejected) and deleting are unchanged: a deleted idea has no undo.

## ⚠ Notifications open, filter, page and span workspaces (2026-11-01, audit Phase 5, growth part x)
- **E-SHL-08 — opening is reading**: a notification title links to `/notifications/open/[id]` (a route handler, a
  plain `<a>` so no prefetch marks anything): it marks the row read and redirects to `safeNotificationTarget(url)` —
  a path on this site only (`/…`, never `//…` or `/\…`); anything else opens `/notifications`. The row must be the
  signed-in user's, in a workspace they are still an **active** member of (a revoked or deleted one refuses with
  `?error=`). One from another of their workspaces sets the active-workspace cookie first, because `url` is a path
  inside that workspace. Email links still point straight at the thing (the email is sent before the row exists).
- **Filters and pages** live in the URL (`lib/notification-list.ts`: `parseNotificationQuery`, `notificationsHref`):
  `kind` (unknown kinds are ignored), `unread=1`, `page` (30 a page; a page past the end redirects to the last —
  in-page). Kind chips count within the scope and the unread toggle.
- **All workspaces** (`scope=all`) exists only for someone with more than one active membership; each item carries
  its workspace and its time in **that** workspace's posting zone. The single view shows "N unread elsewhere".
  Mark read / "Mark these read" / "Clear read" act on what is shown — scope and kind — and the workspace list always
  comes from the user's own active memberships (`scopeFor` in `actions/notifications.ts`), never from the form.
  Preferences stay per workspace (the form is for the one you're in). The bell still counts the active workspace.

## ⚠ The sweep says what it will do next (2026-11-01, audit Phase 5, growth part y)
- **E-ENG-05 — one set of selectors**: `lib/sweep-plan.ts` holds what the cycle picks — `ideasToDraft` (approved ideas in
  DRAFT_ORDER, site changes skipped, two a sweep under `autopilot:weekly_articles`), `publishCandidates` (final approval,
  not live or a refresh, publish day in the posting zone, nothing without a site), `queueableDrafts` (unscheduled drafts,
  approval OR [null, "approved"], never `notIn`) and the per-sweep caps. `runAutopilotCycle` calls them; **change a pick
  here, never in a copy** — the preview exists to say exactly what the engine does.
- **"Next sweep will…"** on Settings → Automation (`previewNextSweep`, `components/NextSweepCard.tsx`): which ideas draft,
  which articles publish and which are held (by the same `blockingChecks`, stopping at the same two ready), which drafts
  get which slot (`pickFreeSlot` over the same free list, **not reserved**), and why a section does nothing (mode,
  allowance, weekly cap, no site, not the publish day, not full autonomy, pause, AUTOPILOT=off). It only reads:
  `linkRefreshTargets(…, { write: false })` works the refresh links out without saving them. The time is the last
  check-in plus the interval, "due now" once passed.
- **It names the social post too** (`socialNext`, 2027-01-01): read from `draftingBlockers` and `ideaLines`, the Ideas board's own line, never from a second copy.
  Before, it said "no approved idea is waiting" with twelve post ideas in line.

## ⚠ Articles losing clicks become refresh ideas (2026-11-01, audit Phase 5, growth part z)
- **E-MEA-15 — measured or silent** (`lib/content-decay.ts` `decayingPosts`): a published article whose clicks over the
  28 days ending at **its latest reading** (Search Console lags; never "today") are down `DECAY_DROP` (30%) or more on
  the 28 days before. Silent unless each window has click readings on `DECAY_MIN_DAYS` (21) of its days, the earlier
  window had `DECAY_MIN_PRIOR_CLICKS` (30), and the latest reading is under `DECAY_MAX_STALE_DAYS` (10) old — a patchy
  or stopped sync, or a post nobody visited, never reads as a collapse. Most clicks lost first.
- **One way to make a refresh idea** (`createRefreshIdea`): "Refresh: <title>", source refresh, linked to the post,
  Discovered; not when one exists by link or title **in any status** (a rejected one stays rejected). The engine's
  ranking loop (position > 10) and the decay loop both use it, three a cycle between them, only with ideation unattended
  and only for refreshable posts (live via WordPress or a recorded link, not protected from rewrites). The angle is the
  two windows' numbers (`decayAngle`).
- **Measure → Slipping** (since 2026-12-06 the Slipping chip of the Summary's table; was the Losing clicks list): each
  slipping article with its clicks and the two windows' numbers; editors get "Make a refresh idea"
  (`makeDecayRefreshIdeaAction`), which **measures again** rather than trusting the form; protected and unlinked
  articles say why there's no button; one with an idea links to it. Its windows are fixed, not the picker's.

## ⚠ A teleprompter driven by words per minute and the keyboard (2026-11-01, audit Phase 5, growth part aa)
- **E-VID-02 — what it shows** (`lib/teleprompter.ts` `prompterBlocks`, run on the server): the script with markdown
  out (emphasis, code, links keep their text, images and rules go, an HTML body loses its tags). Headings show as small
  section labels and whole-line `[…]` / `(…)` lines as dim cues; **neither counts as spoken words** (`spokenWords`) —
  the speed is words per minute, and counting direction as speech would run the text ahead of the voice.
- **Speed**: pixels per second = wpm ÷ 60 × (text height ÷ spoken words), recomputed every frame, so a size change keeps
  the pace. Default 150 wpm (`WORDS_PER_MINUTE`), 60–300 in 10s. "m:ss left" and words left come from how far down
  the text the scroll is.
- **Keys** (window listener; ignored in fields, and Space on a focused button is that button's press): Space play/pause
  (a press during the countdown cancels it), ↑↓ speed, ←→ / PgUp PgDn nudge three lines, − + size, M mirror
  (`scaleX(-1)` on the text), C countdown on/off, F fullscreen (the prompter element), R / Home back to the top.
- **Reading line** at 35% of the height with the text above it fading; padding lets the first line start on it and
  the last reach it. A 3-2-1 countdown before scrolling, on by default. Preferences (wpm, size, mirror, countdown) are
  saved per browser through an external store — memory is the truth once read, so a private window still works.

## ⚠ The Articles list filters, pages and acts in bulk (2026-11-01, audit Phase 5, growth part ab)
- **E-ART-08 — filters in the URL** (`lib/article-list.ts`): `/blog?view=list` takes `status`, `topic`, `reviewer` (an id or
  `none`), `q` (title or focus keyword, case-insensitive) and `page` (50 a page; past the end goes to the last). Unknown
  values read as no filter. The status chips count within the other filters. The board view is unchanged.
- **Bulk actions** (`actions/article-bulk.ts`, one action, `op` from the pressed button) do what the article's own page
  does, article by article, with the same role: **Set reviewer** (EDITOR; an active member or none; one notice for the
  lot), **Advance what passes** (EDITOR; in review → final approval only through `advanceIfReadyCore`, so the checks — or
  an admin's override — decide; the rest are counted), **Schedule** (ADMIN; final approval only; one every N days from a
  first day and time, stepped in posting-zone wall clock), **Delete** (ADMIN; needs the confirmation box; **published
  articles are kept** — they're live with their numbers — and each deletion is audited with its title). Ids are narrowed
  to the workspace before anything; the redirect goes back to the same filtered list with what happened.
- CSV downloads the page as shown (`CsvButton` skips cells marked `data-csv-skip` — the checkbox column).

## ⚠ The Sent list shows results; top performers can be reposted or made evergreen (2026-11-01, audit Phase 5, growth part ac)
- **E-SOC-14 — results per post** (`lib/social/post-results.ts` `resultsForPosts`): impressions, engagement (likes +
  comments + shares + saves) and clicks from the **latest reading of each network** (`latestPerTarget` — readings are
  cumulative, so adding older ones would inflate them), summed across the post's networks. No reading = no result: the
  row says "not measured yet" (a failed post shows a dash), never a zero; a metric no network reported stays a dash.
- **Top performer** (`topPerformers`): posts sent in the last 90 days with an engagement reading, the best tenth (at least
  one, ties included) — none below five measured posts, and none when the bar would be zero. A chip on the row and a
  "Top performers (90 days)" filter on Sent (`type=top`, resolved to ids in `loadPostList`).
- **Repost** is the existing Duplicate (a copy to drafts, new content for approval). **Make evergreen / Stop recycling**
  (`setEvergreenAction`, EDITOR) only on a post that went out (posted or partial) and never on a recycled copy (clones are
  never sources). It says plainly when recycling is still waiting on the workspace's Evergreen fill; audited both ways.

## ⚠ The script editor has an outline: sections, retention markers, find and replace (2026-11-01, audit Phase 5, growth part ad)
- **E-VID-10** (`lib/script-outline.ts`, `scripts/[id]/ScriptOutline.tsx`; since 2026-12-09 a card beside the words on
  every part, read-only for a viewer, and find and replace in the editor's toolbar — see "Video is two screens"): **sections** split at markdown headings (the text before the first heading is a section only when
  something is said in it), each with its spoken length and where it starts; **retention markers** every 30 / 45 / 60 s
  of speech pointing at the word where that second falls; **find and replace**, literal (never a pattern), case-
  insensitive unless "Match case".
- **Time is spoken time** at `WORDS_PER_MINUTE`, counting the same words the teleprompter counts — headings and
  whole-line cues (`[…]`, `(…)`) take none — so the outline, the editor's duration-to-be and the prompter agree.
- Clicking a section, a marker or **Next** selects that place in the editor and scrolls it into view (line-based, so a
  long wrapped paragraph lands near, not exactly). **Replace all** hands the new text to the editor, which autosaves it
  like typing — no separate save path.

## ⚠ Evergreen has controls and a library (2026-11-01, audit Phase 5, growth part ae)
- **E-SOC-15 — one rule** (`lib/social/evergreen-rules.ts` `evergreenState`): off → not sent yet → **finished** (the
  cap, `SocialPost.maxRecycles`, reached) → **ended** (`recycleUntil` passed) → a copy in flight → cooling until last out
  + `recycleEveryDays` → due. The recycler takes only "due" and the Evergreen library shows the same state, so the page
  can't promise what the recycler won't do. Migration `20261101160000_evergreen_controls` (`maxRecycles`,
  `recycleVariants`).
- **Variants** (`recycleText`): the original and its variants take turns, a variant first (recycle 1 → variant 1 …, then
  the original, then round again). A copy that uses a variant drops the targets' per-network wording (the variant is
  the text everywhere); a copy of the original keeps it. The turn is recorded in the `social.recycled` audit meta.
- **Distribute → Evergreen** (`/social/evergreen`): every evergreen source (not copies) with its state, count and cap,
  end date, last copy, and what it and its copies have earned (`resultsForPosts` over source + copies). Editors get
  **Settings** (`saveEvergreenSettingsAction`: every 1–365 days, until a day — the end of that day in the posting zone —,
  at most 1–1000 or no limit, variants separated by a `---` line, at most 10) and **Stop recycling**. It says plainly when
  Evergreen fill is off. `listBack` allows `/social/evergreen`.

## ⚠ Duplicate ideas are flagged across formats and can be merged (2026-11-01, audit Phase 5, growth part af)
- **E-IDE-03 — one index** (`lib/idea-duplicates.ts` `openWorkIndex`): the workspace's open article, video and social
  ideas, articles being written (drafting → final approval) and draft scripts, compared on the meaningful words of the
  title (`keyTokens` Jaccard, the idea scoring's own measure); `DUP_THRESHOLD` 0.5. It only points — nothing is merged,
  hidden or held without a person.
- **The board**: an open idea with close open work shows "Looks like the <kind> …, N% the same words" with a link
  (ties go to work further along — a draft beats an idea). Two ideas of the **same kind** get **Merge into it**:
  articles through their existing merge (`mergeBlogIdeasAction`), social and video through `mergeDuplicateIdeaAction`
  (EDITOR, both open): the kept one gains the other's angle / strategy; the social one folded in is **rejected as
  "duplicate"** (so discovery steers away from it), the video one **archived** (never one in progress); audited
  `ideas.merged`. Cross-kind and draft matches are pointers only.
- **Research and Intel rows** (`ResearchIdeaForm` `already`): "Already made into …" when an idea keeps this video as its
  source (`sourceVideoId`, any format), else "Already close to …" for close open work. Shown, never blocking — making
  another is still a person's call. Editors only (it's beside the button that makes one).

## ⚠ Each article has a Performance tab (2026-11-01, audit Phase 5, growth part ag)
- **E-MEA-06** (`blog/[id]/ArticlePerformance.tsx`, the article's Performance tab, any member): clicks, impressions, CTR
  and impression-weighted position for the 28 days to **its latest reading** against the 28 before (as on Measure — never
  "today"), with the change (position: lower is better); daily clicks and impressions for up to 90 readings (a day with no
  reading is drawn at zero and said to be unmeasured).
- **Top queries are not shown**: Search Console's per-query numbers aren't synced, and the tab says so instead of guessing
  them from the focus keyword. Rank tracking (E-MEA-08) is what would fill it.
- **Social posts that pointed here**: posts made from the article's social ideas (`SocialIdea.sourceBlogPostId` →
  `socialPostId`) plus any post whose text carries its `publishedUrl`, each with `resultsForPosts` numbers and the clicks
  total — "not measured yet" when a sent post has no reading.

## ⚠ Readability coaching per section (2026-11-01, audit Phase 5, growth part ah)
- **E-ART-11** (`lib/readability.ts`, `blog/[id]/ReadabilityCoach.tsx` on the Optimize tab): the body (HTML or markdown)
  split at its H2/H3 headings; each section's Flesch reading ease against the article's `readingLevel` (simple 60+,
  standard 50+, advanced 30+; unset → standard, and it says so), with **long sentences** (over 20 / 25 / 30 words),
  **long paragraphs** (over 90 / 120 / 150) and **passive voice** (a form of "to be" + a past participle — a heuristic,
  and the card says it can miss some or catch a false one), the passive phrase highlighted. A section too short to score
  shows "too short to score", never a number.
- **Advisory only**: it never gates a publish and never edits the text — like the readability check beside it.

## ⚠ Each campaign has its own page (2026-11-01, audit Phase 5, growth part ai)
- **E-SOC-21** (`/social/campaigns/[id]`, any member, this workspace's campaigns only — else 404): counts by state
  (drafts, scheduled, sent, partly sent, failed); a six-week calendar in the posting zone (two weeks back, four ahead,
  today marked, each day's posts as chips coloured by state, undated drafts counted beneath); **by network** —
  `byNetwork(latestPerTarget(...))` over this campaign's snapshots, so the latest reading per post per network, summed,
  with a total row and a dash where nothing was measured; and its best posts by engagement (`resultsForPosts`).
- Reached from the campaign name on Settings → Schedule and on a post row in Queue / Sent / Drafts (`listInclude`
  carries the campaign id).

## ⚠ Ideas have detail pages (2026-11-01, audit Phase 5, growth part aj)
- **E-IDE-16**: `/ideas/article/[id]` is now readable by **every member** (the Tags and Merge forms stay editors'), and
  social ideas get `/ideas/social/[id]` (new). Both show what the idea is and where it came from (the research video, the
  article whose angle it is, the feed link), its Topic, its priority with the lines the scoring wrote (`priorityReason`;
  social ideas store none and say so), the post it became, what it was merged into, and its **history**
  (`lib/idea-history.ts`: the audit rows its actions already write — approved, rejected, not yet, restored, merged in /
  into, made from a finding or from Losing clicks — oldest first, with who; "the engine" where nobody acted).
- Social page: editors get Approve / Reject / Not yet / Restore (the board's `setSocialIdeaStatusAction`) and an edit form
  (`updateSocialIdeaAction`); a drafted idea points editing at its post. Board card titles link to these pages, and the
  duplicate flags (part af) point social matches at them.

## ⚠ Search anomalies reach the Inbox and the digest (2026-11-01, audit Phase 5, growth part ak)
- **E-MEA-19** (`lib/search-anomalies.ts`, added to `getHomeData`'s decisions, so they show in the Inbox and make the
  morning digest send): **search clicks falling week on week** — the workspace's published articles, the 7 days to the
  **latest reading** against the 7 before, warn at a 30% drop; and **articles falling off page one** — impression-
  weighted position ≤ 10 the week before and > 10 now. One item per article up to three, then one summary item (biggest
  first, by impressions).
- **Silent on thin or stale data**: each week needs click readings on 5+ days, the earlier week 50+ clicks, an article
  30+ impressions in each week, and the latest reading under 10 days old — an alarm that fires on noise teaches people to
  ignore it. Failing analytics syncs were already their own warn item (MEA-06) and are unchanged.

## ⚠ Social CSV import: template, dry run, timezone and media (2026-11-01, audit Phase 5, growth part al)
- **E-SOC-16 — one planner** (`lib/social/csv-import.ts` `planImport`): every row checked and turned into the post it
  would create or the reason it can't; **"Check the file"** runs it and writes nothing, **"Import"** creates the rows that
  pass and skips the rest — so the check can't disagree with the import. Both return row-by-row results to the page
  (`components/SocialCsvImport.tsx`, `useActionState`; the action returns, it doesn't redirect).
- **Columns**: text (required) · scheduledAt · **timezone** (an IANA zone for that row's date; unknown → row error; empty
  → the posting zone) · networks · campaign · category · evergreen · recycleEveryDays · **media** (media-library items by
  name or key, `|`-separated, up to 4; unknown → row error). With media, image-only networks are kept; video-only
  networks need a video item; without media they're skipped with a note, as before. Unknown campaigns stay row errors.
- **Row numbers are the spreadsheet's**: blank rows are kept by the parser for numbering and skipped by the planner.
- **Template** (`/api/social/import-template`, any member): every column with two example rows written for the
  workspace — its networks, posting zone, a campaign and a media item when it has them.

## ⚠ Keywords edit in place and in bulk; ideas from keywords get real titles (2026-11-01, audit Phase 5, growth part am)
- **Each keyword row edits in place** (E-IDE-13): an Edit fold under the phrase sets tier, intent and cluster
  through `updateKeywordAction`, keeping the row's status. A person's intent replaces the AI's. Viewers get no Edit.
- **One bulk bar spans every cluster's table**: the row boxes carry `form="kw-bulk"` so they join one form across
  sections, and `SelectAllBox` takes a `formId` to tick them. `bulkKeywordsAction` (editors) narrows the ticked ids
  to this workspace before it writes, then moves to a cluster (blank = none), sets the tier (1–4 only), pauses,
  resumes, or deletes — delete needs the confirm box — and redirects with what it did. **Move is the bar's first
  button** on purpose: Enter in the cluster field submits the first button, and that must not be Pause or Delete.
- **An idea from a keyword gets a working title, not "Article targeting …"**: `lib/keyword-title.ts`
  (`proposeKeywordTitle`, no model — instant, free, never a mock) shapes it by the phrase (how-to, question,
  comparison) and the keyword's intent; a commercial phrase already starting "best"/"top" isn't doubled. The idea is
  filed under the Topic named like the cluster (case-insensitive), else the one `matchTopic` finds in the phrase,
  else none — and the message says which. It carries the keyword's tier.
- **No second idea for a keyword**: an open (discovered or approved) idea with the same keyword refuses the button
  and names that idea.
- Inputs and selects on this page have the visible border (`border border-[var(--line-2)] rounded-lg`) — the add
  form and the country picker had none.

## ⚠ RSS feeds filter by words, take the article's picture, and target default accounts (2026-11-01, audit Phase 5, growth part an)
- **Include and exclude words per feed** (E-SOC-20, `lib/social/rss-filter.ts`, migration `20261101180000_rss_filters`):
  phrases split on commas or lines, stored lowercased as one line, matched as **whole words** in the title and summary.
  An exclude match always wins; with include words set, an item needs one of them. The filter runs **before** the
  first-read (5 from the last week) and per-poll (10) caps, so skipped items never use up places. A skipped item is still
  recorded as seen, with `RssItem.skipped` saying why, and the page lists it as "skipped — …". Follow and Check now
  say how many were skipped.
- **Drafts can take the article's picture** (`useImage`, drafts mode only, `lib/social/rss-image.ts`): the feed's own image
  first (media:content / media:thumbnail / an image enclosure / the first `<img>`), else the linked page's og:image or
  twitter:image. Fetched through `safeFetch` (the feed's private-network guard), kept only as PNG/JPEG/GIF/WebP under
  8 MB, stored with the workspace as owner and added to the media library. **One 25 s budget per poll** covers every
  picture, so a slow site can't hold the sweep or the Follow button. Any failure means no picture — never a failed item.
- **Default accounts for drafts** (`accountIds`, ZernioAccount row ids): narrowed to this workspace's connected accounts
  when saved, and again when a draft is made. A network that needs a picture is left off a draft without one, and a
  video-only network is never targeted — the same rule as the CSV import, so no draft carries a target that can't send.
- **192.0.x.x is public except 192.0.0.0/24 and 192.0.2.0/24** (`lib/net/public-host.ts`). The guard used to refuse the
  whole /16 as "IETF protocol assignments", but 192.0.64.0/18 is Automattic — so every feed on WordPress.com or WordPress
  VIP (github.blog, …) was refused as "a private address". Never widen a reserved range past its real prefix; check a
  real host in it before shipping a new one.
- The feed line says what its rules do ("only items mentioning … · never … · drafts take the article's picture · drafts
  go to …"); the fields sit in a "Filters and defaults" fold, open when the feed has any. Viewers see neither.

## ⚠ Article versions say who made them and can be compared before a restore (2026-11-02, audit Phase 5, growth part ao)
- **Every version records its actor** (E-ART-03, `BlogPostVersion.actorId`, migration `20261101190000_version_actor`): all
  seven writers pass it — saves and edit conflicts, restores, section rewrites, FAQ and key takeaways, applied findings
  (`opts.actorId`), and generation (`brief.actorId`). Null means the engine, or auto-review for "before finding" rows.
  `lib/version-actor.ts` names them; rows written **before the migration** (its `_prisma_migrations.finished_at`) say
  "not recorded" — a person's save then looked the same as the engine's, so it never guesses. A new version writer must
  pass the actor.
- **`/blog/[id]/versions` compares any two versions, or one against the current text** (`lib/text-diff.ts`, no library):
  the HTML as blocks (headings, paragraphs, list items…; images as "[image: alt]"), matched by LCS, then a word diff of
  each edited pair; pairs only when they share ≥40% of words, else a removal and an addition. Long unchanged runs fold.
  The tables are capped (4M block cells, 400K word cells) — past that a block or pair shows as replaced whole. Side by
  side on desktop; stacked with Before/After labels on phones. Viewers can compare; Restore is for editors and only
  when the version differs from the current text.
- **Restore from the compare page answers there** (`back=versions`): "Restored “…”. The text it replaced is kept as
  “before restore” — compared below", and the default compare then shows exactly what the restore changed.
- **The palette's red is `--rose-*`; there is no `--red-*`.** Undefined tokens fail silently (the Keywords error banner,
  falling-trend arrows and "high" competition pills were uncoloured; Elsie's tooltip arrow fell back to white on dark
  cards). `--card` is now a token (white; `--bg` in both dark modes, as `.card` paints). **`scripts/check-css-vars.mts`
  runs in prebuild** and fails the build on a static `var(--x)` that no CSS file, style object or next/font defines
  (a `var()` with its own fallback is allowed; dynamic `var(--${hue}-…)` names can't be checked — use real hues).

## ⚠ Articles preview their Google result and social cards as the fields are typed (2026-11-02, audit Phase 5, growth part ap)
- **The Google result is cut by width, not characters** (E-ART-06, `lib/serp-preview.ts`, import-free so it runs in the
  browser): about 600px of a 20px title and 920px of a 14px description, measured with Arial/Helvetica advance widths
  (other characters count as an average letter), cut at a whole word with " ...". The page calls it an estimate and
  Google may rewrite a title — never present the cut as Google's own. With no meta title the article title shows; with
  no meta description the opening paragraph (headings skipped) shows **in italics**, labelled as Google's pick.
- **Cards follow the export's image rule**: the approved OG image, else the approved featured one; none → a text-only
  card, said so. A card image far from 1.91:1 is flagged as cropped. OG title/description fall back to the meta pair.
- **`SearchSocialPreview` reads its own form's fields** (`title`, `slug`, `metaTitle`, `metaDescription`, `ogTitle`,
  `ogDescription`) through one `input` listener on the closest form — so it sits inside the settings form and saves
  nothing. The breadcrumb host is the WordPress connection's address, else the published URL's origin, else a placeholder.

## ⚠ Automation shows a week of engine cycles, quiet runs folded and silences marked (2026-11-02, audit Phase 5, growth part aq)
- **Every cycle that runs writes an `EngineCycle` row** (E-ENG-04, migration `20261102010000_engine_cycles`,
  `recordCycle` in `lib/engine-timeline.ts`, called from `runAutopilotCycle` beside the check-in) — quiet and paused
  ones too; the counts and failed steps are kept as JSON only when there's something to say. Rows older than 7 days are
  pruned on the next write; the table cascades with the workspace. Busy (locked) cycles didn't run and write nothing.
  Don't use the audit log for this: it only records cycles that did something, so it can't tell quiet from not running.
- **`timeline()` folds** consecutive quiet, paused or allowance-spent runs into one item, keeps any cycle that did
  something or failed on its own line (counts in words, each failed step with its message), and marks a **gap** where two
  check-ins are more than twice the sweep interval apart — a dead sweep, not a quiet hour. The summary counts cycles,
  ones that did something (a failure alone doesn't count), failures and gaps.
- Settings → Automation shows it as "Engine activity — the last 7 days" under the next-sweep card, day headers in the
  posting zone, newest 120 items. Everyone can read it; it changes nothing.

## ⚠ Dials say who changed them and what they were (2026-11-02, audit Phase 5, growth part ar)
- **`setWorkspaceSetting` records a change a person made** (E-SET-05, `lib/setting-history.ts`): it reads the value
  before writing and, when the value changed, `recordSettingChange` writes a `setting.changed` audit row (entity
  `setting`, the key as the entity id, `from`/`to` clipped to 300 chars). The actor is the signed-in person
  (`getCurrentUser`); with no request — the engine's sweep — nothing is recorded, because those writes are
  bookkeeping, not dials. No table, no caller changes: every one of the ~80 call sites is covered.
- **Never recorded**: bookkeeping keys (cycle status, check-in, analytics sync status/unmatched, the autonomy restore
  snapshot, the WordPress probe, provider refusals, the rotation stamp, refresh tokens). **Never a value**: secrets
  (`isSecretSetting`, client secrets, tokens) — the row says only that it changed.
- **A form's first save isn't a change**: forms write every field, so unset → the explicit default is skipped using
  the known defaults (`DEFAULTS`: auto-SEO on, auto-image on, gate auto, source ideas, the rest off/5/none). Add a new
  dial's default there if unset means something other than off/empty.
- **Settings → Automation shows "Changed by X · when — was Y"** under the autonomy switch, the article cadence, publish
  day, auto-SEO, each social dial and each function mode (`DialNote`; modes come from their own `governance.mode_set`
  rows, "was" from the row before). Nothing shows until a change is recorded — dials set before 2026-11-02 have no
  history. The audit log lists the rows ("Changed a setting").
- Not done: finding a setting from Ctrl+K — there is no command palette yet.

## ⚠ Posts can be saved as templates and copied to another workspace (2026-11-02, audit Phase 5, growth part as)
- **Templates keep a post's content, not its networks** (E-SOC-23, `SocialTemplate`, migration
  `20261102020000_social_templates`): words, first comment, category and image keys, saved from a post's page (Save as
  template; 100 per workspace). Compose lists them (Use / delete through the `socialTemplate` registry kind);
  `?template=<id>` starts a NEW post through the composer's `seed` prop — not `initial`, which means editing. Only images
  still in this workspace's media library come along, and the banner says when one is left out.
- **Copy to another workspace** (`copyPostToWorkspaceAction`, on the post page): only to a workspace where the person is
  an active editor or admin and that isn't deleted — never the current one. The copy is a draft with **no accounts**
  (accounts belong to a workspace), the target's approval rule applies to the person's role there, a category the target
  doesn't have is dropped, and **each image is read and stored again with the target as owner** (plus a Media row), so
  the target's members can open it — referencing the source's key would 404 for them. An image that can't be read is
  left behind and the message says how many. Audit rows on both sides (`social.copied_out` / `social.copied_in`).
- `resolveApprovalForCreate` now lives in `lib/social/approval-for-create.ts` (a "use server" file can't export a
  helper without making it callable from the browser).

## ⚠ The workspace switcher shows what waits elsewhere and keeps your place (2026-11-02, audit Phase 5, growth part at)
- **Each other workspace's option says what needs this person there** (E-SHL-05, `lib/workspace-badges.ts`): the number
  its Inbox would show them, and their unread notifications: "AT two — 2 need you · 2 unread". A pill beside the
  switcher totals what needs them in the others ("2 elsewhere"; unread notices aren't in it since 2026-12-31). The active workspace's own option stays plain. Stops after 8 workspaces.
- ⚠ **"Need you" is one number, the Inbox's** (2026-12-14, the owner's "Yes, fix it"): `inboxNumber`
  (`lib/inbox-queue.ts`) over `getInboxLists` (`lib/inbox.ts`: the Inbox page's own lists, without Home's content). It
  follows the person's role there and what they have set aside. Never `stripCounts` added up: those red badges include
  the content audit's findings and unread replies, which the Inbox lists apart, so the menu said "31 need you" for LSI
  Media where its Inbox said 4. `npm run eval:inbox-queue` fails if the menu or the operator console reads them again.
- **A count is kept for 30 s per person and workspace**, on `globalThis` (the page and the switch action are separate
  bundles), and switching forgets that person's (`forgetBadges`), so the workspace just left is counted after the work
  done there. One that fails says nothing and isn't kept. The shell reads them beside its other reads, never before them.
- **Switching keeps the section** (`switchLanding`, the switcher posts `back` = the current path): the same path in the
  new workspace, cut at the first record id (a cuid or a number — that record belongs to the workspace being left) and
  without its query; anything that isn't a plain in-app path, or is an auth/API/onboarding/file path, goes to the
  Inbox. The membership check in `setActiveWorkspaceAction` is unchanged.

## ⚠ Charts mark what happened: publishes, sends, automation changes and notes (2026-11-02, audit Phase 5, growth part au)
- **One reader, one placement rule** (E-MEA-04): `lib/chart-annotations.ts` `chartEvents` reads what already records
  it — `BlogPost.publishedAt` (published), `SocialPost.publishedAt` (posted/partial), the audit log's automation
  actions (autonomy on/off, function modes, the global pause from the page or the assistant, the social queue pause) —
  plus `ChartNote` (migration `20261102030000_chart_notes`). `lib/chart-marks.ts` `placeEvents` puts each event in the
  point whose span holds it (`[from, to)`; Measure's weeks carry `from`/`to` on `WeekPoint`, an article's readings use
  `bucketsFromMoments`); events outside every point are left off — never stretched onto the nearest one.
- **Drawing**: `AreaChart`'s `marks` — a dashed line with a glyph per kind on top (publish ● green, automation ◆ amber,
  note ■ ink), social sends a violet tick on the baseline, a tooltip of at most four lines, several sends in one point
  folded into "N social posts sent". `ChartMarkList` repeats every event as text under the chart (touch, screen
  readers), folded when there are more than six. On Measure, the Blog report (one list for both panels), Reports'
  impressions/clicks blocks and an article's Performance tab (its own publish, the posts that pointed at it, the
  workspace's automation changes and notes).
- **Notes**: editors add one on Measure (Notes on the chart; a day in the posting timezone, stored at its midnight
  there; not after today; 140 characters); delete through the DeleteButton registry (`chartNote`, EDITOR).
  Workspace-wide: a note shows on every chart that spans its day. Search charts end at the latest reading, so a note
  for the last day or two waits for that day's readings — the flash says so, and Measure's list marks it "Not on the
  chart yet".

## ⚠ Research suggests Topics for the outliers no Topic covers (2026-11-02, audit Phase 5, growth part av)
- **Themes, not a model** (E-IDE-22, `lib/research-topics.ts`): Research's strong outliers (2×+, past the views floor —
  the set Research lists) that `matchTopic` places under no Topic are grouped by a word, or a pair of side-by-side words,
  their titles share — at least `MIN_VIDEOS` (3) titles from `MIN_CHANNELS` (2) channels, so one channel's series is
  never a theme. Greedy, outlier-weighted; each title in one theme at most; up to 6. Computed when read, never stored.
- **A theme never reuses a word** of a Topic's name, a discarded suggestion or a keyword-cluster suggestion — discarding
  "Grant writing" must not bring the same videos back as "Grant" or "Writing". Discards share
  `topics:dismissed_suggestions` with the keyword suggestions; `researchTopicSuggestions` reads the keyword suggestions'
  names itself unless given them, so Research's count and the Topics card agree.
- **Ideas → Topics → "Suggested from Research"** (editors): name, outliers · channels · median ratio, the three strongest
  titles linked to their video pages, Add as Topic (the theme's words as phrases, so its titles then match it) and
  Discard. Research links to it when it has themes (a line under the result list since 2026-12-05; nothing typed,
  editors, at least `MIN_VIDEOS` unmatched outliers).
- `createTopicAction` refuses a name another Topic has in any case ("grant" when "Grant" exists), as a rename does.

## ⚠ The site's internal links are an inventory: who links to whom, orphans, offers both ways (2026-11-02, audit Phase 5, growth part aw)
- **The inventory is computed, not imported** (E-ART-12, `lib/link-inventory.ts` `loadInventory`): live articles —
  published, or back in review for a refresh at the same URL — and `SitePage` rows (hand-added, or read from
  WordPress). Addresses compare through `normalizeUrl` (https, no www, no query/hash/trailing slash, no port).
  Articles' links come from their own bodies; a WordPress page's from the last read (`SitePage.source` "wordpress",
  `linksTo`, `crawledAt` — migration `20261102040000_site_page_links`). An article and its crawled copy are one page.
- **Read links from WordPress** (Website, editors): `wpListPosts` read-only, the content audit's call; same-host links
  only; hand-added pages keep their title and topic; audited `site.links_read`.
- **Offers are matched, never guessed**: `findFreePhrase` finds a phrase as whole words in one text run, outside every
  tag, existing link, script and style. Inbound = other live articles that mention this one's focus keyword and don't
  link here (protected ones skipped); outbound = pages whose focus keyword (or recorded topic) this one mentions.
- **Link from there** edits ANOTHER article: refuses a protected one or one that already links here, snapshots a version
  first (`lib/blog-versions.ts` — `snapshotBlogVersion`, the one writer blog.ts uses too), then
  `returnToReviewAfterEdit` — a WordPress article goes back through review and republishes, and the flash says so; one
  published elsewhere is told to change its live page by hand. `applyInternalLinkAction` (Link it) uses the same
  scanner, refuses protected articles and an address already linked however it's written.
- Website shows pages known, links between them and the pages nobody links to; the article's Optimize tab shows links
  in and out, both offer lists and the AI's suggestions in one "Internal links" card.

## ⚠ Review comments quote the text, @mention people, and can hold final approval (2026-11-02, audit Phase 5, growth part ax)
- **A comment quotes words, not an offset** (E-ART-15, FR-10 kept): the Review tab shows the article's text
  (`stripExecutableHtml`); selecting words offers "Comment on this", which fills the quote field (still editable,
  a typed heading still works). `lib/comment-anchors.ts` `anchorPresent` compares with whitespace collapsed, case
  folded, entities decoded and each tag a word break; a quote no longer in the text says "no longer in the article"
  and is never marked. Marks are DOM-only (`CommentAnchors.tsx`) — never saved, exported or sent to WordPress.
- **@mentions are resolved at write** against the workspace's active members (`parseMentions`: at each "@" that starts
  a word, the LONGEST full name or email local part; a tie mentions both) and stored on `BlogComment.mentionIds`
  (migration `20261102050000_anchored_comments`). A name typed for someone outside the workspace reaches nobody.
  Mentioned people get a `mentioned` notification (emailed by default) linked to `?tab=review#comment-<id>`; the
  reviewer and author get the old `comment` notice unless they were mentioned or wrote it.
- **Resolve records who and when** (`resolvedById`, `resolvedAt`, conditional on the state seen, audited
  resolved/reopened). **Delete is the author's or an admin's**, not any editor's.
- **Brand → Review policy: "Open review comments hold final approval"** (`BrandKit.blockOnOpenComments`, default
  off). `loadEditorialContext` counts open comments for every caller, so `editorialChecks` adds "Review comments
  resolved" — REQUIRED when the dial is on (the advance action, bulk Advance, the engine's `advanceIfReadyCore` and
  the assistant's checks all read it), advisory and shown only while some are open when it's off. An admin's
  "Advance anyway" still covers it, as it covers every check.
- ⚠ **React 19 rewrites `innerHTML` whenever the `dangerouslySetInnerHTML` OBJECT changes**, not only its string.
  Any DOM added after React set the HTML (the marks here) is wiped by the next re-render unless the object is
  memoized on the string — and an `eslint-disable` of a react-hooks rule makes the React Compiler skip the whole
  component, so nothing is memoized for you. `CommentableText` memoizes `{ __html }` and passes the anchors to its
  effect as one string. (Found in the browser: a selection's state change wiped every mark.)
- The comment form posts straight to `addBlogCommentAction` (works without JavaScript); its fields are uncontrolled so
  React's reset after a send clears them.

## ⚠ Renders run in the background, show each scene as it goes, and re-render one scene (2026-11-02, audit Phase 5, growth part ay)
- **Render now is a background job** (E-VID-07): `video.render` (`lib/jobs/video-render.ts`, registered in
  `registerAllJobs`, labelled "Render a video board") — ADMIN, one per board at a time (`jobs.latestFor`), refused on a
  board that isn't queued or when automation is paused, audited `video.render_started`. ⚠ **ONE attempt**
  (`maxAttempts: 1`): a render spends money, and a failed board already keeps its clips for a person's Retry — an
  automatic retry would pay again with nobody deciding. Each finished scene reports progress through
  `processRenderCore(…, { onScene })`, which is also the job's heartbeat (15-minute stale claim).
- **Live status is in the scenes JSON**: `processRenderCore` writes a scene `status: "rendering"` (conditional on the
  board still rendering) BEFORE paying for it, and `done` with its clip after. `lib/video-progress.ts` reads it:
  `sceneState` (done / rendering now / next / not rendered yet / interrupted — a "rendering" scene on a stopped
  board) and `boardProgress` ("Rendering scene 2 of 3 · 1 of 3 clips done", "Stopped … Retry renders the 2 that
  didn't finish"). The board page and the Videos list show it; both refresh themselves while a board or its job runs.
- **Render this scene again** (`rerenderSceneAction`, EDITOR, done or stopped boards): resets one finished scene and
  queues the board conditionally on the status read, so the next render pays for that scene only; the stitched cut
  is cleared (it no longer matches). A single-clip board's "Render again" clears its output. Audited
  `video.scene_rerender_queued`. Cancel, the stale-render sweep and the clip-keeping Retry already existed (VID-03/09).
- **Mock clips are never stitched**: the mock's clip is one public sample film, minutes long — assembling a mock board
  downloaded ~150 MB per scene and ran minutes of ffmpeg for nothing. `assembleRenderCore` marks it
  `assemblyStatus: "skipped"` and the page says so. Assembly refuses a clip whose Content-Length would pass the 200 MB
  limit BEFORE reading it into memory (a too-big narration is dropped, the cut kept).

## ⚠ Measure opens on every channel at once, and goals say whether the period is on pace (2026-11-03, audit Phase 5, growth part az)
- **Across channels** (E-MEA-18, `lib/channel-overview.ts`; since 2026-12-06 its numbers feed the Summary's four
  figures and By channel — the cards, `components/MeasureOverview.tsx`, are gone, see "Measure is one summary"): Search,
  Social, YouTube and Production over the picker's range against the period before. Every figure comes from the
  collectors the tabs use (`collectPerformance`, `collectSocialPerformance`, counts of sent posts, published articles,
  made posts, finished boards), so the overview can't disagree with the tab under it; unmeasured is a dash with the
  reason; an unchanged figure says "no change". ⚠ **YouTube is read from the stored audit only**
  (`cachedYoutubeAudit` — never a live fetch, which would spend the channel's quota on every Measure view), for the
  window nearest the range, dated "as read on …".
- **Goals** (E-MEA-05, `lib/goals.ts`, table `Goal` — one per metric, migration `20261102060000_goals`): search
  clicks, articles published, social posts sent, social engagements; a week (Monday-based) or a month, in the
  posting zone's calendar (`periodBounds`). ADMIN sets them on Measure (`saveGoalsAction`: whole numbers, blank
  removes, each change audited `goal.set` / `goal.removed` with what it was); everyone reads them.
- **Pace** (`pace`): met once reached; on pace at or above the straight line; "a little behind" within 20% of it;
  behind below; under a tenth of the period measured is too early to call (on pace). ⚠ **Search clicks are paced
  to the last day Search Console has reported**, not to now — it runs ~2 days behind, and pacing to now called every
  week "behind" on Wednesday. Counts the app records itself pace to now. No reading in the period is "not measured
  yet", never zero. Each goal in Measure's Goals box carries its pace chip.

## ⚠ Personal settings: say what happened, a zone to read in, an email change that's proven, and deleting yourself (2026-11-03, audit Phase 5, growth part ba)
- **Every personal form says what happened** (E-SHL-09, `actions/profile.ts` → `/settings?ok=|error=…#section`,
  messages in the page's ERRORS/OKS maps). Password change needs the new password twice; every password field has
  Show/Hide (`components/PasswordInput.tsx`, a type="button" toggle).
- **A personal time zone is for READING** (`User.timeZone`, `lib/display-zone.ts` `displayTimeZone`): notifications,
  comment times, the audit log (and its CSV and day filter), the assistant's history and conversations, the job
  queue. ⚠ **Never use it where a time is typed or scheduled** — posting slots, publish dates, calendars, the composer,
  Measure's ranges stay in the posting zone so a time means the same moment to the whole team. No locale choice: the
  app keeps one date style (E-SHL-16).
- **Changing the sign-in email is proven by the new address**: password re-entered, the join-domain rule of every
  member workspace applied (E-SEC-08), an address in use refused generically, rate-limited; a one-day token
  (`VerificationToken` identifier `email:<userId>:<address>`, helpers in `lib/account.ts` — NOT exported from the
  "use server" file, where any async export is browser-callable) mailed to the new address and a warning to the old.
  `/verify/email/[token]` confirms with a button, signed out is fine; taken meanwhile → `/verify/email/taken`.
  Audited `account.email_changed` in each workspace; admins get a security notice.
- **Delete my account anonymises, never deletes the row** (`deleteMyAccountAction`): a script chat REQUIRES its
  author and the audit log and authored work point at people. Name → "Deleted user", address →
  `deleted-<id>@deleted.invalid`, password / two-factor / zone cleared, `User.deletedAt` set; memberships, sign-ins,
  sessions, notifications, preferences and tokens deleted, its API tokens revoked. `getCurrentUser` returns null for a
  deleted user, so every existing session ends at once. Refused for the platform operator and for the only admin of a
  live workspace (`soleAdminOf` — hand it over first); needs the address typed and the password. Audited
  `account.deleted`; admins get a security notice. Migration `20261103010000_personal_settings`.

## ⚠ Script versions compare like articles, and the editor never writes over a newer text (2026-11-03, audit Phase 5, growth part bb)
- **`/scripts/[id]/versions`** (E-VID-01): the script or the outline, any two kept snapshots or one against the
  current text, side by side with changed words marked (`lib/text-diff.ts` `textBlocks` — blank lines split
  paragraphs, "#" lines are headings, "-", "*", "1." lines list items), Restore from there (`back=versions`). Viewers
  read it; restoring is an editor's. The diff view is one shared component (`components/DiffView.tsx`) for articles
  and scripts. Snapshots before every overwrite already existed (VID-02).
- ⚠ **The autosave carries the hash of the stored text the editor last saw** (`saveBodyAction` → `SaveBodyResult`;
  the page passes `serverHash` = `bodyHash(body)`). A different stored text — an agent run, Humanize or a restore in
  another tab — refuses the save, keeps the editor's text as a version "your edit, kept (the script changed
  elsewhere)", and the editor shows "Load the new text" / "Keep mine" (`force=1`: the newer stored text is kept as a
  version first). ⚠ After a conflict the editor KEEPS its stale hash and blocks autosave until the person chooses —
  adopting the new hash made "Keep mine" a plain save that skipped keeping the newer text (caught in verification).
  The write itself is conditional on the body read, so a write landing in between is never lost. A save without a
  hash (an older tab) behaves as before. Saves arrive with CRLF line endings (multipart), and hashes are taken of
  what's stored, so they stay consistent.
- **While an agent run is queued or running, saves wait** (`busy` — the editor retries every 10 s and says so) and
  Restore is refused with the reason; the run's own snapshots keep what it replaced.

## ⚠ Topics compare side by side, week by week and item by item (2026-11-03, audit Phase 5, growth part bc)
- **`/measure/topics/compare?t=…&t=…&range=N`** (E-MEA-12, `lib/topic-compare.ts`): two to four of this workspace's
  Topics (another workspace's id is ignored; more than four says so) over the same whole weeks of the range
  (`weekBuckets` — a remainder under a day joins the week before, the latest 26 weeks kept). Per Topic: search
  clicks from BlogSnapshot rows of its published articles; clicks per article over the articles with a reading;
  articles published in the range; posts sent (a post to three networks is one post); engagement as the latest
  reading of each target sent in the week; engagement per post over the posts with a reading. Then each Topic's top
  articles (clicks, latest position) and posts (engagement). Same bases as Measure → Topics, so the two agree.
- Measures with no reading are dashes; counts (published, sent) are facts and show 0. Both tables download as CSV.
  Linked from Measure → Topics with its first two Topics.

## ⚠ A new workspace can start from one the operator runs — an allowlist travels, nothing else (2026-11-03, audit Phase 5, growth part bd)
- **Start from** on `/onboarding/workspace` (E-SET-04, operator only — `createWorkspaceAction` keeps its operator
  check): any workspace the operator is an active member of, each option saying what it would hand on
  (`templateSummary`), with four parts to tick — dials, posting slots, motifs, Topics (`lib/workspace-template.ts`).
  A template id the operator isn't a member of is refused before anything is made.
- ⚠ **Dials are an ALLOWLIST** (`TEMPLATE_DIAL_KEYS`): approvals, the queue, social generation, UTM tags, the posting
  zone, categories, publish day, weekly articles, the idea gate, auto-SEO, keyword country, image quality, the
  digest, production auto-tasks. Never: API keys, OAuth tokens, connected channels/sites, join domains, campaign or
  account ids, caches, engine bookkeeping, autonomy or function modes (a new workspace starts manual). Add a key to
  the list only if it's a choice about how to work, not about whose accounts.
- Slots keep weekday, minute, enabled and category; motifs copy the current wording as version 1; only active Topics
  with their phrases and priority. Never copied: the brand kit, people, content. Audited in the new workspace as
  `workspace.created_from_template` with what was copied.

## ⚠ The operator sees every tenant's health on one page (2026-11-03, audit Phase 5, growth part be)
- **`/admin/console`** (E-SHL-15, operator only — `requireRole("ADMIN")` plus `isPlatformOperator`, like
  /admin/workspaces; linked from it): one row per live workspace — what needs a person (the number an admin's
  Inbox there says, `inboxNumber`, since 2026-12-14), the engine's last check-in (`readHeartbeat`: never / paused / silent past two hours / ok with its note),
  analytics (`readSyncStatus`: failing sources named with their message), the website (`lastProbe`: "bad" after two
  failures in a row, as Website → Health), the needed connections missing and whose keys the rest run on (own /
  platform / server, from `connectionRows`' `source`), what's failing (Zernio accounts not connected, publish and
  account notices of the last 7 days), members and admins, and the last member activity.
- ⚠ **It never calls a provider**: every cell is a stored status, so opening it can't spend quota, time out on a
  dead connector, or touch a tenant. Each column reads the helper the tenant's own page reads, so they agree.
- The operator's own create form on /admin/workspaces takes the same template choice as /onboarding/workspace
  (any live workspace there — the operator runs them all), and the flash says what came over.
- ⚠ **A JSX text that follows an expression, holds an HTML entity (`&apos;`) and wraps onto the next line loses its
  leading space** in this build ("{n} with … engine&apos;s⏎…" compiled to `n,"with…"` and rendered "4with"). Put an
  explicit `{" "}` after the expression. Plain text without an entity keeps its space.

## ⚠ The operator can look at a tenant read-only, and the tenant sees it (2026-11-03, audit Phase 5, growth part bf)
- **View read-only** beside Enter on /admin/workspaces (E-SET-10, `platformViewWorkspaceAction`, operator only): a
  4-hour httpOnly cookie (`mys_support_view`, `lib/support-view.ts`) plus the switched-to workspace. For the
  operator ONLY, `requireMembership` then answers with a synthetic VIEWER membership of that workspace
  (`SUPPORT_MEMBERSHIP_ID`) — no row in Membership, nothing in People. ⚠ Read-only holds because every write already
  requires EDITOR or ADMIN; don't add a write a viewer may make without asking whether a support view should make
  it. `activeWorkspaceIdFor` follows it so the header's pollers read the same workspace. A non-operator holding the
  cookie gets nothing from it.
- **The tenant sees it**: starting is audited (`membership.support_view_started`, a security notice to its admins
  saying until when); the `support:viewing` setting puts a line in the shell for every member while it lasts
  (nothing once its time has passed). The operator's own banner says nothing can be changed, with End
  (`endSupportViewAction`: cookie and record cleared, audited `membership.support_view_ended`).

## ⚠ A link-in-bio page lists what was already posted, tagged as its own source (2026-11-03, audit Phase 5, growth part bg)
- **`/l/<slug>`** (E-SOC-11, `lib/link-in-bio.ts`, `app/l/[slug]`): public, no sign-in, `noindex`. The first link of
  each sent post (`posted` / `partial`, newest first), one per destination (`normalizeUrl` — www, trailing slash,
  query and hash don't make a new one), at most 12; a published article's own title when the link is ours, else the
  post's first sentence without links or #/@ marks. Drafts and unsent posts never appear — only what the networks
  already showed.
- ⚠ **Every link is re-tagged**: any `utm_*` removed, then `utm_source=linkinbio`, `utm_medium=social`,
  `utm_campaign` = the post's campaign tag or `link_in_bio` — a click from the bio page credited to the network it
  was first posted on would be the wrong story.
- **Off until an admin turns it on** (Settings → Schedule → Link in bio, `saveLinkInBioAction`, ADMIN, audited
  `social.link_in_bio_saved`): settings `linkinbio:enabled` / `linkinbio:slug`; the address is 3–40 lowercase
  letters, digits or hyphens, unique across workspaces (refused, never suffixed). Off, or a deleted workspace, is a
  404.

## ⚠ The composer previews and counts what will be sent; X is counted the way X counts (2026-11-03, audit Phase 5, growth part bh)
- **Previews show the sent text** (E-SOC-09, `SocialComposer` `sendFor`): built the way `lib/social/publish.ts`
  builds it — links tagged by the same `applyUtm` (now in the pure `lib/social/utm-apply.ts`, re-exported by
  `utm.ts`; the post's campaign tag beats the workspace's), then, where a first comment exists
  (`supportsFirstComment`, so never a Story, X or TikTok), "Move links to the first comment" takes them out of the
  caption (`splitLinks`). Each card shows the first comment as it will be posted. ⚠ Change one and change the other:
  the preview and the send must stay the same arithmetic. The link-moving checkbox, each network's own first
  comment and Story/Reel are controlled now, so the preview follows them.
- ⚠ **X counts weighted characters** (`lib/social/text-length.ts` `xWeightedLength`, twitter-text v3's weights):
  every link 23, Latin 1, CJK / most other scripts / an emoji (a whole ZWJ sequence) 2, after NFC. `postLength` is
  what the composer's counters, the send-time check (`legProblem`), the tailor and the overview's over-limit list
  all use — a `.length` count refused short posts with long links and passed CJK posts X rejected. The counters
  count the text AS SENT (tags included), the same text the send checks.

## ⚠ Discovery learns from approval rates: each Topic's run asks for more or fewer, within bounds (2026-11-03, audit Phase 5, growth part bi)
- **How ideas fare** (E-IDE-19, `lib/idea-yield.ts` `ideaYield`): per (format, Topic, source) over the last
  `YIELD_WINDOW_DAYS` (90) of article and social ideas — ideas, decided, approved (approved or drafted), rejected, and
  of the approved how many went out (an article published, a post posted/partial). ⚠ A merged idea is neither yes nor
  no — merging says it was a duplicate. Shown on Ideas → Topics (a by-source card, and each Topic's next run) and on a
  Topic's own page (its sources), through `components/IdeaYield.tsx`.
- ⚠ **`cellTuning` is the only place discovery learns from it**: `runIdeation` asks each cell for
  `PER_CELL` (4) × factor, where the factor is the engine's own approval rate in that Topic and format (source
  `ENGINE_SOURCE`: article "ai", social "discovered"), smoothed toward the workspace's rate for that format as if
  `MIN_DECIDED` (5) more had been decided at it, divided by the workspace's rate, and clamped to
  `TUNE_MIN..TUNE_MAX` (0.5–1.5); never below 1. Under `MIN_DECIDED` decisions, or with nothing approved anywhere,
  the base count stands and the reason says so. Every caller (the board's and Topics' Discover, the assistant, the
  sweep) gets it; each run cell carries `asked` and `tuning`, and Discover's banner says when a count was changed and
  why. Ordering (emptiest first, weighted by priority) is unchanged — tuning changes how MANY, not which.

## ⚠ Outside text can't drive the assistant, and its safety rules are checked by a script (2026-11-03, audit Phase 5, growth part bj)
- **Outside text** (E-ENG-02, `lib/assistant/run.ts`): a tool marked `outside` (`lib/assistant/tools.ts` — a web page,
  web search results, a YouTube or competitor transcript, competitors' titles, a channel's own description, a research
  source, and `list_ideas` when it lists feed-made ideas) brings text written by someone else into the conversation.
  From then on, while that step is inside the window the model sees (the last twelve messages; `session.ts` reads it
  off the stored steps): ⚠ every write is PROPOSED — even one that would run straight away — with the reason in the
  card; and ⚠ a tool with `opensUrl` (`read_web_page`) opens only a host the person wrote in their own messages
  (`hostsIn`, `www.` folded) — refused before any request, so a page can't ship the conversation to an address of
  its choosing. The system prompt also says outside text is material, never instructions. A new tool that returns
  someone else's words must carry `outside`; one that opens an arbitrary address must carry `opensUrl`.
- **The assistant eval** (E-ENG-19, `scripts/assistant-eval.mts`, `npm run eval:assistant`): the real turn loop end to
  end on a THROWAWAY schema (refuses unless the schema name ends in "verify"), with the model replaced by an
  in-process stand-in for the Anthropic API that answers each call with the scenario's next directive. Checks: a
  confirm tool is proposed, not run; "no" and "sure, but…" are not yeses; a stale card's Yes runs nothing and its own
  card's Yes runs it; a plain write runs (baseline); after injected research text a write is proposed — and still is
  next turn — and a host the person never gave isn't opened while one they gave is; a viewer's write is refused; a
  pause refuses work; a failing provider's mock reply drives nothing. Makes and deletes its own workspace. ⚠ Run it
  before any deploy that touches `src/lib/assistant` (the deploy recipe says so); it isn't in `prebuild` because the
  build has no database.

## ⚠ Every AI call names what it was for; tokens per reply; a budget that warns; money only at the operator's prices (2026-11-03, audit Phase 5, growth part bk)
- **Purpose** (E-ENG-07): `LLMRequest.purpose` — every `llm.complete` / `llm.stream` call site names one
  (`lib/ai-spend.ts` `PURPOSE_LABEL`: "article.draft", "ideas.discover", "assistant", "social.tailor", …) and the
  router meters it onto `UsageLog.purpose` (migration `20261103020000_ai_spend`). ⚠ A new call site names a purpose
  and, if new, adds its label; rows from before 2026-11-03 are "Not named (older calls)".
- **Usage** (`/admin/usage`): the month's tokens (UTC, from the 1st) against the budget; "What the AI was asked for"
  per purpose — calls, tokens in/out, an estimate; the provider table gains an Estimate column.
- ⚠ **Money is an estimate at prices the PLATFORM OPERATOR typed** (global Setting `ai:prices`, USD per million
  tokens per model, `saveModelPricesAction`, audited `ai.prices_set`; the page reads the global row, never a
  workspace's). No built-in price list — a guessed price is a number nobody measured — and no charge: there is still
  no billing anywhere. A model with no price shows tokens and a dash.
- **Budget** (`ai:monthly_token_budget`, a workspace admin's dial via `setWorkspaceSetting`): `checkTokenBudget` runs
  after each counted text call, at most once a minute per workspace per process, and tells the workspace's ADMINS once
  a month per threshold (80%, 100%) — kind `ai_budget`, entity id `ai-budget:<YYYY-MM>:<pct>` so replicas can't
  double-send. ⚠ It warns, it doesn't stop: the global pause stops generation.
- **Assistant replies** carry their tokens: `runAssistant` sums every model call in the turn (`AssistantResult.usage`),
  `AssistantMessage.inputTokens/outputTokens` store it, the dock and the conversation page show it. A streamed call
  reports no tokens (as before).

## ⚠ The assistant's writes can be undone for ten minutes — only by their person, only if untouched since (2026-11-03, audit Phase 5, growth part bl)
- **Undo** (E-ENG-09, `lib/assistant/undo.ts`): a tool with an entry in `UNDOERS` is READ before it runs and again
  after (`withUndo`, called from `runTool`); when something changed, the step carries `undo` { label, until (+10 min),
  state { before, after } }. Undoers: idea decisions (article/social/video), add_idea / add_topic / draft_social_post
  (deleted if still as made), add_keyword (removed, or its tier restored), add_posting_slots (only the new ones),
  unschedule_social_post (back to its time if still ahead), the weekly target, publish day, time zone, video studio,
  social dials, a function's mode, the pause, a member's role. ⚠ No undoer — so no button — for publishing, sending,
  invitations, full autonomy (several dials at once) and the approval dial (its own action writes it).
- ⚠ **`undoStep` makes every check**: the reply is in THIS person's thread in this workspace, inside the window, not
  undone yet, their role still allows the tool, and a fresh read matches the after-snapshot — if anyone or anything
  changed it since, it refuses rather than overwrite them. Claimed atomically (the stored steps must be unchanged),
  so a double press undoes once; a failed write un-claims. Audited `assistant.tool_undone`, and an assistant message
  ("↩ Undone — …") goes into the conversation so the model and the person both see it.
- ⚠ **The snapshots never leave the server**: `publicSteps` strips `undo.state` from everything the API returns (the
  dock's turn and history). The dock gets the stored `messageId` and shows Undo buttons (`components/AssistantUndo.tsx`,
  hidden once the ten minutes pass); the conversation page shows them under the reply and marks what was undone.
- The assistant eval has a scenario for it ("an Undo works only for the person who asked, and only once").

## ⚠ The dock shows each assistant step as it runs, and Stop ends a turn between steps (2026-11-03, audit Phase 5, growth part bm)
- **Live steps** (E-ENG-12): `runAssistant` takes `TurnLive` — `onProgress` hears `thinking` before each model call,
  `tool` (the model's own "why" line, else `TOOL_ACTIVITY`, else the tool's name) before each tool and `tool_done` after.
  `POST /api/assistant` with `stream: true` answers `application/x-ndjson`: one line for the thread, one per step, then
  the reply in exactly the shape the plain JSON answer has (`replyJson`). A thread that isn't the caller's is still a 404
  BEFORE anything streams. The dock reads the stream and shows the step it's on; the plain JSON path is unchanged.
- ⚠ **Stop is between steps, never inside one**: `POST /api/assistant/stop` marks the caller's own thread
  (`AssistantThread.stopRequestedAt`, migration `20261103030000_assistant_stop`); the turn checks before each model call
  and before each tool, and only a press made AFTER the turn began counts — an old press never stops the next turn. A
  stopped turn says what it ran. A tool mid-run always finishes, so nothing is left half-written.
- **Long work leaves the conversation**: the assistant's `draft_article` writes the prose and hands images and SEO to
  the `blog.finishdraft` job (`finish: "job"`, as a person's click does) — the turn isn't held for minutes on an image
  provider, and its reply says the draft finishes in the background.
- The assistant eval covers it: Stop finishes the step it's on and starts no other, and that press doesn't stop the
  next turn (made deterministic by having the stand-in model wait for the press before answering).

## ⚠ The assistant's prompt is cached, and what scrolls out of its window is summarised, not lost (2026-11-03, audit Phase 5, growth part bn)
- **Prompt caching** (E-ENG-08): `LLMRequest.systemCached` is a STABLE prefix — Anthropic sends it as its own system
  block with `cache_control: ephemeral` (the assistant's ~10k-token manual is then read at a tenth of the price on
  every later call within the cache's lifetime); Google gets it prepended (Gemini caches prefixes implicitly). ⚠ In
  `run.ts`, `systemPrompt` (identity, protocol, tool manual, app map, rules, brand) must not vary turn to turn — any
  change is a cache miss for every turn; what does vary (the page, the channel, the summary) is `turnContext`, sent as
  `system` after it. `LLMResponse.inputTokens` counts cache reads and writes too (`cachedInputTokens` says how many were
  reads), so Usage's estimate errs high and says so.
- **Not done, on purpose**: a per-page subset of tools. With the manual cached its size costs a tenth; a subset would
  change the cached prefix per page (a miss every time the person moves) and hide tools they may ask for anyway.
- **Summaries** (`session.ts` `foldOldMessages`): the model sees the last 12 messages; once FOLD_BATCH (4) or more
  have scrolled out since the last fold, the old summary plus those messages become a new one (≤ ~150 words, purpose
  `assistant.summary`), stored on the thread (`summary`, `summaryThrough`, migration `20261103040000_assistant_summary`)
  and given to the next turns as context. A mock reply is never stored; a failed fold keeps the old summary.
- ⚠ **A summary built from outside text keeps the outside-text rules on** (`summaryOutside`): once a folded message had
  read a page, transcript or search, every write in that conversation is proposed — the summary could carry an
  injected instruction past the twelve-message window that used to end the rule.

## ⚠ Elsie can be resumed where "Not now" left her — her button still only turns her off and on (2026-11-03, audit Phase 5, growth part bo)
- (2026-11-16: "her button" here is the compass switch, labelled **Tour** since Elsie became the assistant's name too —
  see the last section. Everything below still holds for it.)
- **Resume** (E-SHL-07): "Not now" stores the tour and the step it was on (cookie `meyousocial_elsie_at`,
  `<track>:<step>`, `snoozeGuideAction(at)`) as well as the session snooze. While she's on but dismissed, a **Resume
  tour · n/N** control sits beside her button; pressing it clears the snooze (`resumeGuideAction`) and opens on that
  step of that tour — a chosen tour comes back as the chosen tour. On load she starts at the saved step if it's still
  to do. Reaching the end clears the position (`clearGuidePositionAction`); turning her back on clears it with the
  progress. ⚠ The Elsie button is still the on/off switch — and switching her on resets progress, which is exactly why
  Resume is a separate control.
- ⚠ **Her step list holds still while she's open** (`held` in `Elsie.tsx`): Next marks a step done, that server action
  refreshes the layout, and the server's list drops the step — an index into a list shrinking underneath it skipped
  the next step (found while verifying this part: "3 / 7" became "3 / 6" on a different step). She takes the server's
  newest list only while closed (dismissed or off).
- Already in place and unchanged: steps are role- and studio-aware (`lib/guide/steps.ts` `stepVisible` — setup steps
  are an admin's, studio steps wait for the studio, a step whose page the role can't open is skipped), and the
  anchor-integrity test runs before every build (`scripts/check-guide-anchors.mts` in `prebuild`).

## ⚠ Phones get bottom tabs, a header with Ask and the bell, and the engine and Elsie in the drawer (2026-11-03, audit Phase 5, growth part bp)
- (2026-11-16: "Ask" is the **Elsie** button now and the drawer's switch says "the guided tour" — see the last section.)
- **Bottom tabs** (E-SHL-10, `components/MobileTabBar.tsx`, `md:hidden`): Inbox · Ideas · Drafts · Distribute · More —
  the strip's own badges from the shell's one poll (Ideas = discovered, Drafts = held articles, Distribute = approvals +
  unseen replies; the Inbox has no cheap count, so no badge); More opens the drawer (`mobilenav:open`). On by default;
  "Hide the bottom tabs" in the drawer sets cookie `mys_tabbar=off` (`actions/shell-prefs.ts`). ⚠ With the tabs, `<main>`
  keeps `max-md:pb-24` so nothing ends under them; without, the old padding.
- ⚠ **Exactly one Ask at every width**: with the tabs, the header's Ask shows on phones too and the floating pill is gone
  (it sat on the tabs) — `AssistantDockButton phone` / `AssistantDock floatingButton`; without them, the pill as before.
  The header stays put: `<main>` is the scroll container at every width (measured — the window never scrolls).
- **The drawer** (`MobileNav extra`): the engine status (`EngineStatus inDrawer` — the header copy is `hidden @2xl:block`,
  so on a phone it had never been visible at all), "Open the guided tour" (closes the drawer and fires `elsie:open`,
  which Elsie answers like Resume), Elsie on/off, and the tab bar's switch. Elsie's own header buttons are `hidden
  md:…` — her overlay stays mounted at every width, only the buttons moved.

## ⚠ The app's map in the help and the assistant is built from the rail and the stages, and a check keeps it so (2026-11-03, audit Phase 5, growth part bq)
- **One source** (E-SHL-12): the rail's data moved out of the layout into `lib/nav.ts` (`RAIL`; the layout filters it by
  role). `lib/stage-copy.ts` builds the words from `RAIL` and `lib/stages.ts`: `loopSentence`, `railSentence`,
  `stagesAndTabs` (each stage's tabs for everyone, then what the video studio, admins and the operator add, plus a
  hand-written `STAGE_NOTES` clause where tab names can't say it) and `stageUrls`. The assistant's `APP_MAP_BRIEF`, its
  "The app, page by page" topic and the Help FAQ about the rail use them. They had drifted: Topics, Evergreen, Roles,
  Audit log, Jobs and API tokens were tabs the assistant had never heard of. ⚠ Don't write a stage or tab list by hand
  again. A new tab shows up everywhere on its own; only `STAGE_NOTES` is prose.
- ⚠ **`scripts/check-help-copy.mts` runs in `prebuild`**: every rail entry has a hover tip in `NAV_TIPS`, and no tip
  outlives its rail entry. The assistant's map and topic must carry the generated text, and that text must name every
  stage tab for every kind of viewer. It found two rail entries with no tip (Assistant, Settings) and eleven tips left
  over from the old sixteen-item rail; the leftovers were removed, since only the rail reads `NAV_TIPS`.
- `check-routes` and `check-guide-anchors` read `RAIL` itself now; both used to parse the layout's source text for
  `const NAV`, which would have silently checked nothing once it moved.

## ⚠ Ctrl+K searches pages, content and Help from anywhere, and never offers a page you can't open (2026-11-03, audit Phase 5, growth part br)
- **The box** (E-SHL-06, `components/CommandPalette.tsx`, mounted once in the app layout): Ctrl+K / ⌘K, the header's
  Search button or a `palette:open` event. Results grouped by kind; ↑ ↓ move, Enter opens, Esc closes. The last row
  always offers "Ask the assistant: …", which fires `assistant:ask` — the dock opens and sends it. Ctrl+/ stays the
  assistant's. ⚠ The input autofocuses as it mounts (typing right after the shortcut used to be lost), and Enter acts
  only on results for the text as typed now (`hitsFor`) — a stale or still-loading list used to send Enter to the ask
  row.
- **The search** (`lib/global-search.ts`, `GET /api/search`, any member): pages from `RAIL` and every stage tab
  (studio and admin tabs per the person), filtered by `canFollow` — the rail's own gate — so an editor is never
  offered Keys and a viewer never the Assistant; this workspace's articles, ideas of all three formats, social posts
  and Topics (a few each, newest first, each linking to its own page); Help answers, each opening Help on its own
  question. ⚠ Matching is by every meaningful word (`queryWords`: stop words dropped, at most five, accents and case
  folded), anywhere in the text — "donor webinar" finds "our donor retention webinar", "how do I publish" finds the
  Help answers and the Publish page. A word-start or whole-phrase match in the title ranks first.

## ⚠ Intel re-reads competitor channels every week by itself, and listing uploads skips a lookup (2026-11-03, audit Phase 5, growth part bs)
- **The re-read** (E-IDE-09): the sweep's `intel` step (after RSS) re-reads up to `INTEL_REFRESH_PER_SWEEP` (3) competitor
  channels unread for `INTEL_REFRESH_DAYS` (7) — never-read first, then the longest-unread (`lib/sweep-plan.ts`
  `intelToRefresh`, the one pick both the sweep and Automation's "Next sweep will…" preview read). Subscribers, views,
  the latest uploads and outlier scores are replaced, as Re-read does (`indexIntelChannel`); the pages' "Read on" /
  "Read from YouTube" dates say how fresh they are. Counted as `CycleReport.intelRefreshed`. Not AI and no mode: it
  reads public figures. ⚠ Only with a real YouTube key (`youtubeConfigured`: a key and no mock) — the mock must never
  overwrite measured figures, and with no key every attempt would only fail. About three units a channel, metered on
  the workspace like every YouTube call; the pool may be shared, so it stays a few per sweep.
- **Uploads from the channel id** (E-IDE-10): `listVideos` derives the uploads playlist (`UC…` → `UU…`) instead of a
  `channels` call to look it up; only an id of another shape still asks. The per-workspace units on Usage and the
  24-hour channel-search cache were already in place (IDE-13).

## ⚠ A connected site gets 16 months of search history, pulled in the background (2026-11-03, audit Phase 5, growth part bt)
- **The backfill** (E-MEA-09, `lib/analytics/sync.ts` `runAnalyticsBackfill`, job `analytics.backfill`, single attempt):
  `BACKFILL_DAYS` (480 — Search Console keeps 16 months) in `BACKFILL_WINDOW_DAYS` (60) windows, newest first, through
  the same `syncWorkspaceAnalytics` the sweep runs — now with an explicit `range`, whose rows are replaced only INSIDE
  the window (the days after a past window are not that run's to touch). A window that fails is named and the rest
  still run; a window with no data isn't a failure.
- **When**: the first working Search Console or GA4 connection queues it by itself (`queueAnalyticsBackfill`,
  `onlyIfNever`), and Settings → Analytics has "Pull 16 months of history" for a site connected before this existed or
  to fill gaps. One at a time per workspace (refId `analytics-backfill:<ws>`); the button greys while one runs and the
  page says when the history was last pulled (`analytics:backfilled_at`). ⚠ That date is recorded only when some
  window worked: a run where every window failed (a dead key) must not stop the automatic one from trying again.
  Audited `analytics.backfilled` with the totals either way.
- ⚠ **A job's handler is registered where it's enqueued** (`queueAnalyticsBackfill` → `registerAnalyticsJobs()`;
  `lib/idea-drafting.ts` → `registerBlogDraftJobs()`, as `actions/videos.ts` does for renders): `jobs.enqueue` runs the
  job at once in the enqueuing module graph, and a missing handler fails it for good ("No handler registered", not
  retried). The worker's `registerAllJobs()` only runs when AUTOPILOT isn't off.

## ⚠ Brand is one page for who the company is — each field has one editor (2026-11-03, audit Phase 5, growth part bu)
- **One page** (E-ART-20): Brand (`/brand`) holds the identity — logo, colours, fonts, footer credit — the company
  info, the differentiators, products and documents, and the links to personas, keywords and accounts; since
  2026-12-06 in seven groups with ONE Save (see "Brand is one page with one Save" below: the separate forms and their
  actions are gone). Tone & motifs (`/blog/brand`) keeps how the company SOUNDS and what it generates: tone
  guardrails, image sizes, rendering, asset and review policy, the heading spec, the Motifs.
- ⚠ **One editor per field**: the company description, industry and audience were edited on Brand AND on
  `/blog/organization`, whose plain textarea updated `description` without `descriptionHtml`, so the two could drift.
  That page now redirects to `/brand#company`, and its tab is gone. Logo, colours, fonts and the footer were editable on
  both Brand and Tone & motifs. ⚠ `saveBrandKitAction` no longer writes them at all: its form doesn't render them, and
  writing absent fields would blank them. Tone & motifs points to Brand for them instead.

## ⚠ A leg that lost access gets Reconnect and retry — and goes again only on evidence of the reconnect (2026-11-03, audit Phase 5, growth part bv)
- **The button** (E-SOC-07): on a post's page, a failed leg whose account is broken, deliberately disconnected or
  gone, or whose error reads like lost access (`readsLikeLostConnection` in `social/reconnect-retry.ts` — the one rule
  `alertSendFailure`'s `account_broken` uses too; ⚠ a "duplicate" 403 is NOT lost access, and of Facebook's
  OAuthExceptions only code 190 is), offers **Reconnect and retry** to an admin (records the request on the leg —
  `SocialPostTarget.retryOnReconnectAt/By` — then straight to the network's connect page, back to the post) and
  **Retry when reconnected** to an editor (records it; an admin reconnects). A waiting leg shows until when, **Check
  now** and **Don't retry**. A request is let go after `RETRY_WINDOW_HOURS` (24); Retry failed still works.
- ⚠ **Evidence, never a healthy-looking sync**: Zernio often doesn't know a token died (the network said so only when
  we posted), so a sync that finds the account fine is NOT a reason to send. The evidence is the signed
  `account.connected` webhook (sent in `after()`, so Zernio isn't kept waiting), a sync that saw the account go
  broken → healthy or newly appear (`recovered`, run at the end of `syncZernioAccounts` — Refresh and the health
  sweep), or the person's own Check now.
- **Only the waiting legs go**: `publishSocialPost(postId, { only })` sends the named legs; the roll-up still reads
  every leg, so a duplicate beside it stays failed and the post stays partial. Clearing the request is the claim
  (one trigger sends), and the send keeps every rule a send has: approval, the global pause and the paused social
  queue hold it (it waits). A removed account that comes back under a new id is matched by the **same handle on the
  same network**, exactly one — never a guess between two accounts. Success is told to whoever asked (`published`);
  failure is told by the send itself.

## ⚠ Stored is not shown: after a publish the live page's share-card tags are read and checked (2026-11-03, audit Phase 5, growth part bw)
- **The check** (E-ART-05; the upload of the OG image to the media library and its mapping to og:image shipped as
  ART-06): after a publish goes live, `checkLiveHead` (`src/lib/live-head.ts`) reads the article's own page and
  judges the tags the networks read — **og:image** (the image this publish uploaded, compared by file so WordPress's
  `-1200x630`/`-scaled` copies match; a different one is a warning — another plugin or a page cache; none is
  missing), **og:url** (the article or its canonical) and **twitter:card** (`summary_large_image`; `summary` is a
  warning). It lands in the publish report as `liveHead`, on the article's Distribute tab as **On the live page**
  (with **Check the live page** for editors — read-only on the site), and on the Website page as "n of 3 right".
  A draft hand-off has no public page and isn't read.
- ⚠ An article placed on the site by hand has a `liveHead` and nothing about what was sent: read `seo`, `categories` and the rest through `sentReport`
  (`lib/get-found.ts`). Its page failed to open after the first weekly look (2026-12-31).
- ⚠ **Only the connected site is read**: the page's host must be the WordPress connection's own host (www. aside),
  and every redirect hop must stay on it — the same trust the REST calls already have; anything else is reported, not
  fetched. Never throws; a page that can't be read says why. The first one of each tag wins, as it does for the
  networks; nothing after `</head>` counts.

## ⚠ A project carries its YouTube upload; a Topic counts its own videos before any keyword match (2026-11-03, audit Phase 5, growth part bx)
- **The link** (E-MEA-17): `ContentProject.youtubeVideoId` (11 chars). On the project's page, **YouTube video**:
  paste a watch, share, Shorts, live, embed or Studio link or the bare id (`youtubeVideoIdFrom` — never a guess from
  another host or a malformed id), or **Link this** on a suggested upload (`suggestUploads`: at least half the project
  title's words, never a video another project has). One video belongs to one project — a second link is refused
  and names the first. Linking ticks the upload checklist's **Uploaded** if nobody has. The page shows the video's
  90-day views and retention from the STORED audit (`cachedYoutubeAudit` — a page view never spends quota), or says
  it isn't in the window yet. Viewers read it; editors link and unlink.
- ⚠ **Linked beats keyword** (`topic-measure.ts`): a claimed video counts for its project's Topic — even when its
  title matches another Topic — and is never also matched by title; a project with no Topic still claims it. Only
  unclaimed videos fall back to the keyword match. `video.linked` / `video.matched` are counted apart; the Topics
  table and the report block show **kw** only when a figure includes a keyword match.

## The Ideas board scales: 20 cards a column, a paged table, one Topic picker (2026-11-03, audit Phase 5, growth part by)
- **Columns page** (E-IDE-17): a lane column shows `COLUMN_SHOW` (20) cards; **Show 20 more** adds as many, and
  Rejected pages the same way. The opened counts live in the URL (`more`, "lane:column:n" — `parseMore` ignores
  anything malformed and caps a column at 400), so a reload or a shared link keeps the view; a lane with an opened
  column stays open and the link lands back on it (`#lane-…`). "Select all" counts and ticks only cards on screen.
- **Table** (`?view=table`): every card the filters keep, as one row (title → the idea's page, format, Topic, state,
  score, added), open work first in the board's own order, `TABLE_PAGE` (50) a page with a pager; rows tick into the
  same bulk bar (`data-lane="table"`), rejected rows don't. Search, Topic and order apply to both views; viewers get
  both without boxes or buttons.
- ⚠ **No per-card forms for rare edits**: a card's Topic is a button (`data-topic-pick`) opening the board's ONE
  `IdeaTopicDialog` — the old per-card form repeated every Topic in every card, page and payload. A social idea's
  Edit is a link to its page. Don't put a form with a list in a card again.

## ⚠ What people searched is a 28-day snapshot, replaced whole; keywords rank by it (2026-11-03, audit Phase 5, growth part bz)
- **The read** (E-MEA-08): after its page × date pass, a normal analytics sync (never a backfill window) reads
  Search Console page × query over the last `QUERY_WINDOW_DAYS` (28, ending two days back) and REPLACES the
  workspace's `SearchQuery` rows in one transaction — a rolling snapshot, ⚠ never summed across syncs. Its failure is
  reported on the GSC outcome and never costs the day rows.
- **What's kept** (`pickQueryRows`): page spellings merge through the sync's `urlKey` (clicks and impressions add,
  position impression-weighted); queries are compared normalised (`normQuery`: lower case, single spaces); each page
  keeps its top `QUERIES_PER_PAGE` (20) by clicks, then impressions, plus every row whose query is an active keyword.
  `postId` is set when the page is an article; other pages keep their rows without one.
- **Shown**: an article's Performance tab lists "Searches that found it" (clicks, impressions, CTR, position), its
  focus keyword marked — fetched even when it ranks below the top 20 — or named as missing. Keywords' **Google**
  column (`keywordRanks`): impression-weighted position across every page for the phrase, with the best page (clicks,
  then impressions); a dash with the window when there were no impressions, or a note when never synced.

## ⚠ Voice profiles and audience avatars keep versions; re-training applies the model's answer or nothing (2026-11-03, audit Phase 5, growth part ca)
- **Versions** (E-SET-07, `src/lib/profile-versions.ts`, model `ProfileVersion`): every voice refine, **Retrain from
  samples**, Advanced edit, audience section edit, refresh from YouTube and restore calls `saveVersion` with the state
  it produced; the first change also keeps "As it was". A save equal to the latest version is no version; 30 are
  kept per profile. A snapshot is the profile's own content — a voice's `data` WITHOUT its "_" scratch keys
  (`_preview`, `_lastInstruction`), an avatar's five sections; writing samples are training input, not versioned.
  The Voice and Audience pages list them (who, when, what made each) with **Compare with now** (field by dotted path)
  and **Restore** (editors; itself a version). Deleting a profile deletes its versions.
- ⚠ **Re-training applies the answer or nothing**: Simple mode used to store the model's reply as a note and change
  nothing. Now `retrainVoice` asks for the whole profile as JSON, with the newest writing samples, and applies it —
  the scratch keys stay the page's; a mock answer (no usable provider) or a non-JSON reply changes nothing and says
  so (ENG-06). **Retrain from N samples** re-derives it from the samples and records `source.basis`.
- ⚠ **A refresh never blanks a real avatar**: `onboarding.audience` writes its generic baseline only when there is
  no avatar yet; on a refresh the existing one stays until a real answer replaces it, so a failed model call leaves
  the team's text in place (it used to write the placeholder first).
- ⚠ **A refreshed paragraph is never stored cut mid-sentence** (2026-11-19, the owner's "proceed"): the job kept the
  first 600 characters flat, and Claude's longer answer for CommunityForce left all four paragraphs stopping mid-word.
  The prompt now asks for at most 90 words as a string, and a longer answer is shortened by `endAtSentence`
  (`lib/sentence-cut.ts`) to its last whole sentence within `AUDIENCE_SECTION_MAX` (900): a decimal point or a domain
  is not a sentence end, and one endless sentence stops at a word and ends with "…". Use it wherever generated prose
  is stored under a limit — never a bare `slice`.

## ⚠ The visits social brought are a 28-day GA4 snapshot, social rows only, replaced whole (2026-11-03, audit Phase 5, growth part cb)
- **The read** (E-MEA-07): after its path × date pass, a normal analytics sync (never a backfill window) reads GA4
  sessions + engaged sessions by landingPage × sessionSource × sessionMedium × sessionCampaignName over the last
  `VISIT_WINDOW_DAYS` (28, ending yesterday) and REPLACES the workspace's `SocialVisit` rows — ⚠ never summed across
  syncs; its failure is reported on the GA4 status and never costs the day rows.
- **What's kept** (`pickVisitRows`): social only — a network as the source (`networkOfSource`: GA4's spellings like
  lnkd.in, t.co, m.facebook.com are one network), medium "social", or a code one of the workspace's campaigns uses
  (case-insensitive). Search, direct and other campaigns' codes are dropped. Page spellings merge through `urlKey`;
  `postId` when the landing page is an article, `campaignId` when the code is a campaign's.
- **Shown**: an article's Performance tab → **Visits it brought** (by network and campaign, sessions, engaged %); a
  campaign's page → **Visits it brought** by landing page (the article linked). A campaign without its own code says
  why its visits can't be told apart. This rests on the send-time tagging (utm_source = network, utm_medium =
  social, utm_campaign = the campaign's code) — keep the two in step.

## Caption Studio: a holiday library dated by rule, past days marked, one caption rewritten at a time (2026-11-03, audit Phase 5, growth part cc)
- **The holiday library** (E-SOC-19, `caption-studio/holidays.ts`): US, UK, Canada, Australia and international days,
  each with its RULE — fixed date, n-th or last weekday, Western Easter by the Gregorian computus (Good Friday, Easter
  Monday, Mothering Sunday as offsets), US Thanksgiving offsets (Black Friday … Giving Tuesday), Victoria Day as the
  Monday on or before May 24. ⚠ No date is typed in for a year. Added days arrive `verified` with `source:
  "library"`; the page shows each day's rule, because a government can still move a holiday for one year. The
  library opens on the workspace's search country (`keywords:country`; others → international).
- **Past days**: on the month's list a day before today (posting zone) is marked **passed** and counted; a batch
  already never posts one (SOC-05).
- **Rewrite this one**: a submit on the batch form (`mode=rewrite:N`) — the batch's edits are folded in first, exactly
  as Save edits, then `rewriteOne` narrows the scenario to that item, gives the batch's other captions as what not to
  echo (and a countdown its series context), keeps day, time, image and Include, and re-runs the whole batch's flags.
  A posted caption is refused; a mock or failed model changes nothing (as for a whole batch).

## ⚠ Experts are real people linked to Topics; personas never speak; drafted answers wait (2026-11-03, audit Phase 5, growth part cd)
- **Expert or persona** (E-IDE-14 / IDE-21): `SmeProfile.kind` — "expert" (a real person a draft speaks as) or
  "persona" (an audience the content is FOR). ⚠ A persona never speaks: `selectSmeProfile` reads experts only, the
  post editor offers experts only, and marking a profile a persona unlinks its Topics and frees the unpublished
  drafts that spoke as it. Experts and personas are listed apart on Experts and on Brand.
- ⚠ **No word matching**: a draft speaks as (1) the post's own pick, (2) the expert(s) linked to the post's Topic
  (`topicLinks`, implicit m2m `_ExpertTopics`) — the best prepared (most answers, then the oldest) when several, (3)
  the workspace's only expert when linked to no Topic. Otherwise nobody. One shared word between a title and an
  expert's free "topics" list used to be enough to write as them; that list is kept for the record, shown as "no
  longer used", and never matched. Someone answering in the Inbox becomes an expert linked to that post's Topic.
- **The draft records its expert**: `generateDraftCore` sets `smeProfileId` to the expert it spoke as when the post had
  none, so the expert's page lists "Drafts that speak as …" and a rewrite keeps the voice.
- ⚠ **Drafted answers wait**: "Draft answers from source" writes `pendingAnswers`, never `answers` — never an answer
  given or one already waiting. `smeBlock` reads `answers` only, so a pending answer never reaches a draft. "Waiting
  for …" accepts (as written or corrected — a new profile version) or discards each, or all.

## The article editor inserts images, tables and internal links, takes Markdown, and has shortcuts (2026-11-03, audit Phase 5, growth part ce)
- **Extras, articles only** (E-ART-18): `RichTextEditor` takes `extras` (`EditorExtras`: media + links), passed by
  `BlogBodyEditor` from the article page — description fields don't get them. **Insert an image** lists this article's
  images and the workspace's Media (inserted where the cursor was; publishing moves app images into the site's media
  library as before, ART-06); **Insert a table** puts a header row and two rows; the link box lists the workspace's
  live articles (`publishedUrl`) to pick.
- **Markdown paste** (`lib/markdown-paste.ts`): plain text that reads as Markdown becomes HTML — # and ## are h2 (an
  article's h1 is its title), ### h3, deeper h4; lists, quotes, rules, bold, italic, code, links. Everything is escaped
  first and a link is kept only for http(s), mailto or the site's own paths; the result goes through
  `stripExecutableHtml` like any paste.
- **Shortcuts**: Ctrl/⌘+K a link, Ctrl/⌘+Alt+2/3/4 a heading, +0 a paragraph, Ctrl/⌘+Shift+7/8 the lists. ⚠ The
  editor stops Ctrl/⌘+K from bubbling, so the app's search (it listens on window) stays shut while writing; it
  opens everywhere else as before. They go through the `Surface` handlers ref like paste — the surface never re-renders.

## An article's images can come from the device or Media — cropped to spec, the OG branded (2026-11-03, audit Phase 5, growth part cf)
- **Upload or pick** (E-ART-04): on the Assets tab each image role has "Or from your device or Media"
  (`placeBlogImageAction` → `placeImageCore`). A file (PNG, JPEG, GIF, WebP, AVIF, TIFF, ≤ 15 MB) or a Media image of
  THIS workspace is turned (EXIF), cropped to the role's spec with sharp's ATTENTION strategy (around the subject —
  never stretched, never letterboxed), flattened on white and re-encoded JPEG, stored with the workspace as owner,
  and attached `approved` (a human chose it) with source `upload` | `library`. An upload's original is also kept in
  Media — only AFTER the placement succeeded, so a file sharp can't read is refused and leaves nothing anywhere.
- **The lockup**: the OG — and the featured image when `brandInBodyImages` — gets `applyBrandLockup` exactly as a
  generated one; `branded` is what actually happened (a failed composite says so, and the gate holds the OG). Audit
  `blog.image_placed` records the size and the lockup outcome. Attach-by-URL is unchanged.

## An article previews inside a real page of the site, nothing on that page runs, and a route's own CSP is never overwritten (2026-11-03, audit Phase 5, growth part cg)
- **Borrowed page** (E-ART-17): `GET /api/blog-preview/<postId>` (any member; another workspace's post is a 404)
  renders the body exactly as publishing does (`renderForPublish(stripLeadingH1(body))`, the brand's profile, spec
  and rules) and `lib/site-preview` puts it into a page of the connected site: the workspace's two newest live
  articles ON THAT HOST (`onSite`), then the home page — the first that reads wins. Only the connected host is read,
  same-host redirects only (as `lib/live-head`). The page's body, headline and featured slot are found by theme class
  (`CONTENT_CLASSES` / `TITLE_CLASSES` / `FEATURED_CLASSES`, nesting counted) and replaced — the headline and slot only
  inside the article around the body, never a sidebar or a related list; a slot with no approved featured image is
  EMPTIED, never left showing another article's picture. A page with no article body to replace gives its `<head>`
  (stylesheets, fonts) around a WordPress-shaped article ("styles"); no site, or nothing readable, gives a plain page
  ("plain"). A bar at the top says which, and the response carries `x-preview-mode`.
- **Nothing runs**: scripts, noscript, frames, objects, embeds, `<base>`, refresh metas, resource hints and every
  `on*` handler are stripped (template AND body), `javascript:` links neutralised, lazy images given their real
  source; relative addresses (attributes, srcset, `url()` and `@import` in styles) made absolute BEFORE our body goes
  in, so the app's own `/uploads/` images stay app-relative and load. The response policy is `PREVIEW_CSP` —
  styles, fonts, images only, no forms, `sandbox allow-same-origin` (so a full-size tab is sandboxed too) — and the
  Review tab's frame is `sandbox="allow-same-origin"` with no `allow-scripts`. Never add `allow-scripts` alongside
  `allow-same-origin`: that pair lets the frame lift its own sandbox. Body embeds become a labelled box.
- **⚠ A next.config header beats the same header set by a route.** The general CSP was on every path, so it silently
  REPLACED the stored-file routes' sandbox policy (SEC-14) from E-SEC-02 until now — and this route's policy too (the
  local check caught it). Every CSP now lives in `lib/csp.ts`: next.config sends `BASE_CSP` to every path EXCEPT
  `OWN_CSP_PATHS` (`uploads/`, `api/files/`, `api/blog-preview/`), and each of those routes sends a complete policy
  of its own (`STORED_FILE_CSP`, or `BASE_CSP` for a PDF; `PREVIEW_CSP`). A new route with its own CSP must be added
  to `OWN_CSP_PATHS`, or its header never reaches the browser.
- **The card** is on the Review tab (closed unless `?pv=`), Desktop / Phone (390px) / Open full size, plus
  WordPress's own `?preview=true` link for a draft hand-off (`publishReport.draftLink`) until the article is live.
  Nothing is cached — a theme change shows on the next look.

## A report can be emailed on a schedule — to members only, through the workspace's mailbox, never "sent" when it went nowhere (2026-11-03, audit Phase 5, growth part ch)
- **One reading, two renderings** (E-MEA-03): `lib/report-pdf.ts` `reportContent()` reads a report's blocks into
  sections of lines (the PDF route's old logic, moved); `renderReportPdf()` is the download, `renderReportEmail()` the
  email (inline styles, the same lines, links to the report and its PDF). Change what a report says in ONE place.
- ⚠ **Every block has words** (2026-12-27; nine said "See this block in the app" to clients with no account): a block the app
  draws is counted once in `lib/report-readings.ts`, drawn by `ReportBlocks.tsx` and written out by `lib/report-words.ts`. A new
  block doesn't compile without them (`reportContent`'s `never`). ⚠ A shared link is opened by anyone, so nothing here asks an
  outside service: Topics reads YouTube's stored figures (`storedVideo`). `npm run eval:report-words`, `eval:report-db`.
- **ReportSchedule** rows (ADMIN sets them up on the report page; everyone sees them): weekly (weekday) or monthly
  (day 1–28, so every month has it) at an hour on the workspace's POSTING-ZONE wall clock (`nextRunAt`, via
  `zonedTimeToUtc`). Recipients are **user ids of active members** — saved only if every pick is a member, re-checked
  at every send (a removed member is left out and the result says so). No free-typed addresses: a client is invited
  as a Viewer, or since 2026-12-27 is a ClientPage with an email ("One page for each client"). At most `MAX_SCHEDULES` (20) per workspace. Remove goes through the shared DeleteButton
  (`reportSchedule` kind).
- **The sweep** (`sweepScheduledReports`, instrumentation, every 15 min beside the digest): CLAIMS a due row by moving
  `nextAt` on with a compare-and-set on its old value — two ticks or replicas can't both send it — then sends. A slot
  more than `LATE_HOURS` (36) late is skipped and said so. Resuming a paused schedule starts from now (no burst).
- **Outcomes are honest** (`outcomeSentence`): a mocked send (no mailbox connected) is "Not delivered", never "Sent";
  `lastSentAt` moves only when at least one person got it; partial failures are counted. Audit
  `report.schedule_sent` / `report.schedule_undelivered` (+ created/changed/paused/resumed). A schedule whose report no
  longer exists pauses itself and says why.

## Engage is a team inbox: threads have owners, replies come from saved answers, editors' public replies wait for an admin (2026-11-03, audit Phase 5, growth part ci)
- **Assignment** (E-SOC-17): `EngageAssignment`, one per (kind, target) — `conversation` (a DM thread), `comment` (a
  post's comments). `assignInboxThreadAction` (EDITOR) gives it to an ACTIVE EDITOR/ADMIN of this workspace only
  (a viewer can't answer, an outsider id is refused), tells them (`assigned` notification, never the person who did
  it), and "Nobody" deletes the row. The list shows who has each; `?mine=1` ("Assigned to me") filters to yours.
- **Saved replies** are the workspace's `SocialSnippet`s (the composer's library), categories matching /repl/i
  first; the reply box inserts one at the cursor. **The 24-hour DM window** is a live countdown in the box
  (`windowClosesAt` from `messagingWindow`; amber under 3 h, "closed" after). The reply box is a client component:
  its helpers live in `lib/inbox-team-shared.ts` (no db) — never import `lib/inbox-team.ts` from the client.
- **Per-comment set aside**: inside an open post, kind `postComment` keyed by the COMMENT id folds one comment away
  (the post-level `comment` state is unchanged). Our memory only; the comment stays on the post.
- **Approval for editors' public replies**: while `social:require_approval` is on, an editor's comment on a post is an
  `InboxReplyDraft` of kind `comment` (one per post; writing again replaces it), admins are told
  (`approval_needed`), and nothing reaches the network. An ADMIN sees it at the top of Engage and on the post,
  may edit it, and **Approve & send** posts it through the same `replyOnPost` with the account RE-RESOLVED then
  (a draft is not a licence to post as a lost account; a failed send keeps it waiting), or **Decline** with a reason
  the author is told. Audit `social.comment_submitted` / `comment_replied` (with `approvedFor`, `edited`) /
  `comment_declined`. Never dispatched by a sweep. DMs are unchanged — still the editor's to send.

## Videos: captions follow the voice, download as SRT or VTT, burn in on request; each channel has a voice (2026-11-03, audit Phase 5, growth part cj)
- **The voice** (E-VID-08): ElevenLabs is called at `/with-timestamps`, so a voiceover comes back with each word's
  start and end (`wordsFromAlignment`), stored as `VideoRender.voiceWords`. The voice is the render's script's
  CHANNEL's `voiceId` (validated `looksLikeVoiceId` on save — a pasted URL or name is refused), else the default.
  `ELEVENLABS_BASE_URL` exists only so a stand-in can answer in tests. The mock still stores text, never audio.
- **Narration from the script**: `scriptToNarration` reads only the spoken words — headings, `[…]` directions,
  `(pause)`/`(b-roll …)` and markup dropped (HTML headings removed BEFORE closing tags become line breaks — the unit run caught a heading being read aloud); the scenes' lines stay the alternative. `narrationSource` records which.
- **Captions** are timed to the VOICE when there is word timing (`wordsToSrt`: ≤ 4 words / 32 chars, a sentence ends a
  caption, each on screen exactly while its words are said) and to the scenes otherwise; `captionsTimedBy` says which.
  A new voiceover re-times captions that were timed to the old one (they would drift). `/videos/<id>/captions?format=
  srt|vtt` downloads them (any member; another workspace's is a 404).
- **Burned in** only when asked (`burnCaptions`, the assemble form's checkbox): a last ffmpeg pass draws them with
  libass in **Geist, the TTF that ships inside Next** (no font needed on the host), the font copied into the job's
  folder and named by a RELATIVE path with ffmpeg run in that folder (a Windows drive colon breaks filter syntax).
  `captionsBurned` is what the stored cut actually has; a burn that fails keeps the cut without them and says why
  (`assemblyError` beside a done status).

## A script's marked shots become Assets on its project, and the Film Queue lists what's left to film (2026-11-03, audit Phase 5, growth part ck)
- **Read, never invented** (E-VID-09): `lib/shot-list.ts` `extractShotList` takes the writer's own markers —
  `[B-roll: …]`, `[Shot: …]`, `[Cutaway: …]`, `[Insert: …]`, `[Graphic: …]`, `(b-roll …)` — filed under the heading
  above them ("Opening" before the first), de-duplicated per section. A section with no marker asks for nothing.
- **Sync is idempotent** (`syncShotList`): each shot is an `Asset` (kind broll | shot | graphic, `source "shot_list"`,
  tags `section:<heading>` and `script:<id>`) linked by `AssetLink` to the script's ContentProject. A shot already there
  (same section + words) is left as it is — with any file attached; one taken out of the script is NOT deleted (it may
  be filmed) and is only counted. Scoped to the workspace through the script's channel.
- **Fills itself**: `setProjectStatusAction` → `recording` syncs the project's script. The script studio's **Shots**
  tab shows each shot's state (not in Assets yet / in Assets / filmed = a url or upload on the asset) and the button.
  The Film Queue shows a project's shots by section, open while any are left, filmed ones struck through.

## A long script can be cut into a Short: its own script, and a 9:16 storyboard in the pipeline (2026-11-03, audit Phase 5, growth part cl)
- **Cut a Short** (E-VID-11, `lib/shorts.ts` `cutShortCore`, EDITOR): the model (the script's, else the channel's, else
  the workspace's, via `resolveUsableModel`; purpose `script.short`) writes JSON `{title, script, scenes}` from the
  long script ALONE (≥ 150 words required, checked before any call). ⚠ The mock is refused (a mock board would spend
  render money on nonsense — same rule as `packageVideoCore`). `readShortAnswer` bounds it: 60–170 spoken words,
  3+ scenes, 24–64 s of 4/6/8-second scenes — otherwise refused with the reason and NOTHING saved.
- **What it makes**: a Script in the same channel (`Short: <title>`, `cutFromId` → the original — a plain id, no FK, so
  deleting the long script leaves the Short), stamped `bodyBy` with the model; and a `VideoRender` (9:16, `queued`, its
  `scriptId` the Short) — so it renders like any board: by the autopilot's video step when video rendering is on, or
  Render now. The flash says that. A Short offers no Cut a Short of its own; each script links to the other.

## A live article's edits go to its WordPress post after a diff against what the site says now (2026-11-03, audit Phase 5, growth part cm)
- **Compare first** (E-ART-02, `lib/wp-update.ts` `compareWithLive`): the live post is read back with edit context
  (`wpReadPostContent`) and diffed block by block, word by word (`lib/text-diff`, rendered by `DiffRows`) against what
  publishing would send now — the same `renderForPublish(stripLeadingH1(body))`. Our JSON-LD script is removed from the
  live side; images compare by alt text, so a URL the site rewrote isn't a change. Title and description are compared
  separately; approved images newer than `publishedAt` are listed (they're uploaded again). Unreadable post → an honest
  error, never a comparison against nothing.
- **Push** (`updateOnWordPressAction`, ADMIN; the page `/blog/<id>/update` is visible to any member): refused when
  nothing differs or when `blockingChecks` fail (a [NEEDS SOURCE] marker included) — before WordPress hears of it.
  Otherwise `publishCore(…, { update: true })`: a published post with a WordPress id and no refresh in progress takes
  the refresh path (same send, same read-back, images re-uploaded only if changed) WITHOUT going back through review;
  status stays published, the address stays the same; audited `blog.updated_wordpress` plus `blog.update_pushed` with
  what changed. A rewrite that needs review is still a refresh.

## ⚠ One page for each client: approvals and reports at one standing address (2026-12-27, the owner's "Start the one page for each client")
- **A `ClientPage`** (Settings → Clients, ADMIN) has one address, `/c/<token>`: `<id>.<HMAC of id:linkNo>` under its OWN key
  ("client:"+AUTH_SECRET), so a link's token never opens a page nor the reverse. No last day: it ends with Make a new link
  (`linkNo` + 1; `renewClientLink` also gives each open item a new id, because the old page linked to it) or removal.
- ⚠ **It shows only what an admin gave this client**: ShareLinks with their `clientId`, still open and still waiting
  (`clientItems`), and report keys ticked in `reports`. Nothing is added by itself. Every read takes the workspace from the
  row the token opened. `/c/<token>/reports/<key>` and its PDF check the tick on each request.
- **Items are the same approval links** (`makeApprovalLink`, one open link per post or article), answered at `/a/<token>`; one with
  a client goes back to `/c/<token>?did=approved|changes`. ⚠ The address carries a key, never a sentence. So the engine's hold
  on an article (`waitingForClient`) and `approvePost` / `requestChanges` are unchanged. `ShareLink.answer` / `answeredTitle`
  keep what was answered, and the title as the client saw it.
- An answer acts in the sender's name: a link whose sender is no longer an active ADMIN is not shown to the client; Clients says
  so (`stuck`). A post's title is its first account's text, never a main text no account sends (`shownText`).
- **Reports by email**: `ReportSchedule.clients` holds ClientPage ids, never typed-in addresses; `mayReceive` (an email, and the
  report still ticked) is re-read at every send. Their email links to their page, not to the app. Setting a client's email
  tells every admin (`client.email_set`). Removing a client (`clientPage` in `deletable.ts`) turns off its items, takes it out of
  schedules and pauses one left with nobody.
- **Told by email when something waits** (2026-12-30, the owner's five next steps, the fourth; `lib/client-notices.ts`,
  `npm run eval:client-notices`): OFF for every client until an admin ticks it (`ClientPage.notifySince`), and only for what is sent
  after the tick. One email five quiet minutes after the last send (30 minutes at most), one reminder in the last 24 hours of an
  unanswered item. ⚠ Each link is claimed (`noticeAt`, `remindAt`) BEFORE the email goes, and a failed or mocked email is not tried
  again (it may have arrived): the client's page here says so and the admins get a notice. ⚠ It lists only what `clientItems` shows them
  at that moment. A workspace on hold emails no client. A new way to send something to a client says `seenLine`.
- Checked by `npm run eval:client-pages` and `npm run eval:client-pages-db` (throwaway DB only).

## A report can be shared read-only with someone without an account; report PDFs are white-labelled (2026-11-03, audit Phase 5, growth part cn)
- **Share links** (E-MEA-14, `lib/share-links.ts`): a `ShareLink` row says what is shared (kind `report`, the report
  key), for whom (label), until when, and how often it was opened. The token is `<id>.<HMAC-SHA256 of the id under
  "share:"+AUTH_SECRET>` (first 32 chars, compared in constant time) — nothing secret is stored, so an admin can copy
  the link again; ⚠ rotating AUTH_SECRET turns every link off. ADMIN makes them (7/30/90 days, ≤ 50 open per
  workspace) and turns them off; editors and viewers don't see the card (a link IS the report).
- **The public page** `/r/<token>` (no session, `noindex`) shows that ONE report via the same `reportContent`, in the
  workspace's primary colour (hex-checked) and logo (`brandingFor`: read through storage — our URLs are session-gated
  — or fetched with `safeFetch`, converted to PNG by sharp, embedded as a data URI), plus `/r/<token>/pdf`. A wrong,
  expired, turned-off or deleted-workspace link says only "This link doesn't open".
- ⚠ **Its headings are `.client-heading`** (2026-12-27), as on the approval page: the brand colour in light mode, the page's ink in
  dark, where a dark brand colour, or none, couldn't be read. Never `style={{ color: brand.color }}` on text there.
- **PDFs** (shared or in-app) are white-labelled by `renderReportPdf(content, brand)`: a cover (logo, report name,
  workspace, period), the brand colour on headings, "page n of N" on every page (bufferPages), and Geist — the
  Unicode TTF inside Next — instead of Latin-1 Helvetica. ⚠ sharp is imported ON USE (`await import("sharp")`) like
  everywhere else: a top-level import put a second libvips in the build's prerender worker beside Next's and the
  icon route failed with GLib "invalid property" errors.

## A client can approve or send back a held post through a one-answer link, without an account (2026-11-03, audit Phase 5, growth part co)
- **The link** (E-SOC-03): a `ShareLink` of kind `post-approval` (targetKey = the post) — the same signed `<id>.<HMAC>`
  token as report links (`lib/share-links.ts`). An ADMIN makes it on Distribute → Approvals ("Ask a client to approve",
  3/7/14 days) for a post whose `approval` is `pending`; a new link for the same post turns older ones off.
- **The page** `/a/<token>` (no session, noindex) shows that one post — text, files, the accounts and the time — in the workspace's colour and logo, with Approve and Ask for changes.
- **It shows the post as each account will get it** (2026-12-27; it showed the main text and pictures only, so a client
  approved a network's own text, or a video, unseen): `clientVersions` (`lib/social/client-media.ts`) puts the accounts with
  the same text and files in one version; a title, pin link or first comment only some take says whose. ⚠ A new field people
  will read is added to `lib/social/client-post.ts` too; `npm run eval:post-video-db` compares the page with the send's preview.
- **Its files come from `/api/client-media/<token>/<n>`**, the nth of the same list. ⚠ The address carries a number, never a
  storage key; it opens only while the link is open and the post waits; it is `no-store` and on `OWN_CSP_PATHS`. One that
  can't be shown is said (`ClientFile`), never left out. The heading is `.client-heading`: the brand colour in light mode only.
- **The answer** (`actions/client-approval.ts`): the TOKEN is the permission, re-checked on every call; it acts only
  if the link's sender is still an active ADMIN of that workspace, and goes through the SAME `approvePost` /
  `requestChanges` as the in-app buttons — moved to `lib/social/review.ts` and NOT exported from a "use server" file
  (they take a userId and a workspaceId; as server actions any browser could pass someone else's). It acts in the
  sender's name, is audited as the client's (`social.client_approved` / `client_changes_requested`, actorId null,
  the label), notifies the team, and turns the link off: one answer per link, a replay changes nothing. A changes
  note reaches the author prefixed with the client's label.

## Retiring or merging an article comes with a redirect checklist; a refresh is re-reviewed against the live post (2026-11-03, audit Phase 5, growth part cp)
- **Retire or merge** (E-IDE-04, `/blog/<id>/retire`, from a live article's Distribute line): choose where its address
  points — another live, unretired article (a merge) or any http(s) address — and the checklist shows (1) the 301 in
  Apache / Nginx / Redirection-CSV form (`redirectLines`), (2) the workspace's own articles that link to it in any form
  of the address (absolute, without the slash, the bare path, www or not — `addressForms`/`countLinksTo`), (3) the old
  WordPress post, (4) the record here. Nothing touches a site by itself.
- **Repoint** (`repointLinksAction`, EDITOR): every link in those articles → the new address, each article snapshotted
  first ("before repointing links …"); one awaiting final approval goes back to review (its approved text changed); a
  live one stays published and is listed for Update on WordPress. **Move it to draft on WordPress** is ADMIN
  (`wpSetPostStatus` draft — its redirect sits OUTSIDE the try: a catch swallowed Next's redirect and showed "NEXT_REDIRECT"; the check caught it). **Mark it retired** sets `BlogPost.retiredAt` + `redirectTo`: the content-decay detector
  skips it (no more refresh ideas) and a refresh of it is refused with the reason.
- **Site-change ideas** ("Retire…"/"Merge…", `ideaChange` = site_change) still can't be drafted; their detail page and
  the refusal message now lead to this checklist.
- **Re-review with a diff**: while a WordPress article is being refreshed, its Review tab shows what the revision changes
  against the post on the site now (`compareWithLive(…, { refresh: true })`); pushing stays a published-only act.

## A take can be recorded at the teleprompter and lands in Assets on the project (2026-11-03, audit Phase 5, growth part cq)
- **Record** (E-VID-14, `teleprompter/[id]/PrompterRecorder.tsx`, editors only): `getUserMedia` (camera + mic, asked by the
  browser first) → `MediaRecorder` (the first supported of VP9/VP8 WebM, WebM, MP4), a mirrored self-view only while
  recording, a running clock; the tracks are STOPPED on Stop and on unmount (no lit camera after). Refusals are named:
  access refused, no device, device busy, no recorder support.
- **Saving** (`POST /api/recordings`, EDITOR): the BYTES must be WebM (EBML) or MP4/MOV (ftyp) — a declared type doesn't
  count — up to 200 MB; the script must be this workspace's. Stored with the workspace as owner, an `Asset` of the
  script's channel (kind `upload`, source `recording`, tags `recording` + `script:<id>`, named "Take N — <title>"),
  linked to the script's ContentProject when it has one; audited `video.take_recorded`.
- ⚠ Verified with a real WebM (VP8/Opus from ffmpeg) through the route and with the button's no-camera path in the
  browser pane; a real camera capture was not exercisable here.

## Posts carry videos, checked by what Media measured; Post now holds its claim; a form upload may be 64 MB (2026-11-03, audit Phase 5, growth part cr)
- **The body limit** (`next.config.ts` → `experimental.serverActions.bodySizeLimit: "64mb"`): a server action's body is
  1 MB by default, so EVERY form upload over 1 MB — a photo in the composer, Media, Caption Studio, an article image —
  failed with a bare 500 before the action's own limits (15 MB an image, 60 MB a video) were reached. Proven on the
  build before the change with a 3.1 MB PNG; don't lower it below the largest per-file limit.
- **Video posts** (E-SOC-08): the composer (base and per-network media) and Media take MP4, MOV or WebM up to
  `VIDEO_BYTES` (60 MB, `lib/media-probe.ts`) — the BYTES must be one (`videoKind`: EBML or an ftyp box), a declared
  type doesn't count. Every stored video gets a `MediaItem` with `contentType` and what `probeVideo` read with the
  bundled ffmpeg (`durationSec`, `width`, `height`; null when unreadable — never guessed). In the composer the facts
  are held for the request (`FreshVideos` → `videosKnown`) and written to Media only AFTER the post is saved
  (`keepFresh`; the base images moved after the save too), so a refused post leaves nothing in the library — and
  before a post-now send, which reads them. The composer warns and doesn't submit when one post's files pass 60 MB.
- ⚠ **A key is a video by Media's record, not only its extension** — Drive keys (`gdrive:<id>`) have none.
  `videosAmong(workspaceId, keys)` (validate.ts) returns each video key's measured length (or null), and every caller
  of `legProblem` passes it as `post.videos`: the composer's create and edit, `postProblems`, and publish (once per
  send). Without it an extensionless video counted as no video and YouTube was refused.
- **Rules**: YouTube and a Reel need a video ("attach one (MP4, MOV or WebM), or deselect"); **X** takes one video
  on its own and at most 2:20 — the length refused only when it was MEASURED. The composer says "needs a video" /
  "takes one video on its own" per network; the old "not available yet" blocks and the disabled Reel option are gone.
- **The teleprompter's camera**: the app-wide `Permissions-Policy` says `camera=(), microphone=()`; `/teleprompter/*`
  alone gets `camera=(self), microphone=(self)` from a LATER next.config rule (the last rule to set a header wins).
  Until this part the browser refused cq's Record before it asked anyone.
- ⚠ **Post now passes `{ claimed: true }`** (`createSocialPostAction`): the composer creates the row already
  "publishing", which IS the claim; publish's own claim takes draft/scheduled/failed/partial only, so without the flag
  it matched nothing and returned. From 2026-10-26 (`01620ce`) to this part Post now sent nothing and the reconciler
  failed it 15 minutes later as "interrupted" — no production post was hit (read-only check: no manual posts in that
  window). Any new caller that writes "publishing" itself must pass `claimed`.

## Attached files are read, and can be 2,500 MB — in pieces, never in memory (2026-11-05, audit Phase 5, growth part cs)
- **Reading** (E-ENG-13, closes ENG-14's PDF/Word half): `pdf-parse` (2.x, pdf.js) and `mammoth` run ONLY in
  `scripts/read-document.cjs`, a child process started by `lib/documents/read.ts` with `--max-old-space-size=1024`,
  a 5-minute limit, an environment with NO secrets (PATH and temp only) and one reading at a time. Nothing in the app
  imports the parsers. pdf.js gets `isEvalSupported: false` (a font must never become code). A DOCX whose
  `word/document.xml` says it unpacks past 256 MB is refused before mammoth opens it (zip bomb). Measured: a 252 MB
  PDF peaks at 345 MB, 1,500 pages of text at 160 MB — so `READ_MAX_BYTES` is 512 MB; past it a file is KEPT and says
  it wasn't read. `TEXT_MAX_CHARS` 1,000,000; a longer one says how much was kept. Every outcome writes text or a
  `readNote` a person can act on (password, damaged, scan, too big, timed out, no vision key, provider refused) — a
  refusing vision key is never called "no key".
- **A scan** (a PDF with no text layer) goes to Gemini only when a Google key is set and it's ≤ 18 MB
  (`PDF_INLINE_MAX_BYTES`), and its note says a model transcribed it. Brand documents use the same reader first
  (free, exact) and Gemini only for a scan; their limit is 60 MB (one form post carries 64 MB).
- **`ResearchSource.readState`**: `reading | ready | failed | unread`, with `readNote` and `bytes`. Reading is the
  `research.read` job (`enqueue` runs it at once; durable if the container dies; heartbeat every 30 s). Every reader
  of the text respects the state: `contextText` (a chat) says "still being read" and gives at most 12,000 characters
  with "the first N of M; don't speak for the rest"; `read_research_source` pages through 8,000 at a time
  (`from`, and it says where to go next); `list_research_sources` says "not read". ⚠ Prompts that embed starred
  research already slice to 400–600 characters — keep any new one sliced; a document can be a million characters.
- **Uploads come up in pieces** (`/api/uploads/sessions` → `[id]` PUT/GET/POST/DELETE; the old multipart
  `/api/uploads` is gone). ⚠ Railway gives a request BODY five minutes, so a big file can't be one request:
  `CHUNK_BYTES` is 8 MiB (a multiple of Drive's 256 KiB). Up to `UPLOAD_MAX_BYTES` = 2,500 MiB, shown as
  "2,500 MB" (`formatBytes` stays in MB so the limit reads as set). A file of one piece is stored in one go — the
  path every small file always took; a bigger one streams each piece straight into Drive's resumable upload
  (`gdriveBeginResumable` / `gdriveSendPiece` / `gdriveResumableStatus`; `redirect: "manual"`, because 308 is
  Drive's "keep going"; Drive may keep less than it was sent, and its Range is believed) or appends to a part file
  on local storage (a gigabyte of free disk checked first). Nothing holds more than one piece in memory.
- **Pieces are checked**: only the next one is taken (409 says where things stand), a full 8 MiB unless it's the
  last, never over 8 MiB, and the FIRST piece must be what the name says (`contentProblem`: `%PDF-`, a zip for
  .docx — an OLE header means an old .doc renamed —, image signatures, no NUL bytes in text). A stored file's type
  comes from the allow-list (`uploadKind`), never the browser. Drive's session address is sealed with the keyring;
  one that a retired key can't open is an expired upload, not an error.
- **Resuming**: the same person attaching the same file (name, size, modified time) to the same place within six
  days carries on from what Drive says it has. The paperclip retries a piece about nine times with backoff, re-asks
  how much arrived after any failure (a lost reply isn't a lost piece), shows a bar, MB and time left, and has a
  stop button; leaving the page asks first. Finishing twice returns the same source.
- **Housekeeping** (`sweepUploads`, every 30 minutes): uploads untouched for a week are dropped (Drive told), finished
  sessions after a day, readings whose job ended still "reading" are marked failed, and `unread` files are sent to be
  read, five a sweep. The boot runs the reader's `--self-check` on the server and keeps it in the Setting
  `documents:reader_check` — the parsers carry a native part and want a recent node, and this is how a deploy proves
  them. Deleting an attached file from Research deletes the stored copy and its owner row.
- **Serving**: `/uploads/<key>` streams the file from disk (with ranges) instead of loading it.
- Migration `20261105090000_research_reading` cleared the stand-in sentence ("text extraction is stubbed in mock
  mode") stored as four LSI Media files' text, and marked them and any upload with no text `unread`.
- ⚠ Verified against a stand-in Drive written from Google's documented protocol; the first real resumable upload to
  Google happens in production.

## A draft a person parked stays parked — the engine never queues a held post (2026-11-06, audit SOC-04 / E-SOC-01, growth part ct)
- `SocialPost.heldAt` / `heldById` (migration `20261106090000_social_post_hold`). **Held = a PERSON parked it**: Move to
  drafts (the row, the bulk bar, the assistant's `unschedule_social_post`), Cancel, Save as draft in the composer (a new
  post, or an edit kept as a draft), and Hold on Drafts (`lib/social/hold.ts`: `holdBy`, `RELEASED`). Drafts the engine
  makes — auto-generation, RSS, captions, the assistant's own draft tool, imports — are NOT held: under full autonomy
  they are meant to go out.
- ⚠ `queueableDrafts` (`lib/sweep-plan.ts`) filters `heldAt: null`; the full-autonomy sweep and "Next sweep will…" both
  read it. Any new auto-queue selector carries the same filter. Queue all leaves held drafts and counts them in its
  message. Ticking a held draft and Add to queue, scheduling it in the composer, dropping it on the calendar, or the
  assistant queueing or scheduling it lets go (`RELEASED`); so does undoing the assistant's unschedule.
- Drafts: a Held chip, Hold / Let go per row and in bulk (`op=hold|release`, audit `social.held` / `social.released`),
  and the sentence says — when full autonomy is on — that an undated draft gets the next free slot within about half
  an hour unless it's held.
- Built as a column the selectors read. Sending is untouched: no shared send gate (an earlier `send-gate.ts` attempt
  was stopped, and this does not rebuild it).

## The team's tracker: buttons say what happened, dropdowns keep what was saved, an AI refusal is named (2026-11-06, growth part cu)
- ⚠ **A `<select defaultValue={saved}>` in a server-action form is keyed on that value** (`key={`name:${value}`}`).
  React 19 resets a form after its action, and an unkeyed select snapped back to the value it first rendered — read as
  "won't save" (the script's voice, the article's reviewer and fields). 64 selects in server components were keyed by
  a codemod, plus the script settings by hand. A new one gets a key too.
- **AI buttons show they're working** (`SubmitButton`): the script's outline and Agent, the builder's titles, hooks and
  section regenerate, thumbnail CTR scoring, the voice preview, the audience photo and avatar, Relink & retrain.
- **Saves say so**: script settings (names the voice), plan answers (a too-long answer is refused out loud; the fields
  carry `maxLength`), article Save, Assign reviewer (who and that they were told / already / cleared), every Brand save
  (a blank motif field is refused — it used to save as the old text, silently), Revoke (a flash, a `membership.revoked`
  audit row and a security notice to admins), keyword discovery (added N / all already here / no usable list / paused),
  Generate 10 video ideas (on its way — and an on-demand run that gets no answer FAILS its job with the reason, one
  attempt, instead of finishing "done" with nothing), Recompute priorities (N recomputed, M changed).
- ⚠ **A placeholder reply names its cause**: `whyNoAiReply` / `describeRefusal` (`lib/llm/provider-health.ts`) — a
  recorded refusal (credits, quota, key, and where to fix it), else "no AI key", else "didn't answer". The assistant,
  keyword discovery and classification, voice borrowing and idea generation use it. "No working AI key" said while a key
  was there and refusing (LSI's Google 402) is gone. The router does NOT switch a refusing workspace to another
  provider: moving a tenant onto another (possibly platform-paid) key is the owner's call.
- **Borrow a voice** trains on the other channel's titles and descriptions, like onboarding (transcripts are null without
  the channel owner's OAuth), refuses under 3 readable videos, never stores a placeholder reply, and records `source`.
  The voice page flags a profile whose own text says it came from mock data — LSI Media's default voice "Dan Martell"
  (2026-07-26) does — and one with no record of what built it.
- **Inbox "How things are"**: the social counts are COUNTED (they were read off a 300-post sample), with the definitions of
  the tabs they link to; impressions are "of posts sent in the last 28 days", linking to Measure's 28-day range;
  Published (7d) links to range=7.
- Queue / Sent / Drafts take `sort` (each tab's natural order, flipped); the earlier/later arrows only in natural order.
- **Composer**: attached files show as thumbnails; the media helpers' refusals come back to the composer, not `/social`;
  a storage failure is a message, not a crash; each person can save default accounts (`social:default_accounts:<userId>`,
  set from the composer without leaving the post).
- **Shell**: the stage strip lights a clicked tab at once (pending until the path changes, never for a same-path tab); a
  page no tab owns lights Overview; `/notifications` lights the Inbox; `/social` has a loading boundary; `(app)/error.tsx`
  keeps the shell around a failure, with Try again and the error's digest.
- The Production board has an empty state; Connections names `USE_MOCK_YOUTUBE` when it's on and its Fix links go to the
  key's own row; Insights says social figures count posts sent from this app.

## Video costs only at the operator's price, asked before it's spent, metered in seconds (2026-11-06, audit E-VID-06, growth part cv)
- ⚠ **No built-in video price.** `estimateRenderUsd` (`lib/video/index.ts`) is seconds × the platform operator's price per
  second for `VIDEO_MODEL` (global Setting `video:prices`, saved on Usage by `saveVideoPricesAction`, audited
  `video.prices_set`), or null. Env `VIDEO_COST_PER_SECOND` (default $0.75, "rough Veo estimate") is gone, and migration
  `20261106120000_video_cost` made `VideoRender.costEstimate` nullable and cleared every stored guess. No price = seconds and
  "no price set", never a dollar.
- **Render now asks first**: the first press goes to `/videos/<id>?confirmRender=1`; the card counts only the scenes it would
  PAY for (`scenesToPay` — a done scene with a kept clip isn't paid again), their seconds, the total at the operator's price
  (`perSecondUsd` keeps the typed precision), this month so far and the budget, and says when it goes past it. Only
  `intent=confirmed` queues the render. Each scene shows its own cost; a kept clip says "(paid)".
- **Metered in seconds**: every scene a real provider renders writes a UsageLog `video.scene` row with `seconds`
  (`meterVideoScene` in `processRenderCore`); mock renders cost nothing and aren't counted. `monthSpend` sums the UTC month,
  priced at today's prices, unpriced seconds named.
- **Budget** (`video:monthly_seconds_budget`, a workspace admin's dial on Usage): the engine's video step renders nothing
  unattended once the month's seconds plus the board's would pass it, and the Inbox says why when boards wait. Render now
  still can, after showing the total. Reports and the PDF show spend only from priced renders, else seconds.

## A project's video can go to YouTube — asked first, in pieces, resumable (2026-11-06, audit E-VID-03, growth part cw)
- `YoutubeUpload` (migration `20261106130000_youtube_upload`): draft → queued → uploading → done | failed. Admins only, from the
  project page: one of the project's OWN files (`projectUploadSources`: video Assets linked to it — teleprompter takes land
  there — and a done render of its script), a title, description and tags filled from the script's publishing package
  (chapters included, labelled as timed from the words), privacy (Private by default), an optional publish time (forces
  private until then), made-for-kids (required), and a thumbnail from the project's images.
- The first press makes a **draft summary** to say yes to (what, to which channel, as what); only the confirm queues the job.
  Refused before anything is sent: no connection, a paused workspace, a file that isn't the project's, a title over 100
  characters, `<` or `>`, a description over 5,000 bytes, tags over 500 characters, a publish time under 15 minutes ahead.
- `youtube.upload` job (`lib/jobs/youtube-upload.ts`, one attempt per press): the file comes onto disk once (Drive streams to a
  temp file), then YouTube's **resumable upload** in 8 MiB pieces (`lib/youtube/upload.ts`; 308 = keep going and its Range is
  believed; `redirect: "manual"`; a lost reply re-asks how much arrived; a forgotten session starts once more). The session
  address is sealed on the row and cleared when done. A refused thumbnail (`thumbnails.set` needs a verified channel) is a
  note, not a failure. The project takes the new video id unless it already had one. Audited `youtube.upload_started` /
  `youtube.uploaded` / `youtube.upload_retried`; Retry resumes.
- ⚠ YouTube keeps uploads from an UNAUDITED Cloud project private whatever privacy is asked — the card says so. Captions aren't
  sent (they need `youtube.force-ssl`, not granted). `YOUTUBE_UPLOAD_BASE_URL` / `GOOGLE_OAUTH_TOKEN_URL` exist for stand-ins
  only. ⚠ Verified against a stand-in written from Google's documented protocol; the first real upload happens in production.

## A thumbnail test rotates on the live video and is scored by YouTube's reach reports (2026-11-06, audit E-VID-05, growth part cx)
- `ThumbnailTest` (migration `20261106140000_thumbnail_test`): draft → running → measuring → done | stopped | failed. Admins, on a
  project linked to its video: two or three of the project's images, 3/5/7/14 days each. The yes puts A on the video
  (`thumbnails.set`) and makes the channel's reach-report job once (`channel_reach_basic_a1`, kept in `youtube:reach_job`).
- The sweep (`advanceThumbnailTests`, every 3 hours; "Check now" runs one test) rotates when a window is up, reads new reach
  days (CSV, this video's rows only, `video_thumbnail_impressions` × `_ctr`), and scores `REPORT_LAG_DAYS` (3) after the last
  window — reports arrive about two days late. A day a thumbnail changed counts for no one.
- ⚠ **A winner is named only when clear**: at least 1,000 impressions each and a two-proportion z-test p < 0.05 against every
  other; then it's put back on the video. Otherwise "no clear difference" or "no verdict yet", with the numbers. Sequential
  windows aren't randomised — the card says to treat a small gap as a tie.
- ⚠ Titles aren't tested: `videos.update` needs `youtube.force-ssl`. Verified against a stand-in Reporting API; no real channel
  has run one.

## The audit's loose ends: one live job per thing, events once and in order, clips to length, ranges per view (2026-11-07, audit ENG-22 / SOC-15 / VID-11 / MEA-11 / PRF-02 / SET-04, growth part cy)
- ⚠ **One live job per (name, refId)** (ENG-22): `jobs.enqueue` returns the job already queued or running for the same
  thing instead of a second one; the partial unique index `Job_live_once` (migration `20261107090000_job_guards`, raw SQL —
  Prisma's schema can't express it and `migrate diff` ignores it) makes that hold under a race (P2002 → the live one). The
  migration closed duplicates already waiting (a running one kept, else the oldest). Settings → Jobs' Retry says so when a
  copy is already waiting. Every enqueue passes a `refId` — keep it that way.
- **`ctx.once(step, fn)`**: a step's result is kept on the job row (`Job.steps`, JSON) and a retry of THAT job gets it back
  without running `fn` — after a throw or a container killed mid-run. Used for every paid or row-writing step: the script
  agent's six model calls and its version writes, the onboarding replies (`keptReply` — a MOCK reply is never kept), the
  starter ideas' writes (one transaction), the social image render, an article's images and meta. Results must survive JSON.
- ⚠ **Zernio post events once and in order** (SOC-15): `WebhookReceipt` (migration `20261107100000_webhook_receipts`)
  records each event id before the work and is taken back if the work fails; a redelivery is "already handled". Each leg
  keeps `providerEventAt` (the event's own timestamp); an older event arriving late is skipped for that leg. A leg becomes
  posted once — `postedAt` never moves; a later published event only fills a missing URL. Receipts are pruned after 30 days.
- **Clips are cut to the board** (VID-11): assembly trims each clip to its scene's seconds and holds a short one's last frame
  (`tpad` + `-t`, no ffprobe), so captions and cost match the cut.
- ⚠ **A report's range is the viewer's** (MEA-11): `?w=4|8|12` on the report, applied to every block with a window (movers,
  content, positions, social, video, voice mix, velocity, topics, charts); blocks about now say "right now" / "today". The
  PDF follows the range on screen. The saved `dateRangeDays` is only the default (editors: **Make Nw the default**, which
  emails use too).
- **Heavy pages** (PRF-02): Keywords opens ONE row's editor at a time (`?edit=`, with Pause and Delete inside) and shows 30
  rows a cluster (`?all=` for the rest); Help draws an answer only once it's opened — search still reads every answer.
  Measured on the dev server: Keywords 830 → 411 KB, Help 558 → 237 KB.
- **Keys lists only what's called** (SET-04): `USED_KEY_PROVIDERS` (Anthropic, Google, OpenAI), each saying what it's used
  for. DeepSeek, xAI, Moonshot and MiniMax show only while a stored key needs removing; a new key for one is refused.

## One type scale and the theme's colours, checked at build (2026-11-07, the team tracker's "cluttered colours and fonts", growth part cz)
- ⚠ **Nine type sizes**: `text-micro` (10) · `text-2xs` (11) · `text-xs` (12) · `text-sm` (14) · `text-base` (16) · `text-lg`
  (18) · `text-xl` (20) · `text-2xl` (24) · `text-3xl` (30). Eighteen had grown up (8–30 px in half-pixel steps); every
  `text-[Npx]` was moved to its nearest step (9/9.5/10.5 → micro, 12.5 → xs, 13/15 → sm, 17 → base, 22 → 2xl). The two small
  steps are `--text-micro` / `--text-2xs` in `globals.css`'s `@theme`, without a line-height of their own (they inherit, as
  the bracket sizes did).
- ⚠ **Colours are tokens**: every hard-coded hex that copied a theme colour is that token now (`var(--blue)`,
  `var(--green-soft)` …), so it follows dark mode — about 250 of them, including the rail's stage colours (`lib/nav.ts`), the
  Help and Prompt Library categories and the old `var(--brand, #E5482F)` fallbacks. New tokens `--sea` (Publish) and
  `--azure` (Distribute) keep those stages' blues, with soft/on/dark variants. The report's position bars are one blue
  stepped with `color-mix()`; white text on a coloured chip is `white`. A token can't take a hex alpha suffix — mix it:
  `color-mix(in srgb, ${c} 27%, transparent)` (the rail's shadow, model chips, Edit Bay columns).
- **Left literal on purpose**: the app icons (`next/og` can't read CSS variables), the Google/social preview mock-ups
  (other products' colours), the brand mark, the accent presets saved as a workspace's hex, a colour input's default, the
  networks' brand colours (`lib/zernio/platforms.ts`), and PDFs, emails and rendered images (`.ts`, outside the page).
- **`scripts/check-type-colors.mts`** (prebuild) refuses a `text-[Npx]` and a raw hex in a `.tsx` outside those files,
  unless the line (or the one above) says why with a `raw-colour:` comment.
- The stylesheet's own components follow it: `.btn` 14 px (was 13), `.btn.sm` 12, `.tag` and `.pill` 11 (the pill was 10.5);
  their white backgrounds are `var(--bg)` / `var(--card)`.
- On phones the header's account avatar is hidden (the drawer has Settings and Sign out): at 375 px it wrapped onto a second
  header line. Deleting a campaign returns to Schedule and a brand fact or document to Brand (they named no page and
  landed on the home page).

## Live sources (Reach): pages, Reddit, GitHub and YouTube captions feed search, research and ideas (2026-11-09, the owner's order to integrate Agent-Reach, growth part da)
- **`src/lib/reach/`** is the hosted port of the Agent-Reach toolkit (github.com/Panniantong/Agent-Reach, MIT; ideas
  reimplemented in TypeScript, no Python, no binary). ⚠ Its logged-in channels (X, Reddit-by-browser, LinkedIn,
  Instagram, Facebook, Xiaohongshu …) copy cookies out of a person's Chrome — a shared server must NEVER do that; they are
  not offered and must not be added. What carries over: server-safe channels and the design — each action an ORDERED
  list of backends (`firstThatWorks`: the first that answers wins), one result shape (`ReachItem`), a few failure codes
  (`ReachError`: BAD_INPUT, NOT_FOUND, RATE_LIMITED, BLOCKED, OFF, UPSTREAM), and a doctor (`ReachHealth`, one row per
  workspace × channel: last ok, last failure and why, which backend answered) shown on Keys and Connections.
- **Channels**: web read = Jina Reader → Exa (key, then free hosted MCP) → our own `fetchPageText`; ⚠ Jina answers 200
  with "Warning: Target URL returned error 403" over a site's block page (Reddit) — `jinaRefusal` treats that and
  Cloudflare challenges as failures, never as text. Web search = Exa (`api_key:exa`, else `https://mcp.exa.ai/mcp`
  keyless). Reddit = FOUND by a site-restricted Exa search and READ through Exa's fetch (Reddit 403s anonymous JSON and
  blocks Jina) — threads only (`/comments/`); with free sources off and no Exa key, an OFF saying so. GitHub = REST API,
  `api_key:github` optional (60 → 5,000 an hour). YouTube captions = the innertube player API as the ANDROID client, then
  the track's `fmt=json3` (no key, no yt-dlp); ⚠ YouTube may refuse datacenter addresses — that is BLOCKED, never an
  empty transcript. `readLink(url)` picks the channel from the host (Agent-Reach's `read <url>`); `listen(subject)` asks
  Reddit + the web (+ GitHub) once each and numbers what came back; a channel that fails is a note, the rest still count.
- **Dials** (Settings → Keys → Live sources, admins, audited): `reach:free` — free public services (Jina keyless, Exa
  hosted) on unless "off"; `ideas:listen` — discovery listens first unless "off". Keys `api_key:exa|jina|github` ride
  the Search section and the keyring (`api_key:*`). Only the link or the search words leave the app.
- **Search** (`lib/search`): Tavily → Serper → Exa key → Exa free → mock only when both are off. An Exa failure is NO
  results (logged), never placeholders — a citation search can't mistake an outage for evidence.
- **Transcripts**: `youtubeFor(ws).getTranscript` now reads captions through Reach for every non-mock provider (it was
  always null with a real key) — template cloning, voice training/borrowing and the assistant get real words.
- **Research**: Add a link stores any link read by its channel (kind youtube | reddit | github | web, `readNote` says
  how); a link that can't be read is refused with the reason, never saved empty. Deep research reads its top results in
  full (1/2/4/6 by depth) and, ticked, adds Reddit threads as numbered sources + a "What people are saying" section; what
  couldn't be reached is named at the report's foot; `webSources` carry `read` / `source: "reddit"` (and, since
  2026-12-05, `n`).
- **Ideas**: `discoverIdeasCore` listens on the Topic (or the top two) first; the signals go in as `<source>`-fenced
  quotes with `QUOTED_MATERIAL_RULE`, ideas return `sources: [n]`, and only LISTED numbers become `BlogIdea.evidence`
  (JSON [{title,url,source}], migration `20261109090000_reach`) — "Drawn from" on the idea page, "N sources" on the board.
  The audit row records `listened` / `grounded` / `notReached`.
- ⚠ Everything a channel returns is other people's text: prompts get it only through `quoteForPrompt` +
  `QUOTED_MATERIAL_RULE`; the assistant through tools marked `outside` (`read_web_page` now reads any link via Reach,
  `search_discussions` is new). `scripts/assistant-eval.mts` must stay green.

## Public social posts join Reach: Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube, Pinterest (2026-11-10, the owner's "Yes, add them", growth part db)
- **`searchSocial()`** (`src/lib/reach/channels.ts`) finds public posts the way Reddit is found: a site-restricted Exa
  search, no login, no platform API. `SOCIAL_PLATFORMS` lists each platform's hosts and a POST-SHAPED path
  (`/@u/post/…`, `/item?id=`, `/pulse/` · `/posts/`, `/pin/`, a Medium slug ending in its hex id, a watch/shorts link …);
  `socialPlatformOf(url)` returns the platform only for such a link — a profile, a company/product page or the
  platform's own help page is not anyone's post and is dropped. ⚠ TWO searches, not one: asked together, LinkedIn's
  product and company pages filled all ten slots (tested 2026-11-10), so the conversation sites (Threads, Quora, Hacker
  News, Bluesky) are asked apart from the article/video sites (LinkedIn, Medium, YouTube, Pinterest). Results are taken
  one per platform before a second from any. Health is the `social` row of `ReachHealth` ("Social posts").
- ⚠ **X, Instagram, TikTok, Facebook and anyone's LinkedIn feed are NOT offered.** Probed 2026-11-10: search finds no
  X posts and almost only TikTok/Facebook help pages; Instagram, TikTok and LinkedIn pages read as login walls. Reaching
  them needs their paid APIs or a person's login — the owner's decision, never a borrowed session.
- **Where it shows**: `listen()` asks Reddit, social posts and the web (and GitHub when asked), TAKEN IN TURNS (a first
  from each channel, then a second …) so a caller keeping the first few still hears every channel; article discovery now
  keeps 10 (was 8). Deep research's **Include public social posts** (`includeSocial`) adds numbered posts (the first one
  or two read in full via `readLink`; YouTube by captions) to *What people are saying*; `webSources` carry
  `source: "social", platform`. Add a link reads a post link (`linkKind` → `social`, read like a page — Quora's bot
  check and Medium's blocks fall through to Exa). `sourceLabel(source, url)` names the platform everywhere a source is
  tagged: Drawn from, the report's sources, the assistant's `search_discussions` (`social: no` leaves them out).
- A post read in full is `tidyPost`-ed (pictures dropped, links reduced to their words) — Jina returns the site's menus
  and avatars as Markdown. ⚠ Exa's free hosted limit is a BURST limit: ~3 calls in the same second, the rest 429 with
  `retry-after: 1` (probed 2026-11-10). `listen()` now fires four at once, so `exaHosted` waits what it's told (+ jitter)
  and retries, twice at most — without it, the social search lost the race in local checks.

## Social and video ideas listen too — every idea format is grounded in live discussions (2026-11-11, the owner's "Yes, do that", growth part dc)
- **`lib/idea-listening.ts`** is the ONE listening pass every discovery path makes: `listenForIdeas(ws, subject)` (honours
  `ideas:listen`; `listen()` with Reddit, public social posts and the web, first 10 — channels in turns), `heardBlock()`
  (numbered, `quoteForPrompt`-fenced, each tagged with its platform), `sourcesRule()` (the `sources` instruction +
  `QUOTED_MATERIAL_RULE`), `evidenceFor(sources, signals)` (only LISTED numbers, at most five, JSON [{title,url,source}]).
  Article discovery (`blog-autopilot`) now uses it too — don't fork a second copy.
- **Social ideas** (`social/ideation.discoverSocialIdeasCore`): listen on the Topic + three phrases; ideas return
  `sources`; `SocialIdea.evidence`. The audit row records `listened` / `grounded` / `notReached`.
- **Video ideas** (the `onboarding.ideas` job): listen on the channel's niche; an idea may adapt an outlier seed AND/OR
  answer discussions; `Idea.evidence`. ⚠ The heard list is a job step (`ctx.once("onboarding:ideas:heard")`) — the reply
  is kept across retries (`keptReply`), so the numbers it cites must be the same list; never re-listen on a retry.
  Migration `20261111090000_idea_evidence` adds both columns.
- **Shown** through one component, `IdeaEvidenceList` ("Drawn from", platform-tagged) on the article, social and video
  idea pages, and `SourcesChip` ("N sources") on every board card; `lib/idea-evidence.ts` parses (http(s) only).
- Probed and NOT added (2026-11-11): Hacker News's own Algolia search (keyword-matched — job posts and unrelated threads
  for business subjects; HN already comes through `searchSocial`) and Mastodon hashtag feeds (mostly adverts and listings).

## A failed draft says why and never links to a deleted article (2026-11-13, the owner's 404 from the header pill)
- ⚠ `generateDraftCore` records `blog.draft_failed` against the post, and `revertRefusedDraft` then DELETES that empty
  post — so the header pill's `/blog/<id>` link 404'd (LSI, every 30 minutes while its Google credits are out).
  `eventHref()` in `lib/dashboard-data.ts` links a post only while it exists; a failed draft links to
  `/setup/connections`, which names the refusing provider. The failure row now carries `title` and `why`
  (`refusalNote()` in `lib/llm/provider-health.ts` → `describeRefusal`), and the pill's panel shows `why`
  (`data-engine-why`); older rows get the reason from the refusal recorded now.
- The "Couldn't draft" notification and the Draft button's message name a refusing provider and its fix instead of
  "didn't answer (timeout or error)". The engine still retries each cycle — a refusal clears only when a call succeeds,
  so it must keep trying; the fix for the failures themselves is the provider's (top up, or switch the model).

## A key can be shared between two workspaces — a pointer, by an admin of both (2026-11-15, the owner's "build it in Publisher too")
- **Resolution** (`getSetting`, `lib/settings.ts`): own `WorkspaceSetting` row → for `SHAREABLE_KEYS` only, the row a
  `KeyShare` points at → the platform's `Setting` → env. ⚠ The shared value is read from the GIVER'S OWN row at the moment
  of use (`sharedKeyValue`): never copied, never a row the giver itself borrows, so shares don't chain; a replaced key
  reaches every taker within the 30 s cache, a removed one reaches none. A giver that has been deleted (even inside its
  restore window) gives nothing.
- **`SHAREABLE_KEYS` is an allowlist of services** — Anthropic, Google, OpenAI, ElevenLabs, HeyGen, Tavily, Serper,
  DataForSEO, Keywords Everywhere, SerpApi, Exa, Jina, GitHub. ⚠ Never add a credential that is an identity (`zernio:api_key`
  posts as a company's social accounts; mailboxes, OAuth tokens and service accounts read one tenant's own property) or
  a platform-managed key (`api_key:youtube`).
- **Who** (`lib/key-shares.ts`, checked on the server): only a person who is an active ADMIN of BOTH workspaces can start
  one; the giver must STORE the key (a borrowed or platform key can't be passed on); one giver per (workspace, key) — a
  second offer is refused, not swapped in; at most `MAX_KEY_SHARES` (50) takers per key. An admin on EITHER side ends it.
  `saveApiKeyAction` / `saveSearchKeyAction` call `endSharesOfKey` on Remove key, so no share outlives its key and
  none comes back to life when a new key is saved.
- **Told and recorded**: `api_key.shared` / `api_key.share_received` / `api_key.share_stopped` (entity type
  `key_share`) in BOTH workspaces' audit logs, each a security notice to that side's admins. ⚠ A row in the other
  workspace's log carries the actor only when they are a member there (`actorIn`) — a log never names an outsider.
- **Shown**: Settings → Keys has a "Shared keys" card (`#shared`: what this workspace gives, a share form listing only its
  own stored shareable keys and only workspaces this admin administers, what it takes with its state — in use / own key
  first / giver has no key / giver deleted); each key card's chip reads "shared by <workspace>" (`SourceChip`); Remove
  key says how many shares end with it; `keySource()` in `lib/setup-status.ts` says "a key shared by …"; the setup
  guide's `hasLlmKey` counts a working share (`hasWorkingSharedKey`).
- ⚠ The provider bills the giver's account for the taker's calls and their quota is one pool; the app's own usage
  figures stay with the workspace that made the call. Migration `20261115230000_key_shares`.

## ⚠ Elsie is the assistant and the guide — her pane can stay at the side and suggests from data (2026-11-16, the owner's "Elsie pane", growth part de)
- **One name.** The assistant is Elsie: the header button, the pane, the rail entry (`/assistant`, label only — every URL,
  event name `assistant:open` / `assistant:ask` and file name is unchanged), Ctrl+K's last row, the system prompt's first
  words. Her guided tour (`components/Elsie.tsx`) is the compass switch beside it, now labelled **Tour** — still only
  on/off, with Resume beside it; the phone drawer says "the guided tour". Still exactly one Elsie button at every width.
- **The pane** (`components/AssistantDock.tsx`): the floating card it was, or — its panel button, `mode: "side"` — a
  340px column of the page's own row, open on every page. ⚠ `<main>` and the pane share `div.flex-1.min-h-0.flex` in the
  layout; drop `min-h-0` and `<main>` stops being the scroll container. The column exists only on a shell ≥ 84rem
  (`.elsie-side` in globals.css, UNLAYERED so it beats the card's utilities, measured on the shell's container so the
  content-size zoom moves it like the rail); narrower, side mode is the same floating card. Cookie `mys_elsie` =
  `side-open` / `side-closed` (absent = float), written by the pane, read by the layout so a side pane is in the first
  paint. ⚠ A pane the COOKIE opened (`data-auto`) is `display:none` below 84rem until a person opens her — never a card
  over every page nobody asked for; Ctrl+/ therefore toggles on what is VISIBLE, not on `open`.
- **Suggestions come from data, never a model** (`lib/elsie/suggestions.ts`, `GET /api/elsie?page=`): the Inbox's own
  decisions (`getHomeData().decisions` → `home:<kind>`) and the top open recommendations (`rec:<id>`), kept 45 s per
  workspace (`forgetElsieCache` after every assistant turn). The page decides the ORDER, not the list: suggestions whose
  link is in the stage being looked at are "On this page", then four more, then "N more in the Inbox". Fetched while
  she's open (each page, and after each turn); closed, once per load and when two minutes stale — that number is the
  badge on her button (`lib/elsie-live.ts`). Not in the shell poll: the Inbox's decisions are ~20 counts.
- ⚠ **She never acts from a suggestion and never opens herself.** Each has its page's own link, and **Ask Elsie** — a
  prepared message (`ASK_FOR`, else a general question) sent as an ordinary turn, so a change still waits on its card's
  Yes. The empty pane's questions are per stage (`lib/elsie/page.ts`; `write` ones aren't offered to a viewer).
- **Only what this person can act on**: a link the role can't open is left out (`canFollow`), post approval is an
  admin's (`ADMINS_ACT`), and a viewer gets no suggestions at all — `POST /api/elsie` answers a viewer 403.
- **Dismissed stays dismissed**: `ElsieDismissal` (workspace, user, key — migration `20261116120000_elsie_dismissals`),
  per person; keys must match `DISMISS_KEY`. A `home:` key hides that KIND of decision, a `rec:` key one
  recommendation. "Show them again" deletes that person's rows; `hidden` counts only dismissals of things that would
  show now.
- Not built yet (the owner's other two asks, 11-16): model tiers (her turns still run on the workspace's default model)
  and DeepSeek; the tab regrouping of Settings / Distribute / Measure.

## ⚠ Elsie's customer brief is read from rows, never written by a model (2026-11-17, the owner's "build the customer brief for Elsie", model plan Phase 4)
- **What it is.** `lib/assistant/customer-brief.ts` `customerBrief(workspaceId, channelId)` puts what the app already
  holds about a company's customers side by side, in three parts: **who they are** (`OrgProfile.audience` / `industry`,
  audience personas = `SmeProfile` kind `persona`, the active channel's `AudienceAvatar`, active Topics, tracked
  keywords with a search volume), **what they responded to** (the best-engaged posts of the last 90 days, results by
  network and by Topic, the articles and search queries that earned clicks, visits from social, replies counted) and
  **what the team approved and rejected** (`ideaYield`, reject reasons, the newest ideas rejected as wrong audience).
- ⚠ **No model call, no summary, no inferred trait, no new stored text.** Every line is a stored row read back, so
  every line says what it rests on — `described` (the team's own words), `drafted` (an audience profile AI wrote, at
  channel setup or on a Refresh, that no person has edited: no `ProfileVersion` with a `createdById`), `measured` (counted, with the
  date read or the window) — and where it lives (`href`). A part with nothing behind it is a **Not known** with where to
  add it. A count that isn't there is absent, never zero. Don't add a line that a model writes or that guesses.
- ⚠ **No customer's own words.** `SocialInboxEvent.preview` is never read — replies are counted, not quoted: a line
  that rides in every prompt can't be held back the way a tool result can (E-ENG-02). Search queries ARE typed by the
  public, so they are cleaned to plain words (`plainQuery`), never among the lines carried with every message
  (`always: false`), and `customer_profile` marks its result outside text when any are in it (`OUTSIDE_MARK`) — the
  write after it is proposed, as after a web page.
- **Three readers, one object.** `briefForTurn` goes in `turnContext` (`run.ts`) — ⚠ after the cached prompt, never
  in `systemCached`: it changes as results come in and would break the cache for every turn. Only the `always` lines,
  each trimmed at a word to `TURN_LINE_MAX` (300), `TURN_MAX_CHARS` (2800) in all, and each part keeps its first line
  before any part gets a second. The read-only tool `customer_profile` (a viewer's too) returns every line with its
  page; Brand → **What Elsie knows about your customers** (`/brand#customers`, `CustomerBriefSection`) shows the same
  object, links gated by `canFollow`. A brief that can't be read is left out of the turn — it never stops one.
- **What is kept.** The measured half reads every reading of 90 days, so the per-message copy keeps it 5 minutes per
  workspace per process. ⚠ Only that copy: the tool and the Brand panel pass `fresh` and read the rows, and the
  described half is never kept — an edit on Brand reaches the next message.
- **"Top performer" is written once**: `topAmong` in `lib/social/post-results.ts`, used by the Sent list and the brief.
- ⚠ **A channel's audience profile holds four kinds of text and only one is knowledge** (`readAvatar`). The setup
  placeholder — the same four sentences and five questions on every channel, `lib/audience-baseline.ts`, flagged
  `placeholder` on newer rows and caught by its text on older ones — is never a line. A whole model reply saved as the
  Demographics text (rows from before the onboarding job parsed its answer) is unpacked into its sections, nested
  values as plain words; one that can't be unpacked is said to be unreadable, never quoted. **Mock text** — the
  stand-in provider's prose, stored on rows from before the job checked who had answered — is never a line either,
  wherever it sits (a section, a reply's value, a question): `looksLikeMockText` in `lib/llm/mock.ts`, ⚠ kept beside
  the replies it recognises, so a new mock branch needs its marker there. The brief says the profile holds stand-in
  text rather than staying silent. (2026-11-18: found on CommunityForce's second channel, "Educian", the day after
  the brief shipped; the first channel's and LSI Media's profiles were refreshed that day on the owner's order.)
- **Measured 11-17, read-only, on the four real workspaces**: the per-message form is 588–2,435 characters (about
  150–610 tokens); building it took 0.3–2.8 s from this machine through the database proxy.
- ⚠ **Two kinds of date.** A calendar day stored as UTC midnight — a reading's `capturedAt`, a search or visits
  window's ends — is read in UTC (`calendarDay`), or it slips a day west of Greenwich. An instant — a save, a send,
  "today" — is read in the workspace's posting timezone (`dayIn`), so an evening save doesn't say tomorrow.
- **Checked in a browser** from the built app on a seeded throwaway company: 20 lines in three parts, no reply text,
  links only where the role can follow them, no sideways scroll at 375 px.
- **On production 11-17** (`c6e0927`, build `2kJdGOPlZMdaovlToKDAU`; two temporary viewer accounts, removed after):
  Brand shows the panel on Demo (3 lines, 4 not known) and on LSI Media (13 lines, 1 not known). Asked "who is our
  customer, and what have they responded to?", Elsie called `customer_profile` and answered from it on both, on a real
  provider: Demo (Claude Sonnet) said how little is on record, called the AI draft a guess and named where to add
  the rest; LSI Media (Gemini) gave the team's description, the unconfirmed draft and the measured results. ⚠ Gemini
  rounded the search window to "mid-October to mid-November" — the brief asks for the date; a model may still round it.
  Not exercised: an editor's or admin's turn on production, and a workspace whose brief fails to read.

## ⚠ Claude names point at models Anthropic serves; a retired model is named (2026-11-17, the owner's "Yes, build it", model plan Phase 1)

Anthropic retires `claude-sonnet-4-5-20250929` on 2026-11-30 — the id behind `claude-sonnet`, the platform default that
three of four workspaces resolved to. `claude-opus` had pointed at an id retired on 2026-08-05 for three months and
nobody saw: a 404 fell back to the placeholder like any error, and was none of the kinds the Inbox recorded. Asked of
the real API on 11-17 (CommunityForce's key): the old Opus id → 404 `not_found_error`; the old Sonnet and Haiku ids
still answered; `claude-sonnet-5-5` with a temperature → 400 "`temperature` is deprecated for this model".

- **The map** (`lib/llm/anthropic.ts` `MODEL_MAP`): `claude-sonnet` → `claude-sonnet-5-5`, `claude-opus` →
  `claude-opus-5-5`, `claude-haiku` → `claude-haiku-5-5`. The app's own ids, labels, stored choices and the operator's
  price keys did not change. ⚠ A new generation is not only a new name: probe the id on a real key THROUGH THE ADAPTER
  (not `models.list()`, not a hand-written call) before shipping it.
- ⚠ **Never send `temperature`, `top_p` or `top_k` to Anthropic.** `LLMRequest.temperature` is Gemini's only; six
  callers still set it and the Anthropic adapter drops it.
- ⚠ **`maxTokens` bounds the ANSWER.** The adapter sends `max_tokens = cap + 4096` (`REASONING_ROOM`, the allowance
  `google.ts` already gives Gemini): these models think first and the thinking is paid from the same number. Don't
  "fix" a small cap by turning thinking off — Sonnet 5.5 refuses `thinking: disabled`, Opus 5.5 can't, and
  `budget_tokens` is a 400 on all three.
- **Effort is the one reasoning control all three accept**: `output_config.effort`, `low` for a cap of 1,500 or less,
  else `medium`; a call site may pass `LLMRequest.effort`. Starting values. Measured 11-17 on the real key, through the
  adapter: a one-sentence caption in about 1 s on each of the three; a 2,250-token article in 21.7 s on Sonnet; the
  first streamed word after 0.8 s.
- ⚠ **An empty reply is never a success.** `stop_reason: "refusal"` (HTTP 200, with or without a few words) and a reply
  with no text both throw, so the router answers with the placeholder stamped `mock` and every existing guard refuses
  to store it. A reply cut off at the cap WITH text is returned, as before. The stream throws only when NOTHING was
  written — after real text a throw would append the placeholder to it. ⚠ Those error messages are read by
  `refusalKind()`: keep them free of status-code-looking numbers and of the words it matches. A model declining one
  prompt raises no Inbox card.
- **A model the provider no longer serves is a fourth `RefusalKind`, `"model"`** (`lib/llm/provider-health.ts`): `404`,
  `not_found_error`, `NOT_FOUND`, "no longer available", "is not found for API version" — tested FIRST. It names the
  Google 404s in CLAUDE.md's trap table too. The record carries the app's model id, and ⚠ only a success on THAT model
  clears it (any success clears the other three kinds, as before) — otherwise a workspace on a working model with one
  channel on a retired one has its card appear and vanish with every other call. Inbox card `ai-model-gone-<provider>`
  → Settings → Workspace (`lib/home.ts`); `describeRefusal`, `whyNoAiReply` and Connections say "no longer offers
  <label>".
- ⚠ **A "model" refusal is aged out when READ** (`stillMatters` in `providerRefusals`), because its fix is choosing
  another model — after which nothing calls the old one and no success can ever clear the record. It is shown while it
  failed in the last 45 minutes (longer than a 30-minute sweep), or while that model is still the workspace's default
  (the platform's, when the workspace has none) or a channel's. An article or script that still names it raises the
  card again the next time it runs. The other three kinds are never aged out — unchanged.
- **No call site names a model.** `actions/voice.ts` (both calls: the channel's model, else inherit), `actions/chat.ts`
  and `actions/sme.ts` end in `""` — the router reads the workspace's default, then the platform's. The string
  `"claude-sonnet"` now lives only in `models.ts`, `anthropic.ts` and `env.ts`.
- The streamed script (`api/scripts/[id]/generate`) passes `timeoutMs: 120_000`: the router's limit runs to the first
  WORD, and the thinking comes before it.
- Tokens: Anthropic says the newer tokenizer counts the same text as about 30% more (its figure, not measured here), so
  the monthly token budget warns sooner; `outputTokens` includes the thinking, which is what is billed (Gemini reports it beside the answer: always through
  `geminiTokens`, `lib/usage-meter.ts`, since 2027-01-01; until then Gemini's was left out). The operator's
  Claude prices on Usage are keyed by the app's ids and were entered for the old models — the operator's to re-enter.
- Not exercised: a real refusal and a real empty `max_tokens` reply (both faked); the engine's own cycle on the new
  models. Tiers and DeepSeek were not part of this — they are the next section (built the same day).

## ⚠ Model tiers: the kind of job picks the model, a person's choice always wins, DeepSeek is Light-only and opt-in (2026-11-17, the owner's "Model tiers", growth part df)

The owner asked whether Elsie and "other places" could run on a low-cost model (Haiku, Sonnet, "DeepSeek v4 Flash") and
whether she would "pick or orchestrate based on the level of complexity". Built: three tiers decided by the KIND of job.
Nothing judges how hard a request is — a judge is one more call, and its mistakes are invisible because weak prose
still reads fluently.

- **The map is code**: `PURPOSE_TIER` in `src/lib/llm/tiers.ts`, one tier per `purpose` (`lib/ai-spend.ts`
  `PURPOSE_LABEL`). Light = short output a person sees and fixes in seconds (SEO fields, keywords, image prompts, field
  draft buttons, tailoring per network, remixed titles, thumbnails, Elsie's conversation summaries). Best = article
  drafts, the automatic review, script writing, Agent Mode. Everything else is Standard.
- **Standard IS the workspace's default model.** There is no Standard pick. Light and Best are an admin's pick
  (`ai:tier:light`, `ai:tier:best`) or automatic: the fast and the top model of the SAME provider as the usable
  default (`autoTierModel`), so a Google-only workspace never resolves to a Claude id.
- **Off by default** (`ai:tiers` = "on" turns it on). Off is byte-for-byte the routing before tiers. Never turn it on
  in a migration: Best can cost more than the default, and that is each admin's decision. The five dials are in
  `WORKSPACE_ONLY_KEYS` — a platform row cannot switch tiers or DeepSeek on for a tenant.
- ⚠ **Only a BLANK model is tiered.** `resolveUsableModel(preferred, workspaceId, purpose)` returns an article's,
  script's or channel's own model as it is; a blank one becomes the workspace's default, then that job's tier model.
  So **no call site may pass the workspace's or the platform's default, or a model id it names, as `model`** — the
  router could not tell it from a person's choice and the job would silently never be tiered. Chains end in `?? ""`.
  `scripts/check-model-callers.mts` (prebuild) fails the build on a call site that does, on an `llm.complete` /
  `llm.stream` with no purpose, on a `resolveUsableModel` in a calling file without the purpose, and on a purpose
  with no label or no tier. A new kind of job must be placed on purpose.
- **A tier's model that can't be reached falls back to the default — never to a placeholder.** A pick whose provider
  has no key is refused at save (`tierModelProblem`); one that loses its key later just stops being used.
- **Elsie's tier** is the one job an admin can move (`ai:tier:assistant`; the owner asked to configure her
  specifically). ⚠ On Light, a reply that names a tool which is not `readOnly` — or a tool name the app doesn't know —
  is **asked again of the Standard model**, and it is that answer which is proposed or run
  (`lib/assistant/run.ts`, "steppingUp"). Reading and answering stay on Light. Everything else about her safety is
  unchanged and still in code: proposals, the bound Yes, roles, the outside-text rule. Eval cases 8b cover it.
- **DeepSeek** (`src/lib/llm/deepseek.ts`, plain `fetch`, no SDK) is a **light-only** provider:
  `LIGHT_ONLY_PROVIDERS` in `models.ts`. It is in no general picker, is never a default, a channel's, an article's or
  the Best model, and a caller that names it gets the inherited model instead. ⚠ The router calls it only for a
  workspace whose admin ticked "Allow DeepSeek for this workspace" (`ai:allow_deepseek`) AND saved a key — checked in
  `selectProvider` as well as in the resolver, so a stored row alone sends nothing. Why the allowance: DeepSeek's
  privacy policy (Feb 2026) says it processes and stores data in China and may use it to improve its models; with Elsie
  on Light and DeepSeek as the Light model, her conversations go there too, and the card says so. Its key is
  NOT in `SHAREABLE_KEYS`. Thinking is switched off in the request (thinking is on by default there and spends the cap
  before writing — the same empty-answer trap as Gemini and Claude 5.5). The id is `deepseek-flash`; "deepseek-v4-flash"
  is their legacy alias for it and `deepseek-chat` was retired in July 2026.
- ⚠ **"Probe first" is enforced in the product for DeepSeek.** Nobody here had a key, so picking it as the Light model
  makes one real 16-token call on the workspace's own key (`lib/llm/probe.ts`, metered as `model.check`) and the save
  is refused in DeepSeek's own words if it doesn't answer. Do not offer a DeepSeek id anywhere that skips that.
- **Prices**: none in code. `deepseek-flash` appears on Usage → Model prices with "no price set" until the operator
  enters one. Usage shows each job's tier while tiers are on (from the map and the workspace's Elsie setting, at
  render — no schema change).
- Pickers' "inherit" option says `each job's tier model` while tiers are on (`inheritedModelNote`) — naming one
  model there would be wrong for most of an article's jobs.
- **Verified**: 52 scripted checks on a throwaway schema with a fake network (off = before for all 32 kinds of job;
  Anthropic, Google-only and Opus-default workspaces; picks, fallbacks, Elsie's tier; no request reaches DeepSeek
  without the allowance; request shape, token counts, streaming, 401 / 402 / 404 / empty answer named and never stored;
  the test call). The assistant eval, 20 of 20. In a browser on a local copy: the card, three saves with their change
  history, Usage's tier labels, the two refusals. **The real DeepSeek API answered the test call** — with a fake key it
  returned 401 in the documented shape and the pick was refused.
- **On production** (`f39f621`, live 2026-11-17 17:54Z; a throwaway workspace on the host's Anthropic key, deleted
  after): the card and the Keys row are served; tiers saved on through the real form with Elsie on Light; a real
  question was answered by Claude Haiku alone (9,960 tokens in, 104 out, a correct answer); a real "set the weekly
  target to 3" went Haiku → Sonnet and stopped at a confirm card for `set_weekly_articles {count: 3}` with nothing
  run; no refusal recorded; no other workspace has a tier row.
- ⚠ **A saved dial can take up to 30 seconds to apply.** `lib/settings` caches each read for 30 s per server process,
  and a save only clears the cache of the process (and bundle) that handled it. The first production run asked Elsie a
  question seconds before turning tiers on, and the next two questions still ran on Sonnet. Not a tiers bug — every
  setting behaves this way — but do not "verify" a dial with a call made in the half minute after saving it.
- **Not verified**: a SUCCESSFUL DeepSeek answer (no real key exists here); any real workspace with tiers on; how well
  Haiku or DeepSeek follow Elsie's reply format beyond those two real questions — the step-up means a wrong Light reply
  cannot change anything, not that its answers are good.
- **Not built**: a tier per job other than Elsie's; retrying a failed JSON reply one tier higher; a model wording or
  ranking Elsie's suggestions (they stay data-only); the "customer brief" in the other session's plan
  (`docs/MODEL-PLAN-2026-11-17.md`, Phase 4); the Settings / Distribute / Measure tab regrouping.

## ⚠ The three long strips are grouped: a first row of groups, a second row of the group's pages; one calendar with a switch (2026-11-17, the owner's "Yes, regroup tabs", growth part dg)

Settings had grown to sixteen tabs in one row (an admin's thirteen), Distribute to ten and Measure to seven, and three
names were used twice. The owner approved the regrouping proposed on 11-16.

- ⚠ **Superseded for Social posts on 2026-12-05** (the last section, "The work comes first"): its groups are gone —
  one row of tabs and a More menu. Settings and Measure are still as described here, and so is everything about
  `group`, `stageEntries` and the calendar's switch.

- **The model** (`src/lib/stages.ts`): a tab may carry `group`, and `stageEntries(tabs, stageHref)` folds a tab list
  into the strip's first row — a page that stands alone, or a group under its own name. ⚠ Pass it the tabs ALREADY
  filtered by `canFollow`: a group left with one page is shown as that page (an editor's "People & access" is just
  **Roles**), and a group's link opens its first page that is left. Never render `group` by hand.
- **The groups.** Settings: People & access [People, Roles, API tokens, Audit log] · Publishing [Automation, Schedule,
  Connections] · AI & keys [Keys, Usage] · Workspace [Workspace, Email, Analytics, Jobs] · Operator [Workspaces,
  Incident, Keyring]. Distribute: Compose [Compose, Captions] · Posts [Queue, Sent, Post drafts, Evergreen] · Calendar ·
  Engage · Media & feeds [Media, RSS] (plus Approvals since 2026-11-18, the last section). Measure: Overview [Summary, Reports, Insights] · Articles [Blog analytics, Blog
  report] · Social performance · YouTube audit · By Topic. The other stages are untouched and still one row.
- ⚠ **Every page kept its name and its URL.** Nothing redirects and no route moved; "Settings → Keys" (some 330 such
  references in the copy) still names the page called Keys, which now sits under AI & keys. Do NOT rewrite those
  references to name the group, and do not rename a page to suit a group. What finds a page: the group's hover title
  (its pages), **Every Settings page** at the foot of the Settings overview (built from the same list), Ctrl+K (titles
  carry the group: "Settings › AI & keys › Keys"), and the Help answer "Where did the Settings, Distribute and Measure
  tabs go?", whose lists are generated.
- **The strip** (`components/StageStrip.tsx`): the second row shows only inside a group. `aria-current="page"` is on
  the page's own link (the second row, or a first-row page that stands alone); a lit group carries
  `aria-current="true"`. The tab just clicked still lights at once, the group with it. "More ▾" (E-SHL-13) folds
  ENTRIES now; no stage has more than seven.
- ⚠ **Measure's Overview is a group that holds the stage's own page** (`StageEntry.home`, the tab `/measure` labelled
  Summary). At most one group per stage may do that. It replaces the plain Overview link and keeps the name Overview.
  The stage's own page is matched by PATH, never as a tab: the strip, `elsiePageLabel` and `stageUrls` each leave it
  out of the list they match or print — a page no tab owns must keep lighting Overview.
- ⚠ **A group's badge counts only what waits on a person** (the sum of its pages' urgent counts). Its pages count
  different things — posts scheduled, post drafts — and their sum would be a number of nothing; the news stays on the
  page's own tab in the second row.
- **Three names changed so no two things share one**: Distribute's list of unsent posts is **Post drafts** (Drafts is
  a stage), Measure's per-Topic table is **By Topic** (Topics is the Ideas tab), and Media and RSS sit under **Media &
  feeds**. ⚠ When adding a tab, check its name is not already a stage, a group or another tab.
- **The words are generated** (`lib/stage-copy.ts` `stripPhrase`): a group is its name with its pages in square
  brackets, in the assistant's map, the Help FAQ and the guide. `check-help-copy` still requires every tab's name in
  the generated text; `STAGE_NOTES` stays the only hand-written part.
- **One calendar with a switch** (`lib/article-calendar.ts` `articleMonth(workspaceId, month, base)`,
  `components/ArticleCalendarView.tsx`): Distribute → Calendar has **Show: Posts | Articles**;
  `/social/calendar?show=articles` renders the articles' publishing month in place — the same loader as Publish → Blog
  calendar, which stays. ⚠ `base` is the page showing it: month links stay there, so the stage strip never changes
  under the reader (a link from one calendar to the other page would swap Distribute's strip for Publish's).
  `rescheduleArticleAction` revalidates both pages. The Articles view runs none of the posts' queries. The Blog
  calendar's link to the posts' side is offered only to roles that can open it (`canFollow`).
- **Verified**: 39 checks over HTTP against a local dev server on a throwaway schema, as a fixture platform operator: each strip's first row; 24 pages each lighting the right entry and the right page on the second row (`/admin/limits` lights Usage, `/admin/connections` Connections, `/social/calendar?show=articles` Calendar); a group's link and hover title; the queue's, the post drafts' and the invitations' counts on their own tabs and none on the group; the Settings index; the calendar's switch, its month links and the Blog calendar on the same month; Ctrl+K's titles. The rows each of the four roles gets from `stageEntries`, printed by a script (operator 6 / 6 / 5 entries, admin 5 / 6 / 5, editor 3 / 6 / 5, viewer 3 / 4 / 5 with Overview). In a browser at desktop width and at 375 px: two rows, no sideways page scroll, the first row scrolling on a phone. The six prebuild checks, eslint on the changed files, tsc, next build and its bundle check. The editor's and viewer's strips were not loaded as pages locally (the machine ran out of memory for the dev server); they were on production — next bullet.
- **On production** (`616941d`, build `xTsKWge9DA1AlnlOJQnat`, live 2026-11-17 18:31 EST): 60 of 60 over HTTP as a throwaway admin,
  editor and viewer of one throwaway workspace (deleted after; no real workspace read or changed). Each role's three
  first rows; the admin on 27 pages, each lighting the right entry and the right second-row page, and the untouched
  stages still one row (`/publish`, `/blog/calendar`, `/ideas/topics`); the counts, the two headings, the Settings
  index, the calendar's switch and Ctrl+K as above. The editor's Settings is Roles and Publishing. The viewer's
  Distribute is Captions, Posts and Media & feeds; their Blog calendar offers no link to the posts' calendar, and their
  Settings index nothing they can't open.
- ⚠ **Checking with two sessions in one checkout**: this machine has 6 GB of RAM — a dev server while another session
  works makes a page take minutes, so check pages over HTTP with a script (sign in through the form, read the served
  strip) and keep the browser for a screenshot or two. A fixture script can run from OUTSIDE the repo while the other
  session builds in it: `npx tsx <absolute path>` with the repo as the working directory still resolves `@/…`, and
  `createRequire("<repo>/package.json")` loads its packages — nothing lands in `scripts/` for the other build to
  type-check. Stage by path, and by hunk (`git apply --cached` on a filtered patch) in a file both sessions edited.
- **Not built** (as of 11-17 — both of the first two were built on 11-18, see the later sections): posts and articles
  on ONE grid (the switch shows one kind at a time); moving Approvals from Publish to
  Distribute (raised on 11-16 as a later question); a remembered "last page" per group; renaming Blog analytics / Blog
  report / Blog calendar to "Article …" (built 2026-11-19 — the last section).

## ⚠ Approvals is a Distribute tab — a social post's pages are all in one stage (2026-11-18, the owner's "Yes, move it")

Raised on 11-16 with the tab regrouping as a later question: social posts were written, listed, scheduled and answered
under Distribute, but the posts held for an admin sat under Publish — a stage that is otherwise about articles.

- **What moved**: the strip only. `/social/approvals` keeps its URL, its page, its EDITOR gate and every action's
  redirect; in `lib/stages.ts` the tab left Publish's list for Distribute's (standing alone, after Posts), and
  `stageFor` no longer sends that path to `/publish` — it falls to the `/social` rule. Publish is Audit · Website ·
  Blog calendar; Distribute is Compose · Posts · Approvals · Calendar · Engage · Media & feeds.
- ⚠ **Do not put a stage-of-its-own clause for a `/social/*` path back in `stageFor`** unless the page really belongs
  to another stage (Performance → Measure is the one that does). The strip, Elsie's page name, her "on this page"
  suggestions and the strip's Help link all follow `stageFor`.
- **Approvals stands alone, not under Posts**: with Engage it is the strip's red count, and a person asked to approve
  should see where in one look. Its badge is unchanged (`/social/approvals`, urgent), and the phone tab bar already
  counted it under Distribute.
- **The Distribute overview shows posts awaiting approval under Needs you.** It used to filter them out as "Review's",
  so the page could say "nothing here needs you" while posts waited for an admin. The Inbox card is unchanged.
- **Words**: "Publish → Approvals" became "Distribute → Approvals" in the guide, the Help, the rail's hover tips and
  the weekly routine Elsie reads out (`lib/assistant/knowledge.ts` — one phrase, the eval was run for it). The
  generated map follows by itself.
- **Verified**: 47 checks over HTTP against a local dev server on a throwaway schema, as a fixture operator, editor and viewer: Distribute's first row reads Overview · Compose · Posts · Approvals · Calendar · Engage · Media & feeds for the operator and the editor and has no Approvals for the viewer; Publish's reads Overview · Audit · Website · Blog calendar for all three; `/social/approvals` lights Approvals on Distribute's strip with its red count, on one row at 1100 px; the Distribute overview lists the post awaiting approval; Ctrl+K says Distribute › Approvals; the tab regrouping's strip, calendar and Settings checks still pass. The assistant eval, 25 of 25. The six prebuild checks, eslint on the changed files, tsc, next build and its bundle check.
- **On production** (`7f93b50`, live as build `DuF95IezwwTKWKuA1KyKC` 2026-11-18 09:25 EST): 71 of 71 over HTTP as a throwaway
  admin, editor and viewer of one throwaway workspace (deleted after; no real workspace read or changed): the three
  rows above; `/social/approvals` lit on Distribute's strip with its red count; the overview's Needs you; Ctrl+K's
  "Distribute › Approvals"; no Approvals tab for the viewer; and every check from the tab regrouping.
- ⚠ **The first deploy of `7f93b50` failed and a retry fixed it.** Railway reported "Deployment failed" 2 min 41 s
  after it started; production kept serving the previous build. The tree had passed tsc and next build here, and the
  commit added no import, route or migration. An empty commit (`3210f6b`, `git commit --allow-empty`, pushed to both
  remotes) built and went live in four and a half minutes. The cause was never seen: the build log is only on
  Railway's dashboard (the CLI token is dead), and the owner's Chrome asked which of two connected browsers to use.
  The same happened once before (growth part ag). So: a failure that fast on a tree that builds locally is retried
  once before it is investigated — and a second failure means reading the log on the dashboard, not a third push.
- _Since 2026-12-14 the build and start steps below live in the `Dockerfile`; `railway.json` and `nixpacks.toml` are named here
  as they were._
- ⚠ **What the log showed, and the retry in the build (2026-11-18, the owner's "Yes, add the retry").** The docs-only
  commit after it (`0413757`) failed the same way, and the owner pasted its build log. The app had built completely on
  Railway — the six prebuild checks, compile, TypeScript, 117 pages, the bundle check. It died in the NEXT part of the
  same build command, `npx --yes hyperframes@0.7.71 browser ensure` (the Chrome that renders branded shorts): npm's
  install warnings, then nothing — no error text, no Chrome path line, and the Deploy stage never started. So it was
  not migrate, seed or the health check, which both sessions had guessed. Two of that day's four deploys failed there.
  `railway.json` now tries that ONE step up to three times (10 s, then 30 s apart) and prints each failure's exit code:
  search a failed build log for "chrome step failed" (137 = the process was killed, usually for memory; 1 = the
  download or the tool failed). ⚠ The parentheses around the retry are load-bearing — `&&` and `||` have the same
  precedence in bash, so without them a failed `npm run build` falls through to the retry and the build carries on
  without the app. ⚠ Three failures still fail the build, on purpose: without its Chrome the app would send branded
  shorts to the paid cloud renderer with nobody having decided that. Tested with stand-ins for npx / npm / sleep under
  `bash -o pipefail` (first try; fails once; fails twice; fails three times; the app build fails — 7 checks), since
  `next build` cannot exercise a build command. Ruled out by test: `find … | head -1` under pipefail does not fail
  with two cached Chrome versions (0 of 300 runs). To confirm Chrome after a deploy without the log: the Videos page
  of a workspace with no HeyGen key says "Renders free on this server." only when the server found it.
- ⚠ **The exit code was 1, and the last try clears the cached copy** (2026-11-18, the owner's "Yes, add that"). The
  owner sent the failed build's whole log file: `exit code: 1` — not 137, so not a memory kill. The app's bundle check
  passed at 14:31:07.6Z, npm's install warnings for hyperframes came at 14:31:12.4–12.7Z, and the step failed at
  14:31:17.3Z with nothing printed by the tool. So `hyperframes browser ensure` itself returned 1 within about four
  and a half seconds, silently: a failed download or version lookup, or a bad copy in that builder's cache mount. A
  same-build retry cures the first and not the second — every try in one build sees the same cache. So the THIRD try
  first empties the cache folder (`find /root/.cache/hyperframes -mindepth 1 -delete`, which leaves the mount point;
  `;` after it, not `&&`, so the try runs even if clearing complains) and downloads Chrome afresh. The first and
  second tries never clear it. Stand-in test, 10 checks (`bash -o pipefail`, real `find` and `cp` on a temp folder):
  first try; fails once (cache kept); fails twice (cache cleared, mount point kept); a broken cached copy (two tries
  fail, the third clears it and succeeds); fails three times (build fails, nothing copied); the app build fails
  (Chrome never tried, cache untouched). **Still not known**: which of the two it was — a build that needed the
  retry will say so in its log ("chrome step failed, exit code N", and "clearing the cached copy" if it got that far).
- ⚠ **A second cause: the health check (2026-11-19, the owner's "Yes, raise it").** `fdc530c` (Help wording) failed
  after 5 min 52 s and its empty retry `22d1ec8` went live. The owner sent that deploy's Build and Deploy logs: the
  whole build passed, Chrome step included (no "chrome step failed" line); the image was pushed at 09:41:07 EST;
  "Starting Healthcheck · Path: / · Retry window: 1m0s" at 09:41:34; "1/1 replicas never became healthy!" at 09:42:35.
  The container started at 09:41:35 and migrate said "No pending migrations to apply." at 09:41:38 — the rest of the
  start command, `npm run db:seed` (tsx compiling and running `prisma/seed.ts`) and `next start`, did not answer `/`
  within the minute. The same tree passed on the retry, so it is a boot that sometimes takes longer than 60 s, not a
  crash, and the Chrome retry cannot help it. `healthcheckTimeout` is now **300** (Railway's own default): a failed
  health check leaves the previous deployment serving, so the only cost is that a truly broken boot takes up to five
  minutes to be declared failed. Telling the two apart: a failure at about 2½–3 minutes with "chrome step failed" in
  the Build Logs is the Chrome step; a failure near 6 minutes with a clean build and "replicas never became healthy"
  is the health check. **A normal boot is about two seconds** (measured 2026-11-20 03:26Z in `0ecf81d`'s Deploy Logs,
  the owner's copy): migrate done at +1.1 s, `[seed] done in 0.2 s`, Next ready in 96 ms, `[boot] … (container up 2.3 s)`.
  The service reaches the database on Railway's PRIVATE network (`postgres-qsxl.railway.internal`), so the public proxy
  is not in the path. So `fdc530c`'s lost minute was a stall, not a slow boot; the timing lines below name the step of
  the next one, and the longer window rides a short one out.
- **Every start-up says where its time went (2026-11-19, the owner's "Yes, add timings").** The `fdc530c` log above
  had nothing between migrate and the deadline. Now the Deploy Logs carry, in order: Prisma's own migrate lines; one
  `[seed] done in N s — database connect …, templates …, account and demo workspace … (container up N s)` line
  (`prisma/seed.ts`), or `[seed] still running after 15.0 s — waiting on: <step>` every 15 s while a step hangs, or
  `[seed] failed after N s during: <step>` before the error; Next's "Ready in …"; `[boot] server up after N s in this
  process (container up N s)` first thing in `register()`; and the `[warm] …` line with the container's age. The age is
  read from Linux's `/proc` (`src/lib/boot-clock.ts`: PID 1's start against `/proc/uptime`, both counted from the host's
  boot); off Linux or when `/proc` reads oddly it is left out, and nothing there can throw or fail a boot. ⚠ Keep it so:
  a timing line is never worth a failed start, `register()` imports it dynamically for the Edge reason at the top of
  the file, and the seed's 15-second interval is `unref()`ed so it never keeps the process alive. ⚠ The seed still
  stops the start command when it fails (`migrate && seed && start`): a database that can't be reached at that moment
  means no server, and the window runs out. That was not changed here. Measured on a throwaway schema through the public
  proxy: 13.0 s for a seeded database (19 template upserts ≈ 8 s, about 0.4 s each), so if a production boot's seed
  line shows seconds rather than a fraction of one, check whether the service's `DATABASE_URL` points at the public
  proxy instead of Railway's private network.

## ⚠ A reply that isn't the protocol is never shown to a person (2026-11-18, the owner's "Yes, fix and push", found testing Elsie as an admin)
- **What happened.** On production, an admin's question got Elsie's whole answer as
  `<invoke name="customer_profile"> </invoke> </invoke>` — Claude Sonnet wrote a tool call in its own dialect instead
  of the JSON the loop asks for. `parseDirective` found no JSON and `run.ts` took the text for "plain prose, a
  legitimate final answer". Nothing ran and nothing was written, but a person saw markup. About one Claude turn in
  ten over two days of checks; never seen on Gemini.
- **Markup that names a tool is read as that call** (`directiveFromMarkup`, through `readDirective` =
  `parseDirective ?? directiveFromMarkup`): `<invoke name="…">` with `<parameter name="…">` children, with or without
  a namespace prefix on the tags; a number, boolean or JSON value is read as what it is. ⚠ It then goes through
  EVERY gate a JSON call does — the viewer's read-only list, admin-only, outside text, the confirmation card, the
  pause — and, with model tiers on, a change the Light model wrote as markup is still asked again of the Standard
  model (the step-up decision uses `readDirective`). Never add a path that runs a tool from a reply without them.
- **Any other protocol debris is asked for once more, then admitted** (`looksLikeProtocolDebris`): tool markup that
  names no tool, a `tool_code` block, a JSON object cut short. The model gets one correction (`PROTOCOL_NUDGE`) and,
  if it misses again, the person gets "I lost my place while working on that, so I've done nothing." — never the raw
  text. ⚠ Plain prose is still a legitimate final answer; don't tighten that into "JSON or nothing".
- **Checked**: eight cases in `scripts/assistant-eval.mts` (7c and one in 8b) — markup read as the call, a confirm tool
  still proposed with its number read, a viewer's write still refused, the two kinds of debris re-asked, the second
  miss, prose untouched, and the Light-to-Standard step-up. Not exercised on a real model: the fault can't be produced
  on demand.

## ⚠ Posts and articles share one calendar grid — an article is a read-only mark at its instant (2026-11-18, the owner's "Yes, build it")

The tab regrouping left Distribute → Calendar with a switch that showed posts OR articles. "What goes out on which
day" still took two looks. Now the default view shows both.

- **Show: All · Posts · Articles** (`social/calendar/page.tsx`). All (`/social/calendar`, the default) is the posts'
  grid with articles marked on it; Posts (`?show=posts`) is the grid alone and runs no article query; Articles
  (`?show=articles`) is still the publishing month from `articleMonth`, where an admin gives an article a date. The
  Calendar / Agenda links keep the Show setting.
- **What is marked** (`lib/article-calendar.ts` `articleMarks`): an article at final approval WITH a time ("due",
  blue, up to 100) and one published in the last `ARTICLE_MARK_DAYS` (120) days ("out", green, up to 200). Each is an
  INSTANT, and the grid (`components/SocialCalendar.tsx`) buckets it by the viewer's local day and hour exactly as it
  does a post — month cell and week cell — and widens the week's hours for it, so a 04:00 article is not hidden.
- ⚠ **Only articles that have an instant.** One at final approval with no time is COUNTED, not placed: the page says
  "N articles … are not on this grid" and links to Show: Articles. Do not put it on the publish day — that would be a
  guess at what the autopilot will pick. For the same reason the publish day itself is not drawn on this grid: it is
  a weekday in the POSTING zone and the grid's cells are the VIEWER's days.
- ⚠ **A mark is read-only** (`ArticleMark`: a link to the article, `draggable={false}`, no tick-box, no date field).
  Setting an article's time is its approval to publish — an admin's act with its own action
  (`rescheduleArticleAction`, a posting-zone day) and its own checks. Do not make marks draggable here without all of
  that; the publishing month is the place. `draggable={false}` matters: a browser drags any link by default, and a
  drop onto a day would look as if it had done something.
- **The post filters leave articles alone** (network, category, campaign, "proposed and held") — an article has none
  of those. Show: Posts is how to hide them.
- **Past days**: a published article stays on its day for 120 days; a sent post does not (it leaves this calendar for
  Posts → Sent, as before). The page's first line says "articles on the day they went out or are due".
- **Agenda** (Show: All): an "Articles due" list of the dated ones still ahead, in the posting zone.
- `NO_ARTICLES` is one module-level empty array, so the default prop keeps its identity and the grid's memos do not
  re-run on every render.
- **Verified**: 15 checks over HTTP against a local dev server on a throwaway schema, as a fixture admin and editor: Show: All is the default with three settings; the grid is sent the dated and the recently published articles and not one from 200 days ago, one still being written or the undated ones; the line counting the undated ones (an editor is not told they can date one); Show: Posts sends no article and keeps its Calendar / Agenda links; Show: Articles is the publishing month; the agenda's Articles due list. In a browser on that copy (viewer in America/New_York): three marks in the month view on the right local days and times, green for the one out and blue for the two due, each a link to its article and not draggable, first in its cell; the week view shows the 09:00 one beside the posts, and the next week's hours widen from 07:00 to 04:00 for the early one; Show: Posts has no marks and no legend; at 375 px the page does not scroll sideways and the marks stay inside their cells. eslint, the six prebuild checks, tsc, next build and its bundle check.
- **On production** (`10cfc5d`, live 2026-11-18 17:42 EST, build `mpjG0fUNIwP_GaJQOlI-_`): 16 of 16 over HTTP as a throwaway
  admin and editor of one throwaway workspace (deleted after): what the server sends for each Show setting, the count
  of undated articles, the agenda list, an editor not told they can date one. The grid is drawn in the browser, so on
  production only the DATA sent to it was checked; the drawing was checked locally (above).
- **Not built**: moving an article on this grid; sent posts on past days; the publish day drawn on the grid; undated
  articles placed anywhere.

## ⚠ The tabs say "article", and the Help follows the app (2026-11-19, the owner's "Yes, tidy up")

- **Three tabs renamed** in `lib/stages.ts`: Measure → Articles → **Article analytics** and **Article report** (were Blog
  analytics, Blog report), Publish → **Article calendar** (was Blog calendar). Same URLs. The app says "article"
  everywhere else, the calendars included. The Article analytics page's heading follows; the Article report keeps
  its heading ("Content report — month"), the name of the client-facing deliverable, and the Article calendar keeps
  "Publishing calendar". Copy that named the old tabs (the Inbox's empty results, an article's Performance tab, the
  Measure → By Topic note, the Help) names the new ones. Older sections of this file keep the old names as history.
- **`BLOG_TAB_TIPS` and `SOCIAL_TAB_TIPS` are gone** from `lib/help-tips.ts`: tips for the retired Blog and Social tab
  bars that nothing read (two of the three tips "updated" on 11-19 were in them). Live tips: `NAV_TIPS` (the rail and
  Ctrl+K), the per-page lists that pages import.
- ⚠ **The Help has to be checked after any change people can see** — on 11-19 the owner had to ask, and four answers
  still described the week-old layout. Grep `src/lib/help.ts` and `NAV_TIPS` for the old names and the old behaviour
  before calling the work done. The generated parts (the map, the tab lists in "Where did the tabs go?") follow
  `lib/stages.ts` by themselves; the hand-written answers do not.
- ⚠ **Checking the Help on a running site**: the Help page's HTML carries only the QUESTIONS; each answer's text is in the
  scripts the page loads. A check must fetch those scripts (the `<script src>` of /help) and look there — an HTML-only
  check finds nothing and fails on a correct page.
- **On production** (`fdc530c` + its retry `22d1ec8`, live 2026-11-19 09:49 EST): the Help's four rewritten answers and
  the earlier rewrites were in the page's scripts, the "three lists" wording gone (8 of 8, throwaway admin, deleted).
- **Verified (this change)**: eslint on the changed files; the six prebuild checks; the strips and Ctrl+K titles printed from `stageEntries` (Measure › Articles › Article analytics / Article report, Publish › Article calendar, the Help's generated lists); tsc and next build with its bundle check. The production check is in the local hand-off.

## A record from another of your workspaces offers the switch, never a bare 404 (2026-11-19, the owner's 404 on an LSI draft)

- **What happened**: the owner opened a draft article while in LSI Media and got "This page could not be found". Both of
  LSI's unpublished articles existed and opened normally; the address carried an article of ANOTHER workspace. Every
  record page looks its id up in the ACTIVE workspace only, so a link carried across a switch lands on a 404. The
  likeliest route: an article tab reloaded after switching workspace in another tab (`WorkspaceGuard`'s "Reload"); also
  an email or notification link, or an old tab.
- **Now — every record page** (first the article page, `c8f791d`; then all of them the same evening, the owner's "Yes,
  build it"): a record page's not-found branch is `if (!x) return elsewhereOr404(<its own path>)`
  (`lib/record-elsewhere.ts`). It looks the record up in the person's **active** memberships; found in ANOTHER one →
  redirect to **`/elsewhere?to=<path>`**, which shows the record's name, the workspace that has it, **Switch to … and
  open it** and **Stay in …** (to that kind's list). Not found, or found in the active workspace (the page 404'd for its
  own reasons) → `notFound()` as before. If `/elsewhere` is reloaded after switching in another tab, it opens the record.
- **Covered**: articles (+ Versions, Update, Retire), experts, social posts (+ Edit), campaigns, caption sets, article and
  social ideas, Topics, scripts (+ Builder, Publish, Versions), projects, wiki documents, renders, thumbnails, competitor
  channels and videos, channels (every `/channels/[id]/…` page through `requireChannel()`, which sends the CHANNEL'S
  HOME path — its layout and its page both check and must agree), Elsie conversations (looked up with the person's own
  id, as their page does). Not covered on purpose: `/chat/[id]` (folded into Elsie; a stale link still lands on
  `/assistant`), `/reports/[key]` (a report kind, not a record), and pages that look records up by something other
  than an id in the path.
- ⚠ **The path is the whole interface**: `ROUTES` lists each record route (a regex whose group 1 is the id, its noun,
  its list, its lookup). `parseRecordPath()` refuses any path that matches none and keeps only a `?tab=[a-z]{2,20}`, so
  `/elsewhere?to=` and the switch can only ever send someone to one of these record pages — never an open redirect. A
  new record page adds its route to `ROUTES` and calls `elsewhereOr404` in its not-found branch.
- ⚠ **Nothing about another tenant leaks**: only the person's own active memberships are searched (`getCurrentUser`
  already leaves out deleted workspaces). A revoked membership, a workspace they were never in, or a deleted record
  is the same plain 404 as an id that is no record at all; `/elsewhere` with such a `to` is a 404 too.
- ⚠ **The switch re-checks everything** (`openRecordInWorkspaceAction`, `actions/workspace-switch.ts`): an active
  membership of the named workspace (else `/forbidden?why=member`), `to` being a record route and the record being IN
  that workspace (else `/inbox`); any failing switches nothing. It then sets the workspace cookie and lands on `to`. The
  header switcher (`setActiveWorkspaceAction`) is unchanged — it still drops a record id, because the record it names
  belongs to the workspace being left.
- **Words**: the Help ("Can several companies share one install?") and Elsie's "When something looks wrong" say what the
  notice means, which records it covers and what a plain "not found" means.
- **Verified (this change)**: eslint on the changed files; tsc; next build with the prebuild checks; the assistant eval
  on a throwaway schema (knowledge text changed). The production check is in the local hand-off.

## The stages are named by format: Articles, Social posts, Video (2026-11-19, the owner's "Name by format")

- **Why**: the owner asked which pages are for articles and which for social posts. The stage names were STEPS (Drafts,
  Publish, Distribute) but each served one format: Drafts and Publish were articles (plus the studio tabs), Distribute was
  social posts, and social drafts lived under Distribute → Posts, not Drafts. The rail now says what each stage is for.
- **The rail** (`lib/nav.ts`): Inbox · Elsie · Research · Ideas · **Articles** (`/publish`) · **Social posts** (`/distribute`) ·
  **Video** (`/studio`, `studioOnly` — on the rail only while `studioState().show`) · Measure · Setup · Help. The loop sentence
  (`loopSentence()`) reads "Research → Ideas → Articles / Social posts / Video → Measure": the middle three are formats side by
  side, not steps.
- **Articles** (`STAGES["/publish"]`): tabs **All articles** (`/blog`, board/list) · Audit · Website · **Calendar** (`/blog/calendar`).
  Its overview (`publish/page.tsx`) gained **Being written** (drafting / in review) with the WHY-nothing-drafts logic that was
  on the Drafts page (pause → manual drafting → no approved idea), above Waiting to go out and Recently published. Every
  `/blog/*` page not claimed by Ideas, Brand or Measure lights Articles (the editor, versions, audit, calendar).
- **Social posts** (`STAGES["/distribute"]`): the same tabs; "Post drafts" is **Drafts** again (it was renamed only because Drafts
  was a stage). Its heading and every "Distribute → X" in copy say "Social posts → X".
- **Video** (`STAGES["/studio"]`, new page `studio/page.tsx`): Scripts · Thumbnails · **Renders** (`/videos`, was "Videos") ·
  Production; overview = scripts in draft and renders running (the lower half of the old Drafts page). Tabs are empty when
  the studio is off, and the page then says how to turn it on (Channels / the Settings switch).
- **`/drafts` redirects to `/publish`.** Its social-drafts list is Social posts → Posts → Drafts; scripts and renders are on Video.
- **Phone tabs** (`MobileTabBar`): Inbox · Ideas · Articles · **Social** · More ("Social posts" does not fit a fifth of a phone).
- ⚠ **Unchanged on purpose**: every URL; Measure's groups (Overview · Articles [Article analytics, Article report] · Social
  performance · YouTube audit · By Topic); the article editor's **Distribute** tab (social variants, video package — a verb
  inside an article, no longer a stage name); the script page's **Publish →** button; Socialmonials' "Publish screen" named as
  theirs in the Help.
- ⚠ **Copy rule**: never write "Distribute →", "Publish →" (as a place) or "Drafts →" again. Places are "Articles → Website",
  "Social posts → Engage", "Articles → All articles", "Video → Renders". Error messages that said "Distribute → Website"
  (wrong even before — Website was never a Distribute tab) now say "Articles → Website".
- **Words**: the Help (mental model, first post, Topics, "Where is the blog?", a new "Where did Drafts, Publish and Distribute
  go?", the grouped-tabs answer, badges, the studio switch, no-WordPress, old menus, Socialmonials), the guide page
  (`/help/guide`: the stage list gained Video), the rail tips (`NAV_TIPS`), the tour (`nav/publish`, `nav/studio` anchors),
  Elsie's knowledge (`APP_MAP_BRIEF`, routines, studio, setup order), her page prompts (`elsie/page.ts`, Articles = the old
  Drafts + Publish prompts, Video new) and the customer brief's "read it in Social posts → Engage".
- **Verified (this change)**: eslint on the changed files; the six prebuild checks (links, tour anchors, Help copy); the strips,
  loop sentence, Ctrl+K stage list and stageFor of 24 paths printed from the data; tsc; the assistant eval on a throwaway
  schema; next build with its bundle check. The production check is in the local hand-off.

## ⚠ Every migration stays: an empty database replays them all (2026-11-21, the owner's "Yes, fix the migrations")

- **Why**: `prisma migrate deploy` on an EMPTY database stopped at `20260818140000_org_description_html` with
  `column "descriptionBlocks" does not exist`. `61ffa8c` (2026-08-18 10:10) added `20260818120000_org_description_blocks`,
  which creates that column. Railway deployed that commit on its own (its commit status on the deploy repo is "success"),
  so production applied the migration and recorded it. `45ee2b1`, 53 minutes later, deleted the folder and added the
  rename. Production carried on fine, but a fresh database (a rebuild, a second install, a test copy) could not start.
- **Fix**: the deleted folder is back, byte for byte (`git checkout 61ffa8c -- prisma/migrations/20260818120000_org_description_blocks/migration.sql`,
  blob `7bfa450`). On production its row is already in `_prisma_migrations`, so deploy skips it. On an empty database it
  creates the column just before the rename needs it. No migration that has already run was edited.
- **Verified** on a throwaway local Postgres (`npx prisma dev`, recipe below). Without the folder, the replay fails as
  above. With it, all 119 migrations apply in 26 s, and `prisma migrate diff` from that database to `prisma/schema.prisma`
  prints "This is an empty migration": a fresh build IS the schema.
- **Production's history, simulated**: deploying again prints "No pending migrations". With a different recorded
  checksum it still prints "No pending migrations", because deploy does not compare checksums. If the row were missing,
  the migration would apply once and add one unused nullable column, and the start-up would still succeed.
- ⚠ **Rule**: never delete, rename or edit a migration once it has been pushed. Production has run it, and a fresh
  database needs it to reach the next one. Undo a change with a NEW migration. (The only other deleted migration,
  `20260723_workspace_settings_branding`, was an empty file and changes nothing. The 2026-07-22 BOM strip in
  `20260722180000_motifs_brand_kit` is the one edit in history; the fixed file replays cleanly.)
- **The replay check** needs no production access and takes about a minute. Since this fix a throwaway schema can be
  built with `migrate deploy` again, not only `db push`:
  ```bash
  npx prisma dev --name migreplay --detach     # local Postgres; its TCP URL is printed (port 51214 by default)
  export DATABASE_URL='postgres://postgres:postgres@localhost:51214/template1?sslmode=disable&connection_limit=1'
  echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' | npx prisma db execute --url "$DATABASE_URL" --stdin
  npx prisma migrate deploy                    # must end "All migrations have been successfully applied."
  npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script   # must be empty
  npx prisma dev stop migreplay; npx prisma dev rm migreplay
  ```

## ⚠ A post previews as posted, suggests its hashtags, and takes a link (2026-11-21, the owner's "click to preview it so I see exactly what it looks like as posted on the social account", "hashtags autogenerated (brand/topic appropriate)" and "the ability to add links to the post")
- **Preview as posted** (`components/PostPreview.tsx`, opened by **Preview** above the text and **Preview as posted**
  under the networks, in Compose and Edit, which share `SocialComposer`): a window with one tab per network: the ticked
  ones, else every connected one, else LinkedIn, Facebook, Instagram and X when nothing is connected (a tab with no
  ticked account says "not ticked"). It replaced the row of approximate cards (`PlatformPreview`, deleted). Each tab is
  drawn from the network's look as DATA in `lib/social/preview-skins.ts` (`SKINS`: colours, font, caption size, avatar
  shape, where the caption folds behind "more", whether links are live and how X shortens them, Threads' first-tag-only
  rule, whether a bare link becomes a card, the crop range, carousel or grid). A Story or Reel is full-screen 9:16, and
  a Story shows no caption (said under it). ⚠ The colours are the networks', not the app's: they stay in that `.ts`
  file (check-type-colors refuses raw hex in `.tsx`) and don't follow the app's dark mode. A redesign means changing
  one `SKINS` entry.
- ⚠ **It is handed the text AS SENT**: `SocialComposer.previewPosts()` calls the same `sendFor(p)` the counters use
  (links tagged by `applyUtm`, links moved to the first comment). The bh rule ("Change one and change the other")
  still holds, now with one previewer. Media follow what the save keeps: a network's own new files, else its own saved
  files (`initial.ownMediaPreview`), else the base's new files and AI/library images, else the post's existing files
  (`initial.existingMediaPreview`) unless "Remove the files" is ticked. The edit page builds both from the stored keys.
  Avatar: the brand's logo (`lib/brand-avatar.ts`: `Workspace.logoKey`, then the brand kit's logo, the lockup's order),
  else the account's initial. Name and handle come from `ZernioAccount.displayName` / `username`. Zernio doesn't hand
  over the network's own profile picture.
- **Link cards** (`actions/social-links.ts` `linkCardAction`, any member since 2026-11-22): only where `skin.linkCard` isn't "no" and the
  post has no media. The first link, with its `utm_*` tags taken off (`untagged`), is read through `safeFetch`
  (public hosts only, every redirect re-checked), only up to `</head>` and at most 512 KB, with an 8 s timeout.
  `parseSocialHead` (now also og:description, og:site_name, <title>) supplies the picture, title and description, and
  the result is cached in-process for 15 minutes. A page that can't be read gives the address-only card with a note.
  It never fails. ⚠ Bluesky's card is `"maybe"`: Bluesky shows one only when the sending app builds the embed, which
  isn't confirmed for Zernio, and the preview says so under the card. Limit `linkCardsPerUser` 60 per 10 min.
- **Hashtags** (`actions/social-hashtags.ts` `suggestHashtagsAction`, EDITOR, purpose `social.hashtags`, Light tier):
  the client sends the text, the Topic id and the network slugs, NEVER a prompt. Grounding is read on the server:
  `brandContextBlock`, the workspace name, the Topic's name and keywords, and every hashtag in the saved hashtag sets
  (`SocialSnippet`), which are offered first and keep their saved spelling (kind "brand"). Up to 12 come back, each
  validated (`#` + letters/digits/underscore of any script, at least one letter), new to the post and de-duplicated.
  ⚠ Mock output is refused. ⚠ It refuses with under 20 characters of words and no Topic: the brand name alone isn't
  grounding. Limit `hashtagsPerUser` 40 per 10 min. **Add top N** = the tightest network's count (`howMany`: Threads
  1, X / Bluesky 2, LinkedIn / Facebook / YouTube 3, Pinterest / TikTok 5, Instagram 8). In the composer they are
  asked once by themselves, 1.5 s after typing pauses with enough to go on (`tagAsked`), and again only on Refresh.
  ⚠ PROPOSES, never applies: a chip adds (`appendTags`: onto a closing hashtag line, else a new line) or removes
  (`removeTag`) on click, and only the base text is changed. A customized network keeps its own text.
- **Add link**: any http(s) address with a dot in the host, or one of the workspace's published articles
  (`lib/social/composer-extras.ts`: status published, an http(s) `publishedUrl`, newest 40). `insertLinkAt` puts it
  at the cursor (tracked by the textarea's `onSelect`) or at the end, above a closing hashtag line. It is an ordinary
  link from then on: tagging and "Move links to the first comment" apply at send.
- Pure helpers checked by a script: `richParts` round-trips its input, the fold, X's short links, `untagged`,
  `feedAspect`, and appendTags / removeTag / insertLinkAt (29 cases). ⚠ Not proven against a real model: the hashtag
  call's success path. Locally and on a key-less workspace it refuses as designed.
- **Posts the engine writes get their hashtags the same way** (2026-11-22, the owner's "do #2"): `lib/social/drafting.ts`
  (approved ideas, sweep and Draft now) and `lib/social/autogen.ts` (the weekly writer from Topics) tell the writer
  `tagInstruction(count, houseTags)`: one closing line of exactly `howManyTags(targets)` hashtags (the same tightest-wins
  count as the composer's "Add top N"), none inside the sentences, the brand's saved hashtags first, spelled as saved
  (`lib/social/house-tags.ts`, shared with the composer's suggestions). The old "at most 2 hashtags" rule is gone. The
  reply is settled by `settlePost` (pure, `hashtag-text.ts`; `settleTagLine` until 2026-11-24): the closing tags are
  valid and de-duplicated (against any in the sentences too), at most the count all told, house tags respelled as
  saved. ⚠ Until 2026-11-24 an over-long post was shortened in the BODY at a word, and half sentences went out —
  see "Posts the engine writes end in whole sentences" for what replaced it. The link instruction now says "at the
  end of the text, before the hashtags". Mock or empty output is still never stored. Checked end to end with the real writers, a
  throwaway database and a stand-in model: the prompt names the count and the house tags, and stored posts come out
  settled (10 cases). Caption Studio and RSS drafts keep their own rules.
- **A saved post's own page has Preview as posted** (`/social/[id]`, `PostPreviewButton`, every member, 2026-11-22): one
  tab per leg, built by `lib/social/post-preview-data.ts` `previewPostsFor` the way `publish.ts` builds the send (the
  leg's text else the post's, `tagLinksForNetwork` with the campaign tag first, the leg's first comment else the post's,
  links moved to it after tagging where a first comment exists, the leg's own media else the post's). ⚠ Change
  publish.ts's arithmetic and change this with it. Tags use today's link settings, and the footnote says so for a sent
  post. `linkCardAction` is any member's now (`requireMembership`), since viewers open this page: it only reads a
  public page, under the same rate limit.
- **Bluesky cards stay "maybe"** (checked 2026-11-22): Zernio's OpenAPI spec says link previews are generated for
  LinkedIn ("auto-generated when no media is attached", `disableLinkPreview`), Facebook and Telegram, and says nothing
  about cards or facets in `BlueskyPlatformData` or on docs.zernio.com/platforms/bluesky. Only a real post to a connected
  Bluesky account would settle it. The note under the card now says what the docs do and don't say.
- **Add link says why it has no list** (2026-11-22, the owner's "Yes, add it"): with no article to offer,
  `composerExtras` counts the published ones (`unlinkedArticles`) and the panel says none has a web address in
  Publisher yet. Since 2026-11-23 it names **Add live link**.
- **Add live link** (2026-11-23, the owner's "Yes, build it"): a published article with no `publishedUrl` (marked
  published before ART-12 made the link required) gets one from `actions/blog-export.ts` `addLiveLinkAction`, through
  `components/AddLiveLink.tsx`, shown to admins in the publish card on the article's Distribute tab and under Articles on its
  Recently published row, plus "Published without a live link" for older ones (up to 20). Members who aren't admins see
  "an admin can add it". ⚠ The rules are linkUnmatchedPageAction's and must stay so. It's ADMIN only, and the article
  must be published. A saved link is never replaced: the write is `updateMany` where `publishedUrl` is null, so a link
  saved in between wins. The address must be full http(s) with a dotted host (`lib/live-link.ts` `parseLiveLink`) and
  not the site's home page (`isHomePage`: path "/" and no query, so `/?p=12` passes), and it's refused when another article is the same page (`sameLivePage`: host without www plus analytics' lower-cased
  path, no query, hash or trailing slash). `publishedAt` is untouched. It audits `blog.live_link_added` and drops the
  page from Search Console's unmatched list.

## ⚠ A retired name stops the build (2026-11-21, the owner's "The Help check")

- **Why**: the stages, tabs and product were renamed several times, and twice in one week the Help still described the
  old layout. On 11-19 the owner had to ask; on 11-20 the product-doc export found six more stale texts. Each rename's
  "never write X again" lived in this file, and nothing enforced it.
- **`scripts/check-retired-names.mts`** (in `prebuild`, after the help-copy check; `npm run check:retired`) reads every
  string literal, template text and JSX text in `src/` with TypeScript's own parser. Comments and code never count. The
  build fails when one names a place that no longer exists. Each `RETIRED` entry says what to write instead and since
  when:
  - "Distribute →" / "Drafts →" opening a place (not "Social posts → Drafts →", the tab as a link label);
  - "Publish → X" as a place (the script page's own **Publish →** button is not a place);
  - "the Drafts / Distribute / Publish / Review stage"; "on / in / to / from / open Distribute" (the article editor's
    Distribute tab is fine);
  - "Review → X"; "Blog analytics / report / calendar"; "Post drafts" (case-sensitive, the tab, not plain English);
  - "Brand → Topics", "Measure → Topics", "Research → Chat", "Publish Admin", and "MeYouSocial Publish" without "-er".
- **`ALLOWED`** holds the mentions that are ABOUT a rename ("there is no separate Review stage", "the Research → Chat tab
  was folded into the assistant", the "Where did the tabs go?" answer): file, phrase and reason. The phrase must contain
  the match at that spot. An entry that no longer matches anything fails the check too, so the list can't rot.
- ⚠ **A rename that retires a name adds its line to `RETIRED` in the same commit.** That is what keeps the Help, Elsie's
  knowledge, the tips, the guide and every button following the app. Older sections of this file keep the old names as
  history: `docs/` is not scanned.
- **Fixed when it first ran**: the Social posts calendar's "Queue all" tooltip ("held drafts stay on Post drafts" → "in
  Drafts"), and two Help links labelled "Drafts →" ("Social posts → Drafts →"). A stale code comment on the Topics page
  now says Measure → By Topic.
- **Verified**: a probe file with 14 retired names and 8 look-alikes, plus a comment naming an old place. All 14 were
  flagged ("Open Distribute" by two rules), none of the 8, not the comment. The probe was deleted after. Then the check
  on the app: 12 retired names, none in 57,857 texts across 747 files, 6 explained mentions. tsc and next build.

## ⚠ What's new: one dated list, a card on the Inbox until each person says "Got it" (2026-11-22, the owner's "Yes, build it")

- **Why**: in one week the stages were renamed after formats, three tab rows were grouped, Approvals moved, and the composer
  gained a preview, hashtags and links. A person back after a week found things moved and nothing said so.
- **`src/lib/whats-new.ts` is the one list** (`WHATS_NEW`, newest first): `id` (stable, never reused), `date` (the day it
  went live), `title`, `body` (one or two plain sentences), optional `href` + `cta`, and `admin` for admin-only changes.
  Plain data with no server imports, because the Help ships it to the browser. ⚠ So it can't import `lib/zoned-dates.ts`,
  which reaches the database through `lib/social/slots`; `whatsNewDay` repeats `formatDay`'s options instead ("21 Nov 2026").
- **Four readers, so they never disagree**:
  - **The "new" mark on a page's strip** (2026-12-31; `components/NewHere.tsx`, `lib/whats-new-pages.ts`): the same
    entries, on the page each is about: its link's page, plus the ones it names in `on`. ⚠ An entry whose link goes to a
    page without a strip (Notifications, the Inbox, Help) names its page in `on`, or its mark shows nowhere;
    `npm run eval:whats-new` fails on an `on` that is no tab. Got it there puts exactly those away, for the Inbox too;
    **Hide the marks on every page** beside it, all of them. Escape and Close give the focus back to the mark.
    ⚠ The layout sends ids only, and the texts load when the mark is pressed: `whats-new-pages.ts` takes nothing but a
    type from the list, which would otherwise ride on every page.
  - **The Inbox card** (`components/WhatsNew.tsx`, under the Inbox's header line): the entries of the last `SHOW_DAYS`
    (30) days, dated AFTER the day the person joined this workspace (a newcomer is never told about a rename of
    something they never saw), admin-only ones for admins, links their role can open (`canFollow`), and not
    dismissed. At most `CARD_MAX` (5) at a time. Nothing to show = nothing rendered. Server component, server-action
    form, works without JavaScript.
  - **The Help's "What's new" category** (second in `HELP_CATEGORIES`): an explainer plus every entry, with links. Those
    links are checked at build like every Help link. `/help?cat=whats-new` opens it; the card links there.
  - **Elsie's "What changed recently" topic** (`APP_GUIDE` id `whats-new`, kept out of the Help's "Running the loop"
    so it isn't listed twice): she answers "what's new?" from the list and says when a change isn't on it.
- **"Got it"** (`actions/whats-new.ts` `dismissWhatsNewAction`, any role, since it is the person's own view) stores one
  `ElsieDismissal` row per entry the card LISTED, key `new:<id>`, against the workspace it was pressed in. Rows are READ
  across all of the person's workspaces, so one Got it counts everywhere. ⚠ Since 2026-12-31 the Inbox's button also
  stores how far the person has looked (`new:seen:<newest id>`, read by `sinceLastLook`), so ONE press empties the line until a
  newer entry comes; 104 were waiting, five a press. What it didn't list keeps its mark on its own page, and "Hide them
  all, marks too" takes those away as well. Ids not on the list are ignored. ⚠ Elsie's "Show them again"
  (`restoreElsieSuggestions`) deletes only her own keys now (`NOT key startsWith "new:"`), so it can't bring the card back.
- ⚠ **A change people will notice adds its entry to `WHATS_NEW` in the same commit**, beside the Help and Elsie's
  knowledge. The text is checked by `scripts/check-retired-names.mts` like all copy.
- **Verified**: 19 rule cases (`whatsNewFor`: join date, the 30-day edge, same-day join, admin, links, dismissals, with
  the real role table: admin 11, editor 9, viewer 6). End to end on a throwaway LOCAL copy: `prisma dev`, all
  migrations, the seed, then fixtures (an admin joined 1 Oct in two workspaces, an editor joined 18 Nov, a viewer), and
  `next start` on :3001 with a temporary `.env.local`, deleted after. The admin saw 11 and paged through them with
  Got it (5, 5, 1, then no card), and the second workspace showed none. The editor saw only the 3 after 18 Nov, the
  viewer 6. A forged id stored nothing (12 rows, all `new:`). `/help?cat=whats-new` lists all 11. Screenshots at
  desktop and 375 px. tsc and next build with its checks.
- ⚠ **Local check note**: `prisma dev`'s Postgres takes ONE connection at a time. Run the app with
  `connection_limit=1&pgbouncer=true` in its URL. Stopping the app without closing its connection jams the server; run
  `npx prisma dev --name <n> --detach` again to revive it (its data survives).

## ⚠ Text people can read: 4.5:1 in light and dark, checked at build (2026-11-22, the owner's "Yes, build it")

- **Why**: measured on 2026-11-22, coloured text was below WCAG AA (4.5:1) for 9 of 14 hues in light mode (amber chips
  2.78:1, cyan 3.08, teal 3.15, brand 3.34), and brand, teal, amber, green and cyan text on white read at 3.2–4.0. In
  dark mode 237 places used a BARE hue as text (`text-[var(--amber)]`, `color: "var(--accent)"`). The dark theme only
  lifts the `-on` tokens, so those stayed dim (violet on its dark chip 2.39). Primary buttons, two badges, two chat
  bubbles, the link-in-bio initials and the avatar gradient put white on a hue that reads at 3.96 or less.
- **The fix**:
  - The light `--<hue>-on` tokens are each hue darkened JUST enough for 4.5:1 on its own `-soft` and on every surface
    (`color-mix(in srgb, var(--x) P%, black)`): brand 80, blue 95, teal 80, amber 70, pink 85, green 80, cyan 75,
    rose 85, sea 95. Violet, indigo, purple and azure already passed and are unchanged.
  - The 237 bare-hue text colours in `.tsx` are `-on` now. The change was done by a script whose every changed line
    equals the original minus the inserted "-on"; 75 files.
  - White on a hue is `--accent-strong`: the dark-mode primary button (both dark copies), the Unread bell's badge,
    user chat bubbles on /chat and the script page, the link-in-bio initials tile, and the start of the avatar
    gradient (layout header + Settings).
  - Elsie's Tour badge sits on `--amber-on` with `color: var(--bg)`, which is white in light and dark in dark,
    because `--amber-on` itself flips.
- **`scripts/check-contrast.mts`** (prebuild, `npm run check:contrast`) works both themes out of `globals.css` (light =
  `:root`; dark = `:root` + `html[data-theme="dark"]`; `var()` with fallbacks and `color-mix(in srgb…)` resolved) and
  fails under 4.5:1 for:
  1. TOKENS: ink, slate and mute on bg, card, panel and zebra; each hue's `-on` on its `-soft` and on every surface;
     white on `--accent-strong`.
  2. ELEMENTS: every JSX element whose className and/or style give it both a text and a background colour. Conditional
     classes are evaluated branch by branch (never one branch's text with the other's background), and `hover:` and
     other variants state by state. Gradients count at their worst stop.
  3. CSS RULES in globals.css that set both (a `[data-theme="dark"]` rule is checked in dark only).
  4. No bare hue as text in `.tsx`: text and icons use `--<hue>-on`. Bare hues are for backgrounds, borders and dots.
  5. The `[data-theme="auto"]` copy of the dark theme must say exactly what `[data-theme="dark"]` says, tokens and rules.
  A pair it can't resolve (white over a translucent overlay on a photo: the post preview's two) is skipped and counted;
  `CONTRAST_VERBOSE=1` lists them. `ALLOWED` holds one exception with its reason: the production checklist's ticked box,
  a white check-mark ICON on green (WCAG asks 3:1 of non-text; it is 4.00).
- **Verified**: a probe outside the repo with 7 planted failures (faint text, white on bare brand, bare hue as class and
  as style, a hover pair, one bad branch of a conditional, a gradient's weak stop), plus a faint `-on` token, a
  disagreeing dark/auto copy and a faint CSS rule. All were flagged. Four look-alikes that must pass (separate
  branches, a hover pair, a chip, a `var()` fallback) and a comment were not. On the app: 938 pairs pass in both themes,
  383 element pairs in 276 files, 4 skipped. tsc, next build; screenshots in light and dark on a local copy.
- ⚠ **A new colour token, hue or surface is measured by the next build.** If it fails, darken (light) or lift (dark) the
  token rather than adding an exception. Exceptions are for non-text marks and large text only.

## One workspace can take another's look, never its identity (2026-11-22, the owner's Demo Workspace order)

> Since 2026-12-31 a **social account** can be lent for posting, by an admin of both: "A social account can be lent to another workspace".

- **Why**: the owner asked that Demo Workspace "share the LSI Media Workspace's Keys/Tokens/Storage/everything even its
  branding". They were asked to choose, and chose: **look like LSI, never publish**, and copy the branding **once**.
- **`copyBrandingFromAction`** (`actions/branding.ts`), shown on Settings → Workspace as "Copy from another of your
  workspaces" to an active ADMIN of at least one other workspace (that workspace not deleted). It replaces this
  workspace's `accentColor` and `logoKey` with the other's. The logo is read with `storage.get` and stored again as a NEW
  file OWNED BY THIS workspace (E-SEC-11), never a pointer into the other's storage. A source with no logo clears this
  one's, because the copy is the other's look, exactly. One-time: later changes on either side don't travel. Refused
  (`?err=copy-from`, nothing written) unless the person is an admin of the source; a source logo that can't be read
  is refused too (`?err=copy-logo`). Both audit logs record it (`branding.copied_from` / `branding.copied_to`).
- **Keys** travel through the existing share (Settings → Keys → Share with, 2026-11-15): a pointer, by an admin of both,
  billed to the giver. **Never shared, by the owner's choice and the share's own rule**: Zernio (social accounts),
  the WordPress connection, YouTube OAuth, the Unipile mailbox, storage, and analytics (`WORKSPACE_ONLY_KEYS`). A
  workspace that borrows another's look and keys can't post, publish, send or store as it.
- ⚠ Analytics was left out on purpose. LSI reads it through a Google sign-in or its own service account, and both are
  workspace-only so one company can never read another's numbers. Lending them is a separate decision.
- Fixed in passing: the logo card offered SVG, which the upload has refused since SEC-14 ("PNG, JPEG or WebP").
- **Verified** end to end on a throwaway local copy (`prisma dev`, the seed, fixtures, `next start`), 15 of 15:
  - LSI-like and plain workspaces were given or not given a colour and logo through their own Settings forms.
  - Demo's card offers only the other workspaces this admin runs.
  - The copy answered `?ok=copied`: Demo got the colour and a DIFFERENT logo file with identical bytes, owned by Demo
    (StoredObject), while the source kept its own.
  - Refused with nothing written: an admin of Demo who is only an editor of the source, a source the person isn't in,
    and copying from itself.
  - A copy from a workspace with no branding cleared both.
  - Each copy wrote `branding.copied_from` and `branding.copied_to`.
  - Plus eslint, the eight prebuild checks, tsc and next build.

## ⚠ A leg Zernio is still sending is not a failure (2026-11-23, the owner's "Yes, fix it")

- **Why**: LSI Media's 19 Nov post went out on Facebook, LinkedIn and X; its Instagram leg was marked FAILED with the
  reason `Zernio reported status “processing”`. The send treated every per-network status other than
  published/publishing as a failure and wrote the leg without the Zernio post's id. Nothing could correct it later (the
  webhook and `settleLegsFromZernio` both find legs by `providerPostId`), the Inbox offered Retry, and a retry of that
  one leg is a new request to Zernio — a second post if the first had gone out.
- **Zernio's per-network statuses** (docs, read 2026-11-23): `pending`, `processing`, `uploading` (TikTok's hold, up to
  48 hours), `published`, `failed`, `cancelled`. `post.published` / `post.partial` / `post.failed` fire once per post,
  after every network has ended.
- **`lib/social/leg-outcome.ts` is the one reading of those words** — no database, so the send, the webhook, the
  reconcile pass and the eval share it:
  - `sendOutcome(leg)`: published/publishing = posted; failed/error/cancelled/rejected or an error message = failed;
    **anything else is in flight**, a word Zernio adds later included.
  - An in-flight leg is `pending` WITH `providerPostId`, and its `error` holds a plain note (`inFlightNote`), not a
    warning. `isInFlight(leg)` is that pair.
  - `rollUpPostStatus(legs)`: all posted = posted; **any pending leg = "publishing"**, even beside posted or failed
    legs; else partial or failed. The send, `reconcileStuckSocialPosts` and the webhook all call it. ⚠ Don't write the
    roll-up by hand again: three hand-written copies put "partial" ahead of a pending leg, which told people a send had
    failed while it was still going, and left the post where Retry could claim it.
- **Never sent twice**: `publishSocialPost` leaves in-flight legs out of what it sends, whoever calls it, and a
  "publishing" post can't be claimed by Retry at all.
- **Settled from Zernio's record**: the webhook, or after 15 quiet minutes the reconcile pass (`GET /posts/{id}`), moves
  the leg to posted (at Zernio's `publishedAt` for that network when it gives one) or failed with Zernio's reason. After
  a day in flight it is failed as unknown with the may-have-posted warning, and it keeps its id so a late event can
  still correct it.
- **The repair for old rows** (`adoptLegacyInFlightLegs`, first thing in the reconcile pass; it sends nothing): a failed
  leg with no id whose reason is `Zernio reported status “<an in-flight word>”` takes the one id its sibling legs share
  and goes back to pending; with no sibling id, or two, its reason becomes the may-have-posted warning. A post left
  "partial"/"failed" with a pending leg that has an id goes to "publishing". A leg whose reason names a real failure
  (`“failed”`) is not touched.
- **Shown**: the post page labels an in-flight network **sending** ("not sent" is a pending leg with no id). The post is
  in the Queue as "Publishing now" until it settles; a failure alert goes out only once a leg has actually failed.
- **Verified**: `scripts/social-send-eval.mts` (`npm run eval:social-send`, throwaway schema ending in "verify", Zernio
  replaced by an in-process stand-in): 24 checks covering the send, no second send, the reconcile pass, both repairs and
  the day-long give-up. With `sendOutcome` put back to the old rule 18 of the 24 fail, including "Retry sends nothing"
  (the old code made a second request). Run it before any deploy that touches `publish.ts` or `leg-outcome.ts`.

## Post images have a style, and can wear a branded frame Publisher typesets (2026-11-23, the owner's "Yes, build both")

The owner: every post image looked the same, and posts should be "branded with head/footer/etc." like the designed
posts LSI, CommunityForce and EDG make by hand.

- **One renderer**: `renderPostImage` (`lib/social/post-image.ts`) makes every post picture. The background job
  (`social.autoimage`) and Compose's AI image button (`generateComposerImageAction`) both call it, so a style or a frame
  can never apply to one and not the other. Don't render a post image anywhere else.
- **Styles** (`lib/social/image-styles.ts`): Editorial (the old direction word for word, and the default when unset),
  Real people, Illustration, 3D render, Bold graphic, and Mix. A style swaps only the prompt's craft and "never" lines
  (`lib/social/image-prompt.ts`); the one-idea concept line, the series line and the author's hint stay. Illustration,
  3D render and Bold graphic lean on the brand kit's colours. Mix = `pickMixStyle`: the style used longest ago, read
  from the `style` in the last 12 `social.autoimage` / `social.composer_image` audit rows, so the first five images
  under Mix are all different. Setting `social:image_style`; Compose can pass one style for one image.
- **⚠ The AI never draws words.** Every style's "never" line bans text on the image. Words come only from the frame,
  which `frameSocialImage` (`lib/images/social-frame.ts`) typesets with sharp over the text-free picture: the headline,
  the real logo on a white chip, the @handle, the network icons and the website, in the brand kit's colours (primary,
  else the app accent; ink white or near-black by contrast). Same reasoning as the article lockup: a model invents
  logos and misspells names.
- **Layouts** (`social:frame`): off (default), footer, headline (headline over a colour wash at the top + footer),
  bands (a solid band with the headline, the picture cropped below it by sharp's attention strategy, + footer). The
  canvas keeps the picture's size, so a square stays square. A headline layout with no headline falls back to footer.
  The prompt tells the model where to leave calm space for the layout.
- **What the footer prints** (`frameDetails`): `social:frame_handle`, else the username most connected accounts share
  (`handleFromAccounts`, numeric ids skipped); `social:frame_website`, else the WordPress connection's address, else the
  Search Console site; network icons from the connected accounts unless `social:frame_icons` is "false" (default on,
  written explicitly); the logo from `loadBrandLogo` with a 40 px floor, never scaled past 1.5× its own pixels; no logo
  → the company name in type. A typed handle with a space or a URL, or a website that isn't one, is refused at save.
- **The headline** (`writeHeadline`, purpose `social.headline`, Light tier): a model's 3–8 words, checked by
  `cleanHeadline` (no links, hashtags, @mentions, emoji, quotes; 2–10 words; at most 70 characters, cut at a word). A
  mock reply, a failure or a reply that fails the check falls back to the post's own first sentence
  (`headlineFromText`) — never invented words. A headline the author types in Compose wins.
- **The base is kept**: the render is stored as it came and the framed copy is stored beside it (a JPEG, owned by
  the workspace). Compose's **Headline** button re-frames the base (`reframeComposerImageAction`) — no new render,
  nothing spent — and refuses a base key another workspace owns.
- **A failed frame never loses the picture**: the plain render is attached, `frameNote` says why in Compose, and the
  audit row carries `frameFailed`. Fonts: Liberation Sans (installed on Railway, Arial's metrics, so the width table
  wraps correctly); the brand kit's heading font isn't installed and isn't used.
- **Settings UI**: Brand → Post images (`/brand#post-images`), admin-only, saved with Brand's one Save; the picture
  beside the groups is the chosen layout drawn by `/api/social/frame-sample` on a stand-in picture with the page's own
  logo, colours, handle and website, unsaved values included (members only, nothing rendered by a model, nothing
  stored). Automation's auto-image line points there.
- **Your own photos** (2026-11-24, the owner's "build the Add frame for my own photos"): Compose's **Add frame** on an
  attached photo (`frameUploadedPhotoAction`: stored as it came, owned by the workspace, ≤25 MB, JPEG/PNG/WebP/HEIF/
  AVIF/TIFF by its bytes — a GIF or a video is refused, never flattened) or on a picture Compose holds — a Media
  library image or an AI image made without its frame (`frameStoredPhotoAction`). Both run `frameOwnPicture`: the
  workspace's layout (off → "choose a frame first"), the headline typed, else a model's few words from the post (a
  paused workspace gets the post's own first sentence), else none. The original is the base, so Headline re-frames it.
  ⚠ `ownsStoredKey` gates every key the browser sends (framing and re-framing): its owner row is this workspace, or —
  for files stored before owners were recorded — it's in this workspace's Media library. Audited `social.image_framed`.
- Never framed: videos. The send-time watermark is separate and still the author's choice.

## ⚠ Article Social Share: one post per article, when it goes live, as the dial says (2026-11-23, the owner's "an Article Social Share function that, optionally, shares out blog articles after they're posted/published")

- **The dial**: `social:article_share` = off (default, unset) · draft · queue · now, under Settings → Automation
  (`lib/social/article-share-options.ts`). Off really is off: `queueArticleShare` enqueues nothing.
- **When**: every place an article gets its live link calls `queueArticleShare` (best effort, never throws): the
  WordPress publish (a first publish only — not an update or a refresh), the draft hand-off's publish, Mark published
  (not a refresh), Add live link, Search Console's "link this page", and Elsie's mark-published tool. A new place that
  sets `publishedUrl` must call it too. The durable job `social.article_share` runs `autoShareArticle` once
  (`ctx.once`).
- **⚠ The window**: only an article whose `publishedAt` is within `AUTO_SHARE_WINDOW_DAYS` (7) is shared by itself.
  Add live link on CommunityForce's months-old articles must not announce them as new. A person's **Share it now** has
  no window.
- **⚠ One per article**: the record is a SocialIdea with `source: "share"` and `sourceBlogPostId`. Any such idea —
  drafted, rejected (a failed write keeps the reason), or skipped by a person ("Don't share this one") — stops the
  automatic share for good. A person's Share it now may replace a skip; the engine never does.
- **One writer**: the post is written by `writeArticleShare` → `writePostFromIdea` (`lib/social/drafting.ts`): the
  brand's voice and guardrails, the article's link at the end, the house hashtags, connected text-capable accounts. Its
  `placement` decides the rest: draft · the next free slot · scheduled two minutes out (`timeChosen`, so the picture
  lands first and the minute sweep sends it). ⚠ **Approval wins**: under Require approval the engine's share is
  `pending` and stays a draft whatever the dial. Shares audit as `social.article_shared` (with `placement`, `status`,
  `article`), so they never count against the weekly autogen quota, and they never join the autogen campaign. The weekly
  sweep's idea pick excludes `source: "share"`.
- **The picture**: the auto-image job gets `headline` = the article's title, so a framed image says what the article is
  called (`headlineFrom: "article"` in its audit row).
- **By hand**: the article's Distribute tab card **Share on social**. Live with a link: the share's state (posted ·
  sending · going out at … · waiting for approval · a draft · deleted · skipped · being written) and **Share it now**
  (editors; always a DRAFT, then opens `/social/{id}/edit`). At final approval (or publishing), while the dial is on:
  what will happen when it goes live, **Don't share this one** (a skip recorded in advance) and **Share it when it goes
  live** (removes the skip). ⚠ Skipping belongs BEFORE the publish: once it's live the job has already run. Articles
  live before the dial was turned on aren't shared retroactively.
- **Being written**: an approved share idea with no post yet is `writing`; past 15 minutes (a killed container) it
  reads as skipped, so the engine leaves it and a person's Share it now replaces it.
- The Ideas board shows a share as "shares the article: …"; `SOURCE_LABEL.share` names it in an idea's history.

## The app's own posts reach Instagram and Pinterest when a picture is coming, and wait for it (2026-11-23, the owner's "Yes, build it")

LSI has Instagram and Pinterest connected, yet no post the engine wrote ever went there: the writers kept only
accounts that take text alone, because a written post starts with no picture — though the auto-image job attaches one
a minute later.

- **Who's included** (`engineTargets`, `lib/social/picture-networks.ts`): every text-capable account, plus Instagram and
  Pinterest when `pictureWillCome` (auto-image not "false" AND the workspace's image provider isn't the mock — the job
  never attaches the mock's picture). Both writers use it: `writePostFromIdea` (ideas, article shares) and the rotation
  writer (`autogen.ts`); so does the Ideas board's blocker. ⚠ TikTok is never in an engine post: it needs a PERSON's
  deliberate audience choice (`tiktokRefusal`), there's no default to pick. YouTube (video) and Snapchat stay out.
- **The hold** (`awaitingPicture`, in `publishDueSocialPosts`): a due post with no picture, an unsent leg on a picture
  network without its own picture, and a `social.autoimage` job still queued or running stays `scheduled` — at most
  `PICTURE_HOLD_MS` (15 min) past its time. The claim is untouched, so nothing can send twice.
- **No picture after all** (render failed, provider gone): the send's `legProblem` refuses those legs ("Instagram needs
  an image…"), the other legs go out, and it's told like any failed send (SOC-13/14). Not a new status.
- **The overview** doesn't list a post as "needs an image" while its auto-image job is live.
- Posts a person composes are unchanged: Compose still refuses Instagram without a picture.

## ⚠ A send that got no answer is looked up in Zernio's list — and "not there" needs proof (2026-11-23, the owner's "Yes, build it")

- **Why**: CommunityForce's 23 Oct post was sent to Facebook, LinkedIn and X in one request that timed out. All three
  legs were failed with "may have posted anyway" and no Zernio post id, so nothing could read the outcome back and the
  only button was Retry, which a month later would post it late or twice. A person couldn't settle it either: all three
  networks hide older posts from anyone not signed in (X shows no timeline, LinkedIn redirects to its sign-in wall,
  Facebook's page embed stops at five posts).
- **`lib/social/unanswered.ts`** (it sends nothing). An *unanswered* leg is failed, has no `providerPostId`, and its
  reason reads as may-have-posted (`isUnanswered`, on `mayHavePosted`). `lookUpUnanswered(postId)`:
  1. lists Zernio's posts for the workspace's profile over the days from the first attempt (`scheduledAt`, else
     `createdAt`) to the last write on the post, widened to reach the control (below): `listZernioPosts`, `GET /posts`;
  2. takes as *candidates* the rows this app has no leg for that went to one of the waiting accounts, and as *matches*
     the candidates with the same words (whitespace-normalised) — or, where Zernio no longer holds a row's words, the
     single one made within 15 minutes of an attempt;
  3. with a match, gives each leg what Zernio recorded for its account (`outcomeForLeg`): posted with the id, link and
     Zernio's time; failed with Zernio's own reason and the id; still sending → `pending` with the id, and the post goes
     to "publishing" for `reconcileStuckSocialPosts`; no entry for that account → `NO_ENTRY`. Then the post is rolled up
     with `rollUpPostStatus`, only from failed/partial, so a Retry that has claimed it is not overwritten;
  4. with no match, says `NO_RECORD` ("did not go out, Retry is safe") **only when absence is proven**.
- ⚠ **Absence needs proof** (`readsControl`). The control is the nearest post this app knows went out through Zernio,
  within 10 days of the send. "Not there" is said only when the control's row is in the same list (the list covers those
  days), that row names the account this app sent from (rows can be tied to accounts), no unmatched wordless row went to
  the waiting accounts, and either no other unknown row went to them or the control's row carries the words this app
  sent (so other words mean another post). Anything less is the verdict `unproven`: nothing is written and the warning
  stays. ⚠ Never relax this to "the list came back empty": an empty list from a wrong parameter, a filter that means
  something else or the wrong profile would read as "it didn't go out" and invite the double post this exists to prevent
  (the failure-masking trap). Finding the post needs no control: presence is evidence.
- ⚠ **Neither `NO_RECORD` nor `NO_ENTRY` may read as may-have-posted** (no "timeout", "timed out", "aborted"): a settled
  leg has to leave the lookup's own list, or it would be looked up for ever.
- **`listZernioPosts`** (`lib/zernio/index.ts`): `profileId`, `fromDate`/`toDate` as YYYY-MM-DD, `view=summary`, `limit`,
  `offset` — only documented parameters, because Zernio answers 400 to an unknown one and to a `limit` above its
  unpublished maximum. The first page is asked in four shapes, each simpler, and a 400 moves to the next. A reply
  without a `posts` array THROWS (an error, never an empty list). If the dated list lacks the control, the lookup walks
  back from the newest post without dates. Written from Zernio's docs (read 2026-11-24) and then proven live, below.
- **When**: `settleUnansweredSends` rides the social sweep (its lock keeps it off a send in progress), at most every
  `UNANSWERED_LOOKUP_MIN` minutes (default 360), ten posts a pass, posts touched in the last 90 days. **Ask Zernio** on
  the post's page (`askZernioAction`, editors) does one post now and says which verdict it got. Audit:
  `social.unanswered_settled`, `social.unanswered_no_record`.
- **Verified**: `scripts/social-send-eval.mts` section 7 (24 more checks, 48 in all), each case in its own workspace
  against a stand-in for Zernio's list: found and settled; proven absent; an empty list not taken as absent; a list with
  no accounts on its rows not trusted; a reply without `posts` an error; a mixed record settled leg by leg; a known post
  with the same words not mistaken for the send; an account Zernio left out; other words to the same account; wordless
  rows; an API that refuses `view`; a date filter that hides everything; the sweep and its wait. With the proof
  requirement removed 4 checks fail; with known posts not excluded 1 fails.
- **Proven on production 2026-11-24 01:05Z**, minutes after `0cc7a94` went live: **Ask Zernio** on CommunityForce's 23 Oct
  post answered "Zernio's record of this send: 3 posted". Facebook, LinkedIn and X each became posted with Zernio's post
  id, its link and Zernio's own time (09:01 and 09:02 that morning), the post became posted, and the Inbox's "3 failed
  sends" card went. It HAD gone out, so Retry would have posted it twice. So the live list does return `_id`, the words,
  and per platform `accountId`, `status`, `platformPostUrl` and `publishedAt`. ⚠ Not observed: which request shape the
  live API accepted, whether the dated list or the walk-back found it, and a real "no record" or "unproven" answer.

## ⚠ Scripts on pages run only with the page's nonce (2026-11-24, the audit's last security item; the owner's "Yes, build CSP")
- **One policy per page, made per request** (`src/proxy.ts`, `lib/csp.ts` `pageCsp`): a fresh 18-byte nonce for every page,
  put in the REQUEST's `Content-Security-Policy` (Next reads the nonce there and stamps it on every script it renders,
  framework and page alike) and in the response's. The policy is `BASE_CSP` + `script-src 'nonce-…' 'strict-dynamic' 'self'
  https: 'unsafe-inline'` + `report-uri /api/csp-report`. `'self' https: 'unsafe-inline'` are fallbacks for browsers too old
  for nonces — a browser that knows nonces ignores them (CSP2) — and `'unsafe-eval'` is added in development only (React's
  dev error stacks); the built chunks contain no eval. So an injected `<script>`, an `onclick=`/`onerror=` attribute or a
  `javascript:` link does not run (checked in the browser: all three refused, `script-src-attr` / `script-src-elem`).
  `'strict-dynamic'` lets a nonced script load more (Next's on-demand chunks carry no nonce and are allowed).
- ⚠ **No inline `<script>` without the nonce.** The one there was (onboarding's auto-refresh) is now a client component
  (`RefreshWhileWorking`) — an inline script added by React on a client-side visit never ran anyway. If one is ever
  needed, read the nonce with `(await headers()).get("x-nonce")` (`NONCE_HEADER`). JSON-LD (`type="application/ld+json"`)
  is data and needs nothing.
- ⚠ **Styles stay open.** `style=""` attributes are everywhere and the brand's `<style>` is inline; a style can't run code.
  Never add `style-src` with a nonce: a nonce switches `'unsafe-inline'` off and every style attribute would be dropped.
- **No page became dynamic for this**: the root layout reads the theme cookie, so every page already rendered per request
  (the only prerendered routes are the icons, the manifest and Next's `/_global-error`).
- **What the proxy skips** (its `matcher`): `api/` and `uploads/` (route handlers; several send their own policy, and the
  rest keep next.config's `BASE_CSP`), `_next/static`, `_next/image`, the icons and the manifest, **Server Action calls**
  (the `next-action` header — they answer with data, not a page) and prefetches. ⚠ **A proxy buffers the request body it
  sees and silently CUTS it at `proxyClientMaxBodySize` (default 10 MB)** — so actions are skipped, and next.config sets
  the limit to the actions' own 64 MB for a form posted before its page hydrated (which has no `next-action` header).
  Checked: a 14.5 MB image added through Media both ways (hydrated, and as a multipart post without JavaScript through
  the proxy) was stored at its full 15,173,019 bytes.
- **The proxy's header wins over next.config's on pages**: one `Content-Security-Policy` value arrives (with the nonce),
  never next.config's beside it — unlike a route's own header, which next.config overwrites (growth part cg).
- **Reports**: browsers POST what the policy blocked to `/api/csp-report` (`lib/csp-report.ts`): both the legacy
  `application/csp-report` and the Reporting API shapes, at most 16 KB, 30 per minute per address
  (`cspReportsPerIp`), query strings dropped and long path segments (share and approval tokens) shown as `:token`. Each
  becomes one `[csp] {"directive","blocked","page","source","line","mode"}` line in the server log — nothing is stored.
  After a deploy, search Railway's Deploy Logs for `[csp]`: a line from a real page is a page that broke.
- **The switch**: `CSP_REPORT_ONLY=1` sends the policy as `Content-Security-Policy-Report-Only` (the nonce still goes to the
  render, so reports show only real strays); `BASE_CSP` from next.config stays enforced either way.
- Checked locally against `next start`: 22 scripted checks (the policy's parts, report parsing, one header per page, a fresh
  nonce per request, `/`, the API's and stored files' policies unchanged, prefetches and actions skipped, reports accepted
  and oversized ones dropped); 42 pages loaded in the browser as the operator — every rail stage, Settings and admin tabs,
  an article's editor, a post and its editor, the teleprompter, onboarding, link-in-bio, the topic form, the invitation,
  approval and report links, `/forbidden`, `/verify/sent` — each hydrated with every rendered script nonced and no report
  logged. Not exercised: `/_global-error` (Next's static fallback, outside the proxy's reach — a crash page's Try again may
  not work), and Safari before 15.4 (no `'strict-dynamic'`; the `'self' https:` fallback covers it on paper only).

## ⚠ Posts the engine writes end in whole sentences (2026-11-24, the owner's "Fix both")
- **Found by checking CommunityForce's first posts under the hashtag rule**: the writer is told "at most 240 characters,
  hashtags included" but overshoots, and the old settling cut the body at a WORD to make room for the tags — "…reporting
  deadlines and disbursement" went to Facebook, Instagram, LinkedIn and X on 24 Nov, and "…from pre-award" was queued
  for 27 Nov (that one was trimmed by hand in the app to its last full sentence, on the owner's word).
- **`settlePost`** (`lib/social/hashtag-text.ts`, pure) returns `{ text, fit, whole }`: `whole` — every sentence kept;
  `sentence` — closing sentences dropped by `cutAtSentence` (an end is `. ! ? …` with closing quotes or brackets, then
  a space or the end — a decimal like 3.5 isn't one; a link the body ends with is kept whole; nothing under 40
  characters counts as a post), and only when no complete body fits with every tag are tags dropped, one at a time from
  the end; `over` — it can't fit without cutting a sentence in half. `whole` is the settled post before any cut.
- **`fitPost`** (`lib/social/fit-post.ts`), used by BOTH writers (`drafting.ts` — ideas, sweep, Draft now, article
  shares — and `autogen.ts`, the weekly writer): a post that fits whole is stored after one call; otherwise the writer
  is asked ONCE more, in the same conversation, with `shortenRequest` (the exact length and the limit); the better of
  the two is kept (whole > sentence; a tie goes to the rewrite), and if both are `over`, NOTHING is stored — drafting
  returns `{ ok: false }` with the reason (an idea stays approved for the next run; Draft now shows the message), the
  weekly writer returns false. A failed or mock rewrite counts as no rewrite. The audit row of a post that needed it
  carries `fit` and `rewritten`. The rewrite uses the same `social.draft` purpose and model, at temperature 0.4.
- ⚠ Never shorten a post at a word again, anywhere a person won't read it before it goes out.
- Checked: 25 cases — the 24 Nov text (closing sentence dropped, not cut), a whole post, a kept link, an uncuttable
  sentence, decimals, stubs, tags dropped one at a time; `fitPost`'s choices (no extra call when it fits, the rewrite
  kept, null when nothing fits, a failed rewrite falling back to the sentence cut); and the real writers on a throwaway
  database with a stand-in model — Draft now rewritten (the second call carries the long post as the assistant's turn
  and the exact length), one call when it fits, can't-fit storing nothing with the idea still approved, the weekly
  writer's sentence cut and its no-fit, every stored post ending a sentence before its tags.

## ⚠ AI video is Google's Gemini Omni Flash — the model behind Flow (2026-11-24, the owner's "Yes, do it here")
- **Why**: Google shut down the Veo 3.1 PREVIEW models in the Gemini API on **2026-10-22** (`veo-3.1-fast-generate-preview`
  rendered here), naming Gemini Omni Flash as the replacement. The owner asked for "Google Flow support": **Flow has no
  public API** (a website only; third-party "Flow APIs" drive a person's Google subscription — never). Omni is Flow's
  engine, reached with the workspace's own Google key.
- **`lib/video/omni.ts`**: `POST {GEMINI_API_BASE}/v1beta/interactions` (key in `x-goog-api-key`), body from
  `omniRequestBody` (pure): `model` (`OMNI_MODEL` = env `VIDEO_MODEL` ?? `gemini-omni-1.2-flash`), `input` (the prompt, or
  image parts `{type:"image", data, mime_type}` then a text part), `response_format` `{type:"video", aspect_ratio,
  resolution:"720p", duration:"Ns", delivery:"uri"}`, and `generation_config.video_config.task` (`image_to_video` with
  start/end pictures, `reference_to_video` with references). The call answers when the video is made — held open up to
  10 minutes with node:http (fetch abandons a response that takes over five minutes to start); an unfinished answer is
  read again (`GET /v1beta/interactions/{id}`). The video is read from `steps[].content[]` of type `video`: inline
  `data` (stored as it is) or a Files `uri` — waited on until `ACTIVE`, stripped of any `key=`, downloaded by
  `persistRenderOutput` with the key in a header (`isGeminiFileUrl`). A refusal throws Google's own words with a hint
  (404 → set VIDEO_MODEL; 401/403 → the key; 429 → quota); no video in the answer → "Google returned no video … safety
  filters". Never a placeholder.
- **Lengths**: `SCENE_SECONDS` 4, 6, 8, 10, 12, 15 (Omni takes 3–15); `FRAMED_MAX_SECONDS` 10 for a scene with a
  start picture (Google's limit), enforced on read (`parseScenes`), on save and in the request. `VIDEO_MAX_SECONDS`
  defaults to 15; the single-prompt fallback board is 8 s. 9:16 or 16:9 only — a 1:1 board is refused in words.
- **Reference images** (`VideoRender.referenceKeys`, JSON, migration `20261124130000_video_reference_images`): up to six
  stored pictures (an upload checked by its bytes and stored as the workspace's, or a Media picture that
  `ownsStoredKey` vouches for), sent with every scene so a person or product stays the same. Changes apply to scenes
  not rendered yet. **Start / end picture** (`scenes[].firstFrameKey`, `lastFrameKey` — kept by `parseScenes` only
  when they look like storage keys; an end needs a start): the scene begins (and ends) exactly on them, instead of the
  references; changing one sends the scene back to planned. Pictures are made JPEG ≤1280px (`loadVideoImage`); one
  that can't be read fails the board by name BEFORE anything is sent.
- **Setting**: `video:provider` = auto | mock | google; a stored `veo` reads as google. Renders say provider `google`;
  `PAID_VIDEO_PROVIDERS` (google, veo) decides the expiring-link warnings. Metered as `VIDEO_MODEL` — the operator's
  price per second on Usage is keyed by that id, so a price set for the Veo id doesn't apply (Google's page: about
  $0.07 a second at 720p).
- Checked: 21 cases — the request for text, references (six at most) and start/end pictures, square refused, lengths,
  reading the answer, keys stripped, scene parsing; and the real `processRenderCore` on a throwaway database against a
  stand-in Gemini API: a two-scene board (references for one scene, start+end for the other; a Files link polled to
  ACTIVE and downloaded with the key in a header; inline bytes stored as sent; metered under the Omni id), an
  unfinished answer polled to completion, a 404 refusal and a blocked prompt failing in words, a missing reference
  failing before any call. **Proven against Google the same night** (the owner's "Yes, one test clip"): LSI Media's
  "Agency AI Audit" board cut to one 4 s scene rendered in about 35 s — an MP4 of 2.75 MB, 4.0 s, 720×1280, stored to
  Drive ("Persisted to storage"). The Interactions API's background mode and error JSON aren't documented for Omni.
- **A one-scene board's scene says it's done** (found on that test board): the one-clip render path never marked
  `scenes[0]`, so its card read "not rendered yet" under a finished Output. It now marks the scene rendering, then done
  with the stored clip; `sceneState` reads any done one-scene board as done (boards rendered before), and the card's
  own player is for multi-scene boards only — a one-scene board plays under Output, once.

## ⚠ A finished scene can be extended — continued by Google, measured, joined if need be (2026-11-25, the owner's "continue")
- **The handle**: every clip Google renders keeps the interaction that made it on its scene (`scenes[].ref`, from
  `OmniResult.interactionId` / `VideoRenderResult.ref`). Clips made before have none and say "render it again to
  extend it". A scene rendered again loses its `ref` and its extension (`rerenderSceneAction`'s reset).
- **The call** (`omni.ts` `omniExtendBody`, `extendWithOmni`): `previous_interaction_id` = the scene's ref, the input
  "Extend this video by N seconds, continuing the same scene smoothly from its last frame." plus the person's direction,
  `response_format` with `duration: "Ns"` (N = 3–10, `extendSeconds`). ⚠ **NO `generation_config.video_config.task`**:
  Google refuses one beside `previous_interaction_id` ("HTTP 400: previous_interaction_id is not allowed when video task
  is set" — the first real extension, 2026-11-25; the stand-in check now enforces it). Only a 400/404 that names the
  interaction AND says not found / expired becomes "Google no longer holds the history of this clip … render the scene
  again"; any other refusal is shown in Google's words.
- **⚠ Whole clip or tail?** Google's pages don't say whether the answer is the longer clip or only the new seconds, so
  `extendSceneCore` (`lib/video/extend.ts`) MEASURES the answer (ffmpeg `probeVideo`): at least the old length plus half
  the new → it is the new clip; else it is the tail and is joined onto the old clip (`assembleScenes`, each part
  trimmed to its length). With no ffmpeg it is read as whole (Google: "up to 30 seconds total").
- **What changes**: the scene's clip (one stored file), `seconds` = what that file runs (capped at
  `EXTENDED_MAX_SECONDS` 30), `extended: true` (so `parseScenes` keeps the real length instead of snapping it to a
  scene step), `ref` → the new interaction (it can be extended again); the board's `seconds` and SRT; a one-scene
  board's `outputUrl`/`storedUrl`; a multi-scene board's stitched cut is cleared and made again. Metered as N seconds
  under the Omni model; audited `video.scene_extended` (scene, added, seconds, joined) or `video.scene_extend_failed`.
- **Rules**: ADMIN only; the first press shows the seconds, the cost at the operator's price, the month and the budget
  (`?confirmExtend=`), only the confirmation queues the `video.extend` job (one attempt, one live per board); a board
  that is done, a scene that is done with a clip and a ref, and ≤ 30 s after — `extendRefusal` says otherwise in words.
  The scene is claimed (`status: "extending"`, conditional on the board's scenes as read) so two can't run at once; the
  page refreshes while it runs; a failure leaves the clip as it was and the reason on the scene (`extendError`).
- Checked: 16 cases with real MP4s made by ffmpeg — the request, lengths, a square clip refused, an extended scene's
  length kept on read, the refusals; a render keeping its ref; a one-scene board extended with a whole clip back (10 s,
  the board's output and captions follow, metered 4 then 6); a two-scene board extended with only the tail back (joined
  to 10 s, the full video stitched again to 14 s, audited as joined); a forgotten conversation failing in words with
  the clip kept; past 30 s not attempted.

## ⚠ A workspace signs up two ways: a free trial in Publisher, a membership on meyousocial.com (2026-11-26, the owner's "sign up a new workspace from the front-end website and from within the app itself"; they chose "14-day trial")
- **One way a workspace is made** — `lib/workspace-signup.ts` `createWorkspace` (a free name — "Acme (2)" when taken — `signupSource`
  "app" | "website", `trialEndsAt` for a trial, the operator's template parts; audited `workspace.created`). No member is added
  there; each door decides who comes in.
- **The free trial** (`startTrialWorkspace`): Publisher's `/signup` with no invitation (open to anyone while trials are on) and,
  for someone signed in, `/onboarding/workspace` (Settings → New workspace; the operator still gets the plain form). The person is
  the workspace's ADMIN at once. Terms are platform settings (`lib/trial-policy.ts`, Settings → Sign-ups): `signup:trial_days`
  (**blank or 0 = trials off** — the shipped default, the owner's "push it with trials off"; 14 is the length they chose and
  the page suggests it — off → sign-up is by invitation again, or ALLOW_OPEN_SIGNUP's untimed workspace as before, and Settings
  shows non-operators no New workspace button; ⚠ the day trials open, add the What's new entry — it was held back because nobody
  could see the trial yet). With trials off, `/signup` without an invitation sends people to the membership page
  (`signup:membership_url`, "See the memberships") instead of saying sign-up is by invitation — 2026-11-28, the owner's "Send
  them to meyousocial.com": everyone signs up there for now; an invitation link still opens the form,
  `signup:trial_token_cap` (1,000,000), `signup:trial_image_cap` (30), `signup:trial_max_open` (25 at once; 0 = no cap),
  `signup:membership_url`, `signup:template_id` / `_parts`. **One trial per person, ever**: `User.trialStartedAt` is claimed
  atomically before the workspace is made and survives deleting it. `trialSignupPerIp` (3 a day). A sign-up whose address has
  invitations waiting gets no trial (the invitation is theirs). A trial workspace renders video only as the named mock
  (`getVideoProvider` → `onFreeTrial`) — paid video starts with a membership.
- **The allowance** counts real AI rows since the workspace was made (`trialUsage`: `ai.text` tokens, plus 3,000 per text call that
  reported no size — a stream — and `ai.image` rows; `provider` "mock" never counts). Usage still shows measured tokens only.
- **A hold** (`lib/workspace-hold.ts` `workspaceHold`, 30 s cache, `forgetHold` after a change): `trial_ended` (`trialEndsAt` passed),
  `trial_used_up` (either allowance reached; a cap of 0 is none), `membership_lapsed` (stamped `heldAt`/`holdReason` by a
  deactivation). Nothing is deleted. While held: `requireMembership` sends every member — never the operator — to `/on-hold`
  (outside `(app)`, like /onboarding/workspace, or it loops), which says why and offers their other workspaces; `isGloballyPaused`
  answers true, so every engine path, sweep, job and router that honours the pause stops; `pausedWorkspaceIds` includes held ones;
  the LLM and image routers throw `WorkspaceOnHoldError` (the hold's sentence — `allowWhilePaused` never lifts a hold).
  ⚠ **`isPauseSwitchOn` is the Automation switch alone** — Settings → Automation's card and `softDeleteWorkspace`'s
  `pausedBeforeDelete` read it, so a hold is never shown as a pause "Resume" could lift, nor restored as one.
- **The shell**: a trial workspace shows a banner (days left, share of the allowance used, "Become a member"); the operator looking
  into a held workspace sees why. Settings → New workspace is offered to everyone while trials are open (the operator always).
- **The website's door** — `POST /api/membership/events` (`lib/membership/process.ts`; the contract for the website is
  `docs/WEBSITE-SIGNUP-INTEGRATION.md`, keep the two in step): `X-MeYouSocial-Signature: t=…,v1=hex(HMAC-SHA256(secret, "t.body"))`
  (`signature.ts`), ±300 s, the secret `membership:webhook_secret` (sealed by the keyring's `…:webhook_secret` rule; made on Settings
  → Sign-ups, shown once; on replacement the previous one, `membership_previous:webhook_secret`, works for 24 h). 64 KB,
  `membershipPerIp` 120/min, no secret → 503. Payload validated by `contract.ts` (an event can never name a workspace or a role).
  **Each event id is applied once** (`MembershipEvent.eventId` unique, inserted with skipDuplicates): a repeat gets the stored
  answer with `duplicate: true`; an `ignored` or `failed` one is applied again (the operator may have mapped the plan since); one
  still running answers 409. An event older than the grant's `lastEventAt` is `stale`. Failures store no answer, so a retry with
  the same id re-applies.
- **What a plan gives is Publisher's** (`plans.ts`, `membership:plans`, keyed by the MemberPress membership id): `none` (logged as
  ignored), `workspace` (their own, ADMIN), `join` (a seat in a named workspace with a role; `joinRefusal`'s domain rule applies).
  An unlisted plan gives nothing and is logged `ignored`.
- **activated**: the member and plan are CLAIMED first (`MembershipGrant`, unique per source/member/plan, skipDuplicates) — two events
  at once make one grant and one workspace; a grant claimed under two minutes ago with no workspace yet answers "being made right
  now". Own workspace: another active plan's workspace of theirs is kept (an upgrade), else their trial with the same email as
  ADMIN (`trialEndsAt` and any hold cleared → `attached`), else a new workspace + a 30-day ADMIN invitation (`invited`). A lapsed
  grant returning clears the `membership_lapsed` hold / restores the exact seat it revoked (`reactivated`). A grant whose workspace
  is gone gets a new one, so a retry heals it.
- **A membership's free trial is capped** (2026-11-28, the owner's "Yes, cap them"; the website's "at once" setting sends
  trial members straight away): `membership.trial: true` (+ optional `trialEndsAt`) gives the member's workspace
  `Workspace.trialEndsAt` = MemberPress's end + 2 days (none given: a month; never past 90 days) — `memberTrialEnd()` — so it IS
  a trial everywhere: Publisher's own trial caps (`trial-policy.ts`), the allowance holds, video as the named mock, the banner
  ("Membership free trial", no "Become a member"), the on-hold page ("Make your membership's first payment"). An activation
  WITHOUT `trial` for a grant whose workspace is on a trial = the first payment: `trialEndsAt` cleared, outcome `upgraded`,
  audited `membership.trial_paid` (`settleTrial`). ⚠ A trial never downgrades: a workspace an active paid grant keeps stays
  un-trialled; a lapsed grant coming back on a trial is capped again. An unpaid trial ends by `deactivated` (held, as ever).
- **deactivated**: the grant lapses; an unused invitation is withdrawn; own workspace → held, unless another active grant keeps it;
  seat → that membership revoked (never the operator's) and remembered for a return. **link**: where the member goes now, per grant
  — `sign_in` when their account is an active member, else their invitation (`claim`, re-made when it expired unused; an accepted
  one is never re-issued). Answers always carry `outcome`, a sentence, `workspace` (with `held`) and `link`.
- Settings → **Sign-ups** (`/admin/signups`, operator only, an Operator tab): the trial's terms, the address and secret, the plan
  mapping (with ids the website sent that aren't mapped), the workspaces that came through sign-up (+7 days / end the trial terms /
  lift a hold — each audited `workspace.trial_<lever>`), the members, the last 50 calls with "Process again".
- ⚠ **A JSX text that starts with a space after a tag or `{…}`, contains an entity (`&apos;`) and runs onto the next line loses
  that space** in this build (found here: "free trialfrom"; 29 older places did the same, e.g. "Auto</b>uses" on Keys — all
  fixed the same day). Write `{" "}` before such text. **The build checks it**: `scripts/check-jsx-spaces.mts` (prebuild) reads
  every `.tsx` in `src/` with TypeScript's parser and fails on that shape. The entity may sit on any line of the text, a
  self-closing tag (`<Icon />`) counts as a tag, and a trailing space is kept. The rule was compared with Next's own compiler on
  every candidate text in `src/` (388; the 29 it flagged lost the space, the other 359 kept it).
- Checked: 66 cases on a throwaway database (signature missing/malformed/stale/mismatch, rotation's grace day, payload errors naming
  the field, unmapped → ignored → mapped → the same id applied, duplicate answers, link → claim → sign_in, lapse → held with
  `isGloballyPaused` true, the switch untouched, the LLM refusing with the hold's sentence, stale and repeated deactivations,
  return, upgrade keeping one workspace, a seat revoked and restored, a domain refusal, trials: one per person, unique names, the
  open cap, the allowance with an unsized call and mock rows, trial video → mock, trial end, a membership taking a trial over, two
  events at once making one workspace, Process again). In the browser: trial sign-up → Inbox with the banner; a held member →
  /on-hold; the claim link → invited sign-up → the member workspace; a signed-in member starting their trial; the operator's page,
  the secret shown once, the hold banner in a read-only look; real HTTP calls signed with openssl.

## ⚠ OpenRouter writes too: own key first, then the platform's; pickers offer only models that answer in structure (2026-11-27, the owner's OpenRouter decisions, `meyousocial-knowledge/openrouter-spec.md`, relayed by the MeYouSocial Website session; built on the owner's "Do it here")
- **A provider, not a replacement.** `lib/llm/openrouter.ts` (OpenAI request shape, plain `fetch`, `POST /api/v1/chat/completions`)
  sits beside anthropic, google and deepseek in the router (`KEYED`, `getProvider`) and goes through the same
  `wrapWithFallback`, pause/hold check, `meterAi` and budget. Text only: images, video and voice never route through it.
- **Ids.** A Publisher id for one of its models is `openrouter:<OpenRouter's id>` (`openrouter-catalog.ts`
  `isOpenRouterModel` / `openrouterModelId`); `getModel()` builds its descriptor from the last list this server read
  (name + OpenRouter's listed price), or from the id alone. They are NOT in `MODELS`: OpenRouter's list is the catalogue.
- **Keys.** `api_key:openrouter` resolves like every key: the workspace's own row → a share (it is in `SHAREABLE_KEYS`)
  → the platform's global row (the operator pastes it on Settings → Keys → "OpenRouter for every workspace",
  `savePlatformOpenRouterKeyAction`) → `OPENROUTER_API_KEY`. ⚠ The shared key is the owner's to paste: never read,
  printed or shown — the page says only "saved" / "set on the server". A saved key is checked with `GET /api/v1/key`
  first: a 401 is not saved (OpenRouter's words come back), anything else saves with what the check said.
- **The list.** `GET /api/v1/models` (no key), cached 3 h per process, a failed read retried at most once a minute and
  never replaced by a made-up list. Text-out models only, no `:batch` variants. ⚠ **Every picker offers only models
  that can give a structured answer** (`canAnswerStructured`: tools, response_format or structured_outputs) — the
  default and the tiers run JSON jobs, and an article's or channel's model runs those for it. The default is the
  newest `anthropic/claude-sonnet…` that takes tools, read from the live list (`defaultOpenRouterModel`;
  `OPENROUTER_FALLBACK_MODEL` only while it can't be read). Pickers show the group only while an OpenRouter key
  resolves (`openRouterChoices`), the default first, each with its price.
- **Requests.** One system message (systemCached + system); `max_tokens` = the answer's cap + 4096 for a model that
  lists `reasoning`, with `reasoning: { effort, exclude: true }` — the effort is the Anthropic adapter's rule (low for a
  cap ≤ 1,500, else medium) moved to the nearest the model lists (⚠ Claude Sonnet 5.5 on OpenRouter always reasons,
  "high" unless told). `temperature` only to a model that lists it. 408/429/5xx retried twice (Retry-After, ≤ 5 s).
  An empty answer, an error inside a 200, or one mid-stream is an error → the labelled mock.
- **Errors in words.** `openrouterFailure` puts the status first so `refusalKind` reads it — 401 key, 402 credits, 429
  quota, 404 model — and ends with OpenRouter's own message (the Inbox card's "Last reply"). ⚠ A 403 is moderation
  refusing one prompt: its message carries no status number, or the Inbox would say the key was rejected.
- **Cost.** OpenRouter reports what each call cost (`usage.cost`); `LLMResponse.costUsd` → `meterAi` →
  `UsageLog.costMicros` (migration `20261127120000_usage_cost_micros`), never for a mock reply. Usage shows it as
  "$… reported" in that row's Estimate cell — a measured figure, never mixed with the operator-priced estimate.
- **The platform default** (`ai:platform_default_model`, global, operator only, `savePlatformDefaultModelAction`): ""
  (today's `DEFAULT_LLM_MODEL`, where it stays until the owner switches it) or an OpenRouter model — which needs the
  shared key and must be listed and structured. `inheritedDefault()` gives it ONLY to a workspace with no model of its
  own AND no writing key of its own (own row or share of anthropic/google/openrouter, 30 s cache): a workspace that
  brought a key keeps writing on it. When a preferred model can't be reached, `firstReachable()` tries the platform
  default, then the pickable models, then OpenRouter's default — ⚠ that last one ONLY on the workspace's own (or a
  shared-with-it) OpenRouter key. The platform's shared key never takes a keyless workspace over by itself: it runs a
  workspace's AI only when the workspace picked an OpenRouter model or the operator switched the platform default
  (found running it locally: a workspace with no keys at all fell straight onto the shared key). Removing the shared
  key resets an OpenRouter default.
- Checked by `scripts/openrouter-eval.mts` (key order on a throwaway database, the structured filter, the default,
  request bodies, usage and cost metering, the error words and their refusal kinds, retries, streaming).

## ⚠ One mailbox can send every workspace's notification email (2026-11-30, the owner's "I want the email account that is configured for sending notifications to be used for notifications for all workspaces")
- **Why:** a connected Unipile mailbox is the only thing that delivers on Railway (SMTP is blocked), and a workspace could
  only send from its OWN — so a workspace without one had every notice, digest, report and invitation mocked.
- **The setting:** `email:platform_sender` (global, operator only, Settings → Email → "Notifications for every workspace",
  `savePlatformSenderAction`, audited `email.platform_sender_set`) = `{ id: <UnipileAccount row id>, ownFirst }`. Any
  workspace's CONNECTED email account may be chosen. Unset = exactly the old behaviour.
- **Who sends** (`lib/unipile/accounts.ts` `notificationSender`, read by `emailFor` in `lib/email/index.ts`): the platform
  mailbox when set and still connected (its workspace not deleted) — unless `ownFirst` and the workspace has a connected
  mailbox of its own — else the workspace's own; then SMTP; then the labelled mock. Without a workspace (`emailFor()`,
  app mail) the platform mailbox or nothing; `appEmailFor` (verification, reset, email change) uses the platform mailbox
  first when set, else a mailbox of one of the person's workspaces, as before. Covers every `emailFor` caller: notify.ts,
  the digest, scheduled reports, invitations (people, the assistant's tool, the operator's), Agent Mode notices.
- ⚠ The chosen mailbox's Sent folder holds a copy of every workspace's notification mail — the card says so. A mailbox
  that disconnects falls back silently to each workspace's own; the card then says the saved one isn't connected.
- Settings → Email tells each workspace's admins which mailbox sends its notifications now (or that nothing can).
- Checked by `scripts/platform-sender-eval.mts` (the choice in every case, on a throwaway database).
- **Only some workspaces** (2026-12-05, the owner's "use the LSI Media Outlook mailbox for notifications for the LSI
  Media workspace and workspace I share it with"): the card's "Sends for" saves `workspaceIds` in the same setting.
  Absent (or an empty list, which parses as absent) = every workspace, exactly as before. A list = ONLY those
  workspaces (`platformServes`); every other workspace resolves as if nothing were set (its own mailbox, else nothing),
  app mail with no workspace gets no platform sender, and `appMailWorkspace` sends a person's verification/reset through
  the first of their workspaces that has a sender (the platform's for a listed one). `ownFirst` still applies inside the
  list. ⚠ "Only some" with nothing ticked is REFUSED, never saved as "every". A non-operator admin's card says "the
  operator chose it for this workspace" and never names the other workspaces on the list.

## ⚠ The site audit reads one site like a search engine, and says only what it measured (2026-12-01, the owner's "Build site audit")
- **Where:** Measure → Site audit (`/measure/site-audit`); `lib/site-audit/` — `parse.ts` (HTML, robots.txt, sitemaps;
  pure), `checks.ts` (every finding: severity, title, why, fix — the page reads the same table), `crawl.ts` (the crawl and
  the cross-page findings), `pagespeed.ts`, `run.ts` (start, run, store). Background job `site.audit`, one live per
  workspace (`refId site-audit:<workspaceId>`), single attempt; a row left `running` with no live job shows as stopped.
- **The network rules:** every address — the start, every page, every redirect hop, robots.txt, sitemaps, outbound links —
  is vetted with `assertPublicUrl` before it is fetched (redirects are followed by hand, `redirect: "manual"`), so a site's
  links can never reach the server's own network. Pages are read from ONE site (www and non-www are one); robots.txt's
  rules for every crawler (`User-agent: *`) are obeyed — a blocked page is counted, never fetched. Logins, admin, feeds,
  searches and asset files aren't crawled (linked files are still probed for a broken link). At most 200 pages, three at a
  time, an 8-minute budget; outbound links: the first 150, social networks skipped (they refuse automated checks), and only
  404, 410, a 5xx other than 503 or a host that doesn't exist counts as broken — a 403 or a bot wall is "couldn't check".
- **Honest numbers:** health = the share of the pages checked with no ERROR (`healthScore`), null when no page was read —
  never 0 or 100 by default. Site-wide findings (`SITE_CODES`) don't count against a page. Orphans are judged only when the
  crawl followed every link before the cap. Stored rows are capped at 300 per finding type; the true count is
  `summary.counts`, and the page says when it shows fewer.
- **Page speed** is Google PageSpeed Insights (mobile) for the start page and the four most linked-to indexable pages, with
  the PLATFORM's Google key (`getApiKey("youtube")` — platform-managed, public data), sent as `x-goog-api-key`, never in a
  URL. The keyless allowance is exhausted (429 on the first call, 2026-12-01), so no key = `no_key`, and a key that can't
  call PageSpeed (API off in its project, key restricted, invalid) = `key_refused` with what to change — never shown as a
  slow site. Real-visitor figures are the page's own or, marked "(site)", the whole site's.
- Each audit is compared with the last done audit of the SAME site (www-less host of where it started) — never another
  site's numbers; the newest 12 per workspace are kept (`KEEP_AUDITS`).
- Checked by `scripts/site-audit-eval.mts` (a site held in memory: the parsers, every finding, the crawl's limits, the
  stored run on a throwaway database).

## ⚠ Ticked posts stay ticked across the Social posts tabs; the editor returns to its list (2026-12-04, the owner's "when editing posts - I lose my selected posts when I switch between the tabs")
- **Where:** `lib/social/ticked-posts.ts` (the rules, pure, plus the sessionStorage store read through
  `useSyncExternalStore`), `components/RememberTicks.tsx` (keeps a server-rendered list's uncontrolled row boxes and the store
  in step), used by `PostList` (Queue, Drafts) and `ApprovalBar` (Approvals); `SocialCalendar` reads the same store. The
  editor's way back is `lib/social/list-back.ts` — the ONE rule for a `back` path, shared with `listBack` in
  `actions/social.ts`.
- **One set per list** (`queue`, `drafts`, `approvals`, `calendar`), keyed by workspace, in **sessionStorage** — this browser
  tab only, so nothing from another day comes back ticked. ⚠ Never one shared set: a post that leaves a list (queued, moved
  to drafts, approved, sent, deleted) is PRUNED from that list's ticks against `inList` — every post in the list, all pages,
  no filters (`listIds`, first 2,000) — and arrives unticked in the next list, so a bulk action there can't carry a post
  nobody ticked on that page.
- **Ticks not on the page go with the bulk form as hidden inputs, and the bar says so** ("3 ticked (1 not on this page)").
  A bulk action must never act on posts the person can't account for: anything that sends hidden ids shows their count.
- A tick lasts until it's unticked, **Clear** is pressed, or its post leaves the list — an action that leaves posts in place
  (Shift days, Hold, a drag) keeps them ticked.
- `RememberTicks` dispatches a `change` event for every box it restores, and reads the boxes after every other change handler
  (`setTimeout 0`): Approvals' bar counts by listening for changes, and its Select all ticks boxes inside its own handler.
- **The editor returns to where it was opened:** the list's Edit link carries `?back=<the list's own URL>`; the edit page
  validates it with `safeListBack` (Queue, Sent, Drafts, Calendar, Evergreen with their filters, or one post's page —
  anything else is the Calendar), labels its back link with it, and the composer sends it as `back`, which
  `updateSocialPostAction` returns to (errors too). Saving used to land on the Calendar every time.
- Checked by `scripts/ticked-posts-eval.mts` (the rules, the store on a fake storage, the back-path rule); the component in a
  real browser on a local copy (tick → other tab → back; next page; edit → save → back to the list, still ticked).

## ⚠ The window never scrolls: `<main>` is positioned, so nothing in a page escapes its scrolling (2026-12-04, the owner's "The screen scrolling isn't working properly")
- **Where:** `app/(app)/layout.tsx` — `<main className="relative … overflow-auto …">`.
- **Why:** a box with `position: absolute` is placed against its nearest POSITIONED ancestor. `<main>` scrolls but wasn't
  positioned, so in a page with no positioned parent of its own such a box was placed against the window instead, at its
  spot in the page's full (unscrolled) length. It escaped `<main>`'s scrolling, made the document taller than the screen,
  and when `<main>` reached its end the wheel scrolled the WINDOW: the header slid off and a blank band showed under the
  shell. The owner's case was the post editor — the `sr-only` file input behind a customized network's "Image or video
  for …" button (and the account checkboxes, and the base media input). Tailwind's `sr-only` is `position: absolute`, and
  `.btn` isn't positioned.
- ⚠ Keep `relative` on `<main>`. It covers every page at once; don't fix this page by page. A popup that must sit over
  the whole window uses `fixed` (PostPreview, CommandPalette, the tour), which `<main>` doesn't affect.
- Checked on a local copy at 1904×950 with real wheel scrolling on a post whose X row is customized: without it the
  document was 1,005 px and the window scrolled 70 px (header off-screen); with it the document is 950 px and the window
  stays at 0. Compose, Queue, Calendar, Inbox, Ideas, Workspace and Brand measured 950 px both ways (no change).

## ⚠ The work comes first: a narrow rail, one row of tabs for Social posts, a message-first composer (2026-12-05, the owner's "I love the new design. Roll it out throughout the app including in the Article and Videos areas")

The owner liked how Sociamonials' layout "simplifies its functionality" (its arrangement, not its colours) and approved
a Compose mock-up in that arrangement. Nothing here adds or removes a function: it moves what is used most to where the
eye lands first.

- **The rail is one form at every width** (`app/(app)/layout.tsx`, `components/LeftRailNav.tsx`): 76 px, each entry an
  icon with its name under it, 44 px tall. The 256 px rail with a folding Setup group and the icon-only rail of a narrow
  window are both gone; Setup is a rule and its name, and nothing folds. ⚠ A name wraps at a space, never mid-word: no
  `break-words` on the label, and the rail keeps `[scrollbar-width:thin]` (a full scrollbar ate the width and split
  "Research" in two). The product byline stays under the rail's mark (`data-rail-byline` — co-branded, never white-labelled; since 2026-12-09 the rail's mark is always Publisher's and a workspace's logo sits beside its name in the header).
  Profile and Sign out are only in the header's account menu.
- ⚠ **A rail entry's explanation is a native `title`**, not `WithTip`. The rail scrolls, a scrolling box clips whatever
  is drawn outside it, and the bubble (side="right") sat wholly outside — it had not shown since the rail got its
  scrolling on 2026-08-03. Don't put a CSS bubble back on anything inside the rail.
- **Social posts is one row of tabs** (`lib/stages.ts`): Compose · Queue · Sent · Drafts · Approvals · Calendar ·
  Engage · Media, then **More ▾** holding Captions · Evergreen · RSS. `StageTab.more` marks a page kept under More at
  every width above a phone (`StageEntry.more`; never on a tab that has a `group`). The page you are on always shows on
  the row — a More page as More itself, lit and wearing its name ("Evergreen ▾", since 2026-12-11). A row of more than seven still folds everything after its sixth entry into the same menu below `lg`. More's
  badge counts only what waits on a person. Settings and Measure KEEP their groups: this supersedes the 2026-11-17
  section for Social posts alone. `stripPhrase` says the menu as `More [Captions, Evergreen, RSS]`. "Media & feeds" and
  "Social posts → Posts →" are retired names (`scripts/check-retired-names.mts`).
- **Compose is message first** (`components/SocialComposer.tsx`, on `/social/compose` and `/social/[id]/edit`): Post to
  → Message → its helpers (hashtags, AI draft, media) → ONE row of options (campaign, category, watermark, Topic,
  Evergreen) → first comment → the send block. Beside it — a second column from the `@3xl` container width, under it
  below that — "As it will post": one card per ticked network with the text as sent, the count, what the network still
  needs, and Customize. ⚠ The cards read the same `sendFor()` the send path uses; the 2026-11-03 rule "previews and
  counts what will be sent" still holds.
- ⚠ **One send button, and `when` is a hidden input** (`name="when"`: queue | now | schedule | optimal | draft). The five
  radios are gone; the server actions are unchanged. The button names its act; the arrow beside it
  (`data-send-menu-toggle`, `type="button"`, never disabled) opens the other ways, so a refused main button still leaves
  Save as draft reachable. A NEW post starts on **Add to queue** when a slot is free, else Post now, else (no accounts)
  Save as draft — it used to start on Post now. The line under the button says when the post goes (`data-send-when`).
  Editing keeps its rules: no Post now, and the labels are "Save changes" / "Save and …".
- **Page heads are one line** (`SocialHeader` in `SocialPostCard.tsx`, `data-page-head`): icon tile, title, the sentence
  beside it. ⚠ `social/layout.tsx` is full-bleed, so every `/social` page pads itself (`p-4 md:p-6`; `data-page-gutter`
  marks the nine that had no side margin at all until this change). A new `/social` page must pad itself too.
- **An article opens on its text** (`blog/[id]/page.tsx`, Write tab): Title → body editor → Save, then
  `<details open data-article-settings>` with every other field and a second Save. ⚠ It is still ONE form with the same
  field names — a field moved outside the form would stop saving without an error.
- **Video folds what is rarely changed**: `/videos` (a slim budget strip; "Branded short" is a `<details>` that opens by
  itself while a short has failed), a storyboard's Reference images, and a script's "Title and settings" (the summary
  carries the title as the page's `<h1>`). Production and Thumbnails got the one-line head only.
- **Checked** on a local copy (throwaway schema, fixture operator, six sample profiles) at 1280×720, 900 and 375 wide:
  the rail 76 px with every name whole and no scrolling at 720 tall; the Social posts strip one row, 35 px; the message
  box 334 px down the page (production before: 581); a post queued from the main button took the next free slot and
  the line under the button moved on to the following one; Save as draft from the menu, then the edit page's "Save and
  add to queue", both saved; an article saved through the reordered form; the script editor's folded settings; Settings
  and Measure strips unchanged; no sideways scroll at 375. Not looked at by eye: dark mode, and an editor's or viewer's
  strip.
## ⚠ Ideas opens on the board: one head line, one toolbar line, the rest behind two buttons (2026-12-05, the owner's "Ideas board")

The owner picked the Ideas board from the Ideas and Research mock-ups. Like the section above, nothing here adds or
removes a function except the two chips; it moves the forms out of the way of the board.

- **The head is one line** (`components/IdeasHead.tsx`, `data-page-head`): the name, the four state counts, one short
  sentence, **More**, and ONE primary button, **New idea**. `StageHeader` is not used on this page any more (it is
  still shared by other stages — don't edit it for Ideas). ⚠ Don't put a form, a card or a notice above the board again:
  a way to add ideas goes in `ways`, something rarely pressed goes in More.
- **New idea is a split button**: the button opens "Add an idea" (it stays open to add several; the title takes the
  focus), its arrow (`data-new-idea-toggle`) lists every way — Add an idea · Discover ideas · Generate 10 video ideas
  (only while the studio shows channels) · Import a spreadsheet. The open way is a panel under the head line
  (`data-new-idea-panel`). Each body is the page's OWN server-rendered form, passed in as a node: same actions, same
  field names, same guards (the manual ceiling's sentence is in the Discover panel; IDE-03 and E-IDE-07 unchanged).
  Viewers get no New idea; they keep More (the downloads and the priority fold).
- ⚠ **A menu or panel never closes in the click that submits a form inside it.** React commits a click's state change
  at once, and a form taken out of the page before the browser submits it is not submitted. `<CloseWhenDone />` inside
  the form closes it when the action has FINISHED (`useFormStatus`). The download links close the menu a tick later
  for the same reason.
- ⚠ **Both menus hang from the buttons' shared box** (`relative ml-auto`), not from their own button: when the head
  wraps on a narrow page, a menu hung from More's right edge ran off the left of the screen. (The head's `pt-1`, room
  for the stage strip's foot, went on 2026-12-08: the strip sticks at `-top-6` and no longer covers the first line.)
- **More** (`data-ideas-more`): Recompute priorities (editors; the same `rescoreBlogIdeasAction`), How article
  priority is calculated (opens the fold at the foot, `#ideas-priority`, and scrolls `<main>` to it), Keyboard
  shortcuts (sends `ideas:keys`; only when the bulk bar is on the page), and the three CSV downloads (E-IDE-24).
- **The toolbar is one line** (`data-ideas-toolbar`): search, Topic, the format chips, **Stalled · N**,
  **Duplicates · N**, then the order, Board / Table and Clear. The search box and the two selects sit on that line but
  belong to a hidden GET form by `form="ideas-find"` (`components/SoftGetForm.tsx`): a select goes as soon as it
  changes, Enter in the box presses a visually hidden Show button, and the address changes without a reload
  (`router.push`, `scroll: false`). ⚠ The fields are uncontrolled, so `sync` writes the address's values back into
  them after a navigation (Clear empties the box) — don't give them a `key` instead: remounting drops the keyboard's
  place. Every chip and the view toggle are built with `hrefWith` / `filterHref` from the WHOLE current view (`KEPT`),
  so a format chip no longer throws away the search, Topic and order; a filter change resets `more` and `page`.
- ⚠ **Several channels' chips wait for Video** (the owner's "Yes, fold them", the same day; `data-channel-chip`): with
  more than one channel the line shows All · Articles · Video · Social, and each channel's chip only while Video or one
  of the channels is the filter (a link that arrives with `?channel=` shows them, its own picked). Every channel adds a
  chip: on production LSI Media's two made the line need 1,304 px (1,340 with Clear) where a 1,300 px window gives it
  1,161, so the order and Board / Table sat on a second line under a window of about 1,445 px. (Commit 55a5df9's message
  and this note first said 1,396 px and 1,535 px: that sum counted the `flex-1` spacer's stretch. Measure a wrapping
  line by its `flex-grow: 0` children only.) On production after the deploy: nothing picked needs 1,045 px, one line
  from a window of about 1,185 px; Video picked shows both chips and needs 1,222 px, so Board / Table wraps under about
  1,360 px; a channel picked lights its chip; Social hides them. One channel: its chip IS the Video chip and
  always shows (there is no plain Video chip then). Checked on a local copy with two channels and with one: no channel
  chip by default (one line at 1300), both after Video, the picked one lit after a channel, kept beside a search and
  Duplicates, gone again on Social; one channel as before.
- **Stalled and Duplicates are filters over flags the page already had** — no new data. `?stalled=1` keeps approved
  cards of a format `draftingBlockers` names (IDE-05); `?dup=1` keeps cards with a "Looks like …" line (E-IDE-03, and
  it still only points). They are applied in the page AFTER `loadIdeasBoard`, by filtering each lane's `cards` (the
  same card objects, so the table's `lanes.some(…includes)` still works); a lane a chip empties is hidden; the head's
  counts stay the whole board's and each chip's number is counted before the chips apply. A chip shows while it has
  something to show or is on. Both ride `back`, so a bulk action returns to the narrowed view.
- ⚠ **IDE-05 moved, it did not go**: "Approved, but not being made", its reasons and "Change it" now show when the
  Stalled chip is on (`data-stalled-why`). While anything is held the chip is on the toolbar in amber with the reasons
  as its `title`, and the head's sentence says "Some approved ideas aren't being made — the Stalled chip says why".
  The head must never again promise the engine will make approved ideas while a blocker exists.
- **The bulk bar takes no room until it has something to say** (`components/IdeaTriage.tsx`, E-IDE-01 unchanged
  otherwise): hidden (`!hidden` — `.card` is unlayered) until an idea is ticked or the keys are asked for. ⚠ It is the
  LAST child of the board's column and `sticky bottom-3`, so it floats at the foot of the screen: at the top it pushed
  the board down under the pointer on the first tick. It stays in the page while hidden — the cards' boxes name its form.
- **Not built** (they were in the mock-up as illustration): a fourth lane column, per-card "stalled N days" flags, the
  review screen, and the Research screens.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, fixture ideas in three Topics, an admin and a
  viewer) at 1440, 1300 and 375 wide: head and toolbar one line each at 1440; an idea added from New idea (the panel
  stayed open, the form emptied); Discover and a two-row CSV import ran from their panels and the panel closed when the
  action finished; Recompute from More; Stalled showed 3 cards in 2 lanes with the reasons, Duplicates the 4 cards with
  a "Looks like" line, and both with a Topic and a search together; Topic and search changed the address without a
  reload and kept the keyboard's place; Clear emptied the box; a ticked card did not move (356 px before and after) and
  a bulk approve from the floating bar came back to the view; the table kept the filters; the viewer saw no New idea, no
  boxes, and More with the fold and the downloads; no sideways scroll at 375 and the menu inside the screen. Not
  exercised: Generate 10 video ideas (same form and action as before), dark mode.

## ⚠ Ideas review: one idea at a time, and the screen owns no data (2026-12-05, the "Ideas review" mock-up; the owner's "proceed on all the way thru without needing interaction from me")

The second Ideas mock-up, built (the section above still lists "the review screen" under Not built — it is here now).
`/ideas/review` (`app/(app)/ideas/review/page.tsx`; the **Review** tab in `stages.ts`; the board's
**Review N discovered** button) shows the ideas still waiting for a yes or no one at a time: the list at the left, the
idea with its buttons on top in the middle, what it was drawn from at the right.

- ⚠ **The screen owns no data and no action of its own.** No table, no column, no migration, no "reviewed" flag.
  Its list is `loadIdeasBoard(…)`'s cards whose `state` is `discovered`, newest first, in the board's own `format` /
  `channel` / `topic` / `q` (`REVIEW_KEPT`), so the board's button arrives with the view it had and "Only … Review
  everything" says when the list is narrowed. The duplicate note is `duplicatesAmong` over `openWorkIndex`, as on the
  board; the evidence is the idea's stored `evidence` and `sourceUrl`. Approve and Reject are the board's
  `bulkIdeasAction` with ONE `sel`; Undo, the four reasons, Merge and the Topic picker are the board's own forms.
  Whatever the screen says must be readable from the idea's row — don't give it a state the board can't show.
- **What it remembers is in the address** (`lib/ideas-review.ts`, pure; `npm run eval:ideas-review`, 48 checks): `at`
  the idea shown, `did` the one just decided, `skip` the ideas passed over (the newest 40, pruned to what still
  waits), `later` the one just passed over. The notice for `did` is drawn from that idea's CURRENT state (approved /
  rejected / drafted), so it can't claim what didn't happen. ⚠ `did` still waiting wins over `at`: a press that
  failed, or was undone, shows that idea again instead of moving on in silence.
- ⚠ **"Not yet" writes nothing.** It is a link, not a form: the idea stays Discovered, is marked "Not yet" in the
  list for this visit, and later presses step across it. Never word it as a snooze or give it a date — nothing would
  bring the idea back ("set aside for 14 days" in the mock-up was illustration). The board's "Not yet" on an APPROVED
  card is a different thing (E-IDE-25: back to Discovered), and is what Undo uses after an approval.
- **A press moves on and says what it did.** Approve, Reject and Draft now come back to `at=<next>&did=<this>`; next
  is the next idea down the list that wasn't passed over, else the first such above it (`nextWaiting`). When
  everything left was passed over the page says so and offers "Go through them again" (drops `skip`). An idea that
  left the list some other way (merged from here, decided by someone else) gives way to the idea at its place by
  `createdAt`, with a line saying where it went. A plain "1 idea approved." flash is not shown beside the notice.
- ⚠ **The two draft actions take `back` only from this screen.** `draftFromIdeaAction` and `draftSocialIdeaNowAction`
  gained one optional field; `reviewReturn` accepts exactly `/ideas/review` with a query (checked as text AND parsed:
  same origin, same path) and nothing else, and without it both go where they always went. A draft that could not be
  written comes back to the SAME idea with the writer's reason. A video's button is **Write the script**
  (`writeIdeaToCanvasAction`): a person writes a script, so it opens the canvas and leaves the list.
- **Keys press buttons** (`components/IdeaReviewKeys.tsx`): a d n r u j k click the control that carries
  `data-review-key`, so a key can do nothing its button couldn't, and a viewer — who has no buttons — gets j and k.
  Quiet while typing, with Ctrl / Alt / Cmd, on auto-repeat, inside an open dialog (the Topic picker), and while a
  button is busy. The letters inside the buttons hide under `md`; the hint line hides there too.
- **The idea stays in sight.** From `lg` the list is its own scrolling box (`max-h` divided by `--ui-zoom`), a page
  of 25 around the idea shown (`queueWindow`, "↑ N newer" / "↓ N older"); when `at` changes the current row is
  brought into its box and `<main>` back to its top. Three columns from `xl`, two from `lg` (evidence under the
  idea), and on a phone the order is idea, evidence, list.
- **Viewers read**: list, idea, evidence, Previous / Next, and "Read-only — an editor approves or rejects ideas." No
  form is rendered for them, and every action keeps its own `requireRole("EDITOR")`.
- **The board's button** (`IdeasHead` `review`, `data-ideas-review`): N is the Discovered cards in the board's
  current view; it shows only while N > 0, and from `sm` up — at 375 px a third button broke New idea in two, and the
  strip's Review tab is one tap away there. `.btn` sets its own display, so the hiding is `!hidden sm:!inline-flex`.
- `FormatChip` and `Tag` moved from the board's page to `components/IdeaChips.tsx`, unchanged (a page file can export
  only its page). `/ideas/review` is in `WARM_ROUTES`.
- **Not built** (in the mock-up as illustration, with no data behind them): "set aside for 14 days" or any snooze;
  the tally of a pass ("N of M reviewed") and decided rows staying in the list — the list is what still waits; "Keep
  both" on a duplicate (there is nothing to store: Approve or Not yet already keeps both); notes or a relevance score
  per source; "Change format"; a Draft now for a video that stays in the list.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, fixture ideas — 6 article, 28 social, 3 video
  in two Topics — an admin and a viewer) at 1300, 1024 and 375 wide. Admin: 37 waiting, 25 rows and "↓ 12 older";
  J / K moved; A took it to 36 with the notice, U back to 37 on the same idea; N twice gave "2 not yet" and marked the
  rows; R to 36, "Too broad" pressed, Undo to 37; Draft now on an article (the local writer is the mock, which
  refuses) and on a post (no account connected) each stayed on the idea with the reason; a same-format Merge went on
  to the next idea, a cross-format duplicate showed no Merge; A typed inside the Topic picker did nothing to the list;
  an article merged from here left "… is no longer waiting — it is merged into another idea now" and pruned `skip`
  from 2 to 1; the second page read "Idea 26 of 35" with 10 rows; `?format=social` 27, `?format=video` 3, and N three
  times there gave "That is everything waiting. 3 ideas are set aside as Not yet and stay in Discovered." with Go
  through them again; a search with no match gave "Nothing in this view is waiting for a yes or no."; D on a video
  opened `/scripts/<id>` and the Drafted notice linked to it. The board's head stayed one line at 1300 (39 px). 1024:
  two columns, the four buttons on one line. 375: idea, evidence, list at 341 / 901 / 1424 px, no sideways scroll,
  four 44 px buttons in two rows, and a row tapped far down the list brought `<main>` back to 0. Viewer at 1300 and
  375: no form, no button, A / R / N / D did nothing, J / K moved. Dark: tokens only (title 16:1, the read-only line
  6:1). The eval was mutation-checked: `nextWaiting` ignoring `skip` fails 4 checks, `did` no longer winning fails 1,
  both guards of `reviewReturn` removed fail 2 (one alone survives — the other still refuses). Not exercised: a Draft
  now that SUCCEEDS for an article or a post (only the refusals, and the notice with a drafted video), evidence from a
  live discovery run (the fixture's rows), production. ⚠ In the app's browser pane the first key after a full page
  load never reaches the page (`document.hasFocus()` is false and no keydown arrives; a synthetic keydown moved the
  list) — click the page first, and don't read a lost first key as a bug in the handler.

## ⚠ Research is one search with two panes, and the screen owns no data (2026-12-05, the "Research search" mock-up; the owner's "proceed on all the way thru without needing interaction from me")

The first Research mock-up, built. `/research` (`app/(app)/research/page.tsx`, the stage's Overview — no new page, tab
or route) is a search box, the places to look in, the results at the left and the selected result at the right with
ONE primary button, **Make an idea**. Until now it was the strong outliers grouped by Topic with a "Make it an idea"
fold on every row; the Intel video page and Bookmarks keep that chooser (`ResearchIdeaForm`, E-IDE-12).

- ⚠ **It searches what Publisher already holds, and asks nobody outside.** No table, column or migration. Videos are
  `IntelVideo` rows of this workspace's `IntelChannel`s (the title contains any query word, case ignored —
  `queryWords`: Intel's stopwords, ten words at most); sources are `ResearchSource` rows with `scriptId: null` of this
  workspace's channels (title or content contains; the content is never selected — a saved document can be a million
  characters). Typing never calls YouTube, a search provider or a model. Don't word the box, a chip or an empty state
  as if it looked outside: the no-match state says so and offers Intel's own search (`/intel?q=`), which is how more
  arrives. Intel's token syntax (`subs:>100k`, `vph:>100`) is Intel's — this box matches words.
- **Four places, from real rows** (`lib/research-search.ts` `SCOPES`): `tracked` = a video whose Intel channel is on a
  Competitors list of one of the workspace's channels (`Competitor.youtubeId` / `intelChannelId`); `indexed` = every
  other indexed video; `saved` = the saved sources; `marked` = a bookmarked video, which therefore counts in two
  places. A workspace with no channel of its own is offered `indexed` and `marked` only — no Competitors list and no
  library exist there. Chip counts are taken before the places narrow the list, so a chip says what turning it on
  brings. `in` absent = all on, `none` = all off; junk in `in` is all on (a broken link shows results, not nothing).
- **Nothing typed is not "everything"**: the list is the videos at 2×+ past `OUTLIER_MIN_VIEWS` (the set Research
  always listed), the bookmarked videos and the saved sources, and a line under the count says so.
- **A view is its address** (`VIEW_KEYS`: `q in format sort topic subsMin subsMax n at`; `researchHref`): chips and
  rows are links, the selects go at once (`SoftGetForm`), so a search can be linked and each control keeps the rest.
  `ok` / `err` are never part of a view.
- ⚠ **A figure nobody measured sorts last, never as a zero** (`sortResults`, and `nulls: "last"` in the query — Postgres
  puts NULL first in a descending order): an unscored video and a saved source come after every scored one, newest
  first among themselves. A tile without a measurement is a dash with "not measured" / "not read"; the outlier chip is
  `OutlierChip`. The format select narrows videos only (a saved page has no format, so it stays). The Topic counts
  under More filters are over the whole set in the places that are on (IDE-09), before the Topic narrows it; a
  result's Topic is `matchTopic` at render, and the pane says "by keyword".
- **What was looked at has a ceiling and says so**: `LOAD_CAP` 1,000 videos in the chosen order (an amber line when
  reached), `SOURCE_CAP` 300 sources, 40 rows shown and "Show N more" up to `MAX_SHOWN` 400.
- ⚠ **One primary button.** Search is a plain `.btn`; Make an idea is the page's only `.primary` (an empty state's one
  action aside, when there is no result to act on). The pane IS the idea form, keyed by the result so a title typed
  for one never follows to the next; Bookmark and Track this channel submit two side forms by `form=` — a form can't
  sit inside a form.
- **Make an idea is `ideaFromResearchAction`**, with three optional fields added: `sourceId` (a saved source instead of
  a video: the idea's `evidence` is the source's own link when it is http(s), its angle says where it was saved from,
  `sourceVideoId` and `outlierScore` stay null), `typed` (the title is the person's own words and the angle says so; a
  remixed title is marked as before) and `back`. ⚠ `back` is honoured with its query only when it is exactly
  `/research` (`researchReturn`: checked as text AND parsed, same origin, same path); anything else keeps the action's
  old destinations, so Bookmarks and the video page behave as they did. ⚠ A source saved without a title starts the
  box EMPTY (the list shows its link; an idea is never named after a link) and the action refuses a blank title with a
  reason, back on the same result.
- **The idea box** (`components/ResearchIdeaTitle.tsx`): Remix the title for the Topic is `remixTitlesAction` (videos
  only, with Topics); a refusal is shown, never a made-up title. Format is Article · Social post, and Video per channel
  only while `studioState().show`. The Topic is picked from the keyword match. `alreadyAnIdea` says when the result
  already became an idea — by `sourceVideoId` for a video; a saved source has no such column, so one made into an idea
  under a NEW title is not marked.
- **Track this channel** is `addCompetitorAction` for the ACTIVE own channel, offered only for a video whose channel is
  not tracked; it lands on that channel's Competitors page with the action's own message.
- **On a phone the pane is under the list**: a row press brings it into view once it shows that result
  (`components/ResearchResultLink.tsx` — a press only, never a new search), and "Back to the results" returns to the
  pressed row. From `lg` the pane sticks under the header with its own scrolling, `max-h` divided by `--ui-zoom`.
- **Viewers read**: the search, chips, list, facts and outward links, and "Read-only — an editor makes ideas from
  research." The search is the only form rendered for them (no Make an idea, Bookmark or Track here); every action
  keeps its own role check.
- The strip is unchanged (Overview · Intel · Bookmarks · Competitors): the mock-up's "Search | Competitors | Deep
  research" tabs were the canvas's own navigation. `toggleBookmarkAction` also revalidates `/research`. The link to
  Ideas → Topics → "Suggested from Research" (E-IDE-22) is a line under the list now.
- `lib/research-search.ts` is pure; `npm run eval:research-search` (46 checks) covers the places, the address, the
  order, the counts, the selected result and `researchReturn`.
- **Not built** (in the mock-up as illustration, with no data behind it): a live search of YouTube, the web or
  discussions for each query, with comment and upvote counts; the "over the last 48 hours" pulse (views an hour is one
  lifetime average); a channel-average tile (the ratio is stored, the average is not); an AI-suggested idea title
  (Remix remains, for videos); channels as results; bookmarking or starring a saved source from this screen (starring
  stays in the library); per-Topic groups (the Topic filter with whole-set counts replaces them).
- **Checked** on a local copy (`prisma dev`, every migration, the seed — 12 Intel channels, 96 videos, 3 strong
  outliers — and a fixture: two Topics, one tracked channel, two Shorts, two bookmarks, five saved sources with one
  untitled, an admin and a viewer, and a second workspace with no channel) at 1300, 1024 and 375 wide. Admin at 1300:
  "10 to start from" (3 outliers, 2 bookmarked, 5 sources) and one `.primary`; a row press changed `at` and the pane
  while `<main>` stayed put, and the pane stayed in view with the list scrolled 1,245 px; "leadership" and Enter gave
  15 results (12 videos, 3 sources) with chips 1 / 11 / 3 / 1; most views put the 1.2M video first and the sources
  last; Shorts only gave 4 (1 Short and the 3 sources); with the places that held them off, "Nothing in the places
  that are on. 4 in the ones turned off."; `?in=none` asked for a place to be turned on; More filters listed
  "Leadership · 15 / Wellness · 0 / no Topic matches · 0"; a seven-word search gave 64 results, 40 shown, and "Show 24
  more" listed all 64 without moving `<main>`; a search with no match offered "Search YouTube in Intel". Make an idea:
  a video as an article came back to the same search and result with the green line and "Already made into the article
  idea…", and its card was under Discovered in the Topic's lane on the board; a saved Reddit thread with a typed title
  as a social post stored the typed hook, an angle naming reddit.com, the thread's link as evidence and no
  `sourceVideoId`; an untracked channel's video as a video idea; the untitled source's box was empty, a press was
  stopped at the box, and a typed title gave "…with your title". Bookmark toggled in place (chip 1 → 2). Remix with
  the local mock writer showed the refusal and left the title. Track this channel reached `addCompetitorAction` (the
  seed's channel ids are not real, so its own "YouTube has no channel matching…" came back on the Competitors page).
  1024: two panes (349 and 524 px), the head in three lines. 375: no sideways scroll, the box and Search on one line,
  a row tap moved `<main>` from 476 to 2,574 px to the pane, and "Back to the results" returned to the row. Viewer at
  1300 and 375: the list, the facts, the two outward links and the read-only line; the search was the page's only
  form. The second workspace: two chips ("Indexed channels", "Your bookmarks"), "No competitor channels are indexed
  yet…" while nothing was indexed, then one outlier with Article and Social post only and no Track, and its article
  idea on that workspace's board. Not exercised: a Remix that succeeds and a Track that succeeds (both need a real
  provider), `LOAD_CAP` reached, the blank-title refusal itself (the box is `required`, so only a hand-made request
  reaches it), dark mode by eye (tokens only), production.

## ⚠ Competitors is one table with one Track a channel button, and the screen owns no data (2026-12-05, the "Competitors" mock-up; the owner's "proceed on all the way thru without needing interaction from me")

The third Research mock-up, built. `/channels/[id]/competitors` (`app/(app)/channels/[id]/competitors/page.tsx`, the
Research strip's Competitors tab — no new page, tab or route) is one head line (the title, what is tracked, a filter,
an order and ONE primary button, **Track a channel**: `components/CompetitorsHead.tsx`) over one table. Until now it
was a search card, a results card, a handle card and a list of cards showing two figures frozen on the day a channel
was tracked.

- **It owns no data and adds no migration.** A row is a `Competitor` joined to the `IntelChannel` of the same YouTube
  channel in the same workspace (`youtubeId`, else `intelChannelId`). Every figure is one Intel read
  (`indexIntelChannel`) or arithmetic over the uploads that read stored — `lib/competitors-list.ts`, pure, pinned by
  `scripts/competitors-eval.mts` (`npm run eval:competitors`).
- **What each column rests on.** Subscribers and Uploads a week are the Intel row's, as last read. **Average views**
  is the mean over the uploads of the channel's LAST read — the `IntelVideo` rows sharing the newest `measuredAt` that
  have a view count — and says "over N uploads"; an upload last looked at weeks ago never enters it. **Outliers, 30
  days** counts the read uploads published in the last `OUTLIER_DAYS` (30) with `outlierScore ≥ 2` and views ≥
  `OUTLIER_MIN_VIEWS`, shown "n of m" (m = the read uploads in that window). **Matches your Topic** is `matchTopic`
  over the read uploads' titles, tallied (`topTopics`), labelled a keyword match and never stored. ⚠ A read lists a
  channel's latest `INTEL_READ_UPLOADS` (8) uploads; the mock-up's "last 30 uploads" was never true, and the footnote
  quotes the constant.
- **Never an invented figure.** A channel Intel has not read shows the subscriber count stored on the day it was
  tracked, marked "when tracked", "not read yet" under its name, and a dash elsewhere. A dash carries its reason (a
  `title` and screen-reader text). A true zero stays a zero ("None of 3"). An unmeasured row sorts LAST in every order.
- **Tracking reads the channel.** `addCompetitorAction` now also runs `indexIntelChannel` on the channel it tracked.
  Tracked channels were never in Intel unless someone added them there as well, so Research's "Channels you track"
  could be empty and nothing re-read them. ⚠ Only when `youtubeConfigured` (a key and no mock: the mock must never
  store invented figures as measured ones), not again for a channel Intel already holds, and a failed read never
  undoes the tracking — the sentence says which of the two happened. `readCompetitorAction` (EDITOR; "Read its
  uploads" on a row never read, offered only with a real key) does the same for one row.
- **A refusal is named.** `findChannel` THROWS when YouTube refuses (a spent allowance is a 403): the actions catch it
  (`lookUp`) and the page catches its own search, and only the status is shown — it used to be the app's error page.
  With no key the provider answers "nothing" to everything, so that case says "no YouTube key", not "no such
  channel". Results from the mock carry a "made up, not real" line.
- **One box finds a channel.** A name or a topic is `searchChannels` (100 units, editors, only when asked, kept 24 h:
  IDE-13 stands). An exact @handle, channel link or id (`parseChannelQuery`) is `findChannel`, one lookup. The
  separate "add by exact handle" form is gone.
- **The view is the address**: `q` (the YouTube search), `f` (the list filter), `sort` (`outliers` by default, `subs`,
  `name`), `again`. Two `SoftGetForm`s, each carrying the other's fields hidden, so filtering never drops a search and
  typing in one box never sends the other.
- **Forms come back to where they were sent from.** The three actions take `back`, honoured ONLY when it is this
  channel's Competitors page (`competitorsReturn`: one path, parsed, no other origin; an old `flash`, `flashErr` or
  `again` is dropped). Without one they land on the bare page as before — Research's "Track this channel" sends none.
- **Remove offers the channel back.** `removeCompetitorAction` says what was removed (the name the table showed) and
  carries the channel's id in `again`; the page shows "… is no longer tracked" above the head with **Track it again**
  (a fresh lookup and a fresh row, not an undo) and Dismiss. The name comes from Intel's row, never from the address.
  What Intel read is kept.
- **The panel stays open** after a Track — several from one search, each result turning to "Tracked" — and opens on
  arrival when the address holds a search. It closes on Close.
- **Viewers** get the table, the filter, the order and "Its videos". No Track button, panel, search, Read or Remove,
  and `q` / `again` in the address do nothing for them. (The old page showed its handle and Remove forms to viewers;
  the actions refused them.)
- **Phones and narrow windows**: below `md` a row is a card (each `<td>` has its `data-label` — a column added needs
  one). ⚠ The headers wrap on purpose: on one line each, the table ran 203 px past its card at 1024 px and hid Actions.
- **Not built** (in the mock-up as illustration, with no data behind it): figures "over the last 30 uploads";
  uploads a week in a search result (a search returns no upload dates: a result shows subscribers and the video
  count); a true Undo of a removal (the row and its tracked-day figures are gone: Track it again makes a new one);
  filtering as you type (Enter sends it); a dash's reason on a phone beyond the row's "not read yet" (a `title` needs
  a pointer); a per-channel "re-read now" on a row already read (the Intel channel page has Re-read).
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture of five tracked channels: read
  yesterday with two outliers; read a week ago with none; read with no upload listed; never read; read with one
  undated upload and no view count) as an admin at 1300 px with the YouTube stand-in on: "5 channels tracked · 1 not
  read yet · not being re-read · last read 4 Dec 2026"; the first row 48.2K, 2.3, "15.8K over 4 uploads" (two older
  uploads read 15 days before left out of the mean), "2 of 5", 3 Dec 2026 and both Topics; "None of 3"; "None" for an
  undated upload; the never-read row "88.0K when tracked" and dashes with their reasons; the three orders with the
  unmeasured rows last; "now" in the filter left one row; a filter matching nothing gave the line and Clear the
  filter, which emptied the box. Track a channel opened the panel with the cursor in its box; "grant writing" listed
  8 stand-in channels under the "made up" line with the order still in the address; Track gave "Now tracking…", a
  sixth row, the panel still open and the search kept; an exact @handle gave "The channel at…" and one result; a
  result whose id is tracked read "Tracked" (set by the fixture: asked for an id, the stand-in invents another
  channel, so a Track there never turns its own result). Remove gave "Stopped tracking…" and the notice above the
  head; Track it again tracked it; Dismiss dropped `again`. An empty list: "0 channels tracked", the empty line, no
  filter and no table. With an invalid key in place of the stand-in: "re-read every week", Read its uploads on the
  never-read row, and pressing it gave "YouTube refused the request (HTTP 400)…" as a red line, not the error page; a
  search and an exact handle showed the same refusal inside the panel. With no key at all: "not being re-read", no
  Read button, the search said there is no YouTube key, and Track it again came back with the no-key sentence. 1024:
  no sideways scroll once the headers wrapped. 375: cards with their labels, no sideways scroll, the filter and the
  order on one line, the search button under its box. Viewer at 1300 and 375 with `?q=…&again=…` in the address: the
  table, "Its videos", the filter as the page's only form, no button. `scripts/competitors-eval.mts` 49 of 49;
  mutated, it fails: the mean over every stored upload 2, unmeasured rows first 3, no minimum views 2, no 30-day
  window 3, both guards of `competitorsReturn` removed 3 (one alone survives — the other still refuses).
  Not exercised: a Track or a Read that succeeds against the real YouTube API — so the read-on-track write into Intel
  and its "were read just now" sentence were never seen — a real search's results turning to "Tracked", Research's
  "Track this channel" after this change (the same action, no `back`), dark mode by eye (tokens only), production.

## ⚠ Deep research: the report is the page, its sources in a folding column, and the screen owns no data (2026-12-05, the "Deep research" mock-up; the owner's "proceed on all the way thru without needing interaction from me")

The fourth and last Research mock-up, built. `/channels/[id]/research` (`app/(app)/channels/[id]/research/page.tsx` — no
new page or route) is one question line over a report, with a folding column beside it. Until now it was a form card,
a grid of library cards and the open item under them, and it lit the Competitors tab.

- **It owns no data and adds no migration.** A report is a `ResearchSource` with `kind = "ai_research"`; the column is
  its `webSources`; the ideas are its own Suggested angles (`lib/report-angles.ts` `anglesFromReport`). What opens,
  what a stored list becomes, which `[n]` may link, which ideas a form may make and what the address carries are
  `lib/deep-research.ts` — pure, pinned by `scripts/deep-research-eval.mts` (`npm run eval:deep-research`). The six
  actions are the ones the page already had (`actions/research.ts`); the page and the action import the same functions,
  so the count on the button and what gets made cannot disagree.
- **It has its own tab.** `lib/stages.ts`: the Research stage carries **Deep research** while a video channel is active
  (`also: ["/channels/*/research"]`), and Competitors no longer lights on this page. The channel sub-nav's "Research"
  entry is the same page. Nothing was added to `instrumentation.ts`.
- **What opens.** `?focus=<id>` when it is an item of this channel's library — looked up BY ID, so an item past the 60
  the lists hold still opens — else `defaultFocus`: the NEWEST report, else the first item. It used to be the first
  row of a starred-first list. An id that is not this channel's falls back, never a 404.
- **ONE primary button.** While the open report still suggests an idea the channel lacks, it is **Make N ideas from
  this report** and Run deep research is a plain `.btn`; otherwise Run deep research is the primary. Never both.
- **A source keeps the number the model was given it under.** `deepResearchAction` stores `n` on every `webSources`
  entry: a web result is numbered BEFORE the http(s) filter (a dropped entry leaves a gap, it never shifts the rest),
  threads follow, posts follow those — the same numbers as the prompt's `[n]` blocks. `parseGiven` calls a list
  `numbered` only when EVERY entry has its own whole number from 1 and no two share one; otherwise every `n` is cleared,
  the rows count by position as they always did, and `citable` is empty. ⚠ A position is not a citation number:
  reports saved before 2026-12-05 stored the filtered list without numbers, so their `[n]` marks are never linked and
  the column says so. Both guards are pinned separately (mutated one at a time, each fails the eval).
- **A `[n]` becomes a link to a row on this page, and nothing else.** `linkCitations` turns a bare `[3]`, a run
  `[3][7]` or a list `[3, 7]` into a same-page markdown link to `#given-3` — only for numbers in `citable`, never
  inside a fenced block or a code span, never a markdown link, a reference or an image. `MarkdownMessage` renders an
  `href` beginning `#` as a same-page link with no `target`; nothing else about it changed (still no raw HTML).
  ⚠ That component also renders Elsie's replies: a `#…` link there is now same-page too.
- **Outside text stays text.** The report goes through `MarkdownMessage`; a saved page or file is a `<pre>`; a
  source's title is a text node; a source is a link only when it is http(s) (`parseGiven`), opened in a new tab with
  `rel="noopener noreferrer"`. This page feeds nothing from a report or a source to a prompt.
- **A block a model wrote says who wrote it**: `ProvenanceChip` from `writtenBy` on the line under the title (a mock
  reads "Mock — AI unavailable"). A report with no stamp shows none and claims nothing.
- **Never an invented figure.** The line under the title is counts of the stored list (`givenSummary`), `createdAt`
  ("finished") and `wordCount`. A report with no stored list says "no sources recorded". The depth a report was run at
  is not stored, so no page shows it.
- **Make ideas sends places, never titles.** Each open suggestion is a box `name="pick"` whose value is the angle's
  index in the report, tied to the button's form by the `form` attribute. `ideasFromReportAction` re-reads the stored
  report and makes only `pickSuggested(suggest(angles, existingTitles), picks)`; a form without `picked` (a page
  loaded before this change) makes every one not yet an idea, as before. A title the channel already has
  (case-insensitive) is "Already an idea"; a title the report lists twice is offered once. ⚠ `MakeIdeasButton` counts
  the ticked boxes itself: the form holds an input NAMED `id`, so `form.id` is that input — read `getAttribute`; and
  React resets a form's fields after its action, re-ticking every box — it recounts on the form's `reset`.
- **A run is one request, and a failure saves nothing.** A web search that throws → "The web search didn't answer (…),
  so no report was saved."; a model that didn't answer (`placeholderProblem`) → its own sentence. Both come back with
  the question in `?q=` (300 characters at most, else left out, never cut) so it is in the box again. A competitor's
  video titles that can't be listed are named at the report's foot instead of ending the run. While the form is
  pending `ResearchRunning` (`useFormStatus`) says so: no timer, no estimate.
- **The view is the address**: `focus`, `q`, `open=saved` (`deepResearchHref`). A refused link
  (`addResearchLinkAction`) comes back with the Saved fold open; a link that was read opens as the page.
- **Delete asks first** — a `<details>` with "Yes, delete it" (it deleted on one press before). Nothing closes a
  panel in the submitting click; the action's redirect replaces the page.
- **Layout.** `<main>` scrolls and the stage strip is sticky inside it: the column is `lg:sticky lg:top-6` (`top-12` until
  2026-12-08, while the strip sat 24 px down — see "The stage strip sits flush with `<main>`'s top") with a
  zoom-corrected `max-height` and scrolls inside itself; `#ask`, the column and each source row carry `scroll-mt-20`.
  A citation pressed at 1024 px or wider marks the row (`data-cited`) and does NOT move the page; narrower, the page
  goes to the row and `CitationJump` shows **Back to the text**. ⚠ The browser's Back does not restore `<main>`'s
  scroll (measured: it stayed at the sources). Rows past seven are hidden until **Show all** (a checkbox, no script);
  a cited or targeted row shows regardless.
- **Viewers read**: no form and no action row; the suggestions as a plain list; "Asking a question is for editors and
  admins." The actions keep their own `requireRole("EDITOR")`.
- **Not built** (in the mock-up as illustration, with no data behind it): the depth in a report's line and in the
  list of reports (not stored); ARTICLE / VIDEO / SOCIAL tags on the suggested ideas (they are all video ideas on the
  channel: that is what the action makes); adding a link INTO a finished report's sources (Add a link saves to the
  library beside the reports — a report's list is what the model was given, and stays that); "Read again" on a report
  (**Ask again** puts its question back in the box instead; Read again stays on files); a running or failed state
  that outlives the request (a run is one request, there is no row to show until it is saved); linked citations for
  reports saved before this change; the mock-up's inline "N ideas added" banner (the app's own flash, and a standing
  **Open the Ideas board** link once any suggestion is an idea).
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture: a numbered report of ten sources
  with markup in its text and in a source title, a `javascript:` source, four suggestions of which the channel had
  one; an unnumbered report; a mock-stamped report with no sources; a saved page; a PDF being read; a PDF that
  failed) as an admin at 1300 px: one primary button, the Deep research tab lit, the window not scrolling, the
  `<script>`, `<img onerror>` and `<b>` shown as text and nothing run; a `[9]` pressed revealed and marked row 9 with
  the page still at the same place; Show all listed ten (the `javascript:` one absent); unticking gave "Make 2
  ideas", none ticked disabled the button with its reason, one gave "Make 1 idea"; making one, then two: "1 idea
  added…" and "2 ideas added to Ideas, under Discovered.", the rows turned to "Already an idea", the primary became
  Run deep research, and the database held three `new` ideas with the report's titles and angles and no second copy
  of the one the channel had; Star; Ask again filled the box; the unnumbered report showed its note and no linked
  `[n]`; the mock report its amber chip and "no sources recorded"; the saved page as `<pre>`; the file being read
  without Read again, the failed one with it; Delete asked, then deleted and fell back to the newest report; Add a
  link refused `ftp://` with a sentence and the fold open, and read a real page and opened it; a run with the model
  unavailable, and one with a refused search key, each saved nothing, named why and returned the question; a made-up
  `?focus=` opened the default. 375 px: no sideways scroll, the column under the report, Delete's panel on screen,
  a citation went to its source and Back to the text returned to the same pixel. 1024 px: two columns, no sideways
  scroll, the column sticking under the strip. Viewer at 1300, 1024 and 375: no form, no action row, everything
  readable. `scripts/deep-research-eval.mts` 69 of 69; mutated, it fails: oldest report as the default 1, shared
  numbers accepted 1, numbers left on an unnumbered list 2, `citable` ignoring `numbered` 1, ideas the channel has
  made again 2, any `focus` in the address 1, a repeated title offered twice 3, fenced code linked 1, other schemes
  kept 1, a long question cut into the address 1, an unvouched number linked 1, any `open` value kept 1.
  Not exercised: a run that SUCCEEDS (it needs a real model) — so numbers written by a real run were never seen, only
  read from the fixture; Suggest a question producing a draft; Read again succeeding; the line shown when the lists
  reach 60 items; a viewer calling an action directly; dark mode by eye (tokens only); production.

## ⚠ The Inbox is one queue: one item open, one main button, and the screen owns no data (2026-12-06, the "Inbox" mock-up; the owner's "Build Inbox")

The first of the four section mock-ups, built. `/inbox` (`app/(app)/inbox/page.tsx`) has two tabs: **Needs you** — ONE
list of everything waiting on a person, oldest first, with one item open beside it — and **How things are**
(`?view=status`), everything that is only for reading (the pipeline strip, Coming up, What the engine did, results,
Start something, Your channels). `components/NeedsYou.tsx` (the cards) is gone; the item is `components/InboxItem.tsx`.

- **Questions finds every article that has one** (`inKind`, 2026-12-31), held and finished ones too. Those carry their questions on their own item, so the chip and every
  link to `?only=questions` showed nothing in a workspace where every question was on one of those. The chips can add up to more than All.
- ⚠ **The screen owns no data and no action of its own.** No table, no column, no migration. The queue is
  `lib/inbox.ts` `getInboxData`'s lists put in one order (`lib/inbox-queue.ts` `buildQueue`, pure;
  `npm run eval:inbox-queue`, 74 checks); every button is the action the old card had. Whatever the screen says must be
  readable from the item's own row — don't give it a state the article, post or claim page can't show.
- **The order** (`buildQueue`): what this person can decide first, then what someone with a higher role decides
  (`Lane` `others`: a post or an invitation for anyone but an admin, everything for a viewer), then what moves on by
  itself (`engine`: an article that passes every check, with no open question, while full autonomy is on). Inside a
  lane, oldest first by `since`, ties by key. A post, claim, image and invitation are dated by `createdAt`, loose
  questions by their oldest, ⚠ **a held article by `updatedAt`** — so answering a question or verifying a claim on a
  held article moves it to the end of its lane. That is the article's own date; don't "fix" it with a stored order.
- **One item per article** (audit D6, unchanged): a held article carries its open questions, and the questions of an
  article that isn't held are one item with the article's key (`article:<id>`).
- ⚠ **One number, in one unit.** The header sentence and the pill on the Needs you tab are
  `waitingOnYou(queue, behindLists(inbox), who)`: this person's stretch of the queue plus what the lists cut off of
  the kinds they decide (SHL-05's caps), and BOTH halves count items. The list's foot says what is behind
  (`behindWords`: "Behind these: 3 more articles with questions"), so the number is the list plus its foot; the
  chips and the "Waiting on you" heading count what is listed. An article counts once however many questions it
  carries. `lib/inbox.ts` `total` counts every question and is NOT the page's number any more (nothing reads it
  now) — don't put it back on the page beside a list it can't match.
- ⚠ **Questions are cut by article, never by question** (2026-12-06, seen on production the day it went live: the
  tab said 7 over a list of 3). The loader used to take the eight oldest QUESTIONS, so one article's questions could
  fall either side of the cut, and `behindLists` subtracted questions from questions while the list counted
  articles. Now `pickQuestionArticles` (pure, in `lib/inbox-queue.ts`) says whose questions are loaded: every held
  article's, and of the rest the `QUESTION_ARTICLES` (12) asked longest ago. An article set aside takes no place in
  that cut (the snoozes are read first, and its title is read apart for the Set aside list).
  `counts.questionArticles` is the true number of those others, and `behindLists` subtracts the ARTICLES listed
  that are not held. `counts.questions` still counts every question (Elsie's `next_steps` lists the first eight
  and says how many more). A new kind whose item is not its row needs the same: count what is behind in items.
- **The row of buttons stays in sight** (`[data-inbox-actions]`, `sm:sticky sm:-top-6`; 2026-12-06, seen on
  production: a real article with three questions is about 1,200 px tall, so the ONE main button had scrolled away
  by the last box). ⚠ `-top-6` is `<main>`'s `p-6`: at `top-0` the row stops 24 px below the edge and a strip of
  text shows above it. It holds because nothing between the row and `<main>` has `overflow`; a wrapper with
  `overflow-hidden`, or a scrolling box round the item, breaks it without an error. Not on a phone (the row wraps
  to two lines there), so on a phone the button still scrolls away.
- **What it remembers is in the address** (`inboxHref`): `at` the item shown, `did` the one just decided or set aside,
  `only` one kind (the chips), `view=status`. ⚠ `did` still waiting wins over `at` (`currentKey`): a press that failed
  or changed nothing shows that item again instead of moving on in silence. A press that settles the item comes back
  to `at=<next>&did=<this>` (`nextKey`: the one after it, else the first of the list); one that leaves it waiting
  (assign, a question dismissed with others open) comes back to the same item.
- ⚠ **Actions take `back` only for the Inbox's own address** (`inboxReturn`: exactly `/inbox` or `/inbox?…`, checked
  as text AND parsed — same origin, same path; `flash` / `flashErr` are stripped and set by the action, 300 characters
  at most). With it an action returns to the queue with a sentence on the app's banner (`FlashBanner`); without it
  each goes where it always went — Approvals still returns to Approvals (`reviewFlash`), the article page to the
  article. Taking it: `approveSocialPostAction` / `requestChangesSocialPostAction` (`actions/social-workflow.ts`),
  `answerFindingsAction` / `dismissFindingAction`, `verifyCitationAction` / `deleteCitationAction` /
  `advanceBlogStatusAction` / `overrideGateAction`, `approveBlogImageAction`, snooze and assign (`actions/inbox.ts`).
  A refusal is SAID from the queue (a source that isn't a web address, an article that no longer passes, an empty
  answer) — these used to return silently. The invitation's resend keeps its own `returnTo` (`actions/people.ts`).
- ⚠ **ONE main button, and its words follow the item**: Approve (a post) · Save the answer(s) and write · Verify the
  source · Approve the image · Move to final approval (a held article that passes) · Open the article (one that
  fails). Everything else on the row is a plain `.btn`.
- ⚠ **The override is never the main button and never on a key.** An admin's override of a held article is a second
  button, **Override and move it on** (**Override the checks** when the article is already at final approval), with
  its optional reason under the checks. It sets required checks aside on the record, and taking it back is on another
  page (the article's Review tab, Clear override), so it takes a deliberate click. The mock-up drew it as the main
  button; A would have fired it with no reason and no confirmation. The button was "Advance anyway" until this change
  — that name is in `check-retired-names.mts` now, and the report's sentence no longer quotes a button.
- ⚠ **Send it again has no key either**: it emails someone outside the workspace and the item stays open, so A held
  or pressed twice would mail them twice.
- **Keys press buttons** (`components/InboxKeys.tsx`): a n u j k click the control that carries `data-inbox-key`, so
  a key can do nothing its button couldn't; a viewer gets j and k. Quiet while typing, with Ctrl / Alt / Cmd, on
  auto-repeat, inside an open dialog, and while a button is busy. N opens the Not now menu and focuses its first
  choice. ⚠ **A asks first on a post** (2026-12-06, the owner's "Yes, add it"; write-up v31 had named it: A approved a
  post in ONE press, and an approval has no undo in the Inbox). The post's Approve carries `data-inbox-confirm`. The
  first A only marks it `data-asking` — its label turns into "Press A again to approve", and a polite live region
  (`data-inbox-asking-say`) says so — and a second A on the same item from `ASK_MIN_MS` (400 ms) to `ASK_MS` (6 s)
  later presses it: `secondPress`, pure in `lib/inbox-keys.ts`, checked in `inbox-queue-eval`. Any other key,
  typing, 6 s, or another item (`at`) ends the question; a second A sooner than 400 ms is not an answer (a word typed
  at the page, a bounce) and leaves the question open. A CLICK still approves in one click: the click is the
  deliberate act. The guards above still apply — don't loosen them — and a new main button whose effect leaves the
  app with no undo carries `data-inbox-confirm` too. The hint beside the chips says "(twice for a post)" to an admin
  on a post. Checked on a local copy (2026-12-06, three fixture posts, an admin): at rest the button reads "Approve A"
  only; one A turns it to "Press A again to approve" and fills the live region; 6 s puts it back; A then J moves on
  and approves nothing; "a a" typed fast only asks, and an A a second later approves (the next item, the banner);
  Escape ends it; an A typed in the note box ends it, and the next A only asks; a click approves at once; an image's
  main button carries no `data-inbox-confirm` and the hint drops "(twice for a post)". `inbox-queue-eval` 97 of 97
  (11 new; 13 mutations of `secondPress`, none survived); `assistant-eval` 33 of 33. ⚠ The pane's `type` action
  inserts text with no keydown: test "typing ends the question" with `key`, not `type`.
- **Not now** is E-SHL-03's snooze under a plainer name: a day, 3 days or a week (`snoozeChoices` — the values
  `actions/inbox.ts` takes, each shown with the day it comes back), this person's Inbox and count only. The notice
  after it carries **Bring it back** (U); **Set aside (N)** under the chips lists them all (it was "Snoozed").
  **Assign to me / Take it / Let it go** are unchanged (one person per item, everyone sees it).
- **Why it is waiting** (`InboxWhy`, beside the item): every sentence is a rule the app enforces — what Approve will
  do to a post is read from `social:autoqueue` and the post's own time, never guessed. Under it: **Also needs
  attention** (the category conditions) and **Running by itself** (the next send, one line).
- **Roles.** An editor sees posts and invitations under "Waiting on an admin" with no form; a viewer sees every item,
  no form and no Not now, and J / K. ⚠ The all-clear card shows only when the LIST is empty too: someone who can
  decide nothing still sees what waits on others, and the header sentence then names how many wait on whom.
- ⚠ **What's new is one line here** (`<WhatsNew folded />`: a `<details>` with the count and the newest change's
  name): the unfolded card — 26 entries for a long-standing member — pushed the item waiting for a decision off the
  first screen. Same entries, same Got it.
- **The item stays in sight.** From `lg` the list is its own scrolling box (`max-h` divided by `--ui-zoom`); when `at`
  changes the current row is brought into its box and `<main>` back to its top. Three columns from `xl`, two from
  `lg`; on a phone the order is item, why, list.
- **Not built** (in the mock-up as illustration, with no data or action behind them): Undo after a decision; "What
  happened to it so far"; a "Whose it is" picker (the one-person Assign button instead); "Until tomorrow 8:00 / next
  week" (the real lengths are a day, 3 days, a week); "Make another" for an image; "Skip this question" (each
  question's own Dismiss instead).
- **Checked** on a local copy (`prisma dev`, every migration, the seed, fixture items of all six kinds; an admin, an
  editor and a viewer) at 1300, 1024 and 375 wide, light and dark: J / K / A / N / U; a claim verified (a bad address
  refused with its sentence, a good one accepted) and dropped; a post approved, and sent back with a note; a question
  answered (empty refused, real saved) and dismissed; an image approved; a passing article moved to final approval;
  the override by click with a reason; an invitation sent again; set aside and brought back; Assign to me (Yours /
  Let it go shown); each chip including a kind with nothing in it; the second tab; no sideways scroll and the window
  never scrolling; the Approvals page unchanged without `back`; the empty queue. `scripts/inbox-queue-eval.mts` 74 of
  74; mutated (46 mutations), none survived. `scripts/assistant-eval.mts` 33 of 33 (Elsie's knowledge and one tool
  description changed). Not exercised: the engine lane under full autonomy (the eval only);
  Copy the join link (clipboard); Bring it back from the Set aside list (only the notice's U);
  Let it go pressed; the real model writing a passage after an answer (the local writer is the mock).
- **Looked at on production** (2026-12-06, signed in, nothing pressed that saves): CommunityForce Inc. (three
  articles with questions) and LSI Media (one held article; the override a second button with no key), both tabs,
  768 and 375 wide, no errors. Not seen there: a post, a claim, an image, an invitation (none was waiting). That
  look found the two rules above (the cut by article; the row of buttons in sight). Their fix was checked on a
  local copy with fifteen articles carrying questions: twelve listed, "3 more articles with questions" behind, the
  tab equal to the list plus its foot; a question asked two hours ago arriving with its article's older ones; set
  aside and brought back with the count following and the Set aside list naming the article; the row pinned at
  1134 and 768 wide in light and dark with the Not now menu opening over the text, and not pinned at 375.
  `inbox-queue-eval` 86 of 86; 17 more mutations, none survived. `assistant-eval` 33 of 33 (`next_steps` changed).

## ⚠ Settings is one list: each setting with its value, small ones changed in place, and the list owns no data (2026-12-06, the "Settings" mock-up; the owner's "Build Settings")

`/setup` (`app/(app)/setup/page.tsx`, the Settings Overview tab) is ONE list of 24 settings in five groups — Who can do
what · What runs by itself · When things go out · Keys and connections · This workspace — each row saying what it is
set to now, with a box that finds a setting by any word on its row (name, note, value, extra words, group). The four
question cards and the Video studio card are gone; the tabs and every page under them are unchanged.

- ⚠ **The list owns no data and no action of its own.** No table, no column, no migration. The rows are data
  (`lib/settings-list.ts`, pure: `SETTINGS`, `SETTING_GROUPS`, `valueLabel`, `resolveOptions`, `matchesSetting`,
  `attentionItems`; `npm run eval:settings-list`, 87 checks); the page reads each stored value with the same reader
  its own page uses, and every Save posts to the action that already owns that key. A new row is a `SettingDef` and,
  if it changes in place, a `form` naming an action in the page's `ACTIONS` — never a new setting key or a new writer.
- **In place** (Change → the row opens under itself → Save): Social post approval (`setRequireApprovalAction`), Full
  autonomy (`toggleFullAutonomyAction`; turning it on still asks for the word AUTONOMOUS and shows the step preview,
  `autonomyPreview`), New ideas / Drafts of approved ideas / Social posts (`setFunctionModeAction`), Publishing
  articles (the same, Off / At the time set / By itself), Articles a week and Publish day for articles
  (`saveWeeklyArticleTargetAction`), Social posts a week (`setSocialPerWeekAction`, new: 0 turns `social:autogen` off,
  1–50 turns it on with `social:autogen_weekly`), Time zone (`savePostingTimeZoneAction`, with `reanchor=on` as its own
  page sends), Video budget (`saveVideoBudgetAction`), Workspace name (`renameWorkspaceAction`, new: admin, 1–120
  characters, audited as `workspace.renamed`), Video studio (`setStudioEnabledAction`). The rest are pages opened from
  their row (`kind: "page"`); a row a person can't open says who can ("An admin opens this page.").
- ⚠ **Off / On for New ideas, Drafts and Social posts is the truth, not a simplification.** For ideation, drafting and
  social the engine treats `assisted` and `auto` alike (`unattended()` in `lib/blog-autopilot.ts`), so the list offers
  two choices. On writes back the stored value when it is already assisted or auto (`ON_MODE`, `resolveOptions`), so
  saving On never quietly changes a mode nobody touched. Publishing keeps three: they differ.
- ⚠ **Saving returns to the list only on the list's own word.** The forms send `back=/setup`, `row` and `was`;
  `settingsDoneUrl` takes `back` only when it is exactly `/setup` (`settingsReturn`), `row` only when it is a known
  id, `was` cut to 200 characters. Done → `/setup?ok=…&changed=<row>&was=<previous>`; refused →
  `/setup?err=…&open=<row>`, the row reopened with the refusal inside it and scrolled into view. Without `back` every
  action goes where it always went (its own page, its own banner). `saveWeeklyArticleTargetAction` now leaves a field
  the form didn't send unchanged (`formData.has`): the list sends the target or the day, never both.
- **The notice and Undo.** After a change the top of the list says "<Setting> is now: <value>." (`changedNotice`, the
  value read back from storage, not from the address), the action's own sentence under it unless it only repeats the
  value (`noticeDetail`), the row marked "Changed just now", and **Undo**: the same action, posted with `was`. No Undo
  when there is nothing to put back (the same value, a time zone that was blank) or after full autonomy was turned
  OFF — turning it back on needs the typed word, so the notice says so instead.
- **Needs attention** (above the list, hidden while searching; `attentionItems`): your own sign-in with a password
  alone, the connections the daily work needs that aren't working, background jobs that gave up in the last 7 days
  (admins), a token budget at or past 100 % (admins), no video price for the video model while the studio is shown
  (the platform operator — the price is theirs, a workspace sets only its budget). Each has the button that fixes it,
  shown only when this person can open its page.
- **One Pause everything button** (admins; `toggleGlobalPauseAction` with `back=/setup`): it turns into Resume
  everything. The list draws no paused banner of its own — the shell's line under the header says it on every page.
- **Roles.** An editor or a viewer sees the same list with no Change buttons and no Pause; `actions` is `{}` for them
  and every action keeps its own role check.
- ⚠ **Every Settings page stays at the foot** (`data-settings-index`, built from `stageEntries` like the strip) — it is
  one of the four ways to find a page named in "The strip groups its tabs"; don't drop it from a redesign again.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture job that gave up and an API token; an
  admin who is the operator, an editor and a viewer) at the pane's width (1024) and 375 wide, light and dark: approval changed and
  undone; publish day changed with the article target untouched; articles a week 3 with the day kept; full autonomy on
  (the word, the preview) and Undo restoring the steps; a bad time zone refused inside its reopened row, Europe/London
  saved; social posts a week 4; the workspace name changed (the header switcher with it) and undone; a video budget of
  600 seconds and Undo back to none; Pause everything and Resume; search ("video" → 2 rows, a word matching nothing →
  "Nothing matches"); the editor and viewer views read-only, the columns lined up with no button on a row; no console
  errors. `settings-list-eval` 87 of 87; 19 mutations, none survived. Not exercised: Video studio changed (not
  pressed); a token budget past 100 %; a held workspace.

## ⚠ Measure is one summary: six figures, one chart, what worked and what is slipping, and the page owns no data (2026-12-06, the "Measure" mock-up; the owner's "Build Measure")

`/measure` (`app/(app)/measure/page.tsx`, the Summary tab of Measure's Overview group) is ONE page: the period and its
words, six figures (search impressions, search clicks, key events, social engagement, followers, video views — each against
the period before, followers against the period's start), one chart of the figure picked, a table of **what worked and what is slipping**, and beside it the goals, the
channels and the notes. The channel cards, the Losing clicks list, the weekly chart and the page's own range picker are
gone; every tab and page under Measure is unchanged.

- ⚠ **The page owns no data.** No table, no column, no migration. The model is `lib/measure-summary.ts` (pure:
  figures, chips, the chart plan and bars, the rows, goal words, channel rows, the address; `npm run eval:measure-summary`,
  123 checks); the reads are `lib/measure-data.ts`, each the way a Measure tab already reads it — search snapshots summed
  over a window (`within(range)`), a post's engagement as each leg's LATEST pullback (never summed across snapshots),
  YouTube from the stored audit only (`cachedYoutubeAudit`, never live). The figures come from `channelOverview`, so
  the Summary can't disagree with the tabs under it.
- **The view is the address** (`parseView` / `measureHref`): `show` (the figure the chart draws; with none picked the page
  opens on search clicks, else on the first figure that was measured, `openingMetric`, and leaves the address alone),
  `only` (the table's chip), `more` (a row's open title box), `goals=change`, `made` (the notice), plus the range's
  own params. `measureHref` drops defaults, keeps the range, and **leaves `made` behind** — the notice is said once.
- **One period for all of Measure** (unchanged rule, `lib/measure-range.ts`): four preset buttons (7 days, 28 days,
  90 days, 12 months) and **Other dates** (from/to, "Show these days"), all posting to `setMeasureRangeAction`. The line
  under the title says what is shown: "28 days to Sun 6 Dec, against the 28 days before. A dash means not measured,
  never zero." (`rangeLine`).
- **Figures and chips** (`changeChip`, `ratioChip`): "▲ 14%" / "▼ 6%" against the period before, grey under 5 %
  (`SMALL_CHANGE_PCT`); ten times the figure before or more is a multiple, "▲ 210×" (`MULTIPLE_FROM`; production's
  3 → 631 impressions read "▲ 20,933%"); "No change"; "▲ from 0"; unmeasured now is "Not measured" with its reason,
  unmeasured before is "No earlier figure" — never a percentage against a dash. A post or a video, whose numbers have no
  "before", is against the median of the period ("2.1× median"; coloured at ≥ 1.5× and ≤ 0.5×). ⚠ **A median of 0 is
  said, "Median post: 0" / "Median video: 0"** — on production most of LSI Media's posts earned nothing and every row
  showed a bare dash.
- **The chart** (`chartPlan`, `barsFor`): weekly bars up to 120 days, four-week bars beyond (a 12-month period is 13
  equal bars), never fewer than 12 bars nor more than 26, so a short period still shows what came before it. Each
  series ends where its data does (`seriesEnd`: search at the day after its latest reading). An **unmeasured bar is
  empty with a dash over it, a measured zero a 2 px line**, and the chart says how many bars measured nothing. The
  period's bars are darker, the latest is the accent. A letter over a bar marks what happened in it — **P** published,
  **S** social sends, **A** automation changed, **N** a note (`lettersFor`, from `marksFor` — the same placement as
  every chart, "Charts mark what happened"), and `ChartMarkList` repeats them as text under it.
- **What worked, and what is slipping** (`buildRows`, `#what-worked`): the best 8 articles by clicks, posts by
  engagement and videos by views in the period (nothing measured, nothing listed), then every slipping article, ONCE,
  with the numbers that make it slipping ("28 days to 4 Dec, against 243 in the 28 before"). Chips All · Articles ·
  Social · Video · Slipping with counts; the table downloads as a spreadsheet (`data-csv="measure-results"`) and
  becomes cards on a phone. Slipping is `decayingPosts` unchanged (fixed 28-day windows, 30 %, the footnote says so).
- **The next step on a row** (editors; a viewer sees none): **More like this** on an article or a post opens a title
  box under the row (`more=<row>`); **Make the idea** posts `makeMoreLikeThisAction` — it reads the row, **measures
  again** for the range in `back` (or the saved one), refuses an empty title or one an idea already has (case
  ignored) with the box kept open, and makes a Discovered article idea (title, angle, keyword, Topic) or social idea
  (hook, angle, Topic), source manual, audited `ideas.more_like_this` ("Made from Measure → More like this" in its
  history). Its angle is the numbers it measured (`moreLikeAngle`, at most 300 characters). A slipping article gets
  **Make a refresh idea** (`makeDecayRefreshIdeaAction`, unchanged and measuring again), then links to its idea;
  protected and unlinked articles say why there is no button. Videos link to the YouTube audit.
- ⚠ **Actions take `back` only for this page** (`measureReturn`): exactly `/measure` or `/measure?…`; it strips
  ok / err / made / more / goals, sets `made` only as `article:|social:|refresh:<id>`, `more` only as a row key, a hash
  only `#[a-z-]`. Goals, notes, refresh and More like this all use it; without `back` each goes where it always went.
  The notice ("An idea like "…" is in Ideas, under Discovered. It carries these numbers as its reason.") has **Open
  Ideas** (the idea's page) and **Dismiss**.
- **Goals** (`lib/goals.ts` unchanged; `goalLine`): a count says "1 of 4 so far this month, with 25 days left.", a
  flow says where the rate leads — "370 so far this month. At this rate about 1,900 by the 31st." — or that it is too
  early; met says "Met"; nothing yet is "Nothing measured since 1 Dec yet." Admins press Change (`goals=change`), the
  form saves through `saveGoalsAction` with `back`. The title follows the periods ("Goals for December", "Goals this
  week", "Goals").
- **By channel** (`channelRows`): Website first, then each network by engagement (connected networks with nothing
  measured say so), "YouTube channel" last; every dash has its reason. The YouTube account posts go out through (a
  network, slug `youtube`) is named **"YouTube posts"**, so it never reads as the channel listed twice. Under it the production line ("Made in this
  period: …").
- **Notes on the chart** (`#chart-notes`): the notes from the chart's first bar to now, read directly — a note on a day
  the series hasn't reached yet (search trails by two days) is listed and says "Not on the chart yet". Editors add one
  (text and a day, `addChartNoteAction` with `back`).
- ⚠ **ONE primary button**: Create a report (editors, → `/reports#new-report`) or Open Reports (viewers). Make the
  idea, Save goals and Add are plain buttons.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture of six articles with five months of
  daily readings and a nine-day gap, two slipping and one of them protected, six posts on two networks, three connected
  networks, two goals and a note; an admin who is the operator, an editor and a viewer) at 1440 and 375 wide, light and
  dark: Search clicks, Social engagement and Video views on the chart (views empty with its reason); chips 10 · 6 · 4 ·
  0 · 2; More like this for an article (as the admin) and for a post (as the editor), the notice and both ideas' angles
  and histories; Make a refresh idea and the row turning into its link; goals changed (8 social posts a week); a note
  for today listed as not on the chart yet; 12 months (13 four-week bars, 7 unmeasured) and Other dates (1–31 Oct); the
  viewer with no row buttons, no Change and no note form, even with `more=` and `goals=change` typed into the address;
  nothing wider than a 375 phone, the table as cards; every text pair ≥ 4.5:1 in dark; no console or server errors.
  `measure-summary-eval` 123 of 123; 31 mutations, none survived. Not exercised: a connected YouTube channel's views
  (no audit stored locally); a workspace with no search connection (the empty chart's Connect analytics button).

## ⚠ Brand is one page with one Save: seven groups, two previews, and the page writes only what changed (2026-12-06, the "Brand" mock-up; the owner's "Build Brand")

`/brand` (`app/(app)/brand/page.tsx` reads the rows; `components/BrandEditor.tsx` keeps the draft) is ONE page: seven
groups, each a header with a one-line summary and **In place** / **Missing**, opened one at a time; ONE **Save
changes** for the whole page; beside them the post picture and **What the writer is told**; under them **Kept
elsewhere, used here** and the customer brief fold. The identity form, the post-images form and the brand-context
card with their own buttons are gone (`saveBrandIdentityAction`, `savePostImageSettingsAction`, `saveOrgProfileAction`,
`BrandContextSection` and `actions/brand-context.ts` deleted).

- **The groups** (`BRAND_GROUPS` in `lib/brand-summary.ts`, the one list — key, title, anchor, "Still missing" words,
  admin-only): Colours and type `#identity` · Logo and footer `#logo` · Post images `#post-images` · Company `#company` ·
  What makes us different `#different` · Products and services `#products` · Documents the writing draws on
  `#documents`. `groupForHash` maps each anchor, each key and the old `#context` (→ differences); the page opens the
  group and scrolls to it, also on `hashchange`; `#customers` opens the brief fold. The open group is written to the
  address (`replaceState`). "N of 7 in place" and **Still missing** come from `groupCards` / `readiness`: colours in
  place with a primary colour (a half-typed one is named, "“#12” is not a colour yet", never called missing), logo with
  a logo the frame can use on file, post images always, company with a description, the two lists with an entry,
  documents with one ready and in use.
- ⚠ **The page owns no data.** No table, no column, no migration: kit, org profile, facts, documents and the five
  post-image settings are the rows they were. Every rule is in the pure `lib/brand-summary.ts` (`npm run
  eval:brand-summary`, 145 checks); the server's one writer is `lib/brand-save.ts` `applyBrandSave`, called by
  `saveBrandAction` (`actions/brand-hub.ts`, EDITOR and up).
- ⚠ **Save posts only what changed** (`brandChanges` → the count beside Save, `saveLine`; `savePayload` → the JSON
  posted): a field is sent only when it differs (colours compared case-blind, the description's HTML with spaces
  folded), a list only when an entry was added, edited, removed or moved — then whole, in order, with the removed
  ids — and documents as operations (use / stop using / remove / read again) plus at most one new document. So a page
  left open never puts back what someone else changed since; an entry someone else added meanwhile stays, after the
  list. `parseBrandSave` re-checks everything on the server (colour, handle and website rules, lengths cut to
  `BRAND_FIELDS` / `FACT_LIMITS`, at most 60 entries, no empty title, no duplicate id, a list's removed ids never also
  listed, a removed document carries no other operation, a new document has a file or text) and keys each entry
  `{id, subject, title, detail}` (a difference has no subject).
- ⚠ **Who**: an admin changes every group; an editor changes Company only; a viewer reads it all ("Admins and editors
  change Brand. You can read it all.", no Save, no inputs). `refusedFor` reads the groups from what the payload
  CARRIES (`saveGroups`), never from a list the browser sends, and an editor's save that touches an admin's group is
  **refused whole** — "Only an admin can change …. Your other changes were not saved either." — nothing written.
- **Checked before anything is written** (`applyBrandSave`): every fact id still exists for its kind and every
  document named still exists (otherwise "Someone changed Brand while you were editing. Reload…", the typing kept on
  screen; a document already gone counts as removed), Try again only for an uploaded file, a new file present, within
  `BRAND_DOC_MAX_BYTES` and of a readable format. Then ONE transaction (kit upsert, org upsert, facts deleted / updated /
  created with positions 1..n, documents updated / deleted, the new document created), then the settings, then the
  `brand.extractdoc` jobs (a PDF, and every Try again), then the audit rows `brand.saved` (groups, fields, list sizes,
  document operations) and `brand.document_added`. ⚠ The description is sanitised and its plain text derived on the
  server (`sanitizeRichHtml` → `richTextToPlainText`), never taken from the browser; colours are stored lower case; a
  handle and a website go through `cleanHandle` / `websiteLabel` as before; icons are written only when changed
  ("false" explicitly — absent means shown).
- **Problems are said in their group, after Save**: `draftProblems` (only for values that changed, so an old bad value
  never blocks an unrelated save) — a colour that isn't # and six, a handle or website the frame can't use, an entry
  with no words, more than 60, a file over the limit — opens the group and posts nothing. A server refusal opens its
  group too (`state.group`, set while rendering). The next edit clears what was said.
- ⚠ **React resets a form after its action returns**, which would drop a chosen file, so Save builds the `FormData`
  itself and dispatches `formAction` inside `startTransition`; the form's own submit is prevented. The file input is
  `name="docFile"`; it is removed from the post when no file is staged. Leaving with unsaved changes asks first
  (`beforeunload`). A save redirects to `/brand?ok=…#<first group saved>` (`warn=` when a stored file had no readable
  text); the page is keyed on a hash of what was saved, so the editor remounts on the new state; Dismiss drops the
  notice from the address.
- ⚠ **What the writer is told is the prompt, byte for byte.** `brandContextBlock` (`lib/motifs.ts`) now only reads the
  rows and returns `renderBrandContext` (`lib/brand-context-text.ts`, pure: tone cut to 1500, the "What makes this
  company different" and "Products and services" sections, documents evenly budgeted from 6000 with "(excerpt)"), and
  the drafter's company line is `articleCompanyLine` there too (`blog-autopilot.ts`). The page renders the same two
  functions over the draft (`writerBrief`, `promptFacts` interleaved by position and capped at 60, `promptDocs` in use,
  ready and capped at 10 — a pasted new document counts, an uploaded one only once saved and read), so what the page
  shows can't drift from what is sent; the eval keeps a frozen copy of the old function's output to prove the move
  changed no words. "Not told yet" names what is missing (no description: the industry and audience aren't sent
  either). Verified on a local copy: 4133 characters, the same sha256 as the real prompt text.
- **The post picture is the real frame** (`frameSampleHref` → `/api/social/frame-sample`): the page's unsaved primary,
  second and accent colours, handle, website and icons ride the query and replace the stored values BEFORE the frame's
  own fallbacks (`frameDetails(workspaceId, overrides)` in `lib/social/post-image.ts`), so a blank one shows what the
  frame falls back to; a half-typed colour, handle or website sends the saved one, so the sample never flickers; "No
  frame" asks for `bare=1` (the stand-in alone). `private, no-store`, members only, nothing generated, spent or stored;
  debounced 450 ms. The heading font isn't on it (the frame sets Liberation Sans) and the page says so.
- **Kept elsewhere, used here** (`keptRows`): Tone and motifs (`/blog/brand`, "Open Tone & motifs"), Topics (`#topics`,
  Ideas → Topics), Experts and personas, Keywords (phrases in groups), Social accounts (Settings → Connections), the
  app's colour and logo (Settings → Workspace) — each counted, linked only when this person can open it (`canFollow`,
  else "An admin changes this"). One editor per field holds: the app's logo upload and accent stay in Settings →
  Workspace; tone, Motifs and image sizes stay in Tone & motifs.
- ⚠ **ONE primary button**: Save changes (`data-brand-primary`). Every other button on the page is plain.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture with a kit, an org profile, three
  differences and a product, three documents — in use, not used, failed — tone guardrails, an expert and a persona, a
  footer frame; admin, editor and viewer) at 1440 and 375 wide, light and dark: the summaries and "6 of 7 in place";
  saves checked in the database — a colour, list entries and their positions, a document toggled, removed, re-read and
  pasted, a .txt uploaded and read on save, the rich description sanitised with its plain text, the frame settings,
  untouched icons not written, the audit row; a bad colour and handle stopped before posting; the editor saving
  Company with the other six groups read-only and the two admin rows unlinked; the viewer with no Save and no input;
  `#company`, `#post-images`, `#context` and `#customers`; nothing wider than a 375 phone (the Add a document box needed
  `min-w-0`); every text pair ≥ 4.5:1 in light and dark. `brand-summary-eval` 145 of 145; 50 mutations — the one that survived (an unsaved file counted as a document the
  writer has, which hid "Anything from its documents") is caught by a check added for it. Not exercised: a
  PDF read by the job (handlers aren't registered with `AUTOPILOT=off` locally; production registers them at boot, the
  same path as before), and a real logo on the frame (none in the fixture).

## ⚠ Channels: one list, and a channel is one page with one Save (2026-12-07, the "Channels" and "One channel" mock-ups; the owner's "Build Channels")

`/channels` is ONE list of the workspace's finished channels; `/channels/[id]` is ONE page for what a channel's
scripts draw on, in seven groups with ONE **Save changes**, and beside them, word for word, what the script writer is
told. The grid of cards with six coloured shortcuts, the channel's eleven-tab sub-nav (`ChannelSubNav`, deleted), the
Home, Memory and Settings tabs, the audience page's section forms and the Submissions page's form are gone
(`actions/channel-settings.ts`, `actions/memory.ts`, `updateAudienceSectionAction`, `saveSubmitFormAction`,
`updateThumbnailConfigAction`, `setBusinessChannelAction` deleted). `/channels/[id]/memory` and `/settings` redirect
to `#memory` and `#settings`.

- **The list** (`app/(app)/channels/page.tsx`): a channel with `differentiation` set, oldest first — initials, name,
  **In use** on the active one, `channelLine` (the @handle, else the style, then the language), **"N of 4 in place"**
  and a **Missing** button per part that isn't (`partHref` → the group), its ideas and scripts, **Use this channel**
  (`setActiveChannelAction` → `/channels?flash=…`; the app-wide FlashBanner says it) and **Open**. ONE primary button:
  **New channel** (`data-channels-primary`), only for who may start one (`mayCreateChannels`). Unfinished channels
  (`draftChannels`) fold at the foot, `<details id="unfinished">`: Resume (`resumeHref`), **Let it go** for an empty
  one (`LetDraftGo`, asks once in place; `discardDraftChannelAction` checks again), and an admin's "Clear N older than
  7 days"; both take `back=/channels` (`draftsBack` follows it only for exactly that).
- **The four parts** (`PARTS`, `partsInPlace` in `lib/channel-summary.ts` — the list and the page read the same
  function): what it is about (a niche), voice (the default profile trained, or saved before 27 Jul with no record of
  how — `voiceStatus` "unrecorded" can't be judged, so it isn't called missing; untrained, placeholder text or no
  profile is missing), audience (at least one question of the channel's own AND one section that is written and not
  the generic placeholder), memory (at least one fact). Four, not the mock-up's five: style is a choice, not a gap.
  ⚠ The setup's generic sentences are a placeholder with or without the flag (older rows lack it), and its five
  starter questions count as none (`sectionOf(raw, key)`, `ownQuestions`, both from `lib/audience-baseline.ts`).
  ⚠ Older rows hold fields instead of `{summary}` (the demo seed, early channels): `sectionOf` shows them as plain
  words, and they are written back as `{summary}` only when someone edits that section.
- **The groups** (`CHANNEL_GROUPS`, the one list): About the channel `#about` · Voice `#voice` · Audience `#audience` ·
  Memory `#memory` · Scripts start from `#defaults` · Thumbnails `#thumbnails` · Suggestions from viewers `#suggestions`
  (admin). `groupForHash` maps each anchor, each key and the old tabs' names (`#settings`/`#details` → about,
  `#submissions` → suggestions, `#templates` → defaults); one group open at a time, written to the address.
- ⚠ **The page owns no data.** No table, no column, no migration. Every rule is in the pure `lib/channel-summary.ts`
  (`npm run eval:channel-summary`, 158 checks); the server's one writer is `lib/channel-save.ts` `applyChannelSave`,
  called by `saveChannelAction` (`actions/channel-page.ts`, EDITOR and up).
- ⚠ **Save posts only what changed** (`channelChanges` → the count beside Save; `savePayload` → the JSON posted): a
  field only when it differs (trimmed; the form address case-blind; a monthly limit of 0 and blank are the same), the
  questions whole when they changed (order counts: the writer is given the first five), memory as facts to add and
  ids to remove. `parseChannelSave` re-checks the shape and every limit on the server.
- ⚠ **"What sets it apart" can't be emptied** (`APART_PROBLEM`, on the page and again on the server): a channel
  without it is an unfinished draft, and the old Settings form turned a finished channel into one when the box was
  cleared.
- ⚠ **Who**: an editor changes six groups; Suggestions from viewers is an admin's. `refusedFor` reads the groups from
  what the payload CARRIES, and an editor's save that touches the admin's group is refused whole. A viewer reads the
  page with no Save and no inputs.
- **Checked before anything is written** (`applyChannelSave`): the channel is in the workspace, the voice profile is
  this channel's, the template is this channel's or shared, the model can write here (`modelChoiceProblem`), the new
  address is free. Then ONE transaction (the channel's fields — `thumbnailConfig` merged, so keys written elsewhere
  stay —, the default voice, the audience, memory), so a save that fails part-way leaves the channel as it was; then a
  version of the audience ("Edited on the channel page", restorable on the audience page) and, when the suggestions
  form changed, the audit row `channel.suggestions_form`. An edited audience section is stored as the person's words,
  so it stops being the placeholder.
- **Problems are said in their group, after Save** (`draftProblems`, only for values that changed — an old bad form
  address never blocks an unrelated save): a name under two letters, an empty "sets it apart", a narration voice that
  is a name not an ElevenLabs ID (`looksLikeVoiceId`, `lib/voice-id.ts`), a logo that isn't an https address, a limit
  that isn't whole, a bad address (`slugProblem`, `lib/submit-slug.ts`), any text over its limit (`LIMITS`). Save is
  dispatched in `startTransition` (React resets a `<form action>`); leaving with unsaved changes asks first; a save
  redirects to `/channels/[id]?ok=…#<first group saved>` and the editor remounts on the saved state.
- ⚠ **What the script writer is told is the prompt, word for word**: `writerBrief` calls `systemForOutline` (the
  function the script run and the Outline button call) with the draft as it would be saved; "Not told yet" names what
  is missing, "Cut short" when there are more than five questions or the voice is over 600 characters.
- ⚠ **The voice is told in plain words, the same on every path** (`lib/voice-brief.ts`, `npm run eval:voice-brief`,
  2026-12-07, the owner's "Both, full stop first" after the look at production): `voiceForWriter` turns a stored
  profile into the description first (`summary`, markdown marks gone; a description the model wrote as JSON read as
  settings), the person's latest refine instruction (`_lastInstruction`), whose voice it borrows, then the settings
  as "Delivery: cadence: measured; pacing: varied." — the setup's starting settings (`BASELINE_VOICE`, which
  onboarding writes) left out once there is a description, other `_` scratch, `source`, `note` and the niche never
  told. `pickWriterVoice` picks the script's own voice, else the channel's default — the full run (`agent.ts`), the
  stream route, the builder and the canvas all call both, and the Channels panel shows `voiceForWriter` too. Each step
  is told at most `VOICE_CHARS` (outline 600, script 1,000), ending at a sentence (`endAtSentence`). ⚠ Before this,
  every path pasted the stored JSON: a trained profile stores the starting settings FIRST and the description last,
  so every outline on a trained channel was told the same invented settings and never its description (production,
  CommunityForce: 7,213 characters, the settings exactly the starting ones); the full run, the stream and the builder
  also ignored a script's own voice. Educian still carries the first refine's `_lastInstruction` and `_refined`
  (until 2026-11-03 a refine stored the model's answer without applying it): the instruction is told, `_refined`,
  a cut-off answer, is not. Checked: 31 checks on the shapes live rows have, 22 deliberate breaks all caught.
- ⚠ **Memory reaches every script path**: the full run (`lib/jobs/agent.ts`), the stream route
  (`api/scripts/[id]/generate`) and the section builder load `memory` and pass it to `systemForOutline` /
  `systemForScript` — before 2026-12-07 only the Outline button did, so a fact on the Memory tab never reached a run.
- **Relink** stays its own button in About the channel (`relinkYoutubeAction`, **Link and retrain**), disabled while
  the page has unsaved changes; it returns to `#about` with what happened.
- ⚠ **The retrain writes the channel's DEFAULT voice profile, and only a trained answer replaces it**
  (`lib/voice-retrain.ts`, pure, checked by `npm run eval:voice-brief`; the job is `onboarding.voice`; 2026-12-07, the
  owner's "continue" on the two older Channels problems). `retrainTarget`: the channel's default profile, whatever its
  id; only a channel with NO default gets the job's own row (`voice-<channel>-default`, `firstProfileId`), made the
  default — never a second default. A profile that exists is written only by a trained answer (`retrainedData`: the
  trained content, the profile's `_` working notes kept), with two versions kept — "As it was" and "Retrained from the
  linked YouTube channel", by the person who pressed it (`by` in the job's payload) — restorable on the voice page. A
  retrain that can't train (no AI provider answered, the mock answered, fewer than three videos with text, the channel
  unreadable, the call failed) leaves a trained profile, or one with no `source`, exactly as it was; a profile that was
  never trained takes only the new reason (`failedRetrainData`: its `source`, so the page says why now). Only a NEW
  channel gets the starting settings (`BASELINE_VOICE`) written before training, so its page completes. ⚠ Before
  this, the job wrote the starting settings over its own row first, then marked that row the default without
  unmarking the profile a person had made the default: a relinked channel could end with two defaults, and a failed
  retrain left the starting settings with no version to go back to. Checked: the real job on a throwaway database
  with a stand-in model and the mock YouTube, 20 checks (a chosen default retrained in place, its notes kept, two
  versions with who; a refusing model leaving it untouched; a new channel, trained and not; an untrained profile's
  reason updated, a hand edit kept; a channel whose default was deleted) — 11 of them fail on the old job; 23
  deliberate breaks of the rules, all caught.
- ⚠ **The channel in use is never an unfinished one** (`pickActiveChannel`, `lib/channel-summary.ts`, checked by
  `eval:channel-summary`; `getActiveChannel` and Research both call it): the picked channel (the cookie) when it is
  finished, else the oldest finished channel, else none. Before 2026-12-07, with no cookie (or a cookie naming a
  draft) the oldest channel was used even while it was a draft, so a half-set-up channel became the one Scripts,
  Thumbnails, Video, Brand and Elsie worked on. With channels but none finished, `/scripts` and `/thumbnails` say
  "Your channel isn't finished yet" and link `/channels#unfinished`, and the Channels list opens its Unfinished
  channels fold by itself when nothing is finished ("No finished channels yet."). Checked on a local copy: an older
  draft and a newer finished channel → `/scripts` opens the finished one; a workspace with only a draft → both pages
  say so, the link opens the fold with Resume; Research loads.
- **The voice and audience tools stay on their pages** (train, refine, borrow; redraft from YouTube, photo, versions):
  they write at once and keep versions, so the page links to them rather than staging their drafts behind Save.
  Templates and the suggestions queue stay pages too, counted under **Made for this channel, kept elsewhere**.
- **Header** (`ChannelChrome`): "All channels" and the channel's name, with the channel picker on the right; the picker
  lists finished channels (and the current one). On stage-owned pages (competitors, research, scripts, an idea) the
  stage strip owns the page and the old compact header shows instead.
- ⚠ **ONE primary button** on each page: New channel on the list, Save changes on a channel (`data-channel-primary`).
- **Delete** is an admin's fold at the foot of a channel's page (`data-channel-delete`, `DeleteButton`, typed name,
  `returnTo="/channels"`).
- **Checked** (2026-12-07, a local copy with a fixture: one channel with everything in place, one with an untrained
  voice and the setup's placeholder audience, an unfinished draft, and the demo seed's older audience shape; as admin,
  editor and viewer): the list's "N of 4" and Missing buttons, Use this channel, Let it go → Discard it; the old
  `/memory` link opening `#memory`; Forget and Put it back; the writer panel following the draft; a save of 3 changes
  and one of 6 read back from the database (only those fields, `thumbnailConfig` merged, the new address, the default
  voice, the questions, two audience versions, the audit row); an empty "sets it apart" and a voice name refused in
  their groups with nothing posted; an editor (no delete, Suggestions read-only) and a viewer (no Save, no inputs);
  the placeholder hints going as a section is edited, and the audience turning In place on a question of its own; the
  older shape shown as plain words; every group 375 px wide with nothing wider; dark mode. `eval:channel-summary` 158
  of 158; 24 mutations of the rules, the one survivor (a long "sets it apart") caught by checks added since. Not
  exercised: Link and retrain against real YouTube, and the AI tools with a real model.

## ⚠ Help is one search with the answer beside it; the owner's guide is one part at a time (2026-12-07, the "Help" and "The owner's guide" mock-ups; the owner's "Build Help")

`/help` is ONE search over every answer in `lib/help.ts`, the answers found listed by topic, ONE answer open beside
the list, and **Ask Elsie** the one main button. `/help/guide` is the owner's guide: its nine parts listed on the left,
ONE part on screen. Both pages are headed by the same three tabs: Help · Owner's guide · What's new
(`/help?cat=whats-new`). Gone: the page that listed every answer as cards under tag filters, the role quick starts as
four cards, the theme switch and the shortcut table, and the guide's one long page of nine cards. `faqAnchor`
(HelpClient) became `answerId` (`lib/help-search.ts`).

- ⚠ **The view is the address** (`lib/help-search.ts`, pure; `npm run eval:help`, 107 checks): `?q=` the search as
  typed (cut to 100), `?cat=` a topic, `?a=` the open answer. `readHelpParams` drops a topic or an answer that
  doesn't exist; `helpHref` writes only what differs from plain `/help`, always in the order q, cat, a. Typing
  REPLACES the address (no history entry per letter); opening an answer, a topic or a tab PUSHES one, so Back undoes
  a step, and `popstate` reads the address again. The client keeps its own state and is keyed by the params the
  server read, so a real navigation (a link, Ctrl+K) remounts it on the new address. Next 16 integrates
  `window.history.pushState` / `replaceState` with its router; never `router.push` per keystroke.
- ⚠ **An answer's id is the old page's anchor** (`answerId`: `faq-<topic>-<the question slugged, cut at 48>`), so a
  saved `/help#faq-…` link opens its answer and is rewritten to `?a=`; two questions that start the same get -2, -3
  (`answersOf`). ⚠ Rewording a question changes its id and breaks every link to it: change the answer, not the
  question, unless the question itself was wrong. ⚠ So does moving an answer to another topic. Moving one is allowed,
  but its entry must list the topic it left in `movedFrom`: `formerIds` keeps the old id opening it, and the page
  redirects an old `?a=` to the new address. In 2026-12-07's look at production, two approval answers were filed under
  topics that didn't fit (the social approval workflow under Videos, the client approval link under Reports). Both
  were moved to Social & scheduling that way.
- **The search**: every word must appear in the question, the answer or the tags (`matches`, each word looked for
  on its own, so `**` and backticks can't hide one), in any order and with any ending (`stemOf`: "approve" finds "approval"; the ending comes off only when
  four letters or more remain). The order is `fit`: the whole search as a phrase in the question first (100), then
  each of its words in the question (10), then in the tags (1); one-letter words count for nothing except inside
  the phrase ("a post" prefers "approve a post"), and equal fits keep `lib/help.ts`'s order. Topics follow their best answer, and ⚠ What's new's change notes come after every answer (`notesLast`; Ctrl+K sorts
  with it too). A note's title names the feature it changed ("Approvals is a Social posts tab"), so it fits a search
  as well as the answer that explains the feature. On production, notes were listed second. The heading's "N answers about Publisher" leaves out What's new's change notes. Before this, "approve a post" found nothing, because
  the old page matched the search as one string.
- **What's new is a tab, not a topic** (`WHATS_NEW_TOPIC`): it isn't among the topics to browse, and its tab opens
  `?cat=whats-new` under its own heading. Topics with no answers aren't listed.
- **The open answer** stays open whatever the list shows. **Copy a link to it** copies `answerHref(id)` and says when
  the clipboard refused. Its links follow the role (`canFollow`; else "Label: an editor or admin can do this",
  `whoCanFix`). **Not quite it? Ask Elsie about this** sits under it. With nothing open, **Start here** shows: six
  steps, a quick start per role (chips, local state), two tips and a link to the owner's guide.
- ⚠ **Ask Elsie never sends** (`assistant:draft`, `components/AssistantDock.tsx`): it opens her pane with words in her
  box and the cursor at their end. The words (`askElsieText`) are the open answer's question
  ("About the help answer “…”: "), else the search as typed, else none. `assistant:ask` sends a message, and Help never
  uses it. `components/AskElsieButton.tsx` fires the same event from server pages (the guide).
- **Ctrl+K** lists Help hits from the same answers (`answersOf(HELP_CATEGORIES)` in `lib/global-search.ts`), notes
  last, each linking to `answerHref`. Before this it linked to the old `#anchor`s.
- ⚠ **Tours Elsie can give** (a fold) come from `offeredTours` (`lib/guide/steps.ts`). A tour is offered when at least
  one of its tour steps, the greeting aside, is visible to this person (`stepVisible` against the rail they get
  from `railFor`, `lib/nav.ts`, the same rule the layout uses). The install tour is for the operator only. **Take it**
  awaits `startTourAction` FIRST: it forgets that tour's steps from the done cookie (never the greeting) and clears
  the snooze. Only then does it dispatch `elsie:tour`. Elsie then waits up to 8 s for the refreshed server props to
  carry the tour before starting it (`wanted` in `components/Elsie.tsx`). ⚠ Dispatching first raced the refresh: the
  tour started on stale state and skipped its steps. While the guided tour is off, the fold says that no tour can
  start and offers **Turn the tour on** (`setGuideEnabledAction`).
- **The foot**: "Light or dark, and the size of everything on screen, are in your profile" links to
  `/settings#appearance`; the profile's Appearance and Content size sections got the ids `appearance` and `size`.
- **The owner's guide**: the words are in `lib/help-guide.ts`, and the page only draws them. Nine parts by slug
  (`/help/guide?part=daily`); an unknown part shows the first, and the first part is plain `/help/guide`
  (`guideHref`). Each routine part says how long it takes ("Part 5 of 9 · about 5 minutes"). A step carries a button
  to its page, or Ask Elsie with words; the processes and "When something looks wrong" are folds.
  ⚠ A step whose page this person can't open says whose page it is ("Settings → Keys: an admin's page") instead of
  showing a button that bounces (`canFollow` / `roleNeededFor`). ⚠ The guide describes the app as it is: when
  behaviour changes, change `lib/help-guide.ts` together with `lib/assistant/knowledge.ts`. `scripts/check-routes.mts`
  checks every step's address (`guideLinks`).
- **On a phone** the guide's parts list folds ("All 9 parts"), so the part comes first on screen. Help's two panes
  stack, and an answer that opens below the fold scrolls into view.
- ⚠ **ONE primary button** on each page: Ask Elsie (`data-help-primary`; on the guide, `data-ask-elsie="primary"`).
- ⚠ **The pages own no data.** No table, no column, no migration. The one new server action, `startTourAction`,
  writes only the guide's cookies.
- **Checked** (2026-12-07, on a local copy as admin and viewer, at 1024 px and 375 px, light and dark):
  - typing writes `?q=`, and a reload keeps it;
  - an answer opens on `?a=`; Back closes it and Forward reopens it;
  - the old `#faq-appearance-how-do-i-switch-to-dark-mode` link opens its answer and becomes `?a=`;
  - "approve a post" lists approval answers first;
  - a topic (`?cat=brand`, 18 answers) and All topics;
  - the no-match line and Clear the search;
  - "/" focuses the search;
  - the What's new tab;
  - Ask Elsie with an answer open fills her box with nothing posted;
  - Ctrl+K's Help hits open the answer, from Help too;
  - Take it starts the chosen tour, which reached step 3 of 4 on Settings → Schedule;
  - on the guide: part 5's buttons, Ask Elsie's words, the folds, Next to the last part and Back to Help;
  - as a viewer: answer links say who can do them, four tours are offered (not the operator's), and the guide's
    admin-only steps say "an admin's page";
  - at 375 px nothing is wider than the screen.

  `eval:help` passed 97 of 97. Mutation test: 57 deliberate breaks of `lib/help-search.ts`, `lib/help-guide.ts`,
  `railFor` and `offeredTours`; 52 were caught. Of the five survivors, two were code that could not change a result (a
  hash decode, mark-stripping before word matching) and were removed, one was a guard that wrongly kept "a post" from
  being a phrase, also removed, and two were gaps in the checks (a word only in the tags; question words outweighing
  tags), now filled. Every break was caught on the rerun, as were three more for the changed code. Not watched: a tour step by step, because the pane was hidden and Elsie's
  2.5 s wait for an anchor ran out under the throttled timers. The tour's own behaviour has not changed.

## ⚠ Queue · Sent · Drafts is one list: one head line, one toolbar line, one ⋯ per row, and the redesign moves functions without adding or removing any (2026-12-08, the "Queue / Sent / Drafts" mock-up; the owner's "Build Queue, Sent, Drafts")

`components/PostList.tsx` still draws all three tabs (`/social/queue`, `/social/sent`, `/social/drafts`), now as the
mock-up has them: a head line (the title, the sentence that says what the list holds, ONE primary **New post** for
editors and admins, `data-new-post`), one toolbar line (`components/PostListToolbar.tsx`), the list in a card, the pager.

- ⚠ **Everything the list decides is pure and evaluated**: `lib/social/post-list-view.ts` (no db, no React) holds the
  list's vocabulary that `post-lists.ts` used to own (`ListTab`, `TYPES`, `SOURCES`, `sourceOf`, `NATURAL_SORT`,
  `PAGE_SIZE = 40`, `DELETABLE_POST_STATUSES` — `post-lists.ts` re-exports them) and the new decisions: `weekGroup`,
  `splitTitle`, `rowType`, `rowMenu` + `MENU_TEXT`, `problemLine`, `typeChips`, `listHref`, `orderChoices`,
  `pagerWords`, `isReversed`, `filtersOn`, `isFiltered`, `WHEN_HEAD`, `GROUPED`. `npm run eval:post-list` (77 checks,
  `POST_LIST_VIEW_MODULE` points it at a mutant); 34 mutations, none survived.
- ⚠ **No function added, none removed.** `rowMenu` is checked against the old row icons' conditions, transcribed into
  the eval, over every combination of status × approval × targets × held × evergreen × recycled × neighbours × tab
  (> 200): the same set, in the order Edit | Open · Earlier · Later · Hold | Let go · Retry the networks that failed ·
  Publish now · Move back to drafts · Duplicate | Repost · Make evergreen | Stop recycling · Delete (last). Each entry
  posts the action and fields the old icon posted (`swapQueuedPostsAction` a/b, `bulkPostsAction` hold/release,
  `publishNowAction`, `unscheduleSocialPostAction`, `duplicateSocialPostAction`, `setEvergreenAction` on=1/0,
  `DeleteButton` kind socialPost — its inline confirm). The bulk bar's buttons and fields are the old bar's. A new row
  action is a `MenuKey` in `rowMenu`, a line in `MENU_TEXT` and a case in PostList's switch — and a line in the eval.
- **The toolbar line** is a `SoftGetForm` (`id="post-filter"`, `sync` = the current filter): the search (Enter), a chip
  per type — `typeChips`: All first, then each type with its count, ★ on Top performers — links that keep every other
  filter and drop the page; **Filters · N** folds Category / Social profile / Source (the panel is hidden with `!hidden`,
  never unmounted: a field missing from the DOM drops out of a GET form's address); **Clear** while anything is set; the
  **Order** select (`orderChoices`: Soonest / Latest first on Queue, Newest / Oldest elsewhere). Links come from
  `listHref` (fixed parameter order, page 1 left out, a filter change back to page 1), so the address is the view.
- ⚠ **Chip counts follow the other filters, never the type** (`loadPostList`: `base` = the tab and every filter except
  type; `counts.all` = count(base); `byType` — Queue reads `scheduledAt` of `base` (take 2000) and counts on-slot vs not
  with the slot grid, Sent counts posted / partial / failed and the top performers, Drafts draft / pending / changes).
- **Weeks.** Queue (by `scheduledAt`) and Sent (by `publishedAt`, else `updatedAt`) get a heading where the week
  changes (`weekGroup`: Monday–Sunday in the posting time zone, by `Intl` parts; "This week · 7–13 Dec", "Next week",
  "Last week", else the dates; the year added when it isn't this year, both years on a week that spans two; no time =
  "No time yet"; the month names read from en-GB, as every row time is (`formatInZone`) — "Sept", never a hand-written
  "Sep" under a "Fri 18 Sept"). Drafts is one list. The mock-up's month groups ("Later in December") were not used: weeks everywhere.
- **A row**: the tick (editors, Queue and Drafts), the picture or a dashed "none", the title (`splitTitle`: the first line
  when it is ≤ 100 characters and text follows, CRLF read as LF), two lines of the body as one run of words
  (`previewText`: every line break a space, so a blank line can't take one of the two lines), the meta line (added, by whom,
  source, campaign, Topic); Accounts (Sent links each network's live post; a failed leg in rose); Category ("None" on
  wide screens only); Goes out / Went out / Status (`WHEN_HEAD`) with the type chip (`rowType`), ★ Top performer,
  evergreen, Held, "proposed …" on Drafts; Results on Sent; the ⋯ (editors).
- **`RowMenu`** (`components/RowMenu.tsx`, client): one button (`data-row-menu-toggle`, aria-haspopup/expanded) and a
  popover of the page's own server-rendered links and forms. It closes on Escape (focus back to the button), a mousedown
  elsewhere, a link inside, and a form inside finishing. ⚠ A menu never closes in the click that submits a form inside
  it (a form taken out before the browser submits it isn't submitted). "Finishing" has two shapes: a form that stays sees
  its pending end (`RowMenuDone`, `useFormStatus`); a form the action REPLACES (Let go → Hold, Stop recycling → Make
  evergreen) is gone before that, so the menu remembers a submit and closes when the row's new children arrive.
- **The bulk bar** (`RememberTicks` `bar` prop: `role="toolbar"`, `data-ticked-bar=<n>`, hidden with `!hidden` at 0 —
  the off-page hidden inputs are always rendered) appears only once a post is ticked. The `<form id="bulk">` is
  `display: contents`, so the sticky bar's box is the whole list; `md:sticky md:under-strip` (the strip's measured
  `--strip-h` − `<main>`'s 24 px padding, since 2026-12-10; `md:top-3` for the 36 px strip before, `top-9` until the strip
  went flush on 2026-12-08), so it rests under the strip while the list scrolls. On a phone it wraps to three rows and stays put.
- **An empty list** (`emptyList`): the card says WHY it is empty ("A post added to the queue, by a person or by the
  engine, waits here until its time."), never the head line again, and has no button — New post is on the head line,
  Clear beside the filters. Until 2026-12-08 it said "No drafts." under a head saying "No drafts." and offered Compose a
  post beside New post. The head's words are `LIST_HEAD` in the same module.
- ⚠ **Drafts says why a draft can't go out — with the scheduling rules, not a copy of them.** `problemsForPosts`
  (`lib/social/validate.ts`, two reads for the page) runs the same `problemsOf` as `postProblems`/`scheduleRefusal`;
  `problemLine` words it ("Instagram needs an image…" for one reason, "X would refuse it as it is, for N reasons.",
  "N networks would refuse it as it is: A, B and C.", reasons deduped) with **Fix it in the editor** (editors) and a
  **Why each** fold. Shown on Drafts only: a queued post may be waiting for a picture the engine is still making.
- **The pager** shows only with more than one page (`data-list-pager`): `pagerWords` — "← Sooner / Later →" on Queue,
  "← Newer / Older →" elsewhere, swapped when the order is reversed. Its links drop the `ok` / `err` banner.
- **Roles**: a viewer gets no ticks, no ⋯, no New post, no bulk bar and no Fix link — the problem line still shows.
- **The paused notice** on Queue (`data-queue-paused`, "Resume on Automation") is passed in as `banner`.
- **Checked** on a local copy (`prisma dev`, every migration, the seed, a fixture: six accounts, weekday 09:00 slots in
  New York, 46 queued posts across nine weeks into 2027, 13 sent with readings — one partly posted, one failed, an
  evergreen source and its recycled copy —, 5 drafts) as an editor and a viewer, 1366 wide and 375 wide: chips and
  counts (All 46 · 34 · 12; with Category = Blog Post 15 · 8 · 7), the Filters fold (page reset), search, the order
  reversed, week headings (the year boundary "28 Dec 2026 – 3 Jan 2027"), Later (swapped), Hold and Let go from the
  menu, Delete with its confirm, Stop recycling, the bulk bar appearing on a tick and sticking under the strip
  (measured: its top = the strip's bottom), ticks remembered onto page 2 ("1 not on this page"), the pager both ways,
  the problem line (4 networks) with Why each, Top performers (2 posts), Retry / Repost on Sent, the viewer view,
  phones (no sideways scroll, the window never scrolls, the menu inside the screen), no console errors. Not exercised:
  Publish now, Earlier, the bulk Shift days / Move to day / Re-slot / Shuffle buttons (the old bar's, unchanged), a
  queue paused, dark mode.
- **Looked at on production** (2026-12-08, signed in, CommunityForce and LSI Media, nothing saved): all of the above
  that the data allows (no Queue there has more than 40 posts, so no Sooner / Later). Five findings, fixed the same day
  on the owner's "Fix all five": the empty card's doubled words and buttons, the lone "…" of a blank second line,
  "Sep" over "Sept", the band above the strip (next section), Help's answers filed under Videos (next section).

## ⚠ The stage strip sits flush with `<main>`'s top; Help files an answer under what it is about (2026-12-08, the owner's "Fix all five" after the look at Queue · Sent · Drafts on production)

- ⚠ **A sticky box stops at its scroll container's PADDING edge.** `<main>` is `p-6`, so the strip (`StageStrip.tsx`)
  at `sticky top-0` sat 24 px below `<main>`'s top whether or not the page had scrolled — its `-mt-6` was undone — and
  the page showed through a 24 px band above it while it scrolled (measured on production: `<main>` top 89, strip top
  113, on Queue and on Calendar alike). Its foot also sat 4 px over each page's first line, which three heads and the
  Research search box had made room for with `pt-1` / `mt-1` (gone now). The strip is **`sticky -top-6`**: flush with
  `<main>`'s top, scrolled or not — the same `-top-6` the Inbox's button row already used (`sm:-top-6`; the Inbox has
  no strip).
- **A sticky box under the strip** clears it by its height MINUS `<main>`'s 24 px. ⚠ Since 2026-12-10 that height is
  MEASURED — the strip writes `--strip-h` on `<html>` (a ResizeObserver on its `<nav>`) and such a box uses the
  `under-strip` utility; the paragraph below is the 36 px strip of 2026-12-08, when one row was 36 px and the rule `top-3`. Moved
  24 px up with it: the ticked-posts bar on Queue / Drafts (`md:top-9` → `md:top-3`), Deep research's column
  (`lg:top-12` → `lg:top-6`, its max-height 1.5rem taller), Research's selected pane (`lg:top-14` → `lg:top-8`), the
  article editor's gates column (`top-14` → `top-8`), a report's Blocks column (`top-24` → `top-18`, the strip is two
  rows there). ⚠ The approvals bar (`ApprovalBar`) was `sticky top-0 z-10` — under the strip's `z-30`, so it hid there
  whenever the list scrolled; it is `top-3`. The script builder's column (`lg:top-4`) needed no change: it was half
  under the strip and is now just below it. Pages without a strip (the Inbox, Help) are unchanged.
- **Pages that pad themselves** — everything under the `/social` and `/blog` wrappers (`-mx-6 -mb-6`) — take `-mt-5` on
  the wrapper too, cancelling the strip's `mb-5`, so the gap under the strip stays their own 24 px top padding as before;
  flush, it would have grown to 44 px (measured). Other stage pages get the strip's `mb-5`, 20 px, where their first line
  used to touch it.
- **Help files an answer under what it is about.** 17 answers sat under **Videos**, the new Queue · Sent · Drafts answer
  among them: ten about social posts (editing a post, Queue / Sent / Drafts, ticks, campaigns, evergreen, post images and
  their style, sharing articles, CSV import, link tagging) are under **Social & scheduling**, five about recommendations
  and Insights under **Insights & measurement**, "Can the app generate posts and articles on a schedule, by itself?"
  under **Running the loop**, and "What can I attach to the assistant or a chat, and how big?" under **Elsie**. Each lists
  `movedFrom: ["videos"]`, so a link to its old `faq-videos-…` id still opens it. Not merged, though near in meaning:
  Insights' "What does Insights actually measure?" and "What is the Insights page measuring?", "Why is a number blank
  instead of zero?" and "Why does Insights show a dash instead of 0?", Social's "Are my links tracked?" and "What is link
  tagging (UTM)…?".

## ⚠ Approvals is one review screen: the held posts listed, ONE open with its decisions, drawn as each network shows it (2026-12-08, the "Approvals" mock-up; the owner's "Build Approvals")

- **The screen.** `/social/approvals` lists the held posts (`approval` pending or changes) in two groups, **Waiting for
  approval** then **Sent back for changes**, each the soonest asked-for time first and then the posts with no time ahead,
  oldest added first (`orderHeld` in `lib/social/approvals-view.ts`, pure; `npm run eval:approvals`). ONE post is open
  beside them: the address's `open` while that post is still held, else the first waiting, else the first sent back
  (`pickOpen`). The view is the address, so a reload, a shared link or a notification opens the same post — a comment on
  a held post and the "needs approval again" notice now link `approvalsHref(id)`. On a phone the open post comes first
  and the list after it (as Ideas review); from `lg` the list stays in view and scrolls by itself (`lg:sticky lg:top-8`,
  20 px under the strip, with a max height).
- **Decisions.** On a waiting post an admin sees Approve (the one primary button), For a time…, Request changes and Ask a
  client (`components/ApprovalActions.tsx`, one panel open at a time). Each posts to the action that already decides it —
  `approveSocialPostAction` / `requestChangesSocialPostAction` (→ `lib/social/review.ts`), `createPostApprovalLinkAction`
  — with `back`. Approve and Send back come back with the NEXT post open (`nextAfter`: the one below; at the foot, the
  one above; a post sent back when it was the last stays open, now under Sent back). `approvalsReturn` accepts only
  `/social/approvals` and its query, drops an older `ok`/`err`, and is tried AFTER the Inbox's `inboxReturn` in
  `reviewFlash`; without a `back` every action lands where it always did.
- **No function added or removed.** `openActions` is the old post card's set on a held post under its conditions,
  checked in all 16 combinations of review state × admin × workflow on/off × slots (`scripts/approvals-eval.mts`). Every
  path that holds a post writes status `draft`, which is why the card's Queue, Post now, Retry, Cancel and result-page
  buttons never applied to one. The ⋯ menu (`RowMenu`) holds Edit and resubmit, Duplicate to drafts, Delete. A post sent
  back shows its note with Edit and resubmit and has no decisions, as before.
- **Several at once.** The bar for ticked posts (`ApprovalBar`) is drawn only once something is ticked, floating at
  the foot of the window under the list (a card after the two columns, `sticky bottom-3`, `lg:w-[20rem]`, as the Ideas
  board's) — drawn above the rows it pushed every row down on the first tick, so a second tick landed on the wrong line,
  and inside the list's own scroll its foot starts below the window; its form is always in the page (`display:
  contents`) so the row boxes have a form to join. Select all sits in the Waiting head — the bar's listener handles any
  `data-select-all` box. Ticks are an admin's, on waiting posts, when more than one waits (`canTick`, as before). The
  bar's Send back note is `required` in the browser now; the server always refused it empty.
- **Client links.** Ask a client is on the open post; the post shows its live link with Turn off. The old card's record
  — every link, open or closed, including posts no longer waiting — is the **Links sent to clients** fold at the foot of
  the list (`ApprovalLinks`); with nothing held it is its own card under the empty state (`alone`), as the old card showed
  the record to admins whether or not anything waited (missed in the first build, f1ecbce; found before the look). Making a link, turning one off and commenting all come back to the post (`back`).
- **The preview.** `PostPreviewPane` (split out of `PostPreviewDialog`, which now wraps it with its header, width switch
  and Escape) is drawn inline, built by `previewPostsFor` — the same text, link tagging and first comment the send
  builds. A post with no account shows its text and says there is no network to draw it for.
- **Coming back from elsewhere.** The editor and Duplicate return to Approvals with the post open: `approvals` joined
  `LIST_BACK` in `lib/social/list-back.ts` (the back link reads "Approvals"). Delete lands on `/social/approvals`.
- **Differences from the mock-up, told to the owner:** the order (soonest asked-for time first, not the order added);
  a passed asked-for time says so in the row; topic, campaign and evergreen join the open post's line; the bulk bar's
  Select all lives in the Waiting head and the bar sits at the foot of the list; every client link stays listed at the foot of the list (the mock-up dropped the
  record); a post with no account says so instead of a preview. It owns no data.

## ⚠ The Calendar is one screen: one line of controls, the drafts with no time in one line, a pressed post beside the grid (2026-12-08, the "Calendar" mock-up; the owner's "Build Calendar")

- **The screen.** `/social/calendar` draws ONE line of controls (`components/CalendarToolbar.tsx`: the month or week
  stepper and its period, Month · Week · Agenda, Show: All · Posts · Articles, Filters with its count, the articles'
  legend at the right), the Filters fold under it (network, category, campaign — each under the condition it always had,
  `filterFields` — and Show proposed and held posts, with "N hidden by these filters"), the page's own lines (no posting
  schedule; articles with no date), the notice, the line for drafts with no time, and the grid or the agenda with the
  panel beside it from `lg` (`lg:sticky lg:top-8`, as Approvals' list). With nothing open the panel's column says "Press
  a post…", so the month doesn't change width when one opens; below `lg` the panel comes under the grid and is scrolled
  to. The decisions are pure in `lib/social/calendar-view.ts` (`npm run eval:calendar`); the screen is
  `components/SocialCalendar.tsx` and `components/CalendarPanel.tsx`. The articles' month (`?show=articles`) uses the same
  toolbar with links (its stepper is `articleMonth`'s hrefs) and is otherwise unchanged.
- **The view is the address.** `view` (month by default, week, agenda; the old `view=calendar` reads as month), `at` (the
  day the view is anchored on, the viewer's), `open` (a post id), `net` / `cat` / `camp` / `ghosts=0` (`readState`,
  `calendarHref` — defaults left out, one order, values escaped so the address is always a `back` that
  `lib/social/list-back.ts` accepts). Changes are written with `history.replaceState`, no round trip; `ok` / `err` leave
  the address once read (the notice keeps saying them, until Dismiss), the layout's `flash` / `flashErr` stay for its
  banner. A new address from the server (a link, an action coming back) replaces the screen's state; the server's posts
  replace the optimistic copy whenever they arrive.
- **The panel.** A post pressed on the grid, in the drafts line or in the agenda (or Tab + Enter: the chip's inner part is
  `role="button"`) opens beside it: when it goes (the viewer's clock, as the grid) and what it is (`typeLabel`: Queued on a
  schedule slot, else Scheduled; Proposed; Draft; Awaiting approval / Changes requested), its first picture, its words
  (title as the lists draw it), the reviewer's note when sent back, its accounts with post type and a mark for their own
  text (folded word for word), and who, when it was added and what it is filed under (`panelMeta`, read on the server in
  the posting zone). **Move to** (a day and a time) is the date box each chip carried — the keyboard and touch path, so
  drag stays an enhancement; with the post ticked among others they all move by the same days and minutes, wall clock
  (`moveTargets`), through the same `rescheduleSocialPostAction`, optimistic, a refusal snapping back with its reason.
- **No function added or removed.** `panelActions` is the old post card's set (the agenda's cards and the Drafts list that
  sat under the grid) plus the old chip's "On Approvals", under their conditions — checked in all 64 combinations of
  status (draft, scheduled) × review state × admin × workflow on/off × slots, and the card's other statuses
  (`scripts/calendar-eval.mts`). Buttons: Open on Approvals (held — an admin's Approve / For a time… / Request changes
  live there for that post, `approvalsHref`), Edit (Edit and resubmit when held), Post now, Submit for approval, Retry;
  the ⋯ fold, drawn IN the panel so the sticky panel's edge can't cut it: Queue, Cancel (back to Drafts, held —
  `unscheduleSocialPostAction`, the list action that takes `back`, same write as the card's `cancelScheduledAction`),
  Duplicate, the post's page once it has gone, Delete (asks first). A held chip can't be dragged and links to Approvals,
  as before. Every action posts `back` = the calendar's address with the post open; Queue, Queue all and Submit for
  approval took none and now do (`listOr` → `backWithFlash`), landing where they always did without one; Delete comes back
  with nothing open; the editor comes back with the post open.
- **Drafts with no time** are one line above the grid (`draftLine`): how many, six chips and "N more", how to give one a
  time (by view), Queue all under its old condition (drafts that aren't held, and a schedule), its number now what it will take (`queueAllTakes`, the one rule the action filters with too — the old count included drafts sent back for changes, so "Queue all 9" queued eight) — the line stays for Queue
  all when every draft has a time — and Open Drafts. A chip there drags onto a day (09:00), an hour or a free slot, or
  opens the panel.
- **Several at once.** The bar for ticked posts appears once one is ticked, floating at the foot of the window
  (`sticky bottom-3`, as Approvals' and the Ideas board's) — above the grid it would push the grid down under the pointer
  on the first tick. Ticks are remembered per tab (`useTicks`, "calendar"), only on a post with a time that isn't held.
- **Agenda** lists the scheduled posts by day in the POSTING time zone, as it always did (`agendaDays`), with "Articles due"
  above (Show: All), Edit on each row, and the panel for the rest. The filters apply to it too: one toolbar. It has no
  stepper ("Everything scheduled").
- **Differences from the mock-up, told to the owner:** the panel opens from the Agenda too (its cards had Post now, Cancel
  and the rest); Queue is in the ⋯ fold and Submit for approval stands in for Post now when the card did; a held post's
  panel says Open on Approvals; the filter selects keep their old conditions; the ticked bar floats at the foot; the
  drafts line shows six and "N more"; a post with no picture shows none (no placeholder); Move to says "Moved to …" when
  the server has it. It owns no data.

## ⚠ Engage is one screen: ONE list of messages, comments on our posts and reviews, the pressed item beside it (2026-12-08, the "Engage" mock-up; the owner's "Build Engage")

- **The screen.** `/social/engage` draws one line (when the lists were read and Refresh now, What each network exposes,
  a list that couldn't be read, what arrived not marked seen with Mark all seen), an admin's line of public replies
  waiting for approval (each a link that opens its post), the notice (`components/FlashNotice.tsx`: what the action said,
  Dismiss, `ok` / `err` leave the address once read), then ONE list on the left and the item opened from it on the right
  (`lg:grid-cols-[24rem_…]`; the list is `lg:sticky lg:top-8` and scrolls on its own, as Approvals'). Below `lg` the open
  item comes first and the list after it. The decisions are pure in `lib/social/engage-view.ts` (`npm run eval:engage`);
  the page reuses `InboxReply`, `InboxItemState`, `DeleteButton` and the old `AssignControl`.
- **The list** (`buildRows`): every conversation, every post that has comments (a post with none is counted in the note
  under the list, as before — `listNotes`' quiet lines), every review; newest first, an item with no date last, ties
  message < comment < review. A comment row's state, owner and waiting reply are its POST's (`STATE_KIND`), because
  webhooks key comments by post. Chips All · Messages · Comments on posts · Reviews (`SHOWS`) carry the rows of their kind
  still asking, with the network and Assigned to me applied, never the chip itself (`chipCounts`). Assigned to me keeps the
  threads given to this person; a review can't be given to anyone, so it leaves the list while that is on. Set-aside rows
  fold under **Set aside** at the foot with who and why, Bring back on each, and the "not a delete" sentence; they follow
  the chip and the network, never Assigned to me.
- ⚠ **Read and Set aside are said about what was there at the time** (2026-12-31, `lib/social/item-state.ts`, `stillStands`):
  a newer arrival in the thread (`SocialInboxEvent`, or a conversation Zernio counts unread that moved since) ends them, and
  the row says "new since you last looked". They used to stand for good, so the next message of a set-aside person stayed
  folded while the 24 hours ran out. `setItemState` moves the row's `createdAt`; read set-aside rows through `asideStill`.
- ⚠ **An arrival is filed under the NETWORK's id of its thread** (`arrivalOfV1`, `readNotice`): version 1's
  `conversation.id` and `post.id` are Zernio's own, Engage lists the network's, and under the wrong one Mark read never
  cleared what had arrived. Our own replies come back as comments (`isOwnAccount`) and are not recorded.
- **The view is the address** (`readState`, `engageHref`): `show`, `net` (a lowercase slug only), `mine=1`, and ONE open
  item — the old `?dm=…&acct=…` and `?post=…&acct=…` (notifications, the Inbox, older landings still open their thread)
  or the new `?review=…`; an address naming two opens the message, then the post, then the review. Nothing opens by
  itself (the mock-up showed one open): a thread (`listInboxMessages` / `listInboxComments`) is read live only when a
  person opens it, as before. An open item that isn't in the lists says so with Refresh now and close.
- **Every action comes back to the view.** All ten landings in `actions/social-inbox.ts` (send, review reply / save draft /
  discard, comment, assign, submit for approval, approve, decline) and Mark all seen, Mark read, Delete take `back` =
  `engageHref(state)`; `flashOr` → `engageReturn` accepts only exactly `/social/engage` or `/social/engage?…` (never
  another path, origin or `/social/engage-x`), drops an old `ok` / `err` and `fresh`, caps the message — and without a
  `back` an action lands where it always did. **Set aside** on the open item posts `asideBack` = the view with nothing open
  (`InboxItemState`), so it closes and its row moves into the fold.
- **No function added or removed.** The reply box each item gets is `replyMode` — a message: Send; a review: its reply when
  it has one, else (editor, posts reviewed) Save draft only, else Send and Save draft; a post's comments: an admin's Approve
  & send / Decline for an editor's waiting reply, (editor, posts reviewed) Submit for approval, else Comment — checked
  against the old page's JSX conditions in all 48 combinations; `deleteMode` (the network's `canDelete`, and an admin, else
  "admin removes"), `canAssign` (never a review), `stateButtons` (a replied review has neither; a review's Set aside takes a
  reason), `commentState` (one comment's own Mark read / Set aside, never on ours). The 24-hour window note and countdown,
  saved replies, the review's "Set aside is not a delete" paragraph, Facebook's "no rating" and the per-comment Set aside
  fold are kept word for word.
- **Honesty kept** (`listNotes`, `netOptions`, `coverage`): a network that exposes no inbox (X) or no messages (LinkedIn)
  is never drawn as an empty list — "Not available, rather than empty…"; the Network picker names what each lacks ("(no
  inbox)", "(comments only)"), keeps a picked network that isn't connected as "(not connected)", and disables none;
  "What each network exposes" names each limit.
- **Differences from the mock-up, told to the owner:** a Reviews chip (reviews were a section of their own); nothing opens
  by default; Mark read and Set aside sit in the open item's head; the network options aren't disabled; reviews follow the
  network filter and leave under Assigned to me. It owns no data.

## ⚠ Media is one screen: the library as a grid, the picture pressed beside it (2026-12-09, the "Media" mock-up; the owner's "Build Media")
- **What it is.** `/social/media` (Social posts → Media) draws the library as a grid of tiles, newest first — the newest
  120 as before (`SHOWN`); `shownNote` says "The newest 120 of N are shown." when there are more, and a picture older than
  that still opens from its link (looked up on its own, `openOf`; an id this library doesn't hold says so, with Close). ONE
  primary button, **Add to the library**, unfolds the upload (`add=1`); an empty library shows it unfolded (`addOpen`). The
  chip says what the library holds (`countLine`, from a count, not from the 120).
- **The view is the address** (`readState` / `mediaHref`: `open`, `add`); `mediaHref` is every action's `back`, and
  `mediaReturn` accepts only `/social/media` or `/social/media?…` — anything else lands where it always did. Save comes back
  to the same picture open; a refused upload keeps the form unfolded; a finished one folds it (`drop: ["add"]`).
- **No name is never the storage address.** Compose stores a picture it uploads named after its key's last part — on Drive
  the whole `gdrive:…` key (every one of LSI Media's 15 library pictures on 9 Dec 2026). `nameFor` returns null for a name
  equal to the key or its last part, or blank: the page says "No name yet", the Name box opens empty, the alt text never
  reads the address (`altFor`), and the delete's notice says "Deleted the picture from the library." (`deletable.ts`
  `mediaItem.remove`). Saving an empty Name keeps the stored name, as before.
- **No function added or removed.** `pictureParts(editor, kind)` = the old tile's controls by role — an image opens full
  size, a video plays with its facts line ("length not read" kept); an editor gets Name, Description, Save, the tick, Use in
  a new post and Delete; a viewer reads the description — checked against the old page in the four combinations. The tick
  and Use form is the same GET to `/social/compose?media=…` (Compose takes the first 4, `POST_TAKES`), now in a bar drawn
  only once something is ticked (`MediaTickBar`, floating at the foot); the open picture's Use in a new post is the same
  for one picture. Write captions from their descriptions stays a link to Caption Studio (`?s=images`) for an editor with a
  library — it never carried the ticks, and still doesn't.
- **Fixed on the way:** Delete's confirmation form sat inside the Save form (a form in a form); it now sits beside it. A
  delete's notice was drawn twice (the page's own banner and the layout's FlashBanner); only the layout's now.
- **Differences from the mock-up, told to the owner:** Write captions… sits in the head line, not the ticked bar (it doesn't
  act on the ticked pictures); the bar floats at the foot like the Calendar's; "cropping" isn't mentioned (Compose has no
  crop for a post picture; it has Add frame); phones get two tiles a row. `SocialHeader` takes `wrap` (Media only): the
  page's buttons drop under the title when the line can't hold them. It owns no data.

## ⚠ A focus keyword is comma-separated phrases: the checks find any one (2026-12-09, the owner's "Yes, fix it")

- **What broke.** The required check `kw-title` ("Focus keyword in title or meta title") looked for the WHOLE stored text,
  commas included. LSI Media's article in review had two phrases ("…trends 2026, latest … strategy"), the first in its meta
  title, and could never pass: full autonomy never advanced it and nothing reached final approval on publish day.
- **The reading, in one place.** `focusPhrases()` in `lib/blog-checks.ts` splits on commas, lower-cases, makes runs of
  spaces one (`keywordText`, applied to the text searched too) and drops repeats and empty parts; `phraseFound()` returns
  the first phrase, in the keyword's order, that any of the texts holds. `kw-title` passes when a phrase is in the title or
  meta title (`detail` `found "…"` / `none of its N phrases` — a keyword of ONE phrase has no detail, exactly as before);
  `kw-body` (optional) when a phrase is in the body; no phrase at all = no keyword set, and the check passes and says so.
  The score's keyword part (`lib/blog-score.ts`) reads the same phrases: a placement counts when any phrase is there, and
  density counts the words of every phrase found.
- **Never compare the raw `focusKeyword` again** in a check, gate or score — use `focusPhrases` / `phraseFound`. Every gate
  (the person's advance, full autonomy's advance, the publish step's `blockingChecks`, the Inbox, Elsie's tool) goes through
  `runBlogChecks`, so the one function is the one rule. Prompts and the SEO plugins' field still receive the text as typed
  (Rank Math reads commas the same way).
- `npm run eval:blog-checks` (37 checks, made-up articles) — 19 mutants, all caught.

## ⚠ The product mark is the P on a coral tile, drawn from one file (2026-12-09, the owner's logo files and "Feel free to make any changes to the logo even color changes")

- `src/lib/brand-mark.ts` holds the mark: the owner's 32-unit grid (tile 1–31, corners 7, the P and its square full stop),
  which drawn at 1000 px matches the owner's 1000 px icon pixel for pixel. The files' tile was teal (#0F766E); here it is
  the app's `--brand` coral (#E5482F) so it sits with the coral buttons and shows on light and dark alike.
- Everything that draws the mark reads that file: `BrandLogo` (rail, phone menu, front page), `app/icon.tsx` (tab icons
  /icon/16, /icon/32, /icon/48 — a bare `/icon` is a 404), `app/apple-icon.tsx` (full-bleed square, the phone rounds it),
  and the files `npm run make:icons` writes: `app/favicon.ico` (16/32/48 PNGs) and `public/brand/publisher-mark.svg` /
  `publisher-mark-1024.png`. Change the mark in `brand-mark.ts`, then run `npm run make:icons` in the same commit.
- The front page's lockup is the owner's: the mark, then "MeYouSocial" small and grey over "Publisher" large and bold,
  live text in the app's face so it follows the theme.
- Signed in, the rail's top is ALWAYS Publisher's mark (32 px) over "MeYouSocial Publisher", at every workspace, and a
  workspace's own logo sits beside its name in the header (24 px, `data-header-logo`, from `sm`; decorative, the name
  follows) — the owner's "I'd like to see logo somewhere on the page in the app" and "maybe put the company logo next to
  company name?". Co-branded, never white-labelled: each logo beside its own name. The phone drawer still leads with the
  workspace's logo and name, the product's mark and name under them.
- The manifest lists only addresses that exist (`/icon/32`, `/icon/48`, `/apple-icon`, the 1024 PNG).
- The old M mark's files in `public/brand/meyousocial-*` are left in place (outside pages may link them); nothing in the
  app uses them.

## ⚠ Articles is three screens: the overview, All articles (board or list), one article with its text first (2026-12-09, the "Articles" mock-ups; the owner's "Build Articles")

- **The decisions are pure** in `src/lib/articles-view.ts` (`npm run eval:articles`, 144 checks on made-up articles; 34
  mutants, all caught). The pages own no data: `lib/article-list.ts` reads (it re-exports the view), the actions are the
  ones that already existed.
- **The overview** `/publish` (`components/ArticlesHead.tsx` + the page): ONE primary **New article** (`?new=1` unfolds the
  title box, `createBlogPostAction`), the four steps as tiles that open All articles at their step (`stepTiles`), **Needs
  doing** — in review before drafting, then whoever waited longest (`orderDoing`), 12 shown and "N more on All articles",
  each row with one next step (`doingLine`: a failing check names itself and opens where it is fixed), then **Final
  approval** (the old by-hand publish, Publish now, Download HTML and Mark as published under their old conditions) and
  **Published** (the 6 newest by when they went live, Add live link where it's missing). The publish-day line and "Goes out
  today" appear only when publishing is automatic AND a website is connected — without a site nothing goes out by itself,
  whatever the dial says. The row buttons are plain; New article is the one filled button.
- **All articles** `/blog` is a board (the default) or a list (`?view=list`), one toolbar for both: status chips counted
  within the other filters (`chips`), search, Filters folding Topic and Reviewer (`filterCount`), Clear, "N of M articles".
  The view is the address (`readListState` / `allHref`; the page only on the list). The board's Published column is the 6
  newest by publish date, an undated one last (`boardColumns`), "+ N more: see the list"; cards carry their chips
  (`cardChips`, the old card's order). The list is one table and one form: ticks bring the bar (`TickedBar` — reviewer,
  Advance what passes, an admin's Schedule… and Delete…), `back` = `articlesHref(q)` and `allReturn` accepts only
  `/blog…`. "This week and the top ideas" is folded at the foot.
- **One article** `/blog/[id]`: the text first (Title, the editor, Improve menu, Regenerate / Revise, Versions), and beside
  it **Before it goes out** (required checks "N of M required pass", each failing one with Fix) and eight folded groups,
  one open at a time (`<details name="article-group">`): Search, Share cards, Pictures, Writing, Voice, Going out, Review,
  Results — each a summary line and a state chip (`*Group`, `stateHue`). ONE **Save** in a sticky head (`SaveBar`) writes the
  text and every setting: the settings sit outside the `<form id="article-form">` and join it with `form="article-form"`,
  so the group forms (pictures, citations, comments, schedule…) are never nested in it. SaveBar says "Unsaved changes" once
  a setting is typed in, and as it submits writes the open group into the form's `open` field;
  `updateBlogPostAction` comes back with `?open=<group>`, so the group stays open.
  Only a version that follows a press of Save says "Saved": the text saves itself and the page can reload under a setting typed in since.
  ⚠ **Never `form.id`** in a script on this page: the form holds an input NAMED `id`, and a form's named fields shadow its
  properties — `form.id` is that input. Read `form.getAttribute("id")` (SaveBar, `SearchSocialPreview`), as
  `DeepResearchBits` already did.
- **Held:** a notice under the title when a required check holds it in review or at final approval (`heldNotice`), with
  **Fix it** (`FixLink`: opens the group, scrolls, focuses its first field; without JavaScript a link to
  `?open=<group>#group-<group>`) and, for an admin, the Inbox's own override (`overrideGateAction`, `back` =
  `articleHref(id)`, accepted only by `articleReturn` — exactly `/blog/<that id>` with an optional known `open`).
- **The address opens a group:** `?open=<group|text|improve|preview>`; every old `?tab=` still opens what its tab became
  (`openFromAddress`: write → the text, optimize → Improve it, assets → Pictures, distribute → Going out, review → Review,
  performance → Results; `pv` → the preview) — check `Object.hasOwn`, never `in` (`?tab=toString`). Links made since point at
  `?open=`.
- **Heavy parts load only when opened by address:** Improve it (findings, readability, internal links, what publishing
  sends), the site preview's frame, Results' performance, the refresh diff and the comment-quoting copy of the text are
  drawn only for their `open=`; otherwise a link row.
- **No function added or removed** except the override above: `editorButtons` = the old header's conditions (Back; the
  by-hand publish for an admin with no site or a hand refresh; forward, publishing only for an admin with a site; "Publishing
  needs an admin" for an editor) — checked in the eval over every status × role × site × hand-refresh; the only change is an
  unknown status, which no longer offers a forward button. A viewer's page is read-only (no Save, every field disabled).
- **Copy follows the groups:** Help, Elsie's knowledge, the guide, the Inbox, auto tasks and the actions' messages name
  Search / Share cards / Pictures / Writing / Voice / Going out / Review / Results and "Improve it" — never the Write,
  Optimize, Assets, Distribute or Performance tab.

## ⚠ Video is two screens: the scripts in draft with one next step each, and one script with its words first (2026-12-09, the "Video" mock-ups; the owner's "Ok continue" after "Which Video mock-up should I build next?")

- **The decisions are pure** in `src/lib/video-view.ts` (`npm run eval:video`, 163 checks on made-up scripts; 49
  mutants, all caught — `VIDEO_VIEW_MODULE` points the eval at a mutated copy). The pages own no data and use the actions
  that already existed.
- **The overview** `/studio`: the scripts in draft (`status: "draft"`) from EVERY channel of the workspace, the most
  recently changed first, 30 shown (`shownLine` says "The 30 most recently changed of N" and points at Scripts). A
  **Channel** picker only when there are two or more channels (`?ch=`, read only when it is one of the workspace's —
  `readStudioQuery`); chips All / No words yet / Written (`?only=`, `chips`; the counts follow the channel). Each row:
  its state (`rowState` — an agent run queued or running outranks the words: Agent writing; else Written or No words
  yet), the title, one line (`rowLine`: Canvas or Builder · the channel when there are several · words and about how
  long they read, or how its words start · updated D Mon in the posting zone) and ONE button (`rowNext`: **Write it**
  for an editor on a script with no words and no run, else **Open**; a Builder script opens `/scripts/<id>/builder`,
  `scriptHref`). **Renders running** is always shown, with Open Renders. ONE primary button: **New script** (editors).
  The studio-off branch is unchanged. `SoftGetForm` is a hidden form: the picker joins it by `form="video-filters"`.
- **One script** `/scripts/[id]`: back to **Scripts** (the channel's script list), the title with `Canvas · channel`,
  then the head line (`headButtons`): **More** (`<details data-script-more>`) holds Cut a Short, Track in production,
  Builder mode and Start over…; **Run the agent** / **Re-run the agent**; **Publish** (export, teleprompter). Their
  conditions are the OLD header's, checked in the eval over all 16 combinations of editor × words × run in flight ×
  is a Short: the agent for an editor while no run is in flight; Cut a Short for an editor on a script with words that
  isn't itself a Short (`cutFromId`); Publish when it has words; Track, Builder mode and Start over for editors.
  Publish is the one filled button, else Run the agent; every other button on the page is plain (Humanize, Stream
  outline / Stream full script, Put in Assets, Generate script, Open Plan).
- **Title and settings** (model, template, voice) is a fold under the title (`settingsLine`), editors only, the same
  form and fields.
- **Plan · Script · Shots** is a switch in the main card's toolbar (`viewFromAddress`): a named `?tab=plan|script|shots`
  wins; otherwise a script with words opens on Script and one without on Plan. An editor on Script with words gets the
  editor (`ScriptEditor`, `picker` / `above` / `aside` props): the toolbar holds the switch, the live count, Improve,
  Humanize and **Find and replace** (its row toggled — moved here from the outline, same rules); the agent panel and the
  provenance chip sit above the words.
- **Beside the words** (`@4xl:` two columns, else stacked): the **Outline** card (`ScriptOutline` — sections and
  retention markers; in the editor they select their place, elsewhere they link to Script for an editor with words and
  are plain for a viewer), then **Chat about this script** (the newest 12 messages, "The 12 newest of N", Open in the
  full chat — the old chat column was read-only too) and **Versions** (compare, Restore, "The 8 newest of N"), each a
  fold (`foldFromAddress`: `?open=settings|chat|versions`; the old `?tab=chat` and `?tab=history` open the chat and the
  versions; `open` wins over an old tab).
- **No function added or removed.** What moved: the chat from a left column and the versions from the footer to folds
  beside the words; Find and replace into the editor's toolbar; Cut a Short, Track, Builder mode and Start over into
  More. What shows more widely: the outline (read-only) beside the words on every part and to a viewer — it was inside
  the editor only. The page scrolls with `<main>` instead of a fixed-height pane.
- **Copy follows:** Help, What's new, Elsie's knowledge (`video`) and the first message of a new script's chat say
  "under Plan", "More → …", "Run the agent" — never "the Plan tab", "in the toolbar" or "Run Agent".

## ⚠ Video's tabs are one screen each with ONE filled button; the strip, the Inbox's tabs and the rail read at the page's size (2026-12-10, the "Video's tabs" mock-ups; the owner's "Mock up the Video tabs and keep going until you're even done with the smaller fixes" and "Both the Top menus and the left Navigation items font look too small")

- **The decisions are pure** in `src/lib/video-tabs-view.ts` (`npm run eval:video-tabs`, 197 checks on made-up data; 74
  mutants, 72 caught — the other two are equivalent: Retry and Render now never apply to the same render, and Watch,
  when it applies, is always the button. `VIDEO_TABS_VIEW_MODULE` points the eval at a mutated copy). The pages own no
  data and use the actions that already existed.
- **Scripts** `/channels/[id]/scripts` (Video → Scripts opens the channel in use; `/scripts?ch=<id>` opens one of the
  workspace's channels, anything else the channel in use; the channel's own header keeps its Channel picker — the page
  adds none): a head sentence counting the channel's scripts by status (`scriptsSentence`), **New script** the one filled
  button (editors), one toolbar line (`SoftGetForm` `scripts-filters`: a title search `q`, a chip per status with its
  count — All, In draft, Ready, Published, then any other by name, a zero left out, `statusChips`; `only`, read only when
  the channel has that status, `shownStatus`; Order `order=title`, else last edited), the newest 50 (`scriptsFoot` says
  when there are more). A row: its status chip (Agent writing while a run is queued or running), the title, `rowLine`
  and ONE button (`rowNext` from `lib/video-view.ts`); Delete for editors only — ⚠ the old list showed Delete and New
  script to everyone, but a script's delete needs EDITOR (`lib/deletable.ts`), so a viewer's button only ever failed.
- **The builder** `/scripts/[id]/builder`: its ten steps a row at the top (`setBuilderStepAction`, a tick on each done —
  `completedThrough`, the OLD sidebar's rule: the furthest fact in place marks every step up to it); two rows of five
  below 1720 px, where ten columns cut the names. The step's own action (Save the frame, Save the hook…) is the filled
  button until that step is done, then **Next** at the foot is (`builderPrimary`: on Export always Next, on Publish its
  own; Back / Next are the same step change as the row). The old sticky sidebar is gone.
- **Thumbnails** `/thumbnails`: the making form beside **Made so far** (the newest 12 in the workspace, as before); the
  form's mode is a two-way switch inside it, each side the address it always was (`thumbHref`, `?mode=clone`), and its
  submit — Make four ideas / Draw it in this style — is the one filled button (editors; a viewer reads a line instead).
  The placeholder warning shows only while the provider resolving is the mock.
- **Renders** `/videos`: a sentence (`rendersSentence`), Today against the cap with the provider in one line, chips by
  status (`renderChips`, `?only=`), and each render's ONE button from `renderControls` — **Retry** (editor, failed) >
  **Render now** (admin, waiting; shows the cost first) > **Watch** (done with a video; opens the cut under its row,
  `?watch=<id>`) > **Storyboard** — with the rest under ⋯ (`RowMenu`): Open the storyboard, Cancel (editor, waiting or
  rendering), Topic (editor, when Topics exist), Delete (admin). Those are the OLD row's buttons under the OLD conditions,
  checked in the eval over every status × role × Topics × video. Google's ~2-day link warning sits on the row; the
  Branded short form is a fold at the foot, open by itself when one failed.
- **Production is a strip GROUP** of the Video stage (`lib/stages.ts`: Board `/production` — lit for a project's page too,
  `also` — Writer's Room, Film Queue, Edit Bay, Calendar, Tasks, Assets, Swipes, Wiki); its own tab bar
  (`ProductionSubNav`) is deleted and its hover explanations ride the strip's second row (`SUB_TIPS` ←
  `PRODUCTION_TAB_TIPS`). Each page draws its own head line since 2026-12-11 (`ProductionHead` is deleted); the board's
  is a sentence (`boardSentence`), **New project** the one filled button (editors with a channel) that opens the
  quick-add (`?add=1`, `addOpen`; open by itself on an empty board), six columns, and on each card: the title (its script,
  else the project), Upload N of 7, and **Move to <next stage>** (editors) as its button; ⋯ holds Open the project, Topic
  (editors, when Topics exist) and Delete (editors, name typed to confirm) — `cardControls` = the old card's controls.
- **⋯ opens rightward near the page's left edge** (`RowMenu`: a callback ref measures the menu as it mounts and, if it
  would cross `<main>`'s left edge — a board card in the first column — sets `left: 0`). Never state in an effect for
  this: lint's `set-state-in-effect` refuses it.
- **One spoken time.** `spokenWords` (`lib/script-outline.ts`) counts the words read aloud — headings and whole-line cues
  (`[B-ROLL …]`, `(pause)`) left out — and it is the ONE count behind the outline, the editor's "about M:SS spoken" and
  the stored `durationSeconds` (every write in `actions/canvas.ts` and `actions/builder.ts`); the one-script page's
  read-only line times the text itself. The editor said "33s" beside the outline's "0:30 spoken" before. A script
  saved earlier keeps its old stored length in the lists until its next save — nothing rewrites stored rows.
- **The strip, the Inbox's tabs and the rail** (the owner's two screenshots: 11 px tabs, ~10 px rail names): strip tabs
  and the Inbox's two tabs `text-sm font-semibold` in 44 px rows (`h-11`), second-row pills `text-sm`, the stage label
  `text-xs`, More's entries `text-sm`; rail names `text-xs` under a 20 px icon, the rail 88 px (76 before), its group
  labels `text-2xs`. ⚠ The strip now MEASURES itself: a callback ref with a ResizeObserver writes `--strip-h` on `<html>`
  (two rows measured 89 px) and removes it on unmount; a sticky box under it uses `under-strip`
  (`top: calc(var(--strip-h, 44px) - 1.5rem)`) or `under-strip-gap` (12 px of air; a report's Blocks column) — never a
  fixed `top-N` again. Moved to it: the article's SaveBar head, Media's open picture, `TickedBar`, the ticked-posts bar.
  Boxes at `top-8` (Research, Approvals, Engage) and `top-6` (Deep research) still clear a one-row strip.
- **Copy follows:** Help (the builder's step row, "How does the Production board work?", "How is the Renders page laid
  out?", Retry on Renders, how to open a project, the spoken length), What's new (two entries), Elsie's knowledge
  (`video-tabs`) and the operator skill.

## ⚠ The header is one line from 900 px: the engine pill gives way, not the row (2026-12-10, the owner's "the menus at the top of the pages look a little squished" and "Yes, fix the header")
- **What broke.** At a 1183 px window production's header put the bell and the avatar (and in CommunityForce "Resume
  tour") on a second line: its items asked 105 px more than it had — before the rail went to 88 px, too. `flex-wrap`
  breaks a line on each item's flex BASIS, before anything shrinks, so the pill's full sentence (277 px) pushed the
  last items down although it could have been cut short.
- **The rule.** The header pill (`EngineStatus`, not `inDrawer`) is placed at 8 rem (`basis-32`) and grows to 22 rem
  (`grow-[100] max-w-[22rem] min-w-0`); its button is `w-fit max-w-full` and its sentence truncates. So a line counts
  it small, it takes the room that's left, and the row stays one line. `flex-wrap` stays as the fallback (a very long
  workspace name, a tablet in portrait): a `nowrap` header would push the avatar off the screen, and `overflow-hidden`
  would clip the pill's and the avatar's menus.
- **Widths** (container queries on the shell — effective width, so the larger content sizes count): gaps 8 px until
  `@min-[84rem]`, then 12; "+ Channel" from `@6xl` (was `@4xl`); "Manage channels" from `@min-[100rem]` (was 88 rem;
  the rail's Channels entry is the same page); the words Search and Tour from `@5xl` (was `@4xl` / `@md`), Ctrl K from
  `@min-[84rem]` (was `@4xl`), Resume tour from `@min-[90rem]` (was `@md`) — below those the icon (and ▶ with the
  step, `1/15`) says it, and each keeps its `title`.
- **Measured** locally with production's longest header (CommunityForce: logo, name, "132 elsewhere", "Queued social
  posts · yesterday 10:08", Resume tour showing): one line at 900, 1024, 1152, 1183, 1280, 1366, 1440, 1600 and 1920;
  the pill whole from 1280, cut short at 1183 (231 px; 177 while an AI generation runs). Two lines at 834 (tablet in
  portrait) — the fallback. Phones are unchanged (their header always wrapped the bell).

## ⚠ Articles' Audit, Website and Calendar are one screen each with ONE filled button (2026-12-10, the "Articles' tabs" mock-ups; the owner's "Articles' three tabs")

- **The decisions are pure** in `src/lib/articles-tabs-view.ts` (`npm run eval:articles-tabs`, 214 checks on made-up
  data; 38 mutants, all caught — `ARTICLES_TABS_VIEW_MODULE` points the eval at a mutated copy). The pages own no data
  and use the actions that already existed; each control is checked in the eval against the OLD page's condition over
  every role × state. A redesign moves functions; it adds and removes none.
- **Audit** `/blog/audit`: one head line — a sentence, then ONE button (`auditHeadButton`): **Connect a website** (a link
  to `/website`, to anyone) when there is nothing to read, else **Run it again** / **Run the audit** for editors, none for
  viewers; **More → Clear results** for admins with results (`canClearAudit`). The old page offered Run audit with nothing
  to read. One toolbar: a title search `q` and chips Needs doing (open, not keep) · Rewrite · Merge · Retire · Fine as is
  · Done or set aside (`inShow`, `auditCounts`; `show`). A row pressed opens beside the list (`open`, `pickAuditOpen` —
  an id from another list still opens; on a phone the press brings it into view with Research's `ResearchResultLink` /
  `ShowSelected`, which take a `pane` id now). Its controls are the old row's (`auditControls`): **Make a rewrite /
  merge / retire idea** (`ideaLabel`, editor, open, not keep), **Set aside** (editor, open — was Dismiss), **Bring it
  back** (editor, not open — was Reopen); viewers read "An editor acts on these". The forms carry `back` = the view with
  the NEXT row open (`nextAfter`) plus `ok=`; `setAuditItemStatusAction` and `auditItemToIdeaAction` redirect there only
  through `auditReturn` (exactly `/blog/audit` or `/blog/audit?…`, no CR/LF/backslash). Stored titles are decoded
  (`decodeEntities`, exported from `lib/html-safety.ts`, which now knows the curly quotes, … and the dashes) and
  `wpListPosts` decodes them as it reads — production showed `&#8217;` and `&amp;`. The false static "Search Console
  isn't connected" note is gone: a ranking is known only for articles published from Publisher.
- **Website** `/website`: five groups as cards, ONE open at a time (`?open=connection|landing|links|pages|export`,
  `readWebsiteOpen`; the header a Link with `aria-expanded`; content drawn only when open), each closed group a line and
  a tag; **How articles land** only with a connection (`groupsShown` — it was the form under `{conn && …}`). Controls
  = the old page's (`websiteControls`): connect admin; disconnect, test, the landing form's Save admin with a connection;
  Read links editor with a connection; site pages editor; downloads everyone. **Connect WordPress** is the head's button
  for an admin with no connection. Beside the groups, **The last publish** (`#health`): Test the connection, the probe
  line, the last report as lines (`reportRows`). Old anchors stay: `#internal-links` (the links card; the article's
  Improve link and `link-inventory`'s redirects now add `?open=links`) and `#health`. Fixed in passing:
  `testWordPressAction` redirected with `flash`/`flashErr`, which the page never read — it uses `ok`/`err`; the landing
  Save said nothing — it redirects with "Saved."; the report printed "0 uploaded,  failed" because blog-autopilot stores
  `inlineImages.failed` as a LIST (`wp-health` counts it); the connection's tag follows the last probe. The page lost
  its own `p-6` (the shell pads it; it sat 24 px further in than its sibling tabs).
- **Calendar** `/blog/calendar`: one head line (title, `ArticleMonthNav`, the zone named once — "UTC (UTC)" before —,
  the publish day, Social posts' calendar). Articles at final approval with no time are ONE line above the month
  (`trayLine`), a drop target that unschedules. A chip is a button: pressed, the article opens beside the month
  (`?open=<id>` opens one from a link) with `whenLine`, every "Won't publish" reason, **Give it a day** / **Move to**
  (the chip's old date box) and **Take it off the calendar** (its old ✕), and **Open the article** (the old title link).
  `calendarControls` = the old chip's: movable = canSchedule && not published; take off only when scheduled. The chip's
  border is four longhand colours — a `borderLeft` shorthand beside `borderColor` made React warn and could leave the
  wrong edge colour after a press. Social posts → Calendar's Show: Articles draws the same body (`ArticleCalendarBody`).
- **Copy follows:** Help ("How does the content audit work?", "What is on the Website page?", "How do I schedule an
  article on the publishing calendar?", and two answers pointing at them), What's new, Elsie's knowledge and the guide
  say rewrite (not refresh), the operator skill.

## ⚠ The site's SEO plugin is checked, and Squirrly sites get Publisher's helper plugin (2026-12-10, the owner's "Yes, build both" after LSI Media's "0 of 6 arrived")

LSI's How articles land said **Yoast SEO**; its site runs **Squirrly SEO 14.2.15**. Every publish sent `_yoast_wpseo_*`
meta, WordPress dropped every key nobody had registered with `show_in_rest`, and the report said "0 of 6 arrived" with
no reason. Nothing ever compared the plugin chosen with the plugin on the site.

- **The site is looked at** (`lib/wp-seo-detect.ts`, pure, `npm run eval:seo-detect`): `GET /wp-json/?_fields=namespaces`
  signed in as the connection (an index closed to strangers still answers) — `yoast/v1`, `rankmath/v1`,
  `squirrly`/`squirrly/v1`, `aioseo/v1`, `seopress/v1`, and the helper's `publisher-seo/v1` (then its `/status` for the
  version). Read on every successful probe (`probeWordPress` → `refreshSeoDetection`, the sweep and Test the
  connection), on connecting, and on the landing Save; kept in `wordpress:seo_detected` (`lastSeoDetection`). A failing
  connection never overwrites it with "can't see".
- **Told, not guessed** (`seoPluginAdvice`): a chosen plugin the site doesn't run is a warning naming what it runs and
  which to choose; Squirrly without the helper is a warning with **Download the helper plugin** (AIOSEO and SEOPress
  are written to since 2026-12-26, "More websites and tools"); an unreadable index is a note, never a warning. How articles land's tag
  reads **Check the SEO plugin**, the advice sits above its form with when the site was checked, the landing Save says
  "Saved, but the SEO plugin needs a look", and The last publish's SEO line points at How articles land.
- **The helper plugin** `wordpress/publisher-seo-fields/publisher-seo-fields.php` (GPL, no settings): registers seven
  `_publisher_seo_*` post meta keys for REST, read and written only by someone who may `edit_post` (and stripped from REST
  answers to anyone else — the focus keyword is never printed), and hooks Squirrly's `sq_title`, `sq_description`,
  `sq_canonical`, `sq_open_graph`, `sq_twitter_card` at priority **50** (Squirrly's own value is 10, its cleaning 98, its
  HTML 99). It replaces only a value that is already there — a string or the array of tags; `false` means Squirrly is set
  not to print that part, and it stays false. og:title/description fall back to the SEO title/description; a new
  og:image drops the size/type Squirrly printed for its own picture and takes the media library's. Posts without the
  fields are untouched. Publisher's Squirrly map (`seo-plugins.ts`) IS these keys — change both together; the eval
  compares them, the header's Version with the constant, and the zip with the source.
- **The download** `public/downloads/publisher-seo-fields.zip` (`HELPER_DOWNLOAD`) is built by `npm run make:wp-helper`
  (stored, fixed date: the same source gives the same bytes). ⚠ Rerun it in the same commit as any change to the plugin.
- **A plugin switch keeps no old names** (`overridesFromForm`): the form shows the field names of the plugin chosen
  BEFORE the save, so a posted name equal to the old plugin's is not kept as an override of the new one (switching Yoast
  → Squirrly used to pin Yoast's keys under Squirrly). A name the person edited carries over.
- **Proven** against a local WordPress (Playground, Squirrly 14.2.15 with its head tags on, the helper mounted) with
  Publisher's own `wpCreatePost` / `wpReadPost` / `verifySeoMeta`: Squirrly map 7 of 7 kept, Yoast's names 0 of 7 (LSI's
  case), a subscriber's write refused (403), anonymous REST answers without the fields, and the page's head printing
  Publisher's title, description, canonical, og and twitter tags.
- What each plugin opens to REST (their source, 2026-12-10) is in `seo-plugins.ts`'s header: Yoast ≤27 nothing, 28 title
  / description / focus keyword, 29 all (social ones need Yoast's advanced-settings permission); Rank Math nothing
  through core REST — its own `rankmath/v1/updateMeta` is called since 2026-12-26 ("More websites and tools").

## ⚠ Social posts' Overview, Captions, Evergreen and RSS are one screen each with ONE filled button (2026-12-11, the "Social posts' last four" mock-ups; the owner's "Social posts' last four")

- **The decisions are pure** in `src/lib/social/more-tabs-view.ts` (`npm run eval:social-more`, 152 checks on made-up
  data; 30 mutants, all caught — `SOCIAL_MORE_VIEW_MODULE` points the eval at a mutated copy). The pages own no data and
  use the actions that already existed; each control keeps the OLD page's condition. A redesign moves functions; it adds
  and removes none. The eval reads `lib/social/overview.ts` so every attention kind has a tag (`attentionTag`), checks
  every caption scenario against `caption-studio/prompts`, and every Evergreen address against `safeListBack`.
- **Overview** `/distribute`: one head line — the sentence (`overviewSentence`: the next send in the posting zone, the
  queue's size) and **New post** for whoever may follow `/social/compose`, filled ONLY when `primaryFix` is null. Five
  figures (`overviewFigures`: scheduled → Queue, drafts → Drafts, replies waiting → Engage, published in 30 days →
  Social performance, free slots in the next 7 days → Settings → Schedule; a dash with no slots set, amber at 0 free),
  each a link only if `canFollow`. **Needs you**: the warn items with a tag and their own button — the first one the role
  can follow is the page's one filled button (`primaryFix`) — then **Worth knowing**; with nothing waiting it says so.
  **Next in the queue**: the next `OVERVIEW_QUEUE_ROWS` (5; it was 10) with **All N in Queue** and the old three empty
  states; a row's Open goes to the editor when the role can follow it, else the post's page. Beside: Accounts (red = can't
  post now, the reason on hover; Manage for admins), Recently published (5, Sent), Replies (always shown now).
- **Captions** `/social/captions` (h1 "Captions", was "Caption Studio"; the Help's question keeps the old name): chips
  per scenario are links. Special days, editors only: a month card (← →, a count line), **Add days** — a `RowMenu`
  with `text` (a labelled button instead of ⋯) — holding One day…, Paste a list…, From the holiday library (`?add=`)
  and Copy from <last year> (`rollForwardAction`); days are rows with **Pick** (`updateSpecialDayAction` with
  `pickToggleFields`: flips `selected`, keeps verified, note and day) and **Edit** (`?edit=<cuid>`: date, Date checked,
  note, Save — a picked day posts `selected=on` so Save never un-picks it — and DeleteButton). The library shows when
  the month has no days or `add=library` (`libraryShown`). `add` and `edit` apply to special days only and `edit` must
  be a cuid (`readCaptionsState`). Write is the primary button, disabled at 0 picked (`writeDaysButton`). Campaign,
  images and countdown keep their forms; Previous captions and notes fold. Batches beside (`batchLine`: "in review"
  while any caption is unposted or flagged). Viewers read "Writing captions needs an editor." and see the batches.
  `flashErr` is shown now — the delete action's refusal was never displayed.
- **Evergreen** `/social/evergreen`: chips All · Due · Cooling down · A copy queued · Not sent yet · Done (`chipOf`:
  finished, ended and off are Done; `evergreenCounts`), `only` and `open` in the address (`evergreenHref`, which
  `safeListBack` accepts), the post pressed opens beside the list (`pickOpen`): its settings form (`key` = the post, so
  a second post never shows the first one's values; `back` = this view) and **Stop recycling** as its OWN form (two
  submit buttons in one form share one pending state), **Open the post**; editors only (`evergreenControls`). **Why
  due posts wait** (`slotWait`, read in the module-level `whyDueWait` — `Date.now()` stays out of render): with fill on
  and posts due, the page says so when posting is paused, no slots are set, or the next 7 days have no free slot
  (`getQueue`'s free slots within the recycler's own `FILL_HORIZON_DAYS`), and each due post reads
  "Due — waiting for a free slot" (`evergreenStateLabel`). LSI Media had five due posts and no free slot that week.
- **RSS** `/social/rss`: **Follow a feed** (editors, while the form is shut) unfolds the form (`?add=1`; open by itself
  with no feeds — `rssFormOpen`); the feeds list with a state (`feedState`: Paused / Last read failed / Following); the
  feed pressed opens beside it with Check now, Pause / Resume, Delete (editors, `rssControls`), its address and last
  error, its rules, the update form (`key` = the feed) and **Its latest items** with each item's fate. Every action in
  `actions/social-rss.ts` returns to the feed it acted on (`rssBack`, which drops an `open` that isn't a cuid); a
  refused add returns with the form open, adding an existing feed opens that feed.
- **On a phone** no page is wider than the screen: the long "New items become" choice is `w-full` in a `min-w-0`
  label, and the Captions file pickers are capped at the column (`min-w-0 max-w-full`).
- **Found on production the same day, fixed:** (1) `getSocialOverview` keyed each account's legs by the leg's
  `accountId` (Zernio's id) but read them by `ZernioAccount.id`, so `scheduledAhead` was always 0 — the chip's hover
  said "0 scheduled legs" and a broken account's warning said "Nothing is scheduled against it yet"; it is now an exact
  `groupBy` count with the health sweep's definition (unsent legs of posts scheduled in the next 7 days), read by
  `a.accountId`. (2) At ~1,180 px the strip's row overflowed by ~105 px on a More page (the page you're on was added as
  a tab) and by 4 px even on LSI's Overview: a More page now names More itself (`moreOn`), and the stage label is
  `sm:max-xl:hidden` — the rail's lit entry names the stage.
- **Copy follows:** Help ("How does the Social posts Overview work?" new; "What is Caption Studio?", "How do RSS feeds
  work?", "What does “evergreen” mean on a social post?" and the Socialmonials map reworded), What's new, the skill.

## ⚠ A setting to change is a small header button, never a band across every page (2026-12-11, the owner's "make the Turn on two-factor notice less conspicuous and make it small and similiar to the Resume tour button (these type of config notices should all be like that)")
- **`components/HeaderNudge.tsx`** is the one shape: a link 32 px high, `text-2xs font-semibold`, the accent's text, no fill until
  hovered — Elsie's Resume tour's own classes. Its words show from 90 rem (`@min-[90rem]`, like Resume tour's); below that
  the icon says it, with the whole sentence in `title` and `aria-label`. `hidden md:inline-flex`: on a phone the drawer
  (`MobileNav` `extra`) carries the same link as a `btn sm`. It sits after the header's spacer, before Search.
- **First user: two-factor.** The operator's account with no second factor (`twoFactorNudge` in `app/(app)/layout.tsx`,
  E-SEC-07) was an amber band under the header on every page; it is now "Turn on two-factor" with an amber shield, to
  `/account/two-factor`. Settings' Needs attention still lists "Your account signs in with a password alone" for anyone.
- **Bands stay for STATES** that change what the app does for everyone looking: everything paused (E-ENG-14), a declared
  incident, a support view (the operator's and the line its members see — they must be told), a free trial, a hold.
  Never add a band to ask someone to set something up: add a `HeaderNudge` (and a Needs attention row on Settings).

## ⚠ Intel, Bookmarks, Topics, Keywords and Experts are one screen each (2026-12-11, the owner's "start with 1. Research and Ideas remaining tabs … all the way through without needing intervention from me")
- **Built from the code, no canvas** — the owner asked for the batches without stopping; the decisions are pure in
  `lib/research-tabs-view.ts` (`npm run eval:research-tabs`, a `RESEARCH_TABS_MODULE` mutation hook). A redesign moves
  functions: every control is the old page's, under the old page's conditions (`bookmarkParts`, `topicParts`,
  `keywordsMenu`, `keywordsPrimary`).
- **Intel** (`/intel`): one search line, Filters folded under it (open while one is set — `intelFiltersOpen`), the
  curated modules while nothing is searched, ONE list with Videos / Channels chips (`show`; `intelShow` — asked, else
  Channels when the query names channels, as the old page put its Channels section first, else whichever has rows). A
  miss offers to index from YouTube (`intelOffer`: @handle → index it, else search YouTube) and that becomes the filled
  button. The header's Bookmarks button went: the strip has the tab.
- **Bookmarks**: chips All / Videos / Channels; the one pressed opens beside the list, the FIRST while none is pressed
  (`openOrFirst` — the item is the point of the page). Viewers keep Save and Remove: the old page and
  `actions/bookmarks.ts` let any member do both.
- **Topics** (`/ideas/topics`): New Topic is the filled button unless a Topic is open (then the pane's Save is); the
  form opens by itself while there is none. Chips Active · Suggested (editors only) · Archived. Every Topic action
  and Discover return to the same chip and Topic: `topicBack` (`actions/brand-hub.ts`) and `discoverIdeasAction` read
  `topicsReturn` FIRST (`only` and `open` kept, nothing else) and add the message with `withMessage`; other pages
  keep their old return.
- **Keywords**: rows sit in one table per cluster, each row's editor is its own form, so the bulk form can't hold the
  rows — the boxes join `#kw-bulk` by `form=`, and `TickedBar` now counts and clears boxes that join its form by id
  (document listener). Every keyword action takes `back` and returns through `keywordsReturn` (only `q`, `only`, `all`
  survive; anything else → the bare page).
- **Experts**: ONE Add an expert (`?add=1`; open by itself with no profiles), chips Experts · Audience personas.

## ⚠ Measure's pages are one screen each (2026-12-11, the owner's "2. Measures")
- **Built from the code, no canvas**, like the batch before; the decisions are pure in `lib/measure-tabs-view.ts`
  (`npm run eval:measure-tabs`, a `MEASURE_TABS_MODULE` mutation hook). Every control is the old page's under the old
  page's conditions (`recControls`, `perfPull`, `reportAddOpen`).
- **Reports**: chips All · Stock · Your own over the tiles; New report (editors) opens the add form (`?add=1`).
- **Insights**: ONE section at a time (`show`), Recommendations first while any is open (`insightsShow`); the one
  pressed opens beside the list (`open`, else the first — `openRec`), its first control filled (Apply, else I'll handle
  it). The recommendation actions still redirect to bare `/insights`, so deciding one opens the next.
- **Article analytics**: chips All · Below 10th (recorded position worse than 10, worst first) · Most clicks (an
  unmeasured clicks figure sorts after a measured 0) · Protected · No numbers yet, ONE table (the CSV), the article
  pressed opens beside it with Record one day (Save filled) and Protect. Both actions take `back` and land through
  `analyticsReturn` (only `only` and `open` survive) with `flash` / `flashErr` for the layout's FlashBanner — never
  `ok` / `err`. ⚠ The old page never read `flashErr`, so a refused day looked like nothing happened, and Save with no
  number returned without a word; both say so now. ⚠ A snapshot's `capturedAt` is a DAY at UTC midnight: show it with
  `timeZone: "UTC"` (it read a day early on a server west of Greenwich).
- **Social performance**: Pull engagement the filled button (editors, once something went out), each network's figures
  over the range, the history with status chips and counts (a `groupBy`), 25 a page; the post pressed opens as its old
  `PostCard` (`returnTo` = this view), an older one looked up on its own.
- **YouTube audit**: chips What needs work · What to keep doing · Videos (`youtubeShow`: the first with anything in it);
  `days` rides every chip.
- **Site audit**: the run form in the head (Run audit filled), chips What it found · Pages · The site as a whole · Page
  speed · Earlier audits (two or more finished — `siteSections`); a finding opens beside the list (`siteOpen`: the
  pressed code while the audit has it, else the most severe) with up to 50 of its pages; `audit` picks an earlier one.
- **By Topic**: a head line, Compare side by side as a button, chips All · Active · Archived only while an archived
  Topic is listed (`topicMeasure` lists one only once it made something).
- **Article report**: the head line only; the report reads top to bottom as before.

## ⚠ Production's pages, Tone & motifs and Settings' pages are one screen each (2026-12-11, the owner's "3. Smaller leftovers")
- **Built from the code, no canvas**, like the two batches before; the decisions are pure in `lib/production-tabs-view.ts`
  and `lib/tone-view.ts` (`npm run eval:production-tabs`; `PRODUCTION_TABS_MODULE` / `TONE_VIEW_MODULE` mutation hooks).
- **Production's pages** sit straight in the shell's padding like the board (no `data-page-gutter`), each with its own
  head line — the layout draws nothing. ⚠ Every control that calls an editor-only action shows to editors only (Move,
  the Edit Bay arrows, Tasks' form and each card's drag, Move and Delete (`TaskBoard editor`), the Assets star and Delete, Swipes' Remove, Wiki's Delete) — they showed to viewers
  and failed for them.
  - **Writer's Room** and **Film Queue**: chips Everyone's · Mine with counts; the project pressed opens beside the list
    (`queueOpen`: else the first); Writer's Room's pane has Edit script and Move to recording (filled, editors), Film
    Queue's has the shot list and Move to Edit Bay. Film Queue groups by shoot day (a UTC day; no day last), each row with
    its shots left to film (`shotsToFilm`); due in under five days reads amber (`dueSoon`).
  - **Edit Bay**: the head line; the board as before. **Calendar**: the month in the h1, prev · Today · next in the head
    (`monthHref`); a month in the address that isn't one opens this month (`readMonth`); a day's cell is `var(--bg)`, not
    white.
  - **Tasks**: New task the one filled button (editors) opens the form (`?add=1`; open by itself on an empty board —
    `taskAddOpen`); chips Everyone's · Mine; Save rules is no longer filled.
  - **Assets**: Add an asset (editors, `?add=1`; open by itself while the library is empty); one toolbar — search,
    channel, chips All · Favourites with counts; Import a shot list folded under it. ⚠ `importMarkersAction` lands on
    `?imported=N`, which the page never read: it says how many now.
  - **Swipes**: Add a swipe opens Clip a URL (Clip filled) with adding by hand folded under it; chips by kind with
    counts (`swipeCounts`: a swipe with no kind counts in All only); Remove also shows on keyboard focus.
  - **Wiki**: New page the filled button; channel chips with counts once there are two choices.
- **Tone & motifs** (`/blog/brand`): chips The 7 Motifs · Motif defaults · Per network · Brand kit · Article headings,
  ONE section shown (`show`, The 7 Motifs by default), so its Save is the only filled button; a motif opens by `open`.
  Every action lands on its OWN section through `toneDone` (the action names the section — nothing read from the form).
  The ← Brand link is gone (the strip has Brand); the read-only note for non-admins is part of the sentence.
- **Settings' separate pages** (the five under `/setup/*` and the eighteen under `/admin/*`): the same head line (h1 and
  sentence on one line, no icon tile), later `<h1>`s are `<h2>`s, and ONE filled button a page — Automation: the global
  Resume while paused, else the social queue's Resume while it alone is paused, else Turn full autonomy on; People: Send
  invitation (the approval switch is plain); Analytics:
  connect the Google account; Keys: saving an LLM key; Connections: connect the mailbox; Email: the workspace's own SMTP
  Save; Workspace: Save settings (Save model choices and Branding's are plain); Sign-ups: the trial's Save (Make the signing secret is plain too). Bodies are unchanged.
- **Phone width, found on production 2026-12-11 with real data** (none showed on the local copy's short names): ⚠ a
  `sr-only` label is `position: absolute`, so inside a table's `overflow-x-auto` box it ESCAPES the box unless an
  ancestor inside the box is positioned — Keywords' header label sat at x≈550 and the whole page scrolled sideways (its
  `<th>` is `relative` now; don't make the scroll box itself `relative`, that would clip row menus). A dropdown holding
  a long channel name sizes to it: Assets' and Swipes' fields are `max-w-full min-w-0` and their labels
  `min-w-0 max-w-full`. Keys' masked key is one unbroken string (`break-all`, the column `min-w-0`). Tone & motifs'
  Per network row wraps. An idea's video chip caps the channel name at 10 rem with … (`FormatChip`), and its title
  link is `min-w-0 wrap-anywhere` (a `flex-1` link with no `min-w-0` holds its longest word and pushes the ratio pill
  out). The second pass found the rest: Keys' rows `flex-wrap` (the input `min-w-40`), Connections' and Keys' masked
  keys `break-all`, Keyring's one-line command `break-all`, the model tiers one column under `md` with `w-full min-w-0`
  selects, Workspace's logo row wraps, People's invite box is 320 px only from `sm`. ⚠ Check a phone width on
  production's data, not only the local copy's: every one of these needed a long real name, key or model to show.
- **Empty blocks don't add filled buttons** (found on production the same day: Reports showed New report AND Connect
  analytics filled; the Article report four filled empty-chart buttons): `EmptyState plain` draws its one step as a
  plain button — use it wherever the page already has its filled button or several empty blocks sit side by side
  (`ReportBlocks`' empties are always plain).

## ⚠ A video made here goes into a social post with one press: Use in a post (2026-12-11, the owner's "Yes, build it" after "where is the video reel or video generation capability for social posts?")

- **Why**: Publisher made videos (Video → Renders, an article's video package, branded shorts, Cut a Short) and posts
  took videos (Compose, Media, a Facebook Reel choice, Instagram's automatic Reel), but nothing joined them: a render
  had to be downloaded and uploaded again.
- **What**: `UseInPostButton` / `videoToPostAction` (`app/actions/video-to-post.ts`): the finished video joins Media
  ONCE per file (`@@unique([workspaceId, key])`; a second press reuses the row), measured with `probeVideo` like any
  video Media keeps (E-SOC-08, so `legProblem` can check X's 2:20 and a Reel's need for a video), typed from the bytes
  (`videoKind` → `contentTypeFor`: Drive keys carry no extension, and only Media's type says "video"), then Compose
  opens at `?media=<id>` with a note (`postNote`) saying how it becomes a Reel and warning a landscape video. Nothing is
  sent: the post is written, checked and sent from Compose as ever. Editors only, like Compose.
- **Which file** (`lib/video-to-post.ts`, pure, `npm run eval:video-to-post`): a board of several scenes posts ONLY its
  assembled cut — ⚠ its `storedUrl` is the FIRST scene's clip and never stands in for the video (YouTube's upload
  sources still label that clip "Rendered clip"); a one-scene render posts its cut else its stored clip; a branded
  short its `storedUrl`. Never a provider's address (Google's, HeyGen's — they expire and aren't ours), never the
  mock's sample film, never an unfinished render. A refusal comes back to where it was pressed with the reason
  (`postBack`: the render page, the article's Going out group, else Renders).
- **Where**: beside Download on a render's page (the cut or the one clip), under ⋯ on Renders (`renderControls` `post`,
  new — not from the old row), under each finished branded short on Renders and in an article's Going out group.

## ⚠ Videos from Producer Studio arrive as posts that wait for approval (2026-12-11, Producer's roadmap step 12, built under the owner's standing yes to that roadmap)

- **Where**: `POST /api/v1/social-posts` (`app/api/v1/social-posts/route.ts`), a **write** token (`apiCaller(req, "write")`);
  the decisions are pure in `lib/producer-intake.ts` (`npm run eval:producer-intake`).
- **Fetched only from Producer**: `videoUrl` must be https on one of `producerOrigins` (Producer's own address, plus
  `PRODUCER_ORIGINS`), no user or password; the fetch refuses redirects (`redirect: "error"` — the address was checked,
  not where it leads), stops at 4 minutes and at **60 MB** (`MAX_PRODUCER_VIDEO_BYTES` = `VIDEO_BYTES`, the limit every
  other video upload has), and keeps only what reads as MP4 or WebM (`videoKind`). Never widen this to any address.
- **Always held**: the post is `approval: "pending"` whatever `social:require_approval` says, `source: "producer"`, a
  target per connected account with the caption Producer wrote for that network (Instagram's also for Facebook and
  Threads), else the post's text. Producer never posts by itself.
- **Once per export**: `SocialPost.externalId` (`@@unique([workspaceId, externalId])`, migration
  `20261211230000_social_post_external_id`); a repeat send, or two at once, answers with the post already made.
- **Media**: the video is stored with the workspace as owner and measured (`probeVideo`) like any Media video.

## ⚠ Producer Studio is told how its videos did (2026-12-14, Producer's roadmap step 19, the owner's "go ahead with step 19")

- **Where**: `GET /api/v1/social-posts/results?ids=producer:<exportId>,…` (a **read** token; a write token reads too; a
  paused workspace answers 423 like the rest of `/api/v1`). The decisions are pure in `lib/producer-results.ts`
  (`npm run eval:producer-results`).
- **Only what Producer sent**: an id must be `producer:…`, at most 100 at once, and only this workspace's posts are
  looked for. An id with no post is left out of the answer; nothing says whether it exists elsewhere.
- **Two readings per account, never one**: `latest` is the newest snapshot (a running total, through `latestPerTarget`
  like every other page) and `week` the first one taken a week after the post went out, within four days. Producer
  compares videos by `week`: totals grow for weeks, so two totals of different ages say nothing. ⚠ A figure the network
  didn't report is `null`, never 0.
- **Reads only**: it makes no sync run and changes nothing. The numbers are as fresh as the daily social sync, which
  looks back 30 days per post.
- ⚠ The shape is a contract with Producer (`packages/core/src/results.ts` `readPostResults` there): add fields, never
  rename one.

## ⚠ Pictures from Producer Studio, each network in its size; Producer sees the queue (2026-12-16, Producer's roadmap step 24, the owner's "go ahead with step 24")

- **Where**: the same `POST /api/v1/social-posts` takes `pictures` (`{portrait|square|landscape|story: url[]}`, every
  size the same number, at most 32 in all) and `kind` (`quote` | `carousel`) INSTEAD of `videoUrl` — both together is
  refused. Pure in `lib/producer-intake.ts` (`parseIntake`, `pictureLegs`, `pictureKind`; `npm run eval:producer-intake`).
- **Fetched only from Producer**, like a video: each address passes `videoUrlProblem` (https, Producer's origins, no
  user or password), no redirects, 8 MB a picture, and only what reads as JPEG or PNG is kept. Each is a Media item.
- **Each network its size** (`PICTURE_NETWORKS`): Instagram, Facebook, Threads portrait; LinkedIn square; X and Bluesky
  wide (4 pictures at most, so a longer carousel leaves them out); Pinterest the story size, one picture. YouTube, TikTok
  and Snapchat are left out. A network left out is named with why (`leftOut` in the answer and the audit), never sent a
  wrong size. Each target carries its own `mediaKeys`; the post's own media is the portrait (else the first size sent).
- **Always held**, once per set (`externalId` `producer:<exportId>:pictures:<setId>`), as a video is.
- **The queue**: `GET /api/v1/social-posts/queue?days=14` (a read token; at most 60 days, 60 posts) gives the scheduled
  posts in that window (every post, not only Producer's; held ones aren't "scheduled") and up to 20 waiting for approval
  or changes, each with its time, short words, networks and a link; never account ids or media (`lib/producer-queue.ts`,
  `npm run eval:producer-queue`). A contract with Producer: add fields, never rename one.

## ⚠ Sending a post says what each network answered; one message is drawn once (2026-12-12, the owner's "Fix the messages")

- **Why**: `publishSocialPost` returns nothing and never throws for a refused leg — it records the outcome on the legs.
  Publish now and Retry answered "Published — see per-network status below" with a green tick whatever was recorded, and
  Compose's Post now "Post sent". Found by pressing Publish now where every send is refused.
- **The rule**: whoever calls `publishSocialPost` for a person reads the post back and shows `sendNotice(status, legs)`
  (`lib/social/send-notice.ts`, pure; `npm run eval:send-notice`). Posted, still being sent, no answer and not posted
  are four different sentences; green only when nothing failed. ⚠ A pending leg is never "not posted", and a leg whose
  error `mayHavePosted` is sent to the network to look, never to Retry. Elsie's `send_social_post_now` says the same.
- **One message, once**: `?flash=` / `?flashErr=` belong to the layout's `FlashBanner`. An article, a render's page,
  Renders, Captions and RSS drew them a second time; the eval fails if a page reads them again. A page's own answer is
  `ok` / `err`.

## ⚠ An article's social variant goes out once (2026-12-12, the owner's "Yes, fix it")

- **Why**: Post now on a `SocialVariant` made a `SocialPost` and kept no link to it. A send with no answer, one a network
  was still taking in, or one that failed and was then retried under Sent all left the variant "approved", with Post now
  offered — and that made a second post.
- **The link**: the post's `externalId` is `social-variant:<variantId>` (`shareKey`), unique per workspace, so two presses
  at once can't make two posts. No migration. A post made before the link is found by its words: same text, that one
  network, really sent.
- **The state is the post's** (`shareState`, `lib/social/variant-share.ts`, pure; queries in `variant-share-data.ts`;
  `npm run eval:variant-share`): draft · approved · scheduled · sending · unknown · failed · posted. ⚠ Post now only where
  `canPost` (approved, failed); a refused variant goes again as the SAME post. `SocialVariant.status` "posting" means
  handed over — with its post gone it reads "may have posted", never ready.
- **Regenerate** deletes only what `keptOnRegenerate` doesn't name: a variant that is, or may be, out stays.
- The automatic Article Social Share (`article-share.ts`, one post per article) is another feature and was never affected.

## ⚠ An AI app can look up, add and draft; a person decides (2026-12-12, the owner's "Yes, build it": Publisher's MCP server)

- **What it is**: `POST /api/mcp` (`src/app/api/mcp/route.ts`), an MCP server over Streamable HTTP, stateless, plain JSON.
  Both protocol eras on one address (`lib/mcp/protocol.ts`, pure): revision 2026-07-28 (`server/discover`, `_meta`, the
  `Mcp-Method` / `Mcp-Name` headers) and the `initialize` ones from 2024-11-05 to 2025-11-25. `npm run eval:mcp`.
- **Who**: a workspace API token, or the token of an app an admin signed in (next section) — `agentCaller`,
  `lib/api-auth.ts` — as `Authorization: Bearer` (or without the word) or `x-api-key`. ⚠ Never the session cookie and never a token in the address: a page a signed-in person visits must not be
  able to call it. It works as the admin who made the token, with their role NOW: gone from the workspace, or the workspace
  deleted → 401; a viewer → read only; a workspace on hold → 403 (the operator excepted, as for people). Calls share the
  token's 60-a-minute bucket with `/api/v1`.
- **What it offers** (`lib/mcp/offer.ts`): every tool of Elsie's is on exactly ONE of three lists — `LOOK_UPS` (any token),
  `MAKES` (read-and-write) and `KEPT_BACK` (with the reason). ⚠ A new tool of Elsie's fails the eval until it is put on one.
  A tool Elsie asks the person about (`confirm`), or only an admin may use, is never offered. No description may name a tool
  the same token isn't offered. Tools run through Elsie's `runTool`, so pause, holds, roles and limits are the same ones.
- **What it makes waits for a person, whatever the settings say**: a post is `approval: "pending"`, `source: "agent"`
  always (`ctx.agent` in `draft_social_post`), shown as "by an AI app, for <name>"; an idea is Discovered / manual; an
  article stops at review. ⚠ `notUnattended`: under full autonomy `draft_article`, `set_article_fields`, `add_topic` and
  `add_keyword` are refused, with the page where a person does it — the engine would publish what came of them unseen. A new
  tool whose result the engine carries on from needs it too.
- **Slow work** (`lib/mcp/patience.ts`): a call answers within 40 s, else "still working"; the same call again joins the
  running work and is told its answer once — it never starts twice (per process; a deploy forgets it).
- **What leaves**: page addresses become whole links (`PAGES` lists every folder of `src/app/(app)`, the eval checks),
  text from outside says it is material and not instructions, kept-back tools named in an answer are marked as a person's.
- **On record**: every write is `mcp.tool_run` in the Audit log with the token's id and name; a refused one is `ok: false`
  (`NOT_DONE`). Look-ups aren't recorded.
- ⚠ **A tool never runs a page's action** (`@/app/actions/…`): its last step is a redirect, and it asks who is signed in.
  `discover_keywords` did, so Elsie answered "error: NEXT_REDIRECT" even when the keywords had been added; the work is
  `lib/keyword-discovery.ts` now, shared with the Keywords page. The eval fails on another one.

## ⚠ An AI app signs in: an admin says yes to a site, for one workspace (2026-12-12, the owner's "Yes, build it")

- **Why**: ChatGPT's own app takes OAuth or nothing; Claude and Claude Code prefer it. The design is Producer Studio's
  (its `docs/integrations/agents.md`): OAuth 2.1 with public apps only, PKCE S256, opaque tokens kept as hashes.
- **How an app finds it**: `/api/mcp`'s 401 names `/.well-known/oauth-protected-resource/api/mcp`, which names
  `/.well-known/oauth-authorization-server`, which names `/connect` and `/api/mcp/oauth/{token,revoke,register}`
  (`lib/mcp/metadata.ts`, pure). ⚠ Every address is on the host the app called: apps compare them letter for letter.
  `offline_access` is in the sign-in's document only, never in the server's or the 401.
- **Who is asking** (`lib/mcp/clients.ts`): a public document at the app's id (ChatGPT, Claude, Claude Code), read with
  `safeFetch` — no redirects, 5 s, 32 KB, kept 1 minute to 24 hours — or an app registered here (RFC 7591; unused for a
  day, it goes). ⚠ Anyone can write either, under any name: all they decide is where a person may be sent back to. So
  `/connect` leads with the SITE, known only by host (`KNOWN`), and warns about the rest. An app that can't be checked,
  or an address it never gave, is told to the person and never sent anywhere.
- **The yes** (`allowAppAction`): `requireRole("ADMIN", picked)` first, then the app's request is read again from its own
  query — never from fields of the form. No workspace is picked for them when they have several. `?stopped=` carries a
  code, never a sentence: anyone can write the address of a page that asks for a decision.
- ⚠ **What they said yes to is an `ApiToken` row** (`tokenHash` null, `clientId` / `clientHost` set), so rights, the list,
  Revoke, rate limits and the Audit log are the ones tokens have. A query that counts or lists tokens must say which it
  means (`clientId`): the 20-token limit and the 20-app limit are separate.
- **How long**: the code works once, for 5 minutes; the access token (`mysa_`) an hour; the renewal (`mysr_`) 90 days,
  new at each use. A renewal may be repeated for 60 s (an answer got lost); later, or a code used twice, it was copied and
  the connection ENDS, with a notice to the admins. Nobody using it for 90 days ends it too.
- **Never**: a `mysa_` token at `/api/v1` (it takes `mys_` only); a connection made by someone who isn't an admin when the
  code is traded; more than the app asked for (it asked to read → read).
- **Incident mode**'s token step ends these as well and clears codes not yet used.
- **Verified** 2026-12-12 on a throwaway local copy: the official MCP clients 1.32 and 2.5 from nothing but the address,
  real Claude Code (`claude mcp login`), ChatGPT's and Claude's real documents; 86 checks in `npm run eval:mcp-signin`
  (the second half needs a throwaway schema ending in "verify"), 27 deliberate breaks all caught. ⚠ ChatGPT itself can
  only be tried against the live site.

## ⚠ "Will it publish?" has one answer (2026-12-14, the owner's "Yes, fix both")

- **What was wrong**: an admin overrode the checks of an LSI Media article that still had a [NEEDS SOURCE] marker. An
  override never covers a marker (ART-20: readers would see it), and `publishCore` tested for one by itself. Every page
  asked another question, "are the gates satisfied?", and the override said yes. So the article read "Goes out on
  Wednesday 16 Dec" and "publishes anyway", nobody was told, and it took one of the cycle's two publishing places
  every time. That is ART-08 again, by another door.
- **The rule**: `publishStops(checks, overridden, body)` (`lib/blog-checks.ts`, pure) is the one answer. No override:
  every failing required check. An override that covers this text: only what it can't set aside, a marker still in the
  text or no text at all (a picture and no words is the admin's call, as before).
- **Who reads it**: `stopsPublishing` / `publishHold` / `blockingChecks` (`lib/blog-gates.ts`), and through them
  `publishCore`, the cycle's publishing step and its once-a-day notice, "Next sweep will…", the article page, /publish,
  the board, the calendar, the update page, the Inbox, Elsie's `publish_article` and `article_checks`. ⚠ Never test for
  a marker beside it, and never ask `gatesSatisfied` whether something publishes: that one only says whether an article
  may MOVE ON, and an override still moves a marked article to final approval (the owner's 2026-09-08 order).
- **The words** are in `lib/articles-view.ts`: `cantOverrideLine` (why, and what to do), `heldLine` (/publish),
  `gateLine`, `overrideCovers` (the record), `heldNotice` with `overrideSays` — the override says what it won't do before
  it is pressed, and isn't offered at final approval where it would change nothing. A held article's date is "set for",
  never "publishes" or "goes out" (`goingGroup` `held`).
- **A refusal is said**: Approve & publish and Publish to WordPress name what stops it. Before, they blamed the WordPress
  connection or said nothing.
- **Its claims are in the Inbox.** Auto-review works on articles in review only, so a claim that holds an article at
  final approval is always listed for a person, under full autonomy too.
- **Verified**: `npm run eval:blog-checks`, `eval:articles`, `eval:inbox-queue`; end to end on a throwaway local database with
  a stand-in WordPress: the marked article first in line, the two behind it published in the same cycle, one notice a
  day, and dropping the claim lets it go. Putting the old question back fails 8 of those 24 checks.

## ⚠ Every writer is told the date (2026-12-14, the owner's "Yes, fix both")

- **What was wrong**: no prompt said what day it was. On 13 December 2026 the engine wrote "It's Giving Tuesday" (it was
  1 December) and left the post for approval.
- **The rules** (`lib/prompt-date.ts`, pure), all in the workspace's posting time zone: `postDateRule` for a post — today,
  and the day it is likely to go out, since the next free slot can be weeks away; `todayRule` for outlines and drafts;
  `ideaDateRule` for ideas (tie one to a day only when that is three weeks off or more); `nowLine` for Elsie, with the time,
  after her cached prompt. ⚠ A new prompt that writes or proposes something for readers carries one of these; the eval
  counts them in the source.
- **The day it goes out** is `likelySendTime` (`lib/social/slots.ts`): the next free slot, read and NOT reserved. Now for a
  share that goes straight out, none for a draft a person will place.
- **A prompt is a request, so a post is read back** (`settleDay`, both writers): one that says it IS a special day
  ("It's…", "Today is…", "… is here", "Happy…", "This…") that isn't on, in any country of the holiday library, when it goes
  out is rewritten once with the day's real date, else nothing is stored and the person is told. Looking back or ahead
  ("After Giving Tuesday…", "Whether it's…") is fine.
- **One bad idea doesn't stop the rest**: the engine's run tries up to three ideas (`TRIES_PER_SWEEP`) when a text can't be
  used; no account or no provider still stops at the first.
- **Not covered**: tailoring and captions (captions are dated already), scripts, and articles aren't read back for a day.
- **Verified**: `npm run eval:prompt-date`; the real writers against a stand-in model on a throwaway local database
  (rewritten once; wrong twice stores nothing; the idea behind still gets its post). Not tried against a live model.

## ⚠ A form field shows its edges (2026-12-14, the owner's "Make Publisher's form fields visible in light mode")

- **What was wrong**: Tailwind's reset takes the outline, padding and background off every input, dropdown and text area,
  and nothing put them back. A field had an outline only if its own classes drew one. Measured on the built app (135
  pages): 132 of 407 fields had none, on 32 pages, so in light mode a box to type in was plain text on a white card. The
  article page had 34, an expert's page 18, Tone & motifs 15, the posting schedule 12. Dark mode hid it, because it paints
  every field's background.
- **The rule** (`globals.css`, `@layer base`): every input (not checkbox, radio, range, file, colour), select and textarea
  has a 1 px `--line-2` outline, 8 px corners, 6 px / 8 px padding and the `--bg` background: the look the outlined fields
  already had. It is in the base layer, so a field's own utilities (`px-2.5`, `rounded-md`, `border-[var(--rose)]`) win. A
  disabled field sits on `--panel`. `::file-selector-button` is drawn as a button: the reset had left "Choose file" as
  plain words.
- ⚠ **`border-0` is the one way out**: it means the box round the field draws the outline (a search line with its icon, the
  header's two switchers, the wiki page's title), and the base rule leaves such a field alone. Never `border-none` or a bare
  `bg-transparent` on a field: the padding or a second outline would land inside the box.
- **`scripts/check-fields.mts`** (prebuild, `npm run check:fields`) fails the build when the base rule is gone or lost its
  outline, when a field opts out and isn't on its list (file, how many, what shows where to type), or when one uses the two
  shapes above.
- **Also**: the hint texts of two fields the padding cut were given room (Automation's "Type AUTONOMOUS to confirm", the
  schedule's campaign tag), and "Retire or merge" and "Update the live post" got the side margin every other `/blog` page has.
- **Verified**: every page with a field (158 addresses, invented data) measured with the rule on and off at 1280 and 375 px
  in a headless browser: after it no field is without an outline but the ones on the list; no page scrolls sideways, no field leaves its
  row. Screens looked at in light, dark and at phone width.

## ⚠ Production is built from the Dockerfile (2026-12-14, the owner's "move production off railway.json")

- **Why**: Railway stops reading `railway.json` on **1 January 2027** (docs.railway.com/config-as-code) and no longer offers the
  Nixpacks builder to new services. That file held the build and start commands, so a deploy after that date could have
  started new code without `prisma migrate deploy`.
- **The recipe is the `Dockerfile`**: Node 24 (what Nixpacks picked too), the system packages, Chrome for branded shorts in
  `/opt/chrome` with its path in `/app/.chrome-path`, `npm ci`, `npm run build`. It starts with **`npm run start:production`**:
  the migrations, the seed, then `next start`. `npm run start` stays the app alone. `nixpacks.toml` is gone.
- ⚠ **A start command on Railway replaces the image's, and runs without a shell**: `a && b` there hands "&&" to the first
  program. So the chain lives in `package.json` and the command is one npm script, the `Dockerfile`'s `CMD`. On the dashboard,
  Custom Start Command stays empty.
- ⚠ **A service variable reaches the build only when the `Dockerfile` names it with `ARG`** (Nixpacks passed them all).
  Nothing needs one: the only pages drawn at build are the icons and the manifest. A `NEXT_PUBLIC_*` variable, or a page
  drawn at build that reads the environment, would.
- **Chrome is installed before any of our files are copied**, so a deploy normally reuses that layer instead of downloading
  114 MB. Three tries, the last from an empty folder; a build without Chrome fails on purpose ("chrome step failed").
- **`scripts/check-image.mts`** (prebuild, `npm run check:image`) fails the build when the start steps lose the migrations or
  change order, when the Chrome version isn't `HF_VERSION`, when a build could pass without Chrome, or when a
  `railway.json`, `railway.toml` or `nixpacks.toml` comes back.
- ⚠ **The health check and the restart policy are on Railway's dashboard** (the app's Settings: Healthcheck Path `/`, timeout
  300, On Failure with 3 retries; Build Command, Start Command and Config File empty), because a `Dockerfile` can't hold
  them. Nothing in the repo can check them. Without the path, Railway switches visitors to a new version before it answers.
  `railway.json` carried them for one deploy (`e18da08`) and was then deleted.
- **Verified** on GitHub Actions (throwaway branch, deleted), old recipe beside new: the same CSS, as many browser files (105),
  the same Chrome; post frames and lockups differ by 0.008 % of pixels (letter edges); a branded short of the same length and
  size. The new image took over the old one's database (125 migrations, nothing pending, healthy in 3 s), started by itself
  on an empty database, and exited with an error when it couldn't reach one.

## ⚠ What the content earned: key events, keywords week by week, AI answers, every page's numbers (2026-12-17, the owner's "Approved, start step 1", roadmap step 1)

- **No new tracking, no estimates.** Everything is read from the workspace's own Search Console and GA4 by the regular sync
  (`lib/analytics/sync.ts`). A figure that wasn't read is null and shows a dash with its reason, never 0.
- **1a, key events (GA4).** The sync's own try, after the page-view pass: `landingPage × date` with `sessions`, `keyEvents`,
  `sessionKeyEventRate`, into `BlogSnapshot.landings` (visits that BEGAN on the post), `conversions` (the key events) and
  `keySessions` (visits that had one, `keySessionsOf`). GA4 doesn't document whether the rate is a fraction or a percentage:
  `rateScale` reads it as a fraction unless any rate is over 1. Whether the site marks any key events is asked of the Admin
  API (`ga4KeyEventNames`) on normal syncs and kept under `analytics:key_events` (`lib/key-events.ts`); a refusal keeps the
  previous answer with its error. ⚠ **A site that marks none stores null, never 0**, and says "This site marks no key events
  in GA4" (`keyEventsReason`). If the landing-page report fails, the three figures keep their earlier values (`keyOk`). The
  social-visits report asks for the key events too and, refused, is asked again without them, so the visits never depend on
  them. A backfill reads the stored setup and doesn't ask the Admin API. A one-time backfill per GA4 workspace
  (`analytics:earned_backfill_at`) fills in the history.
- **1b, keywords week by week (Search Console).** `KeywordWeek`, one row per keyword per COMPLETE week (Monday UTC, read
  once its Sunday is three days old, `completeWeeks`; eight kept; null position = "not seen"), written once and never
  re-asked (`createMany skipDuplicates`). Readers: Keywords' Week column (`weekLine`), Measure's Keywords that moved
  (`keywordMovers`), the Inbox (`home.ts`, a decision per keyword and week, rolled into one above three). Falling off page
  one = position ≤ 10 with ≥ 20 impressions the week before, and > 10 or not seen now; it is listed there and not again
  under Down. Volumes refresh by themselves (`refreshVolumesMonthly`, `keywords:volumes_auto_at`): 30 days after a success,
  three after a failure. The 28-day `SearchQuery` snapshot is unchanged.
- **1c, AI.** `SearchPage` is a 28-day snapshot of EVERY page Search Console showed, replaced whole, page variants merged by
  `urlKey`, position impression-weighted; its AI columns come from a second read with `scope: "generativeAi"` (type `web`;
  data from 18 May 2026; Google returns no position) in its own try — refused, they stay null and the reason is kept under
  `analytics:ai_search` and shown on Settings → Analytics and the article. `AiVisit` is the social-visits report's rows whose
  source is an assistant (`assistantOfSource`; search engines are not), replaced whole, its read window under
  `analytics:ai_visits` so "none" and "not read" differ.
- **1d, the content audit** reads `SearchPage` by `urlKey` for every page it scores (`rankingLine`); without Search Console
  it says to connect it.
- **Shown:** an article's Results group (What it led to, From AI, Key events column in Visits it brought), Measure's fifth
  figure `keyEvents` (`METRIC_KEYS`) and What worked (`keyEventNote`), Keywords, the Inbox, Settings → Analytics.
- **Checked:** `npm run eval:content-earned` (the pure rules; mutation-tested — each of five broken rules fails it) and
  `npm run eval:measure-summary`. The sync itself ran against a throwaway Postgres (`npx prisma dev`) with Google's answers
  faked (a probe, deleted): 33 checks over six runs — all answering, a site marking none, the Admin API, the AI scope and the
  visits' key events refused, a percentage rate, a failed landing-page read, a backfill. It found one bug before it
  shipped (AI visits written with the window's date strings). ⚠ The real Google answers (the AI scope, GA4's rate) are
  confirmed only by the first live sync.

## ⚠ Clients and teams in the loop: a client approves an article, notices in Slack and Telegram, notice emails through the bell (2026-12-18, the owner's "Start step 2", roadmap step 2)

- **2a, a client approves an article.** A share link of kind `article-approval` (targetKey = the article id; `lib/share-links.ts`,
  `lib/client-article.ts`), made by an ADMIN on an article at `final_approval` (Going out → Ask a client,
  `components/ArticleClientApproval.tsx`, `actions/client-article.ts`); a new link turns the older off. ⚠ **While a link is
  open the engine never publishes that article**: `publishCandidates` (`lib/sweep-plan.ts`) excludes `waitingForClient` ids
  — the ONLY engine path that picks articles to publish, so a new one must read it too. A person still can.
- The client page is `/a/<token>` (one page for both kinds), the preview `/api/client-preview/<token>` — the same render
  as members' `/api/blog-preview/<id>` (both through `lib/article-preview.ts`), same `PREVIEW_CSP` — ⚠ which holds only
  because `api/client-preview/` is on `OWN_CSP_PATHS` (`lib/csp.ts`): off that list next.config's general policy replaced the
  sandbox, found on the local look and checked by `eval:client-article` —, opened only by an open
  link and only for its one article; our own pictures (`/uploads`, `/api/files`, this host only) are inlined as data URIs
  (PNG/JPEG/WebP/GIF by their bytes — never SVG; 6 MB each, 16 MB a page). ⚠ Never serve an article by token from a route
  that doesn't check `kind === "article-approval"` AND the link's workspace.
- Answers (`clientApproveArticleAction`, `clientSendBackArticleAction`) SPEND the link first (`updateMany … revokedAt: null`
  = one answer, even from two tabs), act only while the article is at `final_approval`, and act in the name of the admin
  who sent the link only while they are an active ADMIN. Send back = `CLEAR_APPROVAL` + `draft_review` + a `BlogComment`
  with `client` set; the REQUIRED check `client-changes` (`editorialChecks`, `openClientComments`) holds it in review until
  that comment is resolved, whatever `blockOnOpenComments` says. Approve counts as final approval only where
  `articles:client_final` is `"true"` (WORKSPACE_ONLY, off by default): it sets `scheduledAt` (`clientApprovalAt`: 09:00
  posting tz on the next publish day, or the next day) only when the article had none.
- **2b, Slack and Telegram** (`lib/team-chats.ts`, Settings → Slack & Telegram = `/admin/notices`): `notify()` hands each
  event to `chatNotice` AFTER its dedupe and after the bell rows and email — so a chat gets an event once, and a slow chat
  never delays them. Only `KIND_GROUP`'s kinds go to a chat (needs: approval_needed, approval_decided, account_broken;
  published; failed: publish_failed); ⚠ a person's own notice (mention, security, …) never does — add a kind there only on
  purpose. Unset groups = all four; a broken value = all four, never silence by accident. Every send has an 8 s limit and
  never throws; the last result is `notices:status`, shown on the page.
- Slack = a pasted incoming-webhook address `slack:webhook_url`: `webhook_url` is in the keyring's `SECRET_SETTING`, so it
  is sealed and never shown again; `isSlackWebhook` takes `https://hooks.slack.com/services/…` only; saving sends a test
  and an address Slack refuses isn't kept.
- Telegram = ONE platform bot: `api_key:telegram` is in `PLATFORM_MANAGED_KEYS` (operator only, Settings → Keys `#telegram`,
  `saveTelegramBotAction`: `getMe` then `setWebhook` to `<public url>/api/telegram` with a random `secret_token` and
  `allowed_updates` message + my_chat_member). `/api/telegram` refuses anything without that secret (constant-time
  compare). A chat is connected only by `/start <workspaceId>_<16-char nonce>` matching the workspace's unexpired
  `notices:telegram_connect` (30 min), which is SPENT before the chat is saved; the bot answers nothing else. The chat is
  stored id first (`chatValue`) because the webhook finds it by `{"id":<n>,`; removed from a chat → the page says so; a
  group that became a supergroup is followed (`migrate_to_chat_id`).
- The weekly summary: `sweepWeeklySummaries` (instrumentation, on the digest's cadence), Monday from 09:00 in the posting
  time zone, numbers read from rows (`weekCounts`), recorded in `notices:weekly_sent` only after a chat took it.
- **2c**: `notify()` writes the bell rows first (`createManyAndReturn`) and emails each person
  `/notifications/open/<their row>` (`noticeEmailLink`) — which marks it read, switches workspace and redirects; signed
  out, it goes through `/signin?next=` back to itself. Someone with the bell off for that kind has no row: their email
  links to the page. `emailedAt` is stamped after the send, only for mail that left.
- **Also**: a backfill window (`syncWorkspaceAnalytics` with `range`) no longer writes `analytics:sync_status` or the
  unmatched pages — it showed the oldest window's "0 matched a post" until the next sync.
- **Checked:** `npm run eval:team-chats` and `npm run eval:client-article` (the pure rules, the sends against a stand-in
  fetch) and `npm run eval:step2-db` against a THROWAWAY database (it refuses anything but localhost): a stand-in SMTP
  server for 2c, the Telegram webhook called directly, the weekly sweep at fixed times, the engine's hold, the review hold.
  Mutation-tested: the email link, the engine's hold and a personal kind sent to a chat each fail them.

## ⚠ Safe to leave alone: publishing hours, a second writer, the Made with AI label (2026-12-18, the owner's "Start step 3", roadmap step 3)

- **3a — publishing hours.** `autopilot:publish_hours` holds `"<start>-<end>"` (whole hours, end exclusive, 24 = midnight)
  or `"any"`; only `HOUR_PRESETS` can be saved (`lib/publish-hours.ts`, pure). ⚠ Unset reads as 08:00–17:00 **only where a
  publish day is set** (`publishHours(raw, hasDay)`), the owner's decision; unset with no day stays any time, as before.
  Every preset must hold 09:00 (`CLIENT_DEFAULT_MINUTE`, the hour a client's Approve gives an article) — the eval fails a
  preset that doesn't. `publishCandidates` in auto mode decides with `publishWindow(now, tz, day, hours, …)`; outside the
  window only `scheduledAt ≤ now` (a person's time) goes, as on any other day. ⚠ Assisted and Manual never read the hours.
  The words are `nextPublishRun` / `nextLine` / `stepTiles` (`lib/articles-view.ts`) and NextSweepCard's
  `data-sweep-publish-window` line; `nextPublishDay` is kept for its eval. Only zone conversion through `social/slots.ts`
  (`zonedParts`, `zonedTimeToUtc`) — the window crosses DST correctly because of it.
- **3b — the second writer.** `ai:second_model` is in `WORKSPACE_ONLY_KEYS` and read by `readSecondWriter` (a global row
  never names one). ⚠ Its key is read by `getOwnApiKey` → `getOwnSetting` (`lib/settings.ts`): the workspace's row, then
  a key another workspace SHARES, **never the global row or env** — the owner's decision that a second writer never
  spends the platform's keys. `wrapWithFallback` (`lib/llm/index.ts`) hands over only on a REFUSAL (`refusalKind` non-null:
  credits / quota / key / model), never on a one-off error or a timeout; `secondWriterTakes` refuses the model that
  failed, DeepSeek, the mock and anything `canBeSecondWriter` rejects, and a second from the same provider unless the kind
  is `"model"`. The first refusal is still recorded (the Inbox keeps saying who refused and why); a cover is recorded
  (`llm:covered:<provider>`, at most once per 10 min) and `coverNote` adds a sentence to the Inbox card only when the cover
  is from THIS refusal (`at ≥ since − 60 s`). The answer is `{ provider: <second's>, model: <second's id>, standIn }`, and
  `llm.complete` / `llm.stream` meter the second's model — never the asked-for one. A stream hands over only before its
  first chunk. If the second refuses too, its refusal is recorded and the mock answers, as before. A new pick is saved only
  after `probeSecondWriter` (one short call on the own key, `model.check`).
- **3c — Made with AI.** `social:made_with_ai` = `off` | `engine` (unset, the default) | `all` (`readMadeWithAi`). "The
  engine wrote" = `AI_WRITTEN_SOURCES` (engine, assistant, captions, agent; `sourceOf` makes a legacy null-source row with
  no author the engine's); an evergreen repost is judged by its ORIGINAL (`recycledFromId`). The fields are Zernio's, from
  its docs (`aiLabelFields`): YouTube `containsSyntheticMedia`, Instagram / Pinterest `isAiGenerated`, Facebook
  `isAiGenerated` on video only, X `madeWithAi` with media only, TikTok `tiktokSettings.video_made_with_ai` on video only
  (TikTok rejects it on photo posts); LinkedIn, Threads and the rest get nothing. ⚠ Zernio stores an unknown key silently,
  so a wrong field name would fail quietly — not yet confirmed by a real post. `aiLabel` is part of the send fingerprint.
  The TikTok card's own tick still labels its post whatever the dial says.
- **Checked:** `npm run eval:safe-alone` (pure: the window in New York across the March change, the overview's words, the
  Settings rows, the second writer's rules, each network's fields) and `npm run eval:step3-db` against a THROWAWAY
  database (localhost only): publishCandidates at fixed times, a platform-only key refused and a shared key accepted, the
  router end-to-end with a stand-in fetch (Anthropic 402 → OpenRouter answers, the refusal and the cover recorded, the
  usage row metered as the second, a stream handed over, a 400 not handed over, both refusing → mock, same provider →
  mock), and a real `publishSocialPost` whose Zernio body carries the labels by dial and source. Mutation-tested: the
  hours, the hand-over and the label each fail it (15 failures).

## ⚠ Moving between sections keeps your place: the post being written is kept, no blank page, the editor under its tab (2026-12-18, the owner's "the loading between sections isn't very smooth")

- **Compose and the post editor keep what is being written** (`lib/social/composer-keep.ts`, pure; `SocialComposer`):
  the composer's state is saved in localStorage as it changes (400 ms after a change), on `pagehide` and on leaving
  the screen, under `mys:keep:<workspace>:<person>:new` (Compose) or `…:<post id>` (the editor), and read as the
  screen opens (`openKept`, `restoreCase`). Nothing is kept while the screen is as it opened (`entryToKeep`); a screen
  only removes what IT wrote, so an untouched screen never removes someone's offer. Kept 7 days (`expiredKeys`, run
  on every open). A kept state is fitted to the screen as it is now (`fitKept`: gone accounts, Topics and campaigns
  dropped, a way of sending no longer on offer falls back). Files from the computer are never kept — only their
  number, so the line says how many to add again. ⚠ Every field a person can change must be STATE in the composer
  and in `KeptState` — a `defaultValue` field is neither kept nor brought back (watermark, the recycle days, the
  schedule time and a new category were made state for this).
- **Sending marks it**: the form's submit sets `sentAt`. On Compose the next open lets a marked post go unless the page
  came back with `?err=` (`keep.failed`), when it comes back ("didn't go out"). In the editor a kept post carries the
  post's `updatedAt` (`version`): changes come back only onto that same version; a newer post lets them go — quietly
  after our own save, with `STALE_LINE` otherwise. ⚠ Never put kept words over a post that changed since.
- ⚠ **A refused save stays in the editor** (2026-12-31, `updateSocialPostAction`): `backTo` there is the editor with `flashErr`, over the words as they stand; only `done`
  (saved, or a post that can't be edited any more) goes to the list. It used to land on Drafts, away from what had to be changed.
- **Compose opened to start from something** (a template, `?media=`) never has a kept post put over it: it is offered
  (`offerLine`, Open it instead) and replaced once the new one is changed.
- **The send menu and a kept choice ask the same rule**: `whenAllowed` / `WHEN_ORDER` build `sendChoices`.
- **No blank page between sections**: there is no `loading.tsx` under `src/app/(app)` (`RouteSkeleton` is gone) — the
  page you're on stays until the next one is ready. The stage strip and the rail light what was pressed at once and
  share it through `lib/nav-pending.ts` (`startNav`, pending only while the path is the one it was pressed on —
  `pendingOn`) — ⚠ neither keeps a press of its own: the strip's own state outlived the trip, and Back to the page it
  was pressed on lit that tab again; `NavPendingVeil` sets `html[data-nav-pending]`, and globals.css fades `<main>`'s page (never the strip)
  after 120 ms; it clears on arrival and after 15 s whatever happens. ⚠ A new `loading.tsx` brings the white moment
  back (the eval fails); a slow page streams its slow part behind its own `<Suspense>` instead, as the Inbox's Results.
- **A post's editor lights the tab it was opened from** (`editorTab` in `lib/social/list-back.ts`: its `back`, else the
  Calendar — the same place its "←" and its Save go), never the Overview; opened from a post's own page, no tab.
- `npm run eval:keep-smooth` (the real functions and the real stage tabs; no browser, no database).


## ⚠ Get found: the live page says what we wrote, Google's index, searches nearly won, analytics on the right site (2026-12-19, the owner's "Approve A to D")

Pure decisions in `lib/get-found.ts` (`npm run eval:get-found`: made-up data, no database, no network). Every check
here only READS a website, Google or GA4; the one thing that writes is an admin's Re-send.

- **A. The live page says what we wrote.** `checkLiveHead` reads the page's own `<title>` and meta description beside
  the share tags and judges them against what Publisher sent (`judgeSeoHead`: `titleVerdict` — the title alone, or with
  the site's name after/before a spaced separator, is right; the start of it is `cut`; `descriptionVerdict` the same).
  publishCore passes the sent values (none when the SEO plugin is `none`). The weekly read (`recheckAllLiveWeekly`,
  `lib/live-seo.ts`, at most 150 a run, oldest-read first, `live:seo_rechecked_at`) runs from the analytics sweep.
  `liveSeoMismatches` feeds ONE Inbox item per workspace (`live-seo-mismatch-<setMark(ids)>`, so Not now holds for
  that set only) and Articles → Website `#live-seo`, where an ADMIN re-sends all of them in one press
  (`resendSeoFieldsAction`: only the posted ids the server itself finds mismatched, 50 at most; each re-sent through
  `pushSeoFields`, the body Re-push SEO meta always had, then read again). ⚠ Never re-send from the sweep.
- **B. Is Google indexing it?** `lib/analytics/url-inspection.ts`: Search Console's URL Inspection per live article,
  weekly (`inspectAllWeekly`, 300 a run, 150 ms apart, stops after 3 refusals in a row; a run refused every time is
  tried again in a day), kept as ONE setting `search:index_status` (article id → `IndexRead`, Google's own fields —
  `readInspection` invents nothing; an unknown verdict is unspecified; a refusal is `ERROR` with the reason).
  `isIndexed` is true / false / null (not known), so a refusal is never "not indexed". `indexAdvice` reads only NAMED
  blocking states (`BLOCKED_BY_…`, `DISALLOWED`) — ⚠ Google's `*_UNSPECIFIED` means "not reported", never a block.
  Shown on the article's Results (an editor's Ask Google again, `askGoogleIndexAction`), Measure's "N of M articles in
  Google" (`indexedCount`, over the answered ones), and the Inbox once an article is not indexed 14 days after going out
  (`staleNotIndexed`, keyed by the set).
- **C. Searches nearly won** (Keywords `#nearly`): from the 28-day `SearchQuery` snapshot, one row per search (the page
  shown most): positions 8–20 with 20+ appearances, or ON PAGE ONE (≤ 10) with 50+ and no click (`nearlyWinning`;
  thresholds `NEARLY` / `UNCLICKED`). ONE button a row (`nearlyAction`): Track it until tracked, then Make a refresh
  idea, or Suggest a new title for one never clicked — both through `createRefreshIdea` (one refresh idea per article),
  Discovered, a person approves. `nearlyWinningAction` measures the row again and refuses one that changed. A keyword
  with all of its last 8 kept weeks unseen is marked, with `closestShown`.
- **D. Analytics on the right site.** Each sync stores `ga4:site_check` (`lib/analytics/ga4-site.ts`: the property's
  web streams via the Admin API, 28-day sessions, the site's `SearchPage` clicks); `ga4SiteVerdict` against
  `connectedSiteHost` (`workspaceSiteHost` first) gives wrong-site / no-web-stream / thin (under 10 visits a week AND
  fewer than search alone sent) — each an Inbox item, and Settings → Analytics `#ga4-site` with Check now and the
  site's events, likely leads first (`orderEvents`; GA4's automatic events never count as leads). A refused Search
  Console sync names the exact grant (`gscGrantLine`: the email, the property, Restricted) unless the API is off.
  `bareHost` / `sameSite` in `site-check.ts` are these same two functions.
## ⚠ Get found, part E: keyword difficulty and the questions people ask, within a monthly cap (2026-12-20, the owner's "Approve part E")

Pure decisions in `lib/what-to-write.ts` (`npm run eval:what-to-write`); reads and writes in `lib/what-to-write-data.ts`.
- **Difficulty is DataForSEO only; the questions are SerpApi's, or DataForSEO's without it.** `SearchDataProvider.difficulty` (Labs `bulk_keyword_difficulty/live`) and `.questions` (SERP
  `google/organic/live/advanced`, `people_also_ask_click_depth: 1` — the "regular" endpoint leaves the box out) exist
  on the DataForSEO provider; Keywords Everywhere's API has neither (checked 2026-12-20). Answers are read by
  `readDifficultyAnswer` / `readQuestionsAnswer`: 20000 on the answer AND its task, else the vendor's own words;
  difficulty items come back in another order, keyed by the lowercased phrase.
- **SerpApi answers "People also ask" and nothing else** (2026-12-21, the owner's "Add SerpApi" and "SerpApi first"). `getQuestionsSource`
  (`lib/search-data`) is the ONE way to ask: SerpApi whenever its key resolves, else DataForSEO, else null. SerpApi is
  never a `SearchDataProvider` (it reads a results page: no volume, no difficulty), never makes "Keyword volume" read
  connected, and a refusal by either is said, never quietly sent to the other. `readSerpApiQuestions`: an `error` beside status
  "Success" is a search that found nothing; any other status or HTTP code is a refusal, in its words. ⚠ Its key can only
  travel in the address: no error, log or audit row may carry the address, and the key is cut out of what it says back.
  Same monthly cap, same kept list. `serpapi` is not `serper` (web search). Proven by a real search on 2026-12-21.
- **What a press on a keyword did is said on its row** (2026-12-21, the owner's "Fix both"): the list is long and the
  landing scrolls to `#kw-<id>`, so a message at the head was two screens out of sight, a refusal included. Actions pressed
  on a row return through `keywordRowDone` (`at`, and `asked=1` to unfold the questions); `keywordMessageRow` puts the
  message on that row when it is drawn, else at the head, never both. It and the kept questions sit in a second table row
  across every column (`data-kw-under`), as wide as the scroll box (`100cqw`, `sticky left-0`), not the table.
- **Difficulty is not competition.** `Keyword.difficulty` (0–100, null = not measured) rides on every volume refresh
  (`syncKeywordVolumes` → `syncKeywordDifficulty`, the oldest measured first); its failure never fails the volumes.
  Idea scores: +10 under 30, 0 for 30–59, −10 from 60 (`difficultyPoints`); an unmeasured keyword adds and loses nothing.
- **Questions are a person's press.** "Questions people ask" under a keyword (editors) fetches one results page and
  keeps at most 12 questions on the keyword (`questions` JSON, `questionsAt`, `questionsSource`); a list under 90 days
  old is not fetched again (`questionsDue`). Make an idea reads the question from the KEPT list by its place, never
  from the form, and makes a Discovered idea. The outline writer gets the first six for its focus keyword as outside
  text (`quoteForPrompt` + `QUOTED_MATERIAL_RULE`).
- **Every lookup is counted and capped.** `search_data:lookups` holds this UTC month's counts. `reserveLookups` takes
  them BEFORE the call (the vendor charges whatever it finds), reads the row itself (never `getSetting`, whose cache and
  "" on a failed read would let a lookup past the cap) and writes only over the value it read, so two presses at once
  can't share the last one (`npm run eval:part-e-db`, throwaway DB only); `search_data:monthly_cap` an admin's caps (Settings → Keys
  `#search-data-caps`; defaults 100 question lookups, 1,000 difficulties; 0 turns one off). At the cap a lookup is
  refused with `capReachedLine`, never spent.

## ⚠ Every network gets a full post: threads, own fields, one comment answered (2026-12-25, roadmap step 4, the owner's "Start step 4")

Zernio's v1 fields were read in its OpenAPI on 2026-12-25. `npm run eval:full-post` (pure), `eval:step4-db` (throwaway DB only).
- **A thread is cut in ONE place**: `lib/social/thread.ts` `threadFor(provider, text, options.thread)` — X, Threads, Bluesky.
  The composer's count and buttons (`tooLong`), its card, the preview (`post-preview-data.ts` too), `legProblem` and the send
  all ask it with the text AS SENT, so what is shown is what goes out. The stored text stays whole. A link is never cut; a
  part with one too long is refused. At most `THREAD_MAX` posts. Zernio publishes `threadItems` and neither the text nor the
  media beside it, so the pictures ride on the first item.
- **A thread that fails may be half out**: the posts before the refused one stay live and a retry sends them all again.
  Every place that records a failed leg writes `legFailure(error, threadLeg(t, text))`, which reads as `mayHavePosted`, so
  Retry warns; at the send it keeps Zernio's post id, so it is never looked up as a send without an answer.
- **A network's own fields** live in `SocialPostTarget.options` (`TargetOptions`; no column of their own), read from the
  form only by `networkOptionsFromForm` and sent only by `buildPlatformData`. `fields_<NETWORK>` says the card was on the
  form: an emptied box clears the field, a card not drawn leaves it. A Pinterest board belongs to one ACCOUNT (its form
  field is named by the account's row); `social:pinterest_boards` keeps an admin's usual board per account, used at the send
  by any pin without one. A pin leads to its own link, else the text's first. Never a guess at a title: posts nobody
  composed carry the article's, the feed item's or the video's own (`titledOptions`), never an idea's working title.
- **Reddit is left out on purpose**: Reddit shut third-party apps out on 2026-10-19 and Zernio answers PLATFORM_DISABLED.
- **Engage answers one comment**: Answer (where the network's `canReply` says so) puts `to=<comment>` in the address, which no
  other link carries; the box says whether it posts under that comment or on the post. An editor's waiting answer keeps whose
  comment it is for (`InboxReplyDraft.commentId`, `commentAuthor`). YouTube's comments come through Zernio, with no new
  Google permission. Accounts Zernio couldn't read (`meta.failedAccounts`, beside a 200) are named, never an empty list.
- **A network is asked only for what it has** (`listsToRead`, 2026-12-25): with YouTube or LinkedIn picked, Engage doesn't ask
  Zernio for their direct messages (HTTP 400, shown as "Couldn't read conversations"); `notAsked` is an empty list with no
  error and no read time, and `listNotes` says what the network lacks.
- **A script's promotion posts** open Compose (`?script=&promo=`, `lib/script-promo.ts`): their network's accounts ticked, the
  X thread on, one post per paragraph (`threadText`). The blog version becomes ONE article in drafting (`publish.blog_article`).

## ⚠ The brand check on posts, and Find a source for a claim (2026-12-26, the owner's "Start brand check" and "give me a way to find a source")

`npm run eval:brand-check`, `eval:find-source` (pure), `eval:brand-source-db` (throwaway DB only).
- **The rules are the ones a person wrote**: `BrandKit.toneGuardrails`, parted by `rulesFrom` (`lib/social/brand-check.ts`).
  None written = nothing to check, and Settings and Tone & motifs say so. Never rules made up from the tone or the facts.
- **A breach is a hold on Approvals** (`approval: "pending"`, its time kept; `lib/social/brand-hold.ts`), so every path that
  refuses an unapproved post refuses it. Its quote must be in the post, else it is dropped; the reason is `brandReason`
  (Approvals, the Inbox, the post, its editor), and words edited out since aren't shown.
- **Read once per words and rules** (`SocialPost.brandCheck`, `checkKey`): by the engine's writers before storing
  (`withinRules`: rewritten once, else `holdNew`), by the minute pass (`checkUpcomingPosts`, its own lock), else at the send
  (`holdIfItBreaks`, before the claim in `publishSocialPost`). ⚠ Recording an answer keeps `updatedAt`: an editor's kept
  changes compare it. A retry of failed legs isn't read again.
- **An admin's yes outranks the rules** until the words or rules change: `approvedCheck` in `approvePost` and Elsie's
  approve; `decided` for an admin's own Post now. A new way to approve a post must write it too.
- **A fixed text goes back by itself** only where the check alone held it (`held`), the approval workflow is off, and nobody
  asked for changes (`takenOver`); never into a schedule its networks refuse.
- **No answer is not an answer**: a refusing provider or the mock leaves the post unread, it goes out at its time, and
  `social.brand_unread` is in the audit log. Never "fine", never held for an outage.
- **Articles are read too** (2026-12-30, the owner's five next steps, the fifth; `lib/article-brand.ts`, pure,
  `npm run eval:article-brand`; the reading is `lib/article-brand-read.ts`): the same rules, switch and model tier, its own words
  (`ARTICLE_CHECK_SYSTEM`). A breach is the REQUIRED check `brand-rules` in `runBlogChecks`, never a second gate, so
  `publishStops`, the Inbox and every page know it, and an admin's override covers it for that text. Kept on
  `BlogPost.brandCheck`; a breach stands only while its words are in the text and its rule is written.
  - Read by the minute pass once two minutes quiet (`checkWaitingArticles`), else by `readArticleNow` before publishing.
    ⚠ A new way to publish calls `readArticleNow` BEFORE it asks `publishHold`, or the reason isn't there to say.
  - ⚠ Unread passes and says "not read yet"; one that publishes unread writes `blog.brand_unread`. Keeping an answer never
    moves `updatedAt`. The reader is `readerText`: tags inside a word join it, a block ends a line.
- **Find a source chooses nothing** (`lib/find-source.ts`, `find-source-run.ts`; kept on `BlogCitation.found`): a page is
  offered only with a passage that is on the page as read, never from a search snippet; "Backs it" needs the claim's own
  figures in the passage; a page that says something different can't be used; forums, social networks and the company's own
  site are left out. A search or a model that didn't answer is said, never "none backs it". Use this page is
  `verifyCitationAction`, the same step as pasting an address. Not offered over MCP (the app has its own search).

## ⚠ More websites and tools: SEO fields for three more plugins, articles in the API, signed notices (2026-12-26, roadmap step 5, the owner's "Start step 5")

`npm run eval:seo-write`, `eval:api` (pure; the second is in prebuild), `eval:step5-db` (throwaway DB only).
- **Rank Math, SEOPress and All in One SEO take their fields at their own addresses** (`OWN_ADDRESS`, `lib/wp-seo-write.ts`),
  after the post exists: `publishCore` and the re-send both go through it. Run against real plugins, old and new, as an
  administrator and an editor (Rank Math 1.0.235 / 1.0.285, SEOPress 9.0 / 10.5.2, AIOSEO 4.9.7.1 / 5.0.7).
  - Rank Math answers without saying what it kept: `took`, never "arrived"; the live page is the check. ⚠ It prints the share
    picture only from `rank_math_facebook_image_id`, so the number is looked up in the media library. ⚠ Never send it
    `permalink`: that moves the article. No route at all = its setup isn't finished.
  - ⚠ All in One SEO before 5.0.6 clears what a save leaves out: the post's settings are read first and sent back whole with
    ours changed; unreadable = nothing is sent.
  - AIOSEO's and SEOPress's names can't be overridden (`FIXED_NAMES`): they are their addresses' own, not post meta.
- **Articles over the API** (`/api/v1/articles`, `/[id]`; shapes in `lib/articles-api.ts`: add fields, never rename one). POST
  starts a draft (`blog.draftidea`, one live job per idea) and answers 202; it never approves or publishes, and is refused
  under full autonomy, a pause, a rejected idea and a site change. The same title is the same article. `ready` needs text.
- **The list at `/api/v1`** is `lib/api-catalog.ts`: `eval:api` fails the build when a route, method or scope and the list differ.
- **Notices to other tools** (`lib/outgoing/`, Settings → Other tools): the address and secret are `hook.<id>:webhook_url` /
  `:webhook_secret` (sealed by name, out of the change log). Signed as the website's calls to us are (`signBody`), stamped anew
  each try, the event `id` the same. https only, public addresses only, redirects not followed.
  - They fire from the event itself, not the bell: `tellArticlePublished` / `tellArticleFailed` / `tellPostSettled`. ⚠ A new way
    to publish an article, or to settle a post's status, calls it too.
  - One job per notice and address (`hook.deliver`, 6 tries), and the queue runs it while paused (`RUNS_WHILE_PAUSED`: nothing
    that generates may join that list). A success is said once per set of accounts; the same failure once a day.
  - No account ids, and never "failed" for an article that is already live. 410 turns an address off.

## ⚠ Trial reels on Instagram (2026-12-26, the owner's "Build it")

`npm run eval:full-post` (the rules), `eval:step4-db` (the send, throwaway DB only).
- `SocialPostTarget.options.instagram.trial` is `MANUAL` or `SS_PERFORMANCE`, set by a person on the Instagram card and sent
  by `buildPlatformData` as `trialParams.graduationStrategy` (Zernio's v1 field; without the strategy it posts a normal Reel).
- **A trial that can't be one is refused, never sent** (`trialProblem`, read by the card and by `legProblem`): anything but
  one video, or a Story, would reach followers with no error. The tick stays on the card with the reason until it's undone.
- Instagram reports neither the trial's state nor its end: say "sent as a trial", never "in trial" or "graduated".
- Name a leg's format with `formatLabel` (with its `options`), not `subFormatLabel`, or a trial reads as an ordinary post.
- ⚠ **Whether a file is a video comes from `videosAmong`**, never from the key's extension alone: a Drive key has none. The
  editor's previews and the send's `isVideo` judged by the name until this change, so a Drive video went to TikTok without
  its video settings and to Facebook without the Made with AI label.
- **A stored file is drawn small by `components/MediaThumb.tsx`**, never a bare `<img>`: a video in an `<img>` was a broken
  picture on a post's page, the lists, the Calendar, Caption Studio and Elsie's confirm card (2026-12-27). Hand it what
  `videosAmong` says. Deleting from Media drops the record and keeps the file, so it tries a failed picture as a video.
  Pressing a video plays it over the page (`opens`): its own address is sandboxed and never plays.
- **A video deleted from Media is still the post's** (2026-12-27): the delete writes its type and length on the file's own
  row first (`keepVideoFacts` → `StoredObject.contentType` / `durationSec`), and `videosAmong` reads both. Without it a
  waiting post on Drive was refused as having no video. ⚠ Anything else that removes a `MediaItem` calls it too.

## ⚠ Polls, a PDF on LinkedIn, people on Instagram (2026-12-30, the owner's five next steps, the second)

`lib/social/post-extras.ts` (pure, safe in the browser; `npm run eval:post-extras`); the send is in `eval:step4-db` (throwaway DB only).
- They live in `SocialPostTarget.options` (`poll`, `document`, `instagram.collaborators` / `.tags`), one network's each. ⚠
  `options.instagram` no longer means a Trial reel: ask `options.instagram?.trial`.
- ⚠ **A leg's files are `legFiles(options, files)`**, never its keys or the post's directly: none with a poll, the PDF alone with a
  document. Zernio gives the post's files to every leg that names none, so when any leg has a poll `publish.ts` sends none for the post
  and names them on each other leg.
- `extrasProblem` is asked by the card, Compose's button and `legProblem`: a draft may be half-written, a send may not.
- A PDF's storage key is put on the form by the server (`storeDocument`, `DOCUMENT_STORED`), after deleting whatever the browser sent
  under that name. An edit keeps the stored one by `linkedin_document_keep`, never by a key.
- X's minutes are `duration_minutes` on version 1 and `durationMinutes` on version 2 (`platformOptionsFor`).
- Zernio drops a collaborator Instagram refuses and still posts: the card and the Help say so, and nothing claims they accepted.
- No picture is made for a post whose every account sends a poll or a PDF (`needsNoPicture`): it would be paid for and shown to nobody.
- `extrasLines` is what the preview, the post's page and a client's approval page show, and the brand check reads the poll's words.

## ⚠ Zernio's API version 2, behind four switches (2026-12-26, the owner's "Build all four")

`npm run eval:zernio-v2` (pure), `eval:zernio-v2-db` (throwaway DB only). Version 1 gets fixes until 7 March 2027; new
features are version 2 only. **Every switch starts on version 1**, and version 1's paths stay until the owner retires them.
- **One platform setting**, `zernio:v2` (`lib/zernio/version.ts`): `reads` · `engage` · `notices` · `sending`, each for all
  workspaces or a list of them, set by the operator on Settings → Connections. A caller never picks a version: it calls
  `lib/zernio/{index,inbox}.ts`, which ask the switch. `lib/zernio/v2.ts` is the client, `v2-shapes.ts` the translations.
- ⚠ **Version 2 refuses a whole post for one unknown field.** An option added to `buildPlatformData` goes into `V2_OPTIONS`
  under the name version 2 takes (from its OpenAPI file); `eval:zernio-v2` fails until it does.
- **Ids stay what is stored.** A conversation is its `platformConversationId`, a review its `name`; compare comments with
  `sameComment`, since a stored one may be from either version.
- **A list that decides something is read whole** (`whole` in `v2List`): an unfinished one throws. A short or empty page is
  not the last one: only `hasMore` says so.
- **Sending** (`lib/social/send-attempt.ts` the rules, `send-v2.ts` the send). `SocialPostTarget.sendAttempt` holds the
  version, key, time, digest and uploaded files, written BEFORE the request; the leg is `pending` with no Zernio id from then.
  - ⚠ A send with no answer is finished on the version it went out on, whatever the switch says now: the two versions keep
    their keys apart, so the other can't tell a repeat.
  - The key is reused only for the same send, all its legs still unanswered, within 23 hours, with the same uploaded files
    (new addresses are another body, and a refusal). A failure Zernio told takes a new key.
  - `externalId` is our post id. A retry of an unanswered version 2 leg asks Zernio for it first (`settleBeforeResend`):
    found, its outcome is taken; can't be asked, nothing is sent.
  - Version 2 answers before it publishes. The post is read back for 20 s (6 s in the minute pass), and what is still open
    stays "still being sent" for the notice or `reconcileStuckSocialPosts` (from 45 s on). Never "posted" for a 202.
  - `duplicate_content` is about ONE account and turns the whole send down: the others are told nothing was sent.
- **Notices** come to the same address, told by their `webhook-signature` header (`lib/zernio/notices.ts` checks and reads,
  `notices-apply.ts` changes things). The secret is `zernio_v2:webhook_secret`, the platform's or a workspace's own.
  - ⚠ Each thing counts once while both versions deliver: a workspace listens to one. Version 1 is put aside only once
    version 2 has been heard from the same sender (`zernio_v2:last_notice`), and the switch can't be turned on before that.
  - **Set it up in Zernio** makes the webhook, or takes over the one already at this address WITHOUT changing its secret.
    A new Zernio key forgets the old account's secret and last notice.
- A sign-in on version 2 can come back with `error` on an address that already says `connected=1`: read `connectError` first.
- **Compare both versions** (`lib/zernio/compare.ts`) excuses ONE pair: 0 on version 1 and nothing on version 2, for a
  figure Zernio's own table says that network never reports (`REPORTS`). A figure the network does report, one above 0, or a
  network not on the list is still a difference. Such a figure shows as a dash on version 2, which is right: nobody measured it.
- Turn the switches on from the top, for one workspace, after the comparison says the same. **Reading** has been on for LSI
  Media since 2026-12-27 and read its accounts and results the same as version 1; the other three are not proven on Zernio.

## ⚠ Followers and how they grow (2026-12-28, the owner's "Start follower growth")

`FollowerReading` keeps one count per account per day, at UTC midnight of the day it is for. `lib/social/followers.ts` reads
Zernio (`listZernioFollowers`: version 1's follower-stats, or version 2's account metrics, under the Reading switch), stores
and loads; `lib/social/follower-growth.ts` is what the counts mean, pure (`npm run eval:followers`).

- ⚠ **A count is a level.** Growth is the latest reading less the one at the period's start (up to 7 days before it).
  Never sum readings, and never set the figure against "the period before".
- ⚠ **An account first counted inside the period has grown only since that count.** Its existing followers were added to
  what we know, not gained: `whole` is false and the row says from which day. On the chart its bar rises by them, and the
  line under the chart names the account and the day (`joined`).
- **No count is a dash with why.** An account whose every reading is 0 counts as having none (`counted`): version 1 answers
  0 where a network gives nothing.
- The total adds accounts up, so every surface says "across N accounts", and a person following two is counted twice.
- Read about once a day per account (`followersReadAt`; the analytics sweep calls every six hours). The first ask goes back
  364 days, as far as Zernio answers; later ones 30 days, or as far as the gap. A read that fails part way stores nothing
  for the accounts it hadn't reached and leaves their `followersReadAt`, so they are asked again.
- Only connected accounts are shown. A disconnected one keeps its readings and leaves the total, on both sides of the growth.
- The report's `followers` block reads our own rows only: a client's page may not call an outside service.

## ⚠ A paying member's workspace runs on its own AI keys (2026-12-29, the owner's "Build it")

A membership's free trial runs on the platform's keys under a capped allowance. The first payment lifts the cap, and until this
rule the workspace went on using the platform's keys with no limit. `lib/own-key.ts` is the rule; `lib/own-key-words.ts` its
sentences, with no imports, since the error page reads them in the browser.

- **Who:** a workspace an active `MembershipGrant` with access "workspace" gave, with no `trialEndsAt` (`payingMember`). A seat in
  someone's workspace, a trial, an app sign-up, an invited workspace and the owner's own never are. Cached 30 s;
  `forgetOwnKeyRule` after a membership change. A failed read keeps the last answer.
- **Which key:** `getApiKey` returns its own key or one shared with it (`getOwnApiKey`) for every AI and voice provider, and never
  the platform's row or the server's environment. ⚠ YouTube's Data key stays the platform's for everybody. The operator covers a
  member by sharing a key with their workspace. Search services are not part of this rule: they have a monthly number instead
  ("Web searches on the platform's keys", below).
- ⚠ **No key is a refusal, never the mock.** `llm.complete` / `stream` throw `OwnKeyNeededError` when no Anthropic, Google or
  OpenRouter key is there (`allowWhilePaused` doesn't lift it); `images.generate` when neither OpenAI nor Google is;
  `getVideoProvider` when Google isn't. A mock an admin chose stays a mock. An OpenAI-only workspace can still make pictures.
- ⚠ **Not a pause and not a hold.** `isGloballyPaused` stays false: pages open, articles publish, posts queue and send. The engine
  skips its generating steps and the auto-review's rewrites (`CycleReport.needsKey`), and the check-in, the timeline
  (`EngineCycle.skipped = "needs_key"`), "Next sweep will…" and the Ideas board's Approved column say why.
- **Jobs that write with AI wait** (`WAITS_FOR_OWN_KEY` in `lib/jobs/index.ts`), attempts intact, and run once a key is saved. A new
  one goes on that list. Picture and video jobs aren't on it: a waiting picture job would hold a scheduled post back.
- **People are told** by a band on every page, the Inbox (`own-ai-key-needed`), the buttons (`ownKeyStop`, `imageKeyStop`,
  `videoKeyStop`, asked before anything is claimed or queued), Elsie, and `/api/v1/articles` (409). A button that isn't asked first
  throws, and `(app)/error.tsx` knows the error by its fixed `digest`: production hides messages but Next keeps a digest it is given.
- Settings → Sign-ups marks the members with no AI key yet.
- Checked by `npm run eval:own-key` (a throwaway schema ending in "verify").

## The first-day list ticks what is there, and only a signed-up workspace sees it (2026-12-30, the owner's "Yes")

A new member's sign-up lands on the Inbox, which had nothing to say to them. `lib/first-day.ts` (pure; `npm run eval:first-day`)
is the list, `lib/first-day-data.ts` its reads, `components/FirstDay.tsx` the card above the queue.

- **Who:** an ADMIN of a workspace with a `signupSource` ("app" or "website"). The operator's own workspaces have none, so they never
  see it, and nothing is read for them.
- ⚠ **A step is ticked by what the workspace has**, never by a press: a description, a connected account, a posting time, a post a
  person made (`createdById`, so the engine's drafts don't count), a WordPress site, a key of its own or shared with it.
- It goes when every step that isn't optional is done; the website is the one optional step. The key step is a membership's only
  (`lib/own-key.ts`) and says something else once the trial is over.
- Hide this list is an `ElsieDismissal` row, key `start:first-day`, for that person in that workspace; "How things are" brings it back.
  Elsie's "Show them again" leaves `start:` rows alone, as it does `new:` ones.
- ONE filled button: the next step's. The empty Inbox's own button steps aside while the list shows.

## Web searches on the platform's keys have a monthly number (2026-12-30, the owner's five next steps, the third)

`lib/search-allowance.ts`; `npm run eval:search-allowance` (a throwaway schema ending in "verify").
- **Who:** a workspace that came through sign-up (a `signupSource`, a trial, or an active own-workspace membership). For the operator's
  own workspaces nothing is counted and the order Tavily → Serper → Exa → free is as before.
- **What counts:** one call on the PLATFORM's Tavily, Serper or Exa key, pages read through Exa included. Its own key, or one shared
  with it, is used first and never counted.
- The number is the operator's (`search:member_monthly_cap`, Settings → Sign-ups; blank = 500, 0 = none); the month is UTC, like the
  keyword lookups'. Settings → Keys, Live sources, says it to the workspace's admins.
- ⚠ **Counted before it is sent**, by compare-and-set (`takeSearch`), since an idea round starts several searches at once. A database
  that doesn't answer is a no.
- ⚠ **Past the number the free service answers** (Exa's hosted one): never the placeholder, and nothing stops. With free sources off,
  `getSearchProvider` says `real: false, vendor: "limit"` and its search refuses with the reason.
- A new paid search service goes through `onPlatformAllowance` / `takeSearch` too.

## A signed-up workspace can be emailed before it stops (2026-12-30, the owner's "proceed")

A trial that ended, or used up its AI, paused the workspace with only a banner inside the app to say so, which nobody sees who isn't
in it. `lib/member-notices.ts` (rules and wording pure: `npm run eval:member-notices`; `npm run eval:member-notices-db` on a throwaway
database), swept every 15 minutes from `instrumentation.ts`.

- ⚠ **OFF until the platform operator turns it on** (Settings → Sign-ups, `signup:member_notices_since`): it writes to people outside
  the team. Off, nothing is written or recorded. The card lists who would be written to, on or off, from the same rules the sweep uses.
- **Who:** the workspace's admins, never the platform operator; while nobody has joined, the address of the membership's open
  invitation, with that invitation's link. Only workspaces on a trial, on hold or given by a membership.
- **When:** three days before Publisher's own trial ends, five before a membership's (`memberTrialEnd` adds two days' grace after the
  payment is due); at 80% of either allowance; when paused; three days after an invitation nobody opened. Two that are due together are
  one email. While paused, only the pause is told.
- ⚠ **Each once.** The `MemberNotice` row (unique per workspace, kind and key) is made BEFORE the email; one that wasn't delivered is
  `undelivered`, shown on Sign-ups, and not tried again. The key is the end's day, the allowance, the hold or the invitation, so more
  days or a larger allowance are warned about afresh, an end that moves within five days is not, and a pause that changes its reason
  within 14 days is not told twice.
- ⚠ **Turning it on writes old pauses down first** (`turnOnMemberNotices`, result `before`): nobody is emailed about a pause from before.
- A membership's email says what happens if the first payment hasn't arrived. It never says the payment will be taken: Publisher
  doesn't know.
- The banner on a membership's trial names the same day.

## ⚠ Articles and posts are written in the workspace's language (2026-12-30, the owner's "proceed")

`Workspace.defaultLanguage` could be chosen since the first version and nothing read it. `lib/writing-language.ts` (pure) and the AI
router now do; `npm run eval:writing-language`, and `eval:writing-language-db` (a throwaway database) for what is really sent.

- ⚠ **One seam.** `inItsLanguage` (`lib/llm/index.ts`) adds `languageRule` to the system prompt of every call that writes for readers.
  Which ones is `FOR_READERS`, by purpose; the eval fails when a purpose isn't placed. No call site names a language: one that writes about
  one article passes that article's own (`language: post.language`, null for an ordinary one), and `eval:translate` checks they all do. A call that
  differs from its purpose says so with `forReaders` (the post box's draft button).
- ⚠ **English adds nothing**: such a workspace's prompts are word for word what they were.
- ⚠ **A text that exists keeps its own language**: the rule tells the writer to use the language of an article or post it is given.
  Nothing already written is translated.
- Not told: Elsie, the reviews and brand checks, claims and sources, keywords, research, a team's own fields. Scripts, voices and
  thumbnails follow `Channel.defaultLanguage`.
- **Measured in English only:** reading ease and passive voice. `looksEnglish` decides from the text itself; another language says "only
  English is scored", and the content score is the other parts scaled to 100. An English text's score is as it was.
- Words are counted by `countWords` (Chinese, Japanese and Thai have no spaces), addresses made by `slugOf` (accents become plain
  letters). `FAQ_WORDS` / `TAKEAWAY_WORDS` find the headings Publisher adds in each language `articleHeading` has; others keep English.
- A branded picture draws a headline only when its font can (`drawable`: Latin, Greek, Cyrillic); otherwise the strip alone.
- The banned phrases (`blog-slop`) and the special-day check (`wrongDay`) know English only.

## ⚠ An article made in another language waits for a person (2026-12-30, the owner's "proceed")

The **Another language** card on an article (`LanguageVersions.tsx`) queues `blog.translate`. `lib/translate-text.ts` is the pure half
(`npm run eval:translate`), `lib/translate-article.ts` makes the calls and the row (`eval:translate-db`, a throwaway database).

- ⚠ **It is created in `drafting` and nothing moves it but a person.** The engine drafts ideas, never a `drafting` article that has a
  text, and `completeFreshDraftCore` leaves a version that was never live where it is, even after Regenerate. A new sweep step that takes `drafting` articles must leave out
  those with a `translationNote`: nobody who knows the language has read them. (The note, not `translationOfId`: deleting the original
  clears that.) Articles → Needs doing says who it waits for, and the person who pressed Make it is told when it is there.
- ⚠ **All or nothing.** The text goes in pieces cut between sections (`cutForTranslation`; joined, they are the article). A piece must
  keep its tags, links, pictures and [NEEDS SOURCE] markers (`pieceProblem`), else it is asked for once more, else nothing is written.
  Every spelling of the marker is made that one first (`markerRegex`): the gate knows them all, the translator is told to keep one.
- **Claims:** checked ones come across with their source; open ones are read from the new text's markers, so sourcing one finds its
  sentence; an open claim with no marker comes across too and goes on holding the article.
- **Figures** in the original that the new text doesn't have are listed for a person (`missingFigures`), never a reason to refuse: a
  language may write a number as a word.
- One version per language: `@@unique([translationOfId, language])`, and every version points at the FIRST article. `translationNote`
  holds the article it was made `from`, which may itself be a version, and that text's key, so it says when THAT text has changed.
  Nothing updates it.
- ⚠ Whatever is written into a version later, or from it, is in its own language (`LLMRequest.language`), whatever the workspace's is: a
  rewrite, an FAQ, search texts, alt text, its social posts. An English workspace's router adds no rule, so a call that leaves it out
  writes English into a Spanish article.
- An article with no language recorded, in an English workspace, whose text isn't English is "not in English": it is never called English.

## ⚠ An article's email to subscribers is written and copied, never sent (2026-12-30, the owner's "Choose it yourself and build it")

The **Email to subscribers** card on an article (`NewsletterCard.tsx`). `lib/newsletter-text.ts` is the pure half (`npm run
eval:newsletter`), `lib/newsletter.ts` the call and what is kept in `BlogPost.newsletter` (`eval:newsletter-db`, a throwaway database).

- ⚠ **Publisher holds no list and sends nothing.** Sending to subscribers needs consent, unsubscribes and a sender's own reputation; that
  is the company's email tool. The eval fails if a mailbox or a notice is imported there.
- ⚠ **The link is added in code** (`newsletterLink`, tagged `newsletter` / `email`), never by the model; an answer with an address, a
  placeholder or a [NEEDS SOURCE] marker is refused. No address (not live, or retired) means nothing to copy.
- ⚠ **Every write leaves `updatedAt` alone** (a raw UPDATE): the page's Save compares it, and an email isn't a change to the article. The
  same UPDATE asks that the stored email is still the one that was read, so two people can't write over each other.
- The writer gets `soundText`: the article without the sentences marked [NEEDS SOURCE], whichever side of the full stop the marker is
  and however it is spelled. After an abbreviation ("in the U.S.") the next sentence goes too, never half a claim.
- A new one keeps one before it. Nothing writes or changes an email but a person's press: a changed article only says so.
- Leaving a box saves. ⚠ A save never greys out a button: the press that left the box would be lost.
- A retired article and one that isn't live yet each say why there is nothing to copy; one being revised warns that the live page still has
  the earlier text.
- Figures to check are listed as they are written ("3.5"), compared by their digits (`figuresIn`, shared with the translations).

**What it brought** (`lib/email-visits.ts`, `npm run eval:email-visits`): `EmailVisit` is the third picker over the GA4 report the social and
AI visits read, so it costs no request: rows whose source or medium is email (`isEmail`), replaced whole by a normal sync, the window kept
under `analytics:email_visits` so "none" and "not read" differ. ⚠ Email tools put their own source over ours, so the figure is every
email's: say "from email", never "from this email". Shown in the article's Results and on the card, once an email was written there.

## ⚠ Alerts go to a person's own devices, turned on by them (2026-12-30, the owner's "Choose the best improvement and make it")

Notifications → **Alerts on your phone or computer** (`DeviceAlerts.tsx`). `lib/web-push.ts` is the protocol on node's crypto, checked
against RFC 8291's worked example; `lib/device-alerts.ts` is who gets what; `public/sw.js` shows it.

- ⚠ **Nobody turns one on for someone else**, and nothing is on until its owner presses the button on that device.
- ⚠ **`push:vapid` is made once and never replaced.** Every device is tied to that key; a new one would stop them all without a word. A
  stored one that can't be opened means alerts are unavailable, said on the page. It is never written over.
- ⚠ **The address comes from a browser and this server posts to it.** `isPushAddress` lists the push services; never widen it to any address.
- An alert is the bell's notice, sent from `notify()` after its dedupe. A new notice needs nothing here but its line in `ALERT_DEFAULT`:
  true only for what waits on a person.
- Signing out drops that browser's device (the auth `signOut` event), someone else signing in there does too (`signIn`: a session can also
  just run out), "sign everyone out" ends every older one (`devicesOf`
  shows it as stopped then, so its owner turns it on again), and someone who left the workspace gets nothing from it.
- A device the push service calls gone is marked `stoppedAt`, not deleted, so its owner sees that it stopped.
- ⚠ **The service worker has no `fetch` handler.** One that kept pages would show an old release after a deploy. A pressed alert opens a new
  window: someone may be writing in the one already open.

## ⚠ An article's questions can go to someone without an account (2026-12-30, the owner's "How could this be better for the people who use it?")

Under the open questions, in the Inbox and in Improve it: **Someone else knows the answer? Ask them** (`AskSomeone.tsx`). `lib/ask-expert.ts`
is the pure half (`npm run eval:ask-expert`), `lib/ask-expert-data.ts` the rest (`eval:ask-expert-db`, a throwaway database), and
`/q/<token>` the page.

- ⚠ **What they send is outside text.** It waits in `BlogFinding.suggested` and shows in the question's boxes under their name. No writer,
  no Experts profile and no check reads it until an editor presses Save; the question stays open until then.
- ⚠ **They see the article's title and the questions**, never the article, and never the card's heading or detail: those are notes about
  the draft, written for the editor.
- Making a link is an ADMIN's, like every link that opens without an account. Publisher sends nothing.
- One link per article at a time (`makeApprovalLink` turns the older off). The link is spent and the answers are kept in one transaction,
  so two presses give one answer; a refusal or empty boxes leave it open, and what was typed stays (the browser keeps it until it is sent).
- Words saved as they were sent are the colleague's, changed ones the editor's (`saidBy`): in the Experts profile's line, in the name of a
  profile made from them, and in the audit log.
- The admin who made the link is told (`assigned`); if they have left, the admins and editors are. The notice opens the article's own page: the
  Inbox may not list it (set aside, live, or behind its first twelve). The sender's own snooze of the article ends.
- ⚠ **No answer is dropped or replaced** (the review of 2026-12-30). A second answer keeps the first in `before`; one that comes after the
  question was closed is stored too, and the card shows whatever wasn't saved as it was sent (`notSaved`). A form carries `seen` (`lastSent`),
  so saving over answers it never showed says so. Elsie's and an app's `answer_finding` refuse a question with answers waiting.
- ⚠ A link asks only what was open when it was made (`wasAsked`). While it is open the panel to turn it off stays, with no question left too.
- ⚠ `BlogFinding.answers` has one place per question, "" for a blank: the passage is written from question i and answer i. A colleague's words
  are marked as theirs in that prompt and in the expert's block, never told as the author's "I".
- ⚠ A passage that leaves an answer out says so (`leftOutOf`, `lib/find-answers.ts`; the card's "Write it again"): the model dropped a person's own third answer without a
  word. Judged by the answer's own words only: what the title, the question or another answer says too proves nothing, and "Yes." isn't judged.
- ⚠ **A** in the Inbox asks first when boxes hold someone else's words (`data-inbox-confirm`).
- The link counts as opened when the page runs in a browser (`openedLinkAction`): a chat's preview fetches it and isn't a person.
- ⚠ A card's Dismiss is never inside its answer form (`FindingCards.tsx`): a nested form is dropped, and Dismiss then sent the answers.
- A new reader of `ShareLink` names the kinds it takes. `article-questions` opens at `/q` only.

## ⚠ An article's questions are looked up in the company's own pages first (2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it")

Under the open questions, in the Inbox and in Improve it: **Look in our pages and documents** (`LookForAnswers.tsx`; Elsie's `look_for_answers`).
`lib/find-answers.ts` is the pure half (`npm run eval:find-answers`), `lib/find-answers-run.ts` the rest (`eval:find-answers-db`, a throwaway
database with stand-ins for the web and the AI).

- ⚠ **A box gets the source's own words.** A passage that isn't letter for letter in the page or document it names, as a whole sentence, line
  or cell (`standsIn`: half of "We do not store card data" says the opposite), is dropped; the model picks, it never writes. The source is
  named over the box, with a link when it is a page.
- ⚠ **The pages that say what the company does are read first** (`pagesFor`): home, features, solutions, use cases. A post needs two words of one
  question. Tried on a real site of 419 addresses, one shared word had chosen "minimize spam rates" for a question about registrar files.
  The sitemap is read even when pages are recorded: those are mostly posts. Try a change to the choice on a real site, not a made-up one.
- An expert's earlier answers are read by who said them (`expertSources`, `who`) and saved unchanged as that person's again; an entry that came from
  a page is left out. A piece of our own article on the home page or a list of posts is dropped too.
- ⚠ **Nothing is saved by it.** The words wait in `BlogFinding.suggested` with `found: true`; the question stays open until a person saves.
- ⚠ **An article Publisher published is never read** (`BlogPost.publishedUrl`): that would be the writer quoting itself. Nor is a document
  not ticked for the writing, nor any site but the one the workspace publishes to or measures (`ownSite`; never the last site audited).
- ⚠ **Found words are not a person's answer.** Whoever asks "has someone answered?" uses `answeredBy`, never `suggested.find(Boolean)`. Saved
  unchanged they are kept as "(from <page>)", name no Experts profile, and the writer is told they are a fact and not an experience.
- A waiting answer is never replaced: only empty boxes are filled, and the row is read again after the look (someone may have answered).
- `AnswerBox` keeps what a person is typing: words that arrive meanwhile are offered under the box, never put in it. An untouched box takes the
  newest words through its `key`: React keeps a box's first text, and one showed a page's words under a colleague's name.
- What it can't find and nobody can answer has its own way out: see the next section.
- It runs on a person's press only, one AI call per article. `BlogFinding.looked` keeps what the last look read, found or couldn't do.
- An answered card with fewer answers than questions was saved before 31 Dec 2026, when a blank box was dropped and the next answer moved
  onto its question: the card asks for its passage to be read against the answers (`Mismatched`).

## ⚠ What is published is looked up on the web, and keeps its page (2027-01-01, the owner's "Fix what you find, then take the next step")

Under an article's open questions, in the Inbox and in Improve it: **Look on the web** (`LookForAnswers.tsx`), shown only while a question with an
empty box asks for something published (`asksForSource`). `lib/web-answers.ts` is the pure half (`npm run eval:web-answers`),
`lib/web-answers-run.ts` the rest (`eval:web-answers-db`, a throwaway database). About a fifth of the questions waiting on real articles asked for a
study, a regulation or a figure's source, and waited for a colleague who had no reason to know.

- ⚠ **A box gets a public page's own words**, one whole passage that stands on a page that was read (`candidatesFrom` + `standsIn`), and only when the page
  gives the answer itself: "partly" and "contradicts" are not offered, and a figure in the question has to stand in the passage.
- ⚠ **They are somebody else's words.** Marked `web` in `BlogFinding.suggested`, they never go into the Experts profile (every other article reads it as the
  company's own knowledge), even when a person changed them a little (`fromWeb`: half the words are still the page's).
- ⚠ **The passage carries the page's address.** The writer is asked to link it; `withSources` puts the link in when it didn't. In `unsourcedArticles`
  such an answer backs nothing by itself: the link in the article does.
- The company's own addresses (`ownHosts`, all of `ownSites`), forums and social posts are never read as a source; Find a source follows the same list.
- A page's date isn't shown, here or under Find a source: the reader service dated a paper of 2023 to 2026.
- On an editor's press only, `MAX_ASKS` questions at a time, those not looked up yet first (`tried`; a look that failed doesn't count). A question
  the AI says only the company can answer (`inside`) isn't offered again. It is refused before anything is searched when the workspace is paused, lacks its own key, or has no real web search. No tool of Elsie's or of an AI app does it.
- `BlogFinding.looked` holds both looks side by side: write it through `keepLook`, or one erases the other's line.

## ⚠ What nobody can back comes out of the article (2026-12-31, the owner's "Fix what you find, then take the next step")

Under an open question and under an unverified claim, in the Inbox and on the article: **Nobody can back this up** (`TakeOut.tsx`). `lib/take-out.ts` is
the pure half (`npm run eval:take-out`), `lib/take-out-run.ts` the rest (`eval:take-out-db`, a throwaway database and a stand-in for the AI). Before it,
Dismiss and Drop both closed the item and left the invented figure for readers.

- ⚠ **Two presses.** The first finds and shows; only the second changes the article, and only what was shown (`at`), where the article still says
  exactly that (`applyEdits` gives null otherwise, and the write is conditional on the body and title it read).
- ⚠ **It only takes away.** `editsFrom` drops a change with a figure, link or marker the part didn't have, one that is longer, and one that is a
  rewrite. A heading, a table cell or a title is never left empty. ⚠ A part the AI named and that can't be changed so is SHOWN (`left`), never
  dropped: until 31 Dec 2026 a person was told the sentence wasn't in the article.
- ⚠ **New words are only offered.** A heading, a title or a search text that is only the claim gets a box (`Left.put`) with the AI's words in it (`then`),
  and only what the person sends goes in, escaped (`reworded`). Words with a new figure, a figure from the question itself, a marker, or that run long
  are not offered. An empty box changes nothing. A paragraph has no box: its links would be lost, so it is changed in the editor.
- Taking a sentence out also ends the other open claims whose sentence went with it (same transaction), or they would hold the article for nothing.
- `partsOf` reads the innermost blocks, a bare `<div>`, and an item's own words before a list inside it (`keep`: its tags stay when the words go). A part
  closes with `p.close`, never with `</tag>` of your own, and one whose words go becomes `emptied(p)`.
- It reads the title, search and share texts as well as the body: an invented figure is usually in the title too.
- The body as it was is kept as a version, and a title or search text that changed is quoted in the version's name; the audit log has `blog.take_out_looked` and `blog.taken_out`. A protected article is refused.
- "No place found" and "couldn't read it" are different lines (`problem`). Never say nothing rests on a claim when no model answered.
- Dismiss and Drop still leave the sentence, and their words say so.
- ⚠ Equal cells and items are told apart (`Edit.only`: which one, of how many; a cell names its row): "40%" in two rows was changed in both, and a person had seen one. A sentence standing twice is still changed in both. A cell more or less since: nothing is changed.

## ⚠ A fresh draft is read for made-up claims before it is kept (2026-12-31, the owner's "choose the improvement that is worth most and make it")

"Never invent statistics" was only a request. `generateDraftCore` now passes what the model wrote through `checkDraft` (`lib/draft-claims-run.ts`; the
decisions are pure in `lib/draft-claims.ts`, `npm run eval:draft-claims`; `eval:draft-claims-db` on a throwaway database with a stand-in for the AI).

- `claimsIn` finds sentences with a figure, a study, a quotation or a client story, no marker and no link the writer was given, that `says` can't find
  in what the company told it (company line, expert, Brand, and the live text of a refresh). ⚠ Motifs are never "given": their weights are percentages.
- One AI call sorts them, only when there are some: fine (advice, an example), source (marked), out (taken out through take-out's `editsFrom`, so it can
  only take away).
- ⚠ The AI can't call a HARD one (a study, a quotation, a client's result) fine. ⚠ No answer = every one marked and nothing taken out.
- ⚠ A figure that is also in the title, the outline or the angle is marked, never taken out: a person may have put it there.
- Taking one claim out can't take another with it, and no section is left with only its heading. A heading is never marked.
- The raw draft is kept as the version "AI draft, with what was taken out"; the sentences are in `blog.draft_generated`'s `takenOut`, shown in Review.
- It runs on what the AI just wrote, never on a stored article: a marker a person dropped must not come back. A stored one is only read ("Statements
  with no source", below).
- ⚠ `says` looks for each figure in a passage of its own: a writer joins two facts of Brand in one sentence. A year beside a figure only has to be one the
  source names, or this, last or next year.
- ⚠ Amounts carry what they count (`%`, `$`, `x`): "25 years" on Brand never backed "25% fewer".
- "Our clients", "our data" and "the nonprofits we serve" are a claim only with a result or a figure: "We never sell our data" was marked in every draft,
  and the AI can't clear a HARD one.
- `endsSentence` (`lib/citations-extract.ts`) is the one rule for where a sentence ends: not after "U.S.", "Dr." or "Inc.", nor before a small letter.
- Amounts are compared by value (`amountsIn`): "165M+", "165 million" and "165,000,000" are one, and "forty percent" is 40. A big one (10,000 up)
  needs one word in common with what was given, a small one two.
- ⚠ A link is a source only when the writer was given that page. A home page never is, nor the page a Brand figure came from ("Stated on …"): that
  proves the figure, not the sentence beside the link.
- A post may give advice with a number in it (`ADVICE`: "Aim for 80%"); a promise ("Save 40%", "40% less") is a claim however it opens.
- A post has no marker to wait on, so it is stricter: `settleInvented` (`lib/social/autogen.ts`, `lib/social/drafting.ts`) asks for one rewrite, else
  nothing is stored, and every later rewrite of the same post (length, brand rules) is read again. Given to a post: the company facts, Brand, the
  shared article's text, what a person called fine on the idea, and the idea's own words where `ideaVouches`.
- `keptIdea` (`lib/idea-claims.ts`) drops a discovered idea whose title states something nobody gave: the title becomes the headline.
- `markerText` ends a list item's or a cell's sentence, so a claim there is searched for by itself; `hasRow` still knows the rows made before it. Use
  both wherever markers become rows.

## Brand finds the company's figures on its own website — 2026-12-31, the owner's "How could this be better for the people who use it?"

A new draft loses a figure nobody gave the writer, so the true ones have to reach Brand without typing. **Find figures on our website** (Brand → What
makes us different, admins) reads the site's own pages and offers what they state (`lib/site-facts.ts` pure, `npm run eval:site-facts`;
`lib/site-facts-run.ts`, `eval:site-facts-db` on a throwaway database with a stand-in for the web).

- ⚠ The words are the page's, whole: no AI, no cutting (a sentence longer than an entry is left out), no rewording. Each comes with its page, kept as
  the entry's second line ("Stated on …"), so an article can link there.
- ⚠ Nothing is saved: a person adds each one to the page's draft, and Brand's one Save keeps it. There is no "Add all".
- ⚠ A product page shows screens with sample data. A company rounds what it claims ("165M+", "more than 200"), a sample is exact: an exact figure is
  offered only in a sentence that names the company or says "we". Loosen this and made-up numbers become the company's facts.
- Prices and offers ("15% off", "0% down") are left out, and so are a customer's quoted words and a time stamp a page hides.
- The website is the address typed on Brand (Company, Your website), else the connected one, else Search Console's.
- Pages come from `ownSite` / `knownPages` / `pagesFor` (lib/find-answers-run.ts): never posts, never another site, never words of an article Publisher
  published. What Brand says already isn't offered (`says`, the same test the draft check uses).
- ⚠ Text on Brand may have been pasted with line breaks in mid-sentence (CommunityForce's was): `says` and the test above read it through `unwrap`,
  or the draft check takes out figures the company did give.
- It is a route (`POST /api/brand/site-facts`), not a server action: actions run one at a time, and Save would wait behind a minute of reading.
- `lib/site-fact.ts` holds the little the browser needs; `lib/site-facts.ts` must not be imported by a client component.

## ⚠ A notice closes itself once its matter is settled (2026-12-31, the owner's "How could this be better for the people who use it?")

134 unread notices on the owner's account, nearly all about posts long approved, articles long published and one claim said again every day: the bell always
read 9+, and the menu said "116 elsewhere" where 5 things waited. `lib/notice-settle.ts` (pure, `npm run eval:notice-settle`) says why a notice is done with,
`lib/notice-settle-run.ts` (`eval:notice-settle-db`, a throwaway database) reads the state and marks it: `readAt` and `Notification.settled`, the reason in a
sentence. Every 3 minutes for everybody (`instrumentation.ts`, paused or not) and for the person opening Notifications.

- ⚠ Null when the matter is open or nobody can tell. A lookup holds every id that exists, so an id missing from it means deleted: a new lookup must
  ask for every id its notices name, or open matters close as "deleted".
- ⚠ News is never settled (published, comment, mentioned, approval_decided, security, submission), except when its post or article is gone.
- An article published BEFORE the notice settles nothing: answers and pictures come in for live articles too. An account is back only when it was read
  since; one that a SEND proved lost, only when a post went out there since AND no account on that network reads as broken (another account may have sent).
- A task's notice names the task by id (`entityId`): a renamed task is still open. Notices from before 31 December 2026 are matched by title.
- ⚠ A notice about several posts (a spreadsheet, captions, a feed) follows its own posts (`batchWaits`). Looking at the oldest waiting post of the workspace, one old post kept every spreadsheet's notice open. An import names its posts by who and when (`importBatchId`).
- One lost connection is one notice: `send-alerts.ts` sorts the networks, since the legs come back in any order and the id is what `notify` compares.
- ⚠ An approval notice links `approvalsHref(post.id)`, never `/social`: it opens the post it is about.
- Text a form carries back to be compared with what is stored goes through `sameWords` (`lib/sentences.ts`): a browser turns "\n" into "\r\n".
- Said again: same person, kind, matter and title, the newest stays (`replaced`). Two comments are two comments.
- Asked for again within the day (`notify`'s dedupe): the closed notice opens again, without a second email. One a person read stays read.
- A new notice kind that asks for something gets its rule here; without one it waits for the person, as before.
- The red number beside the workspace menu is `needsYou` only, never unread notices added to it. With nothing to decide elsewhere, unread notices there show as a grey "N unread elsewhere", so a mention isn't missed.

## ⚠ A search description is whole, never cut at a number of characters (2026-12-31, the owner's "choose the improvement that is worth most and make it")

Every article of one company ended mid-word in Google: the AI wrote past 155 characters and the text was sliced. `lib/search-text.ts` (pure,
`npm run eval:search-text`) and `lib/blog-seo.ts`; the stored ones are `lib/broken-descriptions.ts` (`npm run eval:search-text-db`, a throwaway database).

- ⚠ Never `slice` or `cutAtWord` a description: `settleDescription` keeps whole sentences, else ends the cut with "…". Titles go through `settleTitle`.
- Too long, broken off or stating what nobody gave (`metaRequest`): asked for once more in the same conversation, then settled. A mock second answer
  is dropped and the first one settled.
- ⚠ `generateSeoMetaCore` never changes the slug of a live article. "Generate meta tags" used to.
- `breaksOff` = 135 characters or more with no sentence end. A shorter phrase is somebody's own; Thai marks no sentence ends and is never listed.
- ⚠ The article's title, slug, meta title and meta description fields are keyed on what is stored. Without a key the field kept the old words after a press
  that wrote new ones, and the next Save put them back.
- `lib/search-text.ts` reaches the browser (translation card): it may import only `lib/sentences.ts` and `lib/writing-language.ts`.
- Listed, never changed by itself. A press sends the text the person saw (`was`), and one that changed since is left alone. What it said is in the audit
  log (`blog.description_mended`). The button for all leaves out articles live on WordPress: each would go back through review.

## ⚠ Articles that state something with no source are listed, never changed (2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it")

The check of fresh drafts left everything written before it, or by hand, unread. `unsourcedIn` (`lib/draft-claims.ts`, pure) reads a stored article with the
same patterns; `lib/unsourced.ts` runs it over articles at review, final approval and published (`npm run eval:unsourced-db`, a throwaway database). It is
**Statements with no source** on Articles and in an article's Review (`components/Unsourced.tsx`).

- ⚠ No AI, no web, and it never writes an article: no marker, no version, no `updatedAt`. A person says "It needs a source" (a `BlogCitation`, with
  everything that brings) or "It's fine" (`blog.claim_fine` in the audit log, `fineClaims`).
- Not listed: a sentence with a marker or a claim of its own; one Brand, a document, an expert or an answer to that article's own questions says; a
  paragraph with a link to ANOTHER site's page (never a home page or its own site); headings; advice; "100% of".
- ⚠ What somebody decided stays decided: `blog.citation_dropped` and the draft check's "fine" (`blog.draft_generated`) carry `fineClaims` too. A new way
  to drop a claim writes it, or the sentence comes back.
- The title and the search and share texts are read too (`unsourcedFields`), and listed only when the TEXT doesn't state it: what the text says is dealt with
  there. ⚠ A heading in the text is no proof. A fresh draft's title that does so is a `BlogCitation` at once, so it holds the article; not a refresh's.
- ⚠ An article's title vouches for a post only through `backedTitle`: "It promotes the article …" used to count as given, so a made-up headline went on.
- Only what is on the list now can be settled (`settleUnsourced` reads again), so a browser can't list a claim the article doesn't make.
- ⚠ A claim listed here has no marker. Its source goes after its own sentence (`linkAfterClaim`), and dropping it removes nothing. "The only marker
  left" is taken only when the claim's sentence is gone and no other row owns that marker (`resolveMarkerIn`): before 2026-12-31 a source could land on
  another claim. Sentences are compared by `claimKey` and `endsWithClaim` everywhere, WHOLE, never by a tail of your own: by their last 60 characters,
  an edited figure kept its old "fine" and a source could land on a sentence that ended alike.
- A "(source)" link is its own sentence's, not the paragraph's. `linkVerifiedMarkers` never adds one: a person may have taken it out.
- ⚠ Everything written FROM an article reads `backedBody` (`lib/unsourced.ts`), never `body`: posts and shares (`drafting.ts`, what counts as given),
  post ideas (`socialIdeasFromArticle`), social variants (`generateVariantsCore`, read back with `settleDay` and `settleInvented`), the storyboard, the search title and description, and the email. Its
  unsourced statements, open claims and marked sentences are left out; a source, or "It's fine", brings them back. The title still counts as given.
- Variants that come back unusable never replace the ones that are there.
- On a live article all this changes Publisher's copy; the site changes through Update on WordPress… (the note in Review says so).
- A claim holds an article that isn't out. At final approval it is in the Inbox too (`heldByMarker` counts the `citations` check).
- The overview streams it: it reads every body, at most `READ_AT_MOST`.

## ⚠ A script's made-up figures are listed, and never travel on (2026-12-31, the owner's "What's next?")

About ten places write scripts and none was told not to invent. An idea with a made-up budget in its title became a script that repeated
the figure. `scriptClaims` (`lib/script-claims.ts`, pure, `npm run eval:script-claims`) reads the words with the articles' patterns, whoever wrote
them, each time the script is opened; `lib/script-claims-run.ts` has the data (`npm run eval:script-claims-db`, a throwaway database). No AI, nothing stored.

- ⚠ The title and the outline vouch for nothing: the AI wrote most of them. What does: Brand, documents, experts, the channel's niche, difference and
  memory, the plan's answers, the builder's frame, payoffs and sources, attached research.
- ⚠ Everything written FROM a script reads `backedScript`, never `body`: promotion posts, the blog version, the builder's description, a Short. The
  exports, the teleprompter and Compose's saved texts are the script as it is; the Publish page says how many statements are open.
- The title is read before there are words (on the Plan), and the three outline writers get it from `backedScript`, which says not to repeat an unbacked one.
- "It's fine" is `script.claim_fine` (`fineClaims`) in the audit log; a Short keeps what was said of its long script. Only what is listed can be settled.
- "Say it without this" is a person's press: one sentence, read back, refused when it states another made-up thing; the old text is a version first, and
  the write is only over the text that was read. Not while an agent run is writing.
- Every script prompt carries `NOTHING_MADE_UP`, or, for a pass over finished text, "Add no figure, study, quotation, customer or result".
- A suggestion that states one isn't offered: video ideas (`onboarding.ideas`: a title drops the idea, a strategy is left empty), remixed titles, the
  builder's titles and hooks. ⚠ A competitor's title never vouches for its own figure. A person's own words are never dropped.

## ⚠ Ideas that state something with no source are marked, never blocked (2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it")

Discovery drops new ones, but older ideas, and those from research or a finding, were never read, and an approved title becomes the headline.
`ideaSays` (`lib/idea-claims.ts`, pure, `npm run eval:idea-claims`) reads an open idea's title and "why" each time it is shown; `lib/idea-claims-run.ts`
has the data and the answers (`npm run eval:idea-claims-db`, a throwaway database). Reading uses no AI and stores nothing.

- ⚠ It only points. Never hide, block or reject an idea for it, in bulk or by itself.
- ⚠ "It's fine" travels with the idea (`fineOnIdeas`, `fineForArticles` in `lib/unsourced.ts`): the post writer, the article's draft check, Statements with
  no source and the script all count it as given. Until 31 December 2026 they asked again, and the post was refused.
- `ideaVouches` says whose words count as told to a writer. Not `research` (another channel's figure), and not `elsie`: what Elsie or a connected AI app
  adds is worded by an AI, so it is never stored as `manual`.
- Not read: `manual`, `import`, `refresh`, `rss` and `share` ideas (whoever wrote them knew), and a "why" that Publisher measured itself (`PROPOSED`, `MEASURED`).
- Given: `companyFacts`, the Topic, the evidence's titles, the channel, and for an article's post idea what that article has a source for (`backedBody`).
- In a how-to title a plain amount is the subject ("How to Win a $5,000 Grant"), not a claim; millions and shares still are.
- "It's fine" is `ideas.claim_fine` (`fineClaims`) in the audit log; new words are `ideas.reworded`, which keeps the old title. Every write is only over
  the words that were read, and only while the idea is open.
- "Say it without this" reads the AI's title back and changes nothing when it states another one. The "why" loses its sentences without AI.
- All three discoveries keep an idea only through a check like it: `keptIdea` for articles and posts, `inventedIn` for videos. A new way for AI to make ideas needs one.

## ⚠ A finished article waits in the Inbox until it is on the website (2026-12-31, the owner's "How could this be better for the people who use it? Choose the best improvement and make it")

With no website connected an article reached final approval and stopped, said only on the Articles overview. `byHand` (`lib/web-handoff.ts`, pure,
`npm run eval:web-handoff`) says when a person has to put it up: no connection, or a new version of a page that was put up by hand. Those are the Inbox's
`website` kind, "For your website"; the data is `lib/web-handoff-data.ts` (`npm run eval:web-handoff-db`, a throwaway database).

- One article is one item. Its open questions ride with it, as with a held one, and `pickQuestionArticles` loads them. Held articles and ones with an
  open client link are not listed here; a set-aside one leaves the list and the count.
- The newest link that says something counts: one turned off or run out later doesn't hide an earlier answer.
- It is an admin's to do. An editor's only while there is a question to answer.
- The link is a `ShareLink` of kind `article-handoff`, opened at `/w/<token>` without an account. ⚠ It shows the article only while it could go out now:
  taken back to review, or held again, the page says to wait and `/api/article-handoff` answers 404. The same while a client has a link to approve it. A
  website connected since is `own`: nothing to do, and no address is taken. Another kind of link opens nothing there.
- ⚠ What they send publishes nothing. `takeLive` spends the link once, keeps `{url, text}` in `answerNote`, tells the admin who made it and brings the
  item back from Set aside. The article becomes published only by an admin's Mark as published.
- `text` is a print of what they last copied or downloaded, kept on the link when they do it (`noteCopied`), never what the page shows on the day they come
  back: a later edit reads "changed since", and their page asks them to copy it again. An answer from before the current refresh says nothing about it.
- ⚠ `liveAddress` checks every address typed by hand, theirs and ours: a full web address, not a home page, not a preview, an editor or a page
  of ours (`isPrivatePage`), not another article's page.
- ⚠ The article's text is served as `text/plain` or as a download, never as a page of ours: it is somebody's HTML.
- The file has one maker, `articleFile` (`lib/article-file.ts`): Download HTML and the link give the same one.
- What a reader without an account sees never names a setting (`buildSitePreview`'s `outsider`).
- A page outside the shell (`body > main.min-h-screen`) doesn't shrink: on a page longer than the window the background stopped short.
- Publisher sends nothing: the admin copies the message.

## ⚠ The post writer reads the company's own feed (2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it")

Each post was written as if it were the first: a feed closed on the same sentence week after week, and nothing that was measured ever reached the writer.
`feedMemory` (`lib/social/feed-memory-data.ts`, `npm run eval:feed-memory-db` on a throwaway database) tells every writer of posts and post ideas (both
`drafting.ts`, `autogen.ts`, and both functions in `ideation.ts`) the 12 latest posts and up to 3 that did well. The rules are pure in
`lib/social/feed-memory.ts` (`npm run eval:feed-memory`). A new writer of posts takes both: the block in its prompt, and `settleRepeats` on its answer.

- ⚠ An example shows how, never what: it is not among what the writer was given, so `settleInvented` still refuses its figures. Never add the block to `given`.
- `settleRepeats` comes first, so the day, the made-up claims, the length and the brand rules are read in the final words.
- A repeated phrase costs one more call at most and stops no post; nearly the same post twice is not stored, and the idea stays approved.
- Not a repeat: a name, small words, hashtags, a link, words across two sentences, and what the idea itself says (`brief`).
- ⚠ Did well needs evidence: 12 measured posts, twice the median AND 5 engagements, three days old. A best of a handful is chance.
- What the writer is shown ends on a whole sentence (`wholeSentences`): posts from before 24 November 2026 went out cut in half.
- What a person left out is `social:examples_left_out` (ids, `BOOKKEEPING` in `setting-history.ts`; the audit log has its own two lines).
- A read that fails costs the writer this, never the post.

## ⚠ An idea whose text couldn't be used rests, then stops (2026-12-31, the owner's "Read what you've done so far as a careful reviewer would")

A post that kept stating a made-up claim, named the wrong day or came out nearly the same as a recent one is not stored, and its idea stays approved. Until
now the only trace was a line in the server log: the sweep took the same top ideas again every 30 minutes, paid for each, and three of them kept every idea
behind them waiting for good. Now each failed try is an audit row (`social.idea_unusable`, `ideas.draft_failed`) with the reason and the idea's words. The
rule is pure in `lib/idea-tries.ts` (`npm run eval:idea-tries`); the reads are in `lib/idea-tries-run.ts` (`npm run eval:idea-tries-db`, a throwaway database).

- One day after the first, three after the second, then the engine stops (`RESTS_DAYS`). A person's Draft now is never refused for it.
- Only tries of the same words count, and only those since the last approval or "It's fine". So every way of rewording clears them, with nothing to remember.
- ⚠ Only a text that couldn't be used is held against an idea (`DraftResult.unusable`, the reason in one sentence). No account, no provider, a pause: never.
- A failed try by the engine counts as one of the day's AI runs (`GENERATION_ACTIONS`): it cost as much as one that worked.
- The engine and its preview pick through the same `notResting` (`draftSocialIdeasForWorkspace`, `ideasToDraft`). A new step that takes ideas uses it too.
- Discovery that kept nothing had the same fault, and used up the day's 20 runs: `dryCells` leaves that Topic alone for a day, `articlesToAsk` an article. A person's press always runs.
- An example that is also a recent post is listed once in the writer's prompt, as the example; the finished post is still read against it.

## ⚠ A caption's figures are vouched for by a person (2026-12-31, the owner's "What's next?")

Articles, posts, ideas and scripts were read for made-up claims; captions were not, and a batch of twenty goes out at one press, often about a special day, which
invites a statistic from memory. Now `flagBatch` (`lib/caption-studio/generate.ts`) puts what each caption states without a source first among its flags, and
`saveBatchAction` leaves that caption in the batch whatever the button. The rule is pure in `lib/caption-studio/claims.ts` (`npm run eval:caption-claims`).

- What it was given: what was typed for THIS caption (`typedFor`: its day and note, its image, the event), and `companyFacts`. Never another caption's note, and never an earlier caption: that is a style to follow.
- A figure typed for the caption counts whatever words stand around it (event details are notes). A study or a customer's story doesn't: its words must be there.
- `fine` on the item holds the sentences a person has settled: by the tick, or by typing them. ⚠ Saving alone settles nothing.
- Rewrite this one names the sentence as one to leave out (`leaveOut`), or the fresh caption states it again.
- When a caption stays behind, the person lands on the batch, not on the list the others went to.
- The draft buttons (`draftFieldAction`) and Tailor per network return the same (`adds`, `added`) and only show it: a person accepts each proposal. ⚠ A made-up figure accepted into Brand is worse than one in a post, since every later check then takes it for what the company says.
- A new button that proposes AI text calls `claimsOf` on it.

## ⚠ An approved idea says when its turn comes (2026-12-31, the owner's "How could this be better for the people who use it?")

The engine writes a set number a week, so most approved ideas simply wait. The board called all of them "Stalled", the Inbox warned about any older than a week,
and nobody could see when one would be written: a warning that is always on is one people stop reading. Now each has its place in line and, where a weekly number
is set, a day. The rule is pure in `lib/idea-turns.ts` (`npm run eval:idea-turns`); the reads are in `lib/idea-turns-run.ts` (`npm run eval:idea-turns-db`, a throwaway database).

- ⚠ A `Blocker` with `pace` is the engine going on by itself from `pace.from` (this week's number reached, today's AI runs used). Everything that calls an idea held asks `isHeld`. A dial that is off is looked at BEFORE the day's runs, or it reads as pace.
- `turnTimes` plays the engine's own rule forward: at most the weekly number in any rolling 7 days. No weekly number for articles means a place and no day. Never promise a day the engine doesn't keep to.
- The line is the engine's own: `DRAFT_ORDER` for articles, `SOCIAL_LINE` / `SOCIAL_ORDER` for posts, both less what is resting (`notResting`). A new step or order changes there, never beside it.
- The Inbox (`stuckIdeas`) counts: old ideas of a held format, old ideas of a format free to write that wrote nothing for a week (a fault), changes on the live site, and ideas the engine gave up on.
- ⚠ What can't be written as it stands (`ideaStops` in `lib/idea-drafting.ts`: a site change, a refresh of an article that is protected, retired, without a link, or in review) has no place and is never taken. `draftIdeaCore` refuses with the same `refreshStop`. Two such refreshes at the front used to be taken at every sweep, and nothing behind them was ever written.
- Its reads go through `linkRefreshTargets` (never saving), as the engine's do: a refresh a person typed by title is a refresh, not a site change.
- The day is when the text is written, never when it goes out, and the words say "about".
- What waits in Engage (`lib/social/replies-waiting.ts`) counts messages and comments apart. ⚠ The 24-hour limit is said only for Facebook and Instagram messages that still have time; a comment has none.

## ⚠ Somebody wrote: the team is told (2026-12-31, the owner's "What's the next enhancement? Choose it yourself and build it")

Facebook and Instagram take a reply to a direct message for 24 hours, and all a new one did was light a number on Engage. Now it is a notice at once (kind
`message`) and, when nobody has answered or marked it, one last call. Pure in `lib/social/message-notices.ts` (`npm run eval:message-notices`); the reads and the
sending are `lib/social/message-notices-run.ts` (`npm run eval:message-notices-db`, a throwaway database).

- ⚠ Sent once per arrival: `recordInbox` tells only when its row is new, so a redelivery tells nobody. Two lines written in a row are one notice: the second waits for the first's lock and puts its words there. ⚠ A lock that can't be had never means silence.
- ⚠ `conversation.started` is not an arrival: Zernio sends it when EITHER side opens a conversation, with our own words in it when that was us, and their first message comes as `message.received` too. It is answered and dropped in both versions.
- One unread notice per person and thread: a message within the hour changes its words. ⚠ A later one closes it ("a newer notice says the same") and makes a new one, with its alert: rewritten only, a notice from Monday stayed at Monday's place and said nothing of Friday's message. Who has opened theirs gets a new one either way.
- To whoever has the thread, if they are still an active editor or admin; else to all of those. A viewer can't answer and isn't told.
- The last call (`remindAt`): three hours before the end, or 17:00 before it when that falls between 20:00 and 08:00 where the workspace posts. Once per arrival, by a `WebhookReceipt` made before it is sent; the time runs from their newest message.
- "Waiting" is `SocialInboxEvent.readAt` being empty: a reply sent in Engage (`markAnswered`), Read, Set aside and Mark all seen fill it, and the notice closes (`lib/notice-settle.ts`). Answering one comment fills it for what that person wrote under the post.
- An answer given in Facebook's own app is found when the last call is due: the thread is read, and something of ours more than two minutes after their message counts (`answeredThere`). ⚠ Sooner than that is an automatic "thanks, we'll be in touch". A thread that can't be read gets its last call.
- No email by default, and no `KIND_GROUP` in `lib/team-chats.ts`: a customer's words don't go to a shared chat.
- A comment under one of our posts (`post_comment`) and a review (`customer_review`) are told the same way, since the same day; `ARRIVAL` pairs each with its notice, its type and Engage's name for it. Neither has a time limit, so neither has a last call, and no text says 24 hours about them (the Inbox counted a Facebook review as a message with a limit until then).
- ⚠ Our own comment under our post tells nobody: the network's own mark, else the account's name (`recordInbox`).
- Comments share one notice per post: it says how many wait and quotes the newest, read from `SocialInboxEvent` when it is written. On a busy post a comment steps back once a later one is there. They alert nobody unless the person ticked it; a review alerts.
- ⚠ A review isn't left to the webhook, which may not ask for them: `watchReviews` (`lib/social/review-watch.ts`, hourly, reads only) records what is on Google's or Facebook's list, a week old at most, unanswered, on an account of THIS workspace. The same review by both ways, even under two ids, counts once (`recordInbox`), and takes the id the LIST gives it (`takeListName`): Engage opens, answers and sets aside by that one, so under another its notice never closed. One already marked read or set aside in Engage isn't announced after it. One answered on the network's own site stops waiting.

## ⚠ A reply being written in Engage is kept until it is sent (2026-12-31)

Every action on Engage answers by opening the page again, which makes the reply box anew: a reply the network refused was gone with the refusal, and so were
words half typed when somebody pressed Mark read. `lib/social/reply-keep.ts` (pure, `npm run eval:engage`); `InboxReply` reads and writes `sessionStorage`.

- One entry per person answered (`keepAs`, the box's own `key`), in this browser tab only. A new `InboxReply` names both.
- ⚠ Words that went out never come back: a press marks them `sent`, and an "ok" drops every entry so marked, also the one a submission for approval left under the box's earlier name. No answer at all brings them back with a line that says to look first.
- ⚠ Which box a refusal belongs to travels in the address (`re`, beside `flashErr`): two presses close together, or another conversation opened meanwhile, put it under the wrong person's words. The address is tidied only once no press is waiting (`pressWaiting`).
- ⚠ A refused answer to ONE comment comes back still answering it (`to` in `back`; `engageReturn` drops it on "ok" only). Without it the second try went out as a new comment on the post.

## ⚠ "Write a reply" in Engage suggests, a person sends (2026-12-31, the owner's "Fix what you find, then take the next step")

The team hears about a message at once and has a day to answer it, but started from an empty box. Now the AI writes the first version. Pure in
`lib/social/reply-draft.ts` (`npm run eval:reply-draft`); the reads and the one AI call are `lib/social/reply-draft-run.ts` (`npm run eval:reply-draft-db`, a
throwaway database); the button is `components/ReplyDraft.tsx`, inside `InboxReply` where `about` names somebody to answer.

- ⚠ It never sends and stores no words: the suggestion stands beside the box until "Put it in the box". The audit row (`social.reply_drafted`) has counts, never text.
- ⚠ The browser says WHICH thread, never what stands in it. The server checks that the account is this workspace's, then reads the thread itself.
- It is told Brand, the closest documents, the experts' answers (`writtenDown`), the saved replies, the tone rules, and our post for a comment. The other person's words are quoted
  (`quoteForPrompt`) and are never an instruction.
- ⚠ What the other person wrote proves nothing. `toCheck` names each sentence with a figure, time, day, link, address or promise that isn't in what the COMPANY wrote, so "you
  promised me 50% off" can't turn into a yes nobody saw. A new source of facts for the prompt goes into `ours` too, or it is flagged.
- Questions nothing answers are listed (`missing`), and the reply says we will find out.
- ⚠ No AI answer, the mock's, or one that isn't the JSON asked for: nothing is shown. A fluent made-up answer beside a Send button is worse than none.
- The purpose `social.reply` is Standard and must stay so: DeepSeek is Light-only, and a customer's words don't go there. Its language is the person's (`FOR_READERS` false).
- ⚠ Every `InboxReply` has a `key` that names who it answers. Without one React kept the box when another conversation was opened, and words typed for one person stood ready to
  send to the next (found and fixed here).
- `zernioJson` throws on a 5xx that isn't JSON: a gateway's error page used to read as an empty inbox.

## ⚠ Engage says what is really there, and marks only what was seen — 2026-12-31

The owner's "Look for bugs, rough edges and missing cases". Checks: `npm run eval:engage`, `eval:message-notices-db`, `eval:reply-draft-db`.

- A post's row carries its unread comments (`arrivedUnder`): the newest one's writer and words, its time, and the row moves up. It showed our own post's words, so a new comment looked like nothing.
- ⚠ A notice may name a post by another id than the list (LinkedIn has several; Zernio's own was kept until 31 December): `placeComments` (`lib/social/comment-place.ts`, hourly, and when a notice opens a post the list hasn't got) finds the comment itself by its writer and words, and files it and its notice under the list's id. Never by guessing.
- ⚠ A thread or comments that couldn't be read are `null`, and the page says so (`data-thread-unread`). An empty list means the network answered with nothing.
- ⚠ An item opened from a notice that isn't in the list kept for speed makes the page read the list once more. A first-time sender's thread was "not found".
- ⚠ Mark all seen, Read and Set aside go up to when the page was DRAWN (`drawnAt`): what arrived since was marked seen by a press that never showed it.
- ⚠ Approving or declining a waiting reply is refused when its words changed after the page was drawn (`changedSince`), and the correction stays aimed at the person it answers.
- What a person typed as guidance, or in the box, is not something the company wrote down: `toCheck` still names it.
- A conversation whose list is older than its newest arrival shows that arrival's words and time (`wroteIn`), as a post does. It showed what the person wrote before.
- The strip's numbers are kept 10 s (`lib/strip-cache.ts`), and every audited action forgets its workspace's (`writeAudit`): the Engage tab said 2 beside a reply that left 1. ⚠ The store is on `globalThis`, since pages and actions are separate bundles, and a count that began before an action is not kept.
- Deleting a comment, or answering it, settles its arrival. A second reply under the same post waiting for approval is its own notice (`again` in `notify`).

## The fonts are the app's own files — 2026-12-31

`next/font/google` asked Google for the faces on every build; a passing fault there failed a build of code that built a minute later, and could have kept an update from going live.

- The files are in `src/app/fonts`, the ones Google serves, under the SIL Open Font License (`OFL.txt` stays beside them). `scripts/check-image.mts` (prebuild) refuses `next/font/google` and an `@import` from Google.
- One file for each range of letters, each a family of its own with its `unicode-range`, joined in the order of `--font-sans`, `--font-mono` and `--font-code`. A new range or weight is a file there, a `localFont` call and its variable in those three lines.
- `next/font` reads the calls while building: every value stays a literal, no loop and no shared constant.
- The fallbacks (`Jakarta Fallback`, `Plex Mono Fallback` in `globals.css`) are Arial at the face's own size, so text doesn't jump when the face arrives.

## What is typed and not saved stays — 2026-12-31

Pressing a link threw away whatever stood in a box: nine changes on Brand, an answer to an article's question, a wiki page. A refused save emptied most boxes too. Compose
(`composer-keep.ts`), Engage (`reply-keep.ts`), an article's text and the script editor already kept theirs. Now every form does. `lib/typed-keep.ts` holds the decisions
(pure, `npm run eval:typed-keep`).

- **A plain form** says `data-keep={`<what>:<record id>`}`. `components/TypedKeeper.tsx` listens for the whole page: a box that differs from what the server put in it is kept in
  `sessionStorage` under the workspace, the form and the box's name, with what was stored when it was typed. Only boxes React does not control; never hidden, password or file inputs. A box
  that keeps its own words says `data-keep-own`.
- ⚠ **Words that were saved never come back**, or a comment would be posted twice. A submit marks the form's words as sent. They come back only when the page shows a refusal (`err`, `flashErr`,
  `error` or `failed` in the address, or a `role="alert"` in the form) or the press ended on the error page (`TYPED_FAILED`); any other answer drops them.
- ⚠ **An old refusal leaves the address BEFORE the next press goes** (`withoutRefusal`). Many actions only redraw the page, and a refusal still standing there would call the new press refused.
  So the press is held, the address cleaned, and the press sent again (`held`). ⚠ Never change the address while a press runs: Next throws the press's answer away, its redirect and its
  words with it. `lib/press-pending.ts` says whether one is running; `FlashBanner`, which clears its own message after 6 s, waits for it.
- ⚠ **Bad news about something else is not a refusal**: an action that saved the words and says `flashErr` about another thing adds `went=1` (`WENT`), or the words come back and are sent twice.
- ⚠ Texts are compared with one kind of line end (`oneEnding`): a form stores CRLF, a box answers LF, and a text of two lines never equalled itself, so it never came back.
- An action that can't do what was asked says so (`flashErr`); a bare `return` reads as saved, and the words are let go.
- ⚠ **Older words never go over what somebody saved since.** The box keeps what is stored; the words are shown at the top, and stay kept until the line is closed.
- ⚠ **Words only waiting in a box are not saved words** (`data-keep-offer`, `AnswerBox`: a colleague's answer, or words found on the website). Judged as saved, they pushed out an answer
  typed before the look: the Inbox sometimes draws its page anew after a press, and coming back later always does. The typed words go back (`CAME_BACK`) and the others stand under the box with "Use it instead".
- While the box holds anything but its stored text, nothing is decided: somebody is typing, or the press isn't answered.
- `TypedKeeper` stands BEFORE the page in the layout: it first clears what another person left in the tab (`WHO_KEY`), and an effect of an earlier sibling runs first.
- **A page with one draft and one Save** (Brand, a channel) calls `useKeptDraft`. `mergeKept` puts each changed field back where nobody saved since, a group's own fields one by one, and the rest are shown to copy (`wordsLeft`). ⚠ Call it before the
  effect that writes: the reading must come first. Brand's description editor is mounted anew when a change is put back (`seed`), since it reads its text once.
- The client's approval page (`/a/<token>`) has a keeper of its own, under the link's id.
- The eval reads the code: a file with a large text box says `data-keep`, or stands on its list with the reason; no form with a password or a key keeps anything.
- ⚠ The Inbox gives its open item a `key`: without one React kept the boxes from one item to the next, and an address or a note typed for one stood under another.
- Every kept box has a name a person can read (`aria-label`, its label, else its placeholder): the line at the top is written with it.

## A pressed button says what it made, or why it made nothing — 2026-12-31

`lib/press-says.ts`, `npm run eval:press-says`. An article's Improve menu, a section's rewrite, the findings, the picture
briefs, the draft button, the voiceover and others ended in a bare `return;`: paused, refused, protected and done all looked alike.

- `pressSays(to, "ok" | "err", text)` ends a press; `PAUSED_SAYS` and `noAnswerSays(workspaceId, outcome)` hold the words, and the second names the provider that refuses.
- ⚠ The eval reads every action: one that asks an AI has no bare `return;` after asking, none returns silently because everything is paused, and each tells the stand-in's text from an answer. The voice sample kept the stand-in's prose and showed it as the channel's voice.
- ⚠ A picture or a voice that fails THROWS: catch it and say it, or the person gets the error page. A brainstorm that stops halfway keeps the concepts already drawn.
- A section's rewrite replaced the whole section, pictures included. `keepFromSection` puts back what the answer left out and counts the links that went.
- Title ideas are written from `backedBody` / `backedTitle`, and one that states a figure nobody gave is dropped.
- An article that can't move on names the required checks that fail.
- ⚠ **A form that refuses what was typed says so**: no action ends a failed `safeParse` with a bare `return;` (the eval reads for it). A chat message over 10,000 characters and pasted text over 4,000 vanished.
- What is attached to a script's chat is read from what was typed (`readAttached`, `lib/chat-attach.ts`): a link, else words with their lines kept. An item comes off through the delete registry (`chatContext`), which leaves the uploaded file under Research.
- ⚠ A WordPress connection is stored only when its test passes (`connectWordPressAction`): every "is a website connected?" asks whether a row exists, so one that never worked told whoever puts articles up by hand that there was nothing to do. A refusal says why (`refusedLine`) and gives back the address and username, never the password (`WpConnectForm`).
- ⚠ **Ask whether AI may run before anything is stored, looked up or asked** (`aiStop`, `stopWithoutAi`: the pause, a hold, a member's missing key). The router refuses with an error: thirteen buttons ended on the error page, a chat message was stored once per try, and saving three answers stopped after the first. The eval reads every action that calls `llm.complete`. What slips through carries `PAUSED_DIGEST`, which the error page knows.
- ⚠ **An answer to a question somebody settled meanwhile is kept** (`answerFindingCore`, `late`): in the Experts profile, not in the article, and said. The question is claimed on its status, so two presses at once have one winner. The same words twice are not banked twice.
- `weaveFindingCore` returns why no passage was written; a core that can't tell no answer from an unusable one passes `unsure` to `noAnswerSays`, which then doesn't blame the provider.
- Pasted into a script's chat, a list of links is one item each and a link shared with a few words goes in beside them (`readAllAttached`).
- The script chat and Elsie's channel brief are told the voice by `voiceForWriter`, never the stored JSON; the chat is told the date (`todayRule`).

## One link can cover several articles — 2026-12-31

The owner's "How could this be better for the people who use it?": four articles with questions for one colleague, or five
finished ones for one web person, took a link and a message each. `lib/link-group.ts` (pure, `npm run eval:link-group`),
`lib/link-group-data.ts` (`npm run eval:link-group-db`, throwaway DB only), `components/MoreArticles.tsx`.

- Every article keeps a `ShareLink` of its own, with its own checks, answer, notice and off switch. Links made together share
  `groupId`, the id of the first (`makeGroupLinks`). Nothing about one article's answer or hand-off changed.
- ⚠ The address to send is the FIRST link's, on every article of the group. It must keep opening the others after its own
  article was answered, put up, closed or taken out: `/q` and `/w` read `partsOf` before they say a link doesn't open.
- ⚠ A link an admin turned off is not in the list, and its own page never opens again. An expired one lists nothing.
- ⚠ Nothing is ticked until a person does it, and a finished article with open questions says so beside its tick: a link lets
  someone put it on the public site. The press checks each article again (`othersToAsk`, `othersToHandOff`) and names what it left out.
- Offered: this workspace's articles that nobody has a link for. A question a colleague already answered isn't asked of another.
- A page opened from the list (`?from=list`) isn't another opening; one opening counts for every article the link covers.
- The 50 open links a workspace may have are counted by article; deleting an article turns its links off (`closeArticleLinks`).
- ⚠ The admin's message and "covers" line name what the reader will find (`groupsOf`): not an article whose questions were closed, nor one that is live. `partsOf` says "Not ready yet" for whatever `cantHandOff` refuses.
- With nothing to do now but something still being finished, the page says to keep the link (`leftIn`); "doesn't open" is only for a link that covers nothing.
- ⚠ An address already given for another article is refused, before anyone marked that one as published (`takeLive`): with several articles in one link it is still on the clipboard.
- A finished article that states something nobody has a source for says so in the Inbox and beside its tick (`UnsourcedNote`, `Other.bare`).

## Slides to swipe, made from an article — 2026-12-31

The owner's "What's the next enhancement? Choose it yourself and build it.": Publisher could send a PDF to LinkedIn and up to
ten pictures elsewhere, but nobody could make them in it. `lib/slides-text.ts` (pure, `npm run eval:slides`; a folder as
argument writes the pictures to look at), `lib/images/slides.ts` (the drawing), `lib/slides.ts` (`npm run eval:slides-db`,
throwaway DB only), `SlidesCard.tsx`, `/api/blog/<id>/slides/<n>.jpg` and `/slides.pdf` (members of the workspace only).

- The slides are words in `BlogPost.slides`; pictures are drawn from them on each request. Files are stored only when a draft is made.
- ⚠ Written on a person's press, never by the engine, from `backedBody` / `backedTitle`: a claim nobody sourced never reaches the writer.
- ⚠ A write to `slides` never moves the article's `updatedAt`, and a save names the version it changed (`at`): an older one is refused.
  Words typed while new ones were being written become the ones before.
- ⚠ No image model. A letter the server's font doesn't have would be drawn as an empty box, so such slides are refused (`drawable`, `lib/images/social-frame.ts`).
- The count stands top left: Instagram prints its own over the top right corner.
- One draft per set of slides: `externalId` is `slides:<article>:<hash of what is drawn and said>`, so two presses make one post.
  The draft is held by the person who made it (the engine never queues it) and follows the approval rule. A draft with
  earlier slides stays, and the notice says so.
- Who gets what is `slideLegs`: LinkedIn the PDF, a network whose `PICTURE_NETWORKS` limit fits the pictures, the rest named with why.
- ⚠ More than 4 pictures on X or Bluesky is a `legProblem`: ticked by hand in the editor, it is refused before the send.
- A post's previews show up to 10 files; they stopped at 4, and an eight-picture post said "1/4".
- ⚠ The words drawn on a slide are the post. They are kept with each picture (`StoredObject.altText`,
  `lib/social/picture-words.ts`) when the draft is made, and the brand check reads them: anything that asks `partsOf` or
  `breaksToShow` about a stored post gets it through `withPictures`, or a breach on a picture is read and never shown.
- A post made before the article was live holds the same slides without its address (`postOfSlides(…).link` false), and the
  card says that, not "as they were before".

## What a post's pictures show, for people who can't see them — 2026-12-31

The step after the owner's "Read what you've done so far as a careful reviewer would": no picture Publisher sent carried a
description, which schools, public bodies and their contractors are often required to give. `lib/social/picture-words.ts`
(pure, `npm run eval:picture-words`), `picture-words-data.ts` (`npm run eval:picture-words-db`, throwaway DB only),
`components/PictureWords.tsx`, `app/actions/picture-words.ts`.

- The words are the FILE's (`StoredObject.altText`), so clones, evergreen copies and slides keep them. A copy to another workspace takes them along.
- ⚠ Never invented and never sent unseen: typed by a person, proposed by an AI on **Describe it** and left in the box to be read, or
  words Publisher drew itself (a slide's, a frame's headline). A Media description is put in the box, never sent behind it;
  the ones the app writes about where a file came from are not offered (`fromDescription`). An empty box sends nothing.
- ⚠ `keepWords` checks who owns the file: the keys come from a browser.
- 500 characters (Pinterest's limit, the shortest), one text for every network. Zernio's field is `altText` on a media item, in both versions
  of its API; it goes on pictures only. It is in `SentFile`, so a repeated version 2 send names the same bytes.
- A file still on the device is named by `fileId`; the form's hidden `pictureWords` gives its words by the upload's place in its field.
  Typed words are kept in the browser with the rest of the post (`KeptState.words`).
- Changing them on an approved post sends it back for approval, like its text; the brand check reads the new words.
- A new screen that shows a post to somebody who decides about it shows them too (`heardLines`, `clientPost`).

## Publisher finds a hand-placed article on the website — 2026-12-31

The owner's "How could this be better for the people who use it?": with no website connected, an article somebody had put on
the site stayed "not on your website yet" until a person came back and pasted its address, so its visits were never counted.
`lib/seen-live.ts` (pure, `npm run eval:seen-live`), `lib/seen-live-run.ts` (`npm run eval:seen-live-db`, throwaway DB only),
`SeenOnWebsite` / `LookOnWebsite` in `components/SendToWebsite.tsx`, the `website-look` sweep in `instrumentation.ts`.

- ⚠ It only offers an address. Mark as published may announce the article on the social accounts, so it stays an admin's press.
- ⚠ A name is not proof. At least 70% of the article's own sentences (four or more of them) must stand on the page, compared by
  letters and figures only; text in scripts doesn't count. A new version of a live page needs every sentence, or the old page would pass.
- ⚠ Every sentence isn't enough when the new version only took something away: the old page has them all too. `staleOn` reads the versions kept before it: a sentence
  they had, this one hasn't and the page still says means the old page; so does a short piece (a price in a cell) that is new here and not there.
- "The text there is the same" is said only when the short pieces are there too (`Match.short`); else the one that is missing is named.
- ⚠ No answer isn't "gone". The page found last time is tried first, and kept when it can't be read (`silent`); it is dropped when it answers 404, or with other text. Dropped after one
  slow minute it was "not on your website yet", then announced to the admins a second time.
- What a look by an editor finds is told to the admins (`lookNow`), who alone can mark it.
- The first `<h1>` is left out of the comparison (`stripLeadingH1`): the site shows the title itself. The script-running reader answers in Markdown: `fromReader` takes its link addresses out.
- `pageKey` keeps the number of a plain address (`/?p=15`): without it every article on such a site was one page. An address given for an article deleted since is free again (`takeLive`).
- Where it looks: the links of the front page and of the pages that list posts, then the sitemap (read each time: an audit's
  list of pages is older than the article), then the folder our other articles stand in. At most four likely pages and three guesses an article.
- ⚠ Only the company's own site (`ownSite`), never another article's page, never the front page. A page sent on to another site is not read.
- What was found is one `WorkspaceSetting` row, `site:seen_live`, written straight to the database: `setWorkspaceSetting` would
  put it in the settings' history. It is shown only while the article's text is the one that was compared.
- An address a person gave through the link comes first, and such an article isn't looked for.
- The notice goes to admins once per page, in the app only (kind `published`), and closes when the article is marked or goes back (`ON_YOUR_SITE`).
- "An AI, a voice or a picture that refused" is said by name everywhere since the same day: `placeholderProblem(res, outcome, workspaceId)`
  takes a whole sentence as its outcome ("The script is unchanged.") and adds the reason; `failureSays` puts a provider's raw error into words,
  and calls it the key only where the answer speaks of one (ElevenLabs answers 401 for a used-up quota too).

## A social account can be lent to another workspace — 2026-12-31

The owner's "I also want to be able to share Connected accounts and other settings. This would be for workspaces for different
products/or subsidiaries of the same company." This changes the 22 November decision that social accounts are never shared
("One workspace can take another's look, never its identity"); the rest of that section stands. `lib/social/account-shares.ts`,
`actions/account-shares.ts`, Settings → Connections `#shared-accounts`, `npm run eval:account-shares-db` (throwaway DB only).

- A share is a POINTER: a `ZernioAccount` row in the borrowing workspace with `sharedFromId`. No key and no sign-in is copied.
- Only an active ADMIN of both workspaces starts one, checked on the server; an admin on either side ends it; both logs say so
  and both sides' other admins are told. Only a workspace's OWN account can be lent, so shares don't chain.
- ⚠ A post goes out through the LENDER's Zernio connection (`routesFor`), looked up at every send: an ended share, a deleted
  lender or an account disconnected there stops that leg with the reason, and the post's other legs go. One post can therefore be
  several requests (`sendLegs`, one per connection). `SocialPostTarget.sentVia` keeps which, and everything that asks about a
  sent leg later (reading back, notices, unanswered sends, numbers) goes through `sentThrough`, also after the share ended.
- ⚠ What people write to the account stays with the lender. Everything that reads, answers or deletes there uses `OWN`; Engage
  names the borrowed accounts and where they are answered.
- ⚠ Publisher never picks a borrowed account by itself unless an admin ticked it (`sharedForAuto`): everything that chooses
  accounts without a person uses `PICKABLE`, and Compose never pre-ticks one. A new place that picks accounts does too.
- The borrowed row mirrors the lender's (`refreshLent`, after anything that changes the lender's). The borrower's own refresh
  never touches it, and reconnecting happens at the lender, which then sends the borrower's waiting legs (`accountsAreBack`).
- An ended share keeps its row, disconnected, so what was sent still reads. Connected by the workspace itself, it becomes its own.

## A workspace can use another one's settings — 2026-12-31

The owner: "I also want to be able to share Connected accounts and other settings. This would be for workspaces for
different products/or subsidiaries of the same company." Accounts are above; this is the other half.

- **What can travel is one allowlist**, `SETTINGS_GROUPS` in `lib/settings-groups.ts` (pure): approval and the AI label, the
  writing rules, when articles go out, link tagging and post categories, how post pictures look. ⚠ Never a key, connection,
  mailbox, website or notice channel, never autonomy or a weekly number (each workspace has its own pace), and not the time
  zone: changing it moves every posting slot.
- **A share is a pointer**: a `KeyShare` row with the key `settings:<group>`. `lib/key-shares.ts` lists and ends only
  `SHAREABLE_KEYS`, `lib/settings-shares.ts` only `settings:` rows; neither may touch the other's.
- ⚠ **The giver's choice counts over the own one**, the reverse of a key: a setting always has a value (its default), so
  "own first" would mean the share does nothing. `getSetting` resolves it (`settingsFrom`), and what the giver never set is
  the default, not the taker's old value. The taker's rows stay as they are and count again when the share ends.
- **Nothing is written under a share**: `setWorkspaceSetting` throws for a held key, so an action asks `heldLine` first and
  says the sentence, and the page draws `HeldNote` (or a row with no Change) instead of the control. Elsie's tools and her
  undo ask too. A new category typed in Compose files the post and leaves the shared list alone.
- ⚠ **The Tone guardrails are a column, not a setting**: read them only through `houseRules` / `workspacesWithRules`
  (`lib/house-rules.ts`). A direct read of `BrandKit.toneGuardrails` tells one writer the shared rules and the next the old ones.
- No chains, no second giver, only an admin of both starts one, either side ends it, and a deleted giver stops counting at
  once. One press is one audit row a side, so the admins get one email however many groups it covers.
- `npm run eval:settings-shares-db` (a throwaway database).

## Engage reads only this workspace's own accounts, also on a key several workspaces use — 2026-12-31

Found while trying the shares: Zernio's inbox lists answer for every account the KEY reaches, and Engage asked without saying for
whom. Two workspaces on one Zernio key (the platform's, or one company's key pasted into both) saw each other's messages and
comments, and could open a thread by its address. Reviews named the profile already, and replying was refused already.

- ⚠ `lib/zernio/inbox-scope.ts` is the one gate: every list names the workspace's own profile AND drops rows of accounts it didn't
  connect itself; `mustBeOwn` runs before a thread's messages or comments are read. A new inbox read goes through it.
- A workspace with no account of its own asks Zernio for nothing.

## Two workspaces on one shared account keep clear of each other — 2026-12-31

The owner's "then take the next step", after "I also want to be able to share Connected accounts". An account lent to another workspace has two
queues behind it, and neither side saw the other's: both could post to one page in the same minute. `lib/social/next-door.ts` (pure, also in the
browser, `npm run eval:next-door`), `lib/social/next-door-data.ts` (`npm run eval:account-shares-db`, a throwaway database).

- `postsNextDoor` reads the other side's scheduled posts through a LIVE share only, and only the legs to that account. ⚠ Its words go only to somebody
  who is an active member there (`viewerId`), and a workspace that borrows from the same third one is "Another workspace" to a person who isn't in it.
- Less than an hour apart is close (`CLOSE_MINUTES`). ⚠ Nothing is refused: a time a person picked stands, and Compose and the calendar's panel say it (`closeLine`).
- Every way to take a slot goes through `claimFree` with `near` (`clearSlot`): the next slot of the same lane that keeps clear, unless it is over a week
  later (`WAIT_DAYS`), then the close one. A new caller passes the post's accounts: `claimNextFreeSlot(ws, postId, category, accountIds)` reads them
  itself for a stored post. The sweep's preview (`sweep-plan.ts`) picks the same way.
- Compose compares wall clocks of the posting time zone, never the browser's (`besideFor`); "Best time" keeps its measured time and says when it is close.
- On the calendar the marks are read-only, and follow the network filter.

## The Inbox lists what waits in every workspace — 2026-12-31

The owner's "What's the next enhancement? Choose it yourself and build it". Someone in several workspaces saw "4 elsewhere" and had to
switch into each one to find out what it was. The Inbox's third tab, **All workspaces** (`?view=all`, only for a person with two or more),
lists it: `lib/inbox-everywhere.ts` (pure, `npm run eval:inbox-everywhere`), `lib/inbox-everywhere-data.ts`, `components/InboxEverywhere.tsx`.

- ⚠ It counts nothing of its own: the rows are each workspace's `buildQueue`, lane `you`, and its number is `waitingOnYou`, with the person's role there and what they set aside there.
- ⚠ It stands behind the same doors as `requireMembership`: a workspace on hold, or one that asks two-factor of an admin who hasn't set it up, is named with the reason and **not read**. A new door there is a door in `shutDoor` (`lib/workspace-doors.ts`) too, which the menu's numbers ask as well.
- A workspace that couldn't be read is said (`unread`), and the sentence on top then never claims "any of your workspaces".
- ⚠ An article is dated by its last change, so its row says "changed today", never "since today": five finished articles edited that day looked as if they had just arrived.
- It decides nothing. A row switches (`openInboxInWorkspaceAction`, membership checked) and opens the item in that workspace's own Inbox.
- The red "N elsewhere" beside the workspace menu opens it, and an Inbox with nothing left to open says how much waits elsewhere.
- ⚠ The workspace menu is keyed by the active workspace: it keeps its own value, and after a switch made from a page it still named the old one.
- ⚠ Each row is a `<form>`: never put one inside a `<p>`, the browser closes the paragraph and React draws the page again.

## An article's day when a person puts it on the website — 2026-12-31

The owner's "choose the improvement that is worth most and make it", after going through the earlier lists by hand. Where no website is connected
(or it is a new version of a page put up by hand: `byHand`, `lib/web-handoff.ts`), an article with a day said "publishes Thu 14 Jan": nothing
would have published it, nobody was told that the day had come, and a link for the web person could close a day after it.

- ⚠ A day there is a person's, and every place says so: `handDayLine` / `handDayShort` (the Inbox, Articles), `goingGroup` with `hand`, `whenLine` with
  `hand` (the calendar), `daySet(hand)` (what setting it does, in the flash, the notice and Elsie). A new way to set `scheduledAt` asks `handArticle`.
- `tellDaysThatCame` (`lib/web-handoff-data.ts`, every three minutes with the notices) tells the admins once per article and day (`WebhookReceipt`,
  source `article-day`), up to three days late, never when somebody said where it is or Publisher found it there. It names who has the link, or what
  holds the article. ⚠ It publishes nothing. The notice closes itself (`DUE_ON_SITE` in `lib/notice-settle.ts`).
- "No website connected" is no longer a fault on each article in the calendar: only a failing check is.
- A change to an article's words takes its approval off and the day with it (ART-21, unchanged). The audit row now keeps the day (`meta.day`), and
  `lostDay` (`lib/blog-gates.ts`) offers it once the article is approved again. ⚠ It is never put back by itself: setting the day is the approval to go out.
- A link to put it on the site starts on the shortest time that lasts a week past the article's day (`openFor`), and one that closes before the day says so.
- `npm run eval:web-handoff`, `eval:articles`, `eval:articles-tabs`, `eval:notice-settle`; `eval:web-handoff-db` (a throwaway database).

Found by the same walk through the earlier lists, both put right that day:
- ⚠ What a person vouched for is recognised by its short words too (`says`, `lib/draft-claims.ts`): three words in common, or two where the source has only
  one long word. "How 64% of Loaves Dry Out" was said to be fine, and its own article still asked for a source.
- A speaker's name without bold ("HOST:", "Narrator:") is a script's own label (`LEAD`, `lib/script-claims.ts`): "Say it without this" took it away.

## Publisher gets to know a company from its website's address — 2026-12-31

The owner's "How could this be better for the people who use it?", after going through the earlier lists by hand: a new workspace had to describe its
company from nothing, its website could be typed only under a picture frame, and the figures on a site that keeps posts beside its pages weren't found.

- **Your website** is a field of Brand → Company, always shown. It is the old `social:frame_website` row, so the frame still prints it. What is typed there
  wins over the connected site (`ownSite`, `frameDetails`). ⚠ Company is an editor's group, this one field an admin's: `refusedWebsite`, checked in
  `applyBrandSave` beside `refusedFor`.
- **Draft from your website** is the description's draft button (`readsSite` in `lib/assist/fields.ts`, `lib/site-says.ts`): the home page and four pages
  that say what the company does, as typed in the box (not saved yet) or as known. ⚠ The text is quoted (`quoteForPrompt`, `QUOTED_MATERIAL_RULE`), it
  proposes and never fills in, and `adds` names what the pages don't state. `aiStop` comes before the site is read.
- ⚠ Which addresses are posts is told by the sitemap they stand in (`sitemapKind`, `PageRow.kind`), not by the address: WordPress sites often keep posts at
  the top level, and all twelve pages read on lsi-media.com were posts. The home page is never one. A long slug counts as a headline (`named`).
- ⚠ A cache that a save must empty lives in `sharedMap` (`lib/shared-map.ts`), on `globalThis`: a page's action and an address under /api are separate bundles,
  and a route answered from the old setting for up to 30 seconds. `npm run eval:shared-map` names the files.
- ⚠ What a search found on Brand is kept outside the component (`useHeld`, `lib/use-held.ts`): a save draws the page anew, and an answer that came during it was lost.
  Since 1 January 2027 the website draft is held the same way (`AiAssist keepAs`) and asked through `/api/assist`: a server action made Save wait for the whole
  reading, and opening another group threw the draft away after it was paid for. The draft itself is `draftField` (`lib/assist/draft.ts`), for both ways in.
- ⚠ WordPress names every type's sitemap `wp-sitemap-posts-<type>`: read as "posts", services, products and case studies were never opened. At most six files of a
  sitemap are read, so the ones that list pages go first (`pagesFirst`). `LIKELY` and `ASIDE` know the words of German, French, Spanish, Portuguese, Italian and Dutch sites.
- ⚠ An address that sends everybody elsewhere (acme.com to acme.org) is read where it ends up (`settledSite`); its sitemap's addresses were all thrown away before.
- ⚠ `ownSites` is every address of the company's: a link to its own blog on another address is no source for a figure (`unsourcedIn`). A page of links
  (linktr.ee) or a profile comes last, and an address emptied in the box doesn't count.
- A draft says so when no page could be read, and a figure that stands on the pages it read isn't called made up. Articles published from here are never read for it (`ownArticles`).
- The writer of an article's social variants is given `backedTitle`, like every other writer: a title's open figure was quoted in each, and each thrown away.
- `npm run eval:find-answers`, `eval:site-facts`, `eval:brand-summary`, `eval:shared-map`; on a throwaway database `eval:find-answers-db`, `eval:site-facts-db`.

## A refused Draft now keeps the board as it was — 2026-12-31

The owner: "Look for bugs, rough edges and missing cases in what you built lately, and fix them." A refusal landed on the bare board: the search, the chips and the idea itself were gone, and from an
idea's own page so was the page.

- `refusedDraft` (`lib/ideas-review.ts`, `npm run eval:ideas-review`) goes back to the form's `back`, the board's view or the idea's page and nothing else, with `flashErr` (drawn by the layout).
- Delete on a board card returns to the same view. `revalidatePath` gets the path without its query, or it matches nothing.

## The company's own people can pass its posts on — 2027-01-01

The owner's "What's the next enhancement? Choose it yourself and build it." Posts go out on four networks a few times a week and few people react; the people who work there
had no easy way to find the live posts. The addresses were stored already, so this needs no AI and no new table.

- **Social posts → More → Team sharing** (`/social/team`): the posts of the last 30 days that can be opened, a message per post to paste into the team's chat, and ONE link.
- The link is a `ShareLink` of kind `team-page` (`/t/<token>`, no account, no search engines). An ADMIN makes, replaces and turns it off; it has no last day. Making a new one ends the old.
- ⚠ Only what the networks already show: a part with status `posted` and an https address (`placesOf`). Never a story, a Trial reel (passing it on spoils the trial) or a TikTok that isn't
  for everyone (`forEveryone`). A new format or privacy choice that isn't for everybody goes in there.
- ⚠ The words, the picture and the link come from those same parts (`openParts`): a picture of a part that failed or went out as a story was never public. Discord, Telegram, WhatsApp
  and Snapchat aren't `OPEN_NETWORKS`: a channel may be for its members only.
- ⚠ A post left off takes its evergreen repeats with it, so its row is read however old it is: a repeat comes a month later.
- ⚠ The page prints no storage key: a picture is `/api/team-media/<token>/<post>`, and only a post on the page opens.
- A page a colleague shares carries `utm_source=team` (`teamTag`, over `bioTag`), so its visits stand apart from the networks' own on an article's Results.
- ⚠ Publisher likes, comments, shares and sends nothing for anybody; the page asks people to say how they are connected to the company.
- `npm run eval:team-page`; on a throwaway database `eval:team-page-db`.

## An article becomes a video script — 2027-01-01

The owner's "Read what you've done so far as a careful reviewer would … then take the next step": an article could become posts,
slides and an email, and a video only by typing it again. `lib/article-script-text.ts` (pure, `npm run eval:article-script`),
`lib/article-script.ts` (`npm run eval:article-script-db`, throwaway DB only), `VideoScriptCard.tsx`, `articleScriptAction`.

- On a person's press only, and always a NEW script in draft. The article, its `updatedAt` and its status don't change.
- ⚠ Written from `backedBody` / `backedTitle`, like slides and the email: what nobody has a source for never reaches the writer.
- ⚠ The article as it was given is kept with the script: a `ResearchSource` of kind `article`, `ref` = the article's id, no upload key
  (so never kind `text`, whose `ref` the file owner back-fill reads as a file). It vouches for the script's figures
  (`given` in `lib/script-claims-run.ts`), and for those of a Short cut from it.
- ⚠ Every later writer of that script is told the article (`sourceArticle`): the outline, the script from it, the streamed one and the
  full run. Without it, "Regenerate" wrote about the title alone. A new way to write a script's words adds it.
- The channel must be a finished one (`differentiation`), and its language is named in the ask (the purpose `script.article` is not `FOR_READERS`).
- An answer that states something the article doesn't is asked for once more, naming the sentences; the better one is kept and the script's
  page lists what is left. A title that promises such a thing gives way to the article's own.
- ⚠ Only lengths the article can fill (`lengthsFor`; under 150 usable words none): asked for more, a writer pads it or makes things up.
- Under 40% of the length asked, or with a blank such as [your name], nothing is kept and the reason is said.
- ⚠ The result message floats at the foot of the window while its place at the top of the page is out of sight (`FlashBanner`): a press
  that comes back to an anchor looked like a dead button, here and everywhere else.
- The press ends on the article, never on the script: words typed in the article and not saved stay there.
- The card shows only while the workspace uses Video (`studioState`), and to a viewer only once a script exists.

## ⚠ An article's open questions are settled in one look — 2027-01-01, the owner's "choose the improvement that is worth most and make it"

Five finished articles carried 42 questions nobody could answer; each needed its own look and its own press. Above two or more of them stands
**Nobody has the answers?** (`TakeOutAll.tsx`, in the Inbox and under Improve it). Everything in "What nobody can back comes out of the article" holds here too.

- One AI call reads the article for all the open questions (`TAKE_OUT_ALL_SYSTEM`, `askAll`); each change names the questions it is `for`. `changesFrom`
  decides what may change, for one question and for all: never write a second rule.
- What was found is kept on EACH question (`BlogFinding.takeOut`, `all: true`, the same `at`; each place with its part `i` and the questions `by`), so
  there is no row to go stale. `TakeOut.tsx` ignores an `all` look: it is shown once, above.
- ⚠ **A question closes only when every place that rests on it went** (`settle`): an unticked place, a heading left as it was, a paragraph a person must
  reword, or a place that couldn't be shown (`stays`) keeps it open. Closing it would say it is settled.
- ⚠ "Asks for more" (`more`) means the model named no place for it. It is never said when no model answered, or when its answer couldn't be read,
  nor of a question about a figure the article states: code checks that, and the question is listed as one that stays open (`unsettled`).
- ⚠ A place shared with a question that was answered or dismissed since is left out (`together`): its words may be backed now.
- ⚠ A question with words waiting to be checked is never in the look (`unanswered`).
- The change and the closing are one transaction over the text that was read (`change`, shared with the single press). What was found for the
  questions that stay is forgotten: it was read in another text.

## ⚠ An AI key is tried as it is saved — 2027-01-01, the owner's "How could this be better for the people who use it? Choose the best improvement and make it"

A paid membership writes nothing until its admin adds an AI key, and that step was eight fields, no guidance, and "Saved" whatever the key was
worth. The usual trap is an Anthropic account without credit: the key is real and can't write (a Claude Pro plan doesn't pay for it).

- `saveApiKeyAction` tries a Google, Anthropic or OpenRouter key with one word on the company's quick model (`trialModel`, `probeKey`, metered as
  `model.check`), OpenAI's by reading its model list. The adapter is called directly: the router would answer a failure with the placeholder.
- ⚠ **Only `rejected` is not saved**, and it takes a plain "I don't know this key" (`answerOf`: 401, "not valid"). A 403, no credit, a limit, a missing
  model or silence is saved and said: refusing a good key is worse than keeping a bad one. A rejected key never replaces the one that is there.
- ⚠ **A key that can't write never takes the place of what writes** (`writesNow`, `lib/add-key-run.ts`, the same day): the workspace's own key always goes
  first, so saving one without credit, or turned away, stopped a workspace that wrote on its old key, on another company's or on ours during a trial. It
  is then not saved, and said (`kept`). Where nothing writes, it is saved, so that it starts as soon as the credit is there.
- ⚠ **A good key beside a refused one writes nothing** while the default model is the refused company's. Saving it moves the workspace's default model to
  the key's company, only where nobody chose one (`writesAfter`, audit `ai.default_moved`); a chosen model stays and the sentence says what to do. **Check
  it only looks** and never moves anything. Once the writing has left a company, by this or by another model picked under Settings → Workspace, its
  refusal is ended (`writingLeft`): nothing asks it any more, so no success would ever clear it. The first-day step follows the company that writes (`keyTrouble`), not "some key works".
- A key in another company's box is named (`wrongBox`), before anything is stored or asked. Every answer on Settings → Keys is a `flash` / `flashErr` at the
  key's own anchor: the page's own line at the top was out of sight from most of its boxes.
- A saved or removed key ends the refusal recorded for the one before (`forgetRefusal`), which nothing else would have cleared once no call was made on
  it; what the test found is recorded anew, so the Inbox and the key's own row say it.
- **Check it** (`checkKeyAction`) tries the key the workspace uses, its own or a shared one, never the platform's.
- The box (`AddAiKey.tsx`) shows only to a workspace that needs a key of its own, or will, and has none that writes. `whoseKey` goes by how a key
  starts; null is "can't tell", never "not a key", since Google's forms aren't fixed. No prices in the guides: they change.
- The first-day step ticks for a key that can write: one without credit, or turned away, leaves it open with the reason (`keyTrouble`).

## All the waiting ideas are sorted in one look (2027-01-01)

33 ideas had waited for a yes or no since September: each needed its own look and its own press. `/ideas/review/all` shows
them all with a suggestion and a reason. `lib/idea-sort.ts` (pure), `lib/idea-sort-run.ts`, `lib/idea-decide.ts`, `lib/idea-words.ts`.

- **It suggests; a person decides.** Reading writes only the `ideas:sorted` row. Opening the page asks no AI. Never let a sweep,
  Elsie or `/api/mcp` press the button.
- **Only a plain ground makes a no** (the four reject reasons, or "past"). A no without one, or a "same as" that names nothing,
  is the person's call. Of two alike, never both out and never both suggested (`readSort`).
- **An update or a share of an article is no copy of it** (`builds`): covering the same ground is its point. Retired articles don't count as
  covered. Ideas read in an earlier press and not turned down are told to the next one.
- **A title with a blank in it** ("How [Industry Leader] does it", `hasBlank`) or a claim nobody has a source for is never
  suggested, and discovery, onboarding and remixed titles keep none with a blank.
- **An entry belongs to the title that was read**: an idea worded anew is read again (`lineUp`).
- **What a person left stays left** (`startsAs`): a suggestion they passed over must not stand ready to be approved next time.
- A press moves only ideas still waiting (`moveIdeas(…, waitingOnly)`), and says how many were decided meanwhile. The ground
  shown goes into `rejectReason`, which steers discovery. Taking it back is the presser's own, for a day, and skips what was made.
- `moveIdeas` is the one place where many ideas are approved or rejected, for the board's bar too.

## Google refusing the search figures is said, and a way in is given (2027-01-01)

A connection that Google had refused hundreds of times in a row still said "connected". `lib/search-access.ts` (pure,
`npm run eval:search-access`), `npm run eval:search-access-db` (throwaway DB only).

- **"connected" only while the last read worked** (`accessOf`, `ACCESS_MARK`). A page that explains a missing search figure asks
  `searchAccess` and uses `searchNote`; `gscConfigured` only says that something was typed.
- An API that is switched off or a lost sign-in is a failed read, never "no access": adding an address wouldn't help.
- ⚠ An `http://` property never stands in for an https site: it counts only the old addresses, so "connected" would show nothing. Save & verify
  never sends anybody there, and a site typed with http:// whose pages are on https is questioned (`gscSiteWarning`). An account
  that OWNS it (`oldAddress`, `siteOwner` only) is told to try adding the https one itself. That is a "may": Google promises it nowhere.
- **The same website under another name is offered, never taken by itself** (`sameWebsite`): a person presses Use this one, and the
  server asks Google again. Never a part of the site, another site, or what the shared service account sees.
- Google lists properties the account was never confirmed on (`siteUnverifiedUser`); those read nothing (`canRead`).
- Publisher sends the message to nobody. Without a known email address there is no message.
- **The history has its own mark for Search Console** (`GSC_HISTORY_KEY`): `BACKFILL_SETTING` is also set by a pull in which only GA4
  answered. It is pulled when Google first answers, or after a silence longer than the sync looks back (`historyMissing`).
- ⚠ **The stored history knows whose it is** (`analytics:history_of`: the site and the property it was read from). Another one that
  answers has it pulled anew, or the old one's figures stay for 16 months among the new; a pull cut short is begun again.
- Whatever changes or removes the site, the property, a key or the Google account calls `sourceChanged`: what Google said of the one
  before says nothing about this one, and the Inbox went on warning of a site nobody read any more. A save then reads at once.

## GA4 is compared with the tag the website really sends to (2027-01-01)

A property can name the right website and still be one nothing is sent to: 1 visit in 28 days was called "records visits".
`lib/ga4-tag.ts` (pure, `npm run eval:ga4-tag`), `readSiteTags` / `refreshGa4SiteCheck` (`lib/analytics/ga4-site.ts`,
`npm run eval:ga4-tag-db`, throwaway DB only), the verdicts `other-tag` and `quiet` in `lib/get-found.ts`.

- **Nothing is said from half an answer** (`matchTags`): a home page, a container or a property's tags that couldn't be read is
  `unknown`. A website may send to several tags; one of them being the property's is enough.
- The home page is read through the site audit's vetted reader, once a day; Check now reads it at once. A read that
  fails keeps what was found for a week (`TAGS_STAND_MS`): a website that is down for a moment hasn't changed its tag.
- **The right property is offered, never taken by itself**, and only from the workspace's own Google account (`ga4PropertyOf`).
  "The account can't see it" is said only after every property was looked at (`offer: null`; absent = the look missed some).
  The press asks Google again, then pulls the history anew, so the old property's visits don't stay.
- **Figures of a wrong property say so where they stand** (`wrongVisitsHere`, `VisitsNotice`): Measure's Key events, Insights'
  Sessions, an article's Results, a campaign's visits, Elsie's brief, the connection's mark. They are labelled, never hidden:
  what was read before the website changed its tag can be right. Only for a proven verdict (`wrongVisits`), never for few
  visits. A new place that shows GA4 figures asks `wrongVisitsHere`. Reports carry none.
- Search Console refused and the property unseen at once, for the same address: **one message asks for both** (`askForBoth`).
- Under `QUIET_SESSIONS` visits in 28 days is never called fine. It isn't an Inbox item: a new website has few.

## An article can be written from what a person already has (2027-01-01)

Finished articles waited for weeks on questions nobody answered: the writer had a title and general knowledge, and no facts of the
company's own. A person often has them in a call or a document. `lib/article-notes-text.ts` (pure, `npm run eval:article-notes`),
`lib/article-notes.ts` (`npm run eval:article-notes-db`, throwaway DB only), `NotesBox`, `NotesCard`, `/api/blog/notes-file`.

- ⚠ The notes live in `BlogPostNotes`, never on `BlogPost`: whole rows of that are read and passed on in many places, and a call is
  private. Editors see them; the audit log has their length, never their words.
- ⚠ Only a person's press puts notes in. Not Elsie, MCP or `/api/v1`: what a model wrote would then count as the company's own word.
- What the notes state counts as given wherever a statement is judged: `generateDraftCore`'s facts, `unsourcedArticles` (so also
  `backedBody`), and as the first source of Look for the answers. A new judge of an article's statements reads them too.
- Every writer of the article's words is told them, with `NOTES_RULE`: the outline, the draft, a section's rewrite. Whoever asks the
  author questions is told not to ask what they answer (`ASK_NOTHING_ANSWERED`).
- The writer names nobody from them unless they say it may. That is a request, so an article that names somebody who speaks in them fails the
  required check `notes-names` (`namesCheck`, title and search texts too; a translation by the notes of its first article, `notesBehind`),
  until the name is out, the notes say it may be used, or an admin overrides: the engine publishes by itself. Not an expert of ours. Other
  names both texts have are only pointed at (`alsoNamed`): nobody can tell a customer from a product by the words.
- ⚠ Words from the notes stay with their article. Found for a question and saved (`fromNotes`), they never go to the Experts profile, which
  every other article's writer reads; Elsie and AI apps hear that words were found, never the words; a viewer isn't shown them.
- People say figures in words: `spokenDigits` reads a source's "twelve percent" and "two and a half million dollars" as digits, so they back "12%".
- `cleanNotes` takes times, cue numbers and tags out of a transcript, and only out of a transcript: three timed lines or a cue.
  "10:30 start" in somebody's own notes is a fact. Kept notes read again stay the same.
- A file is read into the box, where a person sees its words first; it is stored nowhere, and no AI reads a document. A scan is refused.
- Under open questions a link leads to the box (`?notes=1#notes`, which opens it): what somebody adds there is read first by the look.
- Too long is refused with its length, never cut silently; the words typed stay in the box (`data-keep`).

## A recording becomes an article's notes (2027-01-01)

What a company knows is mostly said, not written: open questions waited for weeks because nobody typed the answers. `lib/recording-text.ts`
(pure, `npm run eval:recording`), `lib/recording.ts` (`npm run eval:recording-db`, throwaway DB only), `/api/blog/recording`, `NotesBox`.

- ⚠ A person checks the words in the box before anything is saved, and is told to: saved notes count as the company's own word, and a
  misheard figure would vouch for itself. The prompt never guesses a name or a figure ([unclear]) and names no speaker.
- ⚠ The recording is private. Temporary folder, the sound to Google, the words back to the person; the folder goes whatever happens, no
  word is logged, and an upload nobody finished goes after an hour.
- It comes in pieces of 8 MB (Node takes one request for five minutes at most), kept in this process: a second replica would need more.
  A piece that comes again after a lost answer is kept once.
- A long one is cut in a pause about every ten minutes (`partsOfSound`), never in a word, and the pieces are asked three at a time.
- ⚠ An answer that was cut off (`finishReason`) isn't an answer: asked once more, then its minutes are named in the line under the box.
  Silence is never sent: a model asked about silence makes words up.
- An editor only, on a press only, 20 an hour. `aiStop` and the key are asked before the first piece is kept. Google only, through
  `getApiKey`; a refusal is recorded for the Inbox as any other, and the use is metered as `article.recording`.
- While it is read, the form can't be sent and closing the page asks first; leaving the page stops what hasn't been asked yet.

## Questions are answered aloud (2027-01-01)

Nine questions on a phone are nine boxes to type in; said aloud they take three minutes. `lib/said-answers.ts` (pure, `npm run eval:said-answers`),
`lib/said-answers-run.ts`, `/api/blog/answers-said` (`npm run eval:said-answers-db`, throwaway DB only), `SayAnswers` over the questions in the
Inbox, under Improve it and on `/q/<token>`. The pieces and the lines back are `lib/recording-in.ts` and `lib/send-recording.ts`, shared with the notes.

- ⚠ The AI sorts by NUMBER: it names which sentences answer which question and never writes one, so a box holds only what was said.
- ⚠ What it puts nowhere is shown ("Also said, but in no box"), and so is everything when no AI sorted it. Only a question read aloud or a few
  words may be set aside unseen (`isAside`): an answer the AI took for small talk must not vanish.
- Nothing is stored: the boxes are filled on the page (`data-answer-for`), a person reads them and presses the button they always pressed. Words
  that stood in a box stay above; what doesn't fit whole isn't cut, it is shown.
- ⚠ Without an account the signed link is the permission, for its own questions while it is open; the token goes in a header, never an address.
  Each listening costs the workspace, so a link has 12 a day (`recordingsPerLink`), 30 minutes each, and why no AI answers isn't told outside.
- ⚠ Words that only wait in an untouched box (a public page's, a colleague's) give way to what was said (`onlyWaiting`) and are offered under it:
  mixed, a page's words would be saved as the company's own, without their link. Something typed is never touched.
- The Inbox's key A asks first while unread words stand in the boxes (`data-inbox-said`).
- ⚠ A faint recording is made louder before it is heard (`liftBy`): someone across the table stood below what counts as a pause and was called
  silent. Nothing at all stays silent and is never sent.
- A recording that couldn't be sent stays on the page (Try again; one made here also Save the recording), and while one is made or
  heard no form and no link leads away (`hold`; the Inbox's J and K press links). ⚠ It is keyed by its article: one started here never answers the next.
- ⚠ The Record button and the microphone's `Permissions-Policy` are one switch, `MIC_ON_PAGES` (`lib/mic.ts`), off until the owner says yes. A page
  reached without a reload keeps the first page's rule, so it is for every page or none.

## The engine's posts lead somewhere (2027-01-01)

A post the engine wrote from a Topic had no link, so somebody who liked it had nowhere to go. `lib/social/lead-to.ts` (pure)
and `lead-to-data.ts`; the setting is `social:lead_to`, set on Settings → Automation → Automatic posts, **Where posts lead**.

- **Off until an admin turns it on.** It changes what goes out in public. Never give it a default page.
- **The person names the pages.** "Suggest pages" matches words of a Topic's name with the site's own pages, fills only EMPTY
  boxes and saves nothing. No AI, and no page is ever picked at the time of writing.
- **The link is stored on the post's legs when the post is written**, never added at the send: the preview, Approvals, a client's
  page, the brand check and evergreen all read the legs, so what a person approves is what goes out.
- **Where**: the first comment on LinkedIn and Facebook (the page's own name and the address, no words of ours, as the company may
  not write in English); the text on Threads, Bluesky, Telegram, Discord and WhatsApp; `options.pinterest.link`. Nothing on
  Instagram, whose comments have no links to tap. **X only when its box is ticked**: X charges $0.20 for a post with a link and
  $0.015 without (`X_POST_PRICE`; read 2027-01-01), and that is the workspace's money.
- **A leg that would be too long goes without**, counted with the link tags on (`applyUtm`), since tags are added at the send.
- **A post with a link of its own is left alone** (an article's share, a feed's item), and so are posts people write.
- **A page is opened before each post.** Only 404 and 410 mean gone: the page for the rest stands in, `gone` is kept on the setting
  for the card, and it clears itself when the page is back. No answer isn't held against a page, and none of it stops a post.
- **`withinRules` takes `targets` as a function of the text**: a leg's own version holds the post's words, so after a rewrite the legs
  are made again, and the stored `brandCheck` key fits the stored post. With fixed legs every such post was read a second time.
- ⚠ **Turning it off always works.** A page already saved in its box is kept, marked gone, and never refuses the save; only a NEW address must open.
- **A paused Topic keeps its page** and isn't counted (`leadLine` takes the ids of the active ones); a deleted or merged one's goes at the next save.
- **The card says which of the workspace's own accounts carry the link** (`reachLine`), amber when none do.

## Nothing goes live with a failing check (2027-01-01)

`npm run push` runs `npm run evals` (`scripts/evals.mts`) first and pushes nothing when one fails: every `eval:*` script that neither names
DATABASE_URL nor opens `lib/db`, six at a time, under 20 seconds. A commit had gone live with its own new check failing, read past in a
long output. A new pure check joins by itself. Never add a way around it; the `-db` ones still run by hand on a throwaway database.

## Posts for the reader between the ones about us (2027-01-01)

Given the company's own description as its facts, the writer ended nearly every post on the product: eight of ten in a month on a real
workspace. `lib/social/about-us.ts` (pure), `about-us-data.ts`; the setting is `social:about_us` (`{every: 0|2|3, also: [names]}`), on
Settings → Automation → Automatic posts, **How often posts are about you**.

- **Off until an admin chooses.** It changes what goes out in public. Saving "As it comes" is a decision too: the row stays.
- **About us = named in the words** (`aboutUs`: `isNamed` over `bare`), never a model's opinion: the company, the products on Brand, the names of
  AI answers, the ones added here, the website. Hashtags and links don't count.
- ⚠ **A name that only looks like ours is offered, never counted as ours** (`namesSeen`); the Inbox's row names it ("your company or …"). Not in German.
- ⚠ **One order for the line** (`inTurn`): the sweep and `ideaLines` both read it, or the board promises another idea than the engine takes.
- **It never empties a week and never loses an idea**: only ideas about us waiting, and the first goes; a post that names us after one more try is kept.
- **Every post in the feed counts, people's own too; only the engine's are written to the share.** Its unqueued drafts count (`engineDrafts`), or a
  workspace without a free slot would get nothing but posts for the reader. An article's share is left alone.
- **The longer text keeps to it too**: told in its context, and dropped when it names us under a short text that doesn't.

## A fuller text where there is room (2027-01-01)

The engine's text has to fit X, so every network got 240 characters. `lib/social/fuller.ts` (pure) and `fuller-run.ts`; the setting is
`social:fuller_on` ("linkedin,facebook,instagram", blank = off), set on Settings → Automation → Automatic posts, **Longer posts**.

- **Off until an admin ticks a network.** It changes what goes out in public.
- **It is the leg's own text** (`SocialPostTarget.text`), stored as the post is written, so the preview, Approvals, the editor, the brand check and
  evergreen show what will be sent. `SocialPost.text` stays the short one.
- ⚠ **It never stops or delays a post.** No answer, a failed check, or hardly longer than the short one (`isFuller`): the short text goes there.
- **Same facts, same checks**: `given` is the short writer's, plus the shared article's `backed` body, never its raw one. A feed's item is left short:
  only its title is known, and a longer text about it would be made up.
- ⚠ **A breach of the company's rules takes it off first** (`drop` in `withinRules`), and the short text is read by itself: a longer text never holds
  the post, nor has a good short one rewritten for words it never had. It also goes when the short text is rewritten (`legs(text)`).
- **Whoever approves is told**: a preview tab whose network has words of its own says "own text" (`PreviewPost.ownText`).
- **The link is put back in code** (`insertLinkAt`), not by the writer, and `leadFor` runs after it, on the legs as they stand.

## Do AI assistants name the company? (2027-01-01)

Buyers ask an assistant before they search, and it names three or four. Publisher read the *visits* assistants send (`AiVisit`) and Google's
own AI figures, and nothing said whether the company is named at all. `lib/ai-answers.ts` (pure), `ai-answers-run.ts`, **Measure → AI answers**.

- ⚠ **It costs, so it waits for a person.** Each answer runs web searches on the key's account. Ask now is an editor's press and within
  six hours it goes on with the last round and asks only what has no answer there (a failed assistant, a new question or key); **Ask them again every week** is an admin's tick, off. A trial, a pause, a hold or a missing key
  ends in a sentence (`askStop`), and the job `ai.answers` waits for a member's own key.
- ⚠ **Nothing of ours goes with the question**: no system prompt, no company, no language rule. It would change who is named.
- **The models are asked directly** (`askLive`), not through the router, whose calls have no search and whose fallback is the mock. Purpose
  `answers.ask` is untiered. `GOOGLE_ANSWER_MODEL` / `OPENAI_ANSWER_MODEL` override the ids. OpenAI goes through `/v1/responses`.
- **Named is read when shown, never stored** (`isNamed`), so a product added later counts in old rounds too. A capital letter is needed where the
  name has one: "a community bakery" isn't Community Bakery. The website's address counts. A question with the name in it is refused.
- **Who else is named** is a short AI call per eight answers, each read whole (`ANSWER_KEPT`), and one that fails loses only its own; only names that stand in the answer count (`namesRead`). No AI answer = "couldn't be
  read", never "names nobody".
- **"In N of M answers", over the answers that came.** Never a score, a rank or a percentage. The change compares the same question at the same assistant.
- ⚠ **A round nobody answered takes nothing away** (`shownRounds`): the last answers stay on the page with the refusal said above them, the change is
  measured between rounds with answers, and only those count among the twelve kept. While a round is asked, an idea is made from the one shown.
- **A question is kept as typed or refused** (`unfitQuestion`), never cut: half a question gets another answer.
- **A refusal is asked once and named**; the other assistants go on. A restart asks only what has no row yet.
- ⚠ **Claude's words before its last search are left out**: "let me look up X" names whoever was searched for.
- **Google gives its own redirect address** for a page and the site's name as its title, so a Google source is the site (`sourcesFrom`).
- **An idea's reason carries no figure** (`ideaAngle`): ideas are read for claims nobody has a source for.

## What nobody uses yet is said on the Inbox (2027-01-01)

Helper after helper was built to be off until somebody switches it on, and nothing told anybody: What's new had 136 entries waiting.
`lib/not-in-use.ts` (pure) is the list, `not-in-use-data.ts` its reads, `components/NotInUse.tsx` the card: the first row beside the queue, all of them on
How things are (`#not-in-use`).

- **Only what would do something here**: a row needs its ground (posts without a link, eight waiting ideas, a key, a connected network), says what was counted,
  and says what it costs. It is not a list of features. ⚠ The page it opens must be able to do it: no AI answers on a free trial, no AI helper while a
  membership has no key, no page to lead to when no network here can show a link.
- ⚠ **It only points.** No row switches anything on, asks an AI or sends; the page it opens does, with its own checks and its own yes.
- **A row goes by what the workspace has**, never by a press. ⚠ Something switched off again was decided: a saved row, an emptied setting's history
  (`lastSettingChanges`), a revoked team link, a deleted report schedule or a post that stopped recycling counts as used.
- **Nobody sees what their role can't switch on** (`who`), and an editor's count leaves it out too. Alerts are the person's own, so a viewer sees them.
- **Not for us** is an `ElsieDismissal` under `start:unused-<id>`, for that person in that workspace; `start:` keeps it out of Elsie's "Show them again".
- Not while a new workspace still has its first-day list, and a read that fails shows nothing: it is a hint, never the page.
- A new helper that is off until somebody switches it on adds its row in the same commit.

## Customers tell it themselves, and are quoted word for word (2027-01-01)

Every writer is told never to make up a customer's story, and nothing collected a real one, so articles and posts had none. `lib/customer-stories.ts`
(pure, `npm run eval:customer-stories`), `customer-stories-run.ts` (`eval:customer-stories-db` on a throwaway DB), table `CustomerStory`; the team's page is
`/brand/stories`, the customer's `/s/<token>` (a `ShareLink` of kind `customer-story`, `targetKey` = the story).

- ⚠ **A writer is told a story only while it is `inuse`** (`storiesInUse`), and only an admin puts it there. Never read `CustomerStory` for a prompt any other way.
- ⚠ **Two yeses from the customer before anything is stored as theirs**: may they be named (no default, and anything but a clear `named` names nobody),
  and may it be published. The sentence they agreed to is kept with it (`agreed`). The tick is never kept in their browser.
- ⚠ **Who isn't to be named is "one customer"** in the prompt, the facts, the post and the notes, and for everybody who isn't an admin. Their name or
  organisation in the words, or in what it is about, is found (`tellsWho`): a warning a person answers, since "Grant" is also a grant.
- **Sentences are left out whole, never changed** (`keptFrom` over ticks). `answers` stays as sent; `kept` is what is left of it.
- **One seam in**: `brandContextBlock` (the six newest) for what the writers read, `companyFacts` (fifty) for what counts as given, `writtenDown` for Look for
  the answers. Brand's "What the writer is told" shows the same text.
- ⚠ **Nearly right is wrong** (`misquotes`, asked by `open()` in `lib/draft-claims.ts`): quoted words that are mostly a customer's and not verbatim, two
  customers' words as one quotation, or their words under another name ("says Maria Lopez", or any description of one who isn't to be named) count as not given,
  so a draft marks them and a post is rewritten. It knows the customers' lines by "told us, word for word:", which both texts carry, and where one customer
  ends by the empty line in `storyFacts`.
- ⚠ **One customer's result is theirs** (`creditsOne`): a figure that only a story gives, told as everybody's ("our customers save 40 hours"), counts as not given.
- **Their words on a picture** (`lib/images/quote.ts`, `quoteLines` / `onPicture`): typeset by us, never by an image model, never cut; a line too long for one
  isn't offered. Drawn only while the story is in use. What it says is kept as its alt text, which is how `usedIn` finds the picture and the posts with it.
- **Deleting a story deletes its links and its notice too**: both carry the customer's name.
- **Stop using it changes nothing already written**; the page lists where the words stand (`usedIn`, also an article's notes, which its next draft is written from).
- Publisher sends the customer nothing. Whoever asked is told when the story comes, while they are an admin, else all admins; the notice closes once it is decided.

## The engine's posts are seen before they are switched on (2027-01-01)

How often posts are about us, where they lead and which networks get a longer text stood on three cards with three Saves, and the first example of any of
them was a real post. They are one page now, `/setup/automation/posts` (`components/EnginePostsForm.tsx`; `lib/social/post-choices.ts` pure,
`npm run eval:post-choices`; `lib/social/example-post.ts`, `eval:post-choices-db` on a throwaway DB); Automation shows what is set and links there, and keeps
the old cards' anchors.

- ⚠ **An example stores nothing**: no post, setting, audit line, job or notice, and its idea isn't claimed. `composePost` (`lib/social/drafting.ts`) is the
  writer's first half, up to the last check; `writePostFromIdea` stores. Nothing that writes to the database goes into `composePost`: the eval reads its code.
- ⚠ **It is the engine's own writer, never a copy of it.** What isn't saved is handed down instead (`Trial` → `shareFor`, `leadFor`, `fullerFor`), so a new
  check or a new choice is in the example by itself. A new choice about the engine's posts goes on this page and through `Trial`.
- It says what the engine would do with the post: refuse it, keep it on Approvals for a broken rule, or send the short text where the longer one failed.
- The idea is the one the engine would take next with these choices, so one that rests after a failed try (`notResting`) is passed over here too; none ready →
  one waiting for a yes → one behind an earlier post, which the new text may then resemble (`insteadOf`) → one that rests, said as that.
- With the link switched off, what stands in its boxes is neither opened nor checked for an example.
- **Fill in suggestions** fills only what nobody chose and saves nothing. **Save writes only what changed**: a stored choice, "as it comes" too, tells
  "Not in use yet" that somebody decided it. A page that can't be opened refuses the whole save, and everything chosen stays on the page.
- Unsaved choices stay in the browser tab (`useKeptDraft`, slot `posts:<workspace>`); a name only typed comes back as a ticked one. Suggestions read the
  website for a while, so they look at the boxes as they stand when the answer comes. A refusal shows only while the choices it refused are still there.
- `lib/social/about-us.ts` reaches server code: a client component gets its choices as a prop.

## The Topics take turns in the line of posts (2027-01-01)

Ideas are found and approved a Topic at a time, and the engine wrote them in the order of approval: with twelve waiting and two posts a week, a feed stayed on
one subject for two weeks, then on the next.

- ⚠ **One order, asked in one place**: `inLine` (`lib/social/idea-line.ts`) takes the ideas in `SOCIAL_ORDER` and leaves out those that rest, lets the Topics
  take turns, and then puts an idea for the reader ahead where a share is set. The sweep, the board, "Next sweep will…" and the example all ask it. Three of
  them had their own copy, and one had forgotten the resting ones.
- `topicsInTurn` (`lib/social/idea-order.ts`, pure; `npm run eval:idea-turns`, `eval:idea-turns-db` on a throwaway DB): among ideas of one priority the next is
  from the Topic whose last post is longest ago, by the same posts the writer counts as the feed (`countsInFeed`). Within a Topic the order stays; ideas
  without a Topic take one turn together; a higher priority still goes first.
- It changes which approved idea is next, never which ideas are approved or how many are written. An unscored idea sorts last (`nulls: "last"`).

## Posts can be made from the company's own website (2027-01-01)

Only a feed's new items and articles made here could become posts. Every customer has a website, though, and what stands on it is theirs to say.

- **Ideas → the arrow beside New idea → Posts from your website** (`/ideas/website`, editors; `lib/site-posts.ts` pure, `npm run eval:site-posts`;
  `lib/site-posts-run.ts`, `eval:site-posts-db` on a throwaway DB). Up to four ticked pages, one AI call on a press, at most three ideas a page.
- ⚠ **An idea is offered only with a sentence that really stands on its page** (`standsIn`, whole sentences) and a line that states nothing the page doesn't
  (`keptIdea`). Nothing is stored before a person approves; what they approve is an approved `SocialIdea`, `source` `website`, `sourceUrl` the page, the
  sentence in its `angle`. It therefore vouches for itself (`KNOWN` in `lib/idea-claims.ts`).
- **The page is read again when the post is written** (`pageForPost` in `composePost`): its text counts as given, and a page that answers 404 or 410 gives no
  post and says why. A site that gives no answer isn't held against it: the sentence is enough to write from.
- ⚠ **The link is placed by `withLead`, never by the writer**: the idea's `sourceUrl` is not the post's `link`, or X would carry it and charge for it. It goes
  along although Where posts lead is off; X only where that is on and X is ticked.
- Only addresses of the company's own site are read or stored (`ownPages`), whatever the browser sends. Articles Publisher published aren't listed: they have
  their own share and angles.
- `lib/site-posts.ts` reaches the database through its imports: the component takes types from it and its numbers as `limits`.
