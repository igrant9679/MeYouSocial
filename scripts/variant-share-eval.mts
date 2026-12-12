// One of an article's Social variants never goes out twice (2026-12-12, the owner's "Yes, fix it"): a send with no
// answer, or a failed one retried under Sent, left the article offering Post now, which made a second post.
//
//   npx tsx scripts/variant-share-eval.mts        (npm run eval:variant-share)
//
// Pure functions from src/lib/social/variant-share.ts, and a read of the action. Exit 1 on any failure. Made-up data.

import { readFileSync } from "node:fs";
import { MAY_HAVE_POSTED } from "../src/lib/social/unknown-outcome";
import { inFlightNote } from "../src/lib/social/leg-outcome";
import { NO_RECORD } from "../src/lib/social/unanswered";
import type { SharePost, ShareState, ShareVariant } from "../src/lib/social/variant-share";

const V: typeof import("../src/lib/social/variant-share") = await import(process.env.VARIANT_SHARE_MODULE ?? "../src/lib/social/variant-share");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const URL = "https://example.test/guide";
const v = (o: Partial<ShareVariant> = {}): ShareVariant => ({ id: "v1", platform: "x", content: "Our guide is out: {{URL}}", status: "approved", ...o });
const TEXT = `Our guide is out: ${URL}`;
const post = (status: string, leg: Partial<SharePost["targets"][number]> = {}, o: Partial<SharePost> = {}): SharePost => ({
  id: "p1", status, text: TEXT, externalId: V.shareKey("v1"), targets: [{ provider: "twitter", status: "pending", error: null, providerPostId: null, ...leg }], ...o,
});
const of = (variant: ShareVariant, ...posts: SharePost[]) => V.matchShares([variant], posts, URL).get(variant.id)!;
const TIMED_OUT = `No answer from Zernio in time — this ${MAY_HAVE_POSTED}. Check the network before retrying.`;

// ── The two ways it went out twice ──────────────────────────────────────────
let s = of(v({ status: "posting" }), post("failed", { status: "failed", error: TIMED_OUT }));
check("no answer: not offered again", s.state === "unknown" && !V.canPost(s.state), s.state);
check("…and it says to look first", /may have posted anyway/.test(V.shareNote(s) ?? "") && /Ask Zernio/.test(V.shareNote(s) ?? ""), V.shareNote(s));
check("…and a person who looked can mark it posted", V.canMarkPosted(s.state));
s = of(v(), post("posted", { status: "posted", providerPostId: "z1" }));
check("failed, then retried under Sent: posted here too", s.state === "posted" && !V.canPost(s.state), s.state);

// ── On its way ──────────────────────────────────────────────────────────────
s = of(v({ status: "posting" }), post("publishing", { error: inFlightNote("processing"), providerPostId: "z1" }));
check("still being sent: not offered again", s.state === "sending" && !V.canPost(s.state) && !V.canMarkPosted(s.state), s.state);
check("a send claimed a moment ago counts too", of(v(), post("publishing")).state === "sending");
check("its post scheduled from the list: not offered again", !V.canPost(of(v(), post("scheduled")).state));

// ── Safe to send ────────────────────────────────────────────────────────────
check("approved and never sent: Post now", V.canPost(of(v()).state));
s = of(v(), post("failed", { status: "failed", error: "The account's access expired." }));
check("refused: may be tried again, with the reason", s.state === "failed" && V.canPost(s.state) && V.shareNote(s) === "The account's access expired.", s);
check("Zernio proved it never arrived: may be tried again", V.canPost(of(v({ status: "posting" }), post("failed", { status: "failed", error: NO_RECORD })).state));
check("made but never sent (stopped in between): may be sent", V.canPost(of(v(), post("draft")).state));
check("a draft variant is not offered", !V.canPost(of(v({ status: "draft" })).state) && !V.canMarkPosted(of(v({ status: "draft" })).state));
check("marked posted by hand stays posted", of(v({ status: "posted" }), post("failed", { status: "failed", error: "x" })).state === "posted");

// ── The post is gone ────────────────────────────────────────────────────────
s = of(v({ status: "posting" }));
check("handed over and its post deleted: never offered again", s.state === "unknown" && !V.canPost(s.state) && V.canMarkPosted(s.state), s.state);
check("…and the note doesn't send anyone to a post that isn't there", !/Open the post/.test(V.shareNote(s) ?? ""), V.shareNote(s));

// ── Sent before the key existed ─────────────────────────────────────────────
const old = (status: string, leg: Partial<SharePost["targets"][number]>, o: Partial<SharePost> = {}) => post(status, leg, { externalId: null, ...o });
check("an older send is found by its words", of(v(), old("posted", { status: "posted" })).state === "posted");
check("…with no answer, too", of(v(), old("failed", { status: "failed", error: TIMED_OUT })).state === "unknown");
check("two older sends: the one that is out wins", of(v(), old("failed", { status: "failed", error: "x" }, { id: "a" }), old("posted", { status: "posted" }, { id: "b" })).post?.id === "b");
check("the same words to another network is another post", of(v(), old("posted", { status: "posted", provider: "linkedin" })).post === null);
check("a draft with the same words is somebody's own", of(v(), old("draft", {})).post === null);
check("another variant's post is never taken by its words", of(v(), post("posted", { status: "posted" }, { externalId: V.shareKey("v2") })).post === null);

// ── Regenerate ──────────────────────────────────────────────────────────────
const keeps = (["draft", "approved", "scheduled", "sending", "unknown", "failed", "posted"] as ShareState[]).filter(V.keptOnRegenerate);
check("Regenerate keeps what is or may be out", keeps.join() === "scheduled,sending,unknown,posted", keeps);

// ── The action ──────────────────────────────────────────────────────────────
const action = readFileSync("src/app/actions/blog-social.ts", "utf8");
check("the send asks canPost first", /if \(!canPost\(share\.state\)\) return/.test(action));
check("a new post carries the variant's key", /socialPost\.create\(\{[\s\S]*?externalId: shareKey\(id\)/.test(action));
check("a second press at the same moment stops", /P2002/.test(action));
check("Regenerate asks keptOnRegenerate", /keptOnRegenerate\(/.test(readFileSync("src/lib/blog-autopilot.ts", "utf8")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
