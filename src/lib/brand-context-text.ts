/**
 * The words a generation is given about the company — pure text, no database.
 *
 * `brandContextBlock` (lib/motifs.ts) reads the rows and hands them to `renderBrandContext`; the Brand page's
 * "What the writer is told" hands it the page's unsaved values. One builder, so the preview is the prompt, word
 * for word, and never a copy that drifts from it.
 *
 * `articleCompanyLine` is how the article drafter (lib/blog-autopilot.ts) states the company. Other surfaces say
 * the company in fewer words; the brand lines below it are the same everywhere.
 */

/** Total characters of document text any one prompt may carry. */
export const BRAND_DOC_CONTEXT_BUDGET = 6_000;

/** At most this many facts reach a prompt, the owner's first ones (by position, both kinds together). */
export const BRAND_FACTS_IN_PROMPT = 60;

/** At most this many documents reach a prompt, the oldest first. */
export const BRAND_DOCS_IN_PROMPT = 10;

export type ContextFact = { kind: string; title: string; detail: string | null; subject: string | null };
export type ContextDoc = { name: string; text: string | null };

/**
 * Everything about this company a generation must be told rather than guess: house tone rules, what makes the
 * company different, what its products actually do, and the text of its own documents. Null when there is none.
 *
 * ⚠ Ordering is the owner's, and truncation is from the BOTTOM: `facts` come in the owner's order, so a budget
 * squeeze drops the least important fact, never a random one. Documents come last because they're the longest
 * and the most diluted per token.
 */
export function renderBrandContext(input: { tone: string | null | undefined; facts: ContextFact[]; /** `storiesBlock` (lib/customer-stories.ts). */ stories?: string | null; docs: ContextDoc[] }): string | null {
  const parts: string[] = [];

  const tone = input.tone?.trim();
  if (tone) {
    parts.push(`Brand tone guardrails (hard rules, they override style preferences):\n${tone.slice(0, 1500)}`);
  }

  const line = (f: ContextFact) => `- ${f.subject ? `${f.subject}: ` : ""}${f.title}${f.detail ? ` — ${f.detail}` : ""}`;

  const diffs = input.facts.filter((f) => f.kind === "differentiator");
  if (diffs.length) {
    parts.push(
      `What makes this company different (use these as the substance of any claim about it; do not invent others):\n${diffs.map(line).join("\n")}`,
    );
  }

  const features = input.facts.filter((f) => f.kind === "feature");
  if (features.length) {
    parts.push(
      `Products and services, with what each actually does (describe only these capabilities; never promise one that isn't listed):\n${features.map(line).join("\n")}`,
    );
  }

  if (input.stories) parts.push(input.stories);

  const docs = input.docs.filter((d) => (d.text ?? "").trim());
  if (docs.length) {
    // A hard total budget, spent evenly. One 20k-char brand guide must not
    // crowd out the four shorter documents behind it.
    const perDoc = Math.max(600, Math.floor(BRAND_DOC_CONTEXT_BUDGET / docs.length));
    const rendered = docs.map((d) => {
      const text = (d.text ?? "").trim();
      const cut = text.length > perDoc;
      return `--- ${d.name}${cut ? " (excerpt)" : ""} ---\n${cut ? text.slice(0, perDoc) : text}`;
    });
    parts.push(
      `Reference material from this company's own brand documents. It is background, not copy to reuse verbatim, and it does not override the guardrails above:\n${rendered.join("\n\n")}`,
    );
  }

  return parts.length ? parts.join("\n\n") : null;
}

/**
 * The article drafter's sentence about the company. Null without a description: industry and audience are only
 * ever sent beside one.
 */
export function articleCompanyLine(org: { description: string | null | undefined; industry: string | null | undefined; audience: string | null | undefined } | null | undefined): string | null {
  const description = org?.description?.trim();
  if (!description) return null;
  const industry = org?.industry?.trim();
  const audience = org?.audience?.trim();
  return `About the organization this blog belongs to (ground every claim in this): ${description}${industry ? ` Industry: ${industry}.` : ""}${audience ? ` Primary audience: ${audience}.` : ""}`;
}
