import { ChevronRight, Sparkles } from "lucide-react";
import { articleNotesAction } from "@/app/actions/blog";
import { NotesBox } from "@/components/NotesBox";
import { SubmitButton } from "@/components/SubmitButton";
import { alsoLine, alsoNamed, namedFrom, namedLine, NOTES_HINT, notesLine } from "@/lib/article-notes-text";
import { notesOf } from "@/lib/article-notes";
import { countWords } from "@/lib/canvas/duration";
import { db } from "@/lib/db";
import { companyFacts } from "@/lib/unsourced";

/** What the article is written from, for editors only: it may be a private conversation. */
export async function NotesCard({ workspaceId, postId, title, body, status, asked, canWrite }: { workspaceId: string; postId: string; title: string; body: string | null; status: string; /** Opened from a link to it (`?notes=1`). */ asked: boolean; /** The same rule as the Generate draft button's. */ canWrite: boolean }) {
  const [notes, experts] = await Promise.all([notesOf(workspaceId, postId), db.smeProfile.findMany({ where: { workspaceId, kind: "expert" }, select: { name: true } })]);
  const names = notes && body ? namedLine(namedFrom(notes, body, experts.map((e) => e.name))) : null;
  const also = notes && body ? alsoLine(alsoNamed(notes, body, `${title}\n${await companyFacts(workspaceId)}`)) : null;
  return (
    <details id="notes" className="card group/n scroll-mt-24 !py-2.5" open={!body || !!names || asked} data-notes-card>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm">
        <span className="font-semibold">Your notes</span>
        <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{notes ? `${notesLine(countWords(notes))} to write this article from` : "a recording, a document or a few lines to write this article from"}</span>
        <ChevronRight className="w-4 h-4 text-[var(--mute)] transition-transform group-open/n:rotate-90" aria-hidden />
      </summary>
      {names && <p className="text-xs mt-2.5 mb-0" style={{ color: "var(--amber-on)" }} data-notes-named>{names}</p>}
      {also && <p className="text-xs text-[var(--mute)] mt-2.5 mb-0" data-notes-also>{also}</p>}
      <form key={notes.length} data-keep={`notes:${postId}`} action={articleNotesAction} className="flex flex-col gap-2.5 mt-2.5 text-xs">
        <input type="hidden" name="id" value={postId} />
        <NotesBox value={notes} rows={notes ? 10 : 6} label="What you already have: a recording or transcript of a call, a document, or what you know about this" hint={NOTES_HINT} />
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && <SubmitButton name="do" value="write" className="btn sm" pendingText="Working… a draft takes up to three minutes"><Sparkles className="w-3.5 h-3.5" aria-hidden /> {body ? "Save and write the draft again from them" : "Save and write the draft from them"}</SubmitButton>}
          <SubmitButton name="do" value="save" className="btn sm" pendingText="Saving…">Save the notes only</SubmitButton>
          {body && canWrite && <span className="text-2xs text-[var(--mute)]">Writing again replaces the text{status === "published" ? ", and it goes back through review; the live page stays as it is until then" : status === "final_approval" ? ", and it goes back through review" : ""}. The text as it is stays under Versions.</span>}
        </div>
      </form>
    </details>
  );
}
