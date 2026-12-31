// Version 2 of Zernio's API, without a network or a database (2026-12-26): the switches, how a notice is checked and
// read, the names of every option a post can carry, the rules of a repeated send, and the comparing of both versions.
//
//   npx tsx scripts/zernio-v2-eval.mts   (npm run eval:zernio-v2)

import { createHmac } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { readStages, stageOn, withStage } from "@/lib/zernio/version";
import { arrivalOfV1, isV2Notice, newNoticeSecret, noticeSignature, readNotice, verifyNotice } from "@/lib/zernio/notices";
import { accountOfV2, commentIdForV1, commentIdForV2, listedPostOfV2, platformOptionsFor, postOfV2, reviewOfV2, sameComment, V2_OPTIONS } from "@/lib/zernio/v2-shapes";
import { TIKTOK_COMMERCIAL, TIKTOK_DEFAULTS, TIKTOK_PRIVACY, TRIAL_ENDS, buildPlatformData, type TargetOptions } from "@/lib/social/platform-options";
import { apiFor, keyFor, readAttempt, rowsForAttempt, type LegToSend, type SendAttempt } from "@/lib/social/send-attempt";
import { v2PostBody } from "@/lib/zernio/v2";
import { compareAccounts, comparePosts, compareResults, comparedLine } from "@/lib/zernio/compare";
import { connectError } from "@/lib/zernio/connect-return";

