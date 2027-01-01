import { db } from "@/lib/db";
import { hasRow } from "@/lib/citations-extract";
import { storiesAsFacts } from "@/lib/customer-stories-run";
import { articleCompanyLine } from "@/lib/brand-context-text";
import { readSuggested } from "@/lib/ask-expert";
import { fromWeb } from "@/lib/web-answers";
import { ownSites } from "@/lib/find-answers-run";
import { takenOutOf, unsourcedFields, unsourcedIn, withoutClaims } from "@/lib/draft-claims";
import type { Field } from "@/lib/take-out";
import { writeAudit } from "@/lib/governance";
import { sameWords } from "@/lib/sentences";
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

export type Unsourced = { id: string; title: string; status: string; claims: string[]; /** Those that stand in the title, or a search or share text, and not in the article. */ fields: { where: Field; claim: string }[] };

/** What the company says about itself: Brand, its documents, its experts' answers, and what its customers said (lib/customer-stories.ts). */
export async function companyFacts(workspaceId: string): Promise<string> {
  const [org, facts, docs, experts, stories] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    db.brandFact.findMany({ where: { workspaceId }, select: { title: true, detail: true } }),
    db.brandDocument.findMany({ where: { workspaceId, includeInContext: true, text: { not: null } }, select: { text: true }, take: 20 }),
    db.smeProfile.findMany({ where: { workspaceId, kind: "expert" }, select: { answers: true, bio: true, credentials: true }, take: 20 }),
    storiesAsFacts(workspaceId),
  ]);
  return [
    articleCompanyLine(org) ?? "",
    ...facts.map((f) => `${f.title}. ${f.detail ?? ""}`),
    ...docs.map((d) => d.text!),
    ...experts.flatMap((e) => [e.bio ?? "", e.credentials ?? "", ...Object.values(parseAnswers(e.answers))]),
    stories,
  ].join("\n");
}

/** What a person called fine on an idea ("ideas.claim_fine"), by idea: whoever writes from it was told it, and may say it. */
export async function fineOnIdeas(workspaceId: string, ideaIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ideaIds.length) return out;
  const rows = await db.auditLog.findMany({ where: { workspaceId, action: "ideas.claim_fine", entityId: { in: ideaIds } }, select: { entityId: true, meta: true } });
  for (const r of rows) out.set(r.entityId!, [...(out.get(r.entityId!) ?? []), ...takenOutOf(r.meta, "fineClaims")]);
  return out;
}

/** The same for the ideas an article was written from. */
export async function fineForArticles(workspaceId: string, postIds: string[]): Promise<Map<string, string[]>> {
  const ideas = await db.blogIdea.findMany({ where: { workspaceId, postId: { in: postIds } }, select: { id: true, postId: true } });
  const said = await fineOnIdeas(workspaceId, ideas.map((i) => i.id));
  const out = new Map<string, string[]>();
  for (const i of ideas) if (said.has(i.id)) out.set(i.postId!, [...(out.get(i.postId!) ?? []), ...said.get(i.id)!]);
  return out;
}

/** What is settled on each article itself: called fine, dropped, or passed when its draft was checked. */
export async function fineOnArticles(workspaceId: string, postIds: string[]): Promise<Map<string, { claim: string }[]>> {
  const rows = await db.auditLog.findMany({ where: { workspaceId, action: { in: [FINE, DROPPED, "blog.draft_generated"] }, entityId: { in: postIds } }, select: { entityId: true, meta: true } });
  const out = new Map<string, { claim: string }[]>();
  for (const r of rows) out.set(r.entityId!, [...(out.get(r.entityId!) ?? []), ...takenOutOf(r.meta, "fineClaims").map((claim) => ({ claim }))]);
  return out;
}

/** The articles that say something with no source, those nearest to going out first. Only the one, or the ones, in `of` when it is given. */
export async function unsourcedArticles(workspaceId: string, of?: string | string[]): Promise<Unsourced[]> {
  const posts = await db.blogPost.findMany({
    where: { workspaceId, body: { not: null }, ...(of ? { id: typeof of === "string" ? of : { in: of } } : { status: { in: STEPS } }) },
    orderBy: { updatedAt: "desc" }, take: READ_AT_MOST,
    select: { id: true, title: true, metaTitle: true, metaDescription: true, ogTitle: true, ogDescription: true, status: true, body: true, citations: { select: { claim: true } }, findings: { where: { answers: { not: null } }, select: { answers: true, suggested: true } }, notes: { select: { text: true } }, translationOf: { select: { notes: { select: { text: true } } } } },
  });
  if (!posts.length) return [];
  const [facts, own, onIdeas, fine] = await Promise.all([
    companyFacts(workspaceId),
    ownSites(workspaceId),
    fineForArticles(workspaceId, posts.map((p) => p.id)),
    fineOnArticles(workspaceId, posts.map((p) => p.id)),
  ]);
  return posts.map((p) => {
    // ⚠ A public page's words back nothing by standing in an answer: the link to that page does, in the article itself.
    // An answer somebody gave to this article's own questions backs this article, and so do the notes it was written from and what they called fine on its idea.
    const told = [...[p.notes, p.translationOf?.notes].flatMap((n) => n?.text ?? []), ...(onIdeas.get(p.id) ?? []), ...p.findings.flatMap((f) => { try { const a: unknown = JSON.parse(f.answers!); if (!Array.isArray(a)) return []; const sent = readSuggested(f.suggested, a.length); return a.filter((x, i): x is string => typeof x === "string" && !fromWeb(sent[i], x)); } catch { return []; } })];
    const settled = [...p.citations, ...(fine.get(p.id) ?? [])];
    const all = unsourcedIn(p.body!, facts, settled, own);
    const fields = unsourcedFields({ ...p, body: p.body! }, [facts, told.join("\n")], settled);
    const claims = told.length ? unsourcedIn(p.body!, told.join("\n"), [], own).filter((c) => all.includes(c)) : all;
    return { id: p.id, title: p.title, status: p.status, claims: [...fields.map((f) => f.claim), ...claims], fields };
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

/** Its title as something other texts may state, or "" while the title says what nobody has a source for. ⚠ A title is quoted in every post about its article. */
export async function backedTitle(workspaceId: string, post: { id: string; title: string }): Promise<string> {
  const [[now], open] = await Promise.all([
    unsourcedArticles(workspaceId, post.id),
    db.blogCitation.findMany({ where: { postId: post.id, verified: false }, select: { claim: true } }),
  ]);
  return now?.fields.some((f) => f.where === "title") || hasRow(open, post.title) ? "" : post.title;
}

/** A person's word on some of them: `asked` lists each as a claim to source, else they are fine as they are. Only what is still on the list. */
export async function settleUnsourced(workspaceId: string, postId: string, claims: string[], asked: boolean, actorId: string): Promise<number> {
  const [now] = await unsourcedArticles(workspaceId, postId);
  const mine = now?.claims.filter((c) => claims.some((x) => sameWords(x, c))) ?? [];
  if (!mine.length) return 0;
  if (asked) await db.blogCitation.createMany({ data: mine.map((claim) => ({ postId, claim })) });
  await writeAudit({ workspaceId, actorId, action: asked ? ASK : FINE, entityType: "blog_post", entityId: postId, meta: asked ? { claims: mine.map((c) => c.slice(0, 240)) } : { fineClaims: mine.map((c) => c.slice(-240)) } });
  return mine.length;
}
