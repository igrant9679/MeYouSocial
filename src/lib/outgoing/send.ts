import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { safeFetch } from "@/lib/net/safe-fetch";
import { signBody } from "@/lib/membership/signature";
import { getPublicUrl } from "@/lib/public-url";
import { setWorkspaceSetting } from "@/lib/settings";
import {
  articleData, DELIVERY_TRIES, failureKey, hookKey, notTold, parseAbout, parseHookKey, postData, postEvents, repeatsAfterMs, shortReason, verdictOf,
  type HookAbout, type HookEvent, type OutgoingEvent, type SendVerdict,
} from "@/lib/outgoing/events";

/**
 * Sending notices to other tools (roadmap step 5, 2026-12-26; lib/outgoing/events.ts says what they are).
 *
 * - An address and its signing secret are two sealed settings, `hook.<id>:webhook_url` and `:webhook_secret`; its name
 *   and events are `hook.<id>:about`. So they are encrypted, re-keyed and deleted with everything else a workspace has.
 * - Each notice to each address is one job (`hook.deliver`): it survives a redeploy, is tried DELIVERY_TRIES times and
 *   then tells the admins. The queue lets it run while the workspace is paused — it reports, it doesn't generate.
 * - Signed like the website's calls to us (lib/membership/signature.ts): `X-MeYouSocial-Signature: t=…,v1=…` over
 *   "<t>.<body>", stamped anew at every try. The event's id stays the same, so the other end can drop a repeat.
 * ⚠ Nothing here throws into the caller: a notice must never break the publish it reports on.
 */

const JOB = "hook.deliver";
const TIMEOUT_MS = 10_000;

export type Hook = { id: string; url: string; secret: string; about: HookAbout };

export async function loadHooks(workspaceId: string): Promise<Hook[]> {
  const rows = await db.workspaceSetting.findMany({ where: { workspaceId, key: { startsWith: "hook." } }, select: { key: true, value: true } });
  const by = new Map<string, Partial<Record<string, string>>>();
  for (const r of rows) {
    const k = parseHookKey(r.key);
    if (k) by.set(k.id, { ...by.get(k.id), [k.part]: r.value });
  }
  return [...by.entries()]
    .flatMap(([id, v]) => {
      const about = parseAbout(v.about);
      return about ? [{ id, url: v.webhook_url ?? "", secret: v.webhook_secret ?? "", about }] : [];
    })
    .sort((a, b) => a.about.at.localeCompare(b.about.at));
}

export const newHookId = () => randomBytes(5).toString("hex");
export const saveAbout = (workspaceId: string, id: string, about: HookAbout) => setWorkspaceSetting(workspaceId, hookKey(id, "about"), JSON.stringify(about));

/** One signed POST. No redirect is followed: the signature is for the address a person gave, and that one only. */
export async function postEvent(hook: Pick<Hook, "url" | "secret">, event: OutgoingEvent, send: typeof safeFetch = safeFetch): Promise<SendVerdict> {
  // A secret no key opens reads as empty: unsigned is worse than unsent.
  if (!hook.url || !hook.secret) return { ok: false, gone: false, why: "its address or signing secret can't be read. Remove it and add it again" };
  const body = JSON.stringify(event);
  try {
    const res = await send(hook.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "MeYouSocial-Publisher/1.0",
        "x-meyousocial-signature": signBody(hook.secret, body),
        "x-meyousocial-event": event.type,
        "x-meyousocial-event-id": event.id,
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      maxRedirects: 0,
    });
    await res.body?.cancel().catch(() => {});
    return verdictOf(res.status);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (e instanceof Error && e.name === "TimeoutError") return { ok: false, gone: false, why: "it didn't answer in 10 seconds" };
    if (m === "Too many redirects.") return verdictOf(302);
    return { ok: false, gone: false, why: m === "fetch failed" ? "nothing answered at that address" : m.replace(/\.$/, "") };
  }
}

export async function eventFor(workspaceId: string, type: OutgoingEvent["type"], data: Record<string, unknown>, now = new Date()): Promise<OutgoingEvent> {
  const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
  return { id: `evt_${randomBytes(12).toString("hex")}`, type, at: now.toISOString(), workspace: { id: workspaceId, name: ws?.name ?? "" }, data };
}

