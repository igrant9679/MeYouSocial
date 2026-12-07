/**
 * A voice profile as the script writer is told it (2026-12-07, the owner's "Both, full stop first", after the look
 * at the live Channels page).
 *
 * Profiles are stored as JSON in several shapes: the setup's starting settings (BASELINE_VOICE, the same for every
 * channel and read from nothing), those settings plus `summary` (the model's description, once trained from the
 * channel's videos), a borrowed voice, a retrained one (whatever keys the model returned), a hand edit, and scratch
 * keys ("_preview", "_lastInstruction"). Every script path used to paste the stored JSON as it was, and the outline
 * is told only its first 600 characters: on a trained channel that was the starting settings, never the description.
 *
 * Now every path tells the same thing (`voiceForWriter`):
 * - the description first, in plain words (a description the model wrote as JSON is read as settings);
 * - then the settings in plain words ("Delivery: cadence: measured; pacing: varied.");
 * - the setup's starting settings left out once there is a description, because they were never read from the channel;
 * - the person's latest instruction (`_lastInstruction`) told in their words: the first refine (until 2026-11-03)
 *   stored it, and the model's answer in `_refined`, without applying either — live channels still carry both;
 * - other scratch keys (`_refined`, a cut-off model answer; `_preview`, a sample), bookkeeping (`source`, `note`) and
 *   the niche (the writer is told it on its own line) left out.
 * And every path picks the same profile (`pickWriterVoice`): the script's own choice, else the channel's default.
 * Pure: the Channels page shows the result word for word, in the browser.
 */

/** What the writer is told when a channel has no voice profile at all. */
export const NO_VOICE = "Default warm-curious voice; spoken-style YouTube long-form.";

/** How much of the voice each step is given (lib/canvas/prompts.ts). */
export const VOICE_CHARS = { outline: 600, script: 1000 } as const;

/**
 * The setup's starting voice, written for every new channel before anything is read from it (lib/jobs/onboarding.ts
 * adds `extras.niche`). Invented, so it is told only while the profile has no description of its own.
 */
export const BASELINE_VOICE = {
  archetype: { ageVibe: "30s", profession: "subject-matter expert", temperament: "warm-curious", authority: "peer-expert" },
  delivery: { cadence: "measured", energy: "warm-medium", pacing: "varied" },
  rhetoric: { hooks: ["counter-intuitive", "story-led"], transitions: ["bridge", "callback"], cta: "soft" },
  diction: { vocabulary: "everyday-precise", sentenceShape: "mixed", avoid: ["literally", "very", "just"] },
  extras: { phraseKit: ["Here's the thing —", "Most people miss this:"] },
} as const;

/** Keys the writer is never told: bookkeeping, and the niche (told on its own line). Keys starting "_" are scratch. */
const SKIP = new Set(["source", "note", "niche"]);
/** Values that say nothing: blanks and the borrowed voice's stand-ins. */
const EMPTY = new Set(["", "—", "–", "-", "n/a", "none", "matched-to-source"]);

/** The profile scripts use: the script's own choice when it still exists, else the channel's default, else any. */
export function pickWriterVoice<P extends { id: string; isDefault: boolean }>(profiles: P[], chosenId?: string | null): P | undefined {
  return (chosenId ? profiles.find((p) => p.id === chosenId) : undefined) ?? profiles.find((p) => p.isDefault) ?? profiles[0];
}

/** A stored profile (its JSON, or text) → what the script writer is told about the voice, before any cut. */
export function voiceForWriter(data: string | null | undefined): string {
  const raw = (data ?? "").trim();
  if (!raw) return NO_VOICE;
  const obj = objectFrom(raw);
  if (!obj) return plainText(raw) || NO_VOICE;

  const summary = typeof obj.summary === "string" ? stripFence(obj.summary) : "";
  const summaryObj = objectFrom(summary);
  const description = summaryObj
    ? [typeof summaryObj.summary === "string" ? plainText(summaryObj.summary) : "", settingsText(summaryObj, false)].filter(Boolean).join("\n")
    : plainText(summary);
  const asked = typeof obj._lastInstruction === "string" ? obj._lastInstruction.replace(/\s+/g, " ").trim() : "";
  const instruction = asked ? `The latest instruction for this voice: ${asked}${/[.!?]$/.test(asked) ? "" : "."}` : "";
  const borrowed = typeof obj.borrowedFrom === "string" && obj.borrowedFrom.trim() ? `Modelled on the voice of ${obj.borrowedFrom.trim()}.` : "";
  const settings = settingsText(obj, !!description);
  return [description, instruction, borrowed, settings].filter(Boolean).join("\n") || NO_VOICE;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function objectFrom(raw: string): Record<string, unknown> | null {
  if (!raw.startsWith("{")) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A model's answer may come in a ```json fence. */
function stripFence(s: string): string {
  const t = s.trim();
  const m = t.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/);
  return (m ? m[1] : t).trim();
}

/** Markdown → plain lines: no heading marks, bullets, bold or code ticks; one space between words. */
function plainText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\s*#{1,6}\s+/, "").replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** One line per setting, in the stored order; the starting settings dropped when `dropBaseline`. */
function settingsText(obj: Record<string, unknown>, dropBaseline: boolean): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("_") || SKIP.has(k) || k === "summary" || k === "borrowedFrom") continue;
    if (dropBaseline && sameAsBaseline(k, v)) continue;
    const text = valueText(v, 0);
    if (!text) continue;
    const label = words(k);
    lines.push(`${label.charAt(0).toUpperCase()}${label.slice(1)}: ${text}${/[.!?:;]$/.test(text) ? "" : "."}`);
  }
  return lines.join("\n");
}

function sameAsBaseline(key: string, v: unknown): boolean {
  if (!(key in BASELINE_VOICE)) return false;
  const base = BASELINE_VOICE[key as keyof typeof BASELINE_VOICE];
  if (key === "extras" && v && typeof v === "object" && !Array.isArray(v)) {
    const rest = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "niche"));
    return JSON.stringify(rest) === JSON.stringify(base);
  }
  return JSON.stringify(v) === JSON.stringify(base);
}

function valueText(v: unknown, depth: number): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") {
    const t = v.replace(/\s+/g, " ").trim();
    return EMPTY.has(t.toLowerCase()) ? "" : t;
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    return v
      .map((x) => {
        const t = valueText(x, depth + 1);
        return typeof x === "string" && /\s/.test(t) ? `“${t}”` : t;
      })
      .filter(Boolean)
      .join(", ");
  }
  if (typeof v === "object" && depth < 3) {
    return Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !k.startsWith("_") && !SKIP.has(k))
      .map(([k, x]) => {
        const t = valueText(x, depth + 1);
        return t ? `${words(k)}: ${t}` : "";
      })
      .filter(Boolean)
      .join("; ");
  }
  return "";
}

/** "sentenceShape" → "sentence shape"; "cta" → "call to action". */
function words(key: string): string {
  const w = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return w === "cta" ? "call to action" : w;
}
