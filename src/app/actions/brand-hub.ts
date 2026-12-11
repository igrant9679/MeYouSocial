"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canAdmin, requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeJson } from "@/lib/db/json";
import { applyBrandSave } from "@/lib/brand-save";
import { parseBrandSave, type GroupKey } from "@/lib/brand-summary";
import { topicsReturn, withMessage } from "@/lib/research-tabs-view";

// Actions for the workspace Brand hub (/brand). Everything here is
// workspace-scoped — each company's identity is its own.

/** What Brand's Save says when it refuses: the sentence, the group it opens, and when (so the same refusal twice still shows). */
export type BrandSaveState = { error: string | null; group: GroupKey | null; at: number };

/**
 * Brand's ONE "Save changes" (2026-12-06, the owner's "Build Brand"): the page posts what changed as `payload`
 * (lib/brand-summary.ts savePayload) and a new document's file as `docFile`. Read back through the same rules the
 * page applies (parseBrandSave), written by lib/brand-save.ts. A refusal comes back as state, so the person's
 * typing stays on the page; a save goes back to /brand with the notice, opened at the first group it changed.
 *
 * It replaced three Saves — brand identity, post images and company info (saveOrgProfileAction) — and the brand
 * context card's per-row forms. EDITOR to call: an editor may change the company; every other group needs an
 * admin, checked per group before anything is written.
 */
export async function saveBrandAction(_prev: BrandSaveState, formData: FormData): Promise<BrandSaveState> {
  const { user, workspace, membership } = await requireRole("EDITOR");
  const parsed = parseBrandSave(String(formData.get("payload") ?? ""));
  if (!parsed.ok) return { error: parsed.error, group: parsed.group, at: Date.now() };
  const file = formData.get("docFile");
  const res = await applyBrandSave({
    workspaceId: workspace.id,
    userId: user.id,
    isAdmin: canAdmin(membership.role),
    save: parsed.save,
    file: file instanceof File && file.size > 0 ? file : null,
  });
  if ("error" in res) return { error: res.error, group: res.group, at: Date.now() };
  revalidatePath("/brand");
  revalidatePath("/blog/brand");
  revalidatePath("/blog");
  redirect(`/brand?${res.warn ? "warn" : "ok"}=${encodeURIComponent(res.ok)}${res.anchor ? `#${res.anchor}` : ""}`);
}

// ── Topics ───────────────────────────────────────────────────────────────────
//
// Topics live under Ideas since 2026-09-21 ("Topics as the spine"): the
// management tab is /ideas/topics and each Topic has its own page. These
// actions stayed in this file because their callers import from here; only
// where they SEND you changed. `back` names where the form was, and is held
// to the two places a Topic form can be.

function topicRevalidate() {
  revalidatePath("/ideas", "layout");
  revalidatePath("/brand");
}
function topicBack(formData: FormData, msg: string, kind: "ok" | "err" = "ok", opts?: { deleted?: boolean }): never {
  const raw = String(formData.get("back") ?? "/ideas/topics");
  // The Topics tab comes back to its chip and the Topic opened (2026-12-11); a Topic gone is simply not opened.
  const tab = topicsReturn(raw);
  if (tab) redirect(withMessage(tab, kind, msg));
  // The places a Topic form can be: the Topics tab and page, Brand's
  // pointer, and the two Research surfaces that suggest one.
  let to = /^\/(ideas|brand|blog\/keywords|research)(\/|$)/.test(raw) ? raw.split("?")[0] : "/ideas/topics";
  // A deleted Topic's own page no longer exists.
  if (opts?.deleted && /^\/ideas\/topics\/.+/.test(to)) to = "/ideas/topics";
  redirect(`${to}?${kind}=${encodeURIComponent(msg)}`);
}

export async function createTopicAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) topicBack(formData, "Give the topic a name.", "err");
  const description = String(formData.get("description") ?? "").trim().slice(0, 500) || null;
  const keywords = String(formData.get("keywords") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30);

  // Case-insensitive, as a rename is (E-IDE-06): "Grant writing" and "grant writing" are one Topic.
  const existing = await db.topic.findFirst({ where: { workspaceId: workspace.id, name: { equals: name, mode: "insensitive" } }, select: { name: true } });
  if (existing) topicBack(formData, `“${existing.name}” is already a topic.`, "err");

  await db.topic.create({
    data: { workspaceId: workspace.id, name, description, keywords: writeJson(keywords) },
  });
  topicRevalidate();
  topicBack(formData, "Topic added.");
}
export async function updateTopicAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  // Rename in place (E-IDE-06): absent leaves the name alone; a name another
  // Topic here already has is refused rather than tripping the unique index.
  const rawName = formData.get("name");
  const name = rawName == null ? undefined : String(rawName).replace(/\s+/g, " ").trim().slice(0, 120);
  if (name !== undefined) {
    if (!name) topicBack(formData, "A Topic needs a name.", "err");
    const clash = await db.topic.findFirst({ where: { workspaceId: workspace.id, id: { not: id }, name: { equals: name, mode: "insensitive" } }, select: { name: true } });
    if (clash) topicBack(formData, `There's already a Topic called “${clash.name}” — merge into it instead.`, "err");
  }
  // Every field is optional so a small form (the per-Topic page's priority
  // control) can send just the one it owns. A field that is ABSENT leaves the
  // stored value alone; one that is PRESENT and empty is a deliberate clear.
  const rawDescription = formData.get("description");
  const description = rawDescription == null ? undefined : String(rawDescription).trim().slice(0, 500) || null;
  const rawKeywords = formData.get("keywords");
  const keywords =
    rawKeywords == null
      ? undefined
      : writeJson(String(rawKeywords).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30));
  // Priority is the one field the recommendation engine writes on its own
  // (`topic.raise_priority` sets it to 10), and its success message points here
  // to undo that — so this form is the only way back down. A missing field
  // leaves the stored value alone rather than silently zeroing it; an empty one
  // is a deliberate reset to 0.
  const rawPriority = formData.get("priority");
  const priority =
    rawPriority == null ? undefined : Math.max(0, Math.min(10, Math.round(Number(rawPriority) || 0)));

  await db.topic.updateMany({
    where: { id, workspaceId: workspace.id },
    data: {
      ...(name === undefined ? {} : { name }),
      ...(description === undefined ? {} : { description }),
      ...(keywords === undefined ? {} : { keywords }),
      ...(priority === undefined ? {} : { priority }),
    },
  });
  topicRevalidate();
  topicBack(formData, "Topic updated.");
}
export async function toggleTopicStatusAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const topic = await db.topic.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!topic) topicBack(formData, "Not found.", "err");
  await db.topic.update({
    where: { id: topic.id },
    data: { status: topic.status === "active" ? "archived" : "active" },
  });
  topicRevalidate();
  topicBack(formData, topic.status === "active" ? "Topic archived." : "Topic reactivated.");
}
/**
 * Merge one Topic into another (E-IDE-06) — ADMIN, because it deletes the
 * first and re-files everyone's work. `lib/topic-ops.ts` does it in one
 * transaction. (Deleting a Topic goes through the DeleteButton registry.)
 */
