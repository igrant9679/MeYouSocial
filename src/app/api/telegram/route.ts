import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSetting, getWorkspaceSettingRaw, setWorkspaceSetting } from "@/lib/settings";
import { writeAudit } from "@/lib/governance";
import {
  chatName, chatValue, parseChat, parseConnectCode, parsePending, pendingMatches, recordSend, sendTelegram, startCode, telegramBot,
} from "@/lib/team-chats";

/**
 * POST /api/telegram — what Telegram tells Publisher's bot (roadmap step 2b). Two things matter:
 *
 * - "/start <code>" (the connect link a workspace admin pressed — `?start=` for a chat with the bot,
 *   `?startgroup=` for a group): the code names a workspace and a one-time nonce it issued in the last
 *   30 minutes. A match ties that chat to the workspace, spends the nonce, and the bot says so in the chat.
 * - The bot was removed from a chat (`my_chat_member` → left / kicked): every workspace connected to that
 *   chat is told on its page, and nothing more is sent there.
 *
 * Only Telegram may call it: the secret set with the webhook comes back in a header, compared in constant
 * time; anything else is a 401. Every other update is answered 200 and ignored — the bot never replies to
 * ordinary messages, so it stays quiet in a busy group.
 */

export const dynamic = "force-dynamic";

type TgChat = { id: number; type?: string; title?: string; first_name?: string; username?: string };
type TgUpdate = {
  message?: { text?: string; chat?: TgChat; migrate_to_chat_id?: number };
  my_chat_member?: { chat?: TgChat; new_chat_member?: { status?: string } };
};

function secretHolds(got: string | null, want: string): boolean {
  if (!got || !want) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const titleOf = (c: TgChat) => c.title ?? c.first_name ?? (c.username ? `@${c.username}` : "");

/** The workspaces connected to a chat — found by the id the stored value starts with. */
async function workspacesOnChat(chatId: number) {
  const rows = await db.workspaceSetting.findMany({ where: { key: "notices:telegram_chat", value: { startsWith: `{"id":${chatId},` } }, select: { workspaceId: true, value: true } });
  return rows.filter((r) => parseChat(r.value)?.id === chatId);
}

export async function POST(req: Request) {
  const want = await getSetting("telegram:webhook_secret").catch(() => "");
  if (!secretHolds(req.headers.get("x-telegram-bot-api-secret-token"), want)) return new NextResponse("Unauthorized", { status: 401 });

  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }
  const bot = await telegramBot();
  if (!bot) return NextResponse.json({ ok: true });

  // A group that became a supergroup moves to a new id: follow it.
  const moved = update.message?.migrate_to_chat_id;
  if (moved && update.message?.chat?.id != null) {
    for (const r of await workspacesOnChat(update.message.chat.id)) {
      const c = parseChat(r.value)!;
      await setWorkspaceSetting(r.workspaceId, "notices:telegram_chat", chatValue({ ...c, id: moved }));
    }
    return NextResponse.json({ ok: true });
  }

  // The bot was taken out of a chat: say so on each workspace's page; the chat stays named until someone connects again.
  const member = update.my_chat_member;
  if (member?.chat?.id != null && (member.new_chat_member?.status === "left" || member.new_chat_member?.status === "kicked")) {
    for (const r of await workspacesOnChat(member.chat.id)) {
      await recordSend(r.workspaceId, "telegram", { ok: false, gone: true, error: `The bot was removed from ${chatName(parseChat(r.value)!)} — connect a chat again to keep getting notices in Telegram.` });
    }
    return NextResponse.json({ ok: true });
  }

  const chat = update.message?.chat;
  const code = startCode(update.message?.text, bot.username);
  if (!chat || chat.id == null || !code) return NextResponse.json({ ok: true });

  const parsed = parseConnectCode(code);
  const workspace = parsed ? await db.workspace.findFirst({ where: { id: parsed.workspaceId, deletedAt: null }, select: { id: true, name: true } }) : null;
  const pending = workspace ? parsePending(await getWorkspaceSettingRaw(workspace.id, "notices:telegram_connect")) : null;
  if (!parsed || !workspace || !pendingMatches(pending, parsed.nonce)) {
    await sendTelegram(bot.token, chat.id, "This connect link has expired or was already used. Make a new one in Publisher: Settings → Slack & Telegram.");
    return NextResponse.json({ ok: true });
  }

  // Spent first, so a second press of the same link can't tie a second chat.
  await setWorkspaceSetting(workspace.id, "notices:telegram_connect", "");
  const state = { id: chat.id, title: titleOf(chat), type: chat.type ?? "", at: new Date().toISOString(), by: pending?.by ?? null };
  await setWorkspaceSetting(workspace.id, "notices:telegram_chat", chatValue(state));
  await writeAudit({ workspaceId: workspace.id, actorId: pending?.by ?? null, action: "notices.telegram_connected", entityType: "workspace", entityId: workspace.id, meta: { chat: chatName(state), type: state.type } });
  const r = await sendTelegram(bot.token, chat.id, `Connected. Publisher will post ${workspace.name}'s notices here — what goes here is chosen in Publisher: Settings → Slack & Telegram.`);
  await recordSend(workspace.id, "telegram", r);
  return NextResponse.json({ ok: true });
}
