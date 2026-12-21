// Get found, part E (2026-12-20, the owner's "Approve part E"): keyword difficulty and "People also ask".
//
//   npx tsx scripts/what-to-write-eval.mts        (npm run eval:what-to-write)
//
// The bands and the idea-score points of a difficulty, reading DataForSEO's two answers (difficulty out of order,
// People also ask nested in its box, refusals in the vendor's words), cleaning the questions, when they're fetched
// again, and the month's lookups against the caps. Exit 1 on any failure. Made-up data only.

const W = await import("../src/lib/what-to-write");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`);
  }
}
const DAY = 86_400_000;
const now = new Date("2026-12-20T12:00:00Z");

// ── Difficulty ────────────────────────────────────────────────────────────────
check("band 0 within reach", W.difficultyBand(0) === "within-reach");
check("band 29 within reach", W.difficultyBand(29) === "within-reach");
check("band 30 takes work", W.difficultyBand(30) === "takes-work");
check("band 59 takes work", W.difficultyBand(59) === "takes-work");
check("band 60 hard", W.difficultyBand(60) === "hard");
check("band 100 hard", W.difficultyBand(100) === "hard");
check("label hues", W.difficultyLabel(10).hue === "green" && W.difficultyLabel(45).hue === "amber" && W.difficultyLabel(80).hue === "rose");
check("clean: integer kept", W.cleanDifficulty(42) === 42);
check("clean: string number", W.cleanDifficulty("17") === 17);
check("clean: rounded", W.cleanDifficulty(33.6) === 34);
check("clean: null", W.cleanDifficulty(null) === null);
check("clean: empty string", W.cleanDifficulty("") === null);
check("clean: negative", W.cleanDifficulty(-1) === null);
check("clean: over 100", W.cleanDifficulty(101) === null);
check("clean: NaN", W.cleanDifficulty(Number.NaN) === null);
check("points: unmeasured adds nothing", W.difficultyPoints(null, "x") === null && W.difficultyPoints(undefined, "x") === null);
const easy = W.difficultyPoints(12, "grant software");
check("points: easy +10", easy?.pts === 10 && easy.reason.includes("difficulty 12") && easy.reason.includes("grant software"), easy);
check("points: middle 0 with a reason", W.difficultyPoints(45, "x")?.pts === 0);
check("points: hard -10", W.difficultyPoints(75, "x")?.pts === -10);
check("points: zero is measured, not missing", W.difficultyPoints(0, "x")?.pts === 10);

// ── DataForSEO answers ────────────────────────────────────────────────────────
const ok = (result: unknown) => ({ status_code: 20000, status_message: "Ok.", tasks: [{ status_code: 20000, status_message: "Ok.", result: [result] }] });
const diff = W.readDifficultyAnswer(ok({ items: [
  { keyword: "pizza brooklyn", keyword_difficulty: 54 },
  { keyword: "Dentist New York", keyword_difficulty: 71 },
  { keyword: "grant tracker", keyword_difficulty: null },
] }));
check("difficulty: keyed by lowercased phrase", diff.get("dentist new york") === 71 && diff.get("pizza brooklyn") === 54, [...diff]);
check("difficulty: a null is kept as null", diff.has("grant tracker") && diff.get("grant tracker") === null);
check("difficulty: an empty result is an empty map", W.readDifficultyAnswer(ok({ items: null })).size === 0);
check("difficulty: result null is empty", W.readDifficultyAnswer({ status_code: 20000, tasks: [{ status_code: 20000, result: null }] }).size === 0);
let threw = "";
try { W.readDifficultyAnswer({ status_code: 40200, status_message: "Payment Required." }); } catch (e) { threw = (e as Error).message; }
check("difficulty: a top-level refusal is said in the vendor's words", threw === "DataForSEO: Payment Required.", threw);
threw = "";
try { W.readDifficultyAnswer({ status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field: 'location_name'." }] }); } catch (e) { threw = (e as Error).message; }
check("difficulty: a task refusal is said", threw.includes("Invalid Field"), threw);
threw = "";
try { W.readDifficultyAnswer({ status_code: 20000, tasks: [] }); } catch (e) { threw = (e as Error).message; }
check("difficulty: no task is an error, not an empty answer", threw.includes("no task"), threw);

const serp = ok({ item_types: ["organic", "people_also_ask"], items: [
  { type: "organic", title: "Not a question" },
  { type: "people_also_ask", items: [
    { type: "people_also_ask_element", title: "How do community foundations review grants?", expanded_element: [{ type: "people_also_ask_expanded_element", url: "https://example.org/a" }] },
    { type: "people_also_ask_element", title: "What is grant management software?", expanded_element: [{ type: "people_also_ask_ai_overview_expanded_element", items: [] }] },
    { type: "people_also_ask_element", title: "how do community foundations review grants", seed_question: "x" },
    { type: "people_also_ask_element", title: "Is it free?", expanded_element: [{ url: "javascript:alert(1)" }] },
  ] },
] });
const qs = W.readQuestionsAnswer(serp);
check("questions: three kept, the repeat dropped", qs.length === 3, qs);
check("questions: the first answer's page", qs[0]?.url === "https://example.org/a", qs[0]);
check("questions: an AI-overview answer has no page", qs[1]?.url === null, qs[1]);
check("questions: a non-web link is dropped", qs[2]?.q === "Is it free?" && qs[2].url === null, qs[2]);
check("questions: organic rows aren't questions", !qs.some((q) => q.q === "Not a question"));
check("questions: no box = none", W.readQuestionsAnswer(ok({ items: [{ type: "organic" }] })).length === 0);
check("questions: box with null items = none", W.readQuestionsAnswer(ok({ items: [{ type: "people_also_ask", items: null }] })).length === 0);
threw = "";
try { W.readQuestionsAnswer({ status_code: 40100, status_message: "You are not authorized." }); } catch (e) { threw = (e as Error).message; }
check("questions: a refusal is said", threw.includes("not authorized"), threw);

// ── SerpApi's answer ─────────────────────────────────────────────────────────
const sa = (extra: Record<string, unknown>, status = "Success") => ({ search_metadata: { id: "x", status }, ...extra });
const sqs = W.readSerpApiQuestions(sa({ related_questions: [
  { question: "How do community foundations review grants?", type: "featured_snippet", link: "https://example.org/a" },
  { question: "What is grant management software?", type: "ai_overview", text_blocks: [] },
  { question: "how do community foundations review grants" },
  { question: "Is it free?", link: "javascript:alert(1)" },
  null,
  { type: "featured_snippet" },
] }), 200);
check("serpapi: three kept, the repeat and the empty ones dropped", sqs.length === 3, sqs);
check("serpapi: the answer's page, or none", sqs[0]?.url === "https://example.org/a" && sqs[1]?.url === null && sqs[2]?.url === null, sqs);
check("serpapi: no box = none", W.readSerpApiQuestions(sa({ organic_results: [] }), 200).length === 0);
check("serpapi: nothing found is not a failure", W.readSerpApiQuestions(sa({ error: "Google hasn't returned any results for this query." }), 200).length === 0);
const refusal = (json: unknown, http: number) => { try { W.readSerpApiQuestions(json, http); return "(no error)"; } catch (e) { return (e as Error).message; } };
check("serpapi: a refusal is said in its words", refusal({ error: "Your account has run out of searches." }, 429) === "SerpApi: Your account has run out of searches.");
check("serpapi: a failed search is a failure", refusal(sa({ error: "Proxy timeout." }, "Error"), 200) === "SerpApi: Proxy timeout.");
check("serpapi: an unfinished search is a failure", refusal(sa({}, "Processing"), 200).includes("Processing"));
check("serpapi: not JSON says the status", refusal(null, 503) === "SerpApi: status 503", refusal(null, 503));
check("serpapi: a page that isn't an answer is a failure", refusal(null, 200).startsWith("SerpApi: ") && refusal([], 200).startsWith("SerpApi: "));
check("cost line: a price for one, a plan for the other", W.questionCostLine("dataforseo").includes("cent") && W.questionCostLine("serpapi").includes("plan"));

// ── Cleaning and keeping ──────────────────────────────────────────────────────
const many = Array.from({ length: 20 }, (_, i) => ({ q: `Question number ${i} about grants?` }));
check("clean: at most MAX_QUESTIONS", W.cleanQuestions(many).length === W.MAX_QUESTIONS);
check("clean: too short dropped", W.cleanQuestions([{ q: "Why?" }]).length === 0);
check("clean: whitespace folded", W.cleanQuestions([{ q: "  What   is   a  grant ?  " }])[0]?.q === "What is a grant ?");
check("clean: not a string dropped", W.cleanQuestions([{ q: 42 }, { q: null }]).length === 0);
check("clean: long cut to 200", (W.cleanQuestions([{ q: "a".repeat(300) }])[0]?.q.length ?? 0) === 200);
check("parse: round trip", W.parseQuestions(JSON.stringify(qs)).length === 3);
check("parse: broken JSON is none", W.parseQuestions("{oops").length === 0 && W.parseQuestions(null).length === 0);
check("parse: not a list is none", W.parseQuestions('{"q":"x"}').length === 0);
check("due: never fetched", W.questionsDue(null, now));
check("due: 89 days is fresh", !W.questionsDue(new Date(now.getTime() - 89 * DAY), now));
check("due: 90 days is due", W.questionsDue(new Date(now.getTime() - 90 * DAY), now));
check("title: capitalised", W.questionIdeaTitle("how do grants work?") === "How do grants work?");
check("outline: first six", W.questionsForOutline(W.cleanQuestions(many)).length === 6);

// ── Lookups a month ───────────────────────────────────────────────────────────
check("month: UTC", W.monthOf(new Date("2026-12-31T23:30:00Z")) === "2026-12" && W.monthOf(new Date("2027-01-01T00:10:00Z")) === "2027-01");
const u = W.parseUsage(JSON.stringify({ month: "2026-12", questions: 7, difficulty: 300 }), now);
check("usage: this month kept", u.questions === 7 && u.difficulty === 300);
const nextMonth = W.parseUsage(JSON.stringify({ month: "2026-11", questions: 99, difficulty: 999 }), now);
check("usage: last month starts again", nextMonth.questions === 0 && nextMonth.difficulty === 0 && nextMonth.month === "2026-12");
check("usage: broken row is a fresh month", W.parseUsage("nope", now).questions === 0);
check("usage: negative counts read as 0", W.parseUsage(JSON.stringify({ month: "2026-12", questions: -5 }), now).questions === 0);
const caps = W.parseCaps(null);
check("caps: defaults", caps.questions === W.DEFAULT_CAPS.questions && caps.difficulty === W.DEFAULT_CAPS.difficulty);
check("caps: an admin's kept", W.parseCaps(JSON.stringify({ questions: 20, difficulty: 0 })).questions === 20);
check("caps: 0 turns off", W.parseCaps(JSON.stringify({ difficulty: 0 })).difficulty === 0);
check("caps: a fraction falls back", W.parseCaps(JSON.stringify({ questions: 2.5 })).questions === W.DEFAULT_CAPS.questions);
check("caps: too big falls back", W.parseCaps(JSON.stringify({ questions: 1e9 })).questions === W.DEFAULT_CAPS.questions);
check("caps: negative falls back", W.parseCaps(JSON.stringify({ questions: -1 })).questions === W.DEFAULT_CAPS.questions);
check("left: cap minus used", W.lookupsLeft(u, { questions: 10, difficulty: 1000 }, "questions") === 3);
check("left: never negative", W.lookupsLeft(u, { questions: 5, difficulty: 100 }, "difficulty") === 0);
check("add: counts", W.addLookups(u, "questions", 2).questions === 9 && W.addLookups(u, "questions", 2).difficulty === 300);
check("add: never subtracts", W.addLookups(u, "questions", -4).questions === 7);
check("cap line: used up names the cap and the 1st", W.capReachedLine("questions", { questions: 100, difficulty: 1000 }).includes("100 question lookups") && W.capReachedLine("questions", { questions: 100, difficulty: 1000 }).includes("1st"));
check("cap line: 0 says turned off", W.capReachedLine("difficulty", { questions: 100, difficulty: 0 }).includes("turned off"));

console.log(`\nwhat-to-write: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
