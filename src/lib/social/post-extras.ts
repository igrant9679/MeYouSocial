/**
 * Three more kinds of post (2026-12-30, the owner's five next steps, the second): a PDF on LinkedIn, shown as pages people
 * swipe through; a poll on LinkedIn or X; collaborators and tagged people on Instagram. Pure, and safe in the browser;
 * `npm run eval:post-extras`. Read in Zernio's docs 2026-12-30.
 *
 * Each belongs to ONE network, on its card in Compose, so the others keep the post's pictures: a leg with a poll sends no
 * file at all, a leg with a PDF sends the PDF alone (`legFiles`). ⚠ Neither network takes them beside pictures, and Zernio
 * would refuse the post, so every reader of a leg's files asks `legFiles`.
 *
 *   linkedin.poll   { question ≤ 140, options 2–4 of ≤ 30, duration ONE_DAY | THREE_DAYS | SEVEN_DAYS | FOURTEEN_DAYS }
 *   twitter.poll    { options 2–4 of ≤ 25, duration_minutes 5–10080 } — version 2 spells it durationMinutes. The text asks.
 *   linkedin        a media item of type "document" (PDF) and documentTitle, which LinkedIn requires
 *   instagram       collaborators (≤ 3 usernames, never a Story), userTags [{ username, x, y }] — a photo needs x and y
 */

export type PollOptions = { question: string; choices: string[]; days: number };
export type PostDocument = { key: string; name: string; title: string };

type Extras = { poll?: PollOptions; document?: PostDocument; instagram?: { collaborators?: string[]; tags?: string[] } };

// ── Polls ────────────────────────────────────────────────────────────────────

type PollRules = { choice: number; question: number | null; days: readonly number[] };
const POLL_RULES: Record<string, PollRules> = {
  linkedin: { choice: 30, question: 140, days: [1, 3, 7, 14] },
  twitter: { choice: 25, question: null, days: [1, 3, 7] },
};
export const POLL_CHOICES_MAX = 4;

/** What this network's poll takes, or null when it takes none. */
export const pollRules = (provider: string): PollRules | null => POLL_RULES[provider.trim().toLowerCase()] ?? null;

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();

/** A poll as a form or a saved post holds it, half-written ones included: a draft may be finished later. */
export function readPoll(provider: string, v: unknown): PollOptions | null {
  const rules = pollRules(provider);
  if (!rules || !v || typeof v !== "object") return null;
  const p = v as Partial<PollOptions>;
  const choices = (Array.isArray(p.choices) ? p.choices : []).map((c) => line(c, 100)).filter(Boolean).slice(0, POLL_CHOICES_MAX);
  const days = Number(p.days);
  return { question: rules.question ? line(p.question, 300) : "", choices, days: rules.days.includes(days) ? days : 7 };
}

const firstLine = (text: string) => text.split("\n").find((l) => l.trim())?.trim() ?? "";
/** The question people see: LinkedIn's own field, blank = the text's first line; on X it is the text. */
export const pollQuestion = (provider: string, poll: PollOptions, text: string): string =>
  pollRules(provider)?.question ? poll.question || firstLine(text) : text.trim();

function pollProblem(provider: string, label: string, poll: PollOptions, text: string): string | null {
  const rules = pollRules(provider)!;
  if (poll.choices.length < 2) return `The ${label} poll needs at least two choices.`;
  const long = poll.choices.find((c) => c.length > rules.choice);
  if (long) return `“${long}” is too long for a ${label} poll: a choice takes ${rules.choice} characters.`;
  if (new Set(poll.choices.map((c) => c.toLowerCase())).size < poll.choices.length) return `Two choices of the ${label} poll are the same.`;
  const q = pollQuestion(provider, poll, text);
  if (!q) return rules.question ? `The ${label} poll needs a question.` : `Write the poll's question in the post: ${label} shows the text above the choices.`;
  if (rules.question && q.length > rules.question) return `The ${label} poll's question is ${q.length} characters, and it takes ${rules.question}. Write a shorter one on its card.`;
  return null;
}

const LINKEDIN_DAYS: Record<number, string> = { 1: "ONE_DAY", 3: "THREE_DAYS", 7: "SEVEN_DAYS", 14: "FOURTEEN_DAYS" };

// ── People on Instagram ──────────────────────────────────────────────────────

export const COLLABORATORS_MAX = 3;
export const TAGS_MAX = 20;
const HANDLE = /^[a-z0-9._]{1,30}$/;

/** Usernames as someone types them: "@a, @b", one a line, or a profile's address. What can't be one is kept, to be named. */
export function readPeople(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.slice(0, 2000).split(/[,;\n]+|\s+(?=@)/)) {
    const name = part.trim().replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, "").replace(/[/?].*$/, "").replace(/^@/, "").trim().slice(0, 60);
    const h = name.toLowerCase();
    if (h && !out.includes(h)) out.push(h);
  }
  return out.slice(0, 40);
}

