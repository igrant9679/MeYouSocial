import { db } from "@/lib/db";
import { takenOutOf } from "@/lib/draft-claims";
import { writeAudit } from "@/lib/governance";
import { ideaSays, RETITLE_SYSTEM, saysAny, whyWithout, type IdeaSays } from "@/lib/idea-claims";
import { parseEvidence } from "@/lib/idea-evidence";
import type { BoardCard, IdeaFormat } from "@/lib/ideas-board";
import { cleanTitle } from "@/lib/list-marker";
import { companyFacts } from "@/lib/unsourced";

/** Reading ideas against what the company really said, and a person's answers (`lib/idea-claims.ts` decides). `npm run eval:idea-claims-db`. */

const FINE = "ideas.claim_fine";
const CHANGED = "ideas.reworded";
export const LONGEST: Record<IdeaFormat, { title: number; why: number }> = { article: { title: 200, why: 500 }, video: { title: 200, why: 500 }, social: { title: 240, why: 300 } };

type Row = {
  key: string; id: string; format: IdeaFormat; title: string; why: string | null; source: string | null; fromVideo: boolean;
  evidence: string | null; topicId: string | null; channelId: string | null; postId: string | null;
};
const OPEN = { article: ["discovered", "approved"], video: ["new", "approved"], social: ["discovered", "approved"] };

export function rowOf(c: BoardCard): Row | null {
  if (!OPEN[c.format].includes(c.row.status)) return null;
  const base = { key: `${c.format}:${c.row.id}`, id: c.row.id, format: c.format, evidence: c.row.evidence, topicId: c.row.topicId, fromVideo: !!c.row.sourceVideoId };
  return c.format === "article" ? { ...base, title: c.row.title, why: c.row.angle, source: c.row.source, channelId: null, postId: null }
    : c.format === "social" ? { ...base, title: c.row.hook, why: c.row.angle, source: c.row.source, channelId: null, postId: c.row.sourceBlogPostId }
    : { ...base, title: c.row.title, why: c.row.strategy, source: null, channelId: c.row.channel.id, postId: null };
}

async function given(workspaceId: string, rows: Row[]): Promise<(r: Row) => string> {
  const ids = (k: "channelId" | "topicId") => [...new Set(rows.map((r) => r[k]).filter((v): v is string => !!v))];
  const [facts, topics, channels] = await Promise.all([
    companyFacts(workspaceId),
    db.topic.findMany({ where: { workspaceId, id: { in: ids("topicId") } }, select: { id: true, name: true, description: true } }),
    db.channel.findMany({ where: { workspaceId, id: { in: ids("channelId") } }, select: { id: true, nicheDescription: true, differentiation: true, memory: { select: { body: true } } } }),
  ]);
  const topic = new Map(topics.map((t) => [t.id, `${t.name}. ${t.description ?? ""}`]));
  const channel = new Map(channels.map((c) => [c.id, [c.nicheDescription ?? "", c.differentiation ?? "", ...c.memory.map((m) => m.body)].join("\n")]));
  // ⚠ Of a discussion only its title is kept: a figure it stated further down reads as unsourced, and the notice says to look there.
  return (r) => [facts, topic.get(r.topicId ?? "") ?? "", channel.get(r.channelId ?? "") ?? "", ...parseEvidence(r.evidence).map((e) => e.title)].join("\n");
}

/** What each open idea states and nobody has a source for, by "<format>:<id>"; ideas that state nothing are left out. */
export async function ideasSay(workspaceId: string, rows: Row[]): Promise<Map<string, IdeaSays>> {
  const out = new Map<string, IdeaSays>();
  // Most ideas state nothing at all: read those first, and the company's facts only for the rest.
  const some = rows.filter((r) => saysAny(ideaSays(r, "", [])));
  if (!some.length) return out;
  const [from, audits] = await Promise.all([
    given(workspaceId, some),
    db.auditLog.findMany({ where: { workspaceId, action: FINE, entityId: { in: some.map((r) => r.id) } }, select: { entityId: true, meta: true } }),
  ]);
  const { backedBody } = await import("@/lib/unsourced");
  for (const r of some) {
    const fine = audits.filter((a) => a.entityId === r.id).flatMap((a) => takenOutOf(a.meta, "fineClaims")).map((claim) => ({ claim }));
    let facts = from(r), says = ideaSays(r, facts, fine);
    // An angle on an article may say what the article has a source for.
    if (saysAny(says) && r.postId) {
      const post = await db.blogPost.findFirst({ where: { id: r.postId, workspaceId }, select: { id: true, body: true } });
      if (post) { facts += `\n${(await backedBody(workspaceId, post)).replace(/<\/(?:p|li|h[1-6]|td|th|blockquote)>/gi, "\n").replace(/<[^>]+>/g, "")}`; says = ideaSays(r, facts, fine); }
    }
    if (saysAny(says)) out.set(r.key, says);
  }
  return out;
}

async function load(workspaceId: string, format: IdeaFormat, id: string): Promise<Row | null> {
  const base = (r: { id: string; evidence: string | null; topicId: string | null; sourceVideoId: string | null }) => ({ key: `${format}:${id}`, id, format, evidence: r.evidence, topicId: r.topicId, fromVideo: !!r.sourceVideoId });
  if (format === "article") {
    const r = await db.blogIdea.findFirst({ where: { id, workspaceId, status: { in: OPEN.article } } });
    return r && { ...base(r), title: r.title, why: r.angle, source: r.source, channelId: null, postId: null };
  }
  if (format === "social") {
    const r = await db.socialIdea.findFirst({ where: { id, workspaceId, status: { in: OPEN.social } } });
    return r && { ...base(r), title: r.hook, why: r.angle, source: r.source, channelId: null, postId: r.sourceBlogPostId };
  }
  const r = await db.idea.findFirst({ where: { id, channel: { workspaceId }, status: { in: OPEN.video } } });
  return r && { ...base(r), title: r.title, why: r.strategy, source: null, channelId: r.channelId, postId: null };
}

