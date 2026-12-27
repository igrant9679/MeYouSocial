import { createHash } from "node:crypto";

/**
 * Notices to other tools (roadmap step 5, 2026-12-26): what is said, and how one is recognised. When an article or a
 * social post goes out or fails, each address a workspace gave gets a signed POST, so Zapier, Make or a client's own
 * system can follow Publisher. Pure; lib/outgoing/send.ts stores the addresses and sends.
 * ⚠ Other people's systems read these shapes: add fields, never rename one.
 */

export const HOOK_EVENTS = ["article.published", "article.failed", "post.published", "post.failed"] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

export const EVENT_LABEL: Record<HookEvent, string> = {
  "article.published": "An article went live, or a live one was updated",
  "article.failed": "An article couldn't be published",
  "post.published": "A social post went out",
  "post.failed": "A social post didn't go out on one or more accounts",
};

/** The most addresses one workspace may have. */
export const MAX_HOOKS = 5;
/** Tries before giving up: at once, then about 1, 4, 16, 60 and 60 minutes later. */
export const DELIVERY_TRIES = 6;

export type HookAbout = { name: string; events: HookEvent[]; on: boolean; at: string };

/** A stored address's settings, or null when unreadable. An unknown event name is dropped, never guessed at. */
export function parseAbout(raw: string | null | undefined): HookAbout | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<HookAbout>;
    if (!v || typeof v.name !== "string") return null;
    const events = Array.isArray(v.events) ? HOOK_EVENTS.filter((e) => (v.events as string[]).includes(e)) : [];
    return { name: v.name, events, on: v.on !== false, at: typeof v.at === "string" ? v.at : "" };
  } catch {
    return null;
  }
}

export type HookPart = "webhook_url" | "webhook_secret" | "about";
/** `hook.<id>:webhook_url` and `:webhook_secret` are sealed by the keyring, by their names (lib/keyring.ts). */
export const hookKey = (id: string, part: HookPart) => `hook.${id}:${part}`;
export function parseHookKey(key: string): { id: string; part: HookPart } | null {
  const m = /^hook\.([a-z0-9]{6,20}):(webhook_url|webhook_secret|about)$/.exec(key);
  return m ? { id: m[1], part: m[2] as HookPart } : null;
}

/** Why a typed address can't be used, or null. Where it leads is checked when something is sent (lib/net/safe-fetch). */
export function addressProblem(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return "That isn't a web address. It starts with https://."; }
  if (u.protocol !== "https:") return "The address must start with https://, so nobody on the way can read what is sent.";
  if (u.username || u.password) return "Leave the user name and password out of the address.";
  return raw.length > 1000 ? "That address is too long." : null;
}

/** Enough of an address to know it by, without the part that lets anyone post to it. */
export function shownAddress(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.length > 1 || u.search ? `${u.host}/…` : u.host;
  } catch { return "an address that can't be read"; }
}

export type OutgoingEvent = {
  id: string; type: HookEvent | "test"; at: string;
  workspace: { id: string; name: string };
  data: Record<string, unknown>;
};

export type ArticleFacts = { id: string; title: string; focusKeyword: string | null; publishedUrl: string | null; publishedAt: Date | null };

export function articleData(a: ArticleFacts, base: string, extra: { updated?: boolean; reason?: string } = {}): Record<string, unknown> {
  return {
    article: { id: a.id, title: a.title, keyword: a.focusKeyword, url: a.publishedUrl, publishedAt: a.publishedAt?.toISOString() ?? null, link: `${base}/blog/${encodeURIComponent(a.id)}` },
    ...(extra.reason === undefined ? { updated: extra.updated === true } : { reason: extra.reason }),
  };
}

export type LegFacts = { id: string; provider: string; accountName: string | null; status: string; platformPostUrl: string | null; error: string | null; postedAt: Date | null };
export type PostFacts = { id: string; text: string; status: string; targets: LegFacts[] };

export function postData(p: PostFacts, base: string): Record<string, unknown> {
  return {
    post: {
      id: p.id, text: p.text, status: p.status, link: `${base}/social/${encodeURIComponent(p.id)}/edit`,
      accounts: p.targets.map((t) => ({
        network: t.provider, account: t.accountName, status: t.status, url: t.platformPostUrl,
        postedAt: t.postedAt?.toISOString() ?? null, reason: t.status === "failed" ? t.error : null,
      })),
    },
  };
}

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/**
 * What a settled post has to say, with a key for each so it is said once: `published` for the accounts it is out on
 * (one that gets there on a later try is news again), `failed` for the ones it isn't. A post still being sent says
 * nothing: nobody knows yet.
 */
export function postEvents(p: PostFacts): Array<{ type: HookEvent; key: string }> {
  if (!["posted", "partial", "failed"].includes(p.status)) return [];
  const ids = (s: string) => p.targets.filter((t) => t.status === s).map((t) => t.id).sort().join(",");
  const out = ids("posted");
  const not = ids("failed");
  return [
    ...(out ? [{ type: "post.published" as const, key: `${p.id}:${short(out)}` }] : []),
    ...(not ? [{ type: "post.failed" as const, key: `${p.id}:${short(not)}` }] : []),
  ];
}

export const failureKey = (articleId: string, reason: string) => `${articleId}:${short(reason)}`;

/** A failure is said again after a day (as the bell does); a success never twice. */
export const repeatsAfterMs = (type: HookEvent): number | null => (type.endsWith(".failed") ? 24 * 3_600_000 : null);

/** Why one address wasn't told, as the job and the admins' notice say it… */
export const notTold = (name: string, why: string) => `“${name}” (Settings → Other tools) wasn't told: ${why}.`;
/** …and as its own card says it, where the name would only repeat the heading. Anything else is left as it is. */
export function shortReason(error: string | null): string | null {
  const why = /wasn't told: ([\s\S]+)$/.exec(error ?? "")?.[1];
  return why ? why.charAt(0).toUpperCase() + why.slice(1) : error;
}

export type SendVerdict = { ok: true; status: number } | { ok: false; gone: boolean; why: string };

/** What an address's answer means. Any 2xx is a yes; 410 is how a tool says it stopped listening for good. */
export function verdictOf(status: number): SendVerdict {
  if (status >= 200 && status < 300) return { ok: true, status };
  if (status === 410) return { ok: false, gone: true, why: "it answered 410: it has stopped listening" };
  if (status >= 300 && status < 400) return { ok: false, gone: false, why: `it answered ${status}, sending us to another address. Give the address it ends at` };
  return { ok: false, gone: false, why: `it answered ${status}` };
}
