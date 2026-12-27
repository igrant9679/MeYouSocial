// Every network gets a full post (roadmap step 4, 2026-12-25): how a long post is cut into a thread, what each network's
// own fields send, and what a script's promotion posts open Compose with. Pure: no database, no network.
//
//   npm run eval:full-post

import { splitThread, takesThread, threadFor, threadProblem, threadText, tooLong, THREAD_MAX } from "../src/lib/social/thread";
import { TRIAL_ENDS, buildPlatformData, firstLinkIn, formatLabel, networkOptionsFromForm, readBoard, readTargetOptions, titledOptions } from "../src/lib/social/platform-options";
import { legProblem } from "../src/lib/social/validate";
import { legFailure, mayHavePosted } from "../src/lib/social/unknown-outcome";
import { postLength } from "../src/lib/social/text-length";
import { promoArticle, promoHref, promoSeed } from "../src/lib/script-promo";
import { fieldsFromLegs, NO_FIELDS } from "../src/lib/social/composer-keep";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};
const FIT = { split: "fit", number: true } as const;
const PLAIN = { split: "fit", number: false } as const;
const PARA = { split: "paragraph", number: true } as const;
const bare = (s: string) => s.replace(/\n\n\d+\/\d+$/, "");

// ── Cutting ──
const sentence = "Reviewers read every application twice before anybody scores it. ";
const long = (sentence.repeat(6).trim() + "\n\n").repeat(3).trim();
for (const net of ["twitter", "threads", "bluesky"]) {
  const parts = splitThread(net, long, FIT);
  const limit = net === "twitter" ? 280 : net === "threads" ? 500 : 300;
  check(`${net}: more than one post`, parts.length > 1, parts.length);
  check(`${net}: every post fits`, parts.every((p) => postLength(net, p) <= limit), parts.map((p) => postLength(net, p)));
  check(`${net}: nothing is lost or repeated`, parts.map(bare).join(" ").replace(/\s+/g, " ") === long.replace(/\s+/g, " "));
  check(`${net}: numbered to the end`, parts.every((p, i) => p.endsWith(`\n\n${i + 1}/${parts.length}`)));
  check(`${net}: cut at the end of a sentence`, parts.every((p) => /\.$/.test(bare(p))), parts.map((p) => bare(p).slice(-12)));
}
check("fits: one ordinary post", splitThread("twitter", "Short.", FIT).length === 1 && threadFor("twitter", "Short.", FIT) === null);
check("not asked: never a thread", threadFor("twitter", long, null) === null);
check("LinkedIn takes no thread", !takesThread("linkedin") && threadFor("linkedin", long, FIT) === null);
check("any case of the name", takesThread("TWITTER") && takesThread("X") && takesThread("Bluesky"));
check("numbers can be left off", splitThread("twitter", long, PLAIN).every((p) => !/\d+\/\d+$/.test(p)));
const url = "https://www.example.org/" + "a".repeat(400);
const linked = `${sentence.repeat(4)}${url} ${sentence.repeat(4)}`;
check("a link is never cut", splitThread("twitter", linked, FIT).some((p) => p.includes(url)));
check("X counts a long link as 23", splitThread("twitter", linked, FIT).every((p) => postLength("twitter", p) <= 280));
const blue = splitThread("bluesky", linked, FIT);
check("a link too long for Bluesky is said, not cut", /too long for Bluesky/.test(threadProblem("bluesky", blue) ?? "") && tooLong("bluesky", linked, FIT), threadProblem("bluesky", blue));
const word = "x".repeat(700);
check("one endless word is cut", splitThread("twitter", word, FIT).length === 3 && splitThread("twitter", word, FIT).map(bare).join("") === word);
const emoji = "👩‍👩‍👧‍👦".repeat(300);
check("an emoji is never split", splitThread("bluesky", emoji, FIT).map(bare).every((p) => p.replace(/👩‍👩‍👧‍👦/gu, "") === ""));
const listed = "Steps:\n1. Open the form.\n2. Read it.\n" + sentence.repeat(6);
check("a list's number stays with its line", !splitThread("twitter", listed, FIT).some((p) => /(^|\n)\d+\.$/.test(bare(p))));
check("past the most posts it is refused", new RegExp(`at most ${THREAD_MAX}`).test(threadProblem("twitter", splitThread("twitter", sentence.repeat(200), FIT)) ?? ""));
check("tooLong: off is long, on is fine", tooLong("twitter", long, null) && !tooLong("twitter", long, FIT) && !tooLong("linkedin", long, null));

