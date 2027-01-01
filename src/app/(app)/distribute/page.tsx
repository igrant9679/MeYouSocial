import Link from "next/link";
import { AlertTriangle, Check, Plus } from "lucide-react";
import { requireMembership, canAdmin } from "@/lib/acl";
import { canFollow, whoCanFix } from "@/lib/role-links";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { networkFor } from "@/lib/social/networks";
import { getSocialOverview, type AttentionItem } from "@/lib/social/overview";
import { Banner } from "@/components/SocialPostCard";
import { StateChip } from "@/components/StageShell";
import { EmptyState } from "@/components/EmptyState";
import { OVERVIEW_QUEUE_ROWS, overviewSentence, overviewFigures, attentionTag, primaryFix, repliesLine } from "@/lib/social/more-tabs-view";

// Social posts' Overview ("Distribute" until 2026-11-19, the owner's "Name by format"). Since 2026-12-11 (the owner's
// "Social posts' last four", after the mock-up on the third canvas) ONE screen: a one-line head with ONE filled
// button — the first warning this role can act on, else New post —, five figures that link to the list each counts,
// then what needs you and the next five sends on the left, the accounts, what went out and the replies on the right.
// The decisions are pure in lib/social/more-tabs-view.ts (`npm run eval:social-more`). It owns no data.

