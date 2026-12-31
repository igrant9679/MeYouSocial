import Link from "next/link";
import { ChevronRight, Languages } from "lucide-react";
import { translateArticleAction } from "@/app/actions/blog-translate";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SubmitButton } from "@/components/SubmitButton";
import { STEP_LABEL, type Step } from "@/lib/articles-view";
import { db } from "@/lib/db";
import { bodyKey, readTranslationNote, TRANSLATE_JOB, versionsOf } from "@/lib/translate-article";
import { languagesLeft } from "@/lib/translate-text";
import { languageName } from "@/lib/writing-language";

/** How long a version that couldn't be made is still said on the card. */
const FAILED_SHOWN_MS = 2 * 86_400_000;
const nameOf = (code: string) => (code ? languageName(code) : "Another language");

// An article's versions in other languages, and the button that makes one (lib/translate-article.ts).

const stepWord = (status: string) => STEP_LABEL[status as Step] ?? status;

/** Above the text of a version: what it was made from, and what to look at before it goes on. */
export async function TranslationNotice({ workspaceId, postId }: { workspaceId: string; postId: string }) {
  const v = await versionsOf(workspaceId, postId);
  // The note, not the link: deleting the original takes the link away, and the text still has to be read.
  const note = readTranslationNote(v?.post.translationNote ?? null);
  if (!v || !note) return null;
  // A version can be made from another version; one from before that was noted was made from the first article.
  const source = note.from ?? v.post.translationOfId;
  const from = source ? await db.blogPost.findFirst({ where: { id: source, workspaceId }, select: { id: true, title: true, body: true } }) : null;
  const waiting = v.post.status === "drafting" && !v.post.publishedAt;
  const changed = !!from && bodyKey(from.body) !== note.source;
  return (
    <div className="card mb-4 text-xs" style={waiting ? { borderColor: "var(--amber-on)" } : undefined} data-translation-notice={waiting ? "waiting" : "on"}>
      <p className="m-0">
        <Languages className="w-4 h-4 inline-block mr-1.5 align-text-bottom" aria-hidden />
        Made in {languageName(v.own)} from {from ? <Link href={`/blog/${from.id}`} className="underline font-semibold">{from.title}</Link> : "an article that has since been deleted"}.
        {waiting && <> <strong>It waits here until someone sends it to review.</strong> Have a person who knows {languageName(v.own)} read it first.</>}
        {changed && " That article has changed since this was made, and the changes aren't in it."}
      </p>
      {waiting && note.figures.length > 0 && (
        <p className="m-0 mt-1.5" style={{ color: "var(--amber-on)" }} data-figures>
          Check these figures. They are in that article and weren&apos;t found here, perhaps because they are written as words: {note.figures.join(", ")}.
        </p>
      )}
    </div>
  );
}

export async function LanguageVersions({ workspaceId, postId, editor }: { workspaceId: string; postId: string; editor: boolean }) {
  const v = await versionsOf(workspaceId, postId);
  if (!v?.post.body) return null;
  const jobs = await db.job.findMany({
    where: { name: TRANSLATE_JOB, workspaceId, refId: { startsWith: `${v.root}:` } },
    orderBy: { createdAt: "desc" }, take: 40,
    select: { refId: true, state: true, error: true, progress: true, finishedAt: true },
  });
  const latest = new Map<string, (typeof jobs)[number]>();
  for (const j of jobs) { const to = j.refId!.slice(v.root.length + 1); if (!latest.has(to)) latest.set(to, j); }
  const made = v.others.map((o) => o.language);
  const going = [...latest].filter(([to, j]) => !made.includes(to) && (j.state === "queued" || j.state === "running"));
  const now = new Date();
  const failed = [...latest].filter(([to, j]) => !made.includes(to) && j.state === "failed" && !!j.finishedAt && now.getTime() - j.finishedAt.getTime() < FAILED_SHOWN_MS);
  const left = languagesLeft(v.own, [...made, ...going.map(([to]) => to)]);
  if (!editor && !v.others.length) return null;
  const summary = v.others.length ? `Also in ${v.others.map((o) => (o.language ? languageName(o.language) : "another language")).join(", ")}` : going.length ? `Making ${languageName(going[0][0])}…` : v.own ? `This one is in ${languageName(v.own)}` : "This one isn't in English";
  return (
    <details id="languages" className="card group/l scroll-mt-24 !py-2.5" open={going.length > 0 || failed.length > 0} data-languages>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm">
        <span className="font-semibold">Another language</span>
        <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{summary}</span>
        <ChevronRight className="w-4 h-4 text-[var(--mute)] transition-transform group-open/l:rotate-90" aria-hidden />
      </summary>
      <div className="flex flex-col gap-2.5 mt-2.5 text-xs">
        {v.others.length > 0 && (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {v.others.map((o) => (
              <li key={o.id} data-version={o.language}>
                <span className="font-semibold">{nameOf(o.language)}</span> · <Link href={`/blog/${o.id}`} className="underline">{o.title}</Link>{" "}
                <span className="text-[var(--mute)]">· {stepWord(o.status)}{o.id === v.root ? " · the original" : ""}</span>
              </li>
            ))}
          </ul>
        )}
        {going.map(([to, j]) => (
          <p key={to} className="m-0" role="status" data-making={to}>Making the version in {languageName(to)}{j.state === "running" && j.progress > 0 ? `, ${Math.round(j.progress * 100)}% done` : ""}. You can leave this page.</p>
        ))}
        {going.length > 0 && <AutoRefresh seconds={8} />}
        {failed.map(([to, j]) => (
          <p key={to} className="m-0" style={{ color: "var(--rose-on)" }} data-translate-failed={to}>{j.error || `The version in ${languageName(to)} wasn't made. Try again.`}</p>
        ))}
        {editor && left.length > 0 && (
          <form action={translateArticleAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={postId} />
            <label className="flex flex-col gap-1">
              <span className="text-2xs text-[var(--mute)]">Language</span>
              <select name="to" defaultValue={left.includes("es") ? "es" : left[0]} className="text-xs">
                {left.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
              </select>
            </label>
            <SubmitButton className="btn sm" pendingText="Starting…">Make it</SubmitButton>
            <span className="text-2xs text-[var(--mute)] basis-full">
              A new article with this one&apos;s text, titles, keywords, sources and pictures. This one doesn&apos;t change. The new one stays in {STEP_LABEL.drafting.toLowerCase()} until
              someone sends it to review.
            </span>
          </form>
        )}
      </div>
    </details>
  );
}
