import Link from "next/link";
import { BookOpenText, Globe } from "lucide-react";
import { lookForAnswersAction, lookOnWebAction } from "@/app/actions/blog-findings";
import { SubmitButton } from "@/components/SubmitButton";
import { lookedLine, newestLook } from "@/lib/find-answers";
import { MAX_ASKS, newestWebLook, webLookLine } from "@/lib/web-answers";
import { formatDay } from "@/lib/zoned-dates";

/** Under an article's open questions: read the company's own pages and documents for the answers (lib/find-answers.ts), or public pages for those that ask for something published (lib/web-answers.ts). */
export function LookForAnswers({ postId, looked, left, web, waiting, back, timeZone }: {
  postId: string; looked: (string | null)[]; /** Questions with nothing waiting in their box. */ left: number; /** How many of them ask for something published. */ web: number; /** Whether words found are still in a box, unsaved. */ waiting: { own: boolean; web: boolean }; back?: string; timeZone: string;
}) {
  const last = newestLook(looked), onWeb = newestWebLook(looked);
  if (!left && !last && !onWeb) return null;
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
      {left > 0 && <p className="text-2xs text-[var(--mute)] m-0">Is the answer in a recording, a call&apos;s transcript or a document of yours? <Link href={`/blog/${postId}?notes=1#notes`} className="underline" data-answers-to-notes>Put it in the article&apos;s notes</Link>, then look: they are read first.</p>}
      {last && <p className="text-xs m-0" role="status" data-looked>{formatDay(new Date(last.at), timeZone)}: {lookedLine(last, waiting.own)}</p>}
      {web > 0 && (
        <form action={lookOnWebAction} className="flex flex-wrap items-center gap-2 mt-1">
          <input type="hidden" name="postId" value={postId} />
          {back && <input type="hidden" name="back" value={back} />}
          <SubmitButton className="btn sm" pendingText="Searching and reading pages…" title="Searches the web for the study, rule or figure a question asks for, reads the pages and copies the words that answer it, with the page's address">
            <Globe className="w-3.5 h-3.5" aria-hidden /> {onWeb ? "Look on the web again" : "Look on the web"}
          </SubmitButton>
          <span className="text-2xs text-[var(--mute)]" data-web-asks>
            {`${web === 1 ? "One question asks" : `${web} questions ask`} for something published, like a study, a rule or where a figure comes from.${web > MAX_ASKS ? ` It looks up ${MAX_ASKS} at a time.` : ""} Takes a minute or two.`}
          </span>
        </form>
      )}
      {onWeb && <p className="text-xs m-0" role="status" data-web-looked>{formatDay(new Date(onWeb.at), timeZone)}: {webLookLine(onWeb, waiting.web)}</p>}
    </div>
  );
}
