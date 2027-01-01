/** The team's page, against a THROWAWAY database: `DATABASE_URL=… npm run eval:team-page-db`. */
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const { db } = await import("../src/lib/db");
const { NextRequest } = await import("next/server");
const { shareToken, makeApprovalLink } = await import("../src/lib/share-links");
const { TEAM_KIND, TEAM_LEFT_OFF, TEAM_OPEN_DAYS, TEAM_TARGET } = await import("../src/lib/social/team-page");
const { openTeamPage, teamCards, teamLink } = await import("../src/lib/social/team-page-data");
const { openedLinkAction } = await import("../src/app/actions/ask-expert");
const { GET } = await import("../src/app/api/team-media/[token]/[post]/route");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `team-${tag}@example.com`, name: "Ana" } });
const ws = await db.workspace.create({ data: { name: `Team ${tag}` } });
const other = await db.workspace.create({ data: { name: `Team other ${tag}` } });
try {
  const send = (workspaceId: string, text: string, o: { status?: string; leg?: string; keys?: string[]; days?: number; options?: string; legKeys?: string[] } = {}) => db.socialPost.create({
    data: {
      workspaceId, text, status: o.status ?? "posted", publishedAt: o.status === "scheduled" ? null : new Date(Date.now() - (o.days ?? 1) * 86_400_000), mediaKeys: o.keys ? JSON.stringify(o.keys) : "[]",
      targets: { create: [{ provider: "linkedin", accountId: "a", status: o.leg ?? "posted", platformPostUrl: "https://www.linkedin.com/feed/update/1", options: o.options ?? null, mediaKeys: o.legKeys ? JSON.stringify(o.legKeys) : null }] },
    },
  });
  const pic = await send(ws.id, "With a picture.", { keys: [`clip-${tag}.mp4`, `pic-${tag}.png`] });
  await db.storedObject.create({ data: { workspaceId: ws.id, key: `pic-${tag}.png`, contentType: "image/png", altText: "Two people at a desk" } });
  const plain = await send(ws.id, "Without one.", { days: 2 });
  const poll = await send(ws.id, "A poll.", { days: 3, keys: ["unused.png"] });
  await send(ws.id, "Not out yet.", { status: "scheduled", leg: "pending" });
  await send(ws.id, "Too old.", { days: 40 });
  const theirs = await send(other.id, "Another company's.");

  const first = await teamCards(ws.id);
  check("what went out lately, newest first", first.on.map((p) => p.id).join() === [pic.id, plain.id, poll.id].join(), first.on.map((p) => p.words));
  check("the first picture, not the video, with its words", first.on[0].picture === `pic-${tag}.png` && first.on[0].pictureWords === "Two people at a desk", first.on[0]);

  const mixed = await db.socialPost.create({ data: { workspaceId: ws.id, text: "Mixed.", status: "partial", publishedAt: new Date(Date.now() - 3600_000), mediaKeys: JSON.stringify(["failed-base.png"]), targets: { create: [
    { provider: "facebook", accountId: "b", status: "failed" },
    { provider: "instagram", accountId: "c", status: "posted", subFormat: "story", platformPostUrl: "https://www.instagram.com/s/1", mediaKeys: JSON.stringify(["story.png"]) },
    { provider: "linkedin", accountId: "a", status: "posted", platformPostUrl: "https://www.linkedin.com/feed/update/2", mediaKeys: JSON.stringify(["own.png"]) },
  ] } } });
  check("⚠ only a picture a listed part carried", (await teamCards(ws.id)).on.find((p) => p.id === mixed.id)?.picture === "own.png");
  const old = await send(ws.id, "Once a month.", { days: 45 });
  await send(ws.id, "Once a month.", { days: 4 });
  await db.workspaceSetting.create({ data: { workspaceId: ws.id, key: TEAM_LEFT_OFF, value: JSON.stringify([old.id]) } });
  const monthly = await teamCards(ws.id);
  check("⚠ the repeat of an old one left off stays off, and the old one can be put back", !monthly.on.some((p) => p.words === "Once a month.") && monthly.off.map((p) => p.id).join() === old.id);
  await db.socialPost.delete({ where: { id: mixed.id } });
  await db.socialPost.deleteMany({ where: { workspaceId: ws.id, text: "Once a month." } });
  await db.workspaceSetting.deleteMany({ where: { workspaceId: ws.id, key: TEAM_LEFT_OFF } });

  check("no link yet", (await teamLink(ws.id)) === null);
  const make = () => makeApprovalLink({ workspaceId: ws.id, kind: TEAM_KIND, targetKey: TEAM_TARGET, label: null, days: TEAM_OPEN_DAYS, userId: user.id });
  const one = await make();
  const t1 = shareToken(one.id);
  check("it opens this workspace's page", (await openTeamPage(t1))?.workspaceId === ws.id && one.expiresAt.getFullYear() > 2100);
  await openedLinkAction(t1);
  check("an opening is counted", (await teamLink(ws.id))?.views === 1);
  const two = await make();
  check("a new link ends the old one", (await openTeamPage(t1)) === null && (await openTeamPage(shareToken(two.id))) !== null && (await teamLink(ws.id))?.id === two.id);
  check("a made-up one opens nothing", (await openTeamPage(`${two.id}.nonsense`)) === null);
  const report = await db.shareLink.create({ data: { workspaceId: ws.id, kind: "report", targetKey: "x", expiresAt: new Date(Date.now() + 86_400_000) } });
  check("another kind of link doesn't open it", (await openTeamPage(shareToken(report.id))) === null);

  const t2 = shareToken(two.id);
  const media = (token: string, post: string) => GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ token, post }) });
  check("a post without a picture serves none", (await media(t2, plain.id)).status === 404);
  check("nor does another company's", (await media(t2, theirs.id)).status === 404);
  check("nor an old link", (await media(t1, pic.id)).status === 404);

  await db.workspaceSetting.create({ data: { workspaceId: ws.id, key: TEAM_LEFT_OFF, value: JSON.stringify([plain.id, theirs.id]) } });
  const then = await teamCards(ws.id);
  check("left off goes to its own list, and only this workspace's", then.on.map((p) => p.id).join() === [pic.id, poll.id].join() && then.off.map((p) => p.id).join() === plain.id);
  await db.workspace.update({ where: { id: ws.id }, data: { deletedAt: new Date() } });
  check("a deleted workspace's page doesn't open", (await openTeamPage(t2)) === null);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(bad ? `${bad} of ${n} failed` : `team page (db): ${n} checks passed`);
process.exit(bad ? 1 : 0);
