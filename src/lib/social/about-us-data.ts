import { ownOf, readAsked, QUESTIONS_KEY, type Own } from "@/lib/ai-answers";
import { db } from "@/lib/db";
import { ownSites } from "@/lib/find-answers-run";
import { getSetting } from "@/lib/settings";
import { ABOUT_KEY, aboutUs, comparePhrase, namesSeen, readAbout, readersTurn, sharePhrase, type About } from "@/lib/social/about-us";
import { WORKED } from "@/lib/social/feed-memory";
import { recentPosts } from "@/lib/social/feed-memory-data";
import { readingsForWorkspace } from "@/lib/social/performance";
import { resultsByPost } from "@/lib/social/post-results";

/** The reads behind lib/social/about-us.ts. */

/** What counts as us: the company, the products on Brand, the names given for AI answers and the ones added here, and the website. */
export async function ownNames(workspaceId: string, about?: About): Promise<Own & { about: About }> {
  const [raw, asked, ws, products, sites] = await Promise.all([
    about ? "" : getSetting(ABOUT_KEY, workspaceId).catch(() => ""), getSetting(QUESTIONS_KEY, workspaceId).catch(() => ""),
    db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } }),
    db.brandFact.findMany({ where: { workspaceId, kind: "feature", subject: { not: null } }, distinct: ["subject"], select: { subject: true } }),
    ownSites(workspaceId).catch(() => []),
  ]);
  const a = about ?? readAbout(raw);
  return { ...ownOf(ws.name, sites, [...products.map((p) => p.subject!.trim()), ...readAsked(asked).also, ...a.also]), about: a };
}

export type Share = { every: number; own: Own; /** The latest posts, newest first: whether each is about us. */ recent: boolean[]; readersTurn: boolean };
/** For a writer, and for whoever says whose turn it is. Null: nobody counts here, or the read failed, and the post is written as it comes. */
export async function shareFor(workspaceId: string, instead?: About): Promise<Share | null> {
  try {
    const about = instead ?? readAbout(await getSetting(ABOUT_KEY, workspaceId));
    if (!about.every) return null;
    const [own, posts] = await Promise.all([ownNames(workspaceId, about), recentPosts(workspaceId, { engineDrafts: true })]);
    const recent = posts.map((t) => aboutUs(t, own));
    return { every: about.every, own, recent, readersTurn: readersTurn(recent, about.every) };
  } catch (e) {
    console.warn(`[about-us] ${workspaceId}:`, e instanceof Error ? e.message : e);
    return null;
  }
}

const DAY = 86_400_000;
/** What went out, in the words of the post. An evergreen repeat counts: a follower reads it again. */
const sentSince = (workspaceId: string, days: number, now: Date) => db.socialPost.findMany({
  where: { workspaceId, status: { in: ["posted", "partial"] }, publishedAt: { gte: new Date(now.getTime() - days * DAY) } },
  orderBy: { publishedAt: "desc" }, take: 500, select: { id: true, text: true, publishedAt: true },
});

/** German writes every noun with a capital, so a capital says nothing there. */
const capitalsTell = (language: string | null) => !/^(de|lb)\b/i.test(language ?? "");

/** Names that keep coming back in the last 90 days' posts and aren't known as ours. */
async function seenIn(workspaceId: string, texts: string[], own: Own) {
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { defaultLanguage: true, orgProfile: { select: { description: true } } } });
  return capitalsTell(ws.defaultLanguage) ? namesSeen(texts, own, ws.orgProfile?.description ?? "") : [];
}

/** For the Inbox's "Not in use yet": how many of the last 30 days' posts name us, or a name that looks like ours. */
export async function namedLately(workspaceId: string, now = new Date()): Promise<{ sent: number; named: number; names: string[] }> {
  const [own, rows] = await Promise.all([ownNames(workspaceId), sentSince(workspaceId, 90, now)]);
  const month = rows.filter((r) => now.getTime() - r.publishedAt!.getTime() <= 30 * DAY).map((r) => r.text);
  const seen = (await seenIn(workspaceId, rows.map((r) => r.text), own)).map((s) => s.name);
  const all = { ...own, names: [...own.names, ...seen] };
  return { sent: month.length, named: month.filter((t) => aboutUs(t, all)).length, names: seen.filter((s) => month.some((t) => aboutUs(t, { names: [s], hosts: [] }))) };
}

/** For the card on Settings → Automation. */
export async function aboutCard(workspaceId: string, now = new Date()) {
  const [own, rows, readings] = await Promise.all([
    ownNames(workspaceId), sentSince(workspaceId, 90, now),
    readingsForWorkspace(workspaceId, new Date(now.getTime() - 97 * DAY)).catch(() => []),
  ]);
  const results = resultsByPost(readings);
  const month = rows.filter((r) => now.getTime() - r.publishedAt!.getTime() <= 30 * DAY).map((r) => r.text);
  const given = own.names.filter((n) => !own.about.also.includes(n));
  return {
    about: own.about, given, seen: await seenIn(workspaceId, rows.map((r) => r.text), own), share: sharePhrase(month, own),
    compare: comparePhrase(rows.filter((r) => now.getTime() - r.publishedAt!.getTime() >= WORKED.settledDays * DAY).map((r) => ({ text: r.text, engagement: results.get(r.id)?.engagement ?? null })), own),
  };
}
