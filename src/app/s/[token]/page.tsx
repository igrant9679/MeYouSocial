import type { Metadata } from "next";
import { ClientNote } from "@/components/ClientNote";
import { ForgetStory, StoryForm } from "@/components/StoryForm";
import { agreement, storyQuestions } from "@/lib/customer-stories";
import { storyPage, storySent } from "@/lib/customer-stories-run";
import { brandingFor } from "@/lib/share-links";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay } from "@/lib/zoned-dates";

/**
 * A customer tells how it went, without an account (2027-01-01, lib/customer-stories.ts). They choose whether they may be
 * named, and agree to it being published before anything is sent. One story per link.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "How did it go?", robots: { index: false, follow: false }, referrer: "same-origin" };

export default async function StoryPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const page = await storyPage(token);
  if (!page) {
    const sent = await storySent(token);
    if (sent) return <><ForgetStory storyId={sent} /><ClientNote title="Thank you" text="Your words are with the team. They read them before anything is published. If you change your mind, tell whoever sent you this link. You can close this page." marker="done" /></>;
    return <ClientNote title="This link doesn't open" text="It may have expired, or been turned off. Ask whoever sent it for a new one." marker="closed" />;
  }
  const { share, story, senderName } = page;
  const [brand, tz] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId)]);
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-story-page="">
      <div className="w-full max-w-xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <header className="flex items-center gap-3 mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div className="min-w-0">
            <h1 className="client-heading font-mono font-bold text-xl m-0" style={{ "--client-color": brand.color } as React.CSSProperties}>How did it go?</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name} · for {story.name}</p>
          </div>
        </header>
        <p className="text-sm mt-0 mb-2 break-words">
          {senderName ?? "The team"} would like to hear, in your own words, {story.about ? <>how this went for you: <b>{story.about}</b>.</> : <>how working with {share.workspaceName} has been.</>} Leave out any question you like.
        </p>
        <p className="text-sm text-[var(--mute)] mt-0 mb-4">Write only what you are happy to see published. The team reads it first, may leave sentences out, and never changes your words.</p>
        <StoryForm key={token} token={token} storyId={story.id} company={share.workspaceName} questions={storyQuestions(share.workspaceName)} agree={agreement(share.workspaceName)} start={{ name: story.name, role: story.role ?? "", company: story.company ?? "" }} />
        <p className="text-2xs text-[var(--mute)] mt-3 mb-0">You can send this once. This page is open until {formatDay(share.expiresAt, tz)}.</p>
      </div>
    </main>
  );
}
