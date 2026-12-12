import { networkFor } from "@/lib/social/networks";
import { mayHavePosted } from "@/lib/social/unknown-outcome";

/**
 * What to tell the person who just pressed Publish now, Retry or Post now (2026-12-12). Until then every one of them
 * answered "Published" with a green tick, whatever the networks said. Pure: the action reads the post back after the
 * send and shows this.
 *
 * ⚠ Only a leg marked posted is called posted. A pending leg is still going out (`leg-outcome.ts`), and one that got
 * no answer may be live (`unknown-outcome.ts`) — neither is "not posted".
 */
export type SentLeg = { provider: string; accountName: string | null; status: string; error: string | null };

const REASON_MAX = 180;

const list = (names: string[], word: "and" | "or") =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;

/** A stored reason as the middle of a sentence: one line, its own full stop dropped, cut at a word. */
function reasonText(error: string | null): string {
  const r = (error ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  if (!r) return "no reason given";
  if (r.length <= REASON_MAX) return r;
  return `${r.slice(0, REASON_MAX).replace(/\s+\S*$/, "")}…`;
}

const end = (s: string) => (/[.…!?]$/.test(s) ? s : `${s}.`);

export function sendNotice(postStatus: string, legs: SentLeg[]): { kind: "ok" | "err"; text: string } {
  if (legs.length === 0) return { kind: "err", text: "Nothing was sent: this post has no accounts. Edit it and pick where it goes." };

  const label = (l: SentLeg) => networkFor(l.provider)?.label ?? l.provider;
  // Two accounts on one network: the network's name alone wouldn't say which.
  const name = (l: SentLeg) =>
    l.accountName && legs.filter((o) => label(o) === label(l)).length > 1 ? `${label(l)} (${l.accountName})` : label(l);

  const posted = legs.filter((l) => l.status === "posted");
  const going = legs.filter((l) => l.status !== "posted" && l.status !== "failed");
  const failed = legs.filter((l) => l.status === "failed");
  const unknown = failed.filter((l) => mayHavePosted(l.error));
  const refused = failed.filter((l) => !mayHavePosted(l.error));

  // Nothing was tried: the send stopped before it began (the post changed under the press).
  if (going.length === legs.length && postStatus !== "publishing") {
    return { kind: "err", text: "Nothing was sent: the post changed while you pressed it. Look at it again, then retry." };
  }

  const parts: string[] = [];
  if (posted.length) parts.push(`Posted to ${list(posted.map(name), "and")}.`);
  if (going.length) {
    const are = going.length > 1;
    parts.push(`${list(going.map(name), "and")} ${are ? "are" : "is"} still being sent; ${are ? "each is" : "it's"} marked posted or failed when the network answers.`);
  }
  if (unknown.length) parts.push(`No answer about ${list(unknown.map(name), "and")}, so it may have posted anyway. Check there before you retry.`);
  if (refused.length) {
    const reasons = refused.map((l) => reasonText(l.error));
    if (new Set(reasons).size === 1) parts.push(end(`Not posted to ${list(refused.map(name), "or")}: ${reasons[0]}`));
    else parts.push(`Not posted: ${refused.map((l, i) => end(`${name(l)}: ${reasons[i]}`)).join(" ")}`);
  }
  if (refused.length) parts.push("The post is under Sent, where you can retry it.");
  return { kind: failed.length ? "err" : "ok", text: parts.join(" ") };
}
