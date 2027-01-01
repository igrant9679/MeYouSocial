import Link from "next/link";
import { MessageSquareQuote } from "lucide-react";
import { canAdmin, canEdit, requireMembership } from "@/lib/acl";
import { aboutFor, sentences, storyMessage, storyNotes, STORIES_AT, STORY_DAYS, STORY_MAX, tellsWho, tick, usable, whoSaid } from "@/lib/customer-stories";
import { drawableLines, storiesPage, usedCount, usedIn } from "@/lib/customer-stories-run";
import { getPublicUrl } from "@/lib/public-url";
import { shareToken } from "@/lib/share-links";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay } from "@/lib/zoned-dates";
import { createBlogPostAction } from "@/app/actions/blog";
import { addStoryAction, askCustomerAction, newStoryLinkAction, stopStoryAction, storyPictureAction, decideStoryAction } from "@/app/actions/customer-stories";
import { CopyButton } from "@/components/CopyButton";
import { DeleteButton } from "@/components/DeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * Brand → Customer stories (2027-01-01, lib/customer-stories.ts): what customers say in their own words, for the writers to
 * quote. An admin asks, reads and decides; everybody else sees what is in use. ⚠ The name of a customer who asked not to be
 * named is shown to admins only.
 */

type Row = Awaited<ReturnType<typeof storiesPage>>[number];
const LINE = "text-xs text-[var(--mute)] m-0";

