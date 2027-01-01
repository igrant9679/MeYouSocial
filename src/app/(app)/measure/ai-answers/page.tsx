import Link from "next/link";
import { askNowAction, ideaFromAnswerAction } from "@/app/actions/ai-answers";
import { AutoRefresh } from "@/components/AutoRefresh";
import { BuyerQuestions } from "@/components/BuyerQuestions";
import { EmptyState } from "@/components/EmptyState";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { ResearchResultLink, ShowSelected } from "@/components/ResearchResultLink";
import { SubmitButton } from "@/components/SubmitButton";
import { canEdit, requireMembership } from "@/lib/acl";
import { AI_ANSWERS_PAGE, ASSISTANT_NAME, MAX_QUESTIONS, answered, byQuestion, isAssistant, isNamed, missingLines, namedLine, openAt, resultOf, sinceBefore, type Tally } from "@/lib/ai-answers";
import { askedFor, assistantsFor, liveRound, shownRounds } from "@/lib/ai-answers-run";
import { db } from "@/lib/db";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatZonedMoment } from "@/lib/zoned-dates";

// Measure → AI answers (2027-01-01): do AI assistants name the company when a buyer asks? One screen: a head line with Ask now
// (the one filled button, once there are questions), what came back, the questions with the one pressed opened beside them, who
// else is named and which sites the answers come from, and the questions themselves folded at the foot.

const list = (l: string[]) => new Intl.ListFormat("en").format(l);
const nameOf = (a: string) => (isAssistant(a) ? ASSISTANT_NAME[a] : a);

