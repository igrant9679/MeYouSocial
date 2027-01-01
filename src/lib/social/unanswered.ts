/**
 * A send that never got an answer, looked up in Zernio's own list of posts.
 *
 * When the request to Zernio times out, or the process dies before the answer,
 * the legs are failed with "this may have posted anyway" and carry no Zernio
 * post id — so nothing can read their outcome back, and the only button is
 * Retry, which may post a second time. CommunityForce's 23 Oct 2026 post sat
 * like that for a month, and its three networks hide older posts from anyone
 * not signed in, so a person couldn't settle it either.
 *
 * Zernio knows. Its list of posts for the profile, over the days around the
 * send, either holds a post with the same words to the same accounts that this
 * app has no record of — that is the send, and each leg takes the outcome
 * Zernio recorded — or it doesn't, and then the send never reached Zernio and
 * Retry is safe.
 *
 * ⚠ ABSENCE NEEDS PROOF. "Zernio has no such post" is only said when the same
 * list visibly contains a post this app KNOWS it sent in those days (the
 * control). A list that came back empty because a parameter was wrong, a
 * filter means something else, or the key is for another profile would
 * otherwise read as "it didn't go out" and invite the very double post this
 * exists to prevent. With no control the answer is "couldn't tell", and the
 * warning stays. Finding the post needs no such proof: presence is evidence.
 *
 * A leg sent on version 2 of Zernio's API carries this app's post id with it, so it is looked up by that and not by its
 * words (`settleByOurId`, 2026-12-26). The rule stands there too: the control is another post sent on version 2, which
 * that same question must find.
 *
 * Nothing here sends.
 */
import { tellPostSettled } from "@/lib/outgoing/send";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { ZERNIO_FAILED, ZERNIO_POSTED, inFlightNote, rollUpPostStatus } from "@/lib/social/leg-outcome";
import { MAY_HAVE_POSTED, isUnanswered, legFailure } from "@/lib/social/unknown-outcome";
import { sentThrough } from "@/lib/social/account-shares";
import { readAttempt, rowsForAttempt, type SendAttempt } from "@/lib/social/send-attempt";
import { threadLeg } from "@/lib/social/publish";
import { listZernioPosts, zernioConfigured, type ZernioListedPost } from "@/lib/zernio";
import { v2PostsByExternalId } from "@/lib/zernio/v2";

export { isUnanswered } from "@/lib/social/unknown-outcome";

const DAY = 86_400_000;
/** A send older than this is left to a person: the window to list grows too wide to trust. */
const MAX_AGE_DAYS = 90;
/** How far either side of the send a control post may be. */
const CONTROL_REACH_DAYS = 10;
/** Longest stretch between the first attempt and the last one that is still looked up. */
const MAX_SPAN_DAYS = 45;

/** ⚠ Neither sentence may read as "may have posted" (`mayHavePosted`): a settled leg must leave the lookup's own list. */
export const NO_RECORD = "Zernio has no post matching this one, so it did not go out. Retry is safe.";
export const NO_ENTRY = "Zernio's record of this post has no entry for this account, so it did not go out here. Retry is safe.";

export type UnansweredVerdict =
  | "settled"    // Zernio holds the post: each leg took its recorded outcome
  | "no_record"  // Zernio's list is proven readable and the post isn't in it
  | "unproven"   // the post isn't in the list, but nothing proves the list is complete
  | "error"      // Zernio couldn't be asked
  | "nothing";   // no leg of this post is waiting on an answer

export type UnansweredOutcome = {
  postId: string;
  verdict: UnansweredVerdict;
  posted: number;
  failed: number;
  pending: number;
  detail?: string;
};

type Leg = { id: string; accountId: string; provider: string; text: string | null; options: string | null; status: string; providerPostId: string | null; error: string | null; sendAttempt: string | null; sentVia: string | null };

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

