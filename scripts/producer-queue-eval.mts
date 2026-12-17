// What is coming up in Publisher, for Producer Studio's Exports page (Producer's roadmap step 24, 2026-12-16):
// GET /api/v1/social-posts/queue.
//
//   npx tsx scripts/producer-queue-eval.mts        (npm run eval:producer-queue)
//
// Pure functions from src/lib/producer-queue.ts. Exit 1 on any failure. Made-up data only.

const Q: typeof import("../src/lib/producer-queue") = await import(process.env.PRODUCER_QUEUE_MODULE ?? "../src/lib/producer-queue");
const { queueDays, shortWords, queueItemOf, QUEUE_DAYS } = Q;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

check("no days asks for the default fortnight", queueDays(null) === QUEUE_DAYS.default && QUEUE_DAYS.default === 14);
check("a whole number of days is kept", queueDays("7") === 7);
check("more than the most is cut to it", queueDays("400") === QUEUE_DAYS.max);
check("nonsense, zero, negative and fractions read as the default", [queueDays("x"), queueDays("0"), queueDays("-3"), queueDays("2.5")].every((d) => d === 14));

check("short words are kept, on one line", shortWords("  Ship it.\n\nToday ") === "Ship it. Today");
const long = shortWords("word ".repeat(60), 40);
check("long words are cut at a word and end with …", long.length <= 40 && long.endsWith("…") && !/\s…$/.test(long), long);
check("a single very long word is cut anyway", shortWords("x".repeat(300), 20).length === 20);

const at = new Date("2026-12-20T09:00:00Z");
const row = { id: "p1", text: "Hello", status: "scheduled", approval: "approved", scheduledAt: at, source: "producer", externalId: "producer:ex1:pictures:s1", targets: [{ provider: "LinkedIn", status: "scheduled" }, { provider: "instagram", status: "scheduled" }, { provider: "linkedin", status: "scheduled" }] };
const item = queueItemOf(row, "https://x/p1");
check("a scheduled post: its time as ISO, state scheduled", item.at === "2026-12-20T09:00:00.000Z" && item.state === "scheduled", item);
check("networks once each, lower case, in order", JSON.stringify(item.networks) === JSON.stringify(["instagram", "linkedin"]), item.networks);
check("a post from Producer names its export", item.fromProducer === "producer:ex1:pictures:s1");
check("one not from Producer doesn't, even with a look-alike id", queueItemOf({ ...row, source: "compose" }, "u").fromProducer === null && queueItemOf({ ...row, externalId: "other:1" }, "u").fromProducer === null);
check("waiting for approval, and changes asked for", queueItemOf({ ...row, approval: "pending" }, "u").state === "waiting" && queueItemOf({ ...row, approval: "changes" }, "u").state === "changes");
check("no time yet is null, not a made-up one", queueItemOf({ ...row, scheduledAt: null }, "u").at === null);
const keys = Object.keys(item).sort().join();
check("only what a calendar needs: no account ids, no media, no statuses per leg", keys === "at,fromProducer,id,networks,state,url,words", keys);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
