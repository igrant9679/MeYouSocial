import Link from "next/link";
import { ArrowLeft, Copy, ExternalLink, Eye, LayoutTemplate, Link2, Pencil, RotateCw, Send } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { networkFor } from "@/lib/social/networks";
import { TRIAL_ENDS, formatLabel, readTargetOptions } from "@/lib/social/platform-options";
import { extrasLines } from "@/lib/social/post-extras";
import { storage } from "@/lib/storage";
import { mayHavePosted } from "@/lib/social/unknown-outcome";
import { isUnanswered } from "@/lib/social/unanswered";
import { connectError } from "@/lib/zernio/connect-return";
import { needsReconnect, retryCutoff, RETRY_WINDOW_HOURS } from "@/lib/social/reconnect-retry";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { DELETABLE_POST_STATUSES } from "@/lib/social/post-lists";
import { duplicateSocialPostAction, publishNowAction } from "@/app/actions/social";
import { copyPostToWorkspaceAction, saveTemplateFromPostAction } from "@/app/actions/social-templates";
import { cancelReconnectRetryAction, checkReconnectAction, reconnectAndRetryAction } from "@/app/actions/social-reconnect";
import { askZernioAction } from "@/app/actions/social-unanswered";
import { SubmitButton } from "@/components/SubmitButton";
import { DeleteButton } from "@/components/DeleteButton";
import { brandReason } from "@/lib/social/brand-hold";
import { withPictures } from "@/lib/social/picture-words-data";
import { BrandReason } from "@/components/BrandReason";
import { MediaThumbs, STATUS_STYLE } from "@/components/SocialPostCard";
import { PostPreviewButton } from "@/components/PostPreview";
import { previewPostsFor } from "@/lib/social/post-preview-data";
import { videosAmong } from "@/lib/social/validate";
import { brandAvatarUrl } from "@/lib/brand-avatar";

// One post, read-only: what went out, where, and what each network said.
// Sent posts used to have no page at all — Distribute's "Open" bounced to the
// editor, which refuses them (SOC-20). The record is never edited here; a
// failed or partly-posted post can be retried, and any post duplicated.

type SP = { ok?: string; err?: string; reconnected?: string; error?: string | string[]; error_message?: string | string[] };

