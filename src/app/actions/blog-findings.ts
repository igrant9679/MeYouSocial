"use server";

import { WENT } from "@/lib/typed-keep";
import { articleHref } from "@/lib/articles-view";
import { isGloballyPaused } from "@/lib/governance";
import { noAnswerSays, PAUSED_SAYS, pressSays } from "@/lib/press-says";
import { advanceIfReadyCore } from "@/lib/blog-gates";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { inboxReturn } from "@/lib/inbox-queue";
import {
  addFindingToIdeasCore,
  answerFindingCore,
  applyFindingCore,
  dismissFindingCore,
  generateFindingsCore,
  weaveFindingCore,
} from "@/lib/blog-findings";

// Optimize → "Address these": the editor's verbs over finding cards. Every
// write goes through the cores so the autopilot and a person do the same thing.

async function findingPost(workspaceId: string, findingId: string): Promise<string | null> {
  const f = await db.blogFinding.findFirst({ where: { id: findingId, workspaceId }, select: { postId: true } });
  return f?.postId ?? null;
}

export async function generateFindingsAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace } = await requireRole("EDITOR");
  const to = articleHref(postId, "improve");
  if (await isGloballyPaused(workspace.id)) pressSays(to, "err", PAUSED_SAYS);
  const r = await generateFindingsCore(workspace.id, postId, { via: "editor" });
  revalidatePath(`/blog/${postId}`);
  if (!r.ran.length) pressSays(to, "err", r.skipped.length ? await noAnswerSays(workspace.id, "The article wasn't read.") : "This article has no text yet, so there is nothing to improve.");
  pressSays(to, "ok", r.created ? `${r.created} new thing${r.created === 1 ? "" : "s"} to improve, below.` : "Read again. Nothing new to improve was found.");
}

export async function applyFindingAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const postId = await findingPost(workspace.id, id);
  if (!postId) return;
  const r = await applyFindingCore(workspace.id, id, { actorId: user.id, via: "editor" });
  revalidatePath(`/blog/${postId}`);
  if (!r.ok) pressSays(articleHref(postId, "improve"), "err", `Nothing was changed: ${r.reason ?? "it is no longer open"}.`);
  pressSays(articleHref(postId, "improve"), "ok", "It is in the article now. The text before it is kept as a version.");
}

export async function answerFindingAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const postId = await findingPost(workspace.id, id);
  if (!postId) return;
  const answers = [0, 1, 2].map((i) => String(formData.get(`a${i}`) ?? ""));
  const r = await answerFindingCore(workspace.id, id, answers, { id: user.id, name: user.name ?? null, email: user.email }, String(formData.get("seen") ?? ""));
  await advanceIfReadyCore(workspace.id, postId, "answered a question");
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  revalidatePath("/publish");
  if (r.ok && r.unread) redirect(`/blog/${postId}?open=improve&flashErr=${encodeURIComponent(`Saved. ${unreadLine(r.unread)}`)}&${WENT}=1#improve`);
  if (!r.ok && r.late) redirect(`/blog/${postId}?open=improve&flashErr=${encodeURIComponent(LATE)}&${WENT}=1#improve`);
  if (!r.ok) pressSays(articleHref(postId, "improve"), "err", `Nothing was saved: ${r.reason}.`);
}

/** Their words are kept, and the article isn't touched. */
const LATE = "Somebody answered or dismissed that question while you were writing. Your answer is kept in the Experts profile, where later articles read it; it isn't in this one.";

/** Look for the answers in the company's own site, documents and experts' earlier answers. Fills empty boxes only; saves nothing. */
export async function lookForAnswersAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const postId = String(formData.get("postId") ?? "");
  const { lookForAnswers } = await import("@/lib/find-answers-run");
  const r = await lookForAnswers(workspace.id, postId, user.id);
  if (r) revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  // What it read and found is drawn beside the button, so the page only has to stay where it is.
  const back = r ? inboxReturn(formData.get("back")) : inboxReturn(formData.get("back"), "err", "That article isn't here any more.");
  if (back) redirect(back);
}

/** Look on the web for the questions that ask for something published. Fills empty boxes only; saves nothing. */
export async function lookOnWebAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const postId = String(formData.get("postId") ?? "");
  const { lookOnWeb } = await import("@/lib/web-answers-run");
  const r = await lookOnWeb(workspace.id, postId, user.id);
  if (r) revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  // What it read and found is drawn beside the button, so the page only has to stay where it is.
  const back = r ? inboxReturn(formData.get("back")) : inboxReturn(formData.get("back"), "err", "That article isn't here any more.");
  if (back) redirect(back);
}

/** Answers that came in while someone was writing their own. Said as `flashErr`: a success message fades in 6 seconds, and this one asks for a look. */
const unreadLine = (by: string) => `${by} answered after you opened the page, and that wasn't used: read it under Improve it on the article.`;

