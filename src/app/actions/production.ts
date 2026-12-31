"use server";

import { revalidatePath as rp } from "next/cache";
import { requireRole as rr } from "@/lib/acl";
import { db as prisma } from "@/lib/db";
import { DEFAULT_AUTO_RULES } from "@/lib/auto-tasks";

/**
 * Plain-args action for the drag-and-drop task board (client invokes it
 * directly, no form). Workspace-scoped like everything else.
 */
/** Returns whether the task moved, so the board can roll back (VID-16). */
export async function moveTaskAction(taskId: string, status: string): Promise<{ ok: boolean }> {
  if (!["todo", "in_progress", "done"].includes(status)) return { ok: false };
  const { workspace } = await rr("EDITOR");
  const r = await prisma.task.updateMany({
    where: { id: taskId, workspaceId: workspace.id },
    data: { status },
  });
  rp("/production/tasks");
  return { ok: r.count === 1 };
}

/** Admin: the auto-task rules + WIP limit, edited on the Tasks page. */
export async function saveAutoTaskRulesAction(formData: FormData) {
  const { workspace } = await rr("ADMIN");
  const wipRaw = parseInt(String(formData.get("wipLimit")), 10);
  const rules = {
    reviewTask: formData.get("reviewTask") === "on",
    assetTask: formData.get("assetTask") === "on",
    renderFailTask: formData.get("renderFailTask") === "on",
    wipLimit: Number.isFinite(wipRaw) && wipRaw >= 1 && wipRaw <= 20 ? wipRaw : DEFAULT_AUTO_RULES.wipLimit,
  };
  const { setWorkspaceSetting } = await import("@/lib/settings");
  await setWorkspaceSetting(workspace.id, "production:autotasks", JSON.stringify(rules));
  rp("/production/tasks");
}

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeJson } from "@/lib/db/json";
import { pressSays } from "@/lib/press-says";
import { isUploadStep, readChecklist } from "@/lib/upload-checklist";

// All Phase 5 actions: ContentProject lifecycle, Tasks, Calendar, Assets, Swipes, Wiki.

// ── ContentProject ────────────────────────────────────────────────────────

const projectStatuses = ["idea", "research_writing", "recording", "editing", "scheduled", "published"] as const;
const editStatuses = ["assembly", "rough_cut", "vfx", "sound_music", "color"] as const;

export async function promoteScriptAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { workspace } = await requireRole("EDITOR");
  const script = await db.script.findFirst({
    where: { id: scriptId, channel: { workspaceId: workspace.id } },
    include: { contentProject: true },
  });
  if (!script) return;
  if (script.contentProject) {
    const { redirect } = await import("next/navigation");
    redirect(`/production/projects/${script.contentProject.id}`);
  }
  const project = await db.contentProject.create({
    data: {
      channelId: script.channelId,
      scriptId: script.id,
      title: script.title,
      format: "long",
      status: "research_writing",
    },
  });
  const { redirect } = await import("next/navigation");
  redirect(`/production/projects/${project.id}`);
}

