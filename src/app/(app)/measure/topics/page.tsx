import Link from "next/link";
import { requireMembership, canEdit } from "@/lib/acl";
import { EmptyState } from "@/components/EmptyState";
import { topicMeasure } from "@/lib/topic-measure";
import { getPostingTimeZone } from "@/lib/social/slots";
import { RangePicker } from "@/components/RangePicker";
import { measureRange, type RangeInput } from "@/lib/measure-range";
import { CsvButton } from "@/components/CsvButton";
import { TOPIC_MEASURE_CHIPS, readTopicMeasureState, topicMeasureHref, topicMeasureShown } from "@/lib/measure-tabs-view";

// Measure → Topics: what each Topic earned, per format. One row per Topic,
// columns per format, every cell measured or a dash — and the page says why
// a column is dashes, so a blank is never read as "nothing happened".
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line (the old header's sentence; its four counts
// as one line), Compare side by side as a button, chips All · Active · Archived over the one table while an archived
// Topic is listed at all.

const dash = <span className="text-[var(--mute)]" title="Not measured">—</span>;
const th = "py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]";
// Below md each Topic is a card of label: value rows (E-MEA-20) — `data-label` on each cell names it.
const td = "py-1.5 px-2 border-b border-[var(--line)] align-top max-md:flex max-md:justify-between max-md:gap-3 max-md:py-1 max-md:px-0 max-md:border-0 max-md:text-right max-md:before:content-[attr(data-label)] max-md:before:text-[var(--mute)] max-md:before:text-left max-md:before:font-mono max-md:before:text-micro max-md:before:uppercase";
const n = (v: number | null, suffix = "") => (v == null ? dash : <span className="font-mono tabular-nums">{v.toLocaleString()}{suffix}</span>);

export default async function MeasureTopicsPage({ searchParams }: { searchParams: Promise<RangeInput & { only?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  // One range for all of Measure (E-MEA-01).
  const sp = await searchParams;
  const only = readTopicMeasureState(sp);
  const range = await measureRange(sp, await getPostingTimeZone(workspace.id).catch(() => "UTC"));
  const m = await topicMeasure(workspace.id, range);
  const anyMeasured = m.rows.some((r) => r.articles.position != null || r.articles.clicks != null || r.video.views != null || r.social.engagement != null || r.social.impressions != null);
  const totals = m.rows.reduce(
    (a, r) => ({ made: a.made + r.articles.made + r.video.renders + r.social.posts, out: a.out + r.articles.published + r.social.posted, waiting: a.waiting + r.ideasWaiting }),
    { made: 0, out: 0, waiting: 0 },
  );
  const chipCount = { all: m.rows.length, active: m.rows.filter((r) => r.status === "active").length, archived: m.rows.filter((r) => r.status !== "active").length };
  const rows = m.rows.filter((r) => topicMeasureShown(r.status, only));
  const compareHref = m.rows.length >= 2 ? `/measure/topics/compare?${m.rows.slice(0, 2).map((r) => `t=${r.id}`).join("&")}${range.preset ? `&range=${range.preset}` : ""}` : null;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-1" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">By Topic</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {m.rows.length === 0
            ? "What each Topic earned, per format. There are no Topics yet, so there is nothing to measure against."
            : anyMeasured
              ? `What each Topic earned, per format — measured where a connected source reported it, a dash where none did. Counts (made, out, renders) are all time; clicks, views and engagement cover the ${m.range.label}; position is each article's latest.`
              : `${m.rows.length} Topic${m.rows.length === 1 ? "" : "s"}, ${totals.made} thing${totals.made === 1 ? "" : "s"} made, ${totals.out} out — and nothing measured back yet. The dashes below are unmeasured, not zero.`}
          </p>
        </div>
        {compareHref && <Link href={compareHref} className="btn sm whitespace-nowrap" data-compare-link title="Two Topics over the same weeks, item by item">Compare side by side</Link>}
      </div>
      {m.rows.length > 0 && (
        <p className="text-2xs text-[var(--mute)] mb-3 m-0" data-topic-counts>
          <Link href="/ideas/topics" className="underline">{m.rows.length} Topic{m.rows.length === 1 ? "" : "s"}</Link> · {totals.made} made · {totals.out} out ·{" "}
          {totals.waiting > 0 ? <Link href="/ideas" className="underline" style={{ color: "var(--amber-on)" }}>{totals.waiting} idea{totals.waiting === 1 ? "" : "s"} waiting</Link> : "no ideas waiting"}
        </p>
      )}

      <RangePicker range={range} path="/measure/topics" note="Counts are all time and YouTube views a fixed 90 days; clicks and engagement follow the range." />

      {m.rows.length === 0 ? (
        <EmptyState
          line="No Topics, so nothing to measure by."
          note="Topics are the spine: research is matched to them, ideas in every format are discovered per Topic, and this table shows what each one earned."
          action={editor ? { label: "Add a Topic", href: "/ideas/topics" } : null}
        />
      ) : (
        <>
        {/* An archived Topic is listed only once it made something (topicMeasure), so the chips show only then. */}
        {chipCount.archived > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-3" data-topic-measure-chips>
            {TOPIC_MEASURE_CHIPS.map(([k, label]) => (
              <Link key={k} href={topicMeasureHref(k)} scroll={false} aria-current={only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{chipCount[k]}</span>
              </Link>
            ))}
          </div>
        )}
        <section className="card">
          <div className="overflow-x-auto">
            <div className="flex justify-end mb-1"><CsvButton table="topics" filename="topics" /></div>
            <table data-csv="topics" className="w-full text-xs border-collapse max-md:block" data-narrow-cards>
              <thead className="max-md:hidden">
                <tr className="text-left text-[var(--mute)]">
                  <th className={th} rowSpan={2}>Topic</th>
                  <th className={`${th} text-center`} colSpan={3} style={{ color: "var(--rose-on)" }}>Articles</th>
                  <th className={`${th} text-center`} colSpan={3} style={{ color: "var(--violet-on)" }}>Video</th>
                  <th className={`${th} text-center`} colSpan={3} style={{ color: "var(--blue-on)" }}>Social</th>
                  <th className={`${th} text-right`} rowSpan={2}>Ideas waiting</th>
                </tr>
                <tr className="text-left text-[var(--mute)]">
                  <th className={`${th} text-right`} title="Published of made, all time">Out / made</th>
                  <th className={`${th} text-right`} title="Mean latest search position over published articles with one">Position (latest)</th>
                  <th className={`${th} text-right`} title={`Search clicks over the ${m.range.label}`}>Clicks ({m.range.label.replace("last ", "")})</th>
                  <th className={`${th} text-right`} title="Finished renders, all time">Renders</th>
                  <th className={`${th} text-right`} title="Views over the last 90 days of the channel's videos whose titles match this Topic by keyword">Views (90 days)</th>
                  <th className={`${th} text-right`} title="Mean average-view percentage over the matched videos">Retention</th>
                  <th className={`${th} text-right`} title="Posted of made, all time">Out / made</th>
                  <th className={`${th} text-right`} title={`Likes, comments and shares combined, latest reading per sent target, posts sent in the ${m.range.label}`}>Engagement ({m.range.label.replace("last ", "")})</th>
                  <th className={`${th} text-right`} title="Impressions as reported by the networks that report them">Impressions</th>
                </tr>
              </thead>
              <tbody className="max-md:block">
                {rows.length === 0 && (
                  <tr><td colSpan={11} className="py-3 text-xs text-[var(--mute)]">No {only === "archived" ? "archived" : "active"} Topic.</td></tr>
                )}
                {rows.map((r) => (
                  <tr key={r.id} className="max-md:block max-md:border-b max-md:border-[var(--line)] max-md:py-2" style={r.status !== "active" ? { opacity: 0.6 } : undefined}>
                    <td data-label="Topic" className={td}>
                      <Link href={`/ideas/topics/${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
                      {r.status !== "active" && <span className="ml-1 font-mono text-micro uppercase text-[var(--mute)]">archived</span>}
                    </td>
                    <td data-label="Articles out / made" className={`${td} text-right font-mono tabular-nums`}>{r.articles.published} / {r.articles.made}</td>
                    <td data-label="Article position" className={`${td} text-right`}>{r.articles.position == null ? dash : <span className="font-mono tabular-nums" title={`over ${r.articles.positionN} article${r.articles.positionN === 1 ? "" : "s"}`}>{r.articles.position}</span>}</td>
                    <td data-label="Search clicks" className={`${td} text-right`}>{n(r.articles.clicks)}</td>
                    <td data-label="Renders" className={`${td} text-right font-mono tabular-nums`}>{r.video.renders}</td>
                    <td data-label="YouTube views (90 days)" className={`${td} text-right`}>{r.video.views == null ? dash : <span className="font-mono tabular-nums" data-video-basis={r.video.matched ? "kw" : "linked"} title={[r.video.linked ? `${r.video.linked} linked upload${r.video.linked === 1 ? "" : "s"}` : "", r.video.matched ? `${r.video.matched} matched by keyword` : ""].filter(Boolean).join(" + ")}>{r.video.views.toLocaleString()}{r.video.matched > 0 && <span className="text-micro text-[var(--mute)] ml-1">kw</span>}</span>}</td>
                    <td data-label="Retention" className={`${td} text-right`}>{n(r.video.avgViewPct, "%")}</td>
                    <td data-label="Social out / made" className={`${td} text-right font-mono tabular-nums`}>{r.social.posted} / {r.social.posts}</td>
                    <td data-label="Engagement" className={`${td} text-right`}>{r.social.engagement == null ? dash : <span className="font-mono tabular-nums" title={`${r.social.n} reading${r.social.n === 1 ? "" : "s"}`}>{r.social.engagement.toLocaleString()}</span>}</td>
                    <td data-label="Impressions" className={`${td} text-right`}>{n(r.social.impressions)}</td>
                    <td data-label="Ideas waiting" className={`${td} text-right`}>{r.ideasWaiting > 0 ? <Link href="/ideas" className="font-mono tabular-nums underline">{r.ideasWaiting}</Link> : <span className="font-mono tabular-nums">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-micro text-[var(--mute)] mt-3 flex flex-col gap-1">
            <p className="m-0">A dash is not measured, never zero. YouTube numbers are a project&apos;s own linked upload (link it on the project&apos;s page); <span className="font-mono">kw</span> marks a figure that also counts videos no project claims whose titles match the Topic&apos;s name or phrases.</p>
            {m.notes.articles && <p className="m-0">Articles: {m.notes.articles}</p>}
            {m.notes.video && <p className="m-0">Video: {m.notes.video}</p>}
            {m.notes.social && <p className="m-0">Social: {m.notes.social}</p>}
          </div>
        </section>
        </>
      )}
    </div>
  );
}
