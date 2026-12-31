import * as W from "../src/lib/web-handoff";

/** Put it on the website, the pure half: `npm run eval:web-handoff`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const now = new Date();
check("no website: a person puts it up", W.byHand({ site: false, refreshStartedAt: null, wpPostId: null }));
check("a website: Publisher does", !W.byHand({ site: true, refreshStartedAt: null, wpPostId: null }));
check("…a new version of a page put up by hand is still a person's", W.byHand({ site: true, refreshStartedAt: now, wpPostId: null }) && !W.byHand({ site: true, refreshStartedAt: now, wpPostId: 7 }));

const others = [{ title: "Grant forms", publishedUrl: "https://www.example.org/blog/forms/" }, { title: "No page yet", publishedUrl: null }];
const at = (raw: string) => W.liveAddress(raw, others);
check("a page's own address is taken", JSON.stringify(at(" https://example.org/blog/new ")) === JSON.stringify({ ok: true, url: "https://example.org/blog/new" }), at("https://example.org/blog/new"));
check("not an address, or not one a browser opens", !at("example.org/blog").ok && !at("").ok && !at("javascript:alert(1)").ok && !at("ftp://example.org/x").ok && !at("https://localhost/x").ok);
const home = at("https://example.org/");
check("the home page is refused, and says why", !home.ok && /home page/.test(home.message));
const taken = at("http://example.org/blog/forms?utm=1");
check("another article's page is refused, by name", !taken.ok && /Grant forms/.test(taken.message));

check("what was sent is read back", JSON.stringify(W.readNote('{"url":"https://a.org/b","text":"t"}')) === '{"url":"https://a.org/b","text":"t"}');
check("anything else is nothing", W.readNote(null) === null && W.readNote("oops") === null && W.readNote("null") === null && W.readNote('{"url":"javascript:alert(1)"}') === null);

const m = { name: "Kira", title: "T", url: "https://x.test/w/1", until: "13 Jan 2027", replaces: null };
check("the message has the name, the article, the link and the day", ["Hi Kira", "“T”", m.url, "13 Jan 2027", "put it on our website"].every((w) => W.handoffMessage(m).includes(w)));
check("…and for a new version, the page it replaces", W.handoffMessage({ ...m, replaces: "https://a.org/old" }).includes("replace the page at https://a.org/old"));
const h = { id: "1", name: "Kira", until: now, views: 0, live: null };
check("the line says whether it was opened", /Not opened yet/.test(W.handoffLine(h, "x")) && /opened once/.test(W.handoffLine({ ...h, views: 1 }, "x")) && /opened 3 times/.test(W.handoffLine({ ...h, views: 3 }, "x")));
check("a row says where it stands", W.handoffStatus(null).includes("not on your website") && W.handoffStatus(h) === "Kira has the link" && W.handoffStatus({ ...h, live: { url: "u", at: now, changed: false } }) === "Kira says it's live");

console.log(bad ? `✗ ${bad} of ${n} failed` : `✓ ${n} checks`);
process.exit(bad ? 1 : 0);
