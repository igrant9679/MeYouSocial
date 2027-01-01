import { cleanAnswer } from "@/lib/ask-expert";
import { agreement, readSaid, STORIES_AT, STORY_KIND, STORY_MAX, storiesBlock, storyFacts, storyQuestions, traces, type StoryRow } from "@/lib/customer-stories";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { openShare, verifyShareToken } from "@/lib/share-links";

/** The database half of customers' stories (lib/customer-stories.ts). `npm run eval:customer-stories-db` (throwaway database only). */

const ROW = { id: true, status: true, about: true, name: true, role: true, company: true, naming: true, answers: true, kept: true } as const;

/** Read by an admin and in use, the newest first. ⚠ The only ones a writer may be told. */
export const storiesInUse = (workspaceId: string): Promise<StoryRow[]> =>
  db.customerStory.findMany({ where: { workspaceId, status: "inuse" }, orderBy: [{ decidedAt: "desc" }, { id: "asc" }], take: 50, select: ROW });

export const storiesForWriter = async (workspaceId: string): Promise<string | null> => storiesBlock(await storiesInUse(workspaceId));
export const storiesAsFacts = async (workspaceId: string): Promise<string> => storyFacts(await storiesInUse(workspaceId));

/** One line, as somebody typed it. */
export const oneLine = (v: unknown, max: number): string => cleanAnswer(v).replace(/\s+/g, " ").slice(0, max).trim();

/** What a link opens: who asks, and about what. Null when it opens nothing. */
export async function storyPage(token: string) {
  const share = await openShare(token);
  if (!share || share.kind !== STORY_KIND) return null;
  const [story, link] = await Promise.all([
    db.customerStory.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId, status: "asked" }, select: { id: true, name: true, role: true, company: true, about: true } }),
    db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true } }),
  ]);
  if (!story) return null;
  const sender = link?.createdById ? await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active" }, select: { userId: true, role: true, user: { select: { name: true } } } }) : null;
  // ⚠ Only an admin can decide on it: whoever asked and is no admin any more isn't the one to tell.
  return { share, story, senderId: sender?.role === "ADMIN" ? sender.userId : null, senderName: sender?.user.name ?? null };
}

/** The story a link was for, once it was sent: what its page says from then on. */
export async function storySent(token: string): Promise<string | null> {
  const id = verifyShareToken(token);
  const link = id ? await db.shareLink.findFirst({ where: { id, kind: STORY_KIND, answeredAt: { not: null }, workspace: { deletedAt: null } }, select: { targetKey: true } }) : null;
  return link?.targetKey ?? null;
}

/** Keep what the customer sent, close the link and tell whoever asked. Nothing is used until an admin has read it. */
export async function takeStory(token: string, read: (name: string) => unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  const page = await storyPage(token);
  if (!page) return { ok: false, message: "This link doesn't open any more, so nothing was sent. Copy what you wrote and ask whoever sent it for a new one." };
  const { share, story, senderId } = page;
  const answers = storyQuestions(share.workspaceName).map((q, i) => ({ q, a: cleanAnswer(read(`a_${i}`)) })).filter((s) => s.a);
  if (!answers.length) return { ok: false, message: "Every box is empty. Answer at least one question, then send." };
  const naming = read("naming");
  if (naming !== "named" && naming !== "unnamed") return { ok: false, message: "Choose whether we may use your name." };
  if (read("agreed") !== "1") return { ok: false, message: "Tick the box that says your words may be published. Without it nothing can be used, so nothing was sent." };
  const name = oneLine(read("name"), STORY_MAX.name) || story.name;
  const at = new Date();
  const agreed = agreement(share.workspaceName);
  // The link is spent and the story kept together: two presses, or two tabs, give one.
  const taken = await db.$transaction(async (tx) => {
    const spent = await tx.shareLink.updateMany({ where: { id: share.id, revokedAt: null }, data: { revokedAt: at, answer: "answered", answeredAt: at } });
    if (spent.count !== 1) return false;
    const kept = await tx.customerStory.updateMany({
      where: { id: story.id, status: "asked" },
      data: { status: "waiting", name, role: oneLine(read("role"), STORY_MAX.role) || null, company: oneLine(read("company"), STORY_MAX.company) || null, naming, answers: JSON.stringify(answers), agreed, agreedAt: at },
    });
    return kept.count === 1;
  });
  if (!taken) return { ok: false, message: "This was already sent." };
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "brand.story_sent_by_link", entityType: "customer_story", entityId: story.id, meta: { naming, answers: answers.length, linkId: share.id } });
  const tell = senderId ? [senderId] : (await db.membership.findMany({ where: { workspaceId: share.workspaceId, role: "ADMIN", status: "active" }, select: { userId: true } })).map((m) => m.userId);
  await notify({
    workspaceId: share.workspaceId, kind: "assigned", userIds: tell, entityType: "customer_story", entityId: story.id,
    path: `${STORIES_AT}#${story.id}`, title: `${name} told you how it went`,
    body: "Read it, and decide whether your articles and posts may quote it. Until then nothing uses it.",
  });
  return { ok: true };
}

