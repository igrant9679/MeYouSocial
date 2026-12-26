import { ExternalLink, Search } from "lucide-react";
import { findSourceAction, verifyCitationAction } from "@/app/actions/blog";
import { SubmitButton } from "@/components/SubmitButton";
import { foundLine, readFound, VERDICT_WORDS } from "@/lib/find-source";
import { formatDay } from "@/lib/zoned-dates";

/**
 * Find a source for one claim (lib/find-source.ts): the button, and under it what the last look found, each page with
 * the words that back the claim. Used on an article's Review and in the Inbox. Use this page is the same step as
 * pasting the address and pressing Verify; nothing is chosen for anyone.
 */
export function SourceFinder({ id, found: json, stayBack, usedBack }: { id: string; found: string | null; stayBack?: string; usedBack?: string }) {
  const found = readFound(json);
  return (
    <div className="flex flex-col gap-2 min-w-0 basis-full" data-source-finder={id}>
      <form action={findSourceAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={id} />
        {stayBack && <input type="hidden" name="back" value={stayBack} />}
        <SubmitButton className="btn sm" pendingText="Searching and reading pages…" title="Searches the web, reads the pages, and shows the ones that back this claim, with the words that do">
          <Search className="w-3.5 h-3.5" aria-hidden /> {found ? "Look again" : "Find a source"}
        </SubmitButton>
        {!found && <span className="text-2xs text-[var(--mute)]">Takes up to a minute. You pick; nothing is added by itself.</span>}
      </form>
      {found && (
        <p className="text-xs m-0 break-words" role="status" data-found-line>{foundLine(found)}</p>
      )}
      {found && found.candidates.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col gap-2" data-candidates>
          {found.candidates.map((c) => {
            const v = VERDICT_WORDS[c.verdict];
            return (
              <li key={c.url} className="rounded-lg border border-[var(--line)] p-2.5 flex flex-col gap-1.5 text-xs min-w-0" data-candidate={c.verdict}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="px-1.5 py-0.5 rounded-full font-semibold" style={{ background: `var(--${v.hue}-soft)`, color: `var(--${v.hue}-on)` }}>{v.label}</span>
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline inline-flex items-center gap-1 min-w-0 break-words">{c.title} <ExternalLink className="w-3 h-3 shrink-0" aria-hidden /></a>
                </div>
                <span className="text-2xs text-[var(--mute)]">{c.site}{c.published ? ` · published ${formatDay(new Date(`${c.published}T12:00:00Z`), "UTC")}` : ""}</span>
                <blockquote className="m-0 pl-2.5 border-l-2 border-[var(--line-2)] leading-relaxed break-words">“{c.passage}”</blockquote>
                {c.why && <span className="text-[var(--mute)]">{c.why}</span>}
                {c.verdict !== "contradicts" && (
                  <form action={verifyCitationAction}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="sourceUrl" value={c.url} />
                    {usedBack && <input type="hidden" name="back" value={usedBack} />}
                    <SubmitButton className="btn sm" pendingText="Adding…" title="Links this page after the sentence and marks the claim verified">Use this page</SubmitButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
