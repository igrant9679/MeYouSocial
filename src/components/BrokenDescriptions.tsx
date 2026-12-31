import Link from "next/link";
import { mendDescriptionAction } from "@/app/actions/broken-descriptions";
import { SubmitButton } from "@/components/SubmitButton";
import { StateChip } from "@/components/StageShell";
import { STEP_HUE, STEP_LABEL, articleHref, type Step } from "@/lib/articles-view";
import { brokenDescriptions, type Broken } from "@/lib/broken-descriptions";

/** What a change means for articles that are live. */
const live = (list: Broken[]) => {
  const wp = list.some((b) => b.onWordPress), hand = list.some((b) => b.status === "published" && !b.onWordPress);
  return `${hand ? " A page somebody put on your site by hand changes only when they change it there." : ""}${wp ? " An article live on WordPress goes back through review; its page changes when it is published again." : ""}`;
};

/** The text as it stands, with what would go struck out. */
function Words({ b }: { b: Broken }) {
  return <p className="m-0 text-xs break-words">{b.whole ?? b.now}{b.whole ? <del className="text-[var(--rose-on)]">{b.now.slice(b.whole.length)}</del> : <span className="text-[var(--amber-on)]"> (breaks off)</span>}</p>;
}

function Buttons({ b, on }: { b: Broken; on: "article" | "list" }) {
  const press = (how: "keep" | "write", label: string, pending: string, title: string) => (
    <form action={mendDescriptionAction}>
      <input type="hidden" name="id" value={b.id} /><input type="hidden" name="was" value={b.now} /><input type="hidden" name="how" value={how} /><input type="hidden" name="on" value={on} />
      <SubmitButton className="btn sm" pendingText={pending} title={title}>{label}</SubmitButton>
    </form>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {b.whole && press("keep", "Keep the whole sentences", "Saving…", "Takes out the words that are struck out")}
      {press("write", "Write a new one", "Writing…", "The AI writes a new search description from the article")}
    </div>
  );
}

/** On an article, under Search. ⚠ Never inside another form. */
export function BrokenDescription({ of, editor }: { of: Broken; editor: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--line)] p-2.5 text-xs" data-broken-description>
      <h3 className="text-xs font-semibold m-0">The search description breaks off</h3>
      <Words b={of} />
      <p className="m-0 text-[var(--mute)]">Google shows this text under the article&apos;s title. Typed your own above? Press Save instead.{live([of])}</p>
      {editor && <Buttons b={of} on="article" />}
    </div>
  );
}

const SHOWN = 6;

/** On the Articles overview: every article whose search description breaks off. */
export async function BrokenDescriptionsSection({ workspaceId, editor }: { workspaceId: string; editor: boolean }) {
  const list = await brokenDescriptions(workspaceId);
  if (!list.length) return null;
  // One press never takes several live WordPress articles back through review.
  const all = list.filter((b) => b.whole && !b.onWordPress);
  const row = (b: Broken) => (
    <li key={b.id} className="flex flex-col gap-1.5 py-2.5" data-broken-row={b.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StateChip label={STEP_LABEL[b.status as Step] ?? b.status} hue={STEP_HUE[b.status as Step] ?? "zebra"} />
        <Link href={articleHref(b.id, "search")} className="text-sm font-semibold hover:underline line-clamp-1 flex-[1_1_18rem] min-w-0">{b.title}</Link>
      </div>
      <Words b={b} />
      {editor && <Buttons b={b} on="list" />}
    </li>
  );
  return (
    <section className="card mb-4" aria-labelledby="descriptions" data-broken-descriptions>
      <h2 id="descriptions" className="text-sm font-semibold m-0 scroll-mt-32">Search descriptions that break off</h2>
      <p className="text-2xs text-[var(--mute)] m-0 mb-1">
        Google shows this text under an article&apos;s title. {list.length === 1 ? "This one stops" : `These ${list.length} stop`} in the middle of a sentence. An article at final approval goes back to review when you change it, as after any edit.{live(list)}
      </p>
      {editor && all.length > 1 && (
        <form action={mendDescriptionAction} className="my-2">
          <input type="hidden" name="how" value="keep" />
          {all.map((b) => <span key={b.id}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="was" value={b.now} /></span>)}
          <SubmitButton className="btn sm" pendingText="Saving…" title="Takes out what is struck out below, on each of them">{`Keep the whole sentences on ${all.length === list.length ? `all ${all.length}` : `${all.length} of them`}`}</SubmitButton>
        </form>
      )}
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
