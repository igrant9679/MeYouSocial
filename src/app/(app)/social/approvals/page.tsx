import Link from "next/link";
import { Check, Pencil } from "lucide-react";
import { requireRole, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { formatInZone, getPostingTimeZone, toZonedInput } from "@/lib/social/slots";
import { zoneLabel } from "@/lib/zoned-dates";
import { networkFor } from "@/lib/social/networks";
import { sourceOf } from "@/lib/social/post-list-view";
import {
  APPROVALS_PATH, GROUP_HEAD, HELD_MENU_TEXT, approvalsHref, byWho, canTick, countLine, heldTitle, linkLine, metaLine, nextAfter,
  openActions, orderHeld, pickOpen, rowLine, type HeldMenuKey,
} from "@/lib/social/approvals-view";
import { brandReason } from "@/lib/social/brand-hold";
import { heldFoot } from "@/lib/social/brand-check";
import { BrandReason } from "@/components/BrandReason";
import { threadsFor } from "@/lib/social/post-comments";
import { withPictures } from "@/lib/social/picture-words-data";
import { previewPostsFor } from "@/lib/social/post-preview-data";
import { brandAvatarUrl } from "@/lib/brand-avatar";
import { APPROVAL_DAYS, clientToken, shareToken } from "@/lib/share-links";
import { clientsHref } from "@/lib/client-pages";
import { getPublicUrl } from "@/lib/public-url";
import { duplicateSocialPostAction } from "@/app/actions/social";
import { revokeShareLinkAction } from "@/app/actions/share-links";
import { Banner, PostThread } from "@/components/SocialPostCard";
import { EmptyState } from "@/components/EmptyState";
import { ApprovalBar } from "@/components/ApprovalBar";
import { ApprovalLinks } from "@/components/ApprovalLinks";
import { ApprovalActions } from "@/components/ApprovalActions";
import { PostPreviewPane } from "@/components/PostPreview";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";
import { DeleteButton } from "@/components/DeleteButton";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * Approvals — one review screen (2026-12-08, the owner's "Build Approvals" from the mock-up). The held posts are listed
 * on the left, waiting first and then sent back, the soonest asked-for time first; ONE is open beside them with its
 * decisions (Approve the one primary button; For a time…, Request changes, Ask a client), shown as each network will
 * draw it, with its comments. Deciding a post opens the next. The view is the address (`open`), and every action comes
 * back to it through `back` (lib/social/approvals-view.ts `approvalsReturn`: this path or nothing).
 *
 * It owns no data and adds no function: the decisions are lib/social/review.ts through the existing actions; the
 * buttons and menu are the old post card's, under its conditions (`openActions`, checked by `npm run eval:approvals`);
 * the bar for ticked posts is the old bulk bar, drawn once something is ticked; the client links' card became the
 * open post's Ask a client and the record at the foot of the list.
 */

const BULK = "post-review";

const MENU_ITEM = "text-left px-3 py-2 hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

function Entry({ k }: { k: HeldMenuKey }) {
  return (
    <>
      <span className="text-sm font-semibold">{HELD_MENU_TEXT[k].label}</span>
      <span className="text-2xs text-[var(--mute)]">{HELD_MENU_TEXT[k].hint}</span>
    </>
  );
}

type SP = { ok?: string; err?: string; open?: string };

export default async function SocialApprovalsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireRole("EDITOR");
  const { ok, err, open } = await searchParams;
  const isAdmin = canAdmin(membership.role);
  const now = new Date();

  const [stored, tz, requireApproval, autoqueue] = await Promise.all([
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, approval: { in: ["pending", "changes"] } },
      include: {
        targets: true,
        topic: { select: { name: true } },
        campaign: { select: { name: true, utmCampaign: true } },
      },
    }),
    getPostingTimeZone(workspace.id),
    getSetting("social:require_approval", workspace.id).catch(() => "").then((v) => v === "true"),
    getSetting("social:autoqueue", workspace.id).catch(() => "").then((v) => v === "true"),
  ]);
  const held = await withPictures(workspace.id, stored);
  const authorIds = [...new Set(held.map((p) => p.createdById).filter((x): x is string => !!x))];
  const users = authorIds.length ? await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true, email: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name || u.email]));
  const by = (p: (typeof held)[number]) => byWho(sourceOf(p), (p.createdById && nameOf.get(p.createdById)) || null);
  const fmt = (d: Date) => formatInZone(d, tz);

  const ordered = orderHeld(held, now);
  const pending = ordered.filter((p) => p.approval === "pending");
  const changes = ordered.filter((p) => p.approval === "changes");
  const cur = pickOpen(pending, changes, open);
  const nets = (p: (typeof held)[number]) => [...new Set(p.targets.map((t) => networkFor(t.provider)?.label ?? t.provider))].join(" · ");

  // The open post's own pieces: its comments, its preview per network, and its live client link.
  const [threads, previewPosts, avatarUrl, liveLink, origin, clients] = cur
    ? await Promise.all([
        threadsFor([cur.id]),
        previewPostsFor(cur),
        brandAvatarUrl(workspace.id).catch(() => null),
        isAdmin
          ? db.shareLink.findFirst({ where: { workspaceId: workspace.id, kind: "post-approval", targetKey: cur.id, revokedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, include: { client: { select: { id: true, linkNo: true } } } })
          : Promise.resolve(null),
        getPublicUrl(),
        isAdmin ? db.clientPage.findMany({ where: { workspaceId: workspace.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
      ])
    : [new Map(), [], null, null, "", []];

  const stayBack = approvalsHref(cur?.id);
  const actions = cur ? openActions(cur, isAdmin) : { buttons: [], menu: [] };
  const short = cur ? heldTitle(cur.text) : "";
  const reason = cur ? brandReason(cur) : null;
  const editHref = cur ? `/social/${cur.id}/edit?back=${encodeURIComponent(stayBack)}` : "";

  const menu = cur && actions.menu.length > 0 && (
    <RowMenu label={`More for ${short}`}>
      {actions.menu.map((k) => {
        switch (k) {
          case "edit": return <Link key={k} role="menuitem" href={editHref} className={MENU_ITEM} data-menu-entry={k}><Entry k={k} /></Link>;
          case "duplicate": return (
            <form key={k} action={duplicateSocialPostAction}>
              <RowMenuDone />
              <input type="hidden" name="id" value={cur.id} />
              <input type="hidden" name="back" value={stayBack} />
              <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Working…" data-menu-entry={k}><Entry k={k} /></SubmitButton>
            </form>
          );
          case "delete": return (
            <div key={k} className="px-1 pt-1 border-t border-[var(--line)] mt-1" data-menu-entry={k}>
              <DeleteButton kind="socialPost" id={cur.id} name={short} returnTo={APPROVALS_PATH} className="btn sm w-full !justify-start" />
            </div>
          );
        }
      })}
    </RowMenu>
  );

  const approveHint = cur?.scheduledAt && cur.scheduledAt.getTime() > now.getTime()
    ? "Approve: it keeps the time asked for"
    : autoqueue ? "Approve: it takes the next free slot in the queue" : "Approve: it becomes a draft, ready to queue";

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Approvals</h1>
        <p className="text-xs text-[var(--mute)] m-0">Posts held for review. Nothing here can be sent, scheduled, queued or dragged until it’s approved.</p>
        <span className="font-mono text-2xs text-[var(--mute)]" data-count-line>{countLine(pending.length, changes.length)}</span>
      </div>

      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      {!requireApproval && (
        <div className="card mb-3 text-xs text-[var(--mute)]" data-workflow-off>
          The approval workflow is <b>off</b>, so new posts {autoqueue ? "go straight to the queue" : "stay as drafts until someone queues them (auto-queue is off)"}. Posts from an AI app or
          Producer Studio wait here all the same, and so does a post that breaks one of your brand rules; any other listed below was held while it was on.{" "}
          {isAdmin && <Link href="/setup/people" className="underline">Turn it on under Settings → People</Link>}
        </div>
      )}

      {!isAdmin && pending.length > 0 && (
        <div className="card mb-3 text-xs text-[var(--mute)]" data-editor-note>
          Only workspace admins can approve. Every post waiting is listed here, yours among them; edit one to change it before it’s reviewed.
        </div>
      )}

      {!cur ? (
        <>
        <EmptyState
          tone="clear"
          icon={<Check className="w-5 h-5" style={{ color: "var(--green-on)" }} />}
          line="No post is waiting for review."
          note="Posts wait here while the approval workflow is on. The ones an AI app or Producer Studio makes always do, and so does one that breaks a brand rule."
          action={{ label: "Compose a post", href: "/social/compose" }}
        />
        {/* The record of links sent to clients stays reachable with nothing held, as the old card's was. */}
        {isAdmin && <ApprovalLinks workspaceId={workspace.id} back={APPROVALS_PATH} alone />}
        </>
      ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)] gap-3 items-start">
          {/* The list. On a phone it follows the open post, as Ideas review's does. From lg it stays in view and scrolls
              on its own: top-8 sits 12 px under the tab row (StageStrip is `sticky -top-6`, 44 px since 2026-12-10). */}
          <nav aria-label="Held posts" className="card !p-0 min-w-0 order-2 lg:order-none lg:sticky lg:top-8 lg:max-h-[calc(100vh/var(--ui-zoom,1)_-_9.5rem)] lg:overflow-y-auto" data-held-list>
            <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
              <h2 className="font-mono text-xs font-bold m-0 flex-1" data-group-head="pending">{GROUP_HEAD.pending(pending.length)}</h2>
              {isAdmin && pending.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-2xs cursor-pointer">
                  <input type="checkbox" data-select-all={BULK} aria-label="Tick every post waiting for approval" /> Select all
                </label>
              )}
            </div>
            {pending.length === 0 ? (
              <p className="px-3 pb-2.5 m-0 text-2xs text-[var(--mute)]">No post is waiting for review.</p>
            ) : (
              <ul className="m-0 p-0 list-none">
                {pending.map((p) => (
                  <Row key={p.id} id={p.id} on={p.id === cur.id} title={heldTitle(p.text)} line={rowLine(by(p), p.scheduledAt, now, fmt)} nets={nets(p)} breaks={!!brandReason(p)} tick={canTick(p, isAdmin, pending.length)} />
                ))}
              </ul>
            )}
            {changes.length > 0 && (
              <>
                <div className="px-3 pt-3 pb-1.5 border-t border-[var(--line)]">
                  <h2 className="font-mono text-xs font-bold m-0" data-group-head="changes">{GROUP_HEAD.changes(changes.length)}</h2>
                  <p className="text-2xs text-[var(--mute)] m-0 mt-0.5">Editing one answers the note and asks for approval again.</p>
                </div>
                <ul className="m-0 p-0 list-none">
                  {changes.map((p) => (
                    <Row key={p.id} id={p.id} on={p.id === cur.id} title={heldTitle(p.text)} line={rowLine(by(p), p.scheduledAt, now, fmt)} nets={nets(p)} breaks={!!brandReason(p)} tick={false} />
                  ))}
                </ul>
              </>
            )}
            {isAdmin && <ApprovalLinks workspaceId={workspace.id} back={stayBack} />}
          </nav>

          <section aria-label="The post" className="card min-w-0 flex flex-col gap-3 order-1 lg:order-none" data-open-post={cur.id}>
            {cur.approval === "changes" && (
              <div className="rounded-lg px-3 py-2 flex flex-wrap items-center gap-2 text-xs" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} data-changes-note>
                <span className="flex-1 min-w-48"><b>Changes requested.</b> {cur.reviewNote || "No note was left; the comments below may say why."}</span>
                {actions.menu.includes("edit") && (
                  <Link href={editHref} className="btn sm primary whitespace-nowrap" data-edit-resubmit><Pencil className="w-3.5 h-3.5" /> Edit and resubmit</Link>
                )}
              </div>
            )}

            {reason && <BrandReason {...reason} foot={cur.approval === "pending" ? heldFoot(cur.brandCheck, requireApproval) : undefined} />}

            <div className="min-w-0">
              <h2 className="font-mono font-bold text-lg leading-snug m-0 break-words" data-open-title>{short}</h2>
              <p className="text-2xs text-[var(--mute)] m-0 mt-1" data-open-meta>
                {metaLine({ by: by(cur), createdAt: cur.createdAt, scheduledAt: cur.scheduledAt, category: cur.category, topic: cur.topic?.name ?? null, campaign: cur.campaign?.name ?? null, evergreen: cur.evergreen, recycled: !!cur.recycledFromId }, now, fmt)}
              </p>
            </div>

            {actions.buttons.length > 0 ? (
              <ApprovalActions
                id={cur.id}
                approveBack={approvalsHref(nextAfter(pending, cur.id))}
                changesBack={approvalsHref(nextAfter(pending, cur.id) ?? cur.id)}
                stayBack={stayBack}
                at={cur.scheduledAt ? toZonedInput(cur.scheduledAt, tz) : ""}
                zone={zoneLabel(tz)}
                approveHint={approveHint}
                days={[...APPROVAL_DAYS]}
                clients={clients}
                menu={menu}
              />
            ) : (
              menu && <div className="flex justify-end -mt-1">{menu}</div>
            )}

            {liveLink && (() => {
              const { line } = linkLine(liveLink, now, fmt);
              return (
                <div className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs flex flex-col gap-1.5" data-client-link>
                  <span><b>{liveLink.client ? "On this client's page" : "Client link"}</b> <span className="text-[var(--mute)]">· {line}</span>{liveLink.client && <> · <Link href={clientsHref(liveLink.client.id)} className="underline">Open the client</Link></>}</span>
                  <div className="flex items-center gap-1.5">
                    <input readOnly value={`${origin.replace(/\/+$/, "")}${liveLink.client ? `/c/${clientToken(liveLink.client.id, liveLink.client.linkNo)}` : `/a/${shareToken(liveLink.id)}`}`} className="flex-1 min-w-0 font-code text-2xs" aria-label="The link to send" data-approval-url="" />
                    <form action={revokeShareLinkAction}>
                      <input type="hidden" name="id" value={liveLink.id} />
                      <input type="hidden" name="back" value={stayBack} />
                      <SubmitButton className="btn sm" pendingText="Turning off…">{liveLink.client ? "Take back" : "Turn off"}</SubmitButton>
                    </form>
                  </div>
                </div>
              );
            })()}

            <div data-open-preview>
              {previewPosts.length > 0 ? (
                <PostPreviewPane posts={previewPosts} avatarUrl={avatarUrl} brandName={workspace.name} inline />
              ) : (
                <div className="rounded-lg p-3 text-sm whitespace-pre-wrap" style={{ background: "var(--zebra)" }}>
                  {cur.text || <span className="text-[var(--mute)] italic">(image only)</span>}
                  <p className="text-2xs text-[var(--mute)] m-0 mt-2">It goes to no account yet, so there is no network to draw it for. Edit it to pick accounts.</p>
                </div>
              )}
            </div>

            <div className="border-t border-[var(--line)] pt-2" data-open-comments>
              <PostThread postId={cur.id} thread={threads.get(cur.id) ?? []} timeZone={tz} back={stayBack} open />
            </div>
          </section>
        </div>
        {/* The bar for ticked posts floats at the foot of the window under the list, as the Ideas board's does: drawn above
            the rows it pushed every row down on the first tick, so a second tick landed on the wrong line, and inside the
            list's own scroll its foot starts below the window (seen 2026-12-08 on the local check). */}
        {isAdmin && pending.length > 1 && <ApprovalBar formId={BULK} workspaceId={workspace.id} ids={pending.map((p) => p.id)} />}
        </>
      )}
    </div>
  );
}

/** One held post in the list: a tick (an admin's, when more than one waits), and the link that opens it. */
function Row({ id, on, title, line, nets, breaks, tick }: { id: string; on: boolean; title: string; line: string; nets: string; breaks: boolean; tick: boolean }) {
  return (
    <li className="flex items-start gap-2 px-3 py-2 border-t border-[var(--line)]" style={on ? { background: "var(--accent-soft)", boxShadow: "inset 3px 0 0 var(--accent)" } : undefined} data-held-row={id} data-on={on ? "" : undefined}>
      {tick && <input type="checkbox" name="sel" value={id} form={BULK} aria-label={`Tick: ${title}`} className="mt-1 shrink-0" />}
      <Link href={approvalsHref(id)} aria-current={on ? "true" : undefined} className="min-w-0 flex-1 block">
        <span className="block text-sm font-semibold truncate">{title}</span>
        <span className="block text-2xs text-[var(--mute)] truncate">{line}</span>
        {breaks && <span className="block text-2xs font-semibold" style={{ color: "var(--amber-on)" }} data-row-breaks>Breaks a brand rule</span>}
        {nets && <span className="block font-mono text-micro text-[var(--mute)] truncate">{nets}</span>}
      </Link>
    </li>
  );
}