const written = "First idea.\n\nSecond idea.\n\nThird idea.";
check("paragraph: a post each, even when all would fit", splitThread("twitter", written, PARA).length === 3 && bare(splitThread("twitter", written, PARA)[1]) === "Second idea.");
check("paragraph: its own numbers are kept, not doubled", splitThread("twitter", "1/ One.\n\n2/ Two.", PARA).join("|") === "1/ One.|2/ Two.");
check("paragraph: a long one is cut too", splitThread("twitter", `Hook.\n\n${sentence.repeat(8)}`, PARA).length > 2);

// ── A model's thread, as text ──
check("tweets told apart by 1/", threadText("1/ Hook here.\nMore of it.\n\n2/ Next.\n\nStill two.\n\n3/ Last.") === "Hook here.\nMore of it.\n\nNext.\nStill two.\n\nLast.", threadText("1/ Hook here.\nMore of it.\n\n2/ Next.\n\nStill two.\n\n3/ Last."));
check("tweets told apart by Tweet 1:", threadText("**Tweet 1:** Hook.\n\n**Tweet 2:** Next.") === "Hook.\n\nNext.", threadText("**Tweet 1:** Hook.\n\n**Tweet 2:** Next."));
check("1/5 numbers", threadText("1/5 A.\n\n2/5 B.") === "A.\n\nB.", threadText("1/5 A.\n\n2/5 B."));
check("no numbers: blank lines", threadText("A.\n\nB.\n\n---\n\nC.") === "A.\n\nB.\n\nC.", threadText("A.\n\nB.\n\n---\n\nC."));
check("a line that opens with a figure isn't a post", threadText("5 things to know.\nRead on.\n\n3 in 4 reviewers agree.") === "5 things to know.\nRead on.\n\n3 in 4 reviewers agree.");

// ── The networks' own fields ──
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const yt = networkOptionsFromForm(form({ fields_YOUTUBE: "1", youtube_title: `  A  title ${"y".repeat(120)}` }), "youtube", "r1");
check("youtube: one line, at most 100", yt.youtube?.title.length === 100 && yt.youtube.title.startsWith("A title"), yt);
check("an emptied box clears the field", networkOptionsFromForm(form({ fields_YOUTUBE: "1", youtube_title: " " }), "youtube", "r1", yt).youtube === undefined);
check("a card not on the form leaves it", networkOptionsFromForm(form({}), "youtube", "r1", yt).youtube?.title === yt.youtube?.title);
const pinForm = form({ fields_PINTEREST: "1", pinterest_board_r1: "111", pinterest_boardname_r1: "Grants", pinterest_board_r2: "222", pinterest_boardname_r2: "Other", pinterest_title: "Pin", pinterest_link: "https://example.org/a" });
check("pinterest: each account its own board", networkOptionsFromForm(pinForm, "pinterest", "r1").pinterest?.board?.id === "111" && networkOptionsFromForm(pinForm, "pinterest", "r2").pinterest?.board?.name === "Other");
check("pinterest: only web addresses", networkOptionsFromForm(form({ fields_PINTEREST: "1", pinterest_link: "javascript:alert(1)" }), "pinterest", "r1").pinterest === undefined);
check("a board id is digits", readBoard("12a", "x") === null && readBoard("", "x") === null && readBoard("12", "")?.name === "a board");
const th = networkOptionsFromForm(form({ fields_TWITTER: "1", thread_TWITTER: "paragraph" }), "twitter", "r1");
check("thread: on, not numbered", th.thread?.split === "paragraph" && th.thread.number === false, th);
check("thread: off clears it", networkOptionsFromForm(form({ fields_TWITTER: "1" }), "twitter", "r1", th).thread === undefined);
check("stored options: a broken thread is no thread", readTargetOptions('{"thread":{"split":"odd"}}').thread === undefined && readTargetOptions('{"thread":{"split":"fit"}}').thread?.number === true);
const legs = fieldsFromLegs([{ provider: "pinterest", accountRow: "r1", options: networkOptionsFromForm(pinForm, "pinterest", "r1") }, { provider: "twitter", accountRow: "r3", options: th }]);
check("the editor reads back what was saved", legs.boards.r1?.id === "111" && legs.pinterestTitle === "Pin" && legs.threads.TWITTER?.split === "paragraph");
check("the shared empty fields stay empty", Object.keys(NO_FIELDS.boards).length === 0 && Object.keys(NO_FIELDS.threads).length === 0);

