import Link from "next/link";
import { pageLabel } from "@/lib/find-answers";
import { ArrowLeft, Check, ExternalLink, X } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { SubmitButton } from "@/components/SubmitButton";
import { FormatChip, Tag } from "@/components/IdeaChips";
import { OutlierChip } from "@/components/OutlierChip";
import { IdeaTopicDialog } from "@/components/IdeaTopicDialog";
import { IdeaClaims } from "@/components/IdeaClaims";
import { IdeaReviewKeys } from "@/components/IdeaReviewKeys";
import { IDEA_TIPS } from "@/lib/help-tips";
import { loadIdeasBoard, cardTitle, isIdeaFormat, STATES, type BoardCard } from "@/lib/ideas-board";
import { duplicatesAmong, openWorkIndex, KIND_LABEL, type Match } from "@/lib/idea-duplicates";
import { SORT_FROM } from "@/lib/idea-sort";
import { ideasSay, rowOf } from "@/lib/idea-claims-run";
import { parseEvidence } from "@/lib/idea-evidence";
import { sourceLabel } from "@/lib/reach";
import { SOURCE_LABEL } from "@/lib/idea-history";
import { REJECT_REASONS, isRejectReason } from "@/lib/reject-reasons";
import { motifHue, parseMotifs } from "@/lib/motifs";
import { formatDay } from "@/lib/zoned-dates";
import { bulkIdeasAction } from "@/app/actions/ideas-bulk";
import { draftFromIdeaAction, mergeBlogIdeasAction, setBlogIdeaStatusAction } from "@/app/actions/blog-ideas";
import { draftSocialIdeaNowAction, setSocialIdeaStatusAction } from "@/app/actions/social-ideas";
import { updateIdeaStatusAction, writeIdeaToCanvasAction } from "@/app/actions/ideas";
import { setRejectReasonAction, undoRejectAction } from "@/app/actions/idea-reject";
import { mergeDuplicateIdeaAction } from "@/app/actions/idea-merge";
import {
  currentKey, isReviewKey, nextWaiting, parseSkip, queueWindow, reviewHref, reviewKey, withoutSkip, withSkip, QUEUE_SHOW, SORT_PATH,
} from "@/lib/ideas-review";

// Ideas review (2026-12-05, the owner's "Ideas review" after the mock-up): the
// Discovered ideas one at a time — the queue, the idea with its decision on
// top, and what it was drawn from beside it. The board's other face, for the
// weekly "go through what the engine found".
//
// It owns NO data. The queue is the board's own loader (lib/ideas-board.ts)
// narrowed to Discovered, newest first; Approve and Reject are the board's
// bulk action with one idea in it (actions/ideas-bulk.ts — same rules, same
// audit rows), which comes back here with the next idea in `at` and the
// decided one in `did`; Undo, the reasons, Merge and the Topic picker are the
// forms the board's cards carry. What is shown and what comes next is
// lib/ideas-review.ts.
//
// ⚠ "Not yet" writes nothing: no idea table has a set-aside field. It passes
// the idea over for this pass (the address's `skip`) and it stays Discovered.
// Don't word it as a snooze, and don't promise a date.
//
// Readable by every member; a viewer gets the queue, the idea and the
// evidence, and no button that changes anything.

type SP = { format?: string; channel?: string; topic?: string; q?: string; at?: string; did?: string; later?: string; skip?: string; ok?: string; err?: string };

const quoted = (s: string) => `“${s.length > 90 ? `${s.slice(0, 90)}…` : s}”`;
const detailHref = (c: BoardCard) =>
  c.format === "article" ? `/ideas/article/${c.row.id}` : c.format === "social" ? `/ideas/social/${c.row.id}` : `/channels/${c.row.channel.id}/ideas/${c.row.id}`;
const topicName = (c: BoardCard): string | null => (c.format === "video" ? c.row.workspaceTopic?.name ?? null : c.row.topic?.name ?? null);
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
// The bulk action's own sentence for one idea moved, and the two draft actions' — the notice says the same with the title.
const PLAIN_OK = /^(1 idea (approved|rejected)\.|Drafted — )/;

