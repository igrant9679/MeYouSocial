// The Settings list's rules (2026-12-06, the owner's "Build Settings").
//
//   npx tsx scripts/settings-list-eval.mts        (npm run eval:settings-list)
//
// Pure functions from src/lib/settings-list.ts — the rows and their groups, which action and field
// each in-place row posts, the words a value shows, what a new value will do, search, the summary
// lines, the Needs attention items, and the way back from an action (`back=/setup`, the row, the
// value it had). No browser, no database; the page itself is checked in a real browser (see the
// INVARIANTS section). Exit 1 on any failure.

const {
  SETTINGS, SETTING_GROUPS, SETTING_IDS, ON_MODE, SETTINGS_HOME, NO_MATCH, settingDef, resolveOptions, valueLabel, effectFor, changedNotice, noticeDetail,
  matchesSetting, settingsSummary, searchSummary, attentionItems, settingsReturn, settingsDoneUrl, readSettingsAddress,
} = await import("../src/lib/settings-list");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const def = (id: string) => {
  const d = settingDef(id);
  if (!d) throw new Error(`no row ${id}`);
  return d;
};
const form = (m: Record<string, string>) => ({ get: (k: string) => (k in m ? m[k] : null) });

// ── The rows ─────────────────────────────────────────────────────────────────
const ids = SETTINGS.map((s) => s.id);
check("every row has its own id", new Set(ids).size === ids.length, ids);
check("SETTING_IDS is the rows' ids", SETTING_IDS.size === ids.length && ids.every((i) => SETTING_IDS.has(i)));
check("five groups, each with rows, and every row in one of them", SETTING_GROUPS.length === 5 && SETTING_GROUPS.every((g) => SETTINGS.some((s) => s.group === g.id)) && SETTINGS.every((s) => SETTING_GROUPS.some((g) => g.id === s.group)));
check("a list still short enough to read", SETTINGS.length >= 20 && SETTINGS.length <= 34, SETTINGS.length);
check("every row has a name, a note and a page that holds it", SETTINGS.every((s) => s.name && s.note && s.href.startsWith("/") && !s.href.startsWith("//")));
check("names are not repeated", new Set(SETTINGS.map((s) => s.name)).size === SETTINGS.length);
check("a page row posts nothing; every other row posts to an action, with a field", SETTINGS.every((s) => (s.kind === "page" ? !s.form : !!s.form && !!s.form.field)));
const ACTIONS = ["approval", "autonomy", "mode", "weekly", "socialWeekly", "timezone", "videoBudget", "rename", "studio", "madeWithAi", "brandCheck"];
check("every in-place row's action is one the page maps", SETTINGS.every((s) => !s.form || ACTIONS.includes(s.form.action)), SETTINGS.map((s) => s.form?.action));
check("every action the page maps is used by a row", ACTIONS.every((a) => SETTINGS.some((s) => s.form?.action === a)));
check("only an admin changes a setting in place", SETTINGS.every((s) => s.kind === "page" || s.who === "admin"));
check("an in-place row links to its page in words", SETTINGS.every((s) => s.kind === "page" || s.id === "studio" || (s.more ?? "").length > 0));
check("a choice has two or more options, each with its own value, words and effect",
  SETTINGS.filter((s) => s.kind === "choice").every((s) => (s.options?.length ?? 0) >= 2 && new Set(s.options!.map((o) => o.value)).size === s.options!.length && s.options!.every((o) => o.label && o.means && o.effect)));
check("a number or text row says what it will do", SETTINGS.filter((s) => s.kind === "number" || s.kind === "text").every((s) => (s.effect ?? "").length > 20));
check("a number row has bounds", SETTINGS.filter((s) => s.kind === "number").every((s) => typeof s.min === "number" && typeof s.max === "number" && s.min < s.max));
check("a text row has a length limit", SETTINGS.filter((s) => s.kind === "text").every((s) => (s.maxLength ?? 0) > 0));
check("your sign-in is anyone's own page: the two-factor screen", def("signin").kind === "page" && def("signin").who === "anyone" && def("signin").href === "/account/two-factor");
check("people, keys, usage, email, analytics, jobs and tokens are pages", ["people", "aikeys", "usage", "email", "analytics", "jobs", "tokens", "connections", "slots", "roles"].every((i) => def(i).kind === "page"));

