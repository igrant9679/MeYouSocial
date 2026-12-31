import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { parseQuestions } from "@/lib/ask-expert";
import { claimKey } from "@/lib/citations-extract";
import { applyEdits, editsFrom, FIELDS, leftOver, partsOf, type LeftPart, readTakeOut, reworded, TAKE_OUT_SYSTEM, type Field, type TakeOut } from "@/lib/take-out";

/** Find what an article says that nobody can back, and take it out when a person says so (lib/take-out.ts). */

export type Ref = { kind: "finding" | "claim"; id: string };

const TEXT = { id: true, title: true, body: true, metaTitle: true, metaDescription: true, ogTitle: true, ogDescription: true, model: true, status: true, publishedUrl: true, protectedFromRewrite: true } as const;

/** The question or claim, if it is still open in this workspace, with its article. */
async function open(workspaceId: string, ref: Ref) {
  if (ref.kind === "finding") {
    const f = await db.blogFinding.findFirst({ where: { id: ref.id, workspaceId, kind: "knowledge", status: { in: ["open", "answered"] } }, include: { post: { select: TEXT } } });
    return f && { post: f.post, takeOut: f.takeOut, about: [f.title, f.detail ?? "", ...parseQuestions(f.questions).map((q) => q.q)].filter(Boolean).join("\n") };
  }
  const c = await db.blogCitation.findFirst({ where: { id: ref.id, verified: false, post: { workspaceId } }, include: { post: { select: TEXT } } });
  return c && { post: c.post, takeOut: c.takeOut, about: c.claim };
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
    const [{ llm, resolveUsableModel }, { sanitizeRichHtml }] = await Promise.all([import("@/lib/llm"), import("@/lib/richtext")]);
    const res = await llm.complete({
      purpose: "article.take_out", model: await resolveUsableModel(post.model ?? "", workspaceId, "article.take_out"), workspaceId, temperature: 0, maxTokens: 6000, timeoutMs: 120_000,
      system: TAKE_OUT_SYSTEM,
      messages: [{ role: "user", content: `What can't be backed:\n${it.about}\n\nThe article:\n${parts.map((p, i) => `[${i + 1}] ${p.where === "body" ? `(${p.tag})` : `(${FIELDS[p.where]})`} ${p.inner}`).join("\n")}` }],
    }).catch((e) => { console.warn(`[take-out] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
    const refused: LeftPart[] = [];
    const edits = res && res.provider !== "mock" ? editsFrom(res.content ?? "", parts, sanitizeRichHtml, refused) : null;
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
  const next = post.body ? applyEdits({ ...post, body: post.body }, edits) : null;
  if (!next) return { ok: false, postId: post.id, reason: "The article has changed since it was read, so nothing was taken out. Press Look again." };

  const { unwrapBlockParagraphs } = await import("@/lib/richtext");
  const fields = Object.fromEntries(edits.flatMap((e) => (e.where === "body" ? [] : [[e.where, next[e.where] ?? null]]))) as Partial<Record<Field, string>>;
  // A version holds the text only, so what a title or a search text said before stands in its name.
  const said = edits.flatMap((e) => (e.where === "body" ? [] : [`${FIELDS[e.where]} was “${e.before}”`])).join("; ");
  const done = await db.$transaction(async (tx) => {
    // Only over the text that was read a moment ago: someone may be saving.
    const { count } = await tx.blogPost.updateMany({ where: { id: post.id, body: post.body, title: post.title }, data: { body: unwrapBlockParagraphs(next.body), ...fields } });
    if (!count) return false;
    await tx.blogPostVersion.create({ data: { postId: post.id, label: `before taking out: ${it.about.replace(/\s+/g, " ").slice(0, 60)}${said ? `. ${said}` : ""}`, body: post.body!, actorId } });
    // A claim whose sentence just went holds the article for nothing.
    const was = claimKey(post.body!), now = claimKey(next.body);
    const open = await tx.blogCitation.findMany({ where: { postId: post.id, verified: false }, select: { id: true, claim: true } });
    const gone = open.filter((c) => { const k = claimKey(c.claim); return k.length > 8 && was.includes(k) && !now.includes(k); });
    if (gone.length) await tx.blogCitation.deleteMany({ where: { id: { in: gone.map((c) => c.id) } } });
    if (ref.kind === "finding") await tx.blogFinding.update({ where: { id: ref.id }, data: { status: "applied", reason: "nobody could back it, so it was taken out of the article", proposal: null, resolvedAt: new Date(), resolvedById: actorId } });
    else await tx.blogCitation.deleteMany({ where: { id: ref.id } });
    return true;
  });
  if (!done) return { ok: false, postId: post.id, reason: "The article was saved by someone just now, so nothing was taken out. Press Look again." };
  // A marker left on words that stayed would mint the claim again on the next sweep.
  if (ref.kind === "claim") await (await import("@/lib/blog-autoreview")).removeMarkerForClaim(post.id, it.about);
  await writeAudit({ workspaceId, actorId, action: "blog.taken_out", entityType: "blog_post", entityId: post.id, meta: { about: it.about.slice(0, 200), places: t.edits.length, worded: own.length, fields: Object.keys(fields), ...(said ? { was: said } : {}) } });
  return { ok: true, postId: post.id, places: t.edits.length, worded: own.length, left: (t.left?.length ?? 0) - own.length, live: post.status === "published" && !!post.publishedUrl };
}
