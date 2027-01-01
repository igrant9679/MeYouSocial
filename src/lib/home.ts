import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { stuckIdeas } from "@/lib/idea-turns-run";
import { accessOf } from "@/lib/search-access";
import { SORT_FROM } from "@/lib/idea-sort";
import { REVIEW_PATH, SORT_PATH } from "@/lib/ideas-review";
import { repliesWaiting } from "@/lib/social/replies-waiting";
import { getSocialOverview, type AttentionItem, type SocialOverview } from "@/lib/social/overview";
import { readingsForWorkspace } from "@/lib/social/performance";
import { formatZonedMoment, formatDay } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";

/**
 * The Home page's data: one decision queue and one pipeline, across every
 * module.
 *
 * The problem this solves is navigational, not informational. The app is three
 * merged products (CreateUp's YouTube tooling, Spark's blog engine, the Social
 * engine) and its nav answers "where does X live" — but the question a person
 * opens the app with is "what needs me right now", and until this file nothing
 * answered it anywhere. The engine is autonomous; the human's job is decisions.
 * So Home leads with the decisions and draws the pipeline those decisions sit
 * inside, and everything else on the page is secondary.
 *
 * Rules inherited from `social/overview.ts`, because they're why that panel
 * works:
 *   - Only things a person can ACT ON go in the queue. Conditions nobody can
 *     fix train people to ignore the panel.
 *   - Every count is measured, never estimated. Where a number can't be known
 *     the caller renders a dash and the reason.
 *
 * ⚠ NOTHING HERE CALLS ZERNIO (or any external API). Home renders on every
 * visit; its data comes from our own tables. That's why the queue counts
 * drafted review replies (ours) but not unanswered reviews (a live Zernio
 * listing) — Engage owns the live view.
 */

export type HomeDecision = AttentionItem & {
  /** Which product area the decision belongs to — rendered as a chip. */
  module: "Social" | "Blog" | "Engage" | "Setup";
};

export type PipelinePart = { label: string; n: number; href: string };

export type PipelineStage = {
  key: string;
  label: string;
  /** Null = genuinely unknown (never zero-in-disguise); renders as a dash. */
  total: number | null;
  /** Reason shown when total is null. */
  reason?: string;
  /** Per-module breakdown, each its own link. */
  parts: PipelinePart[];
  href: string;
};

export type HomeData = {
  decisions: HomeDecision[];
  pipeline: PipelineStage[];
  social: SocialOverview;
  blogIdeasOpen: number;
};

const DAY = 24 * 60 * 60 * 1000;