const base = { firstComment: null, isVideo: false, hasMedia: true };
const sent = (provider: string, options: object, more: object = {}) => buildPlatformData({ ...base, provider, subFormat: null, options, ...more });
check("sent: youtube title", sent("youtube", { youtube: { title: "T" } })?.title === "T");
check("sent: a Reel's title on a Reel only", sent("facebook", { facebook: { title: "R" } }, { subFormat: "reel" })?.title === "R" && sent("facebook", { facebook: { title: "R" } }) === null);
const pin = sent("pinterest", { pinterest: { board: { id: "1", name: "n" }, title: "P", link: "" } }, { pinLink: "https://e.org", usualBoard: { id: "9", name: "u" } });
check("sent: a pin's board, title and link", pin?.boardId === "1" && pin.title === "P" && pin.link === "https://e.org", pin);
check("sent: the usual board when none is named", sent("pinterest", {}, { usualBoard: { id: "9", name: "u" } })?.boardId === "9");
check("sent: nothing asked, nothing sent", sent("youtube", {}) === null && sent("pinterest", {}) === null);
check("a title never reaches a network without one", sent("linkedin", { youtube: { title: "T" }, pinterest: { board: null, title: "P", link: "" } }) === null);
check("the first link in a text", firstLinkIn("See https://a.org/x, then https://b.org") === "https://a.org/x" && firstLinkIn("none") === null);
check("posts nobody composed: titles where one shows", JSON.parse(titledOptions("youtube", "An  article")!).youtube.title === "An article" && JSON.parse(titledOptions("Pinterest", "A")!).pinterest.title === "A" && titledOptions("linkedin", "A") === null && titledOptions("youtube", " ") === null);

// ── The one set of rules ──
const leg = (provider: string, options: object | null) => ({ provider, text: null, mediaKeys: null, subFormat: null, options: options ? JSON.stringify(options) : null });
check("rules: long for X is refused, and names the thread", /send it as a thread/.test(legProblem(leg("twitter", null), { text: long, mediaKeys: null }) ?? ""));
check("rules: as a thread it goes", legProblem(leg("twitter", { thread: FIT }), { text: long, mediaKeys: null }) === null);
check("rules: LinkedIn is never told of a thread", !/thread/.test(legProblem(leg("linkedin", null), { text: "x".repeat(3001), mediaKeys: null }) ?? "thread"));
const half = legFailure("Threads would not accept this item.", true);
check("a failed thread may be half out", mayHavePosted(half) && half.startsWith("Threads would not accept this item. "), half);
check("any other failure is as it was", legFailure("Refused.", false) === "Refused.");
check("the reason is never too long to keep", legFailure("z".repeat(900), true).length <= 500 && legFailure("z".repeat(900), false).length === 500);

