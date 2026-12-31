import type { Metadata } from "next";
import { ClientNote } from "@/components/ClientNote";
import { CountOpened } from "@/components/CountOpened";
import { CopyArticle, CopyField, LiveAt } from "@/components/HandoffTools";
import { NextPart, PartsList } from "@/components/MoreArticles";
import { featuredOf, fileName, textPictures } from "@/lib/article-file";
import { leftIn } from "@/lib/link-group";
import { partsOf } from "@/lib/link-group-data";
import { brandingFor } from "@/lib/share-links";
import { getPostingTimeZone } from "@/lib/social/slots";
import { HANDOFF_KIND, dayAhead } from "@/lib/web-handoff";
import { handedPage, handoffPage } from "@/lib/web-handoff-data";
import { formatDay } from "@/lib/zoned-dates";

/**
 * A finished article for whoever puts it on the website, without an account (2026-12-31, lib/web-handoff.ts): the text
 * and each box to copy, the picture, how it will look, and where they say it went live.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "An article for the website", robots: { index: false, follow: false }, referrer: "same-origin" };

export default async function HandoffPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ token }, { from }] = await Promise.all([params, searchParams]);
  // The other articles this link covers, whatever became of this one.
  const [sent, parts] = await Promise.all([handedPage(token), partsOf(token, HANDOFF_KIND)]);
  const left = leftIn(parts);
  const rest = <>{parts.length > 0 && from !== "list" && <CountOpened token={token} />}<NextPart parts={parts} path="w" /><PartsList parts={parts} path="w" done="Live" /></>;
  if (sent) return <ClientNote title="Thank you" text={`The team knows it's live at ${sent.url}. ${left === "todo" ? "There is more to put up below: now, or later with the same link." : left ? "The team is still finishing the rest below. Keep this link and open it again later." : "You can close this page."}`} marker="done">{rest}</ClientNote>;
  const page = await handoffPage(token);
  if (!page && left === "later") return <ClientNote title="Nothing to put up yet" text="The team is still finishing what is left in your link. Keep the link and open it again later." marker="part-later">{rest}</ClientNote>;
  if (!page && !left && parts.length) return <ClientNote title="Nothing left to do" text="Everything in this link is taken care of. Thank you." marker="all-done">{rest}</ClientNote>;
  if (!page && left) return <ClientNote title="This article is taken care of" text="The team doesn't need you to put this one up any more. The others in your link are still waiting." marker="part-closed">{rest}</ClientNote>;
  if (!page) return <ClientNote title="This link doesn't open" text="It may have expired, or been turned off. Ask whoever sent it for a new one." marker="closed" />;
  const { share, post, state, replaces } = page;
  if (state === "live") return <ClientNote title="Nothing left to do" text="This article is already on the website. Thank you for looking." marker="decided">{rest}</ClientNote>;
  if (state === "own") return <ClientNote title="Nothing for you to do" text={`The website now gets its articles from the team by itself, “${post.title}” too. If you already put it up, tell whoever sent you this link, or it may appear twice.`} marker="own">{rest}</ClientNote>;
  const [brand, tz] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId)]);
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;
  const files = `/api/article-handoff/${encodeURIComponent(token)}`;
  const preview = `/api/client-preview/${encodeURIComponent(token)}`;
  const picture = featuredOf(post.images);
  const inText = textPictures(post.body);
  const day = dayAhead(post.scheduledAt, (d) => formatDay(d, tz));
  const who = page.senderName ?? "The team";

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-handoff-page={state}>
      <div className="w-full max-w-3xl mx-auto flex flex-col gap-4">
        <div className="h-1.5 rounded-full" style={{ background: brand.color }} />
        <header className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div className="min-w-0">
            <h1 className="client-heading font-mono font-bold text-xl m-0" style={{ "--client-color": brand.color } as React.CSSProperties}>{replaces ? "A new version for the website" : "An article for the website"}</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name}{share.label ? ` · for ${share.label}` : ""}</p>
          </div>
        </header>

        <PartsList parts={parts} path="w" done="Live" />

        {state === "wait" ? (
          <section className="card">
            <h2 className="text-base font-semibold mt-0 mb-1">Please wait before you copy it</h2>
            <p className="text-sm m-0">The team is still working on “{post.title}”. Keep this link and open it later: the finished text shows here.</p>
          </section>
        ) : (
          <>
            <p className="text-sm m-0">
              {replaces
                ? <>{who} asks you to replace the page at <a href={replaces} target="_blank" rel="noopener noreferrer" className="underline break-all">{replaces}</a> with this new version. Keep the page&apos;s address as it is.</>
                : <>{who} asks you to put <b className="break-words">“{post.title}”</b> on the website.</>}
              {day && <> Please put it up on <b>{day}</b>, not before.</>}
            </p>
            {page.older && (
              <p className="text-sm m-0 font-semibold" style={{ color: "var(--amber-on)" }} role="status" data-handoff-older>The team changed the article after you copied it. Please copy it again.</p>
            )}

            <section className="card flex flex-col gap-3" aria-labelledby="w-text">
              <h2 id="w-text" className="text-base font-semibold m-0">1. {replaces ? "Open the page in your website's editor and replace its text" : "Make a new page or post and paste the text"}</h2>
              <CopyArticle src={`${files}?as=body`} />
              <p className="text-xs text-[var(--mute)] m-0">The title isn&apos;t in the text: it has its own box below. Prefer a file? <a href={`${files}?as=file`} className="underline">Download the file</a>, with the text, title and pictures in one.</p>
              {inText.length > 0 && (
                <div className="text-xs text-[var(--mute)]" data-handoff-in-text>
                  The text has {inText.length === 1 ? "a picture" : `${inText.length} pictures`} in it. Some websites leave {inText.length === 1 ? "it" : "them"} out when you paste: then download {inText.length === 1 ? "it" : "them"} here and add {inText.length === 1 ? "it" : "them"} in the same place.
                  <ol className="list-decimal pl-5 m-0 mt-1">
                    {inText.map((p, i) => <li key={p.url}><a href={`${files}?as=picture&n=${i + 1}`} className="underline break-words">{p.alt || `Picture ${i + 1}`}</a></li>)}
                  </ol>
                </div>
              )}
            </section>

            <section className="card" aria-labelledby="w-boxes">
              <h2 id="w-boxes" className="text-base font-semibold mt-0 mb-1">2. Fill in these boxes</h2>
              <div className="flex flex-col divide-y divide-[var(--line)]">
                <CopyField label="Title" value={post.title} />
                {!replaces && <CopyField label="Last part of the address" hint="the slug" value={fileName(post)} />}
                {post.metaTitle && post.metaTitle !== post.title && <CopyField label="Title for Google" hint="SEO title" value={post.metaTitle} />}
                {post.metaDescription && <CopyField label="Description for Google" hint="meta description" value={post.metaDescription} />}
                {picture?.altText && <CopyField label="Description of the picture" hint="alt text" value={picture.altText} />}
              </div>
              {picture && <p className="text-sm mt-2 mb-0"><a href={`${files}?as=picture`} className="btn">Download the main picture</a></p>}
            </section>

            <details className="card">
              <summary className="cursor-pointer text-base font-semibold">See how it should look</summary>
              <iframe title={`“${post.title}” as it should look`} src={preview} loading="lazy" sandbox="allow-same-origin" referrerPolicy="no-referrer" className="block w-full bg-white rounded mt-3" style={{ height: 720, border: 0 }} />
            </details>
          </>
        )}

        <section className="card flex flex-col gap-2" aria-labelledby="w-live">
          <h2 id="w-live" className="text-base font-semibold m-0">{state === "wait" ? "Already put it up?" : "3. When it's live, tell the team where"}</h2>
          <LiveAt key={token} token={token} count={from !== "list"} start={replaces ?? ""} />
        </section>
        <p className="text-2xs text-[var(--mute)] m-0">This page is open until {formatDay(share.expiresAt, tz)}, or until you send the address.</p>
      </div>
    </main>
  );
}
