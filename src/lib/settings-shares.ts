import { db } from "@/lib/db";
import { getSetting, invalidateSettingsCache, settingsFrom } from "@/lib/settings";
import { writeAudit } from "@/lib/governance";
import { actorIn } from "@/lib/key-shares";
import { SETTINGS_GROUPS, SETTINGS_SHARE, groupOfKey, groupOfRow, heldSentence, settingsGroup, shareRowKey, type SettingsGroupId } from "@/lib/settings-groups";

/**
 * Several workspaces of one company, one set of choices (2026-12-31). The rules:
 *  - Only an ADMIN of BOTH workspaces can start a share; an admin of either side can end it.
 *  - A share is a pointer (a KeyShare row, `settings:<group>`): the other workspace reads the giver's own row each time
 *    (`getSetting`, `houseRules`), so a change reaches it at once and nothing is copied.
 *  - ⚠ While it lasts the giver's choice counts, not the taker's own: unlike a key, a setting always has an own value (the
 *    default). The taker's rows are left as they are and count again the moment the share ends.
 *  - Nothing chains: a workspace that uses another's can't pass it on, and one that shares can't start using another's.
 *  - A giver that is deleted stops counting at once (the taker's own choice is back), and counts again when restored.
 */
const MAX_SHARES = 50;

/** Whose setting this workspace uses, as the sentence a page or an action shows; null when it is its own. */
export async function heldLine(workspaceId: string, key: string): Promise<string | null> {
  const id = groupOfKey(key);
  const from = id ? await settingsFrom(workspaceId, id) : null;
  return from ? heldSentence(settingsGroup(id!)!, from.name) : null;
}

/** Every group this workspace uses from another one, by group. */
export async function groupsHeld(workspaceId: string): Promise<Map<SettingsGroupId, { id: string; name: string; line: string }>> {
  const rows = await db.keyShare.findMany({
    where: { toWorkspaceId: workspaceId, key: { startsWith: SETTINGS_SHARE }, from: { deletedAt: null } },
    select: { key: true, from: { select: { id: true, name: true } } },
  });
  return new Map(rows.flatMap((r) => { const g = groupOfRow(r.key); return g ? [[g.id, { ...r.from, line: heldSentence(g, r.from.name) }] as const] : []; }));
}

export type SettingsShareRow = { id: string; group: SettingsGroupId; name: string; otherId: string; other: string; otherDeleted: boolean; at: Date };

/** Both sides of this workspace's shares, in the groups' own order. */
export async function settingsShares(workspaceId: string): Promise<{ given: SettingsShareRow[]; taken: SettingsShareRow[] }> {
  const rows = await db.keyShare.findMany({
    where: { key: { startsWith: SETTINGS_SHARE }, OR: [{ fromWorkspaceId: workspaceId }, { toWorkspaceId: workspaceId }] },
    orderBy: { createdAt: "asc" },
    select: { id: true, key: true, createdAt: true, fromWorkspaceId: true, from: { select: { id: true, name: true, deletedAt: true } }, to: { select: { id: true, name: true, deletedAt: true } } },
  });
  const row = (r: (typeof rows)[number], o: { id: string; name: string; deletedAt: Date | null }): SettingsShareRow[] => {
    const g = groupOfRow(r.key);
    return g ? [{ id: r.id, group: g.id, name: g.name, otherId: o.id, other: o.name, otherDeleted: Boolean(o.deletedAt), at: r.createdAt }] : [];
  };
  const place = (a: SettingsShareRow, b: SettingsShareRow) => SETTINGS_GROUPS.findIndex((g) => g.id === a.group) - SETTINGS_GROUPS.findIndex((g) => g.id === b.group);
  return {
    given: rows.filter((r) => r.fromWorkspaceId === workspaceId).flatMap((r) => row(r, r.to)).sort(place),
    taken: rows.filter((r) => r.fromWorkspaceId !== workspaceId).flatMap((r) => row(r, r.from)).sort(place),
  };
}

