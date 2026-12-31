import { REPLY_WINDOW_MS } from "@/lib/inbox-team-shared";

/** What nobody has looked at in Engage, in words. Only Facebook and Instagram close a MESSAGE after 24 hours; a comment or a review has no limit. */
export type Unseen = { kind: string; platform: string; receivedAt: Date };

/** Networks that close a direct message 24 hours after the person last wrote. */
export const hasReplyWindow = (platform: string): boolean => platform === "facebook" || platform === "instagram";

const s = (n: number) => (n === 1 ? "" : "s");

export function repliesWaiting(events: Unseen[], now: Date): { title: string; detail: string } | null {
  if (!events.length) return null;
  const openToAll = (e: Unseen) => e.kind === "comment" || e.kind === "review";
  const comments = events.filter((e) => e.kind === "comment").length, reviews = events.filter((e) => e.kind === "review").length, messages = events.length - comments - reviews;
  const parts = [messages ? `${messages} new message${s(messages)}` : "", comments ? `${comments} new comment${s(comments)}` : "", reviews ? `${reviews} new review${s(reviews)}` : ""].filter(Boolean);
  const title = parts.length > 2 ? `${parts[0]}, ${parts[1]} and ${parts[2]}` : parts.join(" and ");
  const timed = events.filter((e) => !openToAll(e) && hasReplyWindow(e.platform));
  const open = timed.filter((e) => now.getTime() - e.receivedAt.getTime() < REPLY_WINDOW_MS).length;
  const says = open
    ? `${open} ${open === 1 ? "is a Facebook or Instagram message, which" : "are Facebook or Instagram messages, which"} can be answered only within 24 hours of arriving.`
    : timed.length
      ? "The Facebook and Instagram messages among them are more than 24 hours old, so those networks take no reply until the person writes again."
      : "";
  return { title, detail: `Arrived since anyone last looked.${says ? ` ${says}` : ""}` };
}