export default async function IdeasReview({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const kept = {
    format: isIdeaFormat(sp.format) ? sp.format : undefined,
    channel: sp.channel || undefined,
    topic: sp.topic || undefined,
    q: sp.q?.trim() || undefined,
  };
  const [board, index] = await Promise.all([
    loadIdeasBoard(workspace.id, { ...kept, sort: "newest" }),
    openWorkIndex(workspace.id),
  ]);
  const dups = duplicatesAmong(index);
  const byKey = new Map(board.cards.map((c) => [reviewKey(c), c]));
  // The queue: everything still Discovered in this view, newest first (the loader's order).
  const waiting = board.cards.filter((c) => c.state === "discovered");
  const says = await ideasSay(workspace.id, waiting.flatMap((c) => rowOf(c) ?? []));
  const queue = waiting.map((c) => ({ key: reviewKey(c), createdAt: c.createdAt.getTime() }));
  const keys = queue.map((q) => q.key);
  // Passed over in this pass — only while they still wait.
  const skip = parseSkip(sp.skip).filter((k) => keys.includes(k));
  const skipped = new Set(skip);
  const at = isReviewKey(sp.at) ? sp.at : null;
  const did = isReviewKey(sp.did) ? sp.did : null;
  const gone = at && !keys.includes(at) ? byKey.get(at) ?? null : null;
  const cur = currentKey(queue, { at, did, skip, goneCreatedAt: gone ? gone.createdAt.getTime() : null });
  const idx = cur ? keys.indexOf(cur) : -1;
  const card = cur ? byKey.get(cur) ?? null : null;
  // What the last press did, read from the idea itself: it is the notice, with Undo.
  const decided = did && did !== cur ? byKey.get(did) ?? null : null;
  const later = !decided && isReviewKey(sp.later) && skipped.has(sp.later) && sp.later !== cur ? byKey.get(sp.later) ?? null : null;
  // `at` named an idea that has left the queue some other way (merged here, decided by someone else).
  const moved = gone && gone !== decided ? gone : null;

  const next = cur ? nextWaiting(keys, cur, skip) : null;
  const href = (over: Parameters<typeof reviewHref>[1] = {}) => reviewHref(kept, { skip, ...over });
  const decideBack = cur ? href({ at: next, did: cur }) : href();
  const boardQuery = new URLSearchParams(Object.entries(kept).filter((e): e is [string, string] => !!e[1])).toString();
  const boardHref = boardQuery ? `/ideas?${boardQuery}` : "/ideas";
  const channelName = kept.channel ? board.channels.find((c) => c.id === kept.channel)?.name ?? null : null;
  const narrowedBy = [
    kept.channel ? `Video${channelName ? ` · ${channelName}` : ""}` : kept.format === "article" ? "Articles" : kept.format === "video" ? "Video" : kept.format === "social" ? "Social posts" : null,
    kept.topic ? (kept.topic === "none" ? "no Topic yet" : board.topics.find((t) => t.id === kept.topic)?.name ?? "one Topic") : null,
    kept.q ? `“${kept.q}”` : null,
  ].filter((v): v is string => !!v);
  const free = keys.length - skip.length;
  const win = queueWindow(keys.length, idx);
  const showOk = !!sp.ok && (!did || (!!decided && !PLAIN_OK.test(sp.ok)));

  return (
    <div data-ideas-review-page>
      <IdeaReviewKeys at={cur} />
      <div className="mb-3 flex flex-wrap items-center gap-2" data-page-head>
        <Link href={boardHref} className="btn sm"><ArrowLeft className="w-3.5 h-3.5" /> Board</Link>
        <h1 className="font-mono font-bold text-xl leading-tight m-0">Review discovered ideas</h1>
        <span className="font-mono text-2xs px-2 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-review-count>
          {card ? <>Idea <b className="tabular-nums">{idx + 1}</b> of <b className="tabular-nums">{keys.length}</b></> : <><b className="tabular-nums">{free}</b> waiting</>}
        </span>
        {skip.length > 0 && (
          <span className="font-mono text-2xs px-2 py-0.5 rounded-full bg-[var(--panel)] text-[var(--mute)]" title="Passed over with Not yet in this pass — still Discovered" data-review-skipped>
            <b className="tabular-nums">{skip.length}</b> not yet
          </span>
        )}
        {card && (
          <span className="inline-flex gap-1.5">
            {idx > 0
              ? <Link href={href({ at: keys[idx - 1] })} className="btn sm" data-review-key="k">Previous</Link>
              : <span className="btn sm opacity-40" aria-disabled="true">Previous</span>}
            {idx < keys.length - 1
              ? <Link href={href({ at: keys[idx + 1] })} className="btn sm" data-review-key="j">Next</Link>
              : <span className="btn sm opacity-40" aria-disabled="true">Next</span>}
          </span>
        )}
        {editor && keys.length >= SORT_FROM && (
          <Link href={SORT_PATH} className="btn sm" title="Publisher suggests a yes or a no for each waiting idea; you decide them together" data-sort-all>Sort them all at once</Link>
        )}
        <span className="flex-1" />
        {card && (
          <span className="hidden md:inline-flex flex-wrap items-center gap-1.5 text-2xs text-[var(--mute)]" data-review-keys>
            Keys:
            {editor && <><Kbd>A</Kbd> approve <Kbd>D</Kbd> {card.format === "video" ? "write" : "draft now"} <Kbd>N</Kbd> not yet <Kbd>R</Kbd> reject</>}
            <Kbd>J</Kbd> <Kbd>K</Kbd> next, previous
          </span>
        )}
      </div>

      {narrowedBy.length > 0 && (
        <p className="text-2xs text-[var(--mute)] m-0 mb-3" data-review-narrowed>
          Only {narrowedBy.join(" · ")}. <Link href={reviewHref({})} className="underline">Review everything</Link>
        </p>
      )}
      {showOk && <p className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>{sp.ok}</p>}
      {sp.err && <p className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-review-err>{sp.err}</p>}

      {decided && <DecidedNotice c={decided} editor={editor} />}
      {later && (
        <div role="status" className="mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-2 bg-[var(--panel)]" data-review-notice="later">
          <span className="min-w-0 flex-1"><b>Not yet:</b> <span className="break-words">{quoted(cardTitle(later))}</span> stays in Discovered.</span>
          <Link href={href({ at: reviewKey(later), skip: withoutSkip(skip, reviewKey(later)) })} className="btn sm" data-review-key="u">Undo</Link>
        </div>
      )}
      {moved && (
        <p className="text-xs text-[var(--mute)] m-0 mb-3" data-review-moved>
          <span className="break-words">{quoted(cardTitle(moved))}</span> is no longer waiting — it is {moved.format === "article" && moved.row.status === "merged" ? "merged into another idea" : (STATES.find((s) => s.state === moved.state)?.title ?? moved.state).toLowerCase()} now.
        </p>
      )}

      {!card ? (
        <>
          <section className="card flex flex-wrap items-center gap-3 mb-3" data-review-done>
            <p className="m-0 text-sm font-semibold flex-1 min-w-48">
              {keys.length === 0
                ? `Nothing ${narrowedBy.length ? "in this view " : ""}is waiting for a yes or no.`
                : `That is everything waiting. ${skip.length} ${skip.length === 1 ? "idea is" : "ideas are"} set aside as Not yet and ${skip.length === 1 ? "stays" : "stay"} in Discovered.`}
            </p>
            {keys.length > 0 && <Link href={reviewHref(kept)} className="btn">Go through them again</Link>}
            <Link href={boardHref} className="btn primary">Back to the board</Link>
          </section>
          {keys.length > 0 && <div className="max-w-md"><Queue cards={waiting} win={win} cur={null} skipped={skipped} says={says} hrefFor={(k) => href({ at: k })} /></div>}
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_20rem] gap-3 items-start">
          <div className="order-3 lg:order-none lg:row-span-2 xl:row-span-1 min-w-0">
            <Queue cards={waiting} win={win} cur={cur} skipped={skipped} says={says} hrefFor={(k) => href({ at: k })} />
          </div>

          <section aria-label="The idea" className="card flex flex-col gap-3 min-w-0 order-1 lg:order-none" data-review-idea={cur}>
            {editor ? (
              <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--line)]" data-review-actions>
                <form action={bulkIdeasAction}>
                  <input type="hidden" name="op" value="approve" />
                  <input type="hidden" name="sel" value={cur!} />
                  <input type="hidden" name="back" value={decideBack} />
                  <SubmitButton className="btn primary" pendingText="Approving…" data-review-key="a"><Check className="w-4 h-4" /> Approve <BtnKey>A</BtnKey></SubmitButton>
                </form>
                {card.format === "article" && (
                  <form action={draftFromIdeaAction}>
                    <input type="hidden" name="id" value={card.row.id} />
                    <input type="hidden" name="back" value={decideBack} />
                    <SubmitButton className="btn" pendingText="Drafting…" title="Says yes and writes the article now, instead of waiting for the engine. You stay in the queue" data-review-key="d">Draft now <BtnKey>D</BtnKey></SubmitButton>
                  </form>
                )}
                {card.format === "social" && (
                  <form action={draftSocialIdeaNowAction}>
                    <input type="hidden" name="id" value={card.row.id} />
                    <input type="hidden" name="back" value={decideBack} />
                    <SubmitButton className="btn" pendingText="Drafting…" title="Says yes and writes the post now, as a draft. You stay in the queue" data-review-key="d">Draft now <BtnKey>D</BtnKey></SubmitButton>
                  </form>
                )}
                {card.format === "video" && (
                  <form action={writeIdeaToCanvasAction}>
                    <input type="hidden" name="ideaId" value={card.row.id} />
                    <SubmitButton className="btn" pendingText="Opening…" title="Opens the script canvas with this idea loaded — a person writes a video's script, so this leaves the queue" data-review-key="d">Write the script <BtnKey>D</BtnKey></SubmitButton>
                  </form>
                )}
                <Link
                  href={href({ at: next, later: cur, skip: withSkip(skip, cur!) })}
                  className="btn"
                  title="Leaves it in Discovered and moves on — nothing is changed, and it is still here next time"
                  data-review-key="n"
                >
                  Not yet <BtnKey>N</BtnKey>
                </Link>
                <form action={bulkIdeasAction}>
                  <input type="hidden" name="op" value="reject" />
                  <input type="hidden" name="sel" value={cur!} />
                  <input type="hidden" name="back" value={decideBack} />
                  <SubmitButton className="btn !border-[var(--rose)] !text-[var(--rose-on)]" pendingText="Rejecting…" data-review-key="r"><X className="w-4 h-4" /> Reject <BtnKey>R</BtnKey></SubmitButton>
                </form>
              </div>
            ) : (
              <p className="m-0 pb-3 border-b border-[var(--line)] text-xs text-[var(--mute)]" data-read-only>Read-only — an editor approves or rejects ideas.</p>
            )}
            <Idea c={card} skipped={skipped.has(cur!)} editor={editor} topics={board.topics} claims={says.has(cur!) ? (
              <IdeaClaims format={card.format} id={card.row.id} title={cardTitle(card)} why={card.format === "video" ? card.row.strategy : card.row.angle} says={says.get(cur!)!} editor={editor} sources={parseEvidence(card.row.evidence).length > 0} back={href({ at: cur })} />
            ) : null} />
          </section>

          <aside aria-label="Evidence" className="flex flex-col gap-3 min-w-0 order-2 lg:order-none" data-review-evidence>
            <Evidence c={card} dup={dups.get(cur!)} editor={editor} mergeBack={href({ at: next })} />
          </aside>
        </div>
      )}
      {editor && board.topics.length > 0 && <IdeaTopicDialog topics={board.topics} />}
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="font-mono text-micro px-1 py-px rounded border border-[var(--line-2)] bg-[var(--panel)] text-[var(--ink)]">{children}</kbd>;
}