export default async function CustomerStoriesPage({ searchParams }: { searchParams: Promise<{ add?: string; open?: string }> }) {
  const [{ workspace, membership }, { add, open }] = await Promise.all([requireMembership(), searchParams]);
  const admin = canAdmin(membership.role), editor = canEdit(membership.role);
  const [rows, tz, origin] = await Promise.all([storiesPage(workspace.id), getPostingTimeZone(workspace.id), getPublicUrl()]);
  const of = (status: string) => rows.filter((r) => r.status === status);
  const waiting = of("waiting"), asked = of("asked"), inuse = of("inuse"), off = of("off");
  // Where its words stand is read for the one that is open only.
  const shown = rows.find((r) => r.id === open && (r.status === "inuse" || r.status === "off"));
  const used = shown ? await usedIn(workspace.id, shown) : null;
  const day = (d: Date) => formatDay(d, tz);

  const words = (r: Row) => (
    <div className="flex flex-col gap-2">
      {usable(r).map((x, i) => <div key={i}><p className={LINE}>{x.q}</p><p className="text-sm m-0 whitespace-pre-line break-words">“{x.a}”</p></div>)}
    </div>
  );

  /** What stays ticked may be quoted. */
  const decide = (r: Row) => {
    const now = new Set(usable(r).flatMap((x) => sentences(x.a)));
    const hits = r.naming === "named" ? [] : tellsWho(r.said.map((x) => x.a).join(" "), r);
    return (
      <form action={decideStoryAction} className="flex flex-col gap-3" data-story-decide={r.id}>
        <input type="hidden" name="id" value={r.id} />
        <p className={LINE}>Untick a sentence to leave it out. Their words can&apos;t be changed.</p>
        {r.said.map((x, i) => (
          <fieldset key={i} className="m-0 p-0 border-0 min-w-0 flex flex-col gap-1.5">
            <legend className="text-xs text-[var(--mute)] p-0 mb-1">{x.q}</legend>
            {sentences(x.a).map((s, j) => (
              <label key={j} className="flex gap-2 items-start text-sm">
                <input type="checkbox" name="keep" value={tick(i, j)} defaultChecked={r.kept === null || now.has(s)} className="mt-1 shrink-0" />
                <span className="break-words min-w-0">{s}</span>
              </label>
            ))}
          </fieldset>
        ))}
        {hits.length > 0 && (
          <div className="card !mb-0 text-xs" style={{ borderColor: "var(--amber)" }} data-story-hits="">
            <p className="m-0 mb-1.5">{`They asked not to be named, and these words have ${hits.map((h) => `“${h}”`).join(" and ")} in them. Leave those sentences out if they give away who it is.`}</p>
            <label className="flex gap-2 items-start"><input type="checkbox" name="sure" value="1" className="mt-0.5 shrink-0" /> <span>What stays ticked doesn&apos;t give away who it is</span></label>
          </div>
        )}
        <div><SubmitButton className={r.status === "waiting" ? "btn primary" : "btn sm"} pendingText="Saving…">{r.status === "inuse" ? "Save what may be quoted" : "Use it in the writing"}</SubmitButton></div>
      </form>
    );
  };

  const remove = (r: Row, label: string) => (
    <DeleteButton kind="customerStory" id={r.id} name={admin ? r.name : "this story"} returnTo={STORIES_AT} label={label} warning={r.status === "asked" ? "Their link stops opening. You can ask again later." : "Their words and their permission are deleted here and can't be brought back. Articles, posts and pictures that quote them stay as they are."} />
  );

  /** Who it is, for an admin; for everybody else only what may be said outside. */
  const title = (r: Row) => (admin ? [r.name, r.role, r.company].filter(Boolean).join(", ") : r.naming === "named" ? whoSaid(r) : "One customer");
  const about = (r: Row) => (admin ? r.about : aboutFor(r));
  const meta = (r: Row) => [
    r.naming === "named" ? "may be named" : "⚠ not to be named",
    r.agreedAt ? `${r.typed ? "written down" : "sent"} ${day(r.agreedAt)}` : "",
    r.kept === null ? "" : "some sentences left out",
  ].filter(Boolean).join(" · ");

  const head = (r: Row) => (
    <>
      <h3 className="text-sm font-bold m-0 break-words">{title(r)}</h3>
      {about(r) && <p className="text-xs m-0 mt-0.5 break-words">{about(r)}</p>}
      <p className={`${LINE} mt-0.5`}>{meta(r)}</p>
    </>
  );
  const section = (id: string, label: string, list: Row[], draw: (r: Row) => React.ReactNode) => list.length > 0 && (
    <section className="mb-5" id={id} data-stories={`${id}:${list.length}`}>
      <h2 className="font-mono text-sm font-bold m-0 mb-2">{`${label} (${list.length})`}</h2>
      <ul className="m-0 p-0 list-none flex flex-col gap-2.5">{list.map((r) => <li key={r.id} id={r.id} className="card !mb-0 min-w-0 scroll-mt-24" data-story={r.status}>{draw(r)}</li>)}</ul>
    </section>
  );
  const stands = (r: Row) => shown?.id === r.id && used && (
    <div className="text-xs mt-2.5" data-story-used={usedCount(used)}>
      <p className="font-semibold m-0">{usedCount(used) ? "Its words stand in" : "Nothing here has its words in it: no article, post, script or picture."}</p>
      <ul className="m-0 mt-1 p-0 list-none flex flex-col gap-1">
        {used.articles.map((a) => <li key={a.id}><Link href={`/blog/${a.id}`} className="underline break-words">{a.title}</Link>{a.notes ? " (in its notes, which its next draft is written from)" : a.live ? " (on your website)" : ""}</li>)}
        {used.posts.map((p) => <li key={p.id}><Link href={p.sent ? `/social/sent?q=${encodeURIComponent(p.words)}` : `/social/${p.id}/edit`} className="underline break-words">{`A post: ${p.words}`}</Link>{p.sent ? " (sent)" : ""}</li>)}
        {used.pictures.map((m) => <li key={m.id}><Link href={`/social/media?open=${m.id}`} className="underline break-words">{`A picture in Media: ${m.name}`}</Link></li>)}
        {used.scripts.map((s) => <li key={s.id}><Link href={`/scripts/${s.id}`} className="underline break-words">{`The script: ${s.title}`}</Link></li>)}
      </ul>
    </div>
  );

  const field = (name: string, label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="text-xs flex flex-col gap-1 min-w-0">{label}<input name={name} maxLength={max} className="w-full" {...extra} /></label>
  );

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="mb-3 flex items-baseline gap-x-3 gap-y-1 flex-wrap" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Customer stories</h1>
        <p className={LINE}>What your customers say, in their own words. Articles, posts and scripts may quote what is in use, and never make one up.</p>
      </div>

      {admin && (
        <div className="grid gap-2.5 mb-5 md:grid-cols-2 items-start">
          <details className="card !mb-0 min-w-0" open={add === "ask" || (!rows.length && add !== "typed")} data-story-ask="">
            <summary className="cursor-pointer select-none text-sm font-semibold">Ask a customer</summary>
            <form action={askCustomerAction} className="mt-2.5 flex flex-col gap-2.5">
              <p className={LINE}>They get four short questions on a page of yours, without an account, and choose whether they may be named. You read the answers first. Publisher sends nothing: you copy the message.</p>
              {field("name", "Their name", STORY_MAX.name, { required: true })}
              {field("company", "Their organisation (they can change it)", STORY_MAX.company)}
              {field("about", "What about? They read this (optional)", STORY_MAX.about, { placeholder: "The move to online applications" })}
              <label className="text-xs flex flex-col gap-1">The link works for
                <select name="days" defaultValue={STORY_DAYS[1]} className="w-full">{STORY_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
              </label>
              <div><SubmitButton className={waiting.length ? "btn sm" : "btn primary"} pendingText="Making…">Make the link</SubmitButton></div>
            </form>
          </details>
          <details className="card !mb-0 min-w-0" open={add === "typed"} data-story-typed="">
            <summary className="cursor-pointer select-none text-sm font-semibold">Add words you already have</summary>
            <form action={addStoryAction} className="mt-2.5 flex flex-col gap-2.5" data-keep="story:new">
              <p className={LINE}>From an email, a review or a call. Exactly as they said it.</p>
              <label className="text-xs flex flex-col gap-1">Their words<textarea name="words" rows={5} maxLength={STORY_MAX.typed} required className="w-full text-sm" /></label>
              {field("name", "Their name", STORY_MAX.name, { required: true })}
              {field("role", "Their role (optional)", STORY_MAX.role)}
              {field("company", "Their organisation (optional)", STORY_MAX.company)}
              {field("about", "What it is about (optional)", STORY_MAX.about)}
              <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5 text-xs">
                <legend className="p-0 mb-1">May they be named?</legend>
                <label className="flex gap-2 items-start"><input type="radio" name="naming" value="named" required className="mt-0.5" /> Yes, with their role and organisation</label>
                <label className="flex gap-2 items-start"><input type="radio" name="naming" value="unnamed" required className="mt-0.5" /> No. Their name stays here, for admins only</label>
              </fieldset>
              <label className="flex gap-2 items-start text-xs"><input type="checkbox" name="agreed" value="1" required className="mt-0.5 shrink-0" /> <span>They agreed to these words being published</span></label>
              <div><SubmitButton className="btn sm" pendingText="Saving…">Add it</SubmitButton></div>
            </form>
          </details>
        </div>
      )}

      {admin && section("waiting", "To read", waiting, (r) => (
        <>
          {head(r)}
          <div className="mt-2.5">{decide(r)}</div>
          <div className="flex flex-wrap gap-2 mt-2.5">
            <form action={stopStoryAction}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn sm" pendingText="Saving…">Don&apos;t use it</SubmitButton></form>
          </div>
        </>
      ))}

      {section("inuse", "In use", inuse, (r) => (
        <>
          {head(r)}
          <div className="mt-2">{words(r)}</div>
          {editor && (
            <div className="flex flex-wrap items-center gap-2 mt-2.5">
              <Link href={`/social/compose?story=${r.id}`} className="btn sm">Write a post</Link>
              <Link href={`${STORIES_AT}?open=${r.id}#${r.id}`} className="text-xs underline py-1">Where it is quoted</Link>
            </div>
          )}
          {stands(r)}
          {editor && drawableLines(r).length > 0 && (
            <details className="mt-2 text-xs" data-story-pictures={drawableLines(r).length}>
              <summary className="cursor-pointer select-none py-1">Make a picture of it</summary>
              <p className={`${LINE} mt-1`}>Press the one you want: it opens in a new post and is kept in Media. In the colours and with the logo from Brand. Costs nothing.</p>
              <ul className="m-0 mt-2 p-0 list-none grid gap-2.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
                {drawableLines(r).map((l) => (
                  <li key={l.key} className="min-w-0">
                    <form action={storyPictureAction}>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="line" value={l.key} />
                      <SubmitButton className="block w-full p-0 border-0 bg-transparent cursor-pointer rounded-lg overflow-hidden" pendingText="Making the post…">
                        {/* eslint-disable-next-line @next/next/no-img-element -- drawn for this page, from our own route */}
                        <img src={`/api/brand/story-picture?id=${r.id}&line=${l.key}`} alt={`Use in a post: “${l.text}”`} loading="lazy" width={1080} height={1350} className="block w-full h-auto rounded-lg bg-[var(--line)]" />
                      </SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {editor && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer select-none py-1">Start an article with it</summary>
              <form action={createBlogPostAction} className="mt-1.5 flex flex-wrap gap-2 items-end">
                <input type="hidden" name="notes" value={storyNotes(r)} />
                <label className="flex flex-col gap-1 flex-1 min-w-48">What should the article be called?<input name="title" required maxLength={300} className="w-full" /></label>
                <SubmitButton className="btn sm" pendingText="Starting…">Start the article</SubmitButton>
              </form>
              <p className={`${LINE} mt-1`}>It gets this story as its notes. Nothing is written until you press Generate draft there.</p>
            </details>
          )}
          {admin && (
            <details className="mt-1 text-xs">
              <summary className="cursor-pointer select-none py-1">Leave sentences out, or stop using it</summary>
              <div className="mt-1.5">{decide(r)}</div>
              <div className="flex flex-wrap gap-2 mt-2.5">
                <form action={stopStoryAction}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn sm" pendingText="Saving…">Stop using it</SubmitButton></form>
              </div>
              {r.agreed && <p className={`${LINE} mt-2`}>{`What they agreed to: ${r.agreed}`}</p>}
            </details>
          )}
        </>
      ))}

      {admin && section("asked", "Asked, no answer yet", asked, (r) => {
        const message = r.link ? storyMessage({ name: r.name.split(" ")[0], about: r.about, url: `${origin.replace(/\/+$/, "")}/s/${shareToken(r.link.id)}`, until: day(r.link.expiresAt) }) : null;
        return (
          <>
            <h3 className="text-sm font-bold m-0 break-words">{[r.name, r.company].filter(Boolean).join(", ")}</h3>
            <p className={`${LINE} mt-0.5`}>{r.link ? `${r.link.views ? `Opened ${r.link.views === 1 ? "once" : `${r.link.views} times`}` : "Not opened yet"} · the link works until ${day(r.link.expiresAt)}` : "The link no longer opens."}</p>
            {message && (
              <details className="mt-1.5 text-xs" open={open === r.id}>
                <summary className="cursor-pointer select-none py-1">The message to send</summary>
                <p className="text-sm whitespace-pre-line break-words m-0 mt-1 p-3 rounded-lg bg-[var(--bg)]" data-story-message="">{message}</p>
              </details>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {message && <CopyButton text={message} label="Copy the message" />}
              <form action={newStoryLinkAction}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn sm" pendingText="Making…">Make a new link</SubmitButton></form>
              {remove(r, "Take off the list")}
            </div>
          </>
        );
      })}

      {admin && off.length > 0 && (
        <details className="mb-5" open={off.some((r) => r.id === open)} data-stories={`off:${off.length}`}>
          <summary className="cursor-pointer select-none text-sm font-semibold py-1">{`Not used (${off.length})`}</summary>
          <ul className="m-0 mt-2 p-0 list-none flex flex-col gap-2.5">
            {off.map((r) => (
              <li key={r.id} id={r.id} className="card !mb-0 min-w-0 scroll-mt-24" data-story="off">
                {head(r)}
                {shown?.id === r.id ? stands(r) : <Link href={`${STORIES_AT}?open=${r.id}#${r.id}`} className="text-xs underline inline-block py-1 mt-1">Where it is quoted</Link>}
                <details className="mt-1 text-xs"><summary className="cursor-pointer select-none py-1">Read it, or use it after all</summary><div className="mt-1.5">{decide(r)}</div></details>
                <div className="mt-2">{remove(r, "Delete")}</div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!inuse.length && !(admin && rows.length) && (
        <EmptyState
          icon={<MessageSquareQuote className="w-5 h-5" />}
          line="No customer story is in use yet."
          note={admin ? "Ask a customer above, or add words you already have and may publish." : "An admin asks customers and reads the answers here. What is in use shows on this page."}
          action={null}
        />
      )}
      <p className="text-xs text-[var(--mute)] mt-4">The newest stories in use are part of <Link href="/brand" className="underline">what the writer is told</Link>. A quotation that isn&apos;t word for word is marked in an article and rewritten in a post.</p>
    </div>
  );
}
