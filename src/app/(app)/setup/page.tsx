import { languageName } from "@/lib/writing-language";
import { houseRules } from "@/lib/house-rules";
import { groupsHeld, settingsShares } from "@/lib/settings-shares";
import type { SettingsGroupId } from "@/lib/settings-groups";
import Link from "next/link";
import { Fragment } from "react";
import { OctagonPause, Play } from "lucide-react";
import { requireMembership, canAdmin, isPlatformOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { canFollow, roleNeededFor } from "@/lib/role-links";
import { STAGES, stageEntries } from "@/lib/stages";
import { setupOverview } from "@/lib/setup-status";
import { studioState } from "@/lib/studio";
import { getModes, isPauseSwitchOn, type GovernedFunction } from "@/lib/governance";
import { autonomyPreview } from "@/lib/autonomy";
import { getSetting } from "@/lib/settings";
import { notificationSender } from "@/lib/unipile/accounts";
import { BUDGET_KEY, parseBudget } from "@/lib/ai-spend";
import { monthStartUtc } from "@/lib/soft-limits";
import { monthSpend, videoPrices, perSecondUsd } from "@/lib/video-spend";
import { VIDEO_MODEL } from "@/lib/video";
import { formatShortDay } from "@/lib/zoned-dates";
import { requestNow } from "@/lib/request-time";
import {
  SETTINGS, SETTING_GROUPS, attentionItems, changedNotice, noticeDetail, readSettingsAddress, resolveOptions, settingDef, settingsSummary, valueLabel,
  type SettingAction, type SettingDef,
} from "@/lib/settings-list";
import { SettingsList, type SettingEdit, type SettingRow } from "@/components/SettingsList";
import { SubmitButton } from "@/components/SubmitButton";
import { Banner } from "@/components/SocialPostCard";
import { setBrandCheckAction, setMadeWithAiAction, setRequireApprovalAction, setSocialPerWeekAction } from "@/app/actions/social-workflow";
import { saveWeeklyArticleTargetAction, setFunctionModeAction, toggleFullAutonomyAction, toggleGlobalPauseAction } from "@/app/actions/blog-governance";
import { savePostingTimeZoneAction } from "@/app/actions/social-slots";
import { saveVideoBudgetAction } from "@/app/actions/ai-spend";
import { renameWorkspaceAction } from "@/app/actions/admin";
import { setStudioEnabledAction } from "@/app/actions/setup";
import { PUBLISH_HOURS_KEY, hoursChoice } from "@/lib/publish-hours";
import { leadLine } from "@/lib/social/lead-to";
import { leadTo } from "@/lib/social/lead-to-data";
import { MADE_WITH_AI_KEY, readMadeWithAi } from "@/lib/social/platform-options";
import { BRAND_CHECK_KEY, brandCheckOn, rulesFrom } from "@/lib/social/brand-check";

// Settings is one list (2026-12-06, the "Settings" mock-up, the owner's "Build Settings"): every
// setting in five groups, each row with its value now. A small one changes in place through the
// action that owns it; a larger one stays a page, opened from its row. lib/settings-list.ts holds
// the rows and the rules; this page reads the values and who may do what. The stage strip above
// still reaches every Settings page by its group.

/** Each in-place row's action — a Record, so a row whose action is missing doesn't compile. */
const ACTIONS: Record<SettingAction, (formData: FormData) => Promise<void>> = {
  approval: setRequireApprovalAction,
  autonomy: toggleFullAutonomyAction,
  mode: setFunctionModeAction,
  weekly: saveWeeklyArticleTargetAction,
  socialWeekly: setSocialPerWeekAction,
  timezone: savePostingTimeZoneAction,
  videoBudget: saveVideoBudgetAction,
  rename: renameWorkspaceAction,
  studio: setStudioEnabledAction,
  madeWithAi: setMadeWithAiAction,
  brandCheck: setBrandCheckAction,
};

const PROVIDER_NAMES: Record<string, string> = { anthropic: "Claude", google: "Gemini", openrouter: "OpenRouter", deepseek: "DeepSeek", openai: "OpenAI", xai: "Grok" };
// The autonomy preview speaks in the engine's names; the list's rows have their own.
const STEP_NAMES: Record<string, string> = { "Idea discovery": "New ideas", "Blog drafting": "Drafts of approved ideas", "Social distribution": "Social posts", Publishing: "Publishing articles" };
const modeWord = (what: string, mode: string) =>
  !(what in STEP_NAMES) ? mode : mode === "manual" ? "Off" : what === "Publishing" ? (mode === "auto" ? "By itself" : "At the time set") : mode === "auto" || mode === "assisted" ? "On" : mode;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const sentence = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The rows that travel with a group of shared settings. */
const HELD_ROWS: Record<string, SettingsGroupId> = { approval: "posts", madeWithAi: "posts", brandCheck: "rules", publishDay: "articles", publishHours: "articles" };

export default async function SettingsHome({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; changed?: string; was?: string; open?: string }> }) {
  const { workspace, membership, user } = await requireMembership();
  const sp = await searchParams;
  const address = readSettingsAddress(sp);
  const role = membership.role;
  const admin = canAdmin(role);
  const operator = isPlatformOperator(user.email);
  const ws = workspace.id;
  const now = new Date(requestNow());
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [o, modes, pauseOn, studio, me, tokens, jobsGaveUp, budgetRaw, tokensUsed, video, prices, sender, weeklyRaw, publishDayRaw, autogenRaw, hoursRaw, madeWithAiRaw, brandCheckRaw, tone, lead, activeTopics] = await Promise.all([
    setupOverview(ws),
    getModes(ws),
    isPauseSwitchOn(ws),
    studioState(ws),
    db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true, totpEnabledAt: true } }),
    db.apiToken.findMany({ where: { workspaceId: ws, revokedAt: null }, select: { lastUsedAt: true, clientId: true } }),
    db.job.count({ where: { workspaceId: ws, state: "failed", updatedAt: { gte: weekAgo } } }),
    getSetting(BUDGET_KEY, ws).catch(() => ""),
    db.usageLog.aggregate({ where: { workspaceId: ws, action: "ai.text", createdAt: { gte: monthStartUtc(now) } }, _sum: { tokens: true } }),
    monthSpend(ws).catch(() => null),
    videoPrices().catch(() => ({}) as Record<string, number>),
    notificationSender(ws).catch(() => null),
    getSetting("autopilot:weekly_articles", ws).catch(() => ""),
    getSetting("autopilot:publish_day", ws).catch(() => ""),
    getSetting("social:autogen", ws).catch(() => ""),
    getSetting(PUBLISH_HOURS_KEY, ws).catch(() => ""),
    getSetting(MADE_WITH_AI_KEY, ws).catch(() => ""),
    getSetting(BRAND_CHECK_KEY, ws).catch(() => ""),
    houseRules(ws),
    leadTo(ws),
    db.topic.findMany({ where: { workspaceId: ws, status: "active" }, select: { id: true } }),
  ]);
  const [held, shares] = await Promise.all([groupsHeld(ws), settingsShares(ws)]);
  // Rows another workspace decides while it shares them with this one (lib/settings-shares.ts): no Change, and whose it is.
  const heldBy = (id: string) => { const g = HELD_ROWS[id]; return g ? held.get(g)?.name : undefined; };
  const preview = admin ? await autonomyPreview(ws).catch(() => null) : null;
  const a = o.autonomy;
  const tz = o.schedule.timeZone;

  // ── What needs someone ─────────────────────────────────────────────────────
  const passwordOnly = !!me?.passwordHash && !me.totpEnabledAt;
  const broken = o.connections.filter((c) => c.required && c.state !== "ok");
  const budget = parseBudget(budgetRaw);
  const used = tokensUsed._sum.tokens ?? 0;
  const budgetPct = budget ? (used / budget) * 100 : null;
  const videoPrice = (prices as Record<string, number>)[VIDEO_MODEL];
  const attention = attentionItems(
    { passwordOnly, connections: broken.map((c) => ({ label: c.label, detail: c.detail })), jobsGaveUp, tokenBudgetPct: budgetPct, videoPriceMissing: studio.show && videoPrice == null },
    { admin, operator },
  );
  const flagged = new Set(attention.map((x) => x.row));

  // ── Each row's stored value and the words it shows ─────────────────────────
  const modeOf = (fn: GovernedFunction) => modes[fn] ?? "manual";
  const stored: Record<string, string> = {
    approval: a.requireApproval ? "true" : "false",
    autonomy: a.on ? "on" : "off",
    ideas: modeOf("ideation"),
    drafts: modeOf("blog_drafting"),
    social: modeOf("social"),
    publishing: modeOf("publishing"),
    perWeekArticles: /^\d+$/.test(weeklyRaw) && Number(weeklyRaw) > 0 ? weeklyRaw : "",
    perWeekSocial: autogenRaw === "true" ? a.weeklySocial : "0",
    publishDay: /^[0-6]$/.test(publishDayRaw) ? publishDayRaw : "",
    publishHours: hoursChoice(hoursRaw, /^[0-6]$/.test(publishDayRaw)),
    madeWithAi: readMadeWithAi(madeWithAiRaw),
    brandCheck: brandCheckOn(brandCheckRaw) ? "on" : "off",
    tz: o.schedule.timeZoneConfigured ? tz : "",
    videoBudget: video?.budget ? String(video.budget) : "",
    name: workspace.name,
    studio: studio.on ? "true" : "false",
  };

  const lastToken = tokens.reduce<Date | null>((m, t) => (t.lastUsedAt && (!m || t.lastUsedAt > m) ? t.lastUsedAt : m), null);
  const llm = o.connections.find((c) => c.key === "llm");
  const analytics = o.connections.find((c) => c.key === "analytics");
  const requiredRows = o.connections.filter((c) => c.required);
  const pageWords: Record<string, { label: string; detail?: string }> = {
    people: {
      label: `${plural(o.members.admins, "admin")}, ${plural(o.members.editors, "editor")}, ${plural(o.members.viewers, "viewer")}`,
      detail: o.invitations ? `${plural(o.invitations, "invitation")} not accepted yet` : undefined,
    },
    signin: {
      label: me?.totpEnabledAt ? "Password and a code" : me?.passwordHash ? "Password only" : "Google sign-in, no password",
      detail: me?.totpEnabledAt ? `A code from your phone since ${formatShortDay(me.totpEnabledAt, tz)}` : undefined,
    },
    roles: { label: `You are ${role === "ADMIN" ? "an admin" : role === "EDITOR" ? "an editor" : "a viewer"}`, detail: "Three roles: admin, editor and viewer" },
    tokens: { label: tokens.length ? `${[plural(tokens.filter((t) => t.clientId).length, "AI app"), plural(tokens.filter((t) => !t.clientId).length, "token")].filter((s) => !s.startsWith("0 ")).join(" and ")}, ${lastToken ? `last used ${formatShortDay(lastToken, tz)}` : "never used"}` : "Nothing connected" },
    leadTo: { label: leadLine(lead, activeTopics.map((t) => t.id)), detail: lead.on ? "On the posts the engine writes" : "A reader who likes a post has nowhere to go" },
    slots: { label: `${plural(o.schedule.slotsPerWeek, "slot")} a week`, detail: o.schedule.nextFree ? `Next free ${o.schedule.nextFree}` : "No free slot ahead" },
    connections: {
      label: `${requiredRows.filter((c) => c.state === "ok").length} of ${requiredRows.length} the daily work needs are working`,
      detail: `${o.connections.filter((c) => c.state === "ok").length} of ${o.connections.length} connected in all${broken.length ? `. Not working: ${broken.map((c) => c.label).join(", ")}` : ""}`,
    },
    aikeys: {
      label: !llm || llm.state === "missing"
        ? "No writing key"
        : `${llm.detail.split(" — ")[0].split(" · ").map((p) => PROVIDER_NAMES[p] ?? p).join(" and ")}${llm.source ? `, on ${llm.source}` : ""}`,
      detail: llm && llm.state !== "ok" ? sentence(llm.state === "missing" ? "Work falls to a placeholder, and nothing runs unattended." : llm.detail) : undefined,
    },
    usage: {
      label: budgetPct != null ? `${Math.floor(budgetPct)}% of this month's token budget used` : "No monthly token budget",
      detail: `${used.toLocaleString("en-GB")} tokens used this month`,
    },
    language: { label: languageName(workspace.defaultLanguage) },
    shared: {
      label: shares.given.length || shares.taken.length ? [shares.taken.length && `Uses ${plural(shares.taken.length, "group")} from another workspace`, shares.given.length && `Shares ${plural(shares.given.length, "group")} with another workspace`].filter(Boolean).join(". ") : "Nothing shared",
    },
    email: { label: sender ? `Sent from ${sender.name ?? "a connected mailbox"}${sender.platform ? ", the platform's mailbox" : ""}` : "Not sent: no mailbox is connected" },
    analytics: { label: analytics ? sentence(analytics.detail) : "Not connected" },
    jobs: { label: jobsGaveUp ? `${plural(jobsGaveUp, "job")} gave up in the last 7 days` : "None gave up in the last 7 days" },
  };

  // ── Rows ───────────────────────────────────────────────────────────────────
  const hintFor = (id: string): string | undefined => {
    if (id === "perWeekSocial" && modeOf("social") === "manual") return "Social posts is Off above, so the engine writes none until it is On.";
    if (id === "publishDay" && modeOf("publishing") !== "auto") return "Publishing articles is not By itself, so the day has no effect until it is.";
    if (id === "brandCheck" && brandCheckOn(brandCheckRaw)) {
      const n = rulesFrom(tone).length;
      return n ? `${plural(n, "rule")} written on Tone & motifs.` : "No rules are written yet, so nothing is checked. Write them on Tone & motifs, under Tone guardrails.";
    }
    if (id === "publishHours" && modeOf("publishing") !== "auto") return "Publishing articles is not By itself, so the hours have no effect until it is.";
    if (["ideas", "drafts", "social", "publishing"].includes(id) && a.on) return "Full autonomy is On. When it is turned off, this step goes back to what it was before.";
    if (id === "autonomy" && !a.on && a.requireApproval) return "Social post approval still holds: posts wait for an admin while it says so.";
    return undefined;
  };

  const editFor = (def: SettingDef): SettingEdit | null => {
    if (!def.form || heldBy(def.id) || (def.who === "admin" && !admin)) return null;
    if (def.id === "studio" && studio.channels === 0) return null;
    const value = stored[def.id] ?? "";
    return {
      action: def.form.action,
      field: def.form.field,
      hidden: def.form.hidden ?? {},
      options: def.kind === "choice" ? resolveOptions(def, value) : undefined,
      effect: def.effect,
      unit: def.unit?.many,
      min: def.min,
      max: def.max,
      maxLength: def.maxLength,
      blank: def.blank,
      placeholder: def.id === "tz" ? "For example Europe/London" : undefined,
      confirm: def.id === "autonomy" ? { when: "on", name: "confirm", word: "AUTONOMOUS" } : undefined,
      preview: def.id === "autonomy" && preview ? { title: preview.on ? "Switching it off puts back:" : "Turning it on changes:", lines: preview.changes.map((c) => `${STEP_NAMES[c.what] ?? c.what}: ${modeWord(c.what, c.from)} → ${modeWord(c.what, c.to)}`) } : undefined,
      hint: hintFor(def.id),
    };
  };

  const rows: SettingRow[] = SETTINGS.map((def) => {
    const words = pageWords[def.id];
    const value = stored[def.id] ?? "";
    const open = canFollow(def.href, role);
    let label = words?.label ?? valueLabel(def, value);
    let detail = words?.detail;
    if (def.id === "tz" && !o.schedule.timeZoneConfigured) label = "UTC, because no time zone is set";
    if (def.id === "videoBudget") {
      detail = `${plural(video?.seconds ?? 0, "second")} used this month. ${videoPrice != null ? `${perSecondUsd(videoPrice)} a second, the operator's price` : "No price a second yet; the operator sets it"}.`;
    }
    if (def.id === "studio" && studio.channels === 0) label = "Hidden: no YouTube channel yet";
    const from = heldBy(def.id);
    if (from) detail = `Set in ${from}, which shares it with this workspace.`;
    // Changing it here changes it there too.
    const users = shares.given.filter((s) => s.group === HELD_ROWS[def.id] && !s.otherDeleted).map((s) => s.other);
    if (users.length) detail = [detail, `Also used by ${users.join(", ")}.`].filter(Boolean).join(" ");
    const edit = editFor(def);
    return {
      id: def.id,
      group: def.group,
      kind: def.kind,
      name: def.name,
      note: def.note,
      words: def.words ?? "",
      value,
      label,
      detail,
      flag: flagged.has(def.id),
      changed: address.changed === def.id,
      href: def.kind === "page" && open ? def.href : null,
      more: def.more && open ? { text: def.more, href: def.href } : null,
      closed: def.kind === "page" && !open ? (roleNeededFor(def.href) === "ADMIN" ? "An admin opens this page." : "An editor or admin opens this page.")
        : from ? `Change it in ${from}.`
        : def.id === "studio" && studio.channels === 0 && admin ? "Add a YouTube channel under Channels first."
        : undefined,
      edit,
    };
  });

  // ── The notice after a change, with its Undo ───────────────────────────────
  const changedDef = address.changed ? settingDef(address.changed) : undefined;
  const changedRow = changedDef ? rows.find((r) => r.id === changedDef.id) : undefined;
  const was = address.was;
  const undoable = !!(admin && changedDef?.form && changedRow && was != null && was !== changedRow.value
    && !(changedDef.id === "autonomy" && was === "on") && !(changedDef.id === "tz" && was === ""));
  const notice = changedDef && changedRow && sp.ok ? (
    <div role="status" className="rounded-xl border px-4 py-2.5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ background: "var(--green-soft)", color: "var(--green-on)", borderColor: "var(--green-on)" }} data-settings-notice>
      <span className="flex-1 basis-60 min-w-0">
        <b className="block text-sm">{changedNotice(changedDef.name, changedRow.label)}</b>
        {noticeDetail(sp.ok, changedRow.label) && <span className="block text-xs">{sp.ok}</span>}
        {changedDef.id === "autonomy" && was === "on" && <span className="block text-xs">Turning it back on asks for the word AUTONOMOUS, under Change.</span>}
      </span>
      {undoable && changedDef.form && (
        <form action={ACTIONS[changedDef.form.action]}>
          <input type="hidden" name="back" value="/setup" />
          <input type="hidden" name="row" value={changedDef.id} />
          <input type="hidden" name="was" value={changedRow.value} />
          {Object.entries(changedDef.form.hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="hidden" name={changedDef.form.field} value={was ?? ""} />
          <SubmitButton className="btn sm" pendingText="Undoing…">Undo</SubmitButton>
        </form>
      )}
    </div>
  ) : null;

  const banners = (
    <Fragment key="banners">
      {/* The pause and a hold have their own line under the header on every page (layout.tsx). */}
      {notice}
      {sp.ok && !notice && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}
    </Fragment>
  );

  const pause = admin ? (
    <form key="pause" action={toggleGlobalPauseAction}>
      <input type="hidden" name="intent" value={pauseOn ? "resume" : "pause"} />
      <input type="hidden" name="back" value="/setup" />
      {pauseOn ? (
        <SubmitButton className="btn primary min-h-11 inline-flex items-center gap-1.5" pendingText="Resuming…"><Play className="w-4 h-4" aria-hidden /> Resume everything</SubmitButton>
      ) : (
        <SubmitButton className="btn min-h-11 inline-flex items-center gap-1.5 !border-[var(--rose-on)] !text-[var(--rose-on)]" pendingText="Pausing…"><OctagonPause className="w-4 h-4" aria-hidden /> Pause everything</SubmitButton>
      )}
    </form>
  ) : null;

  const attentionBlock = attention.length ? (
    <section key="attention" aria-label="Needs attention" className="rounded-xl border p-4 mb-3 flex flex-col gap-1.5" style={{ background: "var(--amber-soft)", borderColor: "var(--amber-on)" }} data-settings-attention>
      <h2 className="font-mono text-base font-bold m-0 mb-0.5" style={{ color: "var(--amber-on)" }}>Needs attention</h2>
      {attention.map((x) => (
        <div key={x.row} className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--line)]" data-attention={x.row}>
          <span className="flex-1 basis-80 min-w-0 flex flex-col">
            <span className="text-sm font-bold">{x.title}</span>
            <span className="text-xs">{x.why}</span>
          </span>
          {canFollow(x.href, role) && <Link href={x.href} className="btn sm">{x.label}</Link>}
        </div>
      ))}
    </section>
  ) : null;

  // Every page of the strip, grouped as on it — what finds a page besides the strip and Ctrl+K (INVARIANTS, "grouped strips").
  const pages = stageEntries(
    STAGES["/setup"].tabs({ channelId: null, studio: false, admin, operator }).filter((t) => canFollow(t.href, role)),
    "/setup",
  );

  return (
    <>
    <SettingsList
      key={`${address.changed ?? ""}|${sp.ok ?? ""}|${sp.err ?? ""}`}
      groups={SETTING_GROUPS}
      rows={rows}
      actions={admin ? ACTIONS : {}}
      summary={settingsSummary(rows.length, attention.length, workspace.name)}
      initialOpen={admin ? address.open : null}
      openError={admin && address.open ? sp.err ?? null : null}
      pause={pause}
      banners={banners}
      attention={attentionBlock}
      footnote={`${admin ? "An editor or a viewer sees the same list with no Change buttons." : "You can read these; an admin changes them."}${operator ? " Operator pages are on their own tab." : ""}`}
    />
    <section className="card mt-3" data-settings-index>
      <h2 className="font-mono text-sm font-bold mb-0.5">Every Settings page</h2>
      <p className="text-2xs text-[var(--mute)] mb-3">Grouped as on the strip above. Ctrl+K finds any of them by name.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
        {pages.map((g) => (
          <div key={g.key} data-settings-group={g.tabs[0].group ?? g.label}>
            <div className="font-mono text-micro font-bold uppercase tracking-wider text-[var(--mute)] mb-1">{g.tabs[0].group ?? g.label}</div>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {g.tabs.map((t) => (
                <li key={t.href}><Link href={t.href} className="underline">{t.label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
    </>
  );
}
