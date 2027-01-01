// Articles' tabs (2026-12-10, the owner's "Articles' three tabs", after the "Articles' tabs" mock-ups).
//
//   npx tsx scripts/articles-tabs-eval.mts        (npm run eval:articles-tabs)
//
// Pure functions from src/lib/articles-tabs-view.ts: the Audit (address, safe return, which list a row is in, counts,
// search, the row opened, the next one, the head's one button, Clear results, and each row's controls against the OLD
// row's conditions), the Website (the open group, the groups shown, its controls against the OLD page's conditions,
// the one-line summary of how articles land, the last publish as lines) and the Calendar (the panel's controls against
// the OLD chip's, the day names, the sentences). A redesign moves functions; it adds and removes none. Also the
// entity decoding a WordPress title now gets (lib/html-safety.ts). Exit 1 on any failure. Made-up data only.

// ARTICLES_TABS_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/articles-tabs-view") = await import(process.env.ARTICLES_TABS_VIEW_MODULE ?? "../src/lib/articles-tabs-view");
const {
  AUDIT_SHOWS, readAuditState, auditHref, auditReturn, inShow, auditCounts, visibleAudit, pickAuditOpen, nextAfter,
  auditControls, ideaLabel, statusLabel, auditHeadButton, canClearAudit, recLabel,
  WEBSITE_GROUPS, readWebsiteOpen, websiteHref, groupsShown, websiteControls, landingSummary, reportRows,
  calendarControls, dayName, whenLine, trayLine,
} = V;
const { decodeEntities } = await import("../src/lib/html-safety");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
type Role = "VIEWER" | "EDITOR" | "ADMIN";
const ROLES: Role[] = ["VIEWER", "EDITOR", "ADMIN"];
const RECS = ["rewrite", "merge", "retire", "keep"];
const STATUSES = ["open", "dismissed", "actioned"];

// ── Audit: the address ──────────────────────────────────────────────────────
check("no params read as the default view", JSON.stringify(readAuditState({})) === JSON.stringify({ show: "todo", q: "", open: null }), readAuditState({}));
check("a known list is kept", readAuditState({ show: "merge" }).show === "merge");
check("an unknown list reads as Needs doing", readAuditState({ show: "everything" }).show === "todo");
check("the search is trimmed and cut to 100", readAuditState({ q: `  ${"x".repeat(150)}  ` }).q.length === 100);
check("a repeated param takes the first", readAuditState({ show: ["retire", "keep"] }).show === "retire");
check("an id is kept", readAuditState({ open: "cmabc12345xyz" }).open === "cmabc12345xyz");
check("an odd id is dropped", readAuditState({ open: "../etc" }).open === null && readAuditState({ open: "a" }).open === null);
check("the default view is the bare page", auditHref({ show: "todo", q: "", open: null }) === "/blog/audit");
check("the address carries list, search and open", auditHref({ show: "merge", q: "web design", open: "cmabc12345xyz" }) === "/blog/audit?show=merge&q=web+design&open=cmabc12345xyz", auditHref({ show: "merge", q: "web design", open: "cmabc12345xyz" }));
for (const s of AUDIT_SHOWS) {
  const st = { show: s, q: "a b", open: "cmabc12345xyz" };
  check(`the address reads back (${s})`, JSON.stringify(readAuditState(Object.fromEntries(new URLSearchParams(auditHref(st).split("?")[1] ?? "")))) === JSON.stringify(st));
}
check("return: the page itself", auditReturn("/blog/audit") === "/blog/audit");
check("return: the page with a view", auditReturn("/blog/audit?show=merge&open=x&ok=Done") === "/blog/audit?show=merge&open=x&ok=Done");
check("return: elsewhere is refused", auditReturn("/blog") === "/blog/audit" && auditReturn("https://evil.example/blog/audit") === "/blog/audit");
check("return: a longer path is refused", auditReturn("/blog/auditx") === "/blog/audit" && auditReturn("/blog/audit/../admin") === "/blog/audit");
check("return: a protocol-relative trick is refused", auditReturn("//evil.example") === "/blog/audit");
check("return: a line break or backslash is refused", auditReturn("/blog/audit?x=1\r\nSet-Cookie: a") === "/blog/audit" && auditReturn("/blog/audit?\\") === "/blog/audit");
check("return: nothing given", auditReturn(undefined) === "/blog/audit" && auditReturn(42) === "/blog/audit");

