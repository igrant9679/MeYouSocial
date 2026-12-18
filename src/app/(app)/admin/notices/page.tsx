import Link from "next/link";
import { MessageSquare, Send } from "lucide-react";
import { requireRole, isPlatformOperator } from "@/lib/acl";
import { getWorkspaceSettingRaw } from "@/lib/settings";
import { SubmitButton } from "@/components/SubmitButton";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import {
  CHAT_GROUPS, GROUP_LABEL, chatName, connectCode, parseChat, parseGroups, parsePending, readNoticeStatus, telegramBot, telegramLinks,
  type ChannelStatus, type ChatGroup,
} from "@/lib/team-chats";
import {
  clearSlackAction, disconnectTelegramAction, saveChatGroupsAction, saveSlackAction, startTelegramConnectAction, testChatAction,
} from "@/app/actions/team-chats";

/**
 * Settings → Slack & Telegram (roadmap step 2b, 2026-12-17): where this workspace's notices go besides the bell and
 * email. A Slack channel by its pasted address; a Telegram chat or group through Publisher's one bot. Each picks
 * which of the four groups it takes. Admins only; nothing here is shown to anyone else.
 */

export const dynamic = "force-dynamic";

function Groups({ channel, picked }: { channel: "slack" | "telegram"; picked: ChatGroup[] }) {
  return (
    <form action={saveChatGroupsAction} className="mt-3 border-t border-[var(--line)] pt-3" data-notices-groups={channel}>
      <input type="hidden" name="channel" value={channel} />
      <p className="text-xs font-semibold m-0 mb-1.5">What goes there</p>
      <div className="flex flex-col gap-1.5">
        {CHAT_GROUPS.map((g) => (
          <label key={g} className="flex items-start gap-2 text-xs">
            <input type="checkbox" name={`g_${g}`} defaultChecked={picked.includes(g)} className="mt-0.5" />
            <span>{GROUP_LABEL[g]}</span>
          </label>
        ))}
      </div>
      <SubmitButton className="btn sm mt-2" pendingText="Saving…">Save</SubmitButton>
    </form>
  );
}

function Status({ st, tz }: { st: ChannelStatus | undefined; tz: string }) {
  if (!st) return <p className="text-2xs text-[var(--mute)] m-0">Nothing sent yet.</p>;
  const errLater = st.errorAt && (!st.okAt || st.errorAt > st.okAt);
  if (errLater) {
    return <p className="text-2xs m-0" style={{ color: "var(--rose-on)" }} data-notices-error="">Last try {formatInZone(new Date(st.errorAt!), tz)}: {st.error}</p>;
  }
  return st.okAt ? <p className="text-2xs text-[var(--mute)] m-0" data-notices-ok="">Last message went through {formatInZone(new Date(st.okAt), tz)}.</p> : null;
}

