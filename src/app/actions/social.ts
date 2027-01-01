"use server";

import { revalidatePath } from "next/cache";
import { resolveApprovalForCreate } from "@/lib/social/approval-for-create";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { writeJson, readJson } from "@/lib/db/json";
import { publishSocialPost } from "@/lib/social/publish";
import { legProblem, scheduleRefusal, videosAmong } from "@/lib/social/validate";
import { sendNotice } from "@/lib/social/send-notice";
import { probeVideo, VIDEO_BYTES, VIDEO_TYPES, videoKind, type VideoFacts } from "@/lib/media-probe";
import { pdfProblem } from "@/lib/social/post-extras";
import { networkFor } from "@/lib/social/networks";
import { formWords, keepWords } from "@/lib/social/picture-words-data";
import { normaliseSubFormat, subFormatsFor } from "@/lib/social/sub-formats";
import { DOCUMENT_STORED, networkOptionsFromForm, readTargetOptions, supportsFirstComment, tiktokOptionsFromForm, tiktokRefusal } from "@/lib/social/platform-options";
import { setUsualBoard } from "@/lib/social/pinterest-boards";
import { normaliseWatermark } from "@/lib/social/watermark";
import { addCategory } from "@/lib/social/categories";
import { claimNextFreeSlot, formatInZone, getPostingTimeZone, parseZonedInput, queueFailureMessage } from "@/lib/social/slots";
import { holdBy, RELEASED } from "@/lib/social/hold";
import { heldLine } from "@/lib/settings-shares";
import { safeListBack } from "@/lib/social/list-back";
import { approvalsHref } from "@/lib/social/approvals-view";

// Social scheduler actions. A post fans out to one or more connected social
// accounts (Zernio), either now or at a scheduled time. Media is optional and
// stored via the storage layer; the scheduler/publisher reads it back at send.

/**
 * Resolve the composer's selected account rows, workspace-scoped.
 *
 * Returns a shape deliberately matching what the rest of this file already
 * used, so the Zernio migration didn't have to touch the per-network variant
 * and media logic below: `provider` carries the Zernio platform slug where the
 * Unipile provider used to sit.
 */
async function resolveSelectedAccounts(workspaceId: string, ids: string[]) {
  const rows = await db.zernioAccount.findMany({
    where: { id: { in: ids }, workspaceId, status: "connected" },
  });
  return rows.map((a) => ({
    id: a.id,
    accountId: a.accountId,
    provider: a.platform,
    name: a.displayName ?? a.username,
  }));
}

const MEDIA_MAX = 4;
const MEDIA_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * Flash a message and land on a Social tab.
 *
 * Since /social became a set of tabs, "back" is no longer one place: approving
 * a post should return to Approvals, not bounce you to Overview mid-review.
 * Actions that belong to a tab shadow `backTo` with a one-line local bound to
 * it — that keeps every call site inside the action untouched.
 */
function flashTo(to: string, msg: string, kind: "err" | "ok"): never {
  redirect(`${to}?${kind === "err" ? "err" : "ok"}=${encodeURIComponent(msg)}`);
}

/**
 * ⚠ The `Flash` annotation is load-bearing: TypeScript only applies
 * never-returns control-flow narrowing through a VARIABLE when that variable
 * carries an explicit type annotation. Without it every `if (!post) backTo(…)`
 * below stops narrowing and the next line errors on a possibly-null value.
 */
type Flash = (msg: string, kind?: "err" | "ok") => never;

const tabFlash = (to: string): Flash => (msg, kind = "err") => flashTo(to, msg, kind);

/**
 * Where a per-post action pressed on a list page lands: back on that list
 * (Queue / Sent / Drafts / Calendar), else the old default. Held to those
 * paths so a forged `back` can't send anyone elsewhere.
 */
function listBack(formData: FormData): Flash {
  const raw = String(formData.get("back") ?? "");
  // The list tabs, or one post's page (a cuid — lowercase letters and digits).
  if (!safeListBack(raw)) return backTo;
  const [path, query] = raw.split("?");
  // Keep the list's own filters; the flash rides alongside them.
  return (msg, kind = "err") => redirect(`${path}?${query ? `${query}&` : ""}${kind === "err" ? "err" : "ok"}=${encodeURIComponent(msg)}`);
}

function backTo(msg: string, kind: "err" | "ok" = "err"): never {
  return flashTo("/social", msg, kind);
}

/**
 * Refuse a send that a network will certainly reject for having no image.
 *
 * Instagram, Pinterest, YouTube, TikTok and Snapchat cannot accept a text-only
 * post at all. The composer shows an amber "needs an image" next to those rows
 * but does NOT block submit — and nothing checked server-side — so the post was
 * accepted, stored, and only failed later at Zernio, per-network, after it had
 * already gone out everywhere else. Refusing here is the same rule the queue
 * follows for a missing slot: say no with a reason rather than half-doing it.
 *
 * Drafts are exempt: an image can be attached before it ever goes out. This
 * only guards a post that is about to publish or is being scheduled to.
 *
 * `mediaFor` returns the keys that provider will actually send — its own
 * override when it has one, else the post's base media.
 */
function assertMediaWhereRequired(
  providers: string[],
  mediaFor: (provider: string) => string[],
  // The calling action's own message route — the module default landed on /social,
  // away from the composer the person was using (tracker #16).
  refuse: (msg: string) => never = backTo,
): void {
  // A video-only network (YouTube) is left to assertNetworkRules, which says
  // it needs a VIDEO — "attach an image" would be the wrong advice.
  const missing = [...new Set(providers)]
    .filter((p) => networkFor(p)?.requiresMedia && !networkFor(p)?.requiresVideo && mediaFor(p).length === 0)
    .map((p) => networkFor(p)?.label ?? p);
  if (missing.length === 0) return;
  const list =
    missing.length === 1
      ? missing[0]
      : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
  refuse(
    `${list} ${missing.length === 1 ? "needs" : "need"} an image — attach one, or deselect ${missing.length === 1 ? "it" : "them"}.`,
  );
}

/**
 * The rest of the network rules, from the one check every other path uses
 * (lib/social/validate.ts, SOC-13/14): a video where nothing else will do
 * (YouTube, a Facebook Reel) and the network's length limit. Images, Stories
 * and TikTok are refused above with their own messages first.
 */
function assertNetworkRules(
  providers: string[],
  leg: (provider: string) => { text: string | null; mediaKeys: string | null; subFormat: string | null },
  post: { text: string; mediaKeys: string | null; videos: Record<string, number | null> },
  formData: FormData,
  refuse: (msg: string) => never = backTo,
): void {
  for (const provider of new Set(providers)) {
    // No account row here: a Pinterest board is never a reason to refuse, and everything else is the network's.
    const problem = legProblem({ provider, ...leg(provider), options: optionsFor(formData, { provider, id: "" }) }, post);
    if (problem) refuse(problem);
  }
}