/** A button's key, where there is a keyboard: on a phone the letter would only crowd the button. */
function BtnKey({ children }: { children: React.ReactNode }) {
  return <span className="hidden md:inline"><Kbd>{children}</Kbd></span>;
}

/** What the last press did, with the way back. Read from the idea's own state, so it can't claim what didn't happen. */
function DecidedNotice({ c, editor }: { c: BoardCard; editor: boolean }) {
  const title = <span className="break-words">{quoted(cardTitle(c))}</span>;
  const id = c.row.id;
  if (c.state === "drafted") {
    const open = c.format === "article" ? (c.row.postId ? `/blog/${c.row.postId}` : null)
      : c.format === "social" ? (c.row.socialPost ? `/social/${c.row.socialPost.id}/edit` : null)
      : c.row.scripts[0] ? `/scripts/${c.row.scripts[0].id}` : null;
    return (
      <div role="status" className="mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-2" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} data-review-notice="drafted">
        <span className="min-w-0 flex-1"><b>Drafted</b> {title}</span>
        {open && <Link href={open} className="btn sm">Open the draft</Link>}
      </div>
    );
  }
  if (c.state === "approved") {
    return (
      <div role="status" className="mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-2" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} data-review-notice="approved">
        <span className="min-w-0 flex-1"><b>Approved</b> {title}</span>
        {editor && (
          // Back to Discovered: the board's own "Not yet" on an approved card (E-IDE-25), per format.
          <form action={c.format === "article" ? setBlogIdeaStatusAction : c.format === "social" ? setSocialIdeaStatusAction : updateIdeaStatusAction}>
            <input type="hidden" name={c.format === "video" ? "ideaId" : "id"} value={id} />
            <input type="hidden" name="status" value={c.format === "video" ? "new" : "discovered"} />
            <SubmitButton className="btn sm" pendingText="…" data-review-key="u">Undo</SubmitButton>
          </form>
        )}
      </div>
    );
  }
  if (c.state !== "rejected" || (c.format === "article" && c.row.status === "merged")) return null;
  const reason = c.format !== "video" && isRejectReason(c.row.rejectReason) ? c.row.rejectReason : null;
  return (
    <div role="status" className="card mb-3 text-xs flex flex-wrap items-center gap-1.5" style={{ borderColor: "var(--rose)" }} data-review-notice="rejected">
      <span className="min-w-0"><b>Rejected</b> {title}</span>
      {editor && (c.format === "video" ? (
        <form action={updateIdeaStatusAction}>
          <input type="hidden" name="ideaId" value={id} />
          <input type="hidden" name="status" value="new" />
          <SubmitButton className="btn sm" pendingText="…" data-review-key="u">Undo</SubmitButton>
        </form>
      ) : (
        <>
          <form action={undoRejectAction}>
            <input type="hidden" name="format" value={c.format} />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="from" value="discovered" />
            <SubmitButton className="btn sm" pendingText="…" data-review-key="u">Undo</SubmitButton>
          </form>
          {/* E-IDE-18: a reason tells discovery what to steer away from. */}
          <span className="text-[var(--mute)] ml-1">Why?</span>
          {(Object.keys(REJECT_REASONS) as Array<keyof typeof REJECT_REASONS>).map((k) => (
            <form key={k} action={setRejectReasonAction}>
              <input type="hidden" name="format" value={c.format} />
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="reason" value={k} />
              <button className={"btn sm" + (reason === k ? " primary" : "")} aria-pressed={reason === k}>{REJECT_REASONS[k]}</button>
            </form>
          ))}
        </>
      ))}
    </div>
  );
}

