import { STAGES, STAGE_HREFS, stageEntries, type StageCtx, type StageTab } from "@/lib/stages";
import { RAIL } from "@/lib/nav";

/**
 * The words the help, the guide and the assistant use for the app's map,
 * BUILT from the rail (lib/nav.ts) and the stages (lib/stages.ts) — E-SHL-12.
 *
 * They used to be written out by hand in three places (the assistant's app
 * map, its "the app, page by page" topic, the Help FAQ about the rail) and had
 * drifted: Topics and Evergreen were tabs the assistant had never heard of.
 * Now a tab added to a stage appears everywhere at once; the only hand-written
 * part is STAGE_NOTES — what a stage's tabs can't say for themselves.
 *
 * Since the tabs were grouped (2026-11-17) the words say the groups as the
 * strip shows them: a group is its name with its pages in square brackets —
 * "Overview [Summary, Reports, Insights]" — and a page that stands alone is
 * just its name. The pages under a strip's More menu (Social posts, since
 * 2026-12-05) are said the same way: "More [Captions, Evergreen, RSS]".
 */

type StageHref = (typeof STAGE_HREFS)[number];

/** The loop itself: the stages work moves through, in order (Brand and Settings are setup, not loop). */
export const LOOP_STAGES = STAGE_HREFS.filter((h) => h !== "/brand" && h !== "/setup");

const ctx = (over: Partial<StageCtx>): StageCtx => ({ channelId: "<id>", studio: false, admin: false, operator: false, ...over });
const tabsFor = (href: StageHref, c: StageCtx) => STAGES[href].tabs(c);
const extra = (more: StageTab[], than: StageTab[]) => more.filter((t) => !than.some((b) => b.href === t.href));

/**
 * A tab list as the strip's first row shows it: "Overview [Summary, Reports,
 * Insights], Articles [Article analytics, Article report], Social performance".
 * The help guide passes " · " to match its other lists.
 */
export function stripPhrase(tabs: StageTab[], stageHref: string, sep = ", "): string {
  const entries = stageEntries(tabs, stageHref);
  const row = entries.filter((e) => !e.more).map((e) => (e.group ? `${e.label} [${e.tabs.map((t) => t.label).join(", ")}]` : e.label));
  // The pages under the strip's More menu (StageTab.more), said the way a group is.
  const more = entries.filter((e) => e.more).map((e) => e.label);
  return [...row, ...(more.length ? [`More [${more.join(", ")}]`] : [])].join(sep);
}

/** What a stage's tabs don't say for themselves. Keep each to one clause. */
export const STAGE_NOTES: Partial<Record<StageHref, string>> = {
  "/ideas": "the Overview is one board for article, video and social ideas in each Topic's lane, columns Discovered/Approved/Drafted/Rejected",
  "/publish": "the Overview lists what is being written, what waits to go out and what went live; All articles is one page with a Board/List toggle; Download HTML and Mark as published when there is no WordPress",
  "/distribute": "Compose is where a post is written, message first; Queue, Sent, Drafts and Evergreen are one list of posts under four filters; Approvals is the posts held for an admin's yes; Calendar puts posts and articles on one grid (Show: All), or shows posts alone, or the articles' publishing month",
  "/studio": "shown only while the video studio is on (a YouTube channel exists and the switch under Settings is on); the Overview lists the scripts in draft, each with one next step, and renders running",
  "/measure": "Overview is every format at once, with Summary being the Measure page itself; By Topic is what each Topic earned; the YouTube audit is the own-channel audit from the YouTube Analytics API",
  "/setup": "the model each kind of job runs on is on Workspace; People is roles, invitations and require-approval; Automation is full autonomy, the pause, the weekly article target, the publish day, SEO on drafts, social auto-dials and function modes; Schedule is slots, time zone, best time, UTM and campaigns; Connections is what is connected and what is missing",
};

/** "Articles (All articles, Audit, Website, Calendar)"; "Video (with the video studio on: Scripts, Thumbnails, Renders, Production)" */
export function stageTabsPhrase(href: StageHref): string {
  const base = tabsFor(href, ctx({}));
  const studio = extra(tabsFor(href, ctx({ studio: true })), base);
  const admin = extra(tabsFor(href, ctx({ admin: true })), base);
  const operator = extra(tabsFor(href, ctx({ admin: true, operator: true })), [...base, ...admin]);
  const parts = [
    stripPhrase(base, href),
    // Video has no tabs but the studio's, so "also" would follow nothing there.
    studio.length ? `with the video studio on, ${base.length ? "also " : ""}${stripPhrase(studio, href)}` : "",
    admin.length ? `admins also see ${stripPhrase(admin, href)}` : "",
    operator.length ? `the platform operator also sees ${stripPhrase(operator, href)}` : "",
  ].filter(Boolean);
  return `${STAGES[href].label}${parts.length ? ` (${parts.join("; ")})` : ""}`;
}

/** Every stage with its tabs and its note: "Research (Intel, Bookmarks, Competitors) · Ideas (…) — the Overview is …". */
export function stagesAndTabs(): string {
  return STAGE_HREFS.map((h) => `${stageTabsPhrase(h)}${STAGE_NOTES[h] ? ` — ${STAGE_NOTES[h]}` : ""}`).join(" · ");
}

/** Where each stage's tabs live: "Research → /intel, /intel/bookmarks, /channels/<id>/competitors". */
export function stageUrls(): string {
  return STAGE_HREFS.map((h) => {
    const base = STAGES[h].tabs(ctx({})).filter((t) => t.href !== h);
    const all = STAGES[h].tabs(ctx({ studio: true, admin: true })).filter((t) => t.href !== h);
    const studio = all.filter((t) => !base.some((b) => b.href === t.href));
    return `${STAGES[h].label} → ${h}${base.length ? `, ${base.map((t) => t.href).join(", ")}` : ""}${studio.length ? ` (and ${studio.map((t) => t.href).join(", ")} when shown)` : ""}`;
  }).join(". ");
}

/**
 * "Research → Ideas → Articles / Social posts / Video → Measure" — since
 * 2026-11-19 the middle stages are FORMATS side by side, not steps in a row:
 * Research and Ideas feed all three, and Measure reads all three.
 */
const FORMAT_STAGES: StageHref[] = ["/publish", "/distribute", "/studio"];
export function loopSentence(): string {
  const front = LOOP_STAGES.filter((h) => !FORMAT_STAGES.includes(h) && h !== "/measure").map((h) => STAGES[h].label);
  return [...front, FORMAT_STAGES.map((h) => STAGES[h].label).join(" / "), STAGES["/measure"].label].join(" → ");
}

/** The rail, top to bottom, with each group named once: "Inbox · Assistant · … · Setup (Settings, Channels, Brand) · Help". */
export function railSentence(opts: { bold?: boolean } = {}): string {
  const b = (s: string) => (opts.bold ? `**${s}**` : s);
  const out: string[] = [];
  for (let i = 0; i < RAIL.length; i++) {
    const n = RAIL[i];
    if (!n.group) { out.push(b(n.label)); continue; }
    if (RAIL[i - 1]?.group === n.group) continue;
    const members = RAIL.filter((m) => m.group === n.group);
    out.push(`${b(n.group)} (${members.map((m) => b(m.label)).join(", ")}${members.every((m) => m.adminOnly) ? " — admins only" : ""})`);
  }
  return out.join(" · ");
}
