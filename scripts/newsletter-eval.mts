// The email to subscribers written from an article (2026-12-30). src/lib/newsletter-text.ts.
//
//   npx tsx scripts/newsletter-eval.mts        (npm run eval:newsletter)
//
// No database, no AI. Exit 1 on any failure. Made-up data only.
import { readFileSync } from "node:fs";
import { asHtml, asText, blocksOf, editProblem, figuresToCheck, newsletterLink, NEWSLETTER_SYSTEM, readAnswer, readNewsletter, soundText } from "../src/lib/newsletter-text";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 500)}`}`); }
};

// ── What the writer may use ──
const said = soundText("<h2>Budgets &amp; plans</h2><p>Start early. About 40% of forms are late [NEEDS SOURCE]. Ask for help.</p><p>Half are new. [NEEDS SOURCE] The rest come back.</p><p>All of it [NEEDS SOURCE]</p><ul><li>One</li></ul>");
check("a claim nobody sourced is left out, whichever side of its full stop the marker is", said === "Budgets & plans\nStart early. Ask for help.\nThe rest come back.\nOne", said);
check("a decimal doesn't split a claim", soundText("<p>It rose 3.5% last year [NEEDS SOURCE]. Good.</p>") === "Good.", soundText("<p>It rose 3.5% last year [NEEDS SOURCE]. Good.</p>"));
check("an abbreviation doesn't save half a claim", ["Giving fell 12% in the U.S. last year [NEEDS SOURCE].", "Giving fell 12% in the U.S. last year. [NEEDS SOURCE]", "Giving fell 12%, says Dr. Lee of Acme Inc. today [citation needed]."].every((c) => soundText(`<p>Boards matter. ${c} Ask your board.</p>`) === "Boards matter. Ask your board."), soundText("<p>Boards matter. Giving fell 12%, says Dr. Lee of Acme Inc. today [citation needed]. Ask your board.</p>"));
check("a claim in Chinese goes, its neighbours stay", soundText("<p>预算很重要。大约一半迟交[NEEDS SOURCE]。请寻求帮助。</p>").replace(/\s/g, "") === "预算很重要。请寻求帮助。", soundText("<p>预算很重要。大约一半迟交[NEEDS SOURCE]。请寻求帮助。</p>"));
check("an answer with any spelling of the marker is refused", readAnswer(JSON.stringify({ subjects: ["a"], preview: "b", body: ["c [citation needed]"], button: "d" })) === null);
check("it is told to write in the article's language", NEWSLETTER_SYSTEM.includes("the language the article is written in"));
check("an ordinary text comes whole", soundText("<p>A. B? C!</p>") === "A. B? C!");
check("the writer is told: nothing invented, no address, no greeting", /Never invent/.test(NEWSLETTER_SYSTEM) && /no web address/.test(NEWSLETTER_SYSTEM) && /No greeting/.test(NEWSLETTER_SYSTEM) && /not for you/.test(NEWSLETTER_SYSTEM));

// ── What came back ──
const good = { subjects: ["Send your form early", "**What reviewers look for**", "Send your form early"], preview: "Three things to do first", body: ["Most forms come in late.", "- Add up the budget", "- Name one contact", "Read how."], button: "Read the article" };
const a = readAnswer("```json\n" + JSON.stringify(good) + "\n```");
check("a good answer is read: the same subject once, no Markdown", a?.subjects.join("|") === "Send your form early|What reviewers look for" && a.subject === "Send your form early", a);
check("…with its points as one list", a?.body === "Most forms come in late.\n\n- Add up the budget\n- Name one contact\n\nRead how.", a?.body);
check("a body sent as one text is read the same", readAnswer(JSON.stringify({ ...good, body: good.body.join("\n\n") }))?.body === a?.body, readAnswer(JSON.stringify({ ...good, body: good.body.join("\n\n") }))?.body);
for (const [why, bad] of Object.entries({
  "no subject": { ...good, subjects: [] }, "no body": { ...good, body: [] }, "no link words": { ...good, button: "" }, "no preview": { ...good, preview: null },
  "an address": { ...good, body: ["See https://made-up.example"] }, "a placeholder": { ...good, body: ["Go to {{URL}}"] }, "a marker": { ...good, body: ["So it is [NEEDS SOURCE]."] },
})) check(`refused: ${why}`, readAnswer(JSON.stringify(bad)) === null);
check("prose instead of JSON is refused", readAnswer("Here is your email!") === null && readAnswer("{ not json }") === null);
check("a long subject ends on a word", (readAnswer(JSON.stringify({ ...good, subjects: ["word ".repeat(40)] }))?.subject ?? "x ").endsWith("word"));

