import Link from "next/link";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { isGloballyPaused } from "@/lib/governance";
import { socialQueuePause } from "@/lib/social/queue-pause";
import { formatInZone, getPostingTimeZone, getQueue } from "@/lib/social/slots";
import { evergreenState, parseVariants } from "@/lib/social/evergreen-rules";
import { compact, resultsForPosts } from "@/lib/social/post-results";
import { saveEvergreenSettingsAction, setEvergreenAction } from "@/app/actions/social";
import { SubmitButton } from "@/components/SubmitButton";
import { Banner } from "@/components/SocialPostCard";
import { EmptyState } from "@/components/EmptyState";
import {
  EVERGREEN_CHIPS, chipOf, readEvergreenState, evergreenHref, evergreenCounts, pickOpen, slotWait, evergreenStateLabel, evergreenControls,
} from "@/lib/social/more-tabs-view";

// Social posts → Evergreen (E-SOC-15): every post set to recycle, where each one stands (the recycler's own rule —
// lib/social/evergreen-rules.ts), what it and its copies have earned, and its controls: how often, until when, how
// many times, and the texts its copies take turns with. Since 2026-12-11 (the owner's "Social posts' last four", after
// the mock-up on the third canvas) ONE screen: chips by state, the list, and the post pressed opened beside it with
// its settings and ONE filled Save. When due posts can't go out (no free slot in the recycler's 7 days, no slots,
// posting paused) the page says so. The view is the address (`only`, `open` — lib/social/more-tabs-view.ts).

const DAY_MS = 86_400_000;
const FILL_HORIZON_DAYS = 7; // lib/social/evergreen.ts fills free slots in the next 7 days only.
const field = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs min-h-9";

