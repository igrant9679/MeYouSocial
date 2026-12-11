import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowRight, Film } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { setProjectStatusAction } from "@/app/actions/production";
import { SHOT_SOURCE, shotSection } from "@/lib/shot-list";
import { MINE_CHIPS, queueHref, queueOpen, readQueueState, shootDay, shotsToFilm } from "@/lib/production-tabs-view";

// Film Queue: projects in Recording, grouped by shoot day (publishDate).
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line, chips Everyone's · Mine with counts,
// the projects listed under their shoot day with how many shots are left, and the one pressed opened beside them
// (`open`, the first while none is) with its shot list (E-VID-09: a shot is filmed once a file is attached) and its ONE
// filled button, Move to Edit Bay (editors: the action needs one).

const PATH = "/production/film-queue";
const dayLabel = (day: string) =>
  day === "Unscheduled" ? day : new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function FilmQueuePage({ searchParams }: { searchParams: Promise<{ mine?: string; open?: string }> }) {
  const { workspace, user, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const view = readQueueState(await searchParams);

  const all = await db.contentProject.findMany({
    where: { channel: { workspaceId: workspace.id }, status: "recording" },
    include: {
      channel: { select: { name: true, accentColor: true } },
      script: { select: { id: true } },
      assignees: { select: { userId: true } },
      assetLinks: { include: { asset: true } },
    },
    orderBy: { publishDate: { sort: "asc", nulls: "last" } },
  });
  const mineList = all.filter((p) => p.assignees.some((a) => a.userId === user.id));
  const projects = view.mine ? mineList : all;
  const opened = queueOpen(projects, view.open);

  const groups = new Map<string, typeof projects>();
  for (const p of projects) {
    const key = shootDay(p.publishDate);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const shotsLeft = projects.reduce((n, p) => n + shotsToFilm(p.assetLinks.map((al) => al.asset)), 0);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Film Queue</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {all.length === 0
              ? "The projects at the recording stage land here, grouped by shoot day."
              : `${all.length} project${all.length === 1 ? "" : "s"} to film, by shoot day${shotsLeft > 0 ? ` — ${shotsLeft} shot${shotsLeft === 1 ? "" : "s"} still to film` : ""}.`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3" data-fq-chips>
        {MINE_CHIPS.map(([k, label]) => {
          const on = (k === "mine") === view.mine;
          return (
            <Link key={k} href={queueHref(PATH, { mine: k === "mine" })} scroll={false} aria-current={on ? "true" : undefined}
              className="btn sm !rounded-full" style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
              {label} <span className="tabular-nums text-2xs font-bold">{k === "mine" ? mineList.length : all.length}</span>
            </Link>
          );
        })}
      </div>

      {projects.length === 0 ? (
        <div className="card text-center py-12">
          <p className="text-sm text-[var(--mute)] m-0">{view.mine && all.length > 0 ? "Nothing to film is assigned to you." : "Nothing to film today."}</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="card !py-1.5 flex-[1_1_26rem] min-w-0" data-fq-list>
            {[...groups.entries()].map(([day, list]) => (
              <section key={day}>
                <h2 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] mt-2 mb-1">{dayLabel(day)}</h2>
                {list.map((p) => {
                  const on = opened?.id === p.id;
                  const left = shotsToFilm(p.assetLinks.map((al) => al.asset));
                  return (
                    <Link key={p.id} href={queueHref(PATH, { mine: view.mine, open: p.id })} scroll={false} aria-current={on ? "true" : undefined}
                      className="flex items-center gap-2 py-2 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)]"
                      style={on ? { background: "var(--accent-soft)" } : undefined} data-fq-row={p.id}>
                      <span className="w-7 h-7 rounded-lg text-white grid place-items-center text-micro font-mono font-bold shrink-0" style={{ background: p.channel.accentColor ?? "var(--accent-strong)" }}>
                        {p.channel.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold truncate">{p.title}</span>
                        <span className="block text-2xs text-[var(--mute)] truncate">{p.channel.name}</span>
                      </span>
                      {p.assetLinks.length > 0 && (
                        <span className="font-mono text-micro text-[var(--mute)] shrink-0 inline-flex items-center gap-1" title="Shots left to film">
                          <Film className="w-3 h-3" /> {left === 0 ? "all filmed" : `${left} to film`}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </section>
            ))}
          </div>

          {opened && (() => {
            const filmed = (a: { url: string | null; uploadKey: string | null }) => !!(a.url || a.uploadKey);
            const toFilm = shotsToFilm(opened.assetLinks.map((al) => al.asset));
            return (
              <div className="card flex-[1_1_22rem] min-w-0 md:sticky md:under-strip flex flex-col gap-2" data-fq-open={opened.id}>
                <div className="flex items-start gap-2">
                  {opened.script ? (
                    <Link href={`/scripts/${opened.script.id}`} className="text-sm font-semibold flex-1 hover:text-[var(--accent-on)]">{opened.title}</Link>
                  ) : (
                    <h2 className="text-sm font-semibold flex-1 m-0">{opened.title}</h2>
                  )}
                  <Link href={`/production/projects/${opened.id}`} className="text-2xs underline shrink-0" style={{ color: "var(--accent-on)" }}>Open the project</Link>
                </div>
                <p className="text-2xs text-[var(--mute)] m-0">{opened.channel.name} · {dayLabel(shootDay(opened.publishDate))}</p>
                {opened.assetLinks.length > 0 ? (
                  <div data-film-shots={toFilm}>
                    <h3 className="text-xs font-semibold m-0 mb-1 flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5" /> Shot list — {toFilm} to film{opened.assetLinks.length > toFilm ? `, ${opened.assetLinks.length - toFilm} done` : ""}
                    </h3>
                    <ul className="m-0 p-0 text-2xs list-none">
                      {opened.assetLinks.map((al) => {
                        const sec = al.asset.source === SHOT_SOURCE ? shotSection(al.asset.tags) : "";
                        return (
                          <li key={al.id} className="py-0.5" style={filmed(al.asset) ? { opacity: 0.55, textDecoration: "line-through" } : undefined}>
                            · {sec && <span className="text-[var(--mute)]">{sec}: </span>}{al.asset.name}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : (
                  <p className="text-2xs text-[var(--mute)] m-0">No shot list: mark shots in the script and they appear here.</p>
                )}
                {editor && (
                  <form action={setProjectStatusAction} className="mt-1">
                    <input type="hidden" name="id" value={opened.id} />
                    <input type="hidden" name="status" value="editing" />
                    <SubmitButton className="btn primary sm flex items-center gap-1.5">Move to Edit Bay <ArrowRight className="w-3.5 h-3.5" /></SubmitButton>
                  </form>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
