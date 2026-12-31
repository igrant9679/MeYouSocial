import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { canFollow } from "@/lib/role-links";
import { CARD_MAX, whatsNewDay, whatsNewFor } from "@/lib/whats-new";
import { dismissWhatsNewAction } from "@/app/actions/whats-new";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * The Inbox's "What's new" card (lib/whats-new.ts says which entries and why).
 *
 * Quiet by design: it renders nothing when there is nothing new for this person,
 * lists at most CARD_MAX entries, and "Got it" hides exactly the entries it listed
 * (never one the person hasn't seen; "Hide all N" says it takes the rest too) — for them, in every workspace, since a change
 * to the app is the same everywhere. Dismissals are read across all the person's
 * workspaces for that reason. A server component with a server-action form: no
 * JavaScript needed.
 *
 * `folded` (the Inbox's queue, 2026-12-06): the same card as ONE line that opens
 * — its count and the newest change's name — so reading matter never pushes the
 * item waiting for a decision off the first screen. Nothing else differs: the
 * same entries, the same "Got it".
 */
export async function WhatsNew({ userId, role, joinedAt, folded = false }: { userId: string; role: Role; joinedAt: Date; folded?: boolean }) {
  const dismissed = await db.elsieDismissal.findMany({ where: { userId, key: { startsWith: "new:" } }, select: { key: true } });
  const entries = whatsNewFor({
    now: new Date(),
    joinedAt,
    admin: role === "ADMIN",
    canOpen: (href) => canFollow(href, role),
    dismissed: new Set(dismissed.map((d) => d.key)),
  });
  if (!entries.length) return null;
  const shown = entries.slice(0, CARD_MAX);
  const more = entries.length - shown.length;

  const head = (
    <>
      <h2 id="whats-new-title" className="font-mono text-sm font-bold m-0 flex items-center gap-1.5">
        <Sparkles className="w-4 h-4" style={{ color: "var(--violet-on)" }} aria-hidden />{" "}What&apos;s new
      </h2>
      <span className="text-xs text-[var(--mute)]">
        {entries.length === 1 ? "One change to the app" : `${entries.length} changes to the app`} since you last looked
      </span>
    </>
  );
  const body = (
    <>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {shown.map((e) => (
          <li key={e.id} data-whats-new-entry={e.id}>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-sm font-semibold">{e.title}</span>
              <span className="text-2xs font-mono text-[var(--mute)]">{whatsNewDay(e)}</span>
            </div>
            <p className="m-0 text-xs text-[var(--mute)]">
              {e.body}
              {e.href && (
                <>
                  {" "}
                  <Link href={e.href} className="underline whitespace-nowrap">
                    {e.cta ?? "Open it"} →
                  </Link>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
      <form action={dismissWhatsNewAction} className="mt-3 flex items-center gap-3 flex-wrap">
        {shown.map((e) => (
          <input key={e.id} type="hidden" name="id" value={e.id} />
        ))}
        <SubmitButton className="btn sm" pendingText="Hiding…">
          {more > 0 ? "Got it, show the next" : "Got it, hide these"}
        </SubmitButton>
        <span className="text-xs text-[var(--mute)]">
          {more > 0 ? `${more} more after these. ` : ""}
          Every change stays in{" "}
          <Link href="/help?cat=whats-new" className="underline">
            Help → What&apos;s new
          </Link>
          .
        </span>
      </form>
      {more > 0 && (
        // Someone back after a month had 93 to press through, five at a time.
        <form action={dismissWhatsNewAction} className="mt-2">
          {entries.map((e) => (
            <input key={e.id} type="hidden" name="id" value={e.id} />
          ))}
          <SubmitButton className="btn sm" pendingText="Hiding…">{`Hide all ${entries.length}`}</SubmitButton>
        </form>
      )}
    </>
  );

  if (folded) {
    return (
      <details className="card !py-2 mb-3 group" data-whats-new={entries.length} data-whats-new-folded aria-labelledby="whats-new-title">
        <summary className="cursor-pointer list-none flex items-baseline gap-x-2 gap-y-1 flex-wrap">
          {head}
          <span className="text-xs min-w-0 flex-1 truncate">Newest: {shown[0].title}</span>
          <span className="text-xs underline text-[var(--mute)] group-open:hidden">Show</span>
          <span className="text-xs underline text-[var(--mute)] hidden group-open:inline">Hide</span>
        </summary>
        <div className="mt-2">{body}</div>
      </details>
    );
  }

  return (
    <section className="card mb-4" data-whats-new={entries.length} aria-labelledby="whats-new-title">
      <div className="flex items-baseline gap-2 flex-wrap mb-2">{head}</div>
      {body}
    </section>
  );
}
