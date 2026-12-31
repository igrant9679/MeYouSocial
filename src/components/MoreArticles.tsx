import { TickMore } from "@/components/TickMore";
import { othersFor, type Other } from "@/lib/link-group-data";
import type { Part } from "@/lib/link-group";
import { howFar, nextPart } from "@/lib/link-group";

/** One link for several articles (lib/link-group.ts): the ticks where an admin makes it, and the list its reader sees. */

const asks = (o: Other) => `${o.questions} question${o.questions === 1 ? "" : "s"}`;

/** What to read before a finished article leaves: questions nobody answered, statements nobody has a source for. */
function toRead(o: Other): string | null {
  const what = [o.questions ? `${asks(o)} still open` : null, o.bare ? `${o.bare} statement${o.bare === 1 ? "" : "s"} with no source` : null].filter(Boolean);
  return what.length ? `${what.join(", ")}: read it before you send it` : null;
}

/** In the form that makes a link: this workspace's other articles that can go along. Nothing when there are none. */
export async function MoreArticles({ kind, postId }: { kind: "article-questions" | "article-handoff"; postId: string }) {
  const others = await othersFor(kind, postId);
  if (!others.length) return null;
  return (
    <TickMore
      head={kind === "article-questions" ? "Ask about these articles too, in the same link" : "Send these finished articles too, in the same link"}
      rows={others.map((o) => ({ id: o.id, title: o.title, note: kind === "article-questions" ? asks(o) : toRead(o) }))}
    />
  );
}

/** Under a link that covers more than one article: which. */
export function CoversLine({ titles }: { titles: string[] }) {
  return titles.length ? (
    <p className="text-xs text-[var(--mute)] m-0 break-words" data-link-covers={titles.length + 1}>
      The same link covers {titles.length === 1 ? "one more article" : `${titles.length} more articles`}: {titles.map((t) => `“${t}”`).join(", ")}.
    </p>
  ) : null;
}

/** For the person with the link: the articles it covers, how far they are, and the way to each. */
export function PartsList({ parts, path, done }: { parts: Part[]; path: "q" | "w"; /** What a finished one is: "Sent", "Live". */ done: string }) {
  if (!parts.length) return null;
  return (
    <nav className="card text-left" aria-label="The articles in this link" data-link-parts={parts.length}>
      <p className="text-xs font-semibold m-0 mb-1">{parts.length === 1 ? "Also in this link" : `${parts.length} articles in this link · ${howFar(parts)}`}</p>
      <ol className="flex flex-col divide-y divide-[var(--line)] m-0 p-0 list-none">
        {parts.map((p) => (
          <li key={p.token} className="flex items-start gap-2 py-2 text-sm" data-link-part={p.state}>
            <span className="min-w-0 flex-1 break-words">
              {p.here ? <b aria-current="page">{p.title}</b> : p.state === "done" ? p.title : <a href={partHref(path, p.token)} className="underline">{p.title}</a>}
            </span>
            <span className="text-xs shrink-0" style={{ color: p.state === "done" ? "var(--green-on)" : "var(--mute)" }}>
              {p.state === "done" ? `${done} ✓` : p.state === "later" ? "Not ready yet" : p.here ? "This page" : "To do"}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Opened from the list, so not counted as another opening of the link. */
const partHref = (path: "q" | "w", token: string) => `/${path}/${encodeURIComponent(token)}?from=list`;

/** After one is sent: straight on to the next. */
export function NextPart({ parts, path }: { parts: Part[]; path: "q" | "w" }) {
  const next = nextPart(parts);
  return next ? <a href={partHref(path, next.token)} className="btn primary w-full !text-base !py-3 !whitespace-normal" data-link-next>Next: {next.title}</a> : null;
}