/**
 * Zernio's list, read for one send. `candidates` are the rows this app has no
 * record of that went to at least one of the waiting accounts; `matches` are
 * the candidates that are this send — the same words, or, where Zernio no
 * longer holds a row's words, the single one made within a quarter of an hour
 * of an attempt. `strangers` is true when some candidate could be this send
 * and can't be told: a wordless row that didn't match.
 */
export function matchListedPosts(
  text: string,
  accountIds: string[],
  rows: ZernioListedPost[],
  knownIds: ReadonlySet<string>,
  attempts: Date[],
): { matches: ZernioListedPost[]; candidates: ZernioListedPost[]; strangers: boolean } {
  const want = norm(text);
  const accounts = new Set(accountIds);
  const candidates = rows.filter((r) => r.postId && !knownIds.has(r.postId) && r.perPlatform.some((p) => p.accountId && accounts.has(p.accountId)));
  const byWords = candidates.filter((r) => r.content !== null && norm(r.content) === want);
  if (byWords.length) return { matches: byWords, candidates, strangers: false };
  const wordless = candidates.filter((r) => r.content === null);
  const near = (d: Date | null) => !!d && attempts.some((a) => Math.abs(a.getTime() - d.getTime()) <= 15 * 60_000);
  const byTime = wordless.filter((r) => near(r.createdAt) || near(r.scheduledFor));
  if (byTime.length === 1) return { matches: byTime, candidates, strangers: false };
  return { matches: [], candidates, strangers: wordless.length > 0 };
}

/**
 * Does Zernio's list read the way this app needs it to? The control is a post
 * this app knows went out: its row must be there, name the account this app
 * sent it from, and carry the words this app sent. Each is a separate proof —
 * the row, that the list covers those days; the account, that rows can be tied
 * to accounts; the words, that a row with other words is another post.
 */
export function readsControl(
  rows: ZernioListedPost[],
  control: { postId: string; accountId: string; text: string } | null,
): { row: boolean; account: boolean; words: boolean } {
  const r = control ? rows.find((x) => x.postId === control.postId) : undefined;
  if (!r || !control) return { row: false, account: false, words: false };
  return {
    row: true,
    account: r.perPlatform.some((p) => p.accountId === control.accountId),
    words: r.content !== null && norm(r.content) === norm(control.text),
  };
}

/** What Zernio's record says for one leg, across the rows that are this send. */
export function outcomeForLeg(
  leg: { accountId: string; provider: string },
  matches: ZernioListedPost[],
): { kind: "posted" | "failed" | "in_flight"; postId: string; url: string | null; at: Date | null; reason: string | null; zernioStatus: string } | { kind: "no_entry" } {
  const entries = matches.flatMap((m) =>
    m.perPlatform
      .filter((p) => (p.accountId ? p.accountId === leg.accountId : p.platform === leg.provider.toLowerCase()))
      .map((p) => ({ p, m })),
  );
  if (!entries.length) return { kind: "no_entry" };
  const pick = (test: (s: string) => boolean) => entries.find((e) => test(e.p.status));
  const out = pick((s) => ZERNIO_POSTED.has(s));
  if (out) return { kind: "posted", postId: out.m.postId, url: out.p.url, at: out.p.publishedAt ?? out.m.scheduledFor ?? out.m.createdAt, reason: null, zernioStatus: out.p.status };
  const flying = pick((s) => !ZERNIO_FAILED.has(s));
  if (flying) return { kind: "in_flight", postId: flying.m.postId, url: null, at: null, reason: null, zernioStatus: flying.p.status };
  const dead = entries[entries.length - 1];
  return { kind: "failed", postId: dead.m.postId, url: null, at: null, reason: dead.p.error, zernioStatus: dead.p.status };
}

type Outcome = ReturnType<typeof outcomeForLeg>;
type PostWithLegs = Prisma.SocialPostGetPayload<{ include: { targets: true } }>;
type Counts = { posted: number; failed: number; pending: number };

