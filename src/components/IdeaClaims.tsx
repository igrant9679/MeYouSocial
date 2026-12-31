import Link from "next/link";
import { settleIdeaClaimAction } from "@/app/actions/idea-claims";
import { SubmitButton } from "@/components/SubmitButton";
import type { IdeaFormat } from "@/lib/ideas-board";
import type { IdeaSays } from "@/lib/idea-claims";
import { LONGEST } from "@/lib/idea-claims-run";

const BECOMES: Record<IdeaFormat, string> = { article: "the article's headline", video: "the video's title", social: "the post's first line" };

/** On an idea that states a figure, a study or a result nobody has a source for (lib/idea-claims.ts). ⚠ Never inside another form. */
export function IdeaClaims({ format, id, title, why, says, editor, sources, back }: {
  format: IdeaFormat; id: string; title: string; why: string | null; says: IdeaSays; editor: boolean; /** It lists live sources. */ sources: boolean; back?: string;
}) {
  const hidden = (say: string) => (
    <>
      <input type="hidden" name="format" value={format} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="say" value={say} />
      {back && <input type="hidden" name="back" value={back} />}
    </>
  );
  const field = "w-full mt-0.5 text-sm";
  return (
    <section className="rounded-lg border p-3 flex flex-col gap-2 text-xs" style={{ borderColor: "var(--amber)" }} aria-label="No source" data-idea-claims={`${format}:${id}`}>
      <p className="m-0"><b style={{ color: "var(--amber-on)" }}>{says.title ? "Its title states something with no source." : "Its reason states something with no source."}</b> {says.title ? `It would become ${BECOMES[format]}.` : "Whoever writes this reads it."}</p>
      {says.why.map((s) => <p key={s} className="m-0 break-words" data-idea-claim-why>“{s}”</p>)}
      <p className="m-0 text-[var(--mute)]">
        {sources ? "Check its evidence: if a source there says it, it's fine. " : ""}A true figure about your own company belongs on <Link href="/brand#different" className="underline">Brand</Link>; then it isn&apos;t pointed out again.
      </p>
      {editor && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <form action={settleIdeaClaimAction}>
              {hidden("without")}
              <SubmitButton className="btn sm" pendingText="Rewriting…" title={says.title ? "The AI rewrites the title without it. The old title stays in the idea's history" : "Takes that sentence out"}>Say it without this</SubmitButton>
            </form>
            <form action={settleIdeaClaimAction}>
              {hidden("fine")}
              <SubmitButton className="btn sm" pendingText="Saving…" title="It is true and may be said, or it's an example. It won't be pointed out again">It&apos;s fine</SubmitButton>
            </form>
          </div>
          <details>
            <summary className="cursor-pointer underline decoration-dotted min-h-6">Change the words yourself</summary>
            <form action={settleIdeaClaimAction} className="flex flex-col gap-2 mt-2">
              {hidden("change")}
              <input type="hidden" name="seen" value={title} />
              <label>{format === "social" ? "The post in one line" : "Title"}<textarea key={title} name="title" defaultValue={title} rows={2} maxLength={LONGEST[format].title} required className={field} /></label>
              <label>Why it works<textarea key={why ?? ""} name="why" defaultValue={why ?? ""} rows={3} maxLength={LONGEST[format].why} className={field} /></label>
              <div><SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton></div>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