/**
 * Videos this request stored, with what ffmpeg read from them (E-SOC-08). The
 * rules use them at once (`videosKnown`); Media gets them only once the post is
 * saved (`keepFresh`), so a refused post leaves nothing in the library.
 */
type FreshVideos = Map<string, { name: string; contentType: string; facts: VideoFacts | null }>;

/** What the network rules know of the videos among `keys`: Media's records, then this request's own. */
async function videosKnown(workspaceId: string, keys: string[], fresh: FreshVideos): Promise<Record<string, number | null>> {
  const known = await videosAmong(workspaceId, keys);
  for (const [key, v] of fresh) known[key] = v.facts?.durationSec ?? null;
  return known;
}

/** This request's videos join Media with their facts — after the post is saved. */
async function keepFresh(workspaceId: string, userId: string, fresh: FreshVideos): Promise<void> {
  if (!fresh.size) return;
  await db.mediaItem.createMany({
    data: [...fresh].map(([key, v]) => ({ workspaceId, key, name: v.name, contentType: v.contentType, durationSec: v.facts?.durationSec ?? null, width: v.facts?.width ?? null, height: v.facts?.height ?? null, createdById: userId })),
    skipDuplicates: true,
  });
}

async function storeMedia(files: FormDataEntryValue[], workspaceId: string, fresh: FreshVideos, refuse: (msg: string) => never = backTo): Promise<string[]> {
  const keys: string[] = [];
  for (const f of files) {
    if (!(f instanceof File) || f.size === 0) continue;
    const isVideo = VIDEO_TYPES.has(f.type);
    if (!isVideo && !IMAGE_TYPES.has(f.type)) refuse("Only PNG, JPEG, GIF or WebP images, or MP4, MOV or WebM videos, can be attached.");
    if (!isVideo && f.size > MEDIA_BYTES) refuse("Each image must be under 15 MB.");
    if (isVideo && f.size > VIDEO_BYTES) refuse(`Each video must be under ${VIDEO_BYTES / 1024 / 1024} MB.`);
    const bytes = Buffer.from(await f.arrayBuffer());
    if (isVideo && !videoKind(bytes)) refuse(`${f.name.slice(0, 80)} doesn't read as an MP4, MOV or WebM video.`);
    // A storage failure (Drive's token, a full disk) is said, not thrown to the
    // bare "This page couldn't load" screen (tracker #16).
    const stored = await storage.put(f.name, bytes, f.type, workspaceId).catch((e: unknown) => {
      console.warn("[social] storing an attachment failed:", e instanceof Error ? e.message : e);
      return null;
    });
    if (!stored) refuse(`${f.name.slice(0, 80)} couldn't be stored just now — nothing was posted. Try again in a minute; if it keeps failing, check the storage connection under Settings → Keys.`);
    keys.push(stored.key);
    if (isVideo) fresh.set(stored.key, { name: f.name.slice(0, 200), contentType: f.type, facts: await probeVideo(bytes) });
    if (keys.length >= MEDIA_MAX) break;
  }
  return keys;
}

/**
 * LinkedIn's PDF (2026-12-30): stored, then put on the form as its key and name, where `networkOptionsFromForm` reads it.
 * Whatever the browser sent under that name goes first: a storage key is the server's to give.
 */
async function storeDocument(formData: FormData, workspaceId: string, refuse: (msg: string) => never): Promise<void> {
  formData.delete(DOCUMENT_STORED);
  const f = formData.get("linkedin_document");
  if (!(f instanceof File) || f.size === 0) return;
  if (f.size > VIDEO_BYTES) refuse(`The PDF must be under ${VIDEO_BYTES / 1024 / 1024} MB.`);
  const bytes = Buffer.from(await f.arrayBuffer());
  const wrong = pdfProblem(bytes);
  if (wrong) refuse(wrong);
  const name = f.name.replace(/\.pdf$/i, "").slice(0, 160) + ".pdf";
  const stored = await storage.put(name, bytes, "application/pdf", workspaceId).catch((e: unknown) => {
    console.warn("[social] storing a PDF failed:", e instanceof Error ? e.message : e);
    return null;
  });
  if (!stored) refuse("The PDF couldn't be stored just now, so nothing was saved. Try again in a minute.");
  formData.set(DOCUMENT_STORED, writeJson([stored.key, name]));
}

/** Campaign / category / evergreen fields shared by create and update. */
async function parseCompositionExtras(workspaceId: string, formData: FormData) {
  // Campaign — validated against this workspace, same rule as topics.
  const campaignRaw = String(formData.get("campaignId") ?? "").trim();
  let campaignId: string | null = null;
  if (campaignRaw) {
    const c = await db.campaign.findFirst({
      where: { id: campaignRaw, workspaceId, status: "active" },
      select: { id: true },
    });
    campaignId = c?.id ?? null;
  }
  // Category — bounded free text; empty = uncategorized. "Add category" in
  // the composer sends `categoryNew`, which joins the workspace's list.
  let category = String(formData.get("category") ?? "").trim().slice(0, 40) || null;
  const categoryNew = String(formData.get("categoryNew") ?? "").trim();
  if (category === "__new__") category = categoryNew ? await addCategory(workspaceId, categoryNew) : null;
  const evergreen = String(formData.get("evergreen") ?? "") === "on";
  const recycleEveryDays = Math.min(
    365, Math.max(1, parseInt(String(formData.get("recycleEveryDays") ?? "30"), 10) || 30),
  );
  // Socialmonials parity: first comment, links → first comment, watermark.
  const firstComment = String(formData.get("firstComment") ?? "").trim().slice(0, 2000) || null;
  const linkToFirstComment = String(formData.get("linkToFirstComment") ?? "") === "on";
  const watermark = normaliseWatermark(formData.get("watermark"));
  return { campaignId, category, evergreen, recycleEveryDays, firstComment, linkToFirstComment, watermark };
}

/** firstcomment_<PROVIDER>: a network's own first comment, when it differs from the post's. */
function firstCommentFor(formData: FormData, provider: string, base: string | null): string | null {
  if (!supportsFirstComment(provider)) return null;
  const v = String(formData.get(`firstcomment_${provider.toUpperCase()}`) ?? "").trim().slice(0, 2000);
  return v && v !== (base ?? "") ? v : null;
}

