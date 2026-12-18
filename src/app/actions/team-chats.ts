"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole, isPlatformOperator } from "@/lib/acl";
import { getSetting, getWorkspaceSettingRaw, setPlatformSetting, setWorkspaceSetting } from "@/lib/settings";
import { writeAudit } from "@/lib/governance";
import { getPublicUrl } from "@/lib/public-url";
import { db } from "@/lib/db";
import {
  CHAT_GROUPS, CONNECT_MINUTES, GROUP_LABEL, chatName, isSlackWebhook, newNonce, parseChat, recordSend, sendSlack, sendTelegram, slackText,
  telegramBot, telegramCall, type ChatGroup,
} from "@/lib/team-chats";

/**
 * Settings → Slack & Telegram (roadmap step 2b). ADMIN for a workspace's own chats; the platform's Telegram bot
 * (Settings → Keys) is the operator's. Every action lands back on its page with one sentence saying what happened.
 */

const PAGE = "/admin/notices";

function done(msg: string, ok: boolean, path = PAGE): never {
  revalidatePath(path);
  redirect(`${path}?${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg.slice(0, 400))}`);
}

// Each group's short name, its first letter lower-cased only ("the weekly summary, Monday mornings").
const list = (gs: readonly ChatGroup[]) => (gs.length ? gs.map((g) => { const n = GROUP_LABEL[g].split(" — ")[0]; return n.charAt(0).toLowerCase() + n.slice(1); }).join("; ") : "nothing");

export async function saveSlackAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const url = String(formData.get("webhook") ?? "").trim();
  if (!url) done("Paste the Slack channel's address first.", false);
  if (!isSlackWebhook(url)) done("That isn't a Slack channel address — it starts https://hooks.slack.com/services/ (Slack: your app → Incoming Webhooks → Add New Webhook).", false);
  // A test first: an address Slack refuses is never saved.
  const origin = (await getPublicUrl()).replace(/\/+$/, "");
  const r = await sendSlack(url, slackText({ title: `Publisher is connected to this channel for ${workspace.name}`, body: "The notices picked on Settings → Slack & Telegram will appear here.", link: `${origin}${PAGE}` }));
  if (!r.ok) done(`Not saved: ${r.error}`, false);
  await setWorkspaceSetting(workspace.id, "slack:webhook_url", url);
  await recordSend(workspace.id, "slack", r);
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "notices.slack_connected", entityType: "workspace", entityId: workspace.id });
  done("Slack is connected — a test message went to the channel.", true);
}

export async function clearSlackAction() {
  const { workspace, user } = await requireRole("ADMIN");
  await setWorkspaceSetting(workspace.id, "slack:webhook_url", "");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "notices.slack_disconnected", entityType: "workspace", entityId: workspace.id });
  done("Slack is disconnected — nothing more goes to that channel.", true);
}

export async function saveChatGroupsAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const channel = String(formData.get("channel") ?? "");
  if (channel !== "slack" && channel !== "telegram") done("Pick Slack or Telegram.", false);
  const picked = CHAT_GROUPS.filter((g) => formData.get(`g_${g}`) === "on");
  await setWorkspaceSetting(workspace.id, `notices:${channel}_kinds`, JSON.stringify(picked));
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "notices.groups_set", entityType: "workspace", entityId: workspace.id, meta: { channel, groups: picked } });
  done(`${channel === "slack" ? "Slack" : "Telegram"} now takes: ${list(picked)}.`, true);
}

export async function testChatAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const channel = String(formData.get("channel") ?? "");
  const origin = (await getPublicUrl()).replace(/\/+$/, "");
  const title = `A test from Publisher for ${workspace.name}`;
  if (channel === "slack") {
    const url = await getWorkspaceSettingRaw(workspace.id, "slack:webhook_url");
    if (!url) done("Slack isn't connected.", false);
    const r = await sendSlack(url, slackText({ title, body: "If you can read this, notices reach this channel.", link: `${origin}${PAGE}` }));
    await recordSend(workspace.id, "slack", r);
    done(r.ok ? "Sent — look in the Slack channel." : `Not sent: ${r.error}`, r.ok);
  }
  const chat = parseChat(await getWorkspaceSettingRaw(workspace.id, "notices:telegram_chat"));
  const bot = await telegramBot();
  if (!chat) done("No Telegram chat is connected.", false);
  if (!bot) done("Publisher's Telegram bot isn't set up on this install.", false);
  const r = await sendTelegram(bot.token, chat.id, `${title}\nIf you can read this, notices reach this chat.\n\n${origin}${PAGE}`);
  await recordSend(workspace.id, "telegram", r);
  done(r.ok ? `Sent — look in ${chatName(chat)}.` : `Not sent: ${r.error}`, r.ok);
}

