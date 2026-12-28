import Link from "next/link";
import { CalendarRange, FileBarChart } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { CsvButton } from "@/components/CsvButton";
import { setMeasureRangeAction, makeMoreLikeThisAction } from "@/app/actions/measure";
import { makeDecayRefreshIdeaAction } from "@/app/actions/content-decay";
import { saveGoalsAction } from "@/app/actions/goals";
import { addChartNoteAction } from "@/app/actions/chart-notes";
import { MEASURE_PRESETS, type MeasureRange } from "@/lib/measure-range";
import { GOAL_LABEL, GOAL_METRICS, type GoalProgress, type PaceStatus } from "@/lib/goals";
import { NOTE_MAX } from "@/lib/chart-annotations";
import {
  FORMAT_LABEL, MARK_LETTER, MARK_WORDS, PACE_WORDS, ROW_FILTERS, goalLine, goalName, goalPct, measureHref,
  type Bar, type ChannelRow, type Chip, type Figure, type MeasureView, type ResultRow, type RowFilter, type Tone,
} from "@/lib/measure-summary";
import type { MarkKind } from "@/lib/chart-marks";

/**
 * Measure's Summary, drawn (the "Measure" mock-up). Server components only: every control is a link
 * to an address or a form posting to an action that already owns the write, so the page works
 * without JavaScript and a view is a link. The words and numbers come from `lib/measure-summary.ts`.
 */

const TONE: Record<Tone, { bg: string; fg: string }> = {
  up: { bg: "var(--green-soft)", fg: "var(--green-on)" },
  down: { bg: "var(--rose-soft)", fg: "var(--rose-on)" },
  flat: { bg: "var(--panel)", fg: "var(--mute)" },
};

