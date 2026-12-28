import type { Metadata } from "next";
import { Check, FileText, MessageSquare, Newspaper } from "lucide-react";
import { db } from "@/lib/db";
import { brandingFor, shareToken } from "@/lib/share-links";
import { clientAnswers, clientItems, clientReports, openClientPage } from "@/lib/client-pages-data";
import { ANSWER_WORD, DID, isAnswer, itemLine, waitingLine } from "@/lib/client-pages";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { ClientNote } from "@/components/ClientNote";

/**
 * A client's own page (2026-12-27, the owner's "Start the one page for each client"): everything sent to them that
 * waits for their answer, what they answered, and the reports they may read, in the workspace's colour and logo. No
 * account: the address is the permission, and it stays the same until an admin makes a new one (Settings → Clients).
 *
 * Each thing opens at its own approval link (/a/<token>), where it is read and answered, and comes back here.
 * ⚠ It lists only what an admin sent or ticked for this client. A wrong or replaced address says only that it doesn't open.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your page", robots: { index: false, follow: false } };

export default async function ClientPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ did?: string | string[] }> }) {
  const { token } = await params;
  const { did } = await searchParams;
  const c = await openClientPage(token);
  if (!c) return <ClientNote title="This link doesn't open" text="It may have been replaced or turned off. Ask whoever sent it for a new one." marker="closed" />;
  const now = new Date();
  const [brand, tz, { items }, answers, reports] = await Promise.all([
    brandingFor(c.workspaceId, c.workspaceName),
    getPostingTimeZone(c.workspaceId),
    clientItems(c.workspaceId, c.id, now),
    clientAnswers(c.workspaceId, c.id),
    clientReports(c),
  ]);
  await db.clientPage.update({ where: { id: c.id }, data: { views: { increment: 1 }, lastViewedAt: now } }).catch(() => {});
  const fmt = (d: Date) => formatInZone(d, tz);
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;
  const inBrand = { "--client-color": brand.color } as React.CSSProperties;
  const here = `/c/${encodeURIComponent(token)}`;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-client-page="">
      <div className="w-full max-w-2xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <header className="flex items-center gap-3 mb-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div className="min-w-0">
            <h1 className="client-heading font-mono font-bold text-xl m-0 break-words" style={inBrand}>{c.name}</h1>
            <p className="text-xs text-[var(--mute)] m-0">Your page from {brand.name}</p>
          </div>
        </header>

        {isAnswer(did) && (
          <p className="rounded-lg px-3 py-2 text-sm mt-0 mb-4" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} role="status" data-client-did={did}>{DID[did]}</p>
        )}

        <section className="mb-6" data-client-waiting={items.length}>
          <h2 className="text-sm font-bold mt-0 mb-2">{waitingLine(items.length)}</h2>
          {items.length > 0 ? (
            <ul className="m-0 p-0 list-none flex flex-col gap-2">
              {items.map((i) => (
                <li key={i.linkId} className="card flex flex-wrap items-center gap-x-3 gap-y-2" data-client-item={i.kind}>
                  <div className="flex-1 min-w-52">
                    <p className="text-sm font-semibold m-0 break-words">{i.title}</p>
                    <p className="text-xs text-[var(--mute)] m-0 mt-0.5">{itemLine(i, now, fmt)}</p>
                    <p className="text-2xs text-[var(--mute)] m-0 mt-0.5">Please answer by {fmt(i.expiresAt)}</p>
                  </div>
                  <a href={`/a/${encodeURIComponent(shareToken(i.linkId))}`} className="btn primary" aria-label={`Read and answer: ${i.title}`}>Read and answer</a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card text-sm text-[var(--mute)] m-0">New posts and articles for you to approve will show here.</p>
          )}
        </section>

        {reports.length > 0 && (
          <section className="mb-6" data-client-reports={reports.length}>
            <h2 className="text-sm font-bold mt-0 mb-2">Your reports</h2>
            <ul className="card !p-0 m-0 list-none">
              {reports.map((r, n) => (
                <li key={r.key} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 ${n ? "border-t border-[var(--line)]" : ""}`}>
                  <FileText className="w-4 h-4 shrink-0 text-[var(--mute)]" aria-hidden />
                  <a href={`${here}/reports/${encodeURIComponent(r.key)}`} className="flex-1 min-w-40 text-sm font-semibold underline">{r.name}</a>
                  <a href={`${here}/reports/${encodeURIComponent(r.key)}/pdf`} className="btn sm" aria-label={`Download ${r.name} as a PDF`}>PDF</a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {answers.length > 0 && (
          <section className="mb-6" data-client-answers={answers.length}>
            <h2 className="text-sm font-bold mt-0 mb-2">What you answered</h2>
            <ul className="card !p-0 m-0 list-none">
              {answers.map((a, n) => (
                <li key={a.id} className={`flex items-start gap-3 px-4 py-2.5 ${n ? "border-t border-[var(--line)]" : ""}`}>
                  {a.answer === "approved" ? <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--green-on)" }} aria-hidden /> : <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--amber-on)" }} aria-hidden />}
                  <div className="min-w-0">
                    <p className="text-sm m-0 break-words">{a.answeredTitle ?? (a.kind === "article-approval" ? "An article" : "A post")}</p>
                    <p className="text-2xs text-[var(--mute)] m-0">{isAnswer(a.answer) ? ANSWER_WORD[a.answer] : ""}{a.answeredAt ? ` · ${fmt(a.answeredAt)}` : ""}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-2xs text-[var(--mute)] flex items-center gap-1.5"><Newspaper className="w-3.5 h-3.5" aria-hidden /> This page is yours. Anyone with its address can open it, so share it only with people who may answer for {c.name}.</p>
      </div>
    </main>
  );
}
