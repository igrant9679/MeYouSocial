"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { registerAgentJobs } from "@/lib/jobs/agent";
import { AGENT_RUN_ACTION, softLimitProblem } from "@/lib/soft-limits";

registerAgentJobs();

/** Launch the automated pipeline from a script. */
export async function launchAgentAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { workspace, user } = await requireRole("EDITOR");
  const script = await db.script.findFirst({
    where: { id: scriptId, channel: { workspaceId: workspace.id } },
  });
  if (!script) return;
  // One run at a time per script — a double click used to queue two paid runs.
  const active = await db.agentRun.findFirst({ where: { scriptId: script.id, status: { in: ["queued", "running"] } }, select: { id: true } });
  if (active) redirect(`/scripts/${script.id}?flashErr=${encodeURIComponent("Agent Mode is already running on this script — wait for it to finish, or cancel it first.")}`);
  const { ownKeyStop } = await import("@/lib/own-key");
  const noKey = await ownKeyStop(workspace.id);
  if (noKey) redirect(`/scripts/${script.id}?flashErr=${encodeURIComponent(noKey)}`);
  const limit = await softLimitProblem("agentRun", workspace.id, user.id);
  if (limit) redirect(`/scripts/${script.id}?flashErr=${encodeURIComponent(limit)}`);

  const run = await db.agentRun.create({
    data: { scriptId: script.id, status: "queued" },
  });
  // Who started it — the Agent Mode soft limit counts these (SET-02).
  await db.usageLog.create({ data: { workspaceId: workspace.id, actorId: user.id, action: AGENT_RUN_ACTION } });
  await jobs.enqueue("agent.run", { runId: run.id, scriptId: script.id }, { refId: run.id, workspaceId: workspace.id });
  revalidatePath(`/scripts/${script.id}`);
}

/** Immediate cancel. */
export async function cancelAgentAction(formData: FormData) {
  const runId = String(formData.get("runId"));
  const { workspace } = await requireRole("EDITOR");
  // Only a run that hasn't finished can be cancelled (a finished one keeps its result).
  await db.agentRun.updateMany({
    where: { id: runId, status: { in: ["queued", "running"] }, script: { channel: { workspaceId: workspace.id } } },
    data: { status: "cancelled", endedAt: new Date() },
  });
  const scriptId = String(formData.get("scriptId"));
  revalidatePath(`/scripts/${scriptId}`);
}

/** Retry (creates a new run). */
export async function retryAgentAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  await launchAgentAction(formData);
  revalidatePath(`/scripts/${scriptId}`);
}
