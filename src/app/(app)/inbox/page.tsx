import type { Asked } from "@/lib/ask-expert";
import { askedFor } from "@/lib/ask-expert-data";
import { Suspense } from "react";
import { stop } from "@/lib/sentence";
import Link from "next/link";
import {
  Sparkles, PenLine, Telescope, MessageCircle, ArrowRight, Bot, TrendingUp,
  AlertTriangle, Info, Check, ChevronRight, CalendarClock, Inbox as InboxIcon,
} from "lucide-react";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { canFollow, whoCanFix } from "@/lib/role-links";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { getInboxData, type InboxData } from "@/lib/inbox";
import {
  behindLists, behindWords, buildQueue, currentKey, inboxHref, inKind, isInboxGroup, isInboxKey, nextKey, waitingOnYou, GROUP_LABEL, INBOX_GROUPS,
  type InboxGroup, type InboxView, type Lane, type QueueItem,
} from "@/lib/inbox-queue";
import { isGloballyPaused } from "@/lib/governance";
import { isFullyAutonomous } from "@/lib/autonomy";
import { InboxEverywhere } from "@/components/InboxEverywhere";
import { inboxEverywhere } from "@/lib/inbox-everywhere-data";
import { everywhereLine } from "@/lib/inbox-everywhere";
import { workspaceBadges } from "@/lib/workspace-badges";
import { getSetting } from "@/lib/settings";
import type { HomeDecision, PipelineStage } from "@/lib/home";
import { autopilotFeed, hasSeriesData, homeStats, postPerformance, weeklySeries } from "@/lib/dashboard-data";
import { AreaChart } from "@/components/charts";
import { networkFor } from "@/lib/social/networks";
import { getPublicUrl } from "@/lib/public-url";
import { InboxItem, InboxWhy, itemStatus, itemTag, itemTitle } from "@/components/InboxItem";
import { InboxKeys } from "@/components/InboxKeys";
import { Tag } from "@/components/IdeaChips";
import { WhatsNew } from "@/components/WhatsNew";
import { FirstDay } from "@/components/FirstDay";
import { NotInUse } from "@/components/NotInUse";
import { firstDayFor } from "@/lib/first-day-data";
import { SAID_BY_LIST, type FirstDayView } from "@/lib/first-day";
import { showFirstDayAction } from "@/app/actions/first-day";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";
import { snoozeInboxItemAction } from "@/app/actions/inbox";
import { formatZonedMoment } from "@/lib/zoned-dates";

/**
 * Inbox — the landing page (One-Loop redesign, step 2; the owner's decision
 * 2026-09-05: "Inbox is the landing page, Home folds in beneath").
 *
 * WORK FIRST since 2026-12-06 (the owner's "Build Inbox" after the mock-up):
 * the page was some ten sections stacked down one scroll. It is two tabs now.
 *
 *   Needs you      — ONE queue of everything waiting on a person, oldest first
 *                    (lib/inbox-queue.ts), with one item open: its decision on
 *                    top as ONE main button whose words follow the item, the
 *                    thing itself under it, and beside it why it waits and the
 *                    category-level conditions (accounts, slots, analytics).
 *   How things are — everything that is only for reading: the pipeline strip,
 *                    coming up, what the engine did, results, launch points and
 *                    channels. Home's content, unchanged, on its own tab.
 *
 * The queue owns no data and no action: the lists are `getInboxData`'s, the
 * buttons are the forms the old cards carried (components/InboxItem.tsx), and
 * what the screen remembers is the address — `at`, `did`, `only`, `view`.
 *
 * Everything actionable renders as a server-action form (no hydration needed).
 * Approving a post is ADMIN-only, as on the Approvals page — the item shows
 * the post to an editor but not the buttons.
 */

type SP = { view?: string; only?: string; at?: string; did?: string };

