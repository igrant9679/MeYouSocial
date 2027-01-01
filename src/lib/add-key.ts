import { refusalKind } from "@/lib/llm/provider-health";

/**
 * Adding an AI key, for someone who has never had one (2027-01-01): whose key it is, where to get one, and what is said
 * after the key has been tried. Pure; `npm run eval:add-key`. The one call that tries it is `probeKey` (lib/llm/index.ts),
 * the actions are in app/actions/api-keys.ts and the box is components/AddAiKey.tsx.
 */

export type WriterId = "google" | "anthropic" | "openrouter";
/** The providers whose key is tried as it is saved. OpenAI only makes pictures, so its model list is read instead. */
export type TriedId = WriterId | "openai";
export const TRIED: readonly TriedId[] = ["google", "anthropic", "openrouter", "openai"];
export const isTried = (p: string): p is TriedId => (TRIED as readonly string[]).includes(p);

export const KEY_NAME: Record<TriedId, string> = { google: "Google", anthropic: "Anthropic", openrouter: "OpenRouter", openai: "OpenAI" };
/** Where credit is added. */
const CREDIT: Record<TriedId, string> = {
  google: "aistudio.google.com", anthropic: "console.anthropic.com/settings/billing", openrouter: "openrouter.ai/settings/credits", openai: "platform.openai.com/settings/organization/billing",
};

export type KeyGuide = { id: WriterId; title: string; gives: string; page: { label: string; href: string }; steps: string[]; note: string };
/** Three ways to get a key that writes. No prices: they change, and the company's own page has them. */
export const KEY_GUIDES: KeyGuide[] = [
  {
    id: "google", title: "Google (Gemini)", gives: "Writes, and makes pictures and video: one key for everything.",
    page: { label: "Google AI Studio", href: "https://aistudio.google.com/apikey" },
    steps: ["Sign in with a Google account.", "Press Create API key and copy the key."],
    note: "Pictures and video work only once billing is set up there. Writing has a small free allowance, which Publisher can use up quickly.",
  },
  {
    id: "anthropic", title: "Anthropic (Claude)", gives: "Writes. For pictures add a Google or OpenAI key later, for video a Google key.",
    page: { label: "the Claude Console", href: "https://console.anthropic.com/settings/keys" },
    steps: ["Sign up or sign in.", "Add some credit under Billing. A key without credit can't write.", "Press Create Key and copy it. It is shown only once."],
    note: "This is separate from a Claude Pro plan, which doesn't pay for it.",
  },
  {
    id: "openrouter", title: "OpenRouter", gives: "Writes, with models from many companies on one account.",
    page: { label: "OpenRouter", href: "https://openrouter.ai/settings/keys" },
    steps: ["Sign up or sign in.", "Add some credit under Credits.", "Press Create key, give it a spending limit if you like, and copy it."],
    note: "For pictures and video add a Google key later.",
  },
];

/** Whose key this is, by how it starts, or null. ⚠ Google's forms aren't fixed, so null never means "not a key". */
export function whoseKey(value: string): TriedId | null {
  const v = value.trim();
  if (v.startsWith("sk-ant-")) return "anthropic";
  if (v.startsWith("sk-or-")) return "openrouter";
  if (/^(AIza|AQ\.)/.test(v)) return "google";
  return /^sk-(proj|svcacct|admin)-/.test(v) ? "openai" : null;
}

const an = (name: string) => `${/^[AEIO]/.test(name) ? "an" : "a"} ${name}`;
/** A key pasted in another company's box, said so. ⚠ Google's form is also that of its YouTube key. Null when nothing is clearly wrong. */
export function wrongBox(provider: string, value: string): string | null {
  const whose = whoseKey(value);
  if (!whose || whose === provider || (whose === "google" && provider === "youtube")) return null;
  const name = KEY_NAME[whose];
  return `Not saved: this is ${an(name)} key. Paste it in the ${name} box${whose === "openai" ? ", which is for pictures" : ""}.`;
}

export const UNKNOWN_KEY = "Not saved: it isn't clear whose key this is. Google's usually start with AIza or AQ., Anthropic's with sk-ant- and OpenRouter's with sk-or-. Copy the whole key again, or paste it in its company's own box further down.";
export const OPENAI_CANT_WRITE = "Not saved: this is an OpenAI key, which makes pictures here but can't write. Paste it in the OpenAI box further down, and add a Google, Anthropic or OpenRouter key for writing.";

/** `rejected` = the company doesn't know the key. `away` = it knows it and turned the call away. `silent` = no clear answer. */
export type KeyAnswer = "works" | "rejected" | "away" | "credits" | "quota" | "model" | "silent";

