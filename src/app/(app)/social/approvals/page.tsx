import Link from "next/link";
import { ShieldCheck, Check } from "lucide-react";
import { requireRole, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { getQueue } from "@/lib/social/slots";
import { Banner, PostCard, Section, SocialHeader } from "@/components/SocialPostCard";
import { EmptyState } from "@/components/EmptyState";
import { ApprovalBar } from "@/components/ApprovalBar";
import { threadsFor } from "@/lib/social/post-comments";
import { ApprovalLinks } from "@/components/ApprovalLinks";

// The review queue. A queue nobody sees is a queue nobody clears, which is why
// it gets its own tab with an urgent badge rather than a section three screens
// down the scheduler. Since E-SOC-02 it scales: tick many and approve or send
// them back at once, approve one for a time you pick, and talk on each post's
// own thread.

const BULK = "post-review";

type SP = { ok?: string; err?: string };

export default async function SocialApprovalsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireRole("EDITOR");
  const { ok, err } = await searchParams;
  const isAdmin = canAdmin(membership.role);

  const [posts, queue, requireApproval] = await Promise.all([
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, approval: { in: ["pending", "changes"] } },
      orderBy: { createdAt: "desc" },
      include: {
        targets: true,
        topic: { select: { name: true } },
        campaign: { select: { name: true, color: true } },
        recycledFrom: { select: { id: true } },
      },
    }),
    getQueue(workspace.id),
    getSetting("social:require_approval", workspace.id).catch(() => "").then((v) => v === "true"),
  ]);

  const threads = await threadsFor(posts.map((p) => p.id));
  const awaiting = posts.filter((p) => p.approval === "pending");
  const changes = posts.filter((p) => p.approval === "changes");
  const hasSlots = queue.slots.some((s) => s.enabled);
  const autoqueue = (await getSetting("social:autoqueue", workspace.id).catch(() => "")) === "true";

  return (
    <div className="p-6 w-full">
      <SocialHeader
        icon={<ShieldCheck className="w-6 h-6" strokeWidth={2.25} />}
        title="Approvals"
        blurb="Posts held for review. Nothing here can be sent, scheduled, queued or dragged until it's approved."
      />

      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      {!requireApproval && (
        <div className="card mb-4 text-xs text-[var(--mute)]">
          The approval workflow is <b>off</b>, so new posts {autoqueue ? "go straight to the queue" : "stay as drafts until someone queues them (auto-queue is off)"}. Anything listed below was held
          while it was on.{" "}
          {isAdmin && <Link href="/setup/people" className="underline">Turn it on under Settings → People</Link>}
        </div>
      )}

      {/* E-SOC-03: send a held post to a client without an account. */}
      {isAdmin && <ApprovalLinks workspaceId={workspace.id} />}

      {!isAdmin && awaiting.length > 0 && (
        <div className="card mb-4 text-xs text-[var(--mute)]">
          Only workspace admins can approve. Yours are listed here so you can see where they stand — editing one
          resubmits it.
        </div>
      )}

      {awaiting.length === 0 && changes.length === 0 ? (
        <EmptyState
          tone="clear"
          icon={<Check className="w-5 h-5" style={{ color: "var(--green-on)" }} />}
          line="No post is waiting for review."
          note="Posts land here only while the approval workflow is on and something is pending."
          action={{ label: "Compose a post", href: "/social/compose" }}
        />
      ) : (
        <>
          {awaiting.length > 0 && (
            <>
              <Section icon={<ShieldCheck className="w-4 h-4" style={{ color: "var(--amber-on)" }} />} title="Awaiting approval" count={awaiting.length} />
              {isAdmin && awaiting.length > 1 && <ApprovalBar formId={BULK} pending={awaiting.length} workspaceId={workspace.id} ids={awaiting.map((p) => p.id)} />}
              <div className="flex flex-col gap-2 mb-6">
                {awaiting.map((p) => (
                  <PostCard key={p.id} post={p} returnTo="/social/approvals" canQueue={hasSlots} timeZone={queue.timeZone} isAdmin={isAdmin} approvalOn={requireApproval} selectForm={awaiting.length > 1 ? BULK : undefined} thread={threads.get(p.id)} />
                ))}
              </div>
            </>
          )}

          {changes.length > 0 && (
            <>
              <Section icon={<ShieldCheck className="w-4 h-4" style={{ color: "var(--rose-on)" }} />} title="Changes requested" count={changes.length} />
              <p className="text-2xs text-[var(--mute)] mb-2">
                Editing one of these answers the note and resubmits it for approval automatically.
              </p>
              <div className="flex flex-col gap-2 mb-6">
                {changes.map((p) => (
                  <PostCard key={p.id} post={p} returnTo="/social/approvals" canQueue={hasSlots} timeZone={queue.timeZone} isAdmin={isAdmin} approvalOn={requireApproval} thread={threads.get(p.id)} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