export function ChipText({ chip, className = "" }: { chip: Chip; className?: string }) {
  const c = TONE[chip.tone];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap ${className}`} style={{ background: c.bg, color: c.fg }} data-tone={chip.tone}>
      {chip.text}
    </span>
  );
}

const FORMAT_TONE: Record<ResultRow["format"], { bg: string; fg: string }> = {
  article: { bg: "var(--blue-soft)", fg: "var(--blue-on)" },
  social: { bg: "var(--violet-soft)", fg: "var(--violet-on)" },
  video: { bg: "var(--rose-soft)", fg: "var(--rose-on)" },
};

const PACE_TONE: Record<PaceStatus, { bg: string; fg: string; bar: string }> = {
  met: { bg: "var(--green-soft)", fg: "var(--green-on)", bar: "var(--green)" },
  on_pace: { bg: "var(--green-soft)", fg: "var(--green-on)", bar: "var(--green)" },
  slightly_behind: { bg: "var(--amber-soft)", fg: "var(--amber-on)", bar: "var(--amber)" },
  behind: { bg: "var(--rose-soft)", fg: "var(--rose-on)", bar: "var(--rose)" },
  not_measured: { bg: "var(--panel)", fg: "var(--mute)", bar: "var(--line-2)" },
};

const box = "rounded-xl border border-[var(--line)] bg-[var(--card)] p-4 min-w-0";

// ── Head ───────────────────────────────────────────────────────────────────────

/** The period: four presets and other dates, saved for every Measure tab (setMeasureRangeAction). */
export function MeasurePeriod({ range }: { range: MeasureRange }) {
  const chip = "min-h-11 sm:min-h-9 px-2.5 text-xs font-semibold rounded-lg border";
  return (
    <form action={setMeasureRangeAction} className="flex flex-wrap items-center gap-1.5" aria-label="Period" data-measure-period>
      <input type="hidden" name="back" value="/measure" />
      <input type="hidden" name="current" value={range.preset ? String(range.preset) : "custom"} />
      <input type="hidden" name="shownFrom" value={range.from} />
      <input type="hidden" name="shownTo" value={range.to} />
      {range.compare && <input type="hidden" name="compare" value="1" />}
      <CalendarRange className="w-4 h-4 shrink-0 max-sm:hidden" style={{ color: "var(--mute)" }} aria-hidden />
      {MEASURE_PRESETS.map((d) => {
        const on = range.preset === d;
        return (
          <button key={d} name="range" value={String(d)} aria-pressed={on} className={chip}
            style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : { background: "var(--card)", color: "var(--ink)", borderColor: "var(--line-2)" }}>
            {d === 365 ? "12 months" : `${d} days`}
          </button>
        );
      })}
      <details className="relative" open={!range.preset || undefined} data-measure-dates>
        <summary className={`${chip} inline-flex items-center cursor-pointer select-none list-none`} style={!range.preset ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : { background: "var(--card)", color: "var(--ink)", borderColor: "var(--line-2)" }}>
          Other dates
        </summary>
        <div className="absolute right-0 z-20 mt-1 p-3 rounded-xl border border-[var(--line-2)] shadow-lg flex flex-col gap-2 w-64" style={{ background: "var(--bg)" }}>
          <label className="flex flex-col gap-0.5 text-2xs text-[var(--mute)]">First day
            <input type="date" name="from" defaultValue={range.from} className="min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]" />
          </label>
          <label className="flex flex-col gap-0.5 text-2xs text-[var(--mute)]">Last day
            <input type="date" name="to" defaultValue={range.to} className="min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]" />
          </label>
          <button name="range" value="apply" className="btn sm self-start">Show these days</button>
        </div>
      </details>
    </form>
  );
}

/** ONE primary button: an editor makes a report; anyone else opens Reports. */
export function ReportButton({ editor }: { editor: boolean }) {
  return (
    <Link href={editor ? "/reports#new-report" : "/reports"} className="btn primary min-h-11 inline-flex items-center gap-1.5" data-measure-primary>
      <FileBarChart className="w-4 h-4" aria-hidden /> {editor ? "Create a report" : "Open Reports"}
    </Link>
  );
}

// ── Figures ────────────────────────────────────────────────────────────────────

export function Figures({ figures, view }: { figures: Figure[]; view: MeasureView }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-3" data-measure-figures>
      {figures.map((f) => (
        <Link key={f.key} href={measureHref(view, { show: f.key, more: null })} scroll={false}
          aria-current={f.on ? "true" : undefined}
          className="rounded-xl border-[1.5px] p-3.5 flex flex-col items-start gap-1 min-w-0 no-underline hover:border-[var(--accent)]"
          style={f.on ? { background: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--ink)" } : { background: "var(--card)", borderColor: "var(--line)", color: "var(--ink)" }}
          data-figure={f.key}>
          <span className="text-xs font-bold" style={{ color: f.on ? "var(--accent-on)" : "var(--ink)" }}>{f.label}</span>
          <span className="font-mono text-2xl font-bold tabular-nums leading-tight" data-figure-value>{f.value}</span>
          <span className="flex flex-wrap items-center gap-1.5 min-w-0">
            <ChipText chip={f.chip} />
            <span className="text-2xs text-[var(--mute)] min-w-0">{f.source}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────────

const LETTER_KINDS: MarkKind[] = ["publish", "social", "autonomy", "note"];

export function BarChart({ bars, alt }: { bars: Bar[]; alt: string }) {
  const fill = (b: Bar) => (b.latest ? "var(--accent)" : b.inPeriod ? "color-mix(in srgb, var(--accent) 55%, var(--card))" : "color-mix(in srgb, var(--accent) 22%, var(--card))");
  const gap = bars.length > 16 ? "gap-0.5 sm:gap-1" : "gap-1 sm:gap-2.5";
  return (
    <>
      <div role="img" aria-label={alt} className={`flex items-end ${gap} h-48 px-1 border-b border-[var(--line-2)]`} data-measure-bars={bars.length}>
        {bars.map((b, i) => (
          <div key={i} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-0.5" title={`${b.label}: ${b.text}`} data-bar={b.value ?? "unmeasured"}>
            <span className="text-micro font-bold text-[var(--ink)] leading-none tracking-tight" data-bar-letters>{b.letters}</span>
            <span className={`font-mono text-micro tabular-nums leading-none text-[var(--mute)] ${bars.length > 13 ? "max-xl:hidden" : "max-md:hidden"}`}>{b.text}</span>
            <div className="w-full max-w-[54px] rounded-t-md" style={{ height: b.h, background: fill(b) }} />
          </div>
        ))}
      </div>
      <div aria-hidden className={`flex ${gap} px-1`}>
        {bars.map((b, i) => (
          <span key={i} className={`flex-1 min-w-0 text-center text-micro text-[var(--mute)] whitespace-nowrap overflow-hidden ${i % 2 === (bars.length - 1) % 2 ? "" : "max-md:invisible"} ${bars.length > 16 && i % 4 !== (bars.length - 1) % 4 ? "max-xl:invisible" : ""}`}>{b.label}</span>
        ))}
      </div>
      <p className="m-0 text-2xs text-[var(--mute)]" data-bar-legend>
        A letter over a bar marks what happened in it.{" "}
        {LETTER_KINDS.map((k, i) => (
          <span key={k}><b className="text-[var(--ink)]">{MARK_LETTER[k]}</b> {MARK_WORDS[k]}{i < LETTER_KINDS.length - 1 ? " · " : "."}</span>
        ))}
        {" "}The darker bars are the period you picked; the last one is the latest.
      </p>
    </>
  );
}

export function ChartEmpty({ line, action }: { line: string; action: { label: string; href: string } | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl" style={{ background: "var(--panel)" }} data-chart-empty>
      <p className="flex-1 basis-72 m-0 text-sm text-[var(--ink)]">{line} A dash means not measured, never zero.</p>
      {action && <Link href={action.href} className="btn min-h-11 inline-flex items-center">{action.label}</Link>}
    </div>
  );
}

// ── The table ──────────────────────────────────────────────────────────────────

// Below md each row is a card of label: value lines (E-MEA-20) — `data-label` on each cell names it.
const td = "py-2 px-2 border-b border-[var(--line)] align-middle max-md:flex max-md:justify-between max-md:items-center max-md:gap-3 max-md:py-1 max-md:px-0 max-md:border-0 max-md:text-right max-md:before:content-[attr(data-label)] max-md:before:text-[var(--mute)] max-md:before:text-left max-md:before:font-mono max-md:before:text-micro max-md:before:uppercase";
const th = "py-2 px-2 text-left text-2xs font-bold text-[var(--ink)] border-b border-[var(--line-2)]";

export function ResultsTable({
  rows, all, counts, view, editor, back, period, emptyLine, csvName,
}: {
  rows: ResultRow[];
  all: number;
  counts: Record<RowFilter, number>;
  view: MeasureView;
  editor: boolean;
  back: string;
  period: string;
  emptyLine: string;
  csvName: string;
}) {
  return (
    <section className={`${box} flex flex-col gap-3`} id="what-worked" aria-label="What worked" data-measure-results>
      <span id="losing-clicks" />
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-1 text-base font-bold">What worked, and what is slipping</h2>
        <nav aria-label="Show" className="flex flex-wrap gap-1.5">
          {ROW_FILTERS.map((f) => {
            const on = view.only === f.key;
            return (
              <Link key={f.key} href={measureHref(view, { only: f.key, more: null }, "#what-worked")} scroll={false} aria-current={on ? "true" : undefined}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 rounded-full border-[1.5px] text-xs font-semibold no-underline"
                style={on ? { background: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-on)" } : { background: "var(--card)", borderColor: "var(--line-2)", color: "var(--ink)" }}
                data-row-filter={f.key}>
                {f.label}
                <span className="px-1.5 rounded-full text-micro font-bold tabular-nums" style={{ background: "var(--panel)", color: "var(--ink)" }}>{counts[f.key]}</span>
              </Link>
            );
          })}
        </nav>
        {rows.length > 0 && <span className="ml-auto"><CsvButton table="measure-results" filename={csvName} label="Download as a spreadsheet" /></span>}
      </div>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-[var(--mute)]" data-results-empty>{all === 0 ? emptyLine : emptyLine}</p>
      ) : (
        <div className="overflow-x-auto">
          <table data-csv="measure-results" className="w-full text-sm border-collapse max-md:block" data-narrow-cards>
            <thead className="max-md:hidden">
              <tr>
                <th className={th}>Item</th>
                <th className={th}>Format</th>
                <th className={th}>Topic</th>
                <th className={`${th} text-right`}>Result</th>
                <th className={th}>Against</th>
                <th className={th} data-csv-skip>Next step</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map((r) => {
                const open = view.more === r.key && r.next.kind === "more";
                const anchor = `row-${r.format}-${r.id}`;
                return [
                  <tr key={r.key} id={anchor} className="max-md:block max-md:border-b max-md:border-[var(--line)] max-md:py-2" data-result-row={r.key} data-slipping={r.slipping || undefined}>
                    <td data-label="Item" className={`${td} max-md:!block max-md:!text-left max-md:before:!content-none`}>
                      {r.external
                        ? <a href={r.href} target="_blank" rel="noreferrer" className="font-bold text-[var(--ink)] hover:underline">{r.title}</a>
                        : <Link href={r.href} className="font-bold text-[var(--ink)] hover:underline">{r.title}</Link>}
                    </td>
                    <td data-label="Format" className={td}>
                      <span className="inline-flex px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap" style={{ background: FORMAT_TONE[r.format].bg, color: FORMAT_TONE[r.format].fg }}>{FORMAT_LABEL[r.format]}</span>
                    </td>
                    <td data-label="Topic" className={`${td} text-[var(--ink)]`}>{r.topic ?? "—"}</td>
                    <td data-label="Result" className={`${td} text-right font-semibold tabular-nums`}>
                      {r.result}
                      {r.resultNote && <span className="block text-micro font-normal text-[var(--mute)]">{r.resultNote}</span>}
                    </td>
                    <td data-label="Against" className={td}><ChipText chip={r.against} /></td>
                    <td data-label="Next step" className={`${td} whitespace-nowrap`} data-csv-skip>
                      <NextStepCell row={r} view={view} back={back} open={open} anchor={anchor} />
                    </td>
                  </tr>,
                  open && editor ? (
                    <tr key={`${r.key}:more`} className="max-md:block" data-more-form={r.key}>
                      <td colSpan={6} className="py-3 px-2 border-b border-[var(--line)] max-md:block max-md:px-0" data-csv-skip>
                        <form action={makeMoreLikeThisAction} className="flex flex-wrap items-end gap-2 rounded-xl p-3" style={{ background: "var(--panel)" }}>
                          <input type="hidden" name="row" value={r.key} />
                          <input type="hidden" name="back" value={back} />
                          <label className="flex flex-col gap-1 flex-1 basis-72 min-w-0 text-xs font-semibold text-[var(--ink)]">
                            Title for the new {r.format === "social" ? "post idea" : "article idea"}
                            <input name="title" required maxLength={r.format === "social" ? 240 : 200} autoFocus autoComplete="off"
                              placeholder={r.format === "social" ? "The post in one line" : "A new title on the same subject"}
                              className="min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)] font-normal" />
                          </label>
                          <SubmitButton className="btn min-h-11" pendingText="Making…">Make the idea</SubmitButton>
                          <Link href={measureHref(view, { more: null }, `#${anchor}`)} scroll={false} className="btn min-h-11 inline-flex items-center">Cancel</Link>
                          <p className="basis-full m-0 text-2xs text-[var(--mute)]">
                            It arrives in Ideas under Discovered, carrying this {r.format === "social" ? "post" : "article"}&apos;s numbers for the {period} as its reason. You write the title; the app never makes one up.
                          </p>
                        </form>
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="m-0 text-2xs text-[var(--mute)]">
        Each item&apos;s own numbers for the {period}. An article is against the period before; a post or a video, whose numbers have no
        &ldquo;before&rdquo;, is against the median post or video of the period. Slipping means an article&apos;s clicks over the 28 days to its
        latest reading are down 30% or more on the 28 days before, with readings on at least 21 days of each and 30 clicks or more before.
      </p>
    </section>
  );
}

