// Find a source for a claim (2026-12-26, the owner's "give me a way to find a source for Claims and Citations").
//
//   npx tsx scripts/find-source-eval.mts        (npm run eval:find-source)
//
// Pure functions from src/lib/find-source.ts: which pages are read, the part of a long page the model sees, a passage kept
// only when it is on the page, the figures it must give, and the line over the results. Exit 1 on any failure.
import { readFileSync } from "node:fs";
import { candidatesFrom, excerptFor, figuresIn, foundLine, MAX_PAGES, pagesToRead, queriesFrom, readFound, type Found, type PageRead } from "../src/lib/find-source";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`); }
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const hit = (url: string) => ({ url, title: "t" });

// ── Which pages ──────────────────────────────────────────────────────────────
const urls = (l: ReturnType<typeof pagesToRead>) => l.map((p) => p.url);
check("the searches take turns", same(urls(pagesToRead([[hit("https://a.org/1"), hit("https://b.org/1")], [hit("https://c.org/1")]], [])), ["https://a.org/1", "https://c.org/1", "https://b.org/1"]));
check("the same page once, whatever its tail", pagesToRead([[hit("https://a.org/x")], [hit("https://a.org/x/?utm=1#top")]], []).length === 1);
check("two to a site at most, six in all", pagesToRead([Array.from({ length: 5 }, (_, i) => hit(`https://a.org/${i}`))], []).length === 2 && pagesToRead([Array.from({ length: 12 }, (_, i) => hit(`https://s${i}.org/`))], []).length === MAX_PAGES);
check("never the company's own site, a forum or a social network", pagesToRead([[hit("https://blog.us.com/a"), hit("https://www.reddit.com/r/x"), hit("https://en.quora.com/x"), hit("https://www.linkedin.com/posts/x"), hit("https://x.com/a")]], ["us.com"]).length === 0);
check("a site whose name only ends like one is fine", pagesToRead([[hit("https://netflix.com/a")]], []).length === 1);
check("only web addresses that are safe as a link", pagesToRead([[hit("javascript:alert(1)"), hit('https://a.org/"x'), hit("ftp://a.org")]], []).length === 0);

// ── The part that is read ────────────────────────────────────────────────────
const filler = "Nothing about it here at all, only the weather and the garden. ".repeat(400);
const long = `${filler}In 2023 community foundations gave 13.1 billion dollars in grants. ${filler}`;
check("a long page is cut to the part about the claim", excerptFor(long, "Community foundations gave $13.1 billion in grants in 2023").includes("13.1 billion dollars") && excerptFor(long, "Community foundations gave $13.1 billion in grants in 2023").length <= 4500);
check("a short page is read whole", excerptFor("short", "claim") === "short");

// ── What is kept ─────────────────────────────────────────────────────────────
const claim = "In 2023, community foundations gave $13.1 billion in grants.";
const pages: PageRead[] = [
  { url: "https://a.org/report", title: "Report", text: "Summary. In 2023, **community foundations** gave $13.1 billion in [grants](https://a.org/g). More text.", published: "2024-05-01" },
  { url: "https://b.org/news", title: "News", text: "Community foundations gave billions in grants last year, a record for them.", published: null },
  { url: "https://c.org/other", title: "Other", text: "Community foundations gave $11 billion in grants in 2023, down on the year.", published: null },
];
const j = (o: unknown) => candidatesFrom(JSON.stringify(o), claim, pages);
const all = j({ pages: [
  { page: 3, verdict: "contradicts", passage: "Community foundations gave $11 billion in grants in 2023", why: "Another figure." },
  { page: 2, verdict: "supports", passage: "Community foundations gave billions in grants last year", why: "Says so." },
  { page: 1, verdict: "supports", passage: "In 2023, community foundations gave $13.1 billion in grants.", why: "States it." },
] });
check("best first: backs it, backs part, says something different", same(all?.map((c) => [c.site, c.verdict]), [["a.org", "supports"], ["b.org", "partly"], ["c.org", "contradicts"]]), all);
check("without the claim's figures it backs only part, and says which are missing", all?.[1].why === "The passage doesn't give the figures 2023 and 13.1.", all?.[1].why);
check("page marks don't hide a real passage", all?.[0].passage.includes("$13.1 billion") === true && all?.[0].published === "2024-05-01");
check("a passage that isn't on the page drops the page", same(j({ pages: [{ page: 1, verdict: "supports", passage: "Community foundations gave $13.1 billion, says the IRS", why: "" }] }), []));
check("a page we didn't read, a made-up verdict, a few words: dropped", same(j({ pages: [{ page: 9, verdict: "supports", passage: "In 2023, community foundations gave" }, { page: 1, verdict: "maybe", passage: "In 2023, community foundations gave" }, { page: 1, verdict: "supports", passage: "In 2023" }] }), []));
check("no pages is an answer; no JSON is not", same(j({ pages: [] }), []) && candidatesFrom("none", claim, pages) === null && candidatesFrom("{}", claim, pages) === null);
check("figures: commas, trailing zeros and full stops don't matter", same(figuresIn("1,200 people, 45.0% in 2023."), ["1200", "45", "2023"]), figuresIn("1,200 people, 45.0% in 2023."));

