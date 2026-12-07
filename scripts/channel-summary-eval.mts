// Channels: the list and one channel's page (2026-12-07, the owner's "Build Channels").
//
//   npx tsx scripts/channel-summary-eval.mts        (npm run eval:channel-summary)
//
// Pure functions from src/lib/channel-summary.ts — what built a voice, which of the four parts are in place, the
// groups and the old addresses that open them, the saved state read from rows, what counts as an unsaved change,
// what Save refuses, the payload Save posts and how the server reads it back, who may save what, each group's line,
// and the words the script writer is given (systemForOutline, the function the script run calls). No browser, no
// database; the pages are checked in a real browser (see the INVARIANTS section). Exit 1 on any failure.

// CHANNEL_SUMMARY_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const S: typeof import("../src/lib/channel-summary") = await import(process.env.CHANNEL_SUMMARY_MODULE ?? "../src/lib/channel-summary");
const P = await import("../src/lib/canvas/prompts");
const {
  CHANNEL_GROUPS, PARTS, groupForHash, voiceStatus, profileFact, partsInPlace, draftParts, readiness, partHref, channelLine,
  savedDraft, sectionOf, questionsOf, ownQuestions, thumbOf, groupCards, channelChanges, saveLine, draftProblems, savePayload, saveGroups,
  refusedFor, parseChannelSave, writerBrief, cut, normLimit, langName, styleLabel, removedFacts, addedFacts,
  APART_PROBLEM, VOICE_ID_PROBLEM, LIMITS,
} = S;

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

// ── What built a voice ──────────────────────────────────────────────────────
{
  const trained = voiceStatus(JSON.stringify({ summary: "Quick and practical.", source: { trained: true, basis: "video titles and descriptions", videos: 10 } }));
  check("trained, with its basis and videos", trained.status === "trained" && trained.line === "Trained from video titles and descriptions across 10 videos.", trained);
  const noVideos = voiceStatus(JSON.stringify({ source: { trained: true, basis: "2 writing samples" } }));
  check("trained from samples: no video count", noVideos.line === "Trained from 2 writing samples.", noVideos);
  const blankBasis = voiceStatus(JSON.stringify({ source: { trained: true, basis: "  " } }));
  check("a blank basis reads as this channel", blankBasis.line === "Trained from this channel.", blankBasis);
  const untrained = voiceStatus(JSON.stringify({ source: { trained: false, reason: "No channel material read yet." } }));
  check("untrained says so, with the reason", untrained.status === "untrained" && untrained.line === "Not trained on this channel: a generic starting point. No channel material read yet.", untrained);
  const untrainedNoReason = voiceStatus(JSON.stringify({ source: { trained: false } }));
  check("untrained without a reason", untrainedNoReason.line === "Not trained on this channel: a generic starting point.", untrainedNoReason);
  const mock = voiceStatus(JSON.stringify({ summary: "INCOMPLETE - MOCK DATA DETECTED", source: { trained: true, basis: "x" } }));
  check("placeholder text beats a trained flag", mock.status === "placeholder", mock);
  check("other placeholder words", voiceStatus(JSON.stringify({ summary: "built from mock transcripts" })).status === "placeholder" && voiceStatus(JSON.stringify({ summary: "insufficient data to tell" })).status === "placeholder");
  check("no record before 27 Jul", voiceStatus(JSON.stringify({ summary: "Warm." })).status === "unrecorded");
  check("unreadable JSON is unrecorded, not a crash", voiceStatus("{not json").status === "unrecorded" && voiceStatus(null).status === "unrecorded");
  check("a trained flag must be true, not truthy", voiceStatus(JSON.stringify({ source: { trained: "yes" } })).status === "untrained");

  const f = profileFact({ id: "v1", label: "Default voice", isDefault: true, data: JSON.stringify({ summary: "  Quick.  ", source: { trained: true, basis: "b" }, _preview: "x" }), samples: JSON.stringify([{ id: 1 }, { id: 2 }]) });
  check("a profile's facts", f.summary === "Quick." && f.samples === 2 && f.status === "trained", f);
  // Since 2026-12-07 the writer is told the voice in plain words (lib/voice-brief.ts, its own eval), not the JSON.
  check("the text is what every script path tells: the description, without scratch or bookkeeping", f.text === "Quick.", f.text);
  check("bad samples JSON counts none", profileFact({ id: "v", label: "x", isDefault: false, data: "{}", samples: "nope" }).samples === 0);
}

