import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { houseRules } from "@/lib/house-rules";
import { db } from "@/lib/db";
import { getSetting, settingsFrom } from "@/lib/settings";
import { frameDetails } from "@/lib/social/post-image";
import { IMAGE_STYLE_KEY } from "@/lib/social/image-styles";
import { FRAME_HANDLE_KEY, FRAME_ICONS_KEY, FRAME_KEY, FRAME_WEBSITE_KEY } from "@/lib/social/frame";
import { BRAND_DOC_ACCEPT, BRAND_DOC_MAX_BYTES } from "@/lib/brand-docs";
import { storiesBlock } from "@/lib/customer-stories";
import { storiesInUse } from "@/lib/customer-stories-run";
import { keptRows, savedDraft } from "@/lib/brand-summary";
import { canFollow } from "@/lib/role-links";
import { CustomerBriefSection } from "@/components/CustomerBriefSection";
import { customerBrief } from "@/lib/assistant/customer-brief";
import { getActiveChannel } from "@/lib/channel";
import { BrandEditor } from "@/components/BrandEditor";

// Brand (2026-12-06, the owner's "Build Brand", from the "Brand" mock-up): what the writing and the pictures draw
// on, in seven groups with ONE Save for the whole page, and two live previews — the post picture's frame and the
// words the writer is given. This page reads the rows; lib/brand-summary.ts holds every rule; BrandEditor keeps the
// draft; saveBrandAction writes only what changed. Topics, experts, keywords, accounts, tone and the app's own
// colour and logo are counted here and kept where their own editors are.

type SP = { ok?: string; warn?: string; err?: string };

export default async function BrandPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const role = membership.role;
  const ws = workspace.id;

  const [kit, org, facts, docs, styleRaw, frameRaw, handleRaw, websiteRaw, iconsRaw] = await Promise.all([
    db.brandKit.findUnique({ where: { workspaceId: ws } }),
    db.orgProfile.findUnique({ where: { workspaceId: ws } }),
    db.brandFact.findMany({ where: { workspaceId: ws }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    db.brandDocument.findMany({ where: { workspaceId: ws }, orderBy: { createdAt: "asc" } }),
    getSetting(IMAGE_STYLE_KEY, ws).catch(() => ""),
    getSetting(FRAME_KEY, ws).catch(() => ""),
    getSetting(FRAME_HANDLE_KEY, ws).catch(() => ""),
    getSetting(FRAME_WEBSITE_KEY, ws).catch(() => ""),
    getSetting(FRAME_ICONS_KEY, ws).catch(() => ""),
  ]);
  const [tone, lookFrom, stories, storiesWaiting] = await Promise.all([houseRules(ws), settingsFrom(ws, "pictures"), storiesInUse(ws), db.customerStory.count({ where: { workspaceId: ws, status: "waiting" } })]);
  const [found, topicsActive, topicsArchived, personas, experts, keywords, clusters, socialsConnected, socialsTotal] = await Promise.all([
    // What the frame falls back to for a blank handle or website, and whether a logo it can use is on file.
    frameDetails(ws, { handle: "", website: "" }).catch(() => null),
    db.topic.count({ where: { workspaceId: ws, status: "active" } }),
    db.topic.count({ where: { workspaceId: ws, status: { not: "active" } } }),
    db.smeProfile.count({ where: { workspaceId: ws, status: "active", kind: "persona" } }),
    db.smeProfile.count({ where: { workspaceId: ws, status: "active", kind: { not: "persona" } } }),
    db.keyword.count({ where: { workspaceId: ws } }),
    db.keyword.groupBy({ by: ["cluster"], where: { workspaceId: ws, cluster: { not: null } } }).then((g) => g.length),
    db.zernioAccount.count({ where: { workspaceId: ws, status: "connected" } }),
    db.zernioAccount.count({ where: { workspaceId: ws, shareEndedAt: null } }),
  ]);

  // What Elsie knows about the customer (lib/assistant/customer-brief.ts) — the same object her prompt reads,
  // read fresh here. A read that fails leaves the panel out.
  const { active: activeChannel } = await getActiveChannel();
  const brief = await customerBrief(ws, activeChannel?.id ?? null, { fresh: true }).catch(() => null);

  const saved = savedDraft({ kit, org, style: styleRaw, frame: frameRaw, handle: handleRaw, website: websiteRaw, icons: iconsRaw, facts, docs });
  const kept = keptRows({
    toneSet: Boolean(tone?.trim()),
    topicsActive, topicsArchived, stories: stories.length, storiesWaiting, experts, personas, keywords, clusters, socialsConnected, socialsTotal,
    appAccent: workspace.accentColor ?? null,
    appLogo: Boolean(workspace.logoKey),
  }).map((r) => ({ ...r, href: canFollow(r.href, role) ? r.href : null }));

  // A save remounts the editor on what was saved: the key changes whenever the saved state does.
  const version = hash(JSON.stringify(saved));
  const notice = sp.err ? { kind: "err" as const, text: sp.err } : sp.warn ? { kind: "warn" as const, text: sp.warn } : sp.ok ? { kind: "ok" as const, text: sp.ok } : null;

  return (
    <BrandEditor
      key={version}
      keepAs={workspace.id}
      workspaceName={workspace.name}
      saved={saved}
      facts={{
        appAccent: workspace.accentColor ?? null,
        logoOnFile: Boolean(found?.logo),
        foundHandle: found?.handle ?? null,
        foundWebsite: found?.website ?? null,
      }}
      tone={tone}
      stories={storiesBlock(stories)}
      lookFrom={lookFrom?.name ?? null}
      kept={kept}
      admin={canAdmin(role)}
      editor={canEdit(role)}
      notice={notice}
      docAccept={BRAND_DOC_ACCEPT}
      docMaxBytes={BRAND_DOC_MAX_BYTES}
    >
      {brief && <CustomerBriefSection brief={brief} role={role} channelName={activeChannel?.name ?? null} />}
    </BrandEditor>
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
