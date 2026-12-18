import { randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { getSetting, getWorkspaceSettingRaw, setWorkspaceSetting } from "@/lib/settings";
import { PRODUCT } from "@/lib/product";

/**
 * Notices in Slack and Telegram (roadmap step 2b, 2026-12-17; Telegram on the owner's "In addition to Slack, include
 * Telegram").
 *
 * - Slack: each workspace pastes the address of a Slack channel (an incoming webhook) — no Slack app to register.
 *   The address is the permission to post there, so it is a secret (`slack:webhook_url`, sealed by the keyring).
 * - Telegram: ONE Publisher bot for every workspace, made once by the operator with BotFather; its token is a
 *   platform key (`api_key:telegram`). A workspace connects a chat by pressing a link that carries a one-time code
 *   (`t.me/<bot>?startgroup=<code>`); Telegram hands the code to our webhook (`/api/telegram`), which ties that
 *   chat to the workspace. No token for any workspace to handle.
 *
 * Each workspace picks which of four groups go to each: what needs someone, what was published, sends that failed,
 * and the weekly summary. They are the bell's own notices, said once per event (the bell's dedupe applies first),
 * never a person's own (a mention, a security change, a job that gave up stay in the bell and email).
 * Nothing here throws into the caller: a chat that fails must never break the publish it reports on.
 */

// ── What goes where (pure) ─────────────────────────────────────────────────────────────────────────────────────

export const CHAT_GROUPS = ["needs", "published", "failed", "weekly"] as const;
export type ChatGroup = (typeof CHAT_GROUPS)[number];

export const GROUP_LABEL: Record<ChatGroup, string> = {
  needs: "What needs someone — approvals waiting, a client's answer, an account that stopped working",
  published: "What was published — articles and social posts",
  failed: "Sends that failed",
  weekly: "The weekly summary, Monday mornings",
};

/** The bell's kinds that go to a chat, by group. Every other kind stays in the bell and email. */
const KIND_GROUP: Record<string, ChatGroup> = {
  approval_needed: "needs",
  approval_decided: "needs",
  account_broken: "needs",
  published: "published",
  publish_failed: "failed",
};

export function groupOfKind(kind: string): ChatGroup | null {
  return KIND_GROUP[kind] ?? null;
}

/** The groups a chat takes: unset is all four; a stored list keeps only names it knows. */
export function parseGroups(raw: string | null | undefined): ChatGroup[] {
  if (!raw) return [...CHAT_GROUPS];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [...CHAT_GROUPS];
    return CHAT_GROUPS.filter((g) => v.includes(g));
  } catch {
    return [...CHAT_GROUPS];
  }
}

/** A Slack incoming-webhook address — `https://hooks.slack.com/services/T…/B…/…`, nothing else. */
export function isSlackWebhook(url: string): boolean {
  return /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Za-z0-9]+$/.test(url.trim());
}

export type ChatMessage = { title: string; body?: string | null; link: string };

const slackEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Slack's text: the title in bold, the body, and the link under its own words. */
export function slackText(m: ChatMessage): string {
  const body = m.body?.trim() ? `\n${slackEsc(m.body.trim().slice(0, 1500))}` : "";
  return `*${slackEsc(m.title.slice(0, 300))}*${body}\n<${m.link}|Open in ${PRODUCT}>`;
}

/** Telegram's text: plain (no markup to escape), the link last. */
export function telegramText(m: ChatMessage): string {
  const body = m.body?.trim() ? `\n${m.body.trim().slice(0, 1500)}` : "";
  return `${m.title.slice(0, 300)}${body}\n\nOpen in ${PRODUCT}: ${m.link}`;
}

// ── The Telegram connect code (pure) ───────────────────────────────────────────────────────────────────────────

/** How long a connect link works. */
export const CONNECT_MINUTES = 30;

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** 16 letters and digits — Telegram's start parameter takes A–Z, a–z, 0–9, _ and - only, 64 at most. */
export function newNonce(): string {
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => ALNUM[b % ALNUM.length]).join("");
}

/** `<workspaceId>_<nonce>`: a workspace id never holds "_" (cuids are letters and digits; older ids add "-"). */
export function connectCode(workspaceId: string, nonce: string): string {
  return `${workspaceId}_${nonce}`;
}

export function parseConnectCode(code: string): { workspaceId: string; nonce: string } | null {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) return null;
  const at = code.lastIndexOf("_");
  if (at < 1) return null;
  const workspaceId = code.slice(0, at);
  const nonce = code.slice(at + 1);
  if (!/^[A-Za-z0-9]{16}$/.test(nonce) || workspaceId.includes("_")) return null;
  return { workspaceId, nonce };
}

