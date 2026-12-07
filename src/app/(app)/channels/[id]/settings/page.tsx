import { redirect } from "next/navigation";

// A channel's Settings tab became groups of its page on 2026-12-07 (the owner's "Build Channels"): the name, style,
// what it is about, what sets it apart and the YouTube link are "About the channel"; the script defaults are
// "Scripts start from"; the thumbnail style and limit are "Thumbnails"; deleting it is at the page's foot. Old links
// land on "About the channel".
export default async function ChannelSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/channels/${id}#settings`);
}
