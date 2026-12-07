/**
 * Channels (2026-12-07, the owner's "Build Channels", from the "Channels" and "One channel" mock-ups). Pure: the
 * list page, the channel page and its Save all read their rules from here, and scripts/channel-summary-eval.mts
 * checks them.
 *
 * - The LIST (/channels) shows each finished channel with how many of its four parts are in place — what it is
 *   about, its voice, its audience, its memory — and links to the ones that are missing. Unfinished channels (a
 *   wizard left half-way: no "what sets it apart" yet, lib/channel-drafts.ts) are folded at the foot.
 * - ONE CHANNEL (/channels/[id]) is seven groups with ONE Save, like Brand: About the channel, Voice, Audience,
 *   Memory, Scripts start from, Thumbnails, Suggestions from viewers. Beside them, word for word, what the script
 *   writer is told (systemForOutline, the same function the script run calls).
 *
 * Four parts, not five as the mock-up drew: "Scripts start from" always has a value (the workspace's model,
 * English, the Flexible template, the default narration voice), so nothing there can be missing.
 */
import { systemForOutline } from "@/lib/canvas/prompts";
import { slugProblem } from "@/lib/submit-slug";
import { looksLikeVoiceId } from "@/lib/voice-id";
import { areBaselineQuestions, isAudienceBaseline } from "@/lib/audience-baseline";
import { NO_VOICE, VOICE_CHARS, voiceForWriter } from "@/lib/voice-brief";

// ── Vocabulary ────────────────────────────────────────────────────────────────

export const CHANNEL_LANGS = [
  "en", "es", "fr", "de", "it", "pt", "nl", "sv", "da", "fi", "no", "pl", "cs", "ro", "tr", "el", "ru", "uk", "ar", "hi", "bn", "ja", "ko", "zh", "th", "vi", "id", "ms",
] as const;

/** A language code's English name ("en" → "English"); the code itself when the runtime can't name it. */
export function langName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** presentationStyle's values, in the words the page uses. */
export const STYLES: { value: string; label: string }[] = [
  { value: "personality", label: "On camera: a person viewers get to know" },
  { value: "faceless", label: "Faceless: voice-over and visuals" },
  { value: "business", label: "A business or brand" },
];
export function styleLabel(v: string | null | undefined): string {
  if (!v) return "No style set";
  return STYLES.find((s) => s.value === v)?.label ?? v;
}

export type GroupKey = "about" | "voice" | "audience" | "memory" | "defaults" | "thumbnails" | "subs";
export type PartKey = "about" | "voice" | "audience" | "memory";

export const CHANNEL_GROUPS: { key: GroupKey; title: string; anchor: string; admin: boolean }[] = [
  { key: "about", title: "About the channel", anchor: "about", admin: false },
  { key: "voice", title: "Voice", anchor: "voice", admin: false },
  { key: "audience", title: "Audience", anchor: "audience", admin: false },
  { key: "memory", title: "Memory", anchor: "memory", admin: false },
  { key: "defaults", title: "Scripts start from", anchor: "defaults", admin: false },
  { key: "thumbnails", title: "Thumbnails", anchor: "thumbnails", admin: false },
  // The public form is a door to the internet: an admin's (E-SET-08).
  { key: "subs", title: "Suggestions from viewers", anchor: "suggestions", admin: true },
];
export const groupDef = (g: GroupKey) => CHANNEL_GROUPS.find((x) => x.key === g)!;

/** The four parts a channel's scripts draw on, in the order the list shows them. */
export const PARTS: { key: PartKey; label: string }[] = [
  { key: "about", label: "What it is about" },
  { key: "voice", label: "Voice" },
  { key: "audience", label: "Audience" },
  { key: "memory", label: "Memory" },
];

/**
 * An address's #anchor → the group it opens. The page replaced seven tabs; their pages redirect here with their
 * own name as the anchor (/channels/x/memory → #memory, /settings → #settings), so an old link lands on its group.
 */
