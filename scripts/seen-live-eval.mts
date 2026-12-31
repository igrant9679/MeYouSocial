import * as S from "../src/lib/seen-live";

/** Found on your website, the pure half: `npm run eval:seen-live`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const LINES = ["Rye needs less water than people think it does.", "Weigh the flour every single time you bake.", "Don’t open the oven for the first thirty minutes.", "Let the loaf cool – all the way – before you cut it.", "A cold oven gives you a flat and heavy loaf."];
const BODY = `<h2>How to bake rye bread at home</h2>${LINES.map((l) => `<p>${l}</p>`).join("")}<ul><li>Salt</li></ul>`;
const page = (inner: string, title = "How to bake rye") => `<html><head><title>${title}</title><script>var a="${LINES.join(" ")}"</script></head><body><nav><a href="/">Home</a></nav><article>${inner}</article></body></html>`;
// The way sites change a text: other quotes and dashes, spans in words, entities, no paragraphs.
const RETYPED = LINES.map((l) => `<div class="x"><span>${l.replace("’", "'").replace(/–/g, "&mdash;").replace("oven", "ov<b>en</b>")}</span>&nbsp;</div>`).join("\n") + "<h3>How To Bake Rye Bread At Home</h3>";

check("the article's sentences, each once, without the tiny ones", S.sentencesOf(BODY + `<p>${LINES[0]}</p>`).length === 6, S.sentencesOf(BODY));
check("the same text in another dress is the article", JSON.stringify(S.matchOf(BODY, page(RETYPED))) === JSON.stringify({ there: 6, of: 6, missing: null }), S.matchOf(BODY, page(RETYPED)));
const part = S.matchOf(BODY, page(RETYPED.replace("every single time", "now and then")));
check("one sentence changed there: still the article, and the sentence is named", part?.there === 5 && part.missing === LINES[1], part);
check("⚠ a page with the name and only the first lines is not the article", S.matchOf(BODY, page(LINES.slice(0, 2).join(" "))) === null);
check("⚠ text only in a script is not on the page", S.matchOf(BODY, page("<p>Coming soon</p>")) === null);
check("⚠ too short an article proves nothing", S.matchOf(`<p>${LINES[0]}</p>`, page(RETYPED)) === null);
check("⚠ a new version counts only when all of it is there", S.matchOf(BODY, page(RETYPED.replace("every single time", "now and then")), true) === null && !!S.matchOf(BODY, page(RETYPED), true));
check("a text without spaces between words works too", S.matchOf(["今日はパンを焼く方法について詳しく説明します。それから材料を準備してください。", "オーブンを二百二十度に予熱してからパンを入れます。", "焼き上がったら完全に冷めるまで待ってから切ってください。", "ライ麦パンは普通のパンより水分が少なくて済みます。"].map((l) => `<p>${l}</p>`).join(""), page("<p>今日はパンを焼く方法について詳しく説明します。それから材料を準備してください。オーブンを二百二十度に予熱してからパンを入れます。焼き上がったら完全に冷めるまで待ってから切ってください。ライ麦パンは普通のパンより水分が少なくて済みます。</p>")) !== null);

const art = { title: "How to Bake Rye Bread at Home, Step by Step", slug: "bake-rye-bread" };
const listed = [
  { url: "https://a.org/" }, { url: "https://a.org/contact" }, { url: "https://a.org/blog/white-bread-basics" }, { url: "https://a.org/blog/how-to-bake-rye-bread-at-home" },
  { url: "https://www.a.org/blog/how-to-bake-rye-bread-at-home/" }, { url: "https://a.org/p/1182", title: "How to bake rye bread at home, step by step" }, { url: "https://a.org/wp-admin/post.php?post=1", title: art.title },
];
const near = S.likelyPages(art, listed, []);
check("found by its address or by the words of a link, one page once", near.length === 2 && near.includes("https://a.org/p/1182") && near.some((u) => u.includes("rye-bread-at-home")), near);
check("⚠ another article's page is never offered", !S.likelyPages(art, listed, ["http://a.org/p/1182/"]).includes("https://a.org/p/1182"));
check("an address with fewer words is enough, one shared word isn't", S.likelyPages(art, [{ url: "https://a.org/bake-rye-bread" }], []).length === 1 && S.likelyPages(art, [{ url: "https://a.org/bread" }, { url: "https://a.org/home" }], []).length === 0);

const links = S.linksOn(`<a class="c" href="/blog/">Blog</a> <a href='news'>News</a> <a href="mailto:x@a.org">Mail</a> <a href="/p/1182"><h3>How to bake <i>rye</i></h3></a><!-- <a href="/old">Old</a> -->`, "https://a.org/");
check("links with their words", links.map((l) => `${l.url}|${l.title}`).join() === "https://a.org/blog/|Blog,https://a.org/news|News,https://a.org/p/1182|How to bake rye", links);
check("the pages that list posts", S.listingPages([...links, { url: "https://a.org/en/insights" }, { url: "https://a.org/blog/rye" }, { url: "https://a.org/blog" }]).join() === "https://a.org/blog/,https://a.org/news,https://a.org/en/insights");
check("guesses: beside the other articles, and at the top", S.guesses("https://a.org/", "rye", ["https://a.org/blog/old-one/", "https://a.org/blog/older"]).join() === "https://a.org/blog/rye,https://a.org/rye", S.guesses("https://a.org/", "rye", ["https://a.org/blog/old-one/"]));
check("no address of its own, no guess", S.guesses("https://a.org/", null, []).length === 0);

const seen = { url: "https://a.org/rye", at: "2026-12-31T00:00:00.000Z", text: "t", there: 5, of: 6, missing: "Weigh it." };
check("what was kept is read back, anything else is dropped", JSON.stringify(S.readSeen(JSON.stringify({ a: seen, b: { url: 1 }, c: null }))) === JSON.stringify({ a: seen }) && !Object.keys(S.readSeen("oops")).length && !Object.keys(S.readSeen("[1]")).length && !Object.keys(S.readSeen(null)).length);
check("the lines say what was compared", /the same/.test(S.sameLine({ there: 6, of: 6, missing: null })) && S.sameLine(seen) === "5 of its 6 sentences are there. One is missing or worded differently: “Weigh it.”");
const no = { site: "a.org", pages: 0, refused: null, replaces: false };
check("a look without a find says how far it got", /no page that opens there has a name/.test(S.notSeenLine(no)) && /2 pages with a similar name were opened/.test(S.notSeenLine({ ...no, pages: 2 })) && /couldn't be read: no answer/.test(S.notSeenLine({ ...no, refused: "no answer" })) && /older text/.test(S.notSeenLine({ ...no, replaces: true })));

if (bad) { console.error(`seen-live: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`seen-live: all ${n} passed`);
