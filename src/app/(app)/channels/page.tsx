import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { requireMembership, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { setActiveChannelAction } from "@/app/actions/channel";
import { clearStaleDraftChannelsAction } from "@/app/actions/onboarding";
import { getActiveChannel } from "@/lib/channel";
import { draftChannels, mayCreateChannels, STALE_DRAFT_DAYS } from "@/lib/channel-drafts";
import { formatDay } from "@/lib/zoned-dates";
import { AUDIENCE_SECTIONS, channelLine, ownQuestions, partHref, partsInPlace, questionsOf, readiness, sectionOf, voiceStatus } from "@/lib/channel-summary";
import { LetDraftGo } from "@/components/LetDraftGo";

// Channels (2026-12-07, the owner's "Build Channels", from the "Channels" mock-up): every video channel in the
// workspace as ONE list, each with how many of the four parts its scripts draw on are in place (what it is about,
// its voice, its audience, its memory — lib/channel-summary.ts partsInPlace) and a button for each missing one,
// its ideas and scripts, and Use this channel. Channels started in the wizard and never finished (no "what sets it
// apart" yet, lib/channel-drafts.ts) are folded at the foot, to resume or let go. "New channel" is the one primary
// button. It replaced a grid of cards with four counts and six coloured shortcuts each.

const CHIP = "inline-flex items-center px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap";
const SMALL_BTN = "btn sm min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 no-underline";

export default async function ChannelsPage() {
  const { workspace, membership } = await requireMembership();
  const { active } = await getActiveChannel();
  const [channels, drafts, mayCreate] = await Promise.all([
    db.channel.findMany({
      where: { workspaceId: workspace.id, differentiation: { not: null } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, name: true, accentColor: true, linkedYoutubeHandle: true, presentationStyle: true, defaultLanguage: true, nicheDescription: true,
        voiceProfiles: { where: { isDefault: true }, select: { data: true }, take: 1 },
        audience: { select: { demographics: true, psychographics: true, onlineBehavior: true, offlineBehavior: true, keyQuestions: true } },
        _count: { select: { ideas: true, scripts: true, memory: true } },
      },
    }),
    draftChannels(workspace.id),
    mayCreateChannels(workspace.id, membership.role),
  ]);
  const admin = canAdmin(membership.role);
  const stale = drafts.filter((d) => d.stale).length;

  return (
    <div className="w-full flex flex-col gap-3.5" data-channels-page>
      <nav aria-label="Channels" className="flex flex-wrap items-stretch gap-0.5 border-b border-[var(--line-2)]">
        <span aria-current="page" className="inline-flex items-center min-h-11 px-3.5 border-b-[3px] border-[var(--accent)] font-bold text-sm">All channels</span>
        <span className="flex-1" />
        {mayCreate && (
          <div className="flex items-center pb-1.5">
            <Link href="/onboarding/channel/new" className="btn primary min-h-11 px-4 font-bold inline-flex items-center no-underline" data-channels-primary>New channel</Link>
          </div>
        )}
      </nav>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-mono text-2xl font-bold m-0">Channels</h1>
        <p className="m-0 text-sm text-[var(--mute)]">Every video channel in {workspace.name.trim()}, and what each one&apos;s scripts are still missing.</p>
      </div>

      {channels.length === 0 ? (
        <div className="card text-sm" data-channels-empty>
          <p className="m-0 font-semibold">{drafts.length > 0 ? "No finished channels yet." : "No channels yet."}</p>
          <p className="m-0 mt-1 text-[var(--mute)]">
            {mayCreate
              ? "New channel starts one: it asks what the channel is about, links its YouTube channel if it has one, and trains its voice and audience from it."
              : "Only admins start channels in this workspace. Ask one to start it, or to let editors do it."}
          </p>
        </div>
      ) : (
        <ul className="card !py-0 m-0 p-0 list-none flex flex-col" aria-label="Channels">
          {channels.map((c) => {
            const parts = partsInPlace({
              niche: c.nicheDescription ?? "",
              voice: c.voiceProfiles[0] ? voiceStatus(c.voiceProfiles[0].data).status : null,
              sections: AUDIENCE_SECTIONS.map((k) => sectionOf(c.audience?.[k], k)),
              questions: ownQuestions(questionsOf(c.audience?.keyQuestions)),
              facts: c._count.memory,
            });
            const ready = readiness(parts);
            const inUse = active?.id === c.id;
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 border-t border-[var(--line)] first:border-t-0" data-channel-row={c.id}>
                <span className="w-11 h-11 shrink-0 rounded-xl text-white grid place-items-center font-mono font-bold" style={{ background: c.accentColor ?? "var(--accent)" }} aria-hidden>
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="flex-1 basis-56 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/channels/${c.id}`} className="font-mono font-bold text-base text-[var(--ink)] no-underline hover:underline break-words min-w-0">{c.name}</Link>
                    {inUse && <span className={CHIP} style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }} title="Ideas, Scripts and Video open on this channel">In use</span>}
                  </div>
                  <div className="text-xs text-[var(--mute)] break-words">{channelLine(c)}</div>
                </div>
                <span className={CHIP} style={ready.complete ? { background: "var(--green-soft)", color: "var(--green-on)" } : { background: "var(--amber-soft)", color: "var(--amber-on)" }} data-channel-ready>
                  {ready.line}
                </span>
                <div className="basis-full flex flex-wrap items-center gap-2 sm:pl-14">
                  {ready.missing.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1.5" data-channel-missing>
                      <span className="text-xs font-bold" style={{ color: "var(--amber-on)" }}>Missing</span>
                      {ready.missing.map((m) => (
                        <Link key={m.key} href={partHref(c.id, m.key)} className={SMALL_BTN}>{m.label}</Link>
                      ))}
                    </span>
                  )}
                  <span className="text-xs text-[var(--ink)]">
                    <Link href={`/ideas?channel=${c.id}`} className="font-semibold">{c._count.ideas} idea{c._count.ideas === 1 ? "" : "s"}</Link>
                    {" · "}
                    <Link href={`/channels/${c.id}/scripts`} className="font-semibold">{c._count.scripts} script{c._count.scripts === 1 ? "" : "s"}</Link>
                  </span>
                  <span className="flex-1" />
                  {!inUse && (
                    <form action={setActiveChannelAction}>
                      <input type="hidden" name="channelId" value={c.id} />
                      <SubmitButton className="btn sm min-h-11 sm:min-h-9" pendingText="Switching…">Use this channel</SubmitButton>
                    </form>
                  )}
                  <Link href={`/channels/${c.id}`} className={SMALL_BTN}>Open</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Open by itself when nothing is finished: it is then the only thing here (Scripts and Thumbnails link to it). */}
      {drafts.length > 0 && (
        <details id="unfinished" open={channels.length === 0} className="card !py-0 scroll-mt-4" data-draft-channels>
          <summary className="flex flex-wrap items-center gap-2 min-h-[52px] py-2 cursor-pointer list-none select-none">
            <span className="font-mono text-base font-bold">Unfinished channels ({drafts.length})</span>
            <span className="flex-1 basis-48 text-xs text-[var(--mute)]">Started in the wizard and not finished. Resume one where it stopped, or let it go.</span>
          </summary>
          <ul className="m-0 p-0 list-none flex flex-col pb-2">
            {drafts.map((d) => (
              <li key={d.id} className="border-t border-[var(--line)] py-2 flex flex-wrap items-center gap-2 text-sm" data-draft={d.id}>
                <span className="font-semibold flex-1 basis-40 min-w-0 break-words">{d.name}</span>
                <span className="text-2xs text-[var(--mute)]">started {formatDay(d.createdAt)}</span>
                {mayCreate && <Link href={d.resume} className={SMALL_BTN}>Resume</Link>}
                {mayCreate && (d.empty
                  ? <LetDraftGo id={d.id} name={d.name} />
                  : <span className="text-2xs text-[var(--mute)]" title="It has content on it">Has content: an admin deletes it from the foot of its page</span>)}
              </li>
            ))}
          </ul>
          {admin && stale > 0 && (
            <form action={clearStaleDraftChannelsAction} className="pb-3 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2">
              <input type="hidden" name="back" value="/channels" />
              <SubmitButton className="btn sm min-h-11 sm:min-h-9" pendingText="Clearing…">Clear {stale} older than {STALE_DRAFT_DAYS} days</SubmitButton>
              <span className="text-2xs text-[var(--mute)]">Deletes every empty draft nobody has touched for {STALE_DRAFT_DAYS} days.</span>
            </form>
          )}
        </details>
      )}
    </div>
  );
}