/** Write what Zernio recorded for one waiting leg, unless something else settled it meanwhile. */
async function record(t: Leg, o: Outcome, postText: string, first: Date, n: Counts): Promise<void> {
  const guard = { id: t.id, status: "failed", providerPostId: null };
  if (o.kind === "posted") {
    n.posted += (await db.socialPostTarget.updateMany({
      where: guard,
      data: { status: "posted", providerPostId: o.postId, postedAt: o.at ?? first, error: null, ...(o.url ? { platformPostUrl: o.url } : {}) },
    })).count;
  } else if (o.kind === "in_flight") {
    n.pending += (await db.socialPostTarget.updateMany({ where: guard, data: { status: "pending", providerPostId: o.postId, error: inFlightNote(o.zernioStatus) } })).count;
  } else if (o.kind === "failed") {
    n.failed += (await db.socialPostTarget.updateMany({
      where: guard,
      data: { providerPostId: o.postId, error: legFailure(o.reason ?? `Zernio reports this ${o.zernioStatus}.`, threadLeg(t, postText)) },
    })).count;
  } else {
    n.failed += (await db.socialPostTarget.updateMany({ where: guard, data: { error: NO_ENTRY } })).count;
  }
}

/** Legs of this workspace's posts that were sent through the same connection: what a list read there can be checked against. */
const sentFrom = (workspaceId: string, via: string) => ({ sentVia: via === workspaceId ? null : via, post: { workspaceId } });

const sentOnV2 = (t: Leg): SendAttempt | null => {
  const a = readAttempt(t.sendAttempt);
  return a?.api === "v2" ? a : null;
};
/** What Zernio holds for the send `a` was, under this app's post id. */
const forAttempt = (t: Leg, a: SendAttempt, rows: ZernioListedPost[]): Outcome => {
  const accountId = a.account || t.accountId;
  return outcomeForLeg({ accountId, provider: t.provider }, rowsForAttempt(rows, a.at, accountId));
};

/** A key's first request may still be on its way for this long, so "Zernio has nothing" isn't an answer yet. */
const STILL_ARRIVING_MS = 10 * 60_000;

/**
 * The legs sent on version 2, looked up by this app's own post id. "Not there" is recorded only when the same question
 * finds a post this app knows it sent that way, and the send is old enough to have arrived.
 */
async function settleByOurId(post: { id: string; workspaceId: string; text: string }, via: string, legs: { t: Leg; a: SendAttempt }[], first: Date, n: Counts): Promise<{ left: number; why?: string; error?: string; postIds: string[] }> {
  const left: { t: Leg; a: SendAttempt }[] = [];
  const postIds = new Set<string>();
  try {
    const rows = await v2PostsByExternalId(post.id, via);
    for (const { t, a } of legs) {
      const o = forAttempt(t, a, rows);
      if (o.kind === "no_entry") { left.push({ t, a }); continue; }
      await record(t, o, post.text, first, n);
      postIds.add(o.postId);
    }
    if (!left.length) return { left: 0, postIds: [...postIds] };
    const known = await db.socialPostTarget.findFirst({
      where: { status: "posted", providerPostId: { not: null }, sendAttempt: { contains: '"api":"v2"' }, postId: { not: post.id }, ...sentFrom(post.workspaceId, via) },
      orderBy: { postedAt: "desc" },
      select: { postId: true, providerPostId: true },
    });
    const proven = known ? (await v2PostsByExternalId(known.postId, via)).some((r) => r.postId === known.providerPostId) : false;
    const young = left.some(({ a }) => Date.now() - Date.parse(a.at) < STILL_ARRIVING_MS);
    if (!proven || young) {
      return { left: left.length, postIds: [...postIds], why: young ? "It was sent only minutes ago, so it may still be on its way." : "This app has no other post sent this way to check Zernio's answer against." };
    }
  } catch (e) {
    return { left: legs.length, postIds: [...postIds], error: e instanceof Error ? e.message : String(e) };
  }
  for (const { t } of left) n.failed += (await db.socialPostTarget.updateMany({ where: { id: t.id, status: "failed", providerPostId: null }, data: { error: NO_RECORD } })).count;
  return { left: 0, postIds: [...postIds] };
}

