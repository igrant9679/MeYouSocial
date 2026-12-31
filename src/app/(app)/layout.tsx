import { Suspense } from "react";
import Link from "next/link";
import { Layers, ShieldAlert } from "lucide-react";
import { HeaderNudge } from "@/components/HeaderNudge";
import { unreadCount } from "@/lib/notify";
import { BrandLogo } from "@/components/BrandLogo";
import { EngineStatus } from "@/components/EngineStatus";
import { AccountMenu } from "@/components/AccountMenu";
import { tickerEvents } from "@/lib/dashboard-data";
import { isGloballyPaused } from "@/lib/governance";
import { isFullyAutonomous } from "@/lib/autonomy";
import { readHeartbeat } from "@/lib/engine-heartbeat";
import { signOut } from "@/auth";
import { getActiveChannel } from "@/lib/channel";
import { isPlatformOperator, canAdmin, canEdit } from "@/lib/acl";
import { LeftRailNav } from "@/components/LeftRailNav";
import { railFor } from "@/lib/nav";
import { MobileNav } from "@/components/MobileNav";
import { studioState } from "@/lib/studio";
import { stripCounts } from "@/lib/stage-counts";
import { getPostingTimeZone } from "@/lib/social/slots";
import { StageStrip } from "@/components/StageStrip";
import { newsFor } from "@/lib/whats-new-data";
import { newsByPage } from "@/lib/whats-new-pages";
import { NavPendingVeil } from "@/components/NavPendingVeil";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import { workspaceBadges, type WorkspaceBadge } from "@/lib/workspace-badges";
import { setActiveWorkspaceAction } from "@/app/actions/workspace-switch";
import { storage } from "@/lib/storage";
import { db } from "@/lib/db";
import { Elsie } from "@/components/Elsie";
import { MobileTabBar } from "@/components/MobileTabBar";
import { CommandPalette, PaletteButton } from "@/components/CommandPalette";
import { cookies } from "next/headers";
import { setTabBarAction } from "@/app/actions/shell-prefs";
import { setGuideEnabledAction } from "@/app/actions/guide";
import { AiActivity } from "@/components/AiActivity";
import { ShellPoll } from "@/components/ShellPoll";
import { UnreadBell } from "@/components/UnreadBell";
import { WorkspaceGuard } from "@/components/WorkspaceGuard";
import { AssistantDock, AssistantDockButton } from "@/components/AssistantDock";
import { FlashBanner } from "@/components/FlashBanner";
import { TypedKeeper } from "@/components/TypedKeeper";
import { getGuideState } from "@/app/actions/guide";
import { relevantSteps, outstandingSetup, availableTracks, type SetupState } from "@/lib/guide/steps";
import { BRAND, PRODUCT } from "@/lib/product";
import { currentIncident } from "@/lib/incident";
import { holdSentence, trialState, workspaceHold } from "@/lib/workspace-hold";
import { trialPolicy } from "@/lib/trial-policy";
import { formatDay, formatZonedMoment } from "@/lib/zoned-dates";
import { SUPPORT_MEMBERSHIP_ID, activeSupportView } from "@/lib/support-view";
import { endSupportViewAction } from "@/app/actions/platform-workspaces";



/** Two letters for the avatar: "Idris Grant" → IG, "pat@x.com" → PA. */
const TWO_FACTOR_SENTENCE = "Your platform-operator account signs in with a password alone. Turn on two-factor sign-in.";

