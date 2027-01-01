/** Where the engine's posts lead (src/lib/social/lead-to.ts). Pure: `npm run eval:lead-to`. */
import { readFileSync } from "node:fs";
import { leadComment, leadLine, leadPlace, pageAddress, pageName, pagesInTurn, reachLine, readLeadTo, suggestLeads, withLead, type LeadPage, type LeadTo } from "../src/lib/social/lead-to";
import { firstLinkIn, readTargetOptions, splitLinks } from "../src/lib/social/platform-options";
import { applyUtm, UTM_DEFAULTS } from "../src/lib/social/utm-apply";
import { postLength } from "../src/lib/social/text-length";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

// ── Addresses ──
check("an address without https is made whole", pageAddress("example.com/rye") === "https://example.com/rye", pageAddress("example.com/rye"));
check("spaces around it don't matter", pageAddress("  https://example.com/a ") === "https://example.com/a");
for (const b of ["", "rye bread", "javascript:alert(1)", "ftp://example.com/x", "localhost", "http://user:pw@example.com/", "mailto:a@example.com", "http://127.0.0.1/"]) check(`refused: ${b || "(empty)"}`, pageAddress(b) === null, pageAddress(b));
const bracket = pageAddress("https://example.com/rye_(bread)")!;
check("one with brackets is a whole link to everything that cuts links out of a text", firstLinkIn(`See\n${bracket}`) === bracket, bracket);

// ── What is stored ──
check("nothing stored is off", !readLeadTo("").on && !readLeadTo("not json").on && !readLeadTo("[]").on && !readLeadTo("7").on);
check("a stored page that isn't one is dropped", readLeadTo('{"on":true,"page":{"url":"javascript:1"},"topics":{"a":5,"b":{"url":"https://example.com/b"}}}').page === null && Object.keys(readLeadTo('{"topics":{"a":5,"b":{"url":"https://example.com/b"}}}').topics).join() === "b");
const rye: LeadPage = { url: "https://example.com/rye", title: "Rye bread" }, home: LeadPage = { url: "https://example.com/", title: "Example Bakery" };
const to: LeadTo = { on: true, x: false, page: home, topics: { t1: rye } };
check("its Topic's own page first, then the one for the rest", pagesInTurn(to, "t1").map((p) => p.url).join() === `${rye.url},${home.url}`);
check("a post with no Topic, or a Topic with none, gets the one for the rest", pagesInTurn(to, null)[0] === home && pagesInTurn(to, "zz")[0] === home);
check("off is off", pagesInTurn({ ...to, on: false }, "t1").length === 0);
check("the same page twice is tried once", pagesInTurn({ ...to, topics: { t1: home } }, "t1").length === 1);

// ── Names ──
check("a page's name without the company's", pageName("Grant software | Example Inc.") === "Grant software" && pageName("Home - Example Bakery") === "Example Bakery" && pageName("Rye – Example") === "Rye");
check("a hyphen inside a word isn't a cut", pageName("Long-term rye") === "Long-term rye");
check("no name rather than a poor one", pageName("Home") === null && pageName("") === null && pageName("x".repeat(200)) === null);
check("the comment holds the page's own words and the link, and none of ours", leadComment(rye) === "Rye bread\nhttps://example.com/rye" && leadComment({ ...rye, title: null }) === rye.url);

// ── Where it goes ──
const TEXT = "Rye takes a night.\n\nStart it before bed.\n\n#bread #rye";
const legs = ["linkedin", "facebook", "instagram", "twitter", "threads", "bluesky", "pinterest", "googlebusiness"].map((provider) => ({ provider, accountId: provider, options: provider === "pinterest" ? JSON.stringify({ pinterest: { board: null, title: "Rye", link: "" } }) : null }));
const got = Object.fromEntries(withLead(TEXT, legs, rye, { x: false }).map((l) => [l.provider, l as typeof l & { text?: string; firstComment?: string }]));
check("LinkedIn and Facebook: the first comment, the post's text untouched", ["linkedin", "facebook"].every((p) => got[p].firstComment === leadComment(rye) && !got[p].text));
check("Threads and Bluesky: in the text, above the hashtags", ["threads", "bluesky"].every((p) => got[p].text === "Rye takes a night.\n\nStart it before bed.\n\nhttps://example.com/rye\n\n#bread #rye"), got.threads);
check("Pinterest: the pin's link, its title kept", readTargetOptions(got.pinterest.options).pinterest?.link === rye.url && readTargetOptions(got.pinterest.options).pinterest?.title === "Rye");
check("Instagram, X and Google Business: nothing", ["instagram", "twitter", "googlebusiness"].every((p) => JSON.stringify(got[p]) === JSON.stringify(legs.find((l) => l.provider === p))));
check("X once it is ticked", leadPlace("twitter", true) === "text" && leadPlace("twitter", false) === null);
check("no page, no change", JSON.stringify(withLead(TEXT, legs, null, { x: true })) === JSON.stringify(legs));
check("a post with a link of its own is left alone", withLead(`${TEXT}\nhttps://example.com/other`, legs, rye, { x: true }).every((l) => !("firstComment" in l) && !("text" in l)));
const mine = withLead(TEXT, [{ provider: "linkedin", firstComment: "Ask us" }, { provider: "pinterest", options: JSON.stringify({ pinterest: { board: null, title: "", link: "https://example.com/pin" } }) }, { provider: "threads", text: "Own words https://example.com/z" }], rye, { x: false });
check("nor a leg that has its own comment, pin link or link", mine[0].firstComment === "Ask us" && readTargetOptions(mine[1].options).pinterest?.link === "https://example.com/pin" && mine[2].text === "Own words https://example.com/z");

