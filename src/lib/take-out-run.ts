import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { parseQuestions, readSuggested } from "@/lib/ask-expert";
import { claimKey } from "@/lib/citations-extract";
import { applyEdits, editsFrom, FIELDS, leftOver, partsOf, type Edit, type LeftPart, type Part, readTakeOut, reworded, TAKE_OUT_SYSTEM, type Field, type TakeOut } from "@/lib/take-out";
import { askAll, settle, shareOut, TAKE_OUT_ALL_SYSTEM, together, type Pressed } from "@/lib/take-out-all";
import type { Prisma } from "@prisma/client";

/** Find what an article says that nobody can back, and take it out when a person says so (lib/take-out.ts). */

export type Ref = { kind: "finding" | "claim"; id: string };

const TEXT = { id: true, title: true, body: true, metaTitle: true, metaDescription: true, ogTitle: true, ogDescription: true, model: true, status: true, publishedUrl: true, protectedFromRewrite: true } as const;

/** The question or claim, if it is still open in this workspace, with its article. */
async function open(workspaceId: string, ref: Ref) {
  if (ref.kind === "finding") {
    const f = await db.blogFinding.findFirst({ where: { id: ref.id, workspaceId, kind: "knowledge", status: { in: ["open", "answered"] } }, include: { post: { select: TEXT } } });
    return f && { post: f.post, takeOut: f.takeOut, about: aboutOf(f) };
  }
  const c = await db.blogCitation.findFirst({ where: { id: ref.id, verified: false, post: { workspaceId } }, include: { post: { select: TEXT } } });
  return c && { post: c.post, takeOut: c.takeOut, about: c.claim };
}

const aboutOf = (f: { title: string; detail: string | null; questions: string }) => [f.title, f.detail ?? "", ...parseQuestions(f.questions).map((q) => q.q)].filter(Boolean).join("\n");

