import Link from "next/link";
import { DeleteButton } from "@/components/DeleteButton";
import { BookOpen, Plus } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { formatDay } from "@/lib/zoned-dates";
import { readWikiState, wikiHref } from "@/lib/production-tabs-view";

// Wiki of process docs, SOPs, reference guides.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line with ONE filled New page (editors), chips
// All · each channel with counts (shown with two or more choices), then the pages. Delete shows to editors only — the
// action needs one (it showed to viewers and failed for them).

export default async function WikiPage({ searchParams }: { searchParams: Promise<{ channelId?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const { channelId } = readWikiState(await searchParams);
  const [everything, channels] = await Promise.all([
    db.wikiDoc.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { updatedAt: "desc" },
      include: { channel: { select: { name: true, accentColor: true } } },
    }),
    db.channel.findMany({ where: { workspaceId: workspace.id } }),
  ]);
  const docs = channelId ? everything.filter((d) => d.channelId === channelId) : everything;
  const perChannel = new Map<string, number>();
  for (const d of everything) if (d.channelId) perChannel.set(d.channelId, (perChannel.get(d.channelId) ?? 0) + 1);
  const chips: Array<{ id: string | null; name: string; n: number }> = [
    { id: null, name: "All", n: everything.length },
    ...channels.map((c) => ({ id: c.id, name: c.name, n: perChannel.get(c.id) ?? 0 })),
  ];

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Wiki</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {everything.length === 0
              ? "The team's process docs, how-tos and reference pages, for the workspace or one channel."
              : `${everything.length} process doc${everything.length === 1 ? "" : "s"} and how-tos, newest change first.`}
          </p>
        </div>
        {editor && <Link href="/production/wiki/new" className="btn primary sm whitespace-nowrap flex items-center gap-1.5" data-wiki-new><Plus className="w-3.5 h-3.5" /> New page</Link>}
      </div>

      {chips.length > 2 && everything.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3" data-wiki-chips>
          {chips.map((c) => {
            const on = c.id === channelId;
            return (
              <Link key={c.id ?? "all"} href={wikiHref(c.id)} scroll={false} aria-current={on ? "true" : undefined}
                className="btn sm !rounded-full" style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={c.id ?? "all"}>
                {c.name} <span className="tabular-nums text-2xs font-bold">{c.n}</span>
              </Link>
            );
          })}
        </div>
      )}

      <ul className="m-0 p-0 grid grid-cols-1 md:grid-cols-2 gap-3" data-wiki-list>
        {docs.length === 0 && <li className="col-span-full text-center py-10 text-sm text-[var(--mute)] list-none">{everything.length === 0 ? "No docs yet." : "No doc for this channel yet."}</li>}
        {docs.map((d) => (
          <li key={d.id} className="card hover:shadow-md transition list-none">
            {/* Delete outside the Link — a form inside an anchor navigates. */}
            <Link href={`/production/wiki/${d.id}`} className="block">
              <div className="flex items-center gap-2 mb-1">
                <BookOpen className="w-4 h-4" style={{ color: d.channel?.accentColor ?? "var(--indigo-on)" }} />
                <h2 className="font-semibold text-sm flex-1 m-0">{d.title}</h2>
              </div>
              <div className="text-xs text-[var(--mute)] line-clamp-2">{d.body.slice(0, 200) || "—"}</div>
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] mt-2">{d.channel?.name ?? "Workspace"} · {formatDay(new Date(d.updatedAt))}</div>
            </Link>
            {editor && (
              <div className="mt-2">
                <DeleteButton kind="wikiDoc" id={d.id} name={d.title} returnTo={wikiHref(channelId)} iconOnly />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