// ── Parts in place ──────────────────────────────────────────────────────────
{
  const all = partsInPlace({ niche: "Marketing", voice: "trained", sections: [{ text: "Owners", placeholder: false }], questions: 2, facts: 1 });
  check("all four in place", eq(all, { about: true, voice: true, audience: true, memory: true }), all);
  const r = readiness(all);
  check("all in place reads so", r.line === "All 4 in place" && r.complete && r.missing.length === 0, r);
  check("a blank niche is missing", !partsInPlace({ niche: "   ", voice: "trained", sections: [], questions: 0, facts: 0 }).about);
  check("an unrecorded voice counts (can't be judged)", partsInPlace({ niche: "", voice: "unrecorded", sections: [], questions: 0, facts: 0 }).voice);
  check("an untrained voice is missing", !partsInPlace({ niche: "", voice: "untrained", sections: [], questions: 0, facts: 0 }).voice);
  check("a placeholder voice is missing", !partsInPlace({ niche: "", voice: "placeholder", sections: [], questions: 0, facts: 0 }).voice);
  check("no voice profile is missing", !partsInPlace({ niche: "", voice: null, sections: [], questions: 0, facts: 0 }).voice);
  check("audience needs a question", !partsInPlace({ niche: "", voice: null, sections: [{ text: "Owners", placeholder: false }], questions: 0, facts: 0 }).audience);
  check("audience needs a section that isn't the placeholder", !partsInPlace({ niche: "", voice: null, sections: [{ text: "Generic", placeholder: true }], questions: 3, facts: 0 }).audience);
  check("a blank section doesn't count", !partsInPlace({ niche: "", voice: null, sections: [{ text: "  ", placeholder: false }], questions: 3, facts: 0 }).audience);
  check("one real section is enough", partsInPlace({ niche: "", voice: null, sections: [{ text: "Generic", placeholder: true }, { text: "Owners", placeholder: false }], questions: 1, facts: 0 }).audience);
  check("memory needs a fact", !partsInPlace({ niche: "", voice: null, sections: [], questions: 0, facts: 0 }).memory && partsInPlace({ niche: "", voice: null, sections: [], questions: 0, facts: 1 }).memory);
  const two = readiness({ about: true, voice: false, audience: true, memory: false });
  check("two of four, missing in the list's order", two.line === "2 of 4 in place" && !two.complete && eq(two.missing.map((m) => m.key), ["voice", "memory"]), two);
  check("four parts, in order", eq(PARTS.map((p) => p.key), ["about", "voice", "audience", "memory"]));
  check("a missing part links to its group", partHref("ch1", "voice") === "/channels/ch1#voice" && partHref("ch1", "about") === "/channels/ch1#about");
}

// ── Groups and old addresses ────────────────────────────────────────────────
{
  check("seven groups, in order", eq(CHANNEL_GROUPS.map((g) => g.key), ["about", "voice", "audience", "memory", "defaults", "thumbnails", "subs"]));
  check("only suggestions need an admin", eq(CHANNEL_GROUPS.filter((g) => g.admin).map((g) => g.key), ["subs"]));
  check("anchors open their group", groupForHash("#voice") === "voice" && groupForHash("#suggestions") === "subs" && groupForHash("#defaults") === "defaults");
  check("a group's key works too", groupForHash("#subs") === "subs");
  check("the old tabs' names open their group", groupForHash("#memory") === "memory" && groupForHash("#settings") === "about" && groupForHash("#submissions") === "subs" && groupForHash("#templates") === "defaults");
  check("case and spaces are forgiven", groupForHash("#Voice ") === "voice");
  check("nothing, or an unknown anchor, opens nothing", groupForHash("") === null && groupForHash("#") === null && groupForHash("#nope") === null);
}

