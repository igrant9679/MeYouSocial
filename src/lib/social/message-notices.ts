import { REPLY_WINDOW_MS, WINDOW_WARN_MS } from "@/lib/inbox-team-shared";
import { networkFor } from "@/lib/social/networks";
import { hasReplyWindow } from "@/lib/social/replies-waiting";
import { zonedParts, zonedTimeToUtc } from "@/lib/social/slots";

/**
 * Telling the team that somebody wrote (2026-12-31). A customer's direct message only lit a number on Engage, while Facebook
 * and Instagram take a reply for 24 hours. Now it is a notice at once, and one more before that time is over. Pure
 * decisions; the sending is `lib/social/message-notices-run.ts`. `npm run eval:message-notices`.
 *
 * A comment under one of our posts and a review are notices too (since the same day): everybody can read those, and a
 * complaint stood there until somebody happened to open Engage. Neither has a time limit, so neither has a last call.
 */

export type ArrivalKind = "message" | "comment" | "review";
/** For each: the notice's kind, what it is about, and what Engage calls the thread. */
export const ARRIVAL = {
  message: { notice: "message", type: "inbox_message", state: "conversation" },
  comment: { notice: "post_comment", type: "inbox_comment", state: "comment" },
  review: { notice: "customer_review", type: "inbox_review", state: "review" },
} as const satisfies Record<ArrivalKind, { notice: string; type: string; state: string }>;
export const arrivalKind = (kind: string): ArrivalKind => (kind === "comment" || kind === "review" ? kind : "message");
/** The kind of arrival a notice is about, or null when it is about something else. */
export const arrivalOf = (noticeKind: string): ArrivalKind | null => (Object.keys(ARRIVAL) as ArrivalKind[]).find((k) => ARRIVAL[k].notice === noticeKind) ?? null;

export type Arrival = { kind: string; platform: string; accountId: string; threadId: string | null; authorName: string | null; preview: string | null };

/** What a thread's notice is filed under: the conversation, the post, or the review. */
export const threadKey = (e: Pick<Arrival, "threadId" | "accountId">): string => e.threadId ?? `account:${e.accountId}`;

/** The thread open in Engage; the list when the notice named no thread. */
export function threadLink(e: Pick<Arrival, "kind" | "threadId" | "accountId">): string {
  const kind = arrivalKind(e.kind), show = { message: "dm", comment: "comment", review: "review" }[kind];
  if (!e.threadId) return `/social/engage?show=${show}`;
  const id = encodeURIComponent(e.threadId);
  return kind === "review" ? `/social/engage?review=${id}` : `/social/engage?${kind === "comment" ? "post" : "dm"}=${id}&acct=${encodeURIComponent(e.accountId)}`;
}

/** A network as people call it. */
export const net = (platform: string) => (platform === "googlebusiness" ? "Google" : networkFor(platform)?.label ?? (platform ? platform[0].toUpperCase() + platform.slice(1) : "a social network"));
const words = (preview: string | null) => (preview ? `“${preview.length > 160 ? `${preview.slice(0, 159).trimEnd()}…` : preview}”` : "");
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

export function newMessage(e: Arrival): { title: string; body: string } {
  return {
    title: `New message${e.authorName ? ` from ${e.authorName}` : ""} on ${net(e.platform)}`,
    body: join(words(e.preview), hasReplyWindow(e.platform) ? `${net(e.platform)} takes a reply for 24 hours.` : ""),
  };
}

/** Under a post the notice is about the post: one comment is quoted with its writer, several are counted with the newest one's words. */
export function newComment(e: Arrival, waiting: number): { title: string; body: string } {
  const who = e.authorName ?? "someone";
  return waiting > 1
    ? { title: `${waiting} comments are waiting on your ${net(e.platform)} post`, body: e.preview ? `The newest, from ${who}: ${words(e.preview)}` : `The newest is from ${who}.` }
    : { title: `${e.authorName ?? "Someone"} commented on your ${net(e.platform)} post`, body: words(e.preview) };
}

/** A review's words already open with its stars (`reviewPreview`), so they aren't quoted. */
export function newReview(e: Arrival): { title: string; body: string } {
  return { title: `New review${e.authorName ? ` from ${e.authorName}` : ""} on ${net(e.platform)}`, body: join(e.preview ?? "", "Everyone can read it, and your answer.") };
}

type Listed = { id: string; created: string | null; hasReply: boolean };
const NEW_REVIEW_MS = 7 * 86_400_000;

/** Of the reviews on the list, those nobody was told about: a week old at most, unanswered, oldest first. ⚠ One with no date may be years old. */
export function untoldReviews<T extends Listed>(list: T[], known: ReadonlySet<string>, now: Date): T[] {
  const at = (r: T) => Date.parse(r.created ?? "");
  return list.filter((r) => r.id && !r.hasReply && !known.has(r.id) && now.getTime() - at(r) < NEW_REVIEW_MS).sort((a, b) => at(a) - at(b));
}

/** Those we were told about that have an answer now, here or on the network's own site. */
export const answeredReviews = (list: Listed[], known: ReadonlySet<string>): string[] => list.filter((r) => r.hasReply && known.has(r.id)).map((r) => r.id);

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

/** An automatic "thanks, we'll be in touch" comes within seconds, so only a reply later than this was a person's. */
const BY_HAND_MS = 2 * 60_000;

/** Somebody answered in the network's own app: something of ours went out well after their last message. */
export const answeredThere = (receivedAt: Date, thread: { direction: string; createdAt: string | null; isDeleted: boolean }[]): boolean =>
  thread.some((m) => m.direction === "outgoing" && !m.isDeleted && !!m.createdAt && Date.parse(m.createdAt) > receivedAt.getTime() + BY_HAND_MS);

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
