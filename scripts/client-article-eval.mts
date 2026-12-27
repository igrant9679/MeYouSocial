// A client approves an article through a link (roadmap step 2a, 2026-12-17).
//
//   npx tsx scripts/client-article-eval.mts        (npm run eval:client-article)
//
// The real functions: when a client's Approve schedules an article (src/lib/client-article.ts, with the real zone
// helpers from src/lib/social/slots.ts), what the panel says it does, the hold a send-back makes
// (src/lib/blog-slop.ts editorialChecks), where that check is fixed (src/lib/articles-view.ts), and which of our
// pictures a client's preview inlines (src/lib/article-preview.ts). No database. Exit 1 on any failure. Made-up data only.

import { approveEffectLine, clientApprovalAt, parsePublishDay } from "../src/lib/client-article";
import { zonedParts, zonedTimeToUtc } from "../src/lib/social/slots";
import { editorialChecks } from "../src/lib/blog-slop";
import { groupForCheck } from "../src/lib/articles-view";
import { pictureMime, storedKeyOf } from "../src/lib/article-preview";
import { readFileSync } from "node:fs";
import { OWN_CSP_PATHS } from "../src/lib/csp";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const at = (iso: string, tz: string, day: number | null) => clientApprovalAt(new Date(iso), tz, day, zonedParts, zonedTimeToUtc).toISOString();

// ── When a client's Approve gives the article its day ───────────────────────
// 16 Dec 2026 is a Wednesday. New York is UTC−5 in December; 09:00 there is 14:00Z.
check("publish day Thursday, asked Wednesday → Thursday 09:00 local", at("2026-12-16T15:00:00Z", "America/New_York", 4) === "2026-12-17T14:00:00.000Z", at("2026-12-16T15:00:00Z", "America/New_York", 4));
check("on the publish day before 09:00 → that morning", at("2026-12-17T12:00:00Z", "America/New_York", 4) === "2026-12-17T14:00:00.000Z");
check("on the publish day after 09:00 → a week on", at("2026-12-17T15:00:00Z", "America/New_York", 4) === "2026-12-24T14:00:00.000Z");
check("no publish day, before 09:00 → today 09:00", at("2026-12-16T12:00:00Z", "America/New_York", null) === "2026-12-16T14:00:00.000Z");
check("no publish day, after 09:00 → tomorrow 09:00", at("2026-12-16T15:00:00Z", "America/New_York", null) === "2026-12-17T14:00:00.000Z");
check("the local day decides, not UTC's (late evening in New York is tomorrow in UTC)", at("2026-12-17T03:00:00Z", "America/New_York", null) === "2026-12-17T14:00:00.000Z", at("2026-12-17T03:00:00Z", "America/New_York", null));
// London moves to summer time on Sunday 28 March 2027: 09:00 that day is 08:00Z.
check("across a clock change, 09:00 on the wall", at("2027-03-27T10:00:00Z", "Europe/London", 0) === "2027-03-28T08:00:00.000Z");
check("a minute ahead at least", new Date(at("2026-12-16T13:59:30Z", "America/New_York", null)).getTime() > new Date("2026-12-16T14:00:00Z").getTime());
check("publish day read 0–6 only", parsePublishDay("4") === 4 && parsePublishDay("0") === 0 && parsePublishDay("7") === null && parsePublishDay("") === null && parsePublishDay("x") === null);

// ── What the panel says Approve does ────────────────────────────────────────
const off = approveEffectLine({ counts: false, mode: "assisted", publishDay: 4, scheduled: false });
check("tick off: the team still approves", /still waits for your own final approval/.test(off), off);
const on = approveEffectLine({ counts: true, mode: "assisted", publishDay: 4, scheduled: false });
check("tick on: it gets the next publish day at 09:00 and the checks run again", /counts as final approval/.test(on) && /the next Thursday at 09:00/.test(on) && /checks run again/.test(on), on);
check("tick on, already scheduled: it keeps its day", /keeps the day it already has/.test(approveEffectLine({ counts: true, mode: "auto", publishDay: null, scheduled: true })));
check("tick on, no publish day: the next day", /the next day at 09:00/.test(approveEffectLine({ counts: true, mode: "assisted", publishDay: null, scheduled: false })));
const manual = approveEffectLine({ counts: true, mode: "manual", publishDay: 4, scheduled: false });
check("Manual publishing: a person still presses Publish", /Manual here, so a person still presses Publish/.test(manual), manual);

// ── A client's send-back holds the article in review ────────────────────────
const ctx = { smeName: "An Expert", neverSay: null, guardrails: null, openComments: 1, blockOnOpenComments: false };
const held = editorialChecks("<p>Body text.</p>", { ...ctx, openClientComments: 1 }).find((c) => c.id === "client-changes");
check("an open client comment is a REQUIRED failing check", !!held && held.required && !held.pass, held);
check("…whatever the workspace says about other comments", held?.required === true);
check("…and says how to clear it", /resolve it in Review/.test(held?.detail ?? ""), held?.detail);
check("resolved, the check is gone", !editorialChecks("<p>Body.</p>", { ...ctx, openClientComments: 0 }).some((c) => c.id === "client-changes"));
check("an ordinary comment still isn't required by default", editorialChecks("<p>Body.</p>", ctx).find((c) => c.id === "open-comments")?.required === false);
check("the check is fixed in Review", groupForCheck("client-changes") === "review");

// ── A client's preview: only our own pictures are inlined ───────────────────
check("a relative upload is ours", storedKeyOf("/uploads/ws1/pic.png", null) === "ws1/pic.png");
check("an /api/files address is ours", storedKeyOf("/api/files/ws1%2Fpic.jpg", null) === "ws1/pic.jpg");
check("our own host, absolute, is ours", storedKeyOf("https://app.example/uploads/ws1/pic.png", "app.example") === "ws1/pic.png");
check("another host is never fetched as ours", storedKeyOf("https://elsewhere.example/uploads/ws1/pic.png", "app.example") === null);
check("an absolute address with no host to compare isn't ours", storedKeyOf("https://app.example/uploads/x.png", null) === null);
check("a site's own picture is left alone", storedKeyOf("https://site.example/wp-content/x.png", "app.example") === null);
check("a query string isn't part of the key", storedKeyOf("/uploads/ws1/pic.png?v=2", null) === "ws1/pic.png");
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>");
check("PNG and JPEG are pictures", pictureMime(png) === "image/png" && pictureMime(jpg) === "image/jpeg");
check("an SVG (it can carry script) is never inlined", pictureMime(svg) === null);

// ── The preview stays sandboxed ─────────────────────────────────────────────
// next.config gives every path the general policy EXCEPT OWN_CSP_PATHS, and a config header beats a route's own
// (lib/csp.ts). Left off that list, the client's preview lost its sandbox — found on the local look, 2026-12-17.
const config = readFileSync("next.config.ts", "utf8");
check("next.config still builds its general rule from OWN_CSP_PATHS", config.includes('`/:path((?!${OWN_CSP_PATHS.join("|")}).*)`'));
const general = new RegExp(`^(?!${OWN_CSP_PATHS.join("|")}).*$`);
check("the client preview keeps its own policy", !general.test("api/client-preview/abc.def"));
check("a client's video keeps its own policy", !general.test("api/client-media/abc.def/0"));
check("the members' preview too", !general.test("api/blog-preview/abc"));
check("a page still gets the general one", general.test("a/abc.def"));
check("the client preview route sends the sandboxed policy", /"content-security-policy": PREVIEW_CSP/.test(readFileSync("src/app/api/client-preview/[token]/route.ts", "utf8")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