// ── Reading rows ────────────────────────────────────────────────────────────
const channel = {
  name: "Small Business Minute", presentationStyle: "faceless", nicheDescription: "Marketing for small businesses.", differentiation: "One thing to do today.",
  defaultTemplateId: "t1", defaultLanguage: "en", defaultModel: null, voiceId: null,
  thumbnailConfig: JSON.stringify({ palette: "#E5482F", typography: "", facePosition: "", logoUrl: "", styleNotes: "", other: "kept" }), limitThumbnailsPerMonth: 0,
  submissionsOpen: true, submitSlug: "small-biz",
};
const audience = {
  demographics: JSON.stringify({ summary: "Owners of businesses with 1 to 10 people.", placeholder: false }),
  psychographics: JSON.stringify({ summary: "Generic text.", placeholder: true }),
  onlineBehavior: "{}",
  offlineBehavior: "not json",
  keyQuestions: JSON.stringify(["Which network?", " ", 42, "How often?"]),
};
const memory = [{ id: "m1", body: "Use UK spelling." }, { id: "m2", body: "Name a free tool too." }];
const saved = savedDraft({ channel, defaultProfileId: "v1", audience, memory });
{
  check("the saved draft", saved.name === "Small Business Minute" && saved.style === "faceless" && saved.apart === "One thing to do today." && saved.voiceProfileId === "v1" && saved.template === "t1" && saved.lang === "en" && saved.model === "" && saved.narration === "", saved);
  check("sections and their placeholder flags", saved.sections.demographics.startsWith("Owners") && !saved.placeholders.demographics && saved.placeholders.psychographics && saved.sections.onlineBehavior === "" && saved.sections.offlineBehavior === "", saved.sections);
  check("questions: strings only, blanks dropped", eq(saved.questions, ["Which network?", "How often?"]), saved.questions);
  check("facts keep their ids", eq(saved.facts.map((f) => [f.id, f.body]), [["m1", "Use UK spelling."], ["m2", "Name a free tool too."]]));
  check("thumbnail fields; a limit of 0 is no limit", saved.thumb.palette === "#E5482F" && saved.thumb.limit === "", saved.thumb);
  check("a real limit reads back", thumbOf("{}", 12).limit === "12" && thumbOf(null, null).limit === "");
  check("suggestions", saved.subsOpen && saved.slug === "small-biz");
  const bare = savedDraft({ channel: { ...channel, presentationStyle: null, nicheDescription: null, differentiation: null, submitSlug: null, defaultLanguage: "" }, defaultProfileId: null, audience: null, memory: [] });
  check("a bare channel reads as blanks, English, no voice", bare.style === "" && bare.niche === "" && bare.apart === "" && bare.slug === "" && bare.lang === "en" && bare.voiceProfileId === "" && bare.questions.length === 0, bare);
  check("sectionOf on junk", eq(sectionOf("[1,2]"), { text: "", placeholder: false }) && eq(sectionOf(null), { text: "", placeholder: false }));
  check("questionsOf trims", eq(questionsOf(JSON.stringify(["  a  ", "b"])), ["a", "b"]));

  // Older shapes: fields instead of a summary (the demo seed, early channels), and the setup's generic text unflagged.
  const fields = sectionOf(JSON.stringify({ ageRange: "26–40", role: "knowledge worker", platforms: ["YouTube", "Substack"], empty: "" }), "demographics");
  check("fields read as plain words", fields.text === "age range: 26–40; role: knowledge worker; platforms: YouTube, Substack" && !fields.placeholder, fields);
  check("a summary wins over other fields", sectionOf(JSON.stringify({ summary: "Owners.", ageRange: "30s" })).text === "Owners.");
  check("the flag isn't read as words", sectionOf(JSON.stringify({ placeholder: true })).text === "" && sectionOf(JSON.stringify({ placeholder: true })).placeholder);
  check("a bare JSON string is its text", sectionOf(JSON.stringify("Owners of small shops.")).text === "Owners of small shops.");
  check("the setup's sentence without the flag is a placeholder", sectionOf(JSON.stringify({ summary: "Adults interested in cooking." }), "demographics").placeholder && sectionOf(JSON.stringify({ summary: "Curious, growth-oriented, time-poor." }), "psychographics").placeholder);
  check("…but only for its own section", !sectionOf(JSON.stringify({ summary: "Curious, growth-oriented, time-poor." }), "demographics").placeholder);
  const seeded = savedDraft({ channel, defaultProfileId: null, audience: { ...audience, demographics: JSON.stringify({ ageRange: "26–40" }), psychographics: JSON.stringify({ summary: "Curious, growth-oriented, time-poor." }) }, memory: [] });
  check("savedDraft reads both shapes", seeded.sections.demographics === "age range: 26–40" && !seeded.placeholders.demographics && seeded.placeholders.psychographics, seeded);
  const starter = ["What's the most efficient way to do this?", "Whose advice should I actually trust?", "Where do experts disagree, and why?", "What do beginners get wrong about this?", "How will this look in 3 years?"];
  check("the five starter questions count as none", ownQuestions(starter) === 0 && ownQuestions(starter.slice(0, 2)) === 0);
  check("one question of its own and they all count", ownQuestions([...starter, "Which network first?"]) === 6 && ownQuestions([" a ", ""]) === 1 && ownQuestions([]) === 0);
}

