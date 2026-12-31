import { Suspense } from "react";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { openShare, brandingFor, clientToken } from "@/lib/share-links";
import { TypedKeeper } from "@/components/TypedKeeper";
import { ClientNote } from "@/components/ClientNote";
import { clientPost } from "@/lib/social/client-post";
import { ClientFile } from "@/components/ClientFile";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { SubmitButton } from "@/components/SubmitButton";
import { clientApproveAction, clientApproveArticleAction, clientRequestChangesAction, clientSendBackArticleAction } from "@/app/actions/client-approval";

/**
 * A client's approval page (E-SOC-03): one held post, read-only, in the
 * workspace's colour and logo, with Approve and Ask for changes — no account.
 * A wrong, expired or used link says only that it doesn't open.
 *
 * Since roadmap step 2a (2026-12-17) the same for one ARTICLE at final approval
 * (kind `article-approval`): the article as it will look on the site, framed
 * from /api/client-preview/<token>, with Approve and Send back with a note.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "For your approval", robots: { index: false, follow: false } };

/** For something sent to a client's page (lib/client-pages.ts): the way back to the rest of it. */
function BackToPage({ client }: { client: { id: string; linkNo: number } | null | undefined }) {
  if (!client) return null;
  return <p className="text-sm mt-0 mb-3"><a href={`/c/${encodeURIComponent(clientToken(client.id, client.linkNo))}`} className="underline" data-client-back="">← Back to your page</a></p>;
}

export default async function ClientApprovalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; err?: string }> }) {
  const { token } = await params;
  const { done, err } = await searchParams;
  if (done) return <ClientNote title="Thank you" text={done} marker="done" />;
  const share = await openShare(token);
  if (share?.kind === "article-approval") return <ArticleApproval token={token} share={share} err={err ?? null} />;
  if (!share || share.kind !== "post-approval") return <ClientNote title="This link doesn't open" text="It may have expired, been turned off, or already been answered. Ask whoever sent it for a new one." marker="closed" />;
  const post = await clientPost(share);
  if (!post) return <ClientNote title="Nothing to approve" text="This post isn't waiting for approval any more." marker="decided" />;
  const [brand, tz] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId)]);
  await db.shareLink.update({ where: { id: share.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } }).catch(() => {});

  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;
  const differs = post.versions.length > 1;
  const planned = post.scheduledAt ? formatInZone(post.scheduledAt, tz) : null;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-approval-page="">
      <div className="w-full max-w-xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <BackToPage client={share.client} />
        <header className="flex items-center gap-3 mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div>
            <h1 className="client-heading font-mono font-bold text-xl m-0" style={{ "--client-color": brand.color } as React.CSSProperties}>A post for your approval</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name}{share.label ? ` · for ${share.label}` : ""}</p>
          </div>
        </header>
        {err && <p className="card text-sm" style={{ borderColor: "var(--rose)", color: "var(--rose-on)" }}>{err}</p>}
        <Suspense fallback={null}><TypedKeeper scope={share.id} /></Suspense>
        {differs && <p className="text-sm mt-0 mb-3" data-approval-differs="">This post isn&apos;t the same everywhere. There are {post.versions.length} versions below, and your answer covers all of them.</p>}
        {post.versions.map((v, i) => (
          <article key={i} className="card mb-4" data-approval-post="">
            {differs && <h2 className="text-sm font-bold mt-0 mb-2" data-approval-for="">{v.names.join(", ")}</h2>}
            <p className="text-sm whitespace-pre-wrap break-words m-0">{v.text}</p>
            {v.files.length > 0 && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                {v.files.map((n) => post.files[n].pdf
                  ? <a key={n} href={`/api/client-media/${encodeURIComponent(token)}/${n}`} target="_blank" rel="noreferrer" className="btn col-span-2" data-approval-file="pdf">Open the PDF</a>
                  : <ClientFile key={n} src={`/api/client-media/${encodeURIComponent(token)}/${n}`} video={post.files[n].video} words={post.files[n].words} />)}
              </div>
            )}
            {v.extras.map((e) => (
              <div key={`${e.label} ${e.value}`} className="mt-3 border-t border-[var(--line)] pt-2" data-approval-extra="">
                <p className="text-2xs text-[var(--mute)] m-0">{e.label}{e.only ? ` on ${e.only.join(", ")}` : ""}</p>
                <p className="text-sm whitespace-pre-wrap break-words m-0">{e.value}</p>
              </div>
            ))}
            {!differs && <p className="text-2xs text-[var(--mute)] mt-3 mb-0">{v.names.length ? `Goes to ${v.names.join(", ")}` : "No account chosen yet"}{planned && ` · planned for ${planned}`}</p>}
          </article>
        ))}
        {differs && planned && <p className="text-2xs text-[var(--mute)] mt-0 mb-3">Planned for {planned}</p>}
        <div className="card flex flex-col gap-3">
          <form action={clientApproveAction} data-approval-approve="">
            <input type="hidden" name="token" value={token} />
            <SubmitButton className="btn primary w-full" pendingText="Approving…">Approve</SubmitButton>
          </form>
          <form data-keep={"note"} action={clientRequestChangesAction} className="flex flex-col gap-2" data-approval-changes="">
            <input type="hidden" name="token" value={token} />
            <textarea name="note" rows={3} maxLength={500} placeholder="What should change?" className="w-full text-sm border border-[var(--line-2)] rounded-lg p-2" aria-label="What should change" />
            <SubmitButton className="btn w-full" pendingText="Sending…">Ask for changes</SubmitButton>
          </form>
          <p className="text-2xs text-[var(--mute)] m-0">One answer per link. Open until {formatInZone(share.expiresAt, tz)}.</p>
        </div>
      </div>
    </main>
  );
}