const HASH_ALIASES: Record<string, GroupKey> = { settings: "about", details: "about", submissions: "subs", templates: "defaults", thumbnail: "thumbnails" };
export function groupForHash(hash: string): GroupKey | null {
  const h = hash.replace(/^#/, "").trim().toLowerCase();
  if (!h) return null;
  return CHANNEL_GROUPS.find((g) => g.anchor === h || g.key === h)?.key ?? HASH_ALIASES[h] ?? null;
}

export const AUDIENCE_SECTIONS = ["demographics", "psychographics", "onlineBehavior", "offlineBehavior"] as const;
export type SectionKey = (typeof AUDIENCE_SECTIONS)[number];
export const SECTION_LABEL: Record<SectionKey, string> = {
  demographics: "Who they are",
  psychographics: "What they want and worry about",
  onlineBehavior: "How they spend time online",
  offlineBehavior: "Their life offline",
};

export const LIMITS = {
  name: 120, niche: 2000, apart: 1000, section: 4000, question: 300, questions: 30, fact: 600, facts: 100,
  short: 300, styleNotes: 1500, thumbLimit: 10000,
} as const;

// ── A voice profile, as the page shows it ────────────────────────────────────

export type VoiceStatus = "trained" | "untrained" | "placeholder" | "unrecorded";
type VoiceData = { summary?: unknown; borrowedFrom?: unknown; source?: { trained?: unknown; basis?: unknown; videos?: unknown; reason?: unknown } };

/** A profile the AI wrote from placeholder data says so in its own text (tracker #24). */
const PLACEHOLDER_VOICE = /mock (data|transcripts)|INCOMPLETE\s*-\s*MOCK|INSUFFICIENT DATA/i;

/** What built a voice profile, in one line — the voice page's rule (an untrained profile never passes for a learned one). */
export function voiceStatus(raw: string | null | undefined): { status: VoiceStatus; line: string } {
  const d = parse<VoiceData>(raw, {});
  const summary = typeof d.summary === "string" ? d.summary : "";
  if (PLACEHOLDER_VOICE.test(summary)) return { status: "placeholder", line: "Built from placeholder data: the AI says so in its own summary." };
  const src = d.source && typeof d.source === "object" ? d.source : null;
  if (!src) return { status: "unrecorded", line: "No record of what built it: profiles only started recording that on 27 Jul 2026." };
  if (src.trained === true) {
    const basis = typeof src.basis === "string" && src.basis.trim() ? src.basis.trim() : "this channel";
    const videos = typeof src.videos === "number" && src.videos > 0 ? ` across ${src.videos} videos` : "";
    return { status: "trained", line: `Trained from ${basis}${videos}.` };
  }
  const reason = typeof src.reason === "string" && src.reason.trim() ? ` ${src.reason.trim()}` : "";
  return { status: "untrained", line: `Not trained on this channel: a generic starting point.${reason}` };
}

export type ProfileFact = {
  id: string;
  label: string;
  isDefault: boolean;
  status: VoiceStatus;
  line: string;
  /** The profile's own description of the voice, shown as written. */
  summary: string;
  /** The voice as every script path tells it, before a step's cut: lib/voice-brief.ts `voiceForWriter`. */
  text: string;
  samples: number;
};

export function profileFact(p: { id: string; label: string; isDefault: boolean; data: string; samples: string }): ProfileFact {
  const d = parse<VoiceData>(p.data, {});
  const { status, line } = voiceStatus(p.data);
  return {
    id: p.id, label: p.label, isDefault: p.isDefault, status, line,
    summary: typeof d.summary === "string" ? d.summary.trim() : "",
    text: voiceForWriter(p.data),
    samples: parse<unknown[]>(p.samples, []).length,
  };
}

// ── The draft the page edits ─────────────────────────────────────────────────

export type FactDraft = { key: string; id: string | null; body: string };
export type ThumbDraft = { palette: string; typography: string; facePosition: string; logoUrl: string; styleNotes: string; limit: string };
export const THUMB_FIELDS = ["palette", "typography", "facePosition", "logoUrl", "styleNotes"] as const;
export type ThumbField = (typeof THUMB_FIELDS)[number];
export const THUMB_LABEL: Record<ThumbField | "limit", string> = {
  palette: "Colours", typography: "Lettering", facePosition: "Face and framing", logoUrl: "Logo address", styleNotes: "Other style notes", limit: "Most thumbnails a month",
};

export type ChannelDraft = {
  name: string;
  style: string;
  niche: string;
  apart: string;
  /** The profile scripts use (the channel's default); "" when it has none. */
  voiceProfileId: string;
  sections: Record<SectionKey, string>;
  /** Sections still holding the onboarding's generic text. A section that is edited stops being one. */
  placeholders: Record<SectionKey, boolean>;
  questions: string[];
  facts: FactDraft[];
  template: string;
  lang: string;
  model: string;
  narration: string;
  thumb: ThumbDraft;
  subsOpen: boolean;
  slug: string;
};

export type ChannelRow = {
  name: string;
  presentationStyle: string | null;
  nicheDescription: string | null;
  differentiation: string | null;
  defaultTemplateId: string | null;
  defaultLanguage: string;
  defaultModel: string | null;
  voiceId: string | null;
  thumbnailConfig: string | null;
  limitThumbnailsPerMonth: number | null;
  submissionsOpen: boolean;
  submitSlug: string | null;
};
export type AudienceRow = Record<SectionKey | "keyQuestions", string>;

/**
 * A section's stored JSON → its text and whether it is still the generic placeholder. Rows are `{summary}` since
 * the wizard and the audience page wrote them so; older ones (the demo seed, early channels) hold fields instead —
 * `{ageRange, role}` — shown here as plain words ("age range: 26–40; role: knowledge worker"), and written back as
 * `{summary}` only if someone edits that section. The setup's generic sentences count as a placeholder with or
 * without the flag (older rows lack it: lib/audience-baseline.ts).
 */
export function sectionOf(raw: string | null | undefined, key?: SectionKey): { text: string; placeholder: boolean } {
  const v = parse<unknown>(raw, {});
  let text = "";
  let flagged = false;
  if (typeof v === "string") text = v;
  else if (isObj(v)) {
    flagged = v.placeholder === true;
    if (typeof v.summary === "string") text = v.summary;
    else text = plainWords(Object.fromEntries(Object.entries(v).filter(([k]) => k !== "placeholder" && k !== "summary")));
  }
  return { text, placeholder: flagged || (!!key && !!text.trim() && isAudienceBaseline(key, text)) };
}

/** How many questions count as the channel's own: the setup's five generic ones count as none. */
export function ownQuestions(questions: string[]): number {
  const q = questions.map((x) => x.trim()).filter(Boolean);
  return areBaselineQuestions(q) ? 0 : q.length;
}

/** The questions stored on an avatar: strings, blanks dropped. */
export function questionsOf(raw: string | null | undefined): string[] {
  return parse<unknown[]>(raw, []).filter((q): q is string => typeof q === "string").map((q) => q.trim()).filter(Boolean);
}

/** The thumbnail config's five fields (other keys are kept by the Save, not shown). */
export function thumbOf(raw: string | null | undefined, limit: number | null): ThumbDraft {
  const c = parse<Record<string, unknown>>(raw, {});
  const s = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : "");
  return { palette: s("palette"), typography: s("typography"), facePosition: s("facePosition"), logoUrl: s("logoUrl"), styleNotes: s("styleNotes"), limit: limit && limit > 0 ? String(limit) : "" };
}

