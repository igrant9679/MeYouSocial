/** The figures a company's own website states, offered on Brand. Pure: `npm run eval:site-facts`. */
import { factsFrom, MAX_FACTS, namesOf, siteFactsLine } from "../src/lib/site-facts";
import { factSource } from "../src/lib/site-fact";
import { inventedIn } from "../src/lib/draft-claims";
import { FACT_LIMITS } from "../src/lib/brand-summary";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const names = namesOf("Acme Grants, Inc.", "https://www.acmegrants.example/");
const url = "https://www.acmegrants.example/about";
const from = (text: string, onBrand = "", published = "") => factsFrom([{ url, text }], names, onBrand, published).map((f) => f.text);

check("the company's name as its pages write it", names.join() === "acme grants,acmegrants", names);
check("a name of only a legal form or no address matches nothing", namesOf("The Co.", "").length === 0);

for (const s of [
  "Acme Grants has processed 1,250,000 applications.", "More than 200 organizations run their programs on Acme Grants.", "Founded in 2010, it serves foundations.",
  "Ranked #646 with 725% growth in 2016.", "We have paid out $569 million in awards.", "Delivered for 45,000+ people in uniform.",
]) check(`offered: ${s}`, from(s).join() === s, from(s));
check("a figure glued to its label is parted", from("165M+Applications processed").join() === "165M+ Applications processed", from("165M+Applications processed"));
check("a figure alone goes with the words under it", from("## 30M+\n\nForms completed").join() === "30M+ Forms completed", from("## 30M+\n\nForms completed"));
check("a percentage box", from("100%On time and on budget").join() === "100% On time and on budget");

for (const s of [
  // Sample data on a screenshot of the product.
  "$2.48M awarded of $12.1M allocated, with $9.62M remaining across 3 funds.", "1,783\n\nSubmitted", "▲ 12% vs last week", "| STEM Advancement | $1.42M | $6.15M |", "Submitted 1,144 47%", "STEM Advancement$1.42M of $7.57M", "85% complete", "2,450 applicants",
  "$136,400 of $200,000", "Travel $40K",
  // Seen on real sites: a stamp glued to a question, an offer, a customer's words.
  "Where is Acme Grants located?Jane Doe2026-05-24T17:11:51+00:00", "Join Acme Grants and save 15% off on 10,000+ contacts.", "0% Down Mortgage Options", "Plans for more than 20 users cost $99 per month.", "> We have saved more than 40 hours a month with them.",
  // Not a claim, or not the company's.
  "© 2026 Acme Grants. All rights reserved.", "How many of the 200+ forms do you use?", "If you run more than 20 programs, call us.", "“We cut our review time by more than 40% in one year.” Jane Doe, Example Foundation", "We are open 7 days a week.", "Read more than ever.", "https://www.acmegrants.example/?p=2000",
]) check(`left out: ${s.slice(0, 60)}`, from(s).length === 0, from(s));
check("⚠ a sentence too long for an entry is left out, never cut", from(`We have paid out $569 million ${"in awards ".repeat(20)}`).length === 0);
check("links and marks go, the words stay", from("- **More than 200** [organizations](https://x.example) run on [Acme Grants](https://y.example).").join() === "More than 200 organizations run on Acme Grants.", from("- **More than 200** [organizations](https://x.example) run on [Acme Grants](https://y.example)."));

const page = "165M+Applications processed\n\n200+Organizations\n\nAcme Grants has processed over 165 million applications.\n\nMore than 200 organizations run on Acme Grants.\n\n$30M+Federal contract work\n\nIt also works for 30+ days.";
check("said once: the sentence stands for its box, whatever way the figure is written", JSON.stringify(from(page)) === JSON.stringify(["Acme Grants has processed over 165 million applications.", "More than 200 organizations run on Acme Grants.", "$30M+ Federal contract work", "It also works for 30+ days."]), from(page));
check("what Brand says already isn't offered", from(page, "We processed 165M+ applications to date").every((s) => !s.includes("165")), from(page, "We processed 165M+ applications to date"));
check("nor the same figure in other words, though another figure beside it is", JSON.stringify(from("$569M+Awarded through the platform\n\n$30M+Federal contract work", "It facilitated more than $569 million in awards.")) === JSON.stringify(["$30M+ Federal contract work"]));
const pasted = "Founded in 2010, Acme has\nprocessed over 165 million applications and paid more than $569 million\nin awards across 200+ organizations.";
check("⚠ nor what a description pasted with broken lines says", from("Founded in 2010, it has processed over 165,000,000 applications and facilitated more than $569 million in awards.", pasted).length === 0);
check("⚠ nor the words of an article Publisher published", from("We have paid out $569 million in awards.", "", "text we have paid out $569 million in awards. more").length === 0);
check("a video's chapter isn't a sentence", from("0:35Who we areWe have served 4,000 families.").length === 0 && from("We have served 4,000 families.").length === 1);
check("no more than a person will read", from(Array.from({ length: 40 }, (_, i) => `We have served ${i + 2},000 ${"abcdefghijklmnopqrstuvwxyzabcdefghijklmnop"[i].repeat(5)} people.`).join("\n\n")).length === MAX_FACTS);

// The point of it: a figure added this way is known to the check on a new draft.
const [f] = factsFrom([{ url, text: "Acme Grants has processed over 165 million applications." }], names, "");
const draft = "Acme Grants has handled over 165 million applications.";
check("⚠ once on Brand, a draft may say it", inventedIn(draft, "").length === 1 && inventedIn(draft, `- ${f.text} — ${factSource(f)}`).length === 0);
check("the entry fits, and says where", f.text.length <= FACT_LIMITS.title && factSource(f) === `Stated on ${url}` && f.page === "acmegrants.example/about", f);
check("the line", siteFactsLine("a.example", 9, 1, 2) === "Read 9 pages of a.example: 2 figures that aren't on Brand yet. Add only what is still true. 1 page couldn't be read." && /found no figure/.test(siteFactsLine("a.example", 1, 0, 0)), siteFactsLine("a.example", 9, 1, 2));

console.log(bad ? `${bad} of ${n} failed` : `site-facts: all ${n} passed`);
process.exit(bad ? 1 : 0);
