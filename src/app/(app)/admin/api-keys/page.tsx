import Link from "next/link";
import { KeyRound, CheckCircle2, ExternalLink, HardDrive, AlertTriangle } from "lucide-react";
import { requireRole, isPlatformOperator as isOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import {
  checkKeyAction, saveApiKeyAction, saveSearchKeyAction, saveMediaSettingAction, saveStorageSettingAction,
  saveGdriveOauthClientAction, connectGdriveAction, disconnectGdriveAction, saveReachDialAction,
  savePlatformOpenRouterKeyAction, savePlatformDefaultModelAction,
} from "@/app/actions/api-keys";
import { getOpenRouterModels } from "@/lib/llm/openrouter";
import { openrouterModelId, pickerModels } from "@/lib/llm/openrouter-catalog";
import { PLATFORM_DEFAULT_MODEL_KEY, getModel, modelLabel } from "@/lib/llm/models";
import { getVideoProviderSetting } from "@/lib/video";
import { getImageProviderSetting, resolveImageProviderName } from "@/lib/images";
import { getStorageBackendSetting } from "@/lib/storage";
import { getSetting, isPlatformManagedKey, SHAREABLE_KEYS } from "@/lib/settings";
import { sharesGiven, sharesTaken, shareTargets, shareKeyLabel, type TakenShare, type TakenState } from "@/lib/key-shares";
import { shareKeyAction, stopKeyShareAction } from "@/app/actions/key-shares";
import { checkKeyFormat } from "@/lib/key-format";
import { gdriveStatus, parseServiceAccount, getDriveAuthMode } from "@/lib/storage/gdrive";
import { AddAiKey } from "@/components/AddAiKey";
import { isTried } from "@/lib/add-key";
import { describeRefusal, providerRefusals } from "@/lib/llm/provider-health";
import { HelpTip } from "@/components/HelpTip";
import { ADMIN_TIPS } from "@/lib/help-tips";
import { gdriveOauthConnected, gdriveRedirectUri, getGdriveOauthClient, APP_FOLDER_NAME } from "@/lib/storage/gdrive-oauth";
import { getPublicUrl } from "@/lib/public-url";
import { SubmitButton } from "@/components/SubmitButton";
import { keyHistory, ROTATION_SETTING, type KeyChange } from "@/lib/key-history";
import { rotationChecklistAction } from "@/app/actions/api-keys";
import { removeTelegramBotAction, saveTelegramBotAction } from "@/app/actions/team-chats";
import { formatDay } from "@/lib/zoned-dates";
import { requestNow } from "@/lib/request-time";
import { saveLookupCapsAction } from "@/app/actions/what-to-write";
import { readLookups } from "@/lib/what-to-write-data";

// In-app API key management. Admins can paste provider keys here
// instead of editing Railway env vars. DB-stored keys override env vars; env vars
// remain the fallback so existing deployments keep working.

type Row = {
  provider: "anthropic" | "openai" | "google" | "deepseek" | "openrouter" | "xai" | "moonshot" | "minimax";
  label: string;
  envVar: string;
  envValue: string;
  helpUrl: string;
  helpText: string;
  /** What in the app calls it — absent for the providers nothing calls (SET-04). */
  use?: string;
};

const MEDIA_ROWS: Array<{ provider: "youtube" | "elevenlabs" | "heygen"; label: string; envVar: string; helpUrl: string; helpText: string; note: string }> = [
  { provider: "youtube", label: "YouTube Data API", envVar: "YOUTUBE_API_KEY", helpUrl: "https://console.cloud.google.com/apis/credentials", helpText: "Google Cloud Console → Credentials", note: "Powers real channel/video lookups in Intel and onboarding, and the Site audit's page speed — turn on the PageSpeed Insights API in this key's Google Cloud project." },
  { provider: "elevenlabs", label: "ElevenLabs (voiceovers)", envVar: "ELEVENLABS_API_KEY", helpUrl: "https://elevenlabs.io/app/settings/api-keys", helpText: "elevenlabs.io → API keys", note: "Turns the voiceover button on video storyboards into real audio." },
  { provider: "heygen", label: "HeyGen (branded shorts)", envVar: "HEYGEN_API_KEY", helpUrl: "https://app.heygen.com/settings/api", helpText: "app.heygen.com → Settings → API", note: "Renders branded-short title cards on HeyGen's HyperFrames cloud (pay-per-credit). Enables the 'Render branded short' button on approved/published posts." },
];

const ROWS: Row[] = [
  { provider: "anthropic", label: "Anthropic (Claude)",  envVar: "ANTHROPIC_API_KEY",     envValue: env.ANTHROPIC_API_KEY,     helpUrl: "https://console.anthropic.com/settings/keys", helpText: "console.anthropic.com → API Keys", use: "Writing: drafts, scripts, posts, the assistant." },
  { provider: "google",    label: "Google (Gemini)",     envVar: "GOOGLE_GENAI_API_KEY",  envValue: env.GOOGLE_GENAI_API_KEY,  helpUrl: "https://aistudio.google.com/apikey",          helpText: "aistudio.google.com/apikey", use: "Writing, images, video (Gemini Omni Flash) and reading images." },
  { provider: "openai",    label: "OpenAI (GPT)",        envVar: "OPENAI_API_KEY",        envValue: env.OPENAI_API_KEY,        helpUrl: "https://platform.openai.com/api-keys",        helpText: "platform.openai.com → API keys", use: "Images (gpt-image-1) and reading images — not writing." },
  { provider: "deepseek",  label: "DeepSeek",            envVar: "DEEPSEEK_API_KEY",      envValue: env.DEEPSEEK_API_KEY,      helpUrl: "https://platform.deepseek.com/api_keys",      helpText: "platform.deepseek.com", use: "Light jobs only — and only after an admin allows DeepSeek and picks it under Settings → Workspace." },
  { provider: "openrouter", label: "OpenRouter",         envVar: "OPENROUTER_API_KEY",    envValue: env.OPENROUTER_API_KEY,    helpUrl: "https://openrouter.ai/settings/keys",         helpText: "openrouter.ai → Keys", use: "Writing with any of OpenRouter's models — pick one under Settings → Workspace, or on a channel, article or script. Checked with OpenRouter when you save it." },
  { provider: "xai",       label: "xAI (Grok)",          envVar: "XAI_API_KEY",           envValue: env.XAI_API_KEY,           helpUrl: "https://console.x.ai",                        helpText: "console.x.ai" },
  { provider: "moonshot",  label: "Moonshot (Kimi)",     envVar: "MOONSHOT_API_KEY",      envValue: env.MOONSHOT_API_KEY,      helpUrl: "https://platform.moonshot.ai",                helpText: "platform.moonshot.ai" },
  { provider: "minimax",   label: "MiniMax",             envVar: "MINIMAX_API_KEY",       envValue: env.MINIMAX_API_KEY,       helpUrl: "https://www.minimax.io",                      helpText: "minimax.io" },
];

/**
 * Flags a STORED value that doesn't look like a key. The save-time check stops
 * new mistakes; this one surfaces the ones already sitting in the database —
 * without it, a URL saved before the check existed stays invisible behind a row
 * of mask dots until something fails at call time, which is exactly how it went
 * unnoticed in the first place.
 */
function StoredKeyWarning({ provider, value }: { provider: string; value: string }) {
  const problem = value ? checkKeyFormat(provider, value) : null;
  if (!problem) return null;
  return (
    <div className="text-2xs mt-1 px-2 py-1.5 rounded-lg leading-snug" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
      ⚠ The saved value doesn&apos;t look like a key. {problem.reason} Paste the real one below to replace it.
    </div>
  );
}

function mask(s: string): string {
  if (!s) return "";
  if (s.length <= 8) return "•".repeat(s.length);
  return `${s.slice(0, 4)}${"•".repeat(Math.max(4, s.length - 8))}${s.slice(-4)}`;
}

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; confirmRemove?: string }> }) {
  const { workspace, user } = await requireRole("ADMIN");
  const { ok, err, confirmRemove } = await searchParams;

  // Multi-tenant: the page edits THIS workspace's own keys (byKey). Platform
  // rows/env only inform the "platform key in use" chips — their values are
  // never displayed to tenant admins, masked or otherwise.
  const [wsRows, platformRows] = await Promise.all([
    db.workspaceSetting.findMany({ where: { workspaceId: workspace.id } }),
    db.setting.findMany({
      where: { OR: [{ key: { startsWith: "api_key:" } }, { key: { in: ["video:provider", "tts:provider", "storage:backend", "gdrive:service_account", "gdrive:folder_id", PLATFORM_DEFAULT_MODEL_KEY] } }] },
    }),
  ]);
  const byKey = new Map(wsRows.map((s) => [s.key, s.value] as const));
  // A paying member's workspace runs on its own keys (lib/own-key.ts), so the platform's are never shown as in use here.
  const { needsOwnKey, hasOwnKeyFor } = await import("@/lib/own-key");
  const [ownOnly, ownWriter, refusals] = await Promise.all([needsOwnKey(workspace.id), hasOwnKeyFor(workspace.id), providerRefusals(workspace.id).catch(() => [])]);
  // Each key's last change and the rotation checklist (E-SEC-03).
  const history = await keyHistory(workspace.id);
  const rotationSince = byKey.get(ROTATION_SETTING) ? new Date(byKey.get(ROTATION_SETTING)!) : null;
  const storedKeys = wsRows.filter((r) => r.key.startsWith("api_key:") && r.value).map((r) => r.key.slice("api_key:".length)).sort();
  const now = requestNow();
  const lookups = await readLookups(workspace.id, new Date(now));
  // Key sharing (lib/key-shares.ts): what this workspace gives and takes, and the
  // other workspaces this admin could share with.
  const [given, taken, targets] = await Promise.all([sharesGiven(workspace.id), sharesTaken(workspace.id), shareTargets(user.id, workspace.id)]);
  const takenByKey = new Map(taken.map((t) => [t.key, t] as const));
  const givenCount = new Map<string, number>();
  for (const g of given) givenCount.set(g.key, (givenCount.get(g.key) ?? 0) + 1);
  const shareable = wsRows.filter((r) => SHAREABLE_KEYS.has(r.key) && r.value).map((r) => r.key).sort();
  const platformByKey = new Map(platformRows.map((s) => [s.key, s.value] as const));
  const videoProvider = await getVideoProviderSetting(workspace.id);
  const [imageProvider, resolvedImageProvider] = await Promise.all([
    getImageProviderSetting(workspace.id),
    resolveImageProviderName(workspace.id),
  ]);
  // Reach (2026-11-09): the two dials and what each live source last did.
  const { freeServicesOn, reachHealth } = await import("@/lib/reach/core");
  const { searchAllowanceHere } = await import("@/lib/search-allowance");
  const [reachFree, reachRows, searchesHere] = await Promise.all([freeServicesOn(workspace.id), reachHealth(workspace.id), searchAllowanceHere(workspace.id).catch(() => null)]);
  const ideasListen = byKey.get("ideas:listen") !== "off";
  const ttsSetting = byKey.get("tts:provider") ?? platformByKey.get("tts:provider");
  const ttsProvider = ttsSetting === "elevenlabs" ? "elevenlabs" : "mock";

  // Storage is platform infrastructure — card shown only to the platform operator.
  const isPlatformOperator = isOperator(user.email);
  const storageBackend = await getStorageBackendSetting();
  const gdriveSa = parseServiceAccount(platformByKey.get("gdrive:service_account") ?? process.env.GDRIVE_SERVICE_ACCOUNT_JSON ?? "");
  const gdriveFolder = platformByKey.get("gdrive:folder_id") ?? process.env.GDRIVE_FOLDER_ID ?? "";
  const [driveMode, driveOauth, driveOauthClient, origin] = await Promise.all([
    getDriveAuthMode(),
    gdriveOauthConnected(),
    getGdriveOauthClient(),
    getPublicUrl(),
  ]);
  // "Configured" means whatever the ACTIVE mode needs — an OAuth connection, or
  // a service account plus a folder.
  const gdriveConfigured = driveMode === "oauth" ? driveOauth.connected : Boolean(gdriveSa && gdriveFolder);
  // Live check only when it can possibly succeed — keeps the page fast otherwise.
  const drive = isPlatformOperator && gdriveConfigured ? await gdriveStatus() : null;
  // The platform's Telegram bot, for the operator's card — never its token.
  const telegram = isPlatformOperator
    ? await getSetting("telegram:bot").then((raw) => { try { return raw ? (JSON.parse(raw) as { username?: string; webhook?: string | null; webhookError?: string | null }) : null; } catch { return null; } }, () => null)
    : null;
  // OpenRouter for every workspace (2026-11-27): the shared key's presence — never any of it —
  // and the platform default, for the operator only.
  const sharedOpenRouter = isPlatformOperator
    ? { saved: Boolean(platformByKey.get("api_key:openrouter")), env: Boolean(env.OPENROUTER_API_KEY), current: platformByKey.get(PLATFORM_DEFAULT_MODEL_KEY) ?? "" }
    : null;
  const sharedOpenRouterModels = sharedOpenRouter && (sharedOpenRouter.saved || sharedOpenRouter.env) ? pickerModels((await getOpenRouterModels()).models) : [];

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0 flex items-center gap-2">
            AI and service keys <HelpTip text={ADMIN_TIPS.apiKeys} side="bottom" wide />
          </h1>
          <p className="text-xs text-[var(--mute)] m-0">
            Keys for <b>{workspace.name}</b>{" "}— saved per workspace, never visible to other companies on this
            install.{" "}
            {ownOnly
              ? "AI and voice run on keys saved here, or on ones another workspace shares with this one."
              : "Without your own key, calls use one another workspace shares with this one, or else the platform's key where one exists."}
          </p>
          {/* The single most confusing behaviour in the app, said plainly at the
              place that fixes it: a missing key degrades to placeholder text
              rather than erroring, so bad output looks like real output. */}
          {!ownOnly && (
            <p className="text-xs mt-1" style={{ color: "var(--amber-on)" }}>
              {ADMIN_TIPS.mockWarning}
            </p>
          )}
        </div>
      </div>

      {/* A membership runs on its own key from the first payment: one box that takes any of the three (lib/add-key.ts). */}
      {!ownWriter && (ownOnly || workspace.signupSource === "website") && <AddAiKey paid={ownOnly} />}

      {/* After an incident: which keys have been replaced since (E-SEC-03). */}
      <section id="rotation" className="card mb-4 text-xs flex flex-col gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <b>Rotation checklist</b>
          {rotationSince
            ? <span className="text-[var(--mute)]">since {formatDay(rotationSince)} — {storedKeys.filter((k) => (history.get(k)?.at ?? new Date(0)) > rotationSince).length} of {storedKeys.length} keys replaced</span>
            : <span className="text-[var(--mute)]">After a leak or a departure, start one: each key below ticks off once it has been replaced.</span>}
          <span className="flex-1" />
          <form action={rotationChecklistAction}>
            <input type="hidden" name="intent" value={rotationSince ? "clear" : "start"} />
            <SubmitButton className="btn sm" pendingText="…">{rotationSince ? "Clear the checklist" : "Start a checklist"}</SubmitButton>
          </form>
        </div>
        {rotationSince && (
          <ul className="m-0 p-0 grid sm:grid-cols-2 gap-1">
            {storedKeys.map((k) => {
              const done = (history.get(k)?.at ?? new Date(0)) > rotationSince;
              return <li key={k} className="list-none flex items-center gap-1.5"><span style={{ color: done ? "var(--green-on)" : "var(--rose-on)" }}>{done ? "✓" : "✗"}</span><a href={`#key-${k}`} className="underline font-mono">{k}</a>{!done && <span className="text-[var(--mute)]">not replaced yet</span>}</li>;
            })}
            {storedKeys.length === 0 && <li className="list-none text-[var(--mute)]">This workspace stores no keys of its own.</li>}
          </ul>
        )}
      </section>

      {ok && (
        <div className="card mb-4 flex items-center gap-2" style={{ background: "var(--green-soft)", borderColor: "var(--green)" }}>
          <CheckCircle2 className="w-4 h-4" style={{ color: "var(--green-on)" }} />
          <span className="text-sm">Saved {ok}{ok.includes(":") ? "" : " key"}. New requests will use it within ~30s.</span>
        </div>
      )}
      {err && (
        <div className="card mb-4 flex items-center gap-2" style={{ background: "var(--rose-soft)", borderColor: "var(--rose)" }}>
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: "var(--rose-on)" }} />
          <span className="text-sm">{err}</span>
        </div>
      )}

      {ownOnly && ownWriter && (
        <div className="card mb-4 text-xs leading-relaxed" data-own-key-card>
          <p className="m-0">
            <b>This workspace runs on its own AI keys.</b>{" "}
            A paid membership uses your own keys, and the AI company bills you for what you use. One Anthropic, Google or OpenRouter
            key is enough for writing. Pictures need an OpenAI or Google key, and video needs a Google key.
          </p>
        </div>
      )}
      <div className="card mb-4 text-xs text-[var(--mute)] leading-relaxed">
        <p className="mb-1"><strong>Where a key comes from:</strong> this workspace&apos;s own key first; then one another workspace shares with it{ownOnly ? <>. The platform&apos;s AI and voice keys aren&apos;t used here; for the other services, the platform&apos;s comes next.</> : <>; then the platform&apos;s; then the server&apos;s environment.</>}</p>
        <p>Save never clears a key — an empty field is refused. To take one away, use <b>Remove key</b> next to it; you&apos;ll be asked to confirm.</p>
      </div>

      {/* Key sharing between workspaces (lib/key-shares.ts, 2026-11-15). */}
      <section id="shared" className="card mb-4 scroll-mt-20 text-xs flex flex-col gap-3" data-key-shares>
        <div>
          <b className="text-sm">Shared keys</b>
          <p className="text-[var(--mute)] m-0 mt-0.5 leading-relaxed">
            If you are an admin of two workspaces, one can use the other&apos;s key. The key is never copied or shown: the
            other workspace is pointed at it, so replacing the key here reaches them too, and removing it ends the share.
            Their calls are billed to the key&apos;s account and count against its limits.
          </p>
        </div>

        <div>
          <div className="font-mono font-bold mb-1">Shared with other workspaces</div>
          {given.length === 0 ? (
            <p className="text-[var(--mute)] m-0">None of this workspace&apos;s keys are shared.</p>
          ) : (
            <ul className="m-0 p-0 flex flex-col gap-1.5">
              {given.map((g) => (
                <li key={g.id} className="list-none flex items-center gap-2 flex-wrap" data-share-given={g.key}>
                  <span><b>{g.label}</b> → {g.toName}{g.toDeleted ? " (deleted, so not using it)" : ""}</span>
                  <span className="text-[var(--mute)]">since {formatDay(g.at)}{g.by ? `, by ${g.by}` : ""}</span>
                  <span className="flex-1" />
                  <form action={stopKeyShareAction}>
                    <input type="hidden" name="share" value={g.id} />
                    <SubmitButton className="btn sm" pendingText="…">Stop sharing</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {shareable.length === 0 ? (
            <p className="text-[var(--mute)] m-0 mt-2">
              To share one, this workspace needs a key of its own, saved on this page. A key it borrows, or the platform&apos;s, can&apos;t be passed on.
            </p>
          ) : targets.length === 0 ? (
            <p className="text-[var(--mute)] m-0 mt-2">
              A key can be shared only with another workspace where you are an admin too, and you aren&apos;t an admin of any other.
            </p>
          ) : (
            <form action={shareKeyAction} className="flex items-end gap-2 flex-wrap mt-2">
              <label className="flex flex-col gap-0.5">
                <span className="text-[var(--mute)]">Key</span>
                <select name="key" required className="border border-[var(--line-2)] rounded-lg p-1.5 text-sm">
                  {shareable.map((k) => <option key={k} value={k}>{shareKeyLabel(k)}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[var(--mute)]">Share with</span>
                <select name="to" required className="border border-[var(--line-2)] rounded-lg p-1.5 text-sm">
                  {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <SubmitButton className="btn sm" pendingText="Sharing…">Share key</SubmitButton>
            </form>
          )}
        </div>

        <div>
          <div className="font-mono font-bold mb-1">Shared with this workspace</div>
          {taken.length === 0 ? (
            <p className="text-[var(--mute)] m-0">No other workspace shares a key with this one.</p>
          ) : (
            <ul className="m-0 p-0 flex flex-col gap-1.5">
              {taken.map((t) => (
                <li key={t.id} className="list-none flex items-center gap-2 flex-wrap" data-share-taken={t.key}>
                  <span><b>{t.label}</b> from {t.fromName}</span>
                  <span style={{ color: t.state === "in_use" ? "var(--green-on)" : t.state === "own_key" ? "var(--mute)" : "var(--rose-on)" }}>{TAKEN_TEXT[t.state]}</span>
                  <span className="flex-1" />
                  <form action={stopKeyShareAction}>
                    <input type="hidden" name="share" value={t.id} />
                    <SubmitButton className="btn sm" pendingText="…">Stop using it</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* The install-wide mock switch, shown only when it is actually ON — it
          overrides every key on this page, so a pasted key would look saved
          and still produce placeholder text. */}
      {env.USE_MOCK_LLM && (
        <div className="card mb-4 flex items-start gap-2 text-sm" style={{ background: "var(--rose-soft)", borderColor: "var(--rose)" }}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--rose-on)" }} />
          <span>
            Mock mode is on for this whole install, so every generation returns placeholder text whatever key is
            saved here.{" "}
            {isPlatformOperator
              ? <>Remove <code className="font-mono">USE_MOCK_LLM</code> from the server&apos;s environment (or set it to false) and redeploy.</>
              : <>Ask the platform administrator to turn it off.</>}
          </span>
        </div>
      )}

      {ROWS.filter((row) => row.use).map((row) => {
        const dbVal = byKey.get(`api_key:${row.provider}`) ?? "";
        const platformHas = !ownOnly && Boolean(platformByKey.get(`api_key:${row.provider}`) || row.envValue);
        return (
          <form key={row.provider} action={saveApiKeyAction} id={`key-${row.provider}`} className="card mb-3 scroll-mt-20">
            <input type="hidden" name="provider" value={row.provider} />
            <div className="flex items-start gap-3 mb-2">
              <div className="flex-1 min-w-0">
                <div className="font-mono font-bold text-sm flex items-center gap-2">
                  {row.label}
                  <SourceChip own={Boolean(dbVal)} shared={takenByKey.get(`api_key:${row.provider}`)} platformHas={platformHas} />
                </div>
                <div className="text-2xs text-[var(--mute)] font-mono mt-0.5">{row.envVar}</div>
                <div className="text-2xs text-[var(--mute)] mt-0.5" data-key-use={row.provider}>Used for: {row.use}</div>
                {dbVal && <div className="text-2xs font-mono text-[var(--mute)] mt-0.5 break-all">Current: {mask(dbVal)}</div>}
                <StoredKeyWarning provider={row.provider} value={dbVal} />
                {refusals.filter((r) => r.provider === row.provider && (dbVal || takenByKey.get(`api_key:${row.provider}`)?.state === "in_use")).map((r) => (
                  <p key={r.kind} className="text-xs m-0 mt-1" style={{ color: "var(--rose-on)" }} data-key-refused={r.provider}>{describeRefusal(r)}</p>
                ))}
                <Link href={row.helpUrl} target="_blank" rel="noopener noreferrer" className="text-2xs inline-flex items-center gap-1 mt-1" style={{ color: "var(--accent-on)" }}>
                  Get a key from {row.helpText} <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
            <KeyField id={row.provider} tried={isTried(row.provider)} label={row.label} stored={Boolean(dbVal)} platformHas={platformHas} confirming={confirmRemove === row.provider} last={history.get(row.provider)} now={now} sharedWith={givenCount.get(`api_key:${row.provider}`) ?? 0} sharedFrom={takenByKey.get(`api_key:${row.provider}`)} />
          </form>
        );
      })}

      {/* OpenRouter for every workspace (2026-11-27, the owner's OpenRouter decisions): the shared
          key and the platform default — the operator's alone. No part of the key is ever shown. */}
      {sharedOpenRouter && (
        <section id="platform-openrouter" className="card mb-3 scroll-mt-20 text-xs flex flex-col gap-3" data-platform-openrouter>
          <div>
            <div className="font-mono font-bold text-sm">OpenRouter for every workspace <span className="font-normal text-[var(--mute)]">— platform operator</span></div>
            <p className="m-0 mt-0.5 text-[var(--mute)] leading-relaxed">
              The shared OpenRouter key is used by any workspace that picks an OpenRouter model and has no OpenRouter key of
              its own. Its calls are billed to the platform and count against each workspace&apos;s monthly AI budget like
              any other.
            </p>
          </div>
          <form action={savePlatformOpenRouterKeyAction} className="flex flex-col gap-1.5">
            <div data-shared-openrouter-state>
              <b>Shared key:</b>{" "}
              {sharedOpenRouter.saved
                ? <span style={{ color: "var(--green-on)" }}>saved on this page</span>
                : sharedOpenRouter.env
                  ? <span style={{ color: "var(--green-on)" }}>set on the server (OPENROUTER_API_KEY)</span>
                  : <span className="text-[var(--mute)]">not set</span>}
            </div>
            {confirmRemove === "platform-openrouter" && sharedOpenRouter.saved ? (
              <div className="rounded-lg p-2.5 text-sm" style={{ background: "var(--rose-soft)" }}>
                <p className="mb-2">
                  Remove the shared OpenRouter key? Workspaces without an OpenRouter key of their own can no longer use
                  OpenRouter models{sharedOpenRouter.env ? " — except through the key set on the server" : ""}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button name="intent" value="remove-confirmed" className="btn sm" style={{ color: "var(--rose-on)" }}>Yes, remove it</button>
                  <Link href="/admin/api-keys#platform-openrouter" className="btn sm">Cancel</Link>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <input name="value" type="password" autoComplete="off" placeholder={sharedOpenRouter.saved ? "Paste a new shared key to replace it" : "Paste the shared OpenRouter key"} className="flex-1 min-w-40 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono" />
                <SubmitButton className="btn primary sm" pendingText="Checking…">Save</SubmitButton>
                {sharedOpenRouter.saved && <button name="intent" value="remove" className="btn sm" style={{ color: "var(--rose-on)" }}>Remove</button>}
              </div>
            )}
          </form>
          <form action={savePlatformDefaultModelAction} className="flex items-end gap-2 flex-wrap" data-platform-default>
            <label className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-[var(--mute)]">Default model for workspaces with no model or writing key of their own</span>
              <select name="model" defaultValue={sharedOpenRouter.current} className="border border-[var(--line-2)] rounded-lg p-1.5 text-sm max-w-full">
                <option value="">Today&apos;s default ({modelLabel(env.DEFAULT_LLM_MODEL)})</option>
                {sharedOpenRouter.current && !sharedOpenRouterModels.some((m) => openrouterModelId(m.slug) === sharedOpenRouter.current) && (
                  <option value={sharedOpenRouter.current}>{modelLabel(sharedOpenRouter.current)} (saved earlier)</option>
                )}
                {sharedOpenRouterModels.length > 0 && (
                  <optgroup label="OpenRouter, on the shared key">
                    {sharedOpenRouterModels.map((m) => {
                      const d = getModel(openrouterModelId(m.slug))!;
                      return <option key={m.slug} value={d.id}>{d.label} — {d.style}</option>;
                    })}
                  </optgroup>
                )}
              </select>
            </label>
            <SubmitButton className="btn sm" pendingText="Saving…">Save the platform default</SubmitButton>
          </form>
          <p className="m-0 text-[var(--mute)] leading-relaxed">
            {sharedOpenRouter.saved || sharedOpenRouter.env
              ? "A workspace with its own Claude, Gemini or OpenRouter key keeps using it; a workspace that picked its own model keeps that model."
              : "Paste the shared key first: OpenRouter's models are offered here once it is in."}
          </p>
        </section>
      )}

      {/* Publisher's Telegram bot (roadmap step 2b, 2026-12-17): ONE bot for every workspace, the operator's alone.
          The token is never shown; workspaces connect a chat on Settings → Slack & Telegram. */}
      {isPlatformOperator && (
        <section id="telegram" className="card mb-3 scroll-mt-20 text-xs flex flex-col gap-2" data-platform-telegram={telegram ? "set" : "none"}>
          <div>
            <div className="font-mono font-bold text-sm">Telegram bot for every workspace <span className="font-normal text-[var(--mute)]">— platform operator</span></div>
            <p className="m-0 mt-0.5 text-[var(--mute)] leading-relaxed">
              Workspaces get their notices in a Telegram chat through this one bot. Make it once: in Telegram, message
              @BotFather, send /newbot, give it a name and a username ending in &ldquo;bot&rdquo;, and paste the token it
              gives you. Saving checks the token with Telegram and tells Telegram where to send the bot&apos;s messages.
            </p>
          </div>
          {telegram ? (
            <p className="m-0" data-telegram-bot="">
              <b>Bot:</b> <span style={{ color: "var(--green-on)" }}>@{telegram.username}</span>
              {telegram.webhookError
                ? <span style={{ color: "var(--rose-on)" }}> — Telegram refused the webhook ({telegram.webhookError}); save the token again from the live address.</span>
                : telegram.webhook ? <span className="text-[var(--mute)]"> — messages come to {telegram.webhook}</span> : null}
            </p>
          ) : (
            <p className="m-0 text-[var(--mute)]"><b>Bot:</b> not set up</p>
          )}
          <form action={saveTelegramBotAction} className="flex flex-wrap gap-2">
            <input name="token" type="password" autoComplete="off" spellCheck={false} placeholder={telegram ? "Paste a new token to replace it" : "Paste the bot's token from BotFather"} className="flex-1 min-w-40 font-code text-xs" aria-label="The Telegram bot's token" />
            <SubmitButton className="btn primary sm" pendingText="Checking with Telegram…">Save</SubmitButton>
          </form>
          {telegram && (
            <form action={removeTelegramBotAction}>
              <SubmitButton className="btn sm" pendingText="Removing…"><span style={{ color: "var(--rose-on)" }}>Remove the bot</span></SubmitButton>
            </form>
          )}
        </section>
      )}

      {/* Providers nothing calls (SET-04): listed only while this workspace still
          stores a key for one, so it can be removed — never offered for a new key. */}
      {ROWS.filter((row) => !row.use && byKey.get(`api_key:${row.provider}`)).map((row) => {
        const dbVal = byKey.get(`api_key:${row.provider}`) ?? "";
        return (
          <form key={row.provider} action={saveApiKeyAction} id={`key-${row.provider}`} className="card mb-3 scroll-mt-20" data-unused-key={row.provider}>
            <input type="hidden" name="provider" value={row.provider} />
            <div className="font-mono font-bold text-sm">{row.label}</div>
            <p className="text-2xs mt-0.5 mb-2" style={{ color: "var(--amber-on)" }}>
              Nothing in the app calls {row.label} yet, so the key saved here (<span className="break-all">{mask(dbVal)}</span>) does nothing. Remove it; a new one can&apos;t be saved.
            </p>
            {confirmRemove === row.provider ? (
              <div className="flex gap-2 items-center text-sm">
                Remove this workspace&apos;s {row.label} key? Nothing uses it.
                <button name="intent" value="remove-confirmed" className="btn sm" style={{ color: "var(--rose-on)" }}>Yes, remove it</button>
                <Link href={`/admin/api-keys#key-${row.provider}`} className="btn sm">Cancel</Link>
              </div>
            ) : (
              <button name="intent" value="remove" className="btn sm" style={{ color: "var(--rose-on)" }}>Remove key</button>
            )}
          </form>
        );
      })}

      {/* Search providers — power content-gap analysis, SERP outlines, and web research. */}
      <div className="flex items-center gap-3 mb-2 mt-8">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
          <KeyRound className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-lg leading-tight">Search API keys</h2>
          <p className="text-xs text-[var(--mute)]">
            A web-search key turns on live search: content-gap analysis, competitor comparison, research, sourcing claims
            (Tavily is checked first, then Serper). A search-data key puts real monthly volume, CPC and competition on the
            keyword strategy (DataForSEO first, then Keywords Everywhere); SerpApi gives only the questions people ask. No env changes needed — takes effect within ~30s.
          </p>
        </div>
      </div>
      {(
        [
          { vendor: "tavily", label: "Tavily", envVar: "TAVILY_API_KEY", envValue: env.TAVILY_API_KEY, helpUrl: "https://app.tavily.com", helpText: "app.tavily.com (free tier available)", note: "Web search." },
          { vendor: "serper", label: "Serper (Google results)", envVar: "SERPER_API_KEY", envValue: env.SERPER_API_KEY, helpUrl: "https://serper.dev", helpText: "serper.dev (free tier available)", note: "Web search." },
          { vendor: "dataforseo", label: "DataForSEO (keyword volume)", envVar: "DATAFORSEO_AUTH", envValue: env.DATAFORSEO_AUTH, helpUrl: "https://app.dataforseo.com/api-access", helpText: "app.dataforseo.com → API Access", note: "Search data: Google Ads monthly volume, CPC and competition for the keyword strategy, up to 1,000 phrases per refresh, plus each keyword's difficulty and the questions people ask Google (within the caps below). Paste login and API password as one value: login:password." },
          { vendor: "keywordseverywhere", label: "Keywords Everywhere (keyword volume)", envVar: "KEYWORDS_EVERYWHERE_API_KEY", envValue: env.KEYWORDS_EVERYWHERE_API_KEY, helpUrl: "https://keywordseverywhere.com/api-documentation.html", helpText: "keywordseverywhere.com → API", note: "Search data: Google Keyword Planner volume, CPC and competition, 100 phrases per call, one credit per phrase. Used when no DataForSEO login is set." },
          { vendor: "serpapi", label: "SerpApi (questions people ask — optional)", envVar: "SERPAPI_API_KEY", envValue: env.SERPAPI_API_KEY, helpUrl: "https://serpapi.com/manage-api-key", helpText: "serpapi.com → API key (free plan available)", note: "Search data: only the questions Google lists under \"People also ask\". Asked before DataForSEO when both are set. One search of your SerpApi plan each time someone asks; the free plan had 250 a month on 21 Dec 2026. It gives no volume and no difficulty. Not the same company as Serper." },
          { vendor: "exa", label: "Exa (search and reading — optional)", envVar: "EXA_API_KEY", envValue: process.env.EXA_API_KEY ?? "", helpUrl: "https://dashboard.exa.ai/api-keys", helpText: "dashboard.exa.ai → API keys", note: "Live sources: web search when no Tavily or Serper key is set, Reddit threads and public social posts (found through Exa), and a fallback for reading pages. Without a key the free hosted Exa is used, at its rate limit." },
          { vendor: "jina", label: "Jina Reader (reading pages — optional)", envVar: "JINA_API_KEY", envValue: process.env.JINA_API_KEY ?? "", helpUrl: "https://jina.ai/reader", helpText: "jina.ai → Reader → API key", note: "Live sources: reads any page as clean text, including pages built by scripts. Works without a key at a lower rate limit." },
          { vendor: "github", label: "GitHub token (optional)", envVar: "GITHUB_API_KEY", envValue: process.env.GITHUB_API_KEY ?? "", helpUrl: "https://github.com/settings/personal-access-tokens/new", helpText: "github.com → fine-grained token, no permissions needed", note: "Live sources: repository search and reading READMEs and issues for research. Public data only; raises GitHub's limit from 60 to 5,000 requests an hour." },
        ] as const
      ).map((row) => {
        const dbVal = byKey.get(`api_key:${row.vendor}`) ?? "";
        const platformHas = Boolean(platformByKey.get(`api_key:${row.vendor}`) || row.envValue);
        return (
          <form key={row.vendor} action={saveSearchKeyAction} id={`key-${row.vendor}`} className="card mb-3 scroll-mt-20">
            <input type="hidden" name="vendor" value={row.vendor} />
            <div className="flex items-start gap-3 mb-2">
              <div className="flex-1 min-w-0">
                <div className="font-mono font-bold text-sm flex items-center gap-2">
                  {row.label}
                  <SourceChip own={Boolean(dbVal)} shared={takenByKey.get(`api_key:${row.vendor}`)} platformHas={platformHas} />
                </div>
                <div className="text-2xs text-[var(--mute)] font-mono mt-0.5">{row.envVar}</div>
                <div className="text-2xs text-[var(--mute)] mt-0.5">{row.note}</div>
                {dbVal && <div className="text-2xs font-mono text-[var(--mute)] mt-0.5 break-all">Current: {mask(dbVal)}</div>}
                <StoredKeyWarning provider={row.vendor} value={dbVal} />
                <Link href={row.helpUrl} target="_blank" rel="noopener noreferrer" className="text-2xs inline-flex items-center gap-1 mt-1" style={{ color: "var(--accent-on)" }}>
                  Get a key from {row.helpText} <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
            <KeyField id={row.vendor} label={row.label} stored={Boolean(dbVal)} platformHas={platformHas} confirming={confirmRemove === row.vendor} last={history.get(row.vendor)} now={now} sharedWith={givenCount.get(`api_key:${row.vendor}`) ?? 0} sharedFrom={takenByKey.get(`api_key:${row.vendor}`)} />
          </form>
        );
      })}

      {/* Get found, part E (2026-12-20): what this workspace may spend at the search-data provider each month. */}
      <form action={saveLookupCapsAction} id="search-data-caps" className="card mb-3 scroll-mt-20 text-xs flex flex-col gap-2" data-search-data-caps>
        <div className="font-mono font-bold text-sm">Search data: lookups a month</div>
        <p className="m-0 text-[var(--mute)] leading-relaxed">
          With a DataForSEO key, Keywords also shows each keyword&apos;s difficulty (with every volume refresh) and, when someone
          asks, the questions Google lists under &quot;People also ask&quot;. A SerpApi key gives the questions only, and is
          asked first when both are set: one search of its plan each. At DataForSEO each lookup costs a little: about a quarter of a
          cent a question lookup, about $0.13 for a thousand difficulty lookups (prices read 20 Dec 2026). These caps are
          for this workspace and stop its lookups for the month; 0 turns that lookup off. Keywords Everywhere gives neither through its API.
        </p>
        <p className="m-0" data-search-data-used>
          Used this month: {lookups.usage.questions} of {lookups.caps.questions} question lookups, {lookups.usage.difficulty.toLocaleString("en-US")} of {lookups.caps.difficulty.toLocaleString("en-US")} difficulty lookups.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-micro text-[var(--mute)]">Question lookups a month</span>
            <input type="number" name="questions" required min={0} max={100000} step={1} defaultValue={lookups.caps.questions} className="w-28 text-xs" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-micro text-[var(--mute)]">Difficulty lookups a month</span>
            <input type="number" name="difficulty" required min={0} max={100000} step={1} defaultValue={lookups.caps.difficulty} className="w-28 text-xs" />
          </label>
          <SubmitButton className="btn sm" pendingText="Saving…">Save caps</SubmitButton>
        </div>
      </form>

      {/* Live sources (Reach — the hosted port of Agent-Reach): what reads pages,
          finds discussions and fills ideas, its two dials, and how each source last did. */}
      <section id="reach" className="card mb-3 mt-8 scroll-mt-20 text-xs flex flex-col gap-2" data-reach-card>
        <div className="font-mono font-bold text-sm">Live sources</div>
        <p className="m-0 text-[var(--mute)] leading-relaxed">
          Research, ideas and the assistant read the live web through these: any page as clean text (Jina Reader, then Exa,
          then this server), Reddit threads with their comments (found and read through Exa — Reddit refuses anonymous reads),
          public social posts on Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube and Pinterest (found the same
          way, no login), GitHub repositories and issues, and YouTube captions (no key needed). Without a Tavily or Serper key,
          web search uses Exa too. Only the link or the search words leave the app — never anything private. X, Instagram,
          TikTok, Facebook and anyone&apos;s LinkedIn feed aren&apos;t offered: searching them needs their paid APIs or someone&apos;s
          own sign-in, which a shared server must never hold.
        </p>
        {searchesHere && (
          <p className="m-0" data-search-allowance="">
            This workspace searches on Publisher&apos;s own keys: <b>{Math.min(searchesHere.used, searchesHere.cap).toLocaleString("en-US")} of {searchesHere.cap.toLocaleString("en-US")}</b>{" "}
            used this month. After that it uses the free search until the 1st. With your own Tavily, Serper or Exa key there is no limit.
          </p>
        )}
        <ul className="m-0 p-0 grid sm:grid-cols-2 gap-1">
          {reachRows.map((h) => {
            const failing = !!h.failAt && (!h.okAt || h.failAt > h.okAt);
            return (
              <li key={h.channel} className="list-none" data-reach-channel={h.channel}>
                <span style={{ color: !h.okAt && !h.failAt ? "var(--mute)" : failing ? "var(--rose-on)" : "var(--green-on)" }}>{!h.okAt && !h.failAt ? "○" : failing ? "✗" : "✓"}</span>{" "}
                <b>{h.label}</b>{" "}
                <span className="text-[var(--mute)]">
                  {!h.okAt && !h.failAt ? "not used yet" : failing ? `failed ${formatDay(h.failAt!)} — ${(h.error ?? "").slice(0, 120)}` : `worked ${formatDay(h.okAt!)}${h.via ? ` via ${h.via}` : ""}`}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2 items-center">
          <form action={saveReachDialAction}>
            <input type="hidden" name="dial" value="reach:free" />
            <input type="hidden" name="value" value={reachFree ? "off" : "on"} />
            <SubmitButton className="btn sm" pendingText="Saving…">{reachFree ? "Turn free public sources off" : "Turn free public sources on"}</SubmitButton>
          </form>
          <span className="text-[var(--mute)]">{reachFree ? "On — Jina Reader and Exa are used without a key, at their free limits." : "Off — nothing goes to Jina or Exa without a key."}</span>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <form action={saveReachDialAction}>
            <input type="hidden" name="dial" value="ideas:listen" />
            <input type="hidden" name="value" value={ideasListen ? "off" : "on"} />
            <SubmitButton className="btn sm" pendingText="Saving…">{ideasListen ? "Stop grounding ideas in discussions" : "Ground ideas in live discussions"}</SubmitButton>
          </form>
          <span className="text-[var(--mute)]">{ideasListen ? "On — idea discovery (articles, social posts and videos) reads what people are discussing first (Reddit, public social posts, the web), and keeps the links on each idea." : "Off — ideas come from the company profile, Topics, keywords and competitors' videos only."}</span>
        </div>
        <p className="m-0 text-micro text-[var(--mute)]">Keys that raise the limits — Exa, Jina, GitHub — are in Search API keys above. Built on the ideas of the open-source Agent-Reach toolkit (MIT).</p>
      </section>

      {/* Media & video — provider keys + the in-app switches that select them. */}
      <div className="flex items-center gap-3 mb-2 mt-8">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--purple-soft)", color: "var(--purple-on)" }}>
          <KeyRound className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-lg leading-tight">Media &amp; video</h2>
          <p className="text-xs text-[var(--mute)]">
            Video rendering, YouTube data, and voiceovers — keys and provider switches, all in-app, no Railway needed.
          </p>
        </div>
      </div>

      <div id="images" className="card mb-3 scroll-mt-20">
        <div className="font-mono font-bold text-sm mb-1">Image generation</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          <b>Auto</b> uses OpenAI when its key is set, else Google, else the mock — it prefers OpenAI only because
          <b> gpt-image-1</b> renders legible text far more reliably, and thumbnails usually need words on them.
          <b> Mock</b> returns an unrelated stock photo and is <b>not</b> a working image generator; it exists so the
          pipeline can be exercised without spending. Naming a provider forces it and errors loudly without a key.
          {" "}Currently resolving to <b>{resolvedImageProvider}</b>.
        </p>
        <div className="flex flex-wrap gap-2">
          {(["auto", "mock", "openai", "google"] as const).map((v) => (
            <form key={v} action={saveMediaSettingAction} className="flex-1">
              <input type="hidden" name="setting" value="image:provider" />
              <input type="hidden" name="value" value={v} />
              <button
                className="card w-full text-center cursor-pointer text-sm capitalize !p-2.5"
                style={imageProvider === v ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)", fontWeight: 600 } : undefined}
              >
                {v}{imageProvider === v ? " ✓" : ""}
              </button>
            </form>
          ))}
        </div>
      </div>

      <div id="videos" className="card mb-3 scroll-mt-20">
        <div className="font-mono font-bold text-sm mb-1">Video renderer</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          <b>Auto</b>{" "}uses Google video (Gemini Omni Flash, the model behind Google&apos;s Flow) when a Google key is
          set (renders cost money), otherwise the free mock. <b>Mock</b> never spends. <b>Google</b> forces the real
          provider and errors loudly without a key.
        </p>
        <div className="flex flex-wrap gap-2">
          {(["auto", "mock", "google"] as const).map((v) => (
            <form key={v} action={saveMediaSettingAction} className="flex-1">
              <input type="hidden" name="setting" value="video:provider" />
              <input type="hidden" name="value" value={v} />
              <button
                className="card w-full text-center cursor-pointer text-sm capitalize !p-2.5"
                style={videoProvider === v ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)", fontWeight: 600 } : undefined}
              >
                {v}{videoProvider === v ? " ✓" : ""}
              </button>
            </form>
          ))}
        </div>
      </div>

      <div id="voice" className="card mb-3 scroll-mt-20">
        <div className="font-mono font-bold text-sm mb-1">Voiceover (TTS)</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          Mock stores the narration script as text (clearly labeled, no fake audio). ElevenLabs produces real audio
          once its key below is saved.
        </p>
        <div className="flex flex-wrap gap-2">
          {(["mock", "elevenlabs"] as const).map((v) => (
            <form key={v} action={saveMediaSettingAction} className="flex-1">
              <input type="hidden" name="setting" value="tts:provider" />
              <input type="hidden" name="value" value={v} />
              <button
                className="card w-full text-center cursor-pointer text-sm capitalize !p-2.5"
                style={ttsProvider === v ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)", fontWeight: 600 } : undefined}
              >
                {v === "mock" ? "Mock (script only)" : "ElevenLabs"}{ttsProvider === v ? " ✓" : ""}
              </button>
            </form>
          ))}
        </div>
      </div>

      {MEDIA_ROWS.map((row) => {
        const settingKey = `api_key:${row.provider}`;
        // Shared across every tenant (see PLATFORM_MANAGED_KEYS). The YouTube
        // Data API key reads any PUBLIC channel by id, so it isn't bound to the
        // workspace's own channel and one key serves everyone.
        const managed = isPlatformManagedKey(settingKey);
        const platformVal = platformByKey.get(settingKey) ?? "";
        const dbVal = managed ? platformVal : (byKey.get(settingKey) ?? "");
        const platformHas = !(ownOnly && !managed) && Boolean(platformVal || process.env[row.envVar]);
        // Tenant admins get no field at all for a managed key — the action
        // refuses them anyway, but rendering an input they can't use is the
        // kind of thing that reads as broken rather than as deliberate.
        const editable = !managed || isPlatformOperator;
        return (
          <form key={row.provider} action={saveApiKeyAction} id={`key-${row.provider}`} className="card mb-3 scroll-mt-20">
            <input type="hidden" name="provider" value={row.provider} />
            <div className="flex items-start gap-3 mb-2">
              <div className="flex-1 min-w-0">
                <div className="font-mono font-bold text-sm flex items-center gap-2">
                  {row.label}
                  {managed ? (
                    <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: platformHas ? "var(--blue-soft)" : "var(--amber-soft)", color: platformHas ? "var(--blue-on)" : "var(--amber-on)" }}>
                      {platformHas ? "shared · all workspaces" : "shared · not set"}
                    </span>
                  ) : <SourceChip own={Boolean(dbVal)} shared={takenByKey.get(settingKey)} platformHas={platformHas} />}
                </div>
                <div className="text-2xs text-[var(--mute)] font-mono mt-0.5">{row.envVar}</div>
                <div className="text-2xs text-[var(--mute)] mt-0.5">{row.note}</div>
                {managed && (
                  <div className="text-2xs mt-1 px-2.5 py-1.5 rounded-lg" style={{ background: "var(--panel)", color: "var(--mute)" }}>
                    {isPlatformOperator
                      ? "One key serves every workspace — it reads public channel data by id, so it isn't tied to any one channel. Changing it here changes it for all tenants, and the daily quota is shared between them."
                      : "Provided by the platform and shared with every workspace — there's nothing to set up here. Your own channel's analytics and uploads are a separate connection under Settings → Analytics."}
                  </div>
                )}
                {dbVal && editable && <div className="text-2xs font-mono text-[var(--mute)] mt-0.5 break-all">Current: {mask(dbVal)}</div>}
                {editable && <StoredKeyWarning provider={row.provider} value={dbVal} />}
                {editable && (
                  <Link href={row.helpUrl} target="_blank" rel="noopener noreferrer" className="text-2xs inline-flex items-center gap-1 mt-1" style={{ color: "var(--accent-on)" }}>
                    Get a key from {row.helpText} <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </div>
            {editable && (
              <KeyField id={row.provider} label={row.label} stored={Boolean(dbVal)} platformHas={managed ? Boolean(process.env[row.envVar]) : platformHas} confirming={confirmRemove === row.provider} last={history.get(row.provider)} now={now} sharedWith={givenCount.get(`api_key:${row.provider}`) ?? 0} sharedFrom={takenByKey.get(`api_key:${row.provider}`)} />
            )}
          </form>
        );
      })}

      {/* Storage — PLATFORM infrastructure (one store serves every tenant);
          visible only to the platform operator (BOOTSTRAP_ADMIN_EMAIL). */}
      {isPlatformOperator && (<>
      <div id="storage" className="flex items-center gap-3 mb-2 mt-8">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--teal-soft)", color: "var(--teal-on)" }}>
          <HardDrive className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-lg leading-tight">Storage</h2>
          <p className="text-xs text-[var(--mute)]">
            Where uploads, voiceovers and saved video renders are kept. <b>Local</b> disk is wiped on every
            Railway redeploy — Google Drive makes files survive.
          </p>
        </div>
      </div>

      <div className="card mb-3">
        <div className="font-mono font-bold text-sm mb-1">Backend</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          <b>Local</b> writes to the server disk (fine in dev; <b>ephemeral on Railway</b> — files vanish on redeploy).
          <b> Google Drive</b> stores files durably in the folder below. Switching only affects <em>new</em> files;
          existing files keep working from wherever they were stored.
        </p>
        <div className="flex gap-2 mb-2">
          {(["local", "gdrive"] as const).map((v) => (
            <form key={v} action={saveStorageSettingAction} className="flex-1">
              <input type="hidden" name="setting" value="storage:backend" />
              <input type="hidden" name="value" value={v} />
              <button
                className="card w-full text-center cursor-pointer text-sm !p-2.5"
                style={storageBackend === v ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)", fontWeight: 600 } : undefined}
              >
                {v === "local" ? "Local disk" : "Google Drive"}{storageBackend === v ? " ✓" : ""}
              </button>
            </form>
          ))}
        </div>
        {storageBackend === "gdrive" && !gdriveConfigured && (
          <div className="text-2xs rounded-lg p-2 flex items-center gap-2" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {driveMode === "oauth"
              ? "Drive is selected but no Google account is connected — uploads will fail until you connect one below."
              : "Drive is selected but not configured — uploads will fail until the service account and folder below are set."}
          </div>
        )}
        {drive && (
          <div className="text-2xs font-mono rounded-lg p-2" style={{ background: drive.ok ? "var(--green-soft)" : "var(--rose-soft)", color: drive.ok ? "var(--green-on)" : "var(--rose-on)" }}>
            {drive.ok ? (
              <>
                Connected as {drive.email}
                {drive.folderName ? <> · folder “{drive.folderName}”</> : null}
                {typeof drive.usedBytes === "number" && typeof drive.limitBytes === "number" && drive.limitBytes > 0 ? (
                  <> · {(drive.usedBytes / 1e9).toFixed(2)} / {(drive.limitBytes / 1e9).toFixed(0)} GB used</>
                ) : null}
              </>
            ) : (
              <>Drive check failed: {drive.error}</>
            )}
          </div>
        )}
      </div>

      {/* How we authenticate to Drive. This is not a cosmetic preference — the
          two modes have genuinely different limits, so the copy says which one
          suits which kind of Google account. */}
      <div className="card mb-3">
        <div className="font-mono font-bold text-sm mb-1">How to reach Drive</div>
        <p className="text-2xs text-[var(--mute)] mb-2">
          <b>Connect a Google account</b> — files are owned by that account and use its storage. This is the only option
          that works on a personal <span className="font-mono">@gmail.com</span> account.
          <br />
          <b>Service account</b> — server-to-server, no human sign-in. Needs a <b>Shared Drive</b> (Google Workspace):
          a service account has <b>zero</b>{" "}storage of its own and owns everything it uploads, so a My&nbsp;Drive folder
          can never work, however it is shared.
        </p>
        <div className="flex flex-wrap gap-2">
          {([
            ["oauth", "Connect a Google account"],
            ["service_account", "Service account"],
          ] as const).map(([v, label]) => (
            <form key={v} action={saveStorageSettingAction} className="flex-1">
              <input type="hidden" name="setting" value="gdrive:auth_mode" />
              <input type="hidden" name="value" value={v} />
              <button
                className="card w-full text-center cursor-pointer text-sm !p-2.5"
                style={driveMode === v ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)", fontWeight: 600 } : undefined}
              >
                {label}{driveMode === v ? " ✓" : ""}
              </button>
            </form>
          ))}
        </div>
      </div>

      {driveMode === "oauth" ? (
        <div className="card mb-3">
          <div className="font-mono font-bold text-sm flex items-center gap-2 mb-1">
            Google account
            {driveOauth.connected && (
              <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
                <CheckCircle2 className="w-3 h-3" /> connected
              </span>
            )}
          </div>
          <p className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
            In Google Cloud Console → <i>APIs &amp; Services → Credentials</i>, create an <b>OAuth client ID</b> (type: Web
            application) and add this exact redirect URI:
            <code className="font-mono text-micro px-1.5 py-0.5 rounded ml-1 inline-block break-all" style={{ background: "var(--zebra)" }}>
              {gdriveRedirectUri(origin)}
            </code>
            <br />
            Enable the <b>Google Drive API</b> on the project. The app asks only for the{" "}
            <code className="font-mono text-micro px-1 rounded" style={{ background: "var(--zebra)" }}>drive.file</code> scope,
            which needs no Google verification review.
          </p>
          <p className="text-2xs mb-2 leading-relaxed rounded-lg p-2" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
            <b>Then publish the consent screen.</b> In <i>OAuth consent screen → Audience</i>, hit <b>Publish app</b>. A consent
            screen left in <b>Testing</b> rejects everyone except listed testers — Google shows <i>“has not completed the Google
            verification process”</i>, error 403 <span className="font-mono">access_denied</span> — and, worse, it{" "}
            <b>expires refresh tokens after 7 days</b>, so storage would work and then break next week. Adding yourself under
            <b> Test users</b> unblocks the sign-in immediately but keeps that 7-day clock.
          </p>

          {driveOauth.connected ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs flex-1">
                {driveOauth.account || "Google account connected"} · files go to the{" "}
                {driveOauth.folderId ? (
                  <a className="underline" href={`https://drive.google.com/drive/folders/${driveOauth.folderId}`} target="_blank" rel="noreferrer">
                    “{APP_FOLDER_NAME}” folder <ExternalLink className="w-3 h-3 inline" />
                  </a>
                ) : (<>“{APP_FOLDER_NAME}” folder</>)}{" "}
                in its Drive
              </span>
              <form action={disconnectGdriveAction}>
                <SubmitButton className="btn sm" pendingText="Disconnecting…">Disconnect</SubmitButton>
              </form>
            </div>
          ) : (
            <>
              <form action={saveGdriveOauthClientAction} className="flex flex-wrap items-end gap-2 mb-2">
                <label className="flex-1 min-w-52 text-2xs text-[var(--mute)]">
                  OAuth client ID
                  <input name="client_id" defaultValue={platformByKey.get("gdrive_oauth:client_id") ?? ""} placeholder="…apps.googleusercontent.com" className="w-full text-sm font-mono mt-0.5 border border-[var(--line-2)] rounded-lg p-2" autoComplete="off" />
                </label>
                <label className="flex-1 min-w-40 text-2xs text-[var(--mute)]">
                  Client secret {driveOauthClient?.clientSecret ? <span style={{ color: "var(--green-on)" }}>· stored</span> : ""}
                  <input name="client_secret" type="password" placeholder={driveOauthClient?.clientSecret ? "•••••• (leave blank to keep)" : "GOCSPX-…"} className="w-full text-sm font-mono mt-0.5 border border-[var(--line-2)] rounded-lg p-2" autoComplete="off" />
                </label>
                <SubmitButton className="btn sm" pendingText="Saving…">Save client</SubmitButton>
              </form>
              <form action={connectGdriveAction}>
                <SubmitButton className="btn sm" pendingText="Redirecting…" disabled={!driveOauthClient}>
                  <HardDrive className="w-4 h-4" /> Connect Google Drive
                </SubmitButton>
                {!driveOauthClient && <span className="text-2xs text-[var(--mute)] ml-2">Save a client ID and secret first.</span>}
              </form>
            </>
          )}
        </div>
      ) : (<>

      <form action={saveStorageSettingAction} className="card mb-3">
        <input type="hidden" name="setting" value="gdrive:service_account" />
        <div className="font-mono font-bold text-sm flex items-center gap-2 mb-1">
          Service account key (JSON)
          {gdriveSa && (
            <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
              <CheckCircle2 className="w-3 h-3" /> configured
            </span>
          )}
        </div>
        {gdriveSa && <div className="text-2xs font-mono text-[var(--mute)] mb-1 break-all">{gdriveSa.client_email}</div>}
        <p className="text-2xs text-[var(--mute)] mb-2">
          Google Cloud Console → IAM &amp; Admin → Service Accounts → create one (no roles needed) → Keys →
          Add key → JSON. Enable the <b>Google Drive API</b>{" "}on the project. Paste the whole file here — it&apos;s
          stored in the database, never in git.
        </p>
        <div className="flex flex-col gap-2">
          <textarea
            name="value"
            rows={3}
            placeholder={gdriveSa ? "Paste a new JSON key to replace, or save empty to clear" : '{ "type": "service_account", "client_email": "…", "private_key": "…", … }'}
            className="w-full border border-[var(--line-2)] rounded-lg p-2 text-xs font-mono"
            autoComplete="off"
            spellCheck={false}
          />
          <SubmitButton className="btn sm self-end" pendingText="Saving…">Save</SubmitButton>
        </div>
      </form>

      <form action={saveStorageSettingAction} className="card mb-3">
        <input type="hidden" name="setting" value="gdrive:folder_id" />
        <div className="font-mono font-bold text-sm flex items-center gap-2 mb-1">
          Drive folder
          {gdriveFolder && (
            <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
              <CheckCircle2 className="w-3 h-3" /> configured
            </span>
          )}
        </div>
        {gdriveFolder && <div className="text-2xs font-mono text-[var(--mute)] mb-1 break-all">{gdriveFolder}</div>}
        <p className="text-2xs text-[var(--mute)] mb-2">
          Create a folder in Drive and share it with the service account&apos;s email as <b>Editor</b>, then paste the
          folder&apos;s URL (or id) here. Saving runs a real write test into the folder and reports any problem.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            name="value"
            type="text"
            placeholder={gdriveFolder ? "Paste a new folder URL/id to replace, or save empty to clear" : "https://drive.google.com/drive/folders/…"}
            className="flex-1 min-w-40 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono"
            autoComplete="off"
          />
          <SubmitButton className="btn sm" pendingText="Testing…">Save</SubmitButton>
        </div>
      </form>
      </>)}

      <div className="card mb-3 text-xs text-[var(--mute)] leading-relaxed">
        <p className="mb-1"><strong>Honest tradeoffs:</strong></p>
        <p className="mb-1">· Files stay <b>private</b> in Drive — the app streams them to signed-in members via <code className="font-mono px-1 rounded" style={{ background: "var(--zebra)" }}>/api/files</code>. Nothing is public-by-link, but every view passes through this server.</p>
        {driveMode === "oauth" ? (
          <>
            <p className="mb-1">· Uploads are owned by the <b>connected Google account</b> and use its quota (Drive, Gmail and Photos share one). The banner above shows real usage. Files land in a <b>{APP_FOLDER_NAME}</b> folder the app creates — with the <span className="font-mono">drive.file</span> scope it can only ever see files it made itself, so it cannot read the rest of that Drive.</p>
            <p className="mb-1">· <b>Disconnecting leaves the files in Drive.</b> They keep serving, because the app stores their file ids. Deleting the folder in Drive breaks those links permanently.</p>
          </>
        ) : (
          <p className="mb-1">· A service account has <b>zero</b> storage of its own and owns everything it uploads, so a personal <b>My&nbsp;Drive</b> folder always fails with <span className="font-mono">storageQuotaExceeded</span> — sharing grants permission, never space. Only a Google Workspace <b>Shared Drive</b> works here, because there the drive owns the files. On a personal account, use <b>Connect a Google account</b> instead.</p>
        )}
        <p>· Existing locally-stored files are <b>not migrated</b> (on Railway they don&apos;t survive a redeploy anyway). Switching backends only routes new files.</p>
      </div>
      </>)}
    </div>
  );
}

/**
 * A key's input and Save, plus Remove key when one is stored (audit SET-05).
 * Saving an empty field used to delete the workspace's key behind a "Saved"
 * banner, quietly moving it onto the platform's key and bill — easy to do
 * while rotating. Removing is now its own button, and the server asks once
 * (?confirmRemove=) before it acts, so it works without JavaScript too.
 */
const TAKEN_TEXT: Record<TakenState, string> = {
  in_use: "in use",
  own_key: "not used: this workspace's own key comes first",
  giver_no_key: "not working: that workspace no longer stores this key",
  giver_deleted: "not working: that workspace was deleted",
};

/** Where a key comes from: this workspace's own, else one shared with it, else the platform's. */
function SourceChip({ own, shared, platformHas }: { own: boolean; shared?: TakenShare; platformHas: boolean }) {
  const cls = "text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded";
  if (own) {
    return (
      <span className={`${cls} flex items-center gap-1`} style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
        <CheckCircle2 className="w-3 h-3" /> your key
      </span>
    );
  }
  if (shared?.state === "in_use") {
    return <span className={cls} style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }} data-shared-chip>shared by {shared.fromName}</span>;
  }
  if (platformHas) return <span className={cls} style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>platform key in use</span>;
  return null;
}

function KeyField({ id, tried = false, label, stored, platformHas, confirming, last, now, sharedWith = 0, sharedFrom }: { id: string; /** The key can be tried: as it is saved, and again by Check it. */ tried?: boolean; label: string; stored: boolean; platformHas: boolean; confirming: boolean; last?: KeyChange; now: number; sharedWith?: number; sharedFrom?: TakenShare }) {
  // A share that would take over once this workspace's own key is gone.
  const fallbackShare = sharedFrom && (sharedFrom.state === "own_key" || sharedFrom.state === "in_use") ? sharedFrom.fromName : null;
  if (confirming && stored) {
    return (
      <div className="rounded-lg p-2.5 text-sm" style={{ background: "var(--rose-soft)" }}>
        <p className="mb-2">
          Remove this workspace&apos;s {label} key?{" "}
          {fallbackShare
            ? `It then uses the key ${fallbackShare} shares with it.`
            : platformHas
              ? "It then uses the platform's shared key, and its calls are billed to the platform."
              : "Nothing else is set for it, so what uses it stops working until a key is added again."}
          {sharedWith > 0 && <b> It is shared with {sharedWith} other workspace{sharedWith === 1 ? "" : "s"}: {sharedWith === 1 ? "that share ends" : "those shares end"} too, and {sharedWith === 1 ? "its" : "their"} admins are told.</b>}
        </p>
        <div className="flex flex-wrap gap-2">
          <button name="intent" value="remove-confirmed" className="btn sm" style={{ color: "var(--rose-on)" }}>Yes, remove it</button>
          <Link href={`/admin/api-keys#key-${id}`} className="btn sm">Cancel</Link>
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
      <input
        name="value"
        type="password"
        placeholder={stored ? "Paste a new key to replace it" : sharedFrom?.state === "in_use" ? "Paste a key of your own to use it instead of the shared one" : "Paste your API key here"}
        className="flex-1 min-w-40 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono"
        autoComplete="off"
      />
      <SubmitButton className="btn sm" pendingText={tried ? "Trying the key…" : "Saving…"}>Save</SubmitButton>
      {tried && (stored || sharedFrom?.state === "in_use") && <SubmitButton className="btn sm" formAction={checkKeyAction} pendingText="…">Check it</SubmitButton>}
      {stored && <button name="intent" value="remove" className="btn sm" style={{ color: "var(--rose-on)" }}>Remove key</button>}
      </div>
      {/* Who saved it, when, how old, and its fingerprint — never the key (E-SEC-03). */}
      {stored && <KeyAge last={last} now={now} />}
    </div>
  );
}

function KeyAge({ last, now }: { last?: KeyChange; now: number }) {
  if (!last || last.action !== "saved") return <p className="text-micro text-[var(--mute)] m-0 mt-1">Saved before key changes were recorded — replace it to start its history.</p>;
  const days = Math.floor((now - last.at.getTime()) / 86_400_000);
  return (
    <p className="text-micro m-0 mt-1" style={{ color: days > 180 ? "var(--amber-on)" : "var(--mute)" }}>
      Saved by {last.by}, {formatDay(last.at)} ({days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}){last.fingerprint ? <> · fingerprint <span className="font-mono">{last.fingerprint}</span></> : null}
      {days > 180 ? " — over six months old; consider replacing it." : ""}
    </p>
  );
}
