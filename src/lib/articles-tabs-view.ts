/**
 * Articles' last three tabs as one screen each (2026-12-10, the "Articles'
 * tabs" mock-ups, the owner's "Articles' three tabs"): the decisions the
 * Audit, Website and Calendar pages make, kept pure so `npm run
 * eval:articles-tabs` can check them without a database.
 *
 * ⚠ A redesign moves functions, it never adds or removes one. `auditControls`,
 * `websiteControls` and `calendarControls` are the OLD pages' buttons under the
 * OLD conditions — the eval checks them against those conditions written out
 * separately, over every role and state.
 */

import type { Role } from "@prisma/client";

const RANK: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 } as Record<Role, number>;
const atLeast = (role: Role, min: Role) => (RANK[role] ?? 0) >= RANK[min];

// ── Audit ────────────────────────────────────────────────────────────────────

export type Recommendation = "rewrite" | "merge" | "retire" | "keep";
export type AuditStatus = "open" | "dismissed" | "actioned";
export type AuditShow = "todo" | Recommendation | "aside";
export const AUDIT_SHOWS: AuditShow[] = ["todo", "rewrite", "merge", "retire", "keep", "aside"];

export type AuditRow = { id: string; title: string; recommendation: string; status: string; slopScore: number | null };
export type AuditState = { show: AuditShow; q: string; open: string | null };

const isShow = (v: unknown): v is AuditShow => typeof v === "string" && (AUDIT_SHOWS as string[]).includes(v);
const ID = /^[a-z0-9]{8,40}$/i;

/** The view is the address: `show`, `q`, `open`. Anything unknown reads as the default. */
export function readAuditState(sp: Record<string, string | string[] | undefined>): AuditState {
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  const show = one("show");
  const q = (one("q") ?? "").trim().slice(0, 100);
  const open = one("open");
  return { show: isShow(show) ? show : "todo", q, open: open && ID.test(open) ? open : null };
}

export function auditHref(s: Partial<AuditState>): string {
  const p = new URLSearchParams();
  if (s.show && s.show !== "todo") p.set("show", s.show);
  if (s.q) p.set("q", s.q);
  if (s.open) p.set("open", s.open);
  const qs = p.toString();
  return qs ? `/blog/audit?${qs}` : "/blog/audit";
}

/** Where an audit action may send the reader back to: this page only, whatever else is asked. */
export function auditReturn(back: unknown): string {
  if (typeof back !== "string" || !back.startsWith("/blog/audit")) return "/blog/audit";
  const rest = back.slice("/blog/audit".length);
  if (rest && !rest.startsWith("?")) return "/blog/audit";
  if (/[\r\n\\]/.test(back)) return "/blog/audit";
  return back;
}

/** Which list a row belongs to. "To do" is every open row that asks for something. */
export function inShow(r: Pick<AuditRow, "recommendation" | "status">, show: AuditShow): boolean {
  if (show === "aside") return r.status !== "open";
  if (r.status !== "open") return false;
  return show === "todo" ? r.recommendation !== "keep" : r.recommendation === show;
}

export function auditCounts(rows: Pick<AuditRow, "recommendation" | "status">[]): Record<AuditShow, number> {
  const out = { todo: 0, rewrite: 0, merge: 0, retire: 0, keep: 0, aside: 0 } as Record<AuditShow, number>;
  for (const r of rows) for (const s of AUDIT_SHOWS) if (inShow(r, s)) out[s] += 1;
  return out;
}

export function visibleAudit<T extends AuditRow>(rows: T[], s: AuditState): T[] {
  const q = s.q.toLowerCase();
  return rows.filter((r) => inShow(r, s.show) && (!q || r.title.toLowerCase().includes(q)));
}

/** The row opened beside the list: the one asked for (it may sit in another list), else the first shown. */
export function pickAuditOpen<T extends AuditRow>(shown: T[], all: T[], open: string | null): T | null {
  return (open ? all.find((r) => r.id === open) : undefined) ?? shown[0] ?? null;
}

/** After deciding a row, the next one in the list (or the one before it); null when it was the last. */
export function nextAfter<T extends { id: string }>(shown: T[], id: string): string | null {
  const i = shown.findIndex((r) => r.id === id);
  if (i < 0) return shown[0]?.id ?? null;
  return shown[i + 1]?.id ?? shown[i - 1]?.id ?? null;
}

export const SHOW_LABEL: Record<AuditShow, string> = {
  todo: "Needs doing", rewrite: "Rewrite", merge: "Merge", retire: "Retire", keep: "Fine as is", aside: "Done or set aside",
};
export const REC_LABEL: Record<Recommendation, string> = { rewrite: "Rewrite", merge: "Merge", retire: "Retire", keep: "Fine" };
export const recLabel = (r: string) => REC_LABEL[r as Recommendation] ?? r;

/** The old row's buttons: an editor sends an open finding (not "keep") to the idea board, dismisses an open one, reopens a closed one. */
export function auditControls(role: Role, r: Pick<AuditRow, "recommendation" | "status">): { idea: string | null; aside: boolean; reopen: boolean } {
  const editor = atLeast(role, "EDITOR" as Role);
  const open = r.status === "open";
  return {
    idea: editor && open && r.recommendation !== "keep" ? ideaLabel(r.recommendation) : null,
    aside: editor && open,
    reopen: editor && !open,
  };
}