export default async function NoticesPage() {
  const { workspace, user } = await requireRole("ADMIN");
  const operator = isPlatformOperator(user.email);
  const [slackUrl, slackKinds, chatRaw, tgKinds, pendingRaw, status, bot, tz] = await Promise.all([
    getWorkspaceSettingRaw(workspace.id, "slack:webhook_url"),
    getWorkspaceSettingRaw(workspace.id, "notices:slack_kinds"),
    getWorkspaceSettingRaw(workspace.id, "notices:telegram_chat"),
    getWorkspaceSettingRaw(workspace.id, "notices:telegram_kinds"),
    getWorkspaceSettingRaw(workspace.id, "notices:telegram_connect"),
    readNoticeStatus(workspace.id),
    telegramBot(),
    getPostingTimeZone(workspace.id),
  ]);
  const chat = parseChat(chatRaw);
  const pending = parsePending(pendingRaw);
  const pendingLive = pending && new Date(pending.expiresAt) > new Date() ? pending : null;
  const links = bot && pendingLive ? telegramLinks(bot.username, connectCode(workspace.id, pendingLive.nonce)) : null;

  return (
    <div className="w-full max-w-3xl">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Slack &amp; Telegram</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            Where <b>{workspace.name}</b>&apos;s notices go besides the bell and email — the same notices, said once in the
            channel or chat, for this workspace only.
          </p>
        </div>
      </div>

      <section className="card mb-4" id="slack" data-notices-slack={slackUrl ? "connected" : "none"}>
        <h2 className="font-mono font-bold text-base m-0 mb-1 flex items-center gap-2"><MessageSquare className="w-4 h-4" /> Slack</h2>
        {slackUrl ? (
          <>
            <p className="text-sm m-0 mb-1">Connected to a Slack channel. Its address is kept encrypted and never shown again.</p>
            <Status st={status.slack} tz={tz} />
            <div className="flex flex-wrap gap-2 mt-2">
              <form action={testChatAction}><input type="hidden" name="channel" value="slack" /><SubmitButton className="btn sm" pendingText="Sending…">Send a test</SubmitButton></form>
              <form action={clearSlackAction}><SubmitButton className="btn sm" pendingText="Disconnecting…">Disconnect</SubmitButton></form>
            </div>
            <Groups channel="slack" picked={parseGroups(slackKinds)} />
          </>
        ) : (
          <>
            <p className="text-xs text-[var(--mute)] m-0 mb-2">
              In Slack, a channel&apos;s address comes from an incoming webhook: at api.slack.com/apps make an app for your
              Slack workspace (From scratch), turn on Incoming Webhooks, press Add New Webhook and pick the channel, then copy
              the address it shows. No Slack review is needed. Saving sends a test message; an address Slack refuses isn&apos;t kept.
            </p>
            <form action={saveSlackAction} className="flex flex-wrap gap-2 items-center">
              <input type="url" name="webhook" required autoComplete="off" spellCheck={false} placeholder="https://hooks.slack.com/services/…" className="flex-1 min-w-64 font-code text-xs" aria-label="The Slack channel's address" />
              <SubmitButton className="btn primary sm" pendingText="Checking…">Save and send a test</SubmitButton>
            </form>
          </>
        )}
      </section>

      <section className="card mb-4" id="telegram" data-notices-telegram={chat ? "connected" : links ? "connecting" : bot ? "none" : "no-bot"}>
        <h2 className="font-mono font-bold text-base m-0 mb-1 flex items-center gap-2"><Send className="w-4 h-4" /> Telegram</h2>
        {!bot ? (
          <p className="text-xs text-[var(--mute)] m-0">
            Publisher&apos;s Telegram bot isn&apos;t set up on this install yet.{" "}
            {operator ? <>Add it on <Link href="/admin/api-keys#telegram" className="underline">Settings → Keys</Link>: make it once with BotFather and paste its token.</> : "The platform operator adds it once; then a chat can be connected here."}
          </p>
        ) : chat ? (
          <>
            <p className="text-sm m-0 mb-1">Connected to <b>{chatName(chat)}</b>{chat.at ? <span className="text-[var(--mute)]"> since {formatInZone(new Date(chat.at), tz)}</span> : null}, through @{bot.username}.</p>
            <Status st={status.telegram} tz={tz} />
            <div className="flex flex-wrap gap-2 mt-2">
              <form action={testChatAction}><input type="hidden" name="channel" value="telegram" /><SubmitButton className="btn sm" pendingText="Sending…">Send a test</SubmitButton></form>
              <form action={disconnectTelegramAction}><SubmitButton className="btn sm" pendingText="Disconnecting…">Disconnect</SubmitButton></form>
            </div>
            <Groups channel="telegram" picked={parseGroups(tgKinds)} />
          </>
        ) : links ? (
          <div data-notices-connect="">
            <p className="text-sm m-0 mb-2">Press one of these in Telegram, then press <b>Start</b> there. The link works once, until {formatInZone(new Date(pendingLive!.expiresAt), tz)}.</p>
            <div className="flex flex-wrap gap-2">
              <a href={links.group} target="_blank" rel="noopener noreferrer" className="btn primary sm" data-notices-link="group">Add @{bot.username} to a group</a>
              <a href={links.chat} target="_blank" rel="noopener noreferrer" className="btn sm" data-notices-link="chat">Open a chat with @{bot.username}</a>
            </div>
            <p className="text-2xs text-[var(--mute)] mt-2 mb-0">Once the bot says &ldquo;Connected&rdquo; in Telegram, reload this page.</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-[var(--mute)] m-0 mb-2">Connect a group your team reads, or a chat with the bot for yourself. The link adds @{bot.username} there; no token to handle.</p>
            <form action={startTelegramConnectAction}><SubmitButton className="btn primary sm" pendingText="Making a link…">Connect a chat</SubmitButton></form>
          </>
        )}
      </section>

      <p className="text-2xs text-[var(--mute)]">
        What each person gets in the bell and by email stays theirs to choose, on <Link href="/notifications" className="underline">Notifications</Link>.
        A person&apos;s own notices — a mention, a security change — never go to a chat.
      </p>
    </div>
  );
}