/** What each group says right now in this workspace, in a few words: what somebody would hand on. */
export async function groupWords(workspaceId: string): Promise<Record<SettingsGroupId, string>> {
  const get = (k: string) => getSetting(k, workspaceId).catch(() => "");
  const [{ readMadeWithAi, MADE_WITH_AI_MODES }, { brandCheckOn, rulesFrom }, { houseRules }, hours, { getUtmConfig }, { listCategories }, { IMAGE_STYLES, parseImageStyle }, { FRAME_LAYOUTS, parseFrameLayout }] = await Promise.all([
    import("@/lib/social/platform-options"), import("@/lib/social/brand-check"), import("@/lib/house-rules"), import("@/lib/publish-hours"),
    import("@/lib/social/utm"), import("@/lib/social/categories"), import("@/lib/social/image-styles"), import("@/lib/social/frame"),
  ]);
  const [approval, ai, check, tone, day, hoursRaw, utm, categories, style, frame] = await Promise.all([
    get("social:require_approval"), get("social:made_with_ai"), get("social:brand_check"), houseRules(workspaceId), get("autopilot:publish_day"),
    get("autopilot:publish_hours"), getUtmConfig(workspaceId), listCategories(workspaceId), get("social:image_style"), get("social:frame"),
  ]);
  const n = rulesFrom(tone).length;
  const hasDay = /^[0-6]$/.test(day);
  const styleId = parseImageStyle(style);
  return {
    posts: `${approval === "true" ? "Posts wait for an admin" : "Posts don't wait for approval"}; AI label: ${MADE_WITH_AI_MODES.find((m) => m.value === readMadeWithAi(ai))!.label.toLowerCase()}`,
    rules: `${n === 0 ? "No rules written yet" : n === 1 ? "1 rule" : `${n} rules`}; the check is ${brandCheckOn(check) ? "on" : "off"}`,
    articles: `${hasDay ? `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][Number(day)]}s` : "Any day"}, ${hours.hoursLabel(hours.publishHours(hoursRaw, hasDay))}`,
    links: `Link tagging ${utm.enabled ? "on" : "off"}; ${categories.length} ${categories.length === 1 ? "category" : "categories"}`,
    pictures: `${styleId === "mix" ? "A mix of styles" : IMAGE_STYLES.find((s) => s.id === styleId)?.label ?? styleId}; ${(FRAME_LAYOUTS.find((l) => l.id === parseFrameLayout(frame))?.label ?? "No frame").toLowerCase()}`,
  };
}

export type ShareOutcome = { ok: true; toName: string; shared: string[]; skipped: string[] } | { ok: false; error: string };

