"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { AI_ANSWERS_PAGE, MAX_QUESTIONS, QUESTIONS_KEY, WEEKLY_KEY, ideaAngle, namesFrom, namesUs, ownOf, questionsFrom, unfitQuestion } from "@/lib/ai-answers";
import { askedFor, liveRound, shownRounds, startRound } from "@/lib/ai-answers-run";
import { db } from "@/lib/db";
import { ownSites } from "@/lib/find-answers-run";
import { writeAudit } from "@/lib/governance";
import { pressSays } from "@/lib/press-says";
import { setWorkspaceSetting } from "@/lib/settings";

/** Measure → AI answers: the questions, the press that asks them, and an article idea from one. */

/** ⚠ A refusal is the answer, not a redirect: the page would be drawn afresh without what was typed. */
export async function saveQuestionsAction(_was: string | null, formData: FormData): Promise<string | null> {
  const { workspace, user, membership } = await requireRole("EDITOR");
  const typed = String(formData.get("questions") ?? ""), unfit = unfitQuestion(typed);
  if (unfit) return unfit;
  const questions = questionsFrom(typed), also = namesFrom(String(formData.get("also") ?? ""));
  if (questions.length > MAX_QUESTIONS) return `That is ${questions.length} questions; ${MAX_QUESTIONS} is the most, since each one is asked of every assistant.`;
  const own = ownOf(workspace.name, await ownSites(workspace.id).catch(() => []), also);
  const [ours] = namesUs(questions, own);
  if (ours) return `“${ours}” names your company, so every answer would name it too. Ask it the way somebody would who has never heard of you.`;
  await setWorkspaceSetting(workspace.id, QUESTIONS_KEY, questions.length || also.length ? JSON.stringify({ questions, also }) : "");
  // What spends by itself is an admin's to turn on.
  if (membership.role === "ADMIN") await setWorkspaceSetting(workspace.id, WEEKLY_KEY, formData.get("weekly") === "on" && questions.length ? "on" : "");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ai_answers.questions", entityType: "workspace", entityId: workspace.id, meta: { questions: questions.length } });
  revalidatePath(AI_ANSWERS_PAGE);
  pressSays(AI_ANSWERS_PAGE, "ok", questions.length ? `Saved: ${questions.length} question${questions.length === 1 ? "" : "s"}.` : "Saved. There are no questions to ask now.");
}

export async function askNowAction() {
  const { workspace, user } = await requireRole("EDITOR");
  const why = await startRound(workspace.id);
  if (why) pressSays(AI_ANSWERS_PAGE, "err", why);
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ai_answers.asked", entityType: "workspace", entityId: workspace.id });
  revalidatePath(AI_ANSWERS_PAGE);
  pressSays(AI_ANSWERS_PAGE, "ok", "Asking them now. It takes a few minutes, and this page updates by itself.");
}

export async function ideaFromAnswerAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const question = String(formData.get("question") ?? "");
  // The answers the page shows, also while new ones come in.
  const [{ shown: last }, { own }] = await Promise.all([liveRound(workspace.id).then((live) => shownRounds(workspace.id, live)), askedFor(workspace.id)]);
  const i = [...new Set((last?.rows ?? []).map((r) => r.question))].indexOf(question), here = `${AI_ANSWERS_PAGE}?open=${i}#answer`;
  if (i < 0 || !last) pressSays(AI_ANSWERS_PAGE, "err", "That question isn't in the last answers any more.");
  const title = question.slice(0, 200);
  if (await db.blogIdea.count({ where: { workspaceId: workspace.id, title: { equals: title, mode: "insensitive" }, status: { not: "rejected" } } })) pressSays(here, "err", "That question is on the Ideas board already.");
  const idea = await db.blogIdea.create({ data: { workspaceId: workspace.id, title, angle: ideaAngle(question, last.rows, own), source: "manual" }, select: { id: true } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "ideas.from_ai_answer", entityType: "blog_idea", entityId: idea.id });
  revalidatePath("/ideas");
  pressSays(here, "ok", "It's on the Ideas board as an article idea, under Discovered, with who was named instead.");
}
