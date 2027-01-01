import { SourceFinder } from "@/components/SourceFinder";
import { BrandReason } from "@/components/BrandReason";
import Link from "next/link";
import { STORIES_AT } from "@/lib/customer-stories";
import { SubmitButton } from "@/components/SubmitButton";
import { AnswerBox } from "@/components/AnswerBox";
import { TakeOut } from "@/components/TakeOut";
import { TakeOutAll } from "@/components/TakeOutAll";
import { LookForAnswers } from "@/components/LookForAnswers";
import { SayAnswers } from "@/components/SayAnswers";
import { foundWaiting, webAsks } from "@/lib/web-answers";
import { AskSomeone, SentBy } from "@/components/AskSomeone";
import { UnsourcedNote } from "@/components/Unsourced";
import { LookOnWebsite, SeenOnWebsite, SendToWebsite } from "@/components/SendToWebsite";
import { handDay, handDayLine, handDayShort, handoffStatus } from "@/lib/web-handoff";
import { markPublishedManuallyAction } from "@/app/actions/blog-export";
import { answeredBy, lastSent, wasAsked, type Asked } from "@/lib/ask-expert";
import { CopyButton } from "@/components/CopyButton";
import { Tag } from "@/components/IdeaChips";
import { networkFor } from "@/lib/social/networks";
import { formatDay, formatShortDay, formatZonedMoment } from "@/lib/zoned-dates";
import type { InboxData, InboxQuestion } from "@/lib/inbox";
import { snoozeChoices, type QueueItem } from "@/lib/inbox-queue";
import { assignInboxItemAction, snoozeInboxItemAction } from "@/app/actions/inbox";
import { approveSocialPostAction, requestChangesSocialPostAction } from "@/app/actions/social-workflow";
import { answerFindingsAction, dismissFindingAction } from "@/app/actions/blog-findings";
import { advanceBlogStatusAction, deleteCitationAction, overrideGateAction, verifyCitationAction } from "@/app/actions/blog";
import { approveBlogImageAction } from "@/app/actions/blog-images";
import { resendInviteAction } from "@/app/actions/people";

/**
 * The Inbox's open item (2026-12-06, the owner's "Build Inbox" after the
 * mock-up): what one waiting thing is, with ONE main button whose words follow
 * the item, and beside it why it waits.
 *
 * It owns no action. Every button is a form on the action the old cards used —
 * approve / request changes (admins), answer / dismiss, verify / drop, approve
 * an image, move an article on or override its checks, send an invitation
 * again — plus the queue's `back` (lib/inbox-queue.ts), so a press comes back
 * to the queue on the next item and the action's own sentence rides the app's
 * banner.
 *
 * ⚠ A field that belongs to a button in the top row is tied to that button's
 * form with the `form` attribute, never by nesting: the row holds several
 * forms, and a nested <form> is dropped by the parser — "Dismiss" once
 * submitted the ANSWER action that way (see the note this replaced in
 * NeedsYou.tsx). The ids are safe because one item is on the page at a time.
 *
 * A server component with server-action forms: nothing here needs JavaScript.
 */

/** What a post's Approve says while its key asks first — also what a screen reader is told. */
const ASK_POST = "Press A again to approve";

const MAIN = "inbox-main";
const SECOND = "inbox-second";
const OVERRIDE = "inbox-override";

type Who = {
  admin: boolean;
  editor: boolean;
  /** The signed-in person, when they may set aside and take items (an editor). */
  me?: string;
};

type Props = Who & {
  item: QueueItem;
  inbox: Pick<InboxData, "autonomous" | "assignees">;
  timeZone: string;
  origin: string;
  /** Who has a link to answer this article's questions. */
  asked: Asked | null;
  /** Queue-on-approval (`social:autoqueue`): an approved post with no time of its own takes the next free slot. */
  autoqueue: boolean;
  /** When the page was read — "has its time passed?" and the days Not now offers. */
  now: number;
  /** Where a press that settles the item lands: the next item, with this one as `did`. */
  decideBack: string;
  /** This item's own address, for a press that leaves it waiting. */
  stayBack: string;
};

const HUE: Record<QueueItem["kind"], string> = { post: "violet", questions: "amber", claim: "rose", image: "blue", article: "rose", website: "green", story: "violet", invite: "teal" };
const KIND: Record<QueueItem["kind"], string> = { post: "Post", questions: "Question", claim: "Claim", image: "Image", article: "Article held", website: "Finished article", story: "Customer story", invite: "Invitation" };

const networks = (providers: string[]) => providers.map((x) => networkFor(x)?.label ?? x);
const oneLine = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
const imageRole = (role: string) => (role === "og" ? "Open Graph image" : "Featured image");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The chip a row and the open item share. */
export function itemTag(item: QueueItem): { label: string; hue: string } {
  return { label: KIND[item.kind], hue: HUE[item.kind] };
}

