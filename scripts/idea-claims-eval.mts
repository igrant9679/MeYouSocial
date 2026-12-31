/** Ideas that state a figure, a study or a result nobody has a source for. Pure: `npm run eval:idea-claims`. */
import { ideaSays, keptIdea, saysAny, whyWithout, type IdeaText } from "../src/lib/idea-claims";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const idea = (title: string, o: Partial<IdeaText> = {}): IdeaText => ({ title, why: null, source: "ai", fromVideo: false, ...o });
const says = (title: string, given = "", o: Partial<IdeaText> = {}, fine: string[] = []) => ideaSays(idea(title, o), given, fine.map((claim) => ({ claim })));

for (const t of ["Why 40% of Renewals Are Lost", "How We Processed 88 Million Forms", "Inside a $74M Scholarship Program", "What 52,000 Members Taught Us", "The Agency Tracks 23,000 Active Awards", "How to Run a $74M Program", "How to Run a $74 Million Program", "How to Stop the 40% Drop in Renewals"])
  check(`states one: ${t}`, says(t).title);
for (const t of ["7 Ways to Plan a Budget", "Grants in 2027", "A 30-Day Plan", "5 Mistakes in Your First Application", "How to Write a $500 Award Letter", "How to Win a $5,000 Grant", "Why Reviewers Say No", "Q1 Planning for Grant Teams", "Top 10 Tools for 2027"])
  check(`states nothing: ${t}`, !says(t).title);

check("what the company says counts as given", !says("What 52,000 Members Taught Us", "We serve 52,000 members.").title);
check("another figure there doesn't", says("What 52,000 Members Taught Us", "We serve 9,000 members.").title);
check("a person's word is kept", !says("Why 40% of Renewals Are Lost", "", {}, ["Why 40% of Renewals Are Lost"]).title);
check("and is only about those words", says("Why 60% of Renewals Are Lost", "", {}, ["Why 40% of Renewals Are Lost"]).title);
for (const source of ["manual", "import", "refresh", "rss", "share"]) check(`${source}: whoever wrote it knew`, !saysAny(says("Why 40% of Renewals Are Lost", "", { source, why: "About 30% of awards go unclaimed." })));
for (const source of ["ai", "discovered", "article", "research", "seasonal", "finding", "elsie", null]) check(`${source}: read`, says("Why 40% of Renewals Are Lost", "", { source }).title);

const why = "Teams lose time every spring. About 30% of awards go unclaimed.\nIt was searched 4,400 times.";
check("a made-up reason is found, a measured one isn't", says("Renewals", "", { why }).why.join("|") === "About 30% of awards go unclaimed.", says("Renewals", "", { why }));
check("a reason Publisher measured isn't read", !says("Renewals", "", { why, source: "finding" }).why.length && !says("Renewals", "", { why, source: null, fromVideo: true }).why.length);
check("a video idea's is", says("Renewals", "", { why, source: null }).why.length === 1);
check("without it", whyWithout(why, ["About 30% of awards go unclaimed."]) === "Teams lose time every spring.\nIt was searched 4,400 times.", whyWithout(why, ["About 30% of awards go unclaimed."]));
check("nothing left is none", whyWithout("About 30% of awards go unclaimed.", ["About 30% of awards go unclaimed."]) === null && whyWithout(null, []) === null);

check("discovery drops a made-up title", keptIdea({ title: "Why 40% of Renewals Are Lost", why: null }, "") === null);
check("and keeps one a discussion stated", keptIdea({ title: "Why 40% of Renewals Are Lost", why: null }, "People say 40% of renewals are lost to paperwork.") !== null);
check("and a made-up reason goes, not the idea", keptIdea({ title: "Renewals", why: "Plan early. About 30% of awards go unclaimed." }, "")?.why === "Plan early.");
check("and an ordinary idea is unchanged", keptIdea({ title: "7 Ways to Plan a Budget", why: "Spring is busy." }, "")?.why === "Spring is busy.");

console.log(bad ? `${bad} of ${n} failed` : `idea-claims: ${n} checks passed`);
process.exit(bad ? 1 : 0);