async function ArticleApproval({ token, share, err }: { token: string; share: NonNullable<Awaited<ReturnType<typeof openShare>>>; err: string | null }) {
  const post = await db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, status: true, scheduledAt: true } });
  if (!post || post.status !== "final_approval") return <ClientNote title="Nothing to approve" text="This article isn't waiting for approval any more." marker="decided" />;
  const [brand, tz] = await Promise.all([brandingFor(share.workspaceId, share.workspaceName), getPostingTimeZone(share.workspaceId)]);
  await db.shareLink.update({ where: { id: share.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } }).catch(() => {});
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;
  const preview = `/api/client-preview/${encodeURIComponent(token)}`;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-approval-page="" data-approval-kind="article">
      <div className="w-full max-w-5xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        <BackToPage client={share.client} />
        <header className="flex items-center gap-3 mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-12 w-auto" />}
          <div className="min-w-0">
            <h1 className="client-heading font-mono font-bold text-xl m-0" style={{ "--client-color": brand.color } as React.CSSProperties}>An article for your approval</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name}{share.label ? ` · for ${share.label}` : ""}</p>
          </div>
        </header>
        {err && <p className="card text-sm" style={{ borderColor: "var(--rose)", color: "var(--rose-on)" }}>{err}</p>}
        <Suspense fallback={null}><TypedKeeper scope={share.id} /></Suspense>
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem] items-start">
          <section className="card !p-2" data-approval-article="">
            <p className="text-sm font-semibold m-0 px-2 pt-1 pb-2">{post.title}</p>
            <p className="text-2xs text-[var(--mute)] m-0 px-2 pb-2">
              As it will look on the site{post.scheduledAt ? ` · planned for ${formatInZone(post.scheduledAt, tz)}` : ""}.{" "}
              <a href={preview} target="_blank" rel="noopener noreferrer" className="underline">Open it full size</a>
            </p>
            <iframe
              title={`“${post.title}” as it will look on the site`}
              src={preview}
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              className="block w-full bg-white rounded"
              style={{ height: 820, border: 0 }}
              data-approval-frame=""
            />
          </section>
          <div className="card flex flex-col gap-3 lg:sticky lg:top-4">
            <form action={clientApproveArticleAction} data-approval-approve="">
              <input type="hidden" name="token" value={token} />
              <SubmitButton className="btn primary w-full" pendingText="Approving…">Approve</SubmitButton>
            </form>
            <form data-keep={"note"} action={clientSendBackArticleAction} className="flex flex-col gap-2" data-approval-changes="">
              <input type="hidden" name="token" value={token} />
              <textarea name="note" rows={5} maxLength={1000} placeholder="What should change? Quote the words if it helps." className="w-full text-sm border border-[var(--line-2)] rounded-lg p-2" aria-label="What should change" />
              <SubmitButton className="btn w-full" pendingText="Sending…">Send back with this note</SubmitButton>
            </form>
            <p className="text-2xs text-[var(--mute)] m-0">One answer per link. Open until {formatInZone(share.expiresAt, tz)}.</p>
          </div>
        </div>
      </div>
    </main>
  );
}
