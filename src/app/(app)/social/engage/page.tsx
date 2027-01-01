import Link from "next/link";
import { redirect } from "next/navigation";
import { MessagesSquare, ExternalLink, AlertTriangle, ChevronDown } from "lucide-react";
import { requireRole, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { OWN, accountLabel } from "@/lib/social/account-shares";
import { getSetting } from "@/lib/settings";
import { networkFor } from "@/lib/social/networks";
import { lastArrivals, stillStands } from "@/lib/social/item-state";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { zernioConfigured } from "@/lib/zernio";
import {
  listInboxConversations,
  listInboxMessages,
  listCommentablePosts,
  listInboxComments,
  inboxSupportFor,
  messagingWindow,
  listInboxReviews,
  type InboxReview,
  type InboxConversation,
  type InboxCommentablePost,
} from "@/lib/zernio/inbox";
import { cachedInboxList, notAsked } from "@/lib/zernio/inbox-cache";
import { sameComment } from "@/lib/zernio/v2-shapes";
import { SocialHeader } from "@/components/SocialPostCard";
import { SubmitButton } from "@/components/SubmitButton";
import { SoftGetForm } from "@/components/SoftGetForm";
import { FlashNotice } from "@/components/FlashNotice";
import { markInboxEventsReadAction } from "@/app/actions/social-inbox-events";
import { InboxItemState } from "@/components/InboxItemState";
import { InboxReply } from "@/components/InboxReply";
import { DeleteButton } from "@/components/DeleteButton";
import { commentRef } from "@/lib/deletable";
import {
  sendInboxReplyAction,
  replyOnPostAction,
  replyToReviewAction,
  saveReviewReplyDraftAction,
  discardReviewReplyDraftAction,
  assignInboxThreadAction,
  submitCommentForApprovalAction,
  approveCommentReplyAction,
  declineCommentReplyAction,
} from "@/app/actions/social-inbox";
import { assignableMembers, savedRepliesFor, windowClosesAt } from "@/lib/inbox-team";
import {
  ENGAGE_PATH, SHOWS, CHIP_LABEL, KIND_LABEL, STATE_KIND, readState, engageHref, freshHref, buildRows, visibleRows, chipCounts,
  isOpen, openRef, netOptions, coverage, listsToRead, listNotes, readLine, waitingLine, unseenLine, eventVerb, reviewLine, shortWhen,
  replyMode, canAssign, stateButtons, deleteMode, commentState, wholeOrCut, type EngageRow, type NetInfo,
} from "@/lib/social/engage-view";

/**
 * Engage — the direct messages, post comments and reviews Zernio can see, as ONE screen (2026-12-08, the "Engage"
 * mock-up, the owner's "Build Engage"): one line of controls, ONE list on the left (chips All · Messages · Comments on
 * posts · Reviews, Assigned to me, Network), and the item opened from it on the right with its reply box. The view is
 * the address (`lib/social/engage-view.ts`); every action comes back to it (`back`, `engageReturn`).
 *
 * ⚠ A redesign moves functions; it never adds or removes one. Every control of the old page is here under the same
 *   condition (`replyMode`, `deleteMode`, `canAssign`, `stateButtons` — scripts/engage-eval.mts checks them against
 *   the old page over every combination).
 *
 * The three lists come from a copy kept between visits — reading them from Zernio during every render took 15–29 s
 * (SOC-26, lib/zernio/inbox-cache.ts). The page says when they were read and offers Refresh now. The open thread is
 * always read live, and only once someone opens it: nothing opens by itself.
 *
 * ⚠ The load-bearing honesty here is the difference between "no messages" and "this network exposes no inbox". X shows
 * nothing for the second reason — `xCapabilities.inbox` is false even though its token carries dm.read/dm.write — and
 * LinkedIn has comments but no DMs. Rendering either as an empty list would quietly assert nobody had written to you
 * (`listNotes`, "What each network exposes", the picker's "(no inbox)").
 */

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * E-SOC-17: give a thread to someone in the team. A form beside the thread, never inside a row's link (the nesting
 * trap InboxItemState describes).
 */
