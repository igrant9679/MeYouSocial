import { askManyMessage } from "../src/lib/ask-expert";
import * as G from "../src/lib/link-group";
import { handoffManyMessage } from "../src/lib/web-handoff";

/** One link for several articles, the pure half: `npm run eval:link-group`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`); } };

const form = (...ids: string[]) => { const f = new FormData(); ids.forEach((i) => f.append("more", i)); return f; };
check("the ticked ones, each once, never the article itself", G.tickedMore(form("b", "a", "b", "", "c"), "a").join() === "b,c" && G.tickedMore(form(), "a").length === 0);
check("no more than a link may cover", G.tickedMore(form(...Array.from({ length: 40 }, (_, i) => `x${i}`)), "a").length === G.MORE_MAX);

const p = (token: string, state: G.Part["state"], here = false): G.Part => ({ token, title: token, state, here });
check("next: the first to do after this one", G.nextPart([p("a", "todo"), p("b", "done", true), p("c", "later"), p("d", "todo")])?.token === "d");
check("…then back to an earlier one", G.nextPart([p("a", "todo"), p("b", "done", true)])?.token === "a");
check("…never the page itself, nor one not ready", G.nextPart([p("a", "todo", true), p("b", "later"), p("c", "done")]) === null && G.nextPart([]) === null);
check("…and the first of all when this one isn't in it any more", G.nextPart([p("a", "todo"), p("b", "todo")])?.token === "a");
check("what is left besides this one", G.leftIn([p("a", "done", true), p("b", "todo")]) === "todo" && G.leftIn([p("a", "done", true), p("b", "later")]) === "later" && G.leftIn([p("a", "todo", true), p("b", "done")]) === null && G.leftIn([p("a", "later", true)]) === null);
check("how far they are", G.howFar([p("a", "done"), p("b", "todo"), p("c", "later")]) === "1 of 3 done");

check("one article: nothing about covering more", G.linkCovers(1) === "" && G.linkCovers(3).includes("3 articles"));
check("what was left out is named, nothing when all went", G.leftOut([], "x") === "" && G.leftOut(["Rye", "Oats"], "it is live").includes("because it is live: “Rye”, “Oats”"));
check("turning off says what still opens", /no longer opens/.test(G.offSays(1, 0)) && /all 3 articles/.test(G.offSays(3, 0)) && /both articles/.test(G.offSays(2, 0)) && /the other article in/.test(G.offSays(1, 1)) && /other 2 articles/.test(G.offSays(1, 2)) && /already closed/.test(G.offSays(0, 2)));

const ask = askManyMessage({ name: "Kira", titles: ["Rye", "Oats"], url: "https://x.test/q/1/", until: "13 Jan 2027" });
check("the message for questions names every article, once, with one link", ["Hi Kira", "2 articles", "“Rye”", "“Oats”", "13 Jan 2027"].every((w) => ask.includes(w)) && ask.split("https://").length === 2);
const hand = handoffManyMessage({ name: "Kira", articles: [{ title: "Rye", replaces: null, day: "5 Jan 2027" }, { title: "Oats", replaces: "https://y.test/oats", day: null }], url: "https://x.test/w/1/", until: "13 Jan 2027" });
check("the message for the website says which day and which page", hand.includes("“Rye” (on 5 Jan 2027, not before)") && hand.includes("“Oats”, a new version of the page at https://y.test/oats") && hand.includes("https://x.test/w/1/"));

console.log(bad ? `${bad} of ${n} failed` : `link-group: all ${n} passed`);
process.exit(bad ? 1 : 0);
