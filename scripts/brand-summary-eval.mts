// Brand's one page (2026-12-06, the owner's "Build Brand").
//
//   npx tsx scripts/brand-summary-eval.mts        (npm run eval:brand-summary)
//
// Pure functions from src/lib/brand-summary.ts and src/lib/brand-context-text.ts — the groups and the links that
// open them, the saved state read from rows, what counts as an unsaved change, what Save refuses, the payload Save
// posts and how the server reads it back, each group's line, what is still missing, the words the writer is given
// (the same builder the prompts use), the frame sample's address and the "Kept elsewhere" lines. No browser, no
// database; the page itself is checked in a real browser (see the INVARIANTS section). Exit 1 on any failure.

const S = await import("../src/lib/brand-summary");
const C = await import("../src/lib/brand-context-text");
const {
  BRAND_GROUPS, groupForHash, savedDraft, brandChanges, saveLine, draftProblems, savePayload, saveGroups, parseBrandSave, refusedFor, refusedWebsite,
  groupCards, readiness, promptFacts, promptDocs, writerBrief, pictureLine, endWithName, frameSampleHref, keptRows, quoted, newDocName,
  COLOUR_PROBLEM, EMPTY_FACT_PROBLEM, LONG_LIST_PROBLEM, FACT_LIMITS,
} = S;
const { renderBrandContext, articleCompanyLine, BRAND_DOC_CONTEXT_BUDGET } = C;

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

// ── A saved state, as the page reads it ───────────────────────────────────────
const rows = {
  kit: { primaryColor: "#0D5A84", secondaryColor: null, accentColor: null, headingFont: "Georgia", bodyFont: null, logoUrl: "https://example.test/logo.png", footerCredit: "© LSI Media" },
  org: { description: "LSI Media plans and writes content for small businesses.", descriptionHtml: "<p>LSI Media plans and writes content for small businesses.</p>", industry: "Digital media", audience: "Small business owners" },
  style: "editorial", frame: "footer", handle: "", website: "", icons: "",
  facts: [
    { id: "d1", kind: "differentiator", subject: null, title: "25 years in digital media", detail: null },
    { id: "p1", kind: "feature", subject: "Content plan", title: "A month of posts planned", detail: "Reviewed by a person" },
    { id: "d2", kind: "differentiator", subject: null, title: "A person approves every piece", detail: "Nothing goes out unread" },
  ],
  docs: [
    { id: "x1", name: "Guidelines.pdf", state: "ready", chars: 9000, storageKey: "k1", includeInContext: true, text: "G".repeat(9000), extractError: null },
    { id: "x2", name: "Old deck.pdf", state: "ready", chars: 300, storageKey: "k2", includeInContext: false, text: "Old words here", extractError: null },
    { id: "x3", name: "Broken.pdf", state: "failed", chars: 0, storageKey: "k3", includeInContext: true, text: null, extractError: "No text in it" },
    { id: "x4", name: "Notes", state: "weird", chars: 0, storageKey: null, includeInContext: true, text: null, extractError: null },
  ],
};
const saved = savedDraft(rows);
const facts = { appAccent: "#7c3aed", logoOnFile: true, foundHandle: "@lsimedia", foundWebsite: "lsi.test" };

// ── Groups and their links ────────────────────────────────────────────────────
check("seven groups", BRAND_GROUPS.length === 7);
check("only Company is open to editors", BRAND_GROUPS.filter((g) => !g.admin).map((g) => g.key).join() === "company");
check("old #identity opens colours", groupForHash("#identity") === "colours");
check("old #post-images opens post images", groupForHash("#post-images") === "images");
check("#company opens company", groupForHash("#company") === "company");
check("old #context opens the differences", groupForHash("#context") === "diffs");
check("#documents opens documents", groupForHash("documents") === "docs");
check("a key works as well as an anchor", groupForHash("#products") === "products" && groupForHash("colours") === "colours");
check("#customers is not a group", groupForHash("#customers") === null);
check("no hash, no group", groupForHash("") === null && groupForHash(null) === null);
check("case and spaces don't matter", groupForHash("#Post-Images ") === "images");

