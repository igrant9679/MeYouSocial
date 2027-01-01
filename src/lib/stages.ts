/**
 * The stages (One-Loop redesign) and which page belongs to which. Shared by
 * the rail (which stage to light), the persistent stage strip (which tabs to
 * show and which is current) and the stage pages themselves. Plain data and
 * regexes — safe to import from client components.
 *
 * `/brand` and `/setup` are not loop stages but get a strip the same way:
 * Brand because the tone-and-motifs and organisation pages under /blog/ used
 * to strand people on a Blog tab bar, Settings because its four questions
 * (One-Loop step 5) are tabs of one page.
 */

export type StageTab = {
  href: string;
  label: string;
  /** Extra path prefixes that also count as this tab (e.g. a script editor). */
  also?: string[];
  /**
   * The group this page sits under on the strip's first row (2026-11-17, the
   * owner's "Yes, regroup tabs"). Pages of one group must be listed together.
   * The page keeps its own name and URL — "Settings → Keys" is still Keys, it
   * just sits under "AI & keys" — so nothing that links or refers to a page by
   * name changed. Fold a tab list with stageEntries(); never render `group`
   * by hand.
   */
  group?: string;
  /**
   * Kept under the strip's "More" menu at every width above a phone
   * (2026-12-05, the owner's "I love the new design. Roll it out throughout
   * the app"): a page people open now and then, so the row holds the pages
   * they open daily. On a phone the row scrolls sideways and every page is in
   * it. The page you are on is always shown in the row, lit. Not with `group`.
   */
  more?: boolean;
};

export type StageCtx = {
  channelId: string | null;
  studio: boolean;
  /** Settings shows the operator pages as tabs only to a workspace ADMIN. */
  admin: boolean;
  /** Creating/switching workspaces is the platform operator's, not an admin's. */
  operator: boolean;
};

export type StageDef = {
  href: string;
  label: string;
  /** Tabs may depend on the active channel (null when the workspace has none) and on whether the video studio is shown. */
  tabs: (ctx: StageCtx) => StageTab[];
};

// ⚠ "/review" left this list on 2026-09-20 (audit B1.1): its overview was the
// Inbox, card for card, and its two real tabs belong to Publish. /review still
// resolves — it redirects to /inbox.
//
// ⚠ NAMED BY FORMAT since 2026-11-19 (the owner's "Name by format"): the step
// names Drafts / Publish / Distribute each served ONE format in practice —
// Drafts and Publish were articles, Distribute was social posts, and social
// drafts sat under Distribute, not Drafts — so the rail now says what each
// stage is for: Articles, Social posts, Video. The addresses stayed: Articles
// is /publish, Social posts is /distribute; Video got its own overview,
// /studio; /drafts redirects to Articles. Research, Ideas and Measure stay
// shared by every format. Never name a stage after a step again.
export const STAGE_HREFS = ["/research", "/ideas", "/publish", "/distribute", "/studio", "/measure", "/brand", "/setup"] as const;

