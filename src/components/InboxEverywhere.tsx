import { ArrowRight, Check } from "lucide-react";
import { Tag } from "@/components/IdeaChips";
import { EmptyState } from "@/components/EmptyState";
import { itemStatus, itemTag, itemTitle } from "@/components/InboxItem";
import { behindRows, SHUT_SAYS, SPACE_ROWS, waited, type Everywhere } from "@/lib/inbox-everywhere";
import type { ReadSpace } from "@/lib/inbox-everywhere-data";
import { openInboxInWorkspaceAction } from "@/app/actions/workspace-switch";

/**
 * The Inbox's "All workspaces" tab (2026-12-31): each workspace with something
 * waiting on this person, its first rows, and the way in. It decides nothing:
 * pressing a row switches to that workspace and opens the thing in its own
 * Inbox, where everything needed to decide it is.
 */
function Open({ space, item, className, children, label }: { space: ReadSpace; item?: string; className: string; children: React.ReactNode; label?: string }) {
  return (
    <form action={openInboxInWorkspaceAction} className="contents">
      <input type="hidden" name="workspaceId" value={space.id} />
      {item && <input type="hidden" name="at" value={item} />}
      <button type="submit" className={className} aria-label={label} data-open-space={space.id} data-open-item={item}>{children}</button>
    </form>
  );
}

export function InboxEverywhere({ all, here, now }: { all: Everywhere<ReadSpace>; here: string; now: number }) {
  return (
    <div className="flex flex-col gap-3 max-w-4xl" data-everywhere={all.total}>
      {all.total === 0 && (
        <EmptyState
          tone="clear"
          icon={<Check className="w-5 h-5" style={{ color: "var(--green-on)" }} />}
          line={all.shut.length ? "Nothing is waiting in the workspaces that could be read." : "Nothing is waiting on you in any of your workspaces."}
          note="Something new shows here, beside the workspace's name at the top, and in the bell."
          action={null}
        />
      )}
      {all.busy.map((s) => {
        const more = behindRows(s);
        return (
          <section key={s.id} className="card !p-3" aria-label={s.name} data-space={s.id}>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <h2 className="font-mono text-base font-bold m-0 min-w-0 break-words">{s.name}</h2>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full tabular-nums" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} data-space-waiting={s.waiting}>{s.waiting}</span>
              {s.id === here && <span className="text-xs text-[var(--mute)]">you are here</span>}
              <span className="flex-1" />
              <Open space={s} className="btn sm">Open its Inbox</Open>
            </div>
            <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
              {s.items.slice(0, SPACE_ROWS).map((i) => {
                const tag = itemTag(i);
                return (
                  <li key={i.key}>
                    <Open space={s} item={i.key} className="w-full text-left rounded-lg border border-[var(--line)] hover:border-[var(--blue)] bg-transparent px-3 py-2 flex items-center gap-3 cursor-pointer min-w-0">
                      <span className="flex-1 min-w-0 flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Tag hue={tag.hue}>{tag.label}</Tag>
                          <span className="text-xs text-[var(--mute)]">{itemStatus(i, s.timeZone, s.asked.get(i.key.slice(8)) ?? null)}</span>
                        </span>
                        <span className="text-sm font-semibold leading-snug break-words">{itemTitle(i)}</span>
                      </span>
                      <span className="text-xs text-[var(--mute)] shrink-0 whitespace-nowrap" title={i.kind === "article" || i.kind === "website" ? "When the article last changed" : "How long it has waited"}>{waited(i, now)}</span>
                      <ArrowRight className="w-4 h-4 shrink-0 text-[var(--mute)]" aria-hidden />
                    </Open>
                  </li>
                );
              })}
            </ul>
            {more > 0 && (
              <div className="text-xs text-[var(--mute)] mt-2" data-space-more={more}>
                And {more} more. <Open space={s} className="underline bg-transparent border-0 p-0 cursor-pointer text-[var(--ink)]" label={`See all ${s.waiting} in ${s.name}`}>See all {s.waiting}</Open>
              </div>
            )}
          </section>
        );
      })}
      {all.shut.map((s) => (
        <div key={s.id} className="rounded-xl border p-3 flex flex-wrap items-center gap-2 text-sm" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-space-shut={s.shut}>
          <span className="flex-1 min-w-48"><b>{s.name}</b> {SHUT_SAYS[s.shut!]}</span>
          <Open space={s} className="btn sm">Open</Open>
        </div>
      ))}
      {all.total > 0 && all.quiet.length > 0 && (
        <p className="text-xs text-[var(--mute)] m-0" data-spaces-quiet={all.quiet.length}>Nothing waits on you in {all.quiet.map((s) => s.name).join(", ")}.</p>
      )}
    </div>
  );
}