// ── Reading the rows ──────────────────────────────────────────────────────────
check("kit read", saved.primaryColor === "#0D5A84" && saved.headingFont === "Georgia" && saved.bodyFont === "");
check("no kit reads empty", savedDraft({ ...rows, kit: null }).primaryColor === "" && savedDraft({ ...rows, kit: null }).footerCredit === "");
check("no org reads empty", savedDraft({ ...rows, org: null }).description === "" && savedDraft({ ...rows, org: null }).audience === "");
check("icons default on", saved.icons === true && savedDraft({ ...rows, icons: "false" }).icons === false && savedDraft({ ...rows, icons: "true" }).icons === true);
check("an unknown style reads as the default", savedDraft({ ...rows, style: "junk" }).style === "editorial" && savedDraft({ ...rows, style: "mix" }).style === "mix");
check("an unknown frame reads as off", savedDraft({ ...rows, frame: "junk" }).frame === "off");
check("facts split by kind, order kept", saved.diffs.map((f) => f.id).join() === "d1,d2" && saved.products.map((f) => f.id).join() === "p1");
check("a fact's nulls read empty", saved.diffs[0].detail === "" && saved.diffs[0].subject === "" && saved.products[0].subject === "Content plan");
check("doc states", saved.docs.map((d) => d.state).join() === "ready,ready,failed,extracting");
check("uploaded means a stored file", saved.docs[0].uploaded && !saved.docs[3].uploaded);
check("an excerpt stops one past the budget", saved.docs[0].excerpt.length === BRAND_DOC_CONTEXT_BUDGET + 1);
check("nothing staged on read", saved.docs.every((d) => !d.remove && !d.retry) && saved.newDoc === null);

// ── What counts as a change ───────────────────────────────────────────────────
check("nothing changed", brandChanges(saved, clone(saved)).length === 0);
{
  const d = clone(saved);
  d.primaryColor = "#0d5a84";
  d.industry = "Digital media  ";
  d.descriptionHtml = "<p>LSI Media plans and writes content   for small businesses.</p>";
  check("case, trailing spaces and html spacing aren't changes", brandChanges(saved, d).length === 0, brandChanges(saved, d));
}
{
  const d = clone(saved);
  d.primaryColor = "#B5371F";
  d.footerCredit = "";
  d.icons = false;
  d.audience = "Founders";
  const c = brandChanges(saved, d);
  check("scalar changes named", eq(c.map((x) => x.text), ["Primary colour", "Footer credit", "Network icons on the frame", "Who it is for"]), c);
  check("scalar changes grouped", eq(c.map((x) => x.group), ["colours", "logo", "images", "company"]), c);
}
{
  const d = clone(saved);
  d.diffs.push({ id: null, key: "n1", subject: "", title: "One team for every format", detail: "" });
  d.diffs[0].detail = "Since 2001";
  d.products = [];
  const c = brandChanges(saved, d);
  check("added, edited and removed facts", eq(c.map((x) => x.text), ["Edited “25 years in digital media”", "Added “One team for every format”", "Removed “A month of posts planned”"]), c);
}
{
  const d = clone(saved);
  d.diffs.reverse();
  check("a reorder is one change", eq(brandChanges(saved, d).map((x) => x.text), ["New order"]));
  d.diffs.splice(1, 0, { id: null, key: "n2", subject: "", title: "New", detail: "" });
  check("a new entry between kept ones doesn't hide the reorder", eq(brandChanges(saved, d).map((x) => x.text), ["Added “New”", "New order"]));
}
{
  const d = clone(saved);
  d.diffs.splice(0, 0, { id: null, key: "n3", subject: "", title: "", detail: "" });
  check("an empty new entry is still a change", brandChanges(saved, d)[0].text === "Added “a new entry”");
}
{
  const d = clone(saved);
  d.docs[0].inUse = false;
  d.docs[1].inUse = true;
  d.docs[2].retry = true;
  d.docs[3].remove = true;
  d.docs[3].inUse = false;
  const c = brandChanges(saved, d);
  check("document changes", eq(c.map((x) => x.text), ["Stop using “Guidelines.pdf”", "Use “Old deck.pdf”", "Read “Broken.pdf” again", "Remove “Notes”"]), c);
}
{
  const d = clone(saved);
  d.newDoc = { name: "", fileName: "Plan.docx", fileBytes: 2000, text: "" };
  check("a chosen file is a change", brandChanges(saved, d).at(-1)?.text === "Add “Plan.docx”");
  d.newDoc = { name: "", fileName: null, fileBytes: 0, text: "   " };
  check("an empty new document isn't", brandChanges(saved, d).length === 0);
  d.newDoc = { name: "", fileName: null, fileBytes: 0, text: "Our boilerplate" };
  check("pasted text is called what the server calls it", brandChanges(saved, d).at(-1)?.text === "Add “Pasted notes”");
}
{
  const d = clone(saved);
  d.audience = "x"; d.primaryColor = "#000000"; d.diffs.pop(); d.docs[0].inUse = false;
  check("changes come in page order", eq([...new Set(brandChanges(saved, d).map((x) => x.group))], ["colours", "company", "diffs", "docs"]));
}
check("save line: nothing", saveLine(0) === "Everything is saved");
check("save line: one", saveLine(1) === "1 unsaved change");
check("save line: many", saveLine(3) === "3 unsaved changes");
check("quoted cuts long titles", quoted("x".repeat(60)) === `“${"x".repeat(39)}…”` && quoted(" short ") === "“short”");
check("new doc names", newDocName({ name: " Brief ", fileName: "a.pdf", fileBytes: 1, text: "" }) === "Brief" && newDocName({ name: "", fileName: "a.pdf", fileBytes: 1, text: "" }) === "a.pdf");

