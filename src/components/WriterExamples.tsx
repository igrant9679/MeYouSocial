import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { leaveOutExampleAction } from "@/app/actions/social-examples";
import { bare, WORKED, type Example, type pickWorked } from "@/lib/social/feed-memory";
import { perfHref } from "@/lib/measure-tabs-view";
import { formatDay } from "@/lib/zoned-dates";

/** What the post writer is told about the company's own feed, on Social performance: the examples it learns from, and a way to take one out. */
export function WriterExamples({ worked, editor, timeZone, back }: { worked: ReturnType<typeof pickWorked>; editor: boolean; timeZone: string; back: string }) {
  const { examples, leftOut, measured, usual } = worked;
  const why = measured < WORKED.minMeasured
    ? `No examples yet: ${measured} sent post${measured === 1 ? " has" : "s have"} results in the last ${WORKED.windowDays} days, and it takes ${WORKED.minMeasured} to say what is usual.`
    : `No examples yet: none of the ${measured} posts with results earned at least twice the usual ${usual} and ${WORKED.least} or more.`;
  return (
    <section id="examples" className="card !py-2.5 mb-4 scroll-mt-24" aria-label="What the post writer learns from">
      <h2 className="text-sm font-semibold m-0">What the post writer learns from</h2>
      <p className="text-xs text-[var(--mute)] mt-0.5 mb-1.5">
        Publisher&apos;s own post writer sees your latest posts, so it doesn&apos;t say the same thing in the same words again
        {examples.length ? `, and up to ${WORKED.told} of these posts, those on the same Topic first. It learns how they are written and takes no fact or figure from them.` : "."}
      </p>
      {examples.length === 0 && leftOut.length === 0 ? <p className="text-xs m-0" data-examples-none>{why}</p> : (
        <ul className="list-none p-0 m-0">
          {[...examples.map((e) => ({ e, out: false })), ...leftOut.map((e) => ({ e, out: true }))].map(({ e, out }) => (
            <Row key={e.id} e={e} out={out} usual={usual} editor={editor} timeZone={timeZone} back={back} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ e, out, usual, editor, timeZone, back }: { e: Example; out: boolean; usual: number | null; editor: boolean; timeZone: string; back: string }) {
  const times = e.times === null ? "" : `, ${(Math.round(e.times * 10) / 10).toLocaleString("en-GB")}× the usual ${usual}`;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 border-t border-[var(--line)]" data-example={out ? "out" : "in"}>
      <div className="flex-[1_1_16rem] min-w-0">
        <Link href={perfHref({ open: e.id })} className={`text-xs block truncate hover:underline ${out ? "text-[var(--mute)]" : ""}`}>{bare(e.text)}</Link>
        <span className="text-2xs text-[var(--mute)]">{e.engagement.toLocaleString("en-GB")} engagements{times} · {formatDay(e.sentAt, timeZone)}{out ? " · left out" : ""}</span>
      </div>
      {editor && (
        <form action={leaveOutExampleAction}>
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="use" value={out ? "1" : ""} />
          <input type="hidden" name="back" value={back} />
          <SubmitButton className="btn sm whitespace-nowrap" pendingText="Saving…">{out ? "Use it again" : "Leave it out"}</SubmitButton>
        </form>
      )}
    </li>
  );
}
