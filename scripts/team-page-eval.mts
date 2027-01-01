/** The team's page (lib/social/team-page.ts): `npm run eval:team-page`. Pure. */
import { readFileSync } from "node:fs";
import { bioTag } from "../src/lib/link-in-bio";
import { STAGES } from "../src/lib/stages";
import { openedLine, placesOf, shareWindows, TEAM_MAX, openParts, saysOf, teamMessage, teamPosts, teamTag, withLeftOff, type TeamLegRow, type TeamRow } from "../src/lib/social/team-page";

let passed = 0, failed = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { if (ok) passed++; else { failed++; console.error(`✗ ${what}`, saw ?? ""); } };
const now = new Date("2027-01-10T12:00:00Z"), DAY = 86_400_000;
const leg = (provider: string, o: Partial<TeamLegRow> = {}): TeamLegRow => ({ provider, accountName: "Acme", text: null, firstComment: null, status: "posted", subFormat: null, options: null, platformPostUrl: `https://${provider}.example/1`, ...o });
const post = (id: string, days: number, o: Partial<TeamRow> = {}): TeamRow => ({ id, text: `Post ${id} says something.`, firstComment: null, sentAt: new Date(now.getTime() - days * DAY), campaign: null, targets: [leg("linkedin")], ...o });
const list = (rows: TeamRow[], off: string[] = []) => teamPosts(rows, new Set(off), now);
const ids = (rows: TeamRow[], off: string[] = []) => list(rows, off).map((p) => p.id).join();

// Where a post can be opened
check("a part that went out and has an address", placesOf([leg("linkedin"), leg("facebook")]).map((p) => p.label).join() === "LinkedIn,Facebook");
for (const status of ["pending", "failed"]) check(`not one that is ${status}`, placesOf([leg("linkedin", { status })]).length === 0);
for (const url of [null, "", "javascript:alert(1)", "http://linkedin.example/1", "nonsense"]) check(`not one whose address is ${url}`, placesOf([leg("linkedin", { platformPostUrl: url })]).length === 0);
check("not a story", placesOf([leg("instagram", { subFormat: "story" })]).length === 0);
check("…but a Reel", placesOf([leg("facebook", { subFormat: "reel" })]).length === 1);
check("not a Trial reel", placesOf([leg("instagram", { options: JSON.stringify({ instagram: { trial: "MANUAL" } }) })]).length === 0);
const tiktok = (o: object) => placesOf([leg("tiktok", { options: JSON.stringify({ tiktok: o }) })]).length;
check("a TikTok for everyone only", tiktok({ privacy: "PUBLIC_TO_EVERYONE" }) === 1 && tiktok({ privacy: "SELF_ONLY" }) === 0 && tiktok({ privacy: "PUBLIC_TO_EVERYONE", draft: true }) === 0);
for (const p of ["discord", "telegram", "whatsapp", "snapchat"]) check(`not ${p}: it may be for members only, or gone in a day`, placesOf([leg(p)]).length === 0);
check("a part is open or not as a whole", openParts([leg("linkedin"), leg("facebook", { status: "failed" }), leg("instagram", { subFormat: "story" })]).length === 1);
check("two accounts on one network say which", placesOf([leg("linkedin"), leg("linkedin", { accountName: "Foundation" })]).map((p) => p.label).join() === "LinkedIn (Acme),LinkedIn (Foundation)");
check("a name from before the move reads as today's", placesOf([leg("LINKEDIN")])[0].provider === "linkedin");

// Which posts
check("newest first", ids([post("a", 5), post("b", 1)]) === "b,a");
check("thirty days", ids([post("a", 29), post("b", 31)]) === "a");
check("none without a live address", ids([post("a", 1, { targets: [leg("linkedin", { status: "failed" })] }), post("b", 2)]) === "b");
check("one that went out on one network of two", list([post("a", 1, { targets: [leg("linkedin", { status: "failed" }), leg("facebook")] })])[0].places.length === 1);
check("the same words twice are listed once, the newer", ids([post("a", 9, { text: "Same words. #tag" }), post("b", 1, { text: "Same  words." })]) === "b");
check("posts without words are each listed", ids([post("a", 2, { text: "" }), post("b", 1, { text: "" })]) === "b,a");
check("left off is off", ids([post("a", 2), post("b", 1)], ["b"]) === "a");
check("…with its repeats", ids([post("a", 9, { text: "Same words." }), post("b", 1, { text: "Same words." })], ["b"]) === "");
check(`${TEAM_MAX} at most`, list(Array.from({ length: 15 }, (_, i) => post(`p${i}`, i))).length === TEAM_MAX);
check("its own text, unless every account got another", list([post("a", 1, { targets: [leg("linkedin", { text: "For LinkedIn." }), leg("facebook")] })])[0].words === "Post a says something."
  && list([post("a", 1, { targets: [leg("linkedin", { text: "For LinkedIn." })] })])[0].words === "For LinkedIn.");