/** The waiting ideas, the page of them the current one is on. */
function Queue({ cards, win, cur, skipped, says, hrefFor }: { cards: BoardCard[]; says: Map<string, unknown>; win: { start: number; end: number }; cur: string | null; skipped: Set<string>; hrefFor: (key: string) => string }) {
  return (
    <nav aria-label="Waiting for review" className="card !p-2 flex flex-col gap-1 lg:max-h-[calc((100vh-15rem)/var(--ui-zoom))] lg:overflow-y-auto" data-review-queue>
      <h2 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-1">Discovered, newest first · {cards.length}</h2>
      {win.start > 0 && (
        <Link href={hrefFor(reviewKey(cards[Math.max(0, win.start - QUEUE_SHOW)]))} prefetch={false} className="text-2xs underline px-2 py-1" data-queue-newer>↑ {win.start} newer</Link>
      )}
      {cards.slice(win.start, win.end).map((c) => {
        const k = reviewKey(c);
        const on = k === cur;
        return (
          <Link
            key={k}
            href={hrefFor(k)}
            prefetch={false}
            aria-current={on ? "true" : undefined}
            data-review-row={k}
            className="rounded-lg border px-2 py-1.5 flex flex-col gap-1 min-w-0"
            style={on ? { background: "var(--blue-soft)", borderColor: "var(--blue)" } : { borderColor: "var(--line)" }}
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <FormatChip format={c.format} channel={c.format === "video" ? c.row.channel.name : undefined} />
              <span className="font-mono text-micro" data-row-status>{skipped.has(k) ? "Not yet" : "Waiting"}</span>
              {says.has(k) && <Tag hue="amber" title="It states a figure, a study or a result nobody has a source for">no source</Tag>}
            </span>
            <span className="text-xs font-semibold leading-snug break-words">{cardTitle(c)}</span>
          </Link>
        );
      })}
      {win.end < cards.length && (
        <Link href={hrefFor(reviewKey(cards[win.end]))} prefetch={false} className="text-2xs underline px-2 py-1" data-queue-older>↓ {cards.length - win.end} older</Link>
      )}
    </nav>
  );
}