function NextStepCell({ row, view, back, open, anchor }: { row: ResultRow; view: MeasureView; back: string; open: boolean; anchor: string }) {
  const n = row.next;
  if (n.kind === "more") {
    return open
      ? <span className="text-xs font-semibold text-[var(--mute)]">Title it below</span>
      : <Link href={measureHref(view, { more: row.key }, `#${anchor}`)} scroll={false} className="btn sm min-h-11 sm:min-h-9 inline-flex items-center whitespace-nowrap" data-more-like={row.key}>More like this</Link>;
  }
  if (n.kind === "refresh") {
    return (
      <form action={makeDecayRefreshIdeaAction}>
        <input type="hidden" name="postId" value={row.id} />
        <input type="hidden" name="back" value={back} />
        <SubmitButton className="btn sm min-h-11 sm:min-h-9 whitespace-nowrap" pendingText="Making…">Make a refresh idea</SubmitButton>
      </form>
    );
  }
  if (n.kind === "link") return <Link href={n.href} className="text-xs font-semibold underline text-[var(--ink)]" data-next-link>{n.text} →</Link>;
  if (n.kind === "note") return <span className="text-xs text-[var(--mute)]">{n.text}</span>;
  return null;
}

// ── Aside ──────────────────────────────────────────────────────────────────────