function initialsOf(nameOrEmail: string): string {
  const words = nameOrEmail.split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/" });
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, workspace, membership, channels, active } = await getActiveChannel();
  const userLabel = user.name ?? user.email.split("@")[0];
  const editorUp = canEdit(membership.role);
  const activeChoices = user.memberships
    .filter((m) => m.status === "active")
    .map((m) => ({ id: m.workspaceId, name: m.workspace.name, admin: canAdmin(m.role), editor: canEdit(m.role) }));
  // E-SHL-05: what each OTHER workspace's Inbox says needs this person, for the
  // switcher. Started here and awaited with the shell's other reads below.
  const others = activeChoices.length > 1 ? activeChoices.filter((w) => w.id !== workspace.id) : [];
  const badgesRead = workspaceBadges(user.id, others).catch(() => new Map<string, WorkspaceBadge>());
  // Creating a workspace stands up a whole tenant, so it's the platform
  // operator's job, not a workspace admin's. Cosmetic only — the action
  // enforces the same check.
  const canCreateWorkspace = isPlatformOperator(user.email);
  // A setting to change, said as a small header button (HeaderNudge), never a band.
  const twoFactorNudge = canCreateWorkspace && !user.totpEnabledAt;

  // Per-company branding (multi-tenant): accent re-tints the chrome via CSS
  // token overrides; the logo/wordmark swap to the company's own. Hex is
  // re-validated here — never interpolate an unvalidated DB string into CSS.
  const accent = workspace.accentColor && /^#[0-9a-fA-F]{6}$/.test(workspace.accentColor) ? workspace.accentColor : null;
  const logoUrl = workspace.logoKey ? storage.url(workspace.logoKey) : null;
  // ⚠ CO-BRANDED, NOT WHITE-LABELLED. This used to be a straight swap — set an
  // accent or upload a logo and every trace of MeYouSocial disappeared from the
  // chrome. Both stay in sight, each beside its own name: the rail's top is
  // Publisher's mark over "MeYouSocial Publisher" at every workspace, and a
  // workspace's own logo sits beside its name in the header (2026-12-09, the
  // owner's "maybe put the company logo next to company name?"). `isBranded`
  // still names the phone drawer, which leads with the workspace.
  const isBranded = Boolean(accent || logoUrl);
  const brandName = isBranded ? workspace.name : BRAND;
  // The byline under the rail's mark: the product's full name, which wraps to
  // "MeYouSocial" over "Publisher" like the owner's wordmark.
  const byline = PRODUCT;
  // The alias tokens (--accent*, --brand-on…) capture :root's --brand at
  // definition time, so every derived token must be restated here, per theme.
  const brandCss = accent ? `
.ws-brand {
  --brand: ${accent};
  --brand-2: color-mix(in srgb, ${accent} 72%, black);
  --brand-soft: color-mix(in srgb, ${accent} 12%, white);
  --brand-on: ${accent};
  --accent: ${accent};
  --accent-soft: color-mix(in srgb, ${accent} 12%, white);
  --accent-strong: color-mix(in srgb, ${accent} 72%, black);
  --accent-on: ${accent};
}
html[data-theme="dark"] .ws-brand {
  --brand-soft: color-mix(in srgb, ${accent} 18%, var(--bg));
  --accent-soft: color-mix(in srgb, ${accent} 18%, var(--bg));
  --brand-on: color-mix(in srgb, ${accent} 62%, white);
  --accent-on: color-mix(in srgb, ${accent} 62%, white);
}
@media (prefers-color-scheme: dark) {
  html[data-theme="auto"] .ws-brand {
    --brand-soft: color-mix(in srgb, ${accent} 18%, var(--bg));
    --accent-soft: color-mix(in srgb, ${accent} 18%, var(--bg));
    --brand-on: color-mix(in srgb, ${accent} 62%, white);
    --accent-on: color-mix(in srgb, ${accent} 62%, white);
  }
}` : null;
  const [unread, ticker, studio, counts, tickerZone, enginePaused, engineAutonomous, heartbeat, incident, badges, news] = await Promise.all([
    unreadCount(workspace.id, user.id),
    tickerEvents(workspace.id, 12),
    // Whether the video studio's tabs show (lib/studio.ts) and the strip's
    // count badges (lib/stage-counts.ts) — read once here because the strip
    // is in the shell.
    studioState(workspace.id),
    stripCounts(workspace.id),
    // The pill formats times in this zone on both server and client (see
    // EngineStatus) — the workspace's posting zone, UTC when none is set.
    getPostingTimeZone(workspace.id).catch(() => "UTC"),
    // Both are 30s-cached setting reads (lib/settings.ts), so the pill can say
    // "Paused" or "Running on its own" without a second trip.
    isGloballyPaused(workspace.id),
    isFullyAutonomous(workspace.id),
    // The engine's last check-in (E-ENG-03), so an idle engine and a stopped one differ.
    readHeartbeat(workspace.id).catch(() => null),
    // An incident the operator declared (E-SEC-06) — a 30s-cached platform setting.
    membership.role === "ADMIN" ? currentIncident() : Promise.resolve(null),
    badgesRead,
    // Which pages wear the strip's "new" mark for this person (lib/whats-new-pages.ts).
    newsFor(user.id, membership.role, membership.createdAt.getTime()).then((n) => newsByPage(n.entries)).catch(() => ({})),
  ]);
  const workspaceChoices = activeChoices.map((w) => ({ id: w.id, name: w.name, badge: badges.get(w.id) ?? null }));
  // A free trial's standing (2026-11-26, lib/workspace-hold.ts) — its days and allowance, for the
  // banner; and for the operator, who can look into a workspace on hold, why it is held.
  const trial = workspace.trialEndsAt ? await trialState(workspace.id).catch(() => null) : null;
  const operatorHold = canCreateWorkspace ? await workspaceHold(workspace.id) : null;
  const membershipUrl = trial ? (await trialPolicy()).membershipUrl : null;
  // E-SET-10: a support view of this workspace — the operator's own (synthetic
  // membership) or, for its members, the operator looking in.
  const supportSelf = membership.id === SUPPORT_MEMBERSHIP_ID;
  const supportView = await activeSupportView(workspace.id).catch(() => null);

  const engineState = { paused: enginePaused, autonomous: engineAutonomous, heartbeat, autopilotOff: process.env.AUTOPILOT === "off" };
  // The rail: Video only while the studio is shown (2026-11-19, stages named by format).
  const navItems = railFor(membership.role, studio.show);

  // Elsie's guided tour. Her setup steps are filtered against what this workspace
  // has actually done, so she never walks anyone through work already finished.
  // All counts, deliberately — cheap enough to run on every page render.
  const guide = await getGuideState();
  // E-SHL-10: the phone's bottom tabs, unless this browser turned them off.
  const jar = await cookies();
  const tabBar = jar.get("mys_tabbar")?.value !== "off";
  // Where Elsie's pane sits (AssistantDock): "side-open" / "side-closed" keep her
  // at the side of the page, so a side pane is part of the first paint.
  const elsiePane = jar.get("mys_elsie")?.value ?? "";
  const [llmKeyRows, wsLlmKeyRows, zernioKeyRow, socialAccounts, emailAccounts, topics, postingSlots, blogPosts, storageBackend, analyticsRows, sharedLlmKey] = await Promise.all([
    db.setting.count({ where: { key: { in: ["api_key:anthropic", "api_key:google"] }, NOT: { value: "" } } }),
    // ⚠ Workspace keys count too. This only looked at PLATFORM settings, so a
    // company that had pasted its own key was still told to "add an AI provider
    // key" — the guide nagging about work already done is precisely what makes
    // people close it.
    db.workspaceSetting.count({ where: { workspaceId: workspace.id, key: { in: ["api_key:anthropic", "api_key:google"] }, NOT: { value: "" } } }),
    db.setting.findFirst({ where: { key: "zernio:api_key", NOT: { value: "" } }, select: { key: true } }),
    db.zernioAccount.count({ where: { workspaceId: workspace.id, status: "connected" } }),
    db.unipileAccount.count({ where: { workspaceId: workspace.id, kind: "email", status: "connected" } }),
    db.topic.count({ where: { workspaceId: workspace.id } }),
    db.postingSlot.count({ where: { workspaceId: workspace.id } }),
    db.blogPost.count({ where: { workspaceId: workspace.id } }),
    db.setting.findUnique({ where: { key: "storage:backend" }, select: { value: true } }),
    db.workspaceSetting.count({
      where: { workspaceId: workspace.id, key: { in: ["gsc:site_url", "ga4:property_id", "youtube_oauth:refresh_token"] }, NOT: { value: "" } },
    }),
    // A key another workspace shares with this one counts as having one (lib/key-shares.ts).
    import("@/lib/key-shares").then((m) => m.hasWorkingSharedKey(workspace.id, ["api_key:anthropic", "api_key:google"])).catch(() => false),
  ]);
  // A paying member's workspace runs on its own key (lib/own-key.ts): the platform's doesn't count as having one.
  const { needsOwnKey, ownKeyMissing } = await import("@/lib/own-key");
  const [ownKeyOnly, ownKeyNeeded] = await Promise.all([needsOwnKey(workspace.id), ownKeyMissing(workspace.id).catch(() => false)]);
  const setupState: SetupState = {
    hasLlmKey: ownKeyOnly ? !ownKeyNeeded : llmKeyRows > 0 || wsLlmKeyRows > 0 || sharedLlmKey || Boolean(process.env.ANTHROPIC_API_KEY || process.env.GOOGLE_GENAI_API_KEY),
    // A model is chosen if the workspace picked one or any channel did.
    defaultModelSet: Boolean(workspace.defaultModel) || channels.some((c) => c.defaultModel),
    channelLinked: channels.some((c) => c.linkedYoutubeId),
    storageDurable: storageBackend?.value === "gdrive",
    analyticsConnected: analyticsRows > 0,
    socialConfigured: Boolean(zernioKeyRow) || Boolean(process.env.ZERNIO_API_KEY),
    socialAccounts,
    emailConnected: emailAccounts > 0,
    topics,
    postingSlots,
    blogPosts,
    isOperator: canCreateWorkspace,
    // Who is looking, and what they can see (SHL-08): setup steps and admin
    // pages are an admin's, rail anchors must be on THIS rail, and studio steps
    // wait for the studio.
    role: membership.role,
    rail: navItems.map((n) => `nav${n.href}`),
    studio: studio.on,
  };
  // `needed` is a function and can't cross to the client — strip it. Tracks are
  // resolved server-side for the same reason: the picker needs real step lists,
  // not predicates it can't run.
  const strip = (list: ReturnType<typeof relevantSteps>) => list.map(({ needed: _needed, ...s }) => s);
  const elsieSteps = strip(relevantSteps(setupState, guide.done));
  const elsieOutstanding = outstandingSetup(setupState, guide.done);
  const elsieTracks = availableTracks(setupState, guide.done).map((t) => ({
    id: t.id, label: t.label, blurb: t.blurb, steps: strip(t.steps),
  }));

  return (
    // @container: the header adapts to EFFECTIVE width (container queries
    // measure the zoom-scaled space, viewport breakpoints don't — the XL
    // content-size setting shrinks effective width ~18% without moving any
    // media query).
    <div className={"flex-1 flex min-h-screen @container" + (brandCss ? " ws-brand" : "")}>
      {brandCss && <style dangerouslySetInnerHTML={{ __html: brandCss }} />}
      {/* THE RAIL IS NARROW AT EVERY WIDTH (2026-12-05, the owner's "I love the
          new design. Roll it out throughout the app"): 88 px (76 until 2026-12-10, when
          the names went from 10 px to 12 px — the owner's "the left Navigation items
          font look too small"), each entry an icon with its name under it (LeftRailNav). The 256 px rail a wide window got
          is gone, and so are the profile and Sign out links at its foot: both
          are behind the avatar in the header (AccountMenu), which shows at the
          same widths the rail does.
          max-h + overflow-y-auto: on a short window the rail's own height can
          still exceed the viewport — without the cap its content spills past
          the shell, the WINDOW grows a scrollbar, and scrolling clips the
          (non-sticky) header (reported from screenshots on 2026-08-01 and
          08-03). The shell's scroll container is <main>; the window must never
          scroll. 100vh is divided by --ui-zoom for the same reason
          .min-h-screen is (see globals.css). */}
      <aside className="w-[88px] left-rail border-r border-[var(--line)] hidden md:flex flex-col gap-1 py-2 px-1 flex-shrink-0 sticky top-0 max-h-[calc(100vh/var(--ui-zoom))] overflow-y-auto overscroll-contain [scrollbar-width:thin] z-40" data-rail>
        <Link
          href="/inbox"
          className="flex flex-col items-center gap-0.5 py-0.5 mb-0.5 rounded-xl"
          title={`${PRODUCT} · Inbox`}
        >
          {/* The rail's top is the PRODUCT's: Publisher's mark at every
              workspace, and a workspace's own logo sits beside its name in the
              header (the owner's "I'd like to see logo somewhere on the page in
              the app" and "maybe put the company logo next to company name?",
              9 December 2026). Co-branded, not white-labelled: both stay in
              sight, each beside its own name. */}
          <span className="flex-shrink-0 shadow-lg shadow-ink/25 rounded-xl">
            <BrandLogo size={32} />
          </span>
          <span className="text-2xs font-semibold text-[var(--mute)] leading-tight text-center break-words max-w-full" data-rail-byline>
            {byline}
          </span>
        </Link>

        <span data-elsie="rail" className="contents"><LeftRailNav items={navItems} /></span>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* ONE LINE from a tablet up (2026-12-10, the owner's "the menus at the top of the pages look a
            little squished" and "Yes, fix the header"): at a 1183 px window the bell and the avatar
            wrapped onto a second line — the items asked 105 px more than the header had. Now the
            engine pill is the one that gives: it is placed at 8 rem and grows to 22 rem (EngineStatus),
            so a wrapping line counts it small and the pill truncates instead of the row breaking.
            8 px gaps until 84 rem; "+ Channel" from 72 rem, "Manage channels" from 100 rem; the words
            Search and Tour from 64 rem, Ctrl K from 84, Resume tour from 90 — below those the icon
            says it, with the title (CommandPalette, Elsie). flex-wrap stays as the fallback for a very
            long workspace name — a nowrap header would push the avatar off the screen. */}
        <header className="min-h-[52px] border-b border-[var(--line)] app-header flex items-center gap-2 @min-[84rem]:gap-3 px-3 md:px-5 py-1.5 flex-shrink-0 flex-wrap" data-app-header>
          <div className="md:hidden">
            <MobileNav items={navItems} userLabel={userLabel} signOutAction={signOutAction} logoUrl={logoUrl} brandName={brandName} coBranded={isBranded}
              // E-SHL-10: on a phone the header keeps Elsie, the bell and the avatar; the engine
              // pill, her guided tour and the tab bar's switch live here.
              extra={
                <div className="flex flex-col gap-2 mb-3" data-drawer-extra>
                  <EngineStatus key={`m-${workspace.id}`} initial={ticker} timeZone={tickerZone} state={engineState} inDrawer />
                  <div className="flex flex-wrap gap-1.5">
                    {twoFactorNudge && (
                      <Link href="/account/two-factor" className="btn sm" data-drawer-nudge="two-factor" title={TWO_FACTOR_SENTENCE}>Turn on two-factor sign-in</Link>
                    )}
                    {guide.enabled && (
                      <button type="button" data-drawer-elsie className="btn sm" data-open-elsie>Open the guided tour</button>
                    )}
                    <form action={setGuideEnabledAction}>
                      <input type="hidden" name="on" value={guide.enabled ? "0" : "1"} />
                      <button className="btn sm">{guide.enabled ? "Turn the guided tour off" : "Turn the guided tour on"}</button>
                    </form>
                    <form action={setTabBarAction}>
                      <input type="hidden" name="on" value={tabBar ? "0" : "1"} />
                      <button className="btn sm" data-tabbar-toggle>{tabBar ? "Hide the bottom tabs" : "Show the bottom tabs"}</button>
                    </form>
                  </div>
                </div>
              } />
          </div>
          {/* The workspace's own logo beside its name (2026-12-09, the owner's
              "maybe put the company logo next to company name?"): the rail's
              top is Publisher's mark now. Decorative — the name follows it.
              From sm up; on a phone the drawer shows it beside the name. */}
          <div className="flex items-center gap-2 min-w-0">
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="" width={24} height={24} className="hidden sm:block w-6 h-6 rounded-lg object-cover flex-shrink-0" data-header-logo />
            )}
            {workspaceChoices.length > 1 || canCreateWorkspace ? (
              // Multi-company user: the workspace name becomes a switcher. The
              // platform operator gets it even with one workspace, because that's
              // where "+ New workspace" lives.
              <form action={setActiveWorkspaceAction} className="min-w-0">
                <WorkspaceSwitcher
                  workspaces={workspaceChoices}
                  activeId={workspace.id}
                  canCreate={canCreateWorkspace}
                />
              </form>
            ) : (
              <Link href="/channels" className="font-mono font-bold text-sm tracking-tight hover:text-[var(--accent-on)] transition truncate max-w-[40vw] md:max-w-[200px] @6xl:max-w-none" title="Manage workspace channels">
                {workspace.name}
              </Link>
            )}
          </div>
          {/* The header channel switcher is gone (One-Loop step 6): it claimed an
              "active channel" on pages that had nothing to do with one. It lives
              on the channel pages' own header now. */}
          {/* Priority order under shrinking effective width: ticker and email
              drop first, then the redundant buttons ("Manage channels" repeats
              the workspace-name link; "+ Channel" lives on /channels too). */}
          {/* !hidden: .btn is unlayered CSS (display:inline-flex) and beats the
              layered hidden utility — these two buttons were visible at EVERY
              width since the header shipped, part of the reported crowding. */}
          {/* Creating a channel is an editor's (onboarding/channel/new) — SHL-07.
              From @6xl (72 rem; @4xl until 2026-12-10): below that it was what pushed the
              bell and the avatar onto a second line. /channels has New channel. */}
          {editorUp && studio.show && (
            <Link href="/onboarding/channel/new" className="btn !hidden @6xl:!inline-flex items-center gap-1.5" title="Create a new YouTube channel">
              <Layers className="w-4 h-4" /> + Channel
            </Link>
          )}
          {/* @min-[100rem] (88 rem until 2026-12-10, when at 90 rem it left the ticker
              166 px): the header is otherwise FULL — the ticker (which the user wants wide)
              only gets space these two give up; the rail's Channels entry is the same page. */}
          <Link href="/channels" className="btn !hidden @min-[100rem]:!inline-flex" title="Manage all channels">Manage channels</Link>
          {/* Keyed by workspace: a switch remounts it, so the last company's
              events don't linger until the next poll (ENG-19). */}
          <div className="hidden md:contents">
            <EngineStatus key={workspace.id} initial={ticker} timeZone={tickerZone} state={engineState} />
          </div>
          <div className="flex-1" />
          {/* The operator's account can reach every tenant; it should have two-factor on (E-SEC-07).
              A small button like Resume tour since 2026-12-11 (the owner's "less conspicuous"): it was
              an amber band across every page. Settings' Needs attention lists it too. */}
          {twoFactorNudge && (
            <HeaderNudge href="/account/two-factor" data="two-factor" label="Turn on two-factor" sentence={TWO_FACTOR_SENTENCE}
              icon={<ShieldAlert className="w-3.5 h-3.5" style={{ color: "var(--amber-on)" }} aria-hidden />} />
          )}
          {/* Viewers too — theirs only looks things up (E-ENG-15). */}
          {/* Ctrl+K: one box for pages, content and Help (E-SHL-06). */}
          <PaletteButton />
          <AssistantDockButton phone={tabBar} />
          <AiActivity />
          <Elsie steps={elsieSteps} tracks={elsieTracks} enabled={guide.enabled} outstanding={elsieOutstanding} snoozed={guide.snoozed} resumeAt={guide.at} />
          <UnreadBell initial={unread} />
          {/* The header's one poll (E-SHL-01): the pill, the bell and the strip's badges read it. */}
          <ShellPoll initial={{ workspaceId: workspace.id, events: ticker, state: engineState, unread, counts }} />
          {/* A switch in another tab makes this page stale — saving would go to the other company (E-SEC-13). */}
          <WorkspaceGuard name={workspace.name} />
          {/* Role, email, settings and sign-out behind the avatar (E-SHL-04).
              Not on phones: the drawer has Settings and Sign out, and at 375 px
              the avatar wrapped onto a second header line (part cz). */}
          <div className="hidden md:contents">
            <AccountMenu
              initials={initialsOf(user.name ?? user.email)}
              name={user.name ?? user.email.split("@")[0]}
              email={user.email}
              role={membership.role}
              workspaceName={workspace.name}
              signOutAction={signOutAction}
            />
          </div>
        </header>

        {/* The pause, on every page (E-ENG-14): the pill said "Paused" in grey type
            at one width; a person working elsewhere in the app couldn't tell. */}
        {enginePaused && (
          <div role="status" className="px-4 py-2 text-xs font-semibold flex items-center gap-2 flex-wrap" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
            <span>Everything is paused — nothing is written, sent or published until it&apos;s resumed.</span>
            {membership.role === "ADMIN"
              ? <Link href="/setup/automation" className="underline">Resume on Automation</Link>
              : <span className="font-normal">An admin can resume it on Automation.</span>}
          </div>
        )}

        {/* A paid membership with no AI key of its own: writing has stopped, everything else goes on (lib/own-key.ts). */}
        {ownKeyNeeded && (
          <div role="status" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-own-key-banner>
            <b>This workspace needs its own AI key.</b>
            <span>Nothing new is written until one is added. Publishing and scheduled posts carry on.</span>
            {membership.role === "ADMIN"
              ? <Link href="/admin/api-keys" className="underline font-semibold">Add a key</Link>
              : <span>An admin can add one under Settings → Keys.</span>}
          </div>
        )}

        {/* Read-only support view (E-SET-10): the operator's banner, and the line its members see. */}
        {supportSelf && (
          <div role="status" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }} data-support-self>
            <b>Support view of {workspace.name}:</b>
            <span>you see it as a viewer and nothing here can be changed{supportView ? ` — until ${formatZonedMoment(new Date(supportView.until), tickerZone)}` : ""}.</span>
            <form action={endSupportViewAction}><button className="underline">End the support view</button></form>
          </div>
        )}
        {!supportSelf && supportView && (
          <div role="status" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }} data-support-visible>
            <span>The platform operator ({supportView.email}) is looking at this workspace read-only, for support, until {formatZonedMoment(new Date(supportView.until), tickerZone)}.</span>
          </div>
        )}

        {/* A free trial's days and allowance (2026-11-26), for everyone in it. */}
        {trial && !trial.hold && (
          <div role="status" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-trial-banner>
            {workspace.signupSource === "website" ? (
              // A meyousocial.com membership on its free trial (2026-11-28): the same allowance, lifted by the first payment.
              <>
                <b>Membership free trial:</b>
                <span>
                  {trial.usedPct}% of the trial&apos;s AI allowance used. If your first payment at meyousocial.com hasn&apos;t arrived by{" "}
                  {formatDay(trial.endsAt, tickerZone)}, the workspace is paused, never deleted. The payment lifts the allowance. From
                  then on writing, pictures and video run on your own AI keys, which you can add now under Settings → Keys.
                </span>
              </>
            ) : (
              <>
                <b>Free trial:</b>
                <span>
                  {trial.daysLeft <= 1 ? "ends within a day" : `${trial.daysLeft} days left`} · {trial.usedPct}% of the AI allowance used. When it ends
                  the workspace is paused, never deleted.
                </span>
                {membershipUrl && <a href={membershipUrl} className="underline font-semibold">Become a member to keep it</a>}
              </>
            )}
          </div>
        )}
        {/* The operator looking into a workspace on hold — its members see /on-hold instead. */}
        {operatorHold && (
          <div role="status" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} data-hold-banner>
            <b>On hold:</b>
            <span>{holdSentence(operatorHold.reason)} Its members see the on-hold page; the engine and AI are stopped. You can look in.</span>
            <Link href="/admin/signups" className="underline">Sign-ups</Link>
          </div>
        )}

        {/* A declared incident, for admins of every workspace (E-SEC-06). */}
        {incident && (
          <div role="alert" className="px-4 py-2 text-xs flex items-center gap-2 flex-wrap" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
            <b>Security incident, declared by the platform operator:</b>
            <span>{incident.note}</span>
            <Link href="/admin/api-keys#rotation" className="underline">Replace your keys</Link>
            <Link href="/setup/people" className="underline">Check People</Link>
            {canCreateWorkspace && <Link href="/admin/incident" className="underline">Incident mode</Link>}
          </div>
        )}

        {/* Also a @container: page components size against the CONTENT area
            (shell minus rail), the width that actually constrains them. */}
        {/* Suspense: FlashBanner reads useSearchParams, which Next requires be
            suspended so a page can still be prerendered around it. */}
        {/* With the bottom tabs, a phone keeps room for them under the page. */}
        {/* <main> and Elsie's pane share a row: at the side of the page she is a
            column of it (`.elsie-side`); floating, she is out of the flow and
            the row is <main> alone. ⚠ min-h-0 keeps the row to the height the
            column has left — without it <main> stops being the scroll container. */}
        {/* ⚠ `relative` makes <main> the containing block of every absolutely
            placed box in a page that has no positioned parent of its own — the
            `sr-only` file inputs and checkboxes in the post editor, for one
            (2026-12-04, the owner's "The screen scrolling isn't working
            properly"). Without it such a box is placed against the WINDOW, at
            its spot in the page's full length: it escapes <main>'s scrolling,
            makes the document taller than the screen, and the window scrolls
            — the header slides off and a blank band shows under the shell. */}
        <div className="flex-1 min-h-0 flex">
        <main className={"relative flex-1 min-w-0 overflow-auto bg-[var(--panel)] p-6 @container" + (tabBar ? " max-md:pb-24" : "")}>
          {/* The persistent stage strip: Overview + the stage's tabs on every
              page a stage owns, so entering a tab never loses the tabs. */}
          <StageStrip
            activeChannelId={active?.id ?? null}
            studio={studio.show}
            counts={counts}
            admin={membership.role === "ADMIN"}
            operator={canCreateWorkspace}
            role={membership.role}
            news={news}
          />
          <NavPendingVeil />
          <Suspense fallback={null}><FlashBanner /></Suspense>
          {/* What was typed and not saved (lib/typed-keep.ts). ⚠ Before the page: it first clears what another person left in this tab. */}
          <Suspense fallback={null}><TypedKeeper key={workspace.id} who={user.id} scope={workspace.id} /></Suspense>
          {children}
        </main>
        {/* Keyed by workspace and scoped to the person: a switch starts on that
            workspace's own conversation (ENG-18). */}
        <AssistantDock key={workspace.id} activeChannelId={active?.id ?? null} workspaceId={workspace.id} userId={user.id} readOnly={!editorUp} floatingButton={!tabBar}
          initialMode={elsiePane.startsWith("side") ? "side" : "float"} initialOpen={elsiePane === "side-open"}
          guideEnabled={guide.enabled} guideSteps={elsieSteps.length} />
        </div>
        {tabBar && <MobileTabBar counts={counts} />}
        <CommandPalette />
      </div>
    </div>
  );
}