// The engine's steps
const steps = { ideas: "ideation", drafts: "blog_drafting", social: "social", publishing: "publishing" } as const;
check("each step row posts its own function to the mode action", Object.entries(steps).every(([id, fn]) => def(id).form?.action === "mode" && def(id).form?.field === "mode" && def(id).form?.hidden?.function === fn));
check("ideas, drafts and social offer Off and On only (assisted and auto act alike there)", ["ideas", "drafts", "social"].every((i) => def(i).options!.length === 2 && def(i).options![0].value === "manual" && def(i).options![1].value === ON_MODE));
check("publishing offers its three real choices", JSON.stringify(def("publishing").options!.map((o) => o.value)) === JSON.stringify(["manual", "assisted", "auto"]));
check("On keeps a stored auto", resolveOptions(def("ideas"), "auto")[1].value === "auto");
check("On keeps a stored assisted", resolveOptions(def("drafts"), "assisted")[1].value === "assisted");
check("On from Off writes assisted", resolveOptions(def("social"), "manual")[1].value === "assisted" && resolveOptions(def("social"), "")[1].value === "assisted");
check("no option leaves resolveOptions still saying @on", SETTINGS.filter((s) => s.kind === "choice").every((s) => ["manual", "assisted", "auto", "", "true"].every((v) => resolveOptions(s, v).every((o) => o.value !== ON_MODE))));
check("resolveOptions leaves other rows' options as they are", JSON.stringify(resolveOptions(def("approval"), "true")) === JSON.stringify(def("approval").options));

// The weekly action takes two rows, one field each
check("articles a week and the publish day post different fields to the weekly action",
  def("perWeekArticles").form?.action === "weekly" && def("publishDay").form?.action === "weekly" && def("perWeekArticles").form?.field === "weeklyArticles" && def("publishDay").form?.field === "publishDay");
check("full autonomy posts its intent; the time zone moves queued posts with it", def("autonomy").form?.field === "intent" && def("tz").form?.hidden?.reanchor === "on");
check("full autonomy's options are on and off", JSON.stringify(def("autonomy").options!.map((o) => o.value).sort()) === JSON.stringify(["off", "on"]));
const days = def("publishDay").options!;
check("the publish day lists Monday to Sunday, then Any day", days.length === 8 && days.map((o) => o.label).join(",") === "Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday,Any day");
check("…stored as Date#getDay digits, Any day as blank", days.map((o) => o.value).join(",") === "1,2,3,4,5,6,0,");

// ── Values in words ──────────────────────────────────────────────────────────
check("a step's stored modes read Off or On", valueLabel(def("ideas"), "manual") === "Off" && valueLabel(def("ideas"), "auto") === "On" && valueLabel(def("ideas"), "assisted") === "On");
check("publishing's modes read their own words", valueLabel(def("publishing"), "assisted") === "At the time set" && valueLabel(def("publishing"), "auto") === "By itself" && valueLabel(def("publishing"), "manual") === "Off");
check("approval reads in words", valueLabel(def("approval"), "true") === "An admin approves each post" && valueLabel(def("approval"), "false") === "Posts go out without approval");
check("a publish day reads as the day", valueLabel(def("publishDay"), "3") === "Wednesday" && valueLabel(def("publishDay"), "0") === "Sunday" && valueLabel(def("publishDay"), "") === "Any day");
check("articles a week: blank and 0 are no limit", valueLabel(def("perWeekArticles"), "") === "No limit" && valueLabel(def("perWeekArticles"), "0") === "No limit");
check("articles a week: one and many", valueLabel(def("perWeekArticles"), "1") === "1 article a week" && valueLabel(def("perWeekArticles"), "12") === "12 articles a week");
check("social posts a week: 0 is none of its own", valueLabel(def("perWeekSocial"), "0") === "None of its own" && valueLabel(def("perWeekSocial"), "5") === "5 social posts a week");
check("video budget: blank is none, a number has its thousands", valueLabel(def("videoBudget"), "") === "No budget" && valueLabel(def("videoBudget"), "3600") === "3,600 seconds a month");
check("a text value reads as itself, blank as Not set", valueLabel(def("tz"), "Europe/London") === "Europe/London" && valueLabel(def("tz"), "  ") === "Not set");
check("an unknown stored choice is said as it is, never a wrong label", valueLabel(def("approval"), "maybe") === "maybe");