/** The code in a "/start <code>" message — "/start@<bot> <code>" in a group. Anything else is null. */
export function startCode(text: string | null | undefined, botUsername: string | null): string | null {
  const m = (text ?? "").trim().match(/^\/start(?:@([A-Za-z0-9_]+))?\s+([A-Za-z0-9_-]{1,64})$/);
  if (!m) return null;
  if (m[1] && botUsername && m[1].toLowerCase() !== botUsername.toLowerCase()) return null;
  return m[2];
}

/** The two links a workspace presses: add the bot to a group, or open a chat with it. */
export function telegramLinks(botUsername: string, code: string): { group: string; chat: string } {
  const bot = encodeURIComponent(botUsername);
  return { group: `https://t.me/${bot}?startgroup=${code}`, chat: `https://t.me/${bot}?start=${code}` };
}

export type PendingConnect = { nonce: string; expiresAt: string; by: string | null };

export function parsePending(raw: string | null | undefined): PendingConnect | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingConnect>;
    return typeof v.nonce === "string" && typeof v.expiresAt === "string" ? { nonce: v.nonce, expiresAt: v.expiresAt, by: v.by ?? null } : null;
  } catch {
    return null;
  }
}

/** Does a code's nonce match the one this workspace issued, before it expired? */
export function pendingMatches(pending: PendingConnect | null, nonce: string, now = new Date()): boolean {
  if (!pending || new Date(pending.expiresAt) <= now) return false;
  const a = Buffer.from(pending.nonce);
  const b = Buffer.from(nonce);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type ChatState = { id: number; title: string; type: string; at: string; by: string | null };

export function parseChat(raw: string | null | undefined): ChatState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ChatState>;
    return typeof v.id === "number" && Number.isFinite(v.id) ? { id: v.id, title: v.title ?? "", type: v.type ?? "", at: v.at ?? "", by: v.by ?? null } : null;
  } catch {
    return null;
  }
}

/** Stored with the id first, so a chat can be found by `"id":<n>,` across workspaces (the bot was removed). */
export function chatValue(c: ChatState): string {
  return JSON.stringify({ id: c.id, title: c.title, type: c.type, at: c.at, by: c.by });
}

/** What a chat is called on the page: its title, else what kind it is. */
export function chatName(c: Pick<ChatState, "title" | "type">): string {
  if (c.title) return c.title;
  return c.type === "private" ? "a private chat with the bot" : "a Telegram chat";
}

// ── The weekly summary (pure) ──────────────────────────────────────────────────────────────────────────────────

/** Monday, from 09:00 in the workspace's posting time zone. `parts` from zonedParts. */
export function isWeeklyTime(parts: { weekday: number; minute: number }): boolean {
  return parts.weekday === 1 && parts.minute >= 9 * 60;
}

/** The week a Monday belongs to, as its date — one summary per workspace per week. */
export function weekKey(parts: { year: number; month: number; day: number }): string {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export type WeekCounts = {
  articles: number;
  articleTitles: string[];
  postsSent: number;
  sendsFailed: number;
  postsWaiting: number;
  articlesWaiting: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The summary's body: counts read from the week's rows, each said as a number — nothing estimated. */
export function weeklyBody(c: WeekCounts): string {
  const lines = [
    `${plural(c.articles, "article", "articles")} published${c.articleTitles.length ? `: ${c.articleTitles.slice(0, 3).map((t) => `“${t}”`).join(", ")}${c.articles > 3 ? " and more" : ""}` : ""}`,
    `${plural(c.postsSent, "social post", "social posts")} sent`,
    c.sendsFailed ? `${plural(c.sendsFailed, "send", "sends")} failed` : "No send failed",
  ];
  const waiting = [
    c.postsWaiting ? plural(c.postsWaiting, "post waits", "posts wait") + " for approval" : "",
    c.articlesWaiting ? plural(c.articlesWaiting, "article is", "articles are") + " at final approval" : "",
  ].filter(Boolean);
  if (waiting.length) lines.push(`Now: ${waiting.join("; ")}`);
  return lines.join("\n");
}

// ── Sending (IO) ───────────────────────────────────────────────────────────────────────────────────────────────

const TIMEOUT_MS = 8_000;

export type SendResult = { ok: true } | { ok: false; error: string; gone?: boolean; migrateTo?: number };

/** Post one message to a Slack channel address. Slack answers "ok", or a reason such as no_service. */
export async function sendSlack(url: string, text: string): Promise<SendResult> {
  if (!isSlackWebhook(url)) return { ok: false, error: "The saved address isn't a Slack channel address." };
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.ok) return { ok: true };
    const why = (await res.text().catch(() => "")).slice(0, 120);
    const gone = res.status === 404 || res.status === 410 || /no_service|channel_not_found|channel_is_archived|invalid_token/.test(why);
    return { ok: false, gone, error: gone ? `Slack no longer takes this address (${why || res.status}) — paste the channel's address again.` : `Slack answered ${res.status}${why ? ` (${why})` : ""}.` };
  } catch (e) {
    return { ok: false, error: `Slack couldn't be reached: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}` };
  }
}