function AssignControl({ kind, targetId, accountId, current, members, back }: { kind: "conversation" | "comment"; targetId: string; accountId: string; current: string | null; members: Array<{ userId: string; name: string }>; back: string }) {
  return (
    <form action={assignInboxThreadAction} className="flex items-center gap-1.5 text-2xs" data-assign={kind}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="targetId" value={targetId} />
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="back" value={back} />
      <label className="text-[var(--mute)]" htmlFor={`assign-${kind}-${targetId}`}>Assigned to</label>
      <select key={`assigneeId:${current ?? ""}`} id={`assign-${kind}-${targetId}`} name="assigneeId" defaultValue={current ?? ""} className="text-2xs">
        <option value="">Nobody</option>
        {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </select>
      <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
    </form>
  );
}

export default async function EngagePage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireRole("EDITOR");
  const sp = await searchParams;
  const state = readState(sp);
  const ok = first(sp.ok);
  const err = first(sp.err);
  // Which reply box that answer is about: another button's "ok" says nothing of words still on their way.
  const outcome = err || ok ? { how: err ? "err" as const : "ok" as const, box: first(sp.re) ?? null } : null;
  const readNow = first(sp.fresh) === "1";
  const net = state.net ?? undefined;
  const open = state.open;

  const isAdmin = canAdmin(membership.role);
  // Mirrors the guard in replyOnPostAction: public comments (and review replies) are admin-only while this workspace
  // reviews posts — `replyMode` turns that into the box each item gets. Shown as governed, not as broken.
  const requireApproval = (await getSetting("social:require_approval", workspace.id).catch(() => "")) === "true";

  const configured = await zernioConfigured(workspace.id);
  if (!configured) {
    return (
      <div className="p-6 w-full">
        <SocialHeader icon={<MessagesSquare className="w-6 h-6" strokeWidth={2.25} />} title="Engage" blurb="Messages and comments from your connected accounts." />
        <div className="card text-xs" style={{ borderColor: "var(--amber)" }}>
          This workspace has no Zernio API key, so there is no inbox to read.{" "}
          <Link href="/admin/connections" className="underline">Add the key</Link>.
        </div>
      </div>
    );
  }

  const accounts = await db.zernioAccount.findMany({
    where: { workspaceId: workspace.id, status: "connected", ...OWN },
    select: { platform: true },
  });
  // What people write to an account another workspace lends is answered there, so it is said here rather than left out.
  const borrowed = await db.zernioAccount.findMany({
    where: { workspaceId: workspace.id, sharedFromId: { not: null }, shareEndedAt: null },
    select: { platform: true, displayName: true, username: true, sharedFrom: { select: { name: true } } }, orderBy: { createdAt: "asc" },
  });
  const nets: NetInfo[] = [...new Set(accounts.map((a) => a.platform.toLowerCase()))].map((p) => {
    const s = inboxSupportFor(p);
    return { slug: p, label: networkFor(p)?.label ?? p, dms: s.dms, comments: s.comments, note: s.note };
  });

  // A network is asked only for what it has: YouTube and LinkedIn have comments and no direct messages.
  const read = listsToRead(net ? inboxSupportFor(net) : null);

  const lists3 = {
    conversations: (fresh: boolean) => cachedInboxList<InboxConversation>({
      workspaceId: workspace.id, list: "conversations", net, fresh,
      load: () => listInboxConversations({ workspaceId: workspace.id, platform: net, limit: 50 }),
    }),
    posts: (fresh: boolean) => cachedInboxList<InboxCommentablePost>({
      workspaceId: workspace.id, list: "posts", net, fresh,
      load: () => listCommentablePosts({ workspaceId: workspace.id, platform: net, limit: 100 }),
    }),
    reviews: (fresh: boolean) => cachedInboxList<InboxReview>({
      workspaceId: workspace.id, list: "reviews", fresh,
      load: () => listInboxReviews({ workspaceId: workspace.id, limit: 25 }),
    }),
  };

  // One thread at a time: a message list needs its conversation's accountId, and comments need their post's — Zernio
  // 400s without them, it won't guess.
  const [convoCopy, postCopy, threadRead, commentsRead, unseen, unseenTotal, reviewCopy, reviewDrafts, dismissals, tz] = await Promise.all([
    !read.conversations ? notAsked<InboxConversation>() : lists3.conversations(readNow),
    !read.posts ? notAsked<InboxCommentablePost>() : lists3.posts(readNow),
    open?.kind === "dm"
      ? listInboxMessages({ workspaceId: workspace.id, conversationId: open.id, accountId: open.acct, limit: 40 }).catch(() => null)
      : Promise.resolve([]),
    open?.kind === "post"
      ? listInboxComments({ workspaceId: workspace.id, postId: open.id, accountId: open.acct }).catch(() => null)
      : Promise.resolve([]),
    db.socialInboxEvent.findMany({
      where: { workspaceId: workspace.id, readAt: null },
      orderBy: { receivedAt: "desc" },
      take: 8,
    }),
    db.socialInboxEvent.count({ where: { workspaceId: workspace.id, readAt: null } }),
    lists3.reviews(readNow),
    // Answers written but not sent. Ours, not Zernio's — a draft exists only here, which is the whole point of it.
    db.inboxReplyDraft.findMany({ where: { workspaceId: workspace.id, kind: "review" } }),
    // Items this workspace decided not to answer. Also ours only: the review stays public and the API keeps returning
    // it (audit A5).
    db.socialInboxItemState.findMany({ where: { workspaceId: workspace.id } }),
    getPostingTimeZone(workspace.id),
  ]);

  // ⚠ A notice opens someone who has just written for the first time, and the kept copy is from before that: read once more
  // now, or the page said that the conversation isn't there.
  const lacks = (kind: string, l: { rows: { id: string }[]; refreshing: boolean }) => open?.kind === kind && l.refreshing && !l.rows.some((r) => r.id === open.id);
  const [convoList, postList, reviewList] = await Promise.all([
    lacks("dm", convoCopy) ? lists3.conversations(true) : convoCopy,
    lacks("post", postCopy) ? lists3.posts(true) : postCopy,
    lacks("review", reviewCopy) ? lists3.reviews(true) : reviewCopy,
  ]);

  // A notice can name the post by another id than the list: find the comment itself, and open the post it stands on.
  if (open?.kind === "post" && !err && !postList.rows.some((p) => p.id === open.id)) {
    const { placeComments } = await import("@/lib/social/comment-place");
    const id = (await placeComments(workspace.id).catch(() => new Map<string, string>())).get(open.id);
    if (id) redirect(engageHref(state, { open: { ...open, id } }));
  }

  // ⚠ Refused is not empty: a thread the network didn't send now says so, instead of looking like nobody wrote.
  const thread = threadRead ?? [], comments = commentsRead ?? [];
  // The one comment being answered (`to` in the address, left behind by every other link): only one the network lets us answer.
  const toId = first(sp.to);
  const replyTo = toId ? comments.find((c) => sameComment(c.id, toId) && c.canReply && !c.authorIsOwner) ?? null : null;
  const conversations = convoList.rows;
  const posts = postList.rows;
  const reviews = reviewList.rows;
  const draftFor = new Map(reviewDrafts.map((d) => [d.targetId, d]));
  const stateOf = new Map(dismissals.map((d) => [`${d.kind}:${d.targetId}`, d]));
  // ⚠ Said about what was there then: a newer message makes the thread ask again (lib/social/item-state.ts).
  const arrived = await lastArrivals(workspace.id, dismissals.map((d) => d.targetId));
  const againOn = (kind: string, id: string) => {
    const d = stateOf.get(`${kind}:${id}`);
    return !!d && !stillStands(d.createdAt, arrived.get(id), kind === "conversation" ? conversations.find((c) => c.id === id) : undefined);
  };
  const itemState = (kind: string, id: string) => (againOn(kind, id) ? null : stateOf.get(`${kind}:${id}`)?.state ?? null) as "read" | "aside" | null;

  // E-SOC-17, the team inbox: who has which thread, public replies waiting for an admin, the saved answers, and who
  // can be given a thread.
  const [assignments, commentDrafts, savedReplies, team] = await Promise.all([
    db.engageAssignment.findMany({ where: { workspaceId: workspace.id } }),
    db.inboxReplyDraft.findMany({ where: { workspaceId: workspace.id, kind: "comment" }, orderBy: { updatedAt: "desc" } }),
    savedRepliesFor(workspace.id),
    assignableMembers(workspace.id),
  ]);
  const teamName = new Map(team.map((m) => [m.userId, m.name]));
  const assigneeOf = (kind: string, id: string) => assignments.find((a) => a.kind === kind && a.targetId === id)?.assigneeId ?? null;
  const nameOf = (userId: string) => teamName.get(userId) ?? "a former member";
  const myCount = assignments.filter((a) => a.assigneeId === membership.userId).length;
  const pendingOn = (postId: string) => commentDrafts.find((d) => d.targetId === postId) ?? null;

  const under = new Map<string, { count: number; at: string; who: string | null; text: string | null }>();
  for (const e of await db.socialInboxEvent.findMany({ where: { workspaceId: workspace.id, kind: "comment", readAt: null, threadId: { in: posts.map((p) => p.id) } }, orderBy: { receivedAt: "desc" }, take: 500, select: { threadId: true, receivedAt: true, authorName: true, preview: true } })) {
    const had = under.get(e.threadId!);
    if (had) had.count++;
    else under.set(e.threadId!, { count: 1, at: e.receivedAt.toISOString(), who: e.authorName, text: e.preview });
  }

  const wrote = new Map<string, { at: string; text: string | null }>();
  for (const e of await db.socialInboxEvent.findMany({ where: { workspaceId: workspace.id, kind: "message", readAt: null, threadId: { in: conversations.map((c) => c.id) } }, orderBy: { receivedAt: "desc" }, take: 500, select: { threadId: true, receivedAt: true, preview: true } })) {
    if (!wrote.has(e.threadId!)) wrote.set(e.threadId!, { at: e.receivedAt.toISOString(), text: e.preview });
  }

  const rows = buildRows({ conversations, posts, reviews }, {
    arrivedUnder: (id) => under.get(id) ?? null,
    wroteIn: (id) => wrote.get(id) ?? null,
    stateOf: itemState,
    againOn,
    assigneeOf,
    pendingPosts: new Set(commentDrafts.map((d) => d.targetId)),
    draftedReviews: new Set(reviewDrafts.map((d) => d.targetId)),
  });
  const { shown, aside } = visibleRows(rows, state, membership.userId);
  const counts = chipCounts(rows, state, membership.userId);
  const commented = posts.filter((p) => p.commentCount > 0).length;
  const { notes, empty } = listNotes({
    show: state.show, net: state.net, mine: state.mine, nets,
    conversations: conversations.length, withComments: commented, quiet: posts.length - commented,
    shown: shown.length, aside: aside.length,
  });

  const openConvo = open?.kind === "dm" ? conversations.find((c) => c.id === open.id) : undefined;
  const openPost = open?.kind === "post" ? posts.find((p) => p.id === open.id) : undefined;
  const openReview = open?.kind === "review" ? reviews.find((r) => r.id === open.id) : undefined;
  const openMissing = !!open && !openConvo && !openPost && !openReview;

  // Every form on this screen comes back here: the same view, the item still open. Set aside closes it (its row moves
  // to Set aside at the foot of the list).
  const here = engageHref(state);
  const listHere = engageHref(state, { open: null });
  const now = new Date();
  const lists = [convoList, postList, reviewList];
  const times = lists.map((l) => l.readAt?.getTime()).filter((t): t is number => t != null);
  const failed = ([["conversations", convoList], ["posts", postList], ["reviews", reviewList]] as const).filter(([, l]) => l.error);
  const limits = coverage(nets, state.net);
  const flash = ok ? { kind: "ok" as const, text: ok } : err ? { kind: "err" as const, text: err } : null;
  const netLabel = (p: string) => networkFor(p)?.label ?? p;
  const at = (iso: string | null) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? formatInZone(d, tz) : "—";
  };

  return (
    <div className="p-6 w-full">
      <SocialHeader
        icon={<MessagesSquare className="w-6 h-6" strokeWidth={2.25} />}
        title="Engage"
        blurb="Direct messages, comments on your posts and reviews, across every account this workspace can read."
      />

      {/* One line: when the lists were read, what each network exposes, and what arrived while nobody looked. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-3 text-2xs text-[var(--mute)]" data-engage-line>
        <span data-lists-read>{readLine(times.length ? Math.min(...times) : null, lists.some((l) => l.refreshing), now.getTime())}</span>
        <Link href={freshHref(state)} className="underline font-semibold text-[var(--accent-on)]" data-refresh>Refresh now</Link>
        {limits.length > 0 && (
          <details className="group" data-coverage>
            <summary className="underline font-semibold text-[var(--accent-on)] cursor-pointer select-none list-none">What each network exposes</summary>
            <div className="card mt-1.5 text-2xs leading-relaxed max-w-2xl">
              <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
                {/* Name the network. An unattributed limitation is unactionable. */}
                {limits.map((l) => <li key={l.label}><b className="text-[var(--slate)]">{l.label}</b>: {l.note}.</li>)}
              </ul>
              <p className="m-0 mt-1.5">None of that is a count of zero: these are limits of the integration, not quiet audiences.</p>
            </div>
          </details>
        )}
        {/* Accounts Zernio named as unread while it read the others (YouTube past its daily quota, a sign-in that ran out). */}
        {postList.failed.filter((f) => !net || f.platform === net).map((f, i) => (
          <span key={`unread-${i}`} style={{ color: "var(--amber-on)" }} data-unread-account={f.platform}>
            The comments on {netLabel(f.platform)}{f.name ? ` (${f.name})` : ""} couldn&apos;t be read this time, so none of them are in this list: {f.error}
          </span>
        ))}
        {borrowed.length > 0 && (
          <span data-borrowed>
            Not in this list: {borrowed.map((b) => `${accountLabel(b)}, answered in ${b.sharedFrom?.name ?? "the workspace that shares it"}`).join("; ")}.
          </span>
        )}
        {failed.map(([name, l]) => (
          <span key={name} style={{ color: "var(--amber-on)" }}>Couldn&apos;t read {name}: {(l.error ?? "").slice(0, 200)}</span>
        ))}
        <span className="flex-1" />
        {/* What arrived while nobody was looking. The lists can't answer this — they show the current state, not what
            changed. Not marked seen yet: it isn't "new since you last looked" when it is 12 days old (SOC-27). */}
        {unseen.length > 0 && (
          <>
            <details className="relative" data-unseen={unseenTotal}>
              <summary className="cursor-pointer select-none list-none inline-flex items-center gap-1 font-semibold" style={{ color: "var(--amber-on)" }}>
                {unseenLine(unseenTotal)} <ChevronDown className="w-3 h-3" aria-hidden />
              </summary>
              <div className="card mt-1.5 sm:absolute sm:right-0 sm:z-10 sm:w-[24rem] flex flex-col divide-y divide-[var(--line)]">
                {unseen.map((e) => (
                  <div key={e.id} className="flex items-start gap-2 py-1.5 first:pt-0 last:pb-0">
                    <span className="pt-1"><NetDot platform={e.platform} /></span>
                    <span className="flex-1 min-w-0">
                      <span className="text-xs font-semibold text-[var(--ink)]">
                        {e.authorName ?? "Someone"}<span className="font-normal text-[var(--mute)]"> {eventVerb(e.kind)}</span>
                      </span>
                      {e.preview && <span className="block text-2xs text-[var(--mute)] truncate">{e.preview}</span>}
                    </span>
                    <span className="font-mono text-micro text-[var(--mute)] flex-shrink-0 pt-1">{shortWhen(e.receivedAt.toISOString(), now, tz)}</span>
                  </div>
                ))}
                {unseenTotal > unseen.length && <p className="text-2xs text-[var(--mute)] m-0 pt-1.5">…and {unseenTotal - unseen.length} more.</p>}
              </div>
            </details>
            <form action={markInboxEventsReadAction}>
              <input type="hidden" name="back" value={here} />
              <input type="hidden" name="drawnAt" value={now.toISOString()} />
              <SubmitButton className="btn sm" pendingText="Marking…">Mark all seen</SubmitButton>
            </form>
          </>
        )}
      </div>

      {/* E-SOC-17: editors' public replies waiting for an admin — each a link to its post. */}
      {isAdmin && commentDrafts.length > 0 && (
        <div role="status" className="rounded-lg px-3 py-2 mb-3 text-xs flex flex-wrap items-center gap-x-3 gap-y-1" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-replies-waiting={commentDrafts.length}>
          <span><b>{waitingLine(commentDrafts.length)}</b> Nothing is public until you approve it.</span>
          {commentDrafts.map((d) => (
            <Link key={d.id} href={engageHref(state, { open: { kind: "post", id: d.targetId, acct: d.accountId } })} className="underline">
              {d.authorName ?? "An editor"}: &ldquo;{d.message.slice(0, 80)}{d.message.length > 80 ? "…" : ""}&rdquo;
            </Link>
          ))}
        </div>
      )}

      <FlashNotice flash={flash} />

      <div className="grid grid-cols-1 lg:grid-cols-[24rem_minmax(0,1fr)] gap-3 items-start">
        {/* The list. On a phone it follows the open item, as Approvals' does; from lg it stays in view and scrolls on
            its own (top-8: 12 px under the 44 px tab row, which is `sticky -top-6`). */}
        <section aria-label="Conversations" className={`card !p-0 min-w-0 lg:sticky lg:top-8 lg:max-h-[calc(100vh/var(--ui-zoom,1)_-_9.5rem)] lg:overflow-y-auto ${open ? "order-2 lg:order-none" : ""}`} data-engage-list>
          <div className="flex flex-wrap items-center gap-1.5 px-3 py-2.5 border-b border-[var(--line)]">
            {SHOWS.map((s) => {
              const on = state.show === s;
              return (
                <Link
                  key={s}
                  href={engageHref(state, { show: s, open: null })}
                  aria-current={on ? "true" : undefined}
                  className={`btn sm !rounded-full ${on ? "primary" : ""}`}
                  data-engage-chip={s}
                >
                  {CHIP_LABEL[s]}{s !== "all" && <span className="opacity-80">{counts[s]}</span>}
                </Link>
              );
            })}
            {/* E-SOC-17: the threads given to me. */}
            <Link
              href={engageHref(state, { mine: !state.mine, open: null })}
              aria-current={state.mine ? "true" : undefined}
              className={`btn sm !rounded-full ${state.mine ? "primary" : ""}`}
              data-mine-link={myCount}
            >
              Assigned to me{myCount > 0 ? ` (${myCount})` : ""}
            </Link>
            <SoftGetForm id="engage-net" action={ENGAGE_PATH} sync={{ net: state.net ?? "" }}>
              {state.show !== "all" && <input type="hidden" name="show" value={state.show} />}
              {state.mine && <input type="hidden" name="mine" value="1" />}
            </SoftGetForm>
            <label className="flex items-center gap-1.5 text-2xs text-[var(--mute)] w-full mt-0.5">
              Network
              <select name="net" form="engage-net" defaultValue={state.net ?? ""} className="text-xs flex-1 min-w-0" data-net-pick>
                {netOptions(nets, state.net).map((o) => <option key={o.value || "all"} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            {state.show === "review" && shown.length > 0 && <p className="w-full m-0 font-mono text-micro text-[var(--mute)]" data-review-line>{reviewLine(shown)}</p>}
          </div>

          {shown.length > 0 && (
            <ul className="m-0 p-0 list-none">
              {shown.map((r) => <Row key={`${r.kind}:${r.id}:${r.acct}`} r={r} on={isOpen(r, open)} href={engageHref(state, { open: openRef(r) })} when={shortWhen(r.at, now, tz)} net={netLabel(r.net)} assignee={r.assigneeId ? nameOf(r.assigneeId) : null} />)}
            </ul>
          )}
          {(empty || notes.length > 0) && (
            <div className="px-3 py-2.5 border-t border-[var(--line)] flex flex-col gap-1.5 text-2xs" data-list-notes>
              {empty && <p className="m-0 text-[var(--mute)]" data-list-empty>{empty}</p>}
              {notes.map((n) => (
                <p key={n.text} className="m-0 flex items-start gap-1.5" style={{ color: n.tone === "warn" ? "var(--amber-on)" : "var(--mute)" }}>
                  {n.tone === "warn" && <AlertTriangle className="w-3.5 h-3.5 mt-px flex-shrink-0" aria-hidden />}
                  <span>{n.text}</span>
                </p>
              ))}
            </div>
          )}

          {/* Set aside: visible, folded, and reversible. Hiding them outright would be the app deciding what the record is. */}
          {aside.length > 0 && (
            <details className="border-t border-[var(--line)]" data-aside={aside.length}>
              <summary className="px-3 py-2.5 text-xs cursor-pointer select-none flex items-center gap-2">
                <b>Set aside</b><span className="text-[var(--mute)]">{aside.length}</span>
              </summary>
              <div className="px-3 pb-3 flex flex-col gap-2">
                {aside.map((r) => {
                  const d = stateOf.get(`${STATE_KIND[r.kind]}:${r.id}`);
                  return (
                    // The name on its own line: beside "Set aside by … — reason" it was squeezed to a letter.
                    <div key={`aside-${r.kind}-${r.id}`} className="flex flex-col gap-1 text-xs min-w-0" data-aside-row={`${r.kind}:${r.id}`}>
                      <span className="flex items-center gap-2 min-w-0">
                        <NetDot platform={r.net} />
                        <span className="flex-1 min-w-0 truncate font-semibold">{r.who}</span>
                        <span className="font-mono text-micro text-[var(--mute)] flex-shrink-0">{KIND_LABEL[r.kind]}</span>
                      </span>
                      <InboxItemState kind={STATE_KIND[r.kind]} targetId={r.id} back={here} state="aside" actorName={d?.actorName} reason={d?.reason} />
                    </div>
                  );
                })}
                {/* ⚠ Said plainly, so "Set aside" is never mistaken for a delete. */}
                <p className="m-0 text-2xs text-[var(--mute)]">
                  Set aside is not a delete. Each stays where it is on the network — a review still public, a message still in the
                  other person&apos;s inbox, comments still on the post — and is no longer counted as work.
                </p>
              </div>
            </details>
          )}
        </section>

        {/* The open item. Nothing opens by itself: a thread is read live from the network when someone opens it. */}
        {openConvo ? (
          <article aria-label={openConvo.participantName ?? "Unknown sender"} className="card min-w-0 flex flex-col gap-3 order-1 lg:order-none" data-open-thread="dm">
            <ThreadHead
              title={openConvo.participantName ?? "Unknown sender"}
              net={netLabel(openConvo.platform)}
              url={openConvo.url}
              assign={canAssign("dm") ? <AssignControl kind="conversation" targetId={openConvo.id} accountId={openConvo.accountId} current={assigneeOf("conversation", openConvo.id)} members={team} back={here} /> : null}
              states={stateButtons("dm", false).shown ? <InboxItemState kind="conversation" targetId={openConvo.id} back={here} asideBack={listHere} state={itemState("conversation", openConvo.id)} compact={!stateButtons("dm", false).reason} /> : null}
            />
            {thread.length === 0 ? (
              <p className="text-xs text-[var(--mute)] m-0" data-thread-unread={threadRead ? undefined : ""}>{threadRead ? "No messages came back for this thread." : unreadable(netLabel(openConvo.platform), "this conversation")}</p>
            ) : (
              <div className="flex flex-col gap-2" data-messages={thread.length}>
                {thread.map((m) => {
                  const mine = m.direction === "outgoing";
                  return (
                    <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div
                        className="max-w-[85%] rounded-xl px-2.5 py-1.5 text-xs whitespace-pre-wrap break-words"
                        style={{ background: mine ? "var(--blue-soft)" : "var(--panel)", color: mine ? "var(--blue-on)" : "var(--slate)" }}
                      >
                        <div className="font-mono text-micro opacity-70 mb-0.5">{mine ? "you" : (m.senderName ?? "them")} · {at(m.createdAt)}</div>
                        {m.isDeleted ? <span className="italic opacity-70">(deleted)</span> : m.message}
                        {m.attachmentCount > 0 && (
                          <div className="font-mono text-micro opacity-70 mt-1">{m.attachmentCount} attachment{m.attachmentCount === 1 ? "" : "s"}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {(() => {
              // Meta's 24-hour rule, checked BEFORE anyone writes a reply — losing a composed message to a 403 is the
              // avoidable version of this. While it is open, the box counts it down (E-SOC-17).
              const w = messagingWindow(openConvo.platform, thread);
              return (
                <>
                  {w.applies && !w.open && (
                    <div className="pt-3 border-t border-[var(--line)] text-2xs flex items-start gap-2" data-window-closed>
                      <AlertTriangle className="w-4 h-4 flex-shrink-0" style={{ color: "var(--amber-on)" }} />
                      <span className="text-[var(--mute)]">
                        <b className="text-[var(--slate)]">Outside the 24-hour reply window.</b>{" "}
                        {netLabel(openConvo.platform)} only accepts a reply within 24 hours of their last message
                        {w.lastInboundAt && <> — theirs was {w.lastInboundAt.toLocaleDateString("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" })}</>}.
                        Sending will almost certainly be refused; they&apos;d have to write again to reopen it.
                      </span>
                    </div>
                  )}
                  {replyMode({ kind: "dm", admin: isAdmin, requireApproval, pending: false, replied: false }) === "send" && (
                    <InboxReply
                      // ⚠ One box for each person: without this, words typed for one stood ready to send to the next one opened.
                      key={`${openConvo.accountId}:${openConvo.id}`}
                      keepAs={`${openConvo.accountId}:${openConvo.id}`}
                      outcome={outcome}
                      action={sendInboxReplyAction}
                      hidden={{ conversationId: openConvo.id, accountId: openConvo.accountId, back: here }}
                      asLabel={openConvo.accountUsername ?? netLabel(openConvo.platform)}
                      placeholder={`Reply to ${openConvo.participantName ?? "them"}…`}
                      savedReplies={savedReplies}
                      windowClosesAt={windowClosesAt(w.applies, w.lastInboundAt)?.toISOString() ?? null}
                      about={{ kind: "dm", id: openConvo.id, accountId: openConvo.accountId }}
                    />
                  )}
                </>
              );
            })()}
          </article>
        ) : openPost ? (
          <article aria-label="Comments on your post" className="card min-w-0 flex flex-col gap-3 order-1 lg:order-none" data-open-thread="comment">
            <ThreadHead
              title="Comments on your post"
              net={netLabel(openPost.platform)}
              url={openPost.permalink}
              assign={canAssign("comment") ? <AssignControl kind="comment" targetId={openPost.id} accountId={openPost.accountId} current={assigneeOf("comment", openPost.id)} members={team} back={here} /> : null}
              states={stateButtons("comment", false).shown ? <InboxItemState kind="comment" targetId={openPost.id} back={here} asideBack={listHere} state={itemState("comment", openPost.id)} compact={!stateButtons("comment", false).reason} /> : null}
            />
            <p className="m-0 rounded-lg px-3 py-2 text-xs text-[var(--slate)] whitespace-pre-wrap line-clamp-3" style={{ background: "var(--zebra)" }} data-open-post-text>{wholeOrCut(openPost.content)}</p>
            {(() => {
              // E-SOC-17: a single comment can be set aside here (spam, or nothing to say) — our memory only; it stays on
              // the post unless an admin deletes it.
              const listed = comments.filter((c) => itemState("postComment", c.id) !== "aside");
              const asideHere = comments.filter((c) => itemState("postComment", c.id) === "aside");
              // While one waits for an admin's yes, the box below holds that answer: words typed there for another person went to its.
              const deciding = isAdmin && !!pendingOn(openPost.id) && requireApproval;
              const row = (c: (typeof comments)[number], isAside: boolean) => {
                const del = deleteMode({ canDelete: c.canDelete, admin: isAdmin });
                return (
                  <div key={c.id} className="text-xs border-l-2 pl-2" style={{ borderColor: c.authorIsOwner ? "var(--blue)" : "var(--line-2)" }} data-comment={c.id}>
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="flex-1 min-w-48">
                        <div className="font-mono text-micro text-[var(--mute)] mb-0.5">
                          {c.authorName ?? "Unknown"}{c.authorIsOwner ? " (you)" : ""} · {at(c.createdTime)}
                          {c.likeCount > 0 && <> · {c.likeCount} like{c.likeCount === 1 ? "" : "s"}</>}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[var(--slate)] m-0">{c.message}</p>
                        {c.replies.length > 0 && (
                          <ul className="list-none m-0 mt-1 pl-2 flex flex-col gap-1" data-comment-replies={c.replies.length}>
                            {c.replies.map((r) => (
                              <li key={r.id}>
                                <span className="font-mono text-micro text-[var(--mute)]">{r.authorName ?? "Unknown"}{r.authorIsOwner ? " (you)" : ""} · {at(r.createdTime)}</span>
                                <span className="block whitespace-pre-wrap break-words text-[var(--slate)]">{r.message}</span>
                              </li>
                            ))}
                            {c.replyCount > c.replies.length && <li className="text-micro text-[var(--mute)]">{c.replyCount} answers in all, on {netLabel(openPost.platform)}</li>}
                          </ul>
                        )}
                        {c.canReply && !c.authorIsOwner && replyTo?.id !== c.id && !deciding && (
                          <Link href={`${here}&to=${encodeURIComponent(c.id)}#answer`} scroll={false} className="text-2xs underline text-[var(--mute)] hover:text-[var(--ink)]" data-answer={c.id}>Answer</Link>
                        )}
                      </div>
                      {commentState(c.authorIsOwner) && (
                        <span className="flex-shrink-0">
                          <InboxItemState kind="postComment" targetId={c.id} under={{ postId: openPost.id, by: c.authorName ?? c.authorUsername }} back={here} state={isAside ? "aside" : itemState("postComment", c.id)} compact />
                        </span>
                      )}
                      {/* ⚠ BOTH gates. `canDelete` is the NETWORK's verdict (our own comments, and others' on a page we
                          administer); DELETABLE.zernioComment.role is "ADMIN" — an editor is told who can instead of being
                          shown a button that throws them off the page. */}
                      {del === "delete" && (
                        <DeleteButton kind="zernioComment" id={commentRef(openPost.id, c.id, openPost.accountId)} name={c.message.slice(0, 60)} returnTo={here} iconOnly className="btn sm flex-shrink-0" />
                      )}
                      {del === "admin-removes" && (
                        <span className="font-mono text-micro text-[var(--mute)] flex-shrink-0 pt-0.5" title="deleteEntityAction requires ADMIN">admin removes</span>
                      )}
                    </div>
                  </div>
                );
              };
              return comments.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0" data-thread-unread={commentsRead ? undefined : ""}>{commentsRead ? "No comments came back for this post." : unreadable(netLabel(openPost.platform), "the comments on this post")}</p>
              ) : (
                <div className="flex flex-col gap-2" data-comments={comments.length}>
                  {listed.map((c) => row(c, false))}
                  {listed.length === 0 && <p className="text-xs text-[var(--mute)] m-0">Every comment here has been set aside.</p>}
                  {asideHere.length > 0 && (
                    <details data-comments-aside={asideHere.length}>
                      <summary className="text-xs text-[var(--mute)] cursor-pointer select-none">
                        Set aside ({asideHere.length}) — still on the post, no longer counted as work
                      </summary>
                      <div className="flex flex-col gap-2 mt-2" style={{ opacity: 0.7 }}>{asideHere.map((c) => row(c, true))}</div>
                    </details>
                  )}
                </div>
              );
            })()}
            {(() => {
              const pending = pendingOn(openPost.id);
              const mode = replyMode({ kind: "comment", admin: isAdmin, requireApproval, pending: !!pending, replied: false });
              const as = openPost.accountUsername ?? netLabel(openPost.platform);
              // Refused, the page comes back still answering this person: a second try once went out as a new comment on the post.
              const backTo = replyTo ? `${here}${here.includes("?") ? "&" : "?"}to=${encodeURIComponent(replyTo.id)}` : here;
              // ⚠ A waiting answer stays an answer to that person when its words are corrected: sent without it, it went out as
              // a new comment under the post. Under somebody else's name the box starts empty.
              const corrects = !!pending && (!replyTo || (!!pending.commentId && sameComment(replyTo.id, pending.commentId)));
              const answering: Record<string, string> = replyTo ? { commentId: replyTo.id, commentAuthor: replyTo.authorName ?? replyTo.authorUsername ?? "" }
                : mode === "submit" && pending?.commentId ? { commentId: pending.commentId, commentAuthor: pending.commentAuthor ?? "" } : {};
              // The AI answers a person: a new comment on our own post has nobody to answer.
              const about = replyTo ? { kind: "comment" as const, id: openPost.id, accountId: openPost.accountId, commentId: replyTo.id } : undefined;
              const answerLine = replyTo && (
                <p id="answer" className="text-xs m-0 scroll-mt-20" data-answering={replyTo.id}>
                  Answering <b>{replyTo.authorName ?? "this comment"}</b>: “{replyTo.message.slice(0, 90)}{replyTo.message.length > 90 ? "…" : ""}”{" "}
                  <Link href={here} scroll={false} className="underline text-[var(--mute)]">{pending ? "Back to the waiting reply" : "Comment on the post instead"}</Link>
                </p>
              );
              if (mode === "approve" && pending) {
                // E-SOC-17: a public reply an editor wrote while posts are reviewed waits here for an admin.
                return (
                  <div className="rounded-lg p-3 flex flex-col gap-2 text-xs" style={{ background: "var(--amber-soft)", boxShadow: "inset 0 0 0 1px var(--amber)" }} data-pending-reply="">
                    <p className="m-0">
                      <b>{pending.authorName ?? "An editor"}</b>&apos;s{" "}{pending.commentId ? `answer to ${pending.commentAuthor ?? "a comment"}` : "reply"}, waiting for your approval
                      <span className="text-[var(--mute)]"> · {at(pending.updatedAt.toISOString())} · nothing is public yet</span>
                    </p>
                    <form data-keep={`reply-approve:${pending.id}:${pending.updatedAt.getTime()}`} action={approveCommentReplyAction} className="flex flex-col gap-1.5" data-approve-reply="">
                      <input type="hidden" name="draftId" value={pending.id} />
                      <input type="hidden" name="version" value={pending.updatedAt.toISOString()} />
                      <input type="hidden" name="back" value={here} />
                      <textarea name="message" defaultValue={pending.message} rows={3} className="w-full text-xs border border-[var(--line-2)] rounded-lg px-2 py-1.5 resize-y" aria-label="The reply, as it will be posted" />
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-micro text-[var(--mute)] flex-1">Posts publicly as <b>{as}</b> — edit it first if you like.</span>
                        <SubmitButton className="btn sm primary" pendingText="Posting…">Approve &amp; send</SubmitButton>
                      </div>
                    </form>
                    <form action={declineCommentReplyAction} className="flex flex-wrap items-center gap-1.5" data-decline-reply="">
                      <input type="hidden" name="draftId" value={pending.id} />
                      <input type="hidden" name="version" value={pending.updatedAt.toISOString()} />
                      <input type="hidden" name="back" value={here} />
                      <input name="reason" placeholder="Why not (optional — the author is told)" className="text-xs flex-1 min-w-48" aria-label="Why it's declined" />
                      <SubmitButton className="btn sm" pendingText="Declining…">Decline</SubmitButton>
                    </form>
                  </div>
                );
              }
              if (mode === "submit") {
                return (
                  <>
                    {pending && (
                      <p className="text-2xs pt-3 border-t border-[var(--line)] font-mono m-0" style={{ color: "var(--amber-on)" }} data-pending-reply="">
                        Waiting for an admin&apos;s approval — {pending.authorName ?? "an editor"}&apos;s {pending.commentId ? `answer to ${pending.commentAuthor ?? "a comment"}` : "comment on the post"}{corrects ? " below. Change it and submit again to replace it." : ". One can wait at a time: submitting this one takes its place."}
                      </p>
                    )}
                    <p className="text-2xs text-[var(--mute)] m-0">
                      This workspace reviews posts before they go out, so a public comment from you waits for an admin to approve it.
                      Direct-message replies are still yours to send.
                    </p>
                    {answerLine}
                    <InboxReply
                      key={`${openPost.id}:${replyTo?.id ?? ""}:${pending?.updatedAt.toISOString() ?? "no-pending"}`}
                      keepAs={`${openPost.id}:${replyTo?.id ?? ""}:${pending?.updatedAt.toISOString() ?? "no-pending"}`}
                      outcome={outcome}
                      draftAction={submitCommentForApprovalAction}
                      draftLabel="Submit for approval"
                      draftTitle="An admin approves it before it's posted. Nothing is public yet."
                      initialText={corrects ? pending?.message : undefined}
                      hidden={{ postId: openPost.id, accountId: openPost.accountId, back: backTo, ...answering }}
                      asLabel={as}
                      placeholder={answering.commentId ? `Write an answer to ${answering.commentAuthor || "them"} for an admin to approve…` : "Write a comment for an admin to approve…"}
                      publicNote={answering.commentId ? `posts publicly once approved, as an answer to ${answering.commentAuthor || "this comment"}` : "posts publicly once approved, as a new comment on the post"}
                      savedReplies={savedReplies}
                      about={about}
                    />
                  </>
                );
              }
              return (
                <>
                  {answerLine}
                  <InboxReply
                    key={`${openPost.id}:${replyTo?.id ?? ""}`}
                    keepAs={`${openPost.id}:${replyTo?.id ?? ""}`}
                    outcome={outcome}
                    action={replyOnPostAction}
                    hidden={{ postId: openPost.id, accountId: openPost.accountId, back: backTo, ...answering }}
                    asLabel={as}
                    placeholder={replyTo ? `Answer ${replyTo.authorName ?? "them"}…` : "Add a comment on this post…"}
                    // Which of the two it is: under one person's comment, or a new one on the post.
                    publicNote={replyTo ? "posts publicly under this comment" : "posts publicly as a new comment on the post, not under anyone's; press Answer on a comment for that"}
                    savedReplies={savedReplies}
                    about={about}
                  />
                </>
              );
            })()}
          </article>
        ) : openReview ? (
          (() => {
            const r = openReview;
            const mode = replyMode({ kind: "review", admin: isAdmin, requireApproval, pending: false, replied: r.hasReply });
            const sb = stateButtons("review", r.hasReply);
            return (
              // Their own kind rather than a thread: a review is attached to the business, not to a post or a person,
              // and it stays visible for years.
              <article aria-label={`Review by ${r.reviewerName ?? "Anonymous"}`} className="card min-w-0 flex flex-col gap-3 order-1 lg:order-none" data-open-thread="review">
                <ThreadHead
                  title={r.reviewerName ?? "Anonymous"}
                  net={netLabel(r.platform)}
                  url={r.reviewUrl}
                  meta={<><Rating rating={r.rating} platform={r.platform} /> · {at(r.created)}{r.locationName ? ` · ${r.locationName}` : ""}{r.hasReply && <span className="ml-1.5 px-1.5 py-0.5 rounded-full" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>replied</span>}</>}
                  assign={null}
                  states={sb.shown ? <InboxItemState kind="review" targetId={r.id} back={here} asideBack={listHere} state={itemState("review", r.id)} compact={!sb.reason} /> : null}
                />
                <p className="text-sm text-[var(--slate)] whitespace-pre-wrap m-0">{r.text || <span className="italic text-[var(--mute)]">(no written review)</span>}</p>
                {/* Visible, not just a tooltip: "Set aside" must never be mistaken for a delete. */}
                <p className="text-2xs text-[var(--mute)] m-0">
                  <b>Set aside</b>{" "}stops a review asking — it stays public on the network either way. A review can&apos;t be deleted from
                  here, or by anyone but the person who wrote it; the same goes for a direct message. A comment on your own post{" "}
                  <i>can</i> be deleted, and shows a delete button where the network allows it.
                </p>
                {mode === "replied" ? (
                  <div className="text-xs border-l-2 pl-2" style={{ borderColor: "var(--green)" }} data-review-reply>
                    <div className="font-mono text-micro text-[var(--mute)] mb-0.5">Your reply</div>
                    <p className="whitespace-pre-wrap text-[var(--slate)] m-0">{r.replyText ?? <span className="italic text-[var(--mute)]">(reply posted, text not returned)</span>}</p>
                  </div>
                ) : (
                  <>
                    {mode === "draft-only" && (
                      <p className="text-2xs text-[var(--mute)] m-0 pt-3 border-t border-[var(--line)]">
                        This workspace reviews posts before they go out, so <b>sending</b> a review reply is admin-only — you can
                        still write one and save it for an admin to release.
                      </p>
                    )}
                    <InboxReply
                      // Remounted when the saved draft changes, so discarding one clears the box instead of leaving its
                      // text behind under a note that has just disappeared.
                      key={`${r.id}:${draftFor.get(r.id)?.updatedAt.toISOString() ?? "no-draft"}`}
                      keepAs={`${r.id}:${draftFor.get(r.id)?.updatedAt.toISOString() ?? "no-draft"}`}
                      outcome={outcome}
                      action={mode === "send-or-draft" ? replyToReviewAction : undefined}
                      draftAction={saveReviewReplyDraftAction}
                      discardDraftAction={discardReviewReplyDraftAction}
                      initialText={draftFor.get(r.id)?.message}
                      draftNote={draftNoteFor(draftFor.get(r.id), tz)}
                      hidden={{ reviewId: r.id, accountId: r.accountId, back: here }}
                      asLabel={r.accountUsername ?? netLabel(r.platform)}
                      placeholder={`Reply to ${r.reviewerName ?? "this review"}…`}
                      publicNote="public, and shown under the review for as long as it stands"
                      about={{ kind: "review", id: r.id, accountId: r.accountId }}
                    />
                  </>
                )}
              </article>
            );
          })()
        ) : openMissing ? (
          <div className="card text-xs text-[var(--slate)] order-1 lg:order-none" data-open-missing>
            {/* One string: the compiler dropped the space between an expression and a following `&apos;` text. */}
            {`That ${open?.kind === "dm" ? "conversation" : open?.kind === "post" ? "post" : "review"} isn’t in the lists read from Zernio${times.length ? "" : " yet"}.`}{" "}
            <Link href={freshHref(state)} className="underline">Refresh now</Link> reads them again;{" "}
            <Link href={listHere} className="underline">close it</Link>.
          </div>
        ) : (
          <div className="card text-sm text-[var(--slate)] max-lg:hidden" data-open-none>
            Pick a conversation to read it and reply. A thread is read live from the network when it opens.
          </div>
        )}
      </div>
    </div>
  );
}

/** What was asked for and not sent, which is not the same as nothing there. */
const unreadable = (net: string, what: string) => `${net} didn't send ${what} just now, so there may be more here than you see. Reload in a minute, or open it on ${net}.`;

/** One row of the list: who, when, what, and its state — all one link that opens it beside the list. */
function Row({ r, on, href, when, net, assignee }: { r: EngageRow; on: boolean; href: string; when: string; net: string; assignee: string | null }) {
  const weight = r.state === "read" ? "font-normal" : r.unread > 0 ? "font-bold" : "font-semibold";
  return (
    <li className="border-t border-[var(--line)] first:border-t-0" style={on ? { background: "var(--accent-soft)", boxShadow: "inset 3px 0 0 var(--accent)" } : undefined} data-engage-row={`${r.kind}:${r.id}`} data-on={on ? "" : undefined}>
      <Link href={href} aria-current={on ? "true" : undefined} className="block px-3 py-2 min-w-0">
        <span className="flex items-center gap-2">
          <NetDot platform={r.net} />
          <span className={`flex-1 min-w-0 truncate text-sm ${weight}`}>{r.who}</span>
          {r.unread > 0 && (
            <span className="font-mono text-micro px-1.5 rounded-full flex-shrink-0" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} aria-label={`${r.unread} unread`}>{r.unread}</span>
          )}
          <span className="font-mono text-micro text-[var(--mute)] flex-shrink-0">{when}</span>
        </span>
        <span className="block text-xs text-[var(--slate)] truncate mt-0.5">{r.last}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 font-mono text-micro text-[var(--mute)]">
          <span>{net} · {KIND_LABEL[r.kind]}</span>
          {r.rating !== null && <span>{r.rating}/5</span>}
          {r.state === "read" && <span>read</span>}
          {r.again && <span className="px-1.5 rounded-full" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} title="This was marked read or set aside, and something new has arrived since" data-again>new since you last looked</span>}
          {assignee && <span className="px-1.5 rounded-full" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }} data-assigned-to={assignee}>→ {assignee}</span>}
          {r.pending && <span className="px-1.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>reply awaiting approval</span>}
          {r.drafted && <span className="px-1.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>draft saved</span>}
          {r.replied && <span className="px-1.5 rounded-full" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>replied</span>}
        </span>
      </Link>
    </li>
  );
}

/** The open item's head: who, where (with its link on the network), and the thread's own buttons. */
function ThreadHead({ title, net, url, meta, assign, states }: { title: string; net: string; url: string | null; meta?: React.ReactNode; assign: React.ReactNode; states: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2 pb-3 border-b border-[var(--line)]" data-thread-head>
      <div className="flex-1 min-w-56">
        <h2 className="font-mono font-bold text-base leading-snug m-0 break-words">{title}</h2>
        <p className="text-2xs text-[var(--mute)] m-0 mt-0.5">
          {net}
          {url && <> · <a href={url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">Open on {net} <ExternalLink className="w-3 h-3" aria-hidden /></a></>}
        </p>
        {meta && <p className="text-2xs text-[var(--mute)] m-0 mt-0.5">{meta}</p>}
      </div>
      {(assign || states) && (
        <div className="flex flex-wrap items-center gap-2">
          {assign}
          {states}
        </div>
      )}
    </div>
  );
}

/**
 * A star rating, or an honest absence.
 *
 * ⚠ Facebook Pages have no star ratings — they use Recommendations, and a real Facebook review comes back with NO
 * `rating` field at all (verified on all three live reviews). Rendering that as ☆☆☆☆☆ or 0/5 would turn a compliment
 * into a one-star. Null means "this network doesn't rate", which is a different fact from "rated zero", so it says so.
 */
function Rating({ rating, platform }: { rating: number | null; platform: string }) {
  if (rating === null) {
    return (
      <span className="font-mono text-micro text-[var(--mute)]" title={`${networkFor(platform)?.label ?? platform} uses recommendations rather than star ratings`}>
        no rating
      </span>
    );
  }
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="font-mono text-2xs" style={{ color: full <= 2 ? "var(--rose-on)" : full >= 4 ? "var(--green-on)" : "var(--amber-on)" }} title={`${rating} out of 5`}>
      {"★".repeat(full)}{"☆".repeat(5 - full)} {rating}/5
    </span>
  );
}

function NetDot({ platform }: { platform: string }) {
  const n = networkFor(platform);
  return <span className="w-2 h-2 rounded-full block flex-shrink-0" title={n?.label ?? platform} style={{ background: n?.color ?? "var(--mute)" }} />;
}

/**
 * "Draft saved Tue 08 Dec, 09:12 by Idris", or nothing at all when there is no draft.
 *
 * Undefined rather than an empty string on purpose: it is the single switch that turns the note, the amber styling and
 * the Discard button on together, so none of them can appear without the other two.
 */
function draftNoteFor(draft: { updatedAt: Date; authorName: string | null } | undefined, tz: string): string | undefined {
  if (!draft) return undefined;
  return `Draft saved ${formatInZone(draft.updatedAt, tz)}${draft.authorName ? ` by ${draft.authorName}` : ""}`;
}
