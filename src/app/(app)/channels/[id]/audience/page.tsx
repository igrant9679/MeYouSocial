import Link from "next/link";
import { requireChannel } from "@/lib/channel";
import { SubmitButton } from "@/components/SubmitButton";
import { db } from "@/lib/db";
import { DeleteButton } from "@/components/DeleteButton";
import {
  refreshAudienceAction,
  generateAudiencePhotoAction,
} from "@/app/actions/audience";
import { canEdit } from "@/lib/acl";
import { audienceSnapshot, listVersions } from "@/lib/profile-versions";
import { displayTimeZone } from "@/lib/display-zone";
import { ProfileVersions } from "@/components/ProfileVersions";

// MU-13 — Audience Avatar. Since 2026-12-07 the avatar's words are edited on the channel's page (its Audience
// group); this page keeps the photo, the redraft from YouTube data, deleting it, and its versions.

export default async function ChannelAudiencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const { ok, err } = await searchParams;
  const { workspace, membership } = await requireChannel(id);
  const editor = canEdit(membership.role);
  const audience = await db.audienceAvatar.findUnique({ where: { channelId: id } });

  if (!audience) {
    return (
      <div className="card text-center py-10">
        <p className="text-sm text-[var(--mute)] mb-3">No audience avatar yet.</p>
        <form action={refreshAudienceAction}>
          <input type="hidden" name="channelId" value={id} />
          <SubmitButton className="btn primary">Generate audience avatar</SubmitButton>
        </form>
      </div>
    );
  }

  // E-SET-07: every edit and refresh of the avatar, to compare and restore.
  const [versions, readTz] = await Promise.all([listVersions("audience", audience.id, audienceSnapshot(audience)), displayTimeZone(workspace.id)]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <aside className="card">
        <h2 className="font-mono text-sm mb-3">Audience photo</h2>
        {audience.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={audience.photoUrl} alt="Audience" className="w-full aspect-square object-cover rounded-xl mb-3" />
        ) : (
          <div className="w-full aspect-square rounded-xl mb-3 bg-[var(--panel)] grid place-items-center text-xs text-[var(--mute)] font-mono">No photo yet</div>
        )}
        <form action={generateAudiencePhotoAction}>
          <input type="hidden" name="channelId" value={id} />
          <SubmitButton className="btn w-full" pendingText="Generating…">{audience.photoUrl ? "Refresh photo" : "Generate photo"}</SubmitButton>
        </form>
        <form action={refreshAudienceAction} className="mt-3">
          <input type="hidden" name="channelId" value={id} />
          <SubmitButton className="btn w-full" pendingText="Refreshing…" title="Re-generate the avatar from the latest YouTube data — what it is now is kept as a version you can restore">Redraft from YouTube data</SubmitButton>
        </form>
        {/* Deleting is not the same as refreshing: refresh overwrites from
            YouTube data, this clears the profile so the page returns to its
            "no avatar yet" state — which is what you want when the existing one
            was generated against the wrong channel. */}
        <div className="mt-3">
          <DeleteButton kind="audienceAvatar" id={audience.id} name="audience profile" returnTo={`/channels/${id}/audience`} label="Delete profile" className="btn sm w-full" />
        </div>
      </aside>

      <div className="lg:col-span-2 flex flex-col gap-3">
        {(ok || err) && (
          <div className="card text-sm" style={{ background: ok ? "var(--green-soft)" : "var(--rose-soft)", color: ok ? "var(--green-on)" : "var(--rose-on)" }}>{ok ?? err}</div>
        )}
        {/* The four parts and the questions are edited on the channel's page since 2026-12-07 (the owner's "Build
            Channels"), saved with its one Save; this page keeps what writes at once — the redraft from YouTube and
            the photo — and the versions every edit leaves. */}
        <section className="card flex flex-col gap-2" data-audience-moved>
          <h1 className="font-mono text-lg font-bold m-0">Audience photo and versions</h1>
          <p className="m-0 text-sm">
            Who watches, what they want, how they spend their time and the questions they ask are written on the channel&apos;s page, in the
            Audience group, and saved with its one Save. Each save there keeps a version here.
          </p>
          <div><Link href={`/channels/${id}#audience`} className="btn sm min-h-11 sm:min-h-9 inline-flex items-center no-underline">Edit the audience</Link></div>
        </section>

        <ProfileVersions versions={versions} editor={editor} timeZone={readTz} noun="audience avatar" />
      </div>
    </div>
  );
}