/**
 * Before a retry: ask Zernio about the legs whose version 2 send got no answer. Those it has are settled from its record
 * and are NOT sent; a leg it says failed is an ordinary retry; one it doesn't have goes again under the same key. When
 * Zernio can't be asked, those legs aren't sent. Returns what may be sent, and which of it is still without an answer.
 */
export async function settleBeforeResend<T extends Leg>(post: { id: string; workspaceId: string; text: string }, legs: T[]): Promise<{ send: T[]; unanswered: Set<string> }> {
  const waiting = legs.filter(isUnanswered);
  const asked = waiting.flatMap((t) => { const a = sentOnV2(t); return a ? [{ t, a }] : []; });
  const unanswered = new Set(waiting.map((t) => t.id));
  if (!asked.length) return { send: legs, unanswered };
  const drop = new Set<string>();
  // Each asked of the connection it was sent through (an account can be lent by another workspace).
  const read = new Map<string, ZernioListedPost[] | null>();
  for (const { t, a } of asked) {
    const via = sentThrough(t, post.workspaceId);
    if (!read.has(via)) read.set(via, await v2PostsByExternalId(post.id, via).catch(() => null));
    const rows = read.get(via) ?? null;
    if (!rows) {
      drop.add(t.id);
      await db.socialPostTarget.updateMany({ where: { id: t.id, status: "failed", providerPostId: null }, data: { error: `Nothing was sent again: Zernio couldn't be asked whether the last send arrived, and it ${MAY_HAVE_POSTED}. Try again in a few minutes.` } });
      continue;
    }
    const o = forAttempt(t, a, rows);
    if (o.kind === "failed") unanswered.delete(t.id);
    if (o.kind !== "posted" && o.kind !== "in_flight") continue;
    drop.add(t.id);
    await record(t, o, post.text, new Date(a.at), { posted: 0, failed: 0, pending: 0 });
  }
  return { send: legs.filter((t) => !drop.has(t.id)), unanswered };
}

/**
 * Look one post up. Reads Zernio, then writes only this post's waiting legs —
 * each under a guard, so a Retry that got there first is left alone.
 */
export async function lookUpUnanswered(postId: string, actorId?: string | null): Promise<UnansweredOutcome> {
  const none = (verdict: UnansweredVerdict, detail?: string): UnansweredOutcome => ({ postId, verdict, posted: 0, failed: 0, pending: 0, detail });
  const post = await db.socialPost.findUnique({ where: { id: postId }, include: { targets: true } });
  if (!post) return none("nothing");
  const legs = post.targets.filter(isUnanswered);
  if (!legs.length) return none("nothing");
  // One look per connection: an account another workspace lends was sent to through that workspace's.
  const out: UnansweredOutcome[] = [];
  for (const via of new Set(legs.map((t) => sentThrough(t, post.workspaceId)))) {
    out.push(await lookUpVia(post, legs.filter((t) => sentThrough(t, post.workspaceId) === via), via, actorId));
  }
  if (out.length === 1) return out[0];
  // Several: the least certain answer is the post's, with what each look settled added up.
  const worst = (["error", "unproven", "settled", "no_record", "nothing"] as const).find((v) => out.some((o) => o.verdict === v))!;
  return {
    postId, verdict: worst, posted: out.reduce((n, o) => n + o.posted, 0), failed: out.reduce((n, o) => n + o.failed, 0), pending: out.reduce((n, o) => n + o.pending, 0),
    detail: out.find((o) => o.verdict === worst)?.detail,
  };
}

