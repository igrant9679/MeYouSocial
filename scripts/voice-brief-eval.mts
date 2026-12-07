// The voice as the script writer is told it (2026-12-07, the owner's "Both, full stop first").
//
//   npx tsx scripts/voice-brief-eval.mts        (npm run eval:voice-brief)
//
// Pure functions from src/lib/voice-brief.ts, on the stored shapes live channels have (seen on production on
// 2026-12-07; the words here are made up): the setup's starting settings alone; those settings with `source` and a
// markdown `summary` after them (a voice trained from the channel's videos — the outline was told only the first 600
// characters of the JSON, so only the starting settings); the first refine's `_lastInstruction` / `_refined`; a
// borrowed voice; a retrained one; a description the model wrote as JSON; a hand edit; plain text; nothing. And the
// profile each script path picks, and the cut each step makes. Exit 1 on any failure.

// VOICE_BRIEF_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/voice-brief") = await import(process.env.VOICE_BRIEF_MODULE ?? "../src/lib/voice-brief");
const P = await import("../src/lib/canvas/prompts");
// VOICE_RETRAIN_MODULE: the same, for lib/voice-retrain.ts (which profile Link and retrain writes).
const R: typeof import("../src/lib/voice-retrain") = await import(process.env.VOICE_RETRAIN_MODULE ?? "../src/lib/voice-retrain");
const { voiceForWriter, pickWriterVoice, BASELINE_VOICE, NO_VOICE, VOICE_CHARS } = V;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${typeof got === "string" ? JSON.stringify(got) : JSON.stringify(got)}`}`);
  }
}

const niche = "Grant software for foundations and universities.";
const baseline = { ...BASELINE_VOICE, extras: { ...BASELINE_VOICE.extras, niche } };
const BASELINE_TEXT = [
  "Archetype: age vibe: 30s; profession: subject-matter expert; temperament: warm-curious; authority: peer-expert.",
  "Delivery: cadence: measured; energy: warm-medium; pacing: varied.",
  "Rhetoric: hooks: counter-intuitive, story-led; transitions: bridge, callback; call to action: soft.",
  "Diction: vocabulary: everyday-precise; sentence shape: mixed; avoid: literally, very, just.",
  "Extras: phrase kit: “Here's the thing —”, “Most people miss this:”.",
].join("\n");

