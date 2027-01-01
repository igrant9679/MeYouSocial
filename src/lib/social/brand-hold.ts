import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { withPictures } from "@/lib/social/picture-words-data";
import { writeAudit } from "@/lib/governance";
import { houseRules, workspacesWithRules } from "@/lib/house-rules";
import {
  ARTICLE_CHECK_SYSTEM, BRAND_CHECK_KEY, brandCheckOn, breakLine, breaksToShow, checkKey, checkPrompt, CHECK_SYSTEM, heldHeading, needsCheck, partsOf, readBrandCheck, readVerdict,
  rewriteForRules, rulesFrom, type BrandBreak, type BrandCheck, type CheckablePost, type CheckedPart,
} from "@/lib/social/brand-check";

/**
 * The brand check's reading and its hold (2026-12-26; the decisions are `brand-check.ts`).
 *
 * A post is read once for its words and the rules as they are: when the engine writes it, else within a minute of being
 * scheduled or sent for approval (`checkUpcomingPosts`), else at the send itself (`holdIfItBreaks` from
 * `publishSocialPost`). One that breaks a rule becomes `approval: "pending"`, so every path that already refuses an
 * unapproved post refuses this one, and an admin's Approve is the way past it.
 *
 * ⚠ A reading that got no answer is not an answer: the post is left as it was, never marked checked, and never held for a
 *   provider's outage. The send says so in the audit log when it goes out unread.
 * ⚠ Only a post nobody has seen yet is held at the send. A retry of legs that failed was read before its first send.
 */

const POST_SELECT = {
  id: true, workspaceId: true, text: true, firstComment: true, status: true, approval: true, scheduledAt: true, brandCheck: true, createdById: true, updatedAt: true, mediaKeys: true,
  targets: { select: { provider: true, text: true, firstComment: true, options: true, mediaKeys: true, status: true, providerPostId: true } },
} as const;
type PostRow = CheckablePost & {
  id: string; workspaceId: string; status: string; approval: string | null; scheduledAt: Date | null; brandCheck: string | null; createdById: string | null; updatedAt: Date;
};

/** One post as the check reads it, the words of its pictures with it. */
async function postToRead(id: string) {
  const post = await db.socialPost.findUnique({ where: { id }, select: POST_SELECT });
  return post && (await withPictures(post.workspaceId, [post]))[0];
}

/** The workspace's written rules; empty when there are none or the check is off. */
export async function brandRulesFor(workspaceId: string): Promise<string[]> {
  const [raw, tone] = await Promise.all([
    getSetting(BRAND_CHECK_KEY, workspaceId).catch(() => ""),
    houseRules(workspaceId),
  ]);
  return brandCheckOn(raw) ? rulesFrom(tone) : [];
}

/** One reading of these words against these rules, or null when no real model answered. */
export async function readAgainst(workspaceId: string, rules: string[], parts: CheckedPart[], opts: { timeoutMs?: number; article?: boolean } = {}): Promise<BrandCheck | null> {
  const done = (breaks: BrandBreak[]): BrandCheck => ({ key: checkKey(rules, parts), at: new Date().toISOString(), breaks });
  if (!parts.length) return done([]);
  try {
    const { llm, resolveUsableModel } = await import("@/lib/llm");
    const model = await resolveUsableModel("", workspaceId, opts.article ? "blog.brand_check" : "social.brand_check");
    const ask = {
      model,
      messages: [{ role: "user" as const, content: checkPrompt(rules, parts) }],
      workspaceId,
      temperature: 0,
      timeoutMs: opts.timeoutMs ?? 60_000,
    };
    const res = opts.article
      ? await llm.complete({ purpose: "blog.brand_check", system: ARTICLE_CHECK_SYSTEM, ...ask })
      : await llm.complete({ purpose: "social.brand_check", system: CHECK_SYSTEM, ...ask });
    if (res.provider === "mock") return null;
    const breaks = readVerdict(res.content ?? "", rules, parts);
    return breaks ? done(breaks) : null;
  } catch (e) {
    console.warn(`[brand-check] ${workspaceId}: not read — ${e instanceof Error ? e.message.slice(0, 160) : e}`);
    return null;
  }
}

/** Keep the answer without touching `updatedAt`: an editor holding unsaved changes compares it (composer-keep.ts). */
async function record(post: PostRow, check: BrandCheck): Promise<void> {
  await db.socialPost.updateMany({ where: { id: post.id, updatedAt: post.updatedAt }, data: { brandCheck: JSON.stringify(check), updatedAt: post.updatedAt } });
}

/**
 * Hold a post that breaks a rule: it waits for approval with the time it had. Claimed on the words that were read, so a
 * post edited or decided while the model was reading is left alone and read again.
 */
