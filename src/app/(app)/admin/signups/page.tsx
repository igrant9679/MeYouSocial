import { redirect } from "next/navigation";

import { requireRole, isPlatformOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { getPublicUrl } from "@/lib/public-url";
import { requestNow } from "@/lib/request-time";
import { formatZonedMoment, formatDay } from "@/lib/zoned-dates";
import { trialPolicy, TRIAL_DEFAULTS, TRIAL_SUGGESTED_DAYS, SIGNUP_KEYS } from "@/lib/trial-policy";
import { TEMPLATE_PARTS, TEMPLATE_PART_LABEL } from "@/lib/workspace-template";
import { holdSentence, trialState, workspaceHold } from "@/lib/workspace-hold";
import { workspacesMissingOwnKey } from "@/lib/own-key";
import { SEARCH_CAP_DEFAULT, SEARCH_CAP_KEY, searchCapOf, searchesByWorkspace } from "@/lib/search-allowance";
import { KIND_WORDS, noticesSince, previewMemberNotices, type NoticeKind } from "@/lib/member-notices";
import { readPlans, PLAN_ACCESS, PLAN_ACCESS_LABEL } from "@/lib/membership/plans";
import { PREVIOUS_SECRET_GRACE_MS, PREVIOUS_SECRET_KEY, ROTATED_AT_KEY, SECRET_KEY, secretFingerprint } from "@/lib/membership/signature";
import {
  saveTrialSettingsAction,
  saveSearchCapAction,
  memberNoticesAction,
  dropPreviousSecretAction,
  savePlanAction,
  removePlanAction,
  reprocessEventAction,
  trialLeverAction,
} from "@/app/actions/signups";
import { SigningSecretForm } from "@/components/SigningSecretForm";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";

// Settings → Sign-ups (2026-11-26, the owner's "sign up a new workspace from the website and from
// within the app"), platform operator only. The two doors a workspace comes through — Publisher's own
// sign-up (a free trial) and a meyousocial.com membership (signed calls to /api/membership/events) —
// their settings, and what came through them. The website's side is docs/WEBSITE-SIGNUP-INTEGRATION.md.

export const dynamic = "force-dynamic";

const OUTCOME_TONE: Record<string, string> = {
  pong: "green", invited: "green", attached: "green", reactivated: "green", linked: "green",
  unchanged: "mute", stale: "mute", lapsed: "amber", ignored: "amber", refused: "rose", failed: "rose",
};

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  const style = tone === "mute" ? { background: "var(--line)", color: "var(--mute)" } : { background: `var(--${tone}-soft)`, color: `var(--${tone}-on)` };
  return <span className="inline-block rounded-full px-2 py-0.5 text-2xs font-semibold" style={style}>{children}</span>;
}

