/** Answers that are public: `npm run eval:web-answers`. No database, no web, no AI. */
import { addSuggested, readSuggested, saidBy } from "../src/lib/ask-expert";
import { fillEmpty, lookedLine, readLooked } from "../src/lib/find-answers";
import { asksForSource, foundWaiting, fromWeb, keepLook, newestWebLook, readWebLook, searchesFrom, webAnswer, webAsks, webLookLine, withSources } from "../src/lib/web-answers";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

for (const q of [
  "Can you cite a published study, vendor documentation, or testing report that shows this difference?",
  "Which specific federal regulation or guidance are you referencing when you mention reporting duties?",
  "Are you aware of any enforcement action, lawsuit, or guidance letter about automated decisions?",
  "Do you have data or a published source on the time cost of manual reporting that you can cite?",
  "What is the source for the '40% of loaves' figure: industry research, internal data, or another verifiable source?",
  "Which regulations or guidance documents do you rely on for flour storage?",
]) check(`public: ${q}`, asksForSource(q));
for (const q of [
  "Has any client raised this as a concern based on their own visitors?",
  "Have you seen in your own data that larger ovens waste less? By how much?",
  "Has any client's legal team raised this? What language from the regulation did they use?",
  "What is your background in baking and which published research have you done?",
  "Which funders or regulations (e.g. food safety law) do you work with most often?",
  "Can you describe one real example where a loaf was sent back?",
  "What file formats does the product accept for uploads (CSV, XML, PDF)?",
  "What happened after you changed the recipe?",
]) check(`⚠ only the company knows: ${q}`, !asksForSource(q));
check("a question in another script is left to the model", asksForSource("この数字の出典は何ですか？"));

const sug = (x: object) => JSON.stringify([x]);
const web = { a: "Bakers who weigh flour waste 12% less of it each year.", by: "Flour study (bread.example.org)", url: "https://bread.example.org/study", web: true as const, why: "The institute that ran the study." };
const s = readSuggested(fillEmpty(null, [web], "2027-01-01T00:00:00.000Z"), 1)[0];
check("a public page's words keep their page and whose it is", !!s?.found && s.web === true && s.url === web.url && s.why === web.why, s);
check("⚠ nobody is named as having said it", saidBy(s, web.a) === null);
check("⚠ `web` counts only for found words", !readSuggested(sug({ a: "x", by: "Kira", web: true, at: "1" }), 1)[0]?.web);
check("a later answer keeps them under it", readSuggested(addSuggested(JSON.stringify([s]), ["Mine."], "Kira", "2", 1), 1)[0]?.before?.[0]?.web === true);
check("fromWeb: unchanged", fromWeb(s, web.a));
check("fromWeb: a little changed is still the page's", fromWeb(s, "Bakers who weigh their flour waste 12% less of it."));
check("⚠ fromWeb: words of one's own are not", !fromWeb(s, "We moved to scales in May and our bins are lighter now."));
check("webAsks counts only the empty ones that ask for something published", webAsks([{ questions: [{ q: "Which regulation is this?" }, { q: "What did your client say?" }, { q: "Is there a published study?" }], suggested: [null, null, s], looked: null }]) === 1);
check("⚠ …and not one the AI says only the company can answer", webAsks([{ questions: [{ q: "Which regulation is this?" }, { q: "Is there a law?" }], suggested: [null, null], looked: JSON.stringify({ web: { at: "2027-01-01", inside: [0] } }) }]) === 1);
check("foundWaiting tells the two apart", JSON.stringify(foundWaiting([s, null])) === '{"own":false,"web":true}');

check("searches by their question's place", JSON.stringify(searchesFrom('ok {"searches":[{"question":2,"query":"“flour waste” study 2025"},{"question":9,"query":"something else"}]}', 2)) === JSON.stringify([null, "flour waste study 2025"]));
check("no searches is an answer", JSON.stringify(searchesFrom('{"searches":[]}', 1)) === "[null]");
check("⚠ an unreadable reply isn't", searchesFrom("I cannot help", 1) === null);