export function GoalsBox({
  goals, title, admin, view, timeZone, now, names,
}: {
  goals: GoalProgress[];
  title: string;
  admin: boolean;
  view: MeasureView;
  timeZone: string;
  now: Date;
  names: Map<string, string>;
}) {
  if (!goals.length && !admin) return null;
  const byMetric = new Map(goals.map((g) => [g.metric, g]));
  return (
    <section className={`${box} flex flex-col gap-3`} id="goals" data-goals>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="flex-1 m-0 text-base font-bold">{title}</h2>
        {admin && !view.goals && <Link href={measureHref(view, { goals: true, more: null }, "#goals")} scroll={false} className="text-xs font-semibold underline min-h-11 sm:min-h-0 inline-flex items-center" data-goals-change>{goals.length ? "Change" : "Set goals"}</Link>}
      </div>
      {goals.length === 0 && !view.goals && <p className="m-0 text-xs text-[var(--mute)]">No goals yet. Set a target and this says whether the week or month is on pace.</p>}
      {goals.map((g) => {
        const t = PACE_TONE[g.status];
        const by = g.updatedById ? names.get(g.updatedById) : undefined;
        return (
          <div key={g.metric} className="flex flex-col gap-1" data-goal={g.metric}>
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span className="flex-1 basis-36 text-sm font-semibold" title={by ? `Set by ${by}` : undefined}>{goalName(g)} a {g.period}</span>
              <span className="px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap" style={{ background: t.bg, color: t.fg }} data-pace={g.status}>{PACE_WORDS[g.status]}</span>
            </div>
            <div role="img" aria-label={`${g.actual ?? "Nothing"} of ${g.target}, ${goalPct(g)} percent`} className="h-2 rounded-full overflow-hidden" style={{ background: "var(--line)" }}>
              <div className="h-2 rounded-full" style={{ width: `${goalPct(g)}%`, background: t.bar }} />
            </div>
            <span className="text-2xs text-[var(--mute)]">{goalLine(g, timeZone, now)}</span>
          </div>
        );
      })}
      {admin && view.goals && (
        <form action={saveGoalsAction} className="flex flex-col gap-2 pt-2 border-t border-[var(--line)]" data-goal-form>
          <input type="hidden" name="back" value={measureHref(view, { goals: false })} />
          {GOAL_METRICS.map((m) => {
            const g = byMetric.get(m);
            return (
              <label key={m} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="basis-full sm:basis-32 shrink-0 font-semibold">{GOAL_LABEL[m].name}</span>
                <input name={`target_${m}`} inputMode="numeric" defaultValue={g?.target ?? ""} placeholder="no goal" aria-label={`${GOAL_LABEL[m].name} target`}
                  className="w-24 min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)] font-mono" />
                <select name={`period_${m}`} defaultValue={g?.period ?? "month"} aria-label={`${GOAL_LABEL[m].name} period`}
                  className="min-h-11 text-sm px-2 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]">
                  <option value="week">a week</option>
                  <option value="month">a month</option>
                </select>
              </label>
            );
          })}
          <p className="m-0 text-micro text-[var(--mute)]">Leave a field blank to remove that goal. Weeks start on Monday in the posting time zone.</p>
          <div className="flex gap-2">
            <SubmitButton className="btn min-h-11" pendingText="Saving…">Save goals</SubmitButton>
            <Link href={measureHref(view, { goals: false }, "#goals")} scroll={false} className="btn min-h-11 inline-flex items-center">Cancel</Link>
          </div>
        </form>
      )}
    </section>
  );
}

