"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { listReports } from "@/lib/report-defs";
import { APPROVAL_DAYS } from "@/lib/share-links";
import { ITEM_KINDS, MAX_CLIENTS, clientsHref, readClient, readPicks, sentLine } from "@/lib/client-pages";
import { seenLine, tellsClient } from "@/lib/client-notices";
import { renewClientLink, sendToClient } from "@/lib/client-pages-data";

/**
 * Settings → Clients (2026-12-27, the owner's "Start the one page for each client"). ADMIN throughout: a client's page
 * hands posts, articles and reports to whoever holds its address, and their answers act in the sender's name — the same
 * bar as the single links. Removing a client goes through the shared DeleteButton (`clientPage` in lib/deletable.ts).
 */

function back(open: string | null, msg: string, ok = true): never {
  const href = clientsHref(open);
  revalidatePath("/setup/clients");
  redirect(`${href}${href.includes("?") ? "&" : "?"}${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}`);
}

async function mine(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const client = await db.clientPage.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id } });
  if (!client) back(null, "That client isn't here any more.", false);
  return { workspace, user, client: client! };
}

/** Every admin hears when an outside address is set (lib/security-notices.ts): reports can then be mailed to it. */
async function tellEmailSet(workspaceId: string, actorId: string, id: string, name: string, email: string) {
  await writeAudit({ workspaceId, actorId, action: "client.email_set", entityType: "client", entityId: id, meta: { name, address: email } });
}

export async function addClientAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const f = readClient({ name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") });
  if ("error" in f) return back(null, f.error, false);
  if ((await db.clientPage.count({ where: { workspaceId: workspace.id } })) >= MAX_CLIENTS) back(null, `A workspace can have ${MAX_CLIENTS} clients. Remove one first.`, false);
  const c = await db.clientPage.create({ data: { workspaceId: workspace.id, name: f.name, email: f.email, createdById: user.id } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "client.added", entityType: "client", entityId: c.id, meta: { name: f.name } });
  if (f.email) await tellEmailSet(workspace.id, user.id, c.id, f.name, f.email);
  back(c.id, `${f.name} has a page now. Send what they should see, then give them the link.`);
}

export async function saveClientAction(formData: FormData) {
  const { workspace, user, client } = await mine(formData);
  const f = readClient({ name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") });
  if ("error" in f) return back(client.id, f.error, false);
  // Off unless ticked, and it counts from the tick: what they already have is not emailed about.
  const tell = formData.get("notify") === "on";
  if (tell && !f.email) back(client.id, "Enter an email address first, to email them when something waits. Nothing was saved.", false);
  const notifySince = tell ? client.notifySince ?? new Date() : null;
  const real = new Set((await listReports(workspace.id)).map((r) => r.key));
  const reports = [...new Set(formData.getAll("report").map(String))].filter((k) => real.has(k));
  await db.clientPage.updateMany({ where: { id: client.id, workspaceId: workspace.id }, data: { name: f.name, email: f.email, reports: JSON.stringify(reports), notifySince } });
  // The open links are labelled with who they are for: a new name reaches them, and so the bell and the audit log.
  if (f.name !== client.name) await db.shareLink.updateMany({ where: { workspaceId: workspace.id, clientId: client.id, revokedAt: null }, data: { label: f.name } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "client.changed", entityType: "client", entityId: client.id, meta: { name: f.name, reports, emailed: tell } });
  if (f.email && f.email !== client.email) await tellEmailSet(workspace.id, user.id, client.id, f.name, f.email);
  back(client.id, `Saved. ${f.name} can read ${reports.length === 0 ? "no reports" : reports.length === 1 ? "1 report" : `${reports.length} reports`} on their page.${tell && !client.notifySince ? " They get an email when you send them something from now on." : !tell && client.notifySince ? " They get no more emails about what waits for them." : ""}`);
}

export async function sendWaitingToClientAction(formData: FormData) {
  const { workspace, user, client } = await mine(formData);
  const days = Number(formData.get("days"));
  if (!(APPROVAL_DAYS as readonly number[]).includes(days)) back(client.id, "Choose how long they have to answer.", false);
  const picks = readPicks(formData.getAll("pick").map(String));
  if (!picks.length) back(client.id, "Tick at least one post or article to send.", false);
  const r = await sendToClient({ workspaceId: workspace.id, client, picks, days, userId: user.id });
  for (const p of r.sent) {
    const post = p.kind === "post-approval";
    await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: post ? "social.approval_link_created" : "blog.approval_link_created", entityType: post ? "social_post" : "blog_post", entityId: p.id, meta: { days, label: client.name, clientId: client.id } });
  }
  revalidatePath("/social/approvals");
  revalidatePath("/publish");
  back(client.id, `${sentLine(client.name, r.sent.length, r.gone, r.over)}${r.sent.length ? ` ${seenLine(tellsClient(client))}` : ""}`, r.sent.length > 0);
}

/** Take one thing off the page, unanswered. An article goes on as before; a post still waits for the team. */
export async function takeBackFromClientAction(formData: FormData) {
  const { workspace, user, client } = await mine(formData);
  const linkId = String(formData.get("linkId") ?? "");
  const link = await db.shareLink.findFirst({ where: { id: linkId, workspaceId: workspace.id, clientId: client.id, kind: { in: ITEM_KINDS } } });
  const off = link ? await db.shareLink.updateMany({ where: { id: link.id, revokedAt: null }, data: { revokedAt: new Date() } }) : { count: 0 };
  if (!link || !off.count) return back(client.id, "It isn't on their page any more. They may have just answered.", false);
  const post = link.kind === "post-approval";
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: post ? "social.approval_link_revoked" : "blog.approval_link_revoked", entityType: post ? "social_post" : "blog_post", entityId: link.targetKey, meta: { linkId: link.id, clientId: client.id } });
  revalidatePath("/social/approvals");
  revalidatePath("/publish");
  back(client.id, `Taken off ${client.name}'s page.${post ? "" : " The article goes on as before."}`);
}

export async function newClientLinkAction(formData: FormData) {
  const { workspace, user, client } = await mine(formData);
  if (!(await renewClientLink(workspace.id, client.id))) back(null, "That client isn't here any more.", false);
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "client.link_renewed", entityType: "client", entityId: client.id, meta: { name: client.name } });
  back(client.id, `New link made. The old one has stopped working, so send ${client.name} the new one.`);
}