export default async function InboxPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership, user } = await requireMembership();
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const status = sp.view === "status";
  // Someone in several workspaces gets a third tab: what waits on them in all of them.
  const spaces = user.memberships.filter((m) => m.status === "active");
  const several = spaces.length > 1;
  if (several && sp.view === "all") {
    const all = await inboxEverywhere(user);
    return (
      <div data-inbox-page="all">
        <InboxHead clear={all.total === 0} line={everywhereLine(all)} />
        <InboxTabs on="all" several waiting={all.busy.find((s) => s.id === workspace.id)?.waiting ?? 0} />
        <InboxEverywhere all={all} here={workspace.id} now={new Date().getTime()} />
      </div>
    );
  }

  const [read, paused, firstDays, elsewhere] = await Promise.all([
    getInboxData(workspace.id, { admin, editor, userId: user.id }),
    // ⚠ An empty engine feed is not evidence that autonomy is off. The global
    // pause short-circuits every generation path, so a fully autonomous
    // workspace with the pause on writes no audit rows at all — and telling
    // its owner to "turn on autonomy" names the one dial that is already on.
    isGloballyPaused(workspace.id),
    // What a workspace that just signed up still needs (lib/first-day.ts); null for every other.
    firstDayFor(workspace, { userId: user.id, admin }).catch(() => null),
    // What waits in their other workspaces: the menu's own counts (kept 30 s, so the shell and this page read them once).
    several
      ? workspaceBadges(user, spaces.filter((m) => m.workspaceId !== workspace.id))
          .then((b) => [...b.values()].reduce((n, x) => n + x.needsYou, 0), () => 0)
      : 0,
  ]);
  // While the list shows, it says what it covers and the conditions beside the queue leave it out.
  const setUp = firstDays && !firstDays.hidden ? firstDays : null;
  const inbox = setUp ? { ...read, conditions: read.conditions.filter((d) => !SAID_BY_LIST.has(d.kind)) } : read;
  const warn = inbox.conditions.filter((d) => d.severity === "warn");
  // A warning this person can't act on (an admin page) still shows, with who
  // can fix it — but it doesn't make the page say something needs YOU (SHL-07).
  const yourWarn = warn.filter((d) => canFollow(d.href, membership.role));
  // ONE number on this page: the items of the queue that wait on this person,
  // plus what the lists left out, counted in items too. An article with three
  // questions is one item, so the sentence and the tab are the list plus the
  // foot under it (lib/inbox-queue.ts).
  const queue = buildQueue(inbox, { admin, editor });
  const behind = behindLists(inbox);
  const waiting = waitingOnYou(queue, behind, { admin, editor });
  const nothing = waiting === 0 && yourWarn.length === 0;
  // Listed for this person to read, decided by someone with a higher role.
  const others = queue.filter((i) => i.lane === "others").length;
  // SHL-12: say what's true — "The engine is running" showed while paused.
  const engineLine = paused ? " Everything is paused." : process.env.AUTOPILOT === "off" ? "" : " The engine is running.";

  return (
    <div data-inbox-page={status ? "status" : "queue"}>
      <InboxHead
        clear={nothing}
        line={setUp && nothing
          ? `${workspace.name} is new here. The list below is what to set up first.`
          : nothing && others > 0
          ? `Nothing needs you in ${workspace.name}${stop(workspace.name)} ${others === 1 ? "One thing waits" : `${others} things wait`} on ${editor ? "an admin" : "an editor or an admin"}.`
          : nothing
          ? `Nothing needs you in ${workspace.name}${stop(workspace.name)}${engineLine}${warn.length ? ` ${warn.length === 1 ? "One thing is" : `${warn.length} things are`} for an admin.` : ""}`
          : waiting === 0
            ? `Nothing in the queue needs you in ${workspace.name}; see what also needs attention.`
          : `${waiting} thing${waiting === 1 ? "" : "s"} need${waiting === 1 ? "s" : ""} you in ${workspace.name}${warn.length ? `${stop(workspace.name)} Further down is what else needs attention.` : " — everything else is running."}`}
      />
      <InboxTabs on={status ? "status" : "queue"} waiting={waiting} several={several} />

      {status ? (
        <HowThingsAre inbox={inbox} workspaceId={workspace.id} role={membership.role} editor={editor} paused={paused} userId={user.id} canShowFirstDay={Boolean(firstDays?.hidden)} />
      ) : (
        <NeedsYou
          inbox={inbox} all={queue} left={behind} sp={sp} workspace={workspace} role={membership.role} joinedAt={membership.createdAt}
          userId={user.id} admin={admin} editor={editor} nothing={nothing} warn={warn} firstDays={setUp} elsewhere={elsewhere}
        />
      )}
    </div>
  );
}

/** The heading and its one sentence: a line, not a hero. */
function InboxHead({ clear, line }: { clear: boolean; line: string }) {
  return (
    <div className="flex items-baseline gap-3 mb-2 flex-wrap" data-page-head>
      <h1 className="font-mono text-2xl font-bold m-0 flex items-center gap-2">
        <InboxIcon className="w-5 h-5" style={{ color: clear ? "var(--green-on)" : "var(--amber-on)" }} /> Inbox
      </h1>
      <p className="text-sm text-[var(--mute)] m-0" data-inbox-summary>{line}</p>
    </div>
  );
}

/** One row of tabs: the work here, the work in every workspace (for someone in several), and what is only for reading. */
function InboxTabs({ on, waiting, several }: { on: InboxView; waiting: number; several: boolean }) {
  // The stage strip's size (14 px on 44 px) — the owner's "smaller font than the rest of the page", 2026-12-10.
  const tab = "text-sm font-semibold px-3.5 h-11 border-b-2 -mb-px transition-colors inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--ink)]";
  const lit = { borderColor: "var(--accent)", color: "var(--accent-on)" };
  const dim = { borderColor: "transparent", color: "var(--mute)" };
  const at = (v: InboxView) => ({ "aria-current": on === v ? ("page" as const) : undefined, className: tab, style: on === v ? lit : dim });
  return (
    <nav aria-label="Inbox pages" className="flex items-center gap-1 flex-wrap border-b border-[var(--line)] mb-4" data-inbox-tabs>
      <Link href={inboxHref()} {...at("queue")}>
        Needs you
        {waiting > 0 && (
          <span className="font-mono text-micro font-bold px-1.5 py-px rounded-full leading-4 tabular-nums" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} title={`${waiting} waiting on you`} data-inbox-waiting={waiting}>
            {waiting}
          </span>
        )}
      </Link>
      {several && <Link href={inboxHref({ view: "all" })} prefetch={false} {...at("all")}>All workspaces</Link>}
      <Link href={inboxHref({ view: "status" })} {...at("status")}>How things are</Link>
    </nav>
  );
}