export function savedDraft(i: { channel: ChannelRow; defaultProfileId: string | null; audience: AudienceRow | null; memory: { id: string; body: string }[] }): ChannelDraft {
  const c = i.channel;
  const sections = {} as Record<SectionKey, string>;
  const placeholders = {} as Record<SectionKey, boolean>;
  for (const k of AUDIENCE_SECTIONS) {
    const s = sectionOf(i.audience?.[k], k);
    sections[k] = s.text;
    placeholders[k] = s.placeholder;
  }
  return {
    name: c.name,
    style: c.presentationStyle ?? "",
    niche: c.nicheDescription ?? "",
    apart: c.differentiation ?? "",
    voiceProfileId: i.defaultProfileId ?? "",
    sections,
    placeholders,
    questions: questionsOf(i.audience?.keyQuestions),
    facts: i.memory.map((m) => ({ key: m.id, id: m.id, body: m.body })),
    template: c.defaultTemplateId ?? "",
    lang: c.defaultLanguage || "en",
    model: c.defaultModel ?? "",
    narration: c.voiceId ?? "",
    thumb: thumbOf(c.thumbnailConfig, c.limitThumbnailsPerMonth),
    subsOpen: c.submissionsOpen,
    slug: c.submitSlug ?? "",
  };
}

/** What the page knows besides the draft: read from the database, never edited here. */
export type ChannelFacts = {
  channelId: string;
  profiles: ProfileFact[];
  templates: { id: string; name: string; kind: string }[];
  linked: { id: string; handle: string | null } | null;
  /** "Workspace default (Claude Sonnet 4.6)": what a blank model means here. */
  modelInherited: string;
  /** Where the public form lives: this install's address, no trailing slash. */
  publicBase: string;
  newSuggestions: number;
};

// ── Parts in place ───────────────────────────────────────────────────────────

/**
 * Which of the four parts are in place. About: something is written about what the channel covers. Voice: the
 * profile scripts use was trained (or predates the record, which the page cannot judge). Audience: at least one
 * question viewers ask (the only part of the avatar the script writer is given) and one section that is not the
 * generic placeholder. Memory: at least one fact.
 */
/**
 * The channel in use (2026-12-07, one of the two older problems the live Channels showed): the one the person picked
 * (the cookie), else the oldest FINISHED channel — never an unfinished one (no "what sets it apart" yet, the list's own
 * test), which the app used to fall back on when nobody had picked. Null when no channel is finished. `getActiveChannel`
 * (lib/channel.ts) and Research read it.
 */
export function pickActiveChannel<C extends { id: string; differentiation: string | null }>(channels: C[], picked: string | null | undefined): C | null {
  const finished = channels.filter((c) => c.differentiation !== null);
  return finished.find((c) => c.id === picked) ?? finished[0] ?? null;
}

export function partsInPlace(x: { niche: string; voice: VoiceStatus | null; sections: { text: string; placeholder: boolean }[]; questions: number; facts: number }): Record<PartKey, boolean> {
  return {
    about: x.niche.trim().length > 0,
    voice: x.voice === "trained" || x.voice === "unrecorded",
    audience: x.questions > 0 && x.sections.some((s) => s.text.trim().length > 0 && !s.placeholder),
    memory: x.facts > 0,
  };
}

