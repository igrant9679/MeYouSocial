/** Whose turn it is, and about when (lib/idea-turns.ts): `npm run eval:idea-turns`. No database, no AI. */
import { byTurn, isLong, lineText, stuckOf, turnText, turnTimes, type Line } from "../src/lib/idea-turns";
import { isHeld } from "../src/lib/idea-blockers";
import { refreshStop } from "../src/lib/idea-drafting";
import { topicsInTurn } from "../src/lib/social/idea-order";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const DAY = 86_400_000;
const now = new Date("2027-01-04T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * DAY);
const days = (ts: Date[]) => ts.map((t) => Math.round(((t.getTime() - now.getTime()) / DAY) * 10) / 10);
const day = (d: Date) => d.toISOString().slice(0, 10);

check("nothing written lately: two now, two in a week", days(turnTimes(5, [], 2, now)).join() === "0,0,7,7,14", days(turnTimes(5, [], 2, now)));
check("two written 6 and 2 days ago: one tomorrow, one in 5 days", days(turnTimes(4, [ago(2), ago(6)], 2, now)).join() === "1,5,8,12", days(turnTimes(4, [ago(2), ago(6)], 2, now)));
check("one of two used: one now", days(turnTimes(3, [ago(3)], 2, now)).join() === "0,4,7", days(turnTimes(3, [ago(3)], 2, now)));
check("more written than the number now allows (it was turned down)", days(turnTimes(2, [ago(1), ago(2), ago(3)], 1, now)).join() === "6,13", days(turnTimes(2, [ago(1), ago(2), ago(3)], 1, now)));
check("a write older than a week doesn't count", days(turnTimes(1, [ago(8)], 1, now)).join() === "0");
check("nothing before the moment the engine may write again", days(turnTimes(2, [], 5, new Date(now.getTime() + DAY / 2))).join() === "0.5,0.5");
check("never more than the number in any 7 days", (() => { const t = turnTimes(20, [ago(1), ago(4)], 3, now).map((d) => d.getTime()); const all = [ago(4).getTime(), ago(1).getTime(), ...t]; return all.every((x, i) => i < 3 || x - all[i - 3] >= 7 * DAY); })());

check("next in line, now", turnText({ place: 1, at: now }, now, day) === "next in line · written at the engine's next check", turnText({ place: 1, at: now }, now, day));
check("a place and a day", turnText({ place: 3, at: new Date(now.getTime() + 8 * DAY) }, now, day) === "#3 in line · written about 2027-01-12");
check("no weekly number: a place, never a day", turnText({ place: 2, at: null }, now, day) === "#2 in line");

const T = new Map([["b", { place: 2, at: new Date(now.getTime() + 5 * DAY) }], ["a", { place: 1, at: now }], ["x", { place: 1, at: new Date(now.getTime() + 2 * DAY) }]]);
check("the Approved column reads in turn, the rest after in its own order", byTurn(["v2", "b", "x", "v1", "a"], (i) => T.get(i)).join() === "a,x,b,v2,v1", byTurn(["v2", "b", "x", "v1", "a"], (i) => T.get(i)));
check("places alone, where no day is known", byTurn(["q", "p"], (i) => ({ place: i === "p" ? 1 : 2, at: null })).join() === "p,q");

const line = (count: number, over: Partial<Line> = {}): Line => {
  const at = turnTimes(count, [ago(2), ago(6)], 2, now);
  return { running: true, moving: true, perWeek: 2, turns: new Map(at.map((t, i) => [`i${i}`, { place: i + 1, at: t }])), last: at[at.length - 1] ?? null, ...over };
};
check("the line in words", lineText("social", line(4), day) === "4 social ideas are in line. The engine writes 2 a week, so the last is written about 2027-01-16.", lineText("social", line(4), day));
check("one idea", lineText("article", line(1), day) === "1 article idea is in line. The engine writes 2 a week, so it is written about 2027-01-05.", lineText("article", line(1), day));
check("no weekly number promises no day", lineText("article", line(3, { perWeek: null, last: null }), day) === "3 article ideas are in line; the engine writes them highest priority first.");
check("a format nothing is making says no line", lineText("social", line(4, { running: false }), day) === null && lineText("social", line(0), day) === null);
check("12 at 2 a week is long, 4 isn't", isLong(line(12), now) && !isLong(line(4), now));

check("waiting for its turn is not a hold; a dial that is off is", !isHeld(null) && !isHeld({ text: "This week's 2 are written", pace: { from: now } }) && isHeld({ text: "Social is manual" }));
check("only waiting: the Inbox says nothing", stuckOf({ stopped: 0, social: { n: 8, line: line(8), why: null }, article: { n: 0, line: line(0, { moving: false }), why: null } }) === null);
const off = stuckOf({ stopped: 0, social: { n: 8, line: line(8, { running: false }), why: "Social is manual." } });
check("a dial that is off is said", off?.n === 8 && off.why === "Social is manual.", off);
check("even when some were written this week", stuckOf({ stopped: 0, social: { n: 2, line: line(2), why: "Social is manual." } })?.n === 2);
const silent = stuckOf({ stopped: 0, article: { n: 3, line: line(3, { moving: false }), why: null } });
check("nothing off, nothing written for a week: a fault, and said", silent?.n === 3 && /no article for a week/.test(silent.why) && silent.flagged === 0, silent);
const mixed = stuckOf({ stopped: 1, person: 2, social: { n: 5, line: line(5), why: null } });
check("given up on, and changes on the site, count without the ones in line", mixed?.n === 3 && /2 wait for a person/.test(mixed.why) && mixed.flagged === 3 && /1 couldn't be written/.test(mixed.why), mixed);
check("one reason for both formats is said once", stuckOf({ stopped: 0, article: { n: 1, line: line(1), why: "Paused." }, social: { n: 2, line: line(2), why: "Paused." } })?.why === "Paused.");

// ── The Topics take turns in the line of posts ──
const of = (s: string) => s.split(" ").map((id) => ({ id, topicId: id[0] === "-" ? null : id[0], priority: null as number | null }));
const turnsOf = (s: string, last: (string | null)[] = []) => topicsInTurn(of(s), last).map((i) => i.id).join(" ");
check("approved a Topic at a time, written in turn", turnsOf("a1 a2 a3 b1 b2 b3 c1 c2 c3") === "a1 b1 c1 a2 b2 c2 a3 b3 c3", turnsOf("a1 a2 a3 b1 b2 b3 c1 c2 c3"));
check("the Topic posted about longest ago goes first, and one never posted about before it", turnsOf("a1 a2 b1 b2 c1 c2", ["a", "b"]) === "c1 b1 a1 c2 b2 a2" && turnsOf("a1 b1", ["a", "b", "a"]) === "b1 a1", turnsOf("a1 a2 b1 b2 c1 c2", ["a", "b"]));
check("one Topic only, or none at all: the order it had", turnsOf("a1 a2 a3", ["a"]) === "a1 a2 a3" && turnsOf("-1 -2") === "-1 -2");
check("ideas without a Topic take one turn together", turnsOf("-1 -2 a1 a2", ["a"]) === "-1 a1 -2 a2" && turnsOf("-1 -2 a1 a2", [null, "a"]) === "a1 -1 a2 -2");
check("a higher priority still goes first", topicsInTurn([{ id: "a1", topicId: "a", priority: 9 }, { id: "a2", topicId: "a", priority: 9 }, { id: "b1", topicId: "b", priority: 1 }], ["a"]).map((i) => i.id).join(" ") === "a1 a2 b1");
check("none lost, and the list given stays as it was", (() => { const g = of("a1 b1 a2 -1"), was = g.map((i) => i.id).join(); const r = topicsInTurn(g, []); return r.length === 4 && new Set(r).size === 4 && g.map((i) => i.id).join() === was; })());

// ── A refresh the app can't make as it stands ──
const live = { id: "p", status: "published", body: "<p>Rye</p>", protectedFromRewrite: false, wpPostId: 7, publishedUrl: null, retiredAt: null };
check("a live article can be refreshed", refreshStop(live) === null && refreshStop({ ...live, wpPostId: null, publishedUrl: "https://example.com/rye" }) === null);
check("protected, retired, gone and no link wait for a person", [{ ...live, protectedFromRewrite: true }, { ...live, retiredAt: now }, null, { ...live, wpPostId: null }].every((p) => refreshStop(p)?.waits === false));
check("one in review waits for it, not for a person", refreshStop({ ...live, status: "drafting" })?.waits === true && refreshStop({ ...live, status: "draft_review" })?.reason === "taken");

console.log(`${n - bad}/${n} passed`);
if (bad) process.exit(1);