// ── Needs you — the queue ────────────────────────────────────────────────────

const LANE_HEAD: Record<Lane, (editor: boolean) => string> = {
  you: () => "Waiting on you, oldest first",
  others: (editor) => (editor ? "Waiting on an admin" : "Waiting on an editor or an admin"),
  engine: () => "Moving on by itself",
};

async function NeedsYou({
  inbox, all, left, sp, workspace, role, joinedAt, userId, admin, editor, nothing, warn, firstDays, elsewhere,
}: {
  inbox: InboxData; all: QueueItem[]; left: [InboxGroup, number][]; sp: SP; workspace: { id: string; name: string }; role: Role; joinedAt: Date;
  userId: string; admin: boolean; editor: boolean; nothing: boolean; warn: HomeDecision[]; firstDays: FirstDayView | null; elsewhere: number;
}) {
  const [origin, auditOpen, hasMailbox, autoqueue, askedMap] = await Promise.all([
    getPublicUrl(),
    // Same count the strip badges (lib/stage-counts.ts) — kept in step so the
    // Inbox link and the Articles → Audit badge never disagree.
    db.contentAuditItem.count({ where: { workspaceId: workspace.id, status: "open", recommendation: { not: "keep" } } }),
    db.unipileAccount.count({ where: { workspaceId: workspace.id, status: "connected" } }).then((n) => n > 0, () => false),
    // Queue-on-approval, read as lib/social/review.ts reads it: what Approve will do to a post with no time of its own.
    getSetting("social:autoqueue", workspace.id).then((v) => v === "true", () => false),
    askedFor(workspace.id, [...new Set(inbox.questions.map((q) => q.postId))]),
  ]);
  const asked = (i: QueueItem) => askedMap.get(i.key.replace(/^article:/, "")) ?? null;
  const { timeZone } = inbox.home.social;
  const info = inbox.conditions.filter((d) => d.severity === "info");
  // When this page was read: whether a post's asked-for time has passed, and the days Not now offers.
  const now = new Date().getTime();

  const only = isInboxGroup(sp.only) ? sp.only : null;
  const shown = only ? all.filter((i) => inKind(i, only)) : all;
  const keys = shown.map((i) => i.key);
  const did = isInboxKey(sp.did) ? sp.did : null;
  const cur = currentKey(keys, { at: isInboxKey(sp.at) ? sp.at : null, did });
  const idx = cur ? keys.indexOf(cur) : -1;
  const item = idx >= 0 ? shown[idx] : null;
  const href = (o: { at?: string | null; did?: string | null } = {}) => inboxHref({ only, ...o });
  // A press that settles the item moves on and names what it settled; one that leaves it waiting stays.
  const decideBack = cur ? href({ at: nextKey(keys, cur), did: cur }) : href();
  const stayBack = cur ? href({ at: cur }) : href();
  // Just set aside from here: said once, with the way back.
  const setAside = did && did !== cur ? inbox.snoozed.find((z) => z.key === did) ?? null : null;

  const count = (g: InboxGroup) => all.filter((i) => inKind(i, g)).length;
  // The count is the true total; the list is the first few (SHL-05) — say what is behind them.
  const MORE: Partial<Record<InboxGroup, string>> = { posts: "/social/approvals", invitations: "/setup/people", stories: "/brand/stories" };
  const behind = left.filter(([g]) => !only || only === g).map(([g, n]) => [g, n, MORE[g] ?? null] as const);

  const chip = "font-mono text-2xs font-semibold px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5";
  const chipOn = { background: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-on)" };
  const chipOff = { borderColor: "var(--line)", color: "var(--ink)" };

  // One helper nobody has switched on, beside the queue; not while a new workspace still has its first steps to do.
  const unused = firstDays ? null : <Suspense fallback={null}><NotInUse first={stayBack} workspaceId={workspace.id} userId={userId} role={role} /></Suspense>;

  return (
    <>
      <InboxKeys at={cur} />

      {/* A new workspace's first steps come before everything: until they're done there is little else here. */}
      {firstDays && <FirstDay list={firstDays} />}

      {/* What changed in the app since this person last looked (lib/whats-new.ts).
          Renders nothing when there is nothing new; "Got it" hides it for them.
          ONE line here, opening to the card: it is for reading, and the item
          waiting for a decision keeps the first screen. */}
      <WhatsNew userId={userId} role={role} joinedAt={joinedAt} folded />

      {/* ── One line: the kinds, where the queue stands, and what is set aside ── */}
      <div className="flex flex-wrap items-center gap-2 mb-3" data-inbox-bar>
        {all.length > 0 && (
          <>
            <Link href={inboxHref()} className={chip} style={only ? chipOff : chipOn} aria-current={only ? undefined : "true"} data-inbox-chip="all">
              All <span className="tabular-nums text-[var(--mute)]">{all.length}</span>
            </Link>
            {INBOX_GROUPS.filter((g) => count(g) > 0 || only === g).map((g) => (
              <Link key={g} href={inboxHref({ only: g })} className={chip} style={only === g ? chipOn : chipOff} aria-current={only === g ? "true" : undefined} data-inbox-chip={g}>
                {GROUP_LABEL[g]} <span className="tabular-nums text-[var(--mute)]">{count(g)}</span>
              </Link>
            ))}
          </>
        )}
        <span className="flex-1" />
        {item && (
          <>
            <span className="font-mono text-2xs px-2 py-0.5 rounded-full bg-[var(--zebra)] text-[var(--mute)]" data-inbox-count>
              <b className="tabular-nums text-[var(--ink)]">{idx + 1}</b> of <b className="tabular-nums text-[var(--ink)]">{keys.length}</b>
            </span>
            <span className="inline-flex gap-1.5">
              {idx > 0
                ? <Link href={href({ at: keys[idx - 1] })} className="btn sm" data-inbox-key="k">Previous</Link>
                : <span className="btn sm opacity-40" aria-disabled="true">Previous</span>}
              {idx < keys.length - 1
                ? <Link href={href({ at: keys[idx + 1] })} className="btn sm" data-inbox-key="j">Next</Link>
                : <span className="btn sm opacity-40" aria-disabled="true">Next</span>}
            </span>
          </>
        )}
      </div>

      {/* The two surfaces the retired Review stage carried (audit B1.1), what is
          set aside, and the keys — small print under the line, shown only when
          there is something in them. */}
      {((editor && inbox.socialPosts.length > 0) || auditOpen > 0 || inbox.snoozed.length > 0 || item) && (
        <div className="text-2xs text-[var(--mute)] mb-3 flex flex-wrap items-start gap-x-4 gap-y-1" data-inbox-small>
          {editor && inbox.socialPosts.length > 0 && (
            <Link href="/social/approvals" className="underline hover:text-[var(--ink)]">Approve posts together ({inbox.counts.socialPosts})</Link>
          )}
          {auditOpen > 0 && <Link href="/blog/audit" className="underline hover:text-[var(--ink)]">Content audit ({auditOpen})</Link>}
          {/* What this person set aside (E-SHL-03) — out of the list and the counts until it wakes. */}
          {inbox.snoozed.length > 0 && (
            <details className="min-w-0" data-inbox-snoozed={inbox.snoozed.length}>
              <summary className="cursor-pointer underline hover:text-[var(--ink)]">Set aside ({inbox.snoozed.length})</summary>
              <ul className="m-0 p-0 mt-2 list-none flex flex-col gap-1.5">
                {inbox.snoozed.map((z) => (
                  <li key={z.key} className="card !py-2 flex items-center gap-2 flex-wrap text-xs text-[var(--ink)]">
                    <span className="flex-1 min-w-48 break-words">{z.label}</span>
                    <span className="text-micro text-[var(--mute)]">back {formatZonedMoment(z.until, timeZone)}</span>
                    <form action={snoozeInboxItemAction}>
                      <input type="hidden" name="key" value={z.key} />
                      <input type="hidden" name="for" value="wake" />
                      <input type="hidden" name="back" value={inboxHref({ at: z.key })} />
                      <SubmitButton className="btn sm" pendingText="…">Bring it back</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <span className="flex-1" />
          {item && (
            <span className="hidden md:inline-flex flex-wrap items-center gap-1.5" data-inbox-keys>
              Keys:
              {editor && <><Kbd>A</Kbd> the main button{admin && item.kind === "post" ? " (twice for a post)" : admin && item.kind === "website" ? (item.article.handoff?.live || item.article.seen ? " (twice)" : "") : "findings" in item && item.findings.some((f) => f.suggested.some(Boolean)) ? " (twice: answers to read first)" : ""} <Kbd>N</Kbd> not now</>}
              <Kbd>J</Kbd> <Kbd>K</Kbd> next, previous
            </span>
          )}
        </div>
      )}

      {setAside && (
        <div role="status" className="mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-2 bg-[var(--zebra)]" data-inbox-notice="aside">
          <span className="min-w-0 flex-1 break-words">
            <b>Set aside</b> until {formatZonedMoment(setAside.until, timeZone)}: {setAside.label}. It is out of your Inbox and its count until then.
          </span>
          <form action={snoozeInboxItemAction}>
            <input type="hidden" name="key" value={setAside.key} />
            <input type="hidden" name="for" value="wake" />
            <input type="hidden" name="back" value={href({ at: setAside.key })} />
            <SubmitButton className="btn sm" pendingText="…" data-inbox-key="u">Bring it back</SubmitButton>
          </form>
        </div>
      )}

      {/* All clear — said only when the list is empty too: someone who can't decide
          anything still sees what waits on others, and "nothing is waiting" would be false. */}
      {nothing && all.length === 0 && (
        <div className="mb-3">
          <EmptyState
            tone="clear"
            icon={<Check className="w-5 h-5" style={{ color: "var(--green-on)" }} />}
            line="No approvals, questions, claims, images or connections are waiting."
            note={hasMailbox ? "Silence means all clear — if something urgent shows up, the bell rings and the morning digest says so." : "Silence means all clear — if something urgent shows up, the bell rings. (No mailbox is connected, so no digest is emailed.)"}
            action={editor && !firstDays ? { label: "Find something to write", href: "/ideas" } : null}
          />
        </div>
      )}

      {/* Done here, not everywhere: the way to the rest, said only once this list has nothing left to open. */}
      {!item && !only && elsewhere > 0 && (
        <p className="card !py-2 text-sm mb-3 flex flex-wrap items-center gap-2" data-inbox-elsewhere={elsewhere}>
          <span className="flex-1 min-w-48">{elsewhere} thing{elsewhere === 1 ? " needs" : "s need"} you in your other workspaces.</span>
          <Link href={inboxHref({ view: "all" })} className="btn sm">See what waits there</Link>
        </p>
      )}

      {item ? (
        <div className="grid grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_20rem] gap-3 items-start">
          <div className="order-3 lg:order-none lg:row-span-2 xl:row-span-1 min-w-0">
            <Queue items={shown} cur={cur} editor={editor} timeZone={timeZone} asked={asked} hrefFor={(k) => href({ at: k })} behind={behind} />
          </div>
          <div className="order-1 lg:order-none min-w-0">
            {/* ⚠ The key: React kept the boxes from one item to the next, and an address typed for one article stood under another. */}
            <InboxItem
              key={item.key}
              item={item} asked={asked(item)} inbox={inbox} admin={admin} editor={editor} me={editor ? userId : undefined}
              timeZone={timeZone} origin={origin} autoqueue={autoqueue} now={now} decideBack={decideBack} stayBack={stayBack}
            />
          </div>
          <aside aria-label="Around it" className="flex flex-col gap-3 min-w-0 order-2 lg:order-none" data-inbox-aside>
            <InboxWhy item={item} inbox={inbox} timeZone={timeZone} autoqueue={autoqueue} now={now} />
            <Conditions warn={warn} info={info} role={role} />
            <RunningByItself inbox={inbox} />
            {unused}
          </aside>
        </div>
      ) : (
        <>
          {only && all.length > 0 && (
            <p className="text-sm text-[var(--mute)] mb-3" data-inbox-none>
              Nothing of this kind is waiting. <Link href={inboxHref()} className="underline">Show everything</Link>
            </p>
          )}
          {/* Nothing open: the conditions and the one-line state take the room. */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
            <Conditions warn={warn} info={info} role={role} />
            <RunningByItself inbox={inbox} />
            {unused}
          </div>
        </>
      )}
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="font-mono text-micro px-1 py-px rounded border border-[var(--line-2)] bg-[var(--panel)] text-[var(--ink)]">{children}</kbd>;
}

/** The list: who each stretch waits on, then the rows; its own scrolling box from `lg`, so the item stays in sight. */
function Queue({
  items, cur, editor, timeZone, asked, hrefFor, behind,
}: {
  items: QueueItem[]; cur: string | null; asked: (item: QueueItem) => Asked | null; editor: boolean; timeZone: string; hrefFor: (key: string) => string;
  behind: ReadonlyArray<readonly [InboxGroup, number, string | null]>;
}) {
  return (
    <nav aria-label="Waiting" className="card !p-2 flex flex-col gap-1 lg:max-h-[calc((100vh-16rem)/var(--ui-zoom))] lg:overflow-y-auto" data-inbox-queue={items.length}>
      {items.map((i, n) => {
        const on = i.key === cur;
        const tag = itemTag(i);
        return (
          <div key={i.key} className="contents">
            {(n === 0 || items[n - 1].lane !== i.lane) && (
              <h2 className={"font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-1" + (n > 0 ? " mt-3" : "")} data-inbox-lane={i.lane}>
                {LANE_HEAD[i.lane](editor)} · {items.filter((x) => x.lane === i.lane).length}
              </h2>
            )}
            <Link
              href={hrefFor(i.key)}
              prefetch={false}
              aria-current={on ? "true" : undefined}
              data-inbox-row={i.key}
              className="rounded-lg border px-2 py-1.5 flex flex-col gap-1 min-w-0"
              style={on ? { background: "var(--blue-soft)", borderColor: "var(--blue)" } : { borderColor: "var(--line)" }}
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <Tag hue={tag.hue}>{tag.label}</Tag>
                <span className="font-mono text-micro text-[var(--mute)]" data-row-status>{itemStatus(i, timeZone, asked(i))}</span>
              </span>
              <span className="text-xs font-semibold leading-snug break-words">{itemTitle(i)}</span>
            </Link>
          </div>
        );
      })}
      {behind.length > 0 && (
        <p className="text-2xs text-[var(--mute)] m-1" data-inbox-behind>
          Behind these:{" "}
          {behind.map(([g, n, more], k) => (
            <span key={g}>
              {k > 0 && ", "}
              {behindWords(g, n)}
              {more && <> (<Link href={more} className="underline">see all</Link>)</>}
            </span>
          ))}
          . They are listed here as these are dealt with.
        </p>
      )}
    </nav>
  );
}

/**
 * The category-level things Home used to list (accounts, slots, analytics)
 * that are still true. What needs attention is said; what is only worth a
 * look is folded.
 */
function Conditions({ warn, info, role }: { warn: HomeDecision[]; info: HomeDecision[]; role: Role }) {
  if (!warn.length && !info.length) return null;
  return (
    <>
      {warn.length > 0 && (
        <section className="rounded-xl border p-3 flex flex-col gap-2" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-inbox-attention={warn.length}>
          <h2 className="font-mono font-bold text-sm m-0 flex items-center gap-1.5" style={{ color: "var(--amber-on)" }}>
            <AlertTriangle className="w-4 h-4" /> Also needs attention
          </h2>
          {warn.map((d) => <Condition key={`${d.module}-${d.kind}`} item={d} role={role} />)}
        </section>
      )}
      {info.length > 0 && (
        <details className="card !p-3" data-inbox-look={info.length}>
          <summary className="font-mono font-bold text-sm cursor-pointer flex items-center gap-1.5">
            <Info className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Worth a look · {info.length}
          </summary>
          <div className="flex flex-col gap-2 mt-2">
            {info.map((d) => <Condition key={`${d.module}-${d.kind}`} item={d} role={role} />)}
          </div>
        </details>
      )}
    </>
  );
}

function Condition({ item, role }: { item: HomeDecision; role: Role }) {
  return (
    <div className="flex flex-wrap items-start gap-2 text-xs min-w-0">
      <div className="flex-1 min-w-40">
        <div className="font-semibold">{item.title}</div>
        <div className="text-2xs text-[var(--mute)] leading-relaxed">{item.detail}</div>
      </div>
      {canFollow(item.href, role)
        ? <Link href={item.href} className="btn sm shrink-0">{item.cta}</Link>
        : <span className="text-2xs text-[var(--mute)] shrink-0 max-w-40 text-right">{whoCanFix(item.href)}</span>}
    </div>
  );
}

/** One sentence of what is going out without anyone, and the way to the rest. */
function RunningByItself({ inbox }: { inbox: InboxData }) {
  const { nextSend, timeZone, counts } = inbox.home.social;
  return (
    <section className="card !p-3 flex flex-col gap-1.5" data-inbox-running>
      <h2 className="font-mono font-bold text-sm m-0">Running by itself</h2>
      <p className="text-xs m-0 leading-relaxed">
        {nextSend
          ? <>Next send <b className="font-mono">{nextSend.label}</b> ({timeZone}) on {nextSend.providers.map((p) => networkFor(p)?.label ?? p).join(" · ")}.</>
          : "Nothing is scheduled to send."}
        {" "}{counts.scheduled} scheduled · {counts.drafts} social draft{counts.drafts === 1 ? "" : "s"}.
      </p>
      <Link href={inboxHref({ view: "status" })} className="text-xs underline self-start">How things are</Link>
    </section>
  );
}

// ── How things are — Home, on its own tab ────────────────────────────────────

async function HowThingsAre({ inbox, workspaceId, userId, role, editor, paused, canShowFirstDay }: { inbox: InboxData; workspaceId: string; userId: string; role: Role; editor: boolean; paused: boolean; canShowFirstDay: boolean }) {
  const [stats, feed, channels, autonomous] = await Promise.all([
    homeStats(workspaceId),
    autopilotFeed(workspaceId, 6),
    db.channel.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" }, take: 6 }),
    isFullyAutonomous(workspaceId),
  ]);
  const { home } = inbox;
  const { nextSend, timeZone } = home.social;

  return (
    <>
      {canShowFirstDay && (
        <form action={showFirstDayAction} className="mb-3 text-xs text-[var(--mute)] flex items-center gap-2 flex-wrap" data-first-day-hidden>
          You hid the set-up list. <SubmitButton className="btn sm" pendingText="…">Show it again</SubmitButton>
        </form>
      )}

      {/* ── The pipeline strip ──────────────────────────────────────────── */}
      <div className="card mb-6 !p-0 overflow-x-auto">
        <div className="flex items-stretch min-w-[720px]">
          {home.pipeline.map((stage, i) => (
            <PipelineCell key={stage.key} stage={stage} first={i === 0} role={role} />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-6">
        <section className="card">
          <h2 className="font-mono text-sm font-bold mb-2 flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Coming up
          </h2>
          {nextSend ? (
            <p className="text-xs text-[var(--slate)] m-0">
              Next send <b className="font-mono">{nextSend.label}</b> ({timeZone}) on{" "}
              {nextSend.providers.map((p) => networkFor(p)?.label ?? p).join(" · ")}.{" "}
              {editor && <Link href="/social/calendar" className="underline">Calendar</Link>}
            </p>
          ) : (
            <p className="text-xs text-[var(--mute)] m-0">
              Nothing scheduled.
              {/* Both pages are an editor's; a viewer bounced to /forbidden (SHL-07). */}
              {editor && <>{" "}<Link href="/social/compose" className="underline">Compose a post</Link>{" "}
              or <Link href="/social/calendar" className="underline">queue a draft</Link>.</>}
            </p>
          )}
          <p className="text-2xs text-[var(--mute)] mt-2 mb-0">
            {home.social.slotsConfigured
              ? `${home.social.freeSlotsAhead} free slot${home.social.freeSlotsAhead === 1 ? "" : "s"} in the next 7 days`
              : "No posting slots configured yet"}
            {" · "}{home.social.counts.scheduled} scheduled{" · "}{home.social.counts.drafts} social draft{home.social.counts.drafts === 1 ? "" : "s"}
          </p>
        </section>

        <section className="card">
          <h2 className="font-mono text-sm font-bold mb-2 flex items-center gap-1.5">
            <Bot className="w-4 h-4" style={{ color: "var(--violet-on)" }} /> What the engine did
          </h2>
          {feed.length === 0 ? (
            <p className="text-xs text-[var(--mute)] m-0">
              {paused
                ? <>Nothing has run: the global pause is on. <Link href="/setup/automation" className="underline">Resume it</Link>.</>
                : autonomous
                  ? <>Nothing has run yet. The engine is on and idle — it writes no audit row when it finds nothing to do.</>
                  : <>Nothing has run by itself — turn on autonomy under <Link href="/setup/automation" className="underline">Settings → Automation</Link>.</>}
            </p>
          ) : (
            <ul className="m-0 p-0 text-xs">
              {feed.map((e, i) => (
                <li key={i} className="border-t border-[var(--line)] first:border-t-0 py-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-micro text-[var(--mute)] w-20 shrink-0">
                    {e.at.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone })}
                  </span>
                  {e.href ? <Link href={e.href} className="flex-1 hover:underline">{e.label}</Link> : <span className="flex-1">{e.label}</span>}
                  {e.tone === "warn" && (
                    <span className="font-mono text-micro font-bold px-1.5 rounded-full" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>!</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* ── What nobody has switched on yet; the address stands outside what streams in, so a link finds it ── */}
      <div id="not-in-use" className="scroll-mt-4">
        <Suspense fallback={null}><NotInUse workspaceId={workspaceId} userId={userId} role={role} /></Suspense>
      </div>

      {/* ── Results — measured numbers only, streamed (E-SHL-14) ─────────── */}
      <Suspense fallback={<ResultsSkeleton />}>
        <InboxResults workspaceId={workspaceId} editor={editor} />
      </Suspense>

      {/* ── Start something ─────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 mb-2">
        <h2 className="font-mono font-bold text-sm m-0">Start something</h2>
        <span className="flex-1" />
        {stats.aiBudgetUsedToday > 0 && (
          <span className="text-micro font-mono text-[var(--mute)]">{stats.aiBudgetUsedToday} AI runs today</span>
        )}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {editor && <QuickTile href="/social/compose" label="Write a social post" icon={PenLine} color="var(--green-on)" soft="var(--green-soft)" />}
        {editor && <QuickTile href="/ideas?format=article" label="Add a blog idea" icon={Sparkles} color="var(--amber-on)" soft="var(--amber-soft)" />}
        <QuickTile href="/intel" label="Explore Intel" icon={Telescope} color="var(--blue-on)" soft="var(--blue-soft)" />
        {editor && <QuickTile href="/assistant" label="Ask the assistant" icon={MessageCircle} color="var(--violet-on)" soft="var(--violet-soft)" />}
      </div>

      {channels.length > 0 && (
        <section className="card">
          <div className="flex items-center mb-3">
            <h2 className="font-mono text-sm font-bold">Your channels</h2>
            <span className="flex-1" />
            {editor && <Link href="/onboarding/channel/new" className="text-xs font-mono text-[var(--accent-on)] font-semibold hover:underline">+ new channel</Link>}
          </div>
          <div className="flex gap-3 flex-wrap">
            {channels.map((c) => (
              <Link key={c.id} href={`/channels/${c.id}`} className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[var(--line)] hover:border-[var(--accent)] hover:shadow-md transition group">
                <span className="w-9 h-9 rounded-xl grid place-items-center text-white font-mono font-bold text-sm" style={{ background: c.accentColor ?? "var(--accent)" }}>
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold">{c.name}</span>
                  <span className="text-2xs text-[var(--mute)]">{c.presentationStyle ?? "—"} · {c.defaultLanguage}</span>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--mute)] group-hover:text-[var(--accent-on)] ml-1" />
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function PipelineCell({ stage, first, role }: { stage: PipelineStage; first: boolean; role: Role }) {
  const parts = stage.parts.filter((p) => p.n > 0);
  return (
    <div className={"flex-1 min-w-[120px] px-3 py-2.5 relative " + (first ? "" : "border-l border-[var(--line)]")}>
      <div className="flex items-center gap-1">
        {!first && <ChevronRight className="w-3 h-3 text-[var(--mute)] -ml-1.5 flex-shrink-0" aria-hidden />}
        <FollowLink role={role} href={stage.href} className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] font-bold hover:text-[var(--accent-on)] hover:underline truncate">
          {stage.label}
        </FollowLink>
      </div>
      {stage.total === null ? (
        <div className="font-mono font-bold text-2xl leading-tight text-[var(--mute)]" title={stage.reason}>—</div>
      ) : (
        <FollowLink role={role} href={stage.href} className="font-mono font-bold text-2xl leading-tight tabular-nums block hover:text-[var(--accent-on)]">
          {stage.total.toLocaleString("en-GB")}
        </FollowLink>
      )}
      <div className="flex gap-2 flex-wrap min-h-[14px]">
        {parts.length > 1
          ? parts.map((p) => (
              <FollowLink key={p.label} role={role} href={p.href} className="text-micro text-[var(--mute)] hover:underline">
                {p.n} {p.label}
              </FollowLink>
            ))
          : null}
      </div>
    </div>
  );
}

function QuickTile({ href, label, icon: Icon, color, soft }: { href: string; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; color: string; soft: string }) {
  return (
    <Link href={href} className="card flex items-center gap-3 hover:shadow-lg transition group" style={{ borderColor: "var(--line)" }}>
      <span className="w-11 h-11 rounded-xl grid place-items-center group-hover:scale-105 transition" style={{ background: soft, color }}>
        <Icon className="w-5 h-5" strokeWidth={2.25} />
      </span>
      <div className="flex-1">
        <div className="font-semibold text-sm leading-tight">{label}</div>
        <div className="text-2xs text-[var(--mute)] flex items-center gap-1">go <ArrowRight className="w-3 h-3" /></div>
      </div>
    </Link>
  );
}

/** A count links where it lives — as plain text when that page isn't this role's (SHL-07). */
function FollowLink({ href, className, role, children }: { href: string; className: string; role: Role; children: React.ReactNode }) {
  return canFollow(href, role)
    ? <Link href={href} className={className}>{children}</Link>
    : <span className={className.replace(/hover:\S+/g, "")}>{children}</span>;
}

/** Results (E-SHL-14): the page's slowest reads, streamed in after the rest. */
async function InboxResults({ workspaceId, editor }: { workspaceId: string; editor: boolean }) {
  const [series, perf] = await Promise.all([weeklySeries(workspaceId, 8), postPerformance(workspaceId, 5)]);
  const hasAnalytics = hasSeriesData(series);
  return (
    <section className="card mb-6">
      <div className="flex items-center mb-2">
        <h2 className="font-mono text-sm font-bold flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg grid place-items-center" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
            <TrendingUp className="w-4 h-4" strokeWidth={2.5} />
          </span>
          Results
        </h2>
        <span className="flex-1" />
        {editor && <Link href="/social/performance" className="text-xs font-mono text-[var(--accent-on)] font-semibold hover:underline mr-3">social →</Link>}
        <Link href="/blog/analytics" className="text-xs font-mono text-[var(--accent-on)] font-semibold hover:underline">blog →</Link>
      </div>
      {hasAnalytics ? (
        <AreaChart points={series.map((p) => ({ label: p.label, value: p.impressions }))} color="var(--blue)" title="Blog impressions — last 8 weeks" />
      ) : (
        <p className="text-sm text-[var(--mute)] py-6 text-center m-0">
          No search analytics yet — numbers appear once snapshots exist under{" "}
          <Link href="/blog/analytics" className="underline">Measure → Article analytics</Link>. Charts light up from real data, never invented curves.
        </p>
      )}
      {perf.length > 0 && (
        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-[var(--mute)]">
                <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">Post</th>
                <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right">Pos</th>
                <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right">Δ</th>
                <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {perf.map((p) => {
                const delta = p.position != null && p.prevPosition != null ? p.prevPosition - p.position : null;
                return (
                  <tr key={p.id} className="odd:bg-[var(--zebra)] hover:bg-[var(--blue-soft)] transition-colors">
                    <td className="py-1.5 px-2 border-b border-[var(--line)]">
                      <Link href={`/blog/${p.id}`} className="font-semibold hover:underline">{p.title}</Link>
                    </td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] text-right font-mono tabular-nums">{p.position?.toFixed(1) ?? "—"}</td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] text-right font-mono tabular-nums font-bold" style={{ color: delta == null ? "var(--mute)" : delta >= 0 ? "var(--green-on)" : "var(--rose-on)" }}>
                      {delta == null ? "—" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(1)}`}
                    </td>
                    <td className="py-1.5 px-2 border-b border-[var(--line)] text-right font-mono tabular-nums">{p.clicks ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ResultsSkeleton() {
  return (
    <section className="card mb-6" aria-busy="true" aria-label="Loading results">
      <div className="shimmer h-4 w-28 mb-3" />
      <div className="shimmer h-24 w-full" />
    </section>
  );
}
