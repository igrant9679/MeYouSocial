import { requireChannel } from "@/lib/channel";
import { canAdmin, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { inheritedModelNote, modelChoices, resolveUsableModel } from "@/lib/llm";
import { getPublicUrl } from "@/lib/public-url";
import { REPORT_KIND } from "@/lib/deep-research";
import { deletionImpact } from "@/lib/deletable";
import { resumeHref } from "@/lib/channel-drafts";
import { profileFact, savedDraft, type ChannelFacts } from "@/lib/channel-summary";
import { ChannelEditor, type KeptRow } from "@/components/ChannelEditor";
import { DeleteButton } from "@/components/DeleteButton";

// One channel (2026-12-07, the owner's "Build Channels", from the "One channel" mock-up): what its scripts draw on,
// in seven groups with ONE Save — About the channel, Voice, Audience, Memory, Scripts start from, Thumbnails,
// Suggestions from viewers — and beside them, word for word, what the script writer is told. This page reads the
// rows; lib/channel-summary.ts holds every rule; ChannelEditor keeps the draft; saveChannelAction writes only what
// changed. It replaced the channel's Home, Audience, Memory and Settings tabs and the suggestions form; its ideas,
// scripts, competitors, research, templates and suggestions queue are counted here and kept on their own pages.

type SP = { ok?: string; err?: string };

export default async function ChannelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { channel, workspace, membership } = await requireChannel(id);
  const ws = workspace.id;

  const [profiles, audience, memory, templates, choices, inherited, runs, publicBase] = await Promise.all([
    db.voiceProfile.findMany({ where: { channelId: id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.audienceAvatar.findUnique({ where: { channelId: id } }),
    db.channelMemoryEntry.findMany({ where: { channelId: id }, orderBy: { createdAt: "asc" } }),
    db.template.findMany({ where: { OR: [{ channelId: id }, { channelId: null }] }, orderBy: { name: "asc" }, select: { id: true, name: true, kind: true, channelId: true } }),
    modelChoices(ws),
    inheritedModelNote(ws),
    resolveUsableModel(channel.defaultModel ?? "", ws),
    getPublicUrl(),
  ]);
  const [ideas, scripts, competitors, reports, newSuggestions] = await Promise.all([
    db.idea.count({ where: { channelId: id } }),
    db.script.count({ where: { channelId: id } }),
    db.competitor.count({ where: { channelId: id } }),
    db.researchSource.count({ where: { channelId: id, scriptId: null, kind: REPORT_KIND } }),
    db.audienceSubmission.count({ where: { channelId: id, status: "new" } }),
  ]);

  const saved = savedDraft({
    channel,
    defaultProfileId: profiles.find((p) => p.isDefault)?.id ?? null,
    audience,
    memory: memory.map((m) => ({ id: m.id, body: m.body })),
  });
  const facts: ChannelFacts = {
    channelId: id,
    profiles: profiles.map(profileFact),
    templates: templates.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
    linked: channel.linkedYoutubeId ? { id: channel.linkedYoutubeId, handle: channel.linkedYoutubeHandle } : null,
    modelInherited: `Workspace default (${inherited})`,
    publicBase: publicBase.replace(/\/+$/, ""),
    newSuggestions,
  };
  const own = templates.filter((t) => t.channelId === id).length;
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const kept: KeptRow[] = [
    { id: "ideas", name: "Ideas", value: n(ideas, "idea"), cta: "Open Ideas", href: `/ideas?channel=${id}` },
    { id: "scripts", name: "Scripts", value: n(scripts, "script"), cta: "Open Scripts", href: `/channels/${id}/scripts` },
    { id: "competitors", name: "Competitors", value: `${n(competitors, "channel")} tracked`, cta: "Open Competitors", href: `/channels/${id}/competitors` },
    { id: "research", name: "Deep research", value: n(reports, "report"), cta: "Open Deep research", href: `/channels/${id}/research` },
    { id: "templates", name: "Templates", value: own ? `${n(own, "template")} of its own` : "Only the shared ones", cta: "Open Templates", href: `/channels/${id}/templates` },
    { id: "suggestions", name: "Suggestions", value: newSuggestions ? `${newSuggestions} new` : "None new", cta: "Open the queue", href: `/channels/${id}/submissions` },
  ];

  // A save remounts the editor on what was saved: the key changes whenever the saved state does.
  const version = hash(JSON.stringify([saved, facts.profiles.map((p) => [p.id, p.status, p.label])]));
  const notice = sp.err ? { kind: "err" as const, text: sp.err } : sp.ok ? { kind: "ok" as const, text: sp.ok } : null;
  const admin = canAdmin(membership.role);

  return (
    <ChannelEditor
      key={version}
      saved={saved}
      facts={facts}
      choices={choices}
      modelRuns={runs}
      kept={kept}
      admin={admin}
      editor={canEdit(membership.role)}
      notice={notice}
      resume={channel.differentiation === null ? resumeHref({ id, name: channel.name, linkedYoutubeId: channel.linkedYoutubeId, competitors }) : null}
    >
      {admin && (
        <details className="card !py-0 group/fold" style={{ borderColor: "var(--rose)" }} data-channel-delete>
          <summary className="flex flex-wrap items-center gap-2 min-h-[52px] py-2 cursor-pointer list-none select-none">
            <span className="font-mono text-base font-bold" style={{ color: "var(--rose-on)" }}>Delete this channel</span>
            <span className="flex-1 basis-48 text-xs text-[var(--mute)]">Everything filed under it goes too. There is no undo.</span>
          </summary>
          <div className="pb-3.5 flex flex-col gap-2">
            <p className="m-0 text-sm">
              Deleting <b>{channel.name}</b> also removes its scripts, ideas, projects and everything else filed under it. There is no undo and no export.
            </p>
            <DeleteButton kind="channel" id={id} name={channel.name} confirmName impact={await deletionImpact("channel", id, ws)} returnTo="/channels" label="Delete this channel" />
          </div>
        </details>
      )}
    </ChannelEditor>
  );
}

/** A short, stable fingerprint (FNV-1a) — only to tell one saved state from the next. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
