import { slugOf } from "@/lib/writing-language";
import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { answeredBy, readSuggested } from "@/lib/ask-expert";
import { writeAudit } from "@/lib/governance";
import { APP_GUIDE, appGuide } from "@/lib/assistant/knowledge";
import { OUTSIDE_MARK } from "@/lib/assistant/customer-brief";
import { PRODUCT } from "@/lib/product";
import { cleanTitle, stripListMarker } from "@/lib/list-marker";
import { softLimitProblem } from "@/lib/soft-limits";

/**
 * The assistant's tools — what it can do. Since 2026-09-08 that is nearly
 * everything a person can do in the app (the owner's ask: ideas, research,
 * keywords and topics, drafts, decisions and recommendations, review,
 * publishing, distribution, reports, settings, people).
 *
 * THE SAFETY MODEL moved from "no outward-facing tools" to three rules:
 *   1. `confirm` — anything outward-facing or hard to undo (publish, send,
 *      queue, approve, override, delete-like, a setting, an invitation) is
 *      PROPOSED to the person and runs only on their yes (run.ts holds the
 *      proposal on the thread). Approving stays a human act; the human now
 *      says it in the chat.
 *   2. `minRole` — an admin-only act refuses for an editor, as the page would.
 *   3. Every execution writes an audit row with the tool name and arguments.
 *
 * Still refused outright (REFUSED_INTENTS): secrets (API keys, connections'
 * credentials), deleting a workspace or a person's account, sending email.
 */

/** `threadId` is recorded on each run, so the run history links back to the conversation (E-ENG-10). */
export type ToolContext = {
  workspaceId: string; userId: string; role: string; page?: string | null; channelId?: string | null; threadId?: string | null;
  /** Set when an AI app outside Publisher is asking over MCP (lib/mcp/server.ts) and not Elsie: the token it came with. */
  agent?: { tokenId: string; tokenName: string };
};

export type Tool = {
  name: string;
  /** Shown to the model. Say what it does AND where the result lands. */
  description: string;
  /** Argument names → what they mean. Flat and small on purpose. */
  args: Record<string, string>;
  /** Read-only tools are free to call; the model is told to prefer them. */
  readOnly?: boolean;
  /** Propose to the person and run only on their yes. */
  confirm?: boolean;
  /**
   * Propose-and-wait only in some states: returns why (shown in the proposal)
   * or null to run straight away. For "draft" tools whose result the engine
   * sends or publishes on its own under autonomy (audit ENG-02).
   */
  confirmWhen?: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string | null>;
  /** Allowed while the workspace is globally paused: it calms things down. */
  deescalates?: (args: Record<string, unknown>) => boolean;
  /** Refuse below this role. */
  minRole?: "ADMIN";
  /**
   * Its result carries text from OUTSIDE the company — a web page, a
   * transcript, search results, a competitor's titles, a feed (E-ENG-02).
   * Named in plain words; a function decides from the result when only some
   * results do. Once any is in the conversation, run.ts proposes every write
   * and opens no host the person didn't give.
   */
  outside?: string | ((output: string) => string | null);
  /** The address it would open, for the host check after outside text. */
  opensUrl?: (args: Record<string, unknown>) => string | null;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
};

const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, dflt: number, max: number): number => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : dflt;
};
const bool = (v: unknown): boolean | null => {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").toLowerCase();
  if (["true", "on", "yes", "1"].includes(s)) return true;
  if (["false", "off", "no", "0"].includes(s)) return false;
  return null;
};
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Why moving an article to final approval needs a yes here: with publishing on
 * auto, final approval is the last stop before it goes live unattended.
 */
async function publishesUnattended(_a: Record<string, unknown>, ctx: ToolContext): Promise<string | null> {
  const { getModes } = await import("@/lib/governance");
  return (await getModes(ctx.workspaceId)).publishing === "auto"
    ? "publishing is automatic here, so at final approval the article goes live on the next publish day with nobody pressing publish"
    : null;
}

/**
 * A post nobody reviewed, in a workspace that requires review, asked for by a
 * non-admin — the same refusal the Queue button and the calendar make.
 */
async function unreviewedForRole(post: { approval: string | null }, ctx: ToolContext): Promise<boolean> {
  if (post.approval !== null || ctx.role === "ADMIN") return false;
  const { getSetting } = await import("@/lib/settings");
  return (await getSetting("social:require_approval", ctx.workspaceId).catch(() => "")) === "true";
}

/** Whether a tool must be proposed before it runs, and why. */
export async function confirmReason(tool: Tool, args: Record<string, unknown>, ctx: ToolContext): Promise<string | null> {
  if (tool.confirm) return "";
  return tool.confirmWhen ? tool.confirmWhen(args, ctx) : null;
}
const when = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—");

/**
 * A time the person (or the model) wrote, as an instant. One with an explicit
 * zone ("Z", "+01:00") is taken as written; a bare "2026-11-02 09:00" is wall
 * clock in the workspace's POSTING timezone — what the person meant — not the
 * server's UTC.
 */
async function parseInPostingZone(raw: string, workspaceId: string): Promise<Date | null> {
  const { getPostingTimeZone, parseZonedInput } = await import("@/lib/social/slots");
  // A bare date means 09:00 that day, as it always has here.
  return parseZonedInput(raw, await getPostingTimeZone(workspaceId), 9);
}

/** An instant as the person reads it: posting-timezone wall clock, then UTC. */
async function whenLocal(d: Date, workspaceId: string): Promise<string> {
  const { getPostingTimeZone, formatInZone } = await import("@/lib/social/slots");
  const tz = await getPostingTimeZone(workspaceId);
  return `${formatInZone(d, tz)} ${tz} (${when(d)})`;
}

/** Things people will ask for that this assistant deliberately cannot do. */
export const REFUSED_INTENTS = [
  "entering or changing API keys, passwords or connection credentials (Settings → Keys, Settings → Connections — a person pastes those)",
  "deleting a workspace, a channel or a person's account (Settings)",
  "sending email",
];

// ─────────────────────────────────────────────────────────────────────────────