async function lookUpVia(post: PostWithLegs, waiting: Leg[], via: string, actorId?: string | null): Promise<UnansweredOutcome> {
  const postId = post.id;
  const none = (verdict: UnansweredVerdict, detail?: string): UnansweredOutcome => ({ postId, verdict, posted: 0, failed: 0, pending: 0, detail });
  const ws = await db.workspace.findUnique({ where: { id: via }, select: { zernioProfileId: true } });
  if (!ws?.zernioProfileId || !(await zernioConfigured(via))) return none("error", "Zernio isn't connected for this workspace.");

  // The days the send could have reached Zernio in: from the first attempt
  // (its slot, or when a Post-now post was made) to the last write on the post.
  const first = post.scheduledAt ?? post.createdAt;
  const n: Counts = { posted: 0, failed: 0, pending: 0 };

  // Sent on version 2: asked for by this app's post id. What is left below is what version 1 sent.
  const byId = waiting.flatMap((t) => { const a = sentOnV2(t); return a ? [{ t, a }] : []; });
  if (byId.length) {
    const r = await settleByOurId(post, via, byId, first, n);
    if (n.posted + n.failed + n.pending > 0) await finish(post, first, n, r.postIds, actorId);
    if (byId.length === waiting.length) {
      if (r.postIds.length) return { postId, verdict: "settled", ...n };
      return r.error ? none("error", r.error) : r.left ? none("unproven", r.why) : { postId, verdict: "no_record", ...n };
    }
  }
  const open = waiting.filter((t) => !sentOnV2(t));
  const last = post.updatedAt > first ? post.updatedAt : first;
  if (last.getTime() - first.getTime() > MAX_SPAN_DAYS * DAY) return none("unproven", `It was tried over more than ${MAX_SPAN_DAYS} days.`);
  const attempts = [first, last];

  // The control: a post this app knows went out through Zernio, near those days.
  const nearest = (await db.socialPostTarget.findMany({
    where: {
      status: "posted",
      providerPostId: { not: null },
      postedAt: { gte: new Date(first.getTime() - CONTROL_REACH_DAYS * DAY), lte: new Date(last.getTime() + CONTROL_REACH_DAYS * DAY) },
      ...sentFrom(post.workspaceId, via),
    },
    select: { providerPostId: true, postedAt: true, accountId: true, post: { select: { text: true } } },
    take: 200,
  })).sort((a, b) => Math.abs(a.postedAt!.getTime() - first.getTime()) - Math.abs(b.postedAt!.getTime() - first.getTime()))[0] ?? null;
  const control = nearest ? { postId: nearest.providerPostId!, accountId: nearest.accountId, text: nearest.post.text, at: nearest.postedAt! } : null;

  const lo = Math.min(first.getTime(), control?.at.getTime() ?? Infinity) - DAY;
  const hi = Math.max(last.getTime(), control?.at.getTime() ?? -Infinity) + 2 * DAY;

  let rows: ZernioListedPost[];
  try {
    rows = await listZernioPosts({ profileId: ws.zernioProfileId, fromDate: new Date(lo), toDate: new Date(hi), workspaceId: via });
    // A date filter that means something other than "when it went out" would
    // hide the control (and the send with it): walk back from the newest post instead.
    if (control && !readsControl(rows, control).row) {
      const all = await listZernioPosts({ profileId: ws.zernioProfileId, workspaceId: via, max: 600 });
      const merged = new Map([...rows, ...all].map((r) => [r.postId, r]));
      rows = [...merged.values()];
    }
  } catch (e) {
    return none("error", e instanceof Error ? e.message : String(e));
  }
  const reads = readsControl(rows, control);

  const known = new Set(
    (await db.socialPostTarget.findMany({
      // Posts of either workspace: the lender's own stand in the same list.
      where: { providerPostId: { in: rows.map((r) => r.postId) }, post: { workspaceId: { in: [post.workspaceId, via] } } },
      select: { providerPostId: true },
    })).map((t) => t.providerPostId!),
  );
  const { matches, candidates, strangers } = matchListedPosts(post.text, open.map((t) => t.accountId), rows, known, attempts);

  if (!matches.length) {
    // "Not there" is said only when the list is proven to cover those days and
    // to tie rows to accounts — and, if other unknown posts went to these
    // accounts then, that their words can be told from this post's.
    const absent = reads.row && reads.account && !strangers && (candidates.length === 0 || reads.words);
    if (!absent) {
      return none("unproven", !control
        ? "This app has no other post from those days to check Zernio's list against."
        : !reads.row
          ? "Zernio's list for those days doesn't include a post this app knows it sent then."
          : !reads.account
            ? "Zernio's list doesn't say which account each post went to."
            : "Zernio's list holds other posts to these accounts from those days that this app can't tell from this one.");
    }
    const { count } = await db.socialPostTarget.updateMany({
      where: { id: { in: open.map((t) => t.id) }, status: "failed", providerPostId: null },
      data: { error: NO_RECORD },
    });
    await writeAudit({
      workspaceId: post.workspaceId, actorId: actorId ?? null, action: "social.unanswered_no_record", entityType: "social_post", entityId: post.id,
      meta: { legs: count, listed: rows.length, control: control?.postId ?? null, otherPostsToTheseAccounts: candidates.length },
    });
    return { postId, verdict: "no_record", posted: 0, failed: count, pending: 0 };
  }

  for (const t of open) await record(t, outcomeForLeg(t, matches), post.text, first, n);
  await finish(post, first, n, matches.map((m) => m.postId), actorId);
  return { postId, verdict: "settled", ...n };
}

