import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { articleItem, draftState, readListQuery, readStart } from "@/lib/articles-api";
import { db } from "@/lib/db";
import { isPauseSwitchOn, writeAudit } from "@/lib/governance";
import { ideaStops, linkRefreshTargets } from "@/lib/idea-drafting";
import { jobs } from "@/lib/jobs";
import { DRAFT_IDEA_JOB, registerBlogDraftJobs } from "@/lib/jobs/blog-draft";
import { cleanTitle } from "@/lib/list-marker";
import { getPublicUrl } from "@/lib/public-url";

// GET  /api/v1/articles — the workspace's articles, newest first (?status, ?q, ?limit, ?after; ?ideaId follows a draft).
// POST /api/v1/articles — have Publisher write one from a title or an idea (write token). It waits at review for a
// person: nothing here approves or publishes (lib/articles-api.ts).

const ROW = {
  id: true, title: true, status: true, focusKeyword: true, slug: true, publishedUrl: true, publishedAt: true,
  scheduledAt: true, createdAt: true, updatedAt: true, retiredAt: true, topic: { select: { name: true } },
} as const;
const NO_STORE = { "Cache-Control": "private, no-store" };

const say = (error: string, status: number, more: Record<string, unknown> = {}) => NextResponse.json({ error, ...more }, { status });

/** Where the draft of one idea stands, and its article once there is one. */
async function draftOf(workspaceId: string, ideaId: string, base: string) {
  const idea = await db.blogIdea.findFirst({ where: { id: ideaId, workspaceId }, select: { id: true, title: true, status: true, postId: true } });
  if (!idea) return null;
  const [post, job] = await Promise.all([
    idea.postId ? db.blogPost.findFirst({ where: { id: idea.postId, workspaceId }, select: { ...ROW, body: true } }) : null,
    db.job.findFirst({ where: { name: DRAFT_IDEA_JOB, refId: idea.id, workspaceId }, orderBy: { createdAt: "desc" }, select: { state: true, error: true, lastLog: true } }),
  ]);
  const hasText = idea.status === "drafted" && !!post?.body;
  return { ideaId: idea.id, title: idea.title, ...draftState({ ideaStatus: idea.status, hasText, job }), article: hasText && post ? articleItem(post, base) : null };
}

export async function GET(req: NextRequest) {
  const c = await apiCaller(req, "read");
  if ("denied" in c) return c.denied;
  const workspaceId = c.caller.workspaceId;
  const base = await getPublicUrl();
  const ideaId = req.nextUrl.searchParams.get("ideaId")?.trim();
  if (ideaId) {
    const draft = await draftOf(workspaceId, ideaId, base);
    return draft ? NextResponse.json({ draft }, { headers: NO_STORE }) : say("No such article idea in this workspace.", 404);
  }
  const read = readListQuery(req.nextUrl.searchParams);
  if (!read.ok) return say(read.error, 400);
  const { status, q, limit, after } = read.query;
  if (after && !(await db.blogPost.findFirst({ where: { id: after, workspaceId }, select: { id: true } }))) return say("after is the id of an article in this workspace: use the `next` of the page before.", 400);
  const rows = await db.blogPost.findMany({
    where: { workspaceId, ...(status ? { status } : {}), ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    select: ROW,
  });
  const page = rows.slice(0, limit);
  return NextResponse.json({ articles: page.map((a) => articleItem(a, base)), next: rows.length > limit ? page[page.length - 1].id : null }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const c = await apiCaller(req, "write");
  if ("denied" in c) return c.denied;
  const { workspaceId, userId } = c.caller;
  if (!userId) return say("This token has no owner any more — make a new one.", 403);
  const read = readStart(await req.json().catch(() => null));
  if (!read.ok) return say(read.error, 400);
  const { input } = read;
  const base = await getPublicUrl();

  // What an outside program starts has to meet a person before readers do (as over /api/mcp).
  const { isFullyAutonomous } = await import("@/lib/autonomy");
  if (await isFullyAutonomous(workspaceId)) return say(`Not started: full autonomy is on, so the article would be published without a person seeing it. A person can add it in Publisher: ${base}/ideas`, 409);
  if (await isPauseSwitchOn(workspaceId)) return say("Not started: this workspace is paused. Resume it in Publisher, then send this again.", 409);
  const { ownKeyStop } = await import("@/lib/own-key");
  const noKey = await ownKeyStop(workspaceId);
  if (noKey) return say(`Not started: ${noKey}`, 409);

  const title = input.title ? cleanTitle(input.title, 200) : null;
  if (!input.ideaId && !title) return say("Send a title with words in it.", 400);
  // The same title again is the same article: a tool that repeats a call must not get two.
  let idea = input.ideaId
    ? await db.blogIdea.findFirst({ where: { id: input.ideaId, workspaceId } })
    : await db.blogIdea.findFirst({ where: { workspaceId, title: { equals: title!, mode: "insensitive" }, status: { not: "merged" } }, orderBy: { createdAt: "desc" } });
  if (input.ideaId && !idea) return say("No such article idea in this workspace.", 404);
  if (idea?.status === "rejected") return say(`A person rejected “${idea.title}” on the Ideas board, so it isn't drafted from here.`, 409, { ideaId: idea.id });
  if (idea?.status === "merged") return say("That idea was merged into another one.", 409);

  const [linked] = await linkRefreshTargets(workspaceId, [idea ?? { id: "", title: title!, source: "manual", refreshPostId: null }], { write: false });
  // What the writer would refuse is said now, not after "started". An idea already drafted is past this.
  const stop = idea?.status === "drafted" ? null : (await ideaStops(workspaceId, [linked])).get(linked.id);
  if (stop) return say(stop.message, 409);

  if (idea?.status !== "drafted") {
    idea ??= await db.blogIdea.create({
      data: { workspaceId, title: title!, keyword: input.keyword, audience: input.audience, angle: input.angle, source: "manual", status: "approved" },
    });
    registerBlogDraftJobs();
    await jobs.enqueue(DRAFT_IDEA_JOB, { workspaceId, ideaId: idea.id, actorId: userId }, { refId: idea.id, workspaceId });
    await writeAudit({ workspaceId, actorId: userId, action: "blog.draft_requested", entityType: "blog_idea", entityId: idea.id, meta: { title: idea.title, via: "api" } });
  }
  const draft = await draftOf(workspaceId, idea.id, base);
  return NextResponse.json({ draft, check: `${base}/api/v1/articles?ideaId=${encodeURIComponent(idea.id)}` }, { status: draft?.state === "ready" ? 200 : 202, headers: NO_STORE });
}
