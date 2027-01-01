import { searchNote } from "@/lib/search-access";
import { searchAccess } from "@/lib/analytics/sync";
import { Fragment } from "react";
import Link from "next/link";
import { Check, Lightbulb, Plus, RefreshCw, Search, Sparkles, Tags, Trash2, Wand2, X } from "lucide-react";
import { createTopicAction } from "@/app/actions/brand-hub";
import { requireMembership, canEdit } from "@/lib/acl";
import { importIdeasCsvAction } from "@/app/actions/ideas-csv";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { SelectAllBox } from "@/components/SelectAllBox";
import { TickedBar } from "@/components/TickedBar";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";
import { Banner } from "@/components/SocialPostCard";
import { getQuestionsSource, getSearchDataProvider, searchDataVendorLabel, SEARCH_DATA_COUNTRIES } from "@/lib/search-data";
import { keywordCountry } from "@/lib/keyword-volumes";
import { keywordHistory, weekLine } from "@/lib/keyword-positions";
import {
  addKeywordAction,
  bulkKeywordsAction,
  classifyIntentsAction,
  deleteKeywordAction,
  discoverKeywordsAction,
  ideaFromKeywordAction,
  refreshKeywordVolumesAction,
  updateKeywordAction,
} from "@/app/actions/blog-keywords";
import { formatDay } from "@/lib/zoned-dates";
import { NEARLY, NEARLY_BUTTON, UNCLICKED, UNSEEN_WEEKS, closestShown, nearlyAction, nearlyWinning, unseenForWeeks, type NearlyRow } from "@/lib/get-found";
import { nearlyWinningAction } from "@/app/actions/get-found";
import { fetchQuestionsAction, ideaFromQuestionAction } from "@/app/actions/what-to-write";
import { DIFFICULTY, difficultyLabel, lookupsLeft, parseQuestions, questionCostLine, questionsDue } from "@/lib/what-to-write";
import { readLookups } from "@/lib/what-to-write-data";
import { keywordRanks, normQuery, queryWindow } from "@/lib/search-queries";
import { KEYWORD_CHIPS, keywordAddOpen, keywordMatches, keywordMessageRow, keywordsHref, keywordsMenu, keywordsPrimary, keywordsSentence, readKeywordsState, type KeywordChip } from "@/lib/research-tabs-view";

// Keyword strategy (Wave A′). Tiers are editorial priority; intent + clusters
// are AI-classified — the page says so. Volume / competition come only from a
// connected search-data provider (lib/search-data); with none they are a dash
// with the reason, never an invented number.
//
// One screen since 2026-12-11 (the owner's "Research and Ideas remaining tabs"): a head line with the ONE filled
// button the old page's single next step was (Discover on an empty list, Classify all when none is classified — both
// where they were —, else Add a keyword, unfolding the add row with `add=1`) and More ▾ holding the rest of the old
// toolbar under its conditions (`keywordsMenu`, the spreadsheet too); one toolbar line (search `q`, chips All · Not
// classified · Paused, Select all); the bulk bar only once something is ticked (TickedBar — the rows' boxes join the
// form by `form=`). Every row form carries `back` = this view, and the keyword actions return to it (`keywordsReturn`).

const INTENT_HUE: Record<string, string> = {
  informational: "blue",
  commercial: "amber",
  transactional: "green",
  navigational: "violet",
};
const INTENTS = Object.keys(INTENT_HUE);
const FIELD = "border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs";
const MENU_ITEM = "text-left px-3 py-2 text-sm hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

type TrendPoint = { year: number; month: number; volume: number };