const facts = {
  channelId: "ch1",
  profiles: [
    profileFact({ id: "v1", label: "Default voice", isDefault: true, data: JSON.stringify({ summary: "Quick and practical.", source: { trained: false, reason: "No channel material read yet." } }), samples: "[]" }),
    profileFact({ id: "v2", label: "Borrowed", isDefault: false, data: JSON.stringify({ summary: "Calm.", source: { trained: true, basis: "titles of @other" } }), samples: "[]" }),
  ],
  templates: [{ id: "t1", name: "Listicle", kind: "builtin" }, { id: "t2", name: "Story", kind: "custom" }],
  linked: { id: "UC1", handle: "@smallbizminute" },
  modelInherited: "Workspace default (Claude Sonnet)",
  publicBase: "https://app.example.test",
  newSuggestions: 4,
};

// ── The groups' lines ───────────────────────────────────────────────────────
{
  const cards = Object.fromEntries(groupCards(saved, facts).map((c) => [c.key, c]));
  check("about line: niche and handle", cards.about.summary === "Marketing for small businesses. · @smallbizminute" && cards.about.chip?.text === "In place", cards.about);
  check("voice line names the profile and what built it", cards.voice.summary === "“Default voice”: Not trained on this channel: a generic starting point. No channel material read yet." && cards.voice.chip?.text === "Missing", cards.voice);
  check("audience line", cards.audience.summary === "Owners of businesses with 1 to 10 people. · 2 questions" && cards.audience.chip?.text === "In place", cards.audience);
  check("memory line", cards.memory.summary === "2 facts every script keeps to" && cards.memory.chip?.text === "In place");
  check("defaults line, no chip", cards.defaults.summary === "Listicle template · English · the workspace's model · the default narration voice" && cards.defaults.chip === null, cards.defaults);
  check("thumbnails line, no chip", cards.thumbnails.summary === "1 style note set · no monthly limit" && cards.thumbnails.chip === null, cards.thumbnails);
  check("suggestions line, On", cards.subs.summary === "Open at /submit/small-biz · 4 new" && cards.subs.chip?.text === "On", cards.subs);
  const off = Object.fromEntries(groupCards({ ...saved, subsOpen: false, facts: [], niche: "", thumb: { ...saved.thumb, palette: "", limit: "20" } }, { ...facts, linked: null }).map((c) => [c.key, c]));
  check("closed suggestions", off.subs.summary.startsWith("Closed") && off.subs.chip?.text === "Off" && off.subs.chip.tone === "mute", off.subs);
  check("nothing about it, not linked", off.about.summary === "Nothing written about what it covers · not linked to YouTube" && off.about.chip?.text === "Missing", off.about);
  check("no memory", off.memory.summary === "Nothing remembered yet" && off.memory.chip?.text === "Missing");
  check("a limit and no style", off.thumbnails.summary === "No thumbnail style set · at most 20 a month", off.thumbnails);
  const sw = Object.fromEntries(groupCards({ ...saved, voiceProfileId: "v2" }, facts).map((c) => [c.key, c]));
  check("choosing a trained voice puts it in place", sw.voice.chip?.text === "In place" && sw.voice.summary.startsWith("“Borrowed”"));
  const none = Object.fromEntries(groupCards({ ...saved, voiceProfileId: "" }, { ...facts, profiles: [] }).map((c) => [c.key, c]));
  check("no voice profile", none.voice.summary === "No voice profile yet" && none.voice.chip?.text === "Missing");
  check("an unknown template reads as Flexible", groupCards({ ...saved, template: "gone" }, facts).find((c) => c.key === "defaults")!.summary.startsWith("Flexible template"));
  check("draftParts agrees with the chips", eq(draftParts(saved, facts), { about: true, voice: false, audience: true, memory: true }));
  const starterQs = ["What's the most efficient way to do this?", "Whose advice should I actually trust?"];
  check("starter questions leave the audience missing", !draftParts({ ...saved, questions: starterQs }, facts).audience);
  check("the setup's sentence typed back is still a placeholder", !draftParts({ ...saved, sections: { demographics: "Adults interested in cooking.", psychographics: "", onlineBehavior: "", offlineBehavior: "" }, placeholders: { demographics: false, psychographics: false, onlineBehavior: false, offlineBehavior: false } }, facts).audience);
}

