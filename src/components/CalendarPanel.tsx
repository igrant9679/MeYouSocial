"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MoreHorizontal, Pencil, X } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { DeleteButton } from "@/components/DeleteButton";
import { MediaThumb } from "@/components/MediaThumb";
import { publishNowAction, duplicateSocialPostAction, unscheduleSocialPostAction } from "@/app/actions/social";
import { queueSocialPostAction } from "@/app/actions/social-slots";
import { submitForApprovalAction } from "@/app/actions/social-workflow";
import { closeLine, type NextDoor } from "@/lib/social/next-door";
import { approvalsHref } from "@/lib/social/approvals-view";
import { splitTitle } from "@/lib/social/post-list-view";
import { PANEL_TEXT, canMove, moveDefaults, panelActions, typeLabel, type ChipKind, type PanelContext, type PanelKey } from "@/lib/social/calendar-view";

/** What the panel shows of a post, beyond what the grid's chip needs. Built on the server (app/(app)/social/calendar). */
export type PanelFacts = {
  approval: string | null;
  /** The post sits on one of the posting schedule's slots: "Queued" rather than "Scheduled". */
  onSlot: boolean;
  /** The first picture's or video's address, which of the two it is, and how many there are. */
  picture: string | null;
  video: boolean;
  pictures: number;
  /** Each account it goes to: the network, its post type, and whether it carries its own text or pictures. */
  networks: Array<{ key: string; label: string; color: string | null; sub: string | null; custom: boolean }>;
  /** The accounts with their own text, word for word. */
  ownText: Array<{ key: string; label: string; text: string }>;
  /** "By Kira Sahara · added 30 Nov, 11:46 · Holiday/Special Days". */
  meta: string;
  /** Why it was sent back, when it was. */
  reviewNote: string | null;
};

export type PanelPost = {
  id: string;
  text: string;
  scheduledAt: string | null;
  status: string;
  kind: ChipKind;
  held?: "pending" | "changes";
} & PanelFacts;

const MENU_ITEM = "text-left px-3 py-2 rounded-md hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

/** A form for one of the post's server actions: the post's id and the calendar's address to come back to. */
function ActionForm({ action, id, back, className, pending, children, role, k }: {
  action: (fd: FormData) => Promise<void>;
  id: string;
  back: string;
  className: string;
  pending: string;
  children: React.ReactNode;
  role?: string;
  k: PanelKey;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <SubmitButton className={className} pendingText={pending} role={role} data-panel-action={k}>{children}</SubmitButton>
    </form>
  );
}

/**
 * The post pressed on the grid or the agenda, beside it (2026-12-08, the "Calendar" mock-up): when it goes and what
 * it is, its picture and words, where it goes and what it is filed under, Move to (a day and a time — the date box
 * each chip carried), and its actions: the buttons, then a ⋯ fold for the rest. Every action is the old post card's,
 * under its condition (`panelActions`); each comes back to `back`, the calendar as it was, with this post open.
 *
 * The ⋯ entries open IN the panel, not as a popover: the panel stays beside the month while the page scrolls, and a
 * popover would be cut off at its edge.
 */
