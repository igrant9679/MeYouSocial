// A finished video sent from Producer Studio (2026-12-11, Producer's roadmap step 12): POST /api/v1/social-posts.
//
//   npx tsx scripts/producer-intake-eval.mts        (npm run eval:producer-intake)
//
// Pure functions from src/lib/producer-intake.ts: where a video may be fetched from, the body checked, each network's
// caption, the size limit. Exit 1 on any failure. Made-up data only.

// PRODUCER_INTAKE_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const P: typeof import("../src/lib/producer-intake") = await import(process.env.PRODUCER_INTAKE_MODULE ?? "../src/lib/producer-intake");
const { producerOrigins, videoUrlProblem, parseIntake, targetsFor, declaredTooBig, MAX_PRODUCER_VIDEO_BYTES, tooBigMessage, pictureLegs, pictureKind, MAX_PRODUCER_PICTURES } = P;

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

// ── Pictures to post (Producer's step 24) ──
const PIC = (size: string, n: number) => `https://producerstudio.app/api/publisher/exports/ex1/pictures/s1/${size}/${n}?exp=1&sig=abc`;
const pics = { externalId: "producer:ex1:pictures:s1", title: "Launch talk", text: "“Ship it.” — Sam", kind: "carousel", pictures: { portrait: [PIC("portrait", 0), PIC("portrait", 1), PIC("portrait", 2), PIC("portrait", 3), PIC("portrait", 4)], square: [PIC("square", 0), PIC("square", 1), PIC("square", 2), PIC("square", 3), PIC("square", 4)] } };
const pr = parseIntake(pics, O);
check("pictures are taken instead of a video", pr.ok && !!pr.intake.pictures && pr.intake.videoUrl === undefined, pr);
if (pr.ok && pr.intake.pictures) {
  check("the kind and every size's list are kept in order", pr.intake.kind === "carousel" && pr.intake.pictures.square?.[4] === PIC("square", 4), pr.intake);
}
check("no title reads as pictures from Producer", (() => { const x = parseIntake({ ...pics, title: "" }, O); return x.ok && x.intake.title === "Pictures from Producer"; })());
check("a video and pictures together are refused", !parseIntake({ ...pics, videoUrl: GOOD }, O).ok);
check("a picture from another site is refused, saying where pictures come from", (() => { const x = parseIntake({ ...pics, pictures: { square: ["https://example.com/a.jpg"] } }, O); return !x.ok && /Pictures are fetched only from Producer Studio/.test(x.error); })());
check("an unknown size is refused", !parseIntake({ ...pics, pictures: { huge: [PIC("square", 0)] } }, O).ok);
check("sizes with different numbers of pictures are refused", !parseIntake({ ...pics, pictures: { portrait: [PIC("portrait", 0)], square: [PIC("square", 0), PIC("square", 1)] } }, O).ok);
check("an empty list is refused", !parseIntake({ ...pics, pictures: { square: [] } }, O).ok);
check("no sizes at all is refused", !parseIntake({ ...pics, pictures: {} }, O).ok);
check("a list of not-addresses is refused", !parseIntake({ ...pics, pictures: { square: [7] } }, O).ok);
check("an unknown kind is refused; none reads as a quote card", !parseIntake({ ...pics, kind: "poster" }, O).ok && (() => { const x = parseIntake({ ...pics, kind: undefined }, O); return x.ok && !!x.intake.pictures && x.intake.kind === "quote"; })());
check(`more than ${MAX_PRODUCER_PICTURES} pictures in one send is refused`, !parseIntake({ ...pics, pictures: { portrait: Array.from({ length: 17 }, (_, i) => PIC("portrait", i)), square: Array.from({ length: 17 }, (_, i) => PIC("square", i)) } }, O).ok);

const accounts = ["instagram", "LinkedIn", "twitter", "bluesky", "pinterest", "youtube", "tiktok", "facebook", "threads"].map((p, i) => ({ accountId: `a${i}`, platform: p }));
const sizeOf = (r: ReturnType<typeof pictureLegs>, net: string) => r.legs.find((l) => accounts.find((a) => a.accountId === l.accountId)!.platform.toLowerCase() === net)?.size;
const whyOf = (r: ReturnType<typeof pictureLegs>, net: string) => r.leftOut.find((l) => l.network === net)?.why;
const quote = pictureLegs(accounts, { portrait: ["p"], square: ["s"], landscape: ["l"], story: ["t"] });
check("a quote card: Instagram, Facebook and Threads get portrait", sizeOf(quote, "instagram") === "portrait" && sizeOf(quote, "facebook") === "portrait" && sizeOf(quote, "threads") === "portrait", quote);
check("LinkedIn gets square, whatever its case", sizeOf(quote, "linkedin") === "square", quote);
check("X and Bluesky get the wide one", sizeOf(quote, "twitter") === "landscape" && sizeOf(quote, "bluesky") === "landscape", quote);
check("Pinterest gets the story size", sizeOf(quote, "pinterest") === "story", quote);
check("YouTube is left out (videos only), and TikTok, each saying why", whyOf(quote, "youtube") === "takes only videos" && !!whyOf(quote, "tiktok") && !sizeOf(quote, "youtube"), quote.leftOut);
check("the post itself shows portrait", quote.base === "portrait");
const five = pictureLegs(accounts, { portrait: ["1", "2", "3", "4", "5"], square: ["1", "2", "3", "4", "5"] });
check("a carousel of 5: X takes 4 pictures at most and is left out, saying so", !sizeOf(five, "twitter") && /at most 4 pictures in a post, and this has 5/.test(whyOf(five, "twitter") ?? ""), five.leftOut);
check("Pinterest takes one picture a post: a carousel is left out", /at most 1 picture in a post/.test(whyOf(five, "pinterest") ?? ""), five.leftOut);
check("Instagram still gets portrait, LinkedIn square", sizeOf(five, "instagram") === "portrait" && sizeOf(five, "linkedin") === "square", five);
const four = pictureLegs(accounts, { portrait: ["1", "2", "3", "4"], square: ["1", "2", "3", "4"] });
check("a carousel of 4: X takes the square ones", sizeOf(four, "twitter") === "square", four);
const onlySquare = pictureLegs(accounts, { square: ["s"] });
check("only square sent: Pinterest is left out naming what it takes; the post shows square", /Story 9:16 or Portrait 4:5/.test(whyOf(onlySquare, "pinterest") ?? "") && onlySquare.base === "square", onlySquare);

const keyed = targetsFor([{ accountId: "a0", platform: "instagram", displayName: null, username: null }, { accountId: "a1", platform: "linkedin", displayName: null, username: null }], {}, { a0: ["k1", "k2"] });
check("a target with its own pictures carries them; one without falls back to the post's", keyed[0].mediaKeys === JSON.stringify(["k1", "k2"]) && !("mediaKeys" in keyed[1]), keyed);
check("JPEG and PNG are told from their first bytes; a video or text isn't a picture", pictureKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0])) === "jpg" && pictureKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) === "png" && pictureKind(Buffer.from("<html>")) === null && pictureKind(Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])) === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
