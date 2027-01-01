import { MessageCircleQuestion } from "lucide-react";
import { createAskLinkAction, revokeAskLinkAction } from "@/app/actions/ask-expert";
import { AskMessage } from "@/components/AskMessage";
import { CoversLine, MoreArticles } from "@/components/MoreArticles";
import { SubmitButton } from "@/components/SubmitButton";
import { ASK_DAYS, ASK_KIND, NAME_MAX, askManyMessage, askMessage, askedLine, wasAsked, type Asked, type Suggested } from "@/lib/ask-expert";
import { shareToken } from "@/lib/share-links";
import { formatDay } from "@/lib/zoned-dates";

/**
 * Under an article's open questions (the Inbox, and the article's Improve it): ask a colleague who knows the answer,
 * through a link that needs no account. An admin makes it and sends the message themselves; an editor sees who has been
 * asked.
 */
export function AskSomeone({ postId, title, questions, asked, admin, origin, back, timeZone }: {
  postId: string; title: string; /** The open cards: when each was found, and how many questions it holds. */ questions: { createdAt: Date; n: number }[];
  asked: Asked | null; admin: boolean; origin: string; back?: string; timeZone: string;
}) {
  const until = asked ? formatDay(asked.until, timeZone) : "";
  const theirs = asked ? questions.filter((q) => wasAsked(asked.since, q)).reduce((n, q) => n + q.n, 0) : 0;
  const to = back ? <input type="hidden" name="back" value={back} /> : null;
  if (!admin) return asked && theirs ? <p className="text-xs m-0" data-ask-someone="asked">{askedLine(asked, until)}</p> : null;
  const also = (asked?.group?.articles ?? []).filter((a) => a.postId !== postId);
  const off = asked && (
    <div className="flex flex-wrap justify-end gap-2">
      <form action={revokeAskLinkAction}>
        <input type="hidden" name="id" value={asked.id} />
        {to}
        <SubmitButton className="btn sm" pendingText="Turning off…">{also.length ? "Take this article out of the link" : "Turn off the link"}</SubmitButton>
      </form>
      {also.length > 0 && (
        <form action={revokeAskLinkAction}>
          <input type="hidden" name="id" value={asked.id} />
          <input type="hidden" name="all" value="1" />
          {to}
          <SubmitButton className="btn sm" pendingText="Turning off…">Turn off the whole link</SubmitButton>
        </form>
      )}
    </div>
  );
  if (!asked || !theirs) {
    return (
      <div className="flex flex-col gap-2">
        {asked && (
          <div className="flex flex-wrap items-center gap-2 text-xs" data-ask-someone="over">
            <span className="flex-1 min-w-40">{asked.name} still has a link, open until {until}, but the questions it asked are closed.</span>
            {off}
          </div>
        )}
        {questions.length > 0 && (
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
              <MoreArticles kind={ASK_KIND} postId={postId} />
              <SubmitButton className="btn" pendingText="Making the link…">Make a link</SubmitButton>
            </form>
            <p className="text-2xs text-[var(--mute)] mt-2 mb-0">
              They answer on their phone or computer, with no account. They see the article&apos;s title and these questions, not the article.
              You send the link yourself, and their answers come back into these boxes for you to read first.
            </p>
          </details>
        )}
      </div>
    );
  }
  // The signature may end in "_" or "-", which some chats leave out of a link; the slash after it keeps it whole.
  const url = `${origin.replace(/\/+$/, "")}/q/${shareToken(also.length ? asked.group!.first : asked.id)}/`;
  const message = also.length ? askManyMessage({ name: asked.name, titles: asked.group!.articles.map((a) => a.title), url, until }) : askMessage({ name: asked.name, title, url, until, questions: theirs });
  return (
    <section className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2" data-ask-someone="asked" aria-label="Who you asked">
      <p className="text-xs m-0 flex items-start gap-1.5"><MessageCircleQuestion className="w-4 h-4 shrink-0" aria-hidden /> <span>{askedLine(asked, until)}</span></p>
      <CoversLine titles={also.map((a) => a.title)} />
      <AskMessage key={message} message={message} url={url} />
      {off}
      <p className="text-2xs text-[var(--mute)] m-0">Publisher sends nothing: paste it into your own email or chat. You can still answer yourself.</p>
    </section>
  );
}

/** Over a box with words waiting in it: whose they are, or which page of ours they were copied from. */
export function SentBy({ sent, timeZone }: { sent: Suggested; timeZone: string }) {
  const when = new Date(sent.at);
  const day = Number.isNaN(when.getTime()) ? "" : ` on ${formatDay(when, timeZone)}`;
  return (
    <span className="text-2xs flex flex-col gap-0.5" data-sent-by={sent.web ? "web" : sent.found ? "found" : "person"}>
      <span className="break-words" style={{ color: "var(--amber-on)" }}>
        {sent.web && sent.url
          ? <>From a public page: <a href={sent.url} target="_blank" rel="noopener noreferrer" className="underline">{sent.by}</a>. Open it and check that it answers the question. Saved, it goes into the passage with a link to that page.</>
          : sent.found
          ? <>Copied from {sent.url ? <a href={sent.url} target="_blank" rel="noopener noreferrer" className="underline">{sent.by}</a> : sent.by}{day}. Check that it answers the question and is still true; you can change it.</>
          : <>{sent.by} sent this{day}. Read it before you save; you can change it.</>}
      </span>
      {sent.web && sent.why && <span className="text-[var(--mute)] break-words" data-web-why>{sent.why}</span>}
      {sent.before?.map((b, i) => <span key={i} className="text-[var(--mute)] whitespace-pre-wrap break-words" data-sent-before>{b.found ? `From ${b.by}` : `${b.by} wrote before`}: “{b.a}”</span>)}
    </span>
  );
}
