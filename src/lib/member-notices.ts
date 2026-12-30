import { isPlatformOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { emailFor } from "@/lib/email";
import { writeAudit } from "@/lib/governance";
import { hasOwnKeyFor } from "@/lib/own-key";
import { PRODUCT } from "@/lib/product";
import { getPublicUrl } from "@/lib/public-url";
import { getSetting, setPlatformSetting } from "@/lib/settings";
import { esc } from "@/lib/site-preview";
import { getPostingTimeZone } from "@/lib/social/slots";
import { SIGNUP_KEYS, trialPolicy } from "@/lib/trial-policy";
import { holdSentence, trialState, workspaceHold, type HoldReason } from "@/lib/workspace-hold";
import { formatDay } from "@/lib/zoned-dates";

/**
 * Tell a signed-up workspace before it stops (2026-12-30, the owner's "proceed" on the list's first item): an email a few
 * days before its trial ends, at 80% of the trial's AI allowance and when it is paused, and one reminder to a member who
 * hasn't opened their invitation.
 *
 * ⚠ OFF until the platform operator turns it on (Settings → Sign-ups, `signup:member_notices_since`): it writes to
 *   people outside the team. A workspace that was already paused by then is never written to about it.
 * ⚠ EACH THING ONCE: a `MemberNotice` row (unique per workspace, kind and key) is made before the email goes. One that
 *   wasn't delivered isn't tried again by itself; Settings → Sign-ups says so.
 * ⚠ Only a workspace on a trial, on hold, or given by a membership. The operator's own are never read.
 */

export const NOTICE_KINDS = ["ending", "allowance", "paused", "invite"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export type Due = { kind: NoticeKind; key: string };

const DAY = 86_400_000;
/** How long before the end the first word goes. A membership's end includes two days' grace after its first payment is due. */
export const WARN_DAYS = { app: 3, website: 5 } as const;
export const WARN_PCT = 80;
/** An invitation unopened this long is reminded of, once. */
export const INVITE_AFTER_MS = 3 * DAY;
/** An end date that moves (the website refreshes it) is not a second warning inside this. */
export const AGAIN_AFTER_MS = 5 * DAY;
/** A hold older than this when it is first seen is history, not news. */
const PAUSED_NEWS_MS = 7 * DAY;
/** One pause can change its reason (the allowance ran out, then the trial ended): that is not a second email… */
const SAME_PAUSE_MS = 14 * DAY;

export type NoticeState = {
  createdAt: Date;
  fromWebsite: boolean;
  trialEndsAt: Date | null;
  usedPct: number;
  /** The two allowances, as text: a changed allowance is a new thing to warn about. */
  capsKey: string;
  hold: { reason: HoldReason; since: Date | null } | null;
  /** Someone runs the workspace already. */
  joined: boolean;
  invitation: { id: string; createdAt: Date; expiresAt: Date } | null;
  told: { kind: string; key: string; createdAt: Date }[];
};

/** What an email is due for now. Pure. */
export function dueMemberNotices(s: NoticeState, since: Date | null, now: Date): Due[] {
  const t = now.getTime();
  const has = (kind: NoticeKind, key: string) => s.told.some((x) => x.kind === kind && x.key === key);
  const last = (kind: NoticeKind) => Math.max(0, ...s.told.filter((x) => x.kind === kind).map((x) => x.createdAt.getTime()));

  if (s.hold) {
    const key = pausedKey(s.hold, s.capsKey);
    const old = s.hold.since && (t - s.hold.since.getTime() > PAUSED_NEWS_MS || (since && s.hold.since < since));
    // …unless the workspace was going again in between, which a later warning shows.
    const same = last("paused") > 0 && t - last("paused") < SAME_PAUSE_MS && last("paused") >= Math.max(last("ending"), last("allowance"));
    return old || same || has("paused", key) ? [] : [{ kind: "paused", key }];
  }
  const due: Due[] = [];
  if (s.trialEndsAt) {
    const left = s.trialEndsAt.getTime() - t;
    const warn = (s.fromWebsite ? WARN_DAYS.website : WARN_DAYS.app) * DAY;
    const key = s.trialEndsAt.toISOString().slice(0, 10);
    // Not on its first day: a very short trial is still news to nobody.
    if (left > 0 && left <= warn && t - s.createdAt.getTime() >= DAY && !has("ending", key) && t - last("ending") >= AGAIN_AFTER_MS) due.push({ kind: "ending", key });
    if (s.usedPct >= WARN_PCT && !has("allowance", s.capsKey)) due.push({ kind: "allowance", key: s.capsKey });
  }
  const i = s.invitation;
  // Said on its own only: an email about the end already carries the invitation's link.
  if (!due.length && !s.joined && i && i.expiresAt > now && t - i.createdAt.getTime() >= INVITE_AFTER_MS && !has("invite", i.id)) due.push({ kind: "invite", key: i.id });
  return due;
}

export function pausedKey(hold: { reason: HoldReason; since: Date | null }, capsKey: string): string {
  return `${hold.reason}:${hold.since?.toISOString() ?? capsKey}`;
}

/** When the next email is expected, for the operator's list; null when none is in sight. Pure. */
export function nextNotice(s: NoticeState, now: Date): { kind: NoticeKind; at: Date } | null {
  if (s.hold) return null;
  const next: { kind: NoticeKind; at: Date }[] = [];
  if (s.trialEndsAt) {
    const at = new Date(s.trialEndsAt.getTime() - (s.fromWebsite ? WARN_DAYS.website : WARN_DAYS.app) * DAY);
    if (at > now) next.push({ kind: "ending", at });
  }
  if (!s.joined && s.invitation && !s.told.some((x) => x.kind === "invite" && x.key === s.invitation!.id)) {
    const at = new Date(s.invitation.createdAt.getTime() + INVITE_AFTER_MS);
    if (at > now && at < s.invitation.expiresAt) next.push({ kind: "invite", at });
  }
  return next.sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? null;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export type NoticeMail = {
  workspaceName: string;
  kinds: NoticeKind[];
  fromWebsite: boolean;
  hold: HoldReason | null;
  usedPct: number;
  endsAt: Date | null;
  /** Set while they haven't joined: the invitation's own link and its last day. */
  invitation: { url: string; expiresAt: Date } | null;
  origin: string;
  membershipUrl: string;
  ownKey: boolean;
  fmt: (d: Date) => string;
};

/** The email: what happens, when, what it doesn't touch, and one button. Pure. */
export function renderMemberNotice(o: NoticeMail): { subject: string; html: string; text: string } {
  const name = oneLine(o.workspaceName);
  const by = o.endsAt ? o.fmt(o.endsAt) : "";
  const kept = "Nothing is deleted: articles, posts, ideas and settings are kept as they were.";
  const lines: string[] = [];
  let subject: string, head: string;
  let button = { label: `Open ${PRODUCT}`, url: `${o.origin}/inbox` };
  const member = o.fromWebsite ? { label: "Go to meyousocial.com", url: o.membershipUrl } : { label: "Become a member", url: o.membershipUrl };
  const pay = o.fromWebsite ? "your membership's first payment is in" : "you become a member with this email address";

  if (o.kinds.includes("paused")) {
    subject = head = `${name} is paused`;
    lines.push(holdSentence(o.hold ?? "trial_ended"));
    lines.push(`${kept} While it is paused nobody can open it, nothing is published and no AI runs.`);
    lines.push(o.hold === "membership_lapsed" ? "It opens again as it was when the membership is renewed." : `It opens again as it was once ${pay}.`);
    button = o.hold === "membership_lapsed" ? { label: "Renew the membership", url: o.membershipUrl } : member;
  } else if (o.kinds.includes("ending") || o.kinds.includes("allowance")) {
    const ending = o.kinds.includes("ending");
    subject = head = ending ? `${name}'s free trial ends soon` : `${name} has used ${o.usedPct}% of its free trial's AI`;
    if (ending) lines.push(o.fromWebsite
      ? `If your membership's first payment hasn't arrived by ${by}, the workspace is paused. Once it has, nothing changes.`
      : `The trial ends on ${by}, and the workspace is paused then unless you become a member.`);
    if (o.kinds.includes("allowance")) lines.push(ending
      ? `It has also used ${o.usedPct}% of the trial's AI allowance for writing and pictures. At 100% it is paused sooner.`
      : `The trial comes with an allowance for AI writing and pictures. At 100% the workspace is paused until ${pay}.`);
    lines.push(kept);
    if (!o.ownKey) lines.push("Members' workspaces run on their own AI keys. You can add yours now under Settings → Keys.");
    button = member;
  } else {
    subject = `Reminder: your ${PRODUCT} workspace is ready`;
    head = `${name} is ready for you`;
    lines.push(`Your workspace on ${PRODUCT} is waiting, and nobody has opened it yet.`);
  }
  // Not while it is paused: the link would open nothing, and the button that helps is the membership.
  if (o.invitation && !o.kinds.includes("paused")) {
    lines.push(`You haven't joined it yet. Your invitation works until ${o.fmt(o.invitation.expiresAt)}, and it is yours alone: don't pass it on.`);
    button = { label: "Open your workspace", url: o.invitation.url };
  }
  const why = `Sent to you by ${PRODUCT} because you run this workspace or were invited to. It is about the workspace itself, not a newsletter.`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:640px;margin:0 auto;color:#15181D">
<h1 style="font-size:20px;margin:0 0 12px">${esc(head)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;font-size:14px">${esc(l)}</p>`).join("\n")}
<p style="margin:16px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#15181D;color:#FFFFFF;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">${esc(button.label)}</a></p>
<p style="margin:0;font-size:11px;color:#6B7280">${esc(why)}</p>
</div>`;
  return { subject, html, text: [head, "", ...lines, "", `${button.label}: ${button.url}`, "", why].join("\n") };
}

export const KIND_WORDS: Record<NoticeKind, string> = {
  ending: "the trial ends soon",
  allowance: `${WARN_PCT}% of the AI allowance is used`,
  paused: "the workspace is paused",
  invite: "a reminder to join",
};

type Loaded = { id: string; name: string; state: NoticeState; to: string[]; invitationToken: string | null; membershipUrl: string };

/** One workspace's standing and who would be written to. Null when it isn't one these emails are for. */
async function load(id: string): Promise<Loaded | null> {
  const ws = await db.workspace.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true, name: true, createdAt: true, signupSource: true, trialEndsAt: true, heldAt: true,
      memberships: { where: { role: "ADMIN", status: "active" }, select: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" } },
      membershipGrants: { where: { status: "active", access: "workspace" }, select: { email: true, invitationId: true }, orderBy: { createdAt: "asc" } },
      memberNotices: { select: { kind: true, key: true, createdAt: true } },
    },
  });
  if (!ws || !(ws.trialEndsAt || ws.heldAt || ws.membershipGrants.length)) return null;
  const [trial, hold, policy] = await Promise.all([trialState(id), workspaceHold(id), trialPolicy()]);
  const admins = ws.memberships.map((m) => m.user.email).filter((e) => !!e && !isPlatformOperator(e));
  const grant = ws.membershipGrants.find((g) => g.invitationId);
  const invite = !admins.length && grant?.invitationId ? await db.invitation.findFirst({ where: { id: grant.invitationId, workspaceId: id, acceptedAt: null } }) : null;
  return {
    id, name: ws.name,
    membershipUrl: policy.membershipUrl,
    invitationToken: invite?.token ?? null,
    to: admins.length ? admins : invite && !isPlatformOperator(invite.email) ? [invite.email] : [],
    state: {
      createdAt: ws.createdAt,
      fromWebsite: ws.signupSource === "website" || ws.membershipGrants.length > 0,
      trialEndsAt: ws.trialEndsAt,
      usedPct: trial?.usedPct ?? 0,
      capsKey: `${policy.tokenCap}/${policy.imageCap}`,
      hold: trial?.hold ?? hold,
      joined: admins.length > 0,
      invitation: invite ? { id: invite.id, createdAt: invite.createdAt, expiresAt: invite.expiresAt } : null,
      told: ws.memberNotices,
    },
  };
}

const candidates = () =>
  db.workspace.findMany({
    where: { deletedAt: null, OR: [{ trialEndsAt: { not: null } }, { heldAt: { not: null } }, { membershipGrants: { some: { status: "active", access: "workspace", invitationId: { not: null } } } }] },
    select: { id: true },
  });

/** When the emails were turned on, or null while they are off. */
export async function noticesSince(): Promise<Date | null> {
  const d = new Date(await getSetting(SIGNUP_KEYS.noticesSince).catch(() => ""));
  return Number.isNaN(d.getTime()) ? null : d;
}

export type NoticePreview = { id: string; name: string; to: string[]; due: NoticeKind[]; next: { kind: NoticeKind; at: Date } | null };

/** What the emails would do now, and next — read-only, for Settings → Sign-ups, on or off. */
export async function previewMemberNotices(now = new Date()): Promise<NoticePreview[]> {
  const since = (await noticesSince()) ?? now;
  const out: NoticePreview[] = [];
  for (const { id } of await candidates()) {
    const w = await load(id).catch(() => null);
    if (!w?.to.length) continue;
    // A used-up trial's hold has no date of its own: turning the emails on counts it as before (`turnOnMemberNotices`).
    const due = dueMemberNotices(w.state, since, now).filter((d) => !(d.kind === "paused" && !w.state.hold?.since));
    const next = nextNotice(w.state, now);
    if (due.length || next) out.push({ id, name: w.name, to: w.to, due: due.map((d) => d.kind), next });
  }
  return out;
}

/** Turn them on from `now`: a workspace already paused is written down as old news first. */
export async function turnOnMemberNotices(now = new Date()): Promise<void> {
  for (const { id } of await candidates()) {
    const w = await load(id);
    if (!w?.state.hold) continue;
    await db.memberNotice.createMany({ data: [{ workspaceId: id, kind: "paused", key: pausedKey(w.state.hold, w.state.capsKey), sentTo: "", result: "before" }], skipDuplicates: true });
  }
  await setPlatformSetting(SIGNUP_KEYS.noticesSince, now.toISOString());
}

/** One workspace: send what is due. True when an email went out. */
async function tell(id: string, since: Date, now: Date): Promise<boolean> {
  const w = await load(id);
  if (!w?.to.length) return false;
  const kinds: NoticeKind[] = [];
  // Claimed before the email goes: a second tick or another copy of the app finds the row and sends nothing.
  for (const d of dueMemberNotices(w.state, since, now)) {
    const made = await db.memberNotice.createMany({ data: [{ workspaceId: id, kind: d.kind, key: d.key, sentTo: w.to.join(", "), result: "sending", createdAt: now }], skipDuplicates: true });
    if (made.count) kinds.push(d.kind);
  }
  if (!kinds.length) return false;

  const [tz, origin, ownKey] = await Promise.all([getPostingTimeZone(id), getPublicUrl(), hasOwnKeyFor(id)]);
  const base = origin.replace(/\/+$/, "");
  const mail = renderMemberNotice({
    workspaceName: w.name, kinds, fromWebsite: w.state.fromWebsite, hold: w.state.hold?.reason ?? null, usedPct: w.state.usedPct, endsAt: w.state.trialEndsAt,
    invitation: w.invitationToken && w.state.invitation && w.state.invitation.expiresAt > now ? { url: `${base}/invitations/${w.invitationToken}`, expiresAt: w.state.invitation.expiresAt } : null,
    origin: base, membershipUrl: w.membershipUrl, ownKey, fmt: (d) => formatDay(d, tz),
  });
  let sent = 0;
  for (const to of w.to) {
    try {
      if (!(await emailFor(id).send({ to, ...mail })).mocked) sent++;
    } catch (e) {
      console.error(`[member-notices] ${id} failed:`, e instanceof Error ? e.message : e);
    }
  }
  const result = sent === w.to.length ? "sent" : "undelivered";
  await db.memberNotice.updateMany({ where: { workspaceId: id, kind: { in: kinds }, result: "sending" }, data: { result } });
  await writeAudit({ workspaceId: id, actorId: null, action: sent ? "membership.notice_sent" : "membership.notice_undelivered", entityType: "workspace", entityId: id, meta: { about: kinds.join(", "), people: w.to.length, delivered: sent } }).catch(() => {});
  return sent > 0;
}

/** Every workspace with an email due; nothing at all while they are off. One workspace's trouble never stops the rest. */
export async function sweepMemberNotices(now = new Date()): Promise<{ sent: number }> {
  const since = await noticesSince();
  if (!since) return { sent: 0 };
  let sent = 0;
  for (const { id } of await candidates()) {
    try {
      if (await tell(id, since, now)) sent++;
    } catch (e) {
      console.error(`[member-notices] ${id} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return { sent };
}
