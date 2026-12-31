import Link from "next/link";
import { Check, Star, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { deepResearchAction, starResearchAction, deleteResearchAction, ideasFromReportAction, rereadResearchAction, addResearchLinkAction } from "@/app/actions/research";
import { AiAssist } from "@/components/AiAssist";
import { canEdit } from "@/lib/acl";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { ProvenanceChip } from "@/components/ProvenanceChip";
import { readJson } from "@/lib/db/json";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay, formatZonedMoment } from "@/lib/zoned-dates";
import { AutoRefresh } from "@/components/AutoRefresh";
import { storage } from "@/lib/storage";
import { formatBytes } from "@/lib/documents/kinds";
import { anglesFromReport } from "@/lib/report-angles";
import {
  GIVEN_ANCHOR, REPORT_KIND, SAVED_FOLD, SOURCES_SHOWN, citable, deepResearchHref, defaultFocus, givenAnchor, givenSummary, isFileKind, isSourceId,
  kindLabel, linkCitations, otherReports, parseGiven, questionFromAddress, suggest,
} from "@/lib/deep-research";
import { CitationJump, MakeIdeasButton, ResearchRunning } from "@/components/DeepResearchBits";
import { Tag } from "@/components/IdeaChips";

// Deep research: the report IS the page (2026-12-05, the "Deep research"
// mock-up; the owner's "proceed on all the way thru"). Until then this was a
// run form, an Add a link card, a library list at the left and the open item
// at the right with its sources folded under it.
//
// It owns NO data and no new action. A report is a `ResearchSource` of kind
// `ai_research`; what it was given is that row's `webSources`; the ideas it
// suggests are read from its own text (`anglesFromReport`). The library also
// holds what people saved — links and files — and those open in the same place.
//
// ⚠ A report's text and its sources are OUTSIDE text. The report renders
// through MarkdownMessage (no raw HTML); a source's title is a text node; a
// "[3]" becomes a link only to a row on this page, and only for a number the
// report was stored with (`lib/deep-research.ts`). A saved link's or a file's
// text stays in a <pre>.
// ⚠ ONE primary button: "Make N ideas from this report" while the open report
// still suggests one, otherwise "Run deep research". Never both.
// ⚠ Nothing is estimated. The depth a report was run at is not stored, so it
// is not shown; a report saved without its sources says so.

/** What the page itself shows of a long document: the page shouldn't weigh a megabyte. */
const SHOWN_CHARS = 50_000;
/** Rows of the library the page lists; the rest are found from Research's search. */
const LIBRARY_MAX = 60;
/** The one form the ideas' boxes, further down the page, belong to. */
const MAKE = "make-ideas";

const field = "border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm bg-[var(--bg)]";
const foldCard = "card !py-0 !px-3.5";
const foldSummary = "flex items-center min-h-11 font-mono text-sm font-bold cursor-pointer";
const rowLink = "text-xs font-semibold leading-snug underline-offset-2 hover:underline break-words";

