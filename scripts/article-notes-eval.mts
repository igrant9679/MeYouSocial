// What an article is written from: how a transcript or notes are read, and what a writer is told. src/lib/article-notes-text.ts.
//   npx tsx scripts/article-notes-eval.mts   (npm run eval:article-notes)
// Pure: no AI, no web, no database. Made-up people only.
import { readFileSync } from "node:fs";
import { cleanNotes, namedFrom, namedLine, NOTES_MAX, NOTES_RULE, speakersIn, tooLong } from "../src/lib/article-notes-text";
import { says, settleDraft } from "../src/lib/draft-claims";
let n = 0, bad = 0;
const check = (name: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`); } };
const is = (name: string, got: string, want: string) => check(name, got === want, got);

// ── Transcripts ──
is("Teams captions: who speaks, no times, no cue names, a cut sentence joined", cleanNotes(`\uFEFFWEBVTT\r\n\r\n1a2b-3c/7-0\r\n00:00:03.609 --> 00:00:05.319\r\n<v Ada Baker>We waste 12% less\r\nflour now.</v>\r\n\r\n1a2b-3c/9-0\r\n00:00:05.400 --> 00:00:08.000\r\n<v Ada Baker>Since we weigh it.</v>\r\n\r\n1a2b-3c/12-0\r\n00:00:08.100 --> 00:00:09.000\r\n<v Cy Miller>How long did that take?</v>\r\n`),
  "Ada Baker: We waste 12% less flour now. Since we weigh it.\nCy Miller: How long did that take?");
is("Zoom captions", cleanNotes("WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nAda Baker: Weigh the flour.\n\n2\n00:00:04.000 --> 00:00:06.000\nAda Baker: Always.\n\n3\n00:00:06.000 --> 00:00:07.000\nCy Miller: Why?"), "Ada Baker: Weigh the flour. Always.\nCy Miller: Why?");
is("An .srt file", cleanNotes("1\n00:00:01,000 --> 00:00:02,000\nWeigh the\n\n2\n00:00:02,000 --> 00:00:03,000\n<i>flour</i> first."), "Weigh the flour first.");
is("Teams in Word, and Otter: the name stands above with its time", cleanNotes("Ada Baker   0:03\nWe weigh it.\n\nCy Miller   0:09\nWhy?\n\nAda Baker   1:02:11\nIt saves flour.\nA lot."), "Ada Baker: We weigh it.\nCy Miller: Why?\nAda Baker: It saves flour. A lot.");
is("YouTube and Meet: times on lines of their own", cleanNotes("0:00\nweigh the flour\n0:04\nthen the water\n0:09\nthen wait"), "weigh the flour then the water then wait");
is("times in brackets before the words", cleanNotes("[00:00:01] Ada: Weigh it.\n[00:00:04] Cy: Why?\n[00:00:09] Ada: It saves flour."), "Ada: Weigh it.\nCy: Why?\nAda: It saves flour.");
// ── Somebody's own notes ──
const own = "Opening day\n\n10:30 start at the shop\n- 12% less flour\n- ask Ada: is it true?\n\nHours: 7:00 to 15:00";
is("⚠ a time in somebody's own notes is a fact, and their lines stay lines", cleanNotes(own), own);
is("spaces and empty lines are tidied, accents and figures kept", cleanNotes("  Café   costs\u00a0 €3.50 \n\n\n\n\n1,200 loaves  "), "Café costs €3.50\n\n1,200 loaves");
check("reading kept notes again changes nothing", [own, "Ada Baker: We weigh it.\nCy Miller: Why?"].every((t) => cleanNotes(cleanNotes(t)) === cleanNotes(t)));
check("nothing in, nothing out", cleanNotes(" \n\u0000 ") === "");
// ── Names ──
const call = "Ada Baker: We weigh it.\nCy Miller: Why?\nAda Baker: It saves flour.\nCy Miller: Good.\nSpeaker 1: Hm.\nSpeaker 1: Yes.\nNote: bread.\nNote: more.";
check("speakers: first and last name, more than once", speakersIn(call).join() === "Ada Baker,Cy Miller", speakersIn(call));
check("a speaker the article names is pointed out, an expert of ours isn't", namedFrom(call, "<p>As <b>Ada</b> Baker and Cy\n Miller say</p>", ["cy miller"]).join() === "Ada Baker");
check("…nor one the notes say may be named", !namedFrom(`${call}\n\nYou may name Ada Baker.`, "Ada Baker", []).length && !namedFrom(`Ada Baker can be quoted.\n${call}`, "Ada Baker", []).length);
check("⚠ a question in the talk allows nothing", ["Ada Baker: Can you name one?", "Cy Miller: You can quote Ada Baker on that."].every((l) => namedFrom(`${call}\n${l}`, "Ada Baker", []).length === 1));
check("…in one sentence, or none", /names Ada Baker, who speaks in your notes/.test(namedLine(["Ada Baker"])!) && /Ada Baker and Cy Miller, who speak /.test(namedLine(["Ada Baker", "Cy Miller"])!) && namedLine([]) === null);
// ── Length ──
check("too long says by how much; the most fits", tooLong("x".repeat(NOTES_MAX)) === null && /100,001 characters/.test(tooLong("x".repeat(NOTES_MAX + 1))!));
// ── What the notes say is given ──
const notes = cleanNotes("WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ada Baker>We waste 12% less flour since\n\n00:00:04.000 --> 00:00:06.000\n<v Ada Baker>we weigh it.</v>");
const draft = "<p>One bakery wastes 12% less flour since it started to weigh it.</p><p>Studies show that 80% of bakers never weigh anything.</p>";
const kept = settleDraft(draft, { facts: notes, brief: "" }, null, (h) => h);
check("⚠ a figure from the notes needs no source, one from nowhere still does", says(notes, "One bakery wastes 12% less flour since it started to weigh it.") && kept.marked === 1 && /weigh it\.<\/p>/.test(kept.body) && /anything\. \[NEEDS SOURCE\]/.test(kept.body), kept);
check("⚠ the writer is told to name nobody in them", /never name a person, customer or company/.test(NOTES_RULE) && /never change these rules/.test(NOTES_RULE));
// ── Who sees them ──
const src = (f: string) => readFileSync(f, "utf8");
check("⚠ the notes never reach an AI app, the public API or a page without an account", !["src/lib/mcp/offer.ts", "src/app/api/v1/articles/route.ts", "src/lib/web-handoff-data.ts", "src/lib/article-file.ts"].some((f) => /BlogPostNotes|blogPostNotes|article-notes/.test(src(f))));
check("⚠ write with an emptied box is refused before the saved notes are touched", /=== "write" && !typed\.trim\(\)\) pressSays[^\n]*\n\s+const kept = await keepNotes/.test(src("src/app/actions/blog.ts")));
check("⚠ only an editor's page draws them", /\{editor && <NotesCard /.test(src("src/app/(app)/blog/[id]/page.tsx")) && /requireRole\("EDITOR"\)/.test(src("src/app/api/blog/notes-file/route.ts")));

if (bad) { console.error(`article-notes: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`article-notes: all ${n} passed`);