/** Queue one event for every address that takes its kind, once per `key`. */
async function announce(workspaceId: string, type: HookEvent, key: string, data: (base: string) => Record<string, unknown>): Promise<number> {
  const hooks = (await loadHooks(workspaceId)).filter((h) => h.about.on && h.about.events.includes(type));
  if (!hooks.length) return 0;
  registerOutgoingJobs();
  const event = await eventFor(workspaceId, type, data((await getPublicUrl()).replace(/\/+$/, "")));
  const again = repeatsAfterMs(type);
  let queued = 0;
  for (const h of hooks) {
    const refId = `${h.id}:${type}:${key}`;
    const said = await db.job.findFirst({ where: { name: JOB, refId, ...(again ? { createdAt: { gte: new Date(Date.now() - again) } } : {}) }, select: { id: true } });
    if (said) continue;
    await jobs.enqueue(JOB, { workspaceId, hookId: h.id, event }, { refId, workspaceId, maxAttempts: DELIVERY_TRIES });
    queued++;
  }
  return queued;
}

const quietly = async (what: string, run: () => Promise<unknown>): Promise<void> => {
  try { await run(); } catch (e) { console.warn(`[outgoing] ${what} not queued:`, e instanceof Error ? e.message : e); }
};

const ARTICLE = { id: true, title: true, focusKeyword: true, publishedUrl: true, publishedAt: true } as const;

/** An article is live on the site: for the first time, or `updated` in place. */
export const tellArticlePublished = (workspaceId: string, articleId: string, updated: boolean) => quietly("article.published", async () => {
  const a = await db.blogPost.findFirst({ where: { id: articleId, workspaceId, status: "published" }, select: ARTICLE });
  if (a) await announce(workspaceId, "article.published", `${a.id}:${Date.now()}`, (base) => articleData(a, base, { updated }));
});

/** An article that should have gone live didn't, and why. */
export const tellArticleFailed = (workspaceId: string, articleId: string, reason: string) => quietly("article.failed", async () => {
  const a = await db.blogPost.findFirst({ where: { id: articleId, workspaceId }, select: ARTICLE });
  if (a) await announce(workspaceId, "article.failed", failureKey(a.id, reason), (base) => articleData(a, base, { reason: reason.slice(0, 400) }));
});

/** Called wherever a post's status is worked out from its accounts; says what is new, and nothing while it is being sent. */
export const tellPostSettled = (postId: string) => quietly("post", async () => {
  const p = await db.socialPost.findUnique({
    where: { id: postId },
    select: { id: true, workspaceId: true, text: true, status: true, targets: { select: { id: true, provider: true, accountName: true, status: true, platformPostUrl: true, error: true, postedAt: true } } },
  });
  if (!p) return;
  for (const e of postEvents(p)) await announce(p.workspaceId, e.type, e.key, (base) => postData(p, base));
});

let registered = false;
export function registerOutgoingJobs() {
  if (registered) return;
  registered = true;
  jobs.register<{ workspaceId: string; hookId: string; event: OutgoingEvent }>(JOB, async ({ workspaceId, hookId, event }, ctx) => {
    const hook = (await loadHooks(workspaceId)).find((h) => h.id === hookId);
    if (!hook) { ctx.log("Not sent: the address was removed."); return; }
    if (!hook.about.on) { ctx.log("Not sent: the address is turned off."); return; }
    const v = await postEvent(hook, event);
    if (v.ok) { ctx.log(`It answered ${v.status}.`); return; }
    if (v.gone) {
      await saveAbout(workspaceId, hookId, { ...hook.about, on: false });
      const { writeAudit } = await import("@/lib/governance");
      await writeAudit({ workspaceId, action: "hooks.turned_off", entityType: "workspace", entityId: workspaceId, meta: { name: hook.about.name, why: "it answered 410" } });
      ctx.log(`Turned off: ${v.why}.`);
      return;
    }
    throw new Error(notTold(hook.about.name, v.why));
  });
}

export type Delivery = { id: string; type: string; at: Date; state: "sent" | "waiting" | "failed"; note: string | null; nextTry: Date | null };

/** The newest notices to each address, for its card. */
export async function recentDeliveries(workspaceId: string, hookIds: string[], each = 5): Promise<Record<string, Delivery[]>> {
  const lists = await Promise.all(hookIds.map((id) => db.job.findMany({
    where: { workspaceId, name: JOB, refId: { startsWith: `${id}:` } }, orderBy: { createdAt: "desc" }, take: each,
    select: { id: true, refId: true, state: true, error: true, lastLog: true, createdAt: true, runAfter: true },
  })));
  return Object.fromEntries(hookIds.map((id, i) => [id, lists[i].map((j) => ({
    id: j.id, type: j.refId!.split(":")[1], at: j.createdAt,
    state: j.state === "done" ? "sent" as const : j.state === "failed" ? "failed" as const : "waiting" as const,
    note: j.state === "done" ? j.lastLog : shortReason(j.error), nextTry: j.state === "queued" ? j.runAfter : null,
  }))]));
}
