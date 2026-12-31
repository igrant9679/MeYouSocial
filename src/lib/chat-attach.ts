/**
 * What a person attaches to a script's chat, told by what they typed: a YouTube link, a page's address, or words.
 * Pure (`npm run eval:press-says`). The form used to ask "YouTube URL / Web URL / Pasted text" with the first one
 * ticked, so pasted words went in as a video nobody could open, on one line, and more than 4,000 characters went nowhere.
 */

/** What an attached item is called in the list: the file's name, the link, or how the pasted words begin. */
export function contextName(c: { kind: string; ref: string; metadata?: string | null }): string {
  if (c.kind === "upload") {
    try { const t = (JSON.parse(c.metadata || "{}") as { title?: unknown }).title; if (typeof t === "string" && t.trim()) return t.trim().slice(0, 120); } catch { /* no name kept */ }
    return "An uploaded file";
  }
  return c.ref.replace(/\s+/g, " ").trim().slice(0, 120);
}

/** A message in the chat. */
export const MESSAGE_MAX = 10_000;
/** Pasted words: as many as an attached file gives the AI (lib/chat-context.ts). */
export const PASTED_MAX = 12_000;

/** No address is longer; more than this without a space is text. */
const LINK_MAX = 2_000;

export type Attached = { kind: "youtube_url" | "web_url" | "text"; ref: string } | { problem: string };

const count = (n: number) => n.toLocaleString("en-US");

/** "Node.js" and "notes.txt" are words, not addresses, unless something follows them. */
const FILE_LIKE = /^[^/]+\.(js|ts|tsx|jsx|py|md|txt|pdf|docx?|xlsx?|pptx?|csv|json|html?|css|png|jpe?g|gif|zip|mp[34]|exe)$/i;

/** One word as the link it is, or null. */
function linkIn(word: string): { kind: "youtube_url" | "web_url"; ref: string } | null {
  if (!word || /\s/.test(word) || word.length > LINK_MAX) return null;
  const url = /^https?:\/\//i.test(word) ? word : /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#]\S*)?$/i.test(word) && !FILE_LIKE.test(word) ? `https://${word}` : null;
  try {
    const host = url ? new URL(url).hostname.toLowerCase() : null;
    return url && host ? { kind: /(^|\.)(youtube\.com|youtu\.be)$/.test(host) ? "youtube_url" : "web_url", ref: url } : null;
  } catch {
    return null;
  }
}

/** How many links one press attaches. */
export const LINKS_MAX = 10;

/**
 * Everything that was pasted: a list of links is one item each, and so is a link shared with a few words around it, beside
 * the words. ⚠ Words with links among them used to go in as text only: the AI saw the address and never the page.
 */
export function readAllAttached(typed: string): { items: Exclude<Attached, { problem: string }>[] } | { problem: string } {
  const words = typed.match(/\S+/g) ?? [];
  const found = (from: string[]) => [...new Map(from.flatMap((w) => linkIn(w) ?? []).map((l) => [l.ref, l])).values()];
  if (words.length && words.every(linkIn)) {
    const links = found(words);
    return links.length > LINKS_MAX ? { problem: `Nothing was attached: that is ${links.length} links, and ${LINKS_MAX} can go in at a time.` } : { items: links };
  }
  const text = readAttached(typed);
  if ("problem" in text) return text;
  // Long text is a document that happens to have links in it; a short note is somebody sharing them.
  const shared = typed.length > SHARE_MAX ? [] : found(words.map((w) => w.replace(/^[(\["'<]+/, "").replace(/[)\].,;:!?"'>]+$/, "")).filter((w) => /^https?:/i.test(w))).slice(0, LINKS_MAX);
  return { items: [text, ...shared] };
}
/** A link with a few words around it, as a phone's Share makes it. */
const SHARE_MAX = 600;

export function readAttached(typed: string): Attached {
  const ref = typed.replace(/\r\n/g, "\n").trim();
  if (!ref) return { problem: "Nothing was attached: paste a link or some text first." };
  const link = linkIn(ref);
  if (link) return link;
  if (ref.length > PASTED_MAX) {
    return { problem: `Nothing was attached: that text is ${count(ref.length)} characters long, and pasted text can be ${count(PASTED_MAX)}. Save it as a text file and use Upload file instead, or paste the part that matters.` };
  }
  return { kind: "text", ref };
}

export const tooLongMessage = (n: number): string =>
  `Your message wasn't sent: it is ${count(n)} characters long, and one message can be ${count(MESSAGE_MAX)}. Attach the long part under Context instead.`;