// ── Audit: lists ─────────────────────────────────────────────────────────────
for (const rec of RECS) for (const status of STATUSES) {
  const r = { recommendation: rec, status };
  check(`Needs doing (${rec}/${status})`, inShow(r, "todo") === (status === "open" && rec !== "keep"));
  check(`own list (${rec}/${status})`, inShow(r, rec as never) === (status === "open"));
  check(`done or set aside (${rec}/${status})`, inShow(r, "aside") === (status !== "open"));
  for (const other of RECS.filter((x) => x !== rec)) check(`not another's list (${rec} in ${other})`, !inShow(r, other as never));
}
const rows = [
  { id: "a0000001", title: "Best Brand Strategies for 2022", recommendation: "rewrite", status: "open", slopScore: 44 },
  { id: "a0000002", title: "Web Design Secrets", recommendation: "merge", status: "open", slopScore: 26 },
  { id: "a0000003", title: "Our Team at the Fun Run", recommendation: "retire", status: "open", slopScore: 30 },
  { id: "a0000004", title: "LinkedIn Tips", recommendation: "keep", status: "open", slopScore: 28 },
  { id: "a0000005", title: "Old Web Post", recommendation: "merge", status: "dismissed", slopScore: 20 },
  { id: "a0000006", title: "Brand Story", recommendation: "rewrite", status: "actioned", slopScore: 40 },
];
const c = auditCounts(rows);
check("counts", JSON.stringify(c) === JSON.stringify({ todo: 3, rewrite: 1, merge: 1, retire: 1, keep: 1, aside: 2 }), c);
check("Needs doing = rewrite + merge + retire", c.todo === c.rewrite + c.merge + c.retire);
check("every row is counted once across the lists", c.todo + c.keep + c.aside === rows.length);
const todoShown = visibleAudit(rows, { show: "todo", q: "", open: null });
check("Needs doing keeps the stored order", todoShown.map((r) => r.id).join() === "a0000001,a0000002,a0000003");
check("search is by title, any case", visibleAudit(rows, { show: "todo", q: "WEB", open: null }).map((r) => r.id).join() === "a0000002");
check("search stays inside the list", visibleAudit(rows, { show: "aside", q: "web", open: null }).map((r) => r.id).join() === "a0000005");
check("open: the one asked for", pickAuditOpen(todoShown, rows, "a0000003")?.id === "a0000003");
check("open: one from another list still opens", pickAuditOpen(todoShown, rows, "a0000005")?.id === "a0000005");
check("open: an unknown id falls back to the first shown", pickAuditOpen(todoShown, rows, "zzzzzzzz")?.id === "a0000001");
check("open: nothing shown, nothing asked", pickAuditOpen([], rows, null) === null);
check("next: the one after", nextAfter(todoShown, "a0000001") === "a0000002");
check("next: the last opens the one before", nextAfter(todoShown, "a0000003") === "a0000002");
check("next: alone, none", nextAfter([rows[0]], "a0000001") === null);
check("next: from outside the list, the first", nextAfter(todoShown, "a0000005") === "a0000001");

// ── Audit: controls against the OLD row's conditions ────────────────────────
// Old page: editor && open → (rec !== keep → "Send to idea board") + "Dismiss"; editor && !open → "Reopen".
for (const role of ROLES) for (const rec of RECS) for (const status of STATUSES) {
  const editor = role !== "VIEWER";
  const old = { idea: editor && status === "open" && rec !== "keep", dismiss: editor && status === "open", reopen: editor && status !== "open" };
  const now = auditControls(role as never, { recommendation: rec, status });
  check(`controls = old (${role}/${rec}/${status})`, (now.idea !== null) === old.idea && now.aside === old.dismiss && now.reopen === old.reopen, now);
}
check("idea words follow the recommendation", ideaLabel("rewrite") === "Make a rewrite idea" && ideaLabel("merge") === "Make a merge idea" && ideaLabel("retire") === "Make a retire idea");
check("the idea's title verb matches its button", ["Rewrite", "Merge", "Retire"].every((v) => ideaLabel(v.toLowerCase()).includes(v.toLowerCase())));
check("states are named", statusLabel("actioned") === "Made an idea" && statusLabel("dismissed") === "Set aside" && statusLabel("open") === null);
check("rec names", recLabel("keep") === "Fine" && recLabel("merge") === "Merge" && recLabel("odd") === "odd");
// Old head: an editor always saw Run audit; the empty state offered "Connect a website" (to anyone) when nothing could be read.
for (const role of ROLES) {
  check(`nothing to read → Connect a website (${role})`, auditHeadButton({ role: role as never, canRead: false, hasRows: false })?.kind === "connect");
  const run = auditHeadButton({ role: role as never, canRead: true, hasRows: true });
  check(`something to read → an editor runs it (${role})`, role === "VIEWER" ? run === null : run?.kind === "run" && run.label === "Run it again");
  check(`Clear results: admin with results (${role})`, canClearAudit(role as never, 3) === (role === "ADMIN") && !canClearAudit(role as never, 0));
}
check("first run says so", auditHeadButton({ role: "EDITOR" as never, canRead: true, hasRows: false })?.label === "Run the audit");