// ── What Save refuses ─────────────────────────────────────────────────────────
const MAX = 10 * 1024 * 1024;
{
  const d = clone(saved);
  d.primaryColor = "#12"; d.accentColor = "blue";
  const p = draftProblems(saved, d, { maxDocBytes: MAX });
  check("two bad colours say it once", p.length === 1 && p[0].group === "colours" && p[0].text === COLOUR_PROBLEM, p);
}
{
  const legacy = clone(saved); legacy.secondaryColor = "teal";
  const d = clone(legacy); d.industry = "Media";
  check("a bad value saved long ago doesn't block another change", draftProblems(legacy, d, { maxDocBytes: MAX }).length === 0);
}
{
  const d = clone(saved); d.primaryColor = "";
  check("a cleared colour is fine", draftProblems(saved, d, { maxDocBytes: MAX }).length === 0);
}
{
  const d = clone(saved); d.handle = "LSI Media"; d.website = "not a site";
  const p = draftProblems(saved, d, { maxDocBytes: MAX });
  check("a handle with a space and a non-address are refused", p.length === 2 && p[0].group === "images" && p[1].group === "company" && p[0].text.includes("“LSI Media”") && p[1].text.includes("www.example.com"), p);
  d.handle = "@LSIMedia"; d.website = "https://www.lsi.test/";
  check("a good handle and address pass", draftProblems(saved, d, { maxDocBytes: MAX }).length === 0);
}
{
  const d = clone(saved); d.products.push({ id: null, key: "n", subject: "X", title: "  ", detail: "" });
  const p = draftProblems(saved, d, { maxDocBytes: MAX });
  check("an entry with no words is refused in its group", p.length === 1 && p[0].group === "products" && p[0].text === EMPTY_FACT_PROBLEM, p);
}
{
  const d = clone(saved);
  d.diffs = Array.from({ length: FACT_LIMITS.perList + 1 }, (_, i) => ({ id: null, key: `k${i}`, subject: "", title: `T${i}`, detail: "" }));
  check("a list past the limit is refused", draftProblems(saved, d, { maxDocBytes: MAX }).some((p) => p.text === LONG_LIST_PROBLEM));
  d.diffs.pop();
  check("a list at the limit is fine", !draftProblems(saved, d, { maxDocBytes: MAX }).some((p) => p.text === LONG_LIST_PROBLEM));
}
{
  const d = clone(saved); d.newDoc = { name: "", fileName: "big.pdf", fileBytes: MAX + 1, text: "" };
  const p = draftProblems(saved, d, { maxDocBytes: MAX });
  check("a file over the limit is refused", p.length === 1 && p[0].group === "docs" && p[0].text.includes("The limit is 10MB"), p);
  d.newDoc.fileBytes = MAX;
  check("a file at the limit is fine", draftProblems(saved, d, { maxDocBytes: MAX }).length === 0);
}