function parseTrend(json: string | null): TrendPoint[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Newest month vs the oldest in the stored window (≤12 months). */
function trendDelta(points: TrendPoint[]): { pct: number; span: number } | null {
  if (points.length < 2) return null;
  const first = points[0].volume;
  const last = points[points.length - 1].volume;
  if (!first) return null;
  return { pct: Math.round(((last - first) / first) * 100), span: points.length - 1 };
}

function competitionLabel(c: number): { text: string; hue: string } {
  if (c < 0.34) return { text: "low", hue: "green" };
  if (c < 0.67) return { text: "medium", hue: "amber" };
  return { text: "high", hue: "rose" };
}

/** Rows a cluster shows before "Show all" (PRF-02). */
const CLUSTER_ROWS = 30;

function Dash({ reason }: { reason: string }) {
  return <span className="text-[var(--mute)]" title={reason}>—</span>;
}

/** Get found, part C: the searches nearly won, one button a row (`nearlyAction`; the action measures the row again). */
function NearlyTable({ rows, editor, back }: { rows: NearlyRow[]; editor: boolean; back: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[var(--mute)] border-b border-[var(--line)]">
            <th className="py-1.5 pr-3 font-semibold">Search</th>
            <th className="py-1.5 pr-3 font-semibold">Page Google showed</th>
            <th className="py-1.5 pr-3 font-semibold text-right">Position</th>
            <th className="py-1.5 pr-3 font-semibold text-right" title="How many times Google showed the page for this search, 28 days">Shown</th>
            <th className="py-1.5 pr-3 font-semibold text-right">Clicks</th>
            {editor && <th className="py-1.5 font-semibold relative"><span className="sr-only">Next step</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const act = nearlyAction(r);
            return (
              <tr key={r.query} className="border-b border-[var(--line)] last:border-0 align-middle" data-nearly-row={r.kind}>
                <td className="py-1.5 pr-3">
                  <span className="font-semibold">{r.query}</span>
                  <span className="block text-micro text-[var(--mute)]">{r.kind === "nearly" ? "Nearly on page one" : "Shown but not clicked"}{r.tracked ? " · tracked" : ""}</span>
                </td>
                <td className="py-1.5 pr-3 max-w-60">
                  {r.postId
                    ? <Link href={`/blog/${r.postId}?open=results`} className="underline block truncate">{r.postTitle ?? r.page}</Link>
                    : <span className="block truncate text-[var(--mute)]" title={r.page}>{r.page}</span>}
                </td>
                <td className="py-1.5 pr-3 font-mono tabular-nums text-right">#{r.position.toFixed(1)}</td>
                <td className="py-1.5 pr-3 font-mono tabular-nums text-right">{r.impressions.toLocaleString("en-US")}</td>
                <td className="py-1.5 pr-3 font-mono tabular-nums text-right">{r.clicks.toLocaleString("en-US")}</td>
                {editor && (
                  <td className="py-1.5 text-right">
                    <form action={nearlyWinningAction}>
                      <input type="hidden" name="query" value={r.query} />
                      <input type="hidden" name="op" value={act} />
                      <input type="hidden" name="back" value={back} />
                      <SubmitButton className="btn sm whitespace-nowrap" pendingText="…" title={NEARLY_BUTTON[act].title}>{NEARLY_BUTTON[act].label}</SubmitButton>
                    </form>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function KeywordsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; q?: string; only?: string; edit?: string; all?: string; add?: string; at?: string; asked?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const view = readKeywordsState(sp);
  const { edit, all } = view;
  // Where every row form comes back to: this search and chip, the editor closed.
  const back = keywordsHref({ q: view.q, only: view.only, all });
  // ⚠ ONE ROW'S EDITOR AT A TIME (audit PRF-02). A row links to ?edit=<id>, which opens that row's editor (with Pause
  // and Delete in it); the bulk bar does many at once. A long cluster shows its first CLUSTER_ROWS, and ?all=<cluster>
  // the rest.
  const editHref = (id: string) => keywordsHref({ q: view.q, only: view.only, all, edit: id }, `kw-${id}`);
  const [keywords, provider, asker, country, topicNames, lookups] = await Promise.all([
    db.keyword.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ cluster: "asc" }, { tier: "asc" }, { phrase: "asc" }],
    }),
    getSearchDataProvider(workspace.id),
    getQuestionsSource(workspace.id),
    keywordCountry(workspace.id),
    db.topic.findMany({ where: { workspaceId: workspace.id }, select: { name: true } }).then((r) => new Set(r.map((t) => t.name.toLowerCase()))),
    readLookups(workspace.id),
  ]);
  // Get found, part E: difficulty comes only from DataForSEO; the questions people ask from SerpApi, or from DataForSEO without it.
  const canAsk = Boolean(asker);
  const canDifficulty = Boolean(provider?.difficulty);
  const questionsLeft = lookupsLeft(lookups.usage, lookups.caps, "questions");
  const noDifficultyReason = !provider
    ? "No search-data provider connected — an admin adds a DataForSEO key under Settings → Keys."
    : !canDifficulty
      ? `${searchDataVendorLabel(provider.vendor)} gives no keyword difficulty through its API; a DataForSEO key does.`
      : "Not measured yet — it arrives with the next volume refresh (More → Refresh volumes, or the monthly refresh).";

  // Where each keyword ranks in Google over the stored window (E-MEA-08).
  const [ranks, qWindow] = await Promise.all([keywordRanks(workspace.id, keywords.map((k) => k.phrase)), queryWindow(workspace.id)]);
  // Week by week (roadmap step 1b): each keyword's kept Search Console positions, newest week first.
  const { latest: latestWeek, history } = await keywordHistory(workspace.id);
  const weeksOf = new Map(history.map((h) => [h.keywordId, h.weeks]));
  // Get found, part C (2026-12-19): the searches the site is nearly winning, from the same 28-day snapshot, and for
  // each keyword Google hasn't shown in eight weeks the closest search it does show the site for.
  const searchRows = qWindow
    ? (await db.searchQuery.findMany({
      where: { workspaceId: workspace.id, impressions: { gte: 5 } },
      select: { query: true, page: true, postId: true, clicks: true, impressions: true, position: true, post: { select: { title: true } } },
      orderBy: { impressions: "desc" },
      take: 5000,
    })).map((r) => ({ query: r.query, page: r.page, postId: r.postId, postTitle: r.post?.title ?? null, clicks: r.clicks, impressions: r.impressions, position: r.position }))
    : [];
  const trackedPhrases = new Set(keywords.map((k) => normQuery(k.phrase)));
  const nearly = nearlyWinning(searchRows, trackedPhrases);
  const unseenNote = (k: { id: string; phrase: string }) => {
    if (!unseenForWeeks(weeksOf.get(k.id) ?? [], latestWeek)) return null;
    return { closest: closestShown(k.phrase, searchRows) };
  };
  const rankReason = qWindow
    ? `No impressions in Google for this phrase in ${formatDay(qWindow.start, "UTC")} – ${formatDay(qWindow.end, "UTC")}.`
    : searchNote(await searchAccess(workspace.id)) ?? "Search Console isn't connected. Connect it under Settings → Analytics.";

  // The chips count what the search finds; the list is the search and the chip.
  const searched = keywords.filter((k) => keywordMatches(k, { q: view.q, only: "all" }));
  const counts: Record<KeywordChip, number> = {
    all: searched.length,
    unclassified: searched.filter((k) => keywordMatches(k, { q: "", only: "unclassified" })).length,
    paused: searched.filter((k) => keywordMatches(k, { q: "", only: "paused" })).length,
  };
  const shownRows = searched.filter((k) => keywordMatches(k, { q: "", only: view.only }));

  const clusters = new Map<string, typeof keywords>();
  for (const k of shownRows) {
    const key = k.cluster ?? "unclustered";
    clusters.set(key, [...(clusters.get(key) ?? []), k]);
  }
  // Within a cluster, measured volume outranks the editorial tier; unmeasured
  // rows keep the tier order beneath.
  for (const list of clusters.values()) {
    list.sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.tier - b.tier || a.phrase.localeCompare(b.phrase));
  }
  // A press on a keyword comes back to its row (`keywordRowDone`), and its message shows there, not at the head.
  const messageRow = keywordMessageRow(sp.at, shownRows.map((k) => k.id));
  // The row being edited, and the one a message is for, always show, even past the cut.
  const shownIn = (cluster: string, list: typeof keywords) =>
    all === cluster || list.length <= CLUSTER_ROWS ? list : list.filter((k, i) => i < CLUSTER_ROWS || k.id === edit || k.id === messageRow);
  const allClusters = [...new Set(keywords.map((k) => k.cluster).filter((c): c is string => !!c))];
  // Unclassified = no intent OR no cluster. Counting only intent hid the other
  // half of the problem: 42 rows all sitting in one "unclustered" heap (A4).
  const unclassified = keywords.filter((k) => !k.intent || !k.cluster).length;
  const fetched = keywords.filter((k) => k.volumeAt);
  const lastFetch = fetched.reduce<Date | null>((m, k) => (k.volumeAt && (!m || k.volumeAt > m) ? k.volumeAt : m), null);
  const source = fetched[0]?.volumeSource ?? null;
  const countryName = SEARCH_DATA_COUNTRIES.find((c) => c.code === country)?.name ?? country.toUpperCase();
  const primary = keywordsPrimary({ editor, total: keywords.length, unclassified });
  const menu = keywordsMenu({ editor, provider: !!provider, total: keywords.length, unclassified });
  const addOpen = keywordAddOpen(editor, view.add);

  const noVolumeReason = provider
    ? "Not fetched yet — press Refresh volumes under More."
    : "No search-data provider connected — add a DataForSEO or Keywords Everywhere key under Settings → Keys.";

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-1" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Keywords</h1>
          <p className="text-xs text-[var(--mute)] m-0">{keywordsSentence(keywords.length, allClusters.length, unclassified)}</p>
        </div>
        {menu.length > 0 && (
          <RowMenu label="More keyword actions" text="More">
            {menu.includes("discover") && (
              <form action={discoverKeywordsAction}>
                <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Discovering…" data-kw-menu="discover">
                  <span className="inline-flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Discover keywords (AI)</span>
                  <span className="text-xs font-normal text-[var(--mute)]">A starter set grounded in your organization profile.</span>
                </SubmitButton>
                <RowMenuDone />
              </form>
            )}
            {menu.includes("classify") && (
              <form action={classifyIntentsAction}>
                <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Classifying…" data-kw-menu="classify">
                  <span className="inline-flex items-center gap-1.5"><Wand2 className="w-3.5 h-3.5" /> Classify intent ({unclassified})</span>
                  <span className="text-xs font-normal text-[var(--mute)]">Fills the missing intents and clusters with one AI pass.</span>
                </SubmitButton>
                <RowMenuDone />
              </form>
            )}
            {menu.includes("refresh") && provider && (
              <form action={refreshKeywordVolumesAction} className="px-3 py-2 flex flex-col gap-1.5" data-kw-menu="refresh">
                <span className="text-sm font-semibold inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Refresh volumes</span>
                <span className="text-xs text-[var(--mute)]">Volume, CPC and competition for every active keyword from {searchDataVendorLabel(provider.vendor)} — uses the vendor&apos;s credits.</span>
                <span className="flex items-center gap-1.5">
                  <select key={`country:${country}`} name="country" defaultValue={country} className={FIELD} aria-label="Country for search volume" title="Which country's searches the volumes measure">
                    {SEARCH_DATA_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                  <SubmitButton role="menuitem" className="btn sm" pendingText="Fetching…">Fetch</SubmitButton>
                </span>
                <RowMenuDone />
              </form>
            )}
            {menu.includes("export") && (
              <a role="menuitem" href="/api/ideas/export?kind=keywords" className={MENU_ITEM} data-kw-menu="export">
                Download keywords (CSV)<span className="text-xs font-normal text-[var(--mute)]">Every keyword, as the spreadsheet the import reads.</span>
              </a>
            )}
            {menu.includes("import") && (
              <form action={importIdeasCsvAction} className="px-3 py-2 flex flex-col gap-1.5" data-kw-menu="import">
                <input type="hidden" name="kind" value="keywords" />
                <span className="text-sm font-semibold">Import keywords (CSV)</span>
                <span className="text-xs text-[var(--mute)]">The export&apos;s own columns; a <b>phrase</b> column is all it needs; tier, intent, cluster and notes are read if present; duplicates are skipped.</span>
                <input type="file" name="file" accept=".csv,text/csv" required className="text-xs max-w-full" />
                <SubmitButton role="menuitem" className="btn sm self-start" pendingText="Importing…">Import</SubmitButton>
                <RowMenuDone />
              </form>
            )}
          </RowMenu>
        )}
        {primary === "add" && !addOpen && (
          <Link href={keywordsHref({ q: view.q, only: view.only, all, add: true })} scroll={false} className="btn primary sm whitespace-nowrap" data-kw-add-open>
            <Plus className="w-3.5 h-3.5" /> Add a keyword
          </Link>
        )}
      </div>
      <p className="text-2xs text-[var(--mute)] mb-3 m-0" data-kw-source>
        Tier 1 head terms → tier 4 long-tail. Intent and clusters are AI-classified.{" "}
        {provider ? (
          <>
            Volume, CPC and competition from <strong>{searchDataVendorLabel(provider.vendor)}</strong> for {countryName}
            {lastFetch ? <> — last fetched {formatDay(lastFetch)}{source && !source.endsWith(`· ${country}`) ? ` (${source})` : ""}.</> : " — not fetched yet."}
            {" "}They refresh by themselves once a month.
            {canDifficulty && <> Difficulty (how hard page one is, 0–100) comes with them.</>}
          </>
        ) : (
          <>
            Volume and competition arrive with a search-data provider —{" "}
            {membership.role === "ADMIN" ? (
              <Link href="/admin/api-keys" className="underline" style={{ color: "var(--accent-on)" }}>add a DataForSEO or Keywords Everywhere key</Link>
            ) : (
              "ask an admin to add a DataForSEO or Keywords Everywhere key"
            )}
            . No invented numbers.
          </>
        )}
        {asker && <> {questionsLeft} of {lookups.caps.questions} lookups of the questions people ask ({searchDataVendorLabel(asker.vendor)}) are left this month.</>}
      </p>

      {!messageRow && sp.ok && <Banner kind="ok" text={sp.ok} />}
      {!messageRow && sp.err && <Banner kind="err" text={sp.err} />}

      {addOpen && (
        <form action={addKeywordAction} className="card mb-3 flex flex-wrap items-end gap-2" data-kw-add>
          <label className="text-xs flex-1 min-w-48">
            <span className="block text-micro text-[var(--mute)] mb-1">Keyword</span>
            <input name="phrase" required placeholder="add a keyword…" className={`${FIELD} w-full`} />
          </label>
          <label className="text-xs">
            <span className="block text-micro text-[var(--mute)] mb-1">Tier</span>
            <select name="tier" defaultValue="3" className={FIELD} aria-label="Tier">
              {[1, 2, 3, 4].map((t) => <option key={t} value={t}>T{t}</option>)}
            </select>
          </label>
          <label className="text-xs">
            <span className="block text-micro text-[var(--mute)] mb-1">Cluster</span>
            <input name="cluster" placeholder="cluster" list="kw-clusters" className={`${FIELD} w-36`} />
          </label>
          <SubmitButton className="btn primary sm" pendingText="Adding…"><Plus className="w-3.5 h-3.5" /> Add</SubmitButton>
          <Link href={back} scroll={false} className="btn sm" aria-label="Close"><X className="w-3.5 h-3.5" /></Link>
        </form>
      )}

      {/* ⚠ The one-action empty state (audit B6/D4). A table of dashes with a
          quiet secondary button nobody pressed is how 42 CommunityForce
          keywords sat unclassified for a month. Say what the dashes mean, name
          the single next step, and make it the primary button on the page. */}
      {primary === "classify" && (
        <div className="card mb-3 flex flex-wrap items-center gap-3" style={{ background: "var(--amber-soft)" }} data-kw-classify-all>
          <Lightbulb className="w-5 h-5 flex-shrink-0" style={{ color: "var(--amber-on)" }} aria-hidden />
          <p className="text-xs flex-1 min-w-60 m-0" style={{ color: "var(--amber-on)" }}>
            <strong>None of these {keywords.length} keywords are classified yet.</strong> Intent and clusters are what
            turn a flat list into a strategy — they decide which ideas get priority. One AI pass fills both.
          </p>
          <form action={classifyIntentsAction}>
            <SubmitButton className="btn primary" pendingText="Classifying…">
              <Wand2 className="w-4 h-4" /> Classify all {keywords.length}
            </SubmitButton>
          </form>
        </div>
      )}

      {nearly.length > 0 && (
        <details id="nearly" className="card mb-3 scroll-mt-20" open data-kw-nearly={nearly.length}>
          <summary className="min-h-11 flex items-center gap-2 cursor-pointer flex-wrap">
            <span className="text-sm font-semibold">Searches you&apos;re nearly winning</span>
            <span className="text-xs text-[var(--mute)]">
              {nearly.filter((r) => r.kind === "nearly").length} nearly on page one · {nearly.filter((r) => r.kind === "unclicked").length} shown but not clicked
            </span>
          </summary>
          <p className="text-xs text-[var(--mute)] mt-1 mb-2">
            From Search Console&apos;s last 28 days{qWindow ? ` (${formatDay(qWindow.start, "UTC")} – ${formatDay(qWindow.end, "UTC")})` : ""}: positions {NEARLY.minPos}–{NEARLY.maxPos} with {NEARLY.minImpressions}+
            appearances, or on page one with {UNCLICKED.minImpressions}+ appearances and no click. Each has one next step; ideas wait on the Ideas board for a person to approve.
          </p>
          <NearlyTable rows={nearly.slice(0, 10)} editor={editor} back={back} />
          {nearly.length > 10 && (
            <details className="mt-2">
              <summary className="text-xs underline cursor-pointer" style={{ color: "var(--accent-on)" }}>Show the other {nearly.length - 10}</summary>
              <NearlyTable rows={nearly.slice(10)} editor={editor} back={back} />
            </details>
          )}
        </details>
      )}

      {keywords.length === 0 ? (
        <div className="card text-center py-10">
          <p className="text-sm mb-1">No keywords yet.</p>
          <p className="text-xs text-[var(--mute)] mb-4">
            Keywords decide which ideas get written first. Discover a starter set grounded in your organization
            profile{editor ? ", or import a spreadsheet under More" : ""}.
          </p>
          {primary === "discover" && (
            <form action={discoverKeywordsAction}>
              <SubmitButton className="btn primary" pendingText="Discovering…">
                <Sparkles className="w-4 h-4" /> Discover keywords with AI
              </SubmitButton>
            </form>
          )}
        </div>
      ) : (
        <>
          {/* One toolbar line: the search, the chips, Select all. */}
          <div className="flex flex-wrap items-center gap-2 mb-3" data-kw-toolbar>
            <form className="flex items-center gap-1.5 flex-[0_1_16rem] min-w-40" role="search">
              {view.only !== "all" && <input type="hidden" name="only" value={view.only} />}
              <label className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--mute)]" aria-hidden />
                <input name="q" defaultValue={view.q} placeholder="Find a keyword" aria-label="Find a keyword" className={`${FIELD} w-full !pl-7 !py-1.5`} />
              </label>
            </form>
            {KEYWORD_CHIPS.map(([k, label]) => (
              <Link key={k} href={keywordsHref({ q: view.q, only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
            {view.q && <Link href={keywordsHref({ only: view.only })} className="text-2xs underline text-[var(--mute)]">Clear the search</Link>}
          </div>

          {/* Bulk actions (E-IDE-13). The row boxes sit in every cluster's table
              and join this form by their `form` attribute. Move comes first so
              Enter in the cluster field moves rather than pauses. The bar shows
              once something is ticked. */}
          {editor && (
            <form id="kw-bulk" action={bulkKeywordsAction} className="mb-1" data-kw-bulk>
              <input type="hidden" name="back" value={back} />
              <div className="mb-2"><SelectAllBox formId="kw-bulk" label="Select all shown" /></div>
              <TickedBar>
                <span className="inline-flex items-center gap-1">
                  <input name="cluster" list="kw-clusters" placeholder="cluster (blank = none)" aria-label="Cluster to move the ticked keywords to" className={`${FIELD} w-40`} />
                  <button name="op" value="cluster" className="btn sm">Move</button>
                </span>
                <span className="inline-flex items-center gap-1">
                  <select name="tier" defaultValue="3" aria-label="Tier for the ticked keywords" className={FIELD}>
                    {[1, 2, 3, 4].map((t) => <option key={t} value={t}>T{t}</option>)}
                  </select>
                  <button name="op" value="tier" className="btn sm">Set tier</button>
                </span>
                <button name="op" value="pause" className="btn sm">Pause</button>
                <button name="op" value="resume" className="btn sm">Resume</button>
                <span className="inline-flex items-center gap-1">
                  <label className="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" name="confirm" value="yes" /> confirm</label>
                  <button name="op" value="delete" className="btn sm" title="Delete the ticked keywords — tick confirm first"><Trash2 className="w-3 h-3" /> Delete</button>
                </span>
              </TickedBar>
            </form>
          )}

          {clusters.size === 0 && (
            <p className="text-xs text-[var(--mute)] m-0 py-2" data-kw-none>
              No keyword {view.q ? `matches “${view.q}”` : "here"}{view.only !== "all" ? " under this chip" : ""}. <Link href={keywordsHref({})} className="underline">Show all {keywords.length}</Link>.
            </p>
          )}

          {[...clusters.entries()].map(([cluster, list]) => {
            const shown = shownIn(cluster, list);
            return (
              <section key={cluster} className="card mb-3" data-kw-cluster={cluster}>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--mute)] mb-2 flex items-center gap-2 flex-wrap">
                  {cluster} <span className="font-mono">({list.length})</span>
                  {/* A cluster is a Topic that hasn't been named yet (Topics as
                      the spine, 2026-09-21). One click names it, with the
                      cluster's phrases as the Topic's related phrases. */}
                  {editor && cluster !== "unclustered" && !topicNames.has(cluster.toLowerCase()) && (
                    <form action={createTopicAction} className="normal-case tracking-normal">
                      <input type="hidden" name="name" value={cluster.slice(0, 120)} />
                      <input type="hidden" name="keywords" value={list.slice(0, 30).map((k) => k.phrase).join(", ")} />
                      <input type="hidden" name="back" value="/blog/keywords" />
                      <SubmitButton className="btn sm" pendingText="Adding…" title="Make this cluster a Topic — discovery, the board and Measure all organise by Topic"><Tags className="w-3 h-3" /> Make it a Topic</SubmitButton>
                    </form>
                  )}
                  {cluster !== "unclustered" && topicNames.has(cluster.toLowerCase()) && (
                    <Link href="/ideas/topics" className="font-normal normal-case tracking-normal text-2xs underline">a Topic</Link>
                  )}
                </h2>
                <div className="overflow-x-auto @container">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[var(--mute)] border-b border-[var(--line)]">
                        {editor && <th className="py-1.5 pr-2 w-5"><span className="sr-only">Select</span></th>}
                        <th className="py-1.5 pr-3 font-semibold">Keyword</th>
                        <th className="py-1.5 pr-3 font-semibold">Tier</th>
                        <th className="py-1.5 pr-3 font-semibold">Intent (AI)</th>
                        <th className="py-1.5 pr-3 font-semibold text-right" title="Average monthly searches, from the connected search-data provider">Volume / mo</th>
                        <th className="py-1.5 pr-3 font-semibold text-right" title="Change across the stored months of history (newest vs oldest)">Trend</th>
                        <th className="py-1.5 pr-3 font-semibold" title="The provider's paid-competition index, 0–100">Competition</th>
                        <th className="py-1.5 pr-3 font-semibold" title={`How hard it is to reach page one of Google, 0–100, from the provider: under ${DIFFICULTY.easyBelow} within reach, ${DIFFICULTY.hardFrom} and over hard. Counted in the idea scores.`}>Difficulty</th>
                        <th className="py-1.5 pr-3 font-semibold text-right" title="Cost per click, USD">CPC</th>
                        <th className="py-1.5 pr-3 font-semibold text-right" title="Google's average position for the phrase over the last 28 days of Search Console, weighted by impressions, and the page that did best">Google</th>
                        <th className="py-1.5 pr-3 font-semibold text-right" title="The phrase's position in Search Console for the latest complete week (Monday to Sunday), against the week before; hover for the weeks kept">Week</th>
                        {/* `relative`: the hidden label's box stays inside the table's scroll box — without it the label sat
                            outside and a phone scrolled the whole page sideways (found on production, 2026-12-11). */}
                        {editor && <th className="py-1.5 font-semibold relative"><span className="sr-only">Make an idea</span></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((k) => {
                        const delta = trendDelta(parseTrend(k.trend));
                        const noData = k.volumeAt && k.volume == null;
                        const comp = k.competition != null ? competitionLabel(k.competition) : null;
                        // The row under it, across the whole table (2026-12-21, the owner's "Fix both"): what the last press
                        // on this keyword did, and the questions kept for it — a cell of its own squeezed them to two words a line.
                        const qs = parseQuestions(k.questions);
                        const says = messageRow === k.id ? (sp.err ? { kind: "err" as const, text: sp.err } : sp.ok ? { kind: "ok" as const, text: sp.ok } : null) : null;
                        const under = qs.length > 0 || !!says;
                        // Fetching costs one lookup, so it is a person's press, never automatic.
                        const fetchForm = (again: boolean) => editor && canAsk && (questionsLeft > 0 || !again) && (
                          <form action={fetchQuestionsAction} className="inline">
                            <input type="hidden" name="id" value={k.id} />
                            <input type="hidden" name="back" value={back} />
                            {again && <input type="hidden" name="again" value="1" />}
                            <SubmitButton className="text-2xs underline text-[var(--mute)] hover:text-[var(--ink)]" pendingText="Asking…"
                              title={asker ? `One lookup at ${searchDataVendorLabel(asker.vendor)} (${questionCostLine(asker.vendor)}); ${questionsLeft} left this month` : undefined}>
                              {again ? "Ask again" : "Questions people ask"}
                            </SubmitButton>
                          </form>
                        );
                        return (
                          <Fragment key={k.id}>
                          <tr id={`kw-${k.id}`} className={`${under ? "" : "border-b border-[var(--line)] last:border-0 "}align-middle scroll-mt-20`} data-kw-row={k.id}>
                            {editor && (
                              <td className="py-1.5 pr-2">
                                <input type="checkbox" name="ids" value={k.id} form="kw-bulk" aria-label={`Select ${k.phrase}`} />
                              </td>
                            )}
                            <td className="py-1.5 pr-3">
                              <span className="font-semibold">{k.phrase}</span>
                              {k.status === "paused" && <span className="ml-1 text-[var(--mute)]">(paused)</span>}
                              {(() => {
                                const u = unseenNote(k);
                                if (!u) return null;
                                return (
                                  <span className="block text-2xs mt-0.5" style={{ color: "var(--amber-on)" }} data-kw-unseen title={`No impressions in any of the last ${UNSEEN_WEEKS} weeks Search Console reported`}>
                                    Google doesn&apos;t show you for this yet.
                                    {u.closest && <span className="text-[var(--mute)]"> Closest it does: “{u.closest.query}” (#{u.closest.position.toFixed(1)}, {u.closest.impressions.toLocaleString("en-US")} appearances).</span>}
                                  </span>
                                );
                              })()}
                              {/* Get found, part E: the questions Google lists under "People also ask", kept on the
                                  keyword; the kept list is in the row under this one. */}
                              {!k.questionsAt && fetchForm(false) && <span className="block mt-0.5" data-kw-ask>{fetchForm(false)}</span>}
                              {k.questionsAt && !qs.length && (
                                <span className="block text-2xs text-[var(--mute)] mt-0.5" data-kw-questions={0}>
                                  Google listed no questions for this on {formatDay(k.questionsAt)}.{" "}
                                  {questionsDue(k.questionsAt, new Date()) && fetchForm(true)}
                                </span>
                              )}
                              {/* Edit in place (E-IDE-13): tier, intent and cluster —
                                  a person's intent replaces the AI's — plus Pause and
                                  Delete. One row at a time (PRF-02). */}
                              {editor && edit !== k.id && (
                                <Link href={editHref(k.id)} scroll={false} className="block mt-0.5 text-2xs text-[var(--mute)] hover:text-[var(--ink)]" data-kw-edit-link>Edit</Link>
                              )}
                              {editor && edit === k.id && (
                                <div className="mt-1 flex flex-col gap-1.5" data-kw-edit>
                                  <form action={updateKeywordAction} className="flex flex-wrap items-center gap-1">
                                    <input type="hidden" name="id" value={k.id} />
                                    <input type="hidden" name="status" value={k.status} />
                                    <input type="hidden" name="back" value={back} />
                                    <select key={`tier:${k.tier}`} name="tier" defaultValue={k.tier} aria-label={`Tier for ${k.phrase}`} className={FIELD}>
                                      {[1, 2, 3, 4].map((t) => <option key={t} value={t}>T{t}</option>)}
                                    </select>
                                    <select key={`intent:${k.intent ?? ""}`} name="intent" defaultValue={k.intent ?? ""} aria-label={`Intent for ${k.phrase}`} className={FIELD}>
                                      {!k.intent && <option value="">intent…</option>}
                                      {INTENTS.map((i) => <option key={i} value={i}>{i}</option>)}
                                    </select>
                                    <input name="cluster" defaultValue={k.cluster ?? ""} list="kw-clusters" placeholder="cluster" aria-label={`Cluster for ${k.phrase}`} className={`${FIELD} w-36`} />
                                    <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
                                  </form>
                                  <div className="flex items-center gap-1">
                                    <form action={updateKeywordAction}>
                                      <input type="hidden" name="id" value={k.id} />
                                      <input type="hidden" name="cluster" value={k.cluster ?? ""} />
                                      <input type="hidden" name="intent" value={k.intent ?? ""} />
                                      <input type="hidden" name="status" value={k.status === "active" ? "paused" : "active"} />
                                      <input type="hidden" name="tier" value={k.tier} />
                                      <input type="hidden" name="back" value={back} />
                                      <SubmitButton className="btn sm" pendingText="…">{k.status === "active" ? "Pause" : "Resume"}</SubmitButton>
                                    </form>
                                    <form action={deleteKeywordAction}>
                                      <input type="hidden" name="id" value={k.id} />
                                      <input type="hidden" name="back" value={back} />
                                      <SubmitButton className="btn sm" pendingText="Deleting…"><Trash2 className="w-3 h-3" /> Delete</SubmitButton>
                                    </form>
                                    <Link href={keywordsHref({ q: view.q, only: view.only, all }, `kw-${k.id}`)} scroll={false} className="btn sm">Close</Link>
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-mono">T{k.tier}</td>
                            <td className="py-1.5 pr-3">
                              {k.intent ? (
                                <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: `var(--${INTENT_HUE[k.intent] ?? "cyan"}-soft)`, color: `var(--${INTENT_HUE[k.intent] ?? "cyan"}-on)` }}>
                                  {k.intent}
                                </span>
                              ) : (
                                <Dash reason="Not classified yet — press Classify intent under More." />
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-right">
                              {k.volume != null ? (
                                <span title={k.volumeSource ? `${k.volumeSource}, ${k.volumeAt ? formatDay(k.volumeAt) : ""}` : undefined}>{k.volume.toLocaleString()}</span>
                              ) : (
                                <Dash reason={noData ? `${k.volumeSource ?? "The provider"} had no data for this phrase.` : noVolumeReason} />
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-right">
                              {delta ? (
                                <span
                                  title={`${delta.pct > 0 ? "+" : ""}${delta.pct}% over ${delta.span} months`}
                                  style={{ color: delta.pct > 10 ? "var(--green-on)" : delta.pct < -10 ? "var(--rose-on)" : "var(--mute)" }}
                                >
                                  {delta.pct > 10 ? "▲" : delta.pct < -10 ? "▼" : "→"} {Math.abs(delta.pct)}%
                                </span>
                              ) : (
                                <Dash reason={k.volume != null ? "The provider returned no monthly history." : noData ? "No data for this phrase." : noVolumeReason} />
                              )}
                            </td>
                            <td className="py-1.5 pr-3">
                              {comp && k.competition != null ? (
                                <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: `var(--${comp.hue}-soft)`, color: `var(--${comp.hue}-on)` }} title={`Index ${Math.round(k.competition * 100)} / 100`}>
                                  {comp.text} · {Math.round(k.competition * 100)}
                                </span>
                              ) : (
                                <Dash reason={noData ? "No data for this phrase." : noVolumeReason} />
                              )}
                            </td>
                            <td className="py-1.5 pr-3" data-kw-difficulty={k.difficulty ?? ""}>
                              {k.difficulty != null ? (() => {
                                const d = difficultyLabel(k.difficulty);
                                return (
                                  <span className="font-mono text-micro px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ background: `var(--${d.hue}-soft)`, color: `var(--${d.hue}-on)` }} title={`Difficulty ${k.difficulty} of 100${k.difficultyAt ? `, ${formatDay(k.difficultyAt)}` : ""}`}>
                                    {d.text} · {k.difficulty}
                                  </span>
                                );
                              })() : (
                                <Dash reason={k.difficultyAt ? "The provider had no difficulty for this phrase." : noDifficultyReason} />
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-right">
                              {k.cpc != null ?`$${k.cpc.toFixed(2)}` : <Dash reason={noData ? "No data for this phrase." : noVolumeReason} />}
                            </td>
                            <td className="py-1.5 pr-3 text-right" data-kw-rank={ranks.get(normQuery(k.phrase))?.position ?? ""}>
                              {(() => {
                                const r = ranks.get(normQuery(k.phrase));
                                if (!r) return <Dash reason={rankReason} />;
                                return (
                                  <span className="font-mono tabular-nums" title={`${r.clicks.toLocaleString()} clicks · ${r.impressions.toLocaleString()} impressions · best page ${r.page}`}>
                                    #{r.position.toFixed(1)}
                                    {r.postId
                                      ? <Link href={`/blog/${r.postId}?open=results`} className="block text-micro text-[var(--mute)] underline truncate max-w-40 ml-auto">{r.postTitle ?? r.page}</Link>
                                      : <span className="block text-micro text-[var(--mute)] truncate max-w-40 ml-auto">{r.page}</span>}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-1.5 pr-3 text-right" data-kw-week={k.id}>
                              {(() => {
                                const w = weekLine(weeksOf.get(k.id) ?? [], latestWeek);
                                if (!w) return <Dash reason={latestWeek ? "Not kept for this phrase yet — the next sync fills its weeks in." : "Positions are kept once a week from Search Console, once it's connected under Settings → Analytics."} />;
                                return (
                                  <span className="font-mono tabular-nums" title={w.title}>
                                    {w.now}
                                    {w.change && <span className="block text-micro" style={{ color: w.change.startsWith("▲") ? "var(--green-on)" : "var(--rose-on)" }}>{w.change}</span>}
                                  </span>
                                );
                              })()}
                            </td>
                            {editor && (
                              <td className="py-1.5">
                                <form action={ideaFromKeywordAction}>
                                  <input type="hidden" name="id" value={k.id} />
                                  <input type="hidden" name="back" value={back} />
                                  <SubmitButton className="btn sm" pendingText="" title="Make an idea from this keyword — a working title from its intent, under the matching Topic" aria-label={`Make an idea from ${k.phrase}`}><Lightbulb className="w-3.5 h-3.5" /></SubmitButton>
                                </form>
                              </td>
                            )}
                          </tr>
                          {under && (
                            <tr className="border-b border-[var(--line)] last:border-0" data-kw-under={k.id}>
                              {/* The table can be wider than its box and scroll sideways, so what's in here is as wide as the
                                  BOX (`@container`) and stays at its left edge. */}
                              <td colSpan={editor ? 12 : 10} className="pb-2">
                                <div className={`sticky left-0 w-[100cqw] ${editor ? "pl-5" : ""}`}>
                                  {says && (
                                    <p role="status" className="m-0 mb-1 inline-flex items-start gap-1.5 text-xs rounded-lg px-2 py-1" data-kw-says={says.kind}
                                      style={{ background: says.kind === "ok" ? "var(--green-soft)" : "var(--rose-soft)", color: says.kind === "ok" ? "var(--green-on)" : "var(--rose-on)" }}>
                                      {says.kind === "ok" ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <X className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                                      <span>{says.text}</span>
                                    </p>
                                  )}
                                  {qs.length > 0 && k.questionsAt && (
                                    <details open={messageRow === k.id && sp.asked === "1"} data-kw-questions={qs.length}>
                                      <summary className="text-2xs cursor-pointer w-fit" style={{ color: "var(--accent-on)" }}>{qs.length} question{qs.length === 1 ? "" : "s"} people ask</summary>
                                      <ul className="list-none p-0 m-0 mt-1 flex flex-col gap-1 max-w-[44rem]">
                                        {qs.map((q, i) => (
                                          <li key={q.q} className="flex items-center gap-2 text-xs">
                                            <span className="flex-1 min-w-0">
                                              {q.q}
                                              {q.url && <a href={q.url} target="_blank" rel="noopener noreferrer nofollow" className="ml-1 text-[var(--mute)] underline" title="The page Google showed as the answer">answer</a>}
                                            </span>
                                            {editor && (
                                              <form action={ideaFromQuestionAction}>
                                                <input type="hidden" name="id" value={k.id} />
                                                <input type="hidden" name="n" value={i} />
                                                <input type="hidden" name="back" value={back} />
                                                <SubmitButton className="btn sm !py-0 !px-1.5 !text-2xs whitespace-nowrap" pendingText="…" title="An idea titled with this question, on the Ideas board for a person to approve">Make an idea</SubmitButton>
                                              </form>
                                            )}
                                          </li>
                                        ))}
                                      </ul>
                                      <span className="block text-micro text-[var(--mute)] mt-1">
                                        {k.questionsSource ?? "Google"}, {formatDay(k.questionsAt)}. An article with this focus keyword is outlined to answer the ones that fit.
                                        {questionsDue(k.questionsAt, new Date()) && <> {fetchForm(true)}</>}
                                      </span>
                                    </details>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {list.length > CLUSTER_ROWS && (
                  <div className="text-2xs mt-2" data-kw-more>
                    {all === cluster
                      ? <Link href={keywordsHref({ q: view.q, only: view.only }, `kw-${list[0].id}`)} className="underline text-[var(--mute)]">Show the first {CLUSTER_ROWS}</Link>
                      : <Link href={keywordsHref({ q: view.q, only: view.only, all: cluster }, `kw-${list[CLUSTER_ROWS].id}`)} scroll={false} className="underline" style={{ color: "var(--accent-on)" }}>Show all {list.length} in “{cluster}”</Link>}
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}
      <datalist id="kw-clusters">
        {allClusters.map((c) => <option key={c} value={c} />)}
      </datalist>
    </div>
  );
}
