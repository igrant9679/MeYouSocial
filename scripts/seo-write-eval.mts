// SEO fields sent to Rank Math, SEOPress and All in One SEO at their own addresses (roadmap step 5, 2026-12-26).
//
//   npx tsx scripts/seo-write-eval.mts        (npm run eval:seo-write)
//
// The real functions of src/lib/wp-seo-write.ts against a stand-in site on this computer that answers as each plugin's
// source does (all of it was also run against the real plugins, old and new, in a local WordPress). Made-up data only.
// Exit 1 on any failure.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const W: typeof import("../src/lib/wp-seo-write") = await import(process.env.SEO_WRITE_MODULE ?? "../src/lib/wp-seo-write");
const { effectiveFieldMap, OWN_ADDRESS, FIXED_NAMES, overridesFromForm, SEO_FIELDS, SEO_PLUGINS } = await import("../src/lib/seo-plugins");
type SeoPlugin = import("../src/lib/seo-plugins").SeoPlugin;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`); }
}

type Seen = { method: string; path: string; body: Record<string, unknown> | null; auth: string };
type Reply = [number, unknown];
let seen: Seen[] = [];
let answer: (s: Seen) => Reply = () => [404, { code: "rest_no_route", message: "No route was found" }];
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    const s: Seen = { method: req.method ?? "", path: (req.url ?? "").replace("/wp-json", ""), body: raw ? JSON.parse(raw) : null, auth: req.headers.authorization ?? "" };
    seen.push(s);
    const [status, body] = answer(s);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const c = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, username: "u", appPassword: "p" };
const values = { title: "Grants & awards", description: "How it works.", focusKeyword: "grant plan, award software", canonical: "https://x.test/a/", ogTitle: "Share", ogDescription: "Share text", ogImage: "https://x.test/wp-content/uploads/a-og-scaled.jpg" };
const send = async (plugin: SeoPlugin, reply: typeof answer, v: Partial<typeof values> = values) => {
  seen = []; answer = reply;
  const r = await W.sendSeoFields(c, 7, plugin, effectiveFieldMap(plugin, null), v);
  return { r, said: W.seoWriteSentence(plugin, r) };
};
const no: Reply = [404, { code: "rest_no_route", message: "No route was found" }];

// ── Rank Math ───────────────────────────────────────────────────────────────
const rmOk = (s: Seen): Reply => s.path === "/rankmath/v1/updateMeta" ? [200, { slug: true, schemas: [] }]
  : s.path.startsWith("/wp/v2/media") ? [200, [{ id: 3, source_url: "https://x.test/wp-content/uploads/a-og.jpg" }, { id: 41, source_url: values.ogImage }]] : no;
{
  const { r, said } = await send("rankmath", rmOk);
  const post = seen.find((s) => s.method === "POST")!;
  const meta = post.body!.meta as Record<string, unknown>;
  check("Rank Math: its own address, for this post", post.path === "/rankmath/v1/updateMeta" && post.body!.objectID === 7 && post.body!.objectType === "post", post);
  check("…all seven fields under its names", ["title", "description", "focus_keyword", "canonical_url", "facebook_title", "facebook_description", "facebook_image"].every((k) => typeof meta[`rank_math_${k}`] === "string"), meta);
  check("…and the picture's number, which is what it prints", meta.rank_math_facebook_image_id === 41, meta);
  check("…never a permalink: that would move the article", !("permalink" in meta) && !("content" in post.body!));
  check("…signed in as the connection", post.auth === `Basic ${Buffer.from("u:p").toString("base64")}`);
  check("…took, never stored: it says nothing about what it kept", r.took && !r.read && r.outcomes.length === 7 && r.outcomes.every((o) => !o.accepted && o.stored === null), r);
  check("…said so", said.ok && /can't say what it kept, so the live page is the check/.test(said.message), said);
  const lost = await send("rankmath", (s) => (s.path.startsWith("/wp/v2/media") ? [200, []] : rmOk(s)));
  check("a picture the library doesn't have: sent without a number", !("rank_math_facebook_image_id" in (seen.find((s) => s.method === "POST")!.body!.meta as object)) && lost.r.took);
  const plain = await send("rankmath", rmOk, { title: "Only a title" });
  check("no picture: the library isn't asked", seen.length === 1 && plain.r.outcomes.length === 1);
  const gone = await send("rankmath", () => no);
  check("not there: says it isn't active or set up", !gone.said.ok && /no Rank Math address/.test(gone.said.message) && /setup isn't finished/.test(gone.said.message), gone.said);
  const refused = await send("rankmath", (s) => (s.method === "POST" ? [403, { code: "rest_cannot_edit", message: "Sorry" }] : rmOk(s)));
  check("refused: names the user's rights", !refused.said.ok && !refused.r.took && /doesn't let the connected WordPress user/.test(refused.said.message), refused.said);
}

// ── SEOPress ────────────────────────────────────────────────────────────────
const kept: Record<string, unknown> = {};
const sp = (s: Seen): Reply => {
  const part = /^\/seopress\/v1\/posts\/7\/([a-z-]+)$/.exec(s.path)?.[1];
  if (!part) return no;
  if (s.method === "PUT") { Object.assign(kept, s.body); return [200, { code: "success" }]; }
  if (part === "title-description-metas") return [200, { title: String(kept.title ?? "").replace("&", "&amp;"), description: kept.description ?? "" }];
  if (part === "target-keywords") return [200, { value: String(kept._seopress_analysis_target_kw ?? "").split(",").map((x) => x.trim()).filter(Boolean), usage: [] }];
  return [200, Object.keys(kept).filter((k) => k.startsWith("_seopress")).map((key) => ({ key, value: kept[key] }))];
};
{
  const { r, said } = await send("seopress", sp);
  check("SEOPress: all seven kept and read back", said.ok && r.outcomes.length === 7 && r.outcomes.every((o) => o.accepted), r);
  check("…at its four addresses, each written and read", seen.filter((s) => s.method === "PUT").length === 4 && seen.filter((s) => s.method === "GET").length === 4);
  check("“&” stored as “&amp;” is the same words", r.outcomes[0].stored === "Grants &amp; awards" && r.outcomes[0].accepted);
  await send("seopress", sp, { title: "T" });
  check("only a title: only that address, and nothing blank sent", seen.length === 2 && JSON.stringify(seen[0].body) === '{"title":"T"}', seen);
  for (const k of Object.keys(kept)) delete kept[k];
  const half = await send("seopress", (s) => (s.method === "PUT" && s.path.endsWith("target-keywords") ? [403, { message: "blocked" }] : sp(s)));
  check("one part refused: 6 of 7, naming it and why", !half.said.ok && half.said.landed === 6 && /Not kept: Focus keyword\./.test(half.said.message) && /connected WordPress user/.test(half.said.message), half.said);
  const old = await send("seopress", (s) => (s.method === "GET" ? [500, { message: "x" }] : sp(s)));
  check("not readable: says nobody knows", !old.said.ok && !old.r.read && /nobody knows which it kept/.test(old.said.message), old.said);
}

// ── All in One SEO ──────────────────────────────────────────────────────────
const fresh = () => ({ id: 7, title: "", description: "", noindex: true, default: false, twitter_card: "summary", schema: { default: { graphName: "Article" } }, og_image_type: "default", og_image_custom_url: null, canonicalUrl: null, og_title: null, og_description: null, focus_keyword: "", keyphrases: { focus: { keyphrase: "", score: 0, analysis: { a: 1 } }, additional: [{ keyphrase: "theirs" }] } });
let state: Record<string, unknown> = fresh();
const ai = (s: Seen): Reply => {
  if (!s.path.startsWith("/aioseo/v1/post")) return no;
  if (s.method === "GET") return s.path === "/aioseo/v1/post?postId=7" ? [200, { success: true, data: { currentPost: state } }] : no;
  // As before 5.0.6: what isn't sent back is cleared.
  state = { ...Object.fromEntries(Object.keys(fresh()).map((k) => [k, null])), ...s.body };
  return [200, { success: true, posts: 7 }];
};
{
  const { r, said } = await send("aioseo", ai);
  check("All in One SEO: all seven kept and read back", said.ok && r.outcomes.length === 7 && r.outcomes.every((o) => o.accepted), r);
  check("…read first, then written, then read", seen.map((s) => s.method).join() === "GET,POST,GET");
  check("…a person's own settings go back as they were", state.noindex === true && state.default === false && state.twitter_card === "summary" && JSON.stringify(state.schema) === JSON.stringify(fresh().schema), state);
  check("…the share picture is marked as a custom one", state.og_image_type === "custom_image" && state.og_image_custom_url === values.ogImage);
  check("…the first keyword is the focus, in both places", state.focus_keyword === "grant plan" && (state.keyphrases as { focus: { keyphrase: string } }).focus.keyphrase === "grant plan");
  check("…and their other keywords stay", JSON.stringify((state.keyphrases as { additional: unknown }).additional) === '[{"keyphrase":"theirs"}]');
  state = fresh(); delete state.focus_keyword;
  const older = await send("aioseo", ai);
  check("an older version with one home for the keyword", older.said.ok && !("focus_keyword" in (seen[1].body ?? {})), older.r);
  const blind = await send("aioseo", (s) => (s.method === "GET" ? [200, { success: true, data: {} }] : ai(s)));
  check("settings it can't read: nothing is sent", !blind.said.ok && !seen.some((s) => s.method === "POST") && /nothing was sent/.test(blind.said.message), blind.said);
  state = fresh();
  const err = await send("aioseo", (s) => (s.method === "POST" ? [500, { success: false, message: "Failed to update the post data." }] : ai(s)));
  check("an error from it is passed on", !err.said.ok && /Failed to update the post data/.test(err.said.message), err.said);
  const saidNo = await send("aioseo", (s) => (s.method === "POST" ? [200, { success: false, message: "no" }] : ai(s)));
  check("a polite no is a no", !saidNo.said.ok && saidNo.said.landed === 0, saidNo.said);
}

// ── Yoast and the helper still go with the post ─────────────────────────────
{
  let meta: Record<string, unknown> = {};
  const y = await send("yoast", (s) => { if (s.method === "POST") meta = s.body!.meta as Record<string, unknown>; return [200, { id: 7, meta }]; });
  check("Yoast: the post's own address, read back", y.said.ok && seen[0].path === "/wp/v2/posts/7" && y.said.landed === 7, y.said);
  const none = await send("squirrly", () => [200, { id: 7, meta: {} }]);
  check("kept none: asks whether it is active", !none.said.ok && /kept none of the 7 fields: is Squirrly SEO active/.test(none.said.message), none.said);
  const bad = await send("yoast", () => [400, { code: "rest_invalid_param", message: "Invalid parameter(s): meta" }]);
  check("an unregistered field says it isn't installed", !bad.said.ok && /usually means it isn't installed/.test(bad.said.message), bad.said);
}
answer = () => [200, "<html>"];
check("a page instead of an answer isn't a yes", (await W.sendSeoFields(c, 7, "rankmath", effectiveFieldMap("rankmath", null), { title: "T" })).took === false);
check("nothing to send: nothing asked", await (async () => { seen = []; const r = await W.writeAtOwnAddress(c, 7, "seopress", effectiveFieldMap("seopress", null), {}); return !seen.length && !r.outcomes.length && !r.error; })());

// ── The lists agree ─────────────────────────────────────────────────────────
for (const p of SEO_PLUGINS) if (p !== "none") check(`${p} names every field`, SEO_FIELDS.every((f) => !!effectiveFieldMap(p, null)[f]));
check("own addresses", [...OWN_ADDRESS].sort().join() === "aioseo,rankmath,seopress");
check("fixed names can't be changed", [...FIXED_NAMES].every((p) => effectiveFieldMap(p, '{"title":"_x"}').title !== "_x" && !Object.keys(overridesFromForm(p, { plugin: p, overrides: null }, { title: "_x" })).length));
check("Rank Math's still can", effectiveFieldMap("rankmath", '{"title":"_x"}').title === "_x");

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
