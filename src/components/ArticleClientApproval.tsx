import { UserCheck } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { getPublicUrl } from "@/lib/public-url";
import { getSetting } from "@/lib/settings";
import { clientToken, shareToken, APPROVAL_DAYS } from "@/lib/share-links";
import { ClientPicker } from "@/components/ClientPicker";
import { db } from "@/lib/db";
import { formatInZone } from "@/lib/social/slots";
import { CLIENT_FINAL_KEY, approveEffectLine, openArticleLink, parsePublishDay } from "@/lib/client-article";
import { createArticleApprovalLinkAction, revokeArticleApprovalLinkAction, setClientFinalAction } from "@/app/actions/client-article";

/**
 * Ask a client (roadmap step 2a), in an article's Going out group at final approval, for admins: one link a client
 * opens without an account, where they read the article as it will look on the site and Approve or Send back.
 * Open, it shows the link to copy, who it's for, until when, how often it was opened, and Turn off; the engine
 * leaves the article alone meanwhile. Closed, a short form. Below either: what their Approve does here, and the
 * workspace's tick that decides it.
 */
export async function ArticleClientApproval({ workspaceId, postId, scheduled, mode, publishDayRaw, tz }: {
  workspaceId: string; postId: string; scheduled: boolean; mode: string; publishDayRaw: string; tz: string;
}) {
  const [link, counts, origin, clients] = await Promise.all([
    openArticleLink(workspaceId, postId),
    getSetting(CLIENT_FINAL_KEY, workspaceId).then((v) => v === "true", () => false),
    getPublicUrl(),
    db.clientPage.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const effect = approveEffectLine({ counts, mode, publishDay: parsePublishDay(publishDayRaw), scheduled });

  return (
    <div className="flex flex-col gap-2 text-xs border-t border-[var(--line)] pt-2" id="ask-a-client" data-client-article={link ? "open" : "none"}>
      <b className="flex items-center gap-1.5"><UserCheck className="w-3.5 h-3.5" aria-hidden /> Ask a client</b>
      {link ? (
        <>
          <p className="m-0" data-client-article-waiting="">
            Waiting for {link.label ? <b>{link.label}</b> : "the client"}&apos;s answer until {formatInZone(link.expiresAt, tz)}. The engine won&apos;t
            publish this article until they answer or the link ends; you still can.
            <span className="text-[var(--mute)]"> {link.views ? `Opened ${link.views} time${link.views === 1 ? "" : "s"}${link.lastViewedAt ? `, last ${formatInZone(link.lastViewedAt, tz)}` : ""}.` : "Not opened yet."}</span>
          </p>
          <div className="flex items-center gap-1.5">
            <input readOnly value={`${origin.replace(/\/+$/, "")}${link.client ? `/c/${clientToken(link.client.id, link.client.linkNo)}` : `/a/${shareToken(link.id)}`}`} className="flex-1 min-w-0 font-code text-2xs" aria-label={link.client ? "The client's page" : "The link to send"} data-client-article-url="" />
            <form action={revokeArticleApprovalLinkAction}>
              <input type="hidden" name="id" value={link.id} />
              <SubmitButton className="btn sm" pendingText="Turning off…">{link.client ? "Take back" : "Turn off"}</SubmitButton>
            </form>
          </div>
        </>
      ) : (
        <form action={createArticleApprovalLinkAction} className="flex flex-wrap items-end gap-2" data-client-article-form="">
          <input type="hidden" name="postId" value={postId} />
          <ClientPicker clients={clients} placeholder="Who it's for (shown to them)" />
          <select name="days" defaultValue="7" className="text-xs" aria-label="How long the link stays open">
            {APPROVAL_DAYS.map((d) => <option key={d} value={d}>Open {d} days</option>)}
          </select>
          <SubmitButton className="btn sm" pendingText="Sending…">{clients.length ? "Send" : "Make a link"}</SubmitButton>
          <p className="basis-full text-2xs text-[var(--mute)] m-0">
            They read the article as it will look on the site and press Approve, or Send back with a note — one answer,
            no account. A send-back returns it to review with their note as a comment.
          </p>
        </form>
      )}
      <p className="text-2xs text-[var(--mute)] m-0" data-client-article-effect="">{effect}</p>
      <form action={setClientFinalAction} className="flex flex-wrap items-center gap-2 text-2xs" data-client-final={counts ? "on" : "off"}>
        <input type="hidden" name="postId" value={postId} />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="on" defaultChecked={counts} />
          For every article in this workspace, a client&apos;s Approve counts as final approval
        </label>
        <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
      </form>
    </div>
  );
}