export function ideaLabel(rec: string): string {
  return rec === "merge" ? "Make a merge idea" : rec === "retire" ? "Make a retire idea" : "Make a rewrite idea";
}

export function statusLabel(status: string): string | null {
  return status === "actioned" ? "Made an idea" : status === "dismissed" ? "Set aside" : null;
}

/** The head's ONE button. Nothing to read → connect a site (the old empty state's button); else an editor runs it. */
export function auditHeadButton(o: { role: Role; canRead: boolean; hasRows: boolean }): { kind: "connect" | "run"; label: string } | null {
  if (!o.canRead) return { kind: "connect", label: "Connect a website" };
  if (!atLeast(o.role, "EDITOR" as Role)) return null;
  return { kind: "run", label: o.hasRows ? "Run it again" : "Run the audit" };
}

/** Clearing the results was an admin's, and only with results. */
export const canClearAudit = (role: Role, rows: number) => atLeast(role, "ADMIN" as Role) && rows > 0;

// ── Website ──────────────────────────────────────────────────────────────────

export type WebsiteGroup = "connection" | "landing" | "links" | "pages" | "export";
export const WEBSITE_GROUPS: WebsiteGroup[] = ["connection", "landing", "links", "pages", "export"];
export const GROUP_NAME: Record<WebsiteGroup, string> = {
  connection: "Connection", landing: "How articles land", links: "Internal links", pages: "Site pages", export: "Download as HTML",
};

/** `?open=` names one group. The old anchors still open theirs: `#internal-links` came with a link from an article. */
export function readWebsiteOpen(sp: Record<string, string | string[] | undefined>): WebsiteGroup | null {
  const v = Array.isArray(sp.open) ? sp.open[0] : sp.open;
  return (WEBSITE_GROUPS as string[]).includes(v ?? "") ? (v as WebsiteGroup) : null;
}

export function websiteHref(open: WebsiteGroup | null): string {
  return open ? `/website?open=${open}` : "/website";
}

/**
 * A group shows only with a connection when it was shown only with one:
 * "How articles land" was the publishing form under `{conn && …}`.
 */
export function groupsShown(hasConn: boolean): WebsiteGroup[] {
  return WEBSITE_GROUPS.filter((g) => g !== "landing" || hasConn);
}

/**
 * The old page's controls under their old conditions. Admin: connect, disconnect
 * (with a connection), test (with one), the publishing form's fields and Save.
 * Editor: read links from WordPress (with a connection), add, remove and import
 * site pages. Everyone: download an export.
 */
export function websiteControls(role: Role, hasConn: boolean) {
  const admin = atLeast(role, "ADMIN" as Role);
  const editor = atLeast(role, "EDITOR" as Role);
  return {
    connect: admin,
    disconnect: admin && hasConn,
    test: admin && hasConn,
    editLanding: admin && hasConn,
    readLinks: editor && hasConn,
    editPages: editor,
    download: true,
  };
}

export type LandingInput = {
  seoPlugin: string;
  publishAsDraft: boolean;
  categories: string[];
  tags: string[];
  slugMaxWords: number;
  stripStopWords: boolean;
  prefix: string | null;
  template: string | null;
};

const PLUGIN: Record<string, string> = { yoast: "Yoast SEO", rankmath: "Rank Math", squirrly: "Squirrly SEO", aioseo: "All in One SEO", seopress: "SEOPress", none: "no SEO plugin" };

