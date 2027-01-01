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
for (const [what, raw] of [["WordPress's editor", "https://example.org/wp-admin/post.php?post=12&action=edit"], ["a site in a folder", "https://example.org/blog/wp-admin/post.php?post=1"], ["a draft preview", "https://example.org/?p=12&preview=true"], ["the link's own page", "https://example.com/w/cmyb2u0bx001id3o4wz2js0pf.g0Ys34jRsG5TiEj398skCDXaBwsSq5XQ/"], ["Publisher", "https://myspublisher.app/blog/cmyb2u0bx001id3o4wz2js0pf"]] as const) {
  const said = at(raw);
  check(`${what} is not where it is live`, !said.ok && /as a visitor would/.test(said.message), said);
}
check("…but a page that only looks a little like one is", at("https://example.org/w/our-work").ok && at("https://example.org/preview-of-spring").ok && at("https://example.org/wp-administration").ok);
const taken = at("http://example.org/blog/forms?utm=1");
check("another article's page is refused, by name", !taken.ok && /Grant forms/.test(taken.message));

check("what was sent is read back", JSON.stringify(W.readNote('{"url":"https://a.org/b","text":"t"}')) === '{"url":"https://a.org/b","text":"t"}');
check("anything else is nothing", W.readNote(null) === null && W.readNote("oops") === null && W.readNote("null") === null && W.readNote('{"url":"javascript:alert(1)"}') === null);

const m = { name: "Kira", title: "T", url: "https://x.test/w/1", until: "13 Jan 2027", replaces: null, day: null };
check("the message has the name, the article, the link and the day", ["Hi Kira", "“T”", m.url, "13 Jan 2027", "put it on our website"].every((w) => W.handoffMessage(m).includes(w)));
check("…and for a new version, the page it replaces", W.handoffMessage({ ...m, replaces: "https://a.org/old" }).includes("replace the page at https://a.org/old"));
check("a set day is in the message, and no day is not", W.handoffMessage({ ...m, day: "15 Jan 2027" }).includes("on 15 Jan 2027, not before") && !W.handoffMessage(m).includes("not before"));
const iso = (d: Date) => d.toISOString().slice(0, 10), noon = new Date("2027-01-10T12:00:00Z");
check("a day counts only while it is still ahead", W.dayAhead(new Date("2027-01-15T09:00:00Z"), iso, noon) === "2027-01-15" && W.dayAhead(new Date("2027-01-10T15:00:00Z"), iso, noon) === null && W.dayAhead(new Date("2027-01-02T09:00:00Z"), iso, noon) === null && W.dayAhead(null, iso, noon) === null);
check("which text was copied is read, and is never an answer", W.readCopied('{"text":"abc"}') === "abc" && W.readNote('{"text":"abc"}') === null && W.readCopied(null) === null && W.readCopied("[]") === null);
const H = { id: "1", name: "Kira", until: now, views: 0, live: null, group: null }, d = (s: string) => new Date(`${s}T09:00:00Z`);
check("a link stays open two weeks, and a week past the article's day", W.openFor(null, noon) === 14 && W.openFor(d("2027-01-15"), noon) === 14 && W.openFor(d("2027-01-20"), noon) === 30 && W.openFor(d("2027-02-10"), noon) === 60 && W.openFor(d("2027-01-02"), noon) === 14);
check("…and the longest there is when the day is further off", W.openFor(d("2027-08-01"), noon) === 60);
const on = (s: string) => W.handDay(d(s), iso, noon)!;
check("a day is ahead, today (also after its hour) or past", on("2027-01-15").when === "ahead" && on("2027-01-10").when === "today" && on("2027-01-09").when === "past" && W.handDay(null, iso, noon) === null);
check("each is said as what it is", /go on the website is 2027-01-15/.test(W.handDayLine(on("2027-01-15"))) && /^Today is/.test(W.handDayLine(on("2027-01-10"))) && /nobody has marked/.test(W.handDayLine(on("2027-01-09"))) && W.handDayShort(on("2027-01-10")) === "due today" && W.handDayShort(on("2027-01-09")) === "was due 2027-01-09");
check("⚠ nobody is promised that Publisher publishes it", /a person does it/.test(W.daySet(true)) && !/person/.test(W.daySet(false)));
check("the day's notice says who has it, or what holds it", /Nobody has it yet/.test(W.dayCame("T", null, []).body) && /Kira has the link/.test(W.dayCame("T", H, []).body) && /a check holds it: Alt text/.test(W.dayCame("T", H, ["Alt text"]).body) && W.dayCame("T", null, []).title.endsWith(W.DUE_ON_SITE));
const h = { id: "1", name: "Kira", until: now, views: 0, live: null, group: null };
check("the line says whether it was opened", /Not opened yet/.test(W.handoffLine(h, "x")) && /opened once/.test(W.handoffLine({ ...h, views: 1 }, "x")) && /opened 3 times/.test(W.handoffLine({ ...h, views: 3 }, "x")));
check("a row says where it stands", W.handoffStatus(null).includes("not on your website") && W.handoffStatus(h) === "Kira has the link" && W.handoffStatus({ ...h, live: { url: "u", at: now, changed: false } }) === "Kira says it's live");

console.log(bad ? `✗ ${bad} of ${n} failed` : `✓ ${n} checks`);
process.exit(bad ? 1 : 0);
