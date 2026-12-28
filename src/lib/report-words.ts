import type { ReportSection } from "@/lib/report-pdf";
import type { AuditSummary, AutopilotBudget, Count, NetworkCount, Velocity } from "@/lib/report-readings";
import type { TopicMeasureRow } from "@/lib/topic-measure";
import type { FollowerSummary } from "@/lib/social/followers";
import { accountNote, growthWords, totalWords } from "@/lib/social/follower-growth";

/**
 * A report's drawn blocks, in words (2026-12-27): what the app shows as bars and tables, for a client's page, the PDF and the
 * scheduled email. Pure; `npm run eval:report-words`. These sections used to say "See this block in the app" to people with
 * no account. ⚠ Never point a reader at the app here, and never at a button: say the number, or say it wasn't measured.
 */

export const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const said = (...lines: string[]) => lines.map((text) => ({ text }));
const quiet = (text: string) => [{ text, muted: true }];
const measured = (n: number | null, one: string) => (n == null ? `${one}s not measured` : plural(n, one));

/** One published article: a figure nobody measured is said, not a dash. */
export function articleWords(p: { title: string; focusKeyword: string | null; position: number | null; clicks: number | null }): string {
  return [p.title, p.focusKeyword ? `keyword: ${p.focusKeyword}` : "", p.position == null ? "position not measured" : `position ${p.position.toFixed(1)}`, measured(p.clicks, "click")].filter(Boolean).join(" — ");
}

export function positionWords(d: { measured: number; rows: Count[] }, weeks: number): ReportSection {
  return {
    title: `Search positions — last ${weeks} weeks`,
    lines: d.measured ? said(...d.rows.map((r) => `${r.label === "Top 3" ? r.label : `Position ${r.label.replace(" – ", "–").replace(" +", " or lower")}`}: ${plural(r.value, "article")}`)) : quiet("No article has a recorded search position yet."),
  };
}

export function pipelineWords(rows: Count[]): ReportSection {
  return { title: "Articles by step — right now", lines: said(...rows.map((r) => `${r.label === "Approval" ? "Waiting for final approval" : r.label}: ${r.value}`)) };
}

export function velocityWords(v: Velocity, weeks: number): ReportSection {
  return {
    title: `From idea to published — last ${weeks} weeks`,
    lines: said(
      v.medianDays == null ? `Typical time from idea to published: not measured (no idea became a published article in these ${weeks} weeks).` : `Typical time from idea to published: ${v.medianDays.toFixed(1)} days (the median of ${plural(v.n, "article")}).`,
      `Articles published per week: ${v.perWeek.toFixed(1)}`,
    ),
  };
}

export function budgetWords(b: AutopilotBudget): ReportSection {
  return { title: "Automation — today", lines: said(`Pieces written by AI without a person starting them: ${b.today} of a daily limit of ${b.limit}`, `Video renders that failed in the last 7 days: ${b.renderFailures}`) };
}

export function activityWords(events: { when: string; label: string }[]): ReportSection {
  return { title: "Automation — the latest activity", lines: events.length ? said(...events.map((e) => `${e.when} — ${e.label}`)) : quiet("No automation activity has been recorded.") };
}

export function motifWords(d: { rows: Count[]; unset: number }, weeks: number): ReportSection {
  const title = `Voice mix — the main voice of articles published in the last ${weeks} weeks`;
  if (!d.rows.length && !d.unset) return { title, lines: quiet(`Nothing was published in the last ${weeks} weeks.`) };
  return { title, lines: [...said(...d.rows.map((r) => `${r.label}: ${plural(r.value, "article")}`)), ...(d.unset ? quiet(`${plural(d.unset, "article")} published with no voice recorded.`) : [])] };
}

export function socialWords(rows: NetworkCount[], weeks: number, name: (provider: string) => string): ReportSection {
  return {
    title: `Social posts by network — made in the last ${weeks} weeks`,
    lines: rows.length ? said(...rows.map((r) => `${name(r.provider)}: ${r.posted} posted, ${r.waiting} not sent yet, ${r.failed} failed`)) : quiet(`No social post was made in the last ${weeks} weeks.`),
  };
}

export function followerWords(d: FollowerSummary, weeks: number, name: (provider: string) => string): ReportSection {
  const title = `Followers — change over the last ${weeks} weeks`;
  if (!d.accounts.length) return { title, lines: quiet("No social account is connected.") };
  const grew = growthWords(d.total);
  return {
    title,
    lines: [
      ...(d.total.value === null ? [] : said(`Total: ${totalWords(d.total)}${grew ? `, ${grew}` : ""}`)),
      ...said(...d.accounts.map((a) => {
        const who = `${name(a.provider)}${a.name === name(a.provider) ? "" : ` (${a.name})`}`;
        if (a.value === null) return `${who}: not measured`;
        const change = growthWords(a);
        const note = accountNote(a, d.end);
        return `${who}: ${plural(a.value, "follower")}${change ? `, ${change}` : ""}${note ? `. ${note}` : ""}`;
      })),
      ...quiet("Counts are for the whole account, as each network reported them. Someone who follows two accounts is counted in both."),
    ],
  };
}

export function topicWords(rows: Pick<TopicMeasureRow, "name" | "ideasWaiting" | "articles" | "video" | "social">[], weeks: number): ReportSection {
  const matched = rows.some((r) => r.video.views != null && r.video.matched > 0);
  return {
    title: `Topics — what each earned, last ${weeks} weeks`,
    lines: rows.length
      ? [
          ...said(...rows.map((r) => [
            `${r.name} — articles: ${r.articles.published} of ${r.articles.made} published, ${measured(r.articles.clicks, "click")}`,
            `videos: ${plural(r.video.renders, "script")} written, ${measured(r.video.views, "view")}`,
            `social posts: ${r.social.posted} of ${r.social.posts} posted, ${r.social.engagement == null ? "engagement not measured" : `engagement ${r.social.engagement.toLocaleString("en-US")} (likes, comments, shares and saves)`}`,
            `${plural(r.ideasWaiting, "idea")} waiting`,
          ].join("; "))),
          ...(matched ? quiet("Video views include videos matched to a Topic by their title.") : []),
        ]
      : quiet("No Topics have been set up yet."),
  };
}

export function auditWords(a: AuditSummary): ReportSection {
  const title = "Content audit — what is still open";
  if (!a.audited) return { title, lines: quiet("The published content hasn't been audited yet.") };
  return { title, lines: said(...a.rows.map((r) => `${r.label}: ${plural(r.value, "article")}`), ...(a.worst ? [`Needs the most work: ${a.worst.title} (score ${a.worst.score}; higher is worse)`] : [])) };
}