export function draftParts(d: ChannelDraft, facts: Pick<ChannelFacts, "profiles">): Record<PartKey, boolean> {
  const profile = facts.profiles.find((p) => p.id === d.voiceProfileId) ?? null;
  return partsInPlace({
    niche: d.niche,
    voice: profile?.status ?? null,
    sections: AUDIENCE_SECTIONS.map((k) => ({ text: d.sections[k], placeholder: d.placeholders[k] || isAudienceBaseline(k, d.sections[k]) })),
    questions: ownQuestions(d.questions),
    facts: d.facts.length,
  });
}

/** "3 of 4 in place", the missing parts in the list's order, and whether all are. */
export function readiness(inPlace: Record<PartKey, boolean>): { line: string; complete: boolean; missing: { key: PartKey; label: string }[] } {
  const missing = PARTS.filter((p) => !inPlace[p.key]);
  const n = PARTS.length - missing.length;
  return { line: missing.length ? `${n} of ${PARTS.length} in place` : `All ${PARTS.length} in place`, complete: missing.length === 0, missing };
}

/** Where a missing part is filled in: its group on the channel's page. */
export const partHref = (channelId: string, key: PartKey) => `/channels/${channelId}#${groupDef(key).anchor}`;

/** The list's second line for a channel: its YouTube handle (or style), then its language. */
export function channelLine(c: { linkedYoutubeHandle: string | null; presentationStyle: string | null; defaultLanguage: string }): string {
  const who = c.linkedYoutubeHandle?.trim() || (c.presentationStyle ? styleLabel(c.presentationStyle).split(":")[0] : "Not linked to YouTube");
  return `${who} · ${langName(c.defaultLanguage || "en")}`;
}

// ── The groups' one-line summaries ───────────────────────────────────────────

export type Chip = { text: string; tone: "ok" | "gap" | "mute" };
export type GroupCard = { key: GroupKey; title: string; anchor: string; admin: boolean; summary: string; chip: Chip | null };

const IN_PLACE: Chip = { text: "In place", tone: "ok" };
const MISSING: Chip = { text: "Missing", tone: "gap" };

