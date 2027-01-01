import { writeDown, type Sound } from "@/lib/recording";
import { allInOne, NOT_NOW, numbered, placed, SAID_MAX_MIN, SORT_SYSTEM, sortQuestions, spokenSentences, type SaidAsk, type SaidResult } from "@/lib/said-answers";

/**
 * Listens to someone answering an article's questions, and puts each sentence with its question (lib/said-answers.ts). Keeps nothing: the
 * words go back to the page that sent them. ⚠ No word of it is logged.
 */
export type Said = (SaidResult & { unclear: number; gaps: string; /** No AI answered to sort it. */ unsorted?: true }) | { problem: string; again?: true };

/** `outsider`: they have no account, so the reason the AI gave no answer isn't told. */
export async function sayAnswers(i: { workspaceId: string; sound: Sound; name: string; asks: SaidAsk[]; outsider: boolean; tell: (line: string) => void; gone: () => boolean }): Promise<Said> {
  const heard = await writeDown(i.workspaceId, i.sound, i.name, i.tell, i.gone, SAID_MAX_MIN);
  if ("problem" in heard) return { problem: i.outsider && heard.ours ? NOT_NOW : heard.problem, ...(heard.ours ? { again: true } : {}) };
  const more = { unclear: heard.unclear, gaps: heard.gaps };
  const sentences = spokenSentences(heard.text);
  if (i.asks.length === 1) return { ...allInOne(i.asks[0], sentences), ...more };
  i.tell("Putting each answer in its box…");
  const sorted = await sort(i.workspaceId, i.asks, sentences);
  return sorted ? { ...sorted, ...more } : { answers: {}, rest: heard.text, unsorted: true, ...more };
}

async function sort(workspaceId: string, asks: SaidAsk[], sentences: string[]): Promise<SaidResult | null> {
  const [{ llm, resolveUsableModel }, { quoteForPrompt, QUOTED_MATERIAL_RULE }] = await Promise.all([import("@/lib/llm"), import("@/lib/reach")]);
  const said = numbered(sentences);
  const res = await llm.complete({
    purpose: "article.said", model: await resolveUsableModel("", workspaceId, "article.said"), workspaceId, temperature: 0, timeoutMs: 90_000, maxTokens: 6000,
    system: `${SORT_SYSTEM}${QUOTED_MATERIAL_RULE}`,
    messages: [{ role: "user", content: `${sortQuestions(asks)}\n\nWhat was said:\n${quoteForPrompt("the recording", said, said.length + 1)}` }],
  }).catch((e) => { console.warn(`[said-answers] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  return res && res.provider !== "mock" ? placed(res.content ?? "", asks, sentences) : null;
}