// ── What changed ────────────────────────────────────────────────────────────
{
  check("nothing changed", channelChanges(saved, clone(saved)).length === 0);
  check("spaces at the ends aren't a change", channelChanges(saved, { ...clone(saved), name: " Small Business Minute  ", niche: saved.niche + " " }).length === 0);
  const d = clone(saved);
  d.name = "SBM"; d.style = "business"; d.apart = "Ten minutes."; d.voiceProfileId = "v2";
  d.sections.psychographics = "Short on time."; d.questions = ["Which network?", "How often?", "Do I need a website?"];
  d.facts = [d.facts[1], { key: "n1", id: null, body: "Never say 'hack'." }];
  d.template = "t2"; d.lang = "fr"; d.model = "gemini-pro"; d.narration = "21m00Tcm4TlvDq8ikWAM";
  d.thumb.typography = "Bold"; d.thumb.limit = "30"; d.subsOpen = false; d.slug = "sbm";
  const ch = channelChanges(saved, d);
  check("every change is named, in group order", eq(ch.map((c) => c.text), [
    "Name", "Style", "What sets it apart", "The voice scripts use", "What they want and worry about", "Questions they ask",
    "1 fact to remember", "1 fact to forget", "Template", "Language", "Model", "Narration voice", "Lettering", "Most thumbnails a month",
    "Not taking suggestions", "The form's address",
  ]), ch.map((c) => c.text));
  check("removed and added facts", removedFacts(saved, d).map((f) => f.id).join() === "m1" && addedFacts(d).length === 1);
  check("a limit of 0 and blank are the same", channelChanges({ ...saved, thumb: { ...saved.thumb, limit: "" } }, { ...clone(saved), thumb: { ...saved.thumb, limit: "0" } }).length === 0);
  check("the slug's case isn't a change", channelChanges(saved, { ...clone(saved), slug: "Small-Biz" }).length === 0);
  check("a blank question isn't a change", channelChanges(saved, { ...clone(saved), questions: [...saved.questions, "  "] }).length === 0);
  check("reordering questions is a change (the first five are told)", channelChanges(saved, { ...clone(saved), questions: [...saved.questions].reverse() }).length === 1);
  check("save line", saveLine(0) === "Everything is saved" && saveLine(1) === "1 unsaved change" && saveLine(3) === "3 unsaved changes");
}

// ── What Save refuses ───────────────────────────────────────────────────────
{
  check("the saved state can be saved", draftProblems(saved, clone(saved)).length === 0);
  const p = (patch: Partial<typeof saved>) => draftProblems(saved, { ...clone(saved), ...patch });
  check("a name needs two letters", p({ name: " A " })[0]?.group === "about");
  check("a name too long", p({ name: "x".repeat(LIMITS.name + 1) })[0]?.group === "about");
  check("what sets it apart can't be emptied", p({ apart: "  " })[0]?.text === APART_PROBLEM);
  check("a long niche", p({ niche: "x".repeat(LIMITS.niche + 1) })[0]?.group === "about");
  check("a long 'sets it apart'", p({ apart: "x".repeat(LIMITS.apart + 1) })[0]?.text.startsWith(`Keep "What sets it apart" under`) && p({ apart: "x".repeat(LIMITS.apart) }).length === 0);
  check("a style that isn't a choice", p({ style: "x".repeat(41) })[0]?.group === "about");
  check("a long section", p({ sections: { ...saved.sections, demographics: "x".repeat(LIMITS.section + 1) } })[0]?.group === "audience");
  check("too many questions", p({ questions: Array.from({ length: LIMITS.questions + 1 }, (_, i) => `Q${i}`) })[0]?.group === "audience");
  check("a long question", p({ questions: ["x".repeat(LIMITS.question + 1)] })[0]?.group === "audience");
  check("an empty new fact", p({ facts: [{ key: "n", id: null, body: "  " }] })[0]?.group === "memory");
  check("a long new fact", p({ facts: [{ key: "n", id: null, body: "x".repeat(LIMITS.fact + 1) }] })[0]?.group === "memory");
  check("a pasted voice name, not an id", p({ narration: "Rachel from ElevenLabs" })[0]?.text === VOICE_ID_PROBLEM);
  check("a real voice id", p({ narration: "21m00Tcm4TlvDq8ikWAM" }).length === 0);
  check("a language not offered", p({ lang: "xx" })[0]?.group === "defaults");
  check("a logo that isn't an address", p({ thumb: { ...saved.thumb, logoUrl: "logo.png" } })[0]?.group === "thumbnails");
  check("an address with a space", p({ thumb: { ...saved.thumb, logoUrl: "https://x.test/a b.png" } })[0]?.group === "thumbnails");
  check("a limit that isn't whole", p({ thumb: { ...saved.thumb, limit: "2.5" } })[0]?.group === "thumbnails" && p({ thumb: { ...saved.thumb, limit: "-1" } })[0]?.group === "thumbnails" && p({ thumb: { ...saved.thumb, limit: "lots" } })[0]?.group === "thumbnails");
  check("a limit of 0 is fine", p({ thumb: { ...saved.thumb, limit: "0" } }).length === 0);
  check("long style notes", p({ thumb: { ...saved.thumb, styleNotes: "x".repeat(LIMITS.styleNotes + 1) } })[0]?.group === "thumbnails");
  check("a bad address", p({ slug: "-bad-" })[0]?.group === "subs" && p({ slug: "ab" })[0]?.group === "subs");
  check("an address shaped like an id", p({ slug: "c" + "a".repeat(24) })[0]?.text.includes("record id"));
  check("an unchanged old address isn't checked", draftProblems({ ...saved, slug: "-old-" }, { ...clone(saved), slug: "-old-" }).length === 0);
  check("problems come in group order", eq(p({ apart: "", narration: "bad name" }).map((x) => x.group), ["about", "defaults"]));
}

