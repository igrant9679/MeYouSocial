import { ACCESS_MARK, accessOf } from "@/lib/search-access";
import { TEXT_PROVIDERS } from "@/lib/llm/models";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { env } from "@/lib/env";
import { getApiKey, KEY_PROVIDERS } from "@/lib/llm/keys";
import { resolveImageProviderName } from "@/lib/images";
import { getVideoProviderSetting } from "@/lib/video";
import { autonomyStatus } from "@/lib/autonomy";
import { isGloballyPaused } from "@/lib/governance";
import { getQueue, formatInZone } from "@/lib/social/slots";

/**
 * One Settings (One-Loop step 5): the read side. Every dial the loop reads is
 * summarised here under the question it answers, so the Settings overview can
 * say in one sentence what is true, and the Connections tab can list what is
 * connected and what is missing — with the page that fixes it. Read-only;
 * the writes stay with the actions that own them.
 */

export type ConnState = "ok" | "missing" | "partial";
/**
 * `required`: the daily loop (write → source → illustrate → share) stops without
 * it, so only these count as "missing" in the headline (E-SET-03); the rest add
 * a capability. `source`: where the key it reads comes from.
 */
export type ConnRow = { key: string; label: string; state: ConnState; detail: string; href: string; note?: string; required: boolean; source?: string };

/** The loop can't run without these; everything else is a capability on top. */
const REQUIRED: ReadonlySet<string> = new Set(["llm", "search", "images", "social"]);

const AI_KEYS: ReadonlySet<string> = new Set(["anthropic", "google", "openai", "openrouter", "deepseek", "elevenlabs", "heygen"].map((p) => `api_key:${p}`));

/** Which layer a key resolves from: this workspace's own, one another workspace shares, the platform's, or the server's environment. */
async function keySource(workspaceId: string, settingKey: string, envName?: string): Promise<string | undefined> {
  const { getWorkspaceSettingRaw } = await import("@/lib/settings");
  if (await getWorkspaceSettingRaw(workspaceId, settingKey).catch(() => "")) return "this workspace's key";
  // A key another workspace shares comes before the platform's, as getSetting resolves it.
  const { sharedKeySource } = await import("@/lib/key-shares");
  const sharedBy = await sharedKeySource(workspaceId, settingKey).catch(() => null);
  if (sharedBy) return `a key shared by ${sharedBy}`;
  // A paying member's AI never runs on the platform's keys (lib/own-key.ts).
  if (AI_KEYS.has(settingKey) && (await (await import("@/lib/own-key")).needsOwnKey(workspaceId))) return undefined;
  const { db: d } = await import("@/lib/db");
  if ((await d.setting.findUnique({ where: { key: settingKey } }).catch(() => null))?.value) return "the platform's key";
  if (envName && process.env[envName]) return "the server's environment";
  return undefined;
}

const hasValue = (v: string | null | undefined) => !!(v && v.trim());

