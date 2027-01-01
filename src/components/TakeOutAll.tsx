import { Eraser } from "lucide-react";
import { findAllTakeOutAction, takeOutAllAction } from "@/app/actions/take-out";
import { SubmitButton } from "@/components/SubmitButton";
import { Struck } from "@/components/TakeOut";
import { WORDS_MAX } from "@/lib/take-out";
import { ALL_FROM, together } from "@/lib/take-out-all";

/**
 * Above an article's open questions: one look for all of them (lib/take-out-all.ts). It shows everything that rests on any of
 * them, and a second press takes out what is ticked and closes the questions it settles. ⚠ Never inside another form.
 */
export function TakeOutAll({ postId, questions, askedName, stayBack, doneBack }: {
  postId: string;
  questions: { id: string; title: string; takeOut: string | null; /** Words for it wait to be checked. */ waiting: boolean }[];
  /** Somebody has a link with these questions and hasn't answered. */
  askedName?: string | null;
  stayBack?: string; doneBack?: string;
}) {
  const open = questions.filter((q) => !q.waiting);
  const t = together(open);
  if (!t && open.length < ALL_FROM) return null;
  const title = new Map(open.map((q) => [q.id, q.title]));
  const hidden = (back?: string) => (
    <>
      <input type="hidden" name="postId" value={postId} />
      {back && <input type="hidden" name="back" value={back} />}
    </>
  );
  const places = t ? t.edits.length + t.left.length : 0;
  const asked = (by: string[] | undefined) => (t!.members.length > 1 ? <span className="text-2xs text-[var(--mute)]">Asked: {(by ?? []).map((id) => title.get(id)).filter(Boolean).join(" · ")}</span> : null);
  return (
    <section className="rounded-lg border border-[var(--line)] bg-[var(--zebra)] p-3 flex flex-col gap-2.5 min-w-0 text-xs" data-take-out-all={places}>
      <div>
        <h3 className="text-sm font-semibold m-0">Nobody has the answers?</h3>
        {!t && <p className="text-[var(--mute)] mt-0.5 mb-0">Publisher reads the article once for all {open.length} questions below and shows what would come out without answers. Nothing changes until you say so.</p>}
        {askedName && <p className="mt-0.5 mb-0" data-take-out-asked>{`${askedName} was asked and may still answer.`}</p>}
      </div>
      {t && (
        <form key={t.at} action={takeOutAllAction} className="flex flex-col gap-3 min-w-0">
          {hidden(doneBack)}
          <input type="hidden" name="at" value={t.at} />
          {t.edits.length > 0 && (
            <fieldset className="m-0 p-0 border-0 min-w-0 flex flex-col gap-2">
              <legend className="p-0 mb-1 font-semibold">{t.edits.length === 1 ? "One place says" : `${t.edits.length} places say`} something nobody has backed up. What is struck out would go:</legend>
              {t.edits.map((e) => (
                <label key={e.i} className="flex items-start gap-2 min-w-0 cursor-pointer" data-take-out-edit>
                  <input type="checkbox" name="take" value={e.i} defaultChecked className="mt-0.5" />
                  <span className="min-w-0 flex flex-col gap-0.5"><Struck edit={e} />{asked(e.by)}</span>
                </label>
              ))}
            </fieldset>
          )}
          {t.left.length > 0 && (
            <div className="flex flex-col gap-2" data-take-out-left>
              <p className="m-0 font-semibold">{t.edits.length ? "It is also said here" : "It is said here"}, where taking words out isn&apos;t enough:</p>
              {t.left.map((l) => (
                <div key={l.i} className="min-w-0 flex flex-col gap-1">
                  <span className="break-words"><span className="text-[var(--mute)]">{l.where}:</span> {l.now}</span>
                  {l.put
                    ? <input name={`words_${l.i}`} dir="auto" defaultValue={l.then ?? ""} maxLength={WORDS_MAX} aria-label={`New words instead of “${l.now}”`} placeholder="New words. Empty leaves it as it is." className="w-full text-xs" />
                    : <span className="text-2xs text-[var(--mute)]">Reword this one yourself in the article. Its question stays open until then.</span>}
                  {asked(l.by)}
                </div>
              ))}
              {t.left.some((l) => l.then) && <p className="m-0 text-2xs text-[var(--mute)]">The new words are a suggestion. Change them, or empty a box to leave that place as it is.</p>}
            </div>
          )}
          {t.more.length > 0 && (
            <fieldset className="m-0 p-0 border-0 min-w-0 flex flex-col gap-1.5" data-take-out-more>
              <legend className="p-0 mb-1 font-semibold">{t.more.length === 1 ? "This question asks" : "These questions ask"} for something more. The article says nothing that rests on {t.more.length === 1 ? "it, so it" : "them, so they"} can close:</legend>
              {t.more.map((m) => (
                <label key={m.id} className="flex items-start gap-2 min-w-0 cursor-pointer">
                  <input type="checkbox" name="close" value={m.id} defaultChecked className="mt-0.5" /> <span className="min-w-0 break-words">{m.title}</span>
                </label>
              ))}
            </fieldset>
          )}
          {t.unsettled.length > 0 && (
            <div data-take-out-unsettled>
              <p className="m-0 font-semibold">{t.unsettled.length === 1 ? "This question stays" : "These questions stay"} open, because what rests on {t.unsettled.length === 1 ? "it" : "them"} couldn&apos;t be shown:</p>
              <ul className="m-0 mt-1 pl-4 flex flex-col gap-0.5">{t.unsettled.map((m) => <li key={m.id} className="break-words">{m.title}</li>)}</ul>
              <p className="m-0 mt-1 text-2xs text-[var(--mute)]">Look again, or press Nobody can back this up under the question itself.</p>
            </div>
          )}
          {(places > 0 || t.more.length > 0) && <div className="flex flex-wrap items-center gap-2">
            <SubmitButton className="btn sm" pendingText="Changing the article…">{places ? "Take it out and close the questions" : t.more.length === 1 ? "Close the question" : "Close these questions"}</SubmitButton>
            {places > 0 && <span className="text-2xs text-[var(--mute)]">Untick what should stay: its question then stays open. The text as it is now stays under Versions.</span>}
          </div>}
        </form>
      )}
      <form action={findAllTakeOutAction}>
        {hidden(stayBack)}
        <SubmitButton className="btn sm" pendingText="Reading the article…" title="One look for all the open questions. Nothing changes yet.">
          <Eraser className="w-3.5 h-3.5" aria-hidden /> {t ? "Look again" : "Show the article without them"}
        </SubmitButton>
      </form>
    </section>
  );
}
