import { redirect } from "next/navigation";
import Link from "next/link";
import { getActiveChannel } from "@/lib/channel";

// `?ch=` is the Scripts tab's Channel picker (2026-12-10): it opens that channel's scripts when the channel is this
// workspace's, and the channel in use otherwise. It changes nothing else — the channel in use stays as it was.
export default async function ScriptsPage({ searchParams }: { searchParams: Promise<{ ch?: string | string[] }> }) {
  const sp = await searchParams;
  const { active, channels } = await getActiveChannel();
  const ch = Array.isArray(sp.ch) ? sp.ch[0] : sp.ch;
  const picked = ch ? channels.find((c) => c.id === ch) : undefined;
  if (picked) redirect(`/channels/${picked.id}/scripts`);
  if (active) redirect(`/channels/${active.id}/scripts`);
  // Channels exist but none is finished: an unfinished one is never the channel in use (pickActiveChannel).
  if (channels.length > 0) {
    return (
      <div className="card max-w-md mx-auto text-center py-10" data-unfinished-only>
        <h1 className="font-mono font-bold text-lg mb-2">Your channel isn’t finished yet</h1>
        <p className="text-sm text-[var(--mute)] mb-4">Scripts start once a channel says what sets it apart. It waits under Unfinished channels.</p>
        <Link href="/channels#unfinished" className="btn primary">Open unfinished channels</Link>
      </div>
    );
  }
  return (
    <div className="card max-w-md mx-auto text-center py-10">
      <h1 className="font-mono font-bold text-lg mb-2">No channel yet</h1>
      <p className="text-sm text-[var(--mute)] mb-4">Set up a channel to start scripting.</p>
      <Link href="/onboarding/channel/new" className="btn primary">Create your first channel</Link>
    </div>
  );
}