export async function connectionRows(workspaceId: string): Promise<ConnRow[]> {
  const [
    llmKeys, tavily, serper, dataforseo, keywordsEverywhere, serpapi, elevenlabs, heygen, youtube, imageProvider, videoProvider, ttsProvider, storageRow,
    social, socialConnected, mailboxes, wp, gscSite, gaToken, channels, ytChannels,
  ] = await Promise.all([
    Promise.all(KEY_PROVIDERS.map(async (p) => ({ p, ok: hasValue(await getApiKey(p, workspaceId).catch(() => "")) }))),
    // Resolved the way the providers resolve them — the workspace's, the
    // platform's, then the environment (SET-04: env-set keys read "missing").
    getSetting("api_key:tavily", workspaceId).then((v) => v || process.env.TAVILY_API_KEY || "", () => ""),
    getSetting("api_key:serper", workspaceId).then((v) => v || process.env.SERPER_API_KEY || "", () => ""),
    getSetting("api_key:dataforseo", workspaceId).then((v) => v || process.env.DATAFORSEO_AUTH || "", () => ""),
    getSetting("api_key:keywordseverywhere", workspaceId).then((v) => v || process.env.KEYWORDS_EVERYWHERE_API_KEY || "", () => ""),
    getSetting("api_key:serpapi", workspaceId).then((v) => v || process.env.SERPAPI_API_KEY || "", () => ""),
    getApiKey("elevenlabs", workspaceId).catch(() => ""),
    getApiKey("heygen", workspaceId).catch(() => ""),
    getApiKey("youtube", workspaceId).catch(() => ""),
    resolveImageProviderName(workspaceId).catch(() => "mock"),
    getVideoProviderSetting(workspaceId).catch(() => "auto" as const),
    getSetting("tts:provider", workspaceId).catch(() => ""),
    import("@/lib/storage").then((m) => m.getStorageBackendSetting()).catch(() => "local"),
    db.zernioAccount.count({ where: { workspaceId, shareEndedAt: null } }),
    db.zernioAccount.count({ where: { workspaceId, status: "connected" } }),
    db.unipileAccount.count({ where: { workspaceId, status: "connected" } }),
    db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true } }),
    import("@/lib/analytics/gsc").then((m) => m.gscConfigured(workspaceId)).catch(() => false),
    import("@/lib/analytics/ga4").then((m) => m.ga4Configured(workspaceId)).catch(() => false),
    db.channel.count({ where: { workspaceId } }),
    db.channel.count({ where: { workspaceId, linkedYoutubeHandle: { not: null } } }),
  ]);

  // ⚠ Set up is not read: Google can refuse a connection for weeks (2027-01-01).
  const synced = await import("@/lib/analytics/sync").then((m) => m.readSyncStatus(workspaceId)).catch((): import("@/lib/analytics/sync").SyncStatus => ({}));
  const gscA = accessOf(gscSite, synced.gsc);
  const gaRead = accessOf(gaToken, synced.ga4);
  const gaA = gaRead === "ok" && (await import("@/lib/analytics/ga4-site").then((m) => m.wrongVisitsHere(workspaceId)).catch(() => null)) ? "elsewhere" : gaRead;

  // Reach (the Agent-Reach port): Exa's key, the free public services dial,
  // and what each live source last did — the "doctor" (2026-11-09).
  const reach = await import("@/lib/reach/core");
  const [exaKey, freeReach, reachHealthRows] = await Promise.all([
    reach.keyFor("exa", workspaceId).then(Boolean, () => false),
    reach.freeServicesOn(workspaceId).catch(() => true),
    reach.reachHealth(workspaceId).catch(() => []),
  ]);
  const reachRow = (() => {
    const tried = reachHealthRows.filter((h) => h.okAt || h.failAt);
    const failing = tried.filter((h) => h.failAt && (!h.okAt || h.failAt > h.okAt));
    const day = (d: Date) => d.toISOString().slice(0, 10);
    return {
      state: (!freeReach && !exaKey ? "missing" : failing.length ? "partial" : "ok") as ConnState,
      detail: !freeReach && !exaKey
        ? "free public sources are off — pages are read by this server only, and Reddit and social posts only with an Exa key"
        : tried.length === 0
          ? "reading pages (Jina Reader, Exa), Reddit threads, public social posts, GitHub and YouTube captions — nothing used yet"
          : tried.map((h) => failing.includes(h)
              ? `${h.label}: failed ${day(h.failAt!)} (${(h.error ?? "").slice(0, 90)})`
              : `${h.label}: worked ${day(h.okAt!)}${h.via ? ` via ${h.via}` : ""}`).join(" · "),
    };
  })();

  // Only the providers the router can write with (SET-04: a stored GPT or
  // DeepSeek key read as "Writing ok" while every call went to the mock).
  const llmOn = llmKeys.filter((k) => k.ok && TEXT_PROVIDERS.includes(k.p)).map((k) => k.p);
  const { providerRefusals } = await import("@/lib/llm/provider-health");
  const refusals = await providerRefusals(workspaceId).catch(() => []);
  const googleKey = llmKeys.some((k) => k.p === "google" && k.ok);
  const rows: Array<Omit<ConnRow, "required">> = [
    {
      key: "llm", label: "Writing (LLM keys)", href: "/admin/api-keys",
      state: !llmOn.length ? "missing" : refusals.length ? "partial" : "ok",
      detail: !llmOn.length
        ? "no Claude or Gemini key — every generation falls to the mock and is refused for unattended work"
        : refusals.length
          ? `${llmOn.join(" · ")} — but ${refusals.map((r) => r.kind === "model" ? `${r.provider} no longer offers a model set here` : `${r.provider} is refusing calls (${r.kind === "credits" ? "out of credits" : r.kind === "quota" ? "over quota" : "key rejected"})`).join("; ")}`
          : llmOn.join(" · "),
    },
    {
      key: "search", label: "Live web search (citations)", href: "/admin/api-keys",
      state: hasValue(tavily) || hasValue(serper) || exaKey || freeReach ? "ok" : "missing",
      detail: [hasValue(tavily) && "Tavily", hasValue(serper) && "Serper", exaKey && "Exa"].filter(Boolean).join(" · ")
        || (freeReach ? "free public search (Exa, rate-limited) — a Tavily, Serper or Exa key raises the limits" : "no search — free public sources are off and no key is set, so [NEEDS SOURCE] claims cannot be auto-sourced"),
    },
    {
      key: "reach", label: "Live sources (pages, Reddit, social posts, GitHub, captions)", href: "/admin/api-keys#reach",
      state: reachRow.state,
      detail: reachRow.detail,
    },
    {
      key: "search-data", label: "Keyword volume (search data)", href: "/admin/api-keys",
      state: hasValue(dataforseo) || hasValue(keywordsEverywhere) ? "ok" : "missing",
      // SerpApi answers only the questions people ask: it never makes volume "ok".
      detail: hasValue(dataforseo) || hasValue(keywordsEverywhere)
        ? [hasValue(dataforseo) && "DataForSEO", hasValue(keywordsEverywhere) && "Keywords Everywhere", hasValue(serpapi) && "SerpApi for the questions people ask"].filter(Boolean).join(" · ")
        : `no volume key — the keyword strategy shows no volume or competition (optional)${hasValue(serpapi) ? "; SerpApi gives the questions people ask" : ""}`,
    },
    {
      key: "images", label: "Images", href: "/admin/api-keys",
      state: imageProvider === "mock" ? "missing" : "ok",
      detail: imageProvider === "mock" ? "resolving to the mock — drafts arrive without real images" : `resolving to ${imageProvider}`,
    },
    {
      key: "video", label: "Video (Google)", href: "/admin/api-keys",
      state: videoProvider === "mock" || (videoProvider === "auto" && !googleKey) ? "missing" : "ok",
      detail: videoProvider === "mock" ? "set to mock" : googleKey ? `${videoProvider} on the Google key` : "auto, but no Google key — renders would be placeholders",
    },
    {
      key: "voice", label: "Voice (ElevenLabs)", href: "/admin/api-keys#key-elevenlabs",
      state: hasValue(elevenlabs) && ttsProvider !== "mock" ? "ok" : "missing",
      detail: hasValue(elevenlabs) ? (ttsProvider === "mock" ? "key present, provider set to mock" : "key present") : "no key — voiceovers are silent placeholders",
    },
    {
      key: "shorts", label: "Branded shorts (HeyGen)", href: "/admin/api-keys#key-heygen",
      state: hasValue(heygen) ? "ok" : "missing",
      detail: hasValue(heygen) ? "key present" : "no key — the Render branded short button stays off",
    },
    {
      key: "youtube", label: "YouTube Data API", href: "/admin/api-keys#key-youtube",
      // A present key is not a working one while the server forces the mock (tracker #24).
      state: hasValue(youtube) && !env.USE_MOCK_YOUTUBE ? "ok" : "missing",
      detail: env.USE_MOCK_YOUTUBE
        ? "USE_MOCK_YOUTUBE is on for this server — every YouTube read is a placeholder, key or not"
        : hasValue(youtube) ? "platform key present" : "no key — Intel lookups are mocked",
    },
    {
      key: "channels", label: "YouTube channels", href: "/channels",
      state: channels === 0 ? "missing" : ytChannels === channels ? "ok" : "partial",
      detail: channels === 0 ? "no channel — the video studio has nothing to write for" : `${ytChannels} of ${channels} linked to a YouTube handle`,
    },
    {
      key: "social", label: "Social accounts (Zernio)", href: "/admin/connections",
      state: socialConnected > 0 ? (socialConnected === social ? "ok" : "partial") : "missing",
      detail: social === 0 ? "none connected — nothing can be distributed" : `${socialConnected} of ${social} connected`,
    },
    {
      key: "mail", label: "Mailbox (Unipile)", href: "/admin/connections",
      state: mailboxes > 0 ? "ok" : "missing",
      detail: mailboxes > 0 ? `${mailboxes} connected — invitations and digests send for real` : "none — invitations are logged, not delivered (SMTP is blocked on this host)",
    },
    {
      key: "wordpress", label: "Website (WordPress)", href: "/website",
      state: wp ? "ok" : "missing",
      detail: wp ? wp.baseUrl : "not connected — articles park at final approval",
    },
    {
      key: "analytics", label: "Analytics (Search Console + GA4)", href: "/admin/analytics",
      state: gscA === "none" && gaA === "none" ? "missing" : [gscA, gaA].every((a) => a === "ok" || a === "waiting") ? "ok" : "partial",
      detail: [gscA !== "none" && `Search Console ${ACCESS_MARK[gscA].text}`, gaA !== "none" && `GA4 ${ACCESS_MARK[gaA].text}`].filter(Boolean).join(" · ") || "nothing connected — Measure shows dashes",
    },
    {
      key: "storage", label: "Storage", href: "/admin/api-keys",
      // The real backend (it compared the stored value with "drive"; it's "gdrive").
      state: storageRow === "gdrive" ? "ok" : "partial",
      detail: storageRow === "gdrive" ? "Google Drive" : "local disk — files are lost when the server is redeployed",
      note: "platform-wide",
    },
  ];
  // Where each key-backed row reads from (E-SET-03), so "ok" says whose key it is.
  const sources: Record<string, Promise<string | undefined>> = {
    llm: Promise.all(llmOn.map((p) => keySource(workspaceId, `api_key:${p}`))).then((s) => [...new Set(s.filter(Boolean))].join(" and ") || undefined),
    search: hasValue(tavily) || hasValue(serper)
      ? keySource(workspaceId, hasValue(tavily) ? "api_key:tavily" : "api_key:serper", hasValue(tavily) ? "TAVILY_API_KEY" : "SERPER_API_KEY")
      : exaKey ? keySource(workspaceId, "api_key:exa", "EXA_API_KEY") : Promise.resolve(freeReach ? "free public search" : undefined),
    "search-data": keySource(workspaceId, hasValue(dataforseo) ? "api_key:dataforseo" : "api_key:keywordseverywhere", hasValue(dataforseo) ? "DATAFORSEO_AUTH" : "KEYWORDS_EVERYWHERE_API_KEY"),
    voice: keySource(workspaceId, "api_key:elevenlabs", "ELEVENLABS_API_KEY"),
    shorts: keySource(workspaceId, "api_key:heygen", "HEYGEN_API_KEY"),
    youtube: keySource(workspaceId, "api_key:youtube", "YOUTUBE_API_KEY"),
  };
  return Promise.all(rows.map(async (r) => ({
    ...r,
    required: REQUIRED.has(r.key),
    ...(r.state !== "missing" && r.key in sources ? { source: await sources[r.key].catch(() => undefined) } : {}),
  })));
}

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export async function setupOverview(workspaceId: string) {
  const now = new Date();
  const [autonomy, paused, roles, invitations, queue, campaigns, conns, publishDayRaw] = await Promise.all([
    autonomyStatus(workspaceId),
    isGloballyPaused(workspaceId),
    db.membership.groupBy({ by: ["role"], where: { workspaceId, status: "active" }, _count: { _all: true } }),
    db.invitation.count({ where: { workspaceId, acceptedAt: null, expiresAt: { gt: now } } }),
    getQueue(workspaceId),
    db.campaign.count({ where: { workspaceId, status: "active" } }),
    connectionRows(workspaceId),
    getSetting("autopilot:publish_day", workspaceId).catch(() => ""),
  ]);
  const count = (r: string) => roles.find((x) => x.role === r)?._count._all ?? 0;
  const members = { admins: count("ADMIN"), editors: count("EDITOR"), viewers: count("VIEWER") };
  const slotsPerWeek = queue.slots.length;
  const nextFree = queue.free[0] ? formatInZone(queue.free[0].at, queue.timeZone) : null;
  // The raw setting is a Date#getDay digit or "" (any day); the full name, or
  // null, so callers can write "on Wednesdays" / "any day" without guessing.
  const publishDayLabel = /^[0-6]$/.test(publishDayRaw) ? DAY[Number(publishDayRaw)] : null;
  return {
    autonomy, paused, members, invitations,
    schedule: { slotsPerWeek, timeZone: queue.timeZone, timeZoneConfigured: queue.timeZoneConfigured, nextFree, campaigns },
    connections: conns,
    // Only what the loop needs (E-SET-03); optional extras are counted apart.
    missing: conns.filter((c) => c.required && c.state === "missing"),
    extrasOff: conns.filter((c) => !c.required && c.state === "missing").length,
    publishDayLabel,
  };
}
