import { Globe } from "lucide-react";
import { createHandoffAction, lookOnWebsiteAction, revokeHandoffAction } from "@/app/actions/web-handoff";
import { AskMessage } from "@/components/AskMessage";
import { CoversLine, MoreArticles } from "@/components/MoreArticles";
import { SubmitButton } from "@/components/SubmitButton";
import { NAME_MAX } from "@/lib/ask-expert";
import { sameLine, type Seen } from "@/lib/seen-live";
import { shareToken } from "@/lib/share-links";
import { HANDOFF_DAYS, HANDOFF_KIND, dayAhead, handoffLine, handoffManyMessage, handoffMessage, openFor, type Handoff } from "@/lib/web-handoff";
import { formatDay } from "@/lib/zoned-dates";

/**
 * On a finished article a person has to put on the site (the Inbox, and the article's Going out group): send it to
 * whoever runs the website, through a link that needs no account. An admin makes it and sends the message themselves.
 */
export function SendToWebsite({ postId, title, replaces, handoff, scheduledAt, admin, origin, back, timeZone }: {
  postId: string; title: string; /** The page a new version replaces. */ replaces: string | null; handoff: Handoff | null;
  /** The day it is set to go out. */ scheduledAt: Date | null;
  admin: boolean; origin: string; back?: string; timeZone: string;
}) {
  const until = handoff ? formatDay(handoff.until, timeZone) : "";
  const to = back ? <input type="hidden" name="back" value={back} /> : null;
  const live = handoff?.live ?? null;
  const day = dayAhead(scheduledAt, (d) => formatDay(d, timeZone));
  if (live) {
    return (
      <section className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-1.5" data-send-website="live" aria-label="Where it went live">
        <p className="text-sm m-0 break-words"><b>{handoff!.name}</b> says it is live at <a href={live.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{live.url}</a> ({formatDay(live.at, timeZone)}).</p>
        <p className="text-xs text-[var(--mute)] m-0">Open the page and check it{admin ? <>, then press <b>{replaces ? "Mark as refreshed" : "Mark as published"}</b></> : ""}. Until then Publisher doesn&apos;t count it as published.</p>
        {live.changed && <p className="text-xs m-0 font-semibold" style={{ color: "var(--amber-on)" }} data-send-website-changed>The article was changed here after {handoff!.name} copied it, so the page may have the older text.</p>}
        {admin && <MakeLink postId={postId} to={to} days={openFor(scheduledAt)} summary="Something wrong on the page? Make a new link" />}
      </section>
    );
  }
  if (!admin) return handoff ? <p className="text-xs m-0" data-send-website="sent">{handoffLine(handoff, until)}</p> : null;
  if (!handoff) return <MakeLink postId={postId} to={to} days={openFor(scheduledAt)} summary="Someone else runs the website? Send it to them" />;
  const also = (handoff.group?.articles ?? []).filter((a) => a.postId !== postId);
  const early = [{ title, scheduledAt }, ...also].filter((a) => a.scheduledAt && a.scheduledAt > handoff.until);
  // The signature may end in "_" or "-", which some chats leave out of a link; the slash after it keeps it whole.
  const url = `${origin.replace(/\/+$/, "")}/w/${shareToken(also.length ? handoff.group!.first : handoff.id)}/`;
  const message = also.length
    ? handoffManyMessage({ name: handoff.name, articles: handoff.group!.articles.map((a) => ({ title: a.title, replaces: a.replaces, day: dayAhead(a.scheduledAt, (d) => formatDay(d, timeZone)) })), url, until })
    : handoffMessage({ name: handoff.name, title, url, until, replaces, day });
  return (
    <section className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2" data-send-website="sent" aria-label="Who has the link">
      <p className="text-xs m-0 flex items-start gap-1.5"><Globe className="w-4 h-4 shrink-0" aria-hidden /> <span>{handoffLine(handoff, until)}</span></p>
      {early.map((a) => (
        <p key={a.title} className="text-xs m-0 font-semibold" style={{ color: "var(--amber-on)" }} data-link-too-short>{`The link closes before the day of “${a.title}”, ${formatDay(a.scheduledAt!, timeZone)}. Turn it off and make one that stays open longer.`}</p>
      ))}
      <CoversLine titles={also.map((a) => a.title)} />
      <AskMessage key={message} message={message} url={url} />
      <div className="flex flex-wrap justify-end gap-2">
        <form action={revokeHandoffAction}>
          <input type="hidden" name="id" value={handoff.id} />
          {to}
          <SubmitButton className="btn sm" pendingText="Turning off…">{also.length ? "Take this article out of the link" : "Turn off the link"}</SubmitButton>
        </form>
        {also.length > 0 && (
          <form action={revokeHandoffAction}>
            <input type="hidden" name="id" value={handoff.id} />
            <input type="hidden" name="all" value="1" />
            {to}
            <SubmitButton className="btn sm" pendingText="Turning off…">Turn off the whole link</SubmitButton>
          </form>
        )}
      </div>
      <p className="text-2xs text-[var(--mute)] m-0">Publisher sends nothing: paste it into your own email or chat.</p>
    </section>
  );
}

/** Publisher found it on the company's own site (lib/seen-live.ts). */
export function SeenOnWebsite({ seen, replaces, admin, timeZone }: { seen: Seen; replaces: boolean; admin: boolean; timeZone: string }) {
  return (
    <section className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-1.5" data-send-website="seen" aria-label="Where it was found">
      <p className="text-sm m-0 break-words">Publisher found it on your website, at <a href={seen.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{seen.url}</a> ({formatDay(new Date(seen.at), timeZone)}).</p>
      <p className="text-xs m-0 break-words" style={seen.there < seen.of || seen.short ? { color: "var(--amber-on)" } : undefined} data-seen-same={seen.there === seen.of && !seen.short ? "1" : "0"}>{sameLine(seen)}</p>
      <p className="text-xs text-[var(--mute)] m-0">Open the page and check it{admin ? <>, then press <b>{replaces ? "Mark as refreshed" : "Mark as published"}</b></> : ""}. Until then Publisher doesn&apos;t count it as published.</p>
    </section>
  );
}

/** Already on the site? Publisher looks every few hours; this looks now. */
export function LookOnWebsite({ postId, back }: { postId: string; back?: string }) {
  return (
    <form action={lookOnWebsiteAction} className="flex flex-wrap items-center gap-2" data-look-website>
      <input type="hidden" name="postId" value={postId} />
      {back && <input type="hidden" name="back" value={back} />}
      <SubmitButton className="btn sm" pendingText="Looking on your website…"><Globe className="w-3.5 h-3.5" aria-hidden /> Look on our website</SubmitButton>
      <span className="text-2xs text-[var(--mute)] flex-1 min-w-48">Already there? Publisher finds the page and brings its address. It also looks by itself every few hours.</span>
    </form>
  );
}

function MakeLink({ postId, to, summary, days }: { postId: string; to: React.ReactNode; summary: string; days: number }) {
  return (
    <details className="rounded-lg border border-[var(--line)] p-3" data-send-website="none">
      <summary className="cursor-pointer text-sm font-semibold">{summary}</summary>
      <form action={createHandoffAction} className="flex flex-wrap items-end gap-2 mt-2">
        <input type="hidden" name="postId" value={postId} />
        {to}
        <label className="text-xs flex flex-col gap-1 flex-1 min-w-40">
          Their name
          <input name="name" required maxLength={NAME_MAX} autoComplete="off" className="w-full text-sm" />
        </label>
        <select name="days" defaultValue={String(days)} className="text-sm" aria-label="How long the link stays open">
          {HANDOFF_DAYS.map((d) => <option key={d} value={d}>Open {d} days</option>)}
        </select>
        <MoreArticles kind={HANDOFF_KIND} postId={postId} />
        <SubmitButton className="btn" pendingText="Making the link…">Make a link</SubmitButton>
      </form>
      <p className="text-2xs text-[var(--mute)] mt-2 mb-0">
        They need no account. Their page has the text to copy, any pictures, and the title and description for Google, and asks where it went live.
        You send the link yourself, and their answer comes back here.
      </p>
    </details>
  );
}