export default async function SignupsPage() {
  const { user } = await requireRole("ADMIN");
  if (!isPlatformOperator(user.email)) redirect("/forbidden?why=operator");
  const zone = user.timeZone ?? "UTC";
  const now = requestNow();
  const origin = await getPublicUrl();
  const endpoint = `${origin}/api/membership/events`;

  const [policy, raw, secret, previous, rotatedAt, plans, workspaces, trialRows, grants, events] = await Promise.all([
    trialPolicy(),
    Promise.all(Object.values(SIGNUP_KEYS).map((k) => getSetting(k))).then((v) => Object.fromEntries(Object.keys(SIGNUP_KEYS).map((k, i) => [k, v[i]]))),
    getSetting(SECRET_KEY),
    getSetting(PREVIOUS_SECRET_KEY),
    getSetting(ROTATED_AT_KEY),
    readPlans(),
    db.workspace.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.workspace.findMany({
      where: { deletedAt: null, OR: [{ trialEndsAt: { not: null } }, { heldAt: { not: null } }, { signupSource: { not: null } }] },
      select: {
        id: true, name: true, createdAt: true, signupSource: true, trialEndsAt: true, heldAt: true, holdReason: true,
        memberships: { where: { role: "ADMIN", status: "active" }, select: { user: { select: { email: true } } }, take: 1, orderBy: { createdAt: "asc" } },
        memberNotices: { where: { result: { not: "before" } }, orderBy: { createdAt: "desc" }, take: 1, select: { kind: true, result: true, createdAt: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    db.membershipGrant.findMany({ orderBy: { updatedAt: "desc" }, take: 60, include: { workspace: { select: { name: true, deletedAt: true } } } }),
    db.membershipEvent.findMany({ orderBy: { receivedAt: "desc" }, take: 50 }),
  ]);
  const graceUntil = previous && rotatedAt ? Date.parse(rotatedAt) + PREVIOUS_SECRET_GRACE_MS : 0;
  const graceOpen = graceUntil > now;
  const wsName = new Map(workspaces.map((w) => [w.id, w.name]));
  const trials = await Promise.all(
    trialRows.map(async (w) => ({
      ...w,
      admin: w.memberships[0]?.user.email ?? null,
      state: w.trialEndsAt ? await trialState(w.id).catch(() => null) : null,
      hold: await workspaceHold(w.id),
    })),
  );
  // Paying members whose AI has stopped for want of a key of their own (lib/own-key.ts).
  const keyless = new Set(await workspacesMissingOwnKey());
  const [searchCapRaw, searches] = await Promise.all([getSetting(SEARCH_CAP_KEY), searchesByWorkspace(trialRows.map((w) => w.id), new Date(now))]);
  const searchCap = searchCapOf(searchCapRaw);
  const [noticesOn, notices] = await Promise.all([noticesSince(), previewMemberNotices(new Date(now))]);
  const dueNow = notices.filter((n) => n.due.length > 0);
  const searchTotal = [...searches.values()].reduce((a, n) => a + n, 0);
  const mapped = new Set(plans.map((p) => p.id));
  const unmapped = [...new Map(events.filter((e) => e.externalPlanId && !mapped.has(e.externalPlanId)).map((e) => [e.externalPlanId!, e])).values()];
  const lastCall = events[0]?.receivedAt ?? null;
  const field = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs";

  return (
    <main className="w-full max-w-4xl">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Sign-ups</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            Two ways a new workspace starts: anyone can begin a <b>free trial</b>{" "}from Publisher&apos;s own sign-up page, and a
            <b> meyousocial.com membership</b> makes one (or keeps a trial going) through signed calls from the website. When a trial
            ends or a membership lapses the workspace is paused, never deleted.
          </p>
        </div>
      </div>

      {/* ── The free trial ── */}
      <section id="trial" className="card mb-4 text-xs flex flex-col gap-3 scroll-mt-20">
        <div>
          <h2 className="text-sm font-semibold m-0">Free trial — Publisher&apos;s sign-up page</h2>
          <p className="m-0 text-[var(--mute)]">
            {policy.days > 0 ? (
              <>Open: anyone can start one at <a className="underline" href={`${origin}/signup`}>{origin}/signup</a> — one per person, three a day per address.</>
            ) : (
              <>Off: sign-up is by invitation only. Enter the days below ({TRIAL_SUGGESTED_DAYS} is the suggested length) to open it.</>
            )}{" "}
            Trials run on the platform&apos;s AI keys, render video only as the named placeholder, and start manual. Blank fields use the default.
          </p>
        </div>
        <form action={saveTrialSettingsAction} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Days (0 = trials off)</span>
            <input name="days" inputMode="numeric" defaultValue={raw.trialDays} placeholder={`${TRIAL_DEFAULTS.days} — off (try ${TRIAL_SUGGESTED_DAYS})`} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">AI tokens per trial</span>
            <input name="tokenCap" inputMode="numeric" defaultValue={raw.tokenCap} placeholder={TRIAL_DEFAULTS.tokenCap.toLocaleString("en-GB")} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Pictures per trial</span>
            <input name="imageCap" inputMode="numeric" defaultValue={raw.imageCap} placeholder={String(TRIAL_DEFAULTS.imageCap)} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Trials running at once (0 = no cap)</span>
            <input name="maxOpen" inputMode="numeric" defaultValue={raw.maxOpen} placeholder={String(TRIAL_DEFAULTS.maxOpen)} className={field} />
          </label>
          <label className="flex flex-col gap-1 col-span-2">
            <span className="text-[var(--mute)]">Where “Become a member” goes</span>
            <input name="membershipUrl" type="url" defaultValue={raw.membershipUrl} placeholder={TRIAL_DEFAULTS.membershipUrl} className={field} />
          </label>
          <label className="flex flex-col gap-1 col-span-2">
            <span className="text-[var(--mute)]">New workspaces start from (trials and members)</span>
            <select name="templateId" defaultValue={raw.templateId} className={field}>
              <option value="">A blank workspace</option>
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <fieldset className="col-span-2 sm:col-span-4 flex flex-wrap gap-3 min-w-0">
            <legend className="text-[var(--mute)] mb-1">Copied from it</legend>
            {TEMPLATE_PARTS.map((p) => (
              <label key={p} className="inline-flex items-center gap-1.5">
                <input type="checkbox" name={`part_${p}`} defaultChecked={policy.templateParts.includes(p)} /> {TEMPLATE_PART_LABEL[p]}
              </label>
            ))}
            <span className="text-[var(--mute)] basis-full">Never copied: keys, connected accounts, the brand kit, people, content or autonomy.</span>
          </fieldset>
          <div className="col-span-2 sm:col-span-4 flex justify-end">
            <SubmitButton className="btn sm primary" pendingText="Saving…">Save the trial settings</SubmitButton>
          </div>
        </form>
        <p className="m-0 text-[var(--mute)]">
          Now: {policy.days} days, {policy.tokenCap > 0 ? `${policy.tokenCap.toLocaleString("en-GB")} tokens` : "no token limit"},{" "}
          {policy.imageCap > 0 ? `${policy.imageCap} pictures` : "no picture limit"}, {policy.maxOpen > 0 ? `at most ${policy.maxOpen} at once` : "no cap on trials at once"}.
          A streamed reply that reports no size counts as 3,000 tokens.
        </p>
      </section>

      {/* ── Web searches on the platform's keys ── */}
      <section id="searches" className="card mb-4 text-xs flex flex-col gap-3 scroll-mt-20" data-search-limit="">
        <div>
          <h2 className="text-sm font-semibold m-0">Web searches on your keys</h2>
          <p className="m-0 text-[var(--mute)]">
            Research, ideas and source checks search the web. A signed-up workspace with no Tavily, Serper or Exa key of its own
            uses yours, up to this many times a month; after that it uses the free search, so nothing stops. A workspace with its own
            key, or one shared with it, has no limit, and neither have your own workspaces.
          </p>
        </div>
        <form action={saveSearchCapAction} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Searches a month, per workspace (0 = none)</span>
            <input name="cap" inputMode="numeric" defaultValue={searchCapRaw} placeholder={String(SEARCH_CAP_DEFAULT)} className={field} />
          </label>
          <SubmitButton className="btn sm" pendingText="Saving…">Save the limit</SubmitButton>
        </form>
        <p className="m-0" data-search-total="">
          This month so far: {searchTotal.toLocaleString("en-GB")} {searchTotal === 1 ? "search" : "searches"}{" "}on your keys. Each workspace&apos;s own count is in the list below.
        </p>
      </section>

      {/* ── Word before a workspace stops ── */}
      <section id="notices" className="card mb-4 text-xs flex flex-col gap-3 scroll-mt-20" data-member-notices={noticesOn ? "on" : "off"}>
        <div>
          <h2 className="text-sm font-semibold m-0">Emails before a workspace stops</h2>
          <p className="m-0 text-[var(--mute)]">
            {noticesOn ? <>On since {formatDay(noticesOn, zone)}.</> : <>Off: nobody is emailed.</>}{" "}
            When on, a signed-up workspace&apos;s admins get one email a few days before the trial ends, one at 80% of its AI allowance and one
            when it is paused. A member who hasn&apos;t joined after three days gets one reminder with their link. Each goes once.
          </p>
        </div>
        {notices.length === 0 ? (
          <p className="m-0" data-notices-none="">Nothing is due now, and nothing is in sight.</p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {notices.map((n) => (
              <li key={n.id} data-notice-for={n.id}>
                <b>{n.name}</b> <span className="text-[var(--mute)] break-all">({n.to.join(", ")})</span>:{" "}
                {n.due.length > 0
                  ? <>{noticesOn ? "going out now" : "would go out now"}: {n.due.map((k) => KIND_WORDS[k]).join(", and ")}.</>
                  : n.next && <>next on {formatDay(n.next.at, zone)}: {KIND_WORDS[n.next.kind]}.</>}
              </li>
            ))}
          </ul>
        )}
        <form action={memberNoticesAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="on" value={noticesOn ? "0" : "1"} />
          <SubmitButton className="btn sm" pendingText="Saving…">{noticesOn ? "Turn the emails off" : "Turn the emails on"}</SubmitButton>
          {!noticesOn && (
            <span className="text-[var(--mute)]">
              {dueNow.length === 0 ? "Nothing goes out straight away." : `${dueNow.length === 1 ? "1 email" : `${dueNow.length} emails`} would go out within about 15 minutes.`}
            </span>
          )}
        </form>
      </section>

      {/* ── The website connection ── */}
      <section id="website" className="card mb-4 text-xs flex flex-col gap-3 scroll-mt-20">
        <div>
          <h2 className="text-sm font-semibold m-0">meyousocial.com — the website&apos;s connection</h2>
          <p className="m-0 text-[var(--mute)]">
            The website tells Publisher when a member&apos;s plan starts and ends, and asks where a member goes now. Give its developer
            the address, the secret and <code className="font-code">docs/WEBSITE-SIGNUP-INTEGRATION.md</code>{" "}from Publisher&apos;s repository.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[var(--mute)]">Address (POST, JSON)</span>
          <div className="flex items-center gap-2">
            <code className="font-code break-all flex-1" data-endpoint>{endpoint}</code>
            <CopyButton text={endpoint} />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[var(--mute)]">Signing secret</span>
          <p className="m-0" data-secret-state={secret ? "set" : "unset"}>
            {secret ? <>Set — fingerprint <b className="font-code">{secretFingerprint(secret)}</b>.</> : <>Not made yet: until it is, every call is refused.</>}
            {graceOpen && <> The previous one ({secretFingerprint(previous)}) still works until {formatZonedMoment(new Date(graceUntil), zone)}.</>}
          </p>
          <SigningSecretForm hasSecret={Boolean(secret)} />
          {graceOpen && (
            <form action={dropPreviousSecretAction}>
              <SubmitButton className="btn sm" pendingText="Stopping…">Stop accepting the previous secret now</SubmitButton>
            </form>
          )}
        </div>
        <p className="m-0 text-[var(--mute)]">
          {lastCall ? <>Last call received {formatZonedMoment(lastCall, zone)}.</> : <>No call received yet — the website&apos;s first test is a <code className="font-code">ping</code>.</>}
        </p>
      </section>

      {/* ── What each membership gives ── */}
      <section id="plans" className="card mb-4 text-xs flex flex-col gap-3 scroll-mt-20">
        <div>
          <h2 className="text-sm font-semibold m-0">What each membership gives in Publisher</h2>
          <p className="m-0 text-[var(--mute)]">
            Keyed by the MemberPress membership id the website sends. A membership not listed gives nothing — its calls show as
            “ignored” below and can be processed again once it&apos;s listed.
          </p>
        </div>
        {plans.length > 0 && (
          <table className="w-full">
            <thead>
              <tr className="text-left text-[var(--mute)]"><th className="py-1">Membership</th><th className="py-1">Gives</th><th /></tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id} className="border-t border-[var(--line)]" data-plan={p.id}>
                  <td className="py-1.5"><b className="font-code">{p.id}</b>{p.label ? ` — ${p.label}` : ""}</td>
                  <td className="py-1.5">
                    {PLAN_ACCESS_LABEL[p.access]}
                    {p.access === "join" && <> — {wsName.get(p.workspaceId ?? "") ?? "a deleted workspace"} as {(p.role ?? "EDITOR").toLowerCase()}</>}
                    {p.access === "workspace" && p.templateId && <> — starting from {wsName.get(p.templateId) ?? "a deleted workspace"}</>}
                  </td>
                  <td className="py-1.5 text-right">
                    <form action={removePlanAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className="btn sm" pendingText="Removing…">Remove</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {unmapped.length > 0 && (
          <p className="m-0" style={{ color: "var(--amber-on)" }} data-unmapped>
            Sent by the website but not listed: {unmapped.map((e) => e.externalPlanId).join(", ")}.
          </p>
        )}
        <form action={savePlanAction} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Membership id</span>
            <input name="id" required maxLength={64} defaultValue={unmapped[0]?.externalPlanId ?? ""} placeholder="7834" className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Name</span>
            <input name="label" maxLength={80} placeholder="Steward" className={field} />
          </label>
          <label className="flex flex-col gap-1 col-span-2">
            <span className="text-[var(--mute)]">Gives</span>
            <select name="access" defaultValue="workspace" className={field}>
              {PLAN_ACCESS.map((a) => <option key={a} value={a}>{PLAN_ACCESS_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Seat in (join) / start from (own)</span>
            <select name="workspaceId" defaultValue="" className={field}>
              <option value="">—</option>
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[var(--mute)]">Seat role (join)</span>
            <select name="role" defaultValue="EDITOR" className={field}>
              <option value="ADMIN">admin</option>
              <option value="EDITOR">editor</option>
              <option value="VIEWER">viewer</option>
            </select>
          </label>
          <div className="col-span-2 sm:col-span-6 flex justify-end">
            <SubmitButton className="btn sm" pendingText="Saving…">Save the membership</SubmitButton>
          </div>
        </form>
      </section>

      {/* ── Trials and held workspaces ── */}
      <section id="trials" className="card mb-4 text-xs flex flex-col gap-2 scroll-mt-20">
        <h2 className="text-sm font-semibold m-0">Workspaces that came through sign-up</h2>
        {trials.length === 0 ? (
          <p className="m-0 text-[var(--mute)]">None yet.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-[var(--mute)]"><th className="py-1">Workspace</th><th className="py-1">Admin</th><th className="py-1">Standing</th><th /></tr>
            </thead>
            <tbody>
              {trials.map((w) => (
                <tr key={w.id} className="border-t border-[var(--line)] align-top" data-signup-workspace={w.id}>
                  <td className="py-1.5">
                    <b>{w.name}</b>
                    <div className="text-[var(--mute)]">{w.signupSource === "website" ? "membership" : w.signupSource === "app" ? "trial sign-up" : "made here"} · {formatDay(w.createdAt, zone)}</div>
                  </td>
                  <td className="py-1.5 break-all">{w.admin ?? <span className="text-[var(--mute)]">not joined yet</span>}</td>
                  <td className="py-1.5">
                    {w.hold ? (
                      <Pill tone="rose">{holdSentence(w.hold.reason)}</Pill>
                    ) : w.state ? (
                      <span>
                        <Pill tone="amber">trial</Pill> {w.state.daysLeft} days left · {w.state.usedPct}% used ({w.state.usage.tokens.toLocaleString("en-GB")} tokens
                        {w.state.usage.uncountedCalls ? ` + ${w.state.usage.uncountedCalls} unsized` : ""}, {w.state.usage.images} pictures)
                      </span>
                    ) : (
                      <Pill tone="green">member workspace</Pill>
                    )}
                    <div className="text-[var(--mute)]" data-searches={searches.get(w.id) ?? 0}>
                      {(searches.get(w.id) ?? 0).toLocaleString("en-GB")} of {searchCap.toLocaleString("en-GB")} searches on your keys this month
                    </div>
                    {w.memberNotices[0] && (
                      <div className="text-[var(--mute)]" data-last-notice={w.memberNotices[0].result}>
                        Emailed {formatDay(w.memberNotices[0].createdAt, zone)}: {KIND_WORDS[w.memberNotices[0].kind as NoticeKind] ?? w.memberNotices[0].kind}
                        {w.memberNotices[0].result === "sent" ? "" : w.memberNotices[0].result === "sending" ? " (not confirmed)" : " (not delivered to everyone: write to them yourself)"}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap">
                    {w.trialEndsAt && (
                      <>
                        <form action={trialLeverAction} className="inline">
                          <input type="hidden" name="workspaceId" value={w.id} />
                          <input type="hidden" name="lever" value="extend" />
                          <SubmitButton className="btn sm" pendingText="…">+7 days</SubmitButton>
                        </form>{" "}
                        <form action={trialLeverAction} className="inline">
                          <input type="hidden" name="workspaceId" value={w.id} />
                          <input type="hidden" name="lever" value="keep" />
                          <SubmitButton className="btn sm" pendingText="…">End the trial terms</SubmitButton>
                        </form>
                      </>
                    )}
                    {w.heldAt && (
                      <form action={trialLeverAction} className="inline">
                        <input type="hidden" name="workspaceId" value={w.id} />
                        <input type="hidden" name="lever" value="lift" />
                        <SubmitButton className="btn sm" pendingText="…">Lift the hold</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* ── Members from the website ── */}
      <section id="members" className="card mb-4 text-xs flex flex-col gap-2 scroll-mt-20">
        <h2 className="text-sm font-semibold m-0">Members from meyousocial.com</h2>
        <p className="m-0 text-[var(--mute)]">
          A paying member&apos;s own workspace runs on its own AI keys, never the platform&apos;s. Until it has one, nothing is written there and
          publishing carries on. To cover a member yourself, share a key with their workspace from Settings → Keys.
        </p>
        {grants.length === 0 ? (
          <p className="m-0 text-[var(--mute)]">None yet.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-[var(--mute)]"><th className="py-1">Member</th><th className="py-1">Membership</th><th className="py-1">Workspace</th><th className="py-1">Standing</th></tr>
            </thead>
            <tbody>
              {grants.map((g) => (
                <tr key={g.id} className="border-t border-[var(--line)]" data-grant={g.id}>
                  <td className="py-1.5 break-all">{g.email}<div className="text-[var(--mute)]">WordPress user {g.externalMemberId}</div></td>
                  <td className="py-1.5">{g.planName ?? g.externalPlanId}<div className="text-[var(--mute)]">{g.access === "join" ? `a seat (${g.role.toLowerCase()})` : "own workspace"}</div></td>
                  <td className="py-1.5">{g.workspace ? `${g.workspace.name}${g.workspace.deletedAt ? " (deleted)" : ""}` : "—"}</td>
                  <td className="py-1.5"><Pill tone={g.status === "active" ? "green" : "amber"}>{g.status === "active" ? "active" : "ended"}</Pill>{g.workspaceId && keyless.has(g.workspaceId) && <>{" "}<Pill tone="amber">no AI key yet</Pill></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* ── The log ── */}
      <section id="events" className="card mb-4 text-xs flex flex-col gap-2 scroll-mt-20">
        <h2 className="text-sm font-semibold m-0">Calls from the website — the last 50</h2>
        {events.length === 0 ? (
          <p className="m-0 text-[var(--mute)]">None yet.</p>
        ) : (
          <table className="w-full">
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t border-[var(--line)] align-top" data-event={e.eventId}>
                  <td className="py-1.5 whitespace-nowrap text-[var(--mute)]">{formatZonedMoment(e.receivedAt, zone)}</td>
                  <td className="py-1.5"><span className="font-code">{e.type}</span>{e.email ? <div className="text-[var(--mute)] break-all">{e.email}{e.externalPlanId ? ` · ${e.externalPlanId}` : ""}</div> : null}</td>
                  <td className="py-1.5"><Pill tone={OUTCOME_TONE[e.outcome ?? ""] ?? "mute"}>{e.outcome ?? "running"}</Pill> {e.detail}</td>
                  <td className="py-1.5 text-right">
                    {(e.outcome === "ignored" || e.outcome === "failed") && (
                      <form action={reprocessEventAction}>
                        <input type="hidden" name="id" value={e.id} />
                        <SubmitButton className="btn sm" pendingText="Processing…">Process again</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