/** The line a row leads with, and the open item's heading where it has no better one. */
export function itemTitle(item: QueueItem): string {
  switch (item.kind) {
    case "post": return oneLine(item.post.text, 90) || "A post with no text";
    case "questions": return item.postTitle;
    case "claim": return `“${oneLine(item.citation.claim, 90)}”`;
    case "image": return item.image.postTitle;
    case "article": case "website": return item.article.title;
    case "story": return `${item.story.name} told you how it went`;
    case "invite": return item.invitation.email;
  }
}

/** How many questions there are to answer: a finding may ask three. */
const asks = (findings: InboxQuestion[]) => findings.reduce((n, f) => n + f.questions.length, 0);

/** The small print beside a row's chip: where it is and how it stands — only what the row's own data says. */
export function itemStatus(item: QueueItem, timeZone: string, asked: Asked | null = null): string {
  // Questions a colleague was asked, or has answered, through a link.
  const others = (findings: InboxQuestion[]) => {
    const sent = findings.flatMap((f) => f.suggested);
    const by = answeredBy(sent);
    return by ? ` · ${by} answered` : sent.some(Boolean) ? " · words found to check" : asked && findings.some((f) => wasAsked(asked.since, f)) ? ` · ${asked.name} was asked` : "";
  };
  switch (item.kind) {
    case "post": {
      const nets = networks(item.post.providers);
      return `${nets.length ? nets.join(" · ") : "no network yet"} · ${item.post.scheduledAt ? formatZonedMoment(item.post.scheduledAt, timeZone) : "no time yet"}`;
    }
    case "questions": return `${plural(asks(item.findings), "question", "questions")} · asked ${formatShortDay(new Date(item.since), timeZone)}${others(item.findings)}`;
    case "claim": return item.citation.unsourceable ? "search found no source" : `no source · ${formatShortDay(item.citation.createdAt, timeZone)}`;
    case "image": return `${imageRole(item.image.role)} · made ${formatShortDay(item.image.createdAt, timeZone)}`;
    case "article":
      return item.article.failing.length
        ? `${plural(item.article.failing.length, "check", "checks")} failing${item.findings.length ? ` · ${plural(asks(item.findings), "question", "questions")}` : ""}${others(item.findings)}`
        : item.findings.length ? `${plural(asks(item.findings), "question", "questions")}${others(item.findings)}` : "passes every check";
    case "website": return `${item.article.scheduledAt && !item.article.handoff?.live && !item.article.seen ? `${handDayShort(handDay(item.article.scheduledAt, (d) => formatShortDay(d, timeZone))!)} · ` : ""}${handoffStatus(item.article.handoff, !!item.article.seen)}${item.findings.length ? ` · ${plural(asks(item.findings), "question", "questions")}` : ""}${others(item.findings)}`;
    case "story": return `${item.story.about ? `${oneLine(item.story.about, 60)} · ` : ""}sent ${formatShortDay(item.story.createdAt, timeZone)}`;
    case "invite": return `expires ${formatShortDay(item.invitation.expiresAt, timeZone)}`;
  }
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="font-mono text-micro px-1 py-px rounded border border-[var(--line-2)] bg-[var(--panel)] text-[var(--ink)]">{children}</kbd>;
}

/** A button's key, where there is a keyboard: on a phone the letter would only crowd the button. */
function BtnKey({ children }: { children: React.ReactNode }) {
  return <span className="hidden md:inline"><Kbd>{children}</Kbd></span>;
}

function Back({ to }: { to: string }) {
  return <input type="hidden" name="back" value={to} />;
}

/** A block of the item's own material, set off from the controls. */
function Panel({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-[var(--panel)] border border-[var(--line)] p-3 flex flex-col gap-1.5 min-w-0">
      <h3 className="font-mono text-micro uppercase tracking-wider text-[var(--mute)] m-0">{label}</h3>
      {children}
    </div>
  );
}

const READ_ONLY = "m-0 text-xs text-[var(--mute)]";

export function InboxItem(p: Props) {
  const { item, editor, me, timeZone } = p;
  const tag = itemTag(item);
  const parts = partsFor(p);
  return (
    <section aria-label="The item" className="card flex flex-col gap-3 min-w-0" data-inbox-item={item.key} data-inbox-kind={item.kind}>
      {/* ⚠ Stays in sight from `sm` up (2026-12-06, seen on production): a real article with three
          questions is twice the height of the window, and the ONE main button had scrolled away by the
          time the last box was filled. `<main>` is the scrolling box and nothing between it and this
          row has `overflow`, so `sticky` holds. `-top-6` is `<main>`'s own padding (`p-6`): at `top-0`
          the row stops that far below the edge and a strip of text shows above it. The negative
          margins take the row to the card's edge, so the text passes under it. Not on a phone: the
          row wraps to two lines there. */}
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--line)] sm:sticky sm:-top-6 sm:z-10 sm:-mx-4 sm:-mt-4 sm:px-4 sm:pt-4 sm:rounded-t-xl sm:bg-[var(--card)]" data-inbox-actions>
        {parts.bar}
        {editor && me && <NotNow key={item.key} itemKey={item.key} back={p.decideBack} timeZone={timeZone} now={p.now} />}
        <span className="flex-1" />
        {editor && me && <Whose itemKey={item.key} me={me} assignee={p.inbox.assignees[item.key]} back={p.stayBack} />}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag hue={tag.hue}>{tag.label}</Tag>
        {parts.where.map((w) => <Tag key={w}>{w}</Tag>)}
        <span className="text-2xs text-[var(--mute)]">{parts.origin}</span>
      </div>
      <h2 className="font-mono font-bold text-xl sm:text-2xl leading-tight m-0 break-words" data-inbox-title>{parts.title}</h2>
      {parts.body}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" data-inbox-links>{parts.links}</div>
    </section>
  );
}

