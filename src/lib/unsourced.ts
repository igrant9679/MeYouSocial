import { db } from "@/lib/db";
import { articleCompanyLine } from "@/lib/brand-context-text";
import { ownSite } from "@/lib/find-answers-run";
import { takenOutOf, unsourcedIn, withoutClaims } from "@/lib/draft-claims";
import { writeAudit } from "@/lib/governance";
import { parseAnswers } from "@/lib/sme";

/**
 * Articles that state a figure, a study or a client story with nothing to show for it (`unsourcedIn`): the ones written before drafts were
 * checked, and the ones written by hand. Reads what is stored: no AI, no web, and it changes no article. A person says which of them need a
 * source; those become claims (`BlogCitation`), with Find a source and Nobody can back this up. `npm run eval:unsourced-db`.
 */

const STEPS = ["final_approval", "draft_review", "published"];
/** Articles one page reads, the newest first. */
export const READ_AT_MOST = 200;
const FINE = "blog.claim_fine";
const ASK = "blog.claim_asked";
/** Dropping a claim leaves its sentence: somebody has decided, so it isn't listed again. */
const DROPPED = "blog.citation_dropped";

export type Unsourced = { id: string; title: string; status: string; claims: string[] };

/** What the company says about itself: Brand, its documents, and its experts' answers. */
export async function companyFacts(workspaceId: string): Promise<string> {
  const [org, facts, docs, experts] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    db.brandFact.findMany({ where: { workspaceId }, select: { title: true, detail: true } }),
    db.brandDocument.findMany({ where: { workspaceId, includeInContext: true, text: { not: null } }, select: { text: true }, take: 20 }),
    db.smeProfile.findMany({ where: { workspaceId, kind: "expert" }, select: { answers: true, bio: true, credentials: true }, take: 20 }),
  ]);
  return [
    articleCompanyLine(org) ?? "",
    ...facts.map((f) => `${f.title}. ${f.detail ?? ""}`),
    ...docs.map((d) => d.text!),
    ...experts.flatMap((e) => [e.bio ?? "", e.credentials ?? "", ...Object.values(parseAnswers(e.answers))]),
  ].join("\n");
}

/** The articles that say something with no source, those nearest to going out first. One article when `postId` is given. */
export async function unsourcedArticles(workspaceId: string, postId?: string): Promise<Unsourced[]> {
  const posts = await db.blogPost.findMany({
    where: { workspaceId, body: { not: null }, ...(postId ? { id: postId } : { status: { in: STEPS } }) },
    orderBy: { updatedAt: "desc" }, take: READ_AT_MOST,
    select: { id: true, title: true, status: true, body: true, citations: { select: { claim: true } }, findings: { where: { answers: { not: null } }, select: { answers: true } } },
  });
  if (!posts.length) return [];
  const [facts, own, rows] = await Promise.all([
    companyFacts(workspaceId),
    ownSite(workspaceId),
    db.auditLog.findMany({ where: { workspaceId, action: { in: [FINE, DROPPED, "blog.draft_generated"] }, entityId: { in: posts.map((p) => p.id) } }, select: { entityId: true, meta: true } }),
  ]);
  const fine = new Map<string, { claim: string }[]>();
  for (const r of rows) fine.set(r.entityId!, [...(fine.get(r.entityId!) ?? []), ...takenOutOf(r.meta, "fineClaims").map((claim) => ({ claim }))]);
  return posts.map((p) => {
    // An answer somebody gave to this article's own questions backs this article.
    const told = p.findings.flatMap((f) => { try { const a: unknown = JSON.parse(f.answers!); return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []; } catch { return []; } });
    const all = unsourcedIn(p.body!, facts, [...p.citations, ...(fine.get(p.id) ?? [])], own ?? "");
    return { id: p.id, title: p.title, status: p.status, claims: told.length ? unsourcedIn(p.body!, told.join("\n"), [], own ?? "").filter((c) => all.includes(c)) : all };
  }).filter((p) => p.claims.length).sort((a, b) => STEPS.indexOf(a.status) - STEPS.indexOf(b.status));
}

/**
 * The article as other texts may lean on it: without what it states and nobody has a source for (listed here, or an open claim). ⚠ Every text written
 * FROM an article reads this, never `body`: a figure in a draft nobody could back went on into the posts that promote it.
 */
export async function backedBody(workspaceId: string, post: { id: string; body: string | null }): Promise<string> {
  if (!post.body) return "";
  const [[now], open] = await Promise.all([
    unsourcedArticles(workspaceId, post.id),
    db.blogCitation.findMany({ where: { postId: post.id, verified: false }, select: { claim: true } }),
  ]);
  return withoutClaims(post.body, [...open, ...(now?.claims ?? []).map((claim) => ({ claim }))]);
}

/** A person's word on some of them: `asked` lists each as a claim to source, else they are fine as they are. Only what is still on the list. */
export async function settleUnsourced(workspaceId: string, postId: string, claims: string[], asked: boolean, actorId: string): Promise<number> {
  const [now] = await unsourcedArticles(workspaceId, postId);
  const mine = now?.claims.filter((c) => claims.includes(c)) ?? [];
  if (!mine.length) return 0;
  if (asked) await db.blogCitation.createMany({ data: mine.map((claim) => ({ postId, claim })) });
  await writeAudit({ workspaceId, actorId, action: asked ? ASK : FINE, entityType: "blog_post", entityId: postId, meta: asked ? { claims: mine.map((c) => c.slice(0, 240)) } : { fineClaims: mine.map((c) => c.slice(-240)) } });
  return mine.length;
}