export default async function EvergreenLibrary({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; only?: string; open?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const controls = evergreenControls(canEdit(membership.role));
  const sp = await searchParams;
  const view = readEvergreenState(sp);
  const [tz, fill, sources] = await Promise.all([
    getPostingTimeZone(workspace.id),
    getSetting("social:evergreen_fill", workspace.id).catch(() => "").then((v) => v === "true"),
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, evergreen: true, recycledFromId: null },
      orderBy: [{ lastRecycledAt: { sort: "asc", nulls: "first" } }, { publishedAt: "asc" }],
      select: {
        id: true, text: true, status: true, evergreen: true, recycleEveryDays: true, recycleUntil: true, maxRecycles: true,
        timesRecycled: true, lastRecycledAt: true, publishedAt: true, createdAt: true, recycleVariants: true, category: true,
      },
    }),
  ]);
  const ids = sources.map((s) => s.id);
  const copies = ids.length
    ? await db.socialPost.findMany({ where: { workspaceId: workspace.id, recycledFromId: { in: ids } }, select: { id: true, recycledFromId: true, status: true } })
    : [];
  const inFlight = new Set(copies.filter((c) => ["draft", "scheduled", "publishing"].includes(c.status)).map((c) => c.recycledFromId!));
  // Results across the source and every copy that went out.
  const results = await resultsForPosts([...ids, ...copies.map((c) => c.id)]);
  const earned = (id: string) => {
    const rs = [id, ...copies.filter((c) => c.recycledFromId === id).map((c) => c.id)].map((x) => results.get(x)).filter((r) => r != null);
    const sum = (pick: (r: (typeof rs)[number]) => number | null) => {
      const v = rs.map(pick).filter((n): n is number => n != null);
      return v.length ? v.reduce((a, b) => a + b, 0) : null;
    };
    return rs.length ? { impressions: sum((r) => r.impressions), engagement: sum((r) => r.engagement), sends: rs.length } : null;
  };
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const fmt = (d: Date) => formatInZone(d, tz);

  const rows = sources.map((s) => ({ s, state: evergreenState(s, inFlight.has(s.id)) }));
  const counts = evergreenCounts(rows.map((r) => r.state.kind));
  // Why due posts wait, when they do: the recycler's own conditions (lib/social/evergreen.ts), read only when it matters.
  const wait = fill && counts.due > 0 ? await whyDueWait(workspace.id, counts.due) : null;
  const shown = rows.filter((r) => view.only === "all" || chipOf(r.state.kind) === view.only);
  const open = pickOpen(shown.map((r) => ({ id: r.s.id, r })), view.open)?.r ?? null;
  const back = evergreenHref({ only: view.only, open: open?.s.id ?? null });
  const chip = (state: (typeof rows)[number]["state"]) => evergreenStateLabel(state, fmt, wait != null);

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Evergreen</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {sources.length ? `${sources.length} post${sources.length === 1 ? "" : "s"} set to recycle into free queue slots.` : "No post is set to recycle."}
            {fill ? " Evergreen fill is on." : ""}
          </p>
        </div>
        {controls.length > 0 && sources.length > 0 && <Link href="/social/sent" className="btn sm whitespace-nowrap">Make another post evergreen</Link>}
      </div>
      {sp.ok && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}
      {!fill && (
        <p className="text-xs mb-3 px-3 py-2 rounded-lg m-0" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-evergreen-fill="off">
          Evergreen fill is off, so nothing here recycles yet. <Link href="/setup/automation" className="underline">Turn it on in Settings → Automation</Link>.
        </p>
      )}
      {wait && (
        <p className="text-xs mb-3 px-3 py-2 rounded-lg m-0 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} role="status" data-evergreen-wait>
          <span className="flex-[1_1_24rem]"><b>{wait}</b> At most five copies go out a sweep, one copy in flight per post.</span>
          <Link href="/setup/schedule" className="underline font-semibold">Posting slots</Link>
        </p>
      )}
      {fill && !wait && sources.length > 0 && (
        <p className="text-2xs text-[var(--mute)] mb-3 m-0" data-evergreen-fill="on">
          When a post&apos;s cooldown is over, a copy goes into a free slot in the next week — at most five a sweep, one copy in flight per post.
        </p>
      )}

      {sources.length === 0 ? (
        <EmptyState
          variant="inline"
          line="Nothing is evergreen yet."
          note="Tick Evergreen when composing a post, or press the recycle button on a post in Sent."
          action={{ label: "Open Sent", href: "/social/sent" }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-evergreen-chips>
            {EVERGREEN_CHIPS.map(([k, label]) => (
              <Link key={k} href={evergreenHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-start gap-4">
            <section className="card !py-1.5 flex-[1_1_30rem] min-w-0" aria-label="Posts set to recycle" data-evergreen-list>
              {shown.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0 py-2">None here. <Link href={evergreenHref({ only: "all" })} className="underline">Show all {sources.length}</Link>.</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {shown.map(({ s, state }) => {
                    const on = open?.s.id === s.id;
                    const c = chip(state);
                    const e = earned(s.id);
                    return (
                      <li key={s.id} className="border-t border-[var(--line)] first:border-t-0" data-evergreen-source={s.id} data-evergreen-state={state.kind}>
                        <Link href={evergreenHref({ only: view.only, open: s.id })} scroll={false} aria-current={on ? "true" : undefined}
                          className="flex flex-col gap-1 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]" style={on ? { background: "var(--accent-soft)" } : undefined}>
                          <span className="text-sm leading-snug line-clamp-2">{s.text || <span className="text-[var(--mute)]">(no text)</span>}</span>
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <StateTag label={c.label} hue={c.hue} />
                            <span className="text-2xs text-[var(--mute)]">
                              every {s.recycleEveryDays} days · recycled {s.timesRecycled}{s.maxRecycles != null ? ` of ${s.maxRecycles}` : ""}×
                              {e ? ` · ${compact(e.impressions)} impressions, ${compact(e.engagement)} engagements` : ""}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {open && openPost(open)}
          </div>
        </>
      )}
    </div>
  );

  function openPost(row: (typeof rows)[number]) {
    const { s, state } = row;
    const variants = parseVariants(s.recycleVariants);
    const e = earned(s.id);
    const c = chip(state);
    return (
      <section className="card flex-[1_1_26rem] min-w-0 flex flex-col gap-3 md:sticky md:under-strip" aria-label="The post opened" data-evergreen-open={s.id}>
        <p className="m-0 text-sm whitespace-pre-wrap">{s.text || <span className="text-[var(--mute)]">(no text)</span>}</p>
        <div className="flex flex-wrap items-center gap-2">
          <StateTag label={c.label} hue={c.hue} />
          <span className="text-xs" data-evergreen-earned>
            {e ? <>Across {e.sends} send{e.sends === 1 ? "" : "s"}: <b>{compact(e.impressions)}</b> impressions · <b>{compact(e.engagement)}</b> engagements</> : <span className="text-[var(--mute)]">No results measured yet.</span>}
          </span>
        </div>
        <p className="m-0 text-2xs text-[var(--mute)]">
          Recycled {s.timesRecycled}{s.maxRecycles != null ? ` of ${s.maxRecycles}` : ""}×
          {s.recycleUntil ? ` · until ${fmt(s.recycleUntil)}` : ""}
          {s.lastRecycledAt ? ` · last copy ${fmt(s.lastRecycledAt)}` : ""}
          {variants.length ? ` · ${variants.length} wording${variants.length === 1 ? "" : "s"}` : ""}
          {s.category ? ` · ${s.category}` : ""}
        </p>
        {controls.includes("settings") && (
          <form data-keep={`evergreen:${s.id}`} key={s.id} action={saveEvergreenSettingsAction} className="flex flex-col gap-3 border-t border-[var(--line)] pt-3" data-evergreen-settings>
            <input type="hidden" name="id" value={s.id} />
            <input type="hidden" name="back" value={back} />
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs"><span className="block text-2xs font-semibold text-[var(--mute)] mb-1">Every (days)</span><input type="number" name="recycleEveryDays" min={1} max={365} defaultValue={s.recycleEveryDays} className={`${field} w-20`} /></label>
              <label className="text-xs"><span className="block text-2xs font-semibold text-[var(--mute)] mb-1">Until</span><input type="date" name="recycleUntil" defaultValue={s.recycleUntil ? day(s.recycleUntil) : ""} className={field} /></label>
              <label className="text-xs"><span className="block text-2xs font-semibold text-[var(--mute)] mb-1">At most (times)</span><input type="number" name="maxRecycles" min={1} max={1000} defaultValue={s.maxRecycles ?? ""} placeholder="no limit" className={`${field} w-24`} /></label>
            </div>
            <label className="text-xs flex flex-col gap-1">
              <span className="text-2xs font-semibold text-[var(--mute)]">Other wordings the copies take turns with, the original included. Separate them with a line holding only <code>---</code>.</span>
              <textarea name="variants" rows={4} defaultValue={variants.join("\n---\n")} placeholder="None yet: every copy uses the text above" className={`${field} w-full font-mono`} />
            </label>
            <div><SubmitButton className="btn primary" pendingText="Saving…">Save</SubmitButton></div>
          </form>
        )}
        {(controls.includes("stop") || controls.includes("open")) && (
          <div className="flex flex-wrap items-center gap-2">
            {controls.includes("stop") && (
              <form action={setEvergreenAction}>
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="on" value="0" />
                <input type="hidden" name="back" value={back} />
                <SubmitButton className="btn sm" pendingText="…" data-evergreen-stop>Stop recycling</SubmitButton>
              </form>
            )}
            <span className="flex-1" />
            {controls.includes("open") && <Link href={`/social/${s.id}`} className="text-xs font-semibold underline text-[var(--accent-on)]">Open the post</Link>}
          </div>
        )}
      </section>
    );
  }
}

/** The recycler's own conditions (lib/social/evergreen.ts), read only when due posts exist and fill is on. */
async function whyDueWait(workspaceId: string, due: number): Promise<string | null> {
  const [queue, socialPaused, allPaused] = await Promise.all([
    getQueue(workspaceId, { limit: 2000 }),
    socialQueuePause(workspaceId),
    isGloballyPaused(workspaceId),
  ]);
  const until = Date.now() + FILL_HORIZON_DAYS * DAY_MS;
  return slotWait({
    fill: true,
    due,
    paused: !!socialPaused || allPaused,
    slotsSet: queue.slots.some((x) => x.enabled),
    free7: queue.free.filter((x) => x.at.getTime() <= until).length,
  });
}

function StateTag({ label, hue }: { label: string; hue: string }) {
  return (
    <span className="tag whitespace-nowrap" style={{ background: `var(--${hue}-soft, var(--zebra))`, color: `var(--${hue}-on, var(--mute))` }} data-state-chip>
      {label}
    </span>
  );
}