// ── What a change will do ────────────────────────────────────────────────────
check("a step's On says what On does", effectFor(def("ideas"), "manual", "assisted") === def("ideas").options![1].effect);
check("…and Off says what Off does", effectFor(def("ideas"), "auto", "manual") === def("ideas").options![0].effect);
check("a publish day names the day", effectFor(def("publishDay"), "", "3").includes("Wednesday") && effectFor(def("publishDay"), "3", "").includes("as soon as"));
check("a number row's effect is its sentence", effectFor(def("perWeekArticles"), "2", "4") === def("perWeekArticles").effect);
check("a draft no option has says nothing", effectFor(def("approval"), "true", "nonsense") === "");
check("the notice after a save", changedNotice("Time zone", "Europe/London") === "Time zone is now: Europe/London.");
check("a detail that only repeats the value is dropped", noticeDetail("The workspace is now called Demo Workspace Two.", "Demo Workspace Two") === null);
check("a detail that adds something stays", noticeDetail("Saved: 3 articles a week, publishing Wednesdays.", "3 articles a week") !== null);
check("a different sentence stays", noticeDetail("The engine writes up to 4 posts of its own a week.", "4 social posts a week") !== null);
check("a long sentence ending in the value stays", noticeDetail("Posts the engine writes from now on wait for an admin before they are sent, as Approval", "Approval") !== null);

// ── Search and the lines above it ────────────────────────────────────────────
const row = (id: string, label = "") => ({ name: def(id).name, note: def(id).note, valueLabel: label, words: def(id).words, group: SETTING_GROUPS.find((g) => g.id === def(id).group)!.title });
check("a name finds its row, in any case", matchesSetting(row("approval"), "approval") && matchesSetting(row("approval"), "APPROVAL"));
check("every word typed has to be there", matchesSetting(row("videoBudget"), "video budget") && !matchesSetting(row("videoBudget"), "video approval"));
check("extra words find a row", matchesSetting(row("signin"), "2fa") && matchesSetting(row("publishDay"), "wednesday") && matchesSetting(row("aikeys"), "claude"));
check("the value shown is searched too", matchesSetting(row("tz", "Europe/London"), "london") && !matchesSetting(row("tz", "UTC"), "london"));
check("the group's title is searched", matchesSetting(row("tz"), "go out"));
check("nothing typed shows everything; spaces alone too", matchesSetting(row("jobs"), "") && matchesSetting(row("jobs"), "   "));
check("a word no row has finds none", SETTINGS.every((s) => !matchesSetting(row(s.id), "zzqx")));
check("the summary counts settings and what needs attention", settingsSummary(24, 0, "LSI Media") === "24 settings for LSI Media, each with what it is set to now. Nothing needs attention.");
check("…one needs, two need", settingsSummary(24, 1, "X").endsWith("1 needs attention.") && settingsSummary(24, 3, "X").endsWith("3 need attention."));
check("…one setting is one setting", settingsSummary(1, 0, "X").startsWith("1 setting for X"));
check("the search line, singular and plural, with what was typed", searchSummary(1, " day ") === '1 setting matches "day".' && searchSummary(3, "key") === '3 settings match "key".');
check("no match says nothing matches, never \"0 settings\"", searchSummary(0, "zzqx") === 'Nothing matches "zzqx".');
check("no match suggests plainer words", NO_MATCH.includes('"approval"') && NO_MATCH.includes('"day"') && NO_MATCH.includes('"key"'));

