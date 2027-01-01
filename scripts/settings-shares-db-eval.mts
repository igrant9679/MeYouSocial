// One workspace uses another one's settings, against a real database (2026-12-31): who may start and end it, that the
// giver's choice counts everywhere while it lasts, and that the taker's own come back untouched.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/settings-shares-db-eval.mts   (npm run eval:settings-shares-db)
//
// ⚠ It writes and deletes its own workspaces and people — never point it at production. It refuses a URL that isn't localhost.
import { randomBytes } from "node:crypto";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.AUTH_SECRET ??= randomBytes(32).toString("base64");
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.AUTOPILOT = "off";

const { db } = await import("../src/lib/db");
const S = await import("../src/lib/settings");
const G = await import("../src/lib/settings-groups");
const { shareSettings, stopSettingsShare, settingsShares, groupsHeld, heldLine, groupWords } = await import("../src/lib/settings-shares");
const { houseRules, workspacesWithRules } = await import("../src/lib/house-rules");
const { brandRulesFor } = await import("../src/lib/social/brand-hold");
const { brandContextBlock, getBrandKit } = await import("../src/lib/motifs");
const { addCategory, listCategories } = await import("../src/lib/social/categories");
const { getUtmConfig } = await import("../src/lib/social/utm");
const { sharesGiven, sharesTaken, stopShare } = await import("../src/lib/key-shares");
const { copyFromTemplate } = await import("../src/lib/workspace-template");
const { MADE_WITH_AI_KEY } = await import("../src/lib/social/platform-options");
const { BRAND_CHECK_KEY } = await import("../src/lib/social/brand-check");
const { PUBLISH_HOURS_KEY } = await import("../src/lib/publish-hours");
const { IMAGE_STYLE_KEY } = await import("../src/lib/social/image-styles");
const { FRAME_KEY, FRAME_ICONS_KEY } = await import("../src/lib/social/frame");
const { securityTitle } = await import("../src/lib/security-notices");

let pass = 0;
const failed: string[] = [];
const check = (name: string, ok: boolean, seen?: unknown) => { if (ok) pass++; else { failed.push(name); console.log(`  ✗ ${name}${seen === undefined ? "" : `\n      ${JSON.stringify(seen)?.slice(0, 300)}`}`); } };

const tag = randomBytes(4).toString("hex");
const madeWs: string[] = [], madeUsers: string[] = [];
const ws = async (name: string) => { const w = await db.workspace.create({ data: { name: `${name} ${tag}` } }); madeWs.push(w.id); return w; };
const person = async (name: string, roles: [string, "ADMIN" | "EDITOR"][]) => {
  const u = await db.user.create({ data: { email: `${name}-${tag}@example.test`, name } });
  madeUsers.push(u.id);
  for (const [workspaceId, role] of roles) await db.membership.create({ data: { userId: u.id, workspaceId, role, status: "active" } });
  return u;
};
const get = (key: string, id: string) => S.getSetting(key, id);
const all = G.SETTINGS_GROUPS.map((g) => g.id);