export default async function DistributeStage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const role = membership.role;
  const admin = canAdmin(role);
  const go = (href: string) => canFollow(href, role);
  const { ok, err } = await searchParams;
  const now = new Date();
  const [tz, scheduled, scheduledTotal, drafts, unread, overview, recent] = await Promise.all([
    getPostingTimeZone(workspace.id),
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, status: "scheduled", scheduledAt: { gte: now } },
      orderBy: { scheduledAt: "asc" },
      take: OVERVIEW_QUEUE_ROWS,
      include: { targets: { select: { provider: true } } },
    }),
    // The list shows the next few; the count is all of them (SOC-27).
    db.socialPost.count({ where: { workspaceId: workspace.id, status: "scheduled", scheduledAt: { gte: now } } }),
    db.socialPost.count({ where: { workspaceId: workspace.id, status: "draft" } }),
    db.socialInboxEvent.findMany({ where: { workspaceId: workspace.id, readAt: null }, select: { kind: true, platform: true, receivedAt: true } }),
    getSocialOverview(workspace.id),
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, status: { in: ["posted", "partial"] } },
      orderBy: { updatedAt: "desc" },
      take: 5,
      include: { targets: { select: { provider: true, status: true } } },
    }),
  ]);
  // Everything Social flags is this stage's own — posts awaiting approval included, since Approvals became a tab
  // here (2026-11-18). They used to be filtered out as Review's, so this page said "nothing here needs you" while
  // posts sat waiting for an admin.
  const attention = overview.attention;
  const warn = attention.filter((a) => a.severity === "warn");
  const info = attention.filter((a) => a.severity === "info");
  const accounts = overview.accounts;
  const fix = primaryFix(attention, go);
  const canWrite = go("/social/compose");
  const figures = overviewFigures({
    scheduled: scheduledTotal,
    drafts,
    unread: unread.length,
    posted30: overview.counts.postedLast30,
    freeSlots: overview.slotsConfigured ? overview.freeSlotsAhead : null,
  });
  const networks = (targets: Array<{ provider: string }>) =>
    [...new Set(targets.map((t) => t.provider))].map((x) => networkFor(x)?.label ?? x).join(" · ");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Social posts</h1>
          <p className="text-xs text-[var(--mute)] m-0" data-overview-sentence>
            {overviewSentence(overview.connectedCount, scheduled[0]?.scheduledAt ? { when: formatInZone(scheduled[0].scheduledAt, tz), tz } : null, scheduledTotal)}
          </p>
        </div>
        {canWrite && (
          <Link href="/social/compose" className={`btn whitespace-nowrap${fix ? "" : " primary"}`} data-new-post>
            <Plus className="w-4 h-4" /> New post
          </Link>
        )}
      </div>
      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      {/* The five figures, each the way into the list it counts — a link only where this role can go (SHL-07). */}
      <ul className="card !p-2 m-0 mb-4 list-none grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1" aria-label="At a glance" data-overview-figures>
        {figures.map((f) => {
          const body = (
            <>
              <span className="font-mono text-2xl font-bold leading-none tabular-nums" style={f.warn ? { color: "var(--amber-on)" } : undefined}>{f.n}</span>
              <span className={`text-xs ${f.warn ? "font-semibold" : "text-[var(--mute)]"}`} style={f.warn ? { color: "var(--amber-on)" } : undefined}>{f.label}</span>
            </>
          );
          return (
            <li key={f.key} data-figure={f.key}>
              {go(f.href)
                ? <Link href={f.href} className="flex flex-col gap-1 min-h-11 px-3 py-2 rounded-lg hover:bg-[var(--zebra)]">{body}</Link>
                : <span className="flex flex-col gap-1 min-h-11 px-3 py-2">{body}</span>}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-[2_1_34rem] min-w-0 flex flex-col gap-4">
          {/* Needs you — this stage's own, approvals included; what is only worth knowing comes after it. */}
          <section className="card" aria-labelledby="needs-you" data-needs-you>
            <div className="flex items-center gap-2 mb-1">
              <h2 id="needs-you" className="font-mono text-base font-bold m-0">Needs you</h2>
              {warn.length > 0 && <span className="tag tabular-nums">{warn.length}</span>}
            </div>
            {attention.length === 0 ? (
              <p className="text-xs m-0 py-2 flex items-center gap-2 font-semibold" style={{ color: "var(--green-on)" }}>
                <Check className="w-4 h-4" aria-hidden /> Nothing here needs you: accounts are fine and no send has failed.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col">
                {warn.map((a) => <Attention key={a.kind} item={a} role={role} primary={a === fix} />)}
                {warn.length === 0 && (
                  <li className="text-xs py-2 flex items-center gap-2 font-semibold" style={{ color: "var(--green-on)" }}>
                    <Check className="w-4 h-4" aria-hidden /> Nothing here needs you.
                  </li>
                )}
                {info.length > 0 && (
                  <li className="pt-3 pb-1 font-mono text-xs font-bold text-[var(--mute)]" data-worth-knowing>Worth knowing</li>
                )}
                {info.map((a) => <Attention key={a.kind} item={a} role={role} primary={false} />)}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="next-sends" data-next-sends>
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <h2 id="next-sends" className="font-mono text-base font-bold m-0">Next in the queue</h2>
              <span className="flex-1" />
              {scheduledTotal > 0 && (
                <Link href="/social/queue" className="text-xs font-semibold underline text-[var(--accent-on)]" data-all-queue>All {scheduledTotal} in Queue</Link>
              )}
            </div>
            {scheduled.length === 0 ? (
              !overview.slotsConfigured
                ? <EmptyState variant="inline" line="Nothing is scheduled, and no posting slots are set — the queue has no times to send at." action={{ label: "Set posting slots", href: "/setup/schedule" }} />
                : drafts > 0
                  ? <EmptyState variant="inline" line={`Nothing is scheduled, though ${drafts} draft${drafts === 1 ? " is" : "s are"} waiting.`} note="A draft only claims a slot when someone queues it, or when queue-on-approval is switched on under Automation." action={go("/social/calendar") ? { label: "Open the calendar", href: "/social/calendar" } : null} />
                  : <EmptyState variant="inline" line="Nothing is scheduled and there are no drafts waiting." action={canWrite ? { label: "Write a post", href: "/social/compose" } : null} />
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col">
                {scheduled.map((p) => {
                  const edit = `/social/${p.id}/edit`;
                  return (
                    <li key={p.id} className="border-t border-[var(--line)] first:border-t-0 py-2.5 flex items-center gap-x-3 gap-y-1 flex-wrap" data-next-send>
                      <span className="basis-36 shrink-0 text-xs font-bold" style={{ color: "var(--blue-on)" }}>{formatInZone(p.scheduledAt!, tz)}</span>
                      <div className="flex-[1_1_16rem] min-w-0">
                        <div className="text-sm leading-snug line-clamp-2">{p.text}</div>
                        <div className="text-2xs text-[var(--mute)]">
                          {networks(p.targets) || "no network chosen"}
                          {p.recycledFromId ? " · evergreen recycle" : ""}
                        </div>
                      </div>
                      <Link href={go(edit) ? edit : `/social/${p.id}`} className="btn sm">Open</Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="flex-[1_1_20rem] min-w-0 flex flex-col gap-4">
          {/* Accounts and their health — coloured by TROUBLE, not by our mirrored
              status: an account can be "connected" and still refusing to publish. */}
          <section className="card" aria-labelledby="accounts" data-accounts>
            <div className="flex items-center gap-2 mb-2">
              <h2 id="accounts" className="font-mono text-base font-bold m-0">Accounts</h2>
              <span className="flex-1" />
              {admin && <Link href="/admin/connections" className="btn sm">Manage</Link>}
            </div>
            {accounts.length === 0 ? (
              <EmptyState variant="inline" line="No social account is connected yet, so there is nowhere for a post to go." note="Use this app's Connect buttons — not Zernio's dashboard, which leaves duplicate accounts behind." // ⚠ /admin/* is wrapped in requireRole("ADMIN"), so this button bounces
              // anyone else to /forbidden. /setup/connections is member-visible and
              // links on to the page that fixes each row.
              action={admin ? { label: "Connect an account", href: "/admin/connections" } : { label: "See what's connected", href: "/setup/connections" }} />
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((a) => {
                    const bad = a.trouble?.severity === "warn";
                    const meh = a.trouble?.severity === "info";
                    const hue = bad ? "var(--rose)" : meh ? "var(--amber)" : a.color;
                    return (
                      <span
                        key={a.id}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border"
                        style={{ borderColor: bad ? "var(--rose)" : "var(--line)", background: bad ? "var(--rose-soft)" : "transparent", color: bad ? "var(--rose-on)" : "var(--slate)" }}
                        title={a.trouble ? `${a.name} — ${a.trouble.reason}.` : `${a.name} · ${a.scheduledAhead} scheduled leg${a.scheduledAhead === 1 ? "" : "s"} in the next 7 days`}
                      >
                        <span className="w-2 h-2 rounded-full" style={{ background: hue }} />
                        {a.label}
                        {bad && <AlertTriangle className="w-3 h-3" />}
                        {!a.trouble && a.scheduledAhead > 0 && <span className="text-micro text-[var(--mute)]">{a.scheduledAhead}</span>}
                      </span>
                    );
                  })}
                </div>
                <p className="text-2xs text-[var(--mute)] m-0 mt-2" data-accounts-line>
                  {overview.brokenCount === 0
                    ? `${accounts.length === 1 ? "It can" : `All ${accounts.length} can`} post. An account that stops taking posts turns red here and shows under Needs you.`
                    : `${overview.brokenCount} of ${accounts.length} can't post right now: hover one for why.`}
                </p>
              </>
            )}
            {!overview.zernioReady && accounts.length === 0 && (
              <p className="text-2xs mt-3 px-2 py-1.5 rounded-lg m-0" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
                This workspace has no Zernio API key of its own, so nothing can publish. <Link href="/setup/connections" className="underline">Connections</Link>.
              </p>
            )}
          </section>

          {recent.length > 0 && (
            <section className="card" aria-labelledby="recent" data-recent>
              <div className="flex items-center gap-2 mb-1">
                <h2 id="recent" className="font-mono text-base font-bold m-0">Recently published</h2>
                <span className="flex-1" />
                <Link href="/social/sent" className="text-xs font-semibold underline text-[var(--accent-on)]">Sent</Link>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col">
                {recent.map((p) => {
                  const failed = p.targets.filter((t) => t.status === "failed").length;
                  return (
                    <li key={p.id} className="border-t border-[var(--line)] first:border-t-0 py-2 flex items-center gap-x-2.5 gap-y-1 flex-wrap">
                      <StateChip label={failed ? `${failed} leg${failed === 1 ? "" : "s"} failed` : "sent"} hue={failed ? "rose" : "green"} />
                      <div className="flex-[1_1_10rem] min-w-0">
                        <div className="text-sm leading-snug truncate">{p.text}</div>
                        <div className="text-2xs text-[var(--mute)]">
                          {networks(p.targets)} · {p.updatedAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: tz })}
                        </div>
                      </div>
                      <Link href={`/social/${p.id}`} className="btn sm">Open</Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="card flex flex-wrap items-center gap-2" aria-labelledby="replies" data-replies>
            <h2 id="replies" className="font-mono text-base font-bold m-0">Replies</h2>
            <p className="flex-[1_1_12rem] text-xs m-0">{unread.length > 0 ? <b>{repliesLine(unread, now)}</b> : repliesLine(unread, now)}</p>
            {go("/social/engage") && <Link href="/social/engage" className="btn sm">Engage</Link>}
          </section>
        </div>
      </div>
    </div>
  );
}

function Attention({ item, role, primary }: { item: AttentionItem; role: Role; primary: boolean }) {
  const tag = attentionTag(item.kind);
  const warn = item.severity === "warn";
  return (
    <li className="border-t border-[var(--line)] first:border-t-0 py-2.5 flex items-center gap-x-3 gap-y-1.5 flex-wrap" data-attention={item.kind}>
      {tag && (
        <span className="tag whitespace-nowrap" style={warn ? { background: "var(--amber-soft)", color: "var(--amber-on)" } : { background: "var(--blue-soft)", color: "var(--blue-on)" }}>{tag}</span>
      )}
      <div className="flex-[1_1_16rem] min-w-0">
        <div className="text-sm font-semibold leading-snug">{item.title}</div>
        <div className="text-xs text-[var(--mute)] mt-0.5">{item.detail}</div>
      </div>
      {/* Reconnecting an account is an admin page — say so to everyone else (SHL-07). */}
      {canFollow(item.href, role)
        ? <Link href={item.href} className={primary ? "btn sm primary" : "btn sm"}>{item.cta}</Link>
        : <span className="text-2xs text-[var(--mute)] max-w-40">{whoCanFix(item.href)}</span>}
    </li>
  );
}