export function CalendarPanel({ post, when, close, ctx, back, closedBack, tickedCount, onMove, onClose }: {
  post: PanelPost;
  /** When it goes, in the viewer's own clock, as the grid shows it. */
  when: string;
  /** Another workspace's post within the hour of it, on an account both use. */
  close: NextDoor | null;
  ctx: PanelContext;
  /** The calendar's address with this post open: where its actions come back to. */
  back: string;
  /** The same with nothing open: where a delete comes back to. */
  closedBack: string;
  /** How many ticked posts would move with it (0 when it isn't ticked with others). */
  tickedCount: number;
  onMove: (day: string, time: string) => void;
  onClose: () => void;
}) {
  const start = moveDefaults(post.scheduledAt);
  const [day, setDay] = useState(start.day);
  const [time, setTime] = useState(start.time);
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const { buttons, menu } = panelActions(post, ctx);
  const held = post.kind === "held";
  const { title, body } = splitTitle(post.text);
  const short = post.text.replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)";
  const editHref = `/social/${post.id}/edit?back=${encodeURIComponent(back)}`;

  // Escape folds the ⋯ entries back and returns to their button.
  useEffect(() => {
    if (!more) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMore(false);
      moreButton.current?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [more]);

  const tone = held
    ? post.held === "changes" ? { bg: "var(--rose-soft)", fg: "var(--rose-on)" } : { bg: "var(--amber-soft)", fg: "var(--amber-on)" }
    : post.kind === "scheduled" ? { bg: "var(--blue-soft)", fg: "var(--blue-on)" } : { bg: "var(--zebra)", fg: "var(--mute)" };

  const button = (k: PanelKey) => {
    switch (k) {
      case "approvals":
        return <Link key={k} href={approvalsHref(post.id)} className="btn sm !min-h-9" data-panel-action={k}>{PANEL_TEXT.approvals.label}</Link>;
      case "edit":
        return (
          <Link key={k} href={editHref} className="btn sm !min-h-9" data-panel-action={k} title={held ? "Edit and resubmit for approval" : "Edit text, accounts and time"}>
            <Pencil className="w-3.5 h-3.5" /> {held ? "Edit and resubmit" : PANEL_TEXT.edit.label}
          </Link>
        );
      case "publish":
        return <ActionForm key={k} k={k} action={publishNowAction} id={post.id} back={back} className="btn sm !min-h-9" pending="Posting…">{PANEL_TEXT.publish.label}</ActionForm>;
      case "submit":
        return <ActionForm key={k} k={k} action={submitForApprovalAction} id={post.id} back={back} className="btn sm !min-h-9" pending="Submitting…">{PANEL_TEXT.submit.label}</ActionForm>;
      case "retry":
        return <ActionForm key={k} k={k} action={publishNowAction} id={post.id} back={back} className="btn sm !min-h-9" pending="Retrying…">{PANEL_TEXT.retry.label}</ActionForm>;
      default:
        return null;
    }
  };

  const entry = (k: PanelKey) => {
    const words = (
      <>
        <span className="text-sm font-semibold">{PANEL_TEXT[k].label}</span>
        <span className="text-2xs text-[var(--mute)]">{PANEL_TEXT[k].hint}</span>
      </>
    );
    switch (k) {
      case "queue": return <ActionForm key={k} k={k} action={queueSocialPostAction} id={post.id} back={back} className={MENU_ITEM} pending="Queueing…" role="menuitem">{words}</ActionForm>;
      case "unschedule": return <ActionForm key={k} k={k} action={unscheduleSocialPostAction} id={post.id} back={back} className={MENU_ITEM} pending="Working…" role="menuitem">{words}</ActionForm>;
      case "duplicate": return <ActionForm key={k} k={k} action={duplicateSocialPostAction} id={post.id} back={back} className={MENU_ITEM} pending="Copying…" role="menuitem">{words}</ActionForm>;
      case "open": return <Link key={k} role="menuitem" href={`/social/${post.id}`} className={MENU_ITEM} data-panel-action={k}>{words}</Link>;
      case "delete":
        return (
          <div key={k} className="px-1 pt-1 border-t border-[var(--line)] mt-1" data-panel-action={k}>
            <DeleteButton kind="socialPost" id={post.id} name={short} returnTo={closedBack} className="btn sm w-full !justify-start" />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="card !p-3.5 flex flex-col gap-2.5" data-calendar-panel={post.id}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0 flex flex-col gap-1 items-start">
          <strong className="text-sm">{when}</strong>
          <span className="text-2xs font-semibold px-2 py-0.5 rounded-full" style={{ background: tone.bg, color: tone.fg }} data-panel-type>
            {typeLabel(post.kind, post.held, post.onSlot)}
          </span>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="w-9 h-9 grid place-items-center rounded-lg text-[var(--mute)] hover:bg-[var(--zebra)] shrink-0">
          <X className="w-4 h-4" />
        </button>
      </div>

      {close && post.scheduledAt && (
        <p className="m-0 text-xs rounded-md px-2 py-1.5" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-close-to>
          {`${closeLine(new Date(post.scheduledAt), close)} Move it if you don't want them together.`}
        </p>
      )}

      {post.picture && (
        <div className="flex flex-col">
          <MediaThumb key={post.picture} opens src={post.picture} video={post.video} alt={post.video ? "The post’s video" : "The post’s picture"} className="w-full max-h-48 object-cover rounded-lg border border-[var(--line)]" />
          {post.pictures > 1 && <span className="text-2xs text-[var(--mute)]">and {post.pictures - 1} more</span>}
        </div>
      )}

      <div className="flex flex-col gap-1">
        {title && <strong className="text-sm leading-snug">{title}</strong>}
        <p className="m-0 text-xs text-[var(--slate)] whitespace-pre-wrap max-h-60 overflow-y-auto">
          {body || <span className="italic text-[var(--mute)]">image only</span>}
        </p>
      </div>

      {post.held === "changes" && post.reviewNote && (
        <p className="m-0 text-xs rounded-lg px-2 py-1.5" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>Reviewer: {post.reviewNote}</p>
      )}

      {post.networks.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-panel-networks>
          {post.networks.map((n) => (
            <span key={n.key} className="inline-flex items-center gap-1 text-2xs font-semibold px-2 py-0.5 rounded-full border" style={{ borderColor: n.color ?? "var(--line-2)" }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: n.color ?? "var(--mute)" }} />
              {n.label}{n.sub ? ` · ${n.sub}` : ""}
              {n.custom && <Pencil className="w-2.5 h-2.5 text-[var(--mute)]" aria-label="its own text or pictures" />}
            </span>
          ))}
        </div>
      )}
      {post.ownText.length > 0 && (
        <details className="text-2xs">
          <summary className="cursor-pointer text-[var(--mute)]">Its own text for {post.ownText.map((o) => o.label).join(", ")}</summary>
          <div className="flex flex-col gap-1.5 mt-1.5">
            {post.ownText.map((o) => (
              <p key={o.key} className="m-0 text-xs whitespace-pre-wrap border-l-2 border-[var(--line-2)] pl-2"><b>{o.label}:</b> {o.text}</p>
            ))}
          </div>
        </details>
      )}
      <span className="text-2xs text-[var(--mute)]" data-panel-meta>{post.meta}</span>

      {canMove(post) && (
        <form
          className="flex flex-wrap items-end gap-1.5 pt-2.5 border-t border-[var(--line)]"
          onSubmit={(e) => { e.preventDefault(); if (day) onMove(day, time); }}
          data-panel-move
        >
          <label className="flex flex-col gap-1 text-2xs font-semibold">
            Move to
            <input type="date" value={day} required onChange={(e) => setDay(e.target.value)} className="text-xs border border-[var(--line-2)] rounded-lg px-2 min-h-9 bg-[var(--bg)]" />
          </label>
          <label className="flex flex-col gap-1 text-2xs font-semibold">
            <span className="sr-only">Time</span>
            <input type="time" value={time} required onChange={(e) => setTime(e.target.value)} className="text-xs border border-[var(--line-2)] rounded-lg px-2 min-h-9 bg-[var(--bg)]" />
          </label>
          <button type="submit" className="btn sm !min-h-9" disabled={!day}>Move</button>
          {tickedCount > 1 && <span className="basis-full text-2xs text-[var(--mute)]">The {tickedCount - 1} other ticked post{tickedCount === 2 ? "" : "s"} move{tickedCount === 2 ? "s" : ""} with it, by the same days and minutes.</span>}
        </form>
      )}

      <div className={`flex flex-wrap items-center gap-1.5 ${canMove(post) ? "" : "pt-2.5 border-t border-[var(--line)]"}`}>
        {buttons.map(button)}
        {menu.length > 0 && (
          <button
            ref={moreButton}
            type="button"
            className="btn sm !px-2 !min-h-9"
            aria-expanded={more}
            aria-label="More for this post"
            title="More for this post"
            onClick={() => setMore((m) => !m)}
            data-panel-more
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
      {more && (
        <div role="menu" aria-label="More for this post" className="flex flex-col rounded-lg border border-[var(--line-2)] p-1" data-panel-menu>
          {menu.map(entry)}
        </div>
      )}
    </div>
  );
}
