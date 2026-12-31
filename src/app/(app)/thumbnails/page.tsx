import Link from "next/link";
import { canEdit } from "@/lib/acl";
import { SubmitButton } from "@/components/SubmitButton";
import { Image as ImageIcon, Wand2, Copy, AlertTriangle } from "lucide-react";
import { getActiveChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { brainstormThumbnailsAction, cloneThumbnailAction } from "@/app/actions/thumbnails";
import { DeleteButton } from "@/components/DeleteButton";
import { readJson } from "@/lib/db/json";
import { HelpTip } from "@/components/HelpTip";
import { IMAGE_TIPS } from "@/lib/help-tips";
import { resolveImageProviderName } from "@/lib/images";
import { EmptyState } from "@/components/EmptyState";
import { thumbHref, thumbMode, thumbSentence, tileLine } from "@/lib/video-tabs-view";

// MU-08 — AI Thumbnail Studio. Brainstorm + Clone modes + history.
// Since 2026-12-10 (the "Video's tabs" mock-ups): the making form and everything made sit side by side; the form's mode
// is a two-way switch inside it (`?mode=clone`, as before) and its submit is the page's ONE filled button.

export default async function ThumbnailsPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const mode = thumbMode((await searchParams).mode);
  const { active, workspace, membership, channels } = await getActiveChannel();
  // Viewers see the concepts already made; making new ones is an editor's (E-VID-12).
  const editor = canEdit(membership.role);

  if (!active) {
    return (
      <div className="card max-w-md mx-auto text-center py-10">
        <span className="w-12 h-12 rounded-2xl grid place-items-center mx-auto mb-3" style={{ background: "var(--pink-soft)", color: "var(--pink-on)" }}>
          <ImageIcon className="w-6 h-6" />
        </span>
        {/* Channels exist but none is finished: an unfinished one is never the channel in use (pickActiveChannel). */}
        <h1 className="font-mono font-bold text-lg mb-2">{channels.length > 0 ? "Your channel isn’t finished yet" : "Pick a channel first"}</h1>
        <p className="text-sm text-[var(--mute)] mb-4">Thumbnails are channel-scoped — voice, style, and audience condition every concept.</p>
        {channels.length > 0
          ? <Link href="/channels#unfinished" className="btn primary" data-unfinished-only>Open unfinished channels</Link>
          : <Link href="/onboarding/channel/new" className="btn primary">Create a channel</Link>}
      </div>
    );
  }

  const history = await db.thumbnail.findMany({
    where: { channel: { workspaceId: workspace.id } },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
  const imageProviderName = await resolveImageProviderName(workspace.id);

  const sentence = thumbSentence(history.length, active.name, history.length >= 12);
  const clone = mode === "clone";
  const field = "border border-[var(--line-2)] rounded-lg p-2.5 text-sm";
  const label = "flex flex-col gap-1 text-sm font-semibold";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-page-head>
        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--pink-soft)", color: "var(--pink-on)" }}>
          <ImageIcon className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight m-0">Thumbnails</h1>
          <p className="text-sm text-[var(--mute)] m-0" data-thumbs-sentence>{sentence}</p>
        </div>
      </div>

      {/* Shown ONLY while the resolved provider is the mock. A placeholder here
          is success-shaped — a real, attractive photo that has nothing to do
          with your title — so it has to be said on the page, not left to a
          tooltip. Once a real provider resolves, the warning must disappear:
          a stale "this is fake" notice over genuine renders is its own lie. */}
      {imageProviderName === "mock" && (
        <div className="card flex flex-wrap items-start gap-2 text-sm" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-thumbs-mock>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--amber-on)" }} aria-hidden />
          <div className="flex-[1_1_24rem]">
            <b>The pictures are placeholders.</b> No image provider is on for this workspace, so each picture comes back
            as an unrelated stock photo. The written ideas below <i>are</i> generated for real: use those, and treat the
            pictures as layout stand-ins, not artwork to publish.
          </div>
          <Link href="/admin/api-keys" className="btn sm">Turn on a provider</Link>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Make thumbnails" className="card flex-[1_1_22rem] max-w-xl flex flex-col gap-3" data-thumbs-make>
          {/* The mode: a two-way switch, each side the address it always was. */}
          <nav aria-label="How" className="inline-flex self-start p-0.5 rounded-xl border border-[var(--line-2)] bg-[var(--zebra)]" data-thumbs-mode>
            <ModeLink href={thumbHref("brainstorm")} on={!clone} icon={<Wand2 className="w-4 h-4" aria-hidden />}>Four ideas from a title</ModeLink>
            <ModeLink href={thumbHref("clone")} on={clone} icon={<Copy className="w-4 h-4" aria-hidden />}>Copy a thumbnail&apos;s style</ModeLink>
          </nav>
          {!editor ? (
            <p className="text-sm text-[var(--mute)] m-0" data-read-only>Making thumbnails is for editors — the ones made so far are beside this.</p>
          ) : clone ? (
            <form data-keep={`thumb-copy:${active.id}`} action={cloneThumbnailAction} className="flex flex-col gap-3">
              <input type="hidden" name="channelId" value={active.id} />
              {/* Was: "We'll analyze palette, typography, composition, and render a
                  new thumbnail." The analysis is real; the render is not, and
                  promising both oversold the half that doesn't work. */}
              <p className="text-sm text-[var(--mute)] m-0 flex items-start gap-1.5">
                <span>
                  Paste a YouTube link or a picture&apos;s address. Publisher fetches that picture and actually looks at it — its
                  colours, the words on it, the crop — then draws your title in the same style. A bare <b>@handle</b>{" "}can&apos;t
                  be opened; you&apos;ll be told plainly if it fell back to the title alone.
                  {imageProviderName === "mock" && " The picture drawn is a placeholder until a provider is turned on."}
                </span>
                <HelpTip text={IMAGE_TIPS.clone} side="bottom" wide />
              </p>
              <label className={label}>
                The thumbnail to copy
                <input name="referenceUrl" required placeholder="https://… or @handle" className={field + " font-mono font-normal"} />
              </label>
              <label className={label}>
                The new video&apos;s title
                <input name="title" required className={field + " font-normal"} />
              </label>
              <div><SubmitButton className="btn primary">Draw it in this style</SubmitButton></div>
            </form>
          ) : (
            <form data-keep={`thumb-ideas:${active.id}`} action={brainstormThumbnailsAction} className="flex flex-col gap-3">
              <input type="hidden" name="channelId" value={active.id} />
              <p className="text-sm text-[var(--mute)] m-0 flex items-start gap-1.5">
                <span>
                  From a working title (and a topic if you like), four ideas in proven formats, each written out and drawn.
                  {imageProviderName === "mock" && " The written ideas are the useful part until a provider is turned on — the pictures beside them are placeholders."}
                </span>
                <HelpTip text={IMAGE_TIPS.brainstorm} side="bottom" wide />
              </p>
              <label className={label}>
                Video title
                <input name="title" required placeholder="e.g. Why your morning routine is broken" className={field + " font-normal"} />
              </label>
              <label className={label}>
                Topic (optional)
                <input name="topic" className={field + " font-normal"} />
              </label>
              <div><SubmitButton className="btn primary">Make four ideas</SubmitButton></div>
            </form>
          )}
        </section>

        <section aria-label="Made so far" className="card flex-[2_1_34rem] min-w-0 flex flex-col gap-3" data-thumbs-made>
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="font-mono font-bold text-base m-0">Made so far</h2>
            <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-[var(--zebra)] text-[var(--slate)]">{history.length}</span>
            <span className="flex-1" />
            <span className="text-xs text-[var(--mute)]">The newest 12, every channel</span>
          </div>
          {history.length === 0 ? (
            <EmptyState variant="inline" line={editor ? "No thumbnails yet — the form beside this makes the first set." : "No thumbnails yet."} />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
              {history.map((t) => {
                const concepts = readJson<{ url: string; label: string }[]>(t.concepts, []);
                const previewUrl = t.renderUrl ?? concepts[0]?.url;
                return (
                  <div key={t.id} className="rounded-xl overflow-hidden border border-[var(--line)] hover:shadow-md transition flex flex-col" data-thumb-tile>
                    {/* Delete sits beside the Link, never inside it — a form
                        nested in an anchor navigates instead of submitting. */}
                    <Link href={`/thumbnails/${t.id}`} className="block">
                      {previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={previewUrl} alt={t.title ?? ""} className="w-full aspect-video object-cover" />
                      ) : (
                        <div className="w-full aspect-video bg-[var(--zebra)] grid place-items-center text-xs text-[var(--mute)]">No preview</div>
                      )}
                      <div className="px-2.5 pt-2 pb-1 flex flex-col gap-0.5">
                        <div className="text-sm font-semibold truncate">{t.title ?? "Untitled"}</div>
                        <div className="text-xs text-[var(--mute)]">{tileLine(t.mode, !!t.renderUrl)}</div>
                      </div>
                    </Link>
                    {editor && (
                      <div className="px-2 pb-2 mt-auto flex justify-end">
                        <DeleteButton kind="thumbnail" id={t.id} name={t.title ?? "Untitled"} returnTo="/thumbnails" iconOnly />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ModeLink({ href, on, icon, children }: { href: string; on: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? "true" : undefined}
      className={"flex items-center gap-1.5 px-3 min-h-10 rounded-lg text-sm font-semibold transition " + (on ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--slate)] hover:text-[var(--ink)]")}
    >
      {icon} {children}
    </Link>
  );
}
