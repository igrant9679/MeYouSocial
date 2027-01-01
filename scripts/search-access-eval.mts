/** Why the search figures are missing, and how to get them (lib/search-access.ts). Made-up sites; no network, no database. */
import { ACCESS_MARK, accessOf, addItYourself, askForAccess, askForBoth, historyMissing, oldAddress, refusedSays, sameWebsite, searchNote } from "../src/lib/search-access";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const own = (...urls: string[]) => urls.map((siteUrl) => ({ siteUrl, permissionLevel: "siteOwner" }));
const W = "https://www.bakery.example/";

check("the whole domain is offered first", sameWebsite(own("https://bakery.example/", "sc-domain:bakery.example"), W) === "sc-domain:bakery.example");
check("else the same host, https before http", sameWebsite(own("http://bakery.example/", "https://bakery.example/"), W) === "https://bakery.example/");
check("⚠ the http:// address alone isn't an https site's figures", sameWebsite(own("http://bakery.example/", "http://www.bakery.example/"), W) === null && sameWebsite(own("http://bakery.example/"), "sc-domain:bakery.example") === null);
check("it is for a site entered with http://", sameWebsite(own("http://bakery.example/"), "http://www.bakery.example/") === "http://bakery.example/");
check("a domain covers a site under it", sameWebsite(own("sc-domain:bakery.example"), "https://shop.bakery.example/") === "sc-domain:bakery.example");
check("⚠ but a part of the site isn't the site", sameWebsite(own("https://shop.bakery.example/", "sc-domain:shop.bakery.example", "https://www.bakery.example/blog/"), W) === null);
check("⚠ another site is never offered", sameWebsite(own("sc-domain:mybakery.example", "https://cakes.example/"), W) === null);
check("⚠ nor one the account was never confirmed on", sameWebsite([{ siteUrl: "sc-domain:bakery.example", permissionLevel: "siteUnverifiedUser" }], W) === null);
check("nothing is offered when the one entered can be read", sameWebsite(own(W, "sc-domain:bakery.example"), W) === null && sameWebsite([{ siteUrl: W, permissionLevel: "siteUnverifiedUser" }, ...own("sc-domain:bakery.example")], W) === "sc-domain:bakery.example");

check("an owner of the old http:// address is known", oldAddress(own("https://cakes.example/", "http://bakery.example/"), W) === "http://bakery.example/" && oldAddress(own("http://bakery.example/"), "sc-domain:bakery.example") === "http://bakery.example/");
check("⚠ not somebody who only reads it, another site, or a site entered with http://", oldAddress([{ siteUrl: "http://bakery.example/", permissionLevel: "siteFullUser" }], W) === null && oldAddress(own("http://cakes.example/", "http://bakery.example/blog/"), W) === null && oldAddress(own("http://bakery.example/"), "http://www.bakery.example/") === null);
check("it is a thing to try, not a promise", /may be able to add it/.test(addItYourself("http://bakery.example/", "ana@bakery.example")) && /send the message below/.test(addItYourself("http://bakery.example/", "ana@bakery.example")));

const st = (message: string, over: object = {}) => ({ ok: false, message, failures: 562, lastOkAt: null, ...over });
const no = st("User does not have sufficient permission for site 'https://www.bakery.example/'. (HTTP 403) The connected Google account needs access.");
check("a refusal is a refusal", accessOf(true, no) === "refused" && ACCESS_MARK.refused.text !== "connected");
check("⚠ an API that is switched off isn't", accessOf(true, st("That Google API isn't enabled on the Cloud project yet — this is NOT a permissions problem, so granting access won't help")) === "failed");
check("a lost sign-in isn't either", accessOf(true, st("The connected Google account's token could not be refreshed — reconnect it")) === "failed");
check("not set up, not read yet, read", accessOf(false, no) === "none" && accessOf(true, undefined) === "waiting" && accessOf(true, st("", { ok: true })) === "ok");
check("only 'ok' says connected", Object.entries(ACCESS_MARK).every(([k, v]) => (v.text === "connected") === (k === "ok")));
check("a page adds nothing when it is read or not set up", searchNote("ok") === null && searchNote("none") === null && !!searchNote("refused") && !!searchNote("failed"));
check("what is wrong names the site and the tries", /bakery\.example: 562 tries in a row, never once read\./.test(refusedSays(no, W)), refusedSays(no, W));
check("one try, and read before", /at the last try\. Until/.test(refusedSays(st("403", { failures: 1, lastOkAt: "2026-12-01" }), W)), refusedSays(st("403", { failures: 1, lastOkAt: "2026-12-01" }), W));

const ask = askForAccess({ identity: "ana@bakery.example", site: "sc-domain:bakery.example", company: "Ana's Bakery" });
check("the message names the address, the site and the permission", !!ask && ask.includes("enter ana@bakery.example") && ask.includes("figures of bakery.example") && ask.includes("Restricted") && !ask.includes("sc-domain"), ask);
const two = askForBoth({ identity: "ana@bakery.example", site: "sc-domain:bakery.example", tag: "G-AAAAAAAAA1", company: "Ana's Bakery" });
check("one message asks for both, each with its own steps", !!two && /Google Search Console:\n1\./.test(two) && /Google Analytics:\n1\./.test(two) && two.split("ana@bakery.example").length === 3 && two.includes("G-AAAAAAAAA1") && two.includes("Restricted") && two.includes("Viewer") && !two.includes("sc-domain"), two);
check("⚠ nor for both without an address", askForBoth({ identity: "the connected Google account", site: W, tag: "G-AAAAAAAAA1", company: "x" }) === null);
check("⚠ no address known, no message", askForAccess({ identity: "the connected Google account", site: W, company: "x" }) === null);

const now = Date.parse("2027-01-20T00:00:00Z");
check("⚠ never read: the history is missing", historyMissing(null, null, now) && historyMissing(undefined, "", now));
check("read six hours ago: it isn't", !historyMissing("2027-01-19T18:00:00Z", null, now));
check("just pulled: it isn't", !historyMissing(null, "2027-01-19T00:00:00Z", now));
check("silent for two weeks: it is", historyMissing("2027-01-06T00:00:00Z", "2026-12-01T00:00:00Z", now));

console.log(bad ? `search-access: ${bad} of ${n} FAILED` : `search-access: all ${n} passed`);
process.exit(bad ? 1 : 0);
