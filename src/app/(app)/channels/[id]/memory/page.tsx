import { redirect } from "next/navigation";

// A channel's Memory is a group of its page since 2026-12-07 (the owner's "Build Channels"): add and forget are
// saved with the page's one Save. Old links land on the group.
export default async function ChannelMemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/channels/${id}#memory`);
}
