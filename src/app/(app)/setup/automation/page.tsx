import { stop } from "@/lib/sentence";
import { groupsHeld } from "@/lib/settings-shares";
import { groupOfKey } from "@/lib/settings-groups";
import { HeldNote } from "@/components/HeldNote";
import { formatZonedMoment, zoneLabel } from "@/lib/zoned-dates";
import { readHeartbeat, heartbeatNote, isSilent } from "@/lib/engine-heartbeat";
import { LeadToForm } from "@/components/LeadToForm";
import { saveFullerAction } from "@/app/actions/fuller";
import { saveAboutUsAction } from "@/app/actions/about-us";
import { ABOUT_CHOICES, ABOUT_KEY, aboutLine, readAbout } from "@/lib/social/about-us";
import { aboutCard } from "@/lib/social/about-us-data";
import { FULLER_KEY, FULLER_NETWORKS, fullerLine, readFuller } from "@/lib/social/fuller";
import { LEAD_TO_KEY, X_POST_PRICE, leadLine, reachLine, readLeadTo } from "@/lib/social/lead-to";
import { requestNow } from "@/lib/request-time";
import Link from "next/link";
import { AlignLeft, Bot, Link2, OctagonPause, Play, Search, Sparkles, Users } from "lucide-react";
import { requireMembership, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { GOVERNED_FUNCTIONS, FUNCTION_LABELS, MODES, getModes, isPauseSwitchOn } from "@/lib/governance";
import { SubmitButton } from "@/components/SubmitButton";
import { Banner } from "@/components/SocialPostCard";
import { runAutopilotNowAction, setFunctionModeAction, toggleGlobalPauseAction, unscheduleAllSocialAction, saveWeeklyArticleTargetAction, toggleAutoSeoAction, toggleFullAutonomyAction } from "@/app/actions/blog-governance";
import { PICKABLE } from "@/lib/social/account-shares";
import { engineTargets } from "@/lib/social/picture-networks";
import { ARTICLE_SHARE_KEY, AUTO_SHARE_WINDOW_DAYS, SHARE_MODES, parseShareMode, shareModeLabel } from "@/lib/social/article-share-options";
import { saveSocialWorkflowSettingsAction } from "@/app/actions/social-workflow";
import { pauseSocialQueueAction, resumeSocialQueueAction } from "@/app/actions/social-queue-pause";
import { socialQueuePause, missedWhilePaused } from "@/lib/social/queue-pause";
import { autonomyStatus, autonomyPreview } from "@/lib/autonomy";
import { getSetting } from "@/lib/settings";
import { formatInZone, getQueue } from "@/lib/social/slots";
import { previewNextSweep, nextSweepFrom } from "@/lib/sweep-plan";
import { NextSweepCard } from "@/components/NextSweepCard";
import { EngineTimeline } from "@/components/EngineTimeline";
import { DialNote } from "@/components/DialNote";
import { lastModeChanges, lastSettingChanges } from "@/lib/setting-history";
import { AUTONOMY_KEY } from "@/lib/autonomy";
import { KEEP_DAYS, timeline } from "@/lib/engine-timeline";
import { HOUR_PRESETS, PUBLISH_HOURS_KEY, hoursChoice, hoursLabel, publishHours } from "@/lib/publish-hours";
import { AI_LABEL_NETWORKS, MADE_WITH_AI_KEY, MADE_WITH_AI_MODES, readMadeWithAi } from "@/lib/social/platform-options";

// Settings → Automation: what runs by itself. The master switch, the global
// pause, the function modes, the article cadence and publish day, SEO and
// images on drafts, and the social auto-dials — every dial the autopilot
// reads, on one page. (Was Blog → Automation + the workflow half of Social →
// Settings; both redirect here.)

const MODE_HELP: Record<(typeof MODES)[number], string> = {
  manual: "Human drives — AI acts only on explicit clicks",
  assisted: "AI runs the work, queues at a human checkpoint",
  auto: "End-to-end unattended",
};

export default async function SetupAutomation({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; confirmUnschedule?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const { ok, err, confirmUnschedule } = await searchParams;
  const admin = canAdmin(membership.role);
  const [modes, paused, lastCycle, weeklyArticles, publishDay, autoSeoRaw, autonomy, queue, campaigns, autoQueue, evergreenFill, autoImage, autogenOn, autogenWeekly, autogenCampaign, socialGate, socialSource, articleShare, hoursRaw, madeWithAi, lead, topics, engineAccounts, fuller] = await Promise.all([
    getModes(workspace.id),
    isPauseSwitchOn(workspace.id),
    db.auditLog.findFirst({ where: { workspaceId: workspace.id, action: { in: ["autopilot.cycle", "autopilot.manual_run"] } }, orderBy: { createdAt: "desc" } }),
    getSetting("autopilot:weekly_articles", workspace.id).catch(() => ""),
    getSetting("autopilot:publish_day", workspace.id).catch(() => ""),
    getSetting("blog:auto_seo", workspace.id).catch(() => ""),
    autonomyStatus(workspace.id),
    getQueue(workspace.id),
    db.campaign.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSetting("social:autoqueue", workspace.id).catch(() => "").then((v) => v === "true"),
    getSetting("social:evergreen_fill", workspace.id).catch(() => "").then((v) => v === "true"),
    // Default-ON: only an explicit "false" turns auto-image off.
    getSetting("social:auto_image", workspace.id).catch(() => "").then((v) => v !== "false"),
    getSetting("social:autogen", workspace.id).catch(() => "").then((v) => v === "true"),
    getSetting("social:autogen_weekly", workspace.id).catch(() => "").then((v) => parseInt(v, 10) || 5),
    getSetting("social:autogen_campaign", workspace.id).catch(() => ""),
    getSetting("ideas:social_gate", workspace.id).catch(() => "").then((v) => (v === "human" ? "human" : "auto")),
    getSetting("social:source", workspace.id).catch(() => "").then((v) => (v === "rotation" ? "rotation" : "ideas")),
    getSetting(ARTICLE_SHARE_KEY, workspace.id).catch(() => "").then(parseShareMode),
    getSetting(PUBLISH_HOURS_KEY, workspace.id).catch(() => ""),
    getSetting(MADE_WITH_AI_KEY, workspace.id).catch(() => "").then(readMadeWithAi),
    getSetting(LEAD_TO_KEY, workspace.id).catch(() => "").then(readLeadTo),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.zernioAccount.findMany({ where: { workspaceId: workspace.id, status: "connected", ...PICKABLE }, select: { platform: true } }).then((a) => engineTargets(a, true).map((x) => x.platform)),
    getSetting(FULLER_KEY, workspace.id).catch(() => "").then(readFuller),
  ]);
  // Roadmap step 3a: the publish day's hours, the unset default spelled out (08:00–17:00 with a day, any time without).
  const publishHoursChoice = hoursChoice(hoursRaw, /^[0-6]$/.test(publishDay));
  const autoSeo = autoSeoRaw !== "false";
  const intervalMin = Math.max(5, parseInt(process.env.AUTOPILOT_INTERVAL_MIN ?? "30", 10) || 30);
  const autopilotOff = process.env.AUTOPILOT === "off";
  const scheduledSocial = admin ? await db.socialPost.count({ where: { workspaceId: workspace.id, status: "scheduled" } }) : 0;
  const queuePause = await socialQueuePause(workspace.id);
  // What the autonomy switch will change, or put back (E-SET-06).
  const preview = await autonomyPreview(workspace.id);
  const about = admin ? await aboutCard(workspace.id).catch(() => null) : null;
  const missedCount = queuePause ? (await missedWhilePaused(workspace.id)).length : 0;
  // E-ENG-03 / E-ENG-06: the last check-in, and today's allowance against its limit.
  const { generationsToday, DAILY_AI_BUDGET } = await import("@/lib/blog-autopilot");
  const [heartbeat, aiUsed, sweep, cycleRows, dialChanges, modeChanges] = await Promise.all([
    readHeartbeat(workspace.id).catch(() => null),
    generationsToday(workspace.id).catch(() => null),
    // E-ENG-05: what the next cycle drafts, publishes and queues — read, never done.
    previewNextSweep(workspace.id).catch(() => null),
    // E-ENG-04: the week's cycles, newest first.
    db.engineCycle.findMany({ where: { workspaceId: workspace.id, at: { gte: new Date(requestNow() - KEEP_DAYS * 86_400_000) } }, orderBy: { at: "desc" }, take: 3000, select: { at: true, skipped: true, budgetReached: true, activity: true, failed: true, report: true } }).catch(() => []),
    // E-SET-05: who last changed each dial here, and from what.
    lastSettingChanges(workspace.id, [AUTONOMY_KEY, "autopilot:weekly_articles", "autopilot:publish_day", "blog:auto_seo", "social:autoqueue", "social:evergreen_fill", "social:auto_image", "social:autogen", "social:autogen_weekly", "social:autogen_campaign", "ideas:social_gate", "social:source", ARTICLE_SHARE_KEY, PUBLISH_HOURS_KEY, MADE_WITH_AI_KEY, LEAD_TO_KEY, FULLER_KEY, ABOUT_KEY]).catch(() => new Map()),
    lastModeChanges(workspace.id).catch(() => new Map()),
  ]);
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const dayLabel = (v: string | null) => (v ? (DAYS[parseInt(v, 10)] ?? v) : "any day");
  const campaignLabel = (v: string | null) => (v ? (campaigns.find((c) => c.id === v)?.name ?? "a campaign since removed") : "no campaign");
  const onOff = (v: string | null) => (v === "true" ? "on" : "off");
  const held = await groupsHeld(workspace.id);
  const note = (key: string, fmt?: (v: string | null) => string) => held.has(groupOfKey(key)!) ? null : <DialNote change={dialChanges.get(key)} timeZone={queue.timeZone} fmt={fmt} />;
  // The history cuts a long value, and half a list of pages reads as none.
  const leadWas = (v: string | null) => { if (v?.endsWith("…")) return "other pages"; const l = leadLine(readLeadTo(v), topics.map((t) => t.id)); return l.charAt(0).toLowerCase() + l.slice(1); };
  const nextSweepAt = heartbeat ? nextSweepFrom(new Date(heartbeat.at), intervalMin, requestNow()) : null;
  const nextFreeLabel = queue.free[0] ? formatInZone(queue.free[0].at, queue.timeZone) : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Automation</h1>
          <p className="text-xs text-[var(--mute)] m-0">What runs by itself in {workspace.name}{stop(workspace.name)} The global pause overrides everything.</p>
        </div>
      </div>
      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      {/* Master switch */}
      <div className="card mb-4" style={autonomy.on ? { borderColor: "var(--green-on)" } : undefined}>
        <h2 className="text-sm font-semibold mb-1 flex items-center gap-2">
          Run completely autonomously
          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: autonomy.on ? "var(--green-soft)" : "var(--zebra)", color: autonomy.on ? "var(--green-on)" : "var(--mute)" }}>{autonomy.on ? "ON" : "off"}</span>
        </h2>
        <p className="text-xs text-[var(--mute)] mb-2">
          One switch for the whole loop: ideas are discovered, articles are drafted with their images and SEO, social posts are written, both are queued, and articles publish — with nobody clicking.
          {autonomy.on ? " It is running now." : " Off by default."}
        </p>
        <p className="text-xs mb-3">
          <b>The gates review as well as block:</b> with this on, the app fills missing SEO, renders missing images and has a vision model look at every AI image before approving it, and sources <span className="font-mono">[NEEDS SOURCE]</span> claims from live web search. <b>What still stops a post:</b> a claim no real source backs, an image that keeps failing inspection, or a provider outage — those hold at Review and reach your Inbox.
          {autonomy.requireApproval && <> Social posts are also held by <b>require approval</b> (under <Link href="/setup/people" className="underline">People</Link>), so they wait for an admin even with this on.</>}
        </p>
        {note(AUTONOMY_KEY, (v) => (v === "true" ? "on" : "off"))}
        <div className="rounded-lg bg-[var(--zebra)] px-3 py-2 mb-3">
          <p className="font-mono text-micro text-[var(--mute)] m-0">
            {autonomy.modes.map((m) => `${FUNCTION_LABELS[m.fn as keyof typeof FUNCTION_LABELS] ?? m.fn}: ${m.mode}`).join(" · ")} · auto-queue {autonomy.autoqueue ? "on" : "off"} · {autonomy.weeklyArticles === "unset" ? "articles uncapped" : `${autonomy.weeklyArticles} article${Number(autonomy.weeklyArticles) === 1 ? "" : "s"} a week`} · publishes {autonomy.publishDay} · {autonomy.weeklySocial} social post{Number(autonomy.weeklySocial) === 1 ? "" : "s"} a week
          </p>
        </div>
        {preview.changes.length > 0 && (
          <div className="text-xs mb-3" data-autonomy-preview>
            <b>{preview.on ? "Switching it off puts back:" : "Turning it on changes:"}</b>
            <ul className="m-0 mt-1 pl-4">
              {preview.changes.map((c) => (
                <li key={c.what}>{c.what}: <span className="font-mono">{c.from}</span> → <b className="font-mono">{c.to}</b></li>
              ))}
            </ul>
          </div>
        )}
        {admin ? (
          <form action={toggleFullAutonomyAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="intent" value={autonomy.on ? "off" : "on"} />
            {!autonomy.on && <input name="confirm" placeholder="Type AUTONOMOUS to confirm" className="text-xs w-72 max-w-full" aria-label="Type AUTONOMOUS to confirm" />}
            <SubmitButton className={autonomy.on || paused || queuePause ? "btn" : "btn primary"}>{autonomy.on ? "Turn full autonomy off" : "Turn full autonomy on"}</SubmitButton>
            <span className="text-micro text-[var(--mute)]">{autonomy.on ? "Switching off restores the exact settings you had before." : "Turning this on sets the four functions to auto and queues on approval."}</span>
          </form>
        ) : <p className="text-xs text-[var(--mute)] m-0">An admin can change this.</p>}
      </div>

      {/* Kill switch + scheduler status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
        <div id="pause" className="card flex flex-wrap items-center gap-3" style={paused ? { background: "var(--rose-soft)" } : undefined}>
          <OctagonPause className="w-5 h-5" style={{ color: paused ? "var(--rose-on)" : "var(--mute)" }} />
          <div className="flex-1 min-w-40">
            <div className="text-sm font-semibold" style={paused ? { color: "var(--rose-on)" } : undefined}>Global pause {paused ? "— ON" : "— off"}</div>
            <div className="text-xs text-[var(--mute)]">The emergency brake: blocks every AI action, manual clicks included.</div>
          </div>
          {admin && scheduledSocial > 0 && confirmUnschedule !== "1" && (
            <form action={unscheduleAllSocialAction}>
              <input type="hidden" name="intent" value="ask" />
              <button className="btn" title="Move every scheduled social post back to drafts">Unschedule all {scheduledSocial} social post{scheduledSocial === 1 ? "" : "s"}</button>
            </form>
          )}
          {admin && (
            <form action={toggleGlobalPauseAction}>
              <input type="hidden" name="intent" value={paused ? "resume" : "pause"} />
              <button className={paused ? "btn primary" : "btn"}>{paused ? <><Play className="w-4 h-4" /> Resume</> : <><OctagonPause className="w-4 h-4" /> Pause everything</>}</button>
            </form>
          )}
        </div>
        {/* The social queue alone (E-SOC-06): vacation or crisis mode for social. */}
        <div id="social-queue" className="card flex flex-col gap-2 scroll-mt-20" style={queuePause ? { background: "var(--amber-soft)" } : undefined} data-social-queue={queuePause ? "paused" : "running"}>
          <div className="flex flex-wrap items-center gap-3">
            <OctagonPause className="w-5 h-5" style={{ color: queuePause ? "var(--amber-on)" : "var(--mute)" }} />
            <div className="flex-1 min-w-40">
              <div className="text-sm font-semibold" style={queuePause ? { color: "var(--amber-on)" } : undefined}>Social queue {queuePause ? "— paused" : "— running"}</div>
              <div className="text-xs text-[var(--mute)]">
                {queuePause
                  ? `Since ${formatZonedMoment(new Date(queuePause.since), queue.timeZone)}, by ${queuePause.by}${queuePause.note ? ` — “${queuePause.note}”` : ""}. Nothing scheduled goes out; articles and everything else carry on.`
                  : "Hold every scheduled social post — for a holiday or a crisis — without touching articles or any other dial."}
              </div>
            </div>
          </div>
          {admin && !queuePause && (
            <form action={pauseSocialQueueAction} className="flex flex-wrap items-center gap-2">
              <input name="note" maxLength={200} placeholder="Why (optional) — e.g. office closed until the 4th" className="text-xs flex-1 min-w-48" />
              <SubmitButton className="btn" pendingText="Pausing…"><OctagonPause className="w-4 h-4" /> Pause social</SubmitButton>
            </form>
          )}
          {admin && queuePause && (
            <div className="flex flex-col gap-1.5 text-xs">
              {missedCount > 0 && <span><b>{missedCount} post{missedCount === 1 ? "" : "s"}</b> came due while paused.</span>}
              <div className="flex flex-wrap gap-2">
                <form action={resumeSocialQueueAction}>
                  <input type="hidden" name="missed" value="reslot" />
                  <SubmitButton className={paused ? "btn" : "btn primary"} pendingText="Resuming…"><Play className="w-4 h-4" /> {missedCount > 0 ? "Resume — put them in the next free slots" : "Resume"}</SubmitButton>
                </form>
                {missedCount > 0 && (
                  <form action={resumeSocialQueueAction}>
                    <input type="hidden" name="missed" value="send" />
                    <SubmitButton className="btn" pendingText="Resuming…">Resume — send them now</SubmitButton>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
        {admin && confirmUnschedule === "1" && (
          <div className="card text-xs flex flex-col gap-2" style={{ borderColor: "var(--rose)" }}>
            <p className="m-0"><b>Unschedule all {scheduledSocial} social post{scheduledSocial === 1 ? "" : "s"}?</b>{" "}Each moves back to Social posts → Drafts and keeps its time, so nothing
              goes out when the pause is lifted. A dated draft is never queued by itself, even under full autonomy; Queue all on
              Social posts → Calendar puts them back at their times while those are still ahead. Articles aren&apos;t touched — to hold those, set
              Publishing to manual below.</p>
            <div className="flex gap-2">
              <form action={unscheduleAllSocialAction}>
                <input type="hidden" name="intent" value="confirmed" />
                <SubmitButton className="btn" pendingText="Unscheduling…">Yes, unschedule {scheduledSocial}</SubmitButton>
              </form>
              <Link href="/setup/automation#pause" className="btn">Cancel</Link>
            </div>
          </div>
        )}
        <div className="card flex flex-wrap items-center gap-3">
          <Bot className="w-5 h-5" style={{ color: autopilotOff ? "var(--mute)" : "var(--teal-on)" }} />
          <div className="flex-1 min-w-40">
            <div className="text-sm font-semibold">Autopilot {autopilotOff ? "— disabled (AUTOPILOT=off)" : `— sweeps every ${intervalMin} min`}</div>
            <div className="text-xs text-[var(--mute)]">
              {lastCycle ? `Last activity ${formatZonedMoment(lastCycle.createdAt, queue.timeZone)}: ${cycleSummary(lastCycle.meta)}` : "No activity yet — it acts only when a function is assisted or auto and there is due work."}
            </div>
            {!autopilotOff && (
              <div className="text-xs mt-0.5" style={{ color: heartbeat && isSilent(heartbeat, requestNow()) && !paused ? "var(--rose-on)" : "var(--mute)" }}>
                {heartbeat
                  ? `Last check-in ${formatZonedMoment(new Date(heartbeat.at), queue.timeZone)}: ${heartbeatNote(heartbeat)}.`
                  : "No check-in yet — the first sweep runs a couple of minutes after the server starts."}
              </div>
            )}
            {aiUsed != null && (
              <div className="text-xs mt-0.5" style={{ color: aiUsed >= DAILY_AI_BUDGET ? "var(--amber-on)" : "var(--mute)" }}>
                Today&apos;s AI allowance: {aiUsed} of {DAILY_AI_BUDGET} unattended runs
                {aiUsed >= DAILY_AI_BUDGET ? " — used up; the engine writes nothing more" : ""}, resets at midnight {zoneLabel(queue.timeZone)}.
                {" "}Publishing and anything a person starts don&apos;t count.
              </div>
            )}
          </div>
          {admin && !autopilotOff && (
            <form action={runAutopilotNowAction}><SubmitButton className="btn" pendingText="Running cycle…">Run cycle now</SubmitButton></form>
          )}
        </div>
        {sweep && <NextSweepCard preview={sweep} timeZone={queue.timeZone} nextAt={nextSweepAt} autopilotOff={autopilotOff} />}
        <EngineTimeline items={timeline(cycleRows, intervalMin)} cycles={cycleRows.length} timeZone={queue.timeZone} intervalMin={intervalMin} />
      </div>

      {/* Articles: cadence + publish day + SEO */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold mb-1">Articles</h2>
        <div className="flex flex-wrap items-center gap-3 py-2 border-b border-[var(--line)]">
          <div className="flex-1 min-w-56">
            <div className="text-sm">Weekly target, publish day and hours</div>
            {note("autopilot:weekly_articles", (v) => (v ? `${v} a week` : "no cap"))}
            {note("autopilot:publish_day", dayLabel)}
            {note(PUBLISH_HOURS_KEY, (v) => hoursLabel(publishHours(v, /^[0-6]$/.test(publishDay))))}
            <div className="text-xs text-[var(--mute)]">
              The target caps how many articles the autopilot drafts in any rolling 7 days (empty = no cap, bounded by approved ideas and the daily AI budget). The publish day holds auto-publishing to one weekday in your posting timezone, and the hours to part of that day — outside them an approved article waits, and Articles says until when. A date set on a post by hand is always honoured.
            </div>
          </div>
          {held.has("articles") && (
            <span className="max-w-64 flex flex-col">
              <span className="font-mono text-sm">{dayLabel(publishDay)} · {hoursLabel(publishHours(hoursRaw, /^[0-6]$/.test(publishDay)))}</span>
              <HeldNote from={held.get("articles")!.name} admin={admin} />
            </span>
          )}
          {admin ? (
            <form action={saveWeeklyArticleTargetAction} className="flex flex-wrap items-center gap-2">
              <input type="number" name="weeklyArticles" min={0} max={50} defaultValue={weeklyArticles || ""} placeholder="∞" className="w-20 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono" aria-label="Articles per week" />
              {!held.has("articles") && <><select key={`publishDay:${publishDay}`} name="publishDay" defaultValue={publishDay} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" aria-label="Publish day">
                <option value="">Any day</option>
                <option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option><option value="0">Sunday</option>
              </select>
              <select key={`publishHours:${publishHoursChoice}`} name="publishHours" defaultValue={publishHoursChoice} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" aria-label="Publishing hours">
                {HOUR_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select></>}
              <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
            </form>
          ) : (
            <span className="font-mono text-sm">{weeklyArticles || "no cap"} · {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][parseInt(publishDay, 10)] ?? "any day"} · {hoursLabel(publishHours(hoursRaw, /^[0-6]$/.test(publishDay)))}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 py-2">
          <Search className="w-4 h-4" style={{ color: autoSeo ? "var(--green-on)" : "var(--mute)" }} />
          <div className="flex-1 min-w-56">
            <div className="text-sm">SEO metadata with every draft {autoSeo ? "— on" : "— off"}</div>
            <div className="text-xs text-[var(--mute)]">Meta title, description and slug generated with the article (the publish checks require all three). Only empty fields are filled.</div>
            {note("blog:auto_seo", (v) => (v === "false" ? "off" : "on"))}
          </div>
          {admin ? (
            <form action={toggleAutoSeoAction}>
              <input type="hidden" name="enable" value={autoSeo ? "false" : "true"} />
              <SubmitButton className="btn sm" pendingText="Saving…">{autoSeo ? "Turn off" : "Turn on"}</SubmitButton>
            </form>
          ) : <span className="font-mono text-sm">{autoSeo ? "on" : "off"}</span>}
        </div>
      </div>

      {/* Social auto-dials — the workflow form, minus require-approval (People) */}
      {admin && (
        <div className="card mb-4">
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Sparkles className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Social posts</h2>
          <p className="text-2xs text-[var(--mute)] mb-2">Whether posts need an admin&apos;s approval is under <Link href="/setup/people" className="underline">People</Link>; the slots they go into are under <Link href="/setup/schedule" className="underline">Schedule</Link>.</p>
          <form action={saveSocialWorkflowSettingsAction} className="flex flex-col gap-2">
            <label className="inline-flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" name="autoQueue" defaultChecked={autoQueue} className="mt-0.5" />
              <span><b>Queue on approval.</b> Approving a post drops it into the next free slot ({nextFreeLabel ? <>next is <b>{nextFreeLabel}</b></> : "no free slot right now"}) instead of leaving it a draft.{note("social:autoqueue", onOff)}</span>
            </label>
            <label className="inline-flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" name="evergreenFill" defaultChecked={evergreenFill} className="mt-0.5" />
              <span><b>Evergreen auto-fill.</b> Free slots in the next 7 days are refilled with eligible evergreen posts, each after its own cooldown.{note("social:evergreen_fill", onOff)}</span>
            </label>
            <label className="inline-flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" name="autoImage" defaultChecked={autoImage} className="mt-0.5" />
              <span><b>Auto-generate an image</b> for any post composed without one (the image provider&apos;s per-image fee applies). Your own attachments always win. Its style and branded frame are under <Link href="/brand#post-images" className="underline">Brand → Post images</Link>.{note("social:auto_image", (v) => (v === "false" ? "off" : "on"))}</span>
            </label>
            {/* Article Social Share (2026-11-23). The select is a SIBLING of the text, never inside a label with a checkbox. */}
            <div className="flex items-start gap-2 text-xs" data-article-share>
              <b className="whitespace-nowrap">Share new articles.</b>
              <span className="flex-1">
                When an article goes live on your site, write one post announcing it, with its link:{" "}
                <select key={`articleShare:${articleShare}`} name="articleShare" defaultValue={articleShare} aria-label="Share new articles"
                  className="border border-[var(--line-2)] rounded px-1 py-0.5 text-xs">
                  {SHARE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                {" "}<span className="text-[var(--mute)]">{SHARE_MODES.find((m) => m.id === articleShare)?.blurb}</span>{" "}
                Only articles that went live in the last {AUTO_SHARE_WINDOW_DAYS} days are shared by themselves, once each, and posts still wait for approval when it&apos;s required. Articles already live when you turn it on aren&apos;t shared by themselves. An article&apos;s Going out group has <b>Don&apos;t share this one</b> while it waits at final approval, and <b>Share it now</b>{" "}once it&apos;s live.
                {note(ARTICLE_SHARE_KEY, (v) => shareModeLabel(parseShareMode(v)).toLowerCase())}
              </span>
            </div>
            {/* Made with AI (roadmap step 3c). A sibling select, like Share new articles. */}
            <div className="flex items-start gap-2 text-xs" data-made-with-ai={madeWithAi}>
              <b className="whitespace-nowrap">Made with AI.</b>
              <span className="flex-1">
                Label posts with each network&apos;s own AI label:{" "}
                {held.has("posts") ? <><b>{MADE_WITH_AI_MODES.find((m) => m.value === madeWithAi)?.label}</b>. <HeldNote from={held.get("posts")!.name} admin={admin} />{" "}</> : <select key={`madeWithAi:${madeWithAi}`} name="madeWithAi" defaultValue={madeWithAi} aria-label="Made with AI"
                  className="border border-[var(--line-2)] rounded px-1 py-0.5 text-xs">
                  {MADE_WITH_AI_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>}
                {" "}<span className="text-[var(--mute)]">{MADE_WITH_AI_MODES.find((m) => m.value === madeWithAi)?.means}.</span>{" "}
                Networks that take one: {AI_LABEL_NETWORKS.join(", ")}. LinkedIn and Threads have none Zernio passes. The networks&apos; labels are about pictures and video, so a post the engine wrote is labelled even when the picture is your own. A tick on a post&apos;s TikTok card labels that video whatever this says.
                {note(MADE_WITH_AI_KEY, (v) => MADE_WITH_AI_MODES.find((m) => m.value === readMadeWithAi(v))!.label.toLowerCase())}
              </span>
            </div>
            <div className="flex items-start gap-2 text-xs">
              <label className="inline-flex items-start gap-2 cursor-pointer">
                <input type="checkbox" name="autogen" defaultChecked={autogenOn} className="mt-0.5" />
                <b>Auto-generate posts.</b>
              </label>
              {/* Inputs are SIBLINGS of the label, never inside it — a click on a nested input would toggle the checkbox. */}
              <span className="flex-1">
                The autopilot writes fresh posts from your Topics —{" "}
                <input type="number" name="autogenWeekly" min={1} max={50} defaultValue={autogenWeekly} className="w-14 border border-[var(--line-2)] rounded px-1 py-0.5 text-xs font-mono inline-block" />{" "}
                per week, each with an auto-image, queued into free slots (or held for approval). Needs the Social mode below at assisted or auto and active Topics under <Link href="/ideas/topics" className="underline">Ideas → Topics</Link>.
                {campaigns.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 ml-1">Campaign:{" "}
                    <select key={`autogenCampaign:${autogenCampaign}`} name="autogenCampaign" defaultValue={autogenCampaign} className="border border-[var(--line-2)] rounded px-1 py-0.5 text-xs">
                      <option value="">— none —</option>
                      {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </span>
                )}
                {note("social:autogen", onOff)}
                {note("social:autogen_weekly", (v) => (v ? `${v} a week` : "5 a week (the default)"))}
                {note("social:autogen_campaign", campaignLabel)}
              </span>
            </div>
            {/* The social idea gate (Topics as the spine, 2026-09-21). A social
                post now starts as an idea on the board; this decides whether
                the engine's own ideas wait for a person. `auto` is the default
                because the feed was already running unattended. */}
            <fieldset className="text-xs border-t border-[var(--line)] pt-2 mt-1">
              <legend className="sr-only">Social ideas</legend>
              <p className="mb-1"><b>Social ideas the engine discovers</b> — every auto-generated post starts as an idea on the <Link href="/ideas?format=social" className="underline">board</Link>, in its Topic&apos;s lane.</p>
              <label className="inline-flex items-start gap-2 cursor-pointer mr-4">
                <input type="radio" name="socialGate" value="auto" defaultChecked={socialGate === "auto"} className="mt-0.5" />
                <span><b>Approve themselves</b> — drafted into the queue on the next sweep, as before. Ideas you or Research add still wait for you.</span>
              </label>
              <label className="inline-flex items-start gap-2 cursor-pointer">
                <input type="radio" name="socialGate" value="human" defaultChecked={socialGate === "human"} className="mt-0.5" />
                <span><b>Wait for a person</b> — like article ideas; the Inbox counts them to triage.</span>
              </label>
              {note("ideas:social_gate", (v) => (v === "human" ? "wait for a person" : "approve themselves"))}
              {note("social:source", (v) => (v === "rotation" ? "the rotation generator" : "ideas"))}
              {socialSource === "rotation" && (
                <p className="mt-2 mb-0" style={{ color: "var(--amber-on)" }}>
                  This workspace is on the <b>rotation</b> generator (the pre-idea-stage path: a Topic picked in turn, written straight into the queue, plus per-network variants on publish). Switch it back to ideas here.{" "}
                  <label className="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" name="socialSourceIdeas" defaultChecked={false} /> Use ideas</label>
                </p>
              )}
              <input type="hidden" name="socialSourceCurrent" value={socialSource} />
            </fieldset>
            <div><SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton></div>
          </form>
        </div>
      )}

      {/* Where posts lead (2027-01-01): the page of the website each Topic's posts carry. A form of its own, so Save here touches nothing above. */}
      {admin && (
        <div id="posts-lead-to" className="card mb-4 scroll-mt-28" data-lead-to={lead.on ? "on" : "off"}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Link2 className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Where posts lead</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">
            {`A post the engine writes from a Topic has no link, so a reader who likes it has nowhere to go. Name a page of your website for each Topic, and the post carries it: in the first comment on LinkedIn and Facebook, at the end of the text on Threads and Bluesky, as the pin's link on Pinterest. Instagram has no links to tap, so nothing is added there. A post that shares an article or a feed item keeps its own link.`}
          </p>
          <LeadToForm
            key={dialChanges.get(LEAD_TO_KEY)?.at?.toString() ?? "unset"}
            on={lead.on} x={lead.x} page={lead.page?.url ?? ""} pageGone={Boolean(lead.page?.gone)}
            topics={topics.map((t) => ({ id: t.id, name: t.name, url: lead.topics[t.id]?.url ?? "", gone: Boolean(lead.topics[t.id]?.gone) }))}
            xAccount={engineAccounts.includes("twitter")} prices={X_POST_PRICE}
            reach={{ plain: reachLine(engineAccounts, false), withX: reachLine(engineAccounts, true) }}
          />
          {note(LEAD_TO_KEY, leadWas)}
        </div>
      )}

      {/* How often posts are about you (2027-01-01): a share of the feed for the reader, and which names count as the company's. */}
      {admin && about && (
        <div id="about-you" className="card mb-4 scroll-mt-28" data-about-us={about.about.every}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Users className="w-4 h-4" style={{ color: "var(--teal-on)" }} /> How often posts are about you</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">
            {`Left to itself the engine writes about what you sell, and people stop reading a feed that only does that. Set a share, and the posts between are for the reader: something to use, without your company or a product in it. The engine counts every post that goes out, also the ones you write; yours are never changed or held back.`}
          </p>
          {about.share && <p className="text-sm mb-1" data-about-share>{about.share}</p>}
          {about.compare && <p className="text-xs text-[var(--mute)] mb-1">{about.compare}</p>}
          <form action={saveAboutUsAction} className="flex flex-col gap-3 mt-3" key={`about:${JSON.stringify(about.about)}`}>
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
              <legend className="sr-only">How often posts are about you</legend>
              {ABOUT_CHOICES.map((c) => (
                <label key={c.every} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input type="radio" name="every" value={c.every} defaultChecked={about.about.every === c.every} />
                  <span>{c.label}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-xs mb-1"><b>Names that count as you.</b> {about.given.join(", ")} {about.given.length === 1 ? "does" : "do"} already; a product listed on <Link href="/brand#products" className="underline">Brand</Link> does too.</legend>
              {(about.about.also.length > 0 || about.seen.length > 0) && (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {about.about.also.map((n) => <label key={n} className="inline-flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" name="also" value={n} defaultChecked /> <span>{n}</span></label>)}
                  {about.seen.map((s) => <label key={s.name} className="inline-flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" name="also" value={s.name} /> <span>{s.name} <span className="text-xs text-[var(--mute)]">in {s.posts} posts of the last 90 days: tick it if it&apos;s yours</span></span></label>)}
                </div>
              )}
              <label className="text-xs flex flex-col gap-1 max-w-sm">Another product or name of yours <input name="also" maxLength={200} placeholder="Separate several with commas" /></label>
            </fieldset>
            <div><SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton></div>
          </form>
          {note(ABOUT_KEY, (v) => aboutLine(readAbout(v)))}
        </div>
      )}

      {/* Longer posts (2027-01-01): which networks get a fuller text than the one that has to fit X. */}
      {admin && (
        <div id="longer-posts" className="card mb-4 scroll-mt-28" data-longer-posts={fuller.join(",")}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><AlignLeft className="w-4 h-4" style={{ color: "var(--violet-on)" }} /> Longer posts</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">
            {`The engine writes one short text, up to 240 characters so that it fits X, and sends it to every network. Tick a network and it gets its own text instead: the same point carried further, in 600 to 1,100 characters, from the same facts and with the same checks. You see it in the post's preview and on Approvals. If it doesn't pass, the short text goes out there too. Each longer text takes one or two more AI calls.`}
          </p>
          <form action={saveFullerAction} className="flex flex-col gap-3" key={`fuller:${fuller.join(",")}`}>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {FULLER_NETWORKS.map((n) => (
                <label key={n} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" name="network" value={n} defaultChecked={fuller.includes(n)} />
                  <span>{fullerLine([n])}{engineAccounts.includes(n) ? null : <span className="text-xs text-[var(--mute)]"> (no account connected)</span>}</span>
                </label>
              ))}
            </div>
            <div><SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton></div>
          </form>
          {note(FULLER_KEY, (v) => (readFuller(v).length ? fullerLine(readFuller(v)) : "the same text everywhere"))}
        </div>
      )}

      {/* Mode dial */}
      <div className="card">
        <h2 className="text-sm font-semibold mb-1">Function modes</h2>
        <p className="text-xs text-[var(--mute)] mb-3">manual — {MODE_HELP.manual} · assisted — {MODE_HELP.assisted} · auto — {MODE_HELP.auto}</p>
        <ul className="flex flex-col">
          {GOVERNED_FUNCTIONS.map((fn) => (
            <li key={fn} className="flex flex-wrap items-center gap-2 py-2 border-b border-[var(--line)] last:border-0">
              <span className="text-sm flex-1 min-w-40">{FUNCTION_LABELS[fn]}<DialNote change={modeChanges.get(fn)} timeZone={queue.timeZone} fmt={(v) => v ?? "manual (the default)"} /></span>
              {MODES.map((m) => {
                const active = modes[fn] === m;
                const style = active
                  ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent-on)" }
                  : { background: "var(--panel)", color: "var(--mute)", borderColor: "var(--line)" };
                return admin ? (
                  <form key={m} action={setFunctionModeAction}>
                    <input type="hidden" name="function" value={fn} />
                    <input type="hidden" name="mode" value={m} />
                    <button className="font-mono text-xs px-2.5 py-1 rounded-full border" style={style} title={MODE_HELP[m]} aria-pressed={active}>{m}</button>
                  </form>
                ) : <span key={m} className="font-mono text-xs px-2.5 py-1 rounded-full border" style={style}>{m}</span>;
              })}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** A cycle's audit meta as a sentence — it printed the raw JSON (SET-13). */
function cycleSummary(meta: string | null): string {
  if (!meta) return "ran, nothing to do";
  let m: Record<string, unknown>;
  try { m = JSON.parse(meta) as Record<string, unknown>; } catch { return meta.slice(0, 160); }
  // The CycleReport fields (lib/blog-autopilot.ts), as words.
  const LABEL: Record<string, [string, string]> = {
    ideasCreated: ["idea", "ideas"], drafted: ["article drafted", "articles drafted"], postsGenerated: ["social post written", "social posts written"],
    variantPosts: ["social variant", "social variants"], imagesGenerated: ["image", "images"], seoOptimized: ["SEO pass", "SEO passes"],
    autoAdvanced: ["article moved on", "articles moved on"], imagesAutoApproved: ["image approved", "images approved"],
    citationsAutoVerified: ["citation sourced", "citations sourced"], findingsAutoApplied: ["fix applied", "fixes applied"],
    autoQueued: ["post queued", "posts queued"], published: ["article published", "articles published"],
    videosPackaged: ["video planned", "videos planned"], videosRendered: ["video rendered", "videos rendered"],
  };
  const parts = Object.entries(LABEL).flatMap(([k, [one, many]]) => { const n = Number(m[k]); return n > 0 ? [`${n} ${n === 1 ? one : many}`] : []; });
  const extra = [m.skipped && `skipped: ${String(m.skipped)}`, m.budgetReached && "daily AI budget reached", m.needsKey && "no AI key of its own", Array.isArray(m.failedSteps) && m.failedSteps.length && `${m.failedSteps.length} step${m.failedSteps.length === 1 ? "" : "s"} failed`].filter(Boolean);
  return [...parts, ...extra].join(", ") || "ran, nothing to do";
}
