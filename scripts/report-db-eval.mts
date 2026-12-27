// Every report says its numbers to someone with no account (2026-12-27), against a real database.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/report-db-eval.mts   (npm run eval:report-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
// Everything is made up, and nothing leaves this machine: a request to anywhere is counted and refused.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.AUTH_SECRET ??= "made-up-secret-for-a-local-check-0123456789";
let asked = 0;
globalThis.fetch = (async (input: RequestInfo | URL) => { asked++; throw new Error(`unexpected request to ${String(input)}`); }) as typeof fetch;

const { db } = await import("../src/lib/db");
const { STOCK_REPORTS } = await import("../src/lib/report-defs");
const { reportContent, renderReportEmail, renderReportPdf } = await import("../src/lib/report-pdf");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

const ws = await db.workspace.create({ data: { name: "Report check" } });
const empty = await db.workspace.create({ data: { name: "Nothing yet" } });
const other = await db.workspace.create({ data: { name: "Someone else" } });
try {
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Grants", keywords: JSON.stringify(["grant writing"]) } });
  const article = (workspaceId: string, title: string, status: string, days: number | null, motif?: string, topicId?: string) =>
    db.blogPost.create({ data: { workspaceId, title, status, topicId, publishedAt: days == null ? null : ago(days), motifs: JSON.stringify(motif ? [{ key: motif, weight: 100 }] : []) } });
  const a = await article(ws.id, "First article", "published", 5, "visionary", topic.id);
  const b = await article(ws.id, "Second article", "published", 10, undefined, topic.id);
  await article(ws.id, "Long ago", "published", 400, "visionary");
  await article(ws.id, "Waiting", "final_approval", null);
  await article(other.id, "Not ours", "published", 5, "visionary");
  await db.blogSnapshot.createMany({ data: [{ postId: a.id, capturedAt: ago(3), position: 2.5, clicks: 40, impressions: 900 }, { postId: b.id, capturedAt: ago(3), position: 14, clicks: 2, impressions: 100 }] });
  await db.blogIdea.createMany({ data: [
    { workspaceId: ws.id, title: "a", status: "drafted", postId: a.id, createdAt: ago(9) },
    { workspaceId: ws.id, title: "b", status: "drafted", postId: b.id, createdAt: ago(16) },
    { workspaceId: ws.id, title: "c", status: "discovered", topicId: topic.id },
  ] });
  for (const [workspaceId, statuses, days] of [[ws.id, ["posted", "posted", "failed"], 3], [ws.id, ["posted"], 300], [other.id, ["posted"], 3]] as const) {
    for (const status of statuses) await db.socialPost.create({ data: { workspaceId, text: "x", mediaKeys: "[]", status: "draft", createdAt: ago(days), targets: { create: [{ provider: "linkedin", accountId: "1", status }] } } });
  }
  await db.contentAuditItem.createMany({ data: [
    { workspaceId: ws.id, url: "https://example.com/a", title: "Old page", slopScore: 72, recommendation: "rewrite" },
    { workspaceId: ws.id, url: "https://example.com/b", title: "Unscored page", slopScore: null, recommendation: "keep" },
    { workspaceId: ws.id, url: "https://example.com/c", title: "Dealt with", slopScore: 99, recommendation: "retire", status: "actioned" },
  ] });
  await db.auditLog.createMany({ data: [{ workspaceId: ws.id, actorId: null, action: "blog.draft_generated", entityType: "blog_post", entityId: a.id }, { workspaceId: other.id, actorId: null, action: "video.rendered", entityType: "video_render" }] });
  await db.videoRender.createMany({ data: [{ workspaceId: ws.id, title: "New video", prompt: "x", status: "done" }, { workspaceId: ws.id, title: "Old video", prompt: "x", status: "done", createdAt: ago(300) }] });
  // YouTube connected, its stored figures two weeks old: a page that asked for fresh ones would call Google.
  const videos = [{ id: "v1", title: "Grant writing in 5 minutes", views: 90, avgViewPct: null }];
  await db.workspaceSetting.createMany({ data: [
    { workspaceId: ws.id, key: "youtube_oauth:refresh_token", value: "made-up" }, { workspaceId: ws.id, key: "youtube_oauth:channel", value: "chan" },
    { workspaceId: ws.id, key: "youtube:audit:90:chan", value: JSON.stringify({ fetchedAt: ago(14).toISOString(), videos }) },
  ] });

  const all = new Map<string, string>();
  for (const r of STOCK_REPORTS) {
    for (const w of [ws, empty]) {
      const c = (await reportContent(w.id, w.name, r.key))!;
      const text = c.sections.map((s) => [s.title, ...s.lines.map((l) => l.text)].join("\n")).join("\n");
      if (w === ws) all.set(r.key, text);
      check(`${r.key}, ${w.name}: every block is a section with something in it`, c.sections.length === r.blocks.length && c.sections.every((s) => s.lines.length > 0 && s.lines.every((l) => l.text.trim())), c.sections);
      check(`${r.key}, ${w.name}: nothing points into the app`, !/in the app|Connections|Settings|NaN|undefined|\[object/.test(text), text);
    }
  }
  const has = (key: string, ...lines: string[]) => { for (const l of lines) check(`${key}: ${l}`, all.get(key)!.split("\n").includes(l), all.get(key)); };
  has("keywords", "Top 3: 1 article", "Position 11–20: 1 article");
  has("velocity", "Ideas open: 1", "Waiting for final approval: 1", "Published: 3", "Typical time from idea to published: 5.0 days (the median of 2 articles).", "Articles published per week: 0.3");
  has("autopilot", "Pieces written by AI without a person starting them: 1 of a daily limit of 20");
  check("autopilot: only this workspace's activity", /— Drafted a post$/m.test(all.get("autopilot")!) && !all.get("autopilot")!.includes("Rendered a video"), all.get("autopilot"));
  has("motifs", "1 article published with no voice recorded.");
  check("motifs: this period's article only", /: 1 article$/m.test(all.get("motifs")!), all.get("motifs"));
  has("social", "LinkedIn: 2 posted, 0 not sent yet, 1 failed");
  has("audit", "Rewrite: 1 article", "Retire: 0 articles", "Needs the most work: Old page (score 72; higher is worse)", "Articles in review waiting for pictures: 1.");
  has("content", "Grants — articles: 2 of 2 published, 42 clicks; videos: 0 scripts written, 90 views; social posts: 0 of 0 posted, engagement not measured; 1 idea waiting");
  has("content", "Long ago — position not measured — clicks not measured", "Open blockers: 0 unverified citations, 1 article waiting for pictures");
  check("video: this period's renders only", all.get("video")!.includes("New video") && !all.get("video")!.includes("Old video"), all.get("video"));
  check("another workspace's articles are nowhere", ![...all.values()].some((t) => t.includes("Not ours")));

  const c = (await reportContent(ws.id, ws.name, "social"))!;
  const mail = renderReportEmail(c, { origin: "https://example.com", cadence: "weekly" });
  check("the email says it too", mail.html.includes("LinkedIn: 2 posted") && mail.text.includes("LinkedIn: 2 posted"));
  check("the PDF is made", (await renderReportPdf(c)).subarray(0, 5).toString() === "%PDF-");
  check("nothing outside was asked", asked === 0, asked);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, empty.id, other.id] } } });
  await db.auditLog.deleteMany({ where: { workspaceId: { in: [ws.id, empty.id, other.id] } } });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
