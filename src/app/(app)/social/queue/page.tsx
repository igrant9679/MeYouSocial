import { requireMembership, canEdit } from "@/lib/acl";
import Link from "next/link";
import { PostList, listFilterFrom } from "@/components/PostList";
import { socialQueuePause } from "@/lib/social/queue-pause";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay } from "@/lib/zoned-dates";

// Social posts → Queue (Socialmonials parity, 2026-10-17). The list itself lives
// in components/PostList.tsx so Queue, Sent and Drafts never drift apart.
export default async function SocialQueuePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const [pause, tz] = await Promise.all([socialQueuePause(workspace.id), getPostingTimeZone(workspace.id).catch(() => "UTC")]);
  return (
    <PostList
      tab="queue"
      workspaceId={workspace.id}
      editor={canEdit(membership.role)}
      filter={listFilterFrom(sp)}
      flash={{ ok: sp.ok, err: sp.err }}
      // A paused social queue (E-SOC-06): the list still shows what's waiting.
      banner={pause && (
        <div className="mb-3 rounded-lg px-3 py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-queue-paused>
          <span className="flex-1 min-w-60"><b>The social queue is paused</b> since {formatDay(new Date(pause.since), tz)}{pause.note ? ` — “${pause.note}”` : ""}. Nothing below goes out until it&apos;s resumed.</span>
          <Link href="/setup/automation#social-queue" className="underline">Resume on Automation</Link>
        </div>
      )}
    />
  );
}