export function ChannelsBox({ rows, production }: { rows: ChannelRow[]; production: string }) {
  return (
    <section className={`${box} flex flex-col gap-2`} data-measure-channels>
      <h2 className="m-0 text-base font-bold">By channel</h2>
      {rows.map((c) => (
        <div key={c.key} className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--line)]" data-channel-row={c.key}>
          <span className="flex-1 basis-28 text-sm font-semibold">{c.name}</span>
          <span className="text-sm tabular-nums">{c.value}</span>
          <ChipText chip={c.chip} />
        </div>
      ))}
      <p className="m-0 text-2xs text-[var(--mute)]">A dash is a channel nobody has measured yet. Its reason is beside it.</p>
      <p className="m-0 text-2xs text-[var(--mute)] pt-2 border-t border-[var(--line)]" data-production>{production}</p>
    </section>
  );
}

/**
 * Keywords that moved (2026-12-17, roadmap step 1b): the latest complete week against the one before, from the
 * positions Search Console gave for each keyword — who rose, who fell, and who fell off page one.
 */
export function KeywordMoversBox({ movers }: {
  movers: { week: string; up: MoverLine[]; down: MoverLine[]; fellOff: MoverLine[] } | null;
}) {
  return (
    <section className={`${box} flex flex-col gap-2`} data-measure-movers>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="m-0 text-base font-bold flex-1">Keywords that moved</h2>
        <Link href="/blog/keywords" className="text-xs underline">Open Keywords</Link>
      </div>
      {!movers ? (
        <p className="m-0 text-xs text-[var(--mute)]">Each keyword&apos;s place in Google is kept once a week from Search Console. Two weeks are needed to say what moved.</p>
      ) : !movers.up.length && !movers.down.length && !movers.fellOff.length ? (
        <p className="m-0 text-xs text-[var(--mute)]">Nothing moved a whole place in the week of {movers.week}.</p>
      ) : (
        <>
          <p className="m-0 text-2xs text-[var(--mute)]">The week of {movers.week} against the week before, from Search Console. A lower number is higher in Google.</p>
          {[["Fell off page one", movers.fellOff, "down"], ["Up", movers.up, "up"], ["Down", movers.down, "down"]].map(([title, list, tone]) => (list as MoverLine[]).length ? (
            <div key={title as string} className="flex flex-col gap-1 pt-2 border-t border-[var(--line)]" data-movers={title as string}>
              <span className="text-xs font-bold">{title as string}</span>
              {(list as MoverLine[]).map((m) => (
                <div key={m.phrase} className="flex flex-wrap items-center gap-1.5 text-sm" data-mover={m.phrase}>
                  <span className="flex-1 basis-28 min-w-0 truncate" title={m.phrase}>{m.phrase}</span>
                  <span className="font-mono tabular-nums text-xs">{m.text}</span>
                  {m.change && <ChipText chip={{ text: m.change, tone: tone as "up" | "down" }} />}
                </div>
              ))}
            </div>
          ) : null)}
        </>
      )}
    </section>
  );
}