// ── The payload Save posts ────────────────────────────────────────────────────
{
  const d = clone(saved);
  d.primaryColor = "#B5371F"; d.icons = false; d.descriptionHtml = "<p>New words</p>"; d.description = "New words";
  const p = savePayload(saved, d);
  check("only changed fields are posted", eq(Object.keys(p.fields).sort(), ["description", "descriptionHtml", "icons", "primaryColor"]), p.fields);
  check("a boolean stays a boolean", p.fields.icons === false);
  check("no list, document or new document when none changed", eq(p.lists, {}) && p.docs.length === 0 && p.newDoc === null);
  check("groups read from the payload", eq(saveGroups(p), ["colours", "images", "company"]));
}
{
  const d = clone(saved);
  d.diffs = [d.diffs[1], { id: null, key: "n", subject: "ignored", title: "New one", detail: "Proof" }];
  const p = savePayload(saved, d);
  check("a changed list goes whole, in order, with what was removed", eq(p.lists.diffs, { list: [{ id: "d2", subject: "", title: "A person approves every piece", detail: "Nothing goes out unread" }, { id: null, subject: "ignored", title: "New one", detail: "Proof" }], removed: ["d1"] }), p.lists);
  check("an untouched list isn't posted", !("products" in p.lists));
}
{
  const d = clone(saved);
  d.docs[0].inUse = false; d.docs[2].retry = true; d.docs[3].remove = true; d.docs[3].inUse = false;
  d.newDoc = { name: "Plan", fileName: "plan.docx", fileBytes: 10, text: "stale paste" };
  const p = savePayload(saved, d);
  check("document operations", eq(p.docs, [{ id: "x1", inUse: false }, { id: "x3", retry: true }, { id: "x4", remove: true }]), p.docs);
  check("a file carries no pasted text", eq(p.newDoc, { name: "Plan", text: "", file: true }));
  d.newDoc = { name: "", fileName: null, fileBytes: 0, text: "Pasted words" };
  check("pasted text is posted", eq(savePayload(saved, d).newDoc, { name: "", text: "Pasted words", file: false }));
}