const text = "Our year in flour. Bakers who weigh flour waste 12% less of it each year. We don't say that they bake better bread, and nobody has measured it.";
const pages = [{ url: "https://blog.example.net/a", title: "Ten tips", text: `They say that ${text}`, published: null }, { url: web.url, title: "Flour study", text, published: "2025-03-01" }];
const say = (...p: object[]) => JSON.stringify({ pages: p });
const hit = webAnswer(say({ page: 2, verdict: "supports", passage: "Bakers who weigh flour waste 12% less of it each year.", why: "The institute ran it." }), "Is there a study of flour waste?", pages);
check("the page that answers is offered", hit !== "unread" && hit?.a === web.a && hit.url === web.url && hit.by === web.by, hit);
check("⚠ words that aren't on the page are dropped", webAnswer(say({ page: 2, verdict: "supports", passage: "Bakers who weigh flour waste 21% less of it each year." }), "Is there a study?", pages) === null);
check("⚠ half a sentence is dropped", webAnswer(say({ page: 2, verdict: "supports", passage: "they bake better bread" }), "Is there a study?", pages) === null);
check("⚠ a page that answers only part isn't offered", webAnswer(say({ page: 2, verdict: "partly", passage: web.a }), "Is there a study?", pages) === null);
check("⚠ a figure in the question has to stand in the passage", webAnswer(say({ page: 2, verdict: "supports", passage: web.a }), "What is the source of the 40% figure?", pages) === null);
check("the first that holds up wins", (() => { const r = webAnswer(say({ page: 1, verdict: "supports", passage: "made up words here" }, { page: 2, verdict: "supports", passage: web.a }), "Is there a study?", pages); return r !== "unread" && r?.url === web.url; })());
check("a reply that can't be read is said so", webAnswer("sorry", "q", pages) === "unread");

const used = [{ q: "Is there a study?", a: web.a, web: s }];
const linked = withSources("<p>Weighing flour cuts waste by 12%.</p>", "T", used);
check("⚠ a passage without its source gets the link", linked === '<p>Weighing flour cuts waste by 12%. (Source: <a href="https://bread.example.org/study">Flour study (bread.example.org)</a>)</p>', linked);
const own = '<p><a href="https://bread.example.org/study/">The institute</a> found that weighing flour cuts waste by 12%.</p>';
check("a passage that links it stays as it is", withSources(own, "T", used) === own);
check("⚠ an answer the passage doesn't use isn't cited", withSources("<p>Salt goes in last.</p>", "T", used) === "<p>Salt goes in last.</p>");
check("a person's own answer needs no link", withSources("<p>We moved to scales in May.</p>", "T", [{ q: "q", a: "We moved to scales in May.", web: null }]) === "<p>We moved to scales in May.</p>");
check("an address is written safely", withSources("<p>Weighing flour: waste 12%.</p>", "T", [{ ...used[0], web: { ...s!, url: "https://e.org/?a=1&b=2", by: "A <b> & co" } }]).includes('href="https://e.org/?a=1&amp;b=2">A &lt;b&gt; &amp; co<'));

const own1 = { at: "2027-01-01T01:00:00.000Z", pages: 4, docs: 1, unread: 0, asked: 3, found: 1, problem: null };
const web1 = { at: "2027-01-01T02:00:00.000Z", pages: 8, docs: 0, unread: 1, asked: 2, found: 1, problem: null, tried: [0, 2] };
const both = keepLook(keepLook(null, "own", own1), "web", web1);
check("both looks are kept side by side", readLooked(both)?.pages === 4 && readWebLook(both)?.pages === 8 && JSON.stringify(readWebLook(both)?.tried) === "[0,2]");
check("⚠ looking in our pages again keeps the web's", readWebLook(keepLook(both, "own", own1))?.pages === 8);
check("only the web was looked at: our own line stays away", readLooked(keepLook(null, "web", web1)) === null && newestWebLook([null, keepLook(null, "web", web1)])?.pages === 8);
check("our own line is as it was", lookedLine(own1) === "Read 4 pages and 1 document: found words for 1 of 3 questions. Check each before you save.");
check("the web's line", webLookLine(web1) === "Read 8 public pages for 2 questions: found an answer to 1. Open each page and check it before you save. 1 page couldn't be read.", webLookLine(web1));
check("…none", webLookLine({ ...web1, asked: 1, found: 0, unread: 0 }) === "Read 8 public pages for one question: none gives the answer.");
check("…both", webLookLine({ ...web1, found: 2, unread: 0 }, false) === "Read 8 public pages for 2 questions: found an answer to both.");
console.log(bad ? `${bad} of ${n} failed` : `web-answers: all ${n} passed`);
process.exit(bad ? 1 : 0);