export type MoverLine = { phrase: string; text: string; change: string | null };

export function NotesBox({ notes, editor, back, today }: { notes: Array<{ day: string; text: string; later: boolean }>; editor: boolean; back: string; today: string }) {
  return (
    <section className={`${box} flex flex-col gap-2`} id="chart-notes" data-measure-notes>
      <h2 className="m-0 text-base font-bold">Notes on the chart</h2>
      {notes.length === 0 && <p className="m-0 text-xs text-[var(--mute)]">No notes in the weeks on the chart.</p>}
      {notes.map((n, i) => (
        <p key={i} className="m-0 text-sm leading-snug">
          <b>{n.day}</b> {n.text}
          {n.later && <span className="text-xs text-[var(--mute)]"> · Not on the chart yet: its numbers haven&apos;t arrived.</span>}
        </p>
      ))}
      {editor && (
        <form action={addChartNoteAction} className="flex flex-wrap gap-2 pt-1" data-chart-note-form>
          <input type="hidden" name="back" value={back} />
          <input type="text" name="text" maxLength={NOTE_MAX} required aria-label="A note for the chart" placeholder="What happened this week"
            className="flex-1 basis-40 min-w-0 min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]" />
          <input type="date" name="day" defaultValue={today} max={today} required aria-label="The day it happened"
            className="min-h-11 text-sm px-2 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]" />
          <SubmitButton className="btn min-h-11" pendingText="Adding…">Add</SubmitButton>
        </form>
      )}
    </section>
  );
}
