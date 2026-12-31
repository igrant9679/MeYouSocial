"use server";

import { requireRole } from "@/lib/acl";
import { writeAudit } from "@/lib/governance";
import { draftReply, type ReplyDraft, type ReplyInput } from "@/lib/social/reply-draft-run";

/** "Write a reply" in Engage. It proposes words and sends nothing; the audit row says who asked, never what anyone wrote. */
export async function draftReplyAction(input: ReplyInput): Promise<ReplyDraft> {
  const { workspace, membership } = await requireRole("EDITOR");
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const kind = input?.kind;
  if (kind !== "dm" && kind !== "comment" && kind !== "review") return { ok: false, error: "Couldn't tell what to answer." };
  const id = s(input.id, 300);
  const r = await draftReply(workspace.id, { kind, id, accountId: s(input.accountId, 100), commentId: s(input.commentId, 300) || undefined, typed: s(input.typed, 2000), guidance: s(input.guidance, 500) });
  if (r.ok) {
    await writeAudit({
      workspaceId: workspace.id, actorId: membership.userId, action: "social.reply_drafted",
      entityType: kind === "dm" ? "zernio_conversation" : kind === "review" ? "zernio_review" : "zernio_post", entityId: id,
      meta: { kind, chars: r.text.length, missing: r.missing.length, toCheck: r.check.length },
    });
  }
  return r;
}
