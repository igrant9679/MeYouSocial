"use server";

import { redirect } from "next/navigation";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { FUNCTION_LABELS, GOVERNED_FUNCTIONS, MODES, writeAudit } from "@/lib/governance";
import { runAutopilotCycle } from "@/lib/blog-autopilot";
import { settingsDoneUrl } from "@/lib/settings-list";
import { heldLine } from "@/lib/settings-shares";

/** A form from the Settings list (`back=/setup`) goes back to it; any other keeps its page. */
function toSettings(formData: FormData | undefined, msg: string, kind: "ok" | "err" = "ok"): void {
  const url = formData ? settingsDoneUrl(formData, msg, kind) : null;
  if (url) redirect(url);
}

/** Admin: run this workspace's autopilot cycle immediately (testing / catch-up). */
export async function runAutopilotNowAction() {
  const { user, workspace } = await requireRole("ADMIN");
  const report = await runAutopilotCycle(workspace.id);
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "autopilot.manual_run",
    entityType: "workspace",
    meta: report as unknown as Record<string, unknown>,
  });
  revalidatePath("/setup/automation");
  // Say what happened — a click that silently did nothing (busy, paused) read
  // as a broken button.
  const said =
    report.skipped === "busy" ? "A cycle is already running for this workspace — nothing was started. Try again in a minute."
    : report.skipped === "paused" ? "The global pause is on, so the cycle didn't run."
    : `Cycle ran: ${report.drafted} drafted, ${report.autoAdvanced} advanced, ${report.autoQueued} queued, ${report.published} published.` +
      (report.budgetReached ? " Today's unattended AI budget is spent, so nothing new was generated." : "") +
      (report.needsKey ? " This workspace needs its own AI key (Settings → Keys), so nothing new was written." : "") +
      (report.failedSteps?.length ? ` Failed: ${report.failedSteps.map((f) => `${f.step} (${f.message})`).join("; ")}.` : "");
  redirect(`/setup/automation?${report.skipped || report.failedSteps?.length ? "err" : "ok"}=${encodeURIComponent(said.slice(0, 600))}`);
}

export async function setFunctionModeAction(formData: FormData) {
  const fn = String(formData.get("function"));
  const mode = String(formData.get("mode"));
  if (!(GOVERNED_FUNCTIONS as readonly string[]).includes(fn)) return;
  if (!(MODES as readonly string[]).includes(mode)) return;
  const { user, workspace } = await requireRole("ADMIN");
  await db.functionMode.upsert({
    where: { workspaceId_function: { workspaceId: workspace.id, function: fn } },
    update: { mode },
    create: { workspaceId: workspace.id, function: fn, mode },
  });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "governance.mode_set",
    entityType: "function_mode",
    meta: { function: fn, mode },
  });
  revalidatePath("/setup/automation");
  revalidatePath("/setup");
  // Every change on this page says it happened (SET-13).
  const said = `${FUNCTION_LABELS[fn as keyof typeof FUNCTION_LABELS] ?? fn} is now ${mode}.`;
  toSettings(formData, said);
  redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
}

/** Admin: cap how many articles the autopilot drafts per rolling 7 days
 *  (0 / empty clears the cap — pool- and budget-bounded, as before), pick
 *  the day auto-publishing fires (empty = any day), and its hours (roadmap
 *  step 3a, one of HOUR_PRESETS). One form saves all three. */
