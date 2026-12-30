import { db } from "@/lib/db";
import { emailFor } from "@/lib/email";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { getPublicUrl } from "@/lib/public-url";
import { clientToken } from "@/lib/share-links";
import { ITEM_KINDS, itemLine, waitingLine, type WaitingItem } from "@/lib/client-pages";
import { clientItems } from "@/lib/client-pages-data";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { esc } from "@/lib/site-preview";
import { workspaceHold } from "@/lib/workspace-hold";

/**
 * Tell a client when something waits for them (2026-12-30, the owner's five next steps, the fourth): one email with their
 * page's link after something is sent to them, and one reminder in the last day before it runs out.
 *
 * ⚠ OFF until an admin turns it on for that client (`ClientPage.notifySince`), and then only for what is sent from then on.
 * ⚠ ONE EMAIL PER SENDING. Several things sent within a few minutes make one email, and one taken back before it goes is
 *   never mentioned. Each link is claimed (`noticeAt`, `remindAt`, compare-and-set) before the email goes, and an email
 *   that failed is not tried again: it may have arrived. The team is told instead.
 * ⚠ It lists what the client's page shows (`clientItems`), read at that moment: nothing else about the workspace.
 */

/** An email waits until nothing more was sent to the client for this long… */
export const QUIET_MS = 5 * 60_000;
/** …but no longer than this after the first. */
export const LONGEST_MS = 30 * 60_000;
/** The reminder goes in this last stretch. The shortest time a client gets is 3 days. */
export const REMIND_MS = 24 * 3_600_000;

export type LinkState = { id: string; createdAt: Date; expiresAt: Date; noticeAt: Date | null; remindAt: Date | null };