// ── Needs attention ──────────────────────────────────────────────────────────
const none = { passwordOnly: false, connections: [], jobsGaveUp: 0, tokenBudgetPct: null, videoPriceMissing: false };
const all = { passwordOnly: true, connections: [{ label: "Images", detail: "mock" }, { label: "Social accounts (Zernio)", detail: "3 of 4 connected" }], jobsGaveUp: 2, tokenBudgetPct: 104, videoPriceMissing: true };
const ADMIN = { admin: true, operator: false };
const VIEWER = { admin: false, operator: false };
const OP = { admin: true, operator: true };
check("nothing wrong, nothing listed", attentionItems(none, OP).length === 0);
check("a password alone is listed for anyone, as their own", attentionItems({ ...none, passwordOnly: true }, VIEWER).map((x) => x.row).join() === "signin");
check("one broken connection is named", attentionItems({ ...none, connections: [{ label: "Images", detail: "mock" }] }, VIEWER)[0]?.title === "Images is not working");
check("several are counted, each named in the why", (() => { const x = attentionItems({ ...none, connections: all.connections }, VIEWER)[0]; return x?.title === "2 connections the daily work needs are not working" && x.why.includes("Images: mock") && x.why.includes("3 of 4 connected"); })());
check("jobs that gave up are an admin's, not a viewer's", attentionItems({ ...none, jobsGaveUp: 2 }, VIEWER).length === 0 && attentionItems({ ...none, jobsGaveUp: 2 }, ADMIN)[0]?.title.startsWith("2 background jobs"));
check("one job is one job", attentionItems({ ...none, jobsGaveUp: 1 }, ADMIN)[0]?.title === "1 background job gave up in the last 7 days");
check("the budget counts from 100%, for an admin", attentionItems({ ...none, tokenBudgetPct: 99.9 }, ADMIN).length === 0 && attentionItems({ ...none, tokenBudgetPct: 100 }, ADMIN).length === 1 && attentionItems({ ...none, tokenBudgetPct: 140 }, VIEWER).length === 0);
check("no budget is not over it", attentionItems({ ...none, tokenBudgetPct: null }, ADMIN).length === 0);
check("the video price is the operator's alone", attentionItems({ ...none, videoPriceMissing: true }, ADMIN).length === 0 && attentionItems({ ...none, videoPriceMissing: true }, OP)[0]?.row === "videoBudget");
check("everything at once, in a fixed order, for the operator", attentionItems(all, OP).map((x) => x.row).join() === "signin,connections,jobs,usage,videoBudget");
check("…and only the person's own for a viewer", attentionItems(all, VIEWER).map((x) => x.row).join() === "signin,connections");
check("every item names a real row and a page in the app", attentionItems(all, OP).every((x) => SETTING_IDS.has(x.row) && x.href.startsWith("/") && !x.href.startsWith("//") && x.label && x.why));

// ── The way back from an action ──────────────────────────────────────────────
check("only /setup itself is a way back", settingsReturn("/setup") === SETTINGS_HOME && SETTINGS_HOME === "/setup");
check("anything else is not", [undefined, null, "", "/setup/", "/setup?x=1", "//setup", "https://evil.example/setup", "/setup/automation", " /setup", 7].every((v) => settingsReturn(v) === null));
check("a form without back keeps its own page", settingsDoneUrl(form({ row: "approval", was: "true" }), "Saved.", "ok") === null);
check("a form from another page keeps its own page", settingsDoneUrl(form({ back: "/setup/people", row: "approval" }), "Saved.", "ok") === null);
const okUrl = settingsDoneUrl(form({ back: "/setup", row: "approval", was: "true" }), 'Saved & done "now".', "ok");
const okParams = new URLSearchParams((okUrl ?? "").split("?")[1] ?? "");
check("a save comes back with the message, the row and its old value", !!okUrl && okUrl.startsWith("/setup?") && okParams.get("ok") === 'Saved & done "now".' && okParams.get("changed") === "approval" && okParams.get("was") === "true", okUrl);
const errUrl = settingsDoneUrl(form({ back: "/setup", row: "tz", was: "UTC" }), "Not a zone.", "err");
const errParams = new URLSearchParams((errUrl ?? "").split("?")[1] ?? "");
check("a refusal comes back with the reason and the row open again — no changed, no was", errParams.get("err") === "Not a zone." && errParams.get("open") === "tz" && !errParams.has("changed") && !errParams.has("was") && !errParams.has("ok"), errUrl);
const oddUrl = settingsDoneUrl(form({ back: "/setup", row: "people'><script>", was: "x" }), "Saved.", "ok");
check("an unknown row is dropped, not echoed", !!oddUrl && !oddUrl.includes("changed") && !oddUrl.includes("script"), oddUrl);
check("a blank was is still a value (Any day)", new URLSearchParams((settingsDoneUrl(form({ back: "/setup", row: "publishDay", was: "" }), "Saved.", "ok") ?? "").split("?")[1]).get("was") === "");
check("was and the message are bounded", (() => { const u = settingsDoneUrl(form({ back: "/setup", row: "name", was: "w".repeat(500) }), "m".repeat(900), "ok") ?? ""; const p = new URLSearchParams(u.split("?")[1]); return p.get("was")!.length === 200 && p.get("ok")!.length === 600; })());
check("a pause has no row, so only the message comes back", settingsDoneUrl(form({ back: "/setup", intent: "pause" }), "Paused.", "ok") === "/setup?ok=Paused.");
check("the address keeps only known rows", JSON.stringify(readSettingsAddress({ changed: "approval", open: "nope", was: "true" })) === JSON.stringify({ changed: "approval", open: null, was: "true" }));
check("…and bounds was; a missing was is null", readSettingsAddress({ was: "x".repeat(300) }).was?.length === 200 && readSettingsAddress({}).was === null && readSettingsAddress({}).changed === null);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