export const STAGES: Record<(typeof STAGE_HREFS)[number], StageDef> = {
  "/research": {
    href: "/research",
    label: "Research",
    tabs: ({ channelId }) => [
      { href: "/intel", label: "Intel" },
      { href: "/intel/bookmarks", label: "Bookmarks" },
      ...(channelId ? [{ href: `/channels/${channelId}/competitors`, label: "Competitors", also: ["/channels/*/competitors"] }] : []),
      // Deep research (2026-12-05, the "Deep research" mock-up): the channel's research page had no tab of its
      // own and lit Competitors. The page and its address are unchanged; it is also still a channel sub-tab.
      ...(channelId ? [{ href: `/channels/${channelId}/research`, label: "Deep research", also: ["/channels/*/research"] }] : []),
      // The Chat tab retired 2026-09-09 — the assistant (Ask, on every page) is the research conversation now.
    ],
  },
  "/ideas": {
    href: "/ideas",
    label: "Ideas",
    // Topics moved here from Brand on 2026-09-21 ("Topics as the spine"): a
    // tab, not a rail entry, four days after the audit took the rail from
    // fourteen entries to twelve. The per-Topic page is under it.
    // Review (2026-12-05, the owner's "Ideas review"): the Discovered ideas one
    // at a time. First, beside Overview — it is the board's other face, and the
    // board's "Review N discovered" button opens it in the board's filters.
    tabs: () => [
      { href: "/ideas/review", label: "Review" },
      { href: "/ideas/topics", label: "Topics" },
      { href: "/blog/keywords", label: "Keywords" },
      { href: "/blog/experts", label: "Experts" },
    ],
  },
  // ARTICLES (was two stages, Drafts and Publish, until 2026-11-19): an
  // article's whole life — the board where it is written, the audit and the
  // website it goes to, its calendar. The overview at /publish lists what is
  // being written, what waits to go out and what went live.
  "/publish": {
    href: "/publish",
    label: "Articles",
    tabs: () => [
      // One tab, not two: /blog and /blog/board were the same four columns
      // under two names (audit B1.2). The board/list toggle lives on the page.
      // "All articles", not "Articles": that is the stage's own name.
      { href: "/blog", label: "All articles", also: ["/blog/board"] },
      // Audit came here from the retired Review stage: it gates what goes out.
      { href: "/blog/audit", label: "Audit" },
      { href: "/website", label: "Website" },
      // "Calendar" inside Articles (it was "Article calendar" under Publish for
      // one day, and "Blog calendar" before). Social posts has its own Calendar,
      // which shows articles too; Ctrl+K tells them apart by stage.
      { href: "/blog/calendar", label: "Calendar" },
    ],
  },
  // SOCIAL POSTS (was "Distribute" until 2026-11-19 — everything about a post,
  // writing it included, was already here).
  "/distribute": {
    href: "/distribute",
    label: "Social posts",
    // Queue / Sent / Drafts joined 2026-10-17 (Socialmonials parity): the
    // same posts as the Calendar, as searchable lists with filters.
    //
    // ONE ROW since 2026-12-05 (the owner's "I love the new design. Roll it
    // out throughout the app", after the Compose mock-up): the pages a person
    // opens daily stand in the row by their own names — Compose, the three
    // lists, Approvals, Calendar, Engage, Media — and the three opened now and
    // then (Captions, Evergreen, RSS) sit under More. It was five entries with
    // a second row inside three of them (2026-11-17); Queue was two clicks
    // away. Settings and Measure keep their groups.
    // "Drafts" again since 2026-11-19: it was "Post drafts" while Drafts was a
    // stage on the rail.
    tabs: () => [
      { href: "/social/compose", label: "Compose" },
      { href: "/social/queue", label: "Queue" },
      { href: "/social/sent", label: "Sent" },
      { href: "/social/drafts", label: "Drafts" },
      // Posts held for an admin's yes — here since 2026-11-18, from the old Publish stage.
      // With Engage it is the strip's red count, and a person asked to approve
      // should see where in one look.
      { href: "/social/approvals", label: "Approvals" },
      { href: "/social/calendar", label: "Calendar" },
      { href: "/social/engage", label: "Engage" },
      { href: "/social/media", label: "Media" },
      // Caption Studio (2026-10-17): the team's caption scenarios, run here.
      { href: "/social/captions", label: "Captions", more: true },
      // The posts set to recycle, with their controls (E-SOC-15).
      { href: "/social/evergreen", label: "Evergreen", more: true },
      { href: "/social/rss", label: "RSS", more: true },
      // The newest live posts for the company's own people to pass on (2027-01-01).
      { href: "/social/team", label: "Team sharing", more: true },
    ],
  },
  // VIDEO (2026-11-19, the owner's "Name by format"): the studio's pages were
  // tabs of Drafts. The stage shows on the rail only when the studio does (a
  // YouTube channel exists and the switch under Settings is on — lib/studio.ts);
  // its overview, /studio, says how to turn it on when it is off.
  "/studio": {
    href: "/studio",
    label: "Video",
    tabs: ({ channelId, studio }) =>
      studio
        ? [
            { href: channelId ? `/channels/${channelId}/scripts` : "/scripts", label: "Scripts", also: ["/scripts", "/chat", "/channels/*/scripts"] },
            { href: "/thumbnails", label: "Thumbnails" },
            // "Renders", not "Videos": the stage is Video, and this page is the renders.
            { href: "/videos", label: "Renders" },
            // PRODUCTION IS A GROUP (2026-12-10, the "Video's tabs" mock-ups): its nine pages are the strip's second
            // row, where they had their own tab bar under the page's head (ProductionSubNav, gone). Board keeps
            // /production and lights for a project's own page too.
            { href: "/production", label: "Board", group: "Production", also: ["/production/projects"] },
            { href: "/production/writers-room", label: "Writer's Room", group: "Production" },
            { href: "/production/film-queue", label: "Film Queue", group: "Production" },
            { href: "/production/edit-bay", label: "Edit Bay", group: "Production" },
            { href: "/production/calendar", label: "Calendar", group: "Production" },
            { href: "/production/tasks", label: "Tasks", group: "Production" },
            { href: "/production/assets", label: "Assets", group: "Production" },
            { href: "/production/swipes", label: "Swipes", group: "Production" },
            { href: "/production/wiki", label: "Wiki", group: "Production" },
          ]
        : [],
  },
  "/measure": {
    href: "/measure",
    label: "Measure",
    //
    // Grouped 2026-11-17, in the order a reader narrows down: every format at
    // once (the stage's own page with Reports and Insights — the one group
    // that holds the stage's Overview, see stageEntries), then each format,
    // then by Topic. ⚠ "By Topic", not "Topics": Topics is the Ideas tab where
    // Topics are kept; this one is what each of them earned.
    tabs: () => [
      { href: "/measure", label: "Summary", group: "Overview" },
      { href: "/reports", label: "Reports", group: "Overview" },
      { href: "/insights", label: "Insights", group: "Overview" },
      { href: "/blog/analytics", label: "Article analytics", group: "Articles" },
      { href: "/blog/report", label: "Article report", group: "Articles" },
      { href: "/social/performance", label: "Social performance" },
      { href: "/youtube", label: "YouTube audit" },
      // The website read the way a search engine reads it (2026-12-01, the owner's "Build site audit").
      { href: "/measure/site-audit", label: "Site audit" },
      // Whether AI assistants name the company when a buyer asks (2027-01-01).
      { href: "/measure/ai-answers", label: "AI answers" },
      // What each Topic earned, per format — the spine's far end (2026-09-21).
      { href: "/measure/topics", label: "By Topic" },
    ],
  },
  "/brand": {
    href: "/brand",
    label: "Brand",
    tabs: () => [
      { href: "/blog/brand", label: "Tone & motifs" },
      // What customers say in their own words, for the writers to quote (2027-01-01).
      { href: "/brand/stories", label: "Customer stories" },
    ],
  },
  "/setup": {
    href: "/setup",
    label: "Settings",
    // ⚠ There used to be TWO settings surfaces with two rail entries and two
    // tab strips: Settings (4 tabs) and "Publish Admin" (10), with People
    // duplicated between them and "Connections" naming a different page in
    // each (audit B1.3/B1.4). The admin pages keep their /admin/* URLs — some
    // thirty actions redirect to them — only the NAVIGATION moved here.
    //
    // ⚠ `admin` is the ONLY thing stopping an EDITOR or VIEWER being shown
    // five tabs that all bounce to /forbidden: /setup itself is
    // requireMembership, not requireRole.
    //
    // Deliberately NOT a tab: /admin/connections (the Zernio/Unipile connect
    // machinery) — /setup/connections is the read-only "what's missing" list
    // and every row links to the page that fixes it, so it stays one entry
    // rather than two called the same thing. `also` keeps it lit there.
    // /admin/limits rides Usage, and /admin/channels has the Channels rail
    // entry of its own.
    // People is admin-only too (setup/people is requireRole("ADMIN")) — it was
    // the one tab here that bounced editors and viewers (SHL-07).
    //
    // Grouped 2026-11-17: an admin's thirteen tabs (an operator's sixteen)
    // became five groups, by the question each page answers — who (People &
    // access), what goes out and where (Publishing), what the AI runs on and
    // costs (AI & keys), this workspace's own plumbing (Workspace), and the
    // platform's (Operator). An editor or viewer is left with Roles and
    // Publishing; a group with one page left is shown as that page.
    tabs: ({ admin, operator }) => [
      ...(admin ? [{ href: "/setup/people", label: "People", group: "People & access" }] : []),
      // People without an account: one page each, for approvals and reports (2026-12-27).
      ...(admin ? [{ href: "/setup/clients", label: "Clients", group: "People & access" }] : []),
      // What each role can do (E-SEC-17) — for everyone.
      { href: "/setup/roles", label: "Roles", group: "People & access" },
      ...(admin
        ? [
            { href: "/admin/api-tokens", label: "API tokens", group: "People & access" },
            { href: "/admin/audit-log", label: "Audit log", group: "People & access" },
          ]
        : []),
      { href: "/setup/automation", label: "Automation", group: "Publishing" },
      { href: "/setup/schedule", label: "Schedule", group: "Publishing" },
      { href: "/setup/connections", label: "Connections", also: ["/admin/connections"], group: "Publishing" },
      ...(admin
        ? [
            { href: "/admin/api-keys", label: "Keys", group: "AI & keys" },
            { href: "/admin/usage", label: "Usage", also: ["/admin/limits"], group: "AI & keys" },
            { href: "/admin/settings", label: "Workspace", group: "Workspace" },
            { href: "/admin/email", label: "Email", group: "Workspace" },
            // Notices in a Slack channel or a Telegram chat (roadmap step 2b, 2026-12-17).
            { href: "/admin/notices", label: "Slack & Telegram", group: "Workspace" },
            // Signed calls to Zapier, Make or a client's own system (roadmap step 5, 2026-12-26).
            { href: "/admin/other-tools", label: "Other tools", group: "Workspace" },
            { href: "/admin/analytics", label: "Analytics", group: "Workspace" },
            // The background queue: retry, cancel, what gave up (E-ENG-17).
            { href: "/admin/jobs", label: "Jobs", group: "Workspace" },
          ]
        : []),
      // The operator's pages; the unclaimed-accounts queue (E-SEC-15) rides Workspaces.
      ...(operator
        ? [
            { href: "/admin/workspaces", label: "Workspaces", also: ["/admin/unclaimed"], group: "Operator" },
            { href: "/admin/incident", label: "Incident", group: "Operator" },
            { href: "/admin/keyring", label: "Keyring", group: "Operator" },
            { href: "/admin/file-owners", label: "File owners", group: "Operator" },
            // Free trials and meyousocial.com memberships — the two ways a workspace signs up (2026-11-26).
            { href: "/admin/signups", label: "Sign-ups", group: "Operator" },
          ]
        : []),
    ],
  },
};