function peopleProblem(people: { collaborators?: string[]; tags?: string[] }, story: boolean): string | null {
  const collaborators = people.collaborators ?? [], tags = people.tags ?? [];
  const bad = [...collaborators, ...tags].find((h) => !HANDLE.test(h));
  if (bad) return `“${bad}” isn't an Instagram username. Write it as in the profile's address, with a comma between two.`;
  if (collaborators.length && story) return "A Story can't have collaborators. Publish it as Feed or Reel, or take them off.";
  if (collaborators.length > COLLABORATORS_MAX) return `Instagram takes ${COLLABORATORS_MAX} collaborators, and this post names ${collaborators.length}.`;
  if (tags.length > TAGS_MAX) return `Instagram takes ${TAGS_MAX} tagged people, and this post names ${tags.length}.`;
  return null;
}

/** Where a tag sits on the first picture: along the foot, four to a row. Video ignores the place. */
const spot = (i: number) => ({ x: Math.round((((i % 4) + 1) / 5) * 100) / 100, y: Math.round((0.9 - Math.floor(i / 4) * 0.12) * 100) / 100 });

// ── A leg as a whole ─────────────────────────────────────────────────────────

/** The files a leg sends: none beside a poll, its PDF alone when it has one, else `files`. */
export function legFiles(o: Extras, files: string[]): string[] {
  if (o.poll) return [];
  return o.document ? [o.document.key] : files;
}

/** Why this leg can't go out as asked, or null. `text` is what the network will be sent. */
export function extrasProblem(provider: string, label: string, o: Extras & { thread?: unknown }, text: string, story: boolean): string | null {
  if (o.poll && o.document) return `${label} takes a poll or a PDF, not both.`;
  if (o.poll && o.thread) return `A ${label} poll can't go out as a thread. Turn one of them off.`;
  if (o.poll && pollRules(provider)) return pollProblem(provider, label, o.poll, text);
  return o.instagram ? peopleProblem(o.instagram, story) : null;
}

/** Zernio's fields for them, by version 1's names (version 2's are the same but for X's minutes: zernio/v2-shapes.ts). */
export function extrasData(provider: string, o: Extras, text: string, story: boolean): Record<string, unknown> {
  const p = provider.trim().toLowerCase();
  if (o.poll && p === "linkedin") return { poll: { question: pollQuestion(p, o.poll, text), options: o.poll.choices, duration: LINKEDIN_DAYS[o.poll.days] ?? "SEVEN_DAYS" } };
  if (o.poll && p === "twitter") return { poll: { options: o.poll.choices, duration_minutes: o.poll.days * 1440 } };
  if (o.document && p === "linkedin") return { documentTitle: o.document.title || o.document.name };
  if (p === "instagram" && o.instagram) {
    const { collaborators, tags } = o.instagram;
    return {
      ...(collaborators?.length && !story ? { collaborators } : {}),
      ...(tags?.length ? { userTags: tags.map((username, i) => ({ username, ...spot(i) })) } : {}),
    };
  }
  return {};
}

/** The same, for people: the post's page, a client's approval page, the preview. */
export function extrasLines(provider: string, o: Extras, text: string): { label: string; value: string }[] {
  const at = (names: string[]) => names.map((n) => `@${n}`).join(", ");
  return [
    ...(o.poll ? [{ label: "Poll", value: `${pollRules(provider)?.question ? `${pollQuestion(provider, o.poll, text)} ` : ""}${o.poll.choices.map((c) => `“${c}”`).join(" · ")} (open ${o.poll.days === 1 ? "1 day" : `${o.poll.days} days`})` }] : []),
    ...(o.document ? [{ label: "PDF", value: o.document.title || o.document.name }] : []),
    ...(o.instagram?.collaborators?.length ? [{ label: "Collaborators invited", value: at(o.instagram.collaborators) }] : []),
    ...(o.instagram?.tags?.length ? [{ label: "People tagged", value: at(o.instagram.tags) }] : []),
  ];
}

/** Every account sends its own poll or PDF, so a picture made for the post would reach nobody. */
export const needsNoPicture = (legs: Extras[]): boolean => legs.length > 0 && legs.every((o) => o.poll || o.document);

// ── The PDF itself ───────────────────────────────────────────────────────────

/** Why these bytes can't go to LinkedIn as a document, or null. */
export function pdfProblem(bytes: Uint8Array): string | null {
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  if (!head.includes("%PDF-")) return "That file doesn't read as a PDF.";
  // The trailer names the lock. A PDF that only mentions the word inside a page is compressed there, not in plain sight.
  const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(tail)) return "That PDF is locked with a password or permissions, and LinkedIn can't show it. Save an open copy.";
  return null;
}

export const documentTitle = (typed: unknown, fileName: string): string => line(typed, 100) || line(fileName.replace(/\.pdf$/i, ""), 100) || "Document";
