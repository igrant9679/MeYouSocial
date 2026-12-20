"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { normQuery } from "@/lib/search-queries";
import { syncNewPhrases } from "@/lib/keyword-volumes";
import { createRefreshIdea } from "@/lib/content-decay";
import { keywordsReturn, withMessage } from "@/lib/research-tabs-view";
import { nearlyAction, nearlyAngle, nearlyWinning, type SearchRow } from "@/lib/get-found";

/**
 * Get found, part C (2026-12-19): Keywords → "Searches you're nearly winning" — one button a row. Editors.
 *
 * The row is measured again here from the stored 28-day snapshot, never taken from the form: a search that is no
 * longer nearly winning, or whose button has changed since the page loaded (it was tracked meanwhile), is refused
 * with the reason. Ideas arrive as Discovered — a person approves them before anything is written.
 */
export async function nearlyWinningAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const query = normQuery(String(formData.get("query") ?? ""));
  const op = String(formData.get("op") ?? "");
  const back = (kind: "ok" | "err", msg: string): never =>
    redirect(`${withMessage(keywordsReturn(String(formData.get("back") ?? "")), kind, msg)}#nearly`);
  if (!query) back("err", "No search was given.");

  const [rows, keywords] = await Promise.all([
    db.searchQuery.findMany({
      where: { workspaceId: workspace.id, query },
      select: { query: true, page: true, postId: true, clicks: true, impressions: true, position: true, post: { select: { title: true, focusKeyword: true, protectedFromRewrite: true, publishedUrl: true } } },
    }),
    db.keyword.findMany({ where: { workspaceId: workspace.id }, select: { phrase: true } }),
  ]);
  const tracked = new Set(keywords.map((k) => normQuery(k.phrase)));
  const asRows: SearchRow[] = rows.map((r) => ({ query: r.query, page: r.page, postId: r.postId, postTitle: r.post?.title ?? null, clicks: r.clicks, impressions: r.impressions, position: r.position }));
  const row = nearlyWinning(asRows, tracked, 1)[0];
  if (!row) back("err", `“${query}” isn't nearly winning any more in the latest 28 days of Search Console, so nothing was made.`);
  const want = nearlyAction(row!);
  if (want !== op) back("err", `“${query}” changed since the page loaded — its button is now “${want === "track" ? "Track it" : want === "refresh" ? "Make a refresh idea" : "Suggest a new title"}”.`);

  if (want === "track") {
    await db.keyword.upsert({
      where: { workspaceId_phrase: { workspaceId: workspace.id, phrase: query } },
      update: {},
      create: { workspaceId: workspace.id, phrase: query, tier: 4 },
    });
    await syncNewPhrases(workspace.id, [query]).catch(() => undefined);
    await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "keywords.tracked_from_search", entityType: "keyword", entityId: query, meta: { impressions: row!.impressions, position: row!.position } });
    revalidatePath("/blog/keywords");
    back("ok", `Tracking “${query}” — its position is kept week by week from the next sync.`);
  }

  const post = rows.find((r) => r.postId === row!.postId)?.post;
  if (!post || !row!.postId) back("err", "That search's page isn't an article Publisher knows, so there's nothing to refresh.");
  if (post!.protectedFromRewrite) back("err", `“${post!.title}” is protected from rewrites — lift the protection first.`);
  if (!post!.publishedUrl) back("err", `“${post!.title}” has no live link the app knows, so a refresh couldn't be published.`);
  const kind = want as "refresh" | "title";
  const id = await createRefreshIdea(workspace.id, { postId: row!.postId!, title: post!.title, focusKeyword: post!.focusKeyword ?? query }, nearlyAngle(row!, kind));
  if (!id) back("err", `An idea to refresh “${post!.title}” exists already — add this search to its angle on the Ideas board.`);
  await writeAudit({
    workspaceId: workspace.id, actorId: user.id, action: kind === "title" ? "ideas.title_from_search" : "ideas.refresh_from_search", entityType: "blog_idea", entityId: id!,
    meta: { postId: row!.postId, query, impressions: row!.impressions, clicks: row!.clicks, position: row!.position },
  });
  revalidatePath("/blog/keywords");
  revalidatePath("/ideas");
  back("ok", `“${post!.title}” has ${kind === "title" ? "a new-title idea" : "a refresh idea"} on the Ideas board — approve it to draft.`);
}