try {
  // ── The list ───────────────────────────────────────────────────────────────
  const keys = G.SETTINGS_GROUPS.flatMap((g) => g.keys);
  check("no setting is in two groups", new Set(keys).size === keys.length);
  check("the keys are the app's own", [MADE_WITH_AI_KEY, BRAND_CHECK_KEY, PUBLISH_HOURS_KEY, IMAGE_STYLE_KEY, FRAME_KEY, FRAME_ICONS_KEY].every((k) => G.groupOfKey(k)));
  check("no key, connection or pace is ever shared", !keys.some((k) => /^(api_key|zernio|wordpress|email|gsc|ga4|slack|notices|autonomy|ai):|timezone|weekly|autogen|autoqueue/.test(k)) && !keys.some((k) => S.SHAREABLE_KEYS.has(k) || S.WORKSPACE_ONLY_KEYS.has(k) || S.PLATFORM_MANAGED_KEYS.has(k)), keys);

  const { readdirSync, readFileSync } = await import("node:fs");
  const direct = (readdirSync("src", { recursive: true }) as string[]).map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.tsx?$/.test(f) && f !== "lib/house-rules.ts" && /select: \{[^}]*toneGuardrails: true|(kit|row)\??\.toneGuardrails/.test(readFileSync(`src/${f}`, "utf8")));
  check("the Tone guardrails are read in one place", direct.length === 0, direct);

  const parent = await ws("Parent"), product = await ws("Product"), third = await ws("Third"), outside = await ws("Outside");
  const boss = await person("boss", [[parent.id, "ADMIN"], [product.id, "ADMIN"], [third.id, "ADMIN"]]);
  const half = await person("half", [[parent.id, "ADMIN"], [product.id, "EDITOR"]]);
  await S.setWorkspaceSetting(parent.id, "social:require_approval", "true");
  await S.setWorkspaceSetting(parent.id, "autopilot:publish_day", "3");
  await S.setWorkspaceSetting(parent.id, "social:utm_enabled", "true");
  await S.setWorkspaceSetting(parent.id, "social:utm_campaign", "group");
  await S.setWorkspaceSetting(parent.id, IMAGE_STYLE_KEY, "illustration");
  await db.brandKit.create({ data: { workspaceId: parent.id, toneGuardrails: "Never say cheap.\nBritish spelling.", primaryColor: "#112233" } });
  await S.setWorkspaceSetting(product.id, "autopilot:publish_day", "1");
  await S.setWorkspaceSetting(product.id, PUBLISH_HOURS_KEY, "9-12");
  await S.setWorkspaceSetting(product.id, "social:utm_campaign", "product");
  await db.brandKit.create({ data: { workspaceId: product.id, toneGuardrails: "No emojis.", primaryColor: "#445566" } });

  // ── Who may ────────────────────────────────────────────────────────────────
  const refused = async (p: Parameters<typeof shareSettings>[0]) => { const r = await shareSettings(p); return r.ok ? null : r.error; };
  check("an editor there can't be given it", Boolean(await refused({ fromWorkspaceId: parent.id, toWorkspaceId: product.id, groups: all, actorId: half.id })));
  check("an editor there can't give it", Boolean(await refused({ fromWorkspaceId: product.id, toWorkspaceId: parent.id, groups: all, actorId: half.id })));
  check("a stranger's workspace is refused", Boolean(await refused({ fromWorkspaceId: parent.id, toWorkspaceId: outside.id, groups: all, actorId: boss.id })));
  check("nothing ticked is said", /Tick/.test((await refused({ fromWorkspaceId: parent.id, toWorkspaceId: product.id, groups: ["api_key:google", "nonsense"], actorId: boss.id })) ?? ""));
  check("itself is refused", Boolean(await refused({ fromWorkspaceId: parent.id, toWorkspaceId: parent.id, groups: all, actorId: boss.id })));
  check("none of it wrote a share", (await db.keyShare.count({ where: { fromWorkspaceId: { in: madeWs } } })) === 0);

  // ── While it lasts ─────────────────────────────────────────────────────────
  check("read once before, so the cache is warm", (await get("autopilot:publish_day", product.id)) === "1");
  const first = await shareSettings({ fromWorkspaceId: parent.id, toWorkspaceId: product.id, groups: all, actorId: boss.id });
  check("an admin of both shares all five", first.ok && first.shared.length === 5 && !first.skipped.length, first);
  check("the giver's approval rule counts", (await get("social:require_approval", product.id)) === "true");
  check("the giver's day counts, over the own one", (await get("autopilot:publish_day", product.id)) === "3");
  check("what the giver never set is its default, not the own value", (await get(PUBLISH_HOURS_KEY, product.id)) === "");
  check("link tags come along", (await getUtmConfig(product.id)).campaign === "group" && (await getUtmConfig(product.id)).enabled);
  check("the picture style comes along", (await get(IMAGE_STYLE_KEY, product.id)) === "illustration");
  check("a setting in no group stays its own", (await (async () => { await S.setWorkspaceSetting(product.id, "autopilot:weekly_articles", "2"); await S.setWorkspaceSetting(parent.id, "autopilot:weekly_articles", "9"); return get("autopilot:weekly_articles", product.id); })()) === "2");
  await S.setWorkspaceSetting(parent.id, "autopilot:publish_day", "4");
  check("a change reaches it at once", (await get("autopilot:publish_day", product.id)) === "4");

  check("the writing rules are the giver's", (await houseRules(product.id))?.startsWith("Never say cheap") === true);
  check("the check reads them", (await brandRulesFor(product.id)).length === 2);
  check("the writer is told them, not its own", await (async () => { const t = (await brandContextBlock(product.id)) ?? ""; return t.includes("Never say cheap") && !t.includes("No emojis"); })());
  check("its colours stay its own", (await getBrandKit(product.id)).primaryColor === "#445566" && (await getBrandKit(product.id)).toneGuardrails!.includes("British"));
  check("both are read by the minute pass, once each", await (async () => { const w = (await workspacesWithRules()).filter((id) => madeWs.includes(id)); return w.length === 2 && w.includes(parent.id) && w.includes(product.id); })());

  // ── Nothing is written under it ────────────────────────────────────────────
  check("the page says whose it is", /Parent/.test((await heldLine(product.id, "social:require_approval")) ?? "") && (await heldLine(product.id, "autopilot:weekly_articles")) === null && (await heldLine(parent.id, "social:require_approval")) === null);
  check("a write here fails loudly", await S.setWorkspaceSetting(product.id, "autopilot:publish_day", "5").then(() => false, (e: Error) => /Parent/.test(e.message)));
  check("a new category files the post and leaves the list", (await addCategory(product.id, "Launches")) === "Launches" && !(await listCategories(product.id)).includes("Launches") && !(await listCategories(parent.id)).includes("Launches"));
  check("five are held, each naming the giver", (await groupsHeld(product.id)).size === 5 && [...(await groupsHeld(product.id)).values()].every((h) => h.id === parent.id));
  check("what it says now is what counts now", /Thursdays/.test((await groupWords(product.id)).articles) && /2 rules/.test((await groupWords(product.id)).rules) && /wait for an admin/.test((await groupWords(product.id)).posts), await groupWords(product.id));
  check("the list fills both sides", (await settingsShares(parent.id)).given.length === 5 && (await settingsShares(product.id)).taken.length === 5 && (await settingsShares(product.id)).given.length === 0);

  // ── No chains, no second giver ─────────────────────────────────────────────
  const on = await shareSettings({ fromWorkspaceId: product.id, toWorkspaceId: third.id, groups: ["posts"], actorId: boss.id });
  check("what it uses can't be passed on", on.ok && !on.shared.length && /share it from there/.test(on.skipped[0]), on);
  const back = await shareSettings({ fromWorkspaceId: third.id, toWorkspaceId: parent.id, groups: ["posts"], actorId: boss.id });
  check("one that shares can't start using another's", back.ok && !back.shared.length && /stop that first/.test(back.skipped[0]), back);
  const second = await shareSettings({ fromWorkspaceId: third.id, toWorkspaceId: product.id, groups: ["posts"], actorId: boss.id });
  check("a second giver is refused", second.ok && !second.shared.length && /stop that there first/.test(second.skipped[0]), second);
  const again = await shareSettings({ fromWorkspaceId: parent.id, toWorkspaceId: product.id, groups: ["posts"], actorId: boss.id });
  check("the same one twice is said", again.ok && /already/.test(again.skipped[0]), again);

  // ── Kept apart from keys ───────────────────────────────────────────────────
  await db.keyShare.create({ data: { key: "api_key:tavily", fromWorkspaceId: parent.id, toWorkspaceId: product.id } });
  check("the Keys page lists only keys", (await sharesGiven(parent.id)).length === 1 && (await sharesTaken(product.id)).length === 1);
  const row = (await settingsShares(product.id)).taken.find((t) => t.group === "articles")!;
  check("a settings share can't be ended as a key", !(await stopShare({ shareId: row.id, workspaceId: product.id, actorId: boss.id })).ok);
  const keyRow = await db.keyShare.findFirstOrThrow({ where: { key: "api_key:tavily", toWorkspaceId: product.id } });
  check("nor a key as settings", !(await stopSettingsShare({ shareId: keyRow.id, workspaceId: product.id, actorId: boss.id })).ok);

  // ── A new workspace made from one that uses another's ──────────────────────
  const fresh = await ws("Fresh");
  await copyFromTemplate(product.id, fresh.id, ["dials"]);
  check("a copy takes what counts there", (await get("autopilot:publish_day", fresh.id)) === "4" && (await get(PUBLISH_HOURS_KEY, fresh.id)) === "" && (await get("autopilot:weekly_articles", fresh.id)) === "2");

  // ── The end ────────────────────────────────────────────────────────────────
  check("a third workspace can't end it", !(await stopSettingsShare({ shareId: row.id, workspaceId: third.id, actorId: boss.id })).ok);
  const ended = await stopSettingsShare({ shareId: row.id, workspaceId: product.id, actorId: boss.id });
  check("the taker ends it", ended.ok && ended.side === "taker", ended);
  check("its own day and hours are back as they were", (await get("autopilot:publish_day", product.id)) === "1" && (await get(PUBLISH_HOURS_KEY, product.id)) === "9-12");
  check("the other groups go on", (await get("social:require_approval", product.id)) === "true");
  check("ended twice is said", !(await stopSettingsShare({ shareId: row.id, workspaceId: product.id, actorId: boss.id })).ok);

  await db.workspace.update({ where: { id: parent.id }, data: { deletedAt: new Date() } });
  S.invalidateSettingsCache();
  check("a deleted giver stops counting", (await get("social:require_approval", product.id)) === "" && (await houseRules(product.id)) === "No emojis." && (await groupsHeld(product.id)).size === 0);
  check("and its own can be changed meanwhile", await S.setWorkspaceSetting(product.id, "social:require_approval", "false").then(() => true, () => false));
  await db.workspace.update({ where: { id: parent.id }, data: { deletedAt: null } });
  S.invalidateSettingsCache();
  check("restored, it counts again", (await get("social:require_approval", product.id)) === "true");

  const rules = (await settingsShares(parent.id)).given.find((g) => g.group === "rules")!;
  const gaveUp = await stopSettingsShare({ shareId: rules.id, workspaceId: parent.id, actorId: boss.id });
  check("the giver ends it too", gaveUp.ok && gaveUp.side === "giver" && (await houseRules(product.id)) === "No emojis.");

  // ── The log ────────────────────────────────────────────────────────────────
  const logs = await db.auditLog.findMany({ where: { workspaceId: { in: [parent.id, product.id] }, action: { startsWith: "settings.share" } }, select: { workspaceId: true, action: true, entityId: true, meta: true } });
  check("both logs say what started and ended, once a press", logs.filter((l) => l.action === "settings.shared" && l.workspaceId === parent.id).length === 1 && logs.filter((l) => l.action === "settings.share_received" && l.workspaceId === product.id).length === 1 && logs.filter((l) => l.action === "settings.share_stopped").length === 4, logs.length);
  check("every one of them has words for the admins", logs.every((l) => { const t = securityTitle(l.action, l.entityId, l.meta as unknown as Record<string, unknown>); return Boolean(t) && !/undefined/.test(t!); }));
} finally {
  await db.keyShare.deleteMany({ where: { OR: [{ fromWorkspaceId: { in: madeWs } }, { toWorkspaceId: { in: madeWs } }] } }).catch(() => undefined);
  await db.workspace.deleteMany({ where: { id: { in: madeWs } } }).catch((e) => console.log("clean-up:", e));
  await db.user.deleteMany({ where: { id: { in: madeUsers } } }).catch(() => undefined);
  await db.$disconnect();
}
console.log(failed.length ? `\n${failed.length} failed, ${pass} passed` : `settings shares (database): ${pass} checks passed`);
process.exit(failed.length ? 1 : 0);