export async function createProjectAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const channelId = String(formData.get("channelId"));
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const ok = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!ok) return;
  const rawTopic = String(formData.get("topicId") ?? "").trim();
  const topicId = rawTopic
    ? (await db.topic.findFirst({ where: { id: rawTopic, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.contentProject.create({
    data: { channelId, title, status: "idea", format: "long", topicId },
  });
  revalidatePath("/production");
}

/**
 * Assign (or clear) the workspace Topic on a production project. Validated via
 * the project's channel workspace and the topic's own workspace.
 */
export async function setProjectTopicAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const raw = String(formData.get("topicId") ?? "").trim();
  const { workspace } = await requireRole("EDITOR");
  const project = await db.contentProject.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    select: { id: true },
  });
  if (!project) return;
  const topicId = raw
    ? (await db.topic.findFirst({ where: { id: raw, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.contentProject.update({ where: { id: project.id }, data: { topicId } });
  revalidatePath("/production");
  revalidatePath(`/production/projects/${project.id}`);
}

export async function setProjectStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!projectStatuses.includes(status as typeof projectStatuses[number])) return;
  const { workspace } = await requireRole("EDITOR");
  await db.contentProject.updateMany({
    where: { id, channel: { workspaceId: workspace.id } },
    data: { status },
  });
  // E-VID-09: into Recording, the script's marked shots go to Assets (linked
  // here), so the Film Queue lists what to film without anyone copying it out.
  if (status === "recording") {
    const project = await db.contentProject.findFirst({ where: { id, channel: { workspaceId: workspace.id } }, select: { scriptId: true } });
    if (project?.scriptId) {
      const { syncShotList } = await import("@/lib/shot-list");
      await syncShotList(workspace.id, project.scriptId).catch(() => null);
    }
  }
  revalidatePath("/production");
  revalidatePath("/production/writers-room");
  revalidatePath("/production/film-queue");
  revalidatePath("/production/edit-bay");
  revalidatePath("/production/calendar");
}

export async function setProjectEditStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const editStatus = String(formData.get("editStatus"));
  if (!editStatuses.includes(editStatus as typeof editStatuses[number])) return;
  const { workspace } = await requireRole("EDITOR");
  await db.contentProject.updateMany({
    where: { id, channel: { workspaceId: workspace.id } },
    data: { editStatus, status: "editing" },
  });
  revalidatePath("/production/edit-bay");
}

/**
 * Tick or untick one upload-checklist step (E-VID-04). The form says which way
 * (`done` 1 or 0), so a double submit lands where it was aimed, and the write is
 * conditional on the JSON it read — two editors ticking different steps at once
 * can't erase each other's tick; the one that loses reads again.
 */
export async function setUploadStepAction(formData: FormData) {
  const id = String(formData.get("id"));
  const step = String(formData.get("step"));
  const done = String(formData.get("done")) === "1";
  if (!isUploadStep(step)) return;
  const { workspace, user } = await requireRole("EDITOR");
  for (let attempt = 0; attempt < 3; attempt++) {
    const project = await db.contentProject.findFirst({
      where: { id, channel: { workspaceId: workspace.id } },
      select: { uploadChecklist: true },
    });
    if (!project) return;
    const list = readChecklist(project.uploadChecklist);
    if (!!list[step] === done) break;
    if (done) list[step] = { at: new Date().toISOString(), by: user.id };
    else delete list[step];
    const { count } = await db.contentProject.updateMany({
      where: { id, uploadChecklist: project.uploadChecklist },
      data: { uploadChecklist: writeJson(list) },
    });
    if (count) break;
  }
  revalidatePath(`/production/projects/${id}`);
  revalidatePath("/production");
}

/**
 * Link the project to its YouTube upload (E-MEA-17): a pasted link or id,
 * or one of the suggested uploads. One video belongs to one project. Linking
 * ticks "Uploaded" if nobody has — the video being on YouTube is the proof.
 */
export async function linkYoutubeVideoAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const back = (key: "ok" | "err", msg: string): never => redirect(`/production/projects/${id}?${key}=${encodeURIComponent(msg)}#youtube`);
  const { youtubeVideoIdFrom } = await import("@/lib/youtube/video-link");
  const videoId = youtubeVideoIdFrom(String(formData.get("video") ?? ""));
  if (!videoId) back("err", "That isn't a YouTube video link or id — paste the watch, share, Shorts or Studio link.");
  const project = await db.contentProject.findFirst({ where: { id, channel: { workspaceId: workspace.id } }, select: { id: true, uploadChecklist: true } });
  if (!project) redirect("/production");
  const other = await db.contentProject.findFirst({
    where: { youtubeVideoId: videoId, id: { not: id }, channel: { workspaceId: workspace.id } },
    select: { title: true },
  });
  if (other) back("err", `That video is already linked to “${other.title}”. Unlink it there first.`);
  const list = readChecklist(project.uploadChecklist);
  if (!list.uploaded) list.uploaded = { at: new Date().toISOString(), by: user.id };
  await db.contentProject.update({ where: { id }, data: { youtubeVideoId: videoId, uploadChecklist: writeJson(list) } });
  revalidatePath(`/production/projects/${id}`);
  revalidatePath("/production");
  revalidatePath("/measure/topics");
  back("ok", "Linked — this project's Topic now counts this video's own numbers.");
}

export async function unlinkYoutubeVideoAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  await db.contentProject.updateMany({ where: { id, channel: { workspaceId: workspace.id } }, data: { youtubeVideoId: null } });
  revalidatePath(`/production/projects/${id}`);
  revalidatePath("/measure/topics");
  redirect(`/production/projects/${id}?ok=${encodeURIComponent("Unlinked.")}#youtube`);
}

export async function setProjectPublishDateAction(formData: FormData) {
  const id = String(formData.get("id"));
  const dateRaw = String(formData.get("publishDate") ?? "");
  const date = dateRaw ? new Date(dateRaw) : null;
  const { workspace } = await requireRole("EDITOR");
  await db.contentProject.updateMany({
    where: { id, channel: { workspaceId: workspace.id } },
    data: { publishDate: date },
  });
  revalidatePath("/production/calendar");
  revalidatePath("/production");
}