// ── Website ──────────────────────────────────────────────────────────────────
for (const g of WEBSITE_GROUPS) {
  check(`?open=${g} opens it`, readWebsiteOpen({ open: g }) === g);
  check(`the address reads back (${g})`, readWebsiteOpen(Object.fromEntries(new URLSearchParams(websiteHref(g).split("?")[1]))) === g);
}
check("no open, none open", readWebsiteOpen({}) === null && readWebsiteOpen({ open: "health" }) === null && websiteHref(null) === "/website");
check("How articles land only with a connection (it was the form under {conn && …})", !groupsShown(false).includes("landing") && groupsShown(true).includes("landing"));
check("every other group always", ["connection", "links", "pages", "export"].every((g) => groupsShown(false).includes(g as never)));
// Old page: admin → connect form; conn && admin → Disconnect, Test now, the publishing form enabled + Save;
// editor && conn → Read links from WordPress; editor → add / ✕ / import site pages; everyone → HTML downloads.
for (const role of ROLES) for (const hasConn of [false, true]) {
  const admin = role === "ADMIN", editor = role !== "VIEWER";
  const now = websiteControls(role as never, hasConn);
  const old = { connect: admin, disconnect: admin && hasConn, test: admin && hasConn, editLanding: admin && hasConn, readLinks: editor && hasConn, editPages: editor, download: true };
  check(`website controls = old (${role}/${hasConn ? "connected" : "none"})`, JSON.stringify(now) === JSON.stringify(old), now);
}
const land = { seoPlugin: "yoast", publishAsDraft: false, categories: [], tags: [], slugMaxWords: 6, stripStopWords: true, prefix: null, template: null };
check("landing summary", landingSummary(land) === "Yoast SEO · published live, not as drafts · addresses up to 6 words · no categories or tags", landingSummary(land));
check("landing summary: drafts, terms, prefix, template", landingSummary({ ...land, seoPlugin: "none", publishAsDraft: true, categories: ["News"], tags: ["a", "b"], slugMaxWords: 1, prefix: "blog", template: "full.php" }) === "no SEO plugin · handed over as WordPress drafts · addresses up to 1 word after “blog” · 1 category and 2 tags · template full.php", landingSummary({ ...land, seoPlugin: "none", publishAsDraft: true, categories: ["News"], tags: ["a", "b"], slugMaxWords: 1, prefix: "blog", template: "full.php" }));
check("landing summary: an unknown plugin is named as stored", landingSummary({ ...land, seoPlugin: "wix" }).startsWith("wix · "));
check("landing summary: All in One SEO and SEOPress by name", landingSummary({ ...land, seoPlugin: "aioseo" }).startsWith("All in One SEO · ") && landingSummary({ ...land, seoPlugin: "seopress" }).startsWith("SEOPress · "));
const rep = { seoUnverified: false, seoAccepted: 0, seoSent: 6, featured: "applied", featuredError: null, inline: { uploaded: 0, failed: 0 }, missedTerms: [], live: { right: 2, of: 3, off: ["og:image"], error: null } };
const rr = reportRows(rep);
check("report: 0 of 6 is a warning", rr[0].tone === "warn" && rr[0].what === "SEO fields: 0 of 6 arrived", rr[0]);
check("report: the featured picture", rr[1].tone === "ok" && rr[1].what === "Featured picture: in place");
check("report: no pictures in the text is said plainly (it said \"0 uploaded,  failed\")", rr[2].tone === "none" && rr[2].what === "Pictures in the text: none to upload", rr[2]);
check("report: the share card names what is off", rr[3].tone === "warn" && rr[3].detail === "og:image needs a look.", rr[3]);
check("report: all arrived is fine", reportRows({ ...rep, seoAccepted: 6 })[0].tone === "ok");
check("report: some arrived is still a warning", reportRows({ ...rep, seoAccepted: 3 })[0].tone === "warn");
check("report: none kept says none", rr[0].detail.startsWith("WordPress kept none of them.") && reportRows({ ...rep, seoAccepted: 3 })[0].detail.startsWith("WordPress kept only these."), rr[0].detail);
check("report: unverified says so", reportRows({ ...rep, seoUnverified: true })[0].what === "SEO fields: 6 sent, not read back");
check("report: none sent", reportRows({ ...rep, seoSent: 0 })[0].tone === "none");
check("report: failed pictures counted, and a warning", reportRows({ ...rep, inline: { uploaded: 2, failed: 1 } })[2].what === "Pictures in the text: 2 uploaded, 1 failed" && reportRows({ ...rep, inline: { uploaded: 2, failed: 1 } })[2].tone === "warn");
check("report: all pictures uploaded is fine", reportRows({ ...rep, inline: { uploaded: 2, failed: 0 } })[2].tone === "ok");
check("report: upload failure carries its reason", reportRows({ ...rep, featured: "upload failed", featuredError: "HTTP 413" })[1].detail === "HTTP 413");
check("report: missed terms are a line", reportRows({ ...rep, missedTerms: ["News", "AI"] }).some((r) => r.what === "Not found on the site" && r.detail === "News, AI"));
check("report: no live read, no share line", reportRows({ ...rep, live: null }).length === 3);
check("report: a live read that failed says why", reportRows({ ...rep, live: { right: 0, of: 0, off: [], error: "timed out" } })[3].detail === "timed out");
check("report: two off tags", reportRows({ ...rep, live: { right: 1, of: 3, off: ["og:image", "og:title"], error: null } })[3].detail === "og:image, og:title need a look.");

