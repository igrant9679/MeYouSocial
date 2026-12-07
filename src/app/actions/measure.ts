"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMembership, requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { cleanTitle } from "@/lib/list-marker";
import { getPostingTimeZone } from "@/lib/social/slots";
import { MEASURE_RANGE_COOKIE, measureRange, rangeQuery, resolveRange } from "@/lib/measure-range";
import { articleResults, socialResults } from "@/lib/measure-data";
import { measureReturn, median, moreLikeAngle, periodSpan, periodWords } from "@/lib/measure-summary";

// The pages the range picker sits on (E-MEA-01). `back` is held to these, so the
// action can't be turned into a redirect anywhere else.
const MEASURE_PATHS = /^\/(measure(\/topics)?|insights|youtube|social\/performance)$/;

/**
 * Save the Measure range and show it. The picker posts here: a preset button
 * (`range=7|28|90|365`), Apply (`range=apply` — the typed days when both are
 * there, else the preset in use), and the compare box. The choice goes into
 * the URL and a cookie, so the other Measure tabs open on it too.
 */
export async function setMeasureRangeAction(formData: FormData) {
  const { workspace } = await requireMembership();
  const rawBack = String(formData.get("back") ?? "");
  const back = MEASURE_PATHS.test(rawBack) ? rawBack : "/measure";
  const asked = String(formData.get("range") ?? "");
  const from = String(formData.get("from") ?? "");
  const to = String(formData.get("to") ?? "");
  const current = String(formData.get("current") ?? "");
  const compare = formData.get("compare") === "1" ? "1" : undefined;
  // Apply with the shown days untouched (say, to tick "compare") keeps a preset.
  const untouched = current !== "custom" && from === formData.get("shownFrom") && to === formData.get("shownTo");
  const typed = asked === "apply" && from && to && !untouched;
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const r = resolveRange(
    typed ? { range: "custom", from, to, compare } : { range: asked === "apply" ? current : asked, compare },
    tz,
  );
  if (r.problem) redirect(`${back}?err=${encodeURIComponent(r.problem)}`);
  const q = rangeQuery(r);
  (await cookies()).set(MEASURE_RANGE_COOKIE, q, { path: "/", maxAge: 180 * 86_400, sameSite: "lax", httpOnly: true });
  redirect(`${back}?${q}`);
}

/**
 * Measure → What worked → "More like this" (2026-12-06, the "Measure" mock-up). Editors. Makes a
 * Discovered idea from an article or a post that did well, titled by the PERSON (the app never
 * invents an idea's title) and carrying the item's own numbers as its reason (`moreLikeAngle`).
 * The numbers are measured again here over the page's range — never taken from the form — so an
 * item with nothing measured any more gets no idea. Back to the Summary view it came from, with the
 * idea named in the notice (`made=`); a refusal keeps the title box open (`more=`).
 */
export async function makeMoreLikeThisAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const rawBack = formData.get("back");
  const row = String(formData.get("row") ?? "");
  const go = (set: { ok?: string; err?: string; made?: string; more?: string }): never =>
    redirect(measureReturn(rawBack, set, "#what-worked") ?? `/measure?${new URLSearchParams(set as Record<string, string>).toString()}#what-worked`);
  const m = /^(article|social):([A-Za-z0-9_-]{1,64})$/.exec(row);
  if (!m) go({ err: "That row isn't one this page offers." });
  const kind = m![1] as "article" | "social";
  const id = m![2];
  const title = cleanTitle(String(formData.get("title") ?? ""), kind === "social" ? 240 : 200);
  if (!title) go({ err: "Write a title for the new idea — the app doesn't make one up.", more: row });

  // The page's range: the one its address carries, else the one the picker saved.
  const sp: Record<string, string | undefined> = {};
  if (typeof rawBack === "string") new URLSearchParams(rawBack.split("?")[1] ?? "").forEach((v, k) => { if (["range", "from", "to", "compare"].includes(k)) sp[k] = v; });
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const range = await measureRange(sp, tz);
  const words = { span: periodSpan(range, tz, new Date()), before: periodWords(range).before };

  if (kind === "article") {
    const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id, status: "published" }, select: { id: true, title: true, focusKeyword: true, topicId: true } });
    if (!post) go({ err: "That article isn't published in this workspace any more." });
    const r = (await articleResults(workspace.id, range)).find((a) => a.id === id);
    if (!r || !r.clicks) go({ err: "That article has no clicks measured in this period any more, so there is nothing for an idea to carry." });
    const dup = await db.blogIdea.count({ where: { workspaceId: workspace.id, title: { equals: title, mode: "insensitive" } } });
    if (dup) go({ err: `An article idea called “${title}” is on the board already.`, more: row });
    const angle = moreLikeAngle({ format: "article", title: post!.title, value: r!.clicks!, previous: r!.prevClicks }, words);
    const idea = await db.blogIdea.create({
      data: { workspaceId: workspace.id, title, angle, keyword: post!.focusKeyword, topicId: post!.topicId, source: "manual" },
      select: { id: true },
    });
    await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ideas.more_like_this", entityType: "blog_idea", entityId: idea.id, meta: { from: "article", postId: id, clicks: r!.clicks, range: range.label } });
    revalidatePath("/ideas");
    go({ made: `article:${idea.id}` });
  }

  const post = await db.socialPost.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true, text: true, topicId: true } });
  if (!post) go({ err: "That post isn't in this workspace any more." });
  const all = await socialResults(workspace.id, range);
  const r = all.find((s) => s.id === id);
  if (!r || !r.engagement) go({ err: "That post has no engagement measured in this period any more, so there is nothing for an idea to carry." });
  const dup = await db.socialIdea.count({ where: { workspaceId: workspace.id, hook: { equals: title, mode: "insensitive" } } });
  if (dup) go({ err: `A social idea “${title}” is on the board already.`, more: row });
  const angle = moreLikeAngle({ format: "social", title: post!.text, value: r!.engagement!, median: median(all.map((s) => s.engagement)) }, words);
  const idea = await db.socialIdea.create({
    data: { workspaceId: workspace.id, hook: title, angle, topicId: post!.topicId, source: "manual", createdById: user.id },
    select: { id: true },
  });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ideas.more_like_this", entityType: "social_idea", entityId: idea.id, meta: { from: "social", postId: id, engagement: r!.engagement, range: range.label } });
  revalidatePath("/ideas");
  go({ made: `social:${idea.id}` });
}