export type UsedIn = { articles: { id: string; title: string; live: boolean; notes: boolean }[]; posts: { id: string; sent: boolean; words: string }[]; scripts: { id: string; title: string }[] };
/**
 * Where a story's words stand now: what to look at when somebody takes their permission back. ⚠ An article's notes too: its next draft is
 * written from them, whatever became of the story.
 */
export async function usedIn(workspaceId: string, story: StoryRow): Promise<UsedIn> {
  const runs = traces(story);
  if (!runs.length) return { articles: [], posts: [], scripts: [] };
  const has = (t: string) => ({ contains: t, mode: "insensitive" as const });
  const inText = runs.flatMap((t) => [{ body: has(t) }, { newsletter: has(t) }, { slides: has(t) }]);
  const pick = { id: true, title: true, publishedUrl: true } as const;
  const newest = { orderBy: { updatedAt: "desc" as const }, take: 10 };
  const [articles, noted, posts, scripts] = await Promise.all([
    db.blogPost.findMany({ where: { workspaceId, OR: inText }, ...newest, select: pick }),
    db.blogPost.findMany({ where: { workspaceId, notes: { OR: runs.map((t) => ({ text: has(t) })) } }, ...newest, select: pick }),
    db.socialPost.findMany({ where: { workspaceId, OR: runs.flatMap((t) => [{ text: has(t) }, { targets: { some: { text: has(t) } } }]) }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, publishedAt: true, text: true } }),
    db.script.findMany({ where: { channel: { workspaceId }, OR: runs.map((t) => ({ body: has(t) })) }, ...newest, select: { id: true, title: true } }),
  ]);
  const quoting = new Set(articles.map((x) => x.id));
  return {
    articles: [...articles.map((x) => ({ id: x.id, title: x.title, live: !!x.publishedUrl, notes: false })), ...noted.filter((x) => !quoting.has(x.id)).map((x) => ({ id: x.id, title: x.title, live: false, notes: true }))],
    posts: posts.map((x) => ({ id: x.id, sent: !!x.publishedAt, words: oneLine(x.text, 60) })),
    scripts,
  };
}
export const usedCount = (u: UsedIn): number => u.articles.length + u.posts.length + u.scripts.length;

/** Everything the page lists. */
export async function storiesPage(workspaceId: string) {
  const rows = await db.customerStory.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 200 });
  const asked = rows.filter((r) => r.status === "asked").map((r) => r.id);
  const links = asked.length ? await db.shareLink.findMany({ where: { workspaceId, kind: STORY_KIND, targetKey: { in: asked }, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, targetKey: true, expiresAt: true, views: true } }) : [];
  const open = new Map(links.map((l) => [l.targetKey, l]));
  return rows.map((r) => ({ ...r, said: readSaid(r.answers), link: open.get(r.id) ?? null }));
}
