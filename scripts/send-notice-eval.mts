// Publish now, Retry and Post now say what the networks answered (2026-12-12, the owner's "Fix the messages"): they
// said "Published" with a green tick whatever happened. And one message is drawn once.
//
//   npx tsx scripts/send-notice-eval.mts        (npm run eval:send-notice)
//
// Pure functions from src/lib/social/send-notice.ts, and a read of the pages. Exit 1 on any failure. Made-up data only.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { MAY_HAVE_POSTED } from "../src/lib/social/unknown-outcome";
import { inFlightNote, rollUpPostStatus } from "../src/lib/social/leg-outcome";

const { sendNotice }: typeof import("../src/lib/social/send-notice") = await import(process.env.SEND_NOTICE_MODULE ?? "../src/lib/social/send-notice");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

type Leg = Parameters<typeof sendNotice>[1][number];
const leg = (provider: string, status: string, error: string | null = null, accountName = "Example Agency"): Leg => ({ provider, status, error, accountName });
const after = (...legs: Leg[]) => sendNotice(rollUpPostStatus(legs), legs);

// ── Everything went out ─────────────────────────────────────────────────────
let n = after(leg("facebook", "posted"), leg("linkedin", "posted"));
check("both out: posted, and where", n.kind === "ok" && n.text === "Posted to Facebook and LinkedIn.", n);
n = after(leg("twitter", "posted"));
check("one network is named the way the app names it", n.text === "Posted to X (Twitter).", n);

// ── Nothing went out ────────────────────────────────────────────────────────
n = after(leg("twitter", "failed", "Zernio is not configured"), leg("linkedin", "failed", "Zernio is not configured"));
check("all refused is never posted", n.kind === "err" && !/(^|\. )Posted|Published/.test(n.text), n);
check("the same reason is said once", n.text === "Not posted to X (Twitter) or LinkedIn: Zernio is not configured. The post is under Sent, where you can retry it.", n);
n = after(leg("instagram", "failed", "Instagram needs a picture."), leg("facebook", "failed", "The token\n expired."));
check("different reasons are each said, with one full stop", n.text.startsWith("Not posted: Instagram: Instagram needs a picture. Facebook: The token expired. "), n);
n = after(leg("facebook", "failed", null));
check("a failure with no reason says so", n.kind === "err" && /no reason given\./.test(n.text), n);
n = after(leg("facebook", "failed", "word ".repeat(200)));
check("a long reason is cut at a word", n.text.length < 320 && /word…/.test(n.text), n.text.length);

// ── Some did ────────────────────────────────────────────────────────────────
n = after(leg("linkedin", "posted"), leg("instagram", "failed", "Instagram needs a picture"));
check("partly out is a warning that says both", n.kind === "err" && n.text.startsWith("Posted to LinkedIn. Not posted to Instagram: Instagram needs a picture."), n);

// ── Not known yet ───────────────────────────────────────────────────────────
n = after(leg("facebook", "posted"), leg("instagram", "pending", inFlightNote("processing")));
check("a leg still going out is neither posted nor failed", n.kind === "ok" && n.text.startsWith("Posted to Facebook. Instagram is still being sent;") && !/Not posted/.test(n.text), n);
n = after(leg("facebook", "pending"), leg("instagram", "pending"));
check("two still going out read as two", /Facebook and Instagram are still being sent/.test(n.text), n);
n = after(leg("linkedin", "failed", `No answer from Zernio in time — this ${MAY_HAVE_POSTED}. Check the network before retrying.`));
check("no answer is never 'not posted'", n.kind === "err" && !/Not posted/.test(n.text) && /may have posted anyway\. Check there/.test(n.text), n);
check("…and never sends anyone to a blind retry", !/retry it/.test(n.text), n);

// ── Nothing was tried ───────────────────────────────────────────────────────
n = sendNotice("draft", []);
check("a post with no accounts says nothing was sent", n.kind === "err" && /no accounts/.test(n.text), n);
n = sendNotice("draft", [leg("facebook", "pending")]);
check("a send that never began says so", n.kind === "err" && /^Nothing was sent/.test(n.text), n);

// ── Two accounts on one network ─────────────────────────────────────────────
n = after(leg("linkedin", "posted", null, "Company"), leg("linkedin", "failed", "Expired", "Founder"));
check("two accounts on one network are told apart", n.text.startsWith("Posted to LinkedIn (Company). Not posted to LinkedIn (Founder): Expired."), n);

// ── Drawn once ──────────────────────────────────────────────────────────────
// The app's layout draws ?flash= / ?flashErr= on every page (components/FlashBanner.tsx). Five pages drew them again.
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = path.join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) ? [p] : [];
});
const DRAWS_AGAIN = /\bsp\.flash(Err)?\b|\bflash(Err)?\?: string/;
const again = files("src/app/(app)").filter((f) => DRAWS_AGAIN.test(readFileSync(f, "utf8")));
check("no page draws the layout's message a second time", again.length === 0, again);
check("the layout still draws it", /<FlashBanner \/>/.test(readFileSync("src/app/(app)/layout.tsx", "utf8")));
check("no send answers with a fixed sentence", !/Published — see|Post sent — check/.test(readFileSync("src/app/actions/social.ts", "utf8")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
