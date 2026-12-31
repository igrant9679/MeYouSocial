import { REPLY_WINDOW_MS, WINDOW_WARN_MS } from "@/lib/inbox-team-shared";
import { networkFor } from "@/lib/social/networks";
import { hasReplyWindow } from "@/lib/social/replies-waiting";
import { zonedParts, zonedTimeToUtc } from "@/lib/social/slots";

/**
 * Telling the team that somebody wrote (2026-12-31). A customer's direct message only lit a number on Engage, while Facebook
 * and Instagram take a reply for 24 hours. Now it is a notice at once, and one more before that time is over. Pure
 * decisions; the sending is `lib/social/message-notices-run.ts`. `npm run eval:message-notices`.
 */

export const NOTICE_KIND = "message";
export const NOTICE_TYPE = "inbox_message";
/** A first message comes as both: "a conversation started" and the message itself. */
export const MESSAGE_KINDS = ["message", "conversation"];

export type Arrival = { platform: string; accountId: string; threadId: string | null; authorName: string | null; preview: string | null };

/** What a thread's notice is filed under. */
export const threadKey = (e: Pick<Arrival, "threadId" | "accountId">): string => e.threadId ?? `account:${e.accountId}`;

/** The thread open in Engage; the list when the notice named no thread. */
export const threadLink = (e: Pick<Arrival, "threadId" | "accountId">): string =>
  e.threadId ? `/social/engage?dm=${encodeURIComponent(e.threadId)}&acct=${encodeURIComponent(e.accountId)}` : "/social/engage?show=dm";

const net = (platform: string) => networkFor(platform)?.label ?? (platform ? platform[0].toUpperCase() + platform.slice(1) : "a social network");
const words = (preview: string | null) => (preview ? `“${preview.length > 160 ? `${preview.slice(0, 159).trimEnd()}…` : preview}”` : "");
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

export function newMessage(e: Arrival): { title: string; body: string } {
  return {
    title: `New message${e.authorName ? ` from ${e.authorName}` : ""} on ${net(e.platform)}`,
    body: join(words(e.preview), hasReplyWindow(e.platform) ? `${net(e.platform)} takes a reply for 24 hours.` : ""),
  };
}

const DAY_STARTS = 8, DAY_ENDS = 20, EVENING = 17;

/**
 * When to say that time is running out: three hours before the network stops taking a reply, or, when that falls in the
 * night (from 20:00 to 08:00 where the workspace posts), at 17:00 before it, while somebody can still answer.
 */
export function remindAt(receivedAt: Date, timeZone: string): Date {
  const due = new Date(receivedAt.getTime() + REPLY_WINDOW_MS - WINDOW_WARN_MS);
  const p = zonedParts(due, timeZone);
  const hour = p.minute / 60;
  if (hour >= DAY_STARTS && hour < DAY_ENDS) return due;
  const day = new Date(Date.UTC(p.year, p.month - 1, p.day - (hour < DAY_STARTS ? 1 : 0)));
  return zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), EVENING, 0, timeZone);
}

/** Whether to remind now: the message is still unseen, the network still takes a reply, and it is time. */
export function reminderDue(e: Pick<Arrival, "platform"> & { receivedAt: Date }, timeZone: string, now: Date): boolean {
  return hasReplyWindow(e.platform) && now.getTime() < e.receivedAt.getTime() + REPLY_WINDOW_MS && now >= remindAt(e.receivedAt, timeZone);
}

export function lastCall(e: Arrival & { receivedAt: Date }, now: Date): { title: string; body: string } {
  const left = e.receivedAt.getTime() + REPLY_WINDOW_MS - now.getTime();
  const hours = Math.round(left / 3_600_000);
  return {
    title: `${hours < 1 ? "Less than an hour" : `About ${hours} hour${hours === 1 ? "" : "s"}`} left to answer ${e.authorName ?? "a message"} on ${net(e.platform)}`,
    body: join(words(e.preview), `After that ${net(e.platform)} takes no reply until they write again. Answered somewhere else? Mark the thread as read.`),
  };
}