/** The target's options JSON — TikTok's settings, a network's own title or board, the thread — or null for none. */
function optionsFor(formData: FormData, account: { provider: string; id: string }, existing?: string | null): string | null {
  const opts = networkOptionsFromForm(formData, account.provider, account.id, readTargetOptions(existing));
  return Object.keys(opts).length ? writeJson(opts) : null;
}

/** "Use this board when a post names none" (an admin's tick beside the board): kept per Pinterest account. */
async function keepUsualBoards(workspaceId: string, role: string, formData: FormData, accounts: Array<{ id: string; accountId: string; provider: string }>): Promise<void> {
  if (role !== "ADMIN") return;
  for (const a of accounts) {
    if (a.provider.toLowerCase() !== "pinterest" || formData.get(`pinterest_usual_${a.id}`) !== "on") continue;
    const board = networkOptionsFromForm(formData, a.provider, a.id).pinterest?.board;
    if (board) await setUsualBoard(workspaceId, a.accountId, board);
  }
}

/** Refuse a SEND whose TikTok options TikTok would reject. Drafts are exempt. */
function assertTikTokReady(formData: FormData, providers: string[], refuse: (msg: string) => never): void {
  if (!providers.some((p) => p.toLowerCase() === "tiktok")) return;
  const why = tiktokRefusal(tiktokOptionsFromForm(formData, "TIKTOK"));
  if (why) refuse(why);
}

/**
 * Storage keys of composer-generated AI images (hidden inputs). The keys were
 * minted by generateComposerImageAction, but the FORM is client-controlled, so
 * bound + shape-check them. They point into the same membership-gated storage
 * the upload path uses — no new exposure beyond what /api/files already has.
 */
function generatedKeysFrom(formData: FormData): string[] {
  return formData
    .getAll("generatedKeys")
    .map(String)
    .filter((k) => /^[A-Za-z0-9._:/-]{1,200}$/.test(k) && !k.includes(".."))
    .slice(0, 4);
}