/** One line saying how an article lands — what the open group would show, read back. */
export function landingSummary(l: LandingInput): string {
  const parts = [
    PLUGIN[l.seoPlugin] ?? l.seoPlugin,
    l.publishAsDraft ? "handed over as WordPress drafts" : "published live, not as drafts",
    `addresses up to ${l.slugMaxWords} word${l.slugMaxWords === 1 ? "" : "s"}${l.prefix ? ` after “${l.prefix}”` : ""}`,
    l.categories.length || l.tags.length
      ? [l.categories.length ? `${l.categories.length} categor${l.categories.length === 1 ? "y" : "ies"}` : "", l.tags.length ? `${l.tags.length} tag${l.tags.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")
      : "no categories or tags",
  ];
  if (l.template) parts.push(`template ${l.template}`);
  return parts.join(" · ");
}

export type ReportInput = {
  seoUnverified: boolean;
  seoAccepted: number;
  seoSent: number;
  /** Rank Math took the fields; it has no way to say what it kept. */
  seoTook?: boolean;
  /** The plugin's refusal, in words. */
  seoError?: string | null;
  featured: string;
  featuredError: string | null;
  inline: { uploaded: number; failed: number } | null;
  missedTerms: string[];
  live: { right: number; of: number; off: string[]; error: string | null } | null;
};
export type ReportRow = { tone: "ok" | "warn" | "none"; what: string; detail: string };

/** The last publish report as lines a person reads: each says what arrived, and what needs a look. */
/** `seoPluginNeedsLook`: How articles land warns that the SEO plugin chosen isn't the one the site runs (`seoPluginAdvice`). */
export function reportRows(r: ReportInput, opts: { seoPluginNeedsLook?: boolean } = {}): ReportRow[] {
  const rows: ReportRow[] = [];
  if (r.seoSent === 0) rows.push({ tone: "none", what: "SEO fields: none sent", detail: "No SEO plugin is chosen, so only the text went." });
  else if (r.seoTook) rows.push({ tone: "ok", what: `SEO fields: ${r.seoSent} sent`, detail: "The plugin took them. It can't say what it kept, so the live page is the check." });
  else if (r.seoError && r.seoAccepted === 0) rows.push({ tone: "warn", what: "SEO fields: not sent", detail: `${r.seoError.charAt(0).toUpperCase()}${r.seoError.slice(1, 260)}.` });
  else if (r.seoUnverified) rows.push({ tone: "warn", what: `SEO fields: ${r.seoSent} sent, not read back`, detail: "WordPress didn't let Publisher read the post back, so nobody knows which arrived." });
  else rows.push({
    tone: r.seoAccepted === r.seoSent ? "ok" : "warn",
    what: `SEO fields: ${r.seoAccepted} of ${r.seoSent} arrived`,
    detail: r.seoAccepted === r.seoSent
      ? "Every field sent is on the post."
      : `WordPress kept ${r.seoAccepted === 0 ? "none of them" : "only these"}. ${opts.seoPluginNeedsLook ? "How articles land says why: the SEO plugin needs a look." : "Check the SEO plugin lets Publisher write its fields."}`,
  });
  const f = r.featured;
  rows.push(f === "applied"
    ? { tone: "ok", what: "Featured picture: in place", detail: "Uploaded and set on the post." }
    : f === "none"
      ? { tone: "none", what: "Featured picture: none", detail: "The article had no featured picture." }
      : { tone: "warn", what: `Featured picture: ${f}`, detail: r.featuredError ? r.featuredError.slice(0, 160) : "It isn't on the post." });
  const inl = r.inline;
  if (!inl || inl.uploaded + inl.failed === 0) rows.push({ tone: "none", what: "Pictures in the text: none to upload", detail: "The article had no pictures of its own in the text." });
  else rows.push({
    tone: inl.failed ? "warn" : "ok",
    what: `Pictures in the text: ${inl.uploaded} uploaded${inl.failed ? `, ${inl.failed} failed` : ""}`,
    detail: inl.failed ? "The failed ones still point at Publisher's copy." : "Each is on the site now.",
  });
  if (r.missedTerms.length) rows.push({ tone: "warn", what: "Not found on the site", detail: r.missedTerms.join(", ") });
  if (r.live) rows.push(r.live.error
    ? { tone: "warn", what: "The live page: couldn't read it", detail: r.live.error.slice(0, 160) }
    : {
      tone: r.live.right === r.live.of ? "ok" : "warn",
      // Since 2026-12-19 (get found, part A) the read covers the title and description Google is shown as well as
      // the share card, so it is named for the page.
      what: `The live page: ${r.live.right} of ${r.live.of} right`,
      detail: r.live.off.length ? `${r.live.off.join(", ")} need${r.live.off.length === 1 ? "s" : ""} a look.` : "What Google and a share show is what was set.",
    });
  return rows;
}

// ── Calendar ─────────────────────────────────────────────────────────────────

export type CalendarKind = "published" | "scheduled" | "ready";

/** The old chip's controls: an admin moves anything not yet published (date box, drag) and takes a scheduled one off. */
export function calendarControls(canSchedule: boolean, kind: CalendarKind): { move: boolean; unschedule: boolean } {
  const move = canSchedule && kind !== "published";
  return { move, unschedule: move && kind === "scheduled" };
}

export const KIND_LABEL: Record<CalendarKind, string> = { published: "Published", scheduled: "Scheduled", ready: "No time yet" };

/** "Wed 9 Dec" for a YYYY-MM-DD in the posting zone — the date is already that zone's, so it is read as a plain date. */
export function dayName(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mo}`;
}

export function whenLine(a: { kind: CalendarKind; day: string | null; time: string | null; /** A person puts it on the site. */ hand?: boolean }): string {
  if (a.kind === "published" && a.day) return `Went out ${dayName(a.day)} at ${a.time ?? "?"}.`;
  if (a.kind === "scheduled" && a.day && a.hand) return `Set for ${dayName(a.day)}. A person puts it on the website that day: Publisher can't, and tells the admins when the day comes.`;
  if (a.kind === "scheduled" && a.day) return `Publishes ${dayName(a.day)} at ${a.time ?? "09:00"}, if its checks still pass.`;
  if (a.hand) return "At final approval with no day. A person puts it on the website: give it a day, and the admins are told when it comes.";
  return "At final approval with no time. On the publish day the engine picks from these, or give it a day.";
}

export function trayLine(n: number): string {
  return n === 0 ? "Nothing waits at final approval without a time." : `${n} at final approval with no time yet:`;
}
