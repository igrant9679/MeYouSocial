// Slides from an article: the pure rules and the drawing (2026-12-31). src/lib/slides-text.ts, src/lib/images/slides.ts.
//   npm run eval:slides          No network and no database. Made-up data only.
//   npm run eval:slides -- out   also writes the pictures and the PDF into the folder `out`, to look at.
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
const { captionFor, figuresToCheck, HEADING_MAX, moved, readAnswer, readStored, slideLegs, SLIDES_MAX, slidesProblem, TEXT_MAX, tidySlides } = await import("../src/lib/slides-text");
const { drawSlide, layOut, linesOf, SLIDE_H, SLIDE_W, slidesPdf } = await import("../src/lib/images/slides");
const { textWidth } = await import("../src/lib/images/social-frame");
const { pdfProblem } = await import("../src/lib/social/post-extras");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 300)}`}`);
}
const s = (heading: string, text = "One short line.") => ({ heading, text });
const good = { cover: s("Bake bread that keeps for a week", ""), pages: [s("Weigh the flour"), s("Rest the dough"), s("Bake it dark")], last: s("Start with one loaf"), post: "Why bread goes stale.\n\nAnd what helps." };
const ans = (o: object) => readAnswer("```json\n" + JSON.stringify({ ...good, ...o }) + "\n```");

const a = ans({});
check("an answer becomes cover, pages and last slide, in order", a?.slides.length === 5 && a.slides[0].heading.startsWith("Bake bread") && a.slides[4].heading === "Start with one loaf" && a.caption.includes("\n\n"), a);
check("Markdown and emoji are taken out: the server can't draw them", ans({ cover: s("**Bread** 🍞 that keeps") })?.slides[0].heading === "Bread that keeps");
check("no post text, one page, no heading: refused", !ans({ post: "" }) && !ans({ pages: [s("One")] }) && !ans({ last: s("") }));
check("an address, a placeholder or an unchecked claim: refused", !ans({ post: "See https://a.example" }) && !ans({ last: s("Go to www.a.example") }) && !ans({ last: s("Hello {{name}}") }) && !ans({ last: s("Half of all bread [NEEDS SOURCE]") }));
check("a slide too long to draw: refused", !ans({ last: s("x".repeat(HEADING_MAX + 1)) }) && !ans({ last: s("Ok", "x".repeat(TEXT_MAX + 1)) }));
check("never more slides than Instagram takes", ans({ pages: Array.from({ length: 14 }, (_, i) => s(`Point ${"abcdefghijklmn"[i]}`)) })?.slides.length === SLIDES_MAX);
check("not JSON: refused", !readAnswer("Sorry") && !readAnswer(""));

const t = { slides: a!.slides, caption: a!.caption };
check("an edit: no heading, too few and too many are said", /Slide 2 needs a heading/.test(slidesProblem({ ...t, slides: t.slides.map((x, i) => (i === 1 ? s("") : x)) }) ?? "") && /at least 3/.test(slidesProblem({ ...t, slides: t.slides.slice(0, 2) }) ?? "") && /10 slides at most/.test(slidesProblem({ ...t, slides: Array(11).fill(s("A")) }) ?? "") && slidesProblem(t) === null);
check("an edit is tidied: lines joined on a slide, kept in the post", tidySlides({ slides: [s(" A\n b ")], caption: "One \r\n\r\n\r\n\r\nTwo" }).slides[0].heading === "A b" && tidySlides({ slides: [], caption: "One \r\n\r\n\r\n\r\nTwo" }).caption === "One\n\nTwo");
check("a figure the article doesn't have is named, once", JSON.stringify(figuresToCheck({ slides: [s("Save 30%"), s("30% less"), s("In 7 days")], caption: "" }, { title: "Bread", body: "<p>It keeps 7 days.</p>" })) === '["30"]', figuresToCheck({ slides: [s("Save 30%"), s("30% less"), s("In 7 days")], caption: "" }, { title: "Bread", body: "<p>It keeps 7 days.</p>" }));
check("moving: one place, and never off the end", moved(t.slides, 0, 1)[1] === t.slides[0] && moved(t.slides, 0, -1) === t.slides && moved(t.slides, 4, 1) === t.slides);
check("what is stored is read back; anything else is nothing", readStored(JSON.stringify({ ...t, source: "x", at: "1", before: null }))?.slides.length === 5 && !readStored(null) && !readStored("{}") && !readStored("no"));

