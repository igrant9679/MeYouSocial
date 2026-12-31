import { MessageCircleQuestion } from "lucide-react";
import { createAskLinkAction, revokeAskLinkAction } from "@/app/actions/ask-expert";
import { CopyButton } from "@/components/CopyButton";
import { SubmitButton } from "@/components/SubmitButton";
import { ASK_DAYS, NAME_MAX, askMessage, askedLine, type Asked } from "@/lib/ask-expert";
import { shareToken } from "@/lib/share-links";
import { formatDay } from "@/lib/zoned-dates";

/**
 * Under an article's open questions (the Inbox, and the article's Improve it): ask a colleague who knows the answer,
 * through a link that needs no account. An admin makes it and sends the message themselves; an editor sees who has been
 * asked.
 */
export function AskSomeone({ postId, title, questions, asked, admin, origin, back, timeZone }: {
  postId: string; title: string; questions: number; asked: Asked | null; admin: boolean; origin: string; back?: string; timeZone: string;
}) {
  const until = asked ? formatDay(asked.until, timeZone) : "";
  const to = back ? <input type="hidden" name="back" value={back} /> : null;
  if (!admin) return asked ? <p className="text-xs m-0" data-ask-someone="asked">{askedLine(asked, until)}</p> : null;
  if (!asked) {
    return (
      <details className="rounded-lg border border-[var(--line)] p-3" data-ask-someone="none">
        <summary className="cursor-pointer text-sm font-semibold">Someone else knows the answer? Ask them</summary>
        <form action={createAskLinkAction} className="flex flex-wrap items-end gap-2 mt-2">
          <input type="hidden" name="postId" value={postId} />
          {to}
          <label className="text-xs flex flex-col gap-1 flex-1 min-w-40">
            Their name
            <input name="name" required maxLength={NAME_MAX} autoComplete="off" className="w-full text-sm" />
          </label>
          <select name="days" defaultValue="14" className="text-sm" aria-label="How long the link stays open">
            {ASK_DAYS.map((d) => <option key={d} value={d}>Open {d} days</option>)}
          </select>
          <SubmitButton className="btn" pendingText="Making the link…">Make a link</SubmitButton>
        </form>
        <p className="text-2xs text-[var(--mute)] mt-2 mb-0">
          They answer on their phone or computer, with no account. They see the article&apos;s title and these questions, not the article.
          You send the link yourself, and their answers come back into these boxes for you to read first.
        </p>
      </details>
    );
  }
  // The signature may end in "_" or "-", which some chats leave out of a link; the slash after it keeps it whole.
  const url = `${origin.replace(/\/+$/, "")}/q/${shareToken(asked.id)}/`;
  return (
    <section className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2" data-ask-someone="asked" aria-label="Who you asked">
      <p className="text-xs m-0 flex items-start gap-1.5"><MessageCircleQuestion className="w-4 h-4 shrink-0" aria-hidden /> <span>{askedLine(asked, until)}</span></p>
      <textarea readOnly rows={9} className="w-full text-xs" aria-label="The message to send" value={askMessage({ name: asked.name, title, url, until, questions })} data-ask-message />
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={askMessage({ name: asked.name, title, url, until, questions })} label="Copy the message" />
        <CopyButton text={url} label="Copy the link only" />
        <span className="flex-1" />
        <form action={revokeAskLinkAction}>
          <input type="hidden" name="id" value={asked.id} />
          {to}
          <SubmitButton className="btn sm" pendingText="Turning off…">Turn off the link</SubmitButton>
        </form>
      </div>
      <p className="text-2xs text-[var(--mute)] m-0">Nothing has been sent: paste it into your own email or chat. You can still answer yourself.</p>
    </section>
  );
}

/** Over a box that a colleague filled in through the link. */
export function SentBy({ by, at, timeZone }: { by: string; at: string; timeZone: string }) {
  const when = new Date(at);
  return (
    <span className="text-2xs" style={{ color: "var(--amber-on)" }} data-sent-by>
      {by} sent this{Number.isNaN(when.getTime()) ? "" : ` on ${formatDay(when, timeZone)}`}. Read it before you save; you can change it.
    </span>
  );
}
