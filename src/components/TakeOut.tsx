import { Eraser } from "lucide-react";
import { findTakeOutAction, takeOutAction } from "@/app/actions/take-out";
import { SubmitButton } from "@/components/SubmitButton";
import { readTakeOut, shown } from "@/lib/take-out";
import { diffWords } from "@/lib/text-diff";

/**
 * For a question or a claim nobody can back (lib/take-out.ts): find what the article says that rests on it, show it struck
 * out, and take it out when a person says so. ⚠ Never inside another form.
 */
export function TakeOut({ kind, id, takeOut: json, stayBack, doneBack }: { kind: "finding" | "claim"; id: string; takeOut: string | null; stayBack?: string; doneBack?: string }) {
  const t = readTakeOut(json);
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
      {t && t.edits.length > 0 && (
        <div className="rounded-lg border border-[var(--line)] p-2.5 flex flex-col gap-2.5 min-w-0">
          <p className="m-0 font-semibold" role="status" data-take-out-line>{t.edits.length === 1 ? "One place rests on this." : `${t.edits.length} places rest on this.`} What is struck out would go:</p>
          <ul className="m-0 p-0 list-none flex flex-col gap-2">
            {t.edits.map((e, i) => {
              const s = shown(e);
              const added = s.then ? diffWords(s.now, s.then).right.some((x) => x.kind === "add") : false;
              return (
                <li key={i} className="min-w-0 flex flex-col gap-0.5" data-take-out-edit>
                  <span className="text-2xs text-[var(--mute)]">{s.where}</span>
                  <span className="leading-relaxed break-words">
                    {s.then
                      ? diffWords(s.now, s.then).left.map((x, j) => <span key={j}>{j > 0 && " "}{x.kind === "del" ? <del style={{ color: "var(--rose-on)" }}>{x.text}</del> : x.text}</span>)
                      : <del style={{ color: "var(--rose-on)" }}>{s.now}</del>}
                  </span>
                  {added && <span className="leading-relaxed break-words"><strong>It would read:</strong> {s.then}</span>}
                </li>
              );
            })}
          </ul>
          <form action={takeOutAction} className="flex flex-wrap items-center gap-2">
            {hidden(doneBack)}
            <input type="hidden" name="at" value={t.at} />
            <SubmitButton className="btn sm" pendingText="Taking it out…">Take it out of the article</SubmitButton>
            <span className="text-2xs text-[var(--mute)]">The text as it is now stays under Versions.</span>
          </form>
        </div>
      )}
      {!!t?.left?.length && (
        <div className="flex flex-col gap-1 min-w-0" data-take-out-left>
          <p className="m-0" role="status">{t.edits.length ? "It is also said here" : "It is said here"}, where taking words out isn&apos;t enough. Reword {t.left.length === 1 ? "it" : "them"} yourself in the article:</p>
          <ul className="m-0 pl-4 flex flex-col gap-0.5">{t.left.map((l, i) => <li key={i} className="break-words"><span className="text-[var(--mute)]">{l.where}:</span> {l.now}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