export default async function SocialPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ok } = sp;
  const err = sp.err ?? connectError(sp) ?? undefined;
  const reconnected = !err && !!sp.reconnected;
  const { workspace, membership, user } = await requireMembership();
  const editor = canEdit(membership.role);
  // Other workspaces this person edits — where a copy can go (E-SOC-23).
  const copyTargets = user.memberships
    .filter((m) => m.status === "active" && m.workspaceId !== workspace.id && (m.role === "EDITOR" || m.role === "ADMIN"))
    .map((m) => ({ id: m.workspaceId, name: m.workspace.name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const [post, tz] = await Promise.all([
    db.socialPost.findFirst({
      where: { id, workspaceId: workspace.id },
      include: {
        targets: { orderBy: { provider: "asc" } },
        topic: { select: { name: true } },
        campaign: { select: { name: true, utmCampaign: true } },
      },
    }),
    getPostingTimeZone(workspace.id),
  ]);
  if (!post) return elsewhereOr404(`/social/${id}`);
  // Each leg's account, for "Reconnect and retry" (E-SOC-07).
  const accounts = new Map(
    (await db.zernioAccount.findMany({
      where: { workspaceId: workspace.id, accountId: { in: post.targets.map((t) => t.accountId) } },
      select: { accountId: true, status: true, needsReconnection: true, platformStatus: true, platformStatusReason: true, intentionalDisconnectAt: true, tokenExpiresAt: true, shareEndedAt: true, sharedFrom: { select: { name: true } } },
    })).map((a) => [a.accountId, a]),
  );
  /** The workspace that lends the account of a leg, if one does. */
  const lentBy = (accountId: string) => accounts.get(accountId)?.sharedFrom?.name ?? null;
  const admin = membership.role === "ADMIN";
  const cutoff = retryCutoff();
  const waitingOn = (t: { status: string; retryOnReconnectAt: Date | null }) => t.status === "failed" && !!t.retryOnReconnectAt && t.retryOnReconnectAt >= cutoff;
  const waitingNets = [...new Set(post.targets.filter(waitingOn).map((t) => networkFor(t.provider)?.label ?? t.provider))];

  const videos = await videosAmong(workspace.id, [post.mediaKeys, ...post.targets.map((t) => t.mediaKeys)].flatMap((raw) => readJson<string[]>(raw, [])));
  const st = STATUS_STYLE[post.status] ?? STATUS_STYLE.draft;
  const unsent = post.status === "draft" || post.status === "scheduled";
  const brand = unsent && (post.approval === "pending" || post.approval === "changes") ? brandReason((await withPictures(workspace.id, [post]))[0]) : null;
  const canRetry = editor && (post.status === "failed" || post.status === "partial");
  const unsure = [...new Set(post.targets.filter((t) => t.status === "failed" && mayHavePosted(t.error)).map((t) => networkFor(t.provider)?.label ?? t.provider))];
  // Only a send with no Zernio id can be looked up in Zernio's list (lib/social/unanswered.ts).
  const unanswered = post.targets.some(isUnanswered);
  const here = `/social/${post.id}`;
  const name = post.text.replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)";
  // "Preview as posted" (2026-11-21): each leg drawn the way its network shows it, from what the send builds.
  const [previewPosts, avatarUrl] = await Promise.all([previewPostsFor(post), brandAvatarUrl(workspace.id).catch(() => null)]);

  return (
    <main className="p-4 md:p-6 w-full max-w-4xl" data-page-gutter>
      <Link href="/social/sent" className="inline-flex items-center gap-1 text-xs text-[var(--mute)] hover:text-[var(--ink)] mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Sent
      </Link>

      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <span className="w-11 h-11 rounded-2xl grid place-items-center" style={{ background: "var(--purple-soft)", color: "var(--purple-on)" }}>
          <Eye className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="font-mono font-bold text-xl leading-tight flex items-center gap-2">
            Post
            <span className="font-mono text-micro uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: st.bg, color: st.fg }}>{st.label}</span>
          </h1>
          <p className="text-xs text-[var(--mute)]">
            {post.publishedAt ? `Sent ${formatInZone(post.publishedAt, tz)}` : post.scheduledAt ? `Scheduled for ${formatInZone(post.scheduledAt, tz)}` : "Not sent"}
            {post.topic && <> · {post.topic.name}</>}
            {post.campaign && <> · campaign {post.campaign.name}</>}
            {!unsent && " · what went out is the record, so it can't be edited"}
          </p>
        </div>
        <PostPreviewButton posts={previewPosts} avatarUrl={avatarUrl} brandName={workspace.name} sent={!unsent} />
        {editor && (
          <div className="flex flex-wrap gap-1.5">
            {unsent && <Link href={`/social/${post.id}/edit`} className="btn sm"><Pencil className="w-3.5 h-3.5" /> Edit</Link>}
            {canRetry && (
              <form action={publishNowAction}>
                <input type="hidden" name="id" value={post.id} />
                <input type="hidden" name="back" value={here} />
                <SubmitButton className="btn sm" pendingText="Sending…" title="Send again to the networks that failed — the ones that posted are left alone">
                  <RotateCw className="w-3.5 h-3.5" /> Retry failed
                </SubmitButton>
              </form>
            )}
            <form action={duplicateSocialPostAction}>
              <input type="hidden" name="id" value={post.id} />
              <input type="hidden" name="back" value="/social/drafts" />
              <SubmitButton className="btn sm" pendingText="…" title="A new draft with the same text, images and networks"><Copy className="w-3.5 h-3.5" /> Duplicate</SubmitButton>
            </form>
            {DELETABLE_POST_STATUSES.includes(post.status) && <DeleteButton kind="socialPost" id={post.id} name={name} returnTo="/social/sent" />}
          </div>
        )}
      </div>

      {editor && (
        <div className="card mb-3 flex flex-wrap items-end gap-x-4 gap-y-2 text-xs" data-reuse>
          <form action={saveTemplateFromPostAction} className="flex items-end gap-1.5" data-save-template>
            <input type="hidden" name="id" value={post.id} />
            <label><span className="block text-micro text-[var(--mute)] mb-1">Template name</span>
              <input name="name" maxLength={60} placeholder={name.slice(0, 40)} className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs w-48" /></label>
            <SubmitButton className="btn sm" pendingText="Saving…" title="Keep this post's words, first comment, images and category as a starting point in Compose"><LayoutTemplate className="w-3.5 h-3.5" /> Save as template</SubmitButton>
          </form>
          {copyTargets.length > 0 && (
            <form action={copyPostToWorkspaceAction} className="flex items-end gap-1.5" data-copy-to>
              <input type="hidden" name="id" value={post.id} />
              <label><span className="block text-micro text-[var(--mute)] mb-1">Copy to another workspace</span>
                <select name="workspaceId" required defaultValue="" className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
                  <option value="" disabled>Choose…</option>
                  {copyTargets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select></label>
              <SubmitButton className="btn sm" pendingText="Copying…" title="A draft there with the same words and images — accounts are that workspace's own, so you choose them there"><Send className="w-3.5 h-3.5" /> Copy</SubmitButton>
            </form>
          )}
        </div>
      )}

      {(ok || err) && (
        <div className="card mb-3 text-sm" style={{ background: ok ? "var(--green-soft)" : "var(--rose-soft)", color: ok ? "var(--green-on)" : "var(--rose-on)" }}>
          {ok ?? err}
        </div>
      )}
      {reconnected && waitingNets.length > 0 && (
        <div className="card mb-3 text-xs" data-reconnected style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
          Back from connecting. {waitingNets.join(", ")} {waitingNets.length === 1 ? "goes" : "go"} again as soon as Zernio confirms the account — or press Check now below.
        </div>
      )}
      {canRetry && unsure.length > 0 && (
        <div className="card mb-3 text-xs flex items-center gap-3 flex-wrap" data-unanswered style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
          <span className="flex-1 min-w-64">
            We never heard back from {unsure.join(", ")} — {unsure.length === 1 ? "it" : "they"} may have posted. Ask Zernio what became of it, or check {unsure.length === 1 ? "that network" : "those networks"} yourself, before you retry — or it may go out twice.
          </span>
          {unanswered && (
            <form action={askZernioAction}>
              <input type="hidden" name="id" value={post.id} />
              <SubmitButton className="btn sm" pendingText="Asking…" title="Looks this send up in Zernio's own list of posts. It sends nothing.">Ask Zernio</SubmitButton>
            </form>
          )}
        </div>
      )}

      {brand && <div className="mb-3"><BrandReason {...brand} foot="It waits on Approvals." /></div>}

      <div className="card mb-3">
        <p className="text-sm text-[var(--slate)] whitespace-pre-wrap m-0">{post.text || <span className="text-[var(--mute)] italic">(image only)</span>}</p>
        {readJson<string[]>(post.mediaKeys, []).length > 0 && <div className="mt-2"><MediaThumbs keys={readJson<string[]>(post.mediaKeys, [])} videos={videos} /></div>}
        {post.firstComment && <p className="text-xs text-[var(--mute)] mt-2 mb-0">First comment: <span className="text-[var(--slate)] whitespace-pre-wrap">{post.firstComment}</span></p>}
      </div>

      <h2 className="font-mono font-bold text-sm mb-2">Per network</h2>
      {post.targets.length === 0 ? (
        <p className="text-xs text-[var(--mute)]">This post has no networks.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {post.targets.map((t) => {
            const net = networkFor(t.provider);
            const ts = STATUS_STYLE[t.status] ?? { bg: "var(--panel)", fg: "var(--mute)", label: t.status };
            const sub = formatLabel(t.provider, t.subFormat, t.options);
            const trial = TRIAL_ENDS.find((x) => x.value === readTargetOptions(t.options).instagram?.trial);
            const extras = extrasLines(t.provider, readTargetOptions(t.options), t.text ?? post.text);
            const pdf = readTargetOptions(t.options).document;
            const media = readJson<string[]>(t.mediaKeys, []);
            return (
              <div key={t.id} className="card text-xs border-l-4" style={{ borderLeftColor: net?.color ?? "var(--line-2)" }}>
                <div className="flex items-center gap-2 flex-wrap">
                  <b>{net?.label ?? t.provider}</b>
                  {sub && <span className="text-[var(--mute)]">· {sub}</span>}
                  {t.accountName && <span className="text-[var(--mute)]">· {t.accountName}</span>}
                  <span className="font-mono text-micro uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: ts.bg, color: ts.fg }}>{t.status === "pending" ? (t.providerPostId ? "sending" : "not sent") : ts.label}</span>
                  {t.postedAt && <span className="font-mono text-micro text-[var(--mute)]">{formatInZone(t.postedAt, tz)}</span>}
                  <span className="flex-1" />
                  {t.platformPostUrl && (
                    <a href={t.platformPostUrl} target="_blank" rel="noreferrer" className="btn sm"><ExternalLink className="w-3 h-3" /> View on {net?.label ?? t.provider}</a>
                  )}
                </div>
                {t.error && (
                  <p className="m-0 mt-1.5" style={{ color: t.status === "failed" ? "var(--rose-on)" : "var(--mute)" }}>
                    {t.error}
                    {t.status === "failed" && mayHavePosted(t.error) && " — this one may have posted anyway; check the network before retrying."}
                  </p>
                )}
                {extras.map((e) => (
                  <p key={e.label} className="m-0 mt-1.5 break-words" data-post-extra="">
                    <span className="text-[var(--mute)]">{e.label}:</span>{" "}{e.label === "PDF" && pdf ? <a href={storage.url(pdf.key)} target="_blank" rel="noreferrer" className="underline">{e.value}</a> : e.value}
                  </p>
                ))}
                {trial && (
                  <p className="m-0 mt-1.5 text-[var(--mute)]" data-trial={trial.value}>
                    {t.status === "failed"
                      ? "It was meant to go out as a Trial reel, and Retry sends it as one again. For a normal Reel, duplicate this post and turn Trial reel off."
                      : `${t.status === "posted" ? "Sent as a trial: it" : "It"} is shown to people who don't follow the account. ${trial.then} Instagram doesn't tell Publisher when a trial ends.`}
                  </p>
                )}
                {waitingOn(t) ? (
                  <div className="mt-2 flex items-center gap-2 flex-wrap" data-reconnect-waiting>
                    <span className="text-[var(--mute)]">
                      Waiting for {net?.label ?? t.provider} to be reconnected — it goes again by itself until {formatInZone(new Date(t.retryOnReconnectAt!.getTime() + RETRY_WINDOW_HOURS * 3_600_000), tz)}.
                    </span>
                    {editor && (
                      <>
                        <form action={checkReconnectAction}>
                          <input type="hidden" name="id" value={post.id} />
                          <SubmitButton className="btn sm" pendingText="Checking…" title="Re-read the accounts and send it now if the account is back">
                            <RotateCw className="w-3 h-3" /> Check now
                          </SubmitButton>
                        </form>
                        <form action={cancelReconnectRetryAction}>
                          <input type="hidden" name="target" value={t.id} />
                          <SubmitButton className="btn sm" pendingText="…" title="Stop waiting — Retry failed still works">Don&apos;t retry</SubmitButton>
                        </form>
                      </>
                    )}
                  </div>
                ) : editor && !accounts.get(t.accountId)?.shareEndedAt && needsReconnect(t, accounts.get(t.accountId)) ? (
                  <form action={reconnectAndRetryAction} className="mt-2 flex items-center gap-2 flex-wrap" data-reconnect-retry>
                    <input type="hidden" name="target" value={t.id} />
                    <SubmitButton
                      className="btn sm"
                      pendingText="Opening…"
                      title={lentBy(t.accountId) ? `An admin of ${lentBy(t.accountId)} reconnects it there; this goes out by itself once they do` : admin ? `Connect ${net?.label ?? t.provider} again; this goes out by itself once it's back` : "An admin reconnects accounts — this goes out by itself once they do"}
                    >
                      <Link2 className="w-3 h-3" /> {admin && !lentBy(t.accountId) ? "Reconnect and retry" : "Retry when reconnected"}
                    </SubmitButton>
                    <span className="text-[var(--mute)]">{net?.label ?? t.provider} lost access{lentBy(t.accountId) ? `: ${lentBy(t.accountId)} shares this account, and it is reconnected there` : admin ? "" : " — an admin can reconnect it"}.</span>
                  </form>
                ) : null}
                {t.text && <p className="m-0 mt-1.5 text-[var(--slate)] whitespace-pre-wrap"><span className="text-[var(--mute)]">Own text: </span>{t.text}</p>}
                {t.firstComment && <p className="m-0 mt-1.5 text-[var(--slate)] whitespace-pre-wrap"><span className="text-[var(--mute)]">First comment: </span>{t.firstComment}</p>}
                {media.length > 0 && <div className="mt-1.5"><MediaThumbs keys={media} videos={videos} size="h-12 w-12" /></div>}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