// ── The server reads it back ──────────────────────────────────────────────────
{
  const d = clone(saved);
  d.primaryColor = "#b5371f"; d.handle = "@lsi"; d.style = "people"; d.frame = "bands";
  d.diffs.push({ id: null, key: "n", subject: "", title: "Plain language", detail: "" });
  d.docs[1].inUse = true;
  d.newDoc = { name: "", fileName: null, fileBytes: 0, text: "Text" };
  const p = savePayload(saved, d);
  const back = parseBrandSave(JSON.stringify(p));
  check("a payload survives the trip", back.ok && eq(back.save, p), back);
}
check("bad JSON is refused", !parseBrandSave("{nope").ok);
check("a non-object is refused", !parseBrandSave(42).ok && !parseBrandSave(null).ok);
{
  const r = parseBrandSave({ fields: { secondaryColor: "#12345" } });
  check("a bad colour is refused with the page's sentence", !r.ok && r.error === COLOUR_PROBLEM && r.group === "colours", r);
}
{
  const r = parseBrandSave({ fields: { handle: "two words" } });
  check("a bad handle is refused", !r.ok && r.group === "images" && r.error.includes("isn't a handle"), r);
  const w = parseBrandSave({ fields: { website: "nowhere" } });
  check("a bad website is refused", !w.ok && w.group === "company" && w.error.includes("isn't a web address"), w);
}
{
  const r = parseBrandSave({ fields: { style: "junk", frame: "junk", footerCredit: "x".repeat(400), primaryColor: "  " } });
  check("style and frame fall back; text is cut; a blank colour clears", r.ok && r.save.fields.style === "editorial" && r.save.fields.frame === "off" && (r.save.fields.footerCredit as string).length === 300 && r.save.fields.primaryColor === "", r);
}
check("a boolean field must be a boolean", !parseBrandSave({ fields: { icons: "false" } }).ok);
check("a text field must be text", !parseBrandSave({ fields: { industry: 3 } }).ok);
{
  const r = parseBrandSave({ lists: { products: { list: [{ id: null, subject: "S", title: "x".repeat(250), detail: "d" }], removed: [] }, diffs: { list: [{ id: "d1", subject: "dropped", title: "T", detail: "" }], removed: ["d1", "d2", "d2"] } } });
  check("titles cut; products keep a subject, differences don't; kept ids aren't removed", r.ok
    && (r.save.lists.products!.list[0].title.length === 200) && r.save.lists.products!.list[0].subject === "S"
    && r.save.lists.diffs!.list[0].subject === "" && eq(r.save.lists.diffs!.removed, ["d2"]), r);
}
{
  const r = parseBrandSave({ lists: { diffs: { list: [{ id: null, title: " ", detail: "" }], removed: [] } } });
  check("an entry with no words is refused", !r.ok && r.error === EMPTY_FACT_PROBLEM && r.group === "diffs", r);
}
check("the same id twice is refused", !parseBrandSave({ lists: { diffs: { list: [{ id: "a", title: "x" }, { id: "a", title: "y" }], removed: [] } } }).ok);
check("an id that isn't text is refused", !parseBrandSave({ lists: { diffs: { list: [{ id: 5, title: "x" }], removed: [] } } }).ok);
check("a list without removed is refused", !parseBrandSave({ lists: { diffs: { list: [] } } }).ok);
{
  const list = Array.from({ length: FACT_LIMITS.perList + 1 }, (_, i) => ({ id: null, title: `T${i}` }));
  const r = parseBrandSave({ lists: { diffs: { list, removed: [] } } });
  check("a list past the limit is refused by the server too", !r.ok && r.error === LONG_LIST_PROBLEM, r);
}
{
  const r = parseBrandSave({ docs: [{ id: "x1", remove: true, inUse: true }, { id: "x2", inUse: "yes" }, { id: "x3", retry: true }] });
  check("a removal is only a removal; junk is dropped", r.ok && eq(r.save.docs, [{ id: "x1", remove: true }, { id: "x3", retry: true }]), r);
}
check("a document without an id is refused", !parseBrandSave({ docs: [{ inUse: true }] }).ok);
check("a new document with nothing in it is refused", !parseBrandSave({ newDoc: { name: "x", text: " ", file: false } }).ok);
{
  const r = parseBrandSave({ newDoc: { name: "n".repeat(300), text: "ignored", file: true } });
  check("a file's name is cut and its text ignored", r.ok && r.save.newDoc!.name.length === 200 && r.save.newDoc!.text === "" && r.save.newDoc!.file, r);
}
{
  const company = parseBrandSave({ fields: { industry: "Media" } });
  const colours = parseBrandSave({ fields: { industry: "Media", primaryColor: "#000000" }, newDoc: { name: "", text: "t", file: false } });
  check("an editor may save the company", company.ok && refusedFor(company.save, false).length === 0);
  check("an editor may not save an admin's groups", colours.ok && eq(refusedFor(colours.save, false), ["colours", "docs"]));
  const site = parseBrandSave({ fields: { website: "www.lsi.test" } });
  check("⚠ the website is under Company, and an admin's: Publisher reads that site", site.ok && eq(saveGroups(site.save), ["company"]) && refusedWebsite(site.save, false) && !refusedWebsite(site.save, true) && company.ok && !refusedWebsite(company.save, false));
  check("an admin may save anything", colours.ok && refusedFor(colours.save, true).length === 0);
}

