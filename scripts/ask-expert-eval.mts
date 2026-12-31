import * as A from "../src/lib/ask-expert";

/** Ask someone who knows, the pure half: `npm run eval:ask-expert`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`); } };

check("questions that can't be read are none", A.parseQuestions("{oops").length === 0 && A.parseQuestions('[{"x":1},{"q":"Why?","intakeId":"cases"}]').length === 1);
check("nothing sent: an empty place per question", JSON.stringify(A.readSuggested(null, 2)) === "[null,null]" && JSON.stringify(A.readSuggested("oops", 1)) === "[null]");
const one = A.addSuggested(null, ["We ran 12 pilots.", ""], "Kira", "2026-12-30T10:00:00Z", 2)!;
check("an answer keeps its words, name and time", JSON.stringify(A.readSuggested(one, 2)) === JSON.stringify([{ a: "We ran 12 pilots.", by: "Kira", at: "2026-12-30T10:00:00Z" }, null]));
const two = A.readSuggested(A.addSuggested(one, ["", "Mostly banks."], "Bianca", "2026-12-31T10:00:00Z", 2), 2);
check("a box left blank keeps what an earlier person sent", two[0]?.by === "Kira" && two[1]?.by === "Bianca");
check("nothing but spaces is nothing sent", A.addSuggested(one, ["  ", "\n"], "Bianca", "x", 2) === null);
check("an answer past the questions is dropped", A.readSuggested(A.addSuggested(null, ["a", "b", "c"], "K", "x", 2), 3)[2] === null);
check("hidden characters go, lines stay", A.cleanAnswer(" a\u202eb\u0000c\r\nd ") === "a b c\nd");
check("no longer than a box holds", A.cleanAnswer("x".repeat(9_000)).length === A.ANSWER_MAX && A.cleanAnswer(null) === "");
const s = two[0];
check("unchanged words are the colleague's", A.saidBy(s, "We ran 12 pilots.\n") === "Kira");
check("changed words are whoever saved them", A.saidBy(s, "We ran 13 pilots.") === null && A.saidBy(null, "x") === null);
const m = A.askMessage({ name: "Kira", title: "T", url: "https://x.test/q/1", until: "13 Jan 2027", questions: 1 });
check("the message has the name, the link and the day", ["Hi Kira", "https://x.test/q/1", "13 Jan 2027", "there is a question"].every((w) => m.includes(w)));
check("…and says how many when there are more", A.askMessage({ name: "K", title: "T", url: "u", until: "d", questions: 8 }).includes("there are 8 questions"));
check("the line says whether it was opened", A.askedLine({ name: "K", views: 0 }, "d").includes("Not opened yet") && A.askedLine({ name: "K", views: 1 }, "d").includes("Opened once") && A.askedLine({ name: "K", views: 3 }, "d").includes("3 times"));

console.log(bad ? `${bad} of ${n} failed` : `ask-expert: all ${n} passed`);
process.exit(bad ? 1 : 0);
