import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { FormatChip, Tag } from "@/components/IdeaChips";
import { IdeaSortBar } from "@/components/IdeaSortBar";
import { SubmitButton } from "@/components/SubmitButton";
import { decideSortedAction, sortIdeasAction, undoSortedAction } from "@/app/actions/idea-sort";
import { draftingBlockers, isHeld, weeklyPace } from "@/lib/idea-blockers";
import { BECAUSE, canUndo, lineUp, startsAs, type Choice, type Entry } from "@/lib/idea-sort";
import { sortedOf, waitingIdeas, type Row } from "@/lib/idea-sort-run";
import { SOURCE_LABEL } from "@/lib/idea-history";
import { ideaLines } from "@/lib/idea-turns-run";
import { REVIEW_PATH, reviewHref } from "@/lib/ideas-review";
import { formatDay } from "@/lib/zoned-dates";

// All the waiting ideas on one page, each with a suggested yes or no and why (lib/idea-sort.ts). Opening it asks no AI: the
// suggestions are kept until the ideas are decided. Nothing is decided before the button at the foot is pressed.

const CHOICES: { value: Choice; label: string; on: string }[] = [
  { value: "approve", label: "Approve", on: "has-[:checked]:bg-[var(--green-soft)] has-[:checked]:text-[var(--green-on)]" },
  { value: "reject", label: "Reject", on: "has-[:checked]:bg-[var(--rose-soft)] has-[:checked]:text-[var(--rose-on)]" },
  { value: "leave", label: "Leave it", on: "has-[:checked]:bg-[var(--panel)] has-[:checked]:text-[var(--ink)]" },
];

export default async function SortIdeasPage() {
  const { workspace, membership, user } = await requireMembership();
  const editor = canEdit(membership.role);
  const [waiting, sorted, pace] = await Promise.all([waitingIdeas(workspace.id), sortedOf(workspace.id), paceSays(workspace.id)]);
  const { yes, no, ask, unread } = lineUp(waiting, sorted);
  const read = yes.length + no.length + ask.length;
  const undo = editor && canUndo(sorted, user.id);

  return (
    <div data-sort-page>
      <div className="mb-3 flex flex-wrap items-center gap-2" data-page-head>
        <Link href={REVIEW_PATH} className="btn sm"><ArrowLeft className="w-3.5 h-3.5" /> One at a time</Link>
        <h1 className="font-mono font-bold text-xl leading-tight m-0">Sort the waiting ideas</h1>
        <span className="font-mono text-2xs px-2 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-sort-count><b className="tabular-nums">{waiting.length}</b> waiting</span>
        <span className="flex-1" />
        {undo && (
          <form action={undoSortedAction}>
            <SubmitButton className="btn sm" pendingText="Taking it back…" title="Puts the ideas you just approved or rejected here back to waiting" data-sort-undo>Undo my last press</SubmitButton>
          </form>
        )}
        {editor && read > 0 && (
          <form action={sortIdeasAction}>
            <input type="hidden" name="again" value="1" />
            <SubmitButton className="btn sm" pendingText="Reading them…" title="Forget these suggestions and ask again, for example after you changed Brand or your Topics" data-sort-again>Suggest again</SubmitButton>
          </form>
        )}
      </div>

      {waiting.length === 0 ? (
        <section className="card flex flex-wrap items-center gap-3" data-sort-empty>
          <p className="m-0 text-sm font-semibold flex-1 min-w-48">Nothing is waiting for a yes or no.</p>
          <Link href="/ideas" className="btn primary">Back to the board</Link>
        </section>
      ) : (
        <>
          {unread.length > 0 && (
            <section className="card mb-3 flex flex-wrap items-center gap-3" data-sort-unread={unread.length}>
              <p className="m-0 text-sm flex-1 min-w-60">
                {read === 0
                  ? "Publisher reads every waiting idea against what your company does, your Topics and what you already have, and suggests a yes or a no with the reason. You change what you see differently and decide them all with one press."
                  : `${unread.length} ${unread.length === 1 ? "idea has" : "ideas have"} no suggestion yet.`}
              </p>
              {editor ? (
                <form action={sortIdeasAction}>
                  <SubmitButton className={read === 0 ? "btn primary" : "btn"} pendingText="Reading them… this can take a minute" data-sort-read>
                    <Sparkles className="w-4 h-4" /> {read === 0 ? `Suggest what to do with ${unread.length === 1 ? "it" : `all ${unread.length}`}` : unread.length === 1 ? "Read it too" : `Read these ${unread.length} too`}
                  </SubmitButton>
                </form>
              ) : <span className="text-xs text-[var(--mute)]">An editor can ask for suggestions.</span>}
            </section>
          )}
          {read > 0 && (
            // Keyed by what it shows: after a press the choices start from what is suggested now.
            <form action={decideSortedAction} id="sort-ideas" key={`${sorted.at}:${sorted.last?.at ?? ""}:${read}`}>
              <Group title="Suggested: approve" hue="green" rows={yes} editor={editor} note={pace} />
              <Group title="Suggested: reject" hue="rose" rows={no} editor={editor} note="A rejected idea stays on the board under Rejected, and you can bring it back." />
              <Group title="Your call" hue="amber" rows={ask} editor={editor} note="Publisher leaves these to you; the reason is under each. Press a title to open the idea and change its words." />
              {editor && <IdeaSortBar />}
            </form>
          )}
        </>
      )}
    </div>
  );
}