// ── Each group's line ─────────────────────────────────────────────────────────
{
  const cards = groupCards(saved, saved, facts);
  const by = Object.fromEntries(cards.map((c) => [c.key, c]));
  check("colours line", by.colours.summary === "#0D5A84 · Georgia" && by.colours.inPlace);
  check("logo line", by.logo.summary === "Logo on file · © LSI Media" && by.logo.inPlace);
  check("images line uses the handle found", by.images.summary === "Editorial · Footer · @lsimedia" && by.images.inPlace);
  check("company line", by.company.summary === "Digital media · for Small business owners" && by.company.inPlace);
  check("list lines", by.diffs.summary === "2 listed" && by.products.summary === "1 listed");
  check("documents line", by.docs.summary === "4 added, 1 in use, 1 being read, 1 unreadable" && by.docs.inPlace, by.docs);
  check("cards in page order with anchors", cards.map((c) => c.anchor).join() === "identity,logo,post-images,company,different,products,documents");
}
{
  const d = clone(saved);
  d.primaryColor = ""; d.headingFont = ""; d.logoUrl = "https://example.test/new.png"; d.footerCredit = "";
  d.frame = "off"; d.style = "mix"; d.description = ""; d.diffs = []; d.products = [];
  d.docs.forEach((x) => { x.inUse = false; });
  const cards = groupCards(d, saved, { ...facts, logoOnFile: false });
  const by = Object.fromEntries(cards.map((c) => [c.key, c]));
  check("no primary colour says what pictures use", by.colours.summary === "No primary colour, so pictures use the app's colour #7C3AED" && !by.colours.inPlace, by.colours);
  check("no app accent either", groupCards(d, saved, { ...facts, appAccent: null }).find((c) => c.key === "colours")!.summary === "No primary colour, so pictures use the app's colour");
  const half = groupCards({ ...d, primaryColor: "#12" }, saved, facts).find((c) => c.key === "colours")!;
  check("a half-typed colour is named, never called missing", half.summary === "“#12” is not a colour yet" && !half.inPlace, half);
  check("a changed logo address is checked on save", by.logo.summary === "New logo address, checked when you save · no footer credit" && !by.logo.inPlace, by.logo);
  check("no frame, no handle in the line", by.images.summary === "Mix · No frame" && by.images.inPlace);
  check("company with no description", by.company.summary === "Nothing written yet · Digital media · for Small business owners" && !by.company.inPlace, by.company);
  check("empty lists", by.diffs.summary === "None listed yet" && !by.diffs.inPlace && !by.products.inPlace);
  check("documents none in use", by.docs.summary.startsWith("4 added, 0 in use") && !by.docs.inPlace);
  const r = readiness(cards);
  check("readiness counts", r.line === "1 of 7 in place" && !r.complete, r);
  check("missing chips in page order", eq(r.missing.map((m) => m.label), ["A primary colour", "A logo", "What the company does", "What makes us different", "Products and services", "A document in use"]), r.missing);
}
{
  const d = clone(saved); d.handle = ""; d.industry = ""; d.audience = "";
  const by = Object.fromEntries(groupCards(d, saved, { ...facts, foundHandle: null }).map((c) => [c.key, c]));
  check("a frame with no handle says so", by.images.summary === "Editorial · Footer · no handle");
  check("a description alone is counted in words", by.company.summary === "9 words written", by.company);
  d.handle = "@typed";
  check("a typed handle wins", groupCards(d, saved, facts).find((c) => c.key === "images")!.summary.endsWith("@typed"));
}
{
  const d = clone(saved);
  d.docs = [];
  d.newDoc = { name: "", fileName: "a.pdf", fileBytes: 1, text: "" };
  check("a staged new document is counted", groupCards(d, saved, facts).find((c) => c.key === "docs")!.summary === "1 added, 0 in use");
  d.newDoc = null;
  check("no documents", groupCards(d, saved, facts).find((c) => c.key === "docs")!.summary === "None added yet");
}
check("all in place", readiness(groupCards(saved, saved, facts)).line === "7 of 7 in place" && readiness(groupCards(saved, saved, facts)).complete);