const HEX = "65f0a1b2c3d4e5f6a7b8c9d0";   // an account id, as Zernio makes them
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`);
};

// ── The switches ────────────────────────────────────────────────────────────
const off = readStages(null);
check("with nothing saved every stage is on version 1", (["reads", "engage", "notices", "sending"] as const).every((s) => !stageOn(off, s, "w1") && !stageOn(off, s, null)));
check("an unreadable setting is version 1", ["{", "[]", "3", '{"reads":true}', '{"reads":"yes"}'].every((r) => !stageOn(readStages(r), "reads", "w1")));
const here = withStage(off, "reads", "here", "w1");
check("one workspace on version 2 leaves the others, and the other stages", stageOn(here, "reads", "w1") && !stageOn(here, "reads", "w2") && !stageOn(here, "reads", null) && !stageOn(here, "sending", "w1"));
check("a second workspace joins the first", stageOn(withStage(here, "reads", "here", "w2"), "reads", "w1"));
check("everywhere includes the platform's own calls", stageOn(withStage(here, "reads", "all", "w1"), "reads", null));
check("version 1 takes it back for every workspace", !stageOn(withStage(withStage(here, "reads", "all", "w1"), "reads", "v1", "w1"), "reads", "w1"));
check("the setting reads back as it was written", JSON.stringify(readStages(JSON.stringify(here))) === JSON.stringify(here));

// ── A notice's signature, against one worked out here by hand ───────────────
const bytes = Buffer.from("an example signing key, 32 bytes");
const secret = `whsec_${bytes.toString("base64")}`;
const raw = '{"id":"evt_1","type":"post.published","data":{}}';
const now = 1_798_300_000;
const h = (o: Record<string, string>) => new Headers(o);
const good = `v1,${createHmac("sha256", bytes).update(`evt_1.${now}.${raw}`).digest("base64")}`;
const heads = (sig = good, t = now, id = "evt_1") => h({ "webhook-id": id, "webhook-timestamp": String(t), "webhook-signature": sig });
check("a signature made the documented way is accepted", verifyNotice(raw, heads(), secret, now));
check("…and one of several is enough", verifyNotice(raw, heads(`v1,AAAA ${good}`), secret, now));
check("a changed body, id or time is refused", !verifyNotice(`${raw} `, heads(), secret, now) && !verifyNotice(raw, heads(good, now, "evt_2"), secret, now) && !verifyNotice(raw, heads(good, now + 1), secret, now));
check("one more than five minutes old is refused", !verifyNotice(raw, heads(), secret, now + 301) && verifyNotice(raw, heads(), secret, now + 299) && !verifyNotice(raw, heads(), secret, now - 301));
check("another secret, or none, is refused", !verifyNotice(raw, heads(), newNoticeSecret(), now) && !verifyNotice(raw, heads(), "", now));
check("the secret's text is not the key", !verifyNotice(raw, heads(`v1,${createHmac("sha256", secret).update(`evt_1.${now}.${raw}`).digest("base64")}`), secret, now));
check("a secret of a person's own signs with its characters", verifyNotice(raw, heads(noticeSignature("my own words", "evt_1", String(now), raw)), "my own words", now)
  && noticeSignature("my own words", "evt_1", "1", "x") === `v1,${createHmac("sha256", "my own words").update("evt_1.1.x").digest("base64")}`);
check("version 1's header is not mistaken for version 2's", !isV2Notice(h({ "x-zernio-signature": "ab" })) && isV2Notice(heads()));
check("a new secret decodes to 32 bytes", Buffer.from(newNoticeSecret().slice(6), "base64").length === 32);

// ── What a notice says ──────────────────────────────────────────────────────
const ev = (type: string, data: Record<string, unknown>, more: Record<string, unknown> = {}) => readNotice({ id: "e", type, apiVersion: 2, createdAt: "2026-12-26T10:00:00.000Z", data, ...more });
const comment = ev("comment.received", { post: { id: "z1", platformPostId: "17:9" }, object: { id: `${HEX}:17%3A9:c5`, message: "How do I apply?", from: { name: "Sam", isOwner: false }, platform: "instagram" } });
check("a comment names its account from its id, and the post Engage lists it under", comment.kind === "inbox" && comment.accountId === HEX && comment.event.threadId === "17:9" && comment.event.preview === "How do I apply?" && comment.event.authorName === "Sam", comment);
check("our own comment and our own message are nothing to answer",
  ev("comment.received", { object: { id: "a:b:c", from: { isOwner: true } } }).kind === "ignored" && ev("message.received", { object: { accountId: "a", direction: "outgoing" } }).kind === "ignored");
const v1m = arrivalOfV1({ message: { conversationId: "zc", direction: "incoming", sender: { name: "Jo" } }, conversation: { id: "zc", platformConversationId: "t_1" } });
check("version 1's message sits under the same conversation id, and names who wrote", v1m.threadId === "t_1" && v1m.authorName === "Jo" && !v1m.own, v1m);
const v1c = arrivalOfV1({ comment: { postId: "z1", platformPostId: "17:9", author: { username: "sam" } }, post: { id: "z1", platformPostId: "17:9" } });
check("…and its comment under the network's post id", v1c.threadId === "17:9" && v1c.authorName === "sam" && !v1c.own, v1c);
check("our own reply told back to us is nothing to answer", arrivalOfV1({ comment: { author: { isOwnAccount: true } } }).own && arrivalOfV1({ message: { direction: "outgoing" } }).own);
const msg = ev("message.received", { zernioMessageId: "zm", conversation: { id: "zc", platformConversationId: "t_1" }, object: { id: "m1", conversationId: "zc", accountId: "acc1", platform: "facebook", direction: "incoming", message: "Hello", senderName: "Ann" } });
check("a message sits under the conversation id this app stores", msg.kind === "inbox" && msg.event.threadId === "t_1" && msg.event.kind === "message" && msg.event.preview === "Hello", msg);
const rev = ev("review.new", { object: { id: "acc1:accounts%2F1", name: "accounts/1/reviews/2", accountId: "acc1", platform: "googlebusiness", rating: 2, text: null, reviewer: { name: "Lee" } } });
check("a review leads with its stars and keeps version 1's id", rev.kind === "inbox" && rev.event.threadId === "accounts/1/reviews/2" && rev.event.preview === "★★☆☆☆ 2/5 — (no written review)", rev);
check("a review cut short says nothing about its rating", (() => { const r = ev("review.new", { object: { id: "acc1:x", type: "review" } }, { dataTruncated: true }); return r.kind === "inbox" && r.event.preview === null; })());
const gone = ev("account.disconnected", { reason: { type: "intentional" }, object: { id: "acc1", profileId: "p1", platform: "x", isActive: false } });
check("a person's own disconnect is told apart from a lost login", gone.kind === "account" && !gone.connected && gone.intentionalAt?.toISOString() === "2026-12-26T10:00:00.000Z"
  && (() => { const r = ev("account.disconnected", { reason: { type: "unintentional" }, object: { id: "acc1", profileId: "p1" } }); return r.kind === "account" && r.intentionalAt === null; })());
check("a post brings its record, or only its id when it was too large", (() => {
  const a = ev("post.partial", { object: { id: "z1", externalId: "ours", platforms: [] } }), b = ev("post.failed", { object: { id: "z1", type: "post" } }, { dataTruncated: true });
  return a.kind === "post" && !!a.object && a.externalId === "ours" && b.kind === "post" && b.object === null && b.postId === "z1";
})());
check("a test, an edit to a review and an unknown event change nothing", ev("post.published", { object: { id: "z" } }, { test: true }).kind === "test" && ev("webhook.test", {}).kind === "test" && ev("review.updated", { object: { id: "a:b" } }).kind === "ignored" && ev("ad.created", {}).kind === "ignored");
check("rubbish is not a crash", [null, 3, "x", [], {}, { type: "post.published" }, { type: "message.received", data: { object: 4 } }].every((v) => ["ignored", "test"].includes(readNotice(v).kind)));

// ── Every option a post can carry is one version 2 knows ────────────────────
const wrong: string[] = [];
const NETS = ["facebook", "instagram", "linkedin", "twitter", "threads", "bluesky", "pinterest", "youtube", "tiktok", "googlebusiness", "reddit", "telegram", "snapchat"];
const styles: (TargetOptions | undefined)[] = [
  undefined, { title: "A title" } as TargetOptions, { pinterest: { board: { id: "11", name: "B" }, title: "Pin", link: "https://a.example/" } } as TargetOptions,
  ...TRIAL_ENDS.map((t) => ({ trial: t.value, instagram: { trial: t.value } }) as unknown as TargetOptions),
  ...TIKTOK_PRIVACY.flatMap((p) => TIKTOK_COMMERCIAL.map((c) => ({ tiktok: { ...TIKTOK_DEFAULTS, privacy: p.value, commercial: c.value, commercialContentType: c.value } }) as unknown as TargetOptions)),
];
let built = 0;
for (const provider of NETS) for (const subFormat of [null, "story", "reel", "STORY", "REEL"]) for (const options of styles) for (const isVideo of [true, false]) for (const aiLabel of [true, false]) for (const firstComment of [null, "First!"]) {
  const data = buildPlatformData({ provider: provider.toUpperCase(), subFormat, firstComment, options: options ?? {}, pinLink: "https://a.example/", usualBoard: { id: "9", name: "U" }, isVideo, hasMedia: true, aiLabel });
  const out = platformOptionsFor(provider, data ? { ...data, ...(["twitter", "threads", "bluesky"].includes(provider) ? { threadItems: [] } : {}) } : undefined);
  if (!out) continue;
  built++;
  for (const k of Object.keys(out)) if (!(V2_OPTIONS[provider] ?? []).includes(k)) wrong.push(`${provider}.${k}`);
}
check("every option Publisher sends is on version 2's list for its network", built > 100 && wrong.length === 0, { built, wrong: [...new Set(wrong)] });
const body = v2PostBody({ content: "Words", platforms: [{ platform: "tiktok", accountId: "a1", content: "Own", customMedia: [{ url: "https://f/1", type: "video" }], platformSpecificData: { tiktokSettings: { privacy_level: "PUBLIC_TO_EVERYONE" } } }], externalId: "p1" });
check("a post's body is spelled version 2's way", JSON.stringify(body) === JSON.stringify({ content: "Words", platforms: [{ platform: "tiktok", accountId: "a1", customContent: "Own", customMedia: [{ url: "https://f/1", type: "video" }], platformOptions: { privacyLevel: "PUBLIC_TO_EVERYONE" } }], publishNow: true, externalId: "p1" }), body);

// ── The repeat of a send ────────────────────────────────────────────────────
const at = "2026-12-26T10:00:00.000Z", soon = new Date("2026-12-26T10:20:00.000Z");
const tried = (o: Partial<SendAttempt> = {}): SendAttempt => ({ api: "v2", key: "k1", fp: "f1", at, account: "a1", files: { pic: { url: "https://f/1", type: "image" } }, ...o });
const leg = (attempt: SendAttempt | null, unanswered = true): LegToSend => ({ unanswered, attempt });
check("a send with no answer stays on its version, whatever the switch says", apiFor([leg(tried({ api: "v1" }))], true) === "v1" && apiFor([leg(tried())], false) === "v2" && apiFor([leg(null)], true) === "v1");
check("an answered or a new one goes where the switch points", apiFor([leg(tried({ api: "v1" }), false)], true) === "v2" && apiFor([leg(null, false)], false) === "v1");
const again = keyFor([leg(tried()), leg(tried())], "f1", soon, () => "new");
check("the same send repeated keeps its key, its first time and its files", again.repeat && again.key === "k1" && again.at === at && again.files?.pic.url === "https://f/1", again);
check("a changed post, a failure Zernio has told, a missing leg or a day gone takes a new key",
  [keyFor([leg(tried())], "f2", soon, () => "new"), keyFor([leg(tried(), false)], "f1", soon, () => "new"), keyFor([leg(tried()), leg(null)], "f1", soon, () => "new"), keyFor([leg(tried()), leg(tried({ key: "k2" }))], "f1", soon, () => "new"), keyFor([leg(tried())], "f1", new Date("2026-12-27T09:30:00.000Z"), () => "new")].every((k) => k.key === "new" && !k.files));
check("what is stored about a send reads back, and rubbish reads as nothing", isDeepStrictEqual(readAttempt(JSON.stringify(tried())), tried()) && [null, "", "{", "{}", '{"api":"v3","key":"k","at":"2026-12-26"}'].every((r) => readAttempt(r) === null));
const row = (min: number, status = "published", accountId = "a1") => ({ createdAt: new Date(Date.parse(at) + min * 60_000), perPlatform: [{ accountId, status }] });
check("only a post made for this send counts as it", rowsForAttempt([row(-10), row(-1), row(1), row(1, "published", "other")], at, "a1").length === 2);
check("a failure from just before is the try being retried, not this one's answer", rowsForAttempt([row(-1, "failed")], at, "a1").length === 0 && rowsForAttempt([row(1, "failed")], at, "a1").length === 1);

// ── Shapes ──────────────────────────────────────────────────────────────────
const post = postOfV2({ id: "z", status: "partial", platforms: [{ platform: "Facebook", accountId: "a", status: "failed", error: { message: "Refused" }, platformError: { message: "code 10" } }, { platform: "x", accountId: "b", status: "published", platformPostUrl: "https://x/1", publishedAt: at }] }, false, Date.parse(at));
check("a post's legs read as version 1's did", post.perPlatform[0].error === "Refused (code 10)" && post.perPlatform[0].platform === "facebook" && post.perPlatform[1].url === "https://x/1" && post.perPlatform[1].publishedAt?.toISOString() === at, post);
check("words Zernio didn't keep are unknown, not empty", listedPostOfV2({ id: "z", content: "", contentNotRetained: true, platforms: [] }).content === null);
const sick = accountOfV2({ id: "a", platform: "x", isActive: true, needsReconnection: true }), well = accountOfV2({ id: "a", platform: "x", isActive: true });
check("an account in trouble keeps the reason stored about it; a well one clears it", sick.platformStatusReason === undefined && well.platformStatusReason === null && well.intentionalDisconnectAt === null);
const cid = commentIdForV2("c:5", { accountId: HEX, postId: "17:9" });
check("a comment's id goes both ways", cid === `${HEX}:17%3A9:c%3A5` && commentIdForV1(cid) === "c:5" && sameComment(cid, "c:5") && !sameComment(cid, "c6"), cid);
check("a review keeps version 1's id", reviewOfV2({ id: "a:b", name: "accounts/1/reviews/2", accountId: "a" }).id === "accounts/1/reviews/2");

// ── Comparing, and coming back from a sign-in ───────────────────────────────
const acc = (o: Record<string, unknown> = {}) => accountOfV2({ id: "a1", platform: "facebook", username: "us", profileId: "p", isActive: true, ...o });
check("the same accounts compare as the same", compareAccounts([acc()], [acc()]).differ.length === 0);
check("a missing one, and one whose state differs, are named", compareAccounts([acc(), acc({ id: "a2", username: "two" })], [acc({ needsReconnection: true })]).differ.length === 2);
const lp = (status: string, content: string | null = "W") => ({ postId: "z", status, deduped: false, content, createdAt: null, scheduledFor: null, perPlatform: [{ platform: "x", accountId: "a", status, url: null, error: null, publishedAt: null }] });
check("a post with another outcome is named", comparePosts([lp("published")], [lp("failed")]).differ.length === 1 && comparePosts([lp("published")], [lp("published")]).differ.length === 0);
const mr = (likes: number | undefined) => ({ postId: "z", status: "published", publishedAt: null, perPlatform: [{ platform: "x", accountId: "a", platformPostId: null, platformPostUrl: null, syncStatus: null, metrics: { likes } }] });
check("figures that moved a little are the same; one only one side has is not", compareResults([mr(100)], [mr(104)]).differ.length === 0 && compareResults([mr(100)], [mr(undefined)]).differ.length === 1 && compareResults([mr(100)], [mr(200)]).differ.length === 1);
// What a network never reports: version 1 says 0, version 2 nothing (LSI Media, 2026-12-27: 32 of 50 over this alone).
const res = (platform: string, id: string, metrics: Record<string, number | undefined>) => ({ postId: id, status: "published", publishedAt: null, perPlatform: [{ platform, accountId: `${platform}-a`, platformPostId: null, platformPostUrl: null, syncStatus: null, metrics }] });
const quiet = compareResults([res("instagram", "1", { likes: 2, clicks: 0 }), res("facebook", "1", { likes: 1, saves: 0 }), res("linkedin", "1", { likes: 1 })], [res("instagram", "1", { likes: 2 }), res("facebook", "1", { likes: 1 }), res("linkedin", "1", { likes: 1 })]);
check("a 0 for a figure the network never gives, blank on version 2, is no difference, and is said", quiet.differ.length === 0 && quiet.note === "In 2, version 1 says 0 for a figure the network doesn't give, and version 2 leaves it blank (instagram clicks; facebook saves). That is expected.", quiet);
check("…and the line still says the two agree", (() => { const l = comparedLine([quiet]); return l.same && l.text.startsWith("Results: 3 on both, the same. In 2, version 1 says 0"); })());
const one = (platform: string, a: Record<string, number | undefined>, b: Record<string, number | undefined>) => compareResults([res(platform, "1", a)], [res(platform, "1", b)]).differ.length;
check("a figure the network does give, gone on version 2, is a difference even at 0", one("instagram", { likes: 0 }, {}) === 1 && one("facebook", { clicks: 0 }, {}) === 1);
check("a figure above 0 that version 2 lacks is a difference whatever the network", one("instagram", { clicks: 3 }, {}) === 1);
check("a figure only version 2 has is a difference", one("instagram", {}, { clicks: 0 }) === 1);
check("a network not on the list gets no excuse", one("mastodon", { clicks: 0 }, {}) === 1);
const mixed = comparedLine([compareResults([res("instagram", "1", { likes: 9, clicks: 0 }), res("instagram", "2", { likes: 50, clicks: 0 })], [res("instagram", "1", { likes: 9 }), res("instagram", "2", { likes: 5 })])]);
check("a real difference beside the expected blanks is still named", !mixed.same && mixed.text === "Results: 2 on both, 1 difference — instagram results of post 2: likes. In 2, version 1 says 0 for a figure the network doesn't give, and version 2 leaves it blank (instagram clicks). That is expected.", mixed.text);
const line = comparedLine([{ name: "Accounts", v1: 2, v2: 2, differ: [] }, { name: "Posts", v1: 9, v2: 8, differ: ["a", "b", "c", "d", "e"] }]);
check("the line says the counts and the first few differences", !line.same && line.text === "Accounts: 2 on both, the same. Posts: 9 on version 1, 8 on version 2, 5 differences — a; b; c; and 2 more.", line.text);
check("an error on the way back wins over “connected”", connectError({ connected: ["1", "true"], error: "page_missing", error_message: "No Page  was picked" }) === "The account wasn't connected. Zernio says: No Page was picked" && connectError({ connected: "1" }) === null && /cancelled/.test(connectError({ error: "access_denied" }) ?? ""));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
