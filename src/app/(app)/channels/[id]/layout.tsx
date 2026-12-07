import { requireChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { ChannelSwitcher } from "@/components/ChannelSwitcher";
import { switchChannelAction } from "@/app/actions/channel";
import { ChannelChrome } from "@/components/ChannelChrome";
import { styleLabel } from "@/lib/channel-summary";

// A channel's pages (2026-12-07, the owner's "Build Channels"): one row of tabs, All channels · the channel — see
// ChannelChrome. It replaced the eleven-tab sub-nav (Home, Ideas, Scripts, Audience, Competitors, Voice, Templates,
// Memory, Research, Submissions, Settings): the channel's page holds what its scripts draw on, and links to the rest.

export default async function ChannelLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { channel, workspace } = await requireChannel(id);
  const accent = channel.accentColor ?? "var(--accent)";
  // The channel switcher lives HERE, not in the app header (One-Loop step 6): only channel-scoped pages need it.
  // Unfinished channels (no "what sets it apart" yet) are left out: they are resumed from the Channels list.
  const channels = await db.channel.findMany({
    where: { workspaceId: workspace.id, OR: [{ differentiation: { not: null } }, { id: channel.id }] },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });

  const switcher = channels.length > 1 ? (
    <form action={switchChannelAction}>
      <input type="hidden" name="to" value="" />
      <label className="flex items-center gap-2 font-mono text-xs font-semibold px-2 py-1 rounded-full border border-[var(--line-2)]" title="Switch channel: lands on this same page for the other channel">
        <span className="text-micro uppercase tracking-wider text-[var(--mute)]">Channel</span>
        <ChannelSwitcher channels={channels} activeId={channel.id} keepSubpath />
      </label>
    </form>
  ) : null;

  return (
    <div>
      <ChannelChrome
        base={`/channels/${channel.id}`}
        name={channel.name}
        line={channel.linkedYoutubeHandle ?? styleLabel(channel.presentationStyle)}
        accent={accent}
        switcher={switcher}
      />
      {children}
    </div>
  );
}