// ── The searches ─────────────────────────────────────────────────────────────
check("the model's searches, without quotation marks", same(queriesFrom('{"queries":["\\"community foundations\\" grants 2023 total","a","third one here","fourth one here"]}', claim), ["community foundations grants 2023 total", "third one here"]), queriesFrom('{"queries":["\\"community foundations\\" grants 2023 total","a","third one here","fourth one here"]}', claim));
check("none given: the claim itself", same(queriesFrom(null, claim), [claim]) && same(queriesFrom("sorry", claim), [claim]));

// ── The line over them ───────────────────────────────────────────────────────
const f = (o: Partial<Found>): Found => ({ at: "2026-12-26T00:00:00Z", read: 3, unread: [], candidates: [], problem: null, ...o });
const c = all!;
check("one backs it", foundLine(f({ candidates: c })) === "Read 3 pages: one backs the claim.", foundLine(f({ candidates: c })));
check("only part", foundLine(f({ candidates: [c[1]] })) === "Read 3 pages: none backs all of it, one backs part.");
check("something different says to check the sentence", foundLine(f({ candidates: [c[2]] })).includes("Check the sentence"));
check("nothing found says what to do", foundLine(f({ read: 1 })).startsWith("Read 1 page: none backs it. Try your own source"));
check("pages that couldn't be read are named", foundLine(f({ unread: ["x.org"] })).endsWith("x.org couldn't be read.") && foundLine(f({ read: 0, unread: ["x.org", "y.org"] })).startsWith("The search ran, but none"));
check("a search that couldn't run is said, never 'none backs it'", foundLine(f({ problem: "The web search didn't answer." })) === "The web search didn't answer.");
check("what is stored reads back; anything else is nothing", readFound(JSON.stringify(f({ candidates: c })))?.candidates.length === 3 && readFound("{") === null && readFound(null) === null && readFound(JSON.stringify(f({ candidates: [{ ...c[0], url: "javascript:x" }] })))?.candidates.length === 0);

// ── The wiring ───────────────────────────────────────────────────────────────
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const run = src("lib/find-source-run.ts");
check("looking never verifies a claim", !/verified: true/.test(run) && !run.includes("linkMarkerForClaim"));
check("placeholder results are never searched with, a placeholder model never believed", run.includes(".real)") && run.includes('res.provider === "mock"'));
check("what the web says is quoted as material", run.includes("QUOTED_MATERIAL_RULE") && run.includes("quoteForPrompt(p.title"));
const ui = src("components/SourceFinder.tsx");
check("a page that says something different can't be used", ui.includes('c.verdict !== "contradicts" && ('));
check("the button is on the article's Review and in the Inbox", src("app/(app)/blog/[id]/page.tsx").includes("<SourceFinder") && src("components/InboxItem.tsx").includes("<SourceFinder"));
check("Elsie's tool is marked as bringing outside text", /name: "find_claim_source"[\s\S]{0,700}outside:/.test(src("lib/assistant/tools.ts")));

console.log(`find a source: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
