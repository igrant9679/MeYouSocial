import { Eraser } from "lucide-react";
import { findTakeOutAction, takeOutAction } from "@/app/actions/take-out";
import { SubmitButton } from "@/components/SubmitButton";
import { readTakeOut, shown, WORDS_MAX, type Edit } from "@/lib/take-out";
import { diffWords } from "@/lib/text-diff";

/** One place as it reads now, with what would go struck out. */
export function Struck({ edit }: { edit: Edit }) {
  const s = shown(edit);
  const words = s.then ? diffWords(s.now, s.then) : null;
  return (
    <>
      <span className="text-2xs text-[var(--mute)]">{s.where}</span>
      <span className="leading-relaxed break-words">
        {words
          ? words.left.map((x, j) => <span key={j}>{j > 0 && " "}{x.kind === "del" ? <del style={{ color: "var(--rose-on)" }}>{x.text}</del> : x.text}</span>)
          : <del style={{ color: "var(--rose-on)" }}>{s.now}</del>}
      </span>
      {words?.right.some((x) => x.kind === "add") && <span className="leading-relaxed break-words"><strong>It would read:</strong> {s.then}</span>}
    </>
  );
}

/**
 * For a question or a claim nobody can back (lib/take-out.ts): find what the article says that rests on it, show it struck
 * out, and take it out when a person says so. ⚠ Never inside another form.
 */
export function TakeOut({ kind, id, takeOut: json, stayBack, doneBack }: { kind: "finding" | "claim"; id: string; takeOut: string | null; stayBack?: string; doneBack?: string }) {
  const kept = readTakeOut(json);
  // What one look for all the questions found is shown above them (TakeOutAll), not a second time here.
  const t = kept?.all ? null : kept;
  const left = t?.left ?? [];
  // A heading, a title or a cell gets a box for its new words; a paragraph is changed in the editor.
  const boxes = left.some((l) => l.put);
  const hidden = (back?: string) => (
    <>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      {back && <input type="hidden" name="back" value={back} />}
    </>
  );
  return (
    <div className="flex flex-col gap-2 min-w-0 basis-full text-xs" data-take-out={id}>
      <form action={findTakeOutAction} className="flex flex-wrap items-center gap-2">
        {hidden(stayBack)}
        <SubmitButton className="btn sm" pendingText="Reading the article…" title="Shows what the article says that rests on this, and how it would read without it. Nothing changes yet.">
          <Eraser className="w-3.5 h-3.5" aria-hidden /> {t ? "Look again" : "Nobody can back this up"}
        </SubmitButton>
        {!t && <span className="text-2xs text-[var(--mute)]">Shows what would come out of the article. Nothing changes until you say so.</span>}
      </form>
      {t && (t.problem || (!t.edits.length && !t.left?.length)) && (
        <p className="m-0" role="status" data-take-out-line>
          {t.problem ?? (kind === "finding" ? "The article says nothing that rests on this, so there is nothing to take out. You can dismiss the question." : "That sentence wasn't found in the article any more. You can drop the claim.")}
        </p>
      )}
      {t && (t.edits.length > 0 || boxes) && (
        <form key={t.at} action={takeOutAction} className="rounded-lg border border-[var(--line)] p-2.5 flex flex-col gap-2.5 min-w-0">
          {hidden(doneBack)}
          <input type="hidden" name="at" value={t.at} />
          {t.edits.length > 0 && (
            <>
              <p className="m-0 font-semibold" role="status" data-take-out-line>{t.edits.length === 1 ? "One place rests on this." : `${t.edits.length} places rest on this.`} What is struck out would go:</p>
              <ul className="m-0 p-0 list-none flex flex-col gap-2">
                {t.edits.map((e, i) => <li key={i} className="min-w-0 flex flex-col gap-0.5" data-take-out-edit><Struck edit={e} /></li>)}
              </ul>
            </>
          )}
          {left.length > 0 && (
            <>
              <p className="m-0 font-semibold" role="status">{t.edits.length ? "It is also said here" : "It is said here"}, where taking words out isn&apos;t enough:</p>
              <ul className="m-0 p-0 list-none flex flex-col gap-2" data-take-out-left>
                {left.map((l, i) => (
                  <li key={i} className="min-w-0 flex flex-col gap-1">
                    <span className="break-words"><span className="text-[var(--mute)]">{l.where}:</span> {l.now}</span>
                    {l.put
                      ? <input name="words" dir="auto" defaultValue={l.then ?? ""} maxLength={WORDS_MAX} aria-label={`New words instead of “${l.now}”`} placeholder="New words. Empty leaves it as it is." className="w-full text-xs" />
                      : <><input type="hidden" name="words" value="" /><span className="text-2xs text-[var(--mute)]">Reword this one yourself in the article.</span></>}
                  </li>
                ))}
              </ul>
              {left.some((l) => l.then) && <p className="m-0 text-2xs text-[var(--mute)]">The new words are a suggestion. Change them, or empty a box to leave that place as it is.</p>}
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton className="btn sm" pendingText="Changing the article…">{t.edits.length ? "Take it out of the article" : "Use the new words"}</SubmitButton>
            <span className="text-2xs text-[var(--mute)]">The text as it is now stays under Versions.</span>
          </div>
        </form>
      )}
      {t && !t.edits.length && !boxes && left.length > 0 && (
        <div className="flex flex-col gap-1 min-w-0" data-take-out-left>
          <p className="m-0" role="status">It is said here, where taking words out isn&apos;t enough. Reword {left.length === 1 ? "it" : "them"} yourself in the article:</p>
          <ul className="m-0 pl-4 flex flex-col gap-0.5">{left.map((l, i) => <li key={i} className="break-words"><span className="text-[var(--mute)]">{l.where}:</span> {l.now}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
