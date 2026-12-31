import { amountsIn, hardIn, inventedIn } from "@/lib/draft-claims";
import type { CaptionItem, Flag } from "@/lib/caption-studio/checks";
import type { ScenarioInput } from "@/lib/caption-studio/prompts";

/**
 * What a caption states that nobody gave its writer (2026-12-31): a holiday invites a statistic from memory ("2.2 billion
 * people …"), and a batch of twenty goes out at one press. Each is shown with its caption, and the caption waits in the
 * batch until a person says it's true, changes it or has it written again. Pure; `npm run eval:caption-claims`.
 *
 * ⚠ It only points: no caption is changed by it, and the words a person types themselves are theirs, never asked about.
 */

/** What a person typed for this one caption: its day and note, its image, the event. Never another caption's note. */
export function typedFor(input: ScenarioInput, n: number): string {
  const own = (() => {
    switch (input.scenario) {
      case "special_days": { const d = input.days[n]; return d ? [d.name, d.date, d.note] : []; }
      case "campaign": return [input.campaign];
      case "images": return [input.campaign, input.images[n]?.description];
      case "countdown": return [input.event, input.stages[n]];
    }
  })();
  return [...own, input.notes].filter(Boolean).join("\n");
}

const isYear = (amount: string) => /^20\d\d$/.test(amount);

/**
 * The sentences of `text` that state a figure, a study or a customer's result found neither in what was typed for it nor
 * in what the company says about itself. ⚠ A figure typed for this very text counts whatever words stand around it: event
 * details are notes ("100 seats. Tickets $15."), and no caption repeats their wording. A study or a customer story doesn't.
 */
export function claimsOf(text: string, typed: string, company: string): string[] {
  const has = amountsIn(typed);
  return [...new Set(inventedIn(text, `${typed}\n${company}`))].filter((s) => {
    const figures = amountsIn(s).filter((f) => !isYear(f));
    return hardIn(s) || !figures.length || !figures.every((f) => has.includes(f));
  });
}

export type Checked = CaptionItem & { /** Sentences a person has said are true, or typed themselves. */ fine?: string[] };

const wordsOf = (c: CaptionItem) => [c.header, c.body, c.x].join("\n");

/** What this caption still has to be asked about. */
export const openClaims = (c: Checked, typed: string, company: string): string[] =>
  claimsOf(wordsOf(c), typed, company).filter((s) => !(c.fine ?? []).includes(s));

/** What a person has settled by saving: what they typed themselves, and, with "It's true" ticked, everything they were shown. */
export function fineAfter(before: Checked, after: Checked, ticked: boolean, typed: string, company: string): string[] {
  const shown = openClaims(before, typed, company), now = openClaims(after, typed, company);
  return [...new Set([...(before.fine ?? []), ...now.filter((s) => ticked || !shown.includes(s))])];
}

export const claimFlag = (said: string[]): Flag => ({
  code: "claim",
  text: `Nobody gave the AI this: ${said.map((s) => `“${s}”`).join(" ")} The caption stays here until you say it's true, change it, or press Rewrite this one.`,
});

/** For the caption's next writing. */
export const leaveOut = (said: string[]): string =>
  said.length ? `Nobody gave a source for this, so leave it out: ${said.map((s) => `"${s}"`).join(" ")} State no other figure, study, quotation or customer result in its place.` : "";
