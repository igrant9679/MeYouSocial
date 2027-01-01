import Link from "next/link";
import { Lightbulb } from "lucide-react";
import type { Role } from "@prisma/client";
import { bringBackUnusedAction, putAwayUnusedAction } from "@/app/actions/not-in-use";
import { SubmitButton } from "@/components/SubmitButton";
import { NOT_IN_USE_AT, type Unused } from "@/lib/not-in-use";
import { unusedList } from "@/lib/not-in-use-data";

/**
 * Not in use yet (lib/not-in-use.ts): beside the Inbox's queue the first one only, on How things are all of them. Each
 * says what it would do here, what it costs and where to switch it on; the switch itself is on that page. Renders nothing
 * when nothing is left.
 */
export async function NotInUse({ workspaceId, userId, role, first }: { workspaceId: string; userId: string; role: Role; /** Beside the queue, whose address this is: one row only. */ first?: string }) {
  const { rows, hidden } = await unusedList(workspaceId, { id: userId, role });
  if (!rows.length && (first != null || !hidden)) return null;
  const more = rows.length - 1;
  return (
    <section className={"card " + (first ? "!p-3" : "mb-6")} data-not-in-use={rows.length}>
      <h2 className="font-mono text-sm font-bold m-0 flex items-center gap-1.5">
        <Lightbulb className="w-4 h-4" style={{ color: "var(--violet-on)" }} aria-hidden /> Not in use yet
      </h2>
      {!first && <p className="text-xs text-[var(--mute)] m-0 mt-1">What this workspace has everything for and nobody has switched on. A line goes by itself once it is in use.</p>}
      {rows.length > 0 && (
        <ul className={"m-0 p-0 list-none " + (first ? "mt-2" : "mt-3 grid grid-cols-1 lg:grid-cols-2 gap-x-8")}>
          {(first ? rows.slice(0, 1) : rows).map((r) => <Row key={r.id} row={r} first={first} />)}
        </ul>
      )}
      {first && more > 0 && <Link href={NOT_IN_USE_AT} className="text-xs underline inline-block mt-2">{more === 1 ? "See one more" : `See ${more} more`}</Link>}
      {!first && hidden > 0 && (
        <form action={bringBackUnusedAction} className="mt-3 text-xs text-[var(--mute)] flex items-center gap-2 flex-wrap" data-not-in-use-hidden={hidden}>
          You put {hidden === 1 ? "one" : hidden} away. <SubmitButton className="btn sm" pendingText="…">Show {hidden === 1 ? "it" : "them"} again</SubmitButton>
        </form>
      )}
    </section>
  );
}

function Row({ row, first }: { row: Unused; first?: string }) {
  return (
    <li className={first ? "" : "border-t border-[var(--line)] py-3"} data-unused={row.id}>
      <div className="text-sm font-semibold">{row.title}</div>
      <p className="m-0 mt-0.5 text-xs text-[var(--mute)] leading-relaxed">{row.why} {row.cost}</p>
      <div className="mt-2 flex items-center gap-3 flex-wrap">
        <Link href={row.href} className="btn sm">{row.cta}</Link>
        <form action={putAwayUnusedAction}>
          <input type="hidden" name="id" value={row.id} />
          {first && <input type="hidden" name="back" value={first} />}
          <SubmitButton className="text-xs underline text-[var(--mute)] min-h-8" pendingText="Putting it away…" title={`Put away “${row.title}”, for you only`}>Not for us</SubmitButton>
        </form>
      </div>
    </li>
  );
}
