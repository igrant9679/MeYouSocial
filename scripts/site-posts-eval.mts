/** Posts from the company's own website, no database: `npm run eval:site-posts`. */
import { readFileSync } from "node:fs";
import { ideaSays, ideaVouches } from "../src/lib/idea-claims";
import { FROM_SITE, offeredLine, offersFrom, pagesToPick, PER_PAGE, SITE_IDEAS_PATH, startsTicked, whyFrom, PASSAGE_MAX, HOOK_MAX } from "../src/lib/site-posts";
import { SOURCE_LABEL } from "../src/lib/idea-history";
import { pageName } from "../src/lib/social/lead-to";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const U = "https://www.example.com";
const row = (path: string, title: string | null = null, kind?: "post" | "page") => ({ url: `${U}${path}`, title, kind });

const own = new Set(["example.com/blog/ours"]);
const rows = [row("/"), row("/rye-bread/", "Rye bread, baked slowly | Example Bakery"), row("/blog/one"), row("/blog/ours"), row("/blog"), row("/news/2026/05/"), row("/privacy-policy"), row("/category/bread"), row("/contact"), row("/about.pdf"),
  row("/rye-bread"), row("/a-loaf-for-monday", null, "post"), row("/careers"), row("/shop?color=red"), row("/contact-free-delivery")];
const { normalizeUrl } = await import("../src/lib/link-inventory");
const key = (p: string) => normalizeUrl(`${U}${p}`)!;
const pages = pagesToPick(rows, new Set([key("/blog/ours"), ...own]), new Map([[key("/"), 2]]), new Map([[key("/rye-bread"), "t1"], [key("/"), "t2"]]), pageName);
check("pages and posts are offered; lists, legal pages, files and what Publisher published aren't",
  pages.map((p) => new URL(p.url).pathname).join(" ") === "/rye-bread/ /blog/one /a-loaf-for-monday /contact-free-delivery /", pages.map((p) => p.url));
check("each address once, under its title, else its address as words", pages[0].name === "Rye bread, baked slowly" && pages.find((p) => p.url.endsWith("/blog/one"))?.name === "One" && pages.at(-1)?.name === "Home page", pages.map((p) => p.name));
check("posts are told from pages, also by the sitemap they stand in", pages.filter((p) => p.post).map((p) => p.url.slice(U.length)).join() === "/blog/one,/a-loaf-for-monday");
check("one that was used comes last, with how often", pages.at(-1)?.made === 2);
check("ticked at the start: each Topic's page, never one that was used", startsTicked(pages).join() === `${U}/rye-bread/`, startsTicked(pages));

const text = "# Rye bread\n\nWe rest the dough for 24 hours. It makes the crust sing.\n\n- **Free delivery** in Leeds on weekdays\n\nOrder now";
const P = [{ url: `${U}/rye`, name: "Rye", text }, { url: `${U}/cake`, name: "Cake", text: "Every birthday cake is baked the same morning it is eaten." }];
const say = (ideas: unknown[], taken = () => false as boolean) => offersFrom(JSON.stringify({ ideas }), P, [{ id: "t1" }], "", taken);
const good = { page: 1, hook: "Why a loaf that rests for 24 hours tastes better", passage: "We rest the dough for 24 hours. It makes the crust sing.", topic: 1 };
const one = say([good]);
check("an idea with a sentence that is on its page is kept, with its page and Topic", one?.length === 1 && one[0].url === `${U}/rye` && one[0].topicId === "t1" && one[0].passage === good.passage, one);
check("⚠ a sentence that isn't on the page, or is on another one, is not", say([{ ...good, passage: "We rest the dough for 48 hours." }, { ...good, page: 2 }])?.length === 0);
check("⚠ nor half a sentence", say([{ ...good, passage: "We rest the dough for 24" }])?.length === 0);
check("⚠ nor a hook with a figure the page doesn't state", say([{ ...good, hook: "87% of bakers rest the dough for a day" }])?.length === 0, say([{ ...good, hook: "87% of bakers rest the dough for a day" }]));
check("a line of a list loses its marks", say([{ ...good, hook: "Fresh bread without the walk to the shop", passage: "- **Free delivery** in Leeds on weekdays" }])?.[0]?.passage === "Free delivery in Leeds on weekdays");
check("⚠ a hook too long is left out, never cut", say([{ ...good, hook: `${"Rest the dough and wait a little. ".repeat(8)}` }])?.length === 0);
check("the same sentence or the same hook gives one idea", say([good, { ...good, hook: "Another way to say it, for the same sentence" }, { ...good, passage: "Free delivery in Leeds on weekdays" }])?.length === 1);
check("one that is on the board already is left out", say([good], () => true)?.length === 0);
const many = { url: `${U}/m`, name: "M", text: Array.from({ length: 6 }, (_, i) => `Loaf kind ${"abcdef"[i]} bakes in a stone oven here.`).join("\n") };
check("no more than a few from one page", offersFrom(JSON.stringify({ ideas: Array.from({ length: 6 }, (_, i) => ({ page: 1, hook: `Loaf kind ${"abcdef"[i]} and its oven`, passage: `Loaf kind ${"abcdef"[i]} bakes in a stone oven here.`, topic: 0 })) }), [many], [], "", () => false)?.length === PER_PAGE);
check("an answer that can't be read is null; an empty one is empty", offersFrom("Sorry, I can't.", P, [], "", () => false) === null && say([])?.length === 0);
check("an unknown Topic is none", say([{ ...good, topic: 9 }])?.[0]?.topicId === null);

check("the why fits its column, and its words are quoted", whyFrom("x".repeat(PASSAGE_MAX)).length <= 300 && whyFrom("Bread.") === "From the page: “Bread.”" && HOOK_MAX <= 240);
check("⚠ an approved idea from a page vouches for itself and is never marked as unsourced", ideaVouches(FROM_SITE) && !ideaSays({ title: "We baked 9,000 loaves", why: whyFrom("We baked 9,000 loaves."), source: FROM_SITE, fromVideo: false }, "", []).title);
check("the source has a name wherever ideas are listed", !!SOURCE_LABEL[FROM_SITE]);
check("how it ended, in a sentence", offeredLine(1, 1, []) === "1 post idea from 1 page. Nothing is saved until you approve." && /\/x couldn't be read, so it was left out/.test(offeredLine(3, 2, ["/x"])) && /Try other pages/.test(offeredLine(0, 2, [])));

const src = (f: string) => readFileSync(`src/${f}`, "utf8");
check("the New idea menu leads there", src("app/(app)/ideas/page.tsx").includes("SITE_IDEAS_PATH") && SITE_IDEAS_PATH === "/ideas/website");
check("⚠ the browser gets no server code: types only", !/^import (?!type)[^\n]*site-posts/m.test(src("components/SitePosts.tsx")));
check("⚠ the writer isn't told it is a feed's link, and the page goes through the placing that spares X", /\(site \? null : idea\.sourceUrl\)/.test(src("lib/social/drafting.ts")) && /site\?\.page\)/.test(src("lib/social/drafting.ts")));
console.log(bad ? `${bad} of ${n} failed` : `site-posts: ${n} checks passed`);
process.exit(bad ? 1 : 0);