export async function saveWeeklyArticleTargetAction(formData: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const { getSetting, setWorkspaceSetting } = await import("@/lib/settings");
  const { PUBLISH_HOURS_KEY, hoursLabel, isHoursPreset, publishHours } = await import("@/lib/publish-hours");
  // A field the form didn't send keeps its value: the Settings list sends one row at a time
  // (2026-12-06), and a missing publishDay used to mean "any day".
  const sentWeekly = formData.has("weeklyArticles");
  const sentDay = formData.has("publishDay");
  const sentHours = formData.has("publishHours");
  const held = sentDay || sentHours ? await heldLine(workspace.id, PUBLISH_HOURS_KEY) : null;
  if (held) {
    toSettings(formData, held, "err");
    redirect(`/setup/automation?err=${encodeURIComponent(held)}`);
  }
  const rawHours = String(formData.get("publishHours") ?? "").trim();
  // Only a preset is saved (each holds 09:00, the hour a client's Approve gives an article); anything else is refused.
  if (sentHours && !isHoursPreset(rawHours)) {
    const msg = "Pick one of the publishing hours offered.";
    toSettings(formData, msg, "err");
    redirect(`/setup/automation?err=${encodeURIComponent(msg)}`);
  }
  const raw = parseInt(String(sentWeekly ? formData.get("weeklyArticles") : await getSetting("autopilot:weekly_articles", workspace.id).catch(() => "")), 10);
  const value = Number.isFinite(raw) && raw > 0 ? String(Math.min(50, raw)) : "";
  const rawDay = String(sentDay ? formData.get("publishDay") ?? "" : await getSetting("autopilot:publish_day", workspace.id).catch(() => "")).trim();
  const publishDay = /^[0-6]$/.test(rawDay) ? rawDay : "";
  if (sentWeekly) await setWorkspaceSetting(workspace.id, "autopilot:weekly_articles", value);
  if (sentDay) await setWorkspaceSetting(workspace.id, "autopilot:publish_day", publishDay);
  if (sentHours) await setWorkspaceSetting(workspace.id, PUBLISH_HOURS_KEY, rawHours);
  const hours = publishHours(sentHours ? rawHours : await getSetting(PUBLISH_HOURS_KEY, workspace.id).catch(() => ""), publishDay !== "");
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "governance.weekly_articles_set",
    entityType: "workspace",
    meta: { weeklyArticles: value || "unlimited", publishDay: publishDay || "any day", publishHours: hoursLabel(hours) },
  });
  revalidatePath("/setup/automation");
  revalidatePath("/setup");
  revalidatePath("/publish");
  const said = `Saved: ${value ? `${value} article${value === "1" ? "" : "s"} a week` : "no weekly article cap"}, publishing ${publishDay ? ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][Number(publishDay)] : "on any day"}, ${hoursLabel(hours)}.`;
  toSettings(formData, said);
  redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
}

/**
 * Admin: the autonomous-SEO switch. ON = every autopilot draft gets its meta
 * title, description and slug generated (fill-only — a human's hand-tuned
 * values are never overwritten). Stored in the auto_image convention: the row
 * holds "false" to switch off, and is CLEARED to switch on, so absent = on
 * and a stale row can't shadow the default.
 */
export async function toggleAutoSeoAction(formData: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const enable = String(formData.get("enable")) === "true";
  const { setWorkspaceSetting } = await import("@/lib/settings");
  await setWorkspaceSetting(workspace.id, "blog:auto_seo", enable ? "" : "false");
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "governance.auto_seo_set",
    entityType: "workspace",
    meta: { enabled: enable },
  });
  revalidatePath("/setup/automation");
  redirect(`/setup/automation?ok=${encodeURIComponent(enable ? "Automatic SEO is on." : "Automatic SEO is off.")}`);
}

/**
 * The full-autonomy switch: social posting and blog generation run end to end
 * with nobody clicking.
 *
 * ADMIN, and confirmed by a typed word, because of what it means rather than
 * what it costs: with it on, text this app wrote reaches a real audience with
 * no person in between. Every other destructive-ish control in the app asks for
 * the same deliberateness, and this one deserves it more than most.
 */
