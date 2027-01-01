import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { articleScriptAction } from "@/app/actions/article-script";
import { SubmitButton } from "@/components/SubmitButton";
import { scriptsOfArticle } from "@/lib/article-script";
import { ARTICLE_MIN_WORDS, fitting, lengthsFor, saidIn, USUAL_MINUTES } from "@/lib/article-script-text";
import { countWords } from "@/lib/canvas/duration";
import { getActiveChannel } from "@/lib/channel";
import { soundText } from "@/lib/newsletter-text";
import { studioState } from "@/lib/studio";

/** How long a script just written keeps its card open. */
const FRESH_MS = 10 * 60_000;

/** The video scripts made from an article, and the button that writes one (lib/article-script.ts). Only while the workspace uses Video. */
export async function VideoScriptCard({ workspaceId, postId, editor, body, retired }: { workspaceId: string; postId: string; editor: boolean; body: string | null; retired: boolean }) {
  const [studio, scripts, { channels, active }] = await Promise.all([studioState(workspaceId), scriptsOfArticle(workspaceId, postId), getActiveChannel()]);
  const can = editor && !!body && !retired;
  const lengths = can ? lengthsFor(countWords(soundText(body))) : [];
  if (!studio.show || (!can && !scripts.length)) return null;
  const ready = channels.filter((c) => c.differentiation !== null);
  const fresh = !!scripts[0] && new Date().getTime() - scripts[0].createdAt.getTime() < FRESH_MS;
  return (
    <details id="video-script" className="card group/v scroll-mt-24 !py-2.5" open={fresh} data-video-script>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm">
        <span className="font-semibold">Video script</span>
        <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{scripts.length ? `${scripts.length === 10 ? "The newest 10" : scripts.length} written from this article` : "this article as a video, in your channel's voice"}</span>
        <ChevronRight className="w-4 h-4 text-[var(--mute)] transition-transform group-open/v:rotate-90" aria-hidden />
      </summary>
      <div className="flex flex-col gap-2.5 mt-2.5 text-xs">
        {scripts.length > 0 && (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {scripts.map((s) => (
              <li key={s.id} data-script-made={s.id}>
                <Link href={`/scripts/${s.id}`} className="underline font-semibold">{s.title}</Link>{" "}
                <span className="text-[var(--mute)]">· {s.durationSeconds ? saidIn(s.durationSeconds) : "no words yet"}{ready.length > 1 ? ` · ${s.channel.name}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
        {can && !active && <p className="m-0">A script is written in a channel&apos;s voice, and none of yours is set up yet. <Link href="/channels#unfinished" className="underline">Finish a channel</Link> first.</p>}
        {can && active && !lengths.length && <p className="m-0">This article is too short for a video: it takes at least {ARTICLE_MIN_WORDS} words, and what still needs a source doesn&apos;t count.</p>}
        {can && active && lengths.length > 0 && (
          <form action={articleScriptAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={postId} />
            {ready.length > 1 ? (
              <label className="flex flex-col gap-1">
                <span className="text-2xs text-[var(--mute)]">Channel</span>
                <select name="channelId" defaultValue={active.id} className="text-xs max-w-56">{ready.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              </label>
            ) : <input type="hidden" name="channelId" value={active.id} />}
            <label className="flex flex-col gap-1">
              <span className="text-2xs text-[var(--mute)]">Length</span>
              <select name="minutes" defaultValue={fitting(USUAL_MINUTES, lengths)} className="text-xs">{lengths.map((m) => <option key={m} value={m}>About {m} minutes</option>)}</select>
            </label>
            <SubmitButton className="btn sm" pendingText="Writing… up to two minutes">{scripts.length ? "Write another" : "Write the script"}</SubmitButton>
            <span className="text-2xs text-[var(--mute)] basis-full">
              A new script in Video, with what to say and what to show. It uses only what the saved article says; what still needs a source is left out. The article doesn&apos;t change, and nothing is filmed or published.
            </span>
          </form>
        )}
      </div>
    </details>
  );
}
