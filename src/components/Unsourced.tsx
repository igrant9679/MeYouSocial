import Link from "next/link";
import { settleUnsourcedAction } from "@/app/actions/unsourced";
import { SubmitButton } from "@/components/SubmitButton";
import { StateChip } from "@/components/StageShell";
import { db } from "@/lib/db";
import { STEP_HUE, STEP_LABEL, articleHref, type Step } from "@/lib/articles-view";
import { FIELDS } from "@/lib/take-out";
import { READ_AT_MOST, unsourcedArticles, type Unsourced } from "@/lib/unsourced";

/** On an article: what it states with nothing to show for it, each with a person's two answers. ⚠ Never inside another form. */
export function UnsourcedList({ of, editor }: { of: Unsourced; editor: boolean }) {
  const { id: postId, claims, status, fields } = of;
  const at = (c: string) => { const f = fields.find((x) => x.claim === c); return f && <b>{FIELDS[f.where]}: </b>; };
  const say = (list: string[], what: "ask" | "fine", label: string, title: string) => (
    <form action={settleUnsourcedAction}>
      <input type="hidden" name="id" value={postId} />
      <input type="hidden" name="say" value={what} />
      {list.map((c) => <input key={c} type="hidden" name="claim" value={c} />)}
      <SubmitButton className="btn sm" pendingText="Saving…" title={title}>{label}</SubmitButton>
    </form>
  );
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--line)] p-2.5 text-xs" data-unsourced>
      <h3 className="text-xs font-semibold m-0">{claims.length === 1 ? "One statement has no source" : `${claims.length} statements have no source`}</h3>
      <p className="m-0 text-[var(--mute)]">
        The article states {claims.length === 1 ? "this" : "these"} with no link beside it, and it isn&apos;t on Brand or in an expert&apos;s answers. A figure about your own company belongs on <Link href="/brand#different">Brand</Link>: it leaves every article&apos;s list then.
        {fields.length > 0 && " The text of the article doesn't say what its title or its search and share texts state here: change those, or give them a source."}
        {status !== "published" && " A statement you list as needing a source holds the article until it is sourced or taken out."}
      </p>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {claims.map((c) => (
          <li key={c} className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2" data-unsourced-claim>
            <span className="flex-[1_1_100%] break-words">{at(c)}{c}</span>
            {editor && say([c], "ask", "It needs a source", "Lists it under Citations, where you can find a source or take it out")}
            {editor && say([c], "fine", "It's fine", "An example, or common knowledge. It won't be listed again")}
          </li>
        ))}
      </ul>
      {editor && claims.length > 1 && <div className="border-t border-[var(--line)] pt-2">{say(claims, "ask", `All ${claims.length} need a source`, "Lists every one of them under Citations")}</div>}
    </div>
  );
}

/** On a finished article in the Inbox, where the next press puts it on the website: what it states and nobody has a source for. */
export async function UnsourcedNote({ postId }: { postId: string }) {
  const post = await db.blogPost.findUnique({ where: { id: postId }, select: { workspaceId: true } });
  const [of] = post ? await unsourcedArticles(post.workspaceId, postId) : [];
  if (!of) return null;
  const n = of.claims.length;
  return (
    <p className="text-xs m-0 break-words" style={{ color: "var(--amber-on)" }} data-unsourced-note={n}>
      It states {n === 1 ? "something" : `${n} things`} nobody has a source for: “{of.claims[0].slice(0, 200).replace(/\.$/, "")}”{n > 1 ? `, and ${n - 1} more` : ""}. Decide before it goes on the website: <Link href={claimsHref(postId)} className="underline">Look at {n === 1 ? "it" : "them"}</Link>.
    </p>
  );
}

/** Where an article lists them. */
const claimsHref = (postId: string) => `${articleHref(postId, "review").replace(/#.*$/, "")}#citations`;

const SHOWN = 6;

/** On the Articles overview: which articles have such statements, the ones nearest to going out first. */
export async function UnsourcedSection({ workspaceId, total }: { workspaceId: string; total: number }) {
  const list = await unsourcedArticles(workspaceId);
  if (!list.length) return null;
  const row = (p: (typeof list)[number]) => (
    <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-unsourced-row={p.id}>
      <StateChip label={STEP_LABEL[p.status as Step] ?? p.status} hue={STEP_HUE[p.status as Step] ?? "zebra"} />
      <div className="flex-[1_1_18rem] min-w-0">
        <Link href={`/blog/${p.id}`} className="text-sm font-semibold hover:underline line-clamp-1">{p.title}</Link>
        <div className="text-2xs text-[var(--mute)] line-clamp-1">{p.claims.length === 1 ? "1 statement" : `${p.claims.length} statements`}: “{p.claims[0]}”</div>
      </div>
      <Link href={claimsHref(p.id)} className="btn sm">Look at {p.claims.length === 1 ? "it" : "them"}</Link>
    </li>
  );
  return (
    <section className="card mb-4" aria-labelledby="unsourced" data-unsourced-articles>
      <h2 id="unsourced" className="text-sm font-semibold m-0">Statements with no source</h2>
      <p className="text-2xs text-[var(--mute)] m-0 mb-1">
        {list.length === 1 ? "One article states" : `${list.length} articles state`} a figure, a study or a client story with nothing to show for it. Say which need a source: your text stays as it is.{total > READ_AT_MOST && ` Only the ${READ_AT_MOST} articles changed last are read.`}
      </p>
      <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">{list.slice(0, SHOWN).map(row)}</ul>
      {list.length > SHOWN && (
        <details className="border-t border-[var(--line)]">
          <summary className="min-h-11 flex items-center cursor-pointer text-xs font-semibold">{list.length - SHOWN} more</summary>
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">{list.slice(SHOWN).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
