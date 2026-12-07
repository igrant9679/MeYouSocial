import { redirect } from "next/navigation";
import Link from "next/link";
import { getActiveChannel } from "@/lib/channel";

export default async function ScriptsPage() {
  const { active, channels } = await getActiveChannel();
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
