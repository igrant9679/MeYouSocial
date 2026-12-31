// The visits emails brought (2026-12-30). src/lib/email-visits.ts.
//
//   npx tsx scripts/email-visits-eval.mts        (npm run eval:email-visits)
//
// No network and no database: the pure half. eval:newsletter-db keeps and reads the rows. Made-up data only.
process.env.DATABASE_URL ??= "postgres://nobody@localhost:1/none";
const E = await import("../src/lib/email-visits");
const { newsletterLink } = await import("../src/lib/newsletter-text");
const { pickAiVisitRows } = await import("../src/lib/ai-search");
const { pickVisitRows } = await import("../src/lib/social-visits");
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 400)}`}`); }
};
const key = (raw: string) => raw.replace(/\/+$/, "") || "/";

check("email as GA4 spells it", ["email", "e-mail", "E_Mail", "e mail"].every((m) => E.isEmail("mailchimp", m)) && E.isEmail("email", "(none)"));
check("nothing else is", !E.isEmail("google", "organic") && !E.isEmail("linkedin", "social") && !E.isEmail("(direct)", "(none)") && !E.isEmail("emailtips.example", "referral"));
const ours = new URL(newsletterLink("https://a.example/blog/x")!).searchParams;
check("the link Publisher makes is counted, under its own name", E.isEmail(ours.get("utm_source")!, ours.get("utm_medium")!) && ours.get("utm_source") === E.OUR_SOURCE);

const rows = [
  { dimensions: ["/blog/x/", "newsletter", "email", "x"], metrics: ["40", "30", "2", "0.05"] },
  { dimensions: ["/blog/x", "Newsletter", "Email", "older"], metrics: ["10", "5", "1", "0.1"] },
  { dimensions: ["/blog/x", "mailchimp", "email", "(not set)"], metrics: ["6", "3", "0", "0"] },
  { dimensions: ["/blog/y", "(not set)", "email", ""], metrics: ["2", "1", "0", "0"] },
  { dimensions: ["/blog/x", "linkedin", "social", "x"], metrics: ["90", "9", "1", "0.01"] },
  { dimensions: ["/blog/x", "chatgpt.com", "referral", ""], metrics: ["7", "7", "0", "0"] },
  { dimensions: ["(not set)", "newsletter", "email", ""], metrics: ["5", "5", "0", "0"] },
  { dimensions: ["/blog/z", "newsletter", "email", ""], metrics: ["0", "0", "0", "0"] },
];
const got = E.pickEmailVisitRows(rows, key, { scale: 1, none: false });
const news = got.find((r) => r.source === "newsletter");
check("one row a page and source, spellings and older sends added", got.length === 3 && news?.sessions === 50 && news.engaged === 35 && news.keyEvents === 3 && news.keySessions === 3, got);
check("a source nobody named is email", got.some((r) => r.page === "/blog/y" && r.source === "email") && E.sourceLabel("email") === "email, source not named" && E.sourceLabel("mailchimp") === "mailchimp");
check("no key events marked, or not asked: null, never 0", E.pickEmailVisitRows(rows, key, { scale: 1, none: true }).every((r) => r.keyEvents === null) && E.pickEmailVisitRows(rows, key).every((r) => r.keySessions === null));
check("no visit is counted as social or AI as well", !pickVisitRows(rows, key, new Set()).some((r) => r.network === "newsletter" || r.network === "mailchimp") && pickAiVisitRows(rows, key).length === 1);

const read = { at: "2026-12-30T06:00:00Z", start: "2026-12-02T00:00:00Z", end: "2026-12-29T00:00:00Z" };
const v = (sessions: number, source = "newsletter", keyEvents: number | null = null) => ({ source, sessions, engaged: 1, keyEvents, keySessions: keyEvents });
const both = E.bySource([v(2, "a"), v(3, "b", 1), v(4, "a", 2)]);
check("an article's old and new address are one line, most first", both.map((x) => `${x.source}:${x.sessions}:${x.keyEvents}`).join() === "a:6:2,b:3:1", both);
check("the card's sentence: all of email, one or many, none, or not read", E.emailSentence({ visits: [v(1)], read })!.startsWith("Email brought 1 visit to this article in the 28 days to 29 Dec")
  && E.emailSentence({ visits: [v(1200), v(3, "mailchimp")], read })!.includes("1,203 visits") && E.emailSentence({ visits: [], read })!.startsWith("No visit from an email") && E.emailSentence({ visits: [], read: null }) === null, E.emailSentence({ visits: [v(1)], read }));

console.log(`email visits: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