export default async function ChannelResearchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ focus?: string; q?: string; open?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { workspace, membership } = await requireChannel(id);
  // Viewers read the library; running, starring, deleting and making ideas are an editor's.
  const editor = canEdit(membership.role);
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");

  // The list without the text: a document can be a million characters now (E-ENG-13).
  const library = await db.researchSource.findMany({
    where: { channelId: id, scriptId: null },
    orderBy: [{ starred: "desc" }, { createdAt: "desc" }],
    take: LIBRARY_MAX,
    select: { id: true, title: true, ref: true, kind: true, starred: true, readState: true, createdAt: true },
  });
  const rows = library.map((s) => ({ ...s, createdAt: s.createdAt.getTime(), at: s.createdAt }));
  // The address names an item, or the newest report opens. ⚠ Looked up by id,
  // not in the list above: a source past the list's 60 still opens (Research's
  // search links here).
  const wanted = isSourceId(sp.focus) ? await db.researchSource.findFirst({ where: { id: sp.focus, channelId: id, scriptId: null } }) : null;
  const fallbackId = wanted ? null : defaultFocus(rows);
  const focused = wanted ?? (fallbackId ? await db.researchSource.findFirst({ where: { id: fallbackId, channelId: id, scriptId: null } }) : null);

  const isReport = focused?.kind === REPORT_KIND;
  const isFile = !!focused && isFileKind(focused.kind);
  const reading = focused?.readState === "reading" || focused?.readState === "unread";
  const text = focused?.content ?? null;

  // What a report was given (E-IDE-15), and the ideas its own text suggests.
  const given = parseGiven(isReport ? readJson<unknown>(focused?.webSources ?? null, []) : []);
  const angles = isReport ? anglesFromReport(text) : [];
  const suggested = angles.length
    ? suggest(angles, (await db.idea.findMany({ where: { channelId: id }, select: { title: true } })).map((i) => i.title))
    : [];
  const fresh = suggested.filter((s) => !s.taken).length;
  const makeIsPrimary = editor && fresh > 0;

  const open = focused ? { id: focused.id, kind: focused.kind, createdAt: focused.createdAt.getTime(), starred: focused.starred } : null;
  const { label: reportsLabel, reports } = otherReports(rows, open);
  const saved = rows.filter((r) => r.kind !== REPORT_KIND);
  const asked = questionFromAddress(sp.q);
  const title = focused ? focused.title ?? focused.ref : "";

  // ⚠ `scroll-mt-20` on everything a link on this page jumps to (the box, the column, a source's row): the stage
  // strip is sticky at the top of <main>, and a target that lands under it looks like a link that did nothing.
  return (
    <div data-deep-research>
      {editor ? (
        <form id="ask" data-keep={`research:${id}`} action={deepResearchAction} className="card mb-4 flex flex-col gap-1.5 scroll-mt-20" aria-label="Ask a question" data-ask>
          <input type="hidden" name="channelId" value={id} />
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono font-bold text-xl leading-tight m-0 mr-1">Deep research</h1>
            <textarea
              key={asked}
              name="question"
              required
              rows={1}
              defaultValue={asked}
              aria-label="Your question"
              placeholder="Ask a question to research"
              className={field + " flex-1 basis-80 min-w-0 max-h-40 field-sizing-content"}
            />
            <select name="depth" defaultValue="intermediate" aria-label="Depth: about how many words of sources and report it may run to" className={field}>
              <option value="basic">Basic — 5k</option>
              <option value="intermediate">Intermediate — 15k</option>
              <option value="comprehensive">Comprehensive — 45k</option>
              <option value="exhaustive">Exhaustive — 90k</option>
            </select>
            <SubmitButton className={makeIsPrimary ? "btn" : "btn primary"} pendingText="Researching…" data-run>Run deep research</SubmitButton>
          </div>
          <div className="flex flex-wrap items-start gap-x-5">
            <details className="open:basis-full" data-what-it-reads>
              <summary className="inline-flex items-center min-h-8 text-xs font-semibold cursor-pointer text-[var(--accent-on)]">What it reads</summary>
              <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1 pb-2">
                <label className="flex items-center gap-2 min-h-8 text-xs cursor-pointer" title="The top results are read as whole pages (Jina Reader, then Exa), not just their snippets">
                  <input type="checkbox" name="readSources" value="1" defaultChecked className="w-4 h-4" />
                  Whole pages, not just summaries
                </label>
                <label className="flex items-center gap-2 min-h-8 text-xs cursor-pointer" title="Reddit threads on the question, found through a site search and read with their comments. Adds a What people are saying section">
                  <input type="checkbox" name="includeDiscussions" value="1" defaultChecked className="w-4 h-4" />
                  Reddit threads
                </label>
                <label className="flex items-center gap-2 min-h-8 text-xs cursor-pointer" title="Public posts on Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube and Pinterest, found through a site search — no login. X, Instagram, TikTok and Facebook can't be searched without one.">
                  <input type="checkbox" name="includeSocial" value="1" defaultChecked data-include-social="" className="w-4 h-4" />
                  Public social posts
                </label>
                <label className="flex items-center gap-2 min-h-8 text-xs cursor-pointer" title="The latest video titles of up to three channels on this channel's Competitors list, as context for the niche. They are not sources and are not cited">
                  <input type="checkbox" name="includeCompetitors" value="1" defaultChecked className="w-4 h-4" />
                  Competitor video titles, for context
                </label>
              </div>
            </details>
            <details className="open:basis-full" data-suggest-question>
              <summary className="inline-flex items-center min-h-8 text-xs font-semibold cursor-pointer text-[var(--accent-on)]">Suggest a question</summary>
              <div className="pb-2">
                <AiAssist field="research.notes" target="question" channelId={id} label="Suggest a question" />
              </div>
            </details>
          </div>
          <ResearchRunning keeps={isReport} />
        </form>
      ) : (
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-mono font-bold text-xl leading-tight m-0">Deep research</h1>
          <p className="text-xs text-[var(--mute)] m-0" data-read-only>Asking a question is for editors and admins. The saved reports and sources are below.</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4 items-start">
        {/* The open item: a report, or a saved link or file. */}
        {focused ? (
          <article key={focused.id} className="card flex flex-col gap-3.5 min-w-0" aria-label={isReport ? "Report" : "Saved source"} data-open-item={focused.id} data-kind={focused.kind}>
            <a href="#research-aside" className="lg:hidden self-start text-2xs underline text-[var(--mute)]">{isReport ? "Its sources and the other reports" : "The reports and the saved sources"}</a>
            {editor && (
              <div className="flex flex-wrap items-center gap-2 pb-3.5 border-b border-[var(--line)]" data-item-actions>
                {isReport && fresh > 0 && (
                  <form id={MAKE} action={ideasFromReportAction} data-make-ideas>
                    <input type="hidden" name="id" value={focused.id} />
                    <input type="hidden" name="picked" value="1" />
                    <MakeIdeasButton key={fresh} formId={MAKE} initial={fresh} />
                  </form>
                )}
                <form action={starResearchAction}>
                  <input type="hidden" name="id" value={focused.id} />
                  <SubmitButton className="btn" aria-pressed={focused.starred} title={focused.starred ? "Starred: kept for every script on this channel. Press to unstar" : "Star it to keep it for every script on this channel"} data-star>
                    <Star className="w-4 h-4" fill={focused.starred ? "currentColor" : "none"} style={{ color: focused.starred ? "var(--amber-on)" : undefined }} aria-hidden />
                    {focused.starred ? "Starred" : "Star"}
                  </SubmitButton>
                </form>
                {isReport && (
                  <Link href={deepResearchHref(id, { focus: focused.id, q: title }, "ask")} className="btn" title="Puts this report's question back in the box. Nothing runs until you press Run deep research" data-ask-again>Ask again</Link>
                )}
                {isFile && !reading && (
                  <form action={rereadResearchAction}>
                    <input type="hidden" name="id" value={focused.id} />
                    <input type="hidden" name="channelId" value={id} />
                    <SubmitButton className="btn" pendingText="Starting…" data-read-again="">Read again</SubmitButton>
                  </form>
                )}
                {/* ⚠ `ml-auto`, not a spacer before it: when the row wraps on a phone the button stays at the right
                    edge, so the confirmation — anchored to that edge — opens inside the card, not off the screen. */}
                <details className="relative ml-auto" data-delete>
                  <summary className="btn list-none [&::-webkit-details-marker]:hidden" style={{ color: "var(--rose-on)" }}><Trash2 className="w-4 h-4" aria-hidden /> Delete</summary>
                  <form action={deleteResearchAction} className="card absolute right-0 top-full mt-1 z-20 w-64 !p-3 flex flex-col gap-2 shadow-lg">
                    <input type="hidden" name="id" value={focused.id} />
                    <input type="hidden" name="channelId" value={id} />
                    <p className="text-xs m-0">Delete this {isReport ? "report" : isFile ? "file and its text" : "saved source"}? It can&apos;t be brought back.{isReport ? " Ideas already made from it stay." : ""}</p>
                    <SubmitButton className="btn sm self-start" pendingText="Deleting…" data-delete-yes>Yes, delete it</SubmitButton>
                  </form>
                </details>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              {!isReport && <span className="self-start"><Tag>{kindLabel(focused.kind)}</Tag></span>}
              <h2 className={"font-mono font-bold leading-tight m-0 max-w-[45rem] break-words " + (isReport ? "text-2xl" : "text-lg")} data-item-title>{title}</h2>
              <div className="text-xs text-[var(--mute)] flex flex-wrap items-center gap-x-2 gap-y-1" data-item-meta>
                <span>
                  {isReport && <>{givenSummary(given.sources)} · finished </>}
                  {formatZonedMoment(focused.createdAt, tz)} · {focused.wordCount.toLocaleString("en-US")} words{focused.bytes != null && ` · ${formatBytes(Number(focused.bytes))}`}{focused.starred && " · starred"}
                  {isFile && <> · <a href={storage.url(focused.ref)} target="_blank" rel="noreferrer" className="underline" data-open-original="">open the file</a></>}
                  {!isReport && !isFile && /^https?:\/\//i.test(focused.ref) && <> · <a href={focused.ref} target="_blank" rel="noopener noreferrer" className="underline">open the link</a></>}
                </span>
                {isReport && focused.writtenBy && <span className="inline-flex items-center gap-1">written by <ProvenanceChip stamp={focused.writtenBy} what="report" timeZone={tz} /></span>}
              </div>
            </div>

            {isFile && reading && (
              <p className="text-xs m-0" data-research-reading="">Reading this file… it carries on in the background, and this page shows the text when it&apos;s done.</p>
            )}
            {reading && <AutoRefresh seconds={5} />}
            {focused.readNote && (
              <p className="text-xs m-0" style={{ color: isFile ? "var(--amber-on)" : "var(--mute)" }} data-research-note="">{focused.readNote}</p>
            )}

            {/* A report is the model's markdown, rendered without raw HTML (E-IDE-15); other sources stay as extracted text. */}
            {isReport ? (
              <div className="max-w-[45rem]" data-report-rendered>
                <MarkdownMessage content={linkCitations(text ?? "(empty)", citable(given))} className="text-base" />
              </div>
            ) : isFile && !text ? (
              <p className="text-sm text-[var(--mute)] m-0">{reading ? "No text yet." : "No text could be taken from this file."}</p>
            ) : (
              <pre className="text-sm whitespace-pre-wrap font-sans leading-[1.6] m-0 max-w-[45rem]">{(text ?? "(empty)").slice(0, SHOWN_CHARS)}</pre>
            )}
            {text && text.length > SHOWN_CHARS && !isReport && (
              <p className="text-xs text-[var(--mute)] m-0" data-research-shown="">Showing the first {SHOWN_CHARS.toLocaleString("en-US")} of {text.length.toLocaleString("en-US")} characters here. The assistant can read all of them.</p>
            )}

            {isReport && (
              <section className="flex flex-col gap-0.5 p-3 rounded-lg border border-[var(--line)]" aria-label="Ideas this report suggests" data-suggested>
                <h3 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-0">Ideas this report suggests</h3>
                {suggested.length === 0 ? (
                  <p className="text-xs text-[var(--mute)] m-0 mt-1">This report has no Suggested angles list, so there are no ideas to make from it.</p>
                ) : (
                  <>
                    <p className="text-2xs text-[var(--mute)] m-0 mb-1">Read from the report&apos;s own Suggested angles. {editor ? "Each ticked one becomes" : "Each can become"} a video idea on this channel, under Discovered.</p>
                    {suggested.map((s) => {
                      const words = (
                        <span className="min-w-0">
                          <span className="font-semibold break-words">{s.title}</span>
                          {s.angle && <span className="block text-xs text-[var(--mute)] break-words">{s.angle}</span>}
                        </span>
                      );
                      return s.taken || !editor ? (
                        <div key={`${s.index}-${s.taken}`} className="flex items-start gap-2.5 min-h-9 py-1.5 text-sm" data-suggestion={s.taken ? "taken" : "open"}>
                          {s.taken
                            ? <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--green-on)" }} aria-hidden />
                            : <span className="w-4 shrink-0 text-center text-[var(--mute)]" aria-hidden>·</span>}
                          {words}
                          {s.taken && <span className="shrink-0"><Tag hue="green">Already an idea</Tag></span>}
                        </div>
                      ) : (
                        <label key={`${s.index}-open`} className="flex items-start gap-2.5 min-h-9 py-1.5 text-sm cursor-pointer" data-suggestion="pick">
                          <input type="checkbox" name="pick" value={s.index} form={MAKE} defaultChecked className="w-4 h-4 shrink-0 mt-0.5" />
                          {words}
                        </label>
                      );
                    })}
                    {suggested.some((s) => s.taken) && <Link href={`/ideas?channel=${id}`} className="self-start text-xs underline mt-1" data-open-board>Open the Ideas board</Link>}
                  </>
                )}
              </section>
            )}
          </article>
        ) : (
          <div className="card text-center py-12 text-sm text-[var(--mute)]" data-research-empty>
            {editor ? "Ask a question above and the report opens here, with what it read beside it." : "No research has been saved for this channel yet."}
          </div>
        )}

        {/* What it was given, the other reports, and what people saved. On a wide screen the column stays beside
            the text while it scrolls, so a pressed "[3]" shows its source without moving the reader.
            ⚠ `top-6` + <main>'s 24 px padding clears the stage strip, which is sticky flush with <main>'s top (36 px, one
            row at this width), by 12 px; the height leaves the app header, that strip and a margin, so the column's own
            foot is reachable. */}
        <aside id="research-aside" className="flex flex-col gap-3 min-w-0 scroll-mt-20 lg:sticky lg:top-6 lg:max-h-[calc(100vh/var(--ui-zoom,1)_-_10rem)] lg:overflow-y-auto" aria-label="Sources and other reports">
          {isReport && (
            <details open className={foldCard} data-web-sources>
              <summary className={foldSummary}>Sources it was given ({given.sources.length})</summary>
              {given.sources.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0 pb-3">No sources are recorded for this report.</p>
              ) : (
                <div className="group/given flex flex-col gap-2 pb-3">
                  {!given.numbered && <p className="text-2xs text-[var(--mute)] m-0">Listed in the order they were given. This report was saved before each source kept its number, so the [n] marks in its text are not linked.</p>}
                  <ol className="m-0 p-0 list-none flex flex-col">
                    {given.sources.map((s, i) => (
                      <li
                        key={i}
                        id={s.n != null ? givenAnchor(s.n) : undefined}
                        className={"items-baseline gap-2.5 py-1.5 px-1 border-t border-[var(--line)] rounded-sm scroll-mt-20 data-[cited]:bg-[var(--accent-soft)] target:bg-[var(--accent-soft)] "
                          + (i < SOURCES_SHOWN ? "flex" : "hidden group-has-[input:checked]/given:flex data-[cited]:flex target:flex")}
                        data-given={s.n ?? i + 1}
                      >
                        <span className="font-mono text-xs font-bold w-6 shrink-0 text-right">{s.n ?? i + 1}</span>
                        <span className="min-w-0 flex flex-col gap-px">
                          <a href={s.url} target="_blank" rel="noopener noreferrer" className={rowLink + " text-[var(--accent-on)]"}>{s.title}</a>
                          <span className="text-2xs text-[var(--mute)] break-words" data-source-tag="">{[s.site, s.from, s.read ? "read in full" : null].filter(Boolean).join(" · ")}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {given.sources.length > SOURCES_SHOWN && (
                    <label className="btn sm self-start cursor-pointer has-[:checked]:!hidden" data-show-all>
                      <input type="checkbox" className="sr-only" />
                      Show all {given.sources.length}
                    </label>
                  )}
                </div>
              )}
            </details>
          )}

          {(reports.length > 0 || isReport) && (
            <details open={!isReport} className={foldCard} data-reports>
              <summary className={foldSummary}>{reportsLabel} ({reports.length})</summary>
              {reports.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0 pb-3">This is the only report on this channel.</p>
              ) : (
                <ul className="m-0 p-0 pb-2 list-none flex flex-col">
                  {reports.map((r) => (
                    <li key={r.id} className="flex flex-col gap-px py-1.5 border-t border-[var(--line)]">
                      <Link href={deepResearchHref(id, { focus: r.id })} className={rowLink}>{r.title ?? r.ref}</Link>
                      <span className="text-2xs text-[var(--mute)]">{formatDay(r.at, tz)}{r.starred && " · starred"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}

          <details open={!isReport || sp.open === SAVED_FOLD} className={foldCard} data-saved>
            <summary className={foldSummary}>Saved links and files ({saved.length})</summary>
            <div className="flex flex-col gap-2 pb-3">
              {/* Add a link (Reach): read with the channel made for it, then kept here. */}
              {editor && (
                <form action={addResearchLinkAction} className="flex flex-wrap items-center gap-2" data-add-link>
                  <input type="hidden" name="channelId" value={id} />
                  <input name="url" type="url" required aria-label="Add a link" placeholder="Add a link: https://" className={field + " flex-1 basis-44 min-w-0 !py-1.5"} title="A page, a YouTube video, a Reddit thread, a public social post or a GitHub repository. Public links only" />
                  <SubmitButton className="btn sm" pendingText="Reading…">Read and add</SubmitButton>
                  <p className="basis-full text-2xs text-[var(--mute)] m-0">
                    A page is read as clean text, a video by its captions, a Reddit thread with its comments, a public social post by its text, a GitHub repository by its README. It is saved here, beside the reports; a finished report&apos;s own sources don&apos;t change.
                  </p>
                </form>
              )}
              {saved.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0">Nothing saved yet.{editor ? " A link added here, or a file attached in the assistant, is kept for this channel." : ""}</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {saved.map((r) => (
                    <li key={r.id} className={"flex flex-col gap-px py-1.5 px-1 border-t border-[var(--line)] rounded-sm " + (focused?.id === r.id ? "bg-[var(--accent-soft)]" : "")}>
                      <Link href={deepResearchHref(id, { focus: r.id })} className={rowLink} aria-current={focused?.id === r.id ? "true" : undefined}>{r.title ?? r.ref}</Link>
                      <span className="text-2xs text-[var(--mute)]">
                        {kindLabel(r.kind)} · {formatDay(r.at, tz)}{r.starred && " · starred"}
                        {(r.readState === "reading" || r.readState === "unread") && " · being read"}{r.readState === "failed" && " · could not be read"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          {library.length === LIBRARY_MAX && (
            <p className="text-2xs text-[var(--mute)] m-0 px-1" data-library-cap>
              These lists hold the {LIBRARY_MAX} newest items, starred first. <Link href="/research?in=saved" className="underline">Research&apos;s search</Link> finds the rest.
            </p>
          )}
        </aside>
      </div>
      {isReport && given.numbered && <CitationJump key={focused?.id} prefix={GIVEN_ANCHOR} />}
    </div>
  );
}
