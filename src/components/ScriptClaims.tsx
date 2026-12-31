import Link from "next/link";
import { ChevronDown, CircleAlert } from "lucide-react";
import { settleScriptClaimAction } from "@/app/actions/script-claims";
import { SubmitButton } from "@/components/SubmitButton";
import type { ScriptSays } from "@/lib/script-claims-run";

/** Over a script's words: what it says and nobody gave its writer, each with a person's two answers (lib/script-claims.ts). ⚠ Never inside another form. */
export function ScriptClaims({ scriptId, says, editor, written }: { scriptId: string; says: ScriptSays; editor: boolean; /** The script has words. */ written: boolean }) {
  const n = says.claims.length + (says.title ? 1 : 0);
  if (!n) return null;
  const say = (claim: string, what: "fine" | "reword", label: string, pending: string, title: string) => (
    <form action={settleScriptClaimAction}>
      <input type="hidden" name="scriptId" value={scriptId} />
      <input type="hidden" name="claim" value={claim} />
      <input type="hidden" name="say" value={what} />
      <SubmitButton className="btn sm" pendingText={pending} title={title}>{label}</SubmitButton>
    </form>
  );
  const fine = (c: string) => say(c, "fine", "It's fine", "Saving…", "It is true and may be said, or it's an example. It won't be listed again");
  return (
    <details className="rounded-lg border border-[var(--line)] text-xs" open={n <= 3} data-script-claims={n}>
      <summary className="cursor-pointer list-none px-3 min-h-11 flex items-center gap-2 font-semibold">
        <CircleAlert className="w-4 h-4 text-[var(--amber-on)]" aria-hidden />
        <span className="flex-1">{n === 1 ? "One statement has no source" : `${n} statements have no source`}</span>
        <ChevronDown className="w-4 h-4 text-[var(--mute)]" aria-hidden />
      </summary>
      <div className="px-3 pb-3 flex flex-col gap-2">
        <p className="m-0 text-[var(--mute)]">
          Check {n === 1 ? "this" : "these"} {written ? "before filming" : "before the script is written"}: {n === 1 ? "it isn't" : "they aren't"} on Brand, in the channel&apos;s own description or memory, in this script&apos;s plan or in its sources. A true figure about your own company belongs on <Link href="/brand#different" className="underline">Brand</Link>: no script lists it then.
        </p>
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {says.title && (
            <li className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2" data-script-claim="title">
              <span className="flex-[1_1_100%] break-words"><b>In the title:</b> {says.title}</span>
              {editor && <Link href={`/scripts/${scriptId}?tab=script&open=settings`} className="btn sm">Change the title</Link>}
              {editor && fine(says.title)}
            </li>
          )}
          {says.claims.map((c) => (
            <li key={c} className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2" data-script-claim="text">
              <span className="flex-[1_1_100%] break-words">{c}</span>
              {editor && say(c, "reword", "Say it without this", "Rewriting…", "The AI rewrites this one sentence without the figure or claim. The script as it was stays under Versions")}
              {editor && fine(c)}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