/** Which of a client's visible links an email is due for now. Pure. */
export function dueNotices(links: LinkState[], since: Date, now: Date): { fresh: string[]; remind: string[] } {
  const t = now.getTime();
  const open = links.filter((l) => l.createdAt >= since && l.expiresAt > now);
  const fresh = open.filter((l) => !l.noticeAt);
  const age = fresh.map((l) => t - l.createdAt.getTime());
  const settled = fresh.length > 0 && (Math.min(...age) >= QUIET_MS || Math.max(...age) >= LONGEST_MS);
  const remind = open.filter((l) => l.noticeAt && !l.remindAt && l.expiresAt.getTime() - t <= REMIND_MS);
  return { fresh: settled ? fresh.map((l) => l.id) : [], remind: remind.map((l) => l.id) };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** The email. Everything a client's page shows for these items, and its link. Pure. */
export function renderClientNotice(o: { workspaceName: string; page: string; items: WaitingItem[]; reminder: boolean; now: Date; fmt: (d: Date) => string }): { subject: string; html: string; text: string } {
  const from = oneLine(o.workspaceName);
  const head = waitingLine(o.items.length);
  const subject = o.reminder ? `Reminder from ${from}: ${head.charAt(0).toLowerCase()}${head.slice(1)}` : `${from}: ${head.charAt(0).toLowerCase()}${head.slice(1)}`;
  const intro = o.reminder ? "The time to answer is nearly over." : `${from} sent you something to look at.`;
  const rows = o.items.map((i) => ({ title: oneLine(i.title), line: itemLine(i, o.now, o.fmt), by: `Please answer by ${o.fmt(i.expiresAt)}` }));
  const why = `Sent to you by ${from}. Ask them if you'd rather not get these emails.`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:640px;margin:0 auto;color:#15181D">
<h1 style="font-size:20px;margin:0 0 4px">${esc(head)}</h1>
<p style="margin:0 0 12px;font-size:14px">${esc(intro)} You can approve it or ask for changes on your page. No account is needed.</p>
${rows.map((r) => `<div style="margin:0 0 10px;padding:10px 12px;border:1px solid #E5E7EB;border-radius:8px"><p style="margin:0;font-size:14px;font-weight:600">${esc(r.title)}</p><p style="margin:2px 0 0;font-size:12px;color:#6B7280">${esc(r.line)}<br>${esc(r.by)}</p></div>`).join("\n")}
<p style="margin:16px 0"><a href="${esc(o.page)}" style="display:inline-block;background:#15181D;color:#FFFFFF;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">Open your page</a></p>
<p style="margin:0;font-size:11px;color:#6B7280">The link is yours: anyone who has it can answer. ${esc(why)}</p>
</div>`;
  const text = [head, `${intro} You can approve it or ask for changes on your page. No account is needed.`, "", ...rows.flatMap((r) => [r.title, `  ${r.line}`, `  ${r.by}`]), "", `Open your page: ${o.page}`, "", `The link is yours: anyone who has it can answer. ${why}`].join("\n");
  return { subject, html, text };
}

/** What an admin reads about the last email. Pure. */
export function noticeResult(how: "sent" | "mocked" | "failed", items: number, reminder: boolean): string {
  const what = `${reminder ? "Reminder" : "Email"} about ${items === 1 ? "1 thing" : `${items} things`}`;
  if (how === "sent") return `${what} sent`;
  return how === "mocked"
    ? `${what} not delivered: no mailbox is connected here, or it refused the email. Send them their link yourself, and check Settings → Connections`
    : `${what} not delivered: sending failed. Send them their link yourself`;
}

/** What to say after something went onto a client's page. Pure. */
export function seenLine(tells: boolean): string {
  return tells ? "They get one email with their link in a few minutes." : "They see it the next time they open their link.";
}

/** Whether something sent to this client now is followed by an email. */
export const tellsClient = (c: { email: string | null; notifySince: Date | null }) => !!c.email && !!c.notifySince;

/** One client: send what is due. True when an email went out. */
async function noticeClient(clientId: string, now: Date): Promise<boolean> {
  const c = await db.clientPage.findUnique({ where: { id: clientId }, include: { workspace: { select: { name: true, deletedAt: true } } } });
  if (!c?.email || !c.notifySince || c.workspace.deletedAt || (await workspaceHold(c.workspaceId))) return false;
  const { items } = await clientItems(c.workspaceId, c.id, now);
  if (!items.length) return false;
  const links = await db.shareLink.findMany({ where: { id: { in: items.map((i) => i.linkId) } }, select: { id: true, createdAt: true, expiresAt: true, noticeAt: true, remindAt: true } });
  const due = dueNotices(links, c.notifySince, now);
  if (!due.fresh.length && !due.remind.length) return false;

  // Claimed before the email goes: a second tick or another copy of the app finds nothing left to send.
  const claimed = await db.$transaction([
    db.shareLink.updateMany({ where: { id: { in: due.fresh }, noticeAt: null, revokedAt: null }, data: { noticeAt: now } }),
    db.shareLink.updateMany({ where: { id: { in: due.remind }, remindAt: null, revokedAt: null }, data: { remindAt: now } }),
  ]);
  if (claimed[0].count + claimed[1].count === 0) return false;

  const reminder = claimed[0].count === 0;
  const about = new Set([...due.fresh, ...due.remind]);
  const listed = items.filter((i) => about.has(i.linkId));
  const [tz, origin] = await Promise.all([getPostingTimeZone(c.workspaceId), getPublicUrl()]);
  const mail = renderClientNotice({
    workspaceName: c.workspace.name,
    page: `${origin.replace(/\/+$/, "")}/c/${encodeURIComponent(clientToken(c.id, c.linkNo))}`,
    items: listed, reminder, now, fmt: (d) => formatInZone(d, tz),
  });
  let how: "sent" | "mocked" | "failed";
  try {
    how = (await emailFor(c.workspaceId).send({ to: c.email, ...mail })).mocked ? "mocked" : "sent";
  } catch (e) {
    how = "failed";
    console.error(`[client-notices] ${c.id} failed:`, e instanceof Error ? e.message : e);
  }
  const notifyResult = noticeResult(how, listed.length, reminder);
  await db.clientPage.updateMany({ where: { id: c.id }, data: { notifiedAt: now, notifyResult } });
  await writeAudit({ workspaceId: c.workspaceId, actorId: null, action: how === "sent" ? "client.notice_sent" : "client.notice_undelivered", entityType: "client", entityId: c.id, meta: { name: c.name, items: listed.length, reminder } }).catch(() => {});
  if (how !== "sent") {
    await notify({ workspaceId: c.workspaceId, kind: "job_failed", title: `The email to ${c.name} didn't go`, body: `${notifyResult}.`, path: `/setup/clients?open=${c.id}`, entityType: "client", entityId: c.id }).catch(() => {});
  }
  return how === "sent";
}

/** Every client with an email due. One client's trouble never stops the rest. */
export async function sweepClientNotices(now = new Date()): Promise<{ sent: number }> {
  const rows = await db.shareLink.findMany({
    where: {
      kind: { in: ITEM_KINDS }, revokedAt: null, expiresAt: { gt: now },
      client: { notifySince: { not: null }, email: { not: null } },
      workspace: { deletedAt: null },
      OR: [{ noticeAt: null }, { remindAt: null, expiresAt: { lte: new Date(now.getTime() + REMIND_MS) } }],
    },
    select: { clientId: true },
    distinct: ["clientId"],
  });
  let sent = 0;
  for (const r of rows) {
    try {
      if (r.clientId && (await noticeClient(r.clientId, now))) sent++;
    } catch (e) {
      console.error(`[client-notices] ${r.clientId} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return { sent };
}
