import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { openShare, type OpenShare } from "@/lib/share-links";
import { legFiles } from "@/lib/social/post-extras";
import { wordsOf } from "@/lib/social/picture-words-data";
import { readTargetOptions } from "@/lib/social/platform-options";
import { TEAM_KIND, TEAM_LEFT_OFF, TEAM_TARGET, TEAM_WINDOW_DAYS, teamPosts, type TeamPost } from "@/lib/social/team-page";
import { videosAmong } from "@/lib/social/validate";

/** The reads behind lib/social/team-page.ts. */

export type TeamCard = TeamPost & { /** Its first picture's storage key, never sent to a browser. */ picture: string | null; /** What the picture shows, when somebody said. */ pictureWords: string | null };

export async function leftOffTeamPage(workspaceId: string): Promise<string[]> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: TEAM_LEFT_OFF } }, select: { value: true } });
  return readJson<unknown[]>(row?.value ?? "[]", []).filter((v): v is string => typeof v === "string");
}

const keysIn = (raw: string | null): string[] => readJson<unknown[]>(raw ?? "[]", []).filter((k): k is string => typeof k === "string");

/** What the team's page lists, and the posts an admin left off it. */
export async function teamCards(workspaceId: string, now = new Date()): Promise<{ on: TeamCard[]; off: TeamCard[] }> {
  const [left, posts] = await Promise.all([
    leftOffTeamPage(workspaceId),
    db.socialPost.findMany({
      where: { workspaceId, status: { in: ["posted", "partial"] }, publishedAt: { gte: new Date(now.getTime() - TEAM_WINDOW_DAYS * 86_400_000), lte: now } },
      orderBy: { publishedAt: "desc" },
      take: 200,
      select: {
        id: true, text: true, firstComment: true, mediaKeys: true, publishedAt: true, campaign: { select: { utmCampaign: true } },
        targets: { orderBy: { id: "asc" }, select: { provider: true, accountName: true, text: true, status: true, subFormat: true, options: true, platformPostUrl: true, mediaKeys: true } },
      },
    }),
  ]);
  const rows = posts.map((p) => ({ id: p.id, text: p.text, firstComment: p.firstComment, sentAt: p.publishedAt!, campaign: p.campaign?.utmCampaign ?? null, targets: p.targets }));
  const offIds = new Set(left);
  const on = teamPosts(rows, offIds, now);
  const off = teamPosts(rows.filter((r) => offIds.has(r.id)), new Set(), now);

  const byId = new Map(posts.map((p) => [p.id, p]));
  const filesOf = (id: string) => {
    const p = byId.get(id)!;
    return [...keysIn(p.mediaKeys), ...p.targets.flatMap((t) => { const o = readTargetOptions(t.options); return o.document ? [] : legFiles(o, keysIn(t.mediaKeys)); })];
  };
  const all = [...on, ...off].flatMap((p) => filesOf(p.id));
  const [videos, words] = await Promise.all([videosAmong(workspaceId, all), wordsOf(workspaceId, all)]);
  const card = (p: TeamPost): TeamCard => {
    const picture = filesOf(p.id).find((k) => !(k in videos)) ?? null;
    return { ...p, picture, pictureWords: picture ? words.get(picture) ?? null : null };
  };
  return { on: on.map(card), off: off.map(card) };
}

/** The workspace's open link, if an admin made one. */
export const teamLink = (workspaceId: string) =>
  db.shareLink.findFirst({
    where: { workspaceId, kind: TEAM_KIND, targetKey: TEAM_TARGET, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, views: true, lastViewedAt: true },
  });

/** The team page a token opens, or null: a wrong or turned-off link, or a link of another kind. */
export async function openTeamPage(token: string): Promise<OpenShare | null> {
  const share = await openShare(token);
  return share?.kind === TEAM_KIND ? share : null;
}
