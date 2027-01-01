import Link from "next/link";
import { ExternalLink, Users } from "lucide-react";
import { canEdit, requireMembership } from "@/lib/acl";
import { getPublicUrl } from "@/lib/public-url";
import { shareToken } from "@/lib/share-links";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { openedLine, TEAM_MAX, TEAM_WINDOW_DAYS, teamMessage } from "@/lib/social/team-page";
import { teamCards, teamLink, type TeamCard } from "@/lib/social/team-page-data";
import { leaveOffTeamPageAction, makeTeamLinkAction, stopTeamLinkAction } from "@/app/actions/team-page";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * Social posts → Team sharing (2027-01-01, lib/social/team-page.ts): one link for the company's own people to its newest
 * live posts, and a message per post to paste into the team's chat. Anyone in the workspace may copy; an admin makes the
 * link, turns it off and leaves posts off it. Publisher sends nothing.
 */

export default async function TeamSharingPage() {
  const { workspace, membership } = await requireMembership();
  const admin = membership.role === "ADMIN";
  const [{ on, off }, link, tz, origin] = await Promise.all([teamCards(workspace.id), teamLink(workspace.id), getPostingTimeZone(workspace.id), getPublicUrl()]);
  const url = link ? `${origin.replace(/\/+$/, "")}/t/${shareToken(link.id)}` : null;
  const fmt = (d: Date) => formatInZone(d, tz);

  const row = (p: TeamCard, isOff: boolean) => (
    <li key={p.id} className="card !mb-0 min-w-0" data-team-row={p.id} data-off={isOff || undefined}>
      <p className="text-2xs text-[var(--mute)] m-0 mb-1">{`Went out ${fmt(p.sentAt)}`}</p>
      <p className="text-sm m-0 break-words line-clamp-3">{p.words || "A post without words."}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 text-xs">
        {!isOff && <CopyButton text={teamMessage(p, url)} label="Copy a message for your team" />}
        {p.places.map((w) => <a key={w.url} href={w.url} target="_blank" rel="noopener noreferrer" className="underline py-1">{w.label}</a>)}
        {admin && (
          <form action={leaveOffTeamPageAction} className="sm:ml-auto">
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="off" value={isOff ? "0" : "1"} />
            <SubmitButton className="btn sm" pendingText="Saving…">{isOff ? "Put it back" : "Leave it off"}</SubmitButton>
          </form>
        )}
      </div>
    </li>
  );

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="mb-3 flex items-baseline gap-x-3 gap-y-1 flex-wrap" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Team sharing</h1>
        <p className="text-xs text-[var(--mute)] m-0">Let the people you work with pass your posts on, from their own accounts.</p>
      </div>

      <section className="card mb-4" id="link" data-team-link={link ? "on" : "off"}>
        <h2 className="font-mono text-sm font-bold m-0 mb-1.5">{link ? "Your team's link" : "One link for your whole team"}</h2>
        <p className="text-xs text-[var(--mute)] m-0">It opens a page with your newest live posts and a button to each one on its network. No account needed, and it keeps itself up to date. Only what is already public is on it.</p>
        {url ? (
          <>
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              <input readOnly value={url} className="flex-1 min-w-40 font-code text-2xs" aria-label="The link to send to your team" data-team-url="" />
              <CopyButton text={url} label="Copy the link" />
              <a href={url} target="_blank" rel="noopener noreferrer" className="btn sm"><ExternalLink className="w-3.5 h-3.5" aria-hidden /> Open</a>
            </div>
            <p className="text-2xs text-[var(--mute)] mt-1.5 mb-0" data-team-views={link!.views}>{`${openedLine(link!.views, link!.lastViewedAt ? fmt(link!.lastViewedAt) : null)} Send it once: it stays the same until it is replaced or turned off.`}</p>
            {admin && (
              <details className="mt-1.5 text-xs">
                <summary className="cursor-pointer select-none py-1">Replace it or turn it off</summary>
                <p className="text-[var(--mute)] m-0 mt-1 mb-2">Do this when somebody who left shouldn&apos;t have it. The address you have now stops opening at once.</p>
                <div className="flex flex-wrap gap-2">
                  <form action={makeTeamLinkAction}><SubmitButton className="btn sm" pendingText="Making…">Make a new link</SubmitButton></form>
                  <form action={stopTeamLinkAction}><SubmitButton className="btn sm" pendingText="Turning off…">Turn it off</SubmitButton></form>
                </div>
              </details>
            )}
          </>
        ) : admin ? (
          <form action={makeTeamLinkAction} className="mt-2.5"><SubmitButton className="btn primary" pendingText="Making…">Make the link</SubmitButton></form>
        ) : (
          <p className="text-xs mt-2 mb-0">An admin makes the link. You can copy a message about a single post below.</p>
        )}
      </section>

      <h2 className="font-mono text-sm font-bold m-0 mb-2">{on.length >= TEAM_MAX ? `Your ${TEAM_MAX} newest posts` : `Posts of the last ${TEAM_WINDOW_DAYS} days`}</h2>
      {on.length ? (
        <ul className="m-0 p-0 list-none flex flex-col gap-2.5" data-team-list={on.length}>{on.map((p) => row(p, false))}</ul>
      ) : (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          line={off.length ? "Every recent post is left off." : `No post went out in the last ${TEAM_WINDOW_DAYS} days that can be opened on its network.`}
          note="A post shows here by itself once its network has given its address."
          action={canEdit(membership.role) && !off.length ? { href: "/social/compose", label: "Write a post" } : null}
        />
      )}
      {off.length > 0 && (
        <details className="mt-4" data-team-off={off.length}>
          <summary className="cursor-pointer select-none text-sm font-semibold py-1">{`Left off the page (${off.length})`}</summary>
          <ul className="m-0 mt-2 p-0 list-none flex flex-col gap-2.5">{off.map((p) => row(p, true))}</ul>
        </details>
      )}
      <p className="text-xs text-[var(--mute)] mt-4">Never listed: a story, a Trial reel, a TikTok that isn&apos;t for everyone, and a Discord, Telegram or WhatsApp message. Visits from pages your team shared show as <b>Your team</b> on an article&apos;s Results. What the posts earned is on <Link href="/social/performance" className="underline">Social performance</Link>.</p>
    </div>
  );
}