export async function mergeTopicAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const id = String(formData.get("id") ?? "");
  const intoId = String(formData.get("into") ?? "");
  if (!intoId || intoId === id) topicBack(formData, "Pick another Topic to merge into.", "err");
  const [from, into] = await Promise.all([
    db.topic.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true, name: true } }),
    db.topic.findFirst({ where: { id: intoId, workspaceId: workspace.id }, select: { id: true, name: true } }),
  ]);
  if (!from || !into) topicBack(formData, "One of those Topics is gone.", "err");
  const { mergeTopics } = await import("@/lib/topic-ops");
  const { retagged } = await mergeTopics(from!.id, into!.id);
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "topic.merged", entityType: "topic", entityId: into!.id, meta: { from: from!.name, into: into!.name, retagged } });
  topicRevalidate();
  topicBack(formData, `Merged “${from!.name}” into “${into!.name}” — ${retagged} item${retagged === 1 ? "" : "s"} re-tagged.`, "ok", { deleted: true });
}

/**
 * A suggested Topic (a keyword cluster that is not a Topic yet) the person
 * decided against. Remembered per workspace in `topics:dismissed_suggestions`
 * so /ideas/topics stops offering it; adding a Topic by that name later is
 * still allowed.
 */
export async function dismissTopicSuggestionAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) topicBack(formData, "Nothing to discard.", "err");
  const { getSetting, setWorkspaceSetting } = await import("@/lib/settings");
  let list: string[] = [];
  try { list = JSON.parse((await getSetting("topics:dismissed_suggestions", workspace.id).catch(() => "")) || "[]"); } catch { list = []; }
  if (!list.includes(name)) list.push(name);
  await setWorkspaceSetting(workspace.id, "topics:dismissed_suggestions", JSON.stringify(list.slice(-100)));
  topicRevalidate();
  topicBack(formData, `“${name}” won't be suggested again.`);
}
