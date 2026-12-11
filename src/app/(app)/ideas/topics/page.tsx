import Link from "next/link";
import { Archive, Check, ChevronRight, Plus, Sparkles, Tags } from "lucide-react";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { DeleteButton } from "@/components/DeleteButton";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { AiAssist } from "@/components/AiAssist";
import { Banner } from "@/components/SocialPostCard";
import { topicLedgers, topicSuggestions, untaggedIdeaCount } from "@/lib/topics";
import { createTopicAction, mergeTopicAction, dismissTopicSuggestionAction, toggleTopicStatusAction, updateTopicAction } from "@/app/actions/brand-hub";
import { discoverIdeasAction } from "@/app/actions/ideas";
import { MIN_CHANNELS, MIN_VIDEOS, researchTopicSuggestions } from "@/lib/research-topics";
import { cellTuning, ideaYield, summarize, YIELD_WINDOW_DAYS, type CellTuning, type YieldRow } from "@/lib/idea-yield";
import { PER_CELL } from "@/lib/ideation";
import { SOURCE_LABEL } from "@/lib/idea-history";
import { TuningLines, YieldFigures } from "@/components/IdeaYield";
import { pickOpen, readTopicsState, topicAddOpen, topicChips, topicParts, topicsHref, topicsSentence, TOPIC_CHIPS, type TopicChip } from "@/lib/research-tabs-view";

// Topics — the spine (2026-09-21). Moved here from Brand because a Topic is
// not identity, it is what the loop is ABOUT: Research is matched to it,
// ideas in every format are discovered per Topic, what gets made carries it,
// and Measure reports what each one earned. This tab manages them and shows
// each one's ledger; the per-Topic page (/ideas/topics/<id>) is the same
// ledger from the inside.
//
// One screen since 2026-12-11 (the owner's "Research and Ideas remaining tabs"): a head line with ONE filled
// New Topic (unfolds the form, `add=1`; by itself while there is none), chips Active · Suggested (editors) ·
// Archived, the list, and the Topic pressed opens beside it (`open`) with the old row's controls under the old
// row's conditions (`topicParts`) — its Save is then the filled button. Nothing open: how ideas fare by source.
// Every form's `back` is this view; brand-hub's topicBack and discoverIdeasAction honour it (`topicsReturn`).

type SP = { ok?: string; err?: string; only?: string; open?: string; add?: string };
type Ledger = Awaited<ReturnType<typeof topicLedgers>>[number];

