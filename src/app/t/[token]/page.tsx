import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { brandingFor } from "@/lib/share-links";
import { shareWindows } from "@/lib/social/team-page";
import { openTeamPage, teamCards } from "@/lib/social/team-page-data";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatShortDay } from "@/lib/zoned-dates";
import { ClientNote } from "@/components/ClientNote";
import { CopyButton } from "@/components/CopyButton";
import { CountOpened } from "@/components/CountOpened";

/**
 * The team's page (2027-01-01, lib/social/team-page.ts): the company's newest posts with the live address of each on
 * every network. No account: the address is the permission, and nothing stands here that the networks don't show.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Our latest posts", robots: { index: false, follow: false } };

export default async function TeamPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await openTeamPage(token);
  if (!share) return <ClientNote title="This link doesn't open" text="It may have been replaced or turned off. Ask whoever sent it for a new one." marker="closed" />;
  const [brand, tz, { on }] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId), teamCards(share.workspaceId)]);
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-team-page={on.length}>
      <CountOpened token={token} />
      <div className="w-full max-w-2xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <header className="mb-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto mb-3" />}
          <h1 className="client-heading font-mono font-bold text-xl m-0 break-words" style={{ "--client-color": brand.color } as React.CSSProperties}>{`Latest posts from ${brand.name}`}</h1>
          <p className="text-sm m-0 mt-1.5">Open a post where you have an account, then like it, comment on it or repost it. That puts it in front of the people who follow you.</p>
          <p className="text-xs text-[var(--mute)] m-0 mt-1">{`When you comment or share, say how you're connected to ${brand.name}, so nobody has to guess.`}</p>
        </header>

        {on.length === 0 ? (
          <p className="card text-sm text-[var(--mute)] m-0" data-team-empty="">Nothing was posted in the last 30 days. New posts show here by themselves.</p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col gap-3">
            {on.map((p) => (
              <li key={p.id} className="card !mb-0 min-w-0" data-team-post={p.id}>
                <p className="text-2xs text-[var(--mute)] m-0 mb-1.5">{formatShortDay(p.sentAt, tz)}</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- served behind the link, never optimised or kept elsewhere */}
                {p.picture && <img src={`/api/team-media/${encodeURIComponent(token)}/${encodeURIComponent(p.id)}`} alt={p.pictureWords ?? ""} loading="lazy" className="w-full max-h-80 object-contain rounded-lg border border-[var(--line)] mb-2" />}
                {p.words && <p className="text-sm whitespace-pre-line break-words m-0 line-clamp-8">{p.words}</p>}
                <div className="flex flex-wrap gap-2 mt-3">
                  {p.places.map((w) => (
                    <a key={w.url} href={w.url} target="_blank" rel="noopener noreferrer" className="btn min-h-11" data-team-open={w.provider}>
                      {`Open on ${w.label}`} <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                    </a>
                  ))}
                </div>
                {p.link && (
                  <details className="mt-2.5 text-xs" data-team-share="">
                    <summary className="cursor-pointer select-none py-1">Share the page it links to in your own words</summary>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      {shareWindows(p.link).map((s) => <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="btn sm">{s.label}</a>)}
                      <CopyButton text={p.link} label="Copy the link" />
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
