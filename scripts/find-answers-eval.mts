import * as F from "../src/lib/find-answers";
import { addSuggested, answeredBy, notSaved, readSuggested, sameAs, saidBy } from "../src/lib/ask-expert";

/** Look for the answers ourselves, the pure half: `npm run eval:find-answers`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const site = "https://www.example.org";
const rows = [
  { url: `${site}/`, title: "Example" },
  { url: `${site}/registrar-uploads/`, title: "Registrar file uploads | Example Scholarship" },
  { url: `${site}/registrar-uploads/?a=1`, title: "The same page" },
  { url: `${site}/team`, title: "Our people, scholarship staff" },
  { url: `${site}/blog/ai-article`, title: "Registrar file formats explained" },
  ...Array.from({ length: 20 }, (_, i) => ({ url: `${site}/news/scholarship-${i}`, title: `Scholarship news ${i}` })),
];
const qs = ["What file formats do you accept for registrar uploads?", "How long does scholarship renewal take?"];
const picked = F.pagesFor(qs, rows, new Set(["https://example.org/blog/ai-article"])).map((r) => r.url);
check("the page about the question comes first", picked[0] === `${site}/registrar-uploads/`, picked);
check("the same page once, at most eight", picked.filter((u) => u.includes("registrar-uploads")).length === 1 && picked.length <= F.MAX_PAGES);
check("⚠ an article Publisher published is never read", !picked.some((u) => u.includes("ai-article")));
check("no shared word: the pages that say what the company does", JSON.stringify(F.pagesFor(["Was kostet das?"], [{ url: `${site}/news/x`, title: "News" }, { url: `${site}/features`, title: "Features" }], new Set()).map((r) => r.url)) === JSON.stringify([`${site}/features`]));
check("another alphabet is read too", F.pagesFor(["Какие форматы файлов?"], [{ url: `${site}/a`, title: "Форматы файлов" }], new Set()).length === 1);
// The shape of a real site: a few pages that say what the company does, hundreds of posts, and no titles (a sitemap has none).
const big = [`${site}/`, `${site}/features`, `${site}/pricing`, `${site}/use-cases`, `${site}/privacy-policy`, `${site}/contact`, ...Array.from({ length: 300 }, (_, i) => `${site}/blog/how-to-show-success-rates-${i}`), `${site}/blog/registrar-files-for-scholarship-renewals`].map((url) => ({ url, title: null }));
const chosen = F.pagesFor(["Can you show a client's success rate?", "Which registrar files do scholarship renewals need?", "What prices do you charge?"], big, new Set()).map((r) => r.url.slice(site.length));
check("⚠ the pages that say what the company does are always read, posts only when two words fit", ["/", "/features", "/pricing", "/use-cases", "/blog/registrar-files-for-scholarship-renewals"].every((u) => chosen.includes(u)) && !chosen.includes("/contact") && !chosen.includes("/privacy-policy"), chosen);
// A site that keeps its posts at the top level: only its sitemap says which are posts.
check("a sitemap's name says what it lists", [["wp-sitemap-posts-page-1.xml", "page"], ["page-sitemap.xml", "page"], ["post-sitemap2.xml", "post"], ["wp-sitemap-posts-post-1.xml", "post"], ["category-sitemap.xml", "post"], ["sitemap.xml", undefined], ["postage-sitemap.xml", undefined]].every(([f, k]) => F.sitemapKind(`${site}/${f}`) === k));
const flat: F.PageRow[] = [{ url: `${site}/`, title: null }, { url: `${site}/secrets-to-success/`, title: "Recorded by WordPress" }, ...["", "secrets-to-success/", "best-design-services/"].map((u) => ({ url: `${site}/${u}`, title: null, kind: "post" as const })), { url: `${site}/team/`, title: null, kind: "page" as const }];
check("⚠ a post at the top level is no page about the company, whatever its name; the home page always is", JSON.stringify(F.pagesFor([], flat, new Set()).map((r) => r.url.slice(site.length))) === JSON.stringify(["/", "/team/"]));
check("without a sitemap that says so, a short name goes before a headline", F.pagesFor([], [{ url: `${site}/how-to-choose-the-best-design-services-for-you/`, title: null }, { url: `${site}/services/`, title: null }], new Set())[0].url.endsWith("/services/"));
check("⚠ WordPress files every type under \"posts\": services and products are no posts", ["service", "product", "case-study"].every((t) => F.sitemapKind(`${site}/wp-sitemap-posts-${t}-1.xml`) === undefined) && F.sitemapKind(`${site}/wp-sitemap-posts-news-1.xml`) === "post");
const abroad = (paths: string[], max = 5) => F.pagesFor([], ["", ...paths].map((u) => ({ url: `${site}/${u}`, title: null })), new Set(), max).map((r) => decodeURIComponent(r.url.slice(site.length + 1)));
check("⚠ a site in another language: what it does is read, not its terms", JSON.stringify(abroad(["agb/", "impressum/", "datenschutzerklärung/", "kontakt/", "karriere/", "aktuelles/neu/", "leistungen/", "über-uns/"])) === JSON.stringify(["", "leistungen/", "über-uns/"]) && abroad(["mentions-legales/", "cgv/", "notre-equipe/", "nos-tarifs/"], 2)[1] === "nos-tarifs/" && abroad(["aviso-legal/", "contacto/", "equipo/", "servicios/"]).join() === ",servicios/,equipo/", abroad(["agb/", "impressum/", "datenschutzerklärung/", "kontakt/", "karriere/", "aktuelles/neu/", "leistungen/", "über-uns/"]));
const left = (passage: string, ...answers: string[]) => F.leftOutOf(passage, "Baking bread with schools", ["What did you try?", "How long did it take?", "What did they say?"], answers);
check("⚠ an answer the passage doesn't use is named, by its own words and not the article's", JSON.stringify(left("<p>We tested rye loaves with a school, and it took three weeks. The bread rose.</p>", "We tested rye loaves.", "About three weeks.", "They liked the bread.")) === JSON.stringify(["They liked the bread."]));
check("…one it tells in part isn't, nor one with no words of its own, nor a blank", !left("<p>The pupils liked it, and we tested rye.</p>", "We tested rye loaves.", "Yes.", "They liked the bread.").length && !left("<p>We tested rye.</p>", "We tested rye loaves.", "", "").length);
check("singular and plural meet", F.wordsShared("prices invoices services rates processes files", "price invoice service rate process file") === 6);
check("an abbreviation counts", F.wordsShared("Do you accept CSV or XML?", "csv only") === 1);
check("a page is named as a person says it", F.pageLabel(`${site}/registrar-uploads/`) === "example.org/registrar-uploads" && F.pageLabel(`${site}/`) === "example.org");

const sources = [{ label: "example.org/registrar-uploads", url: `${site}/registrar-uploads/`, text: "Uploads.\n\n**Registrars** can send us CSV or [XLSX files](https://x.test) by SFTP. We match them nightly." }, { label: "your document “Guide”", url: null, text: "Renewal takes three days for most funds." }];
const reply = (answers: unknown) => `Here: ${JSON.stringify({ answers })}`;
const got = F.answersFrom(reply([
  { question: 1, source: 1, passage: "Registrars can send us CSV or XLSX files by SFTP." },
  { question: 1, source: 2, passage: "Renewal takes three days for most funds." },
  { question: 2, source: 2, passage: "Renewal takes two days for most funds." },
]), 2, sources)!;
check("words on the page are kept, with the page", got[0]?.a === "Registrars can send us CSV or XLSX files by SFTP." && got[0].by === "example.org/registrar-uploads" && got[0].url === `${site}/registrar-uploads/`, got);
check("⚠ words that aren't in the source are dropped", got[1] === null);
check("a source or question that isn't there is dropped", F.answersFrom(reply([{ question: 9, source: 1, passage: "Registrars can send us CSV" }, { question: 1, source: 7, passage: "Registrars can send us CSV" }]), 2, sources)!.every((x) => x === null));
check("a scrap or a whole page is no answer", F.answersFrom(reply([{ question: 1, source: 1, passage: "CSV" }]), 1, sources)![0] === null);
check("a reply that can't be read is said, not taken as nothing found", F.answersFrom("Sorry, I can't.", 1, sources) === null && F.answersFrom("{\"answers\":3}", 1, sources) === null);

const words = (text: string, passage: string) => F.answersFrom(reply([{ question: 1, source: 1, passage }]), 1, [{ label: "p", url: null, text }])?.[0]?.a ?? null;
check("⚠ half a sentence is refused: it can say the opposite", words("We do not store card data on our servers.", "store card data on our servers.") === null && words("We store card data only when you ask.", "We store card data") === null);
check("a whole sentence, line, list item or cell is kept", words("Hello. We do not store card data. Bye.", "We do not store card data") !== null && words("Price\n$49 a month\nBuy", "$49 a month") === "$49 a month" && words("* CSV and XLSX files\n* PDF", "CSV and XLSX files") !== null && words("Formats | CSV, XLSX files | nightly", "CSV, XLSX files") !== null);
check("a scrap without a figure is no answer", words("Yes\nNo", "Yes") === null);
check("marks nobody sees make no difference", words("We\u00a0match files night\u00adly\u200b, not hourly.", "We match files nightly, not hourly.") !== null && words("A state‑of‑the‑art tool…", "A state-of-the-art tool...") !== null);
check("the page's own quotes stay; the model's go", words('We call the product "LevelUp".', 'We call the product "LevelUp".') === 'We call the product "LevelUp".' && words("Uploads run nightly.", '"Uploads run nightly."') === "Uploads run nightly.");
check("a cell and an escape read as words", words("Rate | 20\\% off", "Rate | 20\\% off") === "Rate, 20% off", words("Rate | 20\\% off", "Rate | 20\\% off"));
check("a bad escape is mended, and a reply cut short keeps its whole answers", F.jsonList('{"answers":[{"question":1,"source":1,"passage":"costs \\$5"}]}', "answers")?.length === 1 && F.jsonList('{"answers":[{"question":1,"source":1,"passage":"a"},{"question":2,"sou', "answers")?.length === 1);

const bank = ["On “A” — How many?\nI ran 40 audits.\n\nWith a second paragraph.", "On “A” — When? (answered by Kira)\nIn May.\n\nOn “B” — Where? (from example.org/x)\nOnline."].join("\n\n");
const people = F.expertSources([{ name: "Jane", answers: [bank, "Typed in the profile."] }]);
check("⚠ earlier answers are read by who said them, and a page's words are nobody's", people.length === 2 && people[0].who === "Jane" && people[0].text.includes("second paragraph") && people[0].text.includes("Typed in") && !/Online|May/.test(people[0].text) && people[1].who === "Kira" && people[1].text === "In May.", people);
const jane = readSuggested(F.fillEmpty(null, [{ a: "I ran 40 audits.", by: people[0].label, url: null, who: "Jane" }], "2026-12-31"), 1)[0];
check("saved as it was, it is that person's again; it still isn't an answer to this question until someone saves it", saidBy(jane, "I ran 40 audits.") === "Jane" && answeredBy([jane]) === null);

const at = "2026-12-31T10:00:00Z";
const person = addSuggested(null, ["By email.", ""], "Kira", "2026-12-30T10:00:00Z", 2)!;
const filled = readSuggested(F.fillEmpty(person, [got[0], { a: "Three days.", by: "your document “Guide”", url: null }], at), 2);
check("⚠ a colleague's answer keeps its box; an empty one is filled", filled[0]?.a === "By email." && !filled[0].found && filled[1]?.a === "Three days." && filled[1].found === true, filled);
check("nothing found, nothing changed", F.fillEmpty(null, [null, null], at) === null);
check("found words are nobody's answer", answeredBy([filled[1]]) === null && answeredBy(filled) === "Kira" && saidBy(filled[1], "Three days.") === null && sameAs(filled[1], "Three days.")?.found === true);
check("found words left unsaved aren't a lost answer", notSaved([filled[1]], [""]).length === 0);
const over = readSuggested(addSuggested(F.fillEmpty(null, [got[0]], at), ["PDF too."], "Bianca", "2027-01-02T10:00:00Z", 1), 1)[0];
check("a person's answer goes over found words, which stay beside it", over?.a === "PDF too." && !over.found && over.before?.[0].found === true && over.before[0].url === `${site}/registrar-uploads/`, over);
check("an address that isn't a web page is never a link", readSuggested(JSON.stringify([{ a: "x", by: "y", at, found: true, url: "javascript:alert(1)" }]), 1)[0]?.url === undefined);

const l = (o: Partial<F.Looked>): F.Looked => ({ at, pages: 3, docs: 1, unread: 0, asked: 2, found: 1, problem: null, ...o });
check("the line is true to what was read", F.lookedLine(l({})) === "Read 3 pages and 1 document: found words for 1 of 2 questions. Check each before you save.");
check("…when nothing was found", F.lookedLine(l({ found: 0, docs: 0, unread: 2 })) === "Read 3 pages: found no answer to these questions there. 2 pages couldn't be read.");
check("…and once the words found are saved, it stops asking for a check", F.lookedLine(l({}), false) === "Read 3 pages and 1 document: found words for 1 of 2 questions.");
check("…and when it couldn't look", F.lookedLine(l({ problem: "Paused." })) === "Paused.");
check("the newest look is shown", F.newestLook([null, JSON.stringify(l({ at: "2026-01-01" })), JSON.stringify(l({}))])?.at === at && F.newestLook([null, "oops"]) === null);

console.log(bad ? `${bad} of ${n} failed` : `find-answers: all ${n} passed`);
process.exit(bad ? 1 : 0);
