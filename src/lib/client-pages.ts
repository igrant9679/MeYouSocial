/**
 * One page for each client (2026-12-27, the owner's "Start the one page for each client"): the decisions, pure;
 * `npm run eval:client-pages`. A client has ONE standing address, `/c/<token>`, that lists what waits for their answer
 * and the reports they may read. Reads and writes are in lib/client-pages-data.ts.
 *
 * ⚠ A client sees only what an admin gave them: a post or an article sent to them (a ShareLink with their `clientId`),
 *   and a report ticked for them. Nothing appears on the page by itself.
 */

export const CLIENTS_PATH = "/setup/clients";
export const MAX_CLIENTS = 50;
/** Links open at once in a workspace, every kind together — the same limit the single links have. */
export const MAX_OPEN_LINKS = 50;

export type ItemKind = "post-approval" | "article-approval";
export const ITEM_KINDS: ItemKind[] = ["post-approval", "article-approval"];

/** A stored JSON list of ids or keys: strings only, each once. A broken value is an empty list. */
export function parseKeys(raw: string | null | undefined): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))] : [];
  } catch {
    return [];
  }
}

/** One address, or null when it isn't one. Deliberately plain: a client has one email, not a list. */
export function cleanEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return e.length <= 200 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]+$/.test(e) ? e : null;
}

/** The form's fields: what to store, or what is wrong. */
export function readClient(f: { name: string; email: string }): { name: string; email: string | null } | { error: string } {
  const name = f.name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return { error: "Give the client a name. They see it on their page." };
  if (!f.email.trim()) return { name, email: null };
  const email = cleanEmail(f.email);
  return email ? { name, email } : { error: "That email address doesn't look right. Enter one address, or leave it empty." };
}

export type WaitingItem = { linkId: string; kind: ItemKind; title: string; goesTo: string; plannedAt: Date | null; sentAt: Date; expiresAt: Date };

/** The soonest planned first, because it needs its answer first; then those with no time ahead, the oldest sent first. */
export function orderItems<T extends Pick<WaitingItem, "linkId" | "plannedAt" | "sentAt">>(items: T[], now: Date): T[] {
  const ahead = (i: T) => (i.plannedAt && i.plannedAt > now ? i.plannedAt.getTime() : Infinity);
  return [...items].sort((a, b) => {
    const x = ahead(a);
    const y = ahead(b);
    if (x !== y) return x < y ? -1 : 1;
    return a.sentAt.getTime() - b.sentAt.getTime() || (a.linkId < b.linkId ? -1 : 1);
  });
}

/** The page's heading over the waiting list. */
export function waitingLine(n: number): string {
  if (!n) return "Nothing is waiting for you";
  return n === 1 ? "1 thing waits for your answer" : `${n} things wait for your answer`;
}

/** A row's second line on the client's page. */
export function itemLine(i: Pick<WaitingItem, "kind" | "goesTo" | "plannedAt">, now: Date, fmt: (d: Date) => string): string {
  const what = i.kind === "article-approval" ? "Article" : "Post";
  const parts = [i.goesTo ? `${what} for ${i.goesTo}` : what];
  if (i.plannedAt && i.plannedAt > now) parts.push(`planned for ${fmt(i.plannedAt)}`);
  return parts.join(" · ");
}

export type Answer = "approved" | "changes";
export const isAnswer = (v: unknown): v is Answer => v === "approved" || v === "changes";
export const ANSWER_WORD: Record<Answer, string> = { approved: "Approved", changes: "You asked for changes" };
/** The same, as the team reads it. */
export const ANSWER_TEAM: Record<Answer, string> = { approved: "approved", changes: "asked for changes" };

/** What the client's page says after an answer. ⚠ The address carries the KEY, never the sentence: a link anyone can
 *  make must not be able to put words on a page that wears the company's logo. */
export const DID: Record<Answer, string> = {
  approved: "Approved, thank you. The team has been told.",
  changes: "Your note has gone to the team. Thank you.",
};

/** How a finished link ended, for the admin's record. */
export function endedLine(l: { answer: string | null; answeredAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date, fmt: (d: Date) => string): string {
  if (isAnswer(l.answer)) return `${ANSWER_TEAM[l.answer]}${l.answeredAt ? ` ${fmt(l.answeredAt)}` : ""}`;
  if (l.revokedAt) return "taken back";
  return l.expiresAt <= now ? "ran out unanswered" : "open";
}

/** `post:<id>` / `article:<id>`, as the send form's ticks carry them. Anything else is dropped. */
export function readPicks(raw: string[]): { kind: ItemKind; id: string }[] {
  const out = new Map<string, { kind: ItemKind; id: string }>();
  for (const r of raw) {
    const m = /^(post|article):([a-z0-9]{6,40})$/i.exec(r);
    if (m) out.set(r, { kind: m[1] === "post" ? "post-approval" : "article-approval", id: m[2] });
  }
  return [...out.values()];
}

/** What sending did, said once. */
export function sentLine(name: string, sent: number, gone: number, over: number): string {
  const s = sent === 0 ? "Nothing was sent" : `${sent === 1 ? "1 item is" : `${sent} items are`} now on ${name}'s page`;
  const why = [
    gone ? `${gone} ${gone === 1 ? "wasn't" : "weren't"} waiting any more, or already went to a client` : "",
    over ? `${over} ${over === 1 ? "was" : "were"} left out, because a workspace can have ${MAX_OPEN_LINKS} links open at once` : "",
  ].filter(Boolean);
  return `${s}.${why.length ? ` ${why.join("; ")}.` : ""}`;
}

/** Whether a scheduled report may go to this client: an address, and the report still ticked for them. */
export function mayReceive(c: { email: string | null; reports: string }, reportKey: string): boolean {
  return !!c.email && parseKeys(c.reports).includes(reportKey);
}

/** The Clients page with one client open. */
export function clientsHref(open?: string | null): string {
  return open ? `${CLIENTS_PATH}?open=${encodeURIComponent(open)}` : CLIENTS_PATH;
}
