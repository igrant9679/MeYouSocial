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

export type Attached = { kind: "youtube_url" | "web_url" | "text"; ref: string } | { problem: string };

const count = (n: number) => n.toLocaleString("en-US");

export function readAttached(typed: string): Attached {
  const ref = typed.replace(/\r\n/g, "\n").trim();
  if (!ref) return { problem: "Nothing was attached: paste a link or some text first." };
  if (!/\s/.test(ref)) {
    const url = /^https?:\/\//i.test(ref) ? ref : /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(ref) ? `https://${ref}` : null;
    let host: string | null = null;
    try { host = url ? new URL(url).hostname.toLowerCase() : null; } catch { host = null; }
    if (url && host) return { kind: /(^|\.)(youtube\.com|youtu\.be)$/.test(host) ? "youtube_url" : "web_url", ref: url };
  }
  if (ref.length > PASTED_MAX) {
    return { problem: `Nothing was attached: that text is ${count(ref.length)} characters long, and pasted text can be ${count(PASTED_MAX)}. Save it as a text file and use Upload file instead, or paste the part that matters.` };
  }
  return { kind: "text", ref };
}

export const tooLongMessage = (n: number): string =>
  `Your message wasn't sent: it is ${count(n)} characters long, and one message can be ${count(MESSAGE_MAX)}. Attach the long part under Context instead.`;