type Parts = { bar: React.ReactNode; where: string[]; origin: string; title: string; body: React.ReactNode; links: React.ReactNode };

function partsFor(p: Props): Parts {
  const { item, admin, editor, timeZone, decideBack } = p;
  const ask = { editor, back: decideBack, admin, asked: p.asked, origin: p.origin, stayBack: p.stayBack, timeZone };
  switch (item.kind) {
    case "post": {
      const post = item.post;
      const nets = networks(post.providers);
      return {
        where: nets.length ? nets : ["no network chosen yet"],
        origin: `${post.submittedBy ? `by ${post.submittedBy} · ` : ""}sent for approval ${formatZonedMoment(post.createdAt, timeZone)}`,
        title: nets.length ? `A post for ${nets.length < 2 ? nets[0] : `${nets.slice(0, -1).join(", ")} and ${nets[nets.length - 1]}`}` : "A post with no network chosen yet",
        bar: admin ? (
          <>
            <form action={approveSocialPostAction}>
              <input type="hidden" name="id" value={post.id} />
              <Back to={decideBack} />
              {/* ⚠ A asks first here (`data-inbox-confirm`, InboxKeys): an approval has no undo in the
                  Inbox. While it asks, InboxKeys marks the button `data-asking` and the label turns. A
                  click approves in one click: the click is the deliberate act. */}
              <SubmitButton className="btn primary group/ask" pendingText="Approving…" data-inbox-key="a" data-inbox-confirm={ASK_POST}>
                <span className="inline-flex items-center gap-1.5 group-data-[asking]/ask:hidden">Approve <BtnKey>A</BtnKey></span>
                <span className="hidden group-data-[asking]/ask:inline-flex items-center gap-1.5" data-inbox-asking>Press <Kbd>A</Kbd> again to approve</span>
              </SubmitButton>
            </form>
            <form id={SECOND} data-keep={`post-changes:${post.id}`} action={requestChangesSocialPostAction}>
              <input type="hidden" name="id" value={post.id} />
              <Back to={decideBack} />
              <SubmitButton className="btn" pendingText="Sending back…" title="Sends it back to its author with the note under the post">Request changes</SubmitButton>
            </form>
          </>
        ) : <p className={READ_ONLY} data-read-only>An admin approves this.</p>,
        body: (
          <>
            {post.brand && <BrandReason {...post.brand} />}
            <Panel label="The post, as written">
              <p className="text-sm m-0 whitespace-pre-wrap leading-relaxed break-words" data-inbox-text>{post.text}</p>
              {post.media > 0 && (
                <p className="text-2xs text-[var(--mute)] m-0">
                  It carries {plural(post.media, "picture or video", "pictures or videos")}, not shown here. <Link href={`/social/${post.id}`} className="underline">See it as it will be posted</Link>
                </p>
              )}
            </Panel>
            {admin && (
              <label className="text-xs flex flex-col gap-1">
                <span className="font-semibold">A note for the author, if you ask for changes</span>
                <textarea name="note" form={SECOND} rows={2} maxLength={500} className="w-full text-sm" placeholder="What to change (optional)" />
              </label>
            )}
          </>
        ),
        // The editor is an editor's; anyone else gets the read-only post page (SHL-07).
        links: <Link href={editor ? `/social/${post.id}/edit` : `/social/${post.id}`} className="underline">Open the post</Link>,
      };
    }

    case "questions":
      return {
        where: ["Article"],
        origin: `asked ${formatDay(new Date(item.since), timeZone)}`,
        title: item.postTitle,
        bar: editor
          ? <AnswerForm findings={item.findings} back={decideBack} primary />
          : <p className={READ_ONLY} data-read-only>An editor answers {item.findings.length > 1 ? "these" : "this"}.</p>,
        body: <Questions findings={item.findings} {...ask} />,
        links: <Link href={`/blog/${item.postId}?open=improve`} className="underline">Open the article at Improve it</Link>,
      };

    case "claim": {
      const c = item.citation;
      return {
        where: ["Article"],
        origin: `flagged ${formatDay(c.createdAt, timeZone)}`,
        title: `“${c.claim}”`,
        bar: editor ? (
          <>
            <form id={MAIN} data-keep={`source:${c.id}`} action={verifyCitationAction}>
              <input type="hidden" name="id" value={c.id} />
              <Back to={decideBack} />
              <SubmitButton className="btn primary" pendingText="Verifying…" data-inbox-key="a">Verify the source <BtnKey>A</BtnKey></SubmitButton>
            </form>
            <form action={deleteCitationAction}>
              <input type="hidden" name="id" value={c.id} />
              <Back to={decideBack} />
              <SubmitButton className="btn" pendingText="Dropping…" title="Removes the [NEEDS SOURCE] marker and its record, so the sentence stands unsourced. To take the sentence out too, press Nobody can back this up">Drop the claim</SubmitButton>
            </form>
          </>
        ) : <p className={READ_ONLY} data-read-only>An editor verifies or drops this.</p>,
        body: (
          <>
            <Panel label={<>In “{c.postTitle}”</>}>
              <p className="text-sm m-0">
                {c.unsourceable
                  ? "Live search looked for a page that supports this sentence and found none."
                  : "No source is attached to this sentence yet."}
              </p>
            </Panel>
            {editor && <SourceFinder id={c.id} found={c.found} stayBack={p.stayBack} usedBack={decideBack} />}
            {editor && <TakeOut kind="claim" id={c.id} takeOut={c.takeOut} stayBack={p.stayBack} doneBack={decideBack} />}
            {editor && (
              <label className="text-xs flex flex-col gap-1">
                <span className="font-semibold">Or paste a page that supports it</span>
                <input name="sourceUrl" type="url" required form={MAIN} className="w-full text-sm" placeholder="https://… a source that actually supports it" />
              </label>
            )}
          </>
        ),
        links: <Link href={`/blog/${c.postId}`} className="underline">Open the article</Link>,
      };
    }

    case "image": {
      const img = item.image;
      return {
        where: [imageRole(img.role)],
        origin: `made ${formatDay(img.createdAt, timeZone)}`,
        title: `${imageRole(img.role)} for “${img.postTitle}”`,
        bar: editor ? (
          <>
            <form action={approveBlogImageAction}>
              <input type="hidden" name="id" value={img.id} />
              <Back to={decideBack} />
              <SubmitButton className="btn primary" pendingText="Approving…" data-inbox-key="a">Approve the image <BtnKey>A</BtnKey></SubmitButton>
            </form>
            <Link href={`/blog/${img.postId}`} className="btn">Pick or upload instead</Link>
          </>
        ) : <p className={READ_ONLY} data-read-only>An editor approves or replaces this.</p>,
        body: (
          <Panel label={img.altText ? <>Alt text: {img.altText}</> : "No alt text yet"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt={img.altText ?? ""} className="w-full max-w-xl rounded-lg border border-[var(--line)]" />
          </Panel>
        ),
        links: <Link href={`/blog/${img.postId}`} className="underline">Open the article</Link>,
      };
    }

    case "article": {
      const a = item.article;
      const passing = a.failing.length === 0;
      const canAnswer = editor && item.findings.length > 0;
      // Passing, at review: the same action, and the same server-side checks, as the article page's Advance (SHL-06).
      const canMove = editor && passing && a.status === "draft_review";
      // The owner's override (2026-09-08): a person outranks the checks — recorded with name and reason.
      // ⚠ Never the main button and never on a key: it sets required checks aside, on the record,
      // and taking it back is on another page (the article's page, Clear override), so it
      // takes a deliberate click. A failing article's main button opens it, to fix it.
      // Not offered where it would change nothing: at final approval, held only by what no override covers.
      const atFinal = a.status === "final_approval";
      const canOverride = admin && !passing && !(atFinal && a.failing.every((f) => a.cantOverride.includes(f)));
      const main: "answer" | "move" | "open" = canAnswer ? "answer" : canMove ? "move" : "open";
      return {
        where: [a.status === "final_approval" ? "At final approval" : "At review"],
        origin: `last changed ${formatDay(a.updatedAt, timeZone)}`,
        title: a.title,
        bar: (
          <>
            {canAnswer && <AnswerForm findings={item.findings} back={decideBack} primary />}
            {canMove && (
              <form action={advanceBlogStatusAction}>
                <input type="hidden" name="id" value={a.id} />
                <Back to={decideBack} />
                <SubmitButton className={main === "move" ? "btn primary" : "btn"} pendingText="Moving…" title="Every required check passes — send it to final approval now" {...(main === "move" ? { "data-inbox-key": "a" } : {})}>
                  Move to final approval{main === "move" ? <> <BtnKey>A</BtnKey></> : null}
                </SubmitButton>
              </form>
            )}
            {main === "open"
              ? <Link href={`/blog/${a.id}`} className="btn primary" data-inbox-key="a">Open the article <BtnKey>A</BtnKey></Link>
              : null}
            {canOverride && (
              <form id={OVERRIDE} data-keep={`override:${a.id}`} action={overrideGateAction}>
                <input type="hidden" name="id" value={a.id} />
                <Back to={decideBack} />
                {a.status === "final_approval"
                  ? <SubmitButton className="btn" pendingText="Recording…" title="Set aside the checks named below so the article can publish — recorded with your name and reason" data-inbox-override>Override the checks</SubmitButton>
                  : <SubmitButton className="btn" pendingText="Moving…" title="Override the checks named below and move the article to final approval now — recorded with your name and reason" data-inbox-override>Override and move it on</SubmitButton>}
              </form>
            )}
            {!editor && <p className={READ_ONLY} data-read-only>Read-only — an editor or an admin moves this on.</p>}
          </>
        ),
        body: (
          <>
            <Panel label="Why it is here">
              <p className="text-sm m-0" data-inbox-held>
                {passing
                  ? p.inbox.autonomous
                    ? "Every required check passes — full autonomy moves it to final approval on the next cycle."
                    : "Every required check passes. Nothing moves it on by itself while full autonomy is off."
                  : atFinal
                    ? a.overridden ? "At final approval on an admin's override, but it won't publish." : "At final approval, but it won't publish: it no longer passes every required check."
                    : "Held at review: it does not pass every required check."}
              </p>
              {a.cantOverrideLine && (atFinal || canOverride) && <p className="text-xs m-0 font-semibold" style={{ color: "var(--amber-on)" }} data-inbox-cant-override>{a.cantOverrideLine}</p>}
              {(a.checks.length > 0 || a.failing.length > 0) && (
                <ul className="m-0 p-0 list-none flex flex-col gap-1" data-inbox-checks>
                  {(a.checks.length ? a.checks : a.failing.map((label) => ({ label, pass: false }))).map((c) => (
                    <li key={c.label} className="flex flex-wrap items-baseline gap-2 text-xs">
                      <Tag hue={c.pass ? "green" : "rose"}>{c.pass ? "Passes" : "Fails"}</Tag>
                      <span className="min-w-0 flex-1">{c.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            {item.findings.length > 0 && <Questions findings={item.findings} {...ask} />}
            {canOverride && (
              <label className="text-xs flex flex-col gap-1">
                <span className="font-semibold">Why you are overriding the checks</span>
                <input name="reason" form={OVERRIDE} className="w-full text-sm" placeholder="Optional — recorded with your name" />
              </label>
            )}
          </>
        ),
        links: main === "open" ? null : <Link href={`/blog/${a.id}`} className="underline">Open the article</Link>,
      };
    }

    case "website": {
      const a = item.article;
      const done = a.replaces ? "Mark as refreshed" : "Mark as published";
      const live = a.handoff?.live ?? a.seen;
      const canAnswer = editor && item.findings.length > 0;
      const day = handDay(a.scheduledAt, (d) => formatDay(d, timeZone), new Date(p.now));
      const send = <SendToWebsite postId={a.id} title={a.title} replaces={a.replaces} handoff={a.handoff} scheduledAt={a.scheduledAt} admin={admin} origin={p.origin} back={p.stayBack} timeZone={timeZone} />;
      const file = <a href={`/blog/${a.id}/export`} className={admin && !live ? "btn primary" : "btn"} title="A file with the article, its title and description for Google, and its pictures" {...(admin && !live ? { "data-inbox-key": "a" } : {})}>Download the article{admin && !live ? <> <BtnKey>A</BtnKey></> : null}</a>;
      return {
        where: ["At final approval"],
        origin: `last changed ${formatDay(a.updatedAt, timeZone)}`,
        title: a.title,
        bar: (
          <>
            {admin && !live && file}
            {admin && (
              <form id={SECOND} data-keep={`live:${a.id}`} action={markPublishedManuallyAction}>
                <input type="hidden" name="id" value={a.id} />
                <Back to={decideBack} />
                {/* ⚠ A asks first: this press may announce the article on the social accounts, and has no undo here. */}
                <SubmitButton className={live ? "btn primary group/ask" : "btn"} pendingText="Recording…" title="Records the address under the text as this article's live page" {...(live ? { "data-inbox-key": "a", "data-inbox-confirm": `Press A again: ${done}` } : {})}>
                  <span className="inline-flex items-center gap-1.5 group-data-[asking]/ask:hidden">{done}{live ? <> <BtnKey>A</BtnKey></> : null}</span>
                  {live && <span className="hidden group-data-[asking]/ask:inline-flex items-center gap-1.5" data-inbox-asking>Press <Kbd>A</Kbd> again: {done}</span>}
                </SubmitButton>
              </form>
            )}
            {canAnswer && <AnswerForm findings={item.findings} back={decideBack} primary={!admin} />}
            {editor && (!admin || live) && file}
            {!admin && !canAnswer && <p className={READ_ONLY} data-read-only>An admin marks it as published once it is on the website.</p>}
          </>
        ),
        body: (
          <>
            {a.seen && <SeenOnWebsite seen={a.seen} replaces={!!a.replaces} admin={admin} timeZone={timeZone} />}
            {a.handoff?.live && send}
            <Panel label={live ? admin ? "If the address is right" : "What happens next" : "What to do"}>
              <p className="text-sm m-0" data-inbox-website>
                {live ? admin ? <>Press <b>{done}</b>. If it isn&apos;t, change it here first.</> : "An admin marks it as published once the page is checked." : a.replaces
                  ? <>This is a new version of an article that was put on your site by hand. Replace the page at <a href={a.replaces} target="_blank" rel="noopener noreferrer" className="underline break-all">{a.replaces}</a> with it.</>
                  : "It passes every required check, but no website is connected, so Publisher can't put it there. Download it and add it to your site, or send it to whoever runs the site."}
                {day && !live && <b data-inbox-day={day.when}>{` ${handDayLine(day)}`}</b>}
              </p>
              {admin && (
                <label className="text-xs flex flex-col gap-1 mt-1">
                  <span className="font-semibold">Where it went live</span>
                  <input key={live?.url ?? ""} name="url" type="url" required form={SECOND} defaultValue={live?.url ?? a.replaces ?? undefined} className="w-full text-sm" placeholder="https://… the article's own page" />
                </label>
              )}
            </Panel>
            {!live && <UnsourcedNote postId={a.id} />}
            {!live && editor && <LookOnWebsite postId={a.id} back={p.stayBack} />}
            {!a.handoff?.live && send}
            {item.findings.length > 0 && (
              <>
                <p className="text-xs text-[var(--mute)] m-0">No check holds it, but read {asks(item.findings) === 1 ? "this question" : "these questions"} before it goes out: the article may say something nobody has backed up yet.</p>
                <Questions findings={item.findings} {...ask} />
              </>
            )}
          </>
        ),
        links: <><Link href={`/blog/${a.id}`} className="underline">Open the article</Link>{a.noSite && <Link href="/website" className="underline">Connect WordPress, and Publisher does this itself</Link>}</>,
      };
    }

    case "story": {
      const s = item.story;
      return {
        where: s.about ? [s.about] : [],
        origin: `sent ${formatDay(s.createdAt, timeZone)}`,
        title: `${s.name} told you how it went`,
        bar: admin ? <Link href={`${STORIES_AT}#${s.id}`} className="btn primary">Read it and decide</Link> : <p className={READ_ONLY} data-read-only>An admin reads customer stories.</p>,
        body: <Panel label="In their own words"><p className="text-sm m-0 whitespace-pre-line break-words">{s.words}</p></Panel>,
        links: <Link href={STORIES_AT} className="underline">Open Customer stories</Link>,
      };
    }

    case "invite": {
      const i = item.invitation;
      const link = `${p.origin}/invitations/${i.token}`;
      return {
        where: [i.role],
        origin: `invited ${formatDay(i.createdAt, timeZone)}`,
        title: `${i.email} has not accepted yet`,
        bar: admin ? (
          <>
            <form action={resendInviteAction}>
              <input type="hidden" name="id" value={i.id} />
              <input type="hidden" name="returnTo" value={p.stayBack} />
              {/* ⚠ No key on this one: it emails someone outside and the item stays open, so a second press would send a second email. */}
              <SubmitButton className="btn primary" pendingText="Sending…" title="Emails the same link again and gives it seven more days">Send it again</SubmitButton>
            </form>
            <CopyButton text={link} label="Copy the join link" />
          </>
        ) : <p className={READ_ONLY} data-read-only>An admin handles invitations.</p>,
        body: (
          <Panel label="The invitation">
            <p className="text-sm m-0">Invited as <b>{i.role}</b>. The link is good until {formatDay(i.expiresAt, timeZone)}.</p>
            <p className="text-2xs text-[var(--mute)] m-0">If the email didn&apos;t arrive, send this link yourself (click to select):</p>
            <code className="block text-2xs select-all break-all">{link}</code>
          </Panel>
        ),
        links: <Link href="/setup/people" className="underline">Open People</Link>,
      };
    }
  }
}

/** The one button that saves an article's answers. Its boxes are tied to it by `form`, wherever they sit. */
function AnswerForm({ findings, back, primary }: { findings: InboxQuestion[]; back: string; primary: boolean }) {
  // ⚠ Boxes someone else filled: A asks first, or going through the queue on the key would save words nobody read.
  const sent = findings.flatMap((f) => f.suggested).find(Boolean);
  const by = answeredBy(findings.flatMap((f) => f.suggested));
  const waitingWords = by ? `${by}'s answers` : "the words found";
  return (
    <form id={MAIN} data-keep={`answers:${findings[0]?.postId}`} action={answerFindingsAction}>
      <input type="hidden" name="ids" value={findings.map((f) => f.findingId).join(",")} />
      {findings.map((f) => <input key={f.findingId} type="hidden" name={`seen_${f.findingId}`} value={lastSent(f.suggested)} />)}
      <Back to={back} />
      <SubmitButton className={(primary ? "btn primary" : "btn") + " group/ask"} pendingText="Saving and writing…" title="Saved to the Experts profile — asked once. Anything left blank is skipped" data-inbox-key={primary ? "a" : undefined} data-inbox-confirm={sent ? `Press A again to save ${waitingWords}` : undefined} data-inbox-said="Press A again to save what was said">
        <span className="inline-flex items-center gap-1.5 group-data-[asking]/ask:hidden">{asks(findings) > 1 ? "Save the answers and write" : "Save the answer and write"}{primary && <> <BtnKey>A</BtnKey></>}</span>
        <span className="hidden group-data-[asking]/ask:inline-flex items-center gap-1.5" data-inbox-asking>Press <Kbd>A</Kbd> again to save {sent ? waitingWords : "what was said"}</span>
      </SubmitButton>
    </form>
  );
}

/**
 * An article's open questions. The boxes post with the Answer button in the
 * top row (`form`); each question's Dismiss is its own form, a sibling.
 */
function Questions({ findings, editor, admin, back, stayBack, asked, origin, timeZone }: {
  findings: InboxQuestion[]; editor: boolean; admin: boolean; back: string; stayBack: string; asked: Asked | null; origin: string; timeZone: string;
}) {
  return (
    <div className="flex flex-col gap-3" data-inbox-questions={findings.length}>
      {editor && (
        <TakeOutAll postId={findings[0].postId} questions={findings.map((f) => ({ id: f.findingId, title: f.title, takeOut: f.takeOut, waiting: f.suggested.some(Boolean) }))}
          askedName={asked && findings.some((f) => wasAsked(asked.since, f) && !answeredBy(f.suggested)) ? asked.name : null} stayBack={stayBack} doneBack={back} />
      )}
      {editor && <SayAnswers key={findings[0].postId} postId={findings[0].postId} press={asks(findings) > 1 ? "Save the answers and write" : "Save the answer and write"} />}
      {findings.map((f) => (
        <div key={f.findingId} className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2 min-w-0">
          <div>
            <h3 className="text-sm font-semibold leading-snug m-0">{f.title}</h3>
            {f.detail && <p className="text-xs text-[var(--mute)] mt-0.5 mb-0">{f.detail}</p>}
          </div>
          {editor && f.questions.map((qq, i) => (
            <AnswerBox key={i} name={`a_${f.findingId}_${i}`} at={`${f.findingId}:${i}`} form={MAIN} label={qq.q} waiting={f.suggested[i]}
              note={f.suggested[i] && <SentBy sent={f.suggested[i]} timeZone={timeZone} />} />
          ))}
          {editor && <TakeOut kind="finding" id={f.findingId} takeOut={f.takeOut} stayBack={stayBack} doneBack={back} />}
          {editor && (
            <form action={dismissFindingAction} className="flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="id" value={f.findingId} />
              <Back to={back} />
              <input name="reason" placeholder="why it doesn't apply (optional)" className="text-2xs w-56 max-w-full" aria-label={`Reason for dismissing: ${f.title}`} />
              <SubmitButton className="btn sm" pendingText="…" title={`Dismiss: ${f.title}`}>Dismiss this question</SubmitButton>
            </form>
          )}
        </div>
      ))}
      {editor && (
        <LookForAnswers postId={findings[0].postId} looked={findings.map((f) => f.looked)} left={findings.flatMap((f) => f.suggested).filter((s) => !s).length} web={webAsks(findings)} waiting={foundWaiting(findings.flatMap((f) => f.suggested))} back={stayBack} timeZone={timeZone} />
      )}
      {editor && (
        <AskSomeone postId={findings[0].postId} title={findings[0].postTitle} questions={findings.map((f) => ({ createdAt: f.createdAt, n: f.questions.length }))}
          asked={asked} admin={admin} origin={origin} back={stayBack} timeZone={timeZone} />
      )}
    </div>
  );
}

/** Not now (E-SHL-03's snooze): out of this person's Inbox, and its count, for a day, three days or a week. */
function NotNow({ itemKey, back, timeZone, now }: { itemKey: string; back: string; timeZone: string; now: number }) {
  return (
    <details className="relative" data-inbox-later>
      <summary className="btn cursor-pointer list-none" title="Set it aside — out of your Inbox and its count until then. Only yours: everyone else still sees it" data-inbox-key="n">
        Not now <BtnKey>N</BtnKey> ▾
      </summary>
      <div className="absolute left-0 top-full mt-1 z-20 min-w-56 rounded-lg border border-[var(--line)] bg-[var(--panel)] shadow-lg p-1 flex flex-col">
        {snoozeChoices(now).map((c) => (
          <form key={c.value} action={snoozeInboxItemAction}>
            <input type="hidden" name="key" value={itemKey} />
            <input type="hidden" name="for" value={c.value} />
            <Back to={back} />
            <button className="w-full text-left text-xs px-3 py-2 rounded-md hover:bg-[var(--zebra)] flex items-baseline justify-between gap-3 bg-transparent border-0 cursor-pointer text-[var(--ink)]">
              <span className="font-semibold">{c.label}</span>
              <span className="text-2xs text-[var(--mute)]">back {formatShortDay(c.back, timeZone)}</span>
            </button>
          </form>
        ))}
      </div>
    </details>
  );
}

/** Who has taken the item: one person at a time, seen by everyone; anyone can take it over, only the holder lets go. */
function Whose({ itemKey, me, assignee, back }: { itemKey: string; me: string; assignee?: { userId: string; name: string }; back: string }) {
  const mine = assignee?.userId === me;
  return (
    <form action={assignInboxItemAction} className="flex items-center gap-1.5 text-2xs text-[var(--mute)]" data-inbox-whose>
      <input type="hidden" name="key" value={itemKey} />
      <input type="hidden" name="intent" value={mine ? "release" : "take"} />
      <Back to={back} />
      {mine ? <b className="text-[var(--ink)]">Yours</b> : assignee ? <span><b className="text-[var(--ink)]">{assignee.name}</b> has this</span> : null}
      <SubmitButton className="btn sm" pendingText="…">{mine ? "Let it go" : assignee ? "Take it" : "Assign to me"}</SubmitButton>
    </form>
  );
}

/**
 * Beside the item: why it waits, and what happens if it is left. Every
 * sentence is a rule the app enforces — nothing here is a guess about this
 * item beyond what its own row says.
 */
export function InboxWhy({ item, inbox, timeZone, autoqueue, now }: Pick<Props, "item" | "inbox" | "timeZone" | "autoqueue" | "now">) {
  const { why, left } = whyFor(item, inbox.autonomous, timeZone, autoqueue, now);
  return (
    <section className="card !p-3 flex flex-col gap-1.5" data-inbox-why>
      <h2 className="font-mono font-bold text-sm m-0">Why it is waiting</h2>
      <p className="text-xs m-0 leading-relaxed">{why}</p>
      {left && <p className="text-2xs text-[var(--mute)] m-0 leading-relaxed">{left}</p>}
    </section>
  );
}

function whyFor(item: QueueItem, autonomous: boolean, timeZone: string, autoqueue: boolean, now: number): { why: string; left?: string } {
  switch (item.kind) {
    case "post": {
      const at = item.post.scheduledAt;
      const ahead = !!at && at.getTime() > now;
      const then = ahead
        ? `It asked for ${formatZonedMoment(at!, timeZone)}; approved, it keeps that time.`
        : `${at ? `It asked for ${formatZonedMoment(at, timeZone)}, which has passed. ` : ""}${autoqueue ? "Approved, it takes the next free posting slot." : "Approved, it becomes a draft, ready to queue or send: queue-on-approval is off."}`;
      return {
        why: item.post.brand
          ? `It breaks a rule your company wrote (Tone & motifs, Tone guardrails), so it was held instead of sent. ${then}`
          : `This workspace holds posts for an admin's yes before they are scheduled or sent. ${then}`,
        left: "Until someone decides, it is not sent — even when its time comes.",
      };
    }
    case "questions": {
      const sent = item.findings.flatMap((f) => f.suggested);
      const by = answeredBy(sent);
      if (!by && sent.some(Boolean)) return {
        why: "Publisher found words that may answer this in your own pages and documents. Check that each answers its question and is still true, then save.",
        left: "Until someone saves them, nothing from these answers is used.",
      };
      if (by) return {
        why: `${by} answered through a link. Read the answers, change what you like, then save them.`,
        left: "Until someone saves them, nothing from these answers is used.",
      };
      return {
        why: "The writer needs something only a person here knows, and it does not guess. Answer in your own words — only what you can stand behind if quoted.",
        left: "An answer is saved to the Experts profile, so it is asked once. A box left blank is skipped.",
      };
    }
    case "claim":
      return {
        why: "The sentence carries a [NEEDS SOURCE] marker. A required check counts those markers, so the article can't be published until the claim has a source or is dropped.",
        left: "Dropping the claim removes the marker and its record. The sentence itself stays for readers. To take it out, press Nobody can back this up.",
      };
    case "image":
      return item.image.rejections >= 2
        ? { why: "Auto-review rejected this render and the ones before it, and stopped spending on new ones. It waits for you." }
        : { why: "An AI image counts only once a person approves it." };
    case "article":
      return item.article.failing.length
        ? {
            why: "An article moves to final approval only when every required check passes. An admin can override the checks; the override is recorded with their name and reason, and carries through publishing. It can't publish a [NEEDS SOURCE] marker: readers would see it.",
            left: item.article.cantOverride.length ? "It won't be published until the marked claim has a source or is dropped." : "It stays held until the checks pass or an admin overrides them.",
          }
        : {
            why: "Every required check passes.",
            left: autonomous ? "Nothing to do: the next engine cycle moves it to final approval." : "Nothing moves it on by itself while full autonomy is off.",
          };
    case "website":
      if (item.article.seen) return { why: "Publisher found its text on your website. Open the address and check that it is the right page.", left: "Until an admin marks it as published, Publisher doesn't count it: no social post is made from it and its visits aren't measured." };
      return item.article.handoff?.live
        ? { why: `${item.article.handoff.name} says it is on the website. Open the address and check that it is the right page and the right text.`, left: "Until an admin marks it as published, Publisher doesn't count it: no social post is made from it and its visits aren't measured." }
        : {
            why: item.article.noSite ? "It is finished, and only a person can put it on the website while none is connected to Publisher." : "It is finished, and it replaces a page that was put on the website by hand.",
            left: "It waits here until it is on your site and marked as published. Until then no social post is made from it.",
          };
    case "story":
      return {
        why: "A customer wrote this for you through a link and agreed to it being published. You decide whether your articles and posts may quote it, and can take sentences out first.",
        left: "Nothing uses it until an admin has read it.",
      };
    case "invite":
      return {
        why: "An invitation stays here until it is accepted or expires.",
        left: "Sending it again emails the same link and gives it seven more days.",
      };
  }
}
