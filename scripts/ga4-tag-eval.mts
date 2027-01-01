/** Which Analytics tag a website sends to, and whose property that is (lib/ga4-tag.ts). Made-up ids; no network, no database. */
import { askForViewer, matchTags, offerLine, tagScript, tagsIn } from "../src/lib/ga4-tag";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const page = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF"></script><script>gtag('config','G-AB12CD34EF');gtag('config','AW-123456789')</script><script>(w,d,s,l,'GTM-5X9ABCD')</script><p>G-FORCE training, model G-123 and the G-SUITE</p><a class="g-ab12cd34ef">`;
const t = tagsIn(page);
check("a page's tag and container, each once", t.ids.join() === "G-AB12CD34EF" && t.containers.join() === "GTM-5X9ABCD", t);
check("⚠ words that look like one aren't", tagsIn("G-FORCE G-SUITE G-123456 XG-AB12CD34EF1").ids.length === 0);
check("a Google tag is a container too", tagsIn("id=GT-MR25ABC").containers.join() === "GT-MR25ABC");
check("the script is asked at Google", tagScript("GTM-5X9ABCD") === "https://www.googletagmanager.com/gtm.js?id=GTM-5X9ABCD" && tagScript("G-AB12CD34EF").includes("/gtag/js?id=G-"));

check("same, other, none", matchTags(["G-1", "G-2"], ["G-2"]) === "same" && matchTags(["G-1"], ["G-2", null]) === "other" && matchTags([], ["G-2"]) === "none");
check("⚠ unknown while one side wasn't read", matchTags(null, ["G-2"]) === "unknown" && matchTags(undefined, ["G-2"]) === "unknown" && matchTags(["G-1"], null) === "unknown" && matchTags(["G-1"], [null]) === "unknown");

const offer = { id: "42", name: "Bakery site", tag: "G-1", sessions28: 4210 };
check("the offer says its visits, or nothing about them", /“Bakery site” \(property 42\).*: 4,210 visits in 28 days\.$/.test(offerLine(offer, "bakery.example")) && /can read\.$/.test(offerLine({ ...offer, sessions28: null }, "bakery.example")) && /: 1 visit in/.test(offerLine({ ...offer, sessions28: 1 }, "x")));
const ask = askForViewer({ identity: "ana@bakery.example", site: "bakery.example", tag: "G-1", company: "Ana's Bakery" });
check("the message names the address, the tag and the role", !!ask && ask.includes("enter ana@bakery.example") && ask.includes("measurement ID is G-1") && ask.includes("Viewer"), ask);
check("⚠ no address known, no message", askForViewer({ identity: "the connected Google account", site: "x", tag: "G-1", company: "x" }) === null);

console.log(bad ? `ga4-tag: ${bad} of ${n} FAILED` : `ga4-tag: all ${n} passed`);
process.exit(bad ? 1 : 0);
