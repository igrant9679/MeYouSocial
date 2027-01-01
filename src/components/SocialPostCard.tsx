import Link from "next/link";
import {
  Send, Copy, RotateCw, Check, X, Pencil, Tags, ListPlus, Megaphone, Recycle, ShieldCheck, Eye, Clock, MessageSquare,
} from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { toZonedInput } from "@/lib/social/slots";
import { formatZonedMoment, zoneLabel } from "@/lib/zoned-dates";
import type { ThreadNote } from "@/lib/social/post-comments";
import { DeleteButton } from "@/components/DeleteButton";
import { MediaThumb } from "@/components/MediaThumb";
import { DELETABLE_POST_STATUSES } from "@/lib/social/post-lists";
import { storage } from "@/lib/storage";
import { networkFor } from "@/lib/social/networks";
import { formatLabel } from "@/lib/social/platform-options";
import { mayHavePosted } from "@/lib/social/unknown-outcome";
import {
  addSocialPostCommentAction,
  approveSocialPostAction,
  requestChangesSocialPostAction,
  submitForApprovalAction,
} from "@/app/actions/social-workflow";
import { queueSocialPostAction } from "@/app/actions/social-slots";
import {
  publishNowAction,
  cancelScheduledAction,
  duplicateSocialPostAction,
} from "@/app/actions/social";
import { EmptyState } from "@/components/EmptyState";

/**
 * The post card, and the small shared chrome around it.
 *
 * Extracted from the old single-page /social when the section became a set of
 * tabs: Overview, Calendar, Approvals and Performance all render posts, and a
 * card that drifts between them would show different controls for the same post
 * depending on where you happened to be standing.
 *
 * Server component on purpose — every control is a server-action form. The one
 * client island is the shared DeleteButton, for its confirmation step.
 */

export const STATUS_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  scheduled: { bg: "var(--blue-soft)", fg: "var(--blue-on)", label: "scheduled" },
  publishing: { bg: "var(--amber-soft)", fg: "var(--amber-on)", label: "publishing" },
  posted: { bg: "var(--green-soft)", fg: "var(--green-on)", label: "posted" },
  partial: { bg: "var(--amber-soft)", fg: "var(--amber-on)", label: "partly posted" },
  failed: { bg: "var(--rose-soft)", fg: "var(--rose-on)", label: "failed" },
  draft: { bg: "var(--panel)", fg: "var(--mute)", label: "draft" },
};

export type PostRow = {
  id: string;
  text: string;
  mediaKeys: string;
  status: string;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  topic: { name: string } | null;
  campaign: { name: string; color: string | null } | null;
  category: string | null;
  evergreen: boolean;
  recycleEveryDays: number;
  timesRecycled: number;
  recycledFrom: { id: string } | null;
  approval: string | null;
  reviewNote: string | null;
  targets: {
    id: string; provider: string; accountName: string | null; text: string | null;
    mediaKeys: string | null; status: string; error: string | null; subFormat: string | null; options?: string | null;
  }[];
};