/** Cut at a word, with an ellipsis; never mid-word. */
export function cut(t: string, n: number): string {
  const s = t.replace(/\s+/g, " ").trim();
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const at = head.lastIndexOf(" ");
  return (at > n * 0.5 ? head.slice(0, at) : head).replace(/[\s,.:;–—-]+$/, "") + "…";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function templateName(d: Pick<ChannelDraft, "template">, facts: Pick<ChannelFacts, "templates">): string {
  return facts.templates.find((t) => t.id === d.template)?.name ?? "Flexible";
}

export function groupCards(d: ChannelDraft, facts: ChannelFacts): GroupCard[] {
  const parts = draftParts(d, facts);
  const profile = facts.profiles.find((p) => p.id === d.voiceProfileId) ?? null;
  const firstSection = AUDIENCE_SECTIONS.map((k) => d.sections[k]).find((t) => t.trim()) ?? "";
  const questions = d.questions.filter((q) => q.trim()).length;
  const thumbSet = THUMB_FIELDS.filter((k) => d.thumb[k].trim()).length;
  const summary: Record<GroupKey, string> = {
    about: `${d.niche.trim() ? cut(d.niche, 70) : "Nothing written about what it covers"} · ${facts.linked ? facts.linked.handle ?? "linked to YouTube" : "not linked to YouTube"}`,
    voice: profile ? `“${profile.label}”: ${profile.line}` : "No voice profile yet",
    audience: `${firstSection.trim() ? cut(firstSection, 56) : "Not described"} · ${plural(questions, "question")}`,
    memory: d.facts.length ? `${plural(d.facts.length, "fact")} every script keeps to` : "Nothing remembered yet",
    defaults: `${templateName(d, facts)} template · ${langName(d.lang)} · ${d.model ? "its own model" : "the workspace's model"} · ${d.narration.trim() ? "its own narration voice" : "the default narration voice"}`,
    thumbnails: `${thumbSet ? `${plural(thumbSet, "style note")} set` : "No thumbnail style set"} · ${d.thumb.limit.trim() && Number(d.thumb.limit) > 0 ? `at most ${d.thumb.limit} a month` : "no monthly limit"}`,
    subs: d.subsOpen ? `Open at /submit/${d.slug.trim() || facts.channelId}${facts.newSuggestions ? ` · ${facts.newSuggestions} new` : ""}` : "Closed: the form says so to anyone who opens it",
  };
  const chip: Record<GroupKey, Chip | null> = {
    about: parts.about ? IN_PLACE : MISSING,
    voice: parts.voice ? IN_PLACE : MISSING,
    audience: parts.audience ? IN_PLACE : MISSING,
    memory: parts.memory ? IN_PLACE : MISSING,
    defaults: null,
    thumbnails: null,
    subs: d.subsOpen ? { text: "On", tone: "ok" } : { text: "Off", tone: "mute" },
  };
  return CHANNEL_GROUPS.map((g) => ({ ...g, summary: summary[g.key], chip: chip[g.key] }));
}

// ── What changed ─────────────────────────────────────────────────────────────

export type Change = { group: GroupKey; text: string };

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const cleanQuestions = (q: string[]) => q.map((x) => x.trim()).filter(Boolean);

export function removedFacts(saved: ChannelDraft, d: ChannelDraft): FactDraft[] {
  const kept = new Set(d.facts.map((f) => f.id).filter(Boolean));
  return saved.facts.filter((f) => f.id && !kept.has(f.id));
}
export const addedFacts = (d: ChannelDraft): FactDraft[] => d.facts.filter((f) => !f.id);

export function channelChanges(saved: ChannelDraft, d: ChannelDraft): Change[] {
  const out: Change[] = [];
  const add = (group: GroupKey, text: string) => out.push({ group, text });
  if (d.name.trim() !== saved.name.trim()) add("about", "Name");
  if (d.style !== saved.style) add("about", "Style");
  if (d.niche.trim() !== saved.niche.trim()) add("about", "What it is about");
  if (d.apart.trim() !== saved.apart.trim()) add("about", "What sets it apart");
  if (d.voiceProfileId !== saved.voiceProfileId) add("voice", "The voice scripts use");
  for (const k of AUDIENCE_SECTIONS) if (d.sections[k].trim() !== saved.sections[k].trim()) add("audience", SECTION_LABEL[k]);
  if (!sameList(cleanQuestions(d.questions), cleanQuestions(saved.questions))) add("audience", "Questions they ask");
  const added = addedFacts(d).length;
  const removed = removedFacts(saved, d).length;
  if (added) add("memory", `${plural(added, "fact")} to remember`);
  if (removed) add("memory", `${plural(removed, "fact")} to forget`);
  if (d.template !== saved.template) add("defaults", "Template");
  if (d.lang !== saved.lang) add("defaults", "Language");
  if (d.model !== saved.model) add("defaults", "Model");
  if (d.narration.trim() !== saved.narration.trim()) add("defaults", "Narration voice");
  for (const k of THUMB_FIELDS) if (d.thumb[k].trim() !== saved.thumb[k].trim()) add("thumbnails", THUMB_LABEL[k]);
  if (normLimit(d.thumb.limit) !== normLimit(saved.thumb.limit)) add("thumbnails", THUMB_LABEL.limit);
  if (d.subsOpen !== saved.subsOpen) add("subs", d.subsOpen ? "Taking suggestions" : "Not taking suggestions");
  if (d.slug.trim().toLowerCase() !== saved.slug.trim().toLowerCase()) add("subs", "The form's address");
  return out;
}

/** A monthly limit as stored: a whole number above 0, or null for none. "" and "0" are both none. */
export function normLimit(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function saveLine(n: number): string {
  return n === 0 ? "Everything is saved" : n === 1 ? "1 unsaved change" : `${n} unsaved changes`;
}

// ── What can't be saved ──────────────────────────────────────────────────────

export type Problem = { group: GroupKey; text: string };

export const VOICE_ID_PROBLEM = "The narration voice should be an ElevenLabs voice ID: letters and digits, like 21m00Tcm4TlvDq8ikWAM (copy it from the voice's page in ElevenLabs).";
export const APART_PROBLEM = "Say what sets the channel apart. Without it the channel counts as unfinished and moves to Unfinished channels.";

function aboutProblems(a: { name?: string; style?: string; niche?: string; apart?: string }): string | null {
  if (a.name !== undefined) {
    const n = a.name.trim();
    if (n.length < 2) return "Give the channel a name of at least two letters.";
    if (n.length > LIMITS.name) return `Keep the name under ${LIMITS.name} characters.`;
  }
  // One of STYLES, blank, or a value saved before them (kept as it was): never free text.
  if (a.style !== undefined && a.style.length > 40) return "Pick one of the styles.";
  if (a.niche !== undefined && a.niche.trim().length > LIMITS.niche) return `Keep "What it is about" under ${LIMITS.niche} characters.`;
  if (a.apart !== undefined) {
    if (!a.apart.trim()) return APART_PROBLEM;
    if (a.apart.trim().length > LIMITS.apart) return `Keep "What sets it apart" under ${LIMITS.apart} characters.`;
  }
  return null;
}

function audienceProblems(a: { sections?: Partial<Record<SectionKey, string>>; questions?: string[] }): string | null {
  for (const k of AUDIENCE_SECTIONS) {
    const t = a.sections?.[k];
    if (t !== undefined && t.trim().length > LIMITS.section) return `Keep "${SECTION_LABEL[k]}" under ${LIMITS.section} characters.`;
  }
  if (a.questions) {
    const q = cleanQuestions(a.questions);
    if (q.length > LIMITS.questions) return `Keep it to ${LIMITS.questions} questions; the writer is given the first five.`;
    if (q.some((x) => x.length > LIMITS.question)) return `Keep each question under ${LIMITS.question} characters.`;
  }
  return null;
}

function memoryProblems(add: string[]): string | null {
  if (add.some((b) => !b.trim())) return "A fact to remember can't be empty.";
  if (add.some((b) => b.trim().length > LIMITS.fact)) return `Keep each fact under ${LIMITS.fact} characters.`;
  return null;
}

function defaultsProblems(x: { lang?: string; narration?: string }): string | null {
  if (x.lang !== undefined && !(CHANNEL_LANGS as readonly string[]).includes(x.lang)) return "Pick one of the languages.";
  if (x.narration !== undefined && x.narration.trim() && !looksLikeVoiceId(x.narration)) return VOICE_ID_PROBLEM;
  return null;
}

function thumbProblems(t: Partial<Record<ThumbField, string>> & { limit?: string }): string | null {
  for (const k of THUMB_FIELDS) {
    const v = t[k];
    if (v === undefined) continue;
    const max = k === "styleNotes" ? LIMITS.styleNotes : LIMITS.short;
    if (v.trim().length > max) return `Keep "${THUMB_LABEL[k]}" under ${max} characters.`;
  }
  if (t.logoUrl !== undefined && t.logoUrl.trim() && !/^https?:\/\/\S+$/i.test(t.logoUrl.trim())) return "The logo address should start with https:// and have no spaces.";
  if (t.limit !== undefined && t.limit.trim()) {
    const n = Number(t.limit.trim());
    if (!Number.isInteger(n) || n < 0 || n > LIMITS.thumbLimit) return "The monthly limit is a whole number. Leave it blank, or 0, for no limit.";
  }
  return null;
}

function subsProblems(x: { slug?: string }): string | null {
  if (x.slug !== undefined && x.slug.trim()) return slugProblem(x.slug.trim().toLowerCase());
  return null;
}

/** Everything in the draft that can't be saved, first group first. */
export function draftProblems(saved: ChannelDraft, d: ChannelDraft): Problem[] {
  const out: Problem[] = [];
  const push = (group: GroupKey, text: string | null) => { if (text) out.push({ group, text }); };
  push("about", aboutProblems({ name: d.name, style: d.style, niche: d.niche, apart: d.apart }));
  push("audience", audienceProblems({ sections: d.sections, questions: d.questions }));
  push("memory", memoryProblems(addedFacts(d).map((f) => f.body)));
  push("defaults", defaultsProblems({ lang: d.lang, narration: d.narration }));
  push("thumbnails", thumbProblems({ ...d.thumb }));
  // The address is only checked when it changed: an old one saved before the rules stays usable.
  if (d.slug.trim().toLowerCase() !== saved.slug.trim().toLowerCase()) push("subs", subsProblems({ slug: d.slug }));
  return out;
}

// ── What Save sends ──────────────────────────────────────────────────────────

/**
 * Only what changed, field by field, so a page left open doesn't put back what someone changed since. Text is
 * trimmed here, so what the page shows as "what the writer is told" is what will be stored.
 */
export type ChannelSave = {
  about?: { name?: string; style?: string; niche?: string; apart?: string };
  voice?: { profileId: string };
  audience?: { sections?: Partial<Record<SectionKey, string>>; questions?: string[] };
  memory?: { add: string[]; remove: string[] };
  defaults?: { template?: string; lang?: string; model?: string; narration?: string };
  thumbnails?: Partial<Record<ThumbField, string>> & { limit?: number | null };
  subs?: { open?: boolean; slug?: string };
};

export function savePayload(saved: ChannelDraft, d: ChannelDraft): ChannelSave {
  const s: ChannelSave = {};
  const about: NonNullable<ChannelSave["about"]> = {};
  if (d.name.trim() !== saved.name.trim()) about.name = d.name.trim();
  if (d.style !== saved.style) about.style = d.style;
  if (d.niche.trim() !== saved.niche.trim()) about.niche = d.niche.trim();
  if (d.apart.trim() !== saved.apart.trim()) about.apart = d.apart.trim();
  if (Object.keys(about).length) s.about = about;

  if (d.voiceProfileId !== saved.voiceProfileId && d.voiceProfileId) s.voice = { profileId: d.voiceProfileId };

  const sections: Partial<Record<SectionKey, string>> = {};
  for (const k of AUDIENCE_SECTIONS) if (d.sections[k].trim() !== saved.sections[k].trim()) sections[k] = d.sections[k].trim();
  const q = cleanQuestions(d.questions);
  const audience: NonNullable<ChannelSave["audience"]> = {};
  if (Object.keys(sections).length) audience.sections = sections;
  if (!sameList(q, cleanQuestions(saved.questions))) audience.questions = q;
  if (Object.keys(audience).length) s.audience = audience;

  const add = addedFacts(d).map((f) => f.body.trim());
  const remove = removedFacts(saved, d).map((f) => f.id!);
  if (add.length || remove.length) s.memory = { add, remove };

  const defaults: NonNullable<ChannelSave["defaults"]> = {};
  if (d.template !== saved.template) defaults.template = d.template;
  if (d.lang !== saved.lang) defaults.lang = d.lang;
  if (d.model !== saved.model) defaults.model = d.model;
  if (d.narration.trim() !== saved.narration.trim()) defaults.narration = d.narration.trim();
  if (Object.keys(defaults).length) s.defaults = defaults;

  const thumbnails: NonNullable<ChannelSave["thumbnails"]> = {};
  for (const k of THUMB_FIELDS) if (d.thumb[k].trim() !== saved.thumb[k].trim()) thumbnails[k] = d.thumb[k].trim();
  if (normLimit(d.thumb.limit) !== normLimit(saved.thumb.limit)) thumbnails.limit = normLimit(d.thumb.limit);
  if (Object.keys(thumbnails).length) s.thumbnails = thumbnails;

  const subs: NonNullable<ChannelSave["subs"]> = {};
  if (d.subsOpen !== saved.subsOpen) subs.open = d.subsOpen;
  if (d.slug.trim().toLowerCase() !== saved.slug.trim().toLowerCase()) subs.slug = d.slug.trim().toLowerCase();
  if (Object.keys(subs).length) s.subs = subs;
  return s;
}

export const saveGroups = (s: ChannelSave): GroupKey[] => CHANNEL_GROUPS.map((g) => g.key).filter((k) => s[k] !== undefined);

/** The groups in this save that need an admin, when the person isn't one. */
export const refusedFor = (s: ChannelSave, isAdmin: boolean): GroupKey[] => (isAdmin ? [] : saveGroups(s).filter((k) => groupDef(k).admin));

/**
 * The posted payload, read back through the same rules the page applies. Anything not in the shape is dropped;
 * anything in it that breaks a rule refuses the whole save, naming the group.
 */
export function parseChannelSave(raw: string): { ok: true; save: ChannelSave } | { ok: false; error: string; group: GroupKey | null } {
  const bad = (group: GroupKey | null, error = "The page sent something it shouldn't have. Reload it and try again; nothing was saved.") => ({ ok: false as const, error, group });
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return bad(null); }
  if (!isObj(v)) return bad(null);
  const save: ChannelSave = {};

  if (v.about !== undefined) {
    if (!isObj(v.about)) return bad("about");
    const a: NonNullable<ChannelSave["about"]> = {};
    for (const k of ["name", "style", "niche", "apart"] as const) {
      const x = v.about[k];
      if (x === undefined) continue;
      if (typeof x !== "string") return bad("about");
      a[k] = x.trim();
    }
    const p = aboutProblems(a);
    if (p) return bad("about", p);
    if (Object.keys(a).length) save.about = a;
  }

  if (v.voice !== undefined) {
    if (!isObj(v.voice) || typeof v.voice.profileId !== "string" || !v.voice.profileId) return bad("voice");
    save.voice = { profileId: v.voice.profileId };
  }

  if (v.audience !== undefined) {
    if (!isObj(v.audience)) return bad("audience");
    const a: NonNullable<ChannelSave["audience"]> = {};
    if (v.audience.sections !== undefined) {
      if (!isObj(v.audience.sections)) return bad("audience");
      const sec: Partial<Record<SectionKey, string>> = {};
      for (const k of AUDIENCE_SECTIONS) {
        const x = v.audience.sections[k];
        if (x === undefined) continue;
        if (typeof x !== "string") return bad("audience");
        sec[k] = x.trim();
      }
      if (Object.keys(sec).length) a.sections = sec;
    }
    if (v.audience.questions !== undefined) {
      if (!Array.isArray(v.audience.questions) || v.audience.questions.some((x) => typeof x !== "string")) return bad("audience");
      a.questions = cleanQuestions(v.audience.questions as string[]);
    }
    const p = audienceProblems(a);
    if (p) return bad("audience", p);
    if (Object.keys(a).length) save.audience = a;
  }

  if (v.memory !== undefined) {
    const m = v.memory;
    if (!isObj(m) || !Array.isArray(m.add) || !Array.isArray(m.remove) || [...m.add, ...m.remove].some((x) => typeof x !== "string")) return bad("memory");
    if (m.add.length > LIMITS.facts || m.remove.length > LIMITS.facts) return bad("memory");
    const add = (m.add as string[]).map((b) => b.trim());
    const p = memoryProblems(add);
    if (p) return bad("memory", p);
    if (add.length || m.remove.length) save.memory = { add, remove: m.remove as string[] };
  }

  if (v.defaults !== undefined) {
    if (!isObj(v.defaults)) return bad("defaults");
    const x: NonNullable<ChannelSave["defaults"]> = {};
    for (const k of ["template", "lang", "model", "narration"] as const) {
      const y = v.defaults[k];
      if (y === undefined) continue;
      if (typeof y !== "string" || y.length > 200) return bad("defaults");
      x[k] = y.trim();
    }
    const p = defaultsProblems(x);
    if (p) return bad("defaults", p);
    if (Object.keys(x).length) save.defaults = x;
  }

  if (v.thumbnails !== undefined) {
    if (!isObj(v.thumbnails)) return bad("thumbnails");
    const t: NonNullable<ChannelSave["thumbnails"]> = {};
    for (const k of THUMB_FIELDS) {
      const y = v.thumbnails[k];
      if (y === undefined) continue;
      if (typeof y !== "string") return bad("thumbnails");
      t[k] = y.trim();
    }
    if (v.thumbnails.limit !== undefined) {
      const l = v.thumbnails.limit;
      if (l !== null && (typeof l !== "number" || !Number.isInteger(l) || l < 1 || l > LIMITS.thumbLimit)) return bad("thumbnails", "The monthly limit is a whole number. Leave it blank, or 0, for no limit.");
      t.limit = l as number | null;
    }
    const p = thumbProblems({ ...t, limit: undefined });
    if (p) return bad("thumbnails", p);
    if (Object.keys(t).length) save.thumbnails = t;
  }

  if (v.subs !== undefined) {
    if (!isObj(v.subs)) return bad("subs");
    const x: NonNullable<ChannelSave["subs"]> = {};
    if (v.subs.open !== undefined) {
      if (typeof v.subs.open !== "boolean") return bad("subs");
      x.open = v.subs.open;
    }
    if (v.subs.slug !== undefined) {
      if (typeof v.subs.slug !== "string") return bad("subs");
      x.slug = v.subs.slug.trim().toLowerCase();
      const p = subsProblems(x);
      if (p) return bad("subs", p);
    }
    if (Object.keys(x).length) save.subs = x;
  }
  return { ok: true, save };
}

// ── What the script writer is told ───────────────────────────────────────────

/**
 * Word for word what the script writer is given before it outlines a script for this channel — the first step of
 * every script run (lib/jobs/agent.ts) and of the script page's Outline button. Built by systemForOutline, the
 * function they call, from the draft as it would be saved; `notTold` says what is missing or cut short.
 */
export function writerBrief(d: ChannelDraft, facts: Pick<ChannelFacts, "profiles" | "templates">): { text: string; words: number; sizeLine: string; notTold: string[]; cutShort: string[] } {
  const profile = facts.profiles.find((p) => p.id === d.voiceProfileId) ?? null;
  const questions = cleanQuestions(d.questions);
  const memory = d.facts.map((f) => f.body.trim()).filter(Boolean);
  const text = systemForOutline({
    channelName: d.name.trim(),
    niche: d.niche.trim(),
    differentiation: d.apart.trim(),
    audienceKQ: questions,
    voice: profile ? profile.text : NO_VOICE,
    template: templateName(d, facts),
    memory,
  });
  const words = text.split(/\s+/).filter(Boolean).length;
  const notTold: string[] = [];
  if (!d.niche.trim()) notTold.push("What the channel is about");
  if (!d.apart.trim()) notTold.push("What sets it apart");
  if (!questions.length) notTold.push("Any question viewers ask");
  else if (!ownQuestions(questions)) notTold.push("This channel's own viewer questions: the ones listed are the five every new channel starts with");
  if (!profile) notTold.push("A voice: the channel has no voice profile");
  else if (profile.status === "untrained" || profile.status === "placeholder") notTold.push(`A trained voice: “${profile.label}” is ${profile.status === "placeholder" ? "built from placeholder data" : "an untrained starting point"}`);
  if (!memory.length) notTold.push("Anything to remember");
  const cutShort: string[] = [];
  if (questions.length > 5) cutShort.push(`Only the first five questions are told; ${questions.length} are listed.`);
  if (profile && profile.text.length > VOICE_CHARS.outline) cutShort.push(`The voice is told up to the last sentence that ends within ${VOICE_CHARS.outline} characters; it is ${profile.text.length.toLocaleString("en-GB")} long.`);
  return { text, words, sizeLine: `About ${words.toLocaleString("en-GB")} words, given before every script for this channel is outlined.`, notTold, cutShort };
}

// ── helpers ──────────────────────────────────────────────────────────────────

function parse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw);
    return v === null || v === undefined ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A stored JSON value as plain words: "age range: 26–40; role: knowledge worker; platforms: YouTube, Substack". */
function plainWords(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(plainWords).filter(Boolean).join(", ");
  if (isObj(v)) {
    return Object.entries(v)
      .map(([k, x]) => {
        const w = plainWords(x);
        return w ? `${k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase()}: ${w}` : "";
      })
      .filter(Boolean)
      .join("; ");
  }
  return "";
}