/** What a failed call says about the key. ⚠ Only a plain "I don't know this key" is `rejected`: refusing a good key is worse than keeping a bad one. */
export function answerOf(why: string): Exclude<KeyAnswer, "works"> {
  const kind = refusalKind(why);
  if (kind !== "key") return kind ?? "silent";
  return /\b401\b|not valid|API_KEY_INVALID|invalid.{0,10}api.?key|incorrect api key|authentication_error/i.test(why) ? "rejected" : "away";
}

/** The words inside a company's error answer, which is often JSON, in JSON, and cut short. */
export function plainWhy(why: string): string {
  const s = why.replace(/\\+n/g, " ").replace(/\\/g, "");
  const inner = [...s.matchAll(/"message":\s*"([^"{]+)/g)].at(-1)?.[1];
  return (inner ?? (/[{}]/.test(s) ? "" : s.replace(/^\w* ?\d{3}:? /, ""))).replace(/\s+/g, " ").trim();
}

/**
 * What writes in the workspace once a key has answered: a model on this key (`here`), one on another company's (`other`), on
 * our own AI until the first payment (`trial`), one its company (`by`) turns away (`stuck`), or this key's model, which took
 * over from that one just now (`moved`).
 */
export type Writes = { label: string; state: "here" | "other" | "trial" | "stuck" | "moved"; by?: string };
const WRITES: Record<Writes["state"], (w: Writes) => string> = {
  here: (w) => `Publisher writes with ${w.label} here.`,
  other: (w) => `Publisher still writes with ${w.label} here. To change that, pick a model under Settings → Workspace.`,
  trial: (w) => `During the free trial Publisher goes on writing with ${w.label}, on our AI. From your first payment it writes on your own key.`,
  stuck: (w) => `But this workspace is set to ${w.label}, and ${w.by} turns its key away, so nothing is written yet. Pick another model under Settings → Workspace.`,
  moved: (w) => `Publisher now writes with ${w.label} here, because ${w.by} turns its key away. You can change that under Settings → Workspace.`,
};

/**
 * The sentence after a key was tried: `saving` = it is being saved now, over another one (`replaces`) or not; else it was here already.
 * `kept` = it wasn't saved, because it can't write and something here does.
 */
export function checkSays(p: TriedId, answer: KeyAnswer, opt: { saving: boolean; replaces?: boolean; why?: string; writes?: Writes | null; kept?: boolean }): { ok: boolean; text: string } {
  const name = KEY_NAME[p];
  const saved = opt.kept ? "Not saved: " : opt.saving ? "Saved, but " : "";
  const then = opt.kept ? "Then paste the key again. Until then Publisher goes on writing as it did." : "Then press Check it beside the key.";
  const says = opt.why ? ` ${name} says: ${opt.why.replace(/[.\s]+$/, "")}.` : "";
  switch (answer) {
    case "works": {
      const head = `${opt.saving ? "Saved, and it works" : "It works"}: ${name} ${p === "openai" ? "accepts this key" : "answered on this key"}.`;
      if (p === "openai" || !opt.writes) return { ok: true, text: head };
      return { ok: opt.writes.state !== "stuck", text: `${head} ${WRITES[opt.writes.state](opt.writes)}` };
    }
    case "rejected":
      return { ok: false, text: opt.saving
        ? `Not saved: ${name} doesn't know this key. Copy the whole key again, or make a new one.${opt.replaces ? " The key that was here stays." : ""}`
        : `${name} no longer accepts this key. Make a new one there and paste it here.` };
    case "credits":
      return { ok: false, text: `${saved}${name} won't work on ${opt.saving ? "it" : "this key"} yet: the account has no credit, or no payment set up. Add it at ${CREDIT[p]}. ${then}` };
    case "quota":
      return { ok: false, text: `${saved}${name} says ${opt.saving ? "its" : "this key's"} account is over its limit right now. Wait a little, or raise the limit at ${CREDIT[p]}. ${then}` };
    case "away":
      return { ok: false, text: `${saved}${name} turned the test away.${says}${opt.kept ? " Publisher goes on writing as it did." : ""}` };
    case "model":
      return { ok: false, text: `${saved}${name} doesn't offer this key the model Publisher tried.${says}` };
    case "silent":
      return { ok: false, text: `${saved}${name} gave no clear answer just now, so ${opt.saving ? "it" : "the key"} hasn't been tried. Press Check it beside the key in a minute.` };
  }
}