// ── Lengths count what goes out, tags and all ──
const tag = (t: string, p: string) => applyUtm(t, { ...UTM_DEFAULTS, enabled: true, campaign: "spring-2027" }, p);
const long = `${"Rye bread wants time and water. ".repeat(7).trim()}\n\n#bread`;
const [blue, x] = withLead(long, [{ provider: "bluesky" }, { provider: "twitter" }], { url: "https://example.com/all-our-rye-breads", title: null }, { x: true, tag }) as { text?: string }[];
check("Bluesky's 300 count the tagged link, so a post it would break goes without", !blue.text && postLength("bluesky", long) < 300);
check("X counts any link as 23, so the same post takes it", !!x.text && postLength("twitter", tag(x.text, "twitter")) <= 280);
check("without tags Bluesky takes it", !!(withLead(long, [{ provider: "bluesky" }], rye, { x: false }) as { text?: string }[])[0].text);
check("the link is whole when a send moves it or tags it", splitLinks(got.threads.text!).links[0] === rye.url && tag(leadComment(rye), "linkedin").includes("https://example.com/rye?utm_source=linkedin"));

// ── A page for each Topic ──
const rows = ["/", "/solutions/grants-management", "/solutions/scholarships", "/solutions/fellowships", "/about", "/software", "/privacy", "/blog/grants-management-tips", "/contact"].map((p) => ({ url: `https://example.com${p}`, title: null as string | null }));
const named = (name: string, keywords: string[] = [], r: typeof rows = rows) => suggestLeads([{ id: "a", name, keywords }], r, new Set()).a;
check("the page about it", named("Grant Management") === "https://example.com/solutions/grants-management" && named("Scholarship Programs") === "https://example.com/solutions/scholarships", [named("Grant Management"), named("Scholarship Programs")]);
check("none rather than a poor one", named("Employee recognition software") === undefined && named("Sourdough") === undefined, named("Employee recognition software"));
check("never a post, a policy or the home page", named("Privacy") === undefined && named("Blog tips") === undefined);
check("related phrases alone don't make a fit", named("Sourdough", ["scholarships"]) === undefined);
// Real Topics are often a sentence long; the first version guessed nothing for any of them.
const more = [...rows, ...["/partners/ovenly", "/ai", "/partners/humanitarian-ai", "/services/ai-automation", "/awards-management-software", "/reporting"].map((p) => ({ url: `https://example.com${p}`, title: null }))];
check("a name among generic words", named("Ovenly school platform", [], more) === "https://example.com/partners/ovenly", named("Ovenly school platform", [], more));
check("of several pages with the word, the one about nothing else", named("AI and agentic AI in grants, scholarship and awards management", [], more) === "https://example.com/ai", named("AI and agentic AI in grants, scholarship and awards management", [], more));
check("a word the name repeats counts more", named("Full award lifecycle: Pre-Award → Award → Post-Award → Financial Reporting", [], more) === "https://example.com/awards-management-software", named("Full award lifecycle: Pre-Award → Award → Post-Award → Financial Reporting", [], more));
check("a generic word alone is no fit", named("Employee recognition software", [], more) === undefined && named("Management tools", [], more) === undefined, named("Employee recognition software", [], more));
check("a page's title counts too", named("Award reviews", [], [...rows, { url: "https://example.com/p/17", title: "Review awards in one place" }]) === "https://example.com/p/17");

// ── What it says ──
const FOUR = ["t1", "t2", "t3", "t4"];
check("the line", leadLine({ ...to, on: false }, FOUR) === "No link" && leadLine(to, FOUR) === "A page for 1 Topic, the rest to example.com" && leadLine({ ...to, topics: {} }, FOUR) === "All to example.com" && leadLine(to, ["t1"]) === "A page for every Topic", [leadLine(to, FOUR), leadLine(to, ["t1"])]);
check("a paused Topic's page isn't counted", leadLine({ ...to, topics: { t1: rye, t9: { ...rye, gone: "2027-01-01" } } }, FOUR) === "A page for 1 Topic, the rest to example.com" && leadLine({ ...to, topics: { t9: rye } }, FOUR) === "All to example.com");
check("which accounts carry it", reachLine(["linkedin", "facebook", "facebook", "instagram"], false).text === "Of your accounts, LinkedIn and Facebook will carry it. Instagram won't." && /^All your accounts.*X/.test(reachLine(["twitter"], true).text) && reachLine(["twitter"], false).none && reachLine([], true).none && !reachLine(["threads"], false).none, [reachLine(["linkedin", "facebook", "facebook", "instagram"], false), reachLine(["twitter"], true)]);
check("a page that is gone is said", leadLine({ ...to, page: { ...home, gone: "2027-01-01" } }, FOUR).endsWith("One page is gone"));

// ── Wired in ──
check("both writers put it on, and the rules are read with it", ["drafting", "autogen"].every((f) => { const s = src(`lib/social/${f}.ts`); return s.includes("leadFor(") && s.includes("targets: legs,") && (s.includes("create: legs(text),") || (s.includes("legs: legs(text)") && s.includes("create: legs,"))); }));
check("an article's share and a feed's item keep their own link", /const lead = link \? null : await leadFor/.test(src("lib/social/drafting.ts")));
check("only an admin sets it, or reads the site for it", /requireRole\("ADMIN"\)/.test(src("app/actions/post-choices.ts")) && /requireRole\("ADMIN"\)/.test(src("app/api/social/lead-pages/route.ts")));

console.log(`lead-to: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