export async function createSocialPostAction(formData: FormData) {
  const backTo: Flash = tabFlash("/social/compose");
  const { workspace, user, membership } = await requireRole("EDITOR");
  const text = String(formData.get("text") ?? "").trim();
  const accountIds = formData.getAll("accountIds").map(String).filter(Boolean);
  const when = String(formData.get("when") ?? "now"); // now | schedule | queue
  const scheduledRaw = String(formData.get("scheduledAt") ?? "");

  // Account-less DRAFTS are legal — the CSV import already creates them, and
  // the composer runs in draft-only mode before any account is connected.
  // Anything that actually SENDS still needs somewhere to send.
  if (accountIds.length === 0 && when !== "draft") backTo("Pick at least one account to post to — or save it as a draft.");
  const fresh: FreshVideos = new Map();
  const uploaded = await storeMedia(formData.getAll("media"), workspace.id, fresh, backTo);
  await storeDocument(formData, workspace.id, backTo);
  const mediaKeys = [...uploaded, ...generatedKeysFrom(formData)];
  if (!text && mediaKeys.length === 0) backTo("Write something or attach an image.");

  const accounts = accountIds.length === 0 ? [] : await resolveSelectedAccounts(workspace.id, accountIds);
  if (accountIds.length > 0 && accounts.length === 0) backTo("Those accounts aren't connected. Connect one under Settings → Connections.");

  // Optional workspace Topic — validated against this workspace so a stale or
  // foreign id can never be attached.
  const topicRaw = String(formData.get("topicId") ?? "").trim();
  let topicId: string | null = null;
  if (topicRaw) {
    const topic = await db.topic.findFirst({ where: { id: topicRaw, workspaceId: workspace.id }, select: { id: true } });
    topicId = topic?.id ?? null;
  }

  const { campaignId, category, evergreen, recycleEveryDays, firstComment, linkToFirstComment, watermark } = await parseCompositionExtras(workspace.id, formData);
  const gate = await resolveApprovalForCreate(workspace.id, membership.role);

  let scheduledAt: Date | null = null;
  let status = "draft";
  if (when === "schedule") {
    // Wall clock in the posting timezone — read as server UTC, 09:00 New York went out at 05:00 (SOC-03).
    const t = scheduledRaw ? parseZonedInput(scheduledRaw, await getPostingTimeZone(workspace.id)) : null;
    if (!t || Number.isNaN(t.getTime())) backTo("Enter a valid date and time to schedule.");
    if (t.getTime() < Date.now() - 60_000) backTo("Scheduled time must be in the future.");
    scheduledAt = t;
    status = "scheduled";
  } else if (when === "queue") {
    // Next free slot on the workspace's posting schedule, respecting the
    // post's category. Refuses rather than inventing a time — a queue with no
    // schedule has nowhere to put this.
    const claim = await claimNextFreeSlot(workspace.id, undefined, category, accounts.map((a) => a.accountId));
    if ("error" in claim) backTo(queueFailureMessage(claim.error));
    scheduledAt = claim.at;
    status = "scheduled";
  } else if (when === "optimal") {
    // The MEASURED best time (social/optimal.ts) — refused, with the reason,
    // when there isn't one yet. Never a guess.
    const { optimalTime } = await import("@/lib/social/optimal");
    const pick = await optimalTime(workspace.id);
    if (!pick.ok) backTo(pick.reason);
    scheduledAt = pick.at;
    status = "scheduled";
  } else if (when === "draft") {
    status = "draft"; // park it — send later from the drafts list
  } else {
    status = "publishing"; // publish immediately below
  }
  // The approval hold beats every send option: the post lands as a draft with
  // approval="pending", keeping the requested time for the approver to honor.
  if (gate.held) status = "draft";

  // Per-network text overrides: variant_<PROVIDER> from the composer. Empty or
  // identical-to-base overrides are dropped so the target falls back to base.
  //
  // The field name uses the UPPERCASED slug on both sides — SocialComposer
  // builds its rows from `a.provider.toUpperCase()`, and the edit page keys
  // `initial.variants` the same way. The stored provider is lowercase, so this
  // must keep uppercasing; "fixing" it to match the stored casing silently
  // drops every override, which is exactly the bug this comment now prevents.
  const variantFor = (provider: string): string | null => {
    const v = String(formData.get(`variant_${provider.toUpperCase()}`) ?? "").trim();
    return v && v !== text ? v : null;
  };

  // Per-network image overrides: media_<PROVIDER>. Stored once per provider so
  // two accounts on the same network share the upload.
  const mediaByProvider = new Map<string, string | null>();
  const own: Record<string, string[]> = { media: uploaded };
  for (const provider of new Set(accounts.map((a) => a.provider.toUpperCase()))) {
    const files = formData.getAll(`media_${provider}`);
    const keys = await storeMedia(files, workspace.id, fresh, backTo);
    own[`media_${provider}`] = keys;
    mediaByProvider.set(provider, keys.length ? writeJson(keys) : null);
  }

  // Publish-as: subformat_<PROVIDER>, uppercased like every other per-network
  // field. Anything the network doesn't document is normalised away rather than
  // forwarded — Zernio would store an invented value silently.
  const subFormatFor = (provider: string): string | null =>
    normaliseSubFormat(provider, String(formData.get(`subformat_${provider.toUpperCase()}`) ?? ""));

  // Keyed on what was REQUESTED, not the stored status: a post held for
  // approval is stored as a draft but will send once approved. A draft is
  // exempt (SOC-19) — an image can arrive before it goes out, and every path
  // that schedules or sends it checks again (lib/social/validate.ts).
  if (when !== "draft") {
    assertMediaWhereRequired(
      accounts.map((a) => a.provider),
      (p) => readJson<string[]>(mediaByProvider.get(p.toUpperCase()), mediaKeys),
      backTo,
    );
    assertTikTokReady(formData, accounts.map((a) => a.provider), backTo);
    // A Story or a Reel cannot be text — the network rejects it at publish, long
    // after the author has gone. Refuse here, naming the network and the format.
    for (const provider of new Set(accounts.map((a) => a.provider))) {
      const sf = subFormatFor(provider);
      if (!sf) continue;
      const opt = subFormatsFor(provider).find((o) => o.value === sf);
      const keys = readJson<string[]>(mediaByProvider.get(provider.toUpperCase()), mediaKeys);
      if (opt?.requiresMedia && !opt.requiresVideo && keys.length === 0) {
        backTo(`A ${opt.label.toLowerCase()} on ${networkFor(provider)?.label ?? provider} needs an image or video — attach one, or switch it back to a feed post.`);
      }
    }
    const videos = await videosKnown(workspace.id, [...mediaKeys, ...[...mediaByProvider.values()].flatMap((m) => readJson<string[]>(m, []))], fresh);
    assertNetworkRules(
      accounts.map((a) => a.provider),
      (p) => ({ text: variantFor(p), mediaKeys: mediaByProvider.get(p.toUpperCase()) ?? null, subFormat: subFormatFor(p) }),
      { text, mediaKeys: writeJson(mediaKeys), videos },
      formData,
      backTo,
    );
  }

  const post = await db.socialPost.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      topicId,
      campaignId,
      category,
      evergreen,
      recycleEveryDays,
      firstComment,
      linkToFirstComment,
      watermark,
      source: "manual",
      approval: gate.approval,
      text,
      mediaKeys: writeJson(mediaKeys),
      scheduledAt,
      // A person picked this time (or Optimal did); a queued post sits in a slot (SOC-17).
      timeChosen: when === "schedule" || when === "optimal",
      status,
      // Saved as a draft by a person: held, so full autonomy won't queue it (SOC-04).
      ...(when === "draft" ? holdBy(user.id) : {}),
      targets: {
        create: accounts.map((a) => ({
          provider: a.provider,
          accountId: a.accountId,
          accountName: a.name,
          text: variantFor(a.provider),
          mediaKeys: mediaByProvider.get(a.provider.toUpperCase()) ?? null,
          subFormat: subFormatFor(a.provider),
          firstComment: firstCommentFor(formData, a.provider, firstComment),
          options: optionsFor(formData, a),
        })),
      },
    },
  });

  // Uploads join the workspace's media library (Distribute → Media) for reuse —
  // once the post is saved, so a refused one leaves nothing there. Videos go
  // with what was read from them, before a send that reads them (E-SOC-08).
  await keepFresh(workspace.id, user.id, fresh);
  await keepWords(workspace.id, formWords(formData.get("pictureWords"), own));
  await keepUsualBoards(workspace.id, membership.role, formData, accounts);
  const images = uploaded.filter((k) => !fresh.has(k));
  if (images.length) {
    await db.mediaItem.createMany({
      data: images.map((key) => ({ workspaceId: workspace.id, key, name: key.split("/").pop()?.slice(0, 200) || "image", createdById: user.id })),
      skipDuplicates: true,
    });
  }

  // Default-to-image: a post composed without media gets one generated in the
  // background (social.autoimage skips honestly when the provider is mock or
  // the workspace opted out). Not for post-now — the send would race the render.
  if (mediaKeys.length === 0 && status !== "publishing") {
    const { jobs } = await import("@/lib/jobs");
    await jobs.enqueue("social.autoimage", { postId: post.id }, { refId: post.id, workspaceId: workspace.id });
  }

  if (gate.held) {
    const { notify } = await import("@/lib/notify");
    await notify({
      workspaceId: workspace.id,
      kind: "approval_needed",
      title: "A social post is waiting for approval",
      body: text.slice(0, 140),
      path: approvalsHref(post.id),
      entityType: "social_post",
      entityId: post.id,
      excludeUserId: user.id,
    });
    revalidatePath("/social", "layout");
    backTo("Sent for approval — an admin will review it before it goes out.", "ok");
  }

  if (status === "publishing") {
    // ⚠ `claimed`: this request created the row already "publishing", so it IS
    // the claim. Without it publish's own claim (draft/scheduled/failed only)
    // matched nothing and returned — from 2026-10-26 to 11-03 Post now sent
    // nothing, and the reconciler failed it as "interrupted" 15 minutes later.
    await publishSocialPost(post.id, { claimed: true, decided: membership.role === "ADMIN" });
    revalidatePath("/social", "layout");
    const said = await whatWasSent(post.id);
    backTo(said.text, said.kind);
  }
  revalidatePath("/social", "layout");
  backTo(
    when === "queue"
      ? `Queued for ${formatInZone(scheduledAt!, await getPostingTimeZone(workspace.id))}.`
      : when === "optimal"
        ? `Scheduled at the measured best time, ${formatInZone(scheduledAt!, await getPostingTimeZone(workspace.id))}.`
        : when === "draft"
          ? "Saved to drafts."
          : "Scheduled.",
    "ok",
  );
}

/**
 * Refuse to send or schedule content the approval workflow hasn't cleared.
 *
 * Two distinct refusals: a post explicitly held (pending/changes) is blocked
 * for EVERYONE — approving is the act that unlocks it, one path, no shortcuts.
 * A post with approval=null (predating the workflow, or a duplicate) is blocked
 * only for non-admins while the workflow is on — they submit it instead.
 */
