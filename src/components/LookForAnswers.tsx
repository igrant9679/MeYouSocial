import Link from "next/link";
import { BookOpenText } from "lucide-react";
import { lookForAnswersAction } from "@/app/actions/blog-findings";
import { SubmitButton } from "@/components/SubmitButton";
import { lookedLine, newestLook } from "@/lib/find-answers";
import { formatDay } from "@/lib/zoned-dates";

/** Under an article's open questions: read the company's own pages and documents for the answers (lib/find-answers.ts). */
export function LookForAnswers({ postId, looked, left, waiting, back, timeZone }: {
  postId: string; looked: (string | null)[]; /** Questions with nothing waiting in their box. */ left: number; /** Whether words found are still in a box, unsaved. */ waiting: boolean; back?: string; timeZone: string;
}) {
  const last = newestLook(looked);
  if (!left && !last) return null;
  return (
    <div className="flex flex-col gap-1.5" data-look-for-answers>
      {left > 0 && (
        <form action={lookForAnswersAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="postId" value={postId} />
          {back && <input type="hidden" name="back" value={back} />}
          <SubmitButton className="btn sm" pendingText="Reading your pages and documents…" title="Copies the words that answer a question from your own website, documents and experts' earlier answers">
            <BookOpenText className="w-3.5 h-3.5" aria-hidden /> {last ? "Look again in our pages and documents" : "Look in our pages and documents"}
          </SubmitButton>
          {!last && <span className="text-2xs text-[var(--mute)]">Takes a minute or two. What it finds waits in the boxes for you to check.</span>}
        </form>
      )}
      {left > 0 && <p className="text-2xs text-[var(--mute)] m-0">Is the answer in a call or a document of yours? <Link href={`/blog/${postId}?notes=1#notes`} className="underline" data-answers-to-notes>Put it in the article&apos;s notes</Link>, then look: they are read first.</p>}
      {last && <p className="text-xs m-0" role="status" data-looked>{formatDay(new Date(last.at), timeZone)}: {lookedLine(last, waiting)}</p>}
    </div>
  );
}
