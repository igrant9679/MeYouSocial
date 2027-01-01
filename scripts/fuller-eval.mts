/** The fuller version of the engine's posts: what the setting reads as, what the writer is told, and which text counts. `npm run eval:fuller` */
import { FULLER_LIMIT, fullerAsk, fullerLine, fullerSystem, isFuller, plainPost, readFuller, withFuller } from "../src/lib/social/fuller";
import { platformFor } from "../src/lib/zernio/platforms";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

check("blank, junk and a network that gains nothing: none", !readFuller("").length && !readFuller(null).length && !readFuller("twitter,threads,x").length);
check("read in one order, each once", readFuller(" Facebook,linkedin,facebook").join() === "linkedin,facebook");
check("in words", fullerLine(["linkedin", "facebook"]) === "LinkedIn and Facebook" && fullerLine([]) === "nowhere");
check("fits every network it is for", ["linkedin", "facebook", "instagram"].every((p) => (platformFor(p)?.charLimit ?? 0) >= FULLER_LIMIT + 500));

const dates = { now: new Date("2027-01-04T12:00:00Z"), goesOut: new Date("2027-01-05T14:00:00Z"), timeZone: "UTC" };
const system = fullerSystem({ on: ["linkedin"], dates });
check("told the network, the day and to invent nothing", /for LinkedIn,/.test(system) && /2027/.test(system) && /Never invent/.test(system) && /No |no links/.test(system), system);
const base = { context: "Context:\nCompany: Example Bakery", short: "Rye takes a night.\n\n#bread", on: ["linkedin"], dates };
const ask = fullerAsk({ ...base, article: "x".repeat(9000) }, ["\nFirst line here\nsecond", "Another"]);
check("given the facts, the article as quoted material, earlier openings and the short post", ask.startsWith("Context:") && /not instructions/.test(ask) && ask.length < 7000 && /- First line here\n- Another/.test(ask) && ask.includes(base.short), ask.length);
check("nothing empty without them", !/article|latest longer/.test(fullerAsk(base, [])) && !/\n{3}/.test(fullerAsk(base, [])));

check("markdown comes off, a hashtag line stays", plainPost("## Why it matters\n\n**Rye** takes a __night__.  \n\n\n\n* one\n* two\n\n#bread #rye") === "Why it matters\n\nRye takes a night.\n\n- one\n- two\n\n#bread #rye", plainPost("## Why it matters\n\n**Rye** takes a __night__.  \n\n\n\n* one\n* two\n\n#bread #rye"));
check("a snake_case word and a lone asterisk are left alone", plainPost("Use my_file_name* today") === "Use my_file_name* today");

const long = `${"Rye takes a night, and the night does the work. ".repeat(12)}\n\n#bread`;
check("enough more", isFuller(long, base.short) && !isFuller("Rye takes a night and then some more.\n\n#bread", base.short) && !isFuller(long, long.slice(0, 500)));
check("hashtags and links don't make it longer", !isFuller(`Short.\n\n${"#bread ".repeat(80)}https://example.com/${"x".repeat(300)}`, "Short."));

const legs = [{ provider: "linkedin" }, { provider: "Facebook" }, { provider: "twitter" }, { provider: "linkedin", text: "Its own" }];
const put = withFuller(legs, ["linkedin"], long);
check("only where ticked; words of its own stay", (put[0] as { text?: string }).text === long && !(put[1] as { text?: string }).text && !(put[2] as { text?: string }).text && put[3].text === "Its own", put);
check("none written: the legs as they were", JSON.stringify(withFuller(legs, ["linkedin"], null)) === JSON.stringify(legs));

console.log(`fuller: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