check("⚠ never the words of a part that failed or was a story", list([post("a", 1, { targets: [leg("instagram", { text: "Story words.", subFormat: "story" }), leg("facebook", { text: "Failed words.", status: "failed" }), leg("linkedin", { text: "For LinkedIn." })] })])[0].words === "For LinkedIn.");
check("⚠ a repeat of one left off stays off, also when that one is long gone from the list", ids([post("a", 45, { text: "Same words." }), post("b", 1, { text: "Same words." })], ["a"]) === "");
check("the ones left off are each listed, however many", teamPosts(Array.from({ length: 14 }, (_, i) => post(`p${i}`, i, { text: "Same words." })), new Set(), now, true).length === 14);

// The page it links to
const linked = list([post("a", 1, { text: "Read this https://acme.org/guide?utm_source=linkedin&id=4.", campaign: "spring" })])[0];
check("the words stand without the link", !linked.words.includes("http"), linked.words);
check("no hole is left where the link stood", list([post("a", 1, { text: "One.\n\nhttps://a.org/\n\n#tag" })])[0].words === "One.\n\n#tag");
check("its visits count as the team's, in the post's campaign", linked.link === "https://acme.org/guide?id=4&utm_source=team&utm_medium=social&utm_campaign=spring", linked.link);
check("a link in the first comment counts", list([post("a", 1, { firstComment: "https://acme.org/x" })])[0].link?.startsWith("https://acme.org/x?utm_source=team") === true);
check("an account's own first comment counts, one of a failed part doesn't", list([post("a", 1, { targets: [leg("linkedin", { firstComment: "https://acme.org/own" })] })])[0].link?.startsWith("https://acme.org/own") === true
  && list([post("a", 1, { targets: [leg("linkedin"), leg("facebook", { status: "failed", firstComment: "https://acme.org/own" })] })])[0].link === null);
check("no link, none offered", list([post("a", 1)])[0].link === null);
check("the link-in-bio page's own tags are as they were", bioTag("https://a.org/", null) === "https://a.org/?utm_source=linkinbio&utm_medium=social&utm_campaign=link_in_bio" && teamTag("https://a.org/", null).endsWith("utm_campaign=team_sharing"));
check("the networks' own windows, the address whole inside", shareWindows("https://a.org/?x=1&y=2").every((w) => w.href.startsWith("https://") && w.href.endsWith("https%3A%2F%2Fa.org%2F%3Fx%3D1%26y%3D2")));

// The message
const msg = teamMessage(linked, "https://pub.example/t/tok");
check("the message quotes the post, names each place and the page", /^We posted this: "Read this/.test(msg) && msg.includes("LinkedIn: https://linkedin.example/1") && msg.endsWith("All our latest posts: https://pub.example/t/tok"), msg);
check("no link made, none mentioned", !teamMessage(linked, null).includes("All our latest"));
check("a post without words", teamMessage({ words: "", places: linked.places }, null).startsWith("We posted something new."));
check("a hashtag inside a sentence stays as its word, those at the end go", saysOf("Join us on #GivingTuesday for an hour. #Grants #AgenticAI") === "Join us on GivingTuesday for an hour.", saysOf("Join us on #GivingTuesday for an hour. #Grants #AgenticAI"));
const long = saysOf(`${"word ".repeat(60)}end.`);
check("one very long sentence is cut at a word, and shown as cut", long.endsWith("word…") && long.length <= 201, long);
check("its own quotes don't close the message's", teamMessage({ words: 'She said "yes" to it.', places: [] }, null).includes(`"She said 'yes' to it."`));

check("put off, put back, never twice", withLeftOff(["a"], "b", true).join() === "a,b" && withLeftOff(["a", "b"], "b", true).join() === "a,b" && withLeftOff(["a", "b"], "a", false).join() === "b");
check("the list stays short", withLeftOff(Array.from({ length: 300 }, (_, i) => `${i}`), "x", true).length === 200);
check("opened", openedLine(0, null) === "Nobody has opened it yet." && openedLine(1, "today") === "Opened 1 time, last today." && openedLine(4, null) === "Opened 4 times.");

// What the files promise
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const act = src("src/app/actions/team-page.ts");
check("every action is an admin's", (act.match(/export async function/g) ?? []).length === 3 && (act.match(/requireRole\("ADMIN"\)/g) ?? []).length === 3);
check("nothing here sends anything", !/sendNotification|sendMail|notify\(|publishSocialPost/.test(act + src("src/lib/social/team-page-data.ts")));
const page = src("src/app/t/[token]/page.tsx");
check("the public page reads nothing before the link opens", page.indexOf("openTeamPage(token)") < page.indexOf("teamCards(") && page.includes("if (!share) return"));
check("…and never prints a storage key", !/\{p\.picture\}|src=\{p\.picture/.test(page));
check("…and search engines leave it", /robots: \{ index: false/.test(page));
check("only its own kind opens it", /share\?\.kind === TEAM_KIND/.test(src("src/lib/social/team-page-data.ts")));
check("its pictures keep their own policy", src("src/lib/csp.ts").includes('"api/team-media/"'));
check("it is a Social posts tab", STAGES["/distribute"].tabs({ channelId: null, studio: false, admin: false, operator: false }).some((t) => t.href === "/social/team" && t.more));

console.log(failed ? `\n${failed} failed, ${passed} passed` : `team page: ${passed} checks passed`);
process.exit(failed ? 1 : 0);