async function assertApprovedForSend(
  workspaceId: string, role: string, post: { approval: string | null },
): Promise<void> {
  if (post.approval === "pending") backTo("That post is awaiting approval — an admin has to approve it first.");
  if (post.approval === "changes") backTo("Changes were requested on that post — edit it and resubmit for approval.");
  if (post.approval === null && role !== "ADMIN") {
    const { getSetting } = await import("@/lib/settings");
    if ((await getSetting("social:require_approval", workspaceId).catch(() => "")) === "true") {
      backTo("This workspace requires approval before posts go out — submit it for approval first.");
    }
  }
}

/** The post read back after a send, as the sentence for whoever pressed it (lib/social/send-notice.ts). */
async function whatWasSent(postId: string) {
  const after = await db.socialPost.findUnique({
    where: { id: postId },
    select: { workspaceId: true, status: true, approval: true, text: true, firstComment: true, brandCheck: true, mediaKeys: true, targets: { select: { provider: true, accountName: true, status: true, error: true, text: true, firstComment: true, options: true, mediaKeys: true } } },
  });
  if (!after) return { kind: "err" as const, text: "Nothing was sent: that post isn't here any more." };
  // The brand check held it instead of sending it.
  if (after.approval === "pending") {
    const { breaksToShow, notSentLine } = await import("@/lib/social/brand-check");
    const { withPictures } = await import("@/lib/social/picture-words-data");
    const breaks = breaksToShow((await withPictures(after.workspaceId, [after]))[0]);
    if (breaks.length) return { kind: "err" as const, text: notSentLine(breaks) };
  }
  return sendNotice(after.status, after.targets);
}

export async function publishNowAction(formData: FormData) {
  const backTo: Flash = listBack(formData);
  const { workspace, membership } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const post = await db.socialPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post || post.status === "posted") backTo("Nothing to publish.");
  await assertApprovedForSend(workspace.id, membership.role, post!);
  await publishSocialPost(post!.id, { decided: membership.role === "ADMIN" });
  revalidatePath("/social", "layout");
  const said = await whatWasSent(post!.id);
  backTo(said.text, said.kind);
}

/** Scheduled → draft, so it can be edited/rescheduled instead of firing. */
export async function cancelScheduledAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  // Held: under full autonomy an undated draft was queued again within half an hour (SOC-04).
  await db.socialPost.updateMany({
    where: { id, workspaceId: workspace.id, status: "scheduled" },
    data: { status: "draft", scheduledAt: null, ...holdBy(user.id) },
  });
  revalidatePath("/social", "layout");
  backTo("Moved to drafts and held there — nothing queues it until someone does.", "ok");
}

// Deleting a post goes through the registry (`socialPost` in lib/deletable.ts):
// a confirmation, an audit row, and no delete once it has gone out (SOC-20).

export async function duplicateSocialPostAction(formData: FormData) {
  const backTo: Flash = listBack(formData);
  const { workspace, user, membership } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const src = await db.socialPost.findFirst({ where: { id, workspaceId: workspace.id }, include: { targets: true } });
  if (!src) backTo("Not found.");
  // A duplicate is NEW content as far as the approval workflow is concerned —
  // without this, duplicating a pending post would mint a sendable copy and
  // walk straight around the review.
  const gate = await resolveApprovalForCreate(workspace.id, membership.role);
  await db.socialPost.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      topicId: src.topicId,
      campaignId: src.campaignId,
      category: src.category,
      text: src.text,
      mediaKeys: src.mediaKeys,
      firstComment: src.firstComment,
      linkToFirstComment: src.linkToFirstComment,
      watermark: src.watermark,
      source: "manual",
      status: "draft",
      approval: gate.approval,
      targets: {
        create: src.targets.map((t) => ({ provider: t.provider, accountId: t.accountId, accountName: t.accountName, text: t.text, mediaKeys: t.mediaKeys, subFormat: t.subFormat, firstComment: t.firstComment, options: t.options })),
      },
    },
  });
  revalidatePath("/social", "layout");
  backTo("Duplicated to drafts.", "ok");
}

// ---- Editing -------------------------------------------------------------------
// The original scheduler shipped without edit: fixing a typo meant delete +
// recreate, which lost the schedule, the per-network variants and the media.
// Editing is allowed ONLY while nothing has been sent (draft | scheduled) —
// once a target has posted, the record is history and must stay truthful.

const EDITABLE = new Set(["draft", "scheduled"]);

/**
 * What a reviewer approved: the words, the images, the first comment and
 * where it goes. A change to any of these is new content to the workflow.
 */
type ReviewedShape = {
  text: string; mediaKeys: string; firstComment: string | null; linkToFirstComment: boolean; watermark: string | null;
  targets: Array<{ accountId: string; text: string | null; mediaKeys: string | null; subFormat: string | null; firstComment: string | null; options: string | null }>;
};
function reviewedContent(p: ReviewedShape): string {
  return JSON.stringify({
    text: p.text, media: p.mediaKeys, comment: p.firstComment, linkToComment: p.linkToFirstComment, watermark: p.watermark,
    targets: [...p.targets]
      .sort((a, b) => a.accountId.localeCompare(b.accountId))
      .map((t) => [t.accountId, t.text, t.mediaKeys, t.subFormat, t.firstComment, t.options]),
  });
}

/** Load a post that is still safe to change, scoped to the workspace. */
async function loadEditablePost(workspaceId: string, id: string) {
  const post = await db.socialPost.findFirst({ where: { id, workspaceId }, include: { targets: true } });
  if (!post) return null;
  if (!EDITABLE.has(post.status)) return null;
  return post;
}

