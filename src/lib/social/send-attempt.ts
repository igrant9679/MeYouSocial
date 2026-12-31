/**
 * How a leg was last sent: which version of Zernio's API, under which key, and when (2026-12-26). Written on the leg
 * BEFORE the request goes out, so it is there however the request ends — a timeout, a killed container, an answer.
 *
 * The three rules a repeat follows, all of them so that nothing reaches a real audience twice:
 *   1. The same key again only for the same send: every leg in it still without an answer, and nothing about it
 *      changed. Zernio answers a repeated key with the first send's answer. Once Zernio has SAID a leg failed, a
 *      retry is a new send and takes a new key — the old one would only repeat the old failure for a day.
 *   2. A send that got no answer is repeated on the version it was first sent on. Zernio keeps the two versions'
 *      keys apart ("Finish pending retries before you move to v2"), so the other one can't tell it is a repeat.
 *   3. Before a leg version 2 never answered for goes again, Zernio is asked for that send by this app's own post id
 *      (`externalId`): found, its outcome is taken; not readable, nothing is sent.
 * No database here, so a check reads the same rules as the send.
 */
import { ZERNIO_FAILED } from "@/lib/social/leg-outcome";

export type ZernioApi = "v1" | "v2";
/** A file as it was handed to Zernio: the repeat of a send must name the same addresses, or its body is another one. */
export type SentFile = { url: string; type: "image" | "video" | "document"; altText?: string };
export type SendAttempt = {
  api: ZernioApi;
  key: string;
  /** What was sent, as a digest: the post, its words, files, accounts and options. */
  fp: string;
  /** When this key was first used. */
  at: string;
  /** The account it went to: a reconnect can give the leg another one since. */
  account: string;
  /** Storage key → where the file was uploaded (version 2 only). */
  files?: Record<string, SentFile>;
};

export function readAttempt(raw: string | null | undefined): SendAttempt | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Partial<SendAttempt>;
    return (a.api === "v1" || a.api === "v2") && typeof a.key === "string" && !!a.key && typeof a.at === "string" && !Number.isNaN(Date.parse(a.at))
      ? {
          api: a.api, key: a.key, at: a.at, fp: typeof a.fp === "string" ? a.fp : "", account: typeof a.account === "string" ? a.account : "",
          ...(a.files && typeof a.files === "object" ? { files: a.files } : {}),
        }
      : null;
  } catch {
    return null;
  }
}

/** A leg about to be sent: whether its last send never got an answer, and how that send was made. */
export type LegToSend = { unanswered: boolean; attempt: SendAttempt | null };

/** The version this send goes to. A leg from before 2026-12-26 with no answer was sent on version 1: there was no other. */
export function apiFor(legs: LegToSend[], v2On: boolean): ZernioApi {
  const open = legs.filter((l) => l.unanswered);
  if (!open.length) return v2On ? "v2" : "v1";
  return open.some((l) => (l.attempt?.api ?? "v1") === "v1") ? "v1" : "v2";
}

/** Zernio keeps a key 24 hours; past this one, repeating it protects nothing. */
const KEY_KEPT_MS = 23 * 3_600_000;

/** The key a version 2 send carries: the last one again, with its files, when this is that send repeated, else a new one. */
export function keyFor(legs: LegToSend[], fp: string, now: Date, fresh: () => string): { key: string; at: string; repeat: boolean; files?: Record<string, SentFile> } {
  const first = legs[0]?.attempt;
  const repeat = !!first && first.api === "v2" && first.fp === fp && now.getTime() - Date.parse(first.at) < KEY_KEPT_MS && legs.every((l) => l.unanswered && l.attempt?.api === "v2" && l.attempt.key === first.key && l.attempt.fp === fp);
  return repeat ? { key: first.key, at: first.at, repeat, files: first.files } : { key: fresh(), at: now.toISOString(), repeat: false };
}

/** Zernio's clock and ours differ; a post it made for this send can't be older than the send by more than this. */
const CLOCK_SLACK_MS = 2 * 60_000;

/**
 * Of the posts Zernio holds under this app's post id, the ones that can be the send made at `at`: made since, and going
 * to `account`. Earlier ones are earlier tries, whose outcome this leg has already been told. One that doesn't say when
 * it was made is kept: better to read a wrong outcome back than to send again.
 *
 * ⚠ The slack is not for a FAILURE: one from just before this send is the try the person is retrying, and reading it as
 * this one's answer would say "failed" about a send that may be going out.
 */
export function rowsForAttempt<T extends { createdAt: Date | null; perPlatform: { accountId: string | null; status: string }[] }>(rows: T[], at: string, account: string): T[] {
  const sent = Date.parse(at);
  return rows.filter((r) => {
    const legs = r.perPlatform.filter((p) => p.accountId === account);
    if (!legs.length) return false;
    const made = r.createdAt?.getTime() ?? Infinity;
    return made >= (legs.every((p) => ZERNIO_FAILED.has(p.status)) ? sent : sent - CLOCK_SLACK_MS);
  });
}