// ── The payload, and the server reading it back ─────────────────────────────
{
  check("nothing changed: nothing sent", eq(savePayload(saved, clone(saved)), {}));
  const d = clone(saved);
  d.niche = "  New niche.  "; d.voiceProfileId = "v2"; d.sections.onlineBehavior = " Phones, evenings. "; d.facts = [d.facts[0], { key: "n", id: null, body: " Keep it short. " }];
  d.narration = " 21m00Tcm4TlvDq8ikWAM "; d.thumb.limit = "0"; d.thumb.palette = "red"; d.slug = "SBM-Daily";
  const pl = savePayload(saved, d);
  check("only what changed, field by field, trimmed", eq(pl, {
    about: { niche: "New niche." },
    voice: { profileId: "v2" },
    audience: { sections: { onlineBehavior: "Phones, evenings." } },
    memory: { add: ["Keep it short."], remove: ["m2"] },
    defaults: { narration: "21m00Tcm4TlvDq8ikWAM" },
    thumbnails: { palette: "red" },
    subs: { slug: "sbm-daily" },
  }), pl);
  check("groups in the payload", eq(saveGroups(pl), ["about", "voice", "audience", "memory", "defaults", "thumbnails", "subs"]));
  check("an editor can't send suggestions", eq(refusedFor(pl, false), ["subs"]) && refusedFor(pl, true).length === 0 && refusedFor({ about: { name: "x" } }, false).length === 0);
  const back = parseChannelSave(JSON.stringify(pl));
  check("the server reads the same payload back", back.ok && eq(back.save, pl), back);
  check("a limit going to none is sent as null", eq(savePayload({ ...saved, thumb: { ...saved.thumb, limit: "12" } }, clone(saved)).thumbnails, { limit: null }));
  check("questions are sent cleaned", eq(savePayload(saved, { ...clone(saved), questions: [" A ", "", "B"] }).audience, { questions: ["A", "B"] }));
  check("clearing the voice choice sends nothing", savePayload(saved, { ...clone(saved), voiceProfileId: "" }).voice === undefined);
  check("turning suggestions off", eq(savePayload(saved, { ...clone(saved), subsOpen: false }).subs, { open: false }));

  const bad = (raw: unknown) => parseChannelSave(typeof raw === "string" ? raw : JSON.stringify(raw));
  check("not JSON", !bad("{").ok);
  check("not an object", !bad([1]).ok && !bad("null").ok);
  check("an empty object saves nothing", (() => { const r = bad({}); return r.ok && eq(r.save, {}); })());
  check("unknown keys are dropped", (() => { const r = bad({ about: { name: "Fine name", accent: "#fff" }, admin: true }); return r.ok && eq(r.save, { about: { name: "Fine name" } }); })());
  check("the server refuses an empty 'sets it apart'", (() => { const r = bad({ about: { apart: "   " } }); return !r.ok && r.error === APART_PROBLEM && r.group === "about"; })());
  check("a wrong type in about", !bad({ about: { name: 3 } }).ok);
  check("the server refuses a long 'sets it apart'", !bad({ about: { apart: "x".repeat(LIMITS.apart + 1) } }).ok && bad({ about: { apart: "x".repeat(LIMITS.apart) } }).ok);
  check("a voice without an id", !bad({ voice: {} }).ok && !bad({ voice: { profileId: "" } }).ok);
  check("sections must be text", !bad({ audience: { sections: { demographics: 1 } } }).ok);
  check("questions must be a list of text", !bad({ audience: { questions: "a" } }).ok && !bad({ audience: { questions: [1] } }).ok);
  check("the server applies the question limit", !bad({ audience: { questions: Array.from({ length: 31 }, (_, i) => `q${i}`) } }).ok);
  check("memory needs both lists", !bad({ memory: { add: [] } }).ok && !bad({ memory: { add: [1], remove: [] } }).ok);
  check("an empty fact is refused", !bad({ memory: { add: [" "], remove: [] } }).ok);
  check("a flood of facts is refused", !bad({ memory: { add: Array.from({ length: 101 }, () => "x"), remove: [] } }).ok);
  check("nothing to add or remove sends no memory", (() => { const r = bad({ memory: { add: [], remove: [] } }); return r.ok && r.save.memory === undefined; })());
  check("the server checks the voice id", (() => { const r = bad({ defaults: { narration: "Rachel" } }); return !r.ok && r.group === "defaults"; })());
  check("the server checks the language", !bad({ defaults: { lang: "klingon" } }).ok);
  check("a blank narration clears it", (() => { const r = bad({ defaults: { narration: "" } }); return r.ok && r.save.defaults?.narration === ""; })());
  check("a limit must be whole and above 0, or null", !bad({ thumbnails: { limit: 0 } }).ok && !bad({ thumbnails: { limit: 2.5 } }).ok && !bad({ thumbnails: { limit: "3" } }).ok && bad({ thumbnails: { limit: null } }).ok && bad({ thumbnails: { limit: 3 } }).ok);
  check("the server checks the logo address", !bad({ thumbnails: { logoUrl: "ftp://x" } }).ok);
  check("suggestions: open must be true or false", !bad({ subs: { open: "yes" } }).ok);
  check("suggestions: the server checks the address, lower-cased", (() => { const r = bad({ subs: { slug: "Good-Name" } }); return r.ok && r.save.subs?.slug === "good-name"; })() && !bad({ subs: { slug: "-x-" } }).ok);
  check("a blank address clears it", (() => { const r = bad({ subs: { slug: "" } }); return r.ok && r.save.subs?.slug === ""; })());
}