// ── Calendar: the panel's controls against the OLD chip's ───────────────────
// Old chip: movable = canSchedule && kind !== "published" (date box, drag); ✕ only when movable && scheduled.
for (const can of [false, true]) for (const kind of ["published", "scheduled", "ready"] as const) {
  const movable = can && kind !== "published";
  const now = calendarControls(can, kind);
  check(`calendar controls = old (${can ? "admin" : "not admin"}/${kind})`, now.move === movable && now.unschedule === (movable && kind === "scheduled"), now);
}
check("day names (9 Dec 2026 is a Wednesday)", dayName("2026-12-09") === "Wed 9 Dec" && dayName("2026-12-16") === "Wed 16 Dec");
check("day names: September is Sept, as the app writes it", dayName("2026-09-02") === "Wed 2 Sept");
check("day names: a leap day", dayName("2028-02-29") === "Tue 29 Feb");
check("day names: not a date, as given", dayName("soon") === "soon");
check("when: published", whenLine({ kind: "published", day: "2026-12-09", time: "09:40" }) === "Went out Wed 9 Dec at 09:40.");
check("when: scheduled", whenLine({ kind: "scheduled", day: "2026-12-16", time: "09:00" }) === "Publishes Wed 16 Dec at 09:00, if its checks still pass.");
check("⚠ when: a person puts it there, so it never says it publishes", ["scheduled", "ready"].every((kind) => { const s = whenLine({ kind: kind as "scheduled", day: kind === "ready" ? null : "2026-12-16", time: "09:00", hand: true }); return /person puts it on the website/.test(s) && !/Publishes/.test(s); }));
check("when: waiting", whenLine({ kind: "ready", day: null, time: null }).startsWith("At final approval with no time."));
check("tray line", trayLine(0) === "Nothing waits at final approval without a time." && trayLine(2) === "2 at final approval with no time yet:");

// ── WordPress titles ─────────────────────────────────────────────────────────
check("a WordPress title's entities become text", decodeEntities("Social Media for Dummies Beginner&#8217;s Guide") === "Social Media for Dummies Beginner’s Guide");
check("&amp; and named quotes", decodeEntities("Tips &amp; Tricks &ldquo;now&rdquo; &hellip;") === "Tips & Tricks “now” …");
check("plain text is untouched", decodeEntities("Fixing Overlapping Blog Posts") === "Fixing Overlapping Blog Posts");
check("an unknown name stays as written", decodeEntities("a &bogus; b") === "a &bogus; b");

console.log(`\narticles tabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
