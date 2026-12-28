import { UserCheck } from "lucide-react";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { getPublicUrl } from "@/lib/public-url";
import { clientToken, shareToken } from "@/lib/share-links";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { heldTitle, linkLine } from "@/lib/social/approvals-view";
import { revokeShareLinkAction } from "@/app/actions/share-links";

/**
 * E-SOC-03: the links sent to clients, for admins — each held post sent to someone without an account, who sees it in
 * your colours and logo and answers Approve or Ask for changes; the answer lands here like a reviewer's.
 *
 * Since 2026-12-08 (the owner's "Build Approvals") a link is MADE on the open post (Ask a client), and the open post
 * shows its own live link. This fold, at the foot of the list, keeps the whole record the old card listed: every link,
 * open or closed, including those for posts no longer waiting. A live one can be turned off here too. With nothing held
 * there is no list, so the page draws it `alone`, as its own card under the empty state — the old card showed the record
 * to admins whether or not anything waited.
 */
export async function ApprovalLinks({ workspaceId, back, alone = false }: { workspaceId: string; back: string; alone?: boolean }) {
  const [links, origin, tz] = await Promise.all([
    db.shareLink.findMany({ where: { workspaceId, kind: "post-approval" }, orderBy: { createdAt: "desc" }, take: 20, include: { client: { select: { id: true, linkNo: true } } } }),
    getPublicUrl(),
    getPostingTimeZone(workspaceId),
  ]);
  if (!links.length) return null;
  const posts = await db.socialPost.findMany({ where: { workspaceId, id: { in: [...new Set(links.map((l) => l.targetKey))] } }, select: { id: true, text: true, approval: true } });
  const postOf = new Map(posts.map((p) => [p.id, p]));
  const now = new Date();
  const base = origin.replace(/\/+$/, "");
  const fmt = (d: Date) => formatInZone(d, tz);
  const open = links.filter((l) => linkLine(l, now, fmt).live);

  return (
    <details className={alone ? "card mt-3 !py-2.5" : "border-t border-[var(--line)] px-3 py-2.5"} id="client-approval" data-approval-links="" open={open.length > 0}>
      <summary className="cursor-pointer select-none text-xs font-semibold flex items-center gap-2 flex-wrap">
        <UserCheck className="w-3.5 h-3.5" /> Links sent to clients
        <span className="font-mono text-micro font-normal text-[var(--mute)]">{open.length ? `${open.length} waiting on a client` : "none out"}</span>
      </summary>
      <p className="text-2xs text-[var(--mute)] mt-1.5 mb-0">
        Made with Ask a client on a waiting post. A link closes once its client answers, on its date, or when you turn it off. A post on a client&apos;s page shows that page&apos;s link.
      </p>
      <ul className="mt-2 flex flex-col gap-1.5 m-0 p-0 list-none">
        {links.map((l) => {
          const { live, line } = linkLine(l, now, fmt);
          const post = postOf.get(l.targetKey);
          const waiting = post?.approval === "pending";
          return (
            <li key={l.id} className="border border-[var(--line)] rounded-lg p-2 text-2xs" data-approval-link={live ? "open" : "closed"} style={live ? undefined : { opacity: 0.6 }}>
              <div className="font-semibold truncate">{post ? heldTitle(post.text) : "a deleted post"}{post && !waiting ? <span className="font-normal text-[var(--mute)]"> · no longer waiting</span> : null}</div>
              <div className="text-[var(--mute)]">{line}</div>
              {live && (
                <div className="flex items-center gap-1.5 mt-1">
                  <input readOnly value={l.client ? `${base}/c/${clientToken(l.client.id, l.client.linkNo)}` : `${base}/a/${shareToken(l.id)}`} className="flex-1 min-w-0 font-code text-2xs" aria-label="The link to send" data-approval-url="" />
                  <form action={revokeShareLinkAction}>
                    <input type="hidden" name="id" value={l.id} />
                    <input type="hidden" name="back" value={back} />
                    <SubmitButton className="btn sm" pendingText="Turning off…">Turn off</SubmitButton>
                  </form>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
