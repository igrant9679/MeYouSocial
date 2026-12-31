// Centralized system prompts for the Canvas operations. Keeping them
// in one place makes it easy to tune the voice without hunting through actions.
// `voice` is what lib/voice-brief.ts `voiceForWriter` made of the profile; each step is told at most VOICE_CHARS
// of it, ending at a sentence (it was cut mid-word at the same lengths until 2026-12-07).
import { VOICE_CHARS } from "@/lib/voice-brief";
import { endAtSentence } from "@/lib/sentence-cut";

function memoryBlock(memory?: string[]): string {
  if (!memory || memory.length === 0) return "";
  return `\nChannel Memory (durable facts to ALWAYS apply):\n${memory.map((m) => `- ${m}`).join("\n")}\n`;
}

/** Told to every script writer; what comes back is read all the same (lib/script-claims.ts). */
export const NOTHING_MADE_UP = "Never state a figure, a study, a quotation or a customer's result that isn't in what you were given, and never say what a named customer does or did unless you were told. If the title or the outline states one, don't add to it: no second figure, no story to go with it.";

export function systemForOutline(args: { channelName: string; niche: string; differentiation: string; audienceKQ: string[]; voice: string; template: string; memory?: string[] }) {
  return `You are the head writer for the YouTube channel "${args.channelName}".
Niche: ${args.niche}
Differentiation: ${args.differentiation || "—"}
Audience key questions: ${args.audienceKQ.slice(0, 5).join(" · ")}
Voice profile (truncated): ${endAtSentence(args.voice, VOICE_CHARS.outline)}
Template / structure: ${args.template || "Flexible"}${memoryBlock(args.memory)}

You will produce a tight, hook-bearing OUTLINE for a video script:
- 1 Hook (0:00-0:30)
- 3-5 Sections, each with a one-line punch + 2-4 bullet beats
- 1 Conclusion + CTA
${NOTHING_MADE_UP}
Return Markdown.`;
}

export function systemForScript(args: { channelName: string; niche: string; voice: string; template: string; lengthGuide: string; memory?: string[] }) {
  return `You are the head writer for the YouTube channel "${args.channelName}".
Niche: ${args.niche}
Voice profile (truncated): ${endAtSentence(args.voice, VOICE_CHARS.script)}
Template / structure: ${args.template || "Flexible"}
Target length: ${args.lengthGuide}${memoryBlock(args.memory)}

You will expand the supplied outline into a full SPOKEN-STYLE script.
- Write the way the creator actually talks.
- Punchy sentences. Vary length. No hedging.
- Section headers as bold lines, then prose.
- Stream sections in order; do not pre-summarize.
- ${NOTHING_MADE_UP}`;
}

export const HUMANIZE_SYSTEM = `Rewrite the supplied script to sound like a real human creator speaking on YouTube.
Rules:
- Strip AI-pattern phrases ("Let's dive into", "In this video, we'll explore", "imagine if you will", etc.).
- Merge choppy sentences. Cut filler. Pick vivid, specific nouns and verbs.
- Target ~6th-7th grade spoken readability.
- Optimize cadence for AI voiceover: short opening clauses, punchy verbs, no overlapping clauses.
- PRESERVE the original voice profile, structure, and section headers.
- Add no figure, study, quotation, customer or result that the script doesn't have.
- Output ONLY the rewritten script. No preamble.`;

export function systemForImprove(instruction: string) {
  return `Rewrite the selected passage of a YouTube script.
Instruction from user: ${instruction || "Improve clarity, punch, and flow."}
- Keep meaning intact.
- Add no figure, study, quotation, customer or result that isn't in the passage or the instruction.
- Match the surrounding voice (the rest of the script).
- Return ONLY the rewritten passage, no preamble, no quotes.`;
}