export async function getHomeData(workspaceId: string): Promise<HomeData> {
  const now = new Date();
  const last7 = new Date(now.getTime() - 7 * DAY);
  // Measure's own 28-day window, so the Inbox's impressions match the page they link to (tracker #26).
  const last28 = new Date(now.getTime() - 28 * DAY);

  const [
    social,
    blogByStatus,
    ideasDiscovered,
    ideasApproved,
    videoIdeasNew,
    videoIdeasApproved,
    socialIdeasNew,
    socialIdeasApproved,
    blogReviewPosts,
    unseenInbox,
    replyDrafts,
    repliesToApprove,
    publishedBlog7,
    publishedSocial7,
    readings,
    gscSite,
    ga4Property,
    staleArticles,
    staleSocial,
    stuck,
  ] = await Promise.all([
    getSocialOverview(workspaceId),
    db.blogPost.groupBy({ by: ["status"], where: { workspaceId }, _count: { _all: true } }),
    db.blogIdea.count({ where: { workspaceId, status: "discovered" } }),
    db.blogIdea.count({ where: { workspaceId, status: "approved" } }),
    db.idea.count({ where: { channel: { workspaceId }, status: "new" } }),
    db.idea.count({ where: { channel: { workspaceId }, status: "approved" } }),
    db.socialIdea.count({ where: { workspaceId, status: "discovered" } }),
    db.socialIdea.count({ where: { workspaceId, status: "approved" } }),
    db.blogPost.count({ where: { workspaceId, status: { in: ["draft_review", "final_approval"] } } }),
    db.socialInboxEvent.findMany({ where: { workspaceId, readAt: null }, select: { kind: true, platform: true, receivedAt: true } }),
    db.inboxReplyDraft.count({ where: { workspaceId, kind: "review" } }),
    db.inboxReplyDraft.count({ where: { workspaceId, kind: "comment" } }),
    db.blogPost.count({ where: { workspaceId, status: "published", publishedAt: { gte: last7 } } }),
    db.socialPost.count({
      where: { workspaceId, status: { in: ["posted", "partial"] }, publishedAt: { gte: last7 } },
    }),
    readingsForWorkspace(workspaceId, last28).catch(() => []),
    getSetting("gsc:site_url", workspaceId).catch(() => ""),
    getSetting("ga4:property_id", workspaceId).catch(() => ""),
    // Stale triage (E-IDE-23): undecided a week, or approved a week and not made.
    // From the last change, not birth: a "Not yet" is a decision and restarts it.
    db.blogIdea.count({ where: { workspaceId, status: "discovered", updatedAt: { lt: last7 } } }),
    db.socialIdea.count({ where: { workspaceId, status: "discovered", updatedAt: { lt: last7 } } }),
    stuckIdeas(workspaceId, now).catch(() => null),
  ]);

  const blogCount = (s: string) => blogByStatus.find((b) => b.status === s)?._count._all ?? 0;

  // ── Decision queue ─────────────────────────────────────────────────────────
  // Social's attention list already follows the act-on-it-or-leave-it-out rule;
  // adopt it wholesale and add what it can't see.
  const decisions: HomeDecision[] = social.attention.map((a) => ({ ...a, module: "Social" as const }));

  if (blogReviewPosts > 0) {
    decisions.push({
      module: "Blog",
      kind: "blog-review",
      severity: "warn",
      title: `${blogReviewPosts} blog post${blogReviewPosts === 1 ? "" : "s"} waiting for your review`,
      detail: "Drafted and stopped at the review gate. Nothing publishes until you've read it.",
      href: "/blog?view=list",
      cta: "Review",
    });
  }

  // One card for the three formats (2026-09-21): a person triages the board,
  // not a table. The breakdown says where the work is.
  const toTriage = ideasDiscovered + videoIdeasNew + socialIdeasNew;
  if (toTriage > 0) {
    const parts = [
      ideasDiscovered ? `${ideasDiscovered} article` : "",
      videoIdeasNew ? `${videoIdeasNew} video` : "",
      socialIdeasNew ? `${socialIdeasNew} social` : "",
    ].filter(Boolean);
    // The line waiting is broken down the same way: one total read as "12
    // articles queued" on a workspace whose 12 were social ideas the gate had
    // approved, while no article had been approved for four weeks (2026-10-18).
    const waiting = [
      ideasApproved ? `${ideasApproved} article` : "",
      videoIdeasApproved ? `${videoIdeasApproved} video` : "",
      socialIdeasApproved ? `${socialIdeasApproved} social` : "",
    ].filter(Boolean);
    const noArticle = ideasDiscovered > 0 && ideasApproved === 0 ? " No article idea is approved, so the engine has no new article to write." : "";
    const stale = staleArticles + staleSocial;
    decisions.push({
      module: "Blog",
      kind: "blog-ideas",
      severity: "info",
      title: `${toTriage} idea${toTriage === 1 ? "" : "s"} to triage${parts.length > 1 ? ` — ${parts.join(", ")}` : ""}${stale ? ` · ${stale} waiting more than a week` : ""}`,
      detail:
        (waiting.length
          ? `Approved ideas are made by the engine on its weekly allowances — waiting in that line now: ${waiting.join(", ")}.`
          : "Approved ideas are made by the engine on its weekly allowances; rejected ones stop coming back.") + noArticle,
      href: toTriage >= SORT_FROM ? SORT_PATH : REVIEW_PATH,
      cta: toTriage >= SORT_FROM ? "Sort them" : "Review",
    });
  }

  // A paused social queue (E-SOC-06) holds every post until someone resumes it.
  {
    const { socialQueuePause } = await import("@/lib/social/queue-pause");
    const qp = await socialQueuePause(workspaceId).catch(() => null);
    if (qp) {
      decisions.push({
        module: "Social",
        kind: "social-queue-paused",
        severity: "warn",
        title: "The social queue is paused",
        detail: `Since ${formatDay(new Date(qp.since), await getPostingTimeZone(workspaceId).catch(() => "UTC"))}, by ${qp.by}${qp.note ? ` — “${qp.note}”` : ""}. Nothing scheduled goes out until an admin resumes it; articles carry on.`,
        href: "/setup/automation#social-queue",
        cta: "Resume it",
      });
    }
  }

  // Approved a week ago and nothing is making them (E-IDE-23). An idea that only waits for its turn at the weekly pace
  // is not among them (lib/idea-turns.ts): the board says when its turn comes.
  if (stuck) {
    decisions.push({
      module: "Blog",
      kind: "ideas-approved-stuck",
      severity: "warn",
      title: `${stuck.n} approved idea${stuck.n === 1 ? " isn't" : "s aren't"} being made`,
      detail: stuck.why,
      href: stuck.flagged > 0 ? "/ideas?stalled=1" : "/ideas",
      cta: "Open the board",
    });
  }

  const replies = repliesWaiting(unseenInbox, now);
  if (replies) {
    decisions.push({
      module: "Engage",
      kind: "inbox-unseen",
      severity: "warn",
      title: replies.title,
      detail: replies.detail,
      href: "/social/engage",
      cta: "Open Engage",
    });
  }

  if (repliesToApprove > 0) {
    decisions.push({
      module: "Engage",
      kind: "reply-approvals",
      severity: "info",
      title: repliesToApprove === 1 ? "A public reply waits for an admin's approval" : `${repliesToApprove} public replies wait for an admin's approval`,
      detail: "Written by an editor for a comment under one of your posts. Nothing is public until an admin approves it.",
      href: "/social/engage",
      cta: "Open Engage",
    });
  }

  if (replyDrafts > 0) {
    decisions.push({
      module: "Engage",
      kind: "reply-drafts",
      severity: "info",
      title: `${replyDrafts} review repl${replyDrafts === 1 ? "y" : "ies"} drafted, not sent`,
      detail: "Written and waiting in the reply box. Nothing sends until you press Send.",
      href: "/social/engage",
      cta: "Read them",
    });
  }

  if (!gscSite || !ga4Property) {
    const missing = [!gscSite && "Search Console site", !ga4Property && "GA4 property"].filter(Boolean);
    decisions.push({
      module: "Setup",
      kind: "analytics-unconfigured",
      severity: "info",
      title: "Analytics isn't fully configured",
      detail: `${missing.join(" and ")} not set for this workspace, so the Measure end of the pipeline is dark.`,
      href: "/admin/analytics",
      cta: "Set up",
    });
  }

  // Times in these cards read in the posting timezone (E-SHL-16).
  const homeTz = await getPostingTimeZone(workspaceId).catch(() => "UTC");

  // An autopilot step that threw two cycles running (ENG-21) — the rest of the
  // cycle carries on now, so without this nobody would know.
  {
    const { readCycleStatus } = await import("@/lib/blog-autopilot");
    const cycle = await readCycleStatus(workspaceId).catch(() => null);
    for (const [name, st] of Object.entries(cycle?.steps ?? {})) {
      if (st.failures < 2) continue;
      decisions.push({
        module: "Setup",
        kind: `autopilot-step-failing-${name.replace(/\s+/g, "-")}`,
        severity: "warn",
        title: `The autopilot's ${name} step keeps failing`,
        detail: `${st.failures} cycles in a row since ${formatZonedMoment(new Date(st.since), homeTz)}: ${st.message}`.slice(0, 300),
        href: "/setup/automation",
        cta: "Open Automation",
      });
    }
  }

  // The engine stopped checking in (E-ENG-03): an idle engine still checks in
  // every sweep, so two hours without one means the sweep isn't running. Not
  // raised before the first check-in, while paused, or with AUTOPILOT=off.
  if (process.env.AUTOPILOT !== "off") {
    const { readHeartbeat, isSilent } = await import("@/lib/engine-heartbeat");
    const { isGloballyPaused } = await import("@/lib/governance");
    const hb = await readHeartbeat(workspaceId).catch(() => null);
    if (hb && isSilent(hb, Date.now()) && !(await isGloballyPaused(workspaceId).catch(() => false))) {
      const { getPostingTimeZone } = await import("@/lib/social/slots");
      const { formatZonedMoment } = await import("@/lib/zoned-dates");
      const tz = await getPostingTimeZone(workspaceId).catch(() => "UTC");
      const hours = Math.floor((Date.now() - Date.parse(hb.at)) / 3_600_000);
      decisions.push({
        module: "Setup",
        kind: "engine-silent",
        severity: "warn",
        title: `The engine hasn't checked in for ${hours} hours`,
        detail: `It sweeps every ${Math.max(5, parseInt(process.env.AUTOPILOT_INTERVAL_MIN ?? "30", 10) || 30)} minutes; the last check-in was ${formatZonedMoment(new Date(hb.at), tz)}. Nothing is drafted, published or posted until it runs again — the platform operator needs to look at the server.`,
        href: "/setup/automation",
        cta: "Open Automation",
      });
    }
  }

  // A paying member's workspace with no AI key of its own (lib/own-key.ts): nothing is written until one is added.
  {
    const { ownKeyMissing } = await import("@/lib/own-key");
    if (await ownKeyMissing(workspaceId).catch(() => false)) {
      decisions.push({
        module: "Setup",
        kind: "own-ai-key-needed",
        severity: "warn",
        title: "Add your own AI key to keep writing",
        detail: "This membership is paid, so Publisher's AI runs on your own key from now on. Until an admin adds an Anthropic, Google or OpenRouter key, nothing new is written and Elsie can't answer. Publishing, scheduled posts and everything you've made carry on.",
        href: "/admin/api-keys",
        cta: "Add a key",
      });
    }
  }

  // Today's AI allowance is used (E-ENG-06): the engine stops writing until
  // midnight in the posting zone; publishing and queueing carry on.
  {
    const { generationsToday, DAILY_AI_BUDGET } = await import("@/lib/blog-autopilot");
    const used = await generationsToday(workspaceId).catch(() => 0);
    if (used >= DAILY_AI_BUDGET) {
      const { getPostingTimeZone } = await import("@/lib/social/slots");
      const { zoneLabel } = await import("@/lib/zoned-dates");
      const tz = await getPostingTimeZone(workspaceId).catch(() => "UTC");
      decisions.push({
        module: "Setup",
        kind: "ai-allowance-used",
        severity: "info",
        title: "Today's AI allowance is used",
        detail: `The engine has made ${used} of its ${DAILY_AI_BUDGET} unattended AI runs today, so it writes nothing more until midnight ${zoneLabel(tz)}. Publishing, advancing and queueing carry on, and anything a person starts still runs.`,
        href: "/setup/automation",
        cta: "Open Automation",
      });
    }
  }

  // An AI provider refusing this workspace's calls (out of credits, over its
  // quota, a rejected key) — or no longer serving the model it is set to. The
  // router falls back to a placeholder that the guards won't store, so without
  // this the engine just goes quiet.
  {
    const { providerRefusals, refusedModelLabel } = await import("@/lib/llm/provider-health");
    const { coverNote, lastCover } = await import("@/lib/llm/second-writer");
    const { modelLabel } = await import("@/lib/llm/models");
    const NAME: Record<string, string> = { anthropic: "Anthropic", google: "Google", deepseek: "DeepSeek", openrouter: "OpenRouter" };
    const WHERE: Record<string, string> = { anthropic: "console.anthropic.com", google: "ai.studio/projects", deepseek: "platform.deepseek.com", openrouter: "openrouter.ai/settings/credits" };
    for (const r of await providerRefusals(workspaceId).catch(() => [])) {
      // Roadmap step 3b: the first refusal is still named, and why; when the second writer is covering it, the card
      // says so instead of "nothing is written" — which would no longer be true.
      const covered = coverNote(r, await lastCover(workspaceId, r.provider).catch(() => null), modelLabel);
      if (r.kind === "model") {
        // A retired model is fixed by choosing another, not at the provider's console.
        const label = refusedModelLabel(r);
        decisions.push({
          module: "Setup",
          kind: `ai-model-gone-${r.provider}`,
          severity: "warn",
          title: `${NAME[r.provider] ?? r.provider} no longer offers ${label}`,
          detail: `Since ${formatZonedMoment(new Date(r.since), homeTz)} ${covered ? `every call to ${label} is refused. ${covered}` : `every call to ${label} gets a placeholder and nothing is written.`} Pick another model under Settings → Workspace, and on any channel, article or script set to it. Last reply: ${r.message}`.slice(0, 400),
          href: "/admin/settings",
          cta: "Open Workspace",
        });
        continue;
      }
      const why = r.kind === "credits" ? "its account has no credit left" : r.kind === "quota" ? "it's over its rate or quota limit" : "it rejected the key";
      const name = NAME[r.provider] ?? r.provider;
      decisions.push({
        module: "Setup",
        kind: `ai-provider-refusing-${r.provider}`,
        severity: "warn",
        title: `${name} is refusing this workspace's AI calls`,
        detail: `Since ${formatZonedMoment(new Date(r.since), homeTz)} ${why}, so ${covered ? `every ${name} model call is refused. ${covered}` : `every ${name} model call gets a placeholder and nothing is written.`}${r.kind === "key" ? " Check the key under Settings → Keys." : ` Fix it at ${WHERE[r.provider] ?? "the provider's console"}.`} Last reply: ${r.message}`.slice(0, 400),
        href: "/admin/api-keys",
        cta: "Open Keys",
      });
    }
  }

  // A connected source whose sync keeps failing (MEA-06). Two in a row, so one
  // Google blip doesn't page anyone; the sync runs every six hours.
  {
    const { readSyncStatus, SOURCE_LABEL } = await import("@/lib/analytics/sync");
    const status = await readSyncStatus(workspaceId).catch(() => ({}) as Awaited<ReturnType<typeof readSyncStatus>>);
    for (const src of ["gsc", "ga4"] as const) {
      const st = status[src];
      if (!st || st.ok || st.failures < 2) continue;
      // Get found, part D: a refused Search Console names the exact fix — who to add, to which property, with what
      // permission — unless Google said the API itself is off (a different fix, already in the message).
      let fix = "";
      const refused = src === "gsc" && accessOf(true, st) === "refused";
      if (refused && st.offer) fix = ` The connected account can read the same website as ${st.offer}: press Use this one.`;
      else if (refused) {
        const { getGscConfig } = await import("@/lib/analytics/gsc");
        const { gscGrantLine } = await import("@/lib/get-found");
        const cfg = await getGscConfig(workspaceId).catch(() => null);
        if (cfg) fix = ` ${gscGrantLine(cfg.identity, cfg.siteUrl, cfg.cred.kind)}`;
      }
      decisions.push({
        module: "Setup",
        kind: `analytics-sync-failing-${src}`,
        severity: "warn",
        title: refused ? "Google won't show Publisher your search figures" : `${SOURCE_LABEL[src]} sync is failing`,
        detail: fix
          ? `${st.failures} attempts in a row${st.lastOkAt ? `, last good ${formatDay(new Date(st.lastOkAt), homeTz)}` : ", never succeeded"}.${fix}`.slice(0, 400)
          : `${st.failures} attempts in a row${st.lastOkAt ? `, last good ${formatDay(new Date(st.lastOkAt), homeTz)}` : ", never succeeded"}: ${st.message}`.slice(0, 300),
        href: refused ? "/admin/analytics#search-access" : "/admin/analytics",
        cta: refused ? "Get access" : "See why",
      });
    }
  }

  // Get found (2026-12-19, the owner's "Approve A to D"). From our own rows only, like everything here.
  {
    const { liveSeoTitle, setMark } = await import("@/lib/get-found");
    // A. Live pages that show Google a different title or description from the one Publisher wrote — one item for
    // the workspace; its key follows the set, so "Not now" holds for these pages and a new one brings it back.
    const { liveSeoMismatches } = await import("@/lib/live-seo");
    const seo = await liveSeoMismatches(workspaceId).catch(() => null);
    if (seo?.mismatched.length) {
      const m = seo.mismatched;
      decisions.push({
        module: "Blog",
        kind: `live-seo-mismatch-${setMark(m.map((x) => x.postId))}`,
        severity: "warn",
        title: liveSeoTitle(m.length),
        detail: `${m.slice(0, 3).map((x) => `“${x.title.slice(0, 60)}” (${x.checks.map((c) => c.tag).join(" and ")})`).join(", ")}${m.length > 3 ? `, and ${m.length - 3} more` : ""}. Read from the live pages; an admin can send their SEO fields again in one press.`.slice(0, 400),
        href: "/website#live-seo",
        cta: "See them",
      });
    }

    // B. Live articles Google still hasn't indexed two weeks after going out, with Google's reason (weekly URL Inspection).
    {
      const { readIndexStatus } = await import("@/lib/analytics/url-inspection");
      const { staleNotIndexed, indexAdvice, setMark } = await import("@/lib/get-found");
      const status = await readIndexStatus(workspaceId).catch(() => null);
      if (status) {
        const live = await db.blogPost.findMany({
          where: { workspaceId, status: "published", publishedUrl: { not: null }, retiredAt: null, id: { in: Object.keys(status.pages) } },
          select: { id: true, title: true, publishedAt: true },
        });
        const stale = staleNotIndexed(live.map((p) => ({ ...p, read: status.pages[p.id] })), new Date());
        if (stale.length) {
          const first = stale[0];
          decisions.push({
            module: "Blog",
            kind: `not-indexed-${setMark(stale.map((s) => s.id))}`,
            severity: "warn",
            title: stale.length === 1
              ? `Google hasn't indexed “${first.title}” two weeks after it went out`
              : `Google hasn't indexed ${stale.length} articles two weeks after they went out`,
            detail: `Google says: “${first.read!.coverage ?? "not indexed"}”${stale.length > 1 ? ` (for “${first.title}”)` : ""}. ${indexAdvice(first.read!)}`.slice(0, 400),
            href: stale.length === 1 ? `/blog/${first.id}?open=results` : "/measure",
            cta: stale.length === 1 ? "Open it" : "See which",
          });
        }
      }
    }

    // D. A GA4 property that answers but measures another website, no website at all, or almost nothing while
    // Search Console reports clicks for the site. Read by the sync; nothing here asks Google.
    if (ga4Property) {
      const { readGa4SiteCheck, connectedSiteHost } = await import("@/lib/analytics/ga4-site");
      const { ga4SiteVerdict, ga4VerdictLine } = await import("@/lib/get-found");
      const { offerLine } = await import("@/lib/ga4-tag");
      const [check, site] = await Promise.all([readGa4SiteCheck(workspaceId).catch(() => null), connectedSiteHost(workspaceId).catch(() => null)]);
      const v = ga4SiteVerdict(check, site);
      const where = "In GA4: Admin → Data streams shows the websites a property measures; the right property's ID goes in Settings → Analytics.";
      if (v.kind === "wrong-site") {
        decisions.push({
          module: "Setup",
          kind: `ga4-wrong-site-${v.measures.join(",")}`,
          severity: "warn",
          title: `This GA4 property measures ${v.measures.slice(0, 2).join(" and ")}, not ${v.site}`,
          detail: `GA4 property ${String(ga4Property).replace(/\D/g, "")} records visits to ${v.measures.join(", ")}, so the visits and leads Measure shows aren't ${v.site}'s. ${where}`.slice(0, 400),
          href: "/admin/analytics#ga4-site",
          cta: "Open Analytics",
        });
      } else if (v.kind === "other-tag") {
        decisions.push({
          module: "Setup",
          kind: `ga4-other-tag-${v.sends.join(",")}`,
          severity: "warn",
          title: `${v.site} sends its visits to another Analytics property`,
          detail: check?.offer ? `${offerLine(check.offer, v.site)} Publisher reads a different one, so the visits Measure shows aren't the website's.`.slice(0, 400) : ga4VerdictLine(v).slice(0, 400),
          href: "/admin/analytics#ga4-site",
          cta: check?.offer ? "Use the right one" : "Get access",
        });
      } else if (v.kind === "no-web-stream") {
        decisions.push({
          module: "Setup",
          kind: "ga4-no-web-stream",
          severity: "warn",
          title: `This GA4 property measures no website, so nothing from ${v.site} reaches it`,
          detail: `It has no web data stream. ${where}`,
          href: "/admin/analytics#ga4-site",
          cta: "Open Analytics",
        });
      } else if (v.kind === "thin") {
        decisions.push({
          module: "Setup",
          kind: "ga4-thin",
          severity: "warn",
          title: `GA4 recorded ${v.sessions28} visit${v.sessions28 === 1 ? "" : "s"} in 28 days while Google sent ${v.searchClicks28} click${v.searchClicks28 === 1 ? "" : "s"}`,
          detail: `Search alone brought more visits than the property recorded, so it is very likely not the one the website sends to, or the site's tag is missing from some pages. ${where}`.slice(0, 400),
          href: "/admin/analytics#ga4-site",
          cta: "Open Analytics",
        });
      }
    }
  }

  // Measured anomalies (E-MEA-19): search clicks falling week on week, and
  // articles slipping off page one — silent on thin or stale data.
  {
    const { searchAnomalies } = await import("@/lib/search-anomalies");
    const { drop, fellOff } = await searchAnomalies(workspaceId).catch(() => ({ drop: null, fellOff: [] }));
    if (drop) {
      decisions.push({
        module: "Blog",
        kind: "search-clicks-drop",
        severity: "warn",
        title: `Search clicks fell ${Math.round(drop.drop * 100)}% week on week`,
        detail: `${drop.recent} clicks in the 7 days to ${formatDay(drop.end, homeTz)}, against ${drop.prior} the week before. Measure shows which articles moved.`,
        href: "/measure",
        cta: "Open Measure",
      });
    }
    if (fellOff.length > 3) {
      decisions.push({
        module: "Blog",
        kind: "fell-off-page-one",
        severity: "warn",
        title: `${fellOff.length} articles fell off page one this week`,
        detail: `Biggest first: ${fellOff.slice(0, 3).map((f) => `“${f.title.slice(0, 60)}” (${f.before.toFixed(1)} → ${f.after.toFixed(1)})`).join(", ")}.`,
        href: "/measure",
        cta: "Open Measure",
      });
    } else {
      for (const f of fellOff) {
        decisions.push({
          module: "Blog",
          kind: `fell-off-page-one-${f.postId}`,
          severity: "warn",
          title: `“${f.title.slice(0, 80)}” fell off page one`,
          detail: `Average position ${f.before.toFixed(1)} → ${f.after.toFixed(1)} week on week, over ${f.impressions} impressions. A refresh may win it back.`,
          href: `/blog/${f.postId}?open=results`,
          cta: "See its numbers",
        });
      }
    }
  }

  // Keywords week by week (2026-12-17, roadmap step 1b): a keyword on page one last week, with enough impressions to
  // mean it, that is below it (or not seen) in the latest complete week. Its own key per keyword and week, so a
  // "Not now" on one doesn't silence the next fall.
  {
    const { keywordMovers, posText } = await import("@/lib/keyword-positions");
    const m = await keywordMovers(workspaceId).catch(() => null);
    if (m?.fellOff.length) {
      const week = formatDay(m.latest, "UTC");
      const wk = m.latest.toISOString().slice(0, 10);
      if (m.fellOff.length > 3) {
        decisions.push({
          module: "Blog",
          kind: `keywords-fell-off-page-one-${wk}`,
          severity: "warn",
          title: `${m.fellOff.length} keywords fell off page one in the week of ${week}`,
          detail: `Biggest first: ${m.fellOff.slice(0, 3).map((f) => `“${f.phrase.slice(0, 50)}” (${posText(f.before)} → ${posText(f.after)})`).join(", ")}. From Search Console, week on week.`,
          href: "/blog/keywords",
          cta: "Open Keywords",
        });
      } else {
        for (const f of m.fellOff) {
          decisions.push({
            module: "Blog",
            kind: `keyword-fell-off-page-one-${f.keywordId}-${wk}`,
            severity: "warn",
            title: `“${f.phrase.slice(0, 80)}” fell off page one`,
            detail: `Its place in Google went from ${posText(f.before)} to ${posText(f.after)} in the week of ${week}, over ${f.impressionsBefore} impressions the week before. An article aimed at it, or a refresh of the one that ranked, may win it back.`,
            href: "/blog/keywords",
            cta: "Open Keywords",
          });
        }
      }
    }
  }

  // E-VID-06: the month's video budget is used and boards are waiting — the
  // engine renders nothing unattended past it, so say so rather than go quiet.
  {
    const queuedRenders = await db.videoRender.count({ where: { workspaceId, status: "queued" } });
    if (queuedRenders) {
      const { monthSpend } = await import("@/lib/video-spend");
      const v = await monthSpend(workspaceId).catch(() => null);
      if (v?.over) {
        decisions.push({
          module: "Setup",
          kind: "video-budget-reached",
          severity: "warn",
          title: `${queuedRenders} video render${queuedRenders === 1 ? " waits" : "s wait"} — this month's video budget is used`,
          detail: `${v.seconds} of ${v.budget} seconds rendered since the 1st. The engine won't render more unattended until next month; an admin can raise the budget on Usage, or press Render now on a board after seeing its total.`,
          href: "/admin/usage#video-budget",
          cta: "Open Usage",
        });
      }
    }
  }

  // Warn before info; within a band, keep insertion order (Social's own
  // ordering is already deliberate).
  decisions.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "warn" ? -1 : 1));

  // ── Pipeline ───────────────────────────────────────────────────────────────
  const socialDrafts = social.counts.drafts;
  const blogDrafting = blogCount("drafting");
  const approveBlog = blogReviewPosts;
  const approveSocial = social.counts.awaitingApproval + social.counts.changesRequested;

  // Engagement: cumulative impressions across targets published in the last 30
  // days. Only readings that actually carry a number count — X legs report
  // nothing (`adsStatus: not_connected`) and null + null is not 0. No measured
  // reading at all = a dash, not a 0.
  const measured = readings.filter((r) => typeof r.stats.impressions === "number");
  const impressions30 = measured.length
    ? measured.reduce((n, r) => n + (r.stats.impressions ?? 0), 0)
    : null;

  const pipeline: PipelineStage[] = [
    {
      key: "ideas",
      label: "Ideas",
      total: ideasDiscovered + ideasApproved + videoIdeasNew + videoIdeasApproved + socialIdeasNew + socialIdeasApproved,
      parts: [
        { label: "article", n: ideasDiscovered + ideasApproved, href: "/ideas?format=article" },
        { label: "video", n: videoIdeasNew + videoIdeasApproved, href: "/ideas?format=video" },
        { label: "social", n: socialIdeasNew + socialIdeasApproved, href: "/ideas?format=social" },
      ],
      href: "/ideas",
    },
    {
      key: "drafting",
      label: "Drafting",
      total: blogDrafting + socialDrafts,
      parts: [
        { label: "blog", n: blogDrafting, href: "/blog?view=list" },
        { label: "social", n: socialDrafts, href: "/social/drafts" },
      ],
      href: blogDrafting >= socialDrafts ? "/blog?view=list" : "/social/drafts",
    },
    {
      key: "approve",
      label: "Approve",
      total: approveBlog + approveSocial,
      parts: [
        { label: "blog", n: approveBlog, href: "/blog?view=list" },
        { label: "social", n: approveSocial, href: "/social/approvals" },
      ],
      // The headline goes where most of the waiting is — it always went to social approvals.
      href: approveBlog > approveSocial ? "/blog?view=list" : "/social/approvals",
    },
    {
      key: "schedule",
      label: "Scheduled",
      total: social.counts.scheduled,
      parts: [{ label: "social", n: social.counts.scheduled, href: "/social/queue" }],
      href: "/social/queue",
    },
    {
      key: "publish",
      label: "Published (7d)",
      total: publishedBlog7 + publishedSocial7,
      parts: [
        { label: "blog", n: publishedBlog7, href: "/blog" },
        { label: "social", n: publishedSocial7, href: "/social/performance?range=7" },
      ],
      href: "/social/performance?range=7",
    },
    {
      key: "measure",
      // The latest reading of posts SENT in the last 28 days (their impressions so far), social only.
      label: "Impressions (28d posts)",
      total: impressions30,
      reason: "no engagement measured yet — it syncs a few times a day once posts are out",
      parts: [],
      href: "/social/performance?range=28",
    },
  ];

  return { decisions, pipeline, social, blogIdeasOpen: ideasDiscovered + ideasApproved };
}