/** What the model answers about the numbered parts of an article. Null when none answered: the stand-in's text is no answer. */
async function read(workspaceId: string, post: { model: string | null }, parts: Part[], system: string, asks: string, long = false): Promise<string | null> {
  const { llm, resolveUsableModel } = await import("@/lib/llm");
  const res = await llm.complete({
    purpose: "article.take_out", model: await resolveUsableModel(post.model ?? "", workspaceId, "article.take_out"), workspaceId, temperature: 0, maxTokens: long ? 12_000 : 6000, timeoutMs: long ? 180_000 : 120_000,
    system,
    messages: [{ role: "user", content: `${asks}\n\nThe article:\n${parts.map((p, i) => `[${i + 1}] ${p.where === "body" ? `(${p.tag})` : `(${FIELDS[p.where]})`} ${p.inner}`).join("\n")}` }],
  }).catch((e) => { console.warn(`[take-out] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  return res && res.provider !== "mock" ? res.content ?? "" : null;
}

/** For the button: find the sentences and keep what each would say without it. Changes nothing in the article. Null when it isn't open any more. */
export async function findTakeOut(workspaceId: string, ref: Ref, actorId: string | null): Promise<{ postId: string; takeOut: TakeOut } | null> {
  const it = await open(workspaceId, ref);
  if (!it?.post.body) return null;
  const { post } = it;
  const look = async (): Promise<Omit<TakeOut, "at">> => {
    const none = (problem: string) => ({ edits: [], problem });
    if (post.protectedFromRewrite) return none("This article is protected from rewrites, so nothing was looked at. Turn that off on the article first.");
    const [{ isGloballyPaused }, { ownKeyStop }] = await Promise.all([import("@/lib/governance"), import("@/lib/own-key")]);
    if (await isGloballyPaused(workspaceId)) return none("Everything is paused in this workspace, so the article wasn't read.");
    const noKey = await ownKeyStop(workspaceId);
    if (noKey) return none(noKey);
    const parts = partsOf({ ...post, body: post.body! });
    const { sanitizeRichHtml } = await import("@/lib/richtext");
    const said = await read(workspaceId, post, parts, TAKE_OUT_SYSTEM, `What can't be backed:\n${it.about}`);
    const refused: LeftPart[] = [];
    const edits = said === null ? null : editsFrom(said, parts, sanitizeRichHtml, refused);
    return edits ? { edits, problem: null, ...(refused.length ? { left: leftOver(refused, it.about) } : {}) } : none("No AI model answered, so the article wasn't read. Try again in a few minutes.");
  };
  const takeOut: TakeOut = { at: new Date().toISOString(), ...(await look()) };
  const data = { takeOut: JSON.stringify(takeOut) };
  if (ref.kind === "finding") await db.blogFinding.updateMany({ where: { id: ref.id }, data });
  else await db.blogCitation.updateMany({ where: { id: ref.id }, data });
  await writeAudit({ workspaceId, actorId, action: "blog.take_out_looked", entityType: "blog_post", entityId: post.id, meta: { about: it.about.slice(0, 200), places: takeOut.edits.length, ...(takeOut.problem ? { problem: takeOut.problem.slice(0, 200) } : {}) } });
  return { postId: post.id, takeOut };
}

export type TakenOut = { ok: true; postId: string; places: number; /** Headings and titles given new words. */ worded: number; /** Places that still say it. */ left: number; live: boolean } | { ok: false; postId: string | null; reason: string };

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
type Text = Prisma.BlogPostGetPayload<{ select: typeof TEXT }>;
/**
 * Make these changes over the text that was read a moment ago, keep that text as a version, and `close` what it settles in the same
 * transaction. ⚠ A claim whose sentence went goes with it, or it would hold the article for nothing. A reason when nothing was changed.
 */
async function change(post: Text, edits: Edit[], label: string, actorId: string, close: (tx: Tx) => Promise<unknown>): Promise<{ fields: string[]; said: string } | { reason: string }> {
  const next = post.body ? applyEdits({ ...post, body: post.body }, edits) : null;
  if (!next) return { reason: "The article has changed since it was read, so nothing was taken out. Press Look again." };
  const { unwrapBlockParagraphs } = await import("@/lib/richtext");
  const fields = Object.fromEntries(edits.flatMap((e) => (e.where === "body" ? [] : [[e.where, next[e.where] ?? null]]))) as Partial<Record<Field, string>>;
  // A version holds the text only, so what a title or a search text said before stands in its name.
  const said = edits.flatMap((e) => (e.where === "body" ? [] : [`${FIELDS[e.where]} was “${e.before}”`])).join("; ");
  const done = await db.$transaction(async (tx) => {
    // Only over the text that was read a moment ago: someone may be saving.
    const { count } = await tx.blogPost.updateMany({ where: { id: post.id, body: post.body, title: post.title }, data: { body: unwrapBlockParagraphs(next.body), ...fields } });
    if (!count) return false;
    await tx.blogPostVersion.create({ data: { postId: post.id, label: `${label}${said ? `. ${said}` : ""}`, body: post.body!, actorId } });
    const was = claimKey(post.body!), now = claimKey(next.body);
    const open = await tx.blogCitation.findMany({ where: { postId: post.id, verified: false }, select: { id: true, claim: true } });
    const gone = open.filter((c) => { const k = claimKey(c.claim); return k.length > 8 && was.includes(k) && !now.includes(k); });
    if (gone.length) await tx.blogCitation.deleteMany({ where: { id: { in: gone.map((c) => c.id) } } });
    await close(tx);
    return true;
  });
  return done ? { fields: Object.keys(fields), said } : { reason: "The article was saved by someone just now, so nothing was taken out. Press Look again." };
}

const TAKEN = "nobody could back it, so it was taken out of the article";

/** Make the changes a person was shown (`at`), with the `words` they wrote for the headings and titles left, close the question or the claim, and keep the text as it was as a version. */
export async function applyTakeOut(workspaceId: string, ref: Ref, at: string, actorId: string, words: string[] = []): Promise<TakenOut> {
  const it = await open(workspaceId, ref);
  if (!it) return { ok: false, postId: null, reason: "That isn't open any more: someone answered, sourced or dropped it." };
  const { post } = it;
  const t = readTakeOut(it.takeOut);
  if (!t || t.at !== at || (!t.edits.length && !t.left?.length)) return { ok: false, postId: post.id, reason: "What you were shown has been replaced by a newer look. Read it, then press again." };
  const own = reworded(t.left ?? [], words), edits = [...t.edits, ...own];
  if (!edits.length) return { ok: false, postId: post.id, reason: "Nothing was changed: write new words for at least one place first." };
  if (post.protectedFromRewrite) return { ok: false, postId: post.id, reason: "This article is protected from rewrites, so nothing was changed." };
  const made = await change(post, edits, `before taking out: ${it.about.replace(/\s+/g, " ").slice(0, 60)}`, actorId, (tx) => ref.kind === "finding"
    ? tx.blogFinding.update({ where: { id: ref.id }, data: { status: "applied", reason: TAKEN, proposal: null, resolvedAt: new Date(), resolvedById: actorId } })
    : tx.blogCitation.deleteMany({ where: { id: ref.id } }));
  if ("reason" in made) return { ok: false, postId: post.id, reason: made.reason };
  // A marker left on words that stayed would mint the claim again on the next sweep.
  if (ref.kind === "claim") await (await import("@/lib/blog-autoreview")).removeMarkerForClaim(post.id, it.about);
  await writeAudit({ workspaceId, actorId, action: "blog.taken_out", entityType: "blog_post", entityId: post.id, meta: { about: it.about.slice(0, 200), places: t.edits.length, worded: own.length, fields: made.fields, ...(made.said ? { was: made.said } : {}) } });
  return { ok: true, postId: post.id, places: t.edits.length, worded: own.length, left: (t.left?.length ?? 0) - own.length, live: post.status === "published" && !!post.publishedUrl };
}

/** The article's open questions nobody has sent words for. ⚠ One with words waiting to be checked may have its answer, so it is never in the look. */
async function unanswered(workspaceId: string, postId: string) {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { ...TEXT, findings: { where: { kind: "knowledge", status: "open" }, orderBy: { createdAt: "asc" } } } });
  return post && { post, findings: post.findings.filter((f) => !readSuggested(f.suggested, parseQuestions(f.questions).length).some(Boolean)) };
}