const acc = (platform: string) => ({ accountId: platform, platform });
const l = slideLegs(["LinkedIn", "instagram", "facebook", "threads", "twitter", "pinterest", "youtube", "tiktok"].map(acc), 7);
check("LinkedIn gets the PDF; Instagram, Facebook and Threads the pictures", JSON.stringify(l.legs.map((x) => [x.account.platform, x.as])) === '[["LinkedIn","pdf"],["instagram","pictures"],["facebook","pictures"],["threads","pictures"]]', l.legs);
check("the rest are left out, each with why", l.leftOut.length === 4 && l.leftOut.find((x) => x.network === "twitter")?.why === "takes 4 pictures in a post" && l.leftOut.find((x) => x.network === "youtube")?.why === "takes only videos", l.leftOut);
check("four slides fit X too", slideLegs([acc("twitter")], 4).legs.length === 1);
check("the address goes under the words, but not on Instagram", captionFor("Hi", "https://a.example/x", "facebook") === "Hi\n\nhttps://a.example/x" && captionFor("Hi", "https://a.example/x", "Instagram") === "Hi" && captionFor("Hi", null, "facebook") === "Hi");

const maxW = SLIDE_W - 180;
const long = "Donaudampfschifffahrtsgesellschaftskapitaenswitwenrente";
check("a word wider than a line is broken, never cut off", linesOf(`Die ${long} heute`, 80, maxW, true).join("").replaceAll(" ", "") === `Die${long}heute` && linesOf(long, 80, maxW, true).every((x) => textWidth(x, 80, true) <= maxW));
for (const big of [true, false]) {
  const worst = layOut(s("W".repeat(HEADING_MAX), "W ".repeat(TEXT_MAX / 2).trim()), big, 890);
  check(`the longest words allowed fit the slide (${big ? "cover" : "page"})`, worst.height <= 890 && worst.headLines.join("").length === HEADING_MAX, worst.height);
}
const logo = await sharp({ create: { width: 300, height: 120, channels: 4, background: "#c0392b" } }).png().toBuffer();
const brand = { brandName: "Harbour Bakery & Co", logo, handle: "@harbourbakery", website: "harbourbakery.example", colors: { primary: "#0f4c5c", secondary: null, accent: "#e36414" } };
const pictures = await Promise.all(t.slides.map((x, i) => drawSlide(x, i, t.slides.length, brand)));
const meta = await Promise.all(pictures.map((p) => sharp(p).metadata()));
check("each slide is a 4:5 JPEG well under the networks' limits", meta.every((m) => m.format === "jpeg" && m.width === SLIDE_W && m.height === SLIDE_H) && pictures.every((p) => p.length < 1_000_000), pictures.map((p) => p.length));
check("signs that mean something in SVG are drawn, not read", (await drawSlide(s("Flour & <water> \"salt\""), 1, 3, { ...brand, logo: null, colors: {} })).length > 1000);
const pdf = await slidesPdf(pictures, "Bread & more");
check("the PDF has a page for each, and LinkedIn's check takes it", pdfProblem(pdf) === null && (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length === t.slides.length);

const dir = process.argv[2];
if (dir) {
  mkdirSync(dir, { recursive: true });
  pictures.forEach((p, i) => writeFileSync(`${dir}/${i + 1}.jpg`, p));
  writeFileSync(`${dir}/slides.pdf`, pdf);
  const pale = { ...brand, logo: null, colors: { primary: "#f4c542", accent: "#111111" } };
  const text = "A cool dough rises slowly, tastes better and is far easier to shape. Give it a night in the fridge, then an hour on the table before it goes in.";
  writeFileSync(`${dir}/pale.jpg`, await drawSlide(s("Let the dough rest overnight", text), 2, 6, pale));
  writeFileSync(`${dir}/pale-cover.jpg`, await drawSlide(s("How to bake bread that still tastes good on Thursday", "Three habits, no special flour"), 0, 6, pale));
  writeFileSync(`${dir}/full.jpg`, await drawSlide(s("A heading that uses every one of the eighty characters it is allowed to have, ok", `${text} ${text}`.slice(0, 280)), 2, 6, brand));
}
console.log(fail ? `slides: ${fail} FAILED, ${pass} passed` : `slides: all ${pass} passed`);
process.exit(fail ? 1 : 0);
