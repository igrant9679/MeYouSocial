"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { writeAudit } from "@/lib/governance";

/**
 * Measure → Site audit (2026-12-01): start an audit of the address in the form.
 * Editors and admins; one at a time per workspace. The address is vetted here
 * (a public http(s) site — never the server's own network) and again at every
 * fetch and redirect while the audit runs.
 */
export async function startSiteAuditAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const raw = String(formData.get("url") ?? "").trim();
  let url = "";
  let problem = "";
  if (!raw) problem = "Enter the website's address.";
  else {
    const { assertPublicUrl } = await import("@/lib/net/safe-fetch");
    try {
      const u = await assertPublicUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      u.hash = "";
      url = u.toString();
    } catch (e) {
      problem = e instanceof Error ? e.message : "That address can't be audited.";
    }
  }
  if (problem) redirect(`/measure/site-audit?err=${encodeURIComponent(problem)}`);

  const { setWorkspaceSetting } = await import("@/lib/settings");
  const { startSiteAudit, SITE_AUDIT_URL_SETTING } = await import("@/lib/site-audit/run");
  await setWorkspaceSetting(workspace.id, SITE_AUDIT_URL_SETTING, url);
  const { started } = await startSiteAudit(workspace.id, url, user.id);
  if (started) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "site_audit.started", entityType: "workspace", entityId: workspace.id, meta: { url } });
  revalidatePath("/measure/site-audit");
  redirect(`/measure/site-audit?ok=${started ? "started" : "running"}`);
}