/**
 * Answer every question on ONE article in a single submit (audit D6).
 *
 * The Inbox used to render one card per finding, each with up to three
 * textareas — on CommunityForce that was three cards and nine text boxes above
 * the fold, all for the same article. They are one card now, and this is its
 * one button.
 *
 * ⚠ Same cores, same order, same invariant: each finding still goes through
 * `answerFindingCore`, and `advanceIfReadyCore` still runs — once, at the end,
 * rather than per finding — so answering the last open question still advances
 * the article immediately instead of waiting for the next sweep. A finding
 * whose boxes were all left empty is skipped, not answered blank.
 *
 * From the Inbox's queue (a `back` that is the Inbox's own address,
 * lib/inbox-queue.ts `inboxReturn`) it comes back there and says what was
 * saved — or that nothing was. From anywhere else it ends as it always did.
 */
export async function answerFindingsAction(formData: FormData) {
  const ids = String(formData.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
  if (!ids.length) return;
  const { workspace, user } = await requireRole("EDITOR");

  let postId: string | null = null;
  let answered = 0;
  let saved = 0;
  let written = 0;
  let late = 0;
  let why: string | null = null;
  let unread: string | null = null;
  /** Back to the queue with a sentence, when the form came from it. */
  const toInbox = (kind: "ok" | "err", msg: string) => {
    const back = inboxReturn(formData.get("back"), kind, msg);
    if (back) redirect(back);
  };
  for (const id of ids) {
    const owner = await findingPost(workspace.id, id);
    // Tenancy and grouping in one: a finding from another workspace — or from
    // a different article than the card claims — is simply not answered.
    if (!owner || (postId && owner !== postId)) continue;
    postId = owner;
    const answers = [0, 1, 2].map((i) => String(formData.get(`a_${id}_${i}`) ?? ""));
    if (!answers.some((a) => a.trim())) continue;
    const r = await answerFindingCore(workspace.id, id, answers, { id: user.id, name: user.name ?? null, email: user.email }, String(formData.get(`seen_${id}`) ?? ""));
    answered++;
    if (r.ok) { saved++; if (r.woven) written++; unread ??= r.unread; why ??= r.why; } else if (r.late) late++;
  }
  if (!postId) { toInbox("err", "Nothing was saved: those questions are no longer open."); return; }
  if (!answered) { toInbox("err", "Nothing was saved: the answer boxes were empty."); return; }

  await advanceIfReadyCore(workspace.id, postId, answered === 1 ? "answered a question" : `answered ${answered} questions`);
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  revalidatePath("/publish");
  if (!saved && !late) toInbox("err", "Nothing was saved: the question had already been answered or dismissed.");
  const lateLine = late ? ` ${late === 1 ? "One question was" : `${late} questions were`} answered or dismissed by somebody else while you were writing: what you wrote there is kept in the Experts profile only.` : "";
  if (!saved) toInbox("err", lateLine.trim());
  const what = saved === 1 ? "Answer" : `${saved} answers`;
  toInbox(unread || late || why ? "err" : "ok", (written === saved
    ? `${what} saved, and a passage was written from ${saved === 1 ? "it" : "them"} for the article.`
    : `${what} saved. ${written ? `A passage was written from ${written} of them` : "The passage for the article could not be written yet"}; retry from the article's Improve it.${why ? ` ${why}` : ""}`) + lateLine + (unread ? ` ${unreadLine(unread)}` : ""));
}

export async function weaveFindingAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const postId = await findingPost(workspace.id, id);
  if (!postId) return;
  const r = await weaveFindingCore(workspace.id, id);
  revalidatePath(`/blog/${postId}`);
  if (!r.ok) pressSays(articleHref(postId, "improve"), "err", `The passage wasn't written; the answers are kept. ${r.why}`);
  pressSays(articleHref(postId, "improve"), "ok", "The passage is written. Read it, then Apply puts it in the article.");
}

export async function dismissFindingAction(formData: FormData) {
  const id = String(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim();
  const { workspace, user } = await requireRole("EDITOR");
  const postId = await findingPost(workspace.id, id);
  if (!postId) return;
  await dismissFindingCore(workspace.id, id, user.id, reason);
  // A dismissal is a decision: if it was the last thing holding the article,
  // the article moves now, not on the next sweep.
  await advanceIfReadyCore(workspace.id, postId, "dismissed a question");
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  revalidatePath("/inbox");
  revalidatePath("/publish");
  // From the Inbox's queue: back to it, on the same article if it still has questions.
  const back = inboxReturn(formData.get("back"), "ok", "Question dismissed.");
  if (back) redirect(back);
}

export async function addFindingToIdeasAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const postId = await findingPost(workspace.id, id);
  if (!postId) return;
  const idea = await addFindingToIdeasCore(workspace.id, id, user.id);
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/ideas");
  pressSays(articleHref(postId, "improve"), idea ? "ok" : "err", idea ? "Added to the Ideas board, where it waits as discovered." : "Nothing was added: it had already been settled.");
}