/** The image keys a JSON key array holds ([] for null/malformed). */
export function listKeys(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** Thumbnail strip for stored media keys; a picture opens full size in a new tab, a video plays over the page. `videos` is `videosAmong`'s answer. */
export function MediaThumbs({ keys, videos, size = "h-20 w-20" }: { keys: string[]; videos: Record<string, number | null>; size?: string }) {
  if (!keys.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {keys.map((k) => (
        <MediaThumb key={k} opens src={storage.url(k)} video={k in videos} alt={k in videos ? "Post video" : "Post image"} className={`${size} rounded-lg object-cover border border-[var(--line)]`} />
      ))}
    </div>
  );
}

export function PostCard({
  post, videos, canQueue = false, timeZone, isAdmin = false, approvalOn = false, returnTo, readOnly = false, selectForm, thread,
}: {
  /** The bulk review form a pending post's box belongs to (Approvals, E-SOC-02). Admins only. */
  selectForm?: string;
  /** The post's review thread; given, the card shows it with a box to add to it (E-SOC-02). */
  thread?: ThreadNote[];
  /** A viewer's card: the result link only, no actions (MEA-10). */
  readOnly?: boolean;
  post: PostRow;
  /** Which of its files are videos (`videosAmong`). */
  videos: Record<string, number | null>;
  canQueue?: boolean; timeZone: string; isAdmin?: boolean; approvalOn?: boolean;
  /** Where a delete lands (the page showing the card). */
  returnTo?: string;
}) {
  const s = STATUS_STYLE[post.status] ?? STATUS_STYLE.draft;
  const when = post.scheduledAt ?? post.publishedAt;
  const canRetry = post.status === "failed" || post.status === "partial";
  // Legs whose send timed out or was interrupted may be live already — say so
  // beside Retry instead of offering a blind re-send.
  const unsure = canRetry
    ? [...new Set(post.targets.filter((t) => t.status === "failed" && mayHavePosted(t.error)).map((t) => networkFor(t.provider)?.label ?? t.provider))]
    : [];
  const held = post.approval === "pending" || post.approval === "changes";
  // Held posts hide the send buttons — the server refuses anyway, but showing
  // controls that always fail reads as broken rather than as governed.
  const unsent = (post.status === "draft" || post.status === "scheduled") && !held;
  return (
    <div className="card">
      <div className="flex items-center gap-2 flex-wrap mb-1.5">
        {selectForm && isAdmin && post.approval === "pending" && (
          <input type="checkbox" name="sel" value={post.id} form={selectForm} aria-label="Select this post" />
        )}
        <span className="font-mono text-micro uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: s.bg, color: s.fg }}>{s.label}</span>
        {post.approval === "pending" && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
            <ShieldCheck className="w-2.5 h-2.5" /> awaiting approval
          </span>
        )}
        {post.approval === "changes" && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" title={post.reviewNote ?? undefined} style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
            <ShieldCheck className="w-2.5 h-2.5" /> changes requested
          </span>
        )}
        {post.topic && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
            <Tags className="w-2.5 h-2.5" /> {post.topic.name}
          </span>
        )}
        {post.campaign && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
            <Megaphone className="w-2.5 h-2.5" /> {post.campaign.name}
          </span>
        )}
        {post.category && (
          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }}>
            {post.category}
          </span>
        )}
        {post.evergreen && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" title={`Recycles every ${post.recycleEveryDays} days${post.timesRecycled ? ` · recycled ${post.timesRecycled}×` : ""}`} style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
            <Recycle className="w-2.5 h-2.5" /> evergreen
          </span>
        )}
        {post.recycledFrom && (
          <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full" title="Automatically recycled from an evergreen post" style={{ background: "var(--panel)", color: "var(--mute)" }}>
            <Recycle className="w-2.5 h-2.5" /> recycled
          </span>
        )}
        {when && (
          <span className="font-mono text-2xs text-[var(--mute)]">
            {post.scheduledAt ? "for " : "at "}
            {when.toLocaleString("en-GB", { timeZone, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
        <span className="flex-1" />
        {readOnly ? (
          <Link href={`/social/${post.id}`} className="btn sm" title="Each network's result, link and error">
            <Eye className="w-3.5 h-3.5" />
          </Link>
        ) : (<>
        {/* Approval decisions — admin only, on held posts. */}
        {post.approval === "pending" && isAdmin && (
          <>
            <form action={approveSocialPostAction}>
              <input type="hidden" name="id" value={post.id} />
              <button className="btn sm primary" title={post.scheduledAt ? "Approve — it keeps its requested time" : "Approve — it becomes a normal draft"}>
                <Check className="w-3.5 h-3.5" /> Approve
              </button>
            </form>
            <details className="relative">
              <summary className="btn sm list-none cursor-pointer" title={`Approve it for a time you pick (${timeZone})`}><Clock className="w-3.5 h-3.5" /> For a time…</summary>
              <form action={approveSocialPostAction} className="absolute z-10 mt-1 card !p-2 flex items-center gap-1.5 text-xs whitespace-nowrap">
                <input type="hidden" name="id" value={post.id} />
                <input type="datetime-local" name="at" required defaultValue={post.scheduledAt ? toZonedInput(post.scheduledAt, timeZone) : undefined} aria-label={`Approve for this time, ${timeZone}`} className="text-xs" />
                <span className="text-micro text-[var(--mute)]">{zoneLabel(timeZone)}</span>
                <SubmitButton className="btn sm primary" pendingText="Approving…">Approve for then</SubmitButton>
              </form>
            </details>
            <form action={requestChangesSocialPostAction} className="inline-flex items-center gap-1">
              <input type="hidden" name="id" value={post.id} />
              <input name="note" placeholder="What needs to change?" maxLength={500} className="text-xs w-44 border border-[var(--line-2)] rounded-lg px-1.5 py-1" />
              <button className="btn sm" title="Send it back with a note"><X className="w-3.5 h-3.5" /> Request changes</button>
            </form>
          </>
        )}
        {/* A pre-workflow draft enters review here. */}
        {approvalOn && !isAdmin && post.approval === null && (post.status === "draft" || post.status === "scheduled") && (
          <form action={submitForApprovalAction}>
            <input type="hidden" name="id" value={post.id} />
            <button className="btn sm" title="Send to an admin for approval"><ShieldCheck className="w-3.5 h-3.5" /> Submit for approval</button>
          </form>
        )}
        {/* Queue = the schedule picks the time. Always available without a
            drag, which is what keeps calendar DnD an enhancement. */}
        {unsent && canQueue && !(approvalOn && !isAdmin && post.approval === null) && (
          <form action={queueSocialPostAction}>
            <input type="hidden" name="id" value={post.id} />
            <button className="btn sm" title="Move to the next free slot on the posting schedule">
              <ListPlus className="w-3.5 h-3.5" /> Queue
            </button>
          </form>
        )}
        {unsent && !(approvalOn && !isAdmin) && (
          <form action={publishNowAction}>
            <input type="hidden" name="id" value={post.id} />
            <button className="btn sm" title="Publish immediately"><Send className="w-3.5 h-3.5" /> Post now</button>
          </form>
        )}
        {canRetry && (
          <form action={publishNowAction}>
            <input type="hidden" name="id" value={post.id} />
            <button className="btn sm" title={unsure.length ? `Check ${unsure.join(", ")} first — the send there timed out and may have posted` : "Retry the legs that failed"}><RotateCw className="w-3.5 h-3.5" /> Retry</button>
          </form>
        )}
        {unsure.length > 0 && (
          <span className="basis-full text-2xs" style={{ color: "var(--amber-on)" }}>
            We never heard back from {unsure.join(", ")} — {unsure.length === 1 ? "it" : "they"} may have posted. Check {unsure.length === 1 ? "that network" : "those networks"} before you retry, or it may go out twice.
          </span>
        )}
        {post.status === "scheduled" && (
          <form action={cancelScheduledAction}>
            <input type="hidden" name="id" value={post.id} />
            <button className="btn sm" title="Move to drafts">Cancel</button>
          </form>
        )}
        {/* Held posts stay EDITABLE — editing is how changes-requested gets
            answered; it resubmits automatically. Only sending is locked. */}
        {(post.status === "draft" || post.status === "scheduled") && (
          <Link href={`/social/${post.id}/edit`} className="btn sm" title={held ? "Edit and resubmit for approval" : "Edit text, targets, schedule"}>
            <Pencil className="w-3.5 h-3.5" /> Edit
          </Link>
        )}
        <form action={duplicateSocialPostAction}>
          <input type="hidden" name="id" value={post.id} />
          <button className="btn sm" title="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
        </form>
        {!(post.status === "draft" || post.status === "scheduled") && (
          <Link href={`/social/${post.id}`} className="btn sm" title="Each network's result, link and error">
            <Eye className="w-3.5 h-3.5" />
          </Link>
        )}
        {/* Sent and sending posts are the record — no delete (SOC-20). */}
        {DELETABLE_POST_STATUSES.includes(post.status) && (
          <DeleteButton kind="socialPost" id={post.id} name={post.text.replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)"} returnTo={returnTo} iconOnly />
        )}
        </>)}
      </div>
      <p className="text-sm text-[var(--slate)] whitespace-pre-wrap mb-1">{post.text || <span className="text-[var(--mute)] italic">(image only)</span>}</p>
      {post.approval === "changes" && post.reviewNote && !thread?.some((c) => c.kind === "changes" && c.body === post.reviewNote) && (
        <p className="text-xs rounded-lg px-2 py-1.5 mb-2" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
          Reviewer: {post.reviewNote}
        </p>
      )}
      {thread && <PostThread postId={post.id} thread={thread} timeZone={timeZone} back={returnTo ?? "/social/approvals"} />}
      {listKeys(post.mediaKeys).length > 0 && (
        <div className="mb-2">
          <MediaThumbs keys={listKeys(post.mediaKeys)} videos={videos} />
        </div>
      )}
      {/* Per-network overrides — customized text and/or images. */}
      {post.targets.some((t) => t.text || t.mediaKeys) && (
        <div className="flex flex-col gap-1 mb-2">
          {post.targets.filter((t) => t.text || t.mediaKeys).map((t) => {
            const net = networkFor(t.provider);
            const imgs = listKeys(t.mediaKeys);
            return (
              <div key={t.id} className="text-xs text-[var(--slate)] border-l-2 pl-2" style={{ borderColor: net?.color ?? "var(--line-2)" }}>
                <span className="font-mono text-micro uppercase tracking-wider mr-1" style={{ color: net?.color ?? "var(--mute)" }}>{net?.label ?? t.provider}</span>
                {t.text ? <span className="whitespace-pre-wrap">{t.text}</span> : <span className="text-[var(--mute)] italic">base text</span>}
                {imgs.length > 0 && (
                  <div className="mt-1">
                    <MediaThumbs keys={imgs} videos={videos} size="h-10 w-10" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {post.targets.map((t) => {
          const net = networkFor(t.provider);
          const posted = t.status === "posted";
          const failed = t.status === "failed";
          return (
            <span key={t.id} className="inline-flex items-center gap-1 text-micro font-mono px-1.5 py-0.5 rounded-full border"
              style={{ borderColor: net?.color ?? "var(--line-2)" }}
              title={t.error ?? undefined}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
              {net?.label ?? t.provider}
              {formatLabel(t.provider, t.subFormat, t.options) && (
                <span style={{ color: net?.color ?? "var(--mute)" }}>· {formatLabel(t.provider, t.subFormat, t.options)}</span>
              )}
              {(t.text || t.mediaKeys) && <Pencil className="w-2.5 h-2.5" style={{ color: "var(--mute)" }} />}
              {posted && <Check className="w-3 h-3" style={{ color: "var(--green-on)" }} />}
              {failed && <X className="w-3 h-3" style={{ color: "var(--rose-on)" }} />}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** A post's review thread (E-SOC-02): oldest first, open while it's short, and a box to add to it. */
export function PostThread({ postId, thread, timeZone, back, open }: { postId: string; thread: ThreadNote[]; timeZone: string; back: string; open?: boolean }) {
  return (
    <details className="mb-2" open={open ?? (thread.length > 0 && thread.length <= 3)}>
      <summary className="text-2xs cursor-pointer text-[var(--mute)] inline-flex items-center gap-1">
        <MessageSquare className="w-3 h-3" /> {thread.length === 0 ? "Comment" : `Comments · ${thread.length}`}
      </summary>
      {thread.length > 0 && (
        <ul className="flex flex-col gap-1.5 mt-1.5">
          {thread.map((c) => (
            <li key={c.id} className="text-xs border-l-2 pl-2" style={{ borderColor: c.kind === "changes" ? "var(--rose)" : "var(--line-2)" }}>
              <b>{c.author}</b>{" "}
              <span className="text-micro text-[var(--mute)]">{formatZonedMoment(c.createdAt, timeZone)}{c.kind === "changes" ? " · asked for changes" : ""}</span>
              <p className="whitespace-pre-wrap m-0">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form data-keep={`post-comment:${postId}`} action={addSocialPostCommentAction} className="flex items-end gap-1.5 mt-1.5">
        <input type="hidden" name="id" value={postId} />
        <input type="hidden" name="back" value={back} />
        <textarea name="body" rows={1} required maxLength={1000} placeholder="A note for the author or the reviewers" aria-label="Comment" className="flex-1 text-xs" />
        <SubmitButton className="btn sm" pendingText="…">Comment</SubmitButton>
      </form>
    </details>
  );
}

export function Section({ icon, title, count }: { icon: React.ReactNode; title: string; count: number }) {
  return (
    <div className="flex items-center gap-2 mb-2 mt-6">
      {icon}
      <h2 className="font-mono font-bold text-sm">{title}</h2>
      <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }}>{count}</span>
    </div>
  );
}

/**
 * ⚠ `text`-only until 2026-09-20, which made a next step structurally
 * impossible on every social surface that used it (audit B6). `to`/`cta` are
 * optional so existing callers are unchanged.
 */
export function Empty({ text, note, to, cta }: { text: string; note?: string; to?: string; cta?: string }) {
  return (
    <div className="mb-2">
      <EmptyState line={text} note={note} action={to && cta ? { label: cta, href: to } : null} />
    </div>
  );
}

export function Banner({ kind, text }: { kind: "ok" | "err"; text: string }) {
  const ok = kind === "ok";
  return (
    <div className="card mb-4 flex items-center gap-2 text-sm" style={{ background: ok ? "var(--green-soft)" : "var(--rose-soft)", borderColor: ok ? "var(--green)" : "var(--rose)" }}>
      {ok ? <Check className="w-4 h-4 shrink-0" style={{ color: "var(--green-on)" }} /> : <X className="w-4 h-4 shrink-0" style={{ color: "var(--rose-on)" }} />}
      {text}
    </div>
  );
}

/** The page heading every Social tab shares. */
export function SocialHeader({
  icon, title, blurb, children, wrap,
}: {
  icon: React.ReactNode; title: string; blurb: string; children?: React.ReactNode;
  /** The page's buttons drop under the title when the line can't hold them (Media, 2026-12-09); off elsewhere. */
  wrap?: boolean;
}) {
  return (
    // ONE COMPACT LINE since 2026-12-05 (the owner's "I love the new design. Roll it out throughout the app"): a
    // small icon tile, the page's name and its one-sentence blurb on the same line (the blurb wraps under on a
    // narrow screen), the page's own buttons at the right — so the work starts higher on every page that uses it.
    <div className={`flex items-center gap-3 mb-3${wrap ? " flex-wrap" : ""}`} data-page-head>
      <span className="w-9 h-9 rounded-xl grid place-items-center flex-shrink-0 [&_svg]:w-5 [&_svg]:h-5" style={{ background: "var(--purple-soft)", color: "var(--purple-on)" }}>
        {icon}
      </span>
      <div className={`${wrap ? "flex-[1_1_16rem] sm:flex-[1_1_24rem]" : "flex-1"} min-w-0 flex items-baseline gap-x-3 flex-wrap`}>
        <h1 className="font-mono font-bold text-xl leading-tight m-0">{title}</h1>
        <p className="text-xs text-[var(--mute)] m-0">{blurb}</p>
      </div>
      {children}
    </div>
  );
}