/** Make a connect link that works once, for 30 minutes; the page shows it. */
export async function startTelegramConnectAction() {
  const { workspace, user } = await requireRole("ADMIN");
  if (!(await telegramBot())) done("Publisher's Telegram bot isn't set up on this install yet — the platform operator adds it on Settings → Keys.", false);
  const expiresAt = new Date(Date.now() + CONNECT_MINUTES * 60_000).toISOString();
  await setWorkspaceSetting(workspace.id, "notices:telegram_connect", JSON.stringify({ nonce: newNonce(), expiresAt, by: user.id }));
  revalidatePath(PAGE);
  redirect(`${PAGE}#telegram`);
}

export async function disconnectTelegramAction() {
  const { workspace, user } = await requireRole("ADMIN");
  const chat = parseChat(await getWorkspaceSettingRaw(workspace.id, "notices:telegram_chat"));
  await setWorkspaceSetting(workspace.id, "notices:telegram_chat", "");
  await setWorkspaceSetting(workspace.id, "notices:telegram_connect", "");
  if (chat) {
    const bot = await telegramBot();
    if (bot) {
      await sendTelegram(bot.token, chat.id, `Publisher stopped sending ${workspace.name}'s notices here.`);
      // The bot leaves a chat no workspace uses any more.
      const others = await db.workspaceSetting.count({ where: { key: "notices:telegram_chat", value: { startsWith: `{"id":${chat.id},` } } });
      if (!others && chat.type !== "private") await telegramCall(bot.token, "leaveChat", { chat_id: chat.id });
    }
    await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "notices.telegram_disconnected", entityType: "workspace", entityId: workspace.id, meta: { chat: chatName(chat) } });
  }
  done("Telegram is disconnected — nothing more goes to that chat.", true);
}

// ── The platform's bot (operator, Settings → Keys) ─────────────────────────────────────────────────────────────

const KEYS = "/admin/api-keys";

export async function saveTelegramBotAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  if (!isPlatformOperator(user.email)) done("Only the platform operator sets up Publisher's Telegram bot.", false, KEYS);
  const token = String(formData.get("token") ?? "").trim();
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) done("That isn't a bot token — BotFather gives one like 123456789:AA… after /newbot.", false, KEYS);
  const me = await telegramCall(token, "getMe", {});
  const bot = me.ok ? (me.result as { is_bot?: boolean; username?: string; id?: number }) : null;
  if (!bot?.is_bot || !bot.username) done(`Telegram didn't accept that token: ${me.description ?? "no reason given"}. Nothing was saved.`, false, KEYS);
  // Telegram calls /api/telegram with this secret in a header; anything without it is refused.
  const secret = `${newNonce()}${newNonce()}`;
  const origin = (await getPublicUrl()).replace(/\/+$/, "");
  const hook = await telegramCall(token, "setWebhook", { url: `${origin}/api/telegram`, secret_token: secret, allowed_updates: ["message", "my_chat_member"], drop_pending_updates: true });
  await setPlatformSetting("api_key:telegram", token);
  await setPlatformSetting("telegram:webhook_secret", secret);
  await setPlatformSetting("telegram:bot", JSON.stringify({ id: bot.id ?? null, username: bot.username, webhook: hook.ok ? `${origin}/api/telegram` : null, webhookError: hook.ok ? null : (hook.description ?? "refused"), at: new Date().toISOString() }));
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "api_key.saved", entityType: "api_key", entityId: "Telegram bot", meta: { username: bot.username } });
  done(hook.ok ? `@${bot.username} is Publisher's Telegram bot. Workspaces can connect a chat on Settings → Slack & Telegram.` : `Saved @${bot.username}, but Telegram refused the webhook (${hook.description ?? "no reason given"}) — connect links won't work until it's saved again from the live address.`, hook.ok, KEYS);
}

export async function removeTelegramBotAction() {
  const { workspace, user } = await requireRole("ADMIN");
  if (!isPlatformOperator(user.email)) done("Only the platform operator removes Publisher's Telegram bot.", false, KEYS);
  const token = await getSetting("api_key:telegram");
  if (token) await telegramCall(token, "deleteWebhook", { drop_pending_updates: true });
  await setPlatformSetting("api_key:telegram", "");
  await setPlatformSetting("telegram:webhook_secret", "");
  await setPlatformSetting("telegram:bot", "");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "api_key.removed", entityType: "api_key", entityId: "Telegram bot" });
  done("The Telegram bot is removed. Connected chats get nothing more until a bot is set up again.", true, KEYS);
}