// ── Figures ──
const n = { subject: "3 steps", preview: "Before 15 May", body: "Up to 1,250 dollars.\n\n- 40% are late", button: "Read" };
check("figures the article doesn't have are listed once", figuresToCheck(n, { title: "3 steps to a grant", body: "<p>Up to 1.250 dollars by 15 May.</p>" }).join() === "40", figuresToCheck(n, { title: "3 steps to a grant", body: "<p>Up to 1.250 dollars by 15 May.</p>" }));

check("a figure is listed as it is written, not as bare digits", figuresToCheck({ ...n, body: "Up 3.5% to 12,000 or 7,250." }, { title: "", body: "<p>To 12 000.</p>" }).join("; ") === "3; 15; 3.5; 7,250", figuresToCheck({ ...n, body: "Up 3.5% to 12,000 or 7,250." }, { title: "", body: "<p>To 12 000.</p>" }));

// ── The email ──
check("paragraphs and points, as typed", JSON.stringify(blocksOf("One\ntwo\r\n\r\n- a\n\n- b\nThree")) === JSON.stringify([{ kind: "p", text: "One two" }, { kind: "list", items: ["a", "b"] }, { kind: "p", text: "Three" }]), blocksOf("One\ntwo\r\n\r\n- a\n\n- b\nThree"));
check("the link is counted as email, and loses older tags", newsletterLink("https://a.example/blog/grant-deadlines/?utm_source=x&p=2#top") === "https://a.example/blog/grant-deadlines/?p=2&utm_source=newsletter&utm_medium=email&utm_campaign=grant-deadlines#top", newsletterLink("https://a.example/blog/grant-deadlines/?utm_source=x&p=2#top"));
check("no address, no link", newsletterLink(null) === null && newsletterLink("not a link") === null && newsletterLink("javascript:alert(1)") === null);
check("a home page still has a name", newsletterLink("https://a.example")?.endsWith("utm_campaign=article") === true);
check("as text, the link stands on its own line", asText(n, "https://a.example/x").endsWith("\n\nRead: https://a.example/x"));
const html = asHtml({ ...n, body: '<img src=x onerror=alert(1)> & "more"\n\n- <b>a</b>', button: "<i>Go</i>" }, 'https://a.example/?a=1&b="2"', { bg: "#0a7d4f", ink: "#ffffff" });
check("as HTML, what was typed stays text", !/<img|<b>|<i>/.test(html) && html.includes("&lt;img") && html.includes('href="https://a.example/?a=1&amp;b=&quot;2&quot;"') && html.includes("background-color:#0a7d4f"), html);
check("…with its own styles and no classes", !/class=|<script|<style/.test(html));

// ── What is kept ──
const kept = { ...n, subjects: ["3 steps"], source: "k", at: "1", before: { ...n, subject: "Older", subjects: [], source: "j" } };
check("it is read back whole", JSON.stringify(readNewsletter(JSON.stringify(kept))?.before?.subject) === '"Older"' && readNewsletter(JSON.stringify(kept))?.at === "1");
check("nothing kept, or something else, is none", [null, "", "{", "[]", '{"at":"1"}', '{"body":"x"}'].every((x) => readNewsletter(x) === null));
check("an edit needs a subject, a text and link words", !!editProblem({ ...n, subject: " " }) && !!editProblem({ ...n, body: "\n \n" }) && !!editProblem({ ...n, button: "" }) && editProblem(n) === null);

// ── The promises the app makes ──
const src = (f: string) => readFileSync(f, "utf8");
const lib = src("src/lib/newsletter.ts");
check("nothing here can send", !/unipile|nodemailer|sendMail|lib\/email|notify\(/.test(lib + src("src/app/actions/blog-newsletter.ts")));
check("the article's own time doesn't move", !/blogPost\.update/.test(lib) && !/"updatedAt"/.test(lib));
check("it writes in the article's language", lib.includes("language: post.language"));

console.log(`newsletter: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
