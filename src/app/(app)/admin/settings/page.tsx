import { LANGUAGES, languageName } from "@/lib/writing-language";
import { stop } from "@/lib/sentence";
import { Palette, CheckCircle2, AlertTriangle, Download } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { inheritedDefault, modelChoices, resolveUsableModel } from "@/lib/llm";
import { modelLabel } from "@/lib/llm/models";
import { ModelOptions, ModelChoiceNote } from "@/components/ModelOptions";
import { updateWorkspaceSettingsAction } from "@/app/actions/admin";
import { getSetting } from "@/lib/settings";
import { CHANNEL_CREATORS_SETTING } from "@/lib/channel-drafts";
import { saveWorkspaceAccentAction, uploadWorkspaceLogoAction, clearWorkspaceLogoAction, copyBrandingFromAction } from "@/app/actions/branding";
import { ModelTiersCard } from "@/components/ModelTiersCard";
import { SecondWriterCard } from "@/components/SecondWriterCard";
import { SharedSettingsCard } from "@/components/SharedSettingsCard";
import { getPostingTimeZone } from "@/lib/social/slots";

// Workspace settings: name, defaults, and per-company branding (accent color +
// logo — applied to the whole app chrome for this workspace only).


// Preset accents drawn from the app's own hue palette (all pass the same
// contrast treatment the default coral gets).
// raw-colour: presets saved as the workspace's accent hex (a colour input needs hex, not a token).
const ACCENT_PRESETS = ["#E5482F", "#6D28D9", "#2563EB", "#0D9488", "#D97706", "#DB2777", "#4F46E5", "#15924B", "#0891B2", "#E11D48"];

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { workspace, user } = await requireRole("ADMIN");
  const { ok, err } = await searchParams;
  // Other workspaces this person also administers — where "Copy branding from" can take its look.
  const brandSources = (
    await db.membership.findMany({
      where: { userId: user.id, role: "ADMIN", status: "active", workspaceId: { not: workspace.id }, workspace: { deletedAt: null } },
      select: { workspace: { select: { id: true, name: true } } },
      orderBy: { workspace: { name: "asc" } },
    })
  ).map((m) => m.workspace);
  const channels = await db.channel.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" } });
  const [choices, systemRuns, runs, channelCreators, timeZone] = await Promise.all([
    modelChoices(workspace.id),
    // "The system default" is what this workspace inherits: the platform's default when the operator set one and it has no key of its own.
    inheritedDefault(workspace.id).then((m) => resolveUsableModel(m, workspace.id)),
    resolveUsableModel(workspace.defaultModel ?? "", workspace.id),
    getSetting(CHANNEL_CREATORS_SETTING, workspace.id).catch(() => ""),
    getPostingTimeZone(workspace.id),
  ]);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Workspace settings</h1>
          <p className="text-xs text-[var(--mute)] m-0">Defaults applied to every new channel + script.</p>
        </div>
      </div>

      <form action={updateWorkspaceSettingsAction} className="card flex flex-col gap-4">
        <Field name="name" label="Workspace name" defaultValue={workspace.name} required />

        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Default channel (visible to new users)</span>
          <select key={`defaultChannelId:${workspace.defaultChannelId ?? ""}`} name="defaultChannelId" defaultValue={workspace.defaultChannelId ?? ""} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">No default</option>
            {channels.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Default AI model</span>
          <select key={`defaultModel:${workspace.defaultModel ?? ""}`} name="defaultModel" defaultValue={workspace.defaultModel ?? ""} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">Use the system default ({modelLabel(systemRuns)})</option>
            <ModelOptions choices={choices} current={workspace.defaultModel} detail />
          </select>
          <ModelChoiceNote choices={choices} current={workspace.defaultModel} runs={runs} />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Language for articles and posts</span>
          <select key={`defaultLanguage:${workspace.defaultLanguage ?? "en"}`} name="defaultLanguage" defaultValue={workspace.defaultLanguage ?? "en"} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            {LANGUAGES.map((l) => (<option key={l} value={l}>{languageName(l)}</option>))}
          </select>
          <span className="text-2xs text-[var(--mute)]" data-language-note="">
            New articles, ideas, posts and captions are written in it. A text that exists keeps its own language, a video script follows
            its channel&apos;s, and Publisher&apos;s own pages stay in English.
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Who can start channels</span>
          <select key={`channelCreators:${channelCreators === "admins" ? "admins" : ""}`} name="channelCreators" defaultValue={channelCreators === "admins" ? "admins" : ""} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">Editors and admins</option>
            <option value="admins">Admins only</option>
          </select>
          <span className="text-2xs text-[var(--mute)]">Covers starting the channel wizard and picking up an unfinished one.</span>
        </label>

        <div className="flex justify-end"><SubmitButton className="btn primary">Save settings</SubmitButton></div>
      </form>

      {/* A model for each kind of job (lib/llm/tiers.ts) — its own form and save. */}
      <ModelTiersCard workspaceId={workspace.id} timeZone={timeZone} />
      <SecondWriterCard workspaceId={workspace.id} timeZone={timeZone} />
      <SharedSettingsCard workspaceId={workspace.id} userId={user.id} timeZone={timeZone} />

      {/* Branding — per-company chrome. Only THIS workspace sees it. */}
      <div className="flex items-center gap-3 mb-2 mt-8">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--pink-soft)", color: "var(--pink-on)" }}>
          <Palette className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-lg leading-tight">Branding</h2>
          <p className="text-xs text-[var(--mute)]">
            Your company&apos;s accent color and logo, applied to the whole app for members of <b>{workspace.name}</b>{stop(workspace.name)}{" "}
            Other companies on this install keep their own look.
          </p>
        </div>
      </div>

      {ok && (
        <div className="card mb-3 flex items-center gap-2 text-sm" style={{ background: "var(--green-soft)", borderColor: "var(--green)" }}>
          <CheckCircle2 className="w-4 h-4" style={{ color: "var(--green-on)" }} />
          {ok === "accent" ? "Accent saved — the app chrome updates immediately." : ok === "logo" ? "Logo uploaded." : ok === "copied" ? "Branding copied — this workspace now has the other's accent color and its own copy of the logo." : "Logo cleared — back to the MeYouSocial mark."}
        </div>
      )}
      {err && (
        <div className="card mb-3 flex items-center gap-2 text-sm" style={{ background: "var(--rose-soft)", borderColor: "var(--rose)" }}>
          <AlertTriangle className="w-4 h-4" style={{ color: "var(--rose-on)" }} />
          {err === "accent" ? "Accent must be a 6-digit hex color like #2563EB." : err === "logo-size" ? "Logo too large (max 2 MB)." : err === "logo-type" ? "Use PNG, JPEG or WebP (SVG isn't accepted — export it as a PNG)." : err === "copy-from" ? "Pick a workspace you are also an admin of." : err === "copy-logo" ? "The other workspace's logo couldn't be read, so nothing was copied. Upload it here instead." : "Pick a file first."}
        </div>
      )}

      <form action={saveWorkspaceAccentAction} className="card mb-3">
        <div className="font-mono font-bold text-sm mb-1">Accent color</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          Drives buttons, active states, badges and highlights. Leave empty and save to reset to the default coral.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {ACCENT_PRESETS.map((c) => (
            <button
              key={c}
              name="accentColor"
              value={c}
              title={c}
              aria-label={`Use accent ${c}`}
              className="w-9 h-9 rounded-xl cursor-pointer border-2 transition-transform hover:scale-110 motion-reduce:transform-none"
              style={{ background: c, borderColor: (workspace.accentColor ?? "var(--brand)") === c ? "var(--ink)" : "transparent" }}
            />
          ))}
          <input
            name="accentColor"
            type="text"
            defaultValue={workspace.accentColor ?? ""}
            placeholder="#RRGGBB"
            pattern="#[0-9a-fA-F]{6}"
            className="w-28 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono"
            autoComplete="off"
          />
          <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
        </div>
      </form>

      <form action={uploadWorkspaceLogoAction} className="card mb-3">
        <div className="font-mono font-bold text-sm mb-1">Logo</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          Shown in the sidebar and menu instead of the MeYouSocial mark. Square works best (it renders at 38px, rounded). PNG, JPEG or WebP, max 2 MB.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {workspace.logoKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={storage.url(workspace.logoKey)} alt={`${workspace.name} logo`} className="w-[38px] h-[38px] rounded-xl object-cover border border-[var(--line)]" />
          ) : (
            <span className="text-2xs font-mono text-[var(--mute)]">none set</span>
          )}
          <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="text-xs flex-1 min-w-0" />
          <SubmitButton className="btn sm" pendingText="Uploading…">Upload</SubmitButton>
          {workspace.logoKey && (
            <button formAction={clearWorkspaceLogoAction} className="btn sm" formNoValidate>Remove</button>
          )}
        </div>
        <p className="text-micro text-[var(--mute)] mt-2">
          Heads-up: logos are stored in the app&apos;s file storage — on the Local backend they vanish on redeploy.
          Configure Google Drive under Settings → Keys → Storage for a logo that survives.
        </p>
      </form>

      {/* Copy another workspace's look, once (2026-11-22). Only workspaces this person also administers. */}
      {brandSources.length > 0 && (
        <form action={copyBrandingFromAction} className="card mb-3" data-copy-branding>
          <div className="font-mono font-bold text-sm mb-1">Copy from another of your workspaces</div>
          <p className="text-2xs text-[var(--mute)] mb-2">
            Replaces this workspace&apos;s accent color and logo with the other&apos;s; the logo becomes this workspace&apos;s own copy.
            It&apos;s a one-time copy, so later changes on either side don&apos;t follow. Branding only: keys are shared under
            Settings → Keys, and social accounts, website, YouTube, mailbox, storage and analytics stay with each workspace.
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <select name="from" required className="border border-[var(--line-2)] rounded-lg p-2 text-sm" defaultValue="">
              <option value="" disabled>Choose a workspace…</option>
              {brandSources.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
            <SubmitButton className="btn sm" pendingText="Copying…">Copy branding</SubmitButton>
          </div>
        </form>
      )}

      {/* Everything this workspace holds, as one file (E-SEC-14) — before a delete, or to keep. */}
      <section id="export" className="card mt-3 flex items-center gap-3 flex-wrap scroll-mt-20">
        <Download className="w-4 h-4 shrink-0" style={{ color: "var(--accent-on)" }} />
        <div className="flex-1 min-w-48 text-xs">
          <b className="text-sm">Download everything</b>
          <p className="m-0 text-[var(--mute)]">Every article, idea, Topic, post, setting and record in this workspace as one JSON file. Key and password values are never in it.</p>
        </div>
        <a href={`/api/workspaces/${workspace.id}/export`} className="btn sm">Download</a>
      </section>
    </div>
  );
}

function Field(props: { name: string; label: string; defaultValue?: string; required?: boolean }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{props.label}</span>
      <input name={props.name} defaultValue={props.defaultValue} required={props.required} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
    </label>
  );
}