// ── What the script writer is told ──────────────────────────────────────────
{
  const b = writerBrief(saved, facts);
  const expected = P.systemForOutline({
    channelName: "Small Business Minute", niche: "Marketing for small businesses.", differentiation: "One thing to do today.",
    audienceKQ: ["Which network?", "How often?"], voice: facts.profiles[0].text, template: "Listicle", memory: ["Use UK spelling.", "Name a free tool too."],
  });
  check("word for word the outline prompt", b.text === expected, b.text);
  check("the prompt carries the memory", b.text.includes("Channel Memory") && b.text.includes("- Use UK spelling."));
  check("its size", b.words === expected.split(/\s+/).filter(Boolean).length && b.sizeLine.startsWith(`About ${b.words} words`));
  check("an untrained voice is named as not told", b.notTold.some((n) => n.startsWith("A trained voice: “Default voice” is an untrained starting point")), b.notTold);
  check("nothing else is missing", b.notTold.length === 1, b.notTold);
  const typed = writerBrief({ ...clone(saved), name: "  New Name ", niche: " Cooking. ", template: "t2" }, facts);
  check("it follows the draft, trimmed as it will be saved", typed.text.startsWith(`You are the head writer for the YouTube channel "New Name".\nNiche: Cooking.`) && typed.text.includes("Template / structure: Story"), typed.text.slice(0, 200));
  const empty = writerBrief({ ...clone(saved), niche: "", apart: "", questions: [], facts: [], voiceProfileId: "" }, { ...facts, profiles: [] });
  check("everything missing is listed", eq(empty.notTold, ["What the channel is about", "What sets it apart", "Any question viewers ask", "A voice: the channel has no voice profile", "Anything to remember"]), empty.notTold);
  check("no memory: no memory block", !empty.text.includes("Channel Memory"));
  const many = writerBrief({ ...clone(saved), questions: ["a", "b", "c", "d", "e", "f", "g"], voiceProfileId: "v2" }, { ...facts, profiles: [facts.profiles[0], { ...facts.profiles[1], text: "x".repeat(700) }] });
  check("only five questions are told, and it says so", many.cutShort.includes("Only the first five questions are told; 7 are listed.") && many.text.includes("a · b · c · d · e") && !many.text.includes("· f"), many.cutShort);
  check("a long voice with no sentence end is cut at a word, marked, and it says so", many.cutShort.some((c) => c.includes("within 600 characters") && c.includes("700 long")) && many.text.includes(`${"x".repeat(599)}…`) && !many.text.includes("x".repeat(600)), many.cutShort);
  const sentences = Array.from({ length: 40 }, (_, i) => `Sentence ${i + 1} is here.`).join(" ");
  const long = writerBrief({ ...clone(saved), voiceProfileId: "v2" }, { ...facts, profiles: [facts.profiles[0], { ...facts.profiles[1], text: sentences }] });
  const told = long.text.split("Voice profile (truncated): ")[1]?.split("\nTemplate / structure:")[0] ?? "";
  check("a long voice ends at the last whole sentence within 600", told.length <= 600 && told.length > 500 && told.endsWith(" is here.") && sentences.startsWith(told) && long.cutShort.some((c) => c.includes(`${sentences.length} long`)), { len: told.length, end: told.slice(-30) });
  check("a trained voice isn't listed as missing", !many.notTold.some((n) => n.includes("voice")), many.notTold);
  const sq = writerBrief({ ...clone(saved), questions: ["What's the most efficient way to do this?", "Whose advice should I actually trust?"] }, facts);
  check("starter questions are named as not the channel's own", sq.notTold.some((n) => n.startsWith("This channel's own viewer questions")) && !sq.notTold.includes("Any question viewers ask"), sq.notTold);
  const ph = writerBrief(saved, { ...facts, profiles: [{ ...facts.profiles[0], status: "placeholder" as const }] });
  check("a placeholder voice is named", ph.notTold.some((n) => n.includes("built from placeholder data")), ph.notTold);
}