// ── What the writer is told ───────────────────────────────────────────────────
{
  // The text the prompts carried before the builder moved, frozen: the move must not change a word.
  const before = "Brand tone guardrails (hard rules, they override style preferences):\nNo jargon.\n\nWhat makes this company different (use these as the substance of any claim about it; do not invent others):\n- 25 years — since 2001\n\nProducts and services, with what each actually does (describe only these capabilities; never promise one that isn't listed):\n- Plan: A month planned\n\nReference material from this company's own brand documents. It is background, not copy to reuse verbatim, and it does not override the guardrails above:\n--- Guide ---\nShort text";
  const now = renderBrandContext({
    tone: " No jargon. ",
    facts: [{ kind: "differentiator", title: "25 years", detail: "since 2001", subject: null }, { kind: "feature", title: "A month planned", detail: null, subject: "Plan" }],
    docs: [{ name: "Guide", text: "Short text" }],
  });
  check("the brand block's words are unchanged", now === before, now);
  check("no brand facts, no block", renderBrandContext({ tone: "", facts: [], docs: [{ name: "Empty", text: "  " }] }) === null);
  check("the company line, as the article writer has it", articleCompanyLine({ description: "We write.", industry: "Media", audience: "Founders" }) === "About the organization this blog belongs to (ground every claim in this): We write. Industry: Media. Primary audience: Founders.");
  check("no description, no company line", articleCompanyLine({ description: " ", industry: "Media", audience: "Founders" }) === null && articleCompanyLine(null) === null);
}
{
  const b = writerBrief(saved, "Plain words only.", "Customers' own words: …");
  check("the brief is the company line then the brand block", b.text === [articleCompanyLine(saved), renderBrandContext({ tone: "Plain words only.", facts: promptFacts(saved), stories: "Customers' own words: …", docs: promptDocs(saved) })].join("\n\n"));
  check("one long document is an excerpt", b.text.includes("--- Guidelines.pdf (excerpt) ---") && !b.text.includes("G".repeat(BRAND_DOC_CONTEXT_BUDGET + 1)));
  check("documents not in use, unreadable or being read aren't sent", !b.text.includes("Old deck") && !b.text.includes("Broken") && !b.text.includes("--- Notes"));
  check("words counted", b.words === b.text.split(/\s+/).filter(Boolean).length && b.sizeLine === `About ${b.words} words.`);
  check("nothing missing from the brief", b.notTold.length === 0, b.notTold);
}
{
  const d = clone(saved);
  d.docs[1].inUse = true;
  const b = writerBrief(d, "x");
  check("two documents share the budget", b.text.includes("--- Guidelines.pdf (excerpt) ---\n" + "G".repeat(3000) + "\n\n--- Old deck.pdf ---"));
  d.docs[0].remove = true;
  check("a document staged for removal is left out", !writerBrief(d, "x").text.includes("Guidelines"));
  d.newDoc = { name: "Boilerplate", fileName: null, fileBytes: 0, text: "  Who we are.  " };
  check("pasted text is in the brief at once", writerBrief(d, "x").text.includes("--- Boilerplate ---\nWho we are."));
  d.newDoc = { name: "", fileName: "plan.docx", fileBytes: 9, text: "" };
  check("a chosen file is read only when saved", writerBrief(d, "x").notTold.includes("“plan.docx” until it is saved and read."));
  // A chosen file is not a document the writer has: with nothing else in use, "Not told yet" still says so.
  d.docs.forEach((x) => { x.inUse = false; });
  check("a chosen file alone is not a document in the brief", promptDocs(d).length === 0 && writerBrief(d, "x").notTold.includes("Anything from its documents."), promptDocs(d));
}
{
  const d = clone(saved);
  d.description = ""; d.diffs = []; d.products = []; d.docs = [];
  const b = writerBrief(d, null);
  check("an empty brief", b.text === "" && b.words === 0 && b.sizeLine.startsWith("Nothing yet"));
  check("what isn't told", eq(b.notTold, [
    "What the company does. Without it, the industry and audience aren't sent either.",
    "What makes the company different.", "Its products and services.", "Anything from its documents.",
    "What your customers say (Customer stories).", "Tone guardrails (they are written in Tone & motifs).",
  ]), b.notTold);
  d.industry = ""; d.audience = "";
  check("no description and nothing beside it", writerBrief(d, null).notTold[0] === "What the company does.");
}
{
  const d = clone(saved);
  d.diffs = Array.from({ length: 40 }, (_, i) => ({ id: null, key: `d${i}`, subject: "", title: `D${i}`, detail: "" }));
  d.products = Array.from({ length: 40 }, (_, i) => ({ id: null, key: `p${i}`, subject: "", title: `P${i}`, detail: "" }));
  const f = promptFacts(d);
  check("sixty facts at most, the first of both lists", f.length === 60 && f.filter((x) => x.kind === "differentiator").length === 30 && f[0].title === "D0" && f[1].title === "P0", f.slice(0, 3));
  d.diffs[0].title = "  ";
  check("an entry with no words isn't sent", !promptFacts(d).some((x) => !x.title));
  d.docs = Array.from({ length: 12 }, (_, i) => ({ id: `z${i}`, name: `Doc ${i}`, state: "ready" as const, chars: 5, uploaded: true, error: null, inUse: true, remove: false, retry: false, excerpt: "words" }));
  check("ten documents at most, the oldest", promptDocs(d).length === 10 && promptDocs(d)[9].name === "Doc 9");
}