/**
 * Roll the post up from its legs, as a send does — but only from the states a settled send rests in, so a Retry that has
 * claimed it isn't overwritten — then say it, and keep who asked.
 */
async function finish(post: { id: string; workspaceId: string; publishedAt: Date | null }, first: Date, n: Counts, zernioPostIds: string[], actorId?: string | null): Promise<void> {
  const fresh = await db.socialPostTarget.findMany({ where: { postId: post.id }, select: { status: true, postedAt: true } });
  const status = rollUpPostStatus(fresh);
  const anyOut = fresh.some((t) => t.status === "posted");
  const firstOut = fresh.filter((t) => t.status === "posted" && t.postedAt).map((t) => t.postedAt!.getTime()).sort((a, b) => a - b)[0];
  await db.socialPost.updateMany({
    where: { id: post.id, status: { in: ["failed", "partial"] } },
    data: { status, publishedAt: anyOut ? post.publishedAt ?? (firstOut ? new Date(firstOut) : first) : null },
  });
  await tellPostSettled(post.id);
  await writeAudit({
    workspaceId: post.workspaceId, actorId: actorId ?? null, action: "social.unanswered_settled", entityType: "social_post", entityId: post.id,
    meta: { zernioPostIds, ...n, status },
  });
}

let lastSweepAt = 0;

/**
 * Every workspace's unanswered sends, a few posts at a time. Rides the social
 * sweep (its lock keeps it off a send in progress) but looks only every few
 * hours: an answer that could not be had now is rarely to be had a minute
 * later, and each look is a listing call per post. `force` skips the wait.
 */
export async function settleUnansweredSends(opts: { force?: boolean } = {}): Promise<UnansweredOutcome[]> {
  const everyMin = Math.max(30, parseInt(process.env.UNANSWERED_LOOKUP_MIN ?? "360", 10) || 360);
  if (!opts.force && Date.now() - lastSweepAt < everyMin * 60_000) return [];
  lastSweepAt = Date.now();

  // The reasons `mayHavePosted` recognises, as a query; the function has the last word.
  const legs = await db.socialPostTarget.findMany({
    where: {
      status: "failed",
      providerPostId: null,
      OR: [
        { error: { contains: "may have posted", mode: "insensitive" } },
        { error: { contains: "timeout", mode: "insensitive" } },
        { error: { contains: "timed out", mode: "insensitive" } },
        { error: { contains: "time out", mode: "insensitive" } },
        { error: { contains: "aborted", mode: "insensitive" } },
      ],
      post: { updatedAt: { gte: new Date(Date.now() - MAX_AGE_DAYS * DAY) }, status: { in: ["failed", "partial"] } },
    },
    select: { postId: true, status: true, providerPostId: true, error: true },
    take: 200,
  });
  const postIds = [...new Set(legs.filter(isUnanswered).map((t) => t.postId))].slice(0, 10);
  const out: UnansweredOutcome[] = [];
  for (const id of postIds) out.push(await lookUpUnanswered(id));
  return out;
}