function Mark({ hue, children }: { hue: "green" | "amber" | "mute"; children: React.ReactNode }) {
  return <span className="text-2xs font-bold px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap" style={hue === "mute" ? { background: "var(--panel)", color: "var(--mute)" } : { background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{children}</span>;
}

/** Names with how many answers each is in, the company's own in its colour. */
function Counts({ title, note, rows, of, empty }: { title: string; note: string; rows: Tally[]; of: number; empty: string }) {
  return (
    <section className="card flex-[1_1_20rem] min-w-0">
      <h2 className="text-base font-semibold m-0">{title}</h2>
      <p className="text-xs text-[var(--mute)] mt-0.5 mb-2">{note}</p>
      {!rows.length ? <p className="text-sm m-0">{empty}</p> : (
        <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
          {rows.slice(0, 10).map((t) => (
            <li key={t.name} className="flex items-center gap-3 text-sm">
              <span className="basis-2/5 min-w-0 truncate" title={t.name}>{t.name}{t.ours && <b style={{ color: "var(--green-on)" }}> (you)</b>}</span>
              <span className="flex-1 h-2 rounded-full bg-[var(--panel)] overflow-hidden" aria-hidden><span className="block h-full rounded-full" style={{ width: `${Math.max(4, (t.n / Math.max(1, of)) * 100)}%`, background: t.ours ? "var(--green)" : "var(--blue)" }} /></span>
              <span className="tabular-nums text-xs w-14 text-right shrink-0">{t.n} of {of}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function AiAnswersPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const editor = canEdit(membership.role);
  const [{ asked, own, weekly }, assistants, live, tz] = await Promise.all([
    askedFor(workspace.id), assistantsFor(workspace.id), liveRound(workspace.id), getPostingTimeZone(workspace.id).catch(() => "UTC"),
  ]);
  const { shown, prior, failed } = await shownRounds(workspace.id, live);
  const told = shown ? byQuestion(shown.rows, own) : [], result = shown ? resultOf(shown.rows, own) : null;
  const change = shown && prior ? sinceBefore(shown.rows, prior.rows, own) : null;
  const at = openAt(sp.open, told), open = told[at] ?? null;
  const idea = open ? await db.blogIdea.findFirst({ where: { workspaceId: workspace.id, title: { equals: open.question.slice(0, 200), mode: "insensitive" }, status: { not: "rejected" } }, select: { id: true } }) : null;
  const first = !asked.questions.length;
  const form = <BuyerQuestions key={JSON.stringify([asked, weekly])} questions={asked.questions} also={asked.also} weekly={weekly} admin={membership.role === "ADMIN"} company={own.names[0] ?? workspace.name} max={MAX_QUESTIONS} first={first} />;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">AI answers</h1>
          <p className="text-xs text-[var(--mute)] m-0">Whether AI assistants name your company when a buyer asks them a question.</p>
        </div>
        {editor && !first && (
          <form action={askNowAction}><SubmitButton className="btn primary sm" pendingText="Starting…" disabled={!!live || !assistants.length}>{live ? "Asking…" : "Ask now"}</SubmitButton></form>
        )}
      </div>

      {!assistants.length && (
        <div className="card mb-3 text-sm" style={{ background: "var(--amber-soft)" }} data-no-assistant>
          No AI key is saved for this workspace, so there is nobody to ask. {membership.role === "ADMIN" ? <Link href="/admin/api-keys" className="font-semibold underline">Add one under Settings → Keys</Link> : "An admin adds one under Settings → Keys."}
        </div>
      )}
      {live && (
        <div className="card mb-3 text-sm" role="status" data-asking>
          <AutoRefresh seconds={8} />
          {`Asking ${list(assistants.map(nameOf))} your ${asked.questions.length} question${asked.questions.length === 1 ? "" : "s"}. It takes a few minutes, and this page updates by itself.${shown ? " Below is what they said last time." : ""}`}
        </div>
      )}

      {failed && (
        <div className="card mb-3 text-sm" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-round-failed>
          <p className="m-0 font-semibold">{`Nobody answered when they were asked again on ${formatZonedMoment(failed.at, tz)}. What stands below is from the time before.`}</p>
          {missingLines(failed.rows).map((l) => <p key={l} className="m-0 mt-1">{l}</p>)}
        </div>
      )}

      {first ? (
        editor ? <div className="card max-w-3xl">{form}</div> : <EmptyState line="No questions yet." note="An editor or admin writes the questions your buyers would ask, and this page shows who the assistants name." action={null} />
      ) : !result ? (
        !live && <EmptyState line="Not asked yet." note={editor ? `${asked.questions.length} question${asked.questions.length === 1 ? " is" : "s are"} ready. Press Ask now to put them to ${assistants.length ? list(assistants.map(nameOf)) : "the assistants"}.` : "An editor or admin can ask them."} action={null} />
      ) : (
        <div data-ai-result>
          <div className="card mb-3">
            <p className="text-lg font-semibold m-0" data-named-line>{namedLine(result)}</p>
            <p className="text-sm mt-1 mb-0">
              {[
                change ? (change.is === change.was ? `The same as the time before, over the ${change.of === 1 ? "one answer" : `${change.of} answers`} that can be compared.` : `Over the ${change.of} answers that can be compared, it was ${change.was} the time before and ${change.is} now.`) : "",
                result.answers ? `Your website was read for ${result.readUs === 0 ? "none of them" : `${result.readUs} of them`}.` : "",
              ].filter(Boolean).join(" ")}
            </p>
            {missingLines(shown!.rows).map((l) => <p key={l} className="text-sm mt-1 mb-0" style={{ color: "var(--amber-on)" }} data-missing>{l}</p>)}
            <p className="text-xs text-[var(--mute)] mt-1 mb-0">{`Asked ${formatZonedMoment(shown!.at, tz)}${weekly ? ", and again every week" : ""}. The same question can get another answer tomorrow, and the assistant on somebody's phone also knows where they are and what they asked before.`}</p>
          </div>

          <div className="flex flex-wrap items-start gap-3 mb-3">
            <nav className="card !py-1.5 flex-[1_1_22rem] min-w-0" aria-label="Questions">
              {told.map((t, i) => (
                <ResearchResultLink key={t.question} pane="answer" href={`${AI_ANSWERS_PAGE}?open=${i}`} current={!!open && i === at} data-question={i}
                  className="flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)] text-sm" style={i === at ? { background: "var(--accent-soft)" } : undefined}>
                  <span className="flex-1 min-w-0">{t.question}</span>
                  {!t.got ? <Mark hue="mute">No answer</Mark> : t.named ? <Mark hue="green">{t.got === 1 ? "Named" : `Named in ${t.named} of ${t.got}`}</Mark> : <Mark hue="amber">Not named</Mark>}
                </ResearchResultLink>
              ))}
            </nav>
            {open && (
              <section id="answer" className="card flex-[1_1_26rem] min-w-0 md:sticky md:under-strip scroll-mt-24 flex flex-col gap-3" data-answer-open>
                <ShowSelected at={open.question} pane="answer" />
                <h2 className="text-base font-semibold m-0">{open.question}</h2>
                {open.rows.map((r) => (
                  <div key={r.assistant} className="border-t border-[var(--line)] pt-3 flex flex-col gap-1.5 text-sm" data-assistant={r.assistant}>
                    <div className="flex items-center gap-2"><b className="flex-1">{nameOf(r.assistant)}</b>{!answered(r) ? <Mark hue="mute">No answer</Mark> : isNamed(r.answer, own) ? <Mark hue="green">Names you</Mark> : <Mark hue="amber">Doesn&apos;t name you</Mark>}</div>
                    {!answered(r) ? <p className="m-0 text-[var(--mute)]">{`There is none this time: ${r.problem ?? "it gave no answer"}.`}</p> : (
                      <>
                        {r.names?.length ? <p className="m-0"><b>Names:</b> {r.names.join(", ")}</p> : r.names ? <p className="m-0">It names no company or product at all.</p> : null}
                        {r.sources.length ? <p className="m-0"><b>Sites it read:</b> {r.sources.filter((s, i, a) => a.findIndex((x) => x.host === s.host) === i).slice(0, 8).map((s, i) => <span key={s.host}>{i ? ", " : ""}<a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline break-words">{s.host}</a></span>)}</p> : <p className="m-0">It names no sites it read.</p>}
                        <details><summary className="cursor-pointer font-semibold py-1">Read its answer</summary><div className="mt-1 max-h-96 overflow-y-auto rounded-lg border border-[var(--line)] p-3"><MarkdownMessage content={r.answer} /></div></details>
                      </>
                    )}
                  </div>
                ))}
                {editor && open.got > 0 && (
                  <div className="border-t border-[var(--line)] pt-3 text-sm flex flex-wrap items-center gap-3">
                    {idea ? <><span className="flex-1 basis-60">This question is on your Ideas board already.</span><Link href={`/ideas/article/${idea.id}`} className="btn sm">Open the idea</Link></> : <>
                      <span className="flex-1 basis-60">{open.named < open.got ? "An assistant can only name what it finds. An article that answers this question fully gives it something to find." : "You are named here. An article that answers it fully helps to keep it that way."}</span>
                      <form action={ideaFromAnswerAction}><input type="hidden" name="question" value={open.question} /><SubmitButton className="btn sm" pendingText="Adding…">Make an article idea</SubmitButton></form>
                    </>}
                  </div>
                )}
              </section>
            )}
          </div>

          <div className="flex flex-wrap items-start gap-3 mb-3">
            {result.namesIn ? <Counts title="Who else is named" note="Companies and products the answers name, by how many answers they are in." rows={result.rivals} of={result.namesIn} empty="The answers name no other company." />
              : <section className="card flex-[1_1_20rem] min-w-0 text-sm"><h2 className="text-base font-semibold m-0">Who else is named</h2><p className="mt-1 mb-0">Who else is named couldn&apos;t be read this time. The answers themselves are above.</p></section>}
            <Counts title="Where the answers come from" note="Sites the assistants read. Being written about there is one way to be found." rows={result.sites} of={result.answers} empty="The assistants name no sites they read." />
          </div>
        </div>
      )}

      {!first && (
        <details className="card mb-3" data-questions-fold>
          <summary className="cursor-pointer font-semibold text-sm">{`The questions (${asked.questions.length})`}{weekly ? <span className="font-normal text-[var(--mute)]"> · asked every week</span> : null}</summary>
          <div className="mt-3 max-w-3xl">{editor ? form : <ol className="m-0 pl-5 text-sm">{asked.questions.map((q) => <li key={q} className="py-0.5">{q}</li>)}</ol>}</div>
        </details>
      )}
      {assistants.length > 0 && (
        <p className="text-xs text-[var(--mute)] mt-3 mb-0 max-w-3xl" data-cost>
          {`Publisher asks ${list(assistants.map(nameOf))}, the assistants this workspace has an AI key for, word for word and with their own web search on. Every answer runs one or more searches, and Google, Anthropic and OpenAI charge the key's account between 1 and 1.5 cents a search besides the text itself.${asked.questions.length ? ` ${asked.questions.length} question${asked.questions.length === 1 ? "" : "s"} to ${assistants.length} assistant${assistants.length === 1 ? "" : "s"} is ${asked.questions.length * assistants.length} answer${asked.questions.length * assistants.length === 1 ? "" : "s"}.` : ""}`}
        </p>
      )}
    </div>
  );
}