export async function toggleFullAutonomyAction(formData: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const { isFullyAutonomous, enableFullAutonomy, disableFullAutonomy } = await import("@/lib/autonomy");
  const on = await isFullyAutonomous(workspace.id);
  // The form says which way it means; a stale tab or a double click used to
  // flip it back the other way (audit ENG-24). Asking for the state it is
  // already in changes nothing.
  const want = String(formData.get("intent") ?? "");
  if ((want === "on" && on) || (want === "off" && !on)) {
    const said = on ? "Full autonomy was already ON — nothing changed." : "Full autonomy was already off — nothing changed.";
    toSettings(formData, said);
    redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
  }

  if (!on) {
    // Turning it ON is the one direction that needs the typed confirmation —
    // switching it off is always safe and must never be obstructed.
    const typed = String(formData.get("confirm") ?? "").trim().toUpperCase();
    if (typed !== "AUTONOMOUS") {
      const said = "Type AUTONOMOUS to confirm — with this on, posts and articles go out with nobody reviewing them.";
      toSettings(formData, said, "err");
      redirect(`/setup/automation?err=${encodeURIComponent(said)}`);
    }
    await enableFullAutonomy(workspace.id, user.id);
  } else {
    await disableFullAutonomy(workspace.id, user.id);
  }

  revalidatePath("/setup/automation");
  revalidatePath("/setup");
  revalidatePath("/social", "layout");
  const said = on
    ? "Full autonomy is OFF. Your previous automation settings are back."
    : "Full autonomy is ON. Ideas, drafts, images, SEO, queueing and publishing now run unattended — the truthfulness gates still hold.";
  toSettings(formData, said);
  redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
}

/**
 * Take every scheduled social post out of the queue (E-ENG-14) — the second
 * half of the kill switch: the pause stops sends, this means nothing goes out
 * when it's lifted. Asks first (`intent=ask` → `?confirmUnschedule=1`).
 *
 * Each post becomes a draft that KEEPS its time: a dated draft is never
 * auto-queued, even under full autonomy, and Queue all puts it back at that
 * time while it's still ahead. Posts already sending are left alone.
 */
export async function unscheduleAllSocialAction(formData: FormData) {
  const { workspace, membership } = await requireRole("ADMIN");
  const intent = String(formData.get("intent") ?? "");
  if (intent !== "confirmed") redirect("/setup/automation?confirmUnschedule=1#pause");
  const moved = await db.socialPost.updateMany({
    where: { workspaceId: workspace.id, status: "scheduled" },
    data: { status: "draft" },
  });
  await writeAudit({
    workspaceId: workspace.id, actorId: membership.userId,
    action: "social.unscheduled_all", entityType: "workspace", entityId: workspace.id,
    meta: { posts: moved.count },
  });
  revalidatePath("/social", "layout");
  revalidatePath("/setup/automation");
  redirect(`/setup/automation?ok=${encodeURIComponent(moved.count
    ? `${moved.count} scheduled post${moved.count === 1 ? "" : "s"} moved back to drafts, each keeping its time — Queue all on Social posts → Calendar puts them back.`
    : "Nothing was scheduled.")}#pause`);
}

export async function toggleGlobalPauseAction(formData?: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const current = await db.automationState.findUnique({ where: { workspaceId: workspace.id } });
  const now = current?.globalPause ?? false;
  // Explicit, like the autonomy switch: "pause" from a stale tab must not
  // resume a workspace someone else just paused.
  const want = String(formData?.get("intent") ?? "");
  const next = want === "pause" ? true : want === "resume" ? false : !now;
  if (next === now) {
    revalidatePath("/setup/automation");
    const said = now ? "Already paused — nothing changed." : "Already running — nothing changed.";
    toSettings(formData, said);
    redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
  }
  await db.automationState.upsert({
    where: { workspaceId: workspace.id },
    update: { globalPause: next },
    create: { workspaceId: workspace.id, globalPause: next },
  });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: next ? "governance.global_pause_on" : "governance.global_pause_off",
    entityType: "workspace",
  });
  revalidatePath("/setup/automation");
  revalidatePath("/setup");
  revalidatePath("/blog");
  const said = next ? "Paused — nothing generates, queues or publishes until you resume." : "Resumed.";
  toSettings(formData, said);
  redirect(`/setup/automation?ok=${encodeURIComponent(said)}`);
}
