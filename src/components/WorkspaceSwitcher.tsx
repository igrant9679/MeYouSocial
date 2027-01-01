"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

// Workspace <select> for users who belong to more than one company. Submits
// its enclosing server-action form on change — same pattern as ChannelSwitcher.
// Each other workspace says what needs this person there and their unread
// notifications, and switching keeps the section being looked at (E-SHL-05).
//
// The platform operator (super admin) also gets a "New workspace" entry. It is
// NOT a workspace value: choosing it navigates rather than submitting, so the
// switch action never receives an id it would reject. `canCreate` only decides
// whether the option is OFFERED — `createWorkspaceAction` re-checks the
// operator server-side, which is the actual boundary.

const NEW_WORKSPACE = "__new_workspace__";

export function WorkspaceSwitcher({
  workspaces,
  activeId,
  canCreate = false,
}: {
  workspaces: { id: string; name: string; badge?: { needsYou: number; unread: number } | null }[];
  activeId: string;
  canCreate?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const label = (w: (typeof workspaces)[number]) => {
    const parts = [w.badge?.needsYou ? `${w.badge.needsYou} need${w.badge.needsYou === 1 ? "s" : ""} you` : null, w.badge?.unread ? `${w.badge.unread} unread` : null].filter(Boolean);
    return parts.length ? `${w.name} — ${parts.join(" · ")}` : w.name;
  };
  // ⚠ What needs this person, never unread notices with it: 5 decisions and 111 old notices read "116 elsewhere" in red.
  const elsewhere = workspaces.filter((w) => w.id !== activeId).reduce((n, w) => n + (w.badge?.needsYou ?? 0), 0);
  // …but a mention in another workspace, with nothing else waiting there, still shows, quietly.
  const news = workspaces.filter((w) => w.id !== activeId).reduce((n, w) => n + (w.badge?.unread ?? 0), 0);

  return (
    <span className="inline-flex items-center gap-1.5">
      <input type="hidden" name="back" value={pathname ?? ""} />
      <span className="relative inline-flex items-center" title="Switch workspace">
        {/* ⚠ The key: the box keeps its own value, and a switch made elsewhere (the Inbox's All workspaces, a record in
            another workspace) left the old workspace's name standing at the top of the new one. */}
        <select
          key={activeId}
          name="workspaceId"
          defaultValue={activeId}
          onChange={(e) => {
            if (e.currentTarget.value === NEW_WORKSPACE) {
              // Restore the real selection before navigating, so coming back
              // (browser back) doesn't leave "+ New workspace…" showing as the
              // current workspace.
              e.currentTarget.value = activeId;
              router.push("/onboarding/workspace");
              return;
            }
            e.currentTarget.form?.requestSubmit();
          }}
          aria-label="Switch workspace"
          className="appearance-none bg-transparent border-0 pl-1 pr-5 cursor-pointer rounded font-mono text-sm font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2 max-w-[200px] truncate [field-sizing:content]"
        >
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>{w.id === activeId ? w.name : label(w)}</option>
          ))}
          {canCreate && (
            // Grouped and labelled so it reads as an action, not another company.
            <optgroup label="Platform admin">
              <option value={NEW_WORKSPACE}>+ New workspace…</option>
            </optgroup>
          )}
        </select>
        <ChevronDown className="w-3.5 h-3.5 text-[var(--mute)] pointer-events-none absolute right-0" aria-hidden />
      </span>
      {elsewhere > 0 && (
        <Link href="/inbox?view=all" prefetch={false} className="font-mono text-2xs px-2 py-1 rounded-full shrink-0 hover:underline" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} title={`${elsewhere} thing${elsewhere === 1 ? " needs" : "s need"} you in your other workspaces — press to see ${elsewhere === 1 ? "it" : "them all"}`} data-elsewhere>
          {elsewhere} elsewhere
        </Link>
      )}
      {elsewhere === 0 && news > 0 && (
        <span className="font-mono text-micro px-1.5 py-0.5 rounded-full shrink-0 bg-[var(--panel)] text-[var(--mute)]" title={`${news} unread notice${news === 1 ? "" : "s"} in your other workspaces — open the list to see where`} data-news-elsewhere>
          {news} unread<span className="hidden sm:inline"> elsewhere</span>
        </span>
      )}
    </span>
  );
}
