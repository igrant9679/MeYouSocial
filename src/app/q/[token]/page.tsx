import type { Metadata } from "next";
import { AnswerByLink, ForgetAnswers } from "@/components/AnswerByLink";
import { ClientNote } from "@/components/ClientNote";
import { CountOpened } from "@/components/CountOpened";
import { NextPart, PartsList } from "@/components/MoreArticles";
import { ASK_KIND } from "@/lib/ask-expert";
import { askedPage, sentPage } from "@/lib/ask-expert-data";
import { nextPart } from "@/lib/link-group";
import { aiStop } from "@/lib/press-says";
import { noEars } from "@/lib/recording";
import { partsOf } from "@/lib/link-group-data";
import { brandingFor } from "@/lib/share-links";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay } from "@/lib/zoned-dates";

/**
 * An article's open questions, for a colleague without an account (2026-12-30, lib/ask-expert.ts). It shows the
 * article's title, the questions and who asks: never the article, nor the notes about it a question came from. One set of answers per link.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "A few questions for you", robots: { index: false, follow: false }, referrer: "same-origin" };

export default async function QuestionsPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ token }, { from }] = await Promise.all([params, searchParams]);
  // The other articles this link covers, whatever became of this one.
  const [sent, parts] = await Promise.all([sentPage(token), partsOf(token, ASK_KIND)]);
  const more = nextPart(parts);
  const rest = <>{more && from !== "list" && <CountOpened token={token} />}<NextPart parts={parts} path="q" /><PartsList parts={parts} path="q" done="Sent" /></>;
  if (sent) {
    return (
      <>
        <ForgetAnswers postId={sent.postId} />
        <ClientNote title="Thank you" text={`Your answers are with the team. They read them before anything goes into the article. ${more ? "There is more to answer below: now, or later with the same link." : "You can close this page."}`} marker="done">{rest}</ClientNote>
      </>
    );
  }
  const page = await askedPage(token);
  if (!page && !more && parts.length) return <ClientNote title="Nothing left to answer" text="The team has what it needs from this link. Thank you." marker="all-done">{rest}</ClientNote>;
  if (!page && more) return <ClientNote title="These questions are closed" text="The team doesn't need answers for this article any more. The others in your link are still open." marker="part-closed">{rest}</ClientNote>;
  if (!page) return <ClientNote title="This link doesn't open" text="It may have expired, or been turned off. Ask whoever sent it for a new one." marker="closed" />;
  const { share, post, findings } = page;
  if (!findings.length) return <ClientNote title="Nothing left to answer" text="The team has already answered these questions. Thank you for looking." marker="decided">{rest}</ClientNote>;
  const [brand, tz, noAi, deaf] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId), aiStop(share.workspaceId), noEars(share.workspaceId)]);
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-questions-page="">
      <div className="w-full max-w-xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <header className="flex items-center gap-3 mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div className="min-w-0">
            <h1 className="client-heading font-mono font-bold text-xl m-0" style={{ "--client-color": brand.color } as React.CSSProperties}>A few questions for you</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name}{share.label ? ` · for ${share.label}` : ""}</p>
          </div>
        </header>
        {parts.length > 0 && <div className="mb-4"><PartsList parts={parts} path="q" done="Sent" /></div>}
        <p className="text-sm mt-0 mb-2">
          {page.senderName ?? "The team"} is asking for an article called <b className="break-words">“{post.title}”</b>. Answer in your own words, and leave blank what you don&apos;t know.
        </p>
        <p className="text-sm text-[var(--mute)] mt-0 mb-4">
          Write only what you are happy to see published. The team reads your answers first, then may use them in this article and later ones. Your name is kept with them.
        </p>
        <AnswerByLink key={token} ears={!noAi && !deaf} token={token} postId={post.id} count={from !== "list"} questions={findings.flatMap((f) => f.asks.map((q, n) => ({ name: `a_${f.id}_${n}`, at: `${f.id}:${n}`, ask: q.q })))} />
        <p className="text-2xs text-[var(--mute)] mt-3 mb-0">You can send your answers once{parts.length ? " for each article" : ""}. This page is open until {formatDay(share.expiresAt, tz)}.</p>
      </div>
    </main>
  );
}