// ── The setup's starting settings alone (an untrained channel) ───────────────
const untrained = JSON.stringify({ ...baseline, source: { trained: false, reason: "No channel material read yet." } });
check("untrained: the starting settings in plain words, nothing else", voiceForWriter(untrained) === BASELINE_TEXT, voiceForWriter(untrained));
check("untrained: no niche (told on its own line), no bookkeeping, no JSON", !/Grant software|trained|reason|[{}"]/.test(voiceForWriter(untrained)));

// ── Trained from the channel's videos: settings, source, then a markdown summary ─
const summary = [
  "# Acme Voice Profile",
  "",
  "## Archetype",
  "- **Profession:** a programme officer who has run grant rounds for years.",
  "- **Authority:** speaks from the reviewer's chair, not the vendor's.",
  "",
  "## Delivery",
  "1. Short, plain sentences.",
  "2. Numbers before adjectives.",
  "",
  "## Diction",
  "* Says `award cycle`, never \"solution\".",
].join("\n");
const trainedRow = { ...baseline, source: { trained: true, basis: "video titles and descriptions", videos: 25, transcripts: 0, model: "m" }, summary };
const trained = voiceForWriter(JSON.stringify(trainedRow));
check("trained: the description comes first", trained.startsWith("Acme Voice Profile\nArchetype\nProfession: a programme officer"), trained.slice(0, 120));
check("trained: markdown marks gone, words kept", !/[#*`]|^- |^\d\. /m.test(trained) && trained.includes("Numbers before adjectives.") && trained.includes("Says award cycle, never \"solution\"."), trained);
check("trained: the starting settings are left out (never read from the channel)", !trained.includes("30s") && !trained.includes("warm-curious") && !trained.includes("Here's the thing") && !trained.includes("Archetype: age vibe"), trained);
check("trained: no bookkeeping, no niche", !/basis|videos|transcripts|Grant software/.test(trained), trained);
check("trained: exactly the description's lines", trained === "Acme Voice Profile\nArchetype\nProfession: a programme officer who has run grant rounds for years.\nAuthority: speaks from the reviewer's chair, not the vendor's.\nDelivery\nShort, plain sentences.\nNumbers before adjectives.\nDiction\nSays award cycle, never \"solution\".", trained);
const outline = P.systemForOutline({ channelName: "Acme", niche, differentiation: "d", audienceKQ: ["q"], voice: trained, template: "Flexible" });
check("the outline is told the description, not the settings", outline.includes("Voice profile (truncated): Acme Voice Profile\nArchetype\nProfession:") && !outline.includes("{\"archetype\""), outline.slice(0, 400));

// A long description: the outline is told whole sentences up to 600 characters, the script up to 1,000.
const longSummary = Array.from({ length: 60 }, (_, i) => `Point ${i + 1} about how this channel talks.`).join(" ");
const longVoice = voiceForWriter(JSON.stringify({ ...baseline, summary: longSummary }));
const toldIn = (prompt: string) => prompt.split("Voice profile (truncated): ")[1].split("\nTemplate / structure:")[0];
const o = toldIn(P.systemForOutline({ channelName: "A", niche, differentiation: "", audienceKQ: [], voice: longVoice, template: "" }));
const s = toldIn(P.systemForScript({ channelName: "A", niche, voice: longVoice, template: "", lengthGuide: "8 min" }));
check("outline: whole sentences, at most 600", o.length <= VOICE_CHARS.outline && o.length > 500 && o.endsWith("talks.") && longVoice.startsWith(o), { len: o.length, end: o.slice(-20) });
check("script: whole sentences, at most 1,000", s.length <= VOICE_CHARS.script && s.length > 900 && s.endsWith("talks.") && longVoice.startsWith(s), { len: s.length, end: s.slice(-20) });
check("the limits are 600 and 1,000", VOICE_CHARS.outline === 600 && VOICE_CHARS.script === 1000);

// ── The first refine (until 2026-11-03): an instruction kept, the model's answer never applied ─
const refined = voiceForWriter(JSON.stringify({ ...baseline, source: { trained: false, reason: "r" }, _lastInstruction: "  Sound like a   university CIO talking to peers;\nno hype ", _refined: "{\"archetype\": {\"age\": \"40s\", \"profe", _preview: "Hey everyone, welcome back" }));
check("refined: the person's instruction is told first, in their words", refined.startsWith("The latest instruction for this voice: Sound like a university CIO talking to peers; no hype.\n"), refined.slice(0, 120));
check("refined: then the starting settings (there is no description)", refined.endsWith(BASELINE_TEXT), refined);
check("refined: the cut-off model answer and the sample are left out", !refined.includes("40s") && !refined.includes("Hey everyone") && !refined.includes("_refined"), refined);
check("an instruction ending in a full stop gets no second one", voiceForWriter(JSON.stringify({ _lastInstruction: "Be brief." })) === "The latest instruction for this voice: Be brief.");

// ── Borrowed from another creator ────────────────────────────────────────────
const borrowed = voiceForWriter(JSON.stringify({ borrowedFrom: "@otherchannel", summary: "Dry, fast and funny.", source: { trained: true, basis: "b" }, archetype: { age: "—", profession: "—" }, delivery: { cadence: "matched-to-source" }, rhetoric: { hooks: ["matched-to-source"] }, diction: { vocabulary: "matched-to-source" } }));
check("borrowed: the description, then whose voice; the stand-in settings say nothing and are left out", borrowed === "Dry, fast and funny.\nModelled on the voice of @otherchannel.", borrowed);

// ── Retrained: the model returned the whole profile with some settings of its own ─
const retrained = voiceForWriter(JSON.stringify({ ...baseline, archetype: { profession: "former grants manager", temperament: "patient" }, summary: "Calm and exact." }));
check("retrained: settings the model changed are told; the unchanged starting ones are not", retrained === "Calm and exact.\nArchetype: profession: former grants manager; temperament: patient.", retrained);

// ── A description the model wrote as JSON (fenced) ───────────────────────────
const fenced = voiceForWriter(JSON.stringify({ ...baseline, summary: "```json\n{\"summary\": \"Warm, plain, practical.\", \"delivery\": {\"pace\": \"steady\"}, \"signaturePhrases\": [\"Let's be honest\", \"short version\"]}\n```" }));
check("a JSON description is read as words", fenced === "Warm, plain, practical.\nDelivery: pace: steady.\nSignature phrases: “Let's be honest”, “short version”.", fenced);
check("its starting settings are still left out", !fenced.includes("30s"));

// ── A hand edit, plain text, nothing ─────────────────────────────────────────
check("a hand edit: every key in order, nested lists of objects, empty values skipped", voiceForWriter(JSON.stringify({ tone: "Wry", examples: [{ line: "No fluff" }, { line: "" }], energy: "", count: 3, ok: true })) === "Tone: Wry.\nExamples: line: No fluff.\nCount: 3.\nOk: true.");
check("plain text is told as plain text", voiceForWriter("## Voice\n- **Short** sentences") === "Voice\nShort sentences");
check("nothing → the default voice line", voiceForWriter(null) === NO_VOICE && voiceForWriter("") === NO_VOICE && voiceForWriter("   ") === NO_VOICE && voiceForWriter("{}") === NO_VOICE);
check("a blank new profile (its note) → the default voice line", voiceForWriter(JSON.stringify({ note: "Edit in Advanced mode" })) === NO_VOICE);
check("JSON that isn't an object is text", voiceForWriter("[1,2]") === "[1,2]" && voiceForWriter("{broken") === "{broken");
check("a value ending in its own punctuation gets no full stop", voiceForWriter(JSON.stringify({ rule: "Ask, then answer?" })) === "Rule: Ask, then answer?");
check("nesting is told three objects deep, and no deeper", voiceForWriter(JSON.stringify({ a: { b: { c: { d: "three" } } } })) === "A: b: c: d: three." && !voiceForWriter(JSON.stringify({ a: { b: { c: { d: { e: "four" } } } } })).includes("four"));

// ── Which profile each script path tells ─────────────────────────────────────
const ps = [{ id: "a", isDefault: false }, { id: "b", isDefault: true }, { id: "c", isDefault: false }];
check("the script's own choice", pickWriterVoice(ps, "c")?.id === "c");
check("no choice: the channel's default", pickWriterVoice(ps, null)?.id === "b" && pickWriterVoice(ps)?.id === "b");
check("a choice since deleted: the default, not nothing", pickWriterVoice(ps, "gone")?.id === "b");
check("no default: the first", pickWriterVoice([{ id: "x", isDefault: false }, { id: "y", isDefault: false }])?.id === "x");
check("no profiles: none", pickWriterVoice([], "a") === undefined);

// ── Which profile the voice job writes (Link and retrain, 2026-12-07) ────────
{
  const ch = "c1";
  const own = { id: R.firstProfileId(ch), isDefault: false, data: '{"summary":"Old trained voice."}' };
  const chosen = { id: "p-formal", isDefault: true, data: '{"summary":"Formal.","_lastInstruction":"shorter"}' };
  const t1 = R.retrainTarget(ch, [own, chosen]);
  check("retrain: the default a person chose, not the job's own row", t1.id === "p-formal" && t1.existing?.id === "p-formal");
  check("retrain: never a second default", t1.makeDefault === false);
  const t2 = R.retrainTarget(ch, []);
  check("retrain: a new channel gets the job's row, made the default, nothing kept", t2.id === "voice-c1-default" && t2.existing === null && t2.makeDefault);
  const t3 = R.retrainTarget(ch, [own]);
  check("retrain: no default → the job's row, kept until trained, then the default", t3.id === "voice-c1-default" && t3.existing?.id === own.id && t3.makeDefault);
  const t4 = R.retrainTarget(ch, [{ id: "p-x", isDefault: false, data: null }]);
  check("retrain: another profile but no default → the job's own new row", t4.id === "voice-c1-default" && t4.existing === null && t4.makeDefault);
  const next = R.retrainedData(chosen.data, { summary: "New voice.", source: { trained: true }, _junk: 1 });
  check("retrained: the trained content, the person's working notes kept", next.summary === "New voice." && (next.source as { trained: boolean }).trained === true && next._lastInstruction === "shorter" && !("_junk" in next), next);
  check("retrained: nothing of the old content survives", R.retrainedData('{"summary":"Old","diction":{"x":1}}', { summary: "New" }).diction === undefined);
  check("retrained: unreadable old data → just the trained content", JSON.stringify(R.retrainedData("not json", { summary: "New" })) === '{"summary":"New"}' && JSON.stringify(R.retrainedData("[1]", { summary: "New" })) === '{"summary":"New"}');
  const why = { trained: false, reason: "Only 2 video(s)." };
  const f1 = R.failedRetrainData('{"tone":"warm","_refine":"x","source":{"trained":false,"reason":"No channel material read yet."}}', why);
  check("failed retrain: a never-trained profile takes the new reason, its content kept", JSON.stringify(f1) === JSON.stringify({ tone: "warm", _refine: "x", source: why }), f1);
  check("failed retrain: a trained profile is left as it was", R.failedRetrainData('{"summary":"Learned.","source":{"trained":true}}', why) === null);
  check("failed retrain: a profile with no record of what built it is left as it was", R.failedRetrainData('{"summary":"Hand-made."}', why) === null && R.failedRetrainData('{"source":"text"}', why) === null && R.failedRetrainData('{"source":null}', why) === null && R.failedRetrainData("not json", why) === null);
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
