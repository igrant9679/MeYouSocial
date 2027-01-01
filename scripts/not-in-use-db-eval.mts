/** Not in use yet, against a THROWAWAY database: `DATABASE_URL=… npm run eval:not-in-use-db`. Nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]) delete process.env[k];
let asked = 0;
globalThis.fetch = (async () => { asked++; return new Response("nobody is asked here", { status: 503 }); }) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { inUseFacts, unusedList } = await import("../src/lib/not-in-use-data");
const { unusedKey } = await import("../src/lib/not-in-use");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: "Acme Works" } });
const other = await db.workspace.create({ data: { name: `Lender ${Date.now()}` } });
const user = await db.user.create({ data: { email: `unused-${Date.now()}@example.com`, name: "Ann" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
const facts = () => inUseFacts(ws.id, user.id);
const ids = async (role: "ADMIN" | "EDITOR" = "ADMIN") => (await unusedList(ws.id, { id: user.id, role })).rows.map((r) => r.id).join(" ");
const day = 86_400_000;
const post = (ago: number, d: { text?: string; source?: string; likes?: number; comment?: string } = {}) => db.socialPost.create({
  data: {
    workspaceId: ws.id, text: d.text ?? "A short post.", status: "posted", source: d.source ?? "engine", publishedAt: new Date(Date.now() - ago * day),
    targets: { create: { provider: "linkedin", accountId: "a1", accountName: "Acme", status: "posted", postedAt: new Date(Date.now() - ago * day), firstComment: d.comment, ...(d.likes == null ? {} : { snapshots: { create: { capturedAt: new Date(new Date().toISOString().slice(0, 10)), likes: d.likes } } }) } },
  },
});
try {
  check("an empty workspace is asked only for what needs nothing else", (await ids()) === "facts rules alerts", await ids());
  await set("social:frame_website", "acme.example");
  await set("social:autogen", "true");
  await post(1); await post(2, { text: "Read it: https://acme.example/a" }); await post(3, { comment: "More: https://acme.example/b" }); await post(4, { source: "composer" }); await post(40);
  const f = await facts();
  check("posts of the last 30 days, and the engine's own without a link", f.sent === 4 && f.noLink === 1, f);
  check("the site without www", f.site === "acme.example", f.site);

  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "a1", platform: "linkedin", status: "connected" } });
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "b1", platform: "facebook", status: "connected", sharedFromId: other.id } });
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "c1", platform: "instagram", status: "disconnected" } });
  check("only networks the engine may write for: not a borrowed account nobody ticked, not a disconnected one", (await facts()).longNetworks.join() === "LinkedIn", (await facts()).longNetworks);

  const ch = await db.channel.create({ data: { workspaceId: ws.id, name: "Acme TV" } });
  for (let i = 0; i < 3; i++) {
    await db.blogIdea.create({ data: { workspaceId: ws.id, title: `Article ${i}`, status: "discovered" } });
    await db.socialIdea.create({ data: { workspaceId: ws.id, hook: `Post ${i}`, status: "discovered" } });
    await db.idea.create({ data: { channelId: ch.id, title: `Video ${i}`, status: "new" } });
  }
  await db.blogIdea.create({ data: { workspaceId: ws.id, title: "Decided", status: "approved" } });
  const { waitingIdeas } = await import("../src/lib/idea-sort-run");
  check("as many ideas as the page it opens shows", (await facts()).ideas === 9 && (await waitingIdeas(ws.id)).length === 9, (await facts()).ideas);

  await set("api_key:google", "eval-only-not-a-google-key");
  for (let i = 0; i < 12; i++) await post(20, { likes: i > 9 ? 50 : 1 });
  check("an assistant with a key, and the two best posts", (await facts()).assistants.join() === "Gemini" && (await facts()).best === 2, await facts());
  check("the whole list, in order", (await ids()) === "facts stories rules leads alerts sort website answers team longer evergreen", await ids());

  await db.workspace.update({ where: { id: ws.id }, data: { trialEndsAt: new Date(Date.now() + 9 * day) } });
  check("⚠ on a free trial nobody is sent to a page that refuses", !(await ids()).includes("answers"), await ids());
  await db.workspace.update({ where: { id: ws.id }, data: { trialEndsAt: null } });
  await db.zernioAccount.updateMany({ where: { workspaceId: ws.id, platform: "linkedin" }, data: { platform: "instagram" } });
  check("only on Instagram: no link could stand there", !(await ids()).includes("leads"), await ids());
  await db.zernioAccount.updateMany({ where: { workspaceId: ws.id, accountId: "a1" }, data: { platform: "linkedin" } });
  await set("social:brand_check", "off");
  check("the check is off: read", (await facts()).checked === false);

  // ── In use, or switched off again: gone ──
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "feature", title: "Not a difference" } });
  check("a feature isn't a figure of theirs", (await ids()).startsWith("facts"));
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "Open since 1990" } });
  await db.brandKit.create({ data: { workspaceId: ws.id, toneGuardrails: "Never promise a date." } });
  await set("social:lead_to", JSON.stringify({ on: false, x: false, page: null, topics: {} }));
  // A customer was asked and taken off the list again: decided.
  await db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "entity.deleted", entityType: "customerStory", entityId: "s1", meta: "{}" } });
  // Ticked and unticked again: no row is left, only its history.
  await db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "setting.changed", entityType: "Setting", entityId: "social:fuller_on", meta: JSON.stringify({ from: "linkedin", to: null }) } });
  await db.alertDevice.create({ data: { userId: user.id, endpoint: `https://fcm.googleapis.com/${ws.id}`, p256dh: "x", auth: "y", name: "Chrome on Windows" } });
  await db.workspaceSetting.create({ data: { workspaceId: ws.id, key: "ideas:sorted", value: "{}" } });
  await db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "social.site_read", entityType: "workspace", entityId: ws.id, meta: "{}" } });
  await db.aiAnswer.create({ data: { workspaceId: ws.id, round: new Date(), question: "Who?", assistant: "google", answer: "Acme" } });
  check("used or decided, they are gone: an off that was chosen counts", (await ids()) === "team evergreen", await ids());
  await db.shareLink.create({ data: { workspaceId: ws.id, kind: "team-page", targetKey: "team", expiresAt: new Date(Date.now() + day), revokedAt: new Date() } });
  check("a team link made and turned off again was decided too", (await ids()) === "evergreen", await ids());
  await db.alertDevice.updateMany({ where: { userId: user.id }, data: { stoppedAt: new Date() } });
  check("a device that stopped no longer counts", (await ids("EDITOR")) === "alerts evergreen", await ids("EDITOR"));

  const off = (action: string, entityType: string) => db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action, entityType, entityId: "x", meta: "{}" } });
  const had = await facts();
  const offs = [await off("social.evergreen_off", "social_post"), await off("entity.deleted", "reportSchedule")];
  const has = await facts();
  check("recycling stopped and a schedule deleted were decided too", !had.evergreen && has.evergreen && had.reports === 0 && has.reports === 1, [had, has]);
  await db.auditLog.deleteMany({ where: { id: { in: offs.map((o) => o.id) } } });

  // ── Put away: this person, this workspace ──
  await db.elsieDismissal.create({ data: { workspaceId: ws.id, userId: user.id, key: unusedKey("evergreen") } });
  const mine = await unusedList(ws.id, { id: user.id, role: "ADMIN" });
  check("put away by this person, and counted", mine.rows.map((r) => r.id).join() === "alerts" && mine.hidden === 1, mine);
  check("still there for a colleague", (await unusedList(ws.id, { id: "somebody-else", role: "ADMIN" })).rows.some((r) => r.id === "evergreen"));
  const { restoreElsieSuggestions } = await import("../src/lib/elsie/suggestions");
  await restoreElsieSuggestions(ws.id, user.id);
  check("Elsie's Show them again leaves it put away", (await unusedList(ws.id, { id: user.id, role: "ADMIN" })).hidden === 1);
  check("nobody outside was asked", asked === 0, asked);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} failed, ${n - bad} passed` : `not-in-use (database): ${n} checks passed`);
process.exit(bad ? 1 : 0);