// ── Small helpers ───────────────────────────────────────────────────────────
{
  check("cut at a word", cut("Marketing for small businesses, one idea a minute", 30) === "Marketing for small…", cut("Marketing for small businesses, one idea a minute", 30));
  check("cut leaves short text alone and folds spaces", cut("  a   b ", 10) === "a b");
  check("cut with no space to cut at", cut("x".repeat(40), 10) === "x".repeat(9) + "…");
  check("normLimit", normLimit("") === null && normLimit("0") === null && normLimit("12") === 12 && normLimit("1.5") === null && normLimit(" 7 ") === 7);
  check("language names", langName("en") === "English" && langName("fr") === "French");
  check("style labels", styleLabel("faceless").startsWith("Faceless") && styleLabel(null) === "No style set" && styleLabel("vlog") === "vlog");
  check("the list's line: handle first", channelLine({ linkedYoutubeHandle: "@sbm", presentationStyle: "faceless", defaultLanguage: "en" }) === "@sbm · English");
  check("the list's line: style when not linked", channelLine({ linkedYoutubeHandle: null, presentationStyle: "faceless", defaultLanguage: "de" }) === "Faceless · German");
  check("the list's line: neither", channelLine({ linkedYoutubeHandle: "  ", presentationStyle: null, defaultLanguage: "" }) === "Not linked to YouTube · English");
}

// ── The channel in use (2026-12-07) ─────────────────────────────────────────
{
  const draft = { id: "d", differentiation: null };
  const a = { id: "a", differentiation: "Short, practical answers." };
  const b = { id: "b", differentiation: "" };
  check("in use: the one picked", S.pickActiveChannel([draft, a, b], "b")?.id === "b");
  check("in use: nobody picked → the oldest finished, never an unfinished one before it", S.pickActiveChannel([draft, a, b], null)?.id === "a" && S.pickActiveChannel([draft, a, b], undefined)?.id === "a");
  check("in use: an unfinished one picked → the oldest finished instead", S.pickActiveChannel([draft, a], "d")?.id === "a");
  check("in use: a channel that's gone → the oldest finished", S.pickActiveChannel([a, b], "gone")?.id === "a");
  check("in use: only unfinished channels → none", S.pickActiveChannel([draft], null) === null && S.pickActiveChannel([draft], "d") === null);
  check("in use: no channels → none", S.pickActiveChannel([], "a") === null);
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
