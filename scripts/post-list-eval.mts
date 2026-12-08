// Queue · Sent · Drafts as one list (2026-12-08, the owner's "Build Queue, Sent, Drafts" after the mock-up).
//
//   npx tsx scripts/post-list-eval.mts        (npm run eval:post-list)
//
// Pure functions from src/lib/social/post-list-view.ts: the week headings (Monday to Sunday in the posting zone,
// across a clock change and a new year), the page buttons' words in either order, a post's first line as its title,
// the row's type label, every entry of the row's one menu against the conditions the old row icons had (a redesign
// moves functions; it adds and removes none), the draft's problem line from the real network rules, and the
// toolbar's links and counts. Since the look at production (2026-12-08, the owner's "Fix all five"): a week's month
// as the row times print it, the two-line preview as one run of words, and an empty list's card that says why without
// repeating the head line or offering a second button. Exit 1 on any failure.

// POST_LIST_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/post-list-view") = await import(process.env.POST_LIST_VIEW_MODULE ?? "../src/lib/social/post-list-view");
const { LIST_HEAD, emptyList, previewText, weekGroup, pagerWords, splitTitle, rowType, rowMenu, MENU_TEXT, problemLine, joinNames, listHref, typeChips, orderChoices, isReversed, filtersOn, isFiltered, GROUPED, WHEN_HEAD, DELETABLE_POST_STATUSES } = V;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

