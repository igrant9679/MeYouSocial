"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { setWorkspaceSetting } from "@/lib/settings";
import { keywordRowDone } from "@/lib/research-tabs-view";
import { LOOKUP_CAP_KEY, parseCaps, parseQuestions, questionIdeaTitle } from "@/lib/what-to-write";
import { fetchQuestions, readLookups } from "@/lib/what-to-write-data";

/**
 * Get found, part E (2026-12-20, the owner's "Approve part E"): Keywords → a keyword's "Questions people ask".
 * Fetching costs one lookup at the provider (editors; counted against the month's cap); an idea from a question is
 * Discovered, for a person to approve. The cap is an admin's, on Settings → Keys.
 */

/** Back to the keyword's own row, the message beside it and its questions open. */
const backTo = (formData: FormData, kind: "ok" | "err", msg: string, id: string): never =>
  redirect(keywordRowDone(String(formData.get("back") ?? ""), kind, msg, id, true));

export async function fetchQuestionsAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const res = await fetchQuestions(workspace.id, id);
  revalidatePath("/blog/keywords");
  if (!res.ok) backTo(formData, "err", res.reason, id);
  const r = res as Extract<typeof res, { ok: true }>;
  if (r.fresh) {
    await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "keywords.questions_asked", entityType: "keyword", entityId: id, meta: { count: r.count } });
  }
  backTo(
    formData,
    "ok",
    !r.fresh
      ? `These questions were fetched less than 90 days ago and Google's list changes slowly, so nothing was spent.`
      : r.count
        ? `${r.vendor} found ${r.count} question${r.count === 1 ? "" : "s"} people ask Google about it. One lookup used.`
        : `${r.vendor} found no “People also ask” questions on Google's page for it. One lookup used.`,
    id,
  );
}

export async function ideaFromQuestionAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const n = Number(formData.get("n"));
  const kw = await db.keyword.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!kw) backTo(formData, "err", "That keyword isn't in this workspace.", id);
  // The question is read from the stored list by its place, never taken from the form.
  const q = parseQuestions(kw!.questions)[Number.isInteger(n) ? n : -1];
  if (!q) backTo(formData, "err", "That question isn't in the kept list any more — the list was fetched again.", id);
  const title = questionIdeaTitle(q!.q);
  const open = await db.blogIdea.findFirst({
    where: { workspaceId: workspace.id, title: { equals: title, mode: "insensitive" }, status: { in: ["discovered", "approved"] } },
    select: { id: true },
  });
  if (open) backTo(formData, "err", `“${title}” is already on the Ideas board.`, id);
  const topics = await db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, select: { id: true, name: true, keywords: true } });
  let topic = kw!.cluster ? topics.find((t) => t.name.toLowerCase() === kw!.cluster!.toLowerCase()) ?? null : null;
  if (!topic) {
    const { matchTopic, prepareTopics } = await import("@/lib/topic-match");
    const m = matchTopic(kw!.phrase, prepareTopics(topics));
    topic = m ? topics.find((t) => t.id === m.id) ?? null : null;
  }
  const idea = await db.blogIdea.create({
    data: {
      workspaceId: workspace.id,
      title,
      keyword: kw!.phrase,
      tier: kw!.tier,
      topicId: topic?.id ?? null,
      angle: `People ask Google this about “${kw!.phrase}” (People also ask${kw!.questionsAt ? `, read ${kw!.questionsAt.toISOString().slice(0, 10)}` : ""}). Answer it plainly and early.`,
      source: "manual",
    },
  });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ideas.from_asked_question", entityType: "blog_idea", entityId: idea.id, meta: { keyword: kw!.phrase } });
  const { rescoreIdeas } = await import("@/lib/blog-idea-scoring");
  await rescoreIdeas(workspace.id).catch(() => 0);
  revalidatePath("/blog/keywords");
  revalidatePath("/ideas");
  backTo(formData, "ok", `“${title}” is on the Ideas board${topic ? ` under ${topic.name}` : ""} — approve it to draft.`, id);
}

/** Settings → Keys, Search data: how many lookups a month this workspace may spend. Admins. */
export async function saveLookupCapsAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  // An emptied box is a mistake, never 0: 0 turns the lookup off.
  const typed = (k: string) => { const v = String(formData.get(k) ?? "").trim(); return v ? Number(v) : NaN; };
  const raw = { questions: typed("questions"), difficulty: typed("difficulty") };
  const caps = parseCaps(JSON.stringify(raw));
  const bad = (["questions", "difficulty"] as const).filter((k) => caps[k] !== raw[k]);
  if (bad.length) redirect(`/admin/api-keys?flashErr=${encodeURIComponent("Each cap is a whole number from 0 to 100,000 (0 turns that lookup off).")}#search-data-caps`);
  const { caps: was } = await readLookups(workspace.id);
  await setWorkspaceSetting(workspace.id, LOOKUP_CAP_KEY, JSON.stringify(caps));
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "search_data.caps_changed", entityType: "setting", entityId: LOOKUP_CAP_KEY, meta: { was, now: caps } });
  revalidatePath("/admin/api-keys");
  redirect(`/admin/api-keys?flash=${encodeURIComponent(`Search-data caps saved: ${caps.questions} question lookups and ${caps.difficulty.toLocaleString("en-US")} difficulty lookups a month.`)}#search-data-caps`);
}
