// A report's drawn blocks in words, for people with no account (2026-12-27). Pure. npm run eval:report-words
import { articleWords, auditWords, budgetWords, activityWords, motifWords, pipelineWords, positionWords, socialWords, topicWords, velocityWords } from "../src/lib/report-words";
import type { ReportSection } from "../src/lib/report-pdf";

let pass = 0, fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`✗ ${name} — got ${JSON.stringify(got)}`); }
};
const text = (s: ReportSection) => s.lines.map((l) => l.text);
const row = (over: object = {}) => ({
  name: "Grants", ideasWaiting: 1,
  articles: { made: 3, published: 2, position: null, positionN: 0, clicks: 1240, clicksN: 2 },
  video: { renders: 1, linked: 0, matched: 0, views: null, avgViewPct: null },
  social: { posts: 5, posted: 4, n: 0, engagement: null, impressions: null },
  ...over,
}) as Parameters<typeof topicWords>[0][number];

check("an article", articleWords({ title: "A", focusKeyword: "grants", position: 2.5, clicks: 1 }), "A — keyword: grants — position 2.5 — 1 click");
check("an article nobody measured", articleWords({ title: "A", focusKeyword: null, position: null, clicks: null }), "A — position not measured — clicks not measured");
check("positions", text(positionWords({ measured: 4, rows: [{ label: "Top 3", value: 1 }, { label: "4 – 10", value: 3 }, { label: "11 – 20", value: 0 }, { label: "21 +", value: 0 }] }, 8)), ["Top 3: 1 article", "Position 4–10: 3 articles", "Position 11–20: 0 articles", "Position 21 or lower: 0 articles"]);
check("no position measured isn't four zeros", text(positionWords({ measured: 0, rows: [{ label: "Top 3", value: 0 }] }, 8)), ["No article has a recorded search position yet."]);
check("steps", text(pipelineWords([{ label: "Ideas open", value: 7 }, { label: "Approval", value: 2 }])), ["Ideas open: 7", "Waiting for final approval: 2"]);
check("velocity", text(velocityWords({ medianDays: 4.25, n: 1, perWeek: 0.375 }, 8)), ["Typical time from idea to published: 4.3 days (the median of 1 article).", "Articles published per week: 0.4"]);
check("velocity not measured", text(velocityWords({ medianDays: null, n: 0, perWeek: 0 }, 8))[0], "Typical time from idea to published: not measured (no idea became a published article in these 8 weeks).");
check("automation today", text(budgetWords({ today: 3, limit: 20, renderFailures: 1 })), ["Pieces written by AI without a person starting them: 3 of a daily limit of 20", "Video renders that failed in the last 7 days: 1"]);
check("activity", text(activityWords([{ when: "27 Dec, 09:00 EST", label: "Drafted an article" }])), ["27 Dec, 09:00 EST — Drafted an article"]);
check("no activity", activityWords([]).lines[0].muted, true);
check("voice", text(motifWords({ rows: [{ label: "Teacher", value: 2 }], unset: 1 }, 8)), ["Teacher: 2 articles", "1 article published with no voice recorded."]);
check("voice, nothing published", text(motifWords({ rows: [], unset: 0 }, 8)), ["Nothing was published in the last 8 weeks."]);
check("social", text(socialWords([{ provider: "twitter", waiting: 1, posted: 4, failed: 0 }], 8, () => "X")), ["X: 4 posted, 1 not sent yet, 0 failed"]);
check("topics: a missing number is said, never 0", text(topicWords([row()], 8)), ["Grants — articles: 2 of 3 published, 1,240 clicks; videos: 1 script written, views not measured; social posts: 4 of 5 posted, engagement not measured; 1 idea waiting"]);
check("topics: views matched by title say so", text(topicWords([row({ video: { renders: 0, linked: 0, matched: 2, views: 90, avgViewPct: null } })], 8))[1], "Video views include videos matched to a Topic by their title.");
check("no Topics", text(topicWords([], 8)), ["No Topics have been set up yet."]);
check("audit", text(auditWords({ audited: 2, rows: [{ label: "Rewrite", value: 1 }], worst: { title: "Old page", score: 72 } })), ["Rewrite: 1 article", "Needs the most work: Old page (score 72; higher is worse)"]);
check("never audited", text(auditWords({ audited: 0, rows: [], worst: null })), ["The published content hasn't been audited yet."]);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
