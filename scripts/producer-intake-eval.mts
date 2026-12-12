// A finished video sent from Producer Studio (2026-12-11, Producer's roadmap step 12): POST /api/v1/social-posts.
//
//   npx tsx scripts/producer-intake-eval.mts        (npm run eval:producer-intake)
//
// Pure functions from src/lib/producer-intake.ts: where a video may be fetched from, the body checked, each network's
// caption, the size limit. Exit 1 on any failure. Made-up data only.

// PRODUCER_INTAKE_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const P: typeof import("../src/lib/producer-intake") = await import(process.env.PRODUCER_INTAKE_MODULE ?? "../src/lib/producer-intake");
const { producerOrigins, videoUrlProblem, parseIntake, targetsFor, declaredTooBig, MAX_PRODUCER_VIDEO_BYTES, tooBigMessage } = P;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const O = producerOrigins(undefined);
check("Producer's own address is the only one by default", JSON.stringify(O) === JSON.stringify(["https://producerstudio.app"]), O);
const more = producerOrigins("https://staging.producerstudio.app/, http://evil.test, javascript:alert(1), https://a b");
check("PRODUCER_ORIGINS adds https origins only, trailing slash dropped", JSON.stringify(more) === JSON.stringify(["https://producerstudio.app", "https://staging.producerstudio.app"]), more);

const GOOD = "https://producerstudio.app/api/exports/ex1/file?exp=1&sig=abc";
check("Producer's address passes", videoUrlProblem(GOOD, O) === null, videoUrlProblem(GOOD, O));
check("http is refused", !!videoUrlProblem("http://producerstudio.app/x.mp4", O));
check("another site is refused, naming where videos come from", /only from Producer Studio/.test(videoUrlProblem("https://example.com/x.mp4", O) ?? ""), videoUrlProblem("https://example.com/x.mp4", O));
check("a look-alike host is refused", !!videoUrlProblem("https://producerstudio.app.evil.com/x.mp4", O));
check("a user@ trick is refused", !!videoUrlProblem("https://producerstudio.app@evil.com/x.mp4", O));
check("credentials on Producer's own host are refused", !!videoUrlProblem("https://u:p@producerstudio.app/x.mp4", O));
check("another port is another origin", !!videoUrlProblem("https://producerstudio.app:8443/x.mp4", O));
check("not an address", !!videoUrlProblem("producerstudio.app/x.mp4", O));
check("an internal address is refused", !!videoUrlProblem("https://169.254.169.254/latest", O));

const body = { externalId: "producer:ex_123", title: "  Launch   talk ", text: " Watch the launch.\r\n\r\nMore soon. ", videoUrl: GOOD, captions: { youtube: "YT words", instagram: "IG words", linkedin: "  ", tiktok: 7, nonsense: "x" } };
const r = parseIntake(body, O);
check("a good body is taken", r.ok, r);
if (r.ok) {
  check("text is tidied, line ends kept as \\n", r.intake.text === "Watch the launch.\n\nMore soon.", r.intake.text);
  check("Instagram's caption also goes to Facebook and Threads (both Reels)", r.intake.captions.instagram === "IG words" && r.intake.captions.facebook === "IG words" && r.intake.captions.threads === "IG words", r.intake.captions);
  check("YouTube's goes to YouTube", r.intake.captions.youtube === "YT words");
  check("an empty, a non-text and an unknown platform's caption are dropped", !("linkedin" in r.intake.captions) && !("tiktok" in r.intake.captions) && !("nonsense" in r.intake.captions), r.intake.captions);
  check("the title is kept for Media's name", r.intake.title.trim() === "Launch   talk", r.intake.title);
}
const without = (k: string) => { const b: Record<string, unknown> = { ...body }; delete b[k]; return parseIntake(b, O); };
check("no externalId is refused", !without("externalId").ok);
check("an externalId with spaces or slashes is refused", !parseIntake({ ...body, externalId: "producer/../x y" }, O).ok);
check("no text is refused", !without("text").ok);
check("blank text is refused", !parseIntake({ ...body, text: "   " }, O).ok);
check("no videoUrl is refused", !without("videoUrl").ok);
check("another site's videoUrl is refused with its reason", (() => { const x = parseIntake({ ...body, videoUrl: "https://example.com/v.mp4" }, O); return !x.ok && /only from Producer Studio/.test(x.error); })());
check("not JSON is refused", !parseIntake(null, O).ok && !parseIntake("text", O).ok);
check("no title reads as a video from Producer", (() => { const x = without("title"); return x.ok && x.intake.title === "Video from Producer"; })());

const acc = [
  { accountId: "z1", platform: "instagram", displayName: "Brand IG", username: null },
  { accountId: "z2", platform: "twitter", displayName: null, username: "brand" },
  { accountId: "z3", platform: "LinkedIn", displayName: null, username: null },
];
const t = targetsFor(acc, { instagram: "IG words", linkedin: "LI words" });
check("one target per connected account, with Zernio's account id", t.length === 3 && t.map((x) => x.accountId).join() === "z1,z2,z3", t);
check("a network with a caption gets it; one without falls back to the post's text (null)", t[0].text === "IG words" && t[1].text === null, t);
check("the platform is matched whatever its case", t[2].text === "LI words", t[2]);
check("the account is named by its display name, else its username, else the network", t[0].accountName === "Brand IG" && t[1].accountName === "brand" && t[2].accountName === "LinkedIn", t);

const { VIDEO_BYTES } = await import("../src/lib/media-probe");
check("the limit is the one every other video upload has (60 MB)", MAX_PRODUCER_VIDEO_BYTES === VIDEO_BYTES && VIDEO_BYTES === 60 * 1024 * 1024);
check("a declared length over it is refused before a byte is read", declaredTooBig(String(MAX_PRODUCER_VIDEO_BYTES + 1)));
check("one at it isn't", !declaredTooBig(String(MAX_PRODUCER_VIDEO_BYTES)));
check("no declared length is measured as it comes", !declaredTooBig(null) && !declaredTooBig("junk"));
check("the refusal says the limit and what to do", /60 MB/.test(tooBigMessage()) && /Export it smaller/.test(tooBigMessage()), tooBigMessage());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
