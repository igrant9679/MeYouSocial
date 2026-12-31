/** An idea whose text couldn't be used rests, then stops: `npm run eval:idea-tries`. No database, no AI. */
import { isResting, nextTryLine, triedOf, wordsOf } from "../src/lib/idea-tries";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const at = (d: number, h = 0) => new Date(Date.UTC(2026, 5, d, h));
const words = wordsOf("Rye takes time", "Bakers ask this");
const t = (d: number, w = words, reason = `why ${d}`) => ({ at: at(d), words: w, reason });
const day = (d: Date) => `day ${d.getUTCDate()}`;

check("no try, nothing to say", triedOf([], words) === null && !isResting(null, at(1)));
const one = triedOf([t(1)], words)!;
check("after one, a day", one.times === 1 && one.next?.getTime() === at(2).getTime(), one);
check("resting until then, not after", isResting(one, at(1, 23)) && !isResting(one, at(2)));
const two = triedOf([t(2), t(1)], words)!;
check("after two, three days from the last, with the last reason", two.next?.getTime() === at(5).getTime() && two.reason === "why 2", two);
const three = triedOf([t(1), t(2), t(5)], words)!;
check("after three it stops for good", three.next === null && isResting(three, at(5 + 20)), three);
check("other words start again", triedOf([t(1), t(2), t(5)], wordsOf("Rye takes a night", "Bakers ask this")) === null);
check("a change of why counts as other words", triedOf([t(1)], wordsOf("Rye takes time", "Nobody asks this")) === null);
check("spaces and capitals are the same words", wordsOf(" Rye  takes TIME", "bakers ask\nthis") === words);
check("a yes after the tries starts again, one before them doesn't", triedOf([t(1), t(2)], words, at(3)) === null && triedOf([t(1), t(3)], words, at(2))?.times === 1);
check("no why is fine", wordsOf("Rye", null) === "rye");

check("resting: says when, and that a person needn't wait", nextTryLine(one, at(1, 2), true, day) === "The engine tries again after day 2. Draft now tries at once.");
check("rested: its turn comes", nextTryLine(one, at(3), true, day).startsWith("The engine tries again when its turn comes."));
check("stopped: says how often and what to do", nextTryLine(three, at(6), true, day) === "It failed 3 times, so the engine has stopped trying. Change its words, or press Draft now.");
check("an idea nobody approved is never promised a try", !/engine/.test(nextTryLine(one, at(1), false, day)));

console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
