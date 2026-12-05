"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { saveSmtpConfig, clearSmtpConfig, type SmtpConfig } from "@/lib/email/config";
import { sendTestEmail } from "@/lib/email";
import { getWorkspaceSettingRaw } from "@/lib/settings";
import { assertPublicHost } from "@/lib/net/public-host";

function parseForm(formData: FormData): SmtpConfig {
  return {
    host: String(formData.get("host") ?? "").trim(),
    port: Number(formData.get("port") ?? 587),
    secure: formData.get("secure") === "on",
    user: String(formData.get("user") ?? "").trim(),
    pass: String(formData.get("pass") ?? ""),
    fromName: String(formData.get("fromName") ?? "").trim(),
    fromEmail: String(formData.get("fromEmail") ?? "").trim(),
  };
}

/**
 * The saved password, for a blank password field — but ONLY this workspace's
 * own saved config (never the platform's, which getSmtpConfig falls back to),
 * and only when the host and user are unchanged. Before, a blank field was
 * filled from whatever resolved, so pointing the form at a server you control
 * and pressing "Send test" handed it the platform's SMTP password.
 */
async function storedPassFor(workspaceId: string, cfg: SmtpConfig): Promise<string> {
  const raw = await getWorkspaceSettingRaw(workspaceId, "email:smtp");
  if (!raw) return "";
  try {
    const saved = JSON.parse(raw) as Partial<SmtpConfig>;
    const same = (saved.host ?? "").toLowerCase() === cfg.host.toLowerCase() && (saved.user ?? "") === cfg.user;
    return same ? saved.pass ?? "" : "";
  } catch {
    return "";
  }
}

/** Mail servers are on the public internet; anything else is a probe. */
async function publicHostOrBack(host: string) {
  try {
    await assertPublicHost(host);
  } catch (e) {
    redirect(`/admin/email?error=send&msg=${encodeURIComponent(e instanceof Error ? e.message : "That server can't be used.")}`);
  }
}

export async function saveSmtpAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const cfg = parseForm(formData);
  if (!cfg.host || !cfg.port || !cfg.fromEmail) {
    redirect("/admin/email?error=missing");
  }
  await publicHostOrBack(cfg.host);
  // If admin left the password field blank, keep the existing one (same server only).
  if (!cfg.pass) cfg.pass = await storedPassFor(workspace.id, cfg);
  // Multi-tenant: saved for THIS workspace only (its mail goes out through it).
  await saveSmtpConfig(cfg, workspace.id);
  revalidatePath("/admin/email");
  redirect("/admin/email?ok=saved");
}

export async function clearSmtpAction() {
  const { workspace } = await requireRole("ADMIN");
  await clearSmtpConfig(workspace.id);
  revalidatePath("/admin/email");
  redirect("/admin/email?ok=cleared");
}

export async function testSmtpAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const cfg = parseForm(formData);
  const to = String(formData.get("testTo") ?? "").trim();
  if (!to) redirect("/admin/email?error=notest");
  await publicHostOrBack(cfg.host);
  // Use the saved password if the form's field is empty — this workspace's, same server only.
  if (!cfg.pass) cfg.pass = await storedPassFor(workspace.id, cfg);
  const result = await sendTestEmail({ ...cfg, to });
  if (result.ok) {
    redirect(`/admin/email?ok=sent&to=${encodeURIComponent(to)}`);
  } else {
    redirect(`/admin/email?error=send&msg=${encodeURIComponent(result.error)}`);
  }
}

/**
 * The platform's notification mailbox (2026-11-30): one connected mailbox, in any workspace, sends
 * every workspace's notification mail (lib/unipile/accounts.ts `notificationSender`). Operator only;
 * "" = none (each workspace uses its own, as before). `ownFirst` lets a workspace with its own
 * connected mailbox keep sending from it.
 */
export async function savePlatformSenderAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const { isPlatformOperator } = await import("@/lib/acl");
  const back = (q: string) => redirect(`/admin/email?${q}#platform-sender`);
  if (!isPlatformOperator(user.email)) back(`error=sender&msg=${encodeURIComponent("Only the platform operator chooses the platform's notification mailbox.")}`);
  const id = String(formData.get("account") ?? "").trim();
  const ownFirst = formData.get("ownFirst") === "on";
  // "Sends for" (2026-12-05): every workspace, or only the ones ticked — see lib/unipile/accounts.ts.
  const onlySome = formData.get("scope") === "some";
  const picked = [...new Set(formData.getAll("workspaceIds").map((v) => String(v).trim()).filter(Boolean))];
  const { db } = await import("@/lib/db");
  const { setPlatformSetting, getSetting } = await import("@/lib/settings");
  const { PLATFORM_SENDER_KEY, parsePlatformSender } = await import("@/lib/unipile/accounts");
  let name: string | null = null;
  let workspaceIds: string[] | null = null;
  if (id) {
    const row = await db.unipileAccount.findFirst({ where: { id, kind: "email", status: "connected", workspace: { deletedAt: null } }, select: { name: true } });
    if (!row) back(`error=sender&msg=${encodeURIComponent("That mailbox isn't connected any more — reconnect it under Settings → Connections, or pick another.")}`);
    name = row?.name ?? null;
    if (onlySome) {
      const real = picked.length ? await db.workspace.findMany({ where: { id: { in: picked }, deletedAt: null }, select: { id: true } }) : [];
      if (!real.length) back(`error=sender&msg=${encodeURIComponent("Tick at least one workspace for it to send for, or choose Every workspace.")}`);
      workspaceIds = real.map((w) => w.id);
    }
  }
  const before = parsePlatformSender(await getSetting(PLATFORM_SENDER_KEY).catch(() => ""));
  const value = id ? JSON.stringify(workspaceIds ? { id, ownFirst, workspaceIds } : { id, ownFirst }) : "";
  await setPlatformSetting(PLATFORM_SENDER_KEY, value);
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "email.platform_sender_set", entityType: "setting", entityId: PLATFORM_SENDER_KEY, meta: { from: before, to: id ? { id, ownFirst, name, workspaceIds } : null } });
  revalidatePath("/admin/email");
  back(`ok=sender`);
}
