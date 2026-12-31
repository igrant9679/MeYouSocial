import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowLeft, MessageCircle, Link2, Send, PenLine } from "lucide-react";
import { redirect } from "next/navigation";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { postMessageAction, addChatContextAction } from "@/app/actions/chat";
import { UploadButton } from "@/components/UploadButton";
import { PromptLibrary } from "@/components/PromptLibrary";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { DeleteButton } from "@/components/DeleteButton";
import { contextName } from "@/lib/chat-attach";

// Chat thread (MU-07)./11 — messages with channel context.

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { workspace, membership } = await requireMembership();
  const editor = membership.role !== "VIEWER";
  const chat = await db.chat.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    include: {
      channel: true,
      messages: { orderBy: { createdAt: "asc" } },
      contextItems: { orderBy: { createdAt: "asc" } },
    },
  });
  // Ideation chats were folded into the assistant (2026-09-09); a stale link lands there.
  if (!chat) redirect("/assistant");

  return (
    // Full width; context sidebar appears when the CONTENT area (container
    // query, zoom-aware) fits it — not at a viewport width that ignores the rail.
    <div className="grid grid-cols-1 @4xl:grid-cols-[1fr_320px] gap-4">
      <main className="card flex flex-col p-0 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3 border-b border-[var(--line)] flex items-center gap-2">
          <Link href={chat.scriptId ? `/scripts/${chat.scriptId}` : "/assistant"} className="text-xs font-mono text-[var(--mute)] hover:text-[var(--accent-on)] flex items-center gap-1"><ArrowLeft className="w-3 h-3" /> {chat.scriptId ? "Back to the script" : "Elsie"}</Link>
          <span className="flex-1" />
          <span className="text-xs text-[var(--mute)]">Channel: <b>{chat.channel.name}</b></span>
        </div>

        {/* Messages */}
        <div className="flex-1 px-5 py-4 overflow-auto flex flex-col gap-3 min-h-[400px]">
          {chat.messages.length === 0 && (
            <div className="text-center py-12">
              <span className="w-12 h-12 rounded-2xl grid place-items-center mx-auto mb-3" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
                <MessageCircle className="w-6 h-6" />
              </span>
              <p className="text-sm text-[var(--mute)]">Ask anything about your niche, paste a YouTube URL to analyze, or say <i className="font-mono">turn this into a script</i> to start one.</p>
            </div>
          )}
          {chat.messages.map((m) => (
            <div key={m.id} className={"flex gap-3 " + (m.role === "user" ? "justify-end" : "")}>
              {m.role === "assistant" && (
                <span className="w-8 h-8 rounded-xl grid place-items-center flex-shrink-0 text-white" style={{ background: "linear-gradient(135deg,var(--violet),var(--indigo))" }}>
                  <MessageCircle className="w-4 h-4" />
                </span>
              )}
              <div
                className={
                  "rounded-2xl px-4 py-2.5 text-sm max-w-[80%] " +
                  (m.role === "user"
                    // Humans typing *asterisks* mean asterisks — user bubbles
                    // stay plain text; only the model's replies render.
                    ? "bg-[var(--accent-strong)] text-white whitespace-pre-wrap"
                    : "bg-[var(--zebra)] border border-[var(--line)]")
                }
              >
                {m.role === "user" ? m.content : <MarkdownMessage content={m.content} />}
                {m.model && m.role === "assistant" && (
                  <div className="mt-1 text-micro font-mono uppercase tracking-wider opacity-60">{m.model}</div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Composer */}
        <form data-keep={`chat:${chat.id}`} action={postMessageAction} className="border-t border-[var(--line)] p-3 flex items-end gap-2">
          <input type="hidden" name="chatId" value={chat.id} />
          <textarea
            id="composer-textarea" aria-label="Your message"
            name="content"
            required
            rows={2}
            placeholder='Ask, paste a URL, or say "turn this into a script"…'
            className="flex-1 border border-[var(--line-2)] rounded-lg p-2.5 text-sm resize-none"
          />
          <div className="flex flex-col gap-1 self-stretch">
            <PromptLibrary targetId="composer-textarea" />
            <SubmitButton className="btn primary flex items-center gap-1.5 flex-1">
              <Send className="w-4 h-4" /> Send
            </SubmitButton>
          </div>
        </form>
      </main>

      {/* Sidebar: context items + script link */}
      <aside className="flex flex-col gap-3">
        {chat.scriptId && (
          <Link href={`/scripts/${chat.scriptId}`} className="card flex items-center gap-3 hover:border-[var(--accent)] transition">
            <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
              <PenLine className="w-5 h-5" />
            </span>
            <div className="flex-1">
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Linked script</div>
              <div className="text-sm font-semibold">Open the script →</div>
            </div>
          </Link>
        )}

        <section className="card">
          <h2 className="font-mono text-sm font-bold mb-3 flex items-center gap-2">
            <Link2 className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Context
          </h2>

          {chat.contextItems.length === 0 && (
            <p className="text-xs text-[var(--mute)] mb-3">Attach YouTube URLs, web pages, or pasted text — they condition every reply.</p>
          )}

          <ul className="m-0 p-0 mb-3">
            {chat.contextItems.map((c) => (
              <li key={c.id} className="border-t border-[var(--line)] first:border-t-0 py-2 text-xs flex items-center gap-2">
                <span className="font-mono uppercase text-micro tracking-wider px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }}>{c.kind.replace("_", " ")}</span>
                <span className="flex-1 min-w-0 truncate font-mono" title={c.ref.slice(0, 600)}>{contextName(c)}</span>
                {editor && <DeleteButton kind="chatContext" id={c.id} name={contextName(c)} returnTo={`/chat/${chat.id}`} label="Take off" verb="Take off" iconOnly warning={c.kind === "upload" ? "The AI no longer reads it in this chat. The file stays under the channel's Research." : "The AI no longer reads it in this chat."} />}
              </li>
            ))}
          </ul>

          <form data-keep={`chat-context:${chat.id}`} action={addChatContextAction} className="flex flex-col gap-2">
            <input type="hidden" name="chatId" value={chat.id} />
            <textarea name="ref" required rows={3} aria-label="A link or text to attach" placeholder="Paste a YouTube link, a page's address, or text" className="border border-[var(--line-2)] rounded-md p-2 text-xs" />
            <SubmitButton className="btn sm self-end" pendingText="Adding…">Add</SubmitButton>
          </form>

          <div className="border-t border-[var(--line)] mt-3 pt-3">
            <UploadButton chatId={chat.id} />
          </div>
        </section>

        <section className="card">
          <h2 className="font-mono text-sm font-bold mb-2">Tip</h2>
          <p className="text-xs text-[var(--mute)]">Type <span className="font-mono bg-[var(--zebra)] px-1 rounded">turn this into a script</span> and one is started with this conversation behind it.</p>
        </section>
      </aside>
    </div>
  );
}