/**
 * One entry of the strip's first row: a group under its own name, or a page
 * that stands alone.
 */
export type StageEntry = {
  /** Stable: the group's name, or the page's href when it stands alone. */
  key: string;
  label: string;
  /** Where a click goes — the first page under it that this person can open. */
  href: string;
  /** The pages under it; exactly one when it stands alone. */
  tabs: StageTab[];
  /** True when it shows as a group: two pages or more under one name. */
  group: boolean;
  /** True when it holds the stage's own page — it is then the strip's Overview. */
  home: boolean;
  /** True when it sits under the strip's More menu (StageTab.more) — a page standing alone, never a group. */
  more: boolean;
};

/**
 * Folds a stage's tabs into the strip's first row. Pass the tabs ALREADY
 * filtered to what the person can open: a group left with one page is shown
 * as that page (an editor's "People & access" is just Roles), and a group's
 * link goes to its first page that is left.
 *
 * ⚠ At most one group may hold the stage's own page (Measure's "Overview").
 * It replaces the strip's plain Overview link, keeps the name Overview even
 * when one page is left in it, and its link is the stage's own page.
 */
export function stageEntries(tabs: StageTab[], stageHref: string): StageEntry[] {
  const out: StageEntry[] = [];
  const byGroup = new Map<string, StageEntry>();
  for (const t of tabs) {
    const g = t.group ? byGroup.get(t.group) : undefined;
    if (g) { g.tabs.push(t); continue; }
    const e: StageEntry = { key: t.group ?? t.href, label: t.group ?? t.label, href: t.href, tabs: [t], group: !!t.group, home: false, more: !t.group && !!t.more };
    out.push(e);
    if (t.group) byGroup.set(t.group, e);
  }
  for (const e of out) {
    e.home = e.tabs.some((t) => t.href === stageHref);
    if (e.home) { e.href = stageHref; e.label = "Overview"; }
    if (e.tabs.length === 1) { e.group = false; if (!e.home) e.label = e.tabs[0].label; }
  }
  return out;
}