/** Telegram's Bot API; `TELEGRAM_API_BASE` lets a local test point it at a stand-in. */
export function telegramApi(token: string, method: string): string {
  const base = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
  return `${base}/bot${token}/${method}`;
}

type TgAnswer = { ok: boolean; result?: unknown; description?: string; error_code?: number; parameters?: { migrate_to_chat_id?: number } };

export async function telegramCall(token: string, method: string, body: Record<string, unknown>): Promise<TgAnswer> {
  try {
    const res = await fetch(telegramApi(token, method), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    const json = (await res.json().catch(() => null)) as TgAnswer | null;
    return json ?? { ok: false, description: `Telegram answered ${res.status}`, error_code: res.status };
  } catch (e) {
    return { ok: false, description: `Telegram couldn't be reached: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}` };
  }
}

export async function sendTelegram(token: string, chatId: number, text: string): Promise<SendResult> {
  const r = await telegramCall(token, "sendMessage", { chat_id: chatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } });
  if (r.ok) return { ok: true };
  if (r.parameters?.migrate_to_chat_id) return { ok: false, error: "The group became a supergroup.", migrateTo: r.parameters.migrate_to_chat_id };
  const gone = r.error_code === 403 || /chat not found|bot was kicked|bot was blocked|not a member/i.test(r.description ?? "");
  return { ok: false, gone, error: gone ? `Telegram says the bot can't post there any more (${r.description ?? r.error_code}) — connect the chat again.` : `Telegram answered: ${r.description ?? r.error_code ?? "no reason given"}.` };
}

/** The platform bot: its token and what Telegram calls it. Null until the operator sets it up. */
export async function telegramBot(): Promise<{ token: string; username: string } | null> {
  const [token, raw] = await Promise.all([getSetting("api_key:telegram").catch(() => ""), getSetting("telegram:bot").catch(() => "")]);
  if (!token || !raw) return null;
  try {
    const bot = JSON.parse(raw) as { username?: string };
    return bot.username ? { token, username: bot.username } : null;
  } catch {
    return null;
  }
}

// ── What each chat last did ────────────────────────────────────────────────────────────────────────────────────

export type ChannelStatus = { okAt?: string; error?: string; errorAt?: string };
export type NoticeStatus = { slack?: ChannelStatus; telegram?: ChannelStatus };

export async function readNoticeStatus(workspaceId: string): Promise<NoticeStatus> {
  try {
    return JSON.parse((await getWorkspaceSettingRaw(workspaceId, "notices:status")) || "{}") as NoticeStatus;
  } catch {
    return {};
  }
}

export async function recordSend(workspaceId: string, channel: "slack" | "telegram", r: SendResult): Promise<void> {
  try {
    const now = new Date().toISOString();
    const st = await readNoticeStatus(workspaceId);
    st[channel] = r.ok ? { okAt: now } : { ...st[channel], error: r.error, errorAt: now };
    await setWorkspaceSetting(workspaceId, "notices:status", JSON.stringify(st));
  } catch {
    // Bookkeeping only.
  }
}