export default async function TopicsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const view = readTopicsState(sp);
  const editor = canEdit(membership.role);
  // Merging and deleting re-file everyone's work, so they are an admin's (E-IDE-06).
  const admin = canAdmin(membership.role);
  const [ledgers, untagged, suggestions, yields] = await Promise.all([
    topicLedgers(workspace.id),
    untaggedIdeaCount(workspace.id),
    topicSuggestions(workspace.id),
    ideaYield(workspace.id).catch(() => [] as YieldRow[]),
  ]);
  // E-IDE-22: themes in Research's outliers that no Topic covers — not the keyword suggestions' names again.
  const research = editor ? await researchTopicSuggestions(workspace.id, suggestions.map((s) => s.name)).catch(() => null) : null;
  const active = ledgers.filter((t) => t.status === "active");
  const archived = ledgers.filter((t) => t.status !== "active");
  const others = (id: string) => ledgers.filter((o) => o.id !== id).map((o) => ({ id: o.id, name: o.name }));
  const quiet = active.filter((t) => t.ideas.article + t.ideas.video + t.ideas.social === 0);
  // E-IDE-19: how each source's ideas fared, and what each Topic's next run asks for.
  const bySource = [...new Set(yields.map((r) => `${r.format}|${r.source}`))]
    .map((k) => { const [format, source] = k.split("|"); return { format, source, y: summarize(yields.filter((r) => r.format === format && r.source === source)) }; })
    .sort((a, b) => b.y.ideas - a.y.ideas);
  const tuningFor = (id: string) => ({ article: cellTuning(yields, id, "article", PER_CELL), social: cellTuning(yields, id, "social", PER_CELL) });

  const chips = topicChips(editor);
  const only: TopicChip = chips.includes(view.only) ? view.only : "active";
  const researchN = research?.suggestions.length ?? 0;
  const counts: Record<TopicChip, number> = { active: active.length, suggested: suggestions.length + researchN, archived: archived.length };
  const list = only === "archived" ? archived : active;
  const open = only === "suggested" ? null : pickOpen(list, view.open);
  const addOpen = topicAddOpen(editor, view.add, ledgers.length);
  const back = topicsHref({ only, open: open?.id ?? null });

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Topics</h1>
          <p className="text-xs text-[var(--mute)] m-0">{topicsSentence(active.length, quiet.length)}</p>
        </div>
        {editor && !addOpen && (
          <Link href={topicsHref({ only, open: open?.id ?? null, add: true })} scroll={false} className={`btn sm whitespace-nowrap${open ? "" : " primary"}`} data-topics-add-open>
            <Plus className="w-3.5 h-3.5" /> New Topic
          </Link>
        )}
      </div>
      {sp.ok && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}

      {addOpen && (
        <form action={createTopicAction} className="card mb-3 flex flex-wrap items-end gap-2" id="add-topic" data-topics-add>
          <input type="hidden" name="back" value={topicsHref({ only: "active" })} />
          <label className="text-sm flex-1 min-w-[180px]">
            <span className="block text-xs text-[var(--mute)] mb-1">New Topic</span>
            <input name="name" required maxLength={120} placeholder="e.g. Nonprofit fundraising" className="w-full" />
          </label>
          <label className="text-sm flex-1 min-w-[200px]">
            <span className="block text-xs text-[var(--mute)] mb-1">One line on what it covers (optional)</span>
            <input name="description" maxLength={500} placeholder="What this topic covers" className="w-full" />
          </label>
          <label className="text-sm flex-[2] min-w-[220px]">
            <span className="block text-xs text-[var(--mute)] mb-1">Related phrases (comma-separated, optional)</span>
            <input name="keywords" placeholder="donor retention, giving days" className="w-full" />
          </label>
          <SubmitButton className="btn primary">Add topic</SubmitButton>
          {ledgers.length > 0 && <Link href={topicsHref({ only, open: open?.id ?? null })} scroll={false} className="btn">Close</Link>}
        </form>
      )}

      {untagged > 0 && (
        <p className="text-2xs text-[var(--mute)] mb-3 m-0" data-topics-untagged>
          {untagged === 1
            ? <>1 idea has no Topic and sits in the board&apos;s <Link href="/ideas" className="underline">No topic yet</Link> lane — tag it and it moves to its Topic.</>
            : <>{untagged} ideas have no Topic and sit in the board&apos;s <Link href="/ideas" className="underline">No topic yet</Link> lane — tag each one and it moves to its Topic.</>}
        </p>
      )}

      {ledgers.length === 0 && only !== "suggested" ? (
        <EmptyState
          line="No Topics yet."
          note="A Topic is a theme this company publishes about — “Scholarship management”, “Grant compliance”. Research is matched to it, ideas in every format are discovered per Topic, and Measure reports what each one earned."
          tone="attention"
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-topics-chips>
            {TOPIC_CHIPS.filter(([k]) => chips.includes(k)).map(([k, label]) => (
              <Link key={k} href={topicsHref({ only: k })} scroll={false} aria-current={only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
          </div>

          {only === "suggested" ? suggestedList() : (
            <div className="flex flex-wrap items-start gap-4">
              <section className="card !py-1.5 flex-[1_1_28rem] min-w-0" aria-label="Topics" data-topics-list>
                {list.length === 0 ? (
                  <p className="text-xs text-[var(--mute)] m-0 py-2">{only === "archived" ? "No archived Topics." : "No active Topics — everything is archived."}</p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col">
                    {list.map((t) => {
                      const on = open?.id === t.id;
                      const ideas = t.ideas.article + t.ideas.video + t.ideas.social;
                      return (
                        <li key={t.id} className="border-t border-[var(--line)] first:border-t-0" data-topic-row={t.id}>
                          <Link href={topicsHref({ only, open: t.id })} scroll={false} aria-current={on ? "true" : undefined}
                            className="flex flex-col gap-1 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]" style={on ? { background: "var(--accent-soft)" } : undefined}>
                            <span className="text-sm font-semibold flex items-center gap-2 flex-wrap">
                              {t.name}
                              {t.priority > 0 && (
                                <span className="font-mono text-micro px-1.5 py-0.5 rounded-full font-normal" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}
                                  title={`Priority ${t.priority} — this topic leads discovery. Set it back to 0 to undo.`}>priority {t.priority}</span>
                              )}
                            </span>
                            <span className="text-2xs text-[var(--mute)] font-mono flex flex-wrap gap-x-3">
                              <span><b className="text-[var(--ink)] tabular-nums">{ideas}</b> ideas</span>
                              <span><b className="text-[var(--ink)] tabular-nums">{t.ideas.discovered}</b> to triage</span>
                              <span><b className="text-[var(--ink)] tabular-nums">{t.made.articles + t.made.scripts + t.made.posts}</b> made</span>
                              <span><b className="text-[var(--ink)] tabular-nums">{t.out.articles + t.out.posts}</b> out</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
              {open ? openTopic(open) : howIdeasFare()}
            </div>
          )}
        </>
      )}
    </div>
  );

  function howIdeasFare() {
    if (bySource.length === 0) return null;
    return (
      <section className="card flex-[1_1_24rem] min-w-0 md:sticky md:under-strip" data-idea-yield>
        <h2 className="font-mono text-xs font-bold mb-0.5">How ideas fare, by where they came from</h2>
        <p className="text-2xs text-[var(--mute)] mb-2">
          Article and social ideas from the last {YIELD_WINDOW_DAYS} days. Approved counts drafted ones; a merged duplicate counts as neither. Out = of those approved, published or sent. Press a Topic to change it.
        </p>
        <ul className="m-0 p-0 list-none flex flex-col">
          {bySource.map(({ format, source, y }) => (
            <li key={`${format}-${source}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs py-1 border-t border-[var(--line)] first:border-0" data-yield-source={`${format}:${source}`}>
              <span className="font-semibold min-w-[12rem]">{format === "article" ? "Articles" : "Social"} · {SOURCE_LABEL[source] ?? source}</span>
              <YieldFigures y={y} />
            </li>
          ))}
        </ul>
      </section>
    );
  }

  function openTopic(t: Ledger) {
    const isArchived = t.status !== "active";
    const ideas = t.ideas.article + t.ideas.video + t.ideas.social;
    const made = t.made.articles + t.made.scripts + t.made.posts;
    const out = t.out.articles + t.out.posts;
    const o = others(t.id);
    const parts = topicParts({ editor, admin, archived: isArchived, others: o.length });
    const tuning: { article: CellTuning; social: CellTuning } | undefined = isArchived ? undefined : tuningFor(t.id);
    return (
      <section className="card flex-[1_1_26rem] min-w-0 flex flex-col gap-3 md:sticky md:under-strip" aria-label="The Topic opened" data-topic-open={t.id}>
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="font-mono text-base font-bold m-0">{t.name}</h2>
          {isArchived && <span className="font-mono text-micro uppercase px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }}>archived</span>}
          <span className="flex-1" />
          <Link href={`/ideas/topics/${t.id}`} className="text-xs underline flex items-center gap-0.5" style={{ color: "var(--accent-on)" }} data-topic-page>Its page <ChevronRight className="w-3.5 h-3.5" /></Link>
        </div>

        {/* The ledger: counts only, every one a fact. What the Topic EARNED is on Measure → By Topic. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-[var(--mute)] font-mono">
          <span title="Ideas in any state, by format">
            <b className="text-[var(--ink)] tabular-nums">{ideas}</b> ideas{ideas > 0 ? ` · ${[t.ideas.article ? `${t.ideas.article} article` : "", t.ideas.video ? `${t.ideas.video} video` : "", t.ideas.social ? `${t.ideas.social} social` : ""].filter(Boolean).join(", ")}` : ""}
          </span>
          <span title="Discovered, waiting on a yes or no"><b className="text-[var(--ink)] tabular-nums">{t.ideas.discovered}</b> to triage</span>
          <span title="Articles, scripts and social posts that exist for it"><b className="text-[var(--ink)] tabular-nums">{made}</b> made</span>
          <span title="Published articles and posted social"><b className="text-[var(--ink)] tabular-nums">{out}</b> out</span>
        </div>
        {tuning && <TuningLines tuning={tuning} id={t.id} />}

        {parts.includes("edit") ? (
          <form action={updateTopicAction} className="flex flex-col gap-2" data-topic-edit>
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="back" value={back} />
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Name</span>
              <input name="name" defaultValue={t.name} required maxLength={120} className="w-full text-sm" data-topic-rename />
            </label>
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Description</span>
              <input name="description" defaultValue={t.description ?? ""} className="w-full text-sm" placeholder="What this topic covers" />
            </label>
            <AiAssist field="topic.description" target="description" extra={{ "Topic name": t.name }} label="Draft" className="!mt-0" />
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Related phrases (comma-separated)</span>
              <input name="keywords" defaultValue={t.phrases.join(", ")} className="w-full text-sm" />
            </label>
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Priority (0–10)</span>
              <input name="priority" type="number" min={0} max={10} step={1} defaultValue={t.priority} className="w-20 font-mono text-sm"
                title="0–10. Higher topics lead discovery and are filled first. Reset to 0 to undo a “raise priority” recommendation." />
            </label>
            <div><SubmitButton className="btn primary">Save</SubmitButton></div>
          </form>
        ) : (
          <>
            {t.description && <p className="text-xs text-[var(--slate)] m-0">{t.description}</p>}
            {t.phrases.length > 0 && <p className="text-2xs font-mono text-[var(--mute)] m-0 flex items-center gap-1"><Tags className="w-3 h-3" /> {t.phrases.join(" · ")}</p>}
          </>
        )}

        {(parts.includes("discover") || parts.includes("archive") || parts.includes("delete")) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
            {parts.includes("discover") && (
              <form action={discoverIdeasAction}>
                <input type="hidden" name="topicId" value={t.id} />
                <input type="hidden" name="formats" value="article" />
                <input type="hidden" name="back" value={back} />
                <SubmitButton className="btn sm" pendingText="Discovering…" title="Discover article ideas for this Topic only"><Sparkles className="w-3.5 h-3.5" /> Discover ideas</SubmitButton>
              </form>
            )}
            {parts.includes("archive") && (
              <form action={toggleTopicStatusAction}>
                <input type="hidden" name="id" value={t.id} />
                {/* It moves to the other chip — come back to it there. */}
                <input type="hidden" name="back" value={topicsHref({ only: isArchived ? "active" : "archived", open: t.id })} />
                <SubmitButton className="btn sm" pendingText="…" title={isArchived ? "Reactivate" : "Archive — stops discovery for it; nothing tagged with it changes"}>
                  {isArchived ? <><Check className="w-3.5 h-3.5" /> Reactivate</> : <><Archive className="w-3.5 h-3.5" /> Archive</>}
                </SubmitButton>
              </form>
            )}
            {parts.includes("delete") && (
              <DeleteButton kind="topic" id={t.id} name={t.name} returnTo={topicsHref({ only })}
                warning={`Its tag comes off ${ideas} idea${ideas === 1 ? "" : "s"} and ${made} made item${made === 1 ? "" : "s"}; no content is deleted, and discovery stops looking for it. To keep the work filed, merge it instead.`} />
            )}
          </div>
        )}

        {parts.includes("merge") && (
          <details data-topic-merge>
            <summary className="text-2xs text-[var(--mute)] cursor-pointer">Merge into another Topic…</summary>
            <form action={mergeTopicAction} className="flex flex-wrap items-center gap-2 mt-1.5">
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="back" value={topicsHref({ only })} />
              <select name="into" required defaultValue="" className="text-xs" aria-label="Merge into">
                <option value="" disabled>Choose a Topic</option>
                {o.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <SubmitButton className="btn sm" pendingText="Merging…">Merge</SubmitButton>
              <span className="text-2xs text-[var(--mute)]">Everything tagged “{t.name}” moves there, its phrases join, and “{t.name}” goes.</span>
            </form>
          </details>
        )}
      </section>
    );
  }

  function suggestedList() {
    if (suggestions.length === 0 && researchN === 0) {
      return <p className="text-xs text-[var(--mute)] m-0" data-topics-suggested-none>Nothing to suggest. Keyword clusters that are not a Topic yet, and themes Research&apos;s outliers share that no Topic covers, show here.</p>;
    }
    const back = topicsHref({ only: "suggested" });
    return (
      <div className="flex flex-col gap-3">
        {suggestions.length > 0 && (
          <section className="card" data-keyword-suggestions>
            <h2 className="font-mono text-xs font-bold mb-0.5">From your keywords</h2>
            <p className="text-2xs text-[var(--mute)] mb-2">Each is a keyword cluster that is not a Topic yet. Videos = indexed competitor titles its phrases match, by keyword.</p>
            <ul className="m-0 p-0 list-none flex flex-col">
              {suggestions.map((sg) => (
                <li key={sg.name} className="flex items-center gap-2 flex-wrap text-xs py-2 border-t border-[var(--line)] first:border-0">
                  <span className="font-semibold">{sg.name}</span>
                  <span className="font-mono text-micro text-[var(--mute)]">{sg.keywords} keyword{sg.keywords === 1 ? "" : "s"} · {sg.videos} video{sg.videos === 1 ? "" : "s"} matched</span>
                  <span className="text-micro text-[var(--mute)] truncate max-w-md">{sg.phrases.slice(0, 6).join(" · ")}</span>
                  <span className="flex-1" />
                  <form action={createTopicAction}>
                    <input type="hidden" name="name" value={sg.name} />
                    <input type="hidden" name="keywords" value={sg.phrases.join(", ")} />
                    <input type="hidden" name="back" value={back} />
                    <SubmitButton className="btn sm" pendingText="Adding…">Add as Topic</SubmitButton>
                  </form>
                  <form action={dismissTopicSuggestionAction}>
                    <input type="hidden" name="name" value={sg.name} />
                    <input type="hidden" name="back" value={back} />
                    <SubmitButton className="btn sm" pendingText="…" title="Stop suggesting this cluster">Discard</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}
        {research && research.suggestions.length > 0 && (
          <section className="card" id="from-research" data-research-suggestions>
            <h2 className="font-mono text-xs font-bold mb-0.5">From Research</h2>
            <p className="text-2xs text-[var(--mute)] mb-2">
              {research.unmatched} of Research&apos;s strong outliers match no Topic. These are words at least {MIN_VIDEOS} of them share, from {MIN_CHANNELS}+ channels — grouped by the words in their titles, nothing more.
            </p>
            <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
              {research.suggestions.map((sg) => (
                <li key={sg.term} className="text-xs border-t border-[var(--line)] first:border-0 pt-2 first:pt-0" data-research-suggestion={sg.term}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{sg.name}</span>
                    <span className="font-mono text-micro text-[var(--mute)]">{sg.videos} outlier{sg.videos === 1 ? "" : "s"} · {sg.channels} channels · median {sg.medianScore.toFixed(1)}×</span>
                    {sg.phrases.length > 1 && <span className="text-micro text-[var(--mute)] truncate max-w-md">also {sg.phrases.slice(1).join(" · ")}</span>}
                    <span className="flex-1" />
                    <form action={createTopicAction}>
                      <input type="hidden" name="name" value={sg.name} />
                      <input type="hidden" name="keywords" value={sg.phrases.join(", ")} />
                      <input type="hidden" name="back" value={back} />
                      <SubmitButton className="btn sm" pendingText="Adding…">Add as Topic</SubmitButton>
                    </form>
                    <form action={dismissTopicSuggestionAction}>
                      <input type="hidden" name="name" value={sg.name} />
                      <input type="hidden" name="back" value={back} />
                      <SubmitButton className="btn sm" pendingText="…" title="Stop suggesting this theme, or any other using its words">Discard</SubmitButton>
                    </form>
                  </div>
                  <ul className="m-0 mt-1 pl-3 list-none flex flex-col gap-0.5 text-2xs">
                    {sg.examples.map((e) => (
                      <li key={e.id} className="truncate">
                        <span className="font-mono text-micro text-[var(--mute)] mr-1.5">{e.score.toFixed(1)}×</span>
                        <Link href={`/intel/videos/${e.id}`} className="hover:underline">{e.title}</Link>
                        <span className="text-[var(--mute)]"> · {e.channelName}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }
}