/** Which stage a page belongs to — the stage's own href included. */
export function stageFor(pathname: string): (typeof STAGE_HREFS)[number] | null {
  const p = pathname;
  for (const h of STAGE_HREFS) if (p === h || p.startsWith(h + "/")) return h;
  // Every operator page is a Settings tab now (audit B1.4). Placed before the
  // other clauses for clarity; /admin is not a STAGE_HREF, so no collision.
  if (/^\/admin(\/|$)/.test(p)) return "/setup";
  if (/^\/blog\/(brand|organization)(\/|$)/.test(p)) return "/brand";
  if (/^\/intel(\/|$)/.test(p) || /^\/channels\/[^/]+\/(competitors|research)(\/|$)/.test(p)) return "/research";
  if (/^\/blog\/(keywords|experts)(\/|$)/.test(p) || /^\/channels\/[^/]+\/ideas(\/|$)/.test(p)) return "/ideas";
  // /social/approvals is Distribute's since 2026-11-18 — it falls to the /social rule below with the other post pages.
  if (/^\/website(\/|$)/.test(p)) return "/publish";
  if (/^\/(reports|insights|youtube)(\/|$)/.test(p) || /^\/blog\/(analytics|report)(\/|$)/.test(p) || /^\/social\/performance(\/|$)/.test(p)) return "/measure";
  if (/^\/social(\/|$)/.test(p)) return "/distribute";
  // /chat/<id> is a script's chat since 2026-09-09 (the Research chats went into Elsie).
  if (/^\/(scripts|chat|thumbnails|videos|production)(\/|$)/.test(p) || /^\/channels\/[^/]+\/scripts(\/|$)/.test(p)) return "/studio";
  // Every other /blog page is an article's — its board, its editor, its audit and calendar.
  if (/^\/blog(\/|$)/.test(p)) return "/publish";
  return null;
}

function prefixMatches(pathname: string, prefix: string): number {
  // "*" in a prefix stands for one path segment (a channel id).
  const re = new RegExp("^" + prefix.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+") + "(/|$)");
  return re.test(pathname) ? prefix.length : 0;
}

/** The current tab: the longest matching prefix wins, so /blog/board beats /blog. */
export function currentTab(pathname: string, tabs: StageTab[]): StageTab | null {
  let best: StageTab | null = null;
  let bestLen = 0;
  for (const t of tabs) {
    const candidates = [t.href.split("?")[0], ...(t.also ?? [])];
    for (const c of candidates) {
      const n = prefixMatches(pathname, c);
      if (n > bestLen) { best = t; bestLen = n; }
    }
  }
  return best;
}