/** Send one message to every chat this workspace connected that takes `group`. Never throws. */
export async function sendToChats(workspaceId: string, group: ChatGroup, m: ChatMessage): Promise<{ slack: boolean; telegram: boolean }> {
  const out = { slack: false, telegram: false };
  try {
    const [slackUrl, slackKinds, chatRaw, tgKinds] = await Promise.all([
      getSetting("slack:webhook_url", workspaceId),
      getSetting("notices:slack_kinds", workspaceId),
      getSetting("notices:telegram_chat", workspaceId),
      getSetting("notices:telegram_kinds", workspaceId),
    ]);
    const jobs: Promise<void>[] = [];
    if (slackUrl && parseGroups(slackKinds).includes(group)) {
      jobs.push(sendSlack(slackUrl, slackText(m)).then(async (r) => { out.slack = r.ok; await recordSend(workspaceId, "slack", r); }));
    }
    const chat = parseChat(chatRaw);
    if (chat && parseGroups(tgKinds).includes(group)) {
      jobs.push((async () => {
        const bot = await telegramBot();
        if (!bot) { await recordSend(workspaceId, "telegram", { ok: false, error: "Publisher's Telegram bot isn't set up on this install any more." }); return; }
        let r = await sendTelegram(bot.token, chat.id, telegramText(m));
        if (!r.ok && r.migrateTo) {
          // A group that became a supergroup has a new id: keep the chat, follow it once.
          await setWorkspaceSetting(workspaceId, "notices:telegram_chat", chatValue({ ...chat, id: r.migrateTo }));
          r = await sendTelegram(bot.token, r.migrateTo, telegramText(m));
        }
        out.telegram = r.ok;
        await recordSend(workspaceId, "telegram", r);
      })());
    }
    await Promise.allSettled(jobs);
  } catch {
    // A chat must never break what it reports on.
  }
  return out;
}

/** From notify(): one bell notice, once, to the chats whose groups take its kind. */
export async function chatNotice(workspaceId: string, n: { kind: string; title: string; body?: string | null; path?: string | null }): Promise<void> {
  const group = groupOfKind(n.kind);
  if (!group) return;
  const { getPublicUrl } = await import("@/lib/public-url");
  const origin = (await getPublicUrl()).replace(/\/+$/, "");
  const path = n.path && n.path.startsWith("/") && !n.path.startsWith("//") ? n.path : "/inbox";
  await sendToChats(workspaceId, group, { title: n.title, body: n.body, link: `${origin}${path}` });
}

// ── The weekly summary (IO) ────────────────────────────────────────────────────────────────────────────────────

export async function weekCounts(workspaceId: string, now = new Date()): Promise<WeekCounts> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [articles, sent, failed, postsWaiting, articlesWaiting] = await Promise.all([
    db.blogPost.findMany({ where: { workspaceId, status: "published", publishedAt: { gte: since, lte: now } }, orderBy: { publishedAt: "asc" }, select: { title: true } }),
    db.socialPost.count({ where: { workspaceId, targets: { some: { status: "posted", postedAt: { gte: since, lte: now } } } } }),
    // A failed send is a bell notice (one per post a day, ENG-13): counted by the posts it named this week.
    db.notification.findMany({ where: { workspaceId, kind: "publish_failed", entityType: "social_post", createdAt: { gte: since, lte: now } }, distinct: ["entityId"], select: { entityId: true } }),
    db.socialPost.count({ where: { workspaceId, approval: "pending" } }),
    db.blogPost.count({ where: { workspaceId, status: "final_approval" } }),
  ]);
  return { articles: articles.length, articleTitles: articles.map((a) => a.title), postsSent: sent, sendsFailed: failed.length, postsWaiting, articlesWaiting };
}

/**
 * Monday from 09:00 in each workspace's posting time zone: the week in numbers to each chat that takes the weekly
 * summary. Recorded per workspace only once a chat took it, so a failed send tries again next tick that Monday.
 */
export async function sweepWeeklySummaries(now = new Date()): Promise<{ sent: number }> {
  let sent = 0;
  const rows = await db.workspaceSetting.findMany({ where: { key: { in: ["slack:webhook_url", "notices:telegram_chat"] }, workspace: { deletedAt: null } }, select: { workspaceId: true } });
  const { getPostingTimeZone, zonedParts } = await import("@/lib/social/slots");
  for (const workspaceId of [...new Set(rows.map((r) => r.workspaceId))]) {
    try {
      const parts = zonedParts(now, await getPostingTimeZone(workspaceId));
      if (!isWeeklyTime(parts)) continue;
      const key = weekKey(parts);
      if ((await getWorkspaceSettingRaw(workspaceId, "notices:weekly_sent")) === key) continue;
      const { getPublicUrl } = await import("@/lib/public-url");
      const r = await sendToChats(workspaceId, "weekly", { title: "Your week in Publisher", body: weeklyBody(await weekCounts(workspaceId, now)), link: `${(await getPublicUrl()).replace(/\/+$/, "")}/measure` });
      if (r.slack || r.telegram) {
        await setWorkspaceSetting(workspaceId, "notices:weekly_sent", key);
        sent++;
      }
    } catch {
      // One workspace's chat never stops the others'.
    }
  }
  return { sent };
}
