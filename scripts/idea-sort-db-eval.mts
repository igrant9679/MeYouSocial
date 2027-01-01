/** All the waiting ideas in one look, against a THROWAWAY database: `DATABASE_URL=… npm run eval:idea-sort-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let aiDown = false, asked = "", calls = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  calls++;
  if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  const user = (JSON.parse(raw) as { messages: { content: string | { text: string }[] }[] }).messages[0].content;
  asked = typeof user === "string" ? user : user.map((c) => c.text).join("");
  const ideas = [...asked.slice(asked.indexOf("The ideas waiting.")).matchAll(/^(\d+)\. \([^)]*\) (.*)$/gm)].map(([, n, t]) =>
    /^Yes/.test(t) ? { n: +n, say: "yes", why: "It fits your topic." }
    : /^Off/.test(t) ? { n: +n, say: "no", because: "off_brand", why: "You sell grants software." }
    : /^Past/.test(t) ? { n: +n, say: "no", because: "past", why: "That day is over." }
    : /^Same/.test(t) ? { n: +n, say: "no", because: "duplicate", of: "E1", why: "You have this article." }
    : /^Skip/.test(t) ? {} : { n: +n, say: "ask", why: "Do you offer this?" });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify({ ideas }) }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { decideSorted, sortedOf, sortIdeas, undoSorted, waitingIdeas } = await import("../src/lib/idea-sort-run");
const { lineUp, startsAs } = await import("../src/lib/idea-sort");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `sort-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Sort ${tag}`, memberships: { create: [{ userId: user.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Sort other ${tag}` } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-eval-only-0123456789abcdef"); invalidateSettingsCache();
  const channel = await db.channel.create({ data: { workspaceId: ws.id, name: "Ch", nicheDescription: "Grants on film" } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "The article that exists", status: "published" } });
  const article = (title: string, o: object = {}) => db.blogIdea.create({ data: { workspaceId: ws.id, title, ...o } });
  const yes = await article("Yes grants for small towns"), off = await article("Off cooking with cast iron"), same = await article("Same thing again entirely");
  const skip = await article("Skip this one quietly"), blank = await article("Yes how [Industry Leader] does it");
  const video = await db.idea.create({ data: { channelId: channel.id, title: "Past a webinar from last May", status: "new" } });
  const yesVideo = await db.idea.create({ data: { channelId: channel.id, title: "Yes a tour of the review screen", status: "new" } });
  const post = await db.socialIdea.create({ data: { workspaceId: ws.id, hook: "Yes one tip for reviewers", source: "manual" } });
  const postOff = await db.socialIdea.create({ data: { workspaceId: ws.id, hook: "Off holiday recipes", source: "manual" } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "An article that was retired", status: "published", retiredAt: new Date() } });
  const live = await db.blogPost.findFirstOrThrow({ where: { workspaceId: ws.id, title: "The article that exists" } });
  const refresh = await article("Same as the article that exists, refreshed", { source: "refresh", postId: live.id, refreshPostId: live.id });
  const maybe = await article("Perhaps a free trial offer");
  const theirs = await db.blogIdea.create({ data: { workspaceId: other.id, title: "Yes of another workspace" } });
  await article("Yes approved long ago already", { status: "approved" });

  const r = await sortIdeas(ws.id, user.id);
  check("one call reads every waiting idea", r.ok && calls === 1 && r.read === 10 && r.yes === 3 && r.no === 4 && r.ask === 3 && r.more === 1, r);
  check("it is told what exists, and never another workspace's", /E1\. Article: The article that exists/.test(asked) && /Approved article idea: Yes approved long ago/.test(asked) && !/another workspace/.test(asked) && /Grants on film/.test(asked) && !/was retired/.test(asked) && /\(update of an article that exists\) Same as/.test(asked), asked.slice(0, 900));
  check("nothing is decided by reading", (await waitingIdeas(ws.id)).length === 11);
  const line = lineUp(await waitingIdeas(ws.id), await sortedOf(ws.id));
  check("⚠ a title with a blank is the person's call", line.ask.some((x) => x.key === `article:${blank.id}`));
  check("the one it forgot is still to read", line.unread.length === 1 && line.unread[0].key === `article:${skip.id}`);
  await sortIdeas(ws.id, user.id);
  check("a second press reads only that one", /Skip this one/.test(asked) && !/Off cooking/.test(asked.slice(asked.indexOf("The ideas waiting."))));
  check("and is told what was suggested before, not what was turned down", /Idea suggested earlier: Yes grants for small towns/.test(asked) && !/earlier: Off cooking/.test(asked));

  // Somebody else decided one meanwhile.
  await db.blogIdea.update({ where: { id: same.id }, data: { status: "approved" } });
  const d = await decideSorted(ws.id, user.id, new Map([
    [`article:${yes.id}`, "approve"], [`social:${post.id}`, "approve"], [`video:${yesVideo.id}`, "leave"], [`article:${off.id}`, "reject"], [`social:${postOff.id}`, "reject"],
    [`video:${video.id}`, "reject"], [`article:${same.id}`, "reject"], [`article:${theirs.id}`, "approve"], [`article:${refresh.id}`, "approve"], [`article:${maybe.id}`, "leave"],
  ] as const));
  check("it does what was chosen", d.yes === 3 && d.no === 3 && d.left === 2 && d.missed === 2, d);
  const a = (id: string) => db.blogIdea.findUniqueOrThrow({ where: { id } });
  check("⚠ an idea decided meanwhile stays as it is", (await a(same.id)).status === "approved");
  check("⚠ another workspace's idea isn't touched", (await a(theirs.id)).status === "discovered");
  check("a rejected idea keeps its ground, as the four buttons would", (await a(off.id)).rejectReason === "off_brand" && (await db.socialIdea.findUniqueOrThrow({ where: { id: postOff.id } })).rejectReason === "off_brand");
  check("an approved post has its time", !!(await db.socialIdea.findUniqueOrThrow({ where: { id: post.id } })).approvedAt);
  check("every one is in the history", (await db.auditLog.count({ where: { workspaceId: ws.id, actorId: user.id, action: { in: ["ideas.approved", "ideas.rejected", "social.idea_approved", "social.idea_rejected"] } } })) === 6);
  const left = lineUp(await waitingIdeas(ws.id), await sortedOf(ws.id)).yes.find((x) => x.key === `video:${yesVideo.id}`);
  check("⚠ what was left doesn't stand ready to be approved next time", !!left && startsAs(left.e) === "leave", left);

  await db.blogIdea.update({ where: { id: yes.id }, data: { status: "drafted" } });
  check("⚠ nobody else can take my press back", (await undoSorted(ws.id, "somebody")) === null);
  const u = await undoSorted(ws.id, user.id);
  check("my press is taken back, but not what was made since", u?.back === 5 && u.kept === 1 && (await a(refresh.id)).status === "discovered" && (await a(off.id)).status === "discovered" && (await a(off.id)).rejectReason === null && (await a(yes.id)).status === "drafted", u);
  check("and the video waits again", (await db.idea.findUniqueOrThrow({ where: { id: video.id } })).status === "new");
  check("and what the press marked as left is a suggestion again", startsAs((await sortedOf(ws.id)).items[`video:${yesVideo.id}`]) === "approve");
  check("only once", (await undoSorted(ws.id, user.id)) === null);

  const before = JSON.stringify(await sortedOf(ws.id));
  aiDown = true;
  const down = await sortIdeas(ws.id, user.id, true);
  check("⚠ no AI answer keeps the old suggestions and says why", !down.ok && /credit/i.test(down.reason) && JSON.stringify(await sortedOf(ws.id)) === before, down);
  await db.automationState.upsert({ where: { workspaceId: ws.id }, update: { globalPause: true }, create: { workspaceId: ws.id, globalPause: true } });
  calls = 0;
  const paused = await sortIdeas(ws.id, user.id, true);
  check("⚠ paused asks no AI", !paused.ok && /paused/i.test(paused.reason) && calls === 0, paused);
  check("an empty list says so", !(await sortIdeas(other.id, user.id).then(async () => { await db.blogIdea.delete({ where: { id: theirs.id } }); return sortIdeas(other.id, user.id); })).ok);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(bad ? `idea-sort-db: ${bad} of ${n} FAILED` : `idea-sort-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