/** Share these groups. Every rule is checked here; a group that can't be shared is named, never silently dropped. */
export async function shareSettings(p: { fromWorkspaceId: string; toWorkspaceId: string; groups: string[]; actorId: string }): Promise<ShareOutcome> {
  const groups = SETTINGS_GROUPS.filter((g) => p.groups.includes(g.id));
  if (!groups.length) return { ok: false, error: "Tick at least one group of settings to share." };
  if (p.fromWorkspaceId === p.toWorkspaceId) return { ok: false, error: "Pick a different workspace to share with." };
  const side = (workspaceId: string) => db.membership.findUnique({
    where: { userId_workspaceId: { userId: p.actorId, workspaceId } },
    select: { role: true, status: true, workspace: { select: { name: true, deletedAt: true } } },
  });
  const [giver, taker, rows] = await Promise.all([
    side(p.fromWorkspaceId), side(p.toWorkspaceId),
    db.keyShare.findMany({
      where: { key: { in: groups.map((g) => shareRowKey(g.id)) }, OR: [{ toWorkspaceId: { in: [p.fromWorkspaceId, p.toWorkspaceId] } }, { fromWorkspaceId: { in: [p.fromWorkspaceId, p.toWorkspaceId] } }] },
      select: { key: true, fromWorkspaceId: true, toWorkspaceId: true, from: { select: { name: true } }, to: { select: { name: true } } },
    }),
  ]);
  const admin = (m: typeof giver) => m?.status === "active" && m.role === "ADMIN" && !m.workspace.deletedAt;
  if (!admin(giver)) return { ok: false, error: "Only an admin of this workspace can share its settings." };
  if (!admin(taker)) return { ok: false, error: "You can share settings only with a workspace where you are an admin too." };
  const fromName = giver!.workspace.name;
  const toName = taker!.workspace.name;
  const shared: string[] = [];
  const skipped: string[] = [];
  const ids: string[] = [];
  for (const g of groups) {
    const key = shareRowKey(g.id);
    const mine = rows.filter((r) => r.key === key);
    const borrowed = mine.find((r) => r.toWorkspaceId === p.fromWorkspaceId);
    const has = mine.find((r) => r.toWorkspaceId === p.toWorkspaceId);
    const lends = mine.find((r) => r.fromWorkspaceId === p.toWorkspaceId);
    const no = borrowed ? `${fromName} uses ${borrowed.from.name}'s itself, so share it from there`
      : has ? (has.fromWorkspaceId === p.fromWorkspaceId ? `${toName} uses it already` : `${toName} uses ${has.from.name}'s; stop that there first`)
      : lends ? `${lends.to.name} uses ${toName}'s; stop that first`
      : mine.filter((r) => r.fromWorkspaceId === p.fromWorkspaceId).length >= MAX_SHARES ? `it is shared with ${MAX_SHARES} workspaces already` : null;
    if (no) { skipped.push(`${g.name} (${no})`); continue; }
    try {
      await db.keyShare.create({ data: { key, fromWorkspaceId: p.fromWorkspaceId, toWorkspaceId: p.toWorkspaceId, createdById: p.actorId } });
    } catch { // two admins at once: the first one's stands
      skipped.push(`${g.name} (${toName} was given one a moment ago)`);
      continue;
    }
    shared.push(g.name);
    ids.push(g.id);
  }
  invalidateSettingsCache();
  if (shared.length) {
    // One row a side for one press, however many groups: every admin is emailed about it (lib/security-notices.ts).
    const row = { actorId: p.actorId, entityType: "settings_share", entityId: ids.join(",") };
    await writeAudit({ ...row, workspaceId: p.fromWorkspaceId, action: "settings.shared", meta: { settings: shared.join("; "), withWorkspace: toName, withWorkspaceId: p.toWorkspaceId } });
    await writeAudit({ ...row, workspaceId: p.toWorkspaceId, action: "settings.share_received", meta: { settings: shared.join("; "), fromWorkspace: fromName, fromWorkspaceId: p.fromWorkspaceId } });
  }
  return { ok: true, toName, shared, skipped };
}

/** End one share, from either side. The other workspace's own choices count again at once. */
export async function stopSettingsShare(p: { shareId: string; workspaceId: string; actorId: string }): Promise<{ ok: true; name: string; other: string; side: "giver" | "taker" } | { ok: false; error: string }> {
  const gone = { ok: false as const, error: "That share has already ended." };
  const share = await db.keyShare.findFirst({
    where: { id: p.shareId, key: { startsWith: SETTINGS_SHARE }, OR: [{ fromWorkspaceId: p.workspaceId }, { toWorkspaceId: p.workspaceId }] },
    select: { id: true, key: true, fromWorkspaceId: true, toWorkspaceId: true, from: { select: { name: true } }, to: { select: { name: true } } },
  });
  const g = share && groupOfRow(share.key);
  if (!share || !g || !(await db.keyShare.deleteMany({ where: { id: share.id } })).count) return gone;
  invalidateSettingsCache();
  const side = share.fromWorkspaceId === p.workspaceId ? "giver" as const : "taker" as const;
  const log = async (workspaceId: string, meta: Record<string, string>) =>
    writeAudit({ workspaceId, actorId: workspaceId === p.workspaceId ? p.actorId : await actorIn(workspaceId, p.actorId), action: "settings.share_stopped", entityType: "settings_share", entityId: g.id, meta: { settings: g.name, endedBy: side, ...meta } });
  await log(share.fromWorkspaceId, { direction: "given", withWorkspace: share.to.name, withWorkspaceId: share.toWorkspaceId });
  await log(share.toWorkspaceId, { direction: "taken", fromWorkspace: share.from.name, fromWorkspaceId: share.fromWorkspaceId });
  return { ok: true, name: g.name, other: side === "giver" ? share.to.name : share.from.name, side };
}