function Group({ title, hue, rows, editor, note }: { title: string; hue: "green" | "rose" | "amber"; rows: (Row & { e: Entry })[]; editor: boolean; note: string | null }) {
  if (!rows.length) return null;
  return (
    <section className="card mb-3" aria-label={title} data-sort-group={title}>
      <h2 className="font-mono font-bold text-base m-0" style={{ color: `var(--${hue}-on)` }}>{title} <span className="tabular-nums">({rows.length})</span></h2>
      {note && <p className="text-xs text-[var(--mute)] m-0 mt-0.5">{note}</p>}
      <ul className="list-none m-0 mt-2 p-0 flex flex-col">
        {rows.map(({ key, title: t, card: c, e }) => {
          const topic = c.format === "video" ? c.row.workspaceTopic?.name : c.row.topic?.name;
          const origin = c.format === "video" ? (c.row.sourceVideoId ? SOURCE_LABEL.research : null) : SOURCE_LABEL[c.row.source];
          return (
            <li key={key} className="py-3 border-t border-[var(--line)] flex flex-wrap items-start gap-x-4 gap-y-2" data-sort-row={key}>
              <div className="min-w-0 flex-1 basis-80 flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <FormatChip format={c.format} channel={c.format === "video" ? c.row.channel.name : undefined} />
                  {topic && <Tag hue="indigo">{topic}</Tag>}
                  {e.because && <Tag hue="rose">{BECAUSE[e.because]}</Tag>}
                  {e.left && <Tag hue="amber" title="You looked at this suggestion before and left the idea waiting">left waiting</Tag>}
                  <span className="text-2xs text-[var(--mute)]">{origin ? `${origin} · ${formatDay(c.createdAt)}` : formatDay(c.createdAt)}</span>
                </span>
                <Link href={reviewHref({}, { at: key })} className="text-sm font-semibold leading-snug break-words">{t}</Link>
                <p className="m-0 text-xs break-words" data-sort-why>{e.why}{e.of ? <span className="text-[var(--mute)]">{` Same as: ${e.of}`}</span> : null}</p>
              </div>
              {editor && (
                <fieldset className="m-0 p-0 border border-[var(--line-2)] rounded-lg flex overflow-hidden shrink-0" data-sort-choice>
                  <legend className="sr-only">{`What to do with ${t}`}</legend>
                  {CHOICES.map((o) => (
                    <label key={o.value} className={`px-3 py-2 text-xs font-semibold cursor-pointer text-[var(--mute)] border-l first-of-type:border-l-0 border-[var(--line-2)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 ${o.on}`}>
                      <input type="radio" name={`d:${key}`} value={o.value} defaultChecked={startsAs(e) === o.value} className="sr-only" />
                      {o.label}
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What a yes sets off here, so nobody approves thirty without knowing. */
async function paceSays(workspaceId: string): Promise<string> {
  const [blockers, pace] = await Promise.all([draftingBlockers(workspaceId), weeklyPace(workspaceId)]);
  const lines = await ideaLines(workspaceId, blockers);
  const one = (f: "article" | "social", name: string) => {
    if (isHeld(blockers[f])) return `Approved ${name} wait for somebody to press Draft now.`;
    const ahead = lines[f].turns.size;
    return `Approved ${name} are written in turn${pace[f] ? `, ${pace[f]} a week` : ""}${ahead ? `; ${ahead} ${ahead === 1 ? "is" : "are"} in line already` : ""}.`;
  };
  return `${one("article", "articles")} ${one("social", "posts")} A video waits for somebody to write its script.`;
}