export const TOOLS: Tool[] = [
  // ── Orientation ───────────────────────────────────────────────────────────
  {
    name: "next_steps",
    description: "The whole situation in one call — what is waiting on a person (Inbox), the pipeline by stage, what is missing in Settings → Connections, the dials — turned into a ranked list of recommended next moves with the tool that does each. Call this first whenever the person asks what to do, seems lost, or asks for a plan or a recommendation.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const [{ getInboxData }, { setupOverview }] = await Promise.all([import("@/lib/inbox"), import("@/lib/setup-status")]);
      const [inbox, o] = await Promise.all([getInboxData(ctx.workspaceId, { admin: ctx.role === "ADMIN" }), setupOverview(ctx.workspaceId)]);
      const [ideas, posts, social] = await Promise.all([
        db.blogIdea.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
        db.blogPost.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
        db.socialPost.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
      ]);
      const n = (rows: Array<{ status: string; _count: { _all: number } }>, s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
      const lines: string[] = [];
      let rank = 1;
      const push = (s: string) => lines.push(`${rank++}. ${s}`);
      for (const p of inbox.socialPosts) push(`Approve or request changes on social post ${p.id} ("${p.text.slice(0, 60)}…") — approve_social_post / request_changes_social_post (admin). Page /social/approvals`);
      // The first eight, as this list always held (the Inbox now loads every question of the articles it lists).
      for (const q of inbox.questions.slice(0, 8)) {
        const by = answeredBy(q.suggested);
        if (by) push(`Read what ${by} answered to "${q.title}" for "${q.postTitle}" (finding ${q.findingId}) and save it: only a person does, in the Inbox. Page /inbox?at=article:${q.postId}`);
        else if (q.suggested.some(Boolean)) push(`Check the words found in the company's own pages for "${q.title}" in "${q.postTitle}" (finding ${q.findingId}) and save them, or answer it. Page /inbox?at=article:${q.postId}`);
        else push(`Answer the question "${q.title}" for "${q.postTitle}" (finding ${q.findingId}) — answer_finding or dismiss_finding. Page /blog/${q.postId}?open=improve`);
      }
      if (inbox.counts.questions > 8) push(`${inbox.counts.questions - 8} more open question(s) wait behind these — inbox_items lists more of them. Page /inbox?only=questions`);
      for (const c of inbox.citations) push(`Source or drop the claim "${c.claim.slice(0, 70)}…" in "${c.postTitle}" (citation ${c.id}) — verify_claim with a URL, or drop_claim. Page /blog/${c.postId}`);
      for (const i of inbox.images) push(`Approve or replace the ${i.role} image for "${i.postTitle}" (image ${i.id}) — approve_image. Page /blog/${i.postId}`);
      for (const a of inbox.website) push(`Article "${a.title}" (${a.id}) is finished; ${a.handoff?.live ? `${a.handoff.name} says it is live at ${a.handoff.live.url}: an admin opens that page, checks it, and presses Mark as published` : a.seen ? `Publisher found it on the website at ${a.seen.url}: an admin opens that page, checks it, and presses Mark as published` : a.handoff ? `${a.handoff.name} has a link to put it on the website` : `a person puts it on the website${a.noSite ? ", since none is connected" : ""}: Download the article, or send a link to whoever runs the site`}. Only a person does this. Page /inbox?at=article:${a.id}`);
      for (const a of inbox.articles) push(a.failing.length ? `Article "${a.title}" (${a.id}) is held by: ${a.failing.join("; ")} — ${a.failing.every((f) => a.cantOverride.includes(f)) ? "an override can't cover that: verify_claim with a source, or drop_claim" : "fix it, or advance_article / override_gate (admin)"}. Page /blog/${a.id}` : `Article "${a.title}" (${a.id}) passes every check — advance_article moves it to final approval now.`);
      const approved = n(ideas, "approved"), discovered = n(ideas, "discovered");
      if (approved === 0) push(discovered > 0 ? `The Approved pool is empty but ${discovered} idea(s) are discovered — approve the best (list_ideas, approve_idea) or nothing new gets drafted.` : "No ideas at all — discover_ideas, or add_idea from something the person knows.");
      // Topics with nothing about them: the spine has a gap.
      const quietTopics = (await (await import("@/lib/topics")).topicLedgers(ctx.workspaceId)).filter((t) => t.status === "active" && t.ideas.article + t.ideas.video + t.ideas.social === 0);
      for (const t of quietTopics.slice(0, 2)) push(`Topic "${t.name}" (${t.id}) has no ideas in any format — discover_ideas topicId=${t.id}, or topic_summary to see what research matches it. Page /ideas/topics/${t.id}`);
      const finals = n(posts, "final_approval");
      if (finals > 0) push(`${finals} article(s) at final approval — ${o.connections.find((c) => c.key === "wordpress")?.state === "ok" ? `they publish ${o.publishDayLabel ? `on ${o.publishDayLabel}s` : "on the next cycle"} (publish_article for now)` : "no WordPress: export_html_link, then mark_published"}.`);
      const drafts = n(social, "draft"), scheduled = n(social, "scheduled");
      if (drafts > 0 && scheduled === 0) push(`${drafts} social draft(s) and nothing queued — queue_social_post (or list_social_posts first).`);
      for (const m of o.missing.slice(0, 4)) push(`Missing: ${m.label} — ${m.detail}. Page ${m.href}`);
      if (!o.schedule.timeZoneConfigured) push("No posting timezone set (slots read as UTC) — set_timezone (admin).");
      if (o.schedule.slotsPerWeek === 0) push("No posting slots — add_posting_slots (admin) or nothing social can be queued.");
      if (!lines.length) push("Nothing needs a person right now. Good moves: discover_ideas to keep the pool full, or results_summary to see what is working.");
      return [
        `Situation: ideas discovered=${discovered} approved=${approved} · articles drafting=${n(posts, "drafting")} review=${n(posts, "draft_review")} final=${finals} published=${n(posts, "published")} · social drafts=${drafts} scheduled=${scheduled} · autonomy ${o.autonomy.on ? "ON" : "off"} · articles/week ${o.autonomy.weeklyArticles} · publish day ${o.publishDayLabel ?? "any"} · connections missing ${o.missing.length}`,
        "Recommended next moves, most important first:",
        ...lines,
      ].join("\n");
    },
  },
  {
    name: "pipeline_status",
    description: "Counts across the workspace: ideas by status, articles by status, social posts by status. Cheap; use for a quick check.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const [ideas, posts, social] = await Promise.all([
        db.blogIdea.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
        db.blogPost.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
        db.socialPost.groupBy({ by: ["status"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true } }),
      ]);
      const fmt = (rows: Array<{ status: string; _count: { _all: number } }>) => (rows.length ? rows.map((r) => `${r.status}=${r._count._all}`).join(", ") : "none");
      return [`ideas: ${fmt(ideas)}`, `articles: ${fmt(posts)}`, `social posts: ${fmt(social)}`].join("\n");
    },
  },
  {
    name: "inbox_items",
    description: "Everything waiting on a person, one line each with the id a tool needs: posts awaiting approval, questions, unsourced claims, held images, held articles, finished articles to put on the website, pending invitations.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { getInboxData } = await import("@/lib/inbox");
      const i = await getInboxData(ctx.workspaceId, { admin: ctx.role === "ADMIN" });
      const out = [
        ...i.socialPosts.map((p) => `post ${p.id} awaiting approval: "${p.text.slice(0, 80)}" (${p.providers.join(", ") || "no network"})`),
        ...i.questions.map((q) => `question (finding ${q.findingId}) for article ${q.postId}: ${q.title} — ${q.questions.map((x) => x.q).join(" / ")}`),
        ...i.citations.map((c) => `claim (citation ${c.id}) in article ${c.postId}: "${c.claim.slice(0, 100)}"${c.unsourceable ? " — live search found no support" : ""}`),
        ...i.images.map((m) => `image ${m.id} (${m.role}) for article ${m.postId} pending, ${m.rejections} rejection(s)`),
        ...i.articles.map((a) => `article ${a.id} "${a.title}" held by: ${a.failing.join("; ") || "nothing — advances next cycle"}`),
        ...i.website.map((a) => `article ${a.id} "${a.title}" is finished and waits for a person to put it on the website${a.handoff?.live ? `: ${a.handoff.name} says it is live at ${a.handoff.live.url}, an admin checks that page and presses Mark as published` : a.seen ? `: Publisher found it on the website at ${a.seen.url}, an admin checks that page and presses Mark as published` : a.handoff ? `: ${a.handoff.name} has a link to do it` : " (no website is connected)"}`),
        ...i.invitations.map((v) => `invitation ${v.id} to ${v.email} (${v.role}) not accepted`),
      ];
      return out.length ? out.join("\n") : "nothing is waiting on a person";
    },
  },
  {
    name: "app_guide",
    description: "The app's own operator guide, one topic at a time: where a page or control is, the routines, the sweep, the gates, claims, images, social, publishing, ideas, research, settings, onboarding, troubleshooting. Call it before answering any how / where / why question, then answer naming the exact page and tab.",
    args: { topic: "what the person is asking about, in their words" },
    readOnly: true,
    async run(a) {
      const t = appGuide(str(a.topic, 200));
      if (!t) return "No matching topic. Topics: " + APP_GUIDE.map((g) => `${g.id} — ${g.title}`).join("; ");
      return `${t.title}\n\n${t.body}`;
    },
  },

  // ── Reading ───────────────────────────────────────────────────────────────
  {
    name: "list_ideas",
    description: "Ideas on the board with id, format, status, title and Topic; an approved one with its place in line and about when the engine writes it, or what holds it. Default format is article; pass format=social for social post ideas (video ideas: list_video_ideas). Statuses: discovered → approved → drafted (or rejected). Filter by topicId to see one Topic's lane.",
    args: { format: "optional: article (default) | social", status: "optional: discovered | approved | rejected | drafted", topicId: "optional: only this Topic (list_topics)", limit: "optional, default 20" },
    readOnly: true,
    outside: (o) => (/ · rss$/m.test(o) ? "ideas taken from a feed" : null),
    async run(a, ctx) {
      const status = str(a.status, 20);
      const topicId = str(a.topicId, 40) || undefined;
      const turnOf = !status || status === "approved" ? await (await import("@/lib/idea-turns-run")).turnWords(ctx.workspaceId, str(a.format, 10) === "social" ? "social" : "article") : () => "";
      if (str(a.format, 10) === "social") {
        const rows = await db.socialIdea.findMany({ where: { workspaceId: ctx.workspaceId, ...(status ? { status } : {}), ...(topicId ? { topicId } : {}) }, orderBy: [{ priority: "desc" }, { createdAt: "desc" }], take: num(a.limit, 20, 50), select: { id: true, hook: true, status: true, source: true, topic: { select: { name: true } } } });
        return rows.length ? rows.map((r) => `${r.id} [social ${r.status}] ${r.hook}${r.topic ? ` (topic: ${r.topic.name})` : " (no topic)"}${r.status === "approved" ? turnOf(r.id) : ""} · ${r.source}`).join("\n") : "no social ideas match";
      }
      const rows = await db.blogIdea.findMany({ where: { workspaceId: ctx.workspaceId, ...(status ? { status } : {}), ...(topicId ? { topicId } : {}) }, orderBy: [{ priority: "desc" }, { createdAt: "desc" }], take: num(a.limit, 20, 50), select: { id: true, title: true, status: true, keyword: true, priority: true, topic: { select: { name: true } } } });
      return rows.length ? rows.map((r) => `${r.id} [article ${r.status}${r.priority != null ? ` p${r.priority}` : ""}] ${r.title}${r.keyword ? ` (keyword: ${r.keyword})` : ""}${r.topic ? ` (topic: ${r.topic.name})` : " (no topic)"}${r.status === "approved" ? turnOf(r.id) : ""}`).join("\n") : "no ideas match";
    },
  },
  {
    name: "list_video_ideas",
    description: "Video ideas per channel with id, status (new | approved | in_progress | scripted | archived), title and outlier score.",
    args: { channelId: "optional channel id", limit: "optional, default 20" },
    readOnly: true,
    async run(a, ctx) {
      const channelId = str(a.channelId, 40);
      const rows = await db.idea.findMany({ where: { channel: { workspaceId: ctx.workspaceId, ...(channelId ? { id: channelId } : {}) } }, orderBy: [{ outlierScore: "desc" }, { createdAt: "desc" }], take: num(a.limit, 20, 50), select: { id: true, title: true, status: true, outlierScore: true, channel: { select: { id: true, name: true } } } });
      return rows.length ? rows.map((r) => `${r.id} [${r.status}${r.outlierScore != null ? ` ${r.outlierScore.toFixed(1)}×` : ""}] ${r.title} (channel ${r.channel.name} ${r.channel.id})`).join("\n") : "no video ideas";
    },
  },
  {
    name: "list_articles",
    description: "Articles with id, status and title. Statuses: drafting → draft_review → final_approval → published.",
    args: { status: "optional filter", limit: "optional, default 20" },
    readOnly: true,
    async run(a, ctx) {
      const status = str(a.status, 20);
      const rows = await db.blogPost.findMany({ where: { workspaceId: ctx.workspaceId, ...(status ? { status } : {}) }, orderBy: { updatedAt: "desc" }, take: num(a.limit, 20, 50), select: { id: true, title: true, status: true, metaTitle: true, scheduledAt: true, publishedUrl: true } });
      return rows.length ? rows.map((r) => `${r.id} [${r.status}] ${r.title}${r.metaTitle ? "" : " (no SEO meta yet)"}${r.scheduledAt ? ` (set for ${when(r.scheduledAt)})` : ""}${r.publishedUrl ? ` live: ${r.publishedUrl}` : ""}`).join("\n") : "no articles match";
    },
  },
  {
    name: "article_checks",
    description: "One article's required and optional checks — which pass, which fail — plus its open findings and citations. Use to explain why an article is held and what would clear it.",
    args: { articleId: "the article id" },
    readOnly: true,
    async run(a, ctx) {
      const id = str(a.articleId, 40);
      const post = await db.blogPost.findFirst({ where: { id, workspaceId: ctx.workspaceId } });
      if (!post) return "no such article in this workspace";
      const [{ runBlogChecks }, { loadAssetGate }, { loadEditorialContext }] = await Promise.all([import("@/lib/blog-checks"), import("@/lib/blog-images"), import("@/lib/blog-slop")]);
      const [unverified, assets, editorial, findings, cites] = await Promise.all([
        db.blogCitation.count({ where: { postId: id, verified: false } }),
        loadAssetGate(ctx.workspaceId, id),
        loadEditorialContext(ctx.workspaceId, post),
        db.blogFinding.findMany({ where: { postId: id, status: "open" }, select: { id: true, kind: true, title: true, suggested: true } }),
        db.blogCitation.findMany({ where: { postId: id, verified: false }, select: { id: true, claim: true } }),
      ]);
      const checks = runBlogChecks(post, unverified, assets, editorial);
      const { overrideHolds, stopsPublishing } = await import("@/lib/blog-gates");
      const stops = stopsPublishing(post, checks);
      return [
        `${post.title} — status ${post.status}${overrideHolds(post) ? ` (checks OVERRIDDEN by an admin${stops.length ? `, but it still won't publish: ${stops.map((c) => c.label).join("; ")} — an override can't cover that` : ""})` : post.gateOverrideAt ? " (an admin's override no longer applies: the text changed after it)" : ""}`,
        `required failing: ${checks.filter((c) => c.required && !c.pass).map((c) => (c.id === "brand-rules" && c.detail ? `${c.label} (${c.detail})` : c.label)).join("; ") || "none"}`,
        `optional failing: ${checks.filter((c) => !c.required && !c.pass).map((c) => c.label).join("; ") || "none"}`,
        `open findings: ${findings.map((f) => `${f.id} [${f.kind}] ${f.title}${answeredBy(readSuggested(f.suggested, 3)) ? " (a colleague answered through a link: an editor reads it in the Inbox and saves it)" : ""}`).join("; ") || "none"}`,
        `unverified claims: ${cites.map((c) => `${c.id}: "${c.claim.slice(0, 80)}"`).join("; ") || "none"}`,
      ].join("\n");
    },
  },
  {
    name: "list_social_posts",
    description: "Social posts with id, status, approval state, scheduled time and text.",
    args: { status: "optional: draft | scheduled | posted | failed", limit: "optional, default 15" },
    readOnly: true,
    async run(a, ctx) {
      const status = str(a.status, 20);
      const rows = await db.socialPost.findMany({ where: { workspaceId: ctx.workspaceId, ...(status ? { status } : {}) }, orderBy: { updatedAt: "desc" }, take: num(a.limit, 15, 40), include: { targets: { select: { provider: true, status: true } } } });
      return rows.length ? rows.map((p) => `${p.id} [${p.status}${p.approval ? `, approval ${p.approval}` : ""}]${p.scheduledAt ? ` at ${when(p.scheduledAt)}` : ""} → ${[...new Set(p.targets.map((t) => t.provider))].join(", ") || "no network"}: "${p.text.slice(0, 90)}"`).join("\n") : "no social posts match";
    },
  },
  {
    name: "list_keywords",
    description: "The keyword strategy: phrase, tier (1 head … 4 long-tail), intent, cluster, and — when a search-data provider is connected — monthly volume, competition (0–100, the advertisers' index) and CPC; with DataForSEO also difficulty (0–100, how hard page one is to reach), and with DataForSEO or SerpApi how many 'People also ask' questions are kept. A missing volume or difficulty means not fetched or no provider, never zero.",
    args: { limit: "optional, default 30" },
    readOnly: true,
    async run(a, ctx) {
      const rows = await db.keyword.findMany({ where: { workspaceId: ctx.workspaceId }, orderBy: [{ volume: { sort: "desc", nulls: "last" } }, { tier: "asc" }, { phrase: "asc" }], take: num(a.limit, 30, 100) });
      if (!rows.length) return "no keywords yet — discover_keywords or add_keyword";
      const measured = rows.some((k) => k.volumeAt);
      const lines = rows.map((k) => {
        const data = k.volume != null
          ? `, ${k.volume.toLocaleString()}/mo${k.competition != null ? `, competition ${Math.round(k.competition * 100)}` : ""}${k.cpc != null ? `, cpc $${k.cpc.toFixed(2)}` : ""}`
          : k.volumeAt ? ", no volume data" : "";
        // Get found, part E: difficulty to reach page one (0–100, the provider's), and how many "People also ask" questions are kept.
        const diff = k.difficulty != null ? `, difficulty ${k.difficulty}` : "";
        const asked = k.questions ? (() => { try { const n = (JSON.parse(k.questions) as unknown[]).length; return n ? `, ${n} questions people ask kept` : ""; } catch { return ""; } })() : "";
        return `${k.phrase} (tier ${k.tier}${k.intent ? `, ${k.intent}` : ""}${k.cluster ? `, ${k.cluster}` : ""}${data}${diff}${asked})`;
      });
      return (measured ? `volumes from ${rows.find((k) => k.volumeSource)?.volumeSource ?? "the search-data provider"}\n` : "no search volumes — refresh_keyword_volumes fetches them when a provider is connected\n") + lines.join("\n");
    },
  },
  {
    name: "youtube_audit",
    description: "The workspace's own YouTube channel over a window (7, 28, 90 or 365 days) from the YouTube Analytics API: views, watch time, retention, subscribers, engagement, uploads, the findings (what needs work / what to keep doing, fastest movers by views/hour) and the top videos. Use it for 'audit my channel', 'why are views down', 'what should I make next on YouTube', a 90-day plan. Says so when YouTube is not connected. Lands on /youtube.",
    args: { days: "optional: 7 | 28 | 90 (default) | 365", videos: "optional: how many top videos to list, default 10, max 50" },
    readOnly: true,
    async run(a, ctx) {
      const { AUDIT_WINDOWS, youtubeAuditFor, youtubeAuditFindings } = await import("@/lib/youtube/analytics");
      const d = num(a.days, 90, 365);
      const days = (AUDIT_WINDOWS as readonly number[]).includes(d) ? (d as 7 | 28 | 90 | 365) : 90;
      const res = await youtubeAuditFor(ctx.workspaceId, days);
      if (res.state === "not_connected") return "YouTube is not connected for this workspace — an admin connects it under Settings → Analytics (/admin/analytics); the channel owner or a Brand Account manager must sign in.";
      if (res.state === "error") return `YouTube did not answer: ${res.message}`;
      const au = res.audit;
      const t = au.totals, p = au.prev;
      const lines = [
        `${au.channel.title} — ${au.start} to ${au.end} (${days} days; pulled ${au.fetchedAt.slice(0, 16).replace("T", " ")}Z)`,
        `views ${t.views} (prev ${p.views}) · watch ${Math.round(t.minutesWatched)} min (prev ${Math.round(p.minutesWatched)}) · avg view ${t.avgViewSec == null ? "n/a" : Math.round(t.avgViewSec) + "s"} · retention ${t.avgViewPct == null ? "n/a" : Math.round(t.avgViewPct) + "%"} (prev ${p.avgViewPct == null ? "n/a" : Math.round(p.avgViewPct) + "%"}) · subs +${t.subsGained}/−${t.subsLost} (prev +${p.subsGained}/−${p.subsLost}) · likes ${t.likes} · comments ${t.comments} · shares ${t.shares} · uploads ${au.uploadsInWindow} (prev ${au.uploadsPrev})`,
        "findings:",
        ...youtubeAuditFindings(au).map((f) => `- [${f.kind}] ${f.title} — ${f.detail}${f.videos?.length ? ` (${f.videos.map((v) => `"${v.title}" ${v.note}`).join("; ")})` : ""}`),
        `top videos (${au.videos.length} in window):`,
        ...au.videos.slice(0, num(a.videos, 10, 50)).map((v) => `- ${v.title} [${v.id}] ${v.views} views in window${v.viewsPerHour != null ? `, ${v.viewsPerHour >= 10 ? Math.round(v.viewsPerHour) : v.viewsPerHour.toFixed(1)} views/hr lifetime` : ""}${v.avgViewPct != null ? `, ${Math.round(v.avgViewPct)}% watched` : ""}, +${v.subsGained} subs${v.isShort ? ", short" : ""}${v.inWindow ? ", new" : ""}`),
        "not available from the API: impressions and impressions CTR (YouTube Studio only) and estimated revenue (monetary scope not requested). Page: /youtube",
      ];
      return lines.join("\n");
    },
  },
  {
    name: "refresh_keyword_volumes",
    description: "Fetch real monthly search volume, CPC and competition for every active keyword from the connected search-data provider (DataForSEO or Keywords Everywhere; spends the vendor's credits). Lands on /blog/keywords. Refuses when no provider key is set.",
    args: {},
    confirm: true,
    async run(_a, ctx) {
      const { syncKeywordVolumes } = await import("@/lib/keyword-volumes");
      const res = await syncKeywordVolumes(ctx.workspaceId);
      if (res.ok) return `${res.vendor} returned volumes for ${res.updated} keywords (${res.noData} with no data), country ${res.country} — /blog/keywords`;
      if (res.reason === "no_provider") return "no search-data provider — an admin adds a DataForSEO or Keywords Everywhere key at /admin/api-keys";
      if (res.reason === "nothing_to_fetch") return "no active keywords to look up";
      return `refresh failed: ${res.error}`;
    },
  },
  {
    name: "list_topics",
    description: "The workspace's Topics — the spine everything hangs off — with id, status, priority and each one's ledger: ideas by format, to triage, made, out. Managed at /ideas/topics.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { topicLedgers } = await import("@/lib/topics");
      const rows = await topicLedgers(ctx.workspaceId);
      return rows.length
        ? rows.map((t) => `${t.id} [${t.status}${t.priority ? ` p${t.priority}` : ""}] ${t.name}${t.description ? ` — ${t.description.slice(0, 80)}` : ""} · ideas ${t.ideas.article}a/${t.ideas.video}v/${t.ideas.social}s (${t.ideas.discovered} to triage) · made ${t.made.articles + t.made.scripts + t.made.posts} · out ${t.out.articles + t.out.posts}`).join("\n")
        : "no topics yet — add_topic";
    },
  },
  {
    name: "topic_summary",
    description: "One Topic from the inside: what it is, the research matched to it (by keyword), its ideas by format and state, what was made and went out. The per-Topic page /ideas/topics/<id> in text.",
    args: { topicId: "the Topic id (list_topics)" },
    readOnly: true,
    async run(a, ctx) {
      const id = str(a.topicId, 40);
      const topic = await db.topic.findFirst({ where: { id, workspaceId: ctx.workspaceId } });
      if (!topic) return "no such Topic in this workspace";
      const [{ topicLedgers }, { matchTopic, prepareTopics }] = await Promise.all([import("@/lib/topics"), import("@/lib/topic-match")]);
      const [ledger, aIdeas, sIdeas, vIdeas, articles, posts, titles] = await Promise.all([
        topicLedgers(ctx.workspaceId).then((rows) => rows.find((r) => r.id === id)),
        db.blogIdea.findMany({ where: { workspaceId: ctx.workspaceId, topicId: id }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, title: true, status: true } }),
        db.socialIdea.findMany({ where: { workspaceId: ctx.workspaceId, topicId: id }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, hook: true, status: true } }),
        db.idea.findMany({ where: { channel: { workspaceId: ctx.workspaceId }, topicId: id }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, title: true, status: true } }),
        db.blogPost.findMany({ where: { workspaceId: ctx.workspaceId, topicId: id }, orderBy: { updatedAt: "desc" }, take: 6, select: { id: true, title: true, status: true } }),
        db.socialPost.findMany({ where: { workspaceId: ctx.workspaceId, topicId: id }, orderBy: { createdAt: "desc" }, take: 6, select: { id: true, text: true, status: true } }),
        db.intelVideo.findMany({ where: { intelChannel: { workspaceId: ctx.workspaceId }, outlierScore: { gte: 2 } }, orderBy: { outlierScore: "desc" }, take: 200, select: { id: true, title: true, outlierScore: true } }),
      ]);
      const prepared = prepareTopics([{ id: topic.id, name: topic.name, keywords: topic.keywords }]);
      const evidence = titles.filter((v) => matchTopic(v.title, prepared)).slice(0, 6);
      return [
        `${topic.name} [${topic.status}${topic.priority ? ` priority ${topic.priority}` : ""}]${topic.description ? ` — ${topic.description}` : ""}`,
        ledger ? `ideas: ${ledger.ideas.article} article, ${ledger.ideas.video} video, ${ledger.ideas.social} social (${ledger.ideas.discovered} to triage, ${ledger.ideas.approved} approved) · made: ${ledger.made.articles} articles, ${ledger.made.scripts} scripts, ${ledger.made.posts} posts · out: ${ledger.out.articles} articles, ${ledger.out.posts} posts` : "",
        evidence.length ? `research matched by keyword (${evidence.length} of the strongest outliers):\n${evidence.map((v) => `  ${v.id} ${v.outlierScore?.toFixed(1)}× ${v.title}`).join("\n")}` : "research: no strong outlier matches this Topic's name or phrases by keyword",
        aIdeas.length ? `article ideas:\n${aIdeas.map((i) => `  ${i.id} [${i.status}] ${i.title}`).join("\n")}` : "",
        vIdeas.length ? `video ideas:\n${vIdeas.map((i) => `  ${i.id} [${i.status}] ${i.title}`).join("\n")}` : "",
        sIdeas.length ? `social ideas:\n${sIdeas.map((i) => `  ${i.id} [${i.status}] ${i.hook}`).join("\n")}` : "",
        articles.length ? `articles:\n${articles.map((p) => `  ${p.id} [${p.status}] ${p.title}`).join("\n")}` : "",
        posts.length ? `social posts:\n${posts.map((p) => `  ${p.id} [${p.status}] ${p.text.slice(0, 80)}`).join("\n")}` : "",
        `page: /ideas/topics/${topic.id}`,
      ].filter(Boolean).join("\n");
    },
  },
  {
    name: "list_channels",
    description: "The workspace's YouTube channels with id and name.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const rows = await db.channel.findMany({ where: { workspaceId: ctx.workspaceId }, select: { id: true, name: true, linkedYoutubeHandle: true } });
      return rows.length ? rows.map((c) => `${c.id} ${c.name}${c.linkedYoutubeHandle ? ` (${c.linkedYoutubeHandle})` : ""}`).join("\n") : "no channels";
    },
  },
  {
    name: "list_outliers",
    description: "Research: competitor videos that beat their own channel's average (2× strong, 5× exceptional), with id, score, title and channel — the raw material for ideas.",
    args: { minScore: "optional, default 2", limit: "optional, default 10" },
    readOnly: true,
    outside: "competitors' video titles",
    async run(a, ctx) {
      const rows = await db.intelVideo.findMany({ where: { intelChannel: { workspaceId: ctx.workspaceId }, outlierScore: { gte: num(a.minScore, 2, 50) } }, orderBy: { outlierScore: "desc" }, take: num(a.limit, 10, 30), include: { intelChannel: { select: { name: true } } } });
      return rows.length ? rows.map((v) => `${v.id} ${v.outlierScore?.toFixed(1)}×${v.viewsPerHour != null ? ` · ${v.viewsPerHour >= 10 ? Math.round(v.viewsPerHour) : v.viewsPerHour.toFixed(1)} views/hr` : ""} "${v.title}" — ${v.intelChannel.name} (/intel/videos/${v.id})`).join("\n") : "no outliers indexed yet — add competitors under /intel";
    },
  },
  {
    name: "research_competitor",
    description: "Look a YouTube channel up by @handle or name so it can be indexed as a competitor. Returns what YouTube found and the Intel page where one click indexes it.",
    args: { handle: "an @handle, channel name or keyword" },
    readOnly: true,
    outside: "a YouTube channel's own description",
    async run(a, ctx) {
      const handle = str(a.handle, 120);
      if (!handle) return "no handle given";
      const { youtubeFor } = await import("@/lib/youtube");
      const found = await youtubeFor(ctx.workspaceId).findChannel(handle).catch(() => null);
      if (!found) return `YouTube has no channel matching "${handle}"`;
      return `found: ${JSON.stringify(found).slice(0, 300)} — index it from /intel?q=${encodeURIComponent(handle)} (one click), then list_outliers shows its outliers as videos index.`;
    },
  },
  {
    name: "connections_status",
    description: "Settings → Connections as data: each thing the loop needs, connected / partly / missing, with the page that fixes it.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { connectionRows } = await import("@/lib/setup-status");
      const rows = await connectionRows(ctx.workspaceId);
      return rows.map((r) => `${r.state.toUpperCase().padEnd(7)} ${r.required ? "[needed]" : "[optional]"} ${r.label}: ${r.detail}${r.source ? ` (${r.source})` : ""} → ${r.href}`).join("\n");
    },
  },
  {
    name: "settings_status",
    description: "The dials: full autonomy, function modes, weekly article target, publish day, social auto-dials, require approval, slots, timezone, video studio.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const [{ setupOverview }, { studioState }, { getSetting }] = await Promise.all([import("@/lib/setup-status"), import("@/lib/studio"), import("@/lib/settings")]);
      const [o, studio, evergreen, autogen, autogenWeekly, autoImage, autoSeo] = await Promise.all([
        setupOverview(ctx.workspaceId), studioState(ctx.workspaceId),
        getSetting("social:evergreen_fill", ctx.workspaceId).catch(() => ""), getSetting("social:autogen", ctx.workspaceId).catch(() => ""),
        getSetting("social:autogen_weekly", ctx.workspaceId).catch(() => ""), getSetting("social:auto_image", ctx.workspaceId).catch(() => ""), getSetting("blog:auto_seo", ctx.workspaceId).catch(() => ""),
      ]);
      const a = o.autonomy;
      return [
        `full autonomy: ${a.on ? "ON" : "off"} · global pause: ${o.paused ? "ON" : "off"}`,
        `modes: ${a.modes.map((m) => `${m.fn}=${m.mode}`).join(", ")}`,
        `articles per week: ${a.weeklyArticles} · publish day: ${o.publishDayLabel ?? "any"} · SEO on drafts: ${autoSeo === "false" ? "off" : "on"}`,
        `social: require approval ${a.requireApproval ? "on" : "off"} · queue on approval ${a.autoqueue ? "on" : "off"} · evergreen ${evergreen === "true" ? "on" : "off"} · auto-image ${autoImage === "false" ? "off" : "on"} · auto-generate ${autogen === "true" ? `${autogenWeekly || 5}/week` : "off"}`,
        `schedule: ${o.schedule.slotsPerWeek} slot(s)/week in ${o.schedule.timeZone}${o.schedule.timeZoneConfigured ? "" : " (not set — UTC)"}; next free ${o.schedule.nextFree ?? "none"}`,
        `people: ${o.members.admins} admin(s), ${o.members.editors} editor(s), ${o.members.viewers} viewer(s), ${o.invitations} pending invitation(s)`,
        `video studio: ${studio.show ? "shown" : studio.channels === 0 ? "hidden (no channel)" : "hidden (switched off)"}`,
      ].join("\n");
    },
  },
  {
    name: "results_summary",
    description: "Measure: search impressions and clicks by week, the tracked posts with positions and deltas, social engagement by network, and each account's followers with the change over 30 days. Measured numbers only; a dash means not measured.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const [{ weeklySeries, postPerformance, hasSeriesData }, { readingsForWorkspace, byNetwork }] = await Promise.all([import("@/lib/dashboard-data"), import("@/lib/social/performance")]);
      const { followerSummary } = await import("@/lib/social/followers");
      const { followerWords } = await import("@/lib/report-words");
      const { networkFor } = await import("@/lib/social/networks");
      const [followers, series, perf, readings] = await Promise.all([followerSummary(ctx.workspaceId, { since: new Date(Date.now() - 30 * 86_400_000) }), weeklySeries(ctx.workspaceId, 8), postPerformance(ctx.workspaceId, 12), readingsForWorkspace(ctx.workspaceId, new Date(Date.now() - 30 * 86_400_000)).catch(() => [])]);
      const nets = byNetwork(readings as never);
      return [
        // ⚠ A dash, not a zero, for a week nobody measured — otherwise the
        // assistant reports "0 impressions" as a fact to the person asking.
        hasSeriesData(series)
          ? `weekly impressions/clicks (— = not measured): ${series.map((w) => `${w.label} ${w.impressionsMeasured ? w.impressions : "—"}/${w.clicksMeasured ? w.clicks : "—"}`).join(", ")}`
          : "search analytics: not measured (connect Search Console + GA4 under /admin/analytics)",
        perf.length ? `posts: ${perf.map((p) => `"${p.title.slice(0, 40)}" pos ${p.position?.toFixed(1) ?? "—"}${p.prevPosition != null && p.position != null ? ` (${p.prevPosition - p.position >= 0 ? "▲" : "▼"}${Math.abs(p.prevPosition - p.position).toFixed(1)})` : ""} clicks ${p.clicks ?? "—"}`).join("; ")}` : "posts: none tracked yet",
        Array.isArray(nets) && nets.length ? `social by network: ${JSON.stringify(nets).slice(0, 400)}` : "social engagement: not measured yet",
        `followers, change over 30 days: ${followerWords(followers, 4, (p) => networkFor(p)?.label ?? p).lines.map((l) => l.text).join("; ").slice(0, 900)}`,
      ].join("\n");
    },
  },
  {
    name: "customer_profile",
    description: "Who this company's customers are and what they have responded to — everything the app has on record, each line marked described (the team's own words), drafted by AI (unconfirmed) or measured (with its date): the audience and personas, the best-engaged posts, results by network and by Topic, the articles and search queries that earned clicks, replies counted, and which ideas the team approved and rejected, with reasons. A short form of this already comes with each message; call this for the rest, and before advice that should fit the customer. Nothing in it is written by a model. Also on the page /brand#customers.",
    args: { channelId: "optional — a YouTube channel whose audience profile to include (list_channels); default: the active channel" },
    readOnly: true,
    // Its search queries are words the public typed (E-ENG-02) — outside text, when any are in the result.
    outside: (output) => (output.includes(OUTSIDE_MARK) ? "search queries people typed" : null),
    async run(a, ctx) {
      const { customerBrief, briefForTool } = await import("@/lib/assistant/customer-brief");
      // Always read fresh here: the person asked, so they get the rows as they are now.
      return briefForTool(await customerBrief(ctx.workspaceId, str(a.channelId, 40) || ctx.channelId, { fresh: true }));
    },
  },
  {
    name: "list_reports",
    description: "The reports available under Measure → Reports, with their keys and links (a PDF is at /reports/<key>/pdf).",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { listReports } = await import("@/lib/report-defs");
      const rows = await listReports(ctx.workspaceId);
      return rows.map((r) => `${r.key}: ${r.name} — /reports/${r.key} (PDF /reports/${r.key}/pdf)`).join("\n");
    },
  },
  {
    name: "best_time",
    description: "Best time to post, measured from real engagement — refuses to guess below its sample size.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { analyseBestTimes } = await import("@/lib/social/best-time");
      const r = await analyseBestTimes(ctx.workspaceId);
      if (r.reason) return `not enough data: ${r.reason}`;
      return `baseline ${r.baseline?.toFixed(2)}% across ${r.measured} posts; best: ${r.best.map((b) => `${b.label} (${b.ratio.toFixed(1)}×)`).join(", ") || "none beats baseline"}; not yet in the schedule: ${r.suggestions.map((s) => s.label).join(", ") || "none"}`;
    },
  },
  {
    name: "search_web",
    description: "Search the live web and return titles, urls and snippets. Use for facts you would otherwise guess. Uses the workspace's search key, else the free public search (Exa); returns placeholders only when both are off.",
    args: { query: "the search query", limit: "optional, default 5" },
    readOnly: true,
    outside: "web search results",
    async run(a, ctx) {
      const query = str(a.query, 300);
      if (!query) return "no query given";
      const { getSearchProvider } = await import("@/lib/search");
      const { provider, real, vendor } = await getSearchProvider(ctx.workspaceId);
      const results = await provider.search(query, num(a.limit, 5, 10));
      if (!real) return `NO REAL SEARCH — free public search is off and no key is set; these results are placeholders from the ${vendor} mock and must not be treated as facts.`;
      if (!results.length) return `no results (${vendor}) — the search service may be at its free limit; say so rather than guessing`;
      return results.map((r, i) => `${i + 1}. ${r.title} — ${r.url}\n   ${r.snippet}`).join("\n") || "no results";
    },
  },

  // ── Ideas, keywords, topics ───────────────────────────────────────────────
  {
    name: "add_idea",
    description: "Add one idea the person described — an article idea (default), a video idea on a channel, or a social post idea. Lands as discovered on the Ideas board, in its Topic's lane when topicId is given.",
    args: { title: "the idea's title (for social: the post's hook in one line)", format: "optional: article (default) | video | social", channelId: "video only: the channel id", angle: "optional: the hook / why it works", keyword: "optional focus keyword (articles)", topicId: "optional topic id (list_topics)" },
    async run(a, ctx) {
      // The assistant's own reply is model text, so it carries the same list
      // furniture the discovery parser does (audit A3).
      const title = cleanTitle(str(a.title, 200), 200);
      if (!title) return "refused: an idea needs a title";
      const topicId = str(a.topicId, 40) ? (await db.topic.findFirst({ where: { id: str(a.topicId, 40), workspaceId: ctx.workspaceId }, select: { id: true } }))?.id ?? null : null;
      if (str(a.format, 10) === "video") {
        const channelId = str(a.channelId, 40);
        const ch = await db.channel.findFirst({ where: { id: channelId, workspaceId: ctx.workspaceId }, select: { id: true, name: true } });
        if (!ch) return "refused: a video idea needs a channelId from list_channels";
        const idea = await db.idea.create({ data: { channelId: ch.id, title, strategy: str(a.angle, 500) || null, topicId, status: "new" } });
        return `added video idea ${idea.id} ("${title}") on ${ch.name}, discovered — approve_video_idea or write_script next. Board: /ideas?channel=${ch.id}`;
      }
      if (str(a.format, 10) === "social") {
        const hook = cleanTitle(str(a.title, 240), 240);
        const idea = await db.socialIdea.create({ data: { workspaceId: ctx.workspaceId, hook, angle: str(a.angle, 300) || null, topicId, source: "elsie", createdById: ctx.userId } });
        return `added social idea ${idea.id} ("${hook}"), discovered — approve_idea format=social next; the engine drafts approved social ideas into the queue. Board: /ideas?format=social`;
      }
      const idea = await db.blogIdea.create({ data: { workspaceId: ctx.workspaceId, title, angle: str(a.angle, 500) || null, keyword: str(a.keyword, 100) || null, topicId, source: "elsie" } });
      return `added article idea ${idea.id} ("${title}"), discovered — approve_idea then draft_article, or draft_article straight away. Board: /ideas`;
    },
  },
  {
    name: "approve_idea",
    description: "Approve an article idea (default) or a social idea (format=social). The engine makes approved ideas on its weekly allowances. Video ideas: approve_video_idea.",
    args: { ideaId: "the idea id", format: "optional: article (default) | social" },
    async run(a, ctx) {
      const id = str(a.ideaId, 40);
      if (str(a.format, 10) === "social") {
        const r = await db.socialIdea.updateMany({ where: { id, workspaceId: ctx.workspaceId, status: { in: ["discovered", "rejected"] } }, data: { status: "approved", approvedAt: new Date() } });
        return r.count ? `social idea ${id} approved — the engine drafts it into the queue on its weekly social allowance` : "nothing changed (no such social idea, or it is already approved / drafted)";
      }
      const r = await db.blogIdea.updateMany({ where: { id, workspaceId: ctx.workspaceId, status: { in: ["discovered", "rejected"] } }, data: { status: "approved" } });
      return r.count ? `idea ${id} approved — it is next in line for the autopilot, or draft_article now` : "nothing changed (no such idea, or it is already approved / drafted)";
    },
  },
  {
    name: "reject_idea",
    description: "Reject an article idea (default) or a social idea (format=social) so it stops coming back.",
    args: { ideaId: "the idea id", format: "optional: article (default) | social" },
    deescalates: () => true,
    async run(a, ctx) {
      const id = str(a.ideaId, 40);
      if (str(a.format, 10) === "social") {
        const r = await db.socialIdea.updateMany({ where: { id, workspaceId: ctx.workspaceId, status: { in: ["discovered", "approved"] } }, data: { status: "rejected" } });
        return r.count ? `social idea ${id} rejected` : "nothing changed (no such social idea, or it is already drafted)";
      }
      const r = await db.blogIdea.updateMany({ where: { id, workspaceId: ctx.workspaceId, status: { in: ["discovered", "approved"] } }, data: { status: "rejected" } });
      return r.count ? `idea ${id} rejected` : "nothing changed (no such idea, or it is already drafted)";
    },
  },
  {
    name: "approve_video_idea",
    description: "Approve (or archive) a video idea.",
    args: { ideaId: "the video idea id", status: "approved (default) | archived" },
    async run(a, ctx) {
      const id = str(a.ideaId, 40);
      const status = str(a.status, 20) === "archived" ? "archived" : "approved";
      const r = await db.idea.updateMany({ where: { id, channel: { workspaceId: ctx.workspaceId } }, data: { status } });
      return r.count ? `video idea ${id} is now ${status}` : "no such video idea";
    },
  },
  {
    name: "discover_ideas",
    description: "Discover ideas per Topic — article (default) or social — grounded in the workspace profile, the Topic's phrases and keywords. With no topicId the emptiest Topics go first; every idea lands as discovered, tagged with its Topic. A workspace with no Topics gets one untagged article run.",
    args: { format: "optional: article (default) | social | article,social", topicId: "optional: one Topic only (list_topics)" },
    async run(a, ctx) {
      const { runIdeation, MANUAL_CEILING } = await import("@/lib/ideation");
      const { isIdeaFormat } = await import("@/lib/ideas-board");
      const formats = str(a.format, 30).split(",").map((s) => s.trim()).filter(isIdeaFormat).filter((f) => f !== "video");
      const topicId = str(a.topicId, 40) || null;
      // A person's run: the ceiling applies and the audit names them.
      const run = await runIdeation(ctx.workspaceId, { formats: formats.length ? formats : ["article"], topicId, maxCells: topicId ? 2 : 3, ceiling: MANUAL_CEILING, actorId: ctx.userId });
      if (run.saturated) return `refused: ${run.skipped.map((c) => `"${c.topicName}" has ${c.open} open ${c.format} ideas`).join(", ")} — ${MANUAL_CEILING} or more is the ceiling for a manual run. approve_idea or reject_idea some first (list_ideas status=discovered)`;
      if (!run.created) return run.untargeted ? "created nothing — no Topics exist and the untargeted run returned no usable ideas (add_topic first)" : "created nothing (the model returned no usable ideas, generation is paused, or the Topic is archived)";
      const per = run.cells.filter((c) => c.created).map((c) => `${c.created} ${c.format} for "${c.topicName}"`).join(", ");
      const skipped = run.skipped.length ? `; skipped ${run.skipped.map((c) => `"${c.topicName}" (${c.open} open)`).join(", ")} at the ceiling` : "";
      return `created ${run.created} idea(s), all discovered${per ? ` — ${per}` : " (untagged: no Topics yet)"}${skipped}. list_ideas to see them, approve_idea for the good ones`;
    },
  },
  {
    name: "generate_video_ideas",
    description: "Queue the channel's idea pipeline to generate ten video ideas (runs in the background; a minute or two).",
    args: { channelId: "the channel id" },
    async run(a, ctx) {
      const ch = await db.channel.findFirst({ where: { id: str(a.channelId, 40), workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!ch) return "refused: no such channel";
      const { ownKeyStop } = await import("@/lib/own-key");
      const noKey = await ownKeyStop(ctx.workspaceId);
      if (noKey) return `refused: ${noKey}`;
      const { jobs } = await import("@/lib/jobs");
      await jobs.enqueue("onboarding.ideas", { channelId: ch.id }, { refId: ch.id, workspaceId: ctx.workspaceId });
      return `queued — ten video ideas will appear on /ideas?channel=${ch.id} within a couple of minutes`;
    },
  },
  {
    name: "rescore_ideas",
    description: "Recompute article-idea priorities from the keyword strategy, page map and published archive.",
    args: {},
    async run(_a, ctx) {
      const { rescoreIdeas } = await import("@/lib/blog-idea-scoring");
      await rescoreIdeas(ctx.workspaceId);
      return "priorities recomputed — list_ideas shows the new order";
    },
  },
  {
    name: "add_keyword",
    description: "Add a keyword to the strategy (tier 1 head term … 4 long-tail). Drives idea priority.",
    args: { phrase: "the keyword phrase", tier: "optional 1-4, default 3", cluster: "optional topical cluster name" },
    async run(a, ctx) {
      const phrase = stripListMarker(str(a.phrase, 120)).toLowerCase();
      if (!phrase) return "refused: no phrase";
      const tier = Math.min(4, Math.max(1, num(a.tier, 3, 4)));
      await db.keyword.upsert({ where: { workspaceId_phrase: { workspaceId: ctx.workspaceId, phrase } }, update: { tier }, create: { workspaceId: ctx.workspaceId, phrase, tier, cluster: str(a.cluster, 60) || null } });
      return `keyword "${phrase}" saved at tier ${tier} — /blog/keywords`;
    },
  },
  {
    name: "discover_keywords",
    description: "Have the strategist propose keywords (tier, intent, cluster) from the organisation profile; they are added to the strategy.",
    args: {},
    async run(_a, ctx) {
      const before = await db.keyword.count({ where: { workspaceId: ctx.workspaceId } });
      // ⚠ Never a page's action from here: its last step is a redirect, which a tool can only report as an error.
      const { discoverKeywords } = await import("@/lib/keyword-discovery");
      const { ok, said } = await discoverKeywords(ctx.workspaceId);
      if (!ok) return `not added: ${said}`;
      const after = await db.keyword.count({ where: { workspaceId: ctx.workspaceId } });
      return `${said} Keywords: ${before} → ${after} (list_keywords to see them; /blog/keywords)`;
    },
  },
  {
    name: "add_topic",
    description: "Add a Topic — what the autopilot writes about.",
    args: { name: "the topic name", description: "optional one-line description" },
    async run(a, ctx) {
      const name = str(a.name, 80);
      if (!name) return "refused: no name";
      const t = await db.topic.create({ data: { workspaceId: ctx.workspaceId, name, description: str(a.description, 300) || null } });
      return `topic ${t.id} "${name}" added (active) — ideas can now be focused on it`;
    },
  },

  // ── Drafts ────────────────────────────────────────────────────────────────
  {
    name: "draft_article",
    description: "Write a full grounded article from an existing idea (or from a title you pass). The prose takes a minute or so; its images and SEO then finish in the background and it parks at review on its own. Never publishes.",
    args: { ideaId: "id of the idea to draft (preferred)", title: "or a title, if there is no idea yet", keyword: "optional focus keyword when drafting from a title" },
    // Under full autonomy the engine reviews a fresh draft and publishes it on
    // its own, so "draft it" is in effect "publish it" — ask first (ENG-02).
    async confirmWhen(_a, ctx) {
      const { isFullyAutonomous } = await import("@/lib/autonomy");
      return (await isFullyAutonomous(ctx.workspaceId))
        ? "full autonomy is on, so once its checks pass the engine publishes this article on its own"
        : null;
    },
    async run(a, ctx) {
      let idea = str(a.ideaId, 40) ? await db.blogIdea.findFirst({ where: { id: str(a.ideaId, 40), workspaceId: ctx.workspaceId } }) : null;
      const freshTitle = cleanTitle(str(a.title, 200), 200);
      if (!idea && freshTitle) idea = await db.blogIdea.create({ data: { workspaceId: ctx.workspaceId, title: freshTitle, keyword: str(a.keyword, 100) || null, source: "elsie", status: "approved" } });
      if (!idea) return "refused: give an ideaId (list_ideas) or a title";
      if (idea.status === "drafted" && idea.postId) return `that idea was already drafted as article ${idea.postId} (/blog/${idea.postId})`;
      // Same claim and refresh rules as the board and the sweep.
      const { draftIdeaCore } = await import("@/lib/idea-drafting");
      // E-ENG-12: the prose is written here; images and SEO — the long part —
      // finish in the background job (blog.finishdraft), so the conversation
      // isn't held for minutes and Stop isn't waiting on an image provider.
      const r = await draftIdeaCore(ctx.workspaceId, idea.id, { from: ["discovered", "approved"], actorId: ctx.userId, finish: "job" });
      if (!r.ok) return `not drafted: ${r.message}${r.postId ? ` (/blog/${r.postId})` : ""}`;
      const what = r.change === "refresh" ? `revised the live article ${r.postId} for a refresh (WordPress keeps the current version until the revision is published, which updates it in place)` : `drafted article ${r.postId} ("${idea.title}")`;
      return `${what} — the prose is written; its images and SEO are finishing in the background (Settings → Jobs shows it), then it parks at review and auto-review takes it from there. article_checks says what is left. /blog/${r.postId}`;
    },
  },
  {
    name: "generate_seo",
    description: "Fill an article's meta title, description and slug. Fill-only: never overwrites values a person wrote.",
    args: { articleId: "the article id" },
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!post) return "refused: no such article";
      const { generateSeoMetaCore } = await import("@/lib/blog-seo");
      const res = await generateSeoMetaCore(ctx.workspaceId, post.id, { onlyFillEmpty: true });
      return res.ok ? `wrote SEO metadata for ${post.id}` : `no metadata written (${res.reason ?? "unknown reason"})`;
    },
  },
  {
    name: "generate_images",
    description: "Generate the featured and Open Graph images for an article. They land pending for approval; a person's own images are never replaced.",
    args: { articleId: "the article id" },
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!post) return "refused: no such article";
      const { generateBlogImagesCore } = await import("@/lib/blog-images");
      const made = await generateBlogImagesCore(ctx.workspaceId, post.id);
      return made ? `generated ${made} image(s) for ${post.id}, pending approval (auto-review looks at them on the next sweep, or approve_image now)` : "generated nothing (AI images are off, or a person already owns both images)";
    },
  },
  {
    name: "set_article_fields",
    description: "Set an article's title, meta title, meta description, slug or focus keyword by hand — for when the person tells you the wording.",
    args: { articleId: "the article id", title: "optional", metaTitle: "optional", metaDescription: "optional", slug: "optional", focusKeyword: "optional" },
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!post) return "refused: no such article";
      const data: Record<string, string> = {};
      for (const k of ["title", "metaTitle", "metaDescription", "slug", "focusKeyword"] as const) { const v = str(a[k], 300); if (v) data[k] = k === "slug" ? slugOf(v) : v; }
      if (data.slug === "") return "refused: a web address uses plain letters a to z, digits and hyphens. Write it that way and try again.";
      if (!Object.keys(data).length) return "nothing to set";
      await db.blogPost.update({ where: { id: post.id }, data });
      // What a reader sees changed: an approved article goes back to review,
      // a live one becomes a refresh — the same rule as the editor (ART-21).
      const { returnToReviewAfterEdit } = await import("@/lib/blog-gates");
      const moved = Object.keys(data).some((k) => k !== "focusKeyword")
        ? await returnToReviewAfterEdit(ctx.workspaceId, post.id, "assistant", ctx.userId)
        : null;
      return `updated ${Object.keys(data).join(", ")} on ${post.id}${moved === "review" ? " — it was approved, so it went back to review" : moved === "refresh" ? " — it's live, so it's now a revision in review; the live page changes when it publishes" : ""}`;
    },
  },
  {
    name: "generate_findings",
    description: "Run the Improve it analysis (E-E-A-T, entity coverage, content gaps) on an article; mechanical findings can then be applied, knowledge ones answered.",
    args: { articleId: "the article id" },
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!post) return "refused: no such article";
      const { generateFindingsCore } = await import("@/lib/blog-findings");
      const r = await generateFindingsCore(ctx.workspaceId, post.id, { via: "assistant" });
      return `created ${r.created} finding(s); ran ${r.ran.join(", ") || "nothing"}${r.skipped.length ? `; skipped ${r.skipped.map((s) => `${s.source} (${s.why})`).join(", ")}` : ""} — article_checks lists the open ones`;
    },
  },
  {
    name: "apply_finding",
    description: "Apply a mechanical finding to the article (weaves the change into the body).",
    args: { findingId: "the finding id" },
    async run(a, ctx) {
      const { applyFindingCore } = await import("@/lib/blog-findings");
      const r = await applyFindingCore(ctx.workspaceId, str(a.findingId, 40), { actorId: ctx.userId, via: "editor" });
      return r.ok ? "applied" : `not applied: ${r.reason}`;
    },
  },
  {
    name: "look_for_answers",
    description: "Look for the answers to an article's open questions in the company's own website, its documents on Brand, its experts' earlier answers and the article's own notes. The words found are copied into the question's boxes, where a person checks and saves them; it answers nothing by itself. Takes a minute or two.",
    args: { articleId: "the article id" },
    outside: "the company's own pages and documents",
    async run(a, ctx) {
      const [{ lookForAnswers }, { NOTES_LABEL }] = await Promise.all([import("@/lib/find-answers-run"), import("@/lib/article-notes-text")]);
      const id = str(a.articleId, 40);
      const r = await lookForAnswers(ctx.workspaceId, id, ctx.userId);
      if (!r) return "no such article in this workspace";
      return [r.line, ...r.found.map((f) => (f.by === NOTES_LABEL ? `Q: ${f.q}\n   found in the article's own notes, which only its editors read: the words are in the box, not here` : `Q: ${f.q}\n   "${f.a}" — ${f.by}`)), ...(r.found.length ? [`They wait in the boxes on /blog/${id}?open=improve for a person to check and save.`] : [])].join("\n");
    },
  },
  {
    name: "answer_finding",
    description: "Answer a knowledge question on the person's behalf WITH THEIR WORDS (ask them first if you don't have the answer); it is woven in and banked to the Experts profile. Then the article advances if that was the last thing holding it.",
    args: { findingId: "the finding id", answers: "the answers, one per question, separated by ' || '; leave a place empty for a question they didn't answer" },
    confirmWhen: publishesUnattended,
    async run(a, ctx) {
      // One place per question: an empty one is a question left blank, never closed up onto the next answer's place.
      const answers = str(a.answers, 4000).split("||").map((s) => s.trim());
      if (!answers.some(Boolean)) return "refused: no answers given — ask the person";
      const f = await db.blogFinding.findFirst({ where: { id: str(a.findingId, 40), workspaceId: ctx.workspaceId }, select: { id: true, postId: true, suggested: true } });
      if (!f) return "no such finding";
      if (answeredBy(readSuggested(f.suggested, 3))) return `refused: a colleague answered this through a link, and those answers have to be read first. The person reads and saves them at /blog/${f.postId}?open=improve`;
      const [{ answerFindingCore }, { advanceIfReadyCore }] = await Promise.all([import("@/lib/blog-findings"), import("@/lib/blog-gates")]);
      const u = await db.user.findUnique({ where: { id: ctx.userId }, select: { id: true, name: true, email: true } });
      const r = await answerFindingCore(ctx.workspaceId, f.id, answers, { id: ctx.userId, name: u?.name ?? null, email: u?.email ?? "" });
      const moved = await advanceIfReadyCore(ctx.workspaceId, f.postId, "answered a question (assistant)");
      if (!r.ok) return r.late ? "too late: somebody had already answered or dismissed that question. The words are kept in the Experts profile, not in this article" : `nothing was saved: ${r.reason}`;
      return `${r.woven ? "answered, and a passage is written for the article (it waits under Improve it until somebody applies it)" : `the answers are saved, but no passage was written: ${r.why}`}${moved ? "; the article advanced to final approval" : ""}`;
    },
  },
  {
    name: "dismiss_finding",
    description: "Dismiss a finding the person does not want (with their reason). The article advances if that was the last thing holding it.",
    args: { findingId: "the finding id", reason: "optional reason" },
    confirmWhen: publishesUnattended,
    async run(a, ctx) {
      const f = await db.blogFinding.findFirst({ where: { id: str(a.findingId, 40), workspaceId: ctx.workspaceId }, select: { id: true, postId: true } });
      if (!f) return "no such finding";
      const [{ dismissFindingCore }, { advanceIfReadyCore }] = await Promise.all([import("@/lib/blog-findings"), import("@/lib/blog-gates")]);
      await dismissFindingCore(ctx.workspaceId, f.id, ctx.userId, str(a.reason, 300));
      const moved = await advanceIfReadyCore(ctx.workspaceId, f.postId, "dismissed a question (assistant)");
      return `dismissed${moved ? "; the article advanced to final approval" : ""}`;
    },
  },
  {
    name: "write_script",
    description: "Turn a video idea into a script on the canvas (creates the script and its planning chat).",
    args: { ideaId: "the video idea id" },
    async run(a, ctx) {
      const idea = await db.idea.findFirst({ where: { id: str(a.ideaId, 40), channel: { workspaceId: ctx.workspaceId } }, include: { channel: true } });
      if (!idea) return "no such video idea";
      const limit = await softLimitProblem("script", ctx.workspaceId, ctx.userId);
      if (limit) return `refused: ${limit}`;
      const script = await db.script.create({ data: { channelId: idea.channelId, ideaId: idea.id, authorId: ctx.userId, title: idea.title, workflow: "canvas", language: idea.channel.defaultLanguage, templateId: idea.channel.defaultTemplateId, model: idea.channel.defaultModel } });
      await db.chat.create({ data: { channelId: idea.channelId, userId: ctx.userId, type: "canvas", scriptId: script.id, title: idea.title, messages: { create: { role: "assistant", content: `Pulled from idea: **${idea.title}**\n${idea.strategy ? `\nStrategy: ${idea.strategy}` : ""}\n\nWhen you're ready, answer the planning questions under Plan and generate an outline.` } } } });
      await db.idea.update({ where: { id: idea.id }, data: { status: "in_progress" } });
      return `script ${script.id} created on the canvas — /scripts/${script.id}`;
    },
  },

  // ── Review ────────────────────────────────────────────────────────────────
  {
    name: "approve_image",
    description: "Approve a pending article image — the person has looked at it. The article advances if that was the last thing holding it.",
    args: { imageId: "the image id" },
    confirm: true,
    async run(a, ctx) {
      const img = await db.blogImage.findFirst({ where: { id: str(a.imageId, 40), post: { workspaceId: ctx.workspaceId } } });
      if (!img) return "no such image";
      await db.blogImage.update({ where: { id: img.id }, data: { status: "approved" } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.image_approved", entityType: "blog_image", entityId: img.id, meta: { role: img.role, source: img.source, via: "assistant" } });
      const { advanceIfReadyCore } = await import("@/lib/blog-gates");
      const moved = await advanceIfReadyCore(ctx.workspaceId, img.postId, "approved an image (assistant)");
      return `approved the ${img.role} image${moved ? "; the article advanced to final approval" : ""}`;
    },
  },
  {
    name: "find_claim_source",
    description: "Look for a source for one unsourced claim (citation ids: inbox_items or article_checks): searches the web, reads the pages, and says which back the claim, with the exact words. It chooses nothing: show the person what it found, and verify_claim with the page they pick. Takes up to a minute.",
    args: { citationId: "the citation id" },
    outside: "pages found on the web",
    async run(a, ctx) {
      const [{ findSourceForClaim }, { VERDICT_WORDS }] = await Promise.all([import("@/lib/find-source-run"), import("@/lib/find-source")]);
      const f = await findSourceForClaim(ctx.workspaceId, str(a.citationId, 40), ctx.userId);
      if (!f) return "no such citation";
      return [f.line, ...f.candidates.map((c, i) => `${i + 1}. ${VERDICT_WORDS[c.verdict].label}: ${c.title} — ${c.url}\n   "${c.passage}"${c.why ? `\n   ${c.why}` : ""}`), `It is kept under the claim on /blog/${f.postId}?open=review.`].join("\n");
    },
  },
  {
    name: "verify_claim",
    description: "Verify a claim against a source URL the person vouches for (or one find_claim_source or search_web found that genuinely supports it). The article advances if that was the last thing holding it.",
    args: { citationId: "the citation id", sourceUrl: "https://… a source that actually supports the claim" },
    confirm: true,
    async run(a, ctx) {
      const url = str(a.sourceUrl, 500);
      if (!/^https?:\/\//i.test(url)) return "refused: a real http(s) URL is required";
      const cit = await db.blogCitation.findFirst({ where: { id: str(a.citationId, 40), post: { workspaceId: ctx.workspaceId } } });
      if (!cit) return "no such citation";
      await db.blogCitation.update({ where: { id: cit.id }, data: { verified: true, sourceUrl: url } });
      // The marker becomes the link — the required check counts markers.
      const { linkMarkerForClaim } = await import("@/lib/blog-autoreview");
      const linked = await linkMarkerForClaim(cit.postId, cit.claim, url);
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.citation_verified", entityType: "blog_post", entityId: cit.postId, meta: { citationId: cit.id, sourceUrl: url, via: "assistant", markerLinked: linked } });
      const { advanceIfReadyCore } = await import("@/lib/blog-gates");
      const moved = await advanceIfReadyCore(ctx.workspaceId, cit.postId, "verified a claim (assistant)");
      return `verified${moved ? "; the article advanced to final approval" : ""}`;
    },
  },
  {
    name: "drop_claim",
    description: "Drop a claim: removes its [NEEDS SOURCE] marker and record; the sentence stays. The article advances if that was the last thing holding it.",
    args: { citationId: "the citation id" },
    confirm: true,
    async run(a, ctx) {
      const cit = await db.blogCitation.findFirst({ where: { id: str(a.citationId, 40), post: { workspaceId: ctx.workspaceId } } });
      if (!cit) return "no such citation";
      await db.blogCitation.delete({ where: { id: cit.id } });
      const [{ removeMarkerForClaim }, { advanceIfReadyCore }] = await Promise.all([import("@/lib/blog-autoreview"), import("@/lib/blog-gates")]);
      const markerRemoved = await removeMarkerForClaim(cit.postId, cit.claim);
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.citation_dropped", entityType: "blog_post", entityId: cit.postId, meta: { citationId: cit.id, claim: cit.claim.slice(0, 200), fineClaims: [cit.claim.slice(-240)], markerRemoved, via: "assistant" } });
      const moved = await advanceIfReadyCore(ctx.workspaceId, cit.postId, "dropped a claim (assistant)");
      return `dropped${moved ? "; the article advanced to final approval" : ""}`;
    },
  },
  {
    name: "advance_article",
    description: "Move an article at review to final approval if its required checks pass; otherwise reports what is failing (then fix it, or override_gate).",
    args: { articleId: "the article id" },
    confirmWhen: publishesUnattended,
    async run(a, ctx) {
      const id = str(a.articleId, 40);
      const { advanceIfReadyCore } = await import("@/lib/blog-gates");
      const moved = await advanceIfReadyCore(ctx.workspaceId, id, "advance requested (assistant)");
      if (moved) return `article ${id} advanced to final approval`;
      const checks = await TOOLS_BY_NAME.get("article_checks")!.run({ articleId: id }, ctx);
      return `not advanced — it is not at review, or checks fail:\n${checks}`;
    },
  },
  {
    name: "override_gate",
    description: "Admin override: move a held article to final approval despite failing checks (the Inbox's 'Override and move it on'). Recorded with the person's name and reason; carries through publishing, except that an article with a [NEEDS SOURCE] marker still in its text never publishes (verify_claim or drop_claim first).",
    args: { articleId: "the article id", reason: "why (recorded)" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const { overrideGateCore } = await import("@/lib/blog-gates");
      const r = await overrideGateCore(ctx.workspaceId, str(a.articleId, 40), ctx.userId, str(a.reason, 300));
      if (!r) return "no such article";
      return `override recorded (overrode: ${r.failing.join("; ") || (r.left.length ? "no other check" : "nothing was failing")})${r.moved ? "; advanced to final approval" : r.final ? `; it is at final approval already${r.left.length ? "" : " and can go out now"}` : "; the article was not at review, so nothing moved"}${r.left.length ? `; it still WON'T PUBLISH until this is fixed, which an override can't cover: ${r.left.map((c) => c.label).join("; ")} (verify_claim or drop_claim)` : ""}`;
    },
  },
  {
    name: "approve_social_post",
    description: "Admin: approve a social post that is awaiting approval. With queue-on-approval on it takes the next free slot; otherwise it becomes an approved draft to queue.",
    args: { postId: "the social post id" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.socialPost.findFirst({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId } });
      if (!post) return "no such post";
      if (post.approval !== "pending" && post.approval !== "changes") return "that post is not waiting for approval";
      const scheduleIt = !!post.scheduledAt && post.scheduledAt.getTime() > Date.now() - 60_000;
      let queuedAt: Date | null = null;
      if (!scheduleIt) {
        const { getSetting } = await import("@/lib/settings");
        if ((await getSetting("social:autoqueue", ctx.workspaceId).catch(() => "")) === "true") {
          const { nextFreeSlot } = await import("@/lib/social/slots");
          queuedAt = await nextFreeSlot(ctx.workspaceId, post.id, post.category);
        }
      }
      const cleared = await (await import("@/lib/social/brand-hold")).approvedCheck(post.id);
      await db.socialPost.update({ where: { id: post.id }, data: { ...(cleared ? { brandCheck: cleared } : {}), approval: "approved", approvedById: ctx.userId, approvedAt: new Date(), reviewNote: null, ...(queuedAt ? { scheduledAt: queuedAt, timeChosen: false } : {}), status: scheduleIt || queuedAt ? "scheduled" : "draft" } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "social.approved", entityType: "social_post", entityId: post.id, meta: { via: "assistant", ...(queuedAt ? { autoQueuedAt: queuedAt.toISOString() } : {}) } });
      return scheduleIt ? "approved — it keeps its scheduled time" : queuedAt ? `approved and queued for ${when(queuedAt)}` : "approved — it is a draft; queue_social_post or send_social_post_now next";
    },
  },
  {
    name: "request_changes_social_post",
    description: "Admin: send a social post back to its author with a note.",
    args: { postId: "the social post id", note: "what to change" },
    deescalates: () => true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.socialPost.findFirst({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId } });
      if (!post) return "no such post";
      if (post.approval !== "pending") return "that post is not waiting for approval";
      const note = str(a.note, 500);
      await db.socialPost.update({ where: { id: post.id }, data: { approval: "changes", reviewNote: note || null, status: "draft" } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "social.changes_requested", entityType: "social_post", entityId: post.id, meta: { note, via: "assistant" } });
      return "changes requested — the author sees the note on the post";
    },
  },

  // ── Publish ───────────────────────────────────────────────────────────────
  {
    name: "publish_article",
    description: "Admin: publish an article at final approval to WordPress now (ahead of the publish day). Needs a WordPress connection; otherwise use export_html_link and mark_published.",
    args: { articleId: "the article id" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true, status: true, title: true } });
      if (!post) return "no such article";
      if (post.status !== "final_approval") return `not at final approval (it is ${post.status}) — advance_article first`;
      const conn = await db.wordPressConnection.findUnique({ where: { workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!conn) return "no WordPress connection — export_html_link then mark_published instead, or connect under /website";
      const { publishHold } = await import("@/lib/blog-gates");
      const { readArticleNow } = await import("@/lib/article-brand-read");
      await readArticleNow(ctx.workspaceId, post.id);
      const hold = await publishHold(ctx.workspaceId, post.id);
      if (hold?.stops.length) return `not published — held by: ${hold.stops.map((c) => c.label).join("; ")}${hold.overridden ? " (an admin's override can't cover that: verify_claim with a source, or drop_claim)" : ""}. It stays at final approval.`;
      const { publishCore } = await import("@/lib/blog-autopilot");
      const ok = await publishCore(ctx.workspaceId, post.id).catch((e) => { throw e; });
      const after = await db.blogPost.findUnique({ where: { id: post.id }, select: { publishedUrl: true, status: true } });
      return ok ? `published "${post.title}" — ${after?.publishedUrl ?? "live"}` : `WordPress did not accept it; the article stays at ${after?.status}. Check /website.`;
    },
  },
  {
    name: "mark_published",
    description: "Admin: record an article at final approval as published by hand (after adding its HTML to a site), with the live URL.",
    args: { articleId: "the article id", url: "optional live URL" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true, status: true, title: true } });
      if (!post) return "no such article";
      if (post.status !== "final_approval") return `not at final approval (it is ${post.status})`;
      const raw = str(a.url, 500);
      let url: string | null = null;
      if (raw) { try { const u = new URL(raw); if (u.protocol === "http:" || u.protocol === "https:") url = u.toString(); } catch { /* ignore */ } if (!url) return "that live URL is not a web address"; }
      await db.blogPost.update({ where: { id: post.id }, data: { status: "published", publishedAt: new Date(), publishedUrl: url } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.published_manually", entityType: "blog_post", entityId: post.id, meta: { publishedUrl: url, via: "assistant" } });
      if (url) {
        const { queueArticleShare } = await import("@/lib/social/article-share");
        await queueArticleShare(ctx.workspaceId, post.id);
      }
      const { tellArticlePublished } = await import("@/lib/outgoing/send");
      await tellArticlePublished(ctx.workspaceId, post.id, false);
      return `recorded "${post.title}" as published${url ? ` at ${url}` : ""}`;
    },
  },
  {
    name: "export_html_link",
    description: "The download link for an article's self-contained HTML (images embedded) — add ?fragment=1 for just the body.",
    args: { articleId: "the article id" },
    readOnly: true,
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true, title: true } });
      if (!post) return "no such article";
      return `/blog/${post.id}/export (full page) · /blog/${post.id}/export?fragment=1 (body only) — "${post.title}"`;
    },
  },
  {
    name: "schedule_article",
    description: "Admin: set the date an article at final approval publishes (honoured over the publish day), or clear it. Times without a zone are read in the workspace's posting timezone.",
    args: { articleId: "the article id", at: "'YYYY-MM-DD HH:MM' in the workspace timezone (or ISO with an offset), or 'clear'" },
    confirm: true,
    // ⚠ ADMIN, like the page's scheduleBlogPostAction: in assisted publishing a
    // set time IS the publish approval, so an editor saying yes to their own
    // proposal could publish an article.
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.blogPost.findFirst({ where: { id: str(a.articleId, 40), workspaceId: ctx.workspaceId }, select: { id: true, status: true, refreshStartedAt: true, wpPostId: true } });
      if (!post) return "no such article";
      if (post.status !== "final_approval") return `refused: only an article at final approval can be scheduled (this one is ${post.status})`;
      const raw = str(a.at, 40);
      if (raw === "clear") {
        await db.blogPost.update({ where: { id: post.id }, data: { scheduledAt: null } });
        await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.unscheduled", entityType: "blog_post", entityId: post.id, meta: { via: "assistant" } });
        return "publish date cleared — the publish day rules again";
      }
      const d = await parseInPostingZone(raw, ctx.workspaceId);
      if (!d) return "that is not a valid date-time";
      await db.blogPost.update({ where: { id: post.id }, data: { scheduledAt: d } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "blog.scheduled", entityType: "blog_post", entityId: post.id, meta: { scheduledAt: d.toISOString(), via: "assistant" } });
      const { handArticle } = await import("@/lib/web-handoff-data");
      return (await handArticle(ctx.workspaceId, post)) ? `its day is set: ${await whenLocal(d, ctx.workspaceId)}. Publisher can't put this one on the website itself, so a person does it that day; the admins get a notice when it comes` : `set to publish at ${await whenLocal(d, ctx.workspaceId)}`;
    },
  },
  {
    name: "set_publish_day",
    description: "Admin: the weekday articles auto-publish on (0 Sunday … 6 Saturday, or 'any').",
    args: { day: "0-6 or any" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const raw = str(a.day, 10).toLowerCase();
      const { setWorkspaceSetting } = await import("@/lib/settings");
      const held = await (await import("@/lib/settings-shares")).heldLine(ctx.workspaceId, "autopilot:publish_day");
      if (held) return held;
      if (raw === "any" || raw === "") { await setWorkspaceSetting(ctx.workspaceId, "autopilot:publish_day", ""); return "publish day cleared — any day"; }
      const d = DAY.findIndex((n) => n.toLowerCase().startsWith(raw.slice(0, 3)));
      const day = /^[0-6]$/.test(raw) ? Number(raw) : d;
      if (day < 0) return "give 0-6, a weekday name, or any";
      await setWorkspaceSetting(ctx.workspaceId, "autopilot:publish_day", String(day));
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "settings.saved", entityType: "setting", entityId: "autopilot:publish_day", meta: { value: day, via: "assistant" } });
      return `articles now publish on ${DAY[day]}s`;
    },
  },

  // ── Distribute ────────────────────────────────────────────────────────────
  {
    name: "draft_social_post",
    description: "Write a social post as a draft (from an article or a brief), optionally aimed at networks by name (default: every connected account). Lands as a draft; queue_social_post, schedule_social_post or send_social_post_now moves it. Under full autonomy the engine queues an unscheduled draft into the next free slot by itself, so it is proposed first.",
    args: { text: "the post text (write it yourself, in the brand's voice)", networks: "optional comma-separated network names the workspace has connected (e.g. linkedin, x, facebook)" },
    async confirmWhen(a, ctx) {
      // An AI app's post always waits on Approvals, so the engine can't queue it.
      if (ctx.agent) return null;
      const { isFullyAutonomous } = await import("@/lib/autonomy");
      if (!(await isFullyAutonomous(ctx.workspaceId))) return null;
      const { getSetting } = await import("@/lib/settings");
      // Held for an admin's approval: the engine won't queue it, so no yes needed.
      if ((await getSetting("social:require_approval", ctx.workspaceId).catch(() => "")) === "true" && ctx.role !== "ADMIN") return null;
      const wanted = str(a.networks, 200);
      return `full autonomy is on, so the engine queues this draft into the next free slot and it posts to ${wanted ? wanted : "every connected account"} with nobody else looking`;
    },
    async run(a, ctx) {
      const text = str(a.text, 3000);
      if (!text) return "refused: write the text";
      const wanted = str(a.networks, 200).toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
      const accounts = await db.zernioAccount.findMany({ where: { workspaceId: ctx.workspaceId, status: "connected", ...PICKABLE }, select: { accountId: true, platform: true, displayName: true, username: true } });
      // ⚠ Zernio's account id, never our row id (SOC-07): every post this tool
      // drafted was rejected at send, and the edit page couldn't match its targets.
      const targets = (wanted.length ? accounts.filter((x) => wanted.some((w) => x.platform.toLowerCase().includes(w))) : accounts)
        .map((x) => ({ provider: x.platform, accountId: x.accountId, accountName: x.displayName ?? x.username ?? x.platform }));
      const { getSetting } = await import("@/lib/settings");
      const requireApproval = (await getSetting("social:require_approval", ctx.workspaceId).catch(() => "")) === "true";
      // ⚠ A post an AI app wrote waits for a person whatever Require approval says (as Producer Studio's do): the token
      // is an admin's, and their rights are not their yes.
      const held = !!ctx.agent || (requireApproval && ctx.role !== "ADMIN");
      const post = await db.socialPost.create({ data: { workspaceId: ctx.workspaceId, text, status: "draft", source: ctx.agent ? "agent" : "assistant", approval: held ? "pending" : requireApproval ? "approved" : null, createdById: ctx.userId, targets: { create: targets } } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "social.drafted", entityType: "social_post", entityId: post.id, meta: { via: ctx.agent ? "agent" : "assistant", ...(ctx.agent ? { token: ctx.agent.tokenName } : {}), networks: targets.map((t) => t.provider) } });
      const { isFullyAutonomous } = await import("@/lib/autonomy");
      const autoQueued = !held && (await isFullyAutonomous(ctx.workspaceId));
      return `drafted social post ${post.id} for ${targets.map((t) => t.provider).join(", ") || "no network yet (connect accounts)"}${ctx.agent ? " — waiting for a person on /social/approvals; nothing is sent until they approve it" : held ? " — held for an admin's approval" : autoQueued ? " — full autonomy will queue it into the next free slot and send it" : ""}. /social/${post.id}/edit`;
    },
  },
  {
    name: "queue_social_post",
    description: "Queue a draft into the next free posting slot.",
    args: { postId: "the social post id" },
    confirm: true,
    async run(a, ctx) {
      const post = await db.socialPost.findFirst({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId }, select: { id: true, status: true, approval: true, category: true } });
      if (!post) return "no such post";
      if (post.status !== "draft" && post.status !== "scheduled") return "only unsent posts can be queued";
      if (post.approval === "pending") return "awaiting approval — approve_social_post first (admin)";
      if (post.approval === "changes") return "changes were requested — edit and resubmit first";
      if (await unreviewedForRole(post, ctx)) return "refused: this workspace requires approval before posts go out — a non-admin's unreviewed post can't be queued";
      const refusal = await (await import("@/lib/social/validate")).scheduleRefusal(post.id);
      if (refusal) return `refused: ${refusal}`;
      const { claimNextFreeSlot, queueFailureMessage, formatInZone, getPostingTimeZone } = await import("@/lib/social/slots");
      const claim = await claimNextFreeSlot(ctx.workspaceId, post.id, post.category);
      if ("error" in claim) return queueFailureMessage(claim.error);
      await db.socialPost.update({ where: { id: post.id }, data: { scheduledAt: claim.at, status: "scheduled", timeChosen: false, heldAt: null, heldById: null } });
      return `queued for ${formatInZone(claim.at, await getPostingTimeZone(ctx.workspaceId))}`;
    },
  },
  {
    name: "schedule_social_post",
    description: "Schedule a post for a specific time ('YYYY-MM-DD HH:MM' in the workspace timezone, or ISO with an offset).",
    args: { postId: "the social post id", at: "when" },
    confirm: true,
    async run(a, ctx) {
      const post = await db.socialPost.findFirst({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId }, select: { id: true, status: true, approval: true } });
      if (!post) return "no such post";
      if (post.status !== "draft" && post.status !== "scheduled") return "only unsent posts can be moved";
      if (post.approval === "pending" || post.approval === "changes") return "not approved yet";
      if (await unreviewedForRole(post, ctx)) return "refused: this workspace requires approval before posts go out — a non-admin's unreviewed post can't be scheduled";
      // Read in the posting timezone — this appended "Z" and sent 09:00 New York at 05:00.
      const d = await parseInPostingZone(str(a.at, 40), ctx.workspaceId);
      if (!d || d.getTime() < Date.now() - 60_000) return "that time is invalid or already passed";
      const refusal = await (await import("@/lib/social/validate")).scheduleRefusal(post.id);
      if (refusal) return `refused: ${refusal}`;
      await db.socialPost.update({ where: { id: post.id }, data: { scheduledAt: d, status: "scheduled", timeChosen: true, heldAt: null, heldById: null } });
      return `scheduled for ${await whenLocal(d, ctx.workspaceId)}`;
    },
  },
  {
    name: "send_social_post_now",
    description: "Admin: send a post to its networks right now.",
    args: { postId: "the social post id" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const post = await db.socialPost.findFirst({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId }, include: { targets: true } });
      if (!post) return "no such post";
      if (post.status === "posted") return "already sent";
      if (post.approval === "pending" || post.approval === "changes") return "not approved yet";
      if (!post.targets.length) return "no networks on this post";
      const { publishSocialPost } = await import("@/lib/social/publish");
      await publishSocialPost(post.id, { decided: true });
      // A leg a network was certain to reject fails before sending, with why.
      const after = await db.socialPost.findUnique({ where: { id: post.id }, include: { targets: { select: { provider: true, accountName: true, status: true, error: true } } } });
      return (await import("@/lib/social/send-notice")).sendNotice(after?.status ?? "", after?.targets ?? []).text;
    },
  },
  {
    name: "unschedule_social_post",
    description: "Take a scheduled post back to draft.",
    args: { postId: "the social post id" },
    deescalates: () => true,
    confirm: true,
    async run(a, ctx) {
      // Held, so full autonomy doesn't queue it straight back (SOC-04).
      const { holdBy } = await import("@/lib/social/hold");
      const r = await db.socialPost.updateMany({ where: { id: str(a.postId, 40), workspaceId: ctx.workspaceId, status: "scheduled" }, data: { status: "draft", scheduledAt: null, ...holdBy(ctx.userId) } });
      return r.count ? "back to draft, held there — nothing queues it until someone does" : "nothing changed (not scheduled)";
    },
  },
  {
    name: "add_posting_slots",
    description: "Admin: add a recurring posting slot (HH:MM in the workspace timezone) on weekdays (0 Sunday … 6 Saturday).",
    args: { time: "HH:MM", weekdays: "comma-separated weekday numbers, e.g. 2,5", category: "optional slot category" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const { parseMinute } = await import("@/lib/social/slots");
      const minute = parseMinute(str(a.time, 5));
      if (minute === null) return "time must be HH:MM";
      const weekdays = [...new Set(str(a.weekdays, 40).split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
      if (!weekdays.length) return "give at least one weekday 0-6";
      const { count } = await db.postingSlot.createMany({ data: weekdays.map((weekday) => ({ workspaceId: ctx.workspaceId, weekday, minute, category: str(a.category, 40) || null })), skipDuplicates: true });
      return count ? `added ${count} slot(s) at ${str(a.time, 5)} on ${weekdays.map((d) => DAY[d]).join(", ")}` : "those slots already exist";
    },
  },
  {
    name: "set_timezone",
    description: "Admin: the workspace's posting timezone (an IANA name like America/New_York).",
    args: { timezone: "IANA timezone" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const { isValidTimeZone } = await import("@/lib/social/slots");
      const tz = str(a.timezone, 60);
      if (!isValidTimeZone(tz)) return "not a recognised timezone";
      const { setWorkspaceSetting } = await import("@/lib/settings");
      await setWorkspaceSetting(ctx.workspaceId, "social:timezone", tz);
      return `posting times are now read in ${tz}`;
    },
  },
  {
    name: "sync_performance",
    description: "Pull social engagement and follower counts now instead of waiting for the sweep.",
    args: {},
    async run(_a, ctx) {
      const { syncWorkspaceSocialPerformance } = await import("@/lib/social/performance");
      const { syncFollowers } = await import("@/lib/social/followers");
      const [r, f] = await Promise.all([syncWorkspaceSocialPerformance(ctx.workspaceId), syncFollowers(ctx.workspaceId, { force: true })]);
      return `synced: ${JSON.stringify(r).slice(0, 200)}${f.message ? ` · ${f.message}` : ""}`;
    },
  },

  // ── Settings (admin, confirmed) ───────────────────────────────────────────
  {
    name: "set_weekly_articles",
    description: "Admin: the weekly article target (0 clears the cap).",
    args: { count: "0-50" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const n = Math.max(0, Math.min(50, parseInt(String(a.count ?? ""), 10) || 0));
      const { setWorkspaceSetting } = await import("@/lib/settings");
      await setWorkspaceSetting(ctx.workspaceId, "autopilot:weekly_articles", n ? String(n) : "");
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "settings.saved", entityType: "setting", entityId: "autopilot:weekly_articles", meta: { value: n, via: "assistant" } });
      return n ? `${n} article(s) a week` : "no weekly cap";
    },
  },
  {
    name: "set_function_mode",
    description: "Admin: a function's mode — ideation | blog_drafting | social | publishing → manual | assisted | auto.",
    args: { function: "the function", mode: "manual | assisted | auto" },
    deescalates: (a) => str(a.mode, 10) === "manual",
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const { GOVERNED_FUNCTIONS, MODES } = await import("@/lib/governance");
      const fn = str(a.function, 30); const mode = str(a.mode, 10);
      if (!(GOVERNED_FUNCTIONS as readonly string[]).includes(fn) || !(MODES as readonly string[]).includes(mode)) return "unknown function or mode";
      await db.functionMode.upsert({ where: { workspaceId_function: { workspaceId: ctx.workspaceId, function: fn } }, update: { mode }, create: { workspaceId: ctx.workspaceId, function: fn, mode } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "governance.mode_set", entityType: "function_mode", meta: { function: fn, mode, via: "assistant" } });
      return `${fn} is now ${mode}`;
    },
  },
  {
    name: "set_full_autonomy",
    description: "Admin: turn full autonomy on (everything runs unattended) or off (restores the previous dials).",
    args: { on: "true | false" },
    deescalates: (a) => bool(a.on) === false,
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const on = bool(a.on);
      if (on === null) return "say on or off";
      const { enableFullAutonomy, disableFullAutonomy } = await import("@/lib/autonomy");
      if (on) await enableFullAutonomy(ctx.workspaceId, ctx.userId); else await disableFullAutonomy(ctx.workspaceId, ctx.userId);
      return on ? "full autonomy is ON — ideas, drafts, images, SEO, social posts and publishing run with nobody clicking" : "full autonomy is off — the previous dials are restored";
    },
  },
  {
    name: "set_global_pause",
    description: "Admin: the emergency brake — pause or resume every AI action.",
    args: { paused: "true | false" },
    deescalates: () => true,
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const paused = bool(a.paused);
      if (paused === null) return "say true or false";
      await db.automationState.upsert({ where: { workspaceId: ctx.workspaceId }, update: { globalPause: paused }, create: { workspaceId: ctx.workspaceId, globalPause: paused } });
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: paused ? "governance.paused" : "governance.resumed", entityType: "automation_state", meta: { via: "assistant" } });
      return paused ? "everything is paused" : "resumed";
    },
  },
  {
    name: "set_social_dial",
    description: "Admin: one social dial — require_approval | autoqueue | evergreen_fill | auto_image | autogen | autogen_weekly (a number) .",
    args: { dial: "which dial", value: "true | false, or a number for autogen_weekly" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const dial = str(a.dial, 30);
      const keys: Record<string, string> = { require_approval: "social:require_approval", autoqueue: "social:autoqueue", evergreen_fill: "social:evergreen_fill", auto_image: "social:auto_image", autogen: "social:autogen", autogen_weekly: "social:autogen_weekly" };
      const key = keys[dial];
      if (!key) return "unknown dial";
      const held = await (await import("@/lib/settings-shares")).heldLine(ctx.workspaceId, key);
      if (held) return held;
      const { setWorkspaceSetting } = await import("@/lib/settings");
      let value: string;
      if (dial === "autogen_weekly") { const n = Math.min(50, Math.max(1, parseInt(String(a.value ?? ""), 10) || 5)); value = String(n); }
      else { const b = bool(a.value); if (b === null) return "say true or false"; value = b ? "true" : "false"; }
      await setWorkspaceSetting(ctx.workspaceId, key, value);
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "settings.saved", entityType: "setting", entityId: key, meta: { value, via: "assistant" } });
      return `${dial} = ${value}`;
    },
  },
  {
    name: "set_video_studio",
    description: "Admin: show or hide the video studio (Scripts, Thumbnails, Videos, Production).",
    args: { on: "true | false" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const on = bool(a.on);
      if (on === null) return "say on or off";
      const { setWorkspaceSetting } = await import("@/lib/settings");
      await setWorkspaceSetting(ctx.workspaceId, "studio:enabled", on ? "true" : "false");
      return on ? "video studio shown" : "video studio hidden (nothing deleted)";
    },
  },
  {
    name: "invite_member",
    description: "Admin: invite someone by email with a role (ADMIN | EDITOR | VIEWER). The email goes out through the workspace mailbox; the join link is also returned.",
    args: { email: "their email", role: "ADMIN | EDITOR | VIEWER (default EDITOR)" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const email = str(a.email, 200).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "that is not an email address";
      const role = ["ADMIN", "EDITOR", "VIEWER"].includes(str(a.role, 10).toUpperCase()) ? str(a.role, 10).toUpperCase() : "EDITOR";
      const { joinRefusal } = await import("@/lib/access-policy");
      const refusal = await joinRefusal(ctx.workspaceId, email);
      if (refusal) return refusal;
      const { nanoid } = await import("nanoid");
      const token = nanoid(40);
      const ws = await db.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } });
      await db.invitation.create({ data: { workspaceId: ctx.workspaceId, email, role: role as "ADMIN" | "EDITOR" | "VIEWER", token, expiresAt: new Date(Date.now() + 7 * 86_400_000) } });
      const [{ emailFor }, { getPublicUrl }] = await Promise.all([import("@/lib/email"), import("@/lib/public-url")]);
      const origin = await getPublicUrl();
      await emailFor(ctx.workspaceId).send({ to: email, subject: `You've been invited to ${ws?.name ?? PRODUCT} on ${PRODUCT}`, html: `<p>You've been invited to join <b>${ws?.name ?? ""}</b> as a <b>${role}</b>.</p><p><a href="${origin}/invitations/${token}">Accept the invitation</a></p>` }).catch(() => null);
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "membership.invited", entityType: "invitation", meta: { email, role, via: "assistant" } });
      return `invited ${email} as ${role}; join link ${origin}/invitations/${token} (the email only delivers if a mailbox is connected)`;
    },
  },
  {
    name: "change_role",
    description: "Admin: change a member's role (not your own).",
    args: { email: "the member's email", role: "ADMIN | EDITOR | VIEWER" },
    confirm: true,
    minRole: "ADMIN",
    async run(a, ctx) {
      const role = str(a.role, 10).toUpperCase();
      if (!["ADMIN", "EDITOR", "VIEWER"].includes(role)) return "role must be ADMIN, EDITOR or VIEWER";
      const u = await db.user.findUnique({ where: { email: str(a.email, 200).toLowerCase() }, select: { id: true, email: true } });
      if (!u) return "no such person";
      if (u.id === ctx.userId) return "you can't change your own role — another admin has to";
      const r = await db.membership.updateMany({ where: { workspaceId: ctx.workspaceId, userId: u.id }, data: { role: role as "ADMIN" | "EDITOR" | "VIEWER" } });
      if (!r.count) return "they are not a member of this workspace";
      await writeAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "membership.role_changed", entityType: "membership", entityId: u.id, meta: { email: u.email, role, via: "assistant" } });
      return `${u.email} is now ${role}`;
    },
  },
  {
    name: "run_autopilot_now",
    description: "Admin: run one autopilot cycle now instead of waiting for the sweep (a minute or more).",
    args: {},
    confirm: true,
    minRole: "ADMIN",
    async run(_a, ctx) {
      const { runAutopilotCycle } = await import("@/lib/blog-autopilot");
      const r = await runAutopilotCycle(ctx.workspaceId);
      if (r.skipped === "busy") return "not run: a cycle is already running for this workspace (the sweep or another request) — try again in a minute";
      return `cycle ran: ${JSON.stringify(r).slice(0, 300)}`;
    },
  },

  // ── Research conversation (the old Research chat, folded in 2026-09-09) ──
  {
    name: "intel_channel",
    description: "An indexed competitor channel from Intel: handle, size, cadence and its strongest outliers with ids. Use when the person asks about a channel on /intel/channels/<id>, or says 'this channel' there.",
    args: { intelChannelId: "the Intel channel id (from /intel/channels/<id>)" },
    readOnly: true,
    outside: "competitors' video titles",
    async run(a, ctx) {
      const ch = await db.intelChannel.findFirst({ where: { id: str(a.intelChannelId, 40), workspaceId: ctx.workspaceId }, include: { videos: { orderBy: { outlierScore: "desc" }, take: 8, select: { id: true, title: true, outlierScore: true, views: true, viewsPerHour: true, publishedAt: true, format: true } } } });
      if (!ch) return "no such Intel channel in this workspace (list_outliers shows indexed videos; research_competitor finds a new channel)";
      return [
        `${ch.name ?? ch.handle ?? ch.youtubeId}${ch.handle ? ` (${ch.handle})` : ""} — ${ch.subscribers?.toLocaleString() ?? "—"} subscribers, ${ch.videoCount ?? "—"} videos, ${ch.uploadFrequency != null ? `${ch.uploadFrequency.toFixed(1)}/week` : "cadence —"}${ch.category ? `, ${ch.category}` : ""}${ch.lastIndexedAt ? `, indexed ${when(ch.lastIndexedAt)}` : ""}`,
        `Strongest videos (outlier × = views ÷ this channel's average; /hr = views per hour since publish, measured at index time):`,
        ...ch.videos.map((v) => `  ${v.id} ${v.outlierScore != null ? `${v.outlierScore.toFixed(1)}×` : "—"} "${v.title}" (${v.views != null ? Number(v.views).toLocaleString() : "—"} views${v.viewsPerHour != null ? `, ${v.viewsPerHour >= 10 ? Math.round(v.viewsPerHour) : v.viewsPerHour.toFixed(1)}/hr` : ""}${v.format ? `, ${v.format}` : ""}${v.publishedAt ? `, ${v.publishedAt.toISOString().slice(0, 10)}` : ""}) — intel_video for its transcript`),
      ].join("\n");
    },
  },
  {
    name: "intel_video",
    description: "One indexed video from Intel: stats, outlier score, description and the transcript (excerpt) — for breaking down why it worked and how to remix it.",
    args: { intelVideoId: "the Intel video id (from /intel/videos/<id>)" },
    readOnly: true,
    outside: "a competitor video's description and transcript",
    async run(a, ctx) {
      const v = await db.intelVideo.findFirst({ where: { id: str(a.intelVideoId, 40), intelChannel: { workspaceId: ctx.workspaceId } }, include: { intelChannel: { select: { name: true, handle: true } } } });
      if (!v) return "no such Intel video in this workspace";
      const t = v.transcript?.trim();
      return [
        `"${v.title}" — ${v.intelChannel.name ?? v.intelChannel.handle} · https://www.youtube.com/watch?v=${v.youtubeId}`,
        `${v.views != null ? Number(v.views).toLocaleString() : "—"} views · ${v.likes ?? "—"} likes · ${v.comments ?? "—"} comments · ${v.durationSeconds ? `${Math.round(v.durationSeconds / 60)} min` : "—"} · ${v.format ?? ""} · outlier ${v.outlierScore != null ? `${v.outlierScore.toFixed(1)}×` : "not measured"} · ${v.viewsPerHour != null ? `${v.viewsPerHour >= 10 ? Math.round(v.viewsPerHour) : v.viewsPerHour.toFixed(1)} views/hr since publish (lifetime average at index time)` : "views/hr not measured"} · published ${v.publishedAt ? v.publishedAt.toISOString().slice(0, 10) : "—"}`,
        v.description ? `Description: ${v.description.slice(0, 600)}` : "",
        t ? `Transcript (${t.length.toLocaleString()} chars, first ${Math.min(t.length, 7000).toLocaleString()}):\n${t.slice(0, 7000)}` : await (async () => {
          // Not stored at index time: read the captions now (Reach), without saving them.
          const { readYoutube, reasonOf } = await import("@/lib/reach");
          return readYoutube(ctx.workspaceId, v.youtubeId).then(
            ({ item }) => `Transcript (captions${item.meta?.auto ? ", auto-generated" : ""}, read just now, ${item.text.length.toLocaleString()} chars, first 7000):\n${item.text.slice(0, 7000)}`,
            (e) => `Transcript: not available (${reasonOf(e)})`,
          );
        })(),
        `Make it an idea: add_idea with format article | video (channelId) | social and a topicId from list_topics — the page /intel/videos/${v.id} has the same chooser with the Topic matched by keyword.`,
      ].filter(Boolean).join("\n");
    },
  },
  {
    name: "analyze_youtube_video",
    description: "A YouTube URL the person pasted: finds it in Intel if indexed (stats + transcript), otherwise fetches the transcript from YouTube. Returns text to analyse — hook, structure, retention beats, remix angles are yours to write.",
    args: { url: "a YouTube URL or 11-character video id" },
    readOnly: true,
    outside: "a YouTube video's transcript",
    async run(a, ctx) {
      const { youtubeVideoId } = await import("@/lib/assistant/context");
      const id = youtubeVideoId(str(a.url, 300));
      if (!id) return "that is not a YouTube video URL";
      const indexed = await db.intelVideo.findFirst({ where: { youtubeId: id, intelChannel: { workspaceId: ctx.workspaceId } }, select: { id: true } });
      if (indexed) return TOOLS_BY_NAME.get("intel_video")!.run({ intelVideoId: indexed.id }, ctx);
      const { youtubeFor } = await import("@/lib/youtube");
      const t = (await youtubeFor(ctx.workspaceId).getTranscript(id).catch(() => null))?.trim();
      if (!t) return `video ${id} is not indexed in Intel and no captions could be read (the video has none, or YouTube refused this server). Index its channel under /intel to get stats; or ask the person what it is about.`;
      return `https://www.youtube.com/watch?v=${id} — not indexed in Intel (no stats). Transcript (${t.length.toLocaleString()} chars, first 7000):\n${t.slice(0, 7000)}`;
    },
  },
  {
    name: "read_web_page",
    description: "Read a public link the person pointed at and return its title and text (first ~6000 characters): any web page as clean text, a YouTube video's captions, a Reddit thread with its comments, a public social post (Threads, LinkedIn, Quora, Hacker News, Bluesky, Medium), a GitHub repository's README or an issue with its comments. Not for private/internal addresses.",
    args: { url: "https://… the link" },
    readOnly: true,
    outside: "a web page",
    opensUrl: (a) => str(a.url, 500) || null,
    async run(a, ctx) {
      const { readLink, reasonOf, sourceLabel } = await import("@/lib/reach");
      try {
        const { item, via } = await readLink(ctx.workspaceId, str(a.url, 500), 6000);
        const kind = item.source === "youtube" ? `YouTube captions${item.meta?.auto ? " (auto-generated)" : ""}` : item.source === "reddit" ? "Reddit thread" : item.source === "github" ? "GitHub" : item.source === "social" ? `${sourceLabel("social", item.url ?? str(a.url, 500))} post` : "page";
        return `${item.title || "(no title)"} — ${kind}, read via ${via}${item.author ? `, by ${item.author}` : ""}${item.publishedAt ? `, ${item.publishedAt}` : ""}\n\n${item.text}`;
      } catch (e) {
        return `could not read it: ${reasonOf(e)}`;
      }
    },
  },
  {
    name: "search_discussions",
    description: "What people are saying about a subject right now: Reddit threads (found through a site-restricted search — Reddit refuses anonymous reads), public social posts (Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube, Pinterest — found the same way, no login), the web, and — for technical subjects — GitHub repositories. Numbered items with links and a snippet, each tagged with where it came from; read one in full with read_web_page. X, Instagram, TikTok and Facebook can't be searched (they need a login).",
    args: { subject: "what to listen for", github: "optional: yes to include GitHub repositories", social: "optional: no to leave out social posts", perSource: "optional, default 4" },
    readOnly: true,
    outside: "web search results",
    async run(a, ctx) {
      const subject = str(a.subject, 300);
      if (!subject) return "no subject given";
      const { listen, sourceLabel } = await import("@/lib/reach");
      const r = await listen(ctx.workspaceId, subject, { perSource: num(a.perSource, 4, 8), github: /^(y|yes|true|1)$/i.test(str(a.github, 5)), social: !/^(n|no|false|0)$/i.test(str(a.social, 5)) });
      const lines = r.signals.map((s) => `${s.n}. [${sourceLabel(s.source, s.url)}] ${s.title} — ${s.url}${s.publishedAt ? ` (${s.publishedAt.slice(0, 10)})` : ""}\n   ${s.snippet.slice(0, 300)}`);
      return [lines.join("\n") || "nothing found", r.notes.length ? `Not reached: ${r.notes.join("; ")}` : ""].filter(Boolean).join("\n\n");
    },
  },
  {
    name: "list_research_sources",
    description: "Files and pages saved as research on a channel (uploads from the composer's paperclip land here): id, kind, title, words, starred, and whether a file could be read.",
    args: { channelId: "optional; the active channel when omitted", limit: "optional, default 20" },
    readOnly: true,
    async run(a, ctx) {
      const channelId = str(a.channelId, 40) || ctx.channelId || "";
      if (!channelId) return "no channel — give a channelId (list_channels)";
      const rows = await db.researchSource.findMany({ where: { channelId, channel: { workspaceId: ctx.workspaceId } }, orderBy: { createdAt: "desc" }, take: num(a.limit, 20, 50), select: { id: true, kind: true, title: true, ref: true, wordCount: true, readState: true, starred: true, createdAt: true } });
      return rows.length ? rows.map((r) => `${r.id} [${r.kind}${r.starred ? " ★" : ""}] ${r.title ?? r.ref} — ${r.readState === "reading" || r.readState === "unread" ? "still being read" : r.readState === "failed" ? "not read" : `${r.wordCount} words`}, ${when(r.createdAt)}`).join("\n") : "no research sources on this channel yet — the paperclip in the composer adds one";
    },
  },
  {
    name: "read_research_source",
    description: "The extracted text of one research source (an upload or saved page), about 8000 characters at a time. A long one says where it stopped; pass that number as `from` to read on — read as much as the question needs, and say which part you read.",
    args: { sourceId: "the research source id", from: "optional character to start from, default 0" },
    readOnly: true,
    outside: "a research source (an upload or a saved page)",
    async run(a, ctx) {
      const r = await db.researchSource.findFirst({ where: { id: str(a.sourceId, 40), channel: { workspaceId: ctx.workspaceId } }, select: { title: true, kind: true, content: true, wordCount: true, readState: true, readNote: true } });
      if (!r) return "no such research source";
      const head = `${r.title ?? "(untitled)"} [${r.kind}] — ${r.wordCount} words`;
      if (r.readState === "reading" || r.readState === "unread") return `${head}\n\nIt's still being read — try again in a minute; don't describe it until then.`;
      if (!r.content) return `${head}\n\n${r.readNote ?? "(no text was extracted)"} Don't describe its contents.`;
      const from = Math.min(Math.max(0, Math.floor(Number(a.from) || 0)), r.content.length);
      const to = Math.min(from + 8000, r.content.length);
      const where = from > 0 || to < r.content.length ? `\nCharacters ${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")} of ${r.content.length.toLocaleString("en-US")}.${to < r.content.length ? ` To read on, call this again with from=${to}.` : " That's the end."}` : "";
      return `${head}${r.readNote ? `\nNote: ${r.readNote}` : ""}${where}\n\n${r.content.slice(from, to)}`;
    },
  },
  {
    name: "start_script",
    description: "'Turn this into a script': create a video script on the canvas from the conversation, with your synthesis as its opening brief. Lands at /scripts/<id> (Plan → Outline → Script). Nothing is published.",
    args: { title: "a working title", brief: "your synthesis of the conversation so far — the angle, the hook, the beats, the sources (this seeds the canvas chat)", channelId: "optional; the active channel when omitted" },
    async run(a, ctx) {
      const channelId = str(a.channelId, 40) || ctx.channelId || "";
      const ch = channelId ? await db.channel.findFirst({ where: { id: channelId, workspaceId: ctx.workspaceId } }) : null;
      if (!ch) return "refused: a script needs a channel — list_channels, or the person can pick one in the top bar";
      const limit = await softLimitProblem("script", ctx.workspaceId, ctx.userId);
      if (limit) return `refused: ${limit}`;
      const title = str(a.title, 120) || "Untitled script";
      const brief = str(a.brief, 6000);
      const script = await db.script.create({ data: { channelId: ch.id, authorId: ctx.userId, title, workflow: "canvas", language: ch.defaultLanguage, templateId: ch.defaultTemplateId, model: ch.defaultModel } });
      await db.chat.create({ data: { channelId: ch.id, userId: ctx.userId, type: "canvas", scriptId: script.id, title, messages: { create: { role: "assistant", content: `Started from a conversation with the assistant.\n\n${brief || "(no brief)"}\n\nWhen you're ready, answer the planning questions under Plan and generate an outline.` } } } });
      return `script ${script.id} "${title}" created on ${ch.name}'s canvas with the brief as its opening note — /scripts/${script.id}`;
    },
  },
];