// ── The picture ───────────────────────────────────────────────────────────────
check("picture line", pictureLine(saved) === "Editorial, footer");
check("a name ending a sentence gets its full stop", endWithName("Draw on in ", "LSI Media") === "Draw on in LSI Media.");
check("a name that ends in one gets no second", endWithName("Draw on in ", "CommunityForce Inc. ") === "Draw on in CommunityForce Inc.");
{
  const d = clone(saved); d.frame = "off"; d.style = "illustration";
  check("picture line with no frame", pictureLine(d) === "Illustration, no frame");
  const href = new URL(frameSampleHref(d, saved), "http://x");
  check("no frame asks for the bare picture", href.searchParams.get("bare") === "1" && !href.searchParams.has("layout"));
}
{
  const d = clone(saved);
  d.frame = "bands"; d.primaryColor = "#B5371F"; d.secondaryColor = "#12"; d.accentColor = ""; d.handle = "two words"; d.website = "www.new.test"; d.icons = false;
  const q = new URL(frameSampleHref(d, saved), "http://x").searchParams;
  check("frame sample: layout and shape", q.get("layout") === "bands" && q.get("shape") === "wide");
  check("frame sample: a good colour goes as typed", q.get("primary") === "#b5371f");
  check("frame sample: a half-typed colour sends the saved one", q.get("secondary") === "");
  check("frame sample: a cleared colour goes empty", q.get("accent") === "");
  check("frame sample: a bad handle sends the saved one", q.get("handle") === "");
  check("frame sample: a good website goes as typed", q.get("website") === "www.new.test");
  check("frame sample: icons off", q.get("icons") === "0");
  const s2 = clone(saved); s2.secondaryColor = "#AABBCC";
  check("frame sample: half-typed falls back to the saved colour", new URL(frameSampleHref(d, s2), "http://x").searchParams.get("secondary") === "#aabbcc");
}

// ── Kept elsewhere ────────────────────────────────────────────────────────────
{
  const k = keptRows({ toneSet: true, topicsActive: 6, topicsArchived: 2, experts: 1, personas: 2, stories: 2, storiesWaiting: 1, keywords: 148, clusters: 12, socialsConnected: 5, socialsTotal: 6, appAccent: "#0d5a84", appLogo: true });
  const by = Object.fromEntries(k.map((r) => [r.id, r]));
  check("tone row", by.tone.value.startsWith("Tone guardrails written") && by.tone.href === "/blog/brand");
  check("topics row", by.topics.value === "6 in use, 2 archived" && by.topics.href === "/ideas/topics");
  check("people row", by.people.value === "1 expert, 2 audience personas");
  check("stories row", by.stories.value === "2 in use, 1 to read" && by.stories.href === "/brand/stories");
  check("keywords row", by.keywords.value === "148 phrases in 12 groups");
  check("accounts row", by.accounts.value === "5 of 6 connected" && by.accounts.href === "/admin/connections");
  check("app row", by.app.value === "#0D5A84 · logo uploaded, the first one pictures use");
  const none = Object.fromEntries(keptRows({ toneSet: false, topicsActive: 0, topicsArchived: 3, experts: 0, personas: 0, stories: 0, storiesWaiting: 0, keywords: 1, clusters: 0, socialsConnected: 0, socialsTotal: 0, appAccent: null, appLogo: false }).map((r) => [r.id, r]));
  check("empty rows say so", none.topics.value === "None yet" && none.people.value === "None yet" && none.stories.value === "None yet" && none.accounts.value === "None connected yet" && none.tone.value.startsWith("No tone guardrails yet"));
  check("one keyword, no groups", none.keywords.value === "1 phrase");
  check("no app colour or logo", none.app.value === "The default colour · no logo uploaded");
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
