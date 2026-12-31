import type { Metadata } from "next";
import { AnswerByLink, ForgetAnswers } from "@/components/AnswerByLink";
import { ClientNote } from "@/components/ClientNote";
import { askedPage } from "@/lib/ask-expert-data";
import { db } from "@/lib/db";
import { brandingFor, verifyShareToken } from "@/lib/share-links";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatDay } from "@/lib/zoned-dates";

/**
 * An article's open questions, for a colleague without an account (2026-12-30, lib/ask-expert.ts). It shows the
 * article's title, the questions and who asks: never the article, nor the notes about it a question came from. One set of answers per link.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "A few questions for you", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function QuestionsPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ token }, { sent }] = await Promise.all([params, searchParams]);
  const id = verifyShareToken(token);
  if (id && sent) {
    return (
      <>
        <ForgetAnswers linkId={id} />
        <ClientNote title="Thank you" text="Your answers are with the team. They read them before anything goes into the article. You can close this page." marker="done" />
      </>
    );
  }
  const page = await askedPage(token);
  if (!page) return <ClientNote title="This link doesn't open" text="It may have expired, been turned off, or already been answered. Ask whoever sent it for a new one." marker="closed" />;
  const { share, post, findings } = page;
  if (!findings.length) return <ClientNote title="Nothing left to answer" text="The team has already answered these questions. Thank you for looking." marker="decided" />;
  const [brand, tz] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId)]);
  await db.shareLink.update({ where: { id: share.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } }).catch(() => {});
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
        <p className="text-sm mt-0 mb-2">
          {page.senderName ?? "The team"} is asking for an article called <b className="break-words">“{post.title}”</b>. Answer in your own words, and leave blank what you don&apos;t know.
        </p>
        <p className="text-sm text-[var(--mute)] mt-0 mb-4">
          Write only what you are happy to see published. The team reads your answers first, then may use them in this article and later ones. Your name is kept with them.
        </p>
        <AnswerByLink token={token} linkId={share.id} questions={findings.flatMap((f) => f.asks.map((q, n) => ({ name: `a_${f.id}_${n}`, ask: q.q })))} />
        <p className="text-2xs text-[var(--mute)] mt-3 mb-0">You can send your answers once. This page is open until {formatDay(share.expiresAt, tz)}.</p>
      </div>
    </main>
  );
}