export async function updateSocialPostAction(formData: FormData) {
  // Back to the list the editor was opened from (Queue, Drafts…), else the Calendar.
  const list = safeListBack(formData.get("back"));
  const done: Flash = list ? listBack(formData) : tabFlash("/social/calendar");
  // A refusal stays in the editor, over the words as they stand: it says what to change there.
  const backTo: Flash = (msg) => redirect(`/social/${encodeURIComponent(id)}/edit?${list ? `back=${encodeURIComponent(list)}&` : ""}flashErr=${encodeURIComponent(msg)}`);
  const id = String(formData.get("id") ?? "");
  const { workspace, user, membership } = await requireRole("EDITOR");
  const post = await loadEditablePost(workspace.id, id);
  if (!post) done("That post can't be edited — it has already been sent or doesn't exist.");
  const before = reviewedContent(post!);

  const text = String(formData.get("text") ?? "").trim();
  const accountIds = formData.getAll("accountIds").map(String).filter(Boolean);
  if (accountIds.length === 0) backTo("Pick at least one account to post to.");

  const accounts = await resolveSelectedAccounts(workspace.id, accountIds);
  if (accounts.length === 0) backTo("Those accounts aren't connected. Connect one under Settings → Connections.");

  // Media: keep what's there unless explicitly cleared or replaced. Newly
  // generated AI images count as "new media" exactly like uploads do.
  let mediaKeys = readJson<string[]>(post!.mediaKeys, []);
  if (String(formData.get("clearMedia") ?? "") === "on") mediaKeys = [];
  const fresh: FreshVideos = new Map();
  const own: Record<string, string[]> = { media: await storeMedia(formData.getAll("media"), workspace.id, fresh, backTo) };
  const added = [...own.media, ...generatedKeysFrom(formData)];
  if (added.length) mediaKeys = added;
  await storeDocument(formData, workspace.id, backTo);
  if (!text && mediaKeys.length === 0) backTo("Write something or attach an image.");

  const topicRaw = String(formData.get("topicId") ?? "").trim();
  let topicId: string | null = null;
  if (topicRaw) {
    const topic = await db.topic.findFirst({ where: { id: topicRaw, workspaceId: workspace.id }, select: { id: true } });
    topicId = topic?.id ?? null;
  }

  const { campaignId, category, evergreen, recycleEveryDays, firstComment, linkToFirstComment, watermark } = await parseCompositionExtras(workspace.id, formData);

  // Schedule: keep as draft, (re)schedule to a future time, or take a slot.
  const when = String(formData.get("when") ?? "draft");
  let scheduledAt: Date | null = null;
  let status = "draft";
  if (when === "schedule") {
    const raw = String(formData.get("scheduledAt") ?? "");
    const t = raw ? parseZonedInput(raw, await getPostingTimeZone(workspace.id)) : null;
    if (!t || Number.isNaN(t.getTime())) backTo("Enter a valid date and time to schedule.");
    if (t.getTime() < Date.now() - 60_000) backTo("Scheduled time must be in the future.");
    scheduledAt = t;
    status = "scheduled";
  } else if (when === "queue") {
    // Excludes this post's own slot, so re-queueing an already-queued post can
    // keep the slot it's in rather than being pushed to the back of the line.
    const claim = await claimNextFreeSlot(workspace.id, post!.id, category, accounts.map((a) => a.accountId));
    if ("error" in claim) backTo(queueFailureMessage(claim.error));
    scheduledAt = claim.at;
    status = "scheduled";
  } else if (when === "optimal") {
    const { optimalTime } = await import("@/lib/social/optimal");
    const pick = await optimalTime(workspace.id, post!.id);
    if (!pick.ok) backTo(pick.reason);
    scheduledAt = pick.at;
    status = "scheduled";
  }

  // A held post stays held through an edit: editing it is RESUBMISSION, not a
  // way to slip past review. changes → pending is the author's answer to the
  // reviewer; the note is cleared because it referred to the previous text.
  let approval = post!.approval;
  let reviewNote = post!.reviewNote;
  const resubmitted = post!.approval === "changes";
  if (post!.approval === "pending" || post!.approval === "changes") {
    approval = "pending";
    reviewNote = null;
    status = "draft";
  }
  // With the workflow on, a non-admin's edit can't carry an approval it didn't
  // earn (audit SOC-01/SOC-02): changing an approved post's words, images or
  // networks sends it back for review, and so does scheduling a post that was
  // never reviewed. Decided after the write below, against what was stored.
  const { getSetting } = await import("@/lib/settings");
  const reviewable =
    membership.role !== "ADMIN" &&
    (post!.approval === "approved" || post!.approval === null) &&
    (await getSetting("social:require_approval", workspace.id).catch(() => "")) === "true";

  // Uppercased slug on both sides — see the note on the create path above.
  const variantFor = (provider: string): string | null => {
    const v = String(formData.get(`variant_${provider.toUpperCase()}`) ?? "").trim();
    return v && v !== text ? v : null;
  };

  // Per-provider media overrides — only replaced when new files are supplied,
  // so an edit that doesn't touch images keeps the ones already chosen.
  const mediaByProvider = new Map<string, string | null | undefined>();
  for (const provider of new Set(accounts.map((a) => a.provider.toUpperCase()))) {
    const keys = await storeMedia(formData.getAll(`media_${provider}`), workspace.id, fresh, backTo);
    own[`media_${provider}`] = keys;
    // A new upload replaces. No upload: a network switched back to "Use base"
    // loses its own images (null); one still customized keeps them (undefined).
    // Only forms that mark their customized networks get the clear (SOC-18).
    const useBase = formData.get("perNetworkMarks") === "1" && formData.get(`custom_${provider}`) !== "1";
    mediaByProvider.set(provider, keys.length ? writeJson(keys) : useBase ? null : undefined);
  }

  // Only when it's actually going out — a draft may legitimately have no image
  // yet. `undefined` here means "no new upload", so fall back to whatever that
  // target already had, then to the post's base media.
  const subFormatFor = (provider: string): string | null =>
    normaliseSubFormat(provider, String(formData.get(`subformat_${provider.toUpperCase()}`) ?? ""));

  if (status !== "draft") {
    assertTikTokReady(formData, accounts.map((a) => a.provider), backTo);
    const existingFor = new Map(post!.targets.map((t) => [t.provider, t.mediaKeys]));
    // What a network will send after this save: a new upload, a cleared slot
    // (null — the base images), or what it already had.
    const effectiveMedia = (p: string): string | null => {
      const m = mediaByProvider.get(p.toUpperCase());
      return m === undefined ? existingFor.get(p) ?? null : m;
    };
    assertMediaWhereRequired(
      accounts.map((a) => a.provider),
      (p) => readJson<string[]>(effectiveMedia(p), mediaKeys),
      backTo,
    );
    // Same rule as the composer: a Story or Reel with no media is refused here
    // rather than by the network, hours later, with the author long gone.
    for (const provider of new Set(accounts.map((a) => a.provider))) {
      const sf = subFormatFor(provider);
      if (!sf) continue;
      const opt = subFormatsFor(provider).find((o) => o.value === sf);
      const keys = readJson<string[]>(effectiveMedia(provider), mediaKeys);
      if (opt?.requiresMedia && !opt.requiresVideo && keys.length === 0) {
        backTo(`A ${opt.label.toLowerCase()} on ${networkFor(provider)?.label ?? provider} needs an image or video — attach one, or switch it back to a feed post.`);
      }
    }
    const videos = await videosKnown(workspace.id, [...mediaKeys, ...accounts.flatMap((a) => readJson<string[]>(effectiveMedia(a.provider), []))], fresh);
    assertNetworkRules(
      accounts.map((a) => a.provider),
      (p) => ({ text: variantFor(p), mediaKeys: effectiveMedia(p), subFormat: subFormatFor(p) }),
      { text, mediaKeys: writeJson(mediaKeys), videos },
      formData,
      backTo,
    );
  }

  // What the pictures show is read out to people, so a change to it is a change to what was approved.
  const reworded = await keepWords(workspace.id, formWords(formData.get("pictureWords"), own));
  const keepIds = new Set(accounts.map((a) => a.accountId));
  let sentForReview = false;
  await db.$transaction(async (tx) => {
    // Drop targets whose account was deselected.
    await tx.socialPostTarget.deleteMany({
      where: { postId: post!.id, accountId: { notIn: [...keepIds] } },
    });
    for (const a of accounts) {
      const existing = post!.targets.find((t) => t.accountId === a.accountId);
      const overrideMedia = mediaByProvider.get(a.provider.toUpperCase());
      if (existing) {
        await tx.socialPostTarget.update({
          where: { id: existing.id },
          data: {
            provider: a.provider,
            accountName: a.name,
            text: variantFor(a.provider),
            subFormat: subFormatFor(a.provider),
            firstComment: firstCommentFor(formData, a.provider, firstComment),
            options: optionsFor(formData, a, existing.options),
            // undefined = leave as-is; a fresh upload replaces it.
            ...(overrideMedia === undefined ? {} : { mediaKeys: overrideMedia }),
            status: "pending",
            error: null,
          },
        });
      } else {
        await tx.socialPostTarget.create({
          data: {
            postId: post!.id,
            provider: a.provider,
            accountId: a.accountId,
            accountName: a.name,
            text: variantFor(a.provider),
            subFormat: subFormatFor(a.provider),
            firstComment: firstCommentFor(formData, a.provider, firstComment),
            options: optionsFor(formData, a),
            mediaKeys: overrideMedia ?? null,
          },
        });
      }
    }
    await tx.socialPost.update({
      where: { id: post!.id },
      data: {
        text, mediaKeys: writeJson(mediaKeys), topicId, scheduledAt, status,
        timeChosen: when === "schedule" || when === "optimal",
        // Kept as a draft: held (SOC-04). Scheduled or queued: let go.
        ...(when === "draft" ? holdBy(user.id) : status === "scheduled" ? RELEASED : {}),
        campaignId, category, evergreen, recycleEveryDays, approval, reviewNote,
        firstComment, linkToFirstComment, watermark,
      },
    });
    if (reviewable) {
      const after = await tx.socialPost.findUnique({ where: { id: post!.id }, include: { targets: true } });
      const changed = reworded || (!!after && reviewedContent(after) !== before);
      if (changed || (post!.approval === null && status !== "draft")) {
        // The requested time stays on scheduledAt for the approver to honour.
        await tx.socialPost.update({
          where: { id: post!.id },
          data: { approval: "pending", approvedById: null, approvedAt: null, reviewNote: null, status: "draft" },
        });
        sentForReview = true;
      }
    }
  });
  await keepFresh(workspace.id, user.id, fresh);
  await keepUsualBoards(workspace.id, membership.role, formData, accounts);
  if (sentForReview) approval = "pending";

  // Same default-to-image rule on edit: clearing the images (or never having
  // any) re-queues a generation for an unsent post.
  if (mediaKeys.length === 0) {
    const { jobs } = await import("@/lib/jobs");
    await jobs.enqueue("social.autoimage", { postId: post!.id }, { refId: post!.id, workspaceId: workspace.id });
  }

  if (sentForReview) {
    const { notify } = await import("@/lib/notify");
    await notify({
      workspaceId: workspace.id,
      kind: "approval_needed",
      title: post!.approval === "approved" ? "An approved post was changed and needs approval again" : "A social post is waiting for approval",
      body: text.slice(0, 140),
      // Opens this post on Approvals (2026-12-08: one post open at a time there).
      path: approvalsHref(post!.id),
      entityType: "social_post",
      entityId: post!.id,
      excludeUserId: user.id,
    });
  } else if (resubmitted) {
    const { notify } = await import("@/lib/notify");
    await notify({
      workspaceId: workspace.id,
      kind: "approval_needed",
      title: "An edited post was resubmitted for approval",
      body: text.slice(0, 140),
      path: approvalsHref(post!.id),
      entityType: "social_post",
      entityId: post!.id,
      excludeUserId: user.id,
    });
  }

  revalidatePath("/social", "layout");
  done(
    approval === "pending"
      ? "Saved — it's waiting for approval before it can go out."
      : when === "queue"
        ? `Saved and queued for ${formatInZone(scheduledAt!, await getPostingTimeZone(workspace.id))}.`
        : when === "optimal"
          ? `Saved and scheduled at the measured best time, ${formatInZone(scheduledAt!, await getPostingTimeZone(workspace.id))}.`
          : status === "scheduled" ? "Saved and scheduled." : "Saved as a draft.",
    "ok",
  );
}