/** One look for all of them: find everything that rests on any. Changes nothing in the article. */
export async function findAll(workspaceId: string, postId: string, actorId: string): Promise<{ ok: true; places: number; questions: number; /** Those the article says nothing about. */ more: number } | { ok: false; reason: string }> {
  const it = await unanswered(workspaceId, postId);
  if (!it?.post.body || !it.findings.length) return { ok: false, reason: "There is no open question without an answer on this article any more." };
  const { post, findings } = it;
  if (post.protectedFromRewrite) return { ok: false, reason: "This article is protected from rewrites, so nothing was looked at. Turn that off on the article first." };
  const { aiStop, noAnswerSays } = await import("@/lib/press-says");
  const stop = await aiStop(workspaceId);
  if (stop) return { ok: false, reason: stop };
  const parts = partsOf({ ...post, body: post.body! }), qs = findings.map((f) => ({ id: f.id, head: `${f.title}\n${f.detail ?? ""}`, about: aboutOf(f) }));
  const { sanitizeRichHtml } = await import("@/lib/richtext");
  const said = await read(workspaceId, post, parts, TAKE_OUT_ALL_SYSTEM, askAll(qs), true);
  const found = said === null ? null : shareOut(said, parts, sanitizeRichHtml, qs, new Date().toISOString());
  if (!found) return { ok: false, reason: await noAnswerSays(workspaceId, "The article wasn't read, and nothing has changed.", said !== null) };
  await db.$transaction(findings.map((f, i) => db.blogFinding.updateMany({ where: { id: f.id, status: "open" }, data: { takeOut: JSON.stringify(found[i]) } })));
  const t = together(findings.map((f, i) => ({ id: f.id, title: f.title, takeOut: JSON.stringify(found[i]) })))!;
  const places = t.edits.length + t.left.length;
  await writeAudit({ workspaceId, actorId, action: "blog.take_out_looked", entityType: "blog_post", entityId: post.id, meta: { about: "all open questions", questions: findings.length, places } });
  return { ok: true, places, questions: findings.length, more: t.more.length };
}

export type TakenAll = { ok: true; places: number; worded: number; closed: number; open: number; live: boolean } | { ok: false; reason: string };

/** Take out what is ticked of what a person was shown (`at`), and close the questions that settles. */
export async function applyAll(workspaceId: string, postId: string, at: string, pressed: Pressed, actorId: string): Promise<TakenAll> {
  const it = await unanswered(workspaceId, postId);
  const t = it && together(it.findings);
  if (!it || !t || t.at !== at) return { ok: false, reason: "What you were shown has been replaced or settled since. Look at the article again." };
  const { post } = it;
  const s = settle(t, pressed);
  if (!s.edits.length && !s.dismissed.length) return { ok: false, reason: "Nothing was ticked, so nothing was changed." };
  if (s.edits.length && post.protectedFromRewrite) return { ok: false, reason: "This article is protected from rewrites, so nothing was changed." };
  const close = async (tx: Tx) => {
    const end = { resolvedAt: new Date(), resolvedById: actorId, proposal: null };
    const open = { workspaceId, postId, status: "open" };
    if (s.out.length) await tx.blogFinding.updateMany({ where: { ...open, id: { in: s.out } }, data: { ...end, status: "applied", reason: TAKEN } });
    if (s.dismissed.length) await tx.blogFinding.updateMany({ where: { ...open, id: { in: s.dismissed } }, data: { ...end, status: "dismissed", reason: "nobody has the answer, and the article says nothing that rests on it" } });
    // What was found for the others was read in a text that has changed now.
    await tx.blogFinding.updateMany({ where: { ...open, id: { in: s.open } }, data: { takeOut: null } });
  };
  let fields: string[] = [], was = "";
  if (s.edits.length) {
    const n = t.members.length - t.more.length;
    const made = await change(post, s.edits, `before taking out what nobody could back (${n === 1 ? "one question" : `${n} questions`})`, actorId, close);
    if ("reason" in made) return { ok: false, reason: made.reason };
    fields = made.fields; was = made.said;
  } else await db.$transaction(close);
  const closed = s.out.length + s.dismissed.length, places = s.edits.length - s.worded;
  await writeAudit({ workspaceId, actorId, action: "blog.taken_out", entityType: "blog_post", entityId: post.id, meta: { about: "all open questions", places, worded: s.worded, closed, open: s.open.length, fields, ...(was ? { was } : {}) } });
  return { ok: true, places, worded: s.worded, closed, open: s.open.length, live: post.status === "published" && !!post.publishedUrl };
}
