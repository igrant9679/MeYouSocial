// A video script from an article, the pure half: what is asked and what an answer has to be. src/lib/article-script-text.ts.
//   npx tsx scripts/article-script-eval.mts   (npm run eval:article-script)
import { readFileSync } from "node:fs";
import { articleAsk, articleBlock, ARTICLE_MAX, fitting, lengthsFor, minutesFrom, readScriptAnswer, saidIn, USUAL_MINUTES } from "../src/lib/article-script-text";
import { scriptSections } from "../src/lib/script-outline";
import { extractShotList } from "../src/lib/shot-list";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error(`  ✗ ${what}`, got === undefined ? "" : JSON.stringify(got).slice(0, 400)); } };
const said = (words: number) => Array.from({ length: words / 10 }, () => "Feed the starter each day and keep the jar warm.").join(" ");
const good = (body: string, minutes = 2) => { const r = readScriptAnswer(body, minutes); return "problem" in r ? { title: null, body: "", problem: r.problem } : { ...r, problem: "" }; };

const a = good(`Title: Keep your starter alive\n\n## Hook\n${said(150)}\n[B-roll: a jar on a shelf]\n\n## Feed it\n${said(150)}`);
check("title and script are parted", a.title === "Keep your starter alive" && a.body.startsWith("## Hook") && !/Title:/.test(a.body), a);
check("its parts and its shots are found", scriptSections(a.body).map((s) => s.title).join() === "Hook,Feed it" && extractShotList(a.body)[0]?.description === "a jar on a shelf" && extractShotList(a.body)[0]?.section === "Hook");
const b = good("```markdown\nHere is the script:\n**Title:** \"The *quiet* trick\"\n---\n**Hook**\n" + said(200) + "\n### Next\nMore.\n```");
check("a fence, words before the title, bold parts and a line across are tidied", b.title === "The quiet trick" && b.body.startsWith("## Hook\n") && b.body.includes("\n## Next") && !b.body.includes("```"), b);
check("bold inside a sentence stays", good(`Title: X\n${said(200)}\n**Never** skip a day.`).body.includes("**Never** skip a day."));
const c = good(`## Hook\n${said(200)}`);
check("no title: the script is kept, the title left to the caller", c.title === null && c.body.startsWith("## Hook"), c);
check("⚠ the first line of a script without a title isn't lost", good(`${said(200)}\nTitle case matters.`).body.startsWith("Feed"));
check("⚠ too short is refused, with its count", /100 words, too short for 8 minutes/.test(good(`Title: X\n${said(100)}`, 8).problem), good(`Title: X\n${said(100)}`, 8));
check("cues and headings aren't spoken words", /too short/.test(good(`Title: X\n## ${said(200)}\n[B-roll: ${said(200)}]\nHello there.`).problem));
check("empty is refused", good("").problem === "it came back empty");
check("⚠ a blank to fill in is refused, a shot called insert isn't", /blank/.test(good(`Title: X\nHi, I'm [Your Name]. ${said(200)}`).problem) && !good(`Title: X\n[Insert: the jar]\n${said(200)}`).problem && !good(`Title: X\n[Graphic: your plan]\n${said(200)}`).problem);

const ask = articleAsk({ minutes: 4, language: "Spanish", live: true });
check("the ask says length, language and the link of a live article", /about 4 minutes/.test(ask) && /510 to 660/.test(ask) && /in Spanish/.test(ask) && /linked below the video/.test(ask), ask);
check("an article that isn't live is never pointed to", !/linked below/.test(articleAsk({ minutes: 2, language: "English", live: false })));
check("the article is cut at its limit, and named when its title may be said", articleBlock("T", "x".repeat(ARTICLE_MAX + 50)).length < ARTICLE_MAX + 60 && articleBlock(null, "x").startsWith("The article this video is made from:\n"));
check("only an offered length counts", minutesFrom("8") === 8 && minutesFrom("90") === USUAL_MINUTES && minutesFrom(null) === USUAL_MINUTES);
check("⚠ an article is never stretched over more minutes than it can fill", !lengthsFor(149).length && lengthsFor(150).join() === "2" && lengthsFor(479).join() === "2" && lengthsFor(480).join() === "2,4" && lengthsFor(2000).join() === "2,4,8" && fitting(8, [2, 4]) === 4 && fitting(2, [2, 4]) === 2);
check("a length is said in words", saidIn(40) === "40 seconds" && saidIn(62) === "1 minute" && saidIn(255) === "4 minutes" && saidIn(0) === "5 seconds");

for (const f of ["src/app/actions/canvas.ts", "src/lib/jobs/agent.ts", "src/app/api/scripts/[id]/generate/route.ts"]) {
  check(`⚠ ${f} tells its writers the article`, (readFileSync(f, "utf8").match(/sourceArticle\(|articleBlock\(/g) ?? []).length >= 2);
}
console.log(bad ? `article script: ${bad} of ${n} FAILED` : `article script: ${n} checks passed`);
process.exit(bad ? 1 : 0);