// ── Trial reels on Instagram (2026-12-26) ──
const tr = networkOptionsFromForm(form({ fields_INSTAGRAM: "1", instagram_trial: "SS_PERFORMANCE" }), "instagram", "r1");
check("trial: picked, cleared, left alone, never a value Instagram doesn't know", tr.instagram?.trial === "SS_PERFORMANCE" && networkOptionsFromForm(form({ fields_INSTAGRAM: "1" }), "instagram", "r1", tr).instagram === undefined && networkOptionsFromForm(form({}), "instagram", "r1", tr).instagram?.trial === "SS_PERFORMANCE" && networkOptionsFromForm(form({ fields_INSTAGRAM: "1", instagram_trial: "yes" }), "instagram", "r1").instagram === undefined);
check("trial: sent as Zernio documents it, both ways it can end", TRIAL_ENDS.every((t) => JSON.stringify(sent("instagram", { instagram: { trial: t.value } })) === `{"trialParams":{"graduationStrategy":"${t.value}"}}`));
check("trial: a normal Reel says nothing of it, and no other network does", sent("instagram", {}) === null && !("trialParams" in (sent("facebook", tr, { subFormat: "reel" }) ?? {})) && !("trialParams" in (sent("tiktok", tr) ?? {})));
const trialLeg = (subFormat: string | null = null) => ({ ...leg("instagram", tr), subFormat });
const said = (keys: string[], subFormat: string | null = null) => legProblem(trialLeg(subFormat), { text: "Hi", mediaKeys: JSON.stringify(keys), videos: { drive1: 12 } });
check("trial: one video goes, also one whose name doesn't say it is", said(["a.mp4"]) === null && said(["drive1"]) === null);
check("trial: refused where Instagram would post it to followers", /a picture/.test(said(["a.png"]) ?? "") && /2 files/.test(said(["a.mp4", "b.png"]) ?? "") && /no video/.test(said([]) ?? "") && /Story/.test(said(["a.mp4"], "story") ?? ""));
check("trial: the same files without it are fine", legProblem(leg("instagram", null), { text: "Hi", mediaKeys: '["a.mp4","b.png"]' }) === null);
check("trial: the editor reads it back, and it is named", fieldsFromLegs([{ provider: "instagram", accountRow: "r1", options: tr }]).instagramTrial === "SS_PERFORMANCE" && NO_FIELDS.instagramTrial === undefined && formatLabel("Instagram", null, JSON.stringify(tr)) === "Trial reel" && formatLabel("instagram", "story", null) === "Story" && formatLabel("instagram", null, null) === null);

// ── A script's promotion posts ──
const accounts = [{ id: "a", provider: "twitter" }, { id: "b", provider: "linkedin" }, { id: "c", provider: "twitter" }];
const seed = promoSeed("social_twitter", "1/ One.\n\n2/ Two.", accounts);
check("X thread: its accounts, the thread on", seed?.accountIds.join() === "a,c" && seed.fields.threads.TWITTER?.split === "paragraph" && seed.text === "One.\n\nTwo.", seed);
check("X thread: goes out as it was written", threadFor("twitter", seed!.text, seed!.fields.threads.TWITTER)?.length === 2);
check("LinkedIn: its account, no thread", promoSeed("social_linkedin", " Post ", accounts)?.accountIds.join() === "b" && promoSeed("social_linkedin", " Post ", accounts)?.text === "Post");
check("nothing written, or not a post: nothing", promoSeed("social_linkedin", " ", accounts) === null && promoSeed("titles", "A", accounts) === null);
check("the address", promoHref("s1", "social_linkedin") === "/social/compose?script=s1&promo=social_linkedin");
check("article: its heading is the title", promoArticle("# The **title**\n\nText.", "Script").title === "The title" && promoArticle("# T\n\nText.", "S").markdown === "Text.");
check("article: else the script's", promoArticle("## Part\n\nText.", "Script").title === "Script" && promoArticle("## Part\n\nText.", "S").markdown.startsWith("## Part"));

console.log(`full post: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