// ── Week headings ──────────────────────────────────────────────────────────────────────────────────────────────
const NY = "America/New_York";
const now = new Date("2026-12-08T17:00:00Z"); // Tue 8 Dec 2026, 12:00 in New York
const at = (iso: string) => new Date(iso);
check("this week, a Tuesday", weekGroup(at("2026-12-08T13:00:00Z"), now, NY).label === "This week · 7–13 Dec", weekGroup(at("2026-12-08T13:00:00Z"), now, NY));
check("this week, its Monday", weekGroup(at("2026-12-07T05:30:00Z"), now, NY).label === "This week · 7–13 Dec", weekGroup(at("2026-12-07T05:30:00Z"), now, NY));
check("this week, its Sunday late evening", weekGroup(at("2026-12-14T04:30:00Z"), now, NY).label === "This week · 7–13 Dec", weekGroup(at("2026-12-14T04:30:00Z"), now, NY));
check("next week starts on Monday in the zone, not in UTC", weekGroup(at("2026-12-14T05:30:00Z"), now, NY).label === "Next week · 14–20 Dec", weekGroup(at("2026-12-14T05:30:00Z"), now, NY));
check("last week spans two months", weekGroup(at("2026-12-05T14:00:00Z"), now, NY).label === "Last week · 30 Nov – 6 Dec", weekGroup(at("2026-12-05T14:00:00Z"), now, NY));
check("an older week is just its dates", weekGroup(at("2026-11-19T13:00:00Z"), now, NY).label === "16–22 Nov", weekGroup(at("2026-11-19T13:00:00Z"), now, NY));
check("a week across the new year carries both years", weekGroup(at("2027-01-01T14:00:00Z"), now, NY).label === "28 Dec 2026 – 3 Jan 2027", weekGroup(at("2027-01-01T14:00:00Z"), now, NY));
check("a week wholly in another year carries it", weekGroup(at("2027-01-06T14:00:00Z"), now, NY).label === "4–10 Jan 2027", weekGroup(at("2027-01-06T14:00:00Z"), now, NY));
check("same week, same key", weekGroup(at("2026-12-07T05:30:00Z"), now, NY).key === weekGroup(at("2026-12-14T04:30:00Z"), now, NY).key);
check("next week, another key", weekGroup(at("2026-12-14T05:30:00Z"), now, NY).key !== weekGroup(at("2026-12-14T04:30:00Z"), now, NY).key);
check("no time", weekGroup(null, now, NY).label === "No time yet" && weekGroup(null, now, NY).key === "none");
// Across the clock change: Sun 1 Nov 2026 is the end of summer time in New York.
const nowNov = new Date("2026-11-03T15:00:00Z");
check("the week of a clock change holds together", weekGroup(at("2026-10-26T12:00:00Z"), nowNov, NY).key === weekGroup(at("2026-11-02T03:30:00Z"), nowNov, NY).key, [weekGroup(at("2026-10-26T12:00:00Z"), nowNov, NY), weekGroup(at("2026-11-02T03:30:00Z"), nowNov, NY)]);
check("…and is last week from the Tuesday after", weekGroup(at("2026-10-28T12:00:00Z"), nowNov, NY).label === "Last week · 26 Oct – 1 Nov", weekGroup(at("2026-10-28T12:00:00Z"), nowNov, NY));
check("the zone decides the day: 23:30 Sunday in Tokyo is already Monday", weekGroup(at("2026-12-13T15:00:00Z"), now, "Asia/Tokyo").label.startsWith("Next week"), weekGroup(at("2026-12-13T15:00:00Z"), now, "Asia/Tokyo"));
check("two weeks ahead has no 'Next week'", weekGroup(at("2026-12-22T14:00:00Z"), now, NY).label === "21–27 Dec", weekGroup(at("2026-12-22T14:00:00Z"), now, NY));
// The month as every time on a row prints it (`formatInZone`: en-GB, these options). "14–20 Sep" stood over "Fri 18 Sept".
const rowMonth = (d: Date) => d.toLocaleString("en-GB", { timeZone: NY, weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).split(" ")[2].replace(",", "");
const sept = weekGroup(at("2026-09-18T13:00:00Z"), now, NY).label;
check("a September week says the month as the row's time does", sept === `14–20 ${rowMonth(at("2026-09-18T13:00:00Z"))}`, [sept, rowMonth(at("2026-09-18T13:00:00Z"))]);
const months = Array.from({ length: 12 }, (_, m) => at(`2026-${String(m + 1).padStart(2, "0")}-15T15:00:00Z`));
check("every month's heading matches its row times", months.every((d) => weekGroup(d, now, NY).label.includes(` ${rowMonth(d)}`)), months.map((d) => [weekGroup(d, now, NY).label, rowMonth(d)]));
check("Queue and Sent are grouped, Drafts not", GROUPED.queue && GROUPED.sent && !GROUPED.drafts);
check("the time column's heads", WHEN_HEAD.queue === "Goes out" && WHEN_HEAD.sent === "Went out" && WHEN_HEAD.drafts === "Status");

// ── Page buttons and order ─────────────────────────────────────────────────────────────────────────────────────
check("Queue runs soonest first: later is next", JSON.stringify(pagerWords("queue", false)) === JSON.stringify({ back: "← Sooner", next: "Later →" }), pagerWords("queue", false));
check("Queue latest first: sooner is next", JSON.stringify(pagerWords("queue", true)) === JSON.stringify({ back: "← Later", next: "Sooner →" }), pagerWords("queue", true));
check("Sent newest first", JSON.stringify(pagerWords("sent", false)) === JSON.stringify({ back: "← Newer", next: "Older →" }), pagerWords("sent", false));
check("Sent oldest first", JSON.stringify(pagerWords("sent", true)) === JSON.stringify({ back: "← Older", next: "Newer →" }), pagerWords("sent", true));
check("Drafts newest first", pagerWords("drafts", false).next === "Older →");
check("Queue's order choices", orderChoices("queue")[0].value === "" && orderChoices("queue")[0].label === "Soonest first" && orderChoices("queue")[1].value === "desc" && orderChoices("queue")[1].label === "Latest first", orderChoices("queue"));
check("Sent's order choices", orderChoices("sent")[1].value === "asc" && orderChoices("sent")[1].label === "Oldest first", orderChoices("sent"));
check("reversed only against the natural order", !isReversed("queue", {}) && !isReversed("queue", { sort: "asc" }) && isReversed("queue", { sort: "desc" }) && isReversed("sent", { sort: "asc" }) && !isReversed("sent", { sort: "desc" }));

// ── A post's title ─────────────────────────────────────────────────────────────────────────────────────────────
const s1 = splitTitle("A Sweet Reason to Celebrate 🍫\n\nThere’s always a good reason. #LSIMedia");
check("a short first line with more under it is the title", s1.title === "A Sweet Reason to Celebrate 🍫" && s1.body === "There’s always a good reason. #LSIMedia", s1);
check("one paragraph has no title", splitTitle("Overwhelmed by new AI tools? We help.").title === null && splitTitle("Overwhelmed by new AI tools? We help.").body === "Overwhelmed by new AI tools? We help.");
check("a long first line is not a title", splitTitle(`${"x".repeat(101)}\nmore`).title === null);
check("100 characters still is", splitTitle(`${"x".repeat(100)}\nmore`).title === "x".repeat(100));
check("a first line with nothing after it is not a title", splitTitle("Only a line\n\n   ").title === null);
check("Windows line ends", splitTitle("Title\r\nBody").title === "Title" && splitTitle("Title\r\nBody").body === "Body");
check("Windows line ends inside the body become plain ones", splitTitle("Title\r\nLine one\r\nLine two").body === "Line one\nLine two", splitTitle("Title\r\nLine one\r\nLine two"));
check("leading blank lines are ignored", splitTitle("\n\nTitle\nBody").title === "Title");
check("empty text", splitTitle("").title === null && splitTitle("").body === "");

// ── The two lines of text a row shows ──────────────────────────────────────────────────────────────────────────
// LSI's "Dignity and Respect for Everyone" showed its first sentence and then a lone "…": the blank line took line two.
const dignity = splitTitle("Dignity and Respect for Everyone 💙\n\nEvery person deserves to be treated with dignity, respect, and fairness.\n\nInternational Human Rights Day reminds us.");
check("a blank line doesn't take a line of the two", previewText(dignity.body) === "Every person deserves to be treated with dignity, respect, and fairness. International Human Rights Day reminds us.", previewText(dignity.body));
check("a single line break runs on too", previewText("Benefits:\nfast\ncheap") === "Benefits: fast cheap", previewText("Benefits:\nfast\ncheap"));
check("Windows line ends and spaces around a break", previewText("one  \r\n\r\n   two") === "one two", previewText("one  \r\n\r\n   two"));
check("text with no break is unchanged", previewText("Just one line, as written.") === "Just one line, as written.");
check("no text stays empty", previewText("") === "" && previewText("\n\n") === "");

// ── An empty list ──────────────────────────────────────────────────────────────────────────────────────────────
for (const tab of ["queue", "sent", "drafts"] as const) {
  const e = emptyList(tab, false);
  check(`${tab}: the empty card never repeats the head line`, e.line !== LIST_HEAD[tab].sentence(0) && e.line.length > 20, [e.line, LIST_HEAD[tab].sentence(0)]);
  check(`${tab}: the empty card has no button of its own`, !("action" in e) && e.note === null, e);
  const f = emptyList(tab, true);
  check(`${tab}: filtered, it says nothing matches and where Clear is`, f.line === "Nothing matches these filters." && /Clear/.test(f.note ?? ""), f);
}
check("Drafts with none says so on the head line", LIST_HEAD.drafts.sentence(0) === "No drafts." && LIST_HEAD.queue.sentence(0) === "Nothing is waiting to go out." && LIST_HEAD.sent.sentence(0) === "Nothing has been sent yet.");
check("one post is one post", LIST_HEAD.queue.sentence(1).startsWith("1 post waiting") && LIST_HEAD.sent.sentence(2).startsWith("2 posts published") && LIST_HEAD.drafts.sentence(1).startsWith("1 draft."), [LIST_HEAD.queue.sentence(1), LIST_HEAD.drafts.sentence(1)]);
check("the titles", LIST_HEAD.queue.title === "Queue" && LIST_HEAD.sent.title === "Sent" && LIST_HEAD.drafts.title === "Drafts");

// ── The row's type ─────────────────────────────────────────────────────────────────────────────────────────────
check("queue: on a slot is Queued", rowType("queue", { status: "scheduled", approval: null }, true) === "Queued");
check("queue: off a slot is Scheduled", rowType("queue", { status: "scheduled", approval: null }, false) === "Scheduled");
check("queue: publishing", rowType("queue", { status: "publishing", approval: null }, true) === "Publishing now");
check("drafts: awaiting approval", rowType("drafts", { status: "draft", approval: "pending" }, false) === "Awaiting approval");
check("drafts: changes requested", rowType("drafts", { status: "draft", approval: "changes" }, false) === "Changes requested");
check("drafts: approved is a draft", rowType("drafts", { status: "draft", approval: "approved" }, false) === "Draft");
check("sent shows its status", rowType("sent", { status: "posted", approval: null }, false) === null);

// ── The row's menu, against the old row's icons ───────────────────────────────────────────────────────────────
// The conditions are copied from components/PostList.tsx as it was before 2026-12-08 (the icons beside each row).
type Tab = "queue" | "sent" | "drafts";
function oldIcons(tab: Tab, p: { status: string; approval: string | null; hasTargets: boolean; held: boolean; evergreen: boolean; recycled: boolean; swapUp: boolean; swapDown: boolean }): string[] {
  const unsent = p.status === "draft" || p.status === "scheduled";
  const out: string[] = [];
  if (p.swapUp) out.push("earlier");
  if (p.swapDown) out.push("later");
  out.push(unsent ? "edit" : "open");
  if (tab === "sent" && (p.status === "failed" || p.status === "partial")) out.push("retry");
  if (tab === "queue" && p.status === "scheduled") out.push("unschedule");
  if (tab === "drafts" && p.status === "draft") out.push(p.held ? "release" : "hold");
  if (unsent && p.hasTargets && p.approval !== "pending" && p.approval !== "changes") out.push("publish");
  out.push(tab === "sent" ? "repost" : "duplicate");
  if (tab === "sent" && (p.status === "posted" || p.status === "partial") && !p.recycled) out.push(p.evergreen ? "evergreen-off" : "evergreen-on");
  if (["draft", "scheduled", "failed"].includes(p.status)) out.push("delete");
  return out;
}
const STATUSES: Record<Tab, string[]> = { queue: ["scheduled", "publishing"], sent: ["posted", "partial", "failed"], drafts: ["draft"] };
let combos = 0;
let sameSet = 0;
for (const tab of ["queue", "sent", "drafts"] as Tab[]) {
  for (const status of STATUSES[tab]) for (const approval of [null, "pending", "changes", "approved"]) for (const hasTargets of [true, false])
    for (const held of [false, true]) for (const evergreen of [false, true]) for (const recycled of [false, true])
      for (const swapUp of tab === "queue" && status === "scheduled" ? [false, true] : [false]) for (const swapDown of tab === "queue" && status === "scheduled" ? [false, true] : [false]) {
        combos++;
        const facts = { status, approval, hasTargets, held, evergreen, recycled, swapUp, swapDown };
        const now2 = rowMenu(tab, facts);
        const was = oldIcons(tab, facts);
        const same = now2.length === was.length && was.every((k) => now2.includes(k as never));
        if (same) sameSet++;
        else check(`menu = old icons: ${tab} ${JSON.stringify(facts)}`, false, { now: now2, was });
        if (now2[0] !== "edit" && now2[0] !== "open") check(`menu opens with Edit or the post's page: ${tab} ${status}`, false, now2);
        if (now2.includes("delete") && now2[now2.length - 1] !== "delete") check(`Delete is last: ${tab} ${status}`, false, now2);
        if (new Set(now2).size !== now2.length) check(`no entry twice: ${tab} ${status}`, false, now2);
      }
}
check(`every combination offers what the old row offered (${sameSet} of ${combos})`, sameSet === combos && combos > 200, { sameSet, combos });
check("Queue's order as drawn", JSON.stringify(rowMenu("queue", { status: "scheduled", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: true, swapDown: true })) === JSON.stringify(["edit", "earlier", "later", "publish", "unschedule", "duplicate", "delete"]));
check("Drafts' order as drawn", JSON.stringify(rowMenu("drafts", { status: "draft", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: false, swapDown: false })) === JSON.stringify(["edit", "hold", "publish", "duplicate", "delete"]));
check("Sent's order as drawn", JSON.stringify(rowMenu("sent", { status: "partial", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: false, swapDown: false })) === JSON.stringify(["open", "retry", "repost", "evergreen-on"]));
check("a held draft offers Let go, not Hold", rowMenu("drafts", { status: "draft", approval: null, hasTargets: true, held: true, evergreen: false, recycled: false, swapUp: false, swapDown: false }).includes("release"));
check("the queue never swaps off the Queue", !rowMenu("drafts", { status: "draft", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: true, swapDown: true }).includes("earlier"));
check("a sent post is never deleted unless it failed", !rowMenu("sent", { status: "posted", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: false, swapDown: false }).includes("delete") && rowMenu("sent", { status: "failed", approval: null, hasTargets: true, held: false, evergreen: false, recycled: false, swapUp: false, swapDown: false }).includes("delete"));
check("deletable statuses unchanged", JSON.stringify(DELETABLE_POST_STATUSES) === JSON.stringify(["draft", "scheduled", "failed"]));
check("every entry has words", Object.values(MENU_TEXT).every((t) => t.label && t.hint));

// ── A draft's problem line, from the real network rules ───────────────────────────────────────────────────────
const { legProblem } = await import("../src/lib/social/validate");
const { networkFor } = await import("../src/lib/social/networks");
const nvidia = `Nvidia continues to push the boundaries of AI. ${"With 25 years of tech expertise, we have seen trends come and go. ".repeat(7)}#AI #Nvidia`;
const leg = (provider: string) => ({ provider, text: null, mediaKeys: null, subFormat: null, options: null });
const legs = ["facebook", "linkedin", "pinterest", "twitter", "youtube", "instagram"].map((p) => ({ label: p, reason: legProblem(leg(p), { text: nvidia, mediaKeys: null }) }))
  .filter((x): x is { label: string; reason: string } => Boolean(x.reason));
check("the rules refuse the long draft on X, Pinterest, YouTube and Instagram", legs.length === 4, legs.map((l) => l.label));
const realLabels = legs.map((l) => ({ label: networkFor(l.label)?.label ?? l.label, reason: l.reason }));
const pl = problemLine(realLabels);
check("several problems are named in one line", pl?.line === "4 networks would refuse it as it is: Pinterest, X (Twitter), YouTube and Instagram.", pl?.line);
check("each reason is kept for the fold, word for word", pl?.reasons.length === 4 && pl.reasons.every((r, i) => r === realLabels[i].reason), pl?.reasons);
check("X's reason counts as X counts", (legs.find((l) => l.label === "twitter")?.reason ?? "").startsWith("Too long for X"), legs.find((l) => l.label === "twitter")?.reason);
const one = problemLine([{ label: "X", reason: "Too long for X: 300 characters, the limit is 280. Shorten it or customize the X text." }]);
check("one problem is said whole", one?.line === "Too long for X: 300 characters, the limit is 280. Shorten it or customize the X text." && one.reasons.length === 0, one);
check("no problem, no line", problemLine([]) === null);
check("the same reason twice is said once", JSON.stringify(problemLine([{ label: "LinkedIn", reason: "Too long" }, { label: "LinkedIn", reason: "Too long" }])) === JSON.stringify({ line: "Too long", reasons: [] }), problemLine([{ label: "LinkedIn", reason: "Too long" }, { label: "LinkedIn", reason: "Too long" }]));
check("one network, two reasons", problemLine([{ label: "X", reason: "a" }, { label: "X", reason: "b" }])?.line === "X would refuse it as it is, for 2 reasons.", problemLine([{ label: "X", reason: "a" }, { label: "X", reason: "b" }]));
check("joinNames", joinNames([]) === "" && joinNames(["X"]) === "X" && joinNames(["X", "Instagram"]) === "X and Instagram" && joinNames(["X", "Pinterest", "Instagram"]) === "X, Pinterest and Instagram");
check("a fine draft has no line", problemLine(["facebook", "linkedin"].map((p) => ({ label: p, reason: legProblem(leg(p), { text: "Short and fine.", mediaKeys: null }) ?? "" })).filter((x) => x.reason)) === null);

// ── The toolbar's links and counts ─────────────────────────────────────────────────────────────────────────────
check("the bare list", listHref("queue", {}) === "/social/queue");
check("filters in a fixed order", listHref("sent", { source: "engine", q: "seo", sort: "asc", category: "Blog Post" }) === "/social/sent?q=seo&category=Blog+Post&source=engine&sort=asc", listHref("sent", { source: "engine", q: "seo", sort: "asc", category: "Blog Post" }));
check("the page is kept with no patch", listHref("queue", { q: "x", page: 3 }) === "/social/queue?q=x&page=3", listHref("queue", { q: "x", page: 3 }));
check("a page patch moves the page", listHref("queue", { q: "x", page: 3 }, { page: 4 }) === "/social/queue?q=x&page=4");
check("page 1 is left out", listHref("queue", { page: 2 }, { page: 1 }) === "/social/queue");
check("a filter change goes back to the first page", listHref("queue", { q: "x", page: 3 }, { type: "queued" }) === "/social/queue?q=x&type=queued", listHref("queue", { q: "x", page: 3 }, { type: "queued" }));
check("dropping the type keeps the rest", listHref("drafts", { q: "x", type: "pending", page: 2 }, { type: undefined }) === "/social/drafts?q=x", listHref("drafts", { q: "x", type: "pending", page: 2 }, { type: undefined }));
const chips = typeChips("sent", { q: "seo", type: "failed" }, { all: 44, byType: { posted: 40, partial: 1, failed: 3, top: 5 } });
check("All, then each type", chips.map((c) => c.value).join(",") === ",posted,partial,failed,top", chips.map((c) => c.value));
check("the counts", chips.map((c) => c.count).join(",") === "44,40,1,3,5", chips.map((c) => c.count));
check("the type that's on", chips.filter((c) => c.on).map((c) => c.value).join(",") === "failed");
check("All drops the type, keeps the search", chips[0].href === "/social/sent?q=seo", chips[0].href);
check("a type keeps the search", chips[1].href === "/social/sent?q=seo&type=posted", chips[1].href);
check("top performers carry their star", chips[4].label === "★ Top performers (90 days)");
check("All is on with no type", typeChips("queue", {}, { all: 17, byType: { queued: 10, scheduled: 7 } })[0].on);
check("a missing count is zero", typeChips("drafts", {}, { all: 1, byType: { draft: 1 } }).map((c) => c.count).join(",") === "1,1,0,0");
check("filters folded: three of them", filtersOn({ category: "a", profile: "b", source: "c", q: "d", type: "e" }) === 3 && filtersOn({}) === 0);
check("filtered: anything but the order", isFiltered({ q: "x" }) && isFiltered({ type: "x" }) && isFiltered({ profile: "x" }) && !isFiltered({ sort: "asc", page: 2 }));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
