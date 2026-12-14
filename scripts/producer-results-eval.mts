// How Producer Studio's videos did (2026-12-14, Producer's roadmap step 19): GET /api/v1/social-posts/results.
//
//   npx tsx scripts/producer-results-eval.mts        (npm run eval:producer-results)
//
// Pure functions from src/lib/producer-results.ts: which ids may be asked about, where a post stands, the latest reading
// and the one a week after it went out. Exit 1 on any failure. Made-up data only.

// PRODUCER_RESULTS_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const R: typeof import("../src/lib/producer-results") = await import(process.env.PRODUCER_RESULTS_MODULE ?? "../src/lib/producer-results");
const { parseResultIds, postState, latestReading, weekReading, resultOf, MAX_RESULT_IDS } = R;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const ids = (raw: string | null) => { const r = parseResultIds(raw); return "ids" in r ? r.ids : null; };
check("ids are split, trimmed and asked once", JSON.stringify(ids(" producer:a1, producer:b-2,producer:a1 ,")) === JSON.stringify(["producer:a1", "producer:b-2"]), ids(" producer:a1, producer:b-2,producer:a1 ,"));
check("no ids is refused", ids(null) === null && ids(" , ") === null);
check("a post that isn't Producer's can't be asked about", ids("social-variant:v1") === null && ids("producer:a1,social-variant:v1") === null);
check("a bare post id can't be asked about", ids("clx123") === null);
const many = (n: number) => Array.from({ length: n }, (_, i) => `producer:e${i}`).join(",");
check("as many as the limit", ids(many(MAX_RESULT_IDS))?.length === MAX_RESULT_IDS);
check("one over the limit is refused", ids(many(MAX_RESULT_IDS + 1)) === null);

check("a new one waits for approval", postState({ status: "draft", approval: "pending" }) === "waiting");
check("a scheduled one still waiting says waiting", postState({ status: "scheduled", approval: "pending" }) === "waiting");
check("changes asked for", postState({ status: "draft", approval: "changes" }) === "changes");
check("approved, with a time", postState({ status: "scheduled", approval: "approved" }) === "scheduled");
check("approved, with none", postState({ status: "draft", approval: "approved" }) === "draft");
check("a posted one is posted whatever its approval says", postState({ status: "posted", approval: "pending" }) === "posted");
check("partial and failed are said as they are", postState({ status: "partial", approval: "approved" }) === "partial" && postState({ status: "failed", approval: null }) === "failed");

const none = { impressions: null, reach: null, likes: null, comments: null, shares: null, saves: null, clicks: null, views: null };
const snap = (day: string, views: number | null, more = {}) => ({ ...none, targetId: "t1", capturedAt: new Date(`${day}T00:00:00Z`), views, ...more });
const leg = { provider: "tiktok", postId: "p1" };
const days = [snap("2026-12-08", 700), snap("2026-12-03", 300), snap("2026-12-20", 2000), snap("2026-12-09", 800)];
check("the latest reading is the newest, not the sum", latestReading(days, leg)?.views === 2000, latestReading(days, leg));
check("no reading is null", latestReading([], leg) === null);
check("a figure nobody reported stays null", latestReading([snap("2026-12-08", 5)], leg)?.likes === null);
const posted = new Date("2026-12-01T18:30:00Z");
check("a week on: the first reading from the seventh day", weekReading(days, posted)?.views === 700, weekReading(days, posted));
check("a post younger than a week has none", weekReading([snap("2026-12-03", 300), snap("2026-12-07", 650)], posted) === null);
check("a first reading weeks later isn't a week's", weekReading([snap("2026-12-20", 2000)], posted) === null);
check("one taken a few days late still counts", weekReading([snap("2026-12-11", 900)], posted)?.views === 900);
check("the twelfth day is too late", weekReading([snap("2026-12-12", 950)], posted) === null);
check("a post that never went out has none", weekReading(days, null) === null);
check("views nobody reported stay null too", weekReading([snap("2026-12-08", null)], posted)?.views === null);

const post = (over: object, target: object) => resultOf({
  id: "p1", externalId: "producer:e1", status: "posted", approval: "approved", scheduledAt: new Date("2026-12-01T18:00:00Z"), ...over,
  targets: [{ id: "t1", provider: "TikTok", accountId: "z1", accountName: "Brand", status: "posted", postedAt: posted, platformPostUrl: "https://www.tiktok.com/@b/video/1", snapshots: days, ...target }],
}, "https://pub.test/social/approvals?open=p1");
const r = post({}, {});
check("a post gives its id, state and address", r.externalId === "producer:e1" && r.state === "posted" && r.url.endsWith("open=p1"), r);
check("no scheduled time once it is out", r.scheduledAt === null);
check("a scheduled one gives its time", post({ status: "scheduled" }, { status: "pending", postedAt: null }).scheduledAt === "2026-12-01T18:00:00.000Z");
check("each account: network in lower case, both readings", r.accounts[0].network === "tiktok" && r.accounts[0].latest?.views === 2000 && r.accounts[0].week?.views === 700, r.accounts[0]);
check("a link is given only for https", r.accounts[0].link !== null && post({}, { platformPostUrl: "javascript:alert(1)" }).accounts[0].link === null);
check("a refused account has no link", post({ status: "failed" }, { status: "failed" }).accounts[0].link === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