async function hold(post: PostRow, found: BrandCheck, from: string[]): Promise<boolean> {
  const check: BrandCheck = post.approval === null ? { ...found, held: post.status === "draft" ? "draft" : "scheduled" } : found;
  const r = await db.socialPost.updateMany({
    where: { id: post.id, text: post.text, approval: post.approval, status: { in: from } },
    data: { approval: "pending", approvedById: null, approvedAt: null, reviewNote: null, status: "draft", brandCheck: JSON.stringify(check) },
  });
  if (!r.count) return false;
  await writeAudit({
    workspaceId: post.workspaceId, action: "social.brand_held", entityType: "social_post", entityId: post.id,
    meta: { breaks: check.breaks.map((b) => ({ rule: b.rule.slice(0, 160), quote: b.quote?.slice(0, 160) ?? null })), was: post.status },
  });
  const [{ notify }, { approvalsHref }] = await Promise.all([import("@/lib/notify"), import("@/lib/social/approvals-view")]);
  await notify({
    workspaceId: post.workspaceId,
    kind: "approval_needed",
    title: check.breaks.length === 1 ? "A post breaks one of your brand rules, so it is held" : `A post breaks ${check.breaks.length} of your brand rules, so it is held`,
    body: check.breaks.map(breakLine).join(" ").slice(0, 400),
    path: approvalsHref(post.id),
    entityType: "social_post",
    entityId: post.id,
  }).catch(() => undefined);
  return true;
}

/**
 * The words were changed and pass now, and only the check made this post wait: it goes back to what it was. Never while
 * the approval workflow is on, and never into a schedule its networks would refuse.
 */
async function release(post: PostRow, check: BrandCheck, was: "scheduled" | "draft"): Promise<boolean> {
  if ((await getSetting("social:require_approval", post.workspaceId).catch(() => "true")) === "true") return false;
  const { scheduleRefusal } = await import("@/lib/social/validate");
  const ahead = was === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() > Date.now();
  const scheduled = ahead && !(await scheduleRefusal(post.id));
  const r = await db.socialPost.updateMany({
    where: { id: post.id, text: post.text, approval: "pending", status: "draft", updatedAt: post.updatedAt },
    data: { approval: null, reviewNote: null, status: scheduled ? "scheduled" : "draft", brandCheck: JSON.stringify(check) },
  });
  if (!r.count) return false;
  await writeAudit({ workspaceId: post.workspaceId, action: "social.brand_released", entityType: "social_post", entityId: post.id, meta: { to: scheduled ? "scheduled" : "draft" } });
  return true;
}

/** The post's breaches when it is held now, else null. Reuses the kept answer while the words and rules are the same. */
async function checkOne(post: PostRow, rules: string[], from: string[], timeoutMs?: number): Promise<{ read: boolean; held: BrandBreak[] | null }> {
  const parts = partsOf(post);
  const key = checkKey(rules, parts);
  let check = readBrandCheck(post.brandCheck);
  if (needsCheck(post, key)) {
    const was = post.approval === "pending" ? check?.held : undefined;
    check = await readAgainst(post.workspaceId, rules, parts, { timeoutMs });
    if (!check) return { read: false, held: null };
    if (was) {
      if (!check.breaks.length && (await release(post, check, was))) return { read: true, held: null };
      check = { ...check, held: was };
    }
    if (!check.breaks.length || post.approval === "pending" || post.approval === "changes") {
      await record(post, check);
      return { read: true, held: null };
    }
  } else if (post.approval === "approved" || post.approval === "pending" || post.approval === "changes" || !check?.breaks.length) {
    return { read: true, held: null };
  }
  return { read: true, held: check && (await hold(post, check, from)) ? check.breaks : null };
}

/**
 * At the send: the breaches when this post is held instead of sent, else null. `claimed` is the scheduler's (the row is
 * already "publishing"). Quick, because someone may be waiting on the button.
 */
export async function holdIfItBreaks(postId: string, claimed: boolean): Promise<BrandBreak[] | null> {
  const post = await postToRead(postId);
  if (!post || post.targets.some((t) => t.status !== "pending" || t.providerPostId)) return null;
  const rules = await brandRulesFor(post.workspaceId);
  if (!rules.length) return null;
  const r = await checkOne(post, rules, claimed ? ["publishing"] : ["draft", "scheduled"], 25_000);
  if (!r.read) {
    await writeAudit({ workspaceId: post.workspaceId, action: "social.brand_unread", entityType: "social_post", entityId: post.id, meta: { why: "no AI answer before the send" } });
  }
  return r.held;
}

// A post whose reading got no answer waits before it is tried again: a refusing provider isn't asked every minute.
const RETRY_MS = 10 * 60_000;
const waitUntil = new Map<string, number>();
const PER_WORKSPACE = 5;