export async function assignProjectAction(formData: FormData) {
  const projectId = String(formData.get("projectId"));
  const userId = String(formData.get("userId"));
  const role = String(formData.get("role") ?? "writer");
  const { workspace } = await requireRole("EDITOR");
  const ok = await db.contentProject.findFirst({ where: { id: projectId, channel: { workspaceId: workspace.id } } });
  if (!ok) return;
  await db.projectAssignee.upsert({
    where: { contentProjectId_userId_role: { contentProjectId: projectId, userId, role } },
    update: {},
    create: { contentProjectId: projectId, userId, role },
  });
  revalidatePath("/production");
}

// ── Tasks ─────────────────────────────────────────────────────────────────

const taskSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  assigneeId: z.string().optional(),
  dueDate: z.string().optional(),
  contentProjectId: z.string().optional(),
});

export async function createTaskAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const parsed = taskSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
    assigneeId: formData.get("assigneeId") || undefined,
    dueDate: formData.get("dueDate") || undefined,
    contentProjectId: formData.get("contentProjectId") || undefined,
  });
  if (!parsed.success) return pressSays("/production/tasks?add=1", "err", "The task wasn't added: its title can be 200 characters and its description 2,000.");
  // The project and the assignee are this workspace's, or the task isn't made
  // (audit SEC-18: both were taken on trust from the form).
  if (parsed.data.contentProjectId && !(await db.contentProject.findFirst({ where: { id: parsed.data.contentProjectId, channel: { workspaceId: workspace.id } }, select: { id: true } }))) return;
  if (parsed.data.assigneeId && !(await db.membership.findFirst({ where: { userId: parsed.data.assigneeId, workspaceId: workspace.id }, select: { id: true } }))) return;
  await db.task.create({
    data: {
      workspaceId: workspace.id,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      assigneeId: parsed.data.assigneeId ?? null,
      dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
      contentProjectId: parsed.data.contentProjectId ?? null,
    },
  });
  revalidatePath("/production/tasks");
}

export async function setTaskStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!["todo", "in_progress", "done"].includes(status)) return;
  const { workspace } = await requireRole("EDITOR");
  await db.task.updateMany({ where: { id, workspaceId: workspace.id }, data: { status } });
  revalidatePath("/production/tasks");
}

// ── Assets ────────────────────────────────────────────────────────────────

export async function createAssetAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const channelId = formData.get("channelId") ? String(formData.get("channelId")) : null;
  const kind = String(formData.get("kind") ?? "link");
  const name = String(formData.get("name") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim() || null;
  if (!name) return;
  if (channelId) {
    const ok = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
    if (!ok) return;
  }
  await db.asset.create({
    data: { workspaceId: workspace.id, channelId, kind, name, url, tags: writeJson([]) },
  });
  revalidatePath("/production/assets");
}

export async function toggleAssetFavoriteAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const a = await db.asset.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!a) return;
  await db.asset.update({ where: { id: a.id }, data: { favorite: !a.favorite } });
  revalidatePath("/production/assets");
}

// ── Swipes ────────────────────────────────────────────────────────────────

export async function createSwipeAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const channelId = formData.get("channelId") ? String(formData.get("channelId")) : null;
  const imageUrl = String(formData.get("imageUrl") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim() || null;
  const sourceUrl = String(formData.get("sourceUrl") ?? "").trim() || null;
  const kind = String(formData.get("kind") ?? "thumbnail");
  if (!imageUrl) return;
  await db.swipe.create({
    data: { workspaceId: workspace.id, channelId, imageUrl, title, sourceUrl, kind, tags: writeJson([]) },
  });
  revalidatePath("/production/swipes");
}

export async function removeSwipeAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  await db.swipe.deleteMany({ where: { id, workspaceId: workspace.id } });
  revalidatePath("/production/swipes");
}

// ── Wiki ──────────────────────────────────────────────────────────────────

export async function upsertWikiDocAction(formData: FormData) {
  const { workspace } = await requireRole("EDITOR");
  const id = formData.get("id") ? String(formData.get("id")) : null;
  const channelId = formData.get("channelId") ? String(formData.get("channelId")) : null;
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "");
  if (!title) return;
  if (id) {
    await db.wikiDoc.updateMany({
      where: { id, workspaceId: workspace.id },
      data: { title, body, channelId },
    });
  } else {
    await db.wikiDoc.create({
      data: { workspaceId: workspace.id, channelId, title, body, checklist: writeJson([]) },
    });
  }
  revalidatePath("/production/wiki");
}
