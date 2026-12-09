import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { SelectAllBox } from "@/components/SelectAllBox";
import { CsvButton } from "@/components/CsvButton";
import { TickedBar } from "@/components/TickedBar";
import { bulkArticlesAction } from "@/app/actions/article-bulk";
import type { listArticles } from "@/lib/article-list";
import { STEP_HUE, STEP_LABEL, allHref, articlesHref, isStep, pagerLine, type ListState } from "@/lib/articles-view";
import { formatDay, formatZonedMoment } from "@/lib/zoned-dates";

/**
 * All articles as a list (E-ART-08; one toolbar with the board since 2026-12-09, the "Articles" mock-ups): the
 * table, newest edit first, and for editors the bulk bar — which appears only once something is ticked (TickedBar).
 * A server component: the bulk bar is one form whose pressed button names the action; only the ticks need JS. The
 * Scheduled column shows only when an article on the page has a date (it was always there, mostly dashes).
 */
export function ArticleList({ state, list, members, editor, admin, timeZone }: {
  state: ListState;
  list: Awaited<ReturnType<typeof listArticles>>;
  members: Array<{ userId: string; name: string }>;
  editor: boolean;
  admin: boolean;
  timeZone: string;
}) {
  const { q } = state;
  const back = articlesHref(q);
  const nameOf = new Map(members.map((m) => [m.userId, m.name]));
  const anyScheduled = list.items.some((p) => p.scheduledAt);
  const heads = ["Status", "Article", "Topic", "Focus keyword", "Reviewer", "Updated", ...(anyScheduled ? ["Scheduled"] : [])];

  if (list.items.length === 0) {
    return (
      <section className="card mb-4" data-article-list>
        <p className="text-xs text-[var(--mute)] m-0" data-articles-empty>
          No article matches these filters. <Link href="/blog?view=list" className="underline">Show every article</Link>.
        </p>
      </section>
    );
  }

  return (
    <section className="card mb-4" data-article-list>
      <form action={bulkArticlesAction} data-article-bulk>
        <input type="hidden" name="back" value={back} />
        {editor && (
          <TickedBar>
            <select name="reviewerId" defaultValue="" className="w-36 border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" aria-label="Reviewer to set">
              <option value="">No reviewer</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </select>
            <SubmitButton className="btn sm" name="op" value="assign" pendingText="Setting…">Set reviewer</SubmitButton>
            <SubmitButton className="btn sm" name="op" value="advance" pendingText="Checking…" title="In review → final approval, where the checks pass">Advance what passes</SubmitButton>
            {admin && (
              <details className="relative" data-bulk-schedule>
                <summary className="btn sm cursor-pointer list-none">Schedule…</summary>
                <div className="absolute z-20 mt-1 p-3 card !shadow-lg flex flex-col gap-2 w-64">
                  <p className="m-0 text-[var(--mute)]">Ticked articles at final approval, in the order shown, from this day — {timeZone}.</p>
                  <label>First day <input type="date" name="startDay" className="w-full border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" /></label>
                  <label>Time <input type="time" name="time" defaultValue="09:00" className="w-full border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" /></label>
                  <label>Every <input type="number" name="everyDays" defaultValue={1} min={1} max={14} className="w-16 border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" /> day(s)</label>
                  <SubmitButton className="btn primary" name="op" value="schedule" pendingText="Scheduling…">Schedule</SubmitButton>
                </div>
              </details>
            )}
            {admin && (
              <details className="relative" data-bulk-delete>
                <summary className="btn sm cursor-pointer list-none" style={{ color: "var(--rose-on)" }}>Delete…</summary>
                <div className="absolute z-20 mt-1 p-3 card !shadow-lg flex flex-col gap-2 w-64">
                  <label className="flex items-start gap-1.5"><input type="checkbox" name="confirm" value="yes" /> Yes, delete the ticked articles. Published ones are kept.</label>
                  <SubmitButton className="btn" name="op" value="delete" pendingText="Deleting…" style={{ color: "var(--rose-on)" }}>Delete</SubmitButton>
                </div>
              </details>
            )}
          </TickedBar>
        )}
        <div className="overflow-x-auto">
          <table data-csv="articles-list" className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-[var(--mute)]">
                {editor && (
                  <th className="py-1.5 px-2 w-6 border-b-2 border-[var(--line)]" data-csv-skip>
                    <SelectAllBox label="All" />
                  </th>
                )}
                {heads.map((h) => (
                  <th key={h} className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.items.map((p) => {
                const st = isStep(p.status) ? { title: STEP_LABEL[p.status], hue: STEP_HUE[p.status] } : { title: p.status, hue: "cyan" };
                return (
                  <tr key={p.id} className="odd:bg-[var(--zebra)]" data-article={p.id}>
                    {editor && (
                      <td className="py-1.5 px-2 border-b border-[var(--line)]" data-csv-skip>
                        <input type="checkbox" name="ids" value={p.id} aria-label={`Tick “${p.title}”`} />
                      </td>
                    )}
                    <td className="py-1.5 px-2 border-b border-[var(--line)] whitespace-nowrap">
                      <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: `var(--${st.hue}-soft)`, color: `var(--${st.hue}-on)` }}>{st.title}</span>
                    </td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] min-w-56">
                      <Link href={`/blog/${p.id}`} className="font-semibold hover:underline">{p.title}</Link>
                      {p.citations.length > 0 && (
                        <span className="ml-1.5 font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>{p.citations.length} unverified</span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)]">{p.topic?.name ?? "—"}</td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] text-[var(--mute)]">{p.focusKeyword ?? "—"}</td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)]">{p.reviewerId ? (nameOf.get(p.reviewerId) ?? "a former member") : "—"}</td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] font-mono whitespace-nowrap">{formatDay(p.updatedAt, timeZone)}</td>
                    {anyScheduled && <td className="py-1.5 px-2 border-b border-[var(--line)] font-mono whitespace-nowrap">{p.scheduledAt ? formatZonedMoment(p.scheduledAt, timeZone) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </form>

      <nav className="flex flex-wrap items-center gap-3 mt-3 text-xs" data-article-pages>
        {list.pages > 1 && (q.page > 1 ? <Link href={allHref(state, { page: q.page - 1 })} className="underline">← Newer</Link> : <span className="text-[var(--mute)]">← Newer</span>)}
        <span className="text-[var(--mute)]">{pagerLine(q.page, list.pages, list.total)}</span>
        {list.pages > 1 && (q.page < list.pages ? <Link href={allHref(state, { page: q.page + 1 })} className="underline">Older →</Link> : <span className="text-[var(--mute)]">Older →</span>)}
        <span className="ml-auto"><CsvButton table="articles-list" filename="articles" label="Download CSV" /></span>
      </nav>
    </section>
  );
}
