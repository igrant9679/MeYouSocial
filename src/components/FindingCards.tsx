import { NOTES_LABEL } from "@/lib/article-notes-text";
import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import {
  addFindingToIdeasAction,
  answerFindingAction,
  applyFindingAction,
  dismissFindingAction,
  generateFindingsAction,
  weaveFindingAction,
} from "@/app/actions/blog-findings";
import { AnswerBox } from "@/components/AnswerBox";
import { TakeOut } from "@/components/TakeOut";
import { TakeOutAll } from "@/components/TakeOutAll";
import { LookForAnswers } from "@/components/LookForAnswers";
import { SayAnswers } from "@/components/SayAnswers";
import { AskSomeone, SentBy } from "@/components/AskSomeone";
import { leftOutOf } from "@/lib/find-answers";
import { foundWaiting, webAsks } from "@/lib/web-answers";
import { answeredBy, lastSent, notSaved, parseQuestions, readSuggested, wasAsked, type Asked } from "@/lib/ask-expert";

/**
 * The recommendation card — Optimize → "Address these". One shape for every
 * finding, three treatments by kind:
 *   mechanical → the proposed addition shown as a diff, then Apply
 *   knowledge  → two or three questions; the answers become a proposal AND
 *                land in the Experts profile, so they are asked once
 *   strategic  → Add to ideas
 * Every card can be dismissed with a reason; a dismissed finding is not
 * re-raised for that article. Nothing touches the article until a verb is
 * pressed — Assist's rule, one level up. Server-rendered forms throughout.
 */

export type FindingRow = {
  id: string;
  source: string;
  kind: string;
  title: string;
  detail: string | null;
  proposal: string | null;
  anchor: string | null;
  questions: string;
  answers: string | null;
  suggested: string | null;
  looked: string | null;
  takeOut: string | null;
  createdAt: Date;
  status: string;
  reason: string | null;
};

const KIND_STYLE: Record<string, { label: string; bg: string; fg: string }> = {
  mechanical: { label: "Apply", bg: "var(--green-soft)", fg: "var(--green-on)" },
  knowledge: { label: "Answer", bg: "var(--amber-soft)", fg: "var(--amber-on)" },
  strategic: { label: "Idea", bg: "var(--violet-soft)", fg: "var(--violet-on)" },
};
const SOURCE_LABEL: Record<string, string> = {
  eeat: "E-E-A-T",
  content_gap: "Content gap",
  entity_coverage: "Entity coverage",
};

function savedAnswers(json: string | null): string[] {
  try { return JSON.parse(json ?? "[]") as string[]; } catch { return []; }
}

const unsaved = (f: FindingRow) => notSaved(readSuggested(f.suggested, parseQuestions(f.questions).length), savedAnswers(f.answers));

/**
 * Until 2026-12-31 a box left blank was dropped from the saved answers, so the next answer took its question in the
 * passage. Such a row has fewer answers than questions: its passage is worth a read.
 */
const mayBeMismatched = (f: FindingRow) => f.kind === "knowledge" && !!f.answers && savedAnswers(f.answers).length < parseQuestions(f.questions).length;
function Mismatched({ f }: { f: FindingRow }) {
  return mayBeMismatched(f) ? <p className="text-xs mt-1 mb-0" style={{ color: "var(--amber-on)" }} data-mismatched>One question was left blank here before 31 Dec 2026, when an answer could be matched to the wrong question. Read the passage against your answers: {savedAnswers(f.answers).map((a) => `“${a}”`).join(" · ")}</p> : null;
}

/** What a colleague sent that nobody saved: changed, left out, or here only after the question was closed. */
function NotSaved({ f }: { f: FindingRow }) {
  return unsaved(f).map((s, i) => (
    <p key={i} className="text-xs text-[var(--ink)] mt-1 mb-0 whitespace-pre-wrap break-words" data-not-saved>{s.by} sent this through the link, and it wasn&apos;t saved as it was: “{s.a}”</p>
  ));
}

function Proposal({ html, anchor }: { html: string; anchor: string | null }) {
  return (
    <div className="mt-2">
      <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] mb-1">
        Proposed addition{anchor ? <> · after “{anchor}”</> : <> · at the end</>}
      </div>
      {/* Escaped on purpose: this is a preview of what will be inserted, not a
          render of it — the author reads the markup they are approving. */}
      <pre className="text-2xs leading-relaxed whitespace-pre-wrap break-words rounded-lg p-2.5 overflow-x-auto" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
        {html.split("\n").map((line) => `+ ${line}`).join("\n")}
      </pre>
    </div>
  );
}

function DismissForm({ id }: { id: string }) {
  return (
    <form action={dismissFindingAction} className="flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <input name="reason" placeholder="why? (optional)" className="text-2xs w-36" aria-label="Reason for dismissing" />
      <SubmitButton className="btn sm" pendingText="…">Dismiss</SubmitButton>
    </form>
  );
}