/** One idea, for its own page. Null when it states nothing, or isn't open. */
export async function ideaSaysOne(workspaceId: string, format: IdeaFormat, id: string): Promise<{ title: string; why: string | null; says: IdeaSays } | null> {
  const r = await load(workspaceId, format, id);
  const says = r && (await ideasSay(workspaceId, [r])).get(r.key);
  return r && says ? { title: r.title, why: r.why, says } : null;
}

/** Where an idea's own page is. */
export async function ideaPage(workspaceId: string, format: IdeaFormat, id: string): Promise<string> {
  if (format !== "video") return `/ideas/${format}/${id}`;
  const r = await db.idea.findFirst({ where: { id, channel: { workspaceId } }, select: { channelId: true } });
  return r ? `/channels/${r.channelId}/ideas/${id}` : "/ideas";
}

export type Settled = { ok: boolean; said: string };
const GONE = "That idea isn't open any more, or somebody has just changed it. Look at it again.";

/** A person's word that it is right as it is. */
export async function ideaFine(workspaceId: string, format: IdeaFormat, id: string, actorId: string): Promise<Settled> {
  const now = await ideaSaysOne(workspaceId, format, id);
  if (!now) return { ok: false, said: GONE };
  await writeAudit({ workspaceId, actorId, action: FINE, entityType: ENTITY[format], entityId: id, meta: { fineClaims: [...(now.says.title ? [now.title] : []), ...now.says.why].map((c) => c.slice(-240)) } });
  return { ok: true, said: "Noted as fine. It won't be pointed out again." };
}

const ENTITY = { article: "blog_idea", social: "social_idea", video: "video_idea" } as const;

/** New words for an idea, only over the ones that were read. */
async function write(workspaceId: string, was: Row, next: { title: string; why: string | null }, actorId: string, by: "person" | "ai"): Promise<boolean> {
  const at = { id: was.id, status: { in: OPEN[was.format] } };
  const { count } =
    was.format === "article" ? await db.blogIdea.updateMany({ where: { ...at, workspaceId, title: was.title, angle: was.why }, data: { title: next.title, angle: next.why } })
    : was.format === "social" ? await db.socialIdea.updateMany({ where: { ...at, workspaceId, hook: was.title, angle: was.why }, data: { hook: next.title, angle: next.why } })
    : await db.idea.updateMany({ where: { ...at, channel: { workspaceId }, title: was.title, strategy: was.why }, data: { title: next.title, strategy: next.why } });
  if (!count) return false;
  await writeAudit({ workspaceId, actorId, action: CHANGED, entityType: ENTITY[was.format], entityId: was.id, meta: { was: was.title, now: next.title, by, ...(was.why !== next.why ? { whyWas: was.why } : {}) } });
  if (was.format === "article") await (await import("@/lib/blog-idea-scoring")).rescoreIdeas(workspaceId);
  return true;
}

/** A person's own words. `seen` = the title on the screen they typed over. */
export async function changeIdea(workspaceId: string, format: IdeaFormat, id: string, seen: string, text: { title: string; why: string }, actorId: string): Promise<Settled> {
  const was = await load(workspaceId, format, id);
  if (!was || was.title !== seen) return { ok: false, said: GONE };
  const max = LONGEST[format], title = cleanTitle(text.title, max.title), why = text.why.trim().slice(0, max.why) || null;
  if (!title) return { ok: false, said: "The title is empty, so nothing was changed." };
  if (title === was.title && why === was.why) return { ok: false, said: "Nothing was changed: the words are the same." };
  if (!(await write(workspaceId, was, { title, why }, actorId, "person"))) return { ok: false, said: GONE };
  const still = await ideaSaysOne(workspaceId, format, id);
  return { ok: true, said: still ? "Saved. It still states something with no source." : "Saved." };
}

/** The idea without what nobody can back: the title by one short AI call, the "why" by leaving those sentences out. */
export async function ideaWithout(workspaceId: string, format: IdeaFormat, id: string, actorId: string): Promise<Settled> {
  const was = await load(workspaceId, format, id);
  const says = was && (await ideasSay(workspaceId, [was])).get(was.key);
  if (!was || !says) return { ok: false, said: GONE };
  let title = was.title;
  if (says.title) {
    const [{ llm }, { placeholderProblem }] = await Promise.all([import("@/lib/llm"), import("@/lib/studio-ai")]);
    const res = await llm.complete({ purpose: "ideas.remix", model: "", workspaceId, timeoutMs: 60_000, system: RETITLE_SYSTEM, messages: [{ role: "user", content: `The title:\n${was.title}` }] });
    const none = placeholderProblem(res, "the idea is unchanged");
    if (none) return { ok: false, said: none };
    title = cleanTitle(res.content.trim().split(/\r?\n/)[0] ?? "", LONGEST[format].title);
    const facts = (await given(workspaceId, [was]))(was);
    if (title.length < 8 || title === was.title || ideaSays({ ...was, title, why: null }, facts, []).title)
      return { ok: false, said: "The AI's title still stated something nobody has a source for, so the idea is unchanged. Change the words yourself, or try again." };
  }
  if (!(await write(workspaceId, was, { title, why: whyWithout(was.why, says.why) }, actorId, "ai"))) return { ok: false, said: GONE };
  return { ok: true, said: says.title ? `It now reads: “${title}”` : "Taken out of why it works." };
}