/** The minute pass: posts scheduled or waiting for approval that haven't been read as they are now, the soonest first. */
export async function checkUpcomingPosts(now = Date.now()): Promise<{ read: number; held: number }> {
  const out = { read: 0, held: 0 };
  const written = await workspacesWithRules();
  if (!written.length) return out;
  const { pausedWorkspaceIds } = await import("@/lib/governance");
  const { workspacesMissingOwnKey } = await import("@/lib/own-key");
  // Paused, or with no AI key of its own to read with: neither is asked.
  const paused = new Set([...(await pausedWorkspaceIds()), ...(await workspacesMissingOwnKey())]);
  for (const [id, until] of waitUntil) if (until <= now) waitUntil.delete(id);
  for (const workspaceId of written) {
    if (paused.has(workspaceId)) continue;
    const rules = await brandRulesFor(workspaceId);
    if (!rules.length) continue;
    const posts = await withPictures(workspaceId, await db.socialPost.findMany({
      where: { workspaceId, OR: [{ status: "scheduled" }, { status: "draft", approval: "pending" }] },
      select: POST_SELECT,
      orderBy: [{ scheduledAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 500,
    }));
    const due = posts.filter((p) => !waitUntil.has(p.id) && (needsCheck(p, checkKey(rules, partsOf(p))) || (p.approval === null && !!readBrandCheck(p.brandCheck)?.breaks.length))).slice(0, PER_WORKSPACE);
    for (const post of due) {
      const r = await checkOne(post, rules, ["draft", "scheduled"]);
      if (r.read) out.read++; else waitUntil.set(post.id, now + RETRY_MS);
      if (r.held) out.held++;
    }
  }
  return out;
}

type NewTargets = CheckablePost["targets"];

/**
 * For the engine's writers: the post read before it is stored, rewritten once if it broke a rule. `check` goes on the new
 * row (null when there are no rules or no answer came); a post that still breaks one is held right after it is made
 * (`holdNew`), so it keeps the time it was given.
 */
export async function withinRules(input: {
  workspaceId: string;
  text: string;
  /** The post's legs, as they will be stored with the text they're given: a leg's own version holds that text too. */
  targets: (text: string) => NewTargets;
  /** One more version from the same writer, already settled to fit; null when none came or none fits. */
  rewrite: (text: string, request: string) => Promise<string | null>;
  /** Takes off what the post can do without (its longer texts); false when there is nothing to take. Tried before a rewrite. */
  drop?: () => boolean;
}): Promise<{ text: string; check: BrandCheck | null; rewritten: boolean }> {
  const same = { text: input.text, check: null, rewritten: false };
  const rules = await brandRulesFor(input.workspaceId).catch(() => [] as string[]);
  if (!rules.length) return same;
  const read = (text: string) => readAgainst(input.workspaceId, rules, partsOf({ text, firstComment: null, targets: input.targets(text) }));
  let first = await read(input.text);
  if (first?.breaks.length && input.drop?.()) first = await read(input.text);
  if (!first?.breaks.length) return { ...same, check: first };
  const again = await input.rewrite(input.text, rewriteForRules(first.breaks)).catch(() => null);
  const second = again ? await read(again) : null;
  // The rewrite is kept only when it was read and breaks less: otherwise the first goes to a person, with its reason.
  return again && second && second.breaks.length < first.breaks.length
    ? { text: again, check: second, rewritten: true }
    : { text: input.text, check: first, rewritten: false };
}

/** Hold a post the engine has just stored with a breach. True when it now waits on Approvals because of it. */
export async function holdNew(postId: string): Promise<boolean> {
  const post = await postToRead(postId);
  const check = readBrandCheck(post?.brandCheck);
  // Nobody has read an engine's post, so an approval it was created with (an admin's Draft now) doesn't cover a breach.
  if (!post || !check?.breaks.length || post.approval === "pending" || post.approval === "changes") return false;
  return hold(post, check, ["draft", "scheduled"]);
}

/**
 * What to keep on a post an admin approves: these words under these rules are theirs to answer for, so the check doesn't
 * hold them again. Undefined (leave it) when there are no rules.
 */
export async function approvedCheck(postId: string): Promise<string | undefined> {
  const post = await postToRead(postId);
  if (!post) return undefined;
  const rules = await brandRulesFor(post.workspaceId).catch(() => [] as string[]);
  if (!rules.length) return undefined;
  const key = checkKey(rules, partsOf(post));
  const known = readBrandCheck(post.brandCheck);
  return JSON.stringify({ key, at: new Date().toISOString(), breaks: known?.key === key ? known.breaks : [], approved: true } satisfies BrandCheck);
}

/** Why a held post is held, for a screen: null when no brand rule is behind it. */
export function brandReason(post: CheckablePost & { brandCheck?: string | null }): { heading: string; breaks: BrandBreak[] } | null {
  const breaks = breaksToShow(post);
  return breaks.length ? { heading: heldHeading(breaks.length), breaks } : null;
}