/** Scheduled → draft, without losing the content. */
export async function unscheduleSocialPostAction(formData: FormData) {
  const backTo: Flash = listBack(formData);
  const id = String(formData.get("id") ?? "");
  const { workspace, user } = await requireRole("EDITOR");
  // Held (SOC-04): the full-autonomy sweep would otherwise queue it straight back.
  const updated = await db.socialPost.updateMany({
    where: { id, workspaceId: workspace.id, status: "scheduled" },
    data: { status: "draft", scheduledAt: null, ...holdBy(user.id) },
  });
  revalidatePath("/social", "layout");
  backTo(updated.count ? "Moved back to drafts and held there — nothing queues it until someone does." : "That post isn't scheduled.", updated.count ? "ok" : "err");
}

/** Save UTM link-tagging settings for this workspace. */
export async function saveUtmSettingsAction(formData: FormData) {
  const backTo: Flash = tabFlash("/setup/schedule");
  const { workspace } = await requireRole("ADMIN");
  const { setWorkspaceSetting } = await import("@/lib/settings");
  const enabled = String(formData.get("enabled") ?? "") === "on";
  const held = await heldLine(workspace.id, "social:utm_enabled");
  if (held) backTo(held);
  await setWorkspaceSetting(workspace.id, "social:utm_enabled", enabled ? "true" : "false");
  await setWorkspaceSetting(workspace.id, "social:utm_source", String(formData.get("source") ?? "").trim());
  await setWorkspaceSetting(workspace.id, "social:utm_medium", String(formData.get("medium") ?? "").trim());
  await setWorkspaceSetting(workspace.id, "social:utm_campaign", String(formData.get("campaign") ?? "").trim());
  revalidatePath("/social", "layout");
  backTo(enabled ? "Link tagging on — new posts will carry UTM parameters." : "Link tagging off.", "ok");
}