/** The idea itself: what it is, where it sits, why it ranks, and the two ways to change it. */
function Idea({ c, skipped, editor, topics, claims }: { c: BoardCard; skipped: boolean; editor: boolean; topics: { id: string; name: string }[]; claims: React.ReactNode }) {
  const topic = topicName(c);
  const title = cardTitle(c);
  const origin = c.format === "video" ? (c.row.sourceVideoId ? SOURCE_LABEL.research : null) : SOURCE_LABEL[c.row.source] ?? c.row.source;
  const why = c.format === "video" ? c.row.strategy : c.row.angle;
  const reasons = c.format === "article" ? (c.row.priorityReason ?? "").split("\n").map((l) => l.trim()).filter(Boolean) : [];
  const motifs = c.format === "article" ? parseMotifs(c.row.motifs) : [];
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <FormatChip format={c.format} channel={c.format === "video" ? c.row.channel.name : undefined} />
        <span data-review-topic><Tag hue={topic ? "indigo" : undefined}>{topic ?? "No topic yet"}</Tag></span>
        {c.format === "video"
          ? c.row.outlierScore != null && <OutlierChip score={c.row.outlierScore} views={c.row.sourceVideo?.views} size="xs" title={IDEA_TIPS.outlier} />
          : c.row.priority != null && <Tag title={c.format === "article" ? c.row.priorityReason ?? undefined : undefined}>priority {c.row.priority}</Tag>}
        {skipped && <Tag hue="amber" title="Passed over in this pass — still Discovered">Not yet</Tag>}
        <span className="text-2xs text-[var(--mute)]">{origin ? `${origin} · ${formatDay(c.createdAt)}` : `added ${formatDay(c.createdAt)}`}</span>
      </div>
      <h2 className="font-mono font-bold text-xl sm:text-2xl leading-tight m-0 break-words" data-review-title>{title}</h2>
      {why && <p className="text-sm m-0">{why}</p>}
      {claims}

      {c.format === "article" && (
        <>
          {(c.row.keyword || c.row.tier || motifs.length > 0 || c.row.seasonalHook) && (
            <div className="flex flex-wrap items-center gap-1">
              {c.row.keyword && <Tag>{c.row.keyword}</Tag>}
              {c.row.tier && <Tag>T{c.row.tier}</Tag>}
              {motifs.map((m) => <Tag key={m.key} hue={motifHue(m.key)}>{m.key} {m.weight}%</Tag>)}
              {c.row.seasonalHook && <Tag hue="cyan">{c.row.seasonalHook}</Tag>}
            </div>
          )}
          {c.row.audience && <p className="text-xs text-[var(--mute)] m-0">for {c.row.audience}</p>}
          {c.row.targetPage && <p className="text-xs text-[var(--mute)] m-0 break-all">supports {c.row.targetPage}</p>}
          {c.row.dedupeNote && (
            <p className="text-xs m-0" style={{ color: "var(--amber-on)" }}>
              {c.row.dedupeNote}{c.row.refreshPostId ? " — refresh it rather than writing a new one." : ""}
            </p>
          )}
        </>
      )}
      {c.format === "video" && (c.row.suggestedLength || c.row.merit) && (
        <div className="flex flex-wrap items-center gap-1">
          {c.row.suggestedLength && <Tag>{c.row.suggestedLength}</Tag>}
          {c.row.merit && <Tag>{c.row.merit}</Tag>}
        </div>
      )}

      {c.format === "article" && c.row.priority != null && (
        <div className="rounded-lg bg-[var(--panel)] p-3 flex flex-col gap-1.5" data-review-why>
          <h3 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-0">Why it scored {c.row.priority}</h3>
          {reasons.length ? (
            <ul className="m-0 pl-4 text-xs flex flex-col gap-0.5">
              {reasons.map((l, i) => <li key={i} data-priority-line>{l}</li>)}
            </ul>
          ) : (
            <p className="m-0 text-xs text-[var(--mute)]">No breakdown was stored with this score.</p>
          )}
        </div>
      )}
      {c.format === "video" && c.row.outlierScore != null && (
        <div className="rounded-lg bg-[var(--panel)] p-3 flex flex-col gap-1.5" data-review-why>
          <h3 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-0">Why it stands out</h3>
          <p className="m-0 text-xs">{IDEA_TIPS.outlier}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {editor && topics.length > 0 && (
          <button type="button" data-topic-pick data-format={c.format} data-id={c.row.id} data-topic={c.row.topicId ?? ""} data-title={title.slice(0, 160)} className="underline decoration-dotted">
            {c.row.topicId ? "Change its Topic" : "Tag it with a Topic"}
          </button>
        )}
        <Link href={detailHref(c)} className="underline">
          {!editor ? "Open its page" : c.format === "article" ? "Edit tags or merge" : c.format === "social" ? "Edit the idea" : "Open its page"}
        </Link>
      </div>
    </>
  );
}

/** Beside the idea: the open work it looks like (E-IDE-03), then what discovery drew it from (Reach). */
function Evidence({ c, dup, editor, mergeBack }: { c: BoardCard; dup: Match | undefined; editor: boolean; mergeBack: string }) {
  const sources = parseEvidence(c.row.evidence);
  // Where a person or the research made it from — a link, not a live source.
  const from =
    c.format === "social"
      ? (c.row.source === "article" || c.row.source === "share") && c.row.sourceBlogPost ? { label: `${c.row.source === "share" ? "Shares the article" : "An angle from the article"}: ${c.row.sourceBlogPost.title}`, href: `/blog/${c.row.sourceBlogPost.id}` }
        : c.row.source === "research" && c.row.sourceVideo ? { label: `Made from the research video: ${c.row.sourceVideo.title}`, href: `/intel/videos/${c.row.sourceVideo.id}` }
        : c.row.source === "rss" && c.row.sourceUrl && /^https?:\/\//i.test(c.row.sourceUrl) ? { label: `From a feed: ${host(c.row.sourceUrl) || "link"}`, href: c.row.sourceUrl }
        : c.row.source === "website" && c.row.sourceUrl ? { label: `From your website: ${pageLabel(c.row.sourceUrl)}`, href: c.row.sourceUrl }
        : null
      : c.row.sourceVideoId ? { label: "Made from a research video", href: `/intel/videos/${c.row.sourceVideoId}` }
      : null;
  const canMerge = editor && !!dup && dup.kind === c.format;
  return (
    <>
      {dup && (
        <section className="rounded-xl border p-3 text-xs flex flex-col gap-1.5" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-review-dup={`${dup.kind}:${dup.id}`}>
          <h2 className="font-mono font-bold text-sm m-0" style={{ color: "var(--amber-on)" }}>Looks like one you already have</h2>
          <Link href={dup.href} className="font-semibold underline break-words">{dup.title}</Link>
          <p className="m-0">The {KIND_LABEL[dup.kind]}, {dup.status.replace(/_/g, " ")} · {Math.round(dup.sim * 100)}% the same words</p>
          {canMerge && (c.format === "article" ? (
            <form action={mergeBlogIdeasAction}>
              <input type="hidden" name="sourceId" value={c.row.id} />
              <input type="hidden" name="targetId" value={dup.id} />
              <SubmitButton className="btn sm" pendingText="Merging…">Merge into it</SubmitButton>
            </form>
          ) : (
            <form action={mergeDuplicateIdeaAction}>
              <input type="hidden" name="format" value={c.format} />
              <input type="hidden" name="sourceId" value={c.row.id} />
              <input type="hidden" name="targetId" value={dup.id} />
              <input type="hidden" name="back" value={mergeBack} />
              <SubmitButton className="btn sm" pendingText="Merging…">Merge into it</SubmitButton>
            </form>
          ))}
          <p className="m-0 text-2xs">{canMerge ? "It only points — nothing is merged or hidden unless you press Merge." : "It only points — nothing is merged or hidden."}</p>
        </section>
      )}
      <section className="card !p-3 flex flex-col gap-2" data-review-sources={sources.length}>
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="font-mono font-bold text-sm m-0">Evidence</h2>
          <span className="text-2xs text-[var(--mute)]">{sources.length === 0 ? "no live sources" : `${sources.length} source${sources.length === 1 ? "" : "s"}`}</span>
        </div>
        {sources.map((e) => (
          <article key={e.url} className="rounded-lg border border-[var(--line)] p-2.5 flex flex-col gap-1 min-w-0" data-review-source>
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag>{sourceLabel(e.source, e.url)}</Tag>
              <span className="text-2xs text-[var(--mute)] break-all">{host(e.url)}</span>
            </div>
            <p className="m-0 text-xs font-semibold leading-snug break-words">{e.title || e.url}</p>
            <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-2xs underline inline-flex items-center gap-1 self-start">Open the source <ExternalLink className="w-3 h-3" /></a>
          </article>
        ))}
        {from && (
          <p className="m-0 text-xs break-words" data-review-from>
            {from.href.startsWith("/")
              ? <Link href={from.href} className="underline">{from.label}</Link>
              : <a href={from.href} target="_blank" rel="noopener noreferrer" className="underline">{from.label}</a>}
          </p>
        )}
        {sources.length === 0 && !from && (
          <p className="m-0 text-xs text-[var(--mute)]">
            Nothing was stored about where this idea came from.{c.format === "article" && c.row.priority != null ? " Its score's working is beside it." : ""}
          </p>
        )}
        {sources.length > 0 && <p className="m-0 text-2xs text-[var(--mute)]">What people were discussing when discovery proposed it. The links open the outside pages.</p>}
      </section>
    </>
  );
}