export const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** What outside text a tool's result brought in, in plain words — null when none (E-ENG-02). */
export function outsideIn(name: string, output: string): string | null {
  const o = TOOLS_BY_NAME.get(name)?.outside;
  return typeof o === "function" ? o(output) : o ?? null;
}

/** The hosts of every http(s) link in `text`, lower-case and without "www." — the ones a person gave. */
export function hostsIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s<>()"']+/gi)) {
    const h = hostOf(m[0]);
    if (h) out.add(h);
  }
  return out;
}

export function hostOf(url: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/**
 * What a VIEWER's assistant may call (E-ENG-15): reads of what is already in
 * the app, so a viewer can ask "what's going on?". Not the read tools that
 * spend outside credits (web search, page and YouTube fetches, competitor
 * research, the YouTube audit) or show settings and keys — those stay an
 * editor's. A tool here must ALSO be `readOnly`; `toolAllowedFor` checks both.
 */
export const VIEWER_TOOLS: ReadonlySet<string> = new Set([
  "next_steps", "pipeline_status", "inbox_items", "app_guide",
  "list_ideas", "list_video_ideas", "list_articles", "article_checks", "list_social_posts", "list_keywords",
  "list_topics", "topic_summary", "list_channels", "list_outliers",
  "results_summary", "customer_profile", "list_reports", "best_time", "list_research_sources", "read_research_source",
]);

/** Whether `role` may call `tool` at all — offered to the model, proposed, or run. */
export function toolAllowedFor(tool: Tool, role: string): boolean {
  return role !== "VIEWER" || (tool.readOnly === true && VIEWER_TOOLS.has(tool.name));
}

/** Tools say what went wrong in words; these openings are the ones that mean nothing was done. */
export const NOT_DONE = /^(?:refused|error|unknown tool|not drafted|not applied|not added|no such|nothing to set)\b/i;

/**
 * Execute one tool for the assistant. Role-gated, audited, and errors are
 * returned as text (the model reads them) rather than thrown.
 */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
  opts: { confirmed?: boolean } = {},
): Promise<{ ok: boolean; output: string; undo?: import("@/lib/assistant/undo").StepUndo }> {
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) return { ok: false, output: `unknown tool "${name}" — use one of: ${TOOLS.map((t) => t.name).join(", ")}` };
  if (tool.minRole === "ADMIN" && ctx.role !== "ADMIN") return { ok: false, output: "refused: only an admin can do this" };
  if (!toolAllowedFor(tool, ctx.role)) return { ok: false, output: "refused: a viewer's assistant only looks things up — an editor can do this" };
  if (!opts.confirmed && (await confirmReason(tool, args, ctx)) !== null) return { ok: false, output: "refused: this needs the person's confirmation first" };
  if (!tool.readOnly) {
    // Paused: refuse anything that adds work, allow what calms things down
    // (unscheduling, switching autonomy or a function off, the pause itself) —
    // refusing those while paused was backwards (audit ENG-24).
    const { isGloballyPaused } = await import("@/lib/governance");
    if (await isGloballyPaused(ctx.workspaceId) && !tool.deescalates?.(args)) return { ok: false, output: "refused: the workspace is globally paused (Settings → Automation) — only calming actions run (unschedule, switch autonomy or a function off, reject an idea, resume)" };
  }
  // What an AI app did is its own line in the Audit log, under the token it came with — never among Elsie's runs.
  const record = (meta: Record<string, unknown>) => writeAudit(ctx.agent
    ? { workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "mcp.tool_run", entityType: "api_token", entityId: ctx.agent.tokenId, meta: { tool: name, args, ...meta, token: ctx.agent.tokenName } }
    : { workspaceId: ctx.workspaceId, actorId: ctx.userId, action: "assistant.tool_run", entityType: "assistant", entityId: ctx.threadId ?? null, meta: { tool: name, args, ...meta, threadId: ctx.threadId ?? null } });
  try {
    // A write with an undoer is read before and after, so its step can offer Undo (E-ENG-09).
    const { withUndo } = await import("@/lib/assistant/undo");
    const result = await withUndo(name, args, ctx, async () => ({ ok: true, output: await tool.run(args, ctx) }));
    // An AI app's refused change is on record as refused: an admin reading the log wasn't in the conversation.
    if (!tool.readOnly) await record({ ok: !ctx.agent || !NOT_DONE.test(result.output) });
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!tool.readOnly) await record({ ok: false, error: msg.slice(0, 200) });
    return { ok: false, output: `error: ${msg.slice(0, 300)}` };
  }
}