export function FindingCards({
  postId,
  findings,
  searchReal,
  canEdit,
  ask,
}: {
  postId: string;
  findings: FindingRow[];
  searchReal: boolean;
  canEdit: boolean;
  /** For "Someone else knows the answer? Ask them" under the open questions. */
  ask: { title: string; asked: Asked | null; admin: boolean; origin: string; timeZone: string };
}) {
  const open = findings.filter((f) => f.status === "open" || f.status === "answered");
  const waiting = open.filter((f) => f.kind === "knowledge" && f.status === "open");
  const done = findings.filter((f) => f.status !== "open" && f.status !== "answered");
  const order = { knowledge: 0, mechanical: 1, strategic: 2 } as Record<string, number>;
  open.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {canEdit && (
          <form action={generateFindingsAction}>
            <input type="hidden" name="postId" value={postId} />
            <SubmitButton className="btn primary" pendingText="Reviewing…">
              {findings.length ? "Look again" : "Find what to improve"}
            </SubmitButton>
          </form>
        )}
        <span className="text-xs text-[var(--mute)]">
          E-E-A-T, entity coverage and content gaps, as cards you can act on.
          {!searchReal && (
            <> Content gaps need real search data — turn free public sources on, or add a Tavily, Serper or Exa key, under <Link href="/admin/api-keys" className="underline">Settings → Keys</Link>.</>
          )}
        </span>
      </div>

      {findings.length === 0 && (
        <p className="text-xs text-[var(--mute)]">Nothing reviewed yet. Findings you dismiss won&apos;t come back for this article.</p>
      )}

      {canEdit && (waiting.length > 0 || ask.asked) && (
        <div className="mb-2 flex flex-col gap-2">
          {waiting.length > 0 && (
            <LookForAnswers postId={postId} looked={waiting.map((f) => f.looked)} timeZone={ask.timeZone}
              waiting={foundWaiting(waiting.flatMap((f) => readSuggested(f.suggested, parseQuestions(f.questions).length)))}
              web={webAsks(waiting.map((f) => { const questions = parseQuestions(f.questions); return { questions, suggested: readSuggested(f.suggested, questions.length), looked: f.looked }; }))}
              left={waiting.reduce((n, f) => { const qs = parseQuestions(f.questions).length; return n + qs - readSuggested(f.suggested, qs).filter(Boolean).length; }, 0)} />
          )}
          {waiting.length > 0 && <SayAnswers key={postId} postId={postId} press="Answer under each question" />}
          <TakeOutAll postId={postId} questions={waiting.map((f) => ({ id: f.id, title: f.title, takeOut: f.takeOut, waiting: readSuggested(f.suggested, parseQuestions(f.questions).length).some(Boolean) }))}
            askedName={ask.asked && waiting.some((f) => wasAsked(ask.asked!.since, f) && !answeredBy(readSuggested(f.suggested, parseQuestions(f.questions).length))) ? ask.asked.name : null} />
          <AskSomeone postId={postId} questions={waiting.map((f) => ({ createdAt: f.createdAt, n: parseQuestions(f.questions).length }))} {...ask} />
        </div>
      )}

      {open.length > 0 && (
        <ul className="flex flex-col gap-2 m-0 p-0">
          {open.map((f) => {
            const style = KIND_STYLE[f.kind] ?? KIND_STYLE.mechanical;
            const questions = parseQuestions(f.questions);
            const sent = readSuggested(f.suggested, questions.length);
            const leftOut = f.kind === "knowledge" && f.status === "answered" && f.proposal ? leftOutOf(f.proposal, ask.title, questions.map((q) => q.q), savedAnswers(f.answers)) : [];
            return (
              <li key={f.id} className="rounded-xl border border-[var(--line)] p-3">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="font-mono text-micro font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: style.bg, color: style.fg }}>
                    {f.kind}
                  </span>
                  <span className="font-mono text-micro text-[var(--mute)]">{SOURCE_LABEL[f.source] ?? f.source}</span>
                  {f.status === "answered" && <span className="font-mono text-micro text-[var(--mute)]">· answered</span>}
                </div>
                <div className="text-sm font-semibold leading-snug">{f.title}</div>
                {f.detail && <p className="text-xs text-[var(--mute)] mt-0.5 mb-0">{f.detail}</p>}

                {/* knowledge, unanswered: the interview */}
                {f.kind === "knowledge" && f.status === "open" && canEdit && (
                  // ⚠ Dismiss is a sibling form, never inside this one: a nested form is dropped by the parser and its
                  // button would send the answers.
                  <div className="mt-2 flex flex-col gap-2">
                    <form data-keep={`finding:${f.id}`} action={answerFindingAction} className="flex flex-col gap-2">
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="seen" value={lastSent(sent)} />
                    {questions.map((q, i) => (
                      <AnswerBox key={i} name={`a${i}`} at={`${f.id}:${i}`} label={q.q} waiting={sent[i]} note={sent[i] && <SentBy sent={sent[i]} timeZone={ask.timeZone} />} />
                    ))}
                    <div className="flex items-center gap-2 flex-wrap">
                      <SubmitButton className="btn primary sm" pendingText="Saving and writing…">Answer</SubmitButton>
                      <span className="text-micro text-[var(--mute)]">Your answers are saved to the Experts profile, so you&apos;re asked once.{sent.some((s) => s?.found && s.by === NOTES_LABEL) ? " What comes from your notes stays with this article." : ""}{sent.some((s) => s?.web) ? " What a public page says stays with this article, with a link to the page." : ""}</span>
                    </div>
                    </form>
                    <TakeOut kind="finding" id={f.id} takeOut={f.takeOut} />
                    <DismissForm id={f.id} />
                  </div>
                )}

                {/* knowledge, answered: the woven proposal, or a retry */}
                {f.kind === "knowledge" && f.status === "answered" && (
                  <div className="mt-1">
                    {f.proposal ? (
                      <Proposal html={f.proposal} anchor={f.anchor} />
                    ) : (
                      <p className="text-xs mt-1" style={{ color: "var(--amber-on)" }}>{f.reason ?? "Answers saved."}</p>
                    )}
                    {canEdit && leftOut.length > 0 && (
                      <p className="text-xs mt-1 mb-0 break-words" style={{ color: "var(--amber-on)" }} data-left-out>
                        {`This passage doesn't seem to use: ${leftOut.map((a) => `“${a.length > 160 ? `${a.slice(0, 160).trimEnd()}…` : a}”`).join(" · ")} ${leftOut.length === 1 ? "It is" : "They are"} kept with the question. Write the passage again, or add it to the text yourself.`}
                      </p>
                    )}
                    {canEdit && <><NotSaved f={f} /><Mismatched f={f} /></>}
                    {canEdit && (
                      <div className="flex items-center gap-2 flex-wrap mt-2">
                        {f.proposal ? (
                          <form action={applyFindingAction}>
                            <input type="hidden" name="id" value={f.id} />
                            <SubmitButton className="btn primary sm" pendingText="Applying…">Apply</SubmitButton>
                          </form>
                        ) : (
                          <form action={weaveFindingAction}>
                            <input type="hidden" name="id" value={f.id} />
                            <SubmitButton className="btn sm" pendingText="Writing…">Weave again</SubmitButton>
                          </form>
                        )}
                        {leftOut.length > 0 && (
                          <form action={weaveFindingAction}>
                            <input type="hidden" name="id" value={f.id} />
                            <SubmitButton className="btn sm" pendingText="Writing…">Write it again</SubmitButton>
                          </form>
                        )}
                        <span className="flex-1" />
                        <DismissForm id={f.id} />
                      </div>
                    )}
                  </div>
                )}

                {/* mechanical: diff then Apply */}
                {f.kind === "mechanical" && f.proposal && (
                  <div>
                    <Proposal html={f.proposal} anchor={f.anchor} />
                    {canEdit && (
                      <div className="flex items-center gap-2 flex-wrap mt-2">
                        <form action={applyFindingAction}>
                          <input type="hidden" name="id" value={f.id} />
                          <SubmitButton className="btn primary sm" pendingText="Applying…">Apply</SubmitButton>
                        </form>
                        <span className="flex-1" />
                        <DismissForm id={f.id} />
                      </div>
                    )}
                  </div>
                )}

                {/* strategic: a decision, not an edit */}
                {f.kind === "strategic" && canEdit && (
                  <div className="flex items-center gap-2 flex-wrap mt-2">
                    <form action={addFindingToIdeasAction}>
                      <input type="hidden" name="id" value={f.id} />
                      <SubmitButton className="btn primary sm" pendingText="Adding…">Add to ideas</SubmitButton>
                    </form>
                    <span className="text-micro text-[var(--mute)]">Lands on the Ideas board as discovered.</span>
                    <span className="flex-1" />
                    <DismissForm id={f.id} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {done.length > 0 && (
        <details className="mt-2">
          <summary className="text-xs text-[var(--mute)] cursor-pointer">{done.length} addressed{done.some((f) => unsaved(f).length) ? " · with answers that weren't saved" : ""}</summary>
          <ul className="text-xs text-[var(--mute)] mt-1 flex flex-col gap-0.5">
            {done.map((f) => (
              <li key={f.id}>
                <span className="font-mono">{f.status}</span> — {f.title}
                {(f.status === "dismissed" || f.status === "applied") && f.reason ? <span> ({f.reason})</span> : null}
                <NotSaved f={f} />
                {f.status === "applied" && <Mismatched f={f} />}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
