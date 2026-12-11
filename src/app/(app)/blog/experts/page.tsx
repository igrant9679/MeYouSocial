import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { createSmeProfileAction } from "@/app/actions/sme";
import { completeness, parseAnswers } from "@/lib/sme";
import { EmptyState } from "@/components/EmptyState";
import { EXPERT_CHIPS, answeredHue, expertAddOpen, expertsHref, expertsSentence, readExpertsState } from "@/lib/research-tabs-view";

// FR-3 — the expert roster. E-IDE-14: experts are real people a draft speaks
// as, linked to the Topics they speak on; audience personas are who the
// content is FOR and never speak. Each expert shows what still waits for them.
//
// One screen since 2026-12-11 (the owner's "Research and Ideas remaining tabs"): a head line with ONE filled
// Add an expert (unfolds the form, `add=1`; unfolded by itself while there is nobody), chips Experts · Audience
// personas, one list whose rows open the profile's own page. Decisions in lib/research-tabs-view.ts.

export default async function SmeListPage({ searchParams }: { searchParams: Promise<{ only?: string; add?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const view = readExpertsState(await searchParams);
  const profiles = await db.smeProfile.findMany({
    where: { workspaceId: workspace.id },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    include: { topicLinks: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
  });
  const drafts = new Map(
    (await db.blogPost.groupBy({ by: ["smeProfileId"], where: { workspaceId: workspace.id, smeProfileId: { in: profiles.map((p) => p.id) } }, _count: { _all: true } }))
      .map((g) => [g.smeProfileId!, g._count._all]),
  );
  const editor = canEdit(membership.role);
  const experts = profiles.filter((p) => p.kind !== "persona");
  const personas = profiles.filter((p) => p.kind === "persona");
  const addOpen = expertAddOpen(editor, view.add, profiles.length);
  const counts = { experts: experts.length, personas: personas.length };

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Experts</h1>
          <p className="text-xs text-[var(--mute)] m-0">{expertsSentence(experts.length, personas.length)}</p>
        </div>
        {editor && !addOpen && (
          <Link href={expertsHref({ only: view.only, add: true })} scroll={false} className="btn primary sm whitespace-nowrap" data-experts-add-open>
            <Plus className="w-3.5 h-3.5" /> Add an expert
          </Link>
        )}
      </div>

      {addOpen && (
        <form id="add-expert" action={createSmeProfileAction} className="card mb-4 flex flex-wrap items-end gap-3" data-experts-add>
          <label className="flex-1 min-w-40 text-sm">
            <span className="block text-xs text-[var(--mute)] mb-1">Name</span>
            <input name="name" required placeholder="The person's full name" className="w-full" />
          </label>
          <label className="text-sm w-48">
            <span className="block text-xs text-[var(--mute)] mb-1">Role</span>
            <input name="role" placeholder="Accessibility lead" className="w-full" />
          </label>
          <label className="text-sm w-56">
            <span className="block text-xs text-[var(--mute)] mb-1">This is</span>
            <select name="kind" defaultValue={view.only === "personas" ? "persona" : "expert"} className="w-full">
              <option value="expert">a real person — drafts speak as them</option>
              <option value="persona">an audience persona — content is for them</option>
            </select>
          </label>
          <SubmitButton className="btn primary"><Plus className="w-4 h-4" /> Add</SubmitButton>
          {profiles.length > 0 && <Link href={expertsHref({ only: view.only })} scroll={false} className="btn">Close</Link>}
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3" data-experts-chips>
        {EXPERT_CHIPS.map(([k, label]) => (
          <Link key={k} href={expertsHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
            className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
            {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
          </Link>
        ))}
      </div>

      {view.only === "experts" ? (
        experts.length === 0 ? (
          <EmptyState
            line="No experts yet."
            note="Without one, drafts are grounded only in the organization profile — competent, but not anyone in particular. Answers you give in the Inbox bank here automatically."
            action={editor && !addOpen ? { label: "Add an expert", href: expertsHref({ add: true }) } : null}
          />
        ) : (
          <section className="card !py-1.5" aria-label="Experts" data-experts>
            <ul className="m-0 p-0 list-none flex flex-col">
              {experts.map((p) => {
                const done = completeness(parseAnswers(p.answers));
                const waiting = Object.keys(parseAnswers(p.pendingAnswers)).length;
                const hue = answeredHue(done.answered, done.total);
                const n = drafts.get(p.id) ?? 0;
                return (
                  <li key={p.id} className="border-t border-[var(--line)] first:border-t-0" data-expert={p.id}>
                    <Link href={`/blog/experts/${p.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]">
                      <span className="flex-[1_1_14rem] min-w-0 flex flex-col gap-0.5">
                        <span className="text-sm font-semibold flex items-center gap-2">
                          {p.name}
                          {p.status === "archived" && (
                            <span className="font-mono text-micro px-2 py-0.5 rounded-full font-normal" style={{ background: "var(--panel)", color: "var(--mute)" }}>archived</span>
                          )}
                        </span>
                        <span className="text-2xs text-[var(--mute)] truncate" data-expert-topics>
                          {p.role ? `${p.role} · ` : ""}{p.topicLinks.length ? p.topicLinks.map((t) => t.name).join(" · ") : "every Topic (when the only expert)"}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        {n > 0 && <span className="font-mono text-micro text-[var(--mute)]">{n} draft{n === 1 ? "" : "s"}</span>}
                        {waiting > 0 && (
                          <span className="font-mono text-micro px-2 py-0.5 rounded-full" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }} title="Drafted from a source — waiting for the expert to accept">{waiting} waiting</span>
                        )}
                        <span className="font-mono text-micro px-2 py-0.5 rounded-full" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>
                          {done.answered}/{done.total} answered
                        </span>
                        <span className="font-mono text-micro text-[var(--mute)]">v{p.version}</span>
                        <ChevronRight className="w-4 h-4 text-[var(--mute)]" aria-hidden />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )
      ) : personas.length === 0 ? (
        <p className="text-xs text-[var(--mute)] m-0" data-personas-none>
          None. A persona describes who the content is for — a role like “Compliance officer” — and never speaks in a draft. If an expert is really a role rather than a person, open it and mark it as a persona.
        </p>
      ) : (
        <section className="card !py-1.5" aria-label="Audience personas" data-personas>
          <ul className="m-0 p-0 list-none flex flex-col">
            {personas.map((p) => (
              <li key={p.id} className="border-t border-[var(--line)] first:border-t-0" data-persona={p.id}>
                <Link href={`/blog/experts/${p.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]">
                  <span className="text-sm font-semibold">{p.name}</span>
                  {p.role && <span className="text-xs text-[var(--mute)]">{p.role}</span>}
                  {p.status === "archived" && <span className="font-mono text-micro text-[var(--mute)]">archived</span>}
                  <span className="flex-1" />
                  <ChevronRight className="w-4 h-4 text-[var(--mute)]" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