/**
 * Move a post to a new date/time — the calendar's drag-and-drop target.
 *
 * Typed args rather than FormData (same shape as the production board's
 * moveTaskAction) so the client can call it optimistically inside a transition.
 * Dropping a DRAFT onto a day schedules it, which is the whole point of being
 * able to drag from the drafts line onto the grid (or Move to from a post's panel).
 */
export async function rescheduleSocialPostAction(id: string, isoDateTime: string) {
  const { workspace, membership } = await requireRole("EDITOR");
  const when = new Date(isoDateTime);
  if (Number.isNaN(when.getTime())) return { ok: false, message: "That isn't a valid date." };
  // A minute of slack absorbs the round-trip; anything genuinely past is refused
  // because the sweep would fire it immediately, which is never what a drag meant.
  if (when.getTime() < Date.now() - 60_000) return { ok: false, message: "That time has already passed." };

  const post = await db.socialPost.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { id: true, status: true, approval: true },
  });
  if (!post) return { ok: false, message: "Post not found." };
  if (post.status !== "draft" && post.status !== "scheduled") {
    return { ok: false, message: "Only unsent posts can be moved." };
  }
  // Dragging onto the calendar is scheduling — same approval gate as the queue.
  if (post.approval === "pending") return { ok: false, message: "Awaiting approval — it can't be scheduled yet." };
  if (post.approval === "changes") return { ok: false, message: "Changes were requested — edit and resubmit it first." };
  // …and the same rule as the queue for a post nobody reviewed (SOC-02).
  if (post.approval === null && membership.role !== "ADMIN") {
    const { getSetting } = await import("@/lib/settings");
    if ((await getSetting("social:require_approval", workspace.id).catch(() => "")) === "true") {
      return { ok: false, message: "This workspace requires approval before posts go out — submit it for approval first." };
    }
  }
  // …and the networks' own rules: a post they'd certainly reject isn't
  // scheduled to fail later (SOC-14).
  const refusal = await scheduleRefusal(post.id);
  if (refusal) return { ok: false, message: refusal };

  await db.socialPost.update({
    where: { id: post.id },
    // Dropped on a time by hand — no longer a slot the queue placed (SOC-17).
    data: { scheduledAt: when, status: "scheduled", timeChosen: true, ...RELEASED },
  });
  revalidatePath("/social", "layout");
  return { ok: true, message: "Moved." };
}

/**
 * Sent → "Make evergreen" / "Stop recycling" (E-SOC-14): a post that went out
 * becomes an evergreen source, which the recycler clones into a free slot
 * after its cooldown. Only a post that actually posted (fully or partly), and
 * never a recycled clone — clones are never sources, so the cadence can't
 * compound. Recycling itself still waits on the workspace's Evergreen fill.
 */
export async function setEvergreenAction(formData: FormData) {
  const backTo: Flash = listBack(formData);
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const on = String(formData.get("on") ?? "") === "1";
  const post = await db.socialPost.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true, status: true, recycledFromId: true, evergreen: true, recycleEveryDays: true } });
  if (!post) backTo("Not found.");
  if (on && post.recycledFromId) backTo("That post is itself a recycled copy — make its original evergreen instead.");
  if (on && post.status !== "posted" && post.status !== "partial") backTo("Only a post that went out can be recycled.");
  await db.socialPost.update({ where: { id: post.id }, data: { evergreen: on } });
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: on ? "social.evergreen_on" : "social.evergreen_off", entityType: "social_post", entityId: post.id, meta: { from: "sent list" } });
  revalidatePath("/social", "layout");
  if (!on) backTo("It won't be recycled again.", "ok");
  const { getSetting } = await import("@/lib/settings");
  const fill = (await getSetting("social:evergreen_fill", workspace.id).catch(() => "")) === "true";
  backTo(
    fill
      ? `Evergreen: it goes back into a free slot every ${post.recycleEveryDays} days.`
      : `Marked evergreen (every ${post.recycleEveryDays} days) — recycling starts once Evergreen fill is on in Settings → Automation.`,
    "ok",
  );
}

/**
 * Evergreen library → a source's settings (E-SOC-15): how often, until when,
 * at most how many times, and the texts its copies take turns with. Editors.
 * Any evergreen source of this workspace — sent or not yet sent.
 */
export async function saveEvergreenSettingsAction(formData: FormData) {
  const backTo: Flash = listBack(formData);
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const post = await db.socialPost.findFirst({ where: { id, workspaceId: workspace.id, evergreen: true, recycledFromId: null }, select: { id: true, timesRecycled: true } });
  if (!post) backTo("That isn't an evergreen post in this workspace.");
  const every = parseInt(String(formData.get("recycleEveryDays") ?? ""), 10);
  if (!Number.isFinite(every) || every < 1 || every > 365) backTo("Recycle every 1 to 365 days.");
  const untilRaw = String(formData.get("recycleUntil") ?? "").trim();
  let recycleUntil: Date | null = null;
  if (untilRaw) {
    const tz = await getPostingTimeZone(workspace.id);
    // The end of that day in the posting zone: "until 30 Nov" includes the 30th.
    recycleUntil = parseZonedInput(`${untilRaw}T23:59`, tz);
    if (!recycleUntil) backTo("That end date couldn't be read.");
  }
  const maxRaw = String(formData.get("maxRecycles") ?? "").trim();
  const maxRecycles = maxRaw === "" ? null : parseInt(maxRaw, 10);
  if (maxRecycles != null && (!Number.isFinite(maxRecycles) || maxRecycles < 1 || maxRecycles > 1000)) backTo("At most 1 to 1000 times, or leave it empty for no limit.");
  const { variantsFromText } = await import("@/lib/social/evergreen-rules");
  const variants = variantsFromText(String(formData.get("variants") ?? ""));
  await db.socialPost.update({ where: { id: post.id }, data: { recycleEveryDays: every, recycleUntil, maxRecycles, recycleVariants: JSON.stringify(variants) } });
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "social.evergreen_settings", entityType: "social_post", entityId: post.id, meta: { every, until: recycleUntil?.toISOString() ?? null, maxRecycles, variants: variants.length } });
  revalidatePath("/social", "layout");
  const done = maxRecycles != null && post.timesRecycled >= maxRecycles;
  backTo(`Saved — every ${every} days${recycleUntil ? `, until ${untilRaw}` : ""}${maxRecycles != null ? `, at most ${maxRecycles} times` : ""}${variants.length ? `, ${variants.length} variant${variants.length === 1 ? "" : "s"} taking turns with the original` : ""}.${done ? " It has already been recycled that many times, so it won't go out again." : ""}`, "ok");
}
