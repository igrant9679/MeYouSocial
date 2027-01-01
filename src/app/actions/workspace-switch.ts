"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { TEMPLATE_PARTS, copyFromTemplate } from "@/lib/workspace-template";
import { writeAudit } from "@/lib/governance";
import { requireUser, isPlatformOperator, ACTIVE_WS_COOKIE } from "@/lib/acl";
import { forgetBadges, switchLanding } from "@/lib/workspace-badges";
import { locateRecord } from "@/lib/record-elsewhere";
import { inboxHref, isInboxKey } from "@/lib/inbox-queue";

/**
 * Multi-company users: switch the active workspace. Validated against the
 * user's own active memberships — you can never switch into a workspace
 * you're not a member of.
 */
export async function setActiveWorkspaceAction(formData: FormData) {
  const user = await requireUser();
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const member = user.memberships.some((m) => m.workspaceId === workspaceId && m.status === "active");
  if (!member) redirect("/forbidden?why=member");
  (await cookies()).set(ACTIVE_WS_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  // The menu counts the workspace being left afresh, not from before the work just done there.
  forgetBadges(user.id);
  // The same section in the new workspace (E-SHL-05) — a record's page goes
  // to its section, since that record belongs to the one being left.
  redirect(switchLanding(String(formData.get("back") ?? "")));
}

/**
 * Switch to the workspace that holds a record and open it (2026-11-19, the
 * owner's 404 on an LSI draft). Offered by `/elsewhere` when a record page's id is
 * not in the active workspace but is in another of this person's
 * (`lib/record-elsewhere`). Re-checked here: an active membership of that
 * workspace, `to` being one of the record routes, and the record being in that
 * workspace. If any fails nothing is switched.
 */
export async function openRecordInWorkspaceAction(formData: FormData) {
  const user = await requireUser();
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const member = user.memberships.find((m) => m.workspaceId === workspaceId && m.status === "active");
  if (!member) redirect("/forbidden?why=member");
  const hit = await locateRecord([member], user.id, String(formData.get("to") ?? ""));
  if (!hit) redirect("/inbox");
  await setActive(workspaceId);
  forgetBadges(user.id);
  redirect(hit.to);
}

/**
 * Open a workspace's Inbox, on one item when `at` names one (the Inbox's "All
 * workspaces" tab, 2026-12-31). The membership is checked like every switch; the
 * item isn't: that workspace's Inbox shows it only if it waits there, and its
 * first item if somebody settled it meanwhile.
 */
export async function openInboxInWorkspaceAction(formData: FormData) {
  const user = await requireUser();
  const workspaceId = String(formData.get("workspaceId") ?? "");
  if (!user.memberships.some((m) => m.workspaceId === workspaceId && m.status === "active")) redirect("/forbidden?why=member");
  const at = formData.get("at");
  await setActive(workspaceId);
  forgetBadges(user.id);
  redirect(inboxHref({ at: isInboxKey(at) ? at : null }));
}

/** Set the active-workspace cookie without the membership re-check — only for
 *  a workspace we just created for this user in the same request, or one the
 *  caller has just checked. */
async function setActive(workspaceId: string) {
  (await cookies()).set(ACTIVE_WS_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/**
 * Create a workspace and switch into it.
 *
 * Until now there was NO way to make one from inside the app: workspaces only
 * ever appeared at signup (one per new user) or by being invited into someone
 * else's. Worse, `requireMembership` redirects a user with zero memberships to
 * `/onboarding/workspace`, and that route didn't exist — so anyone in that
 * state (a revoked last membership, say) hit a dead end they couldn't escape.
 * This action backs that route as well as the button in Settings.
 *
 * ⚠ PLATFORM OPERATOR ONLY. A workspace is a whole tenant — its own brand,
 * content, connected accounts and API keys — so letting any signed-in user mint
 * them would turn every account into a self-serve tenant factory. This check is
 * the real boundary; hiding the buttons is only cosmetic, and a hand-rolled
 * POST would sail straight past that.
 *
 * The creator becomes ADMIN of what they create, matching what signup does.
 */
export async function createWorkspaceAction(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const back = String(formData.get("returnTo") ?? "/settings");

  if (name.length < 2) {
    redirect(`${back}?error=${encodeURIComponent("Give the workspace a name of at least 2 characters.")}`);
  }
  if (name.length > 60) {
    redirect(`${back}?error=${encodeURIComponent("That name is too long — 60 characters maximum.")}`);
  }

  // Everyone but the operator starts their one free trial here (2026-11-26,
  // lib/workspace-signup.ts) — the same trial Publisher's sign-up page gives.
  if (!isPlatformOperator(user.email)) {
    const { startTrialWorkspace, TRIAL_REFUSAL_COPY } = await import("@/lib/workspace-signup");
    const res = await startTrialWorkspace(user, name);
    if (!res.ok) redirect(`${back}?error=${encodeURIComponent(TRIAL_REFUSAL_COPY[res.refusal])}`);
    await setActive(res.workspaceId);
    redirect("/inbox");
  }
  // Names aren't globally unique (two customers may both be "Acme"), but a
  // duplicate within the user's OWN list is almost always a double-submit.
  const clash = user.memberships.some(
    (m) => m.status === "active" && m.workspace.name.toLowerCase() === name.toLowerCase(),
  );
  if (clash) {
    redirect(`${back}?error=${encodeURIComponent(`You're already in a workspace called “${name}”.`)}`);
  }

  // E-SET-04: start from a workspace the operator is a member of — only the
  // parts ticked, and only what lib/workspace-template.ts allows to travel.
  const templateId = String(formData.get("templateId") ?? "").trim();
  const template = templateId ? user.memberships.find((m) => m.status === "active" && m.workspaceId === templateId) : null;
  if (templateId && !template) {
    redirect(`${back}?error=${encodeURIComponent("That workspace can't be used as a template.")}`);
  }
  const parts = TEMPLATE_PARTS.filter((p) => formData.get(`part_${p}`) === "on");

  const workspace = await db.workspace.create({ data: { name } });
  await db.membership.create({ data: { userId: user.id, workspaceId: workspace.id, role: "ADMIN" } });
  if (template && parts.length) {
    const copied = await copyFromTemplate(template.workspaceId, workspace.id, parts);
    await writeAudit({
      workspaceId: workspace.id, actorId: user.id, action: "workspace.created_from_template", entityType: "workspace", entityId: workspace.id,
      meta: { from: template.workspace.name, fromId: template.workspaceId, parts, copied },
    });
  }
  await setActive(workspace.id);
  redirect("/inbox");
}
