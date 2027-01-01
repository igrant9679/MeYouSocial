"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { closeArticleLinks } from "@/lib/share-links";
import { keepNotes } from "@/lib/article-notes";
import { runBlogChecks } from "@/lib/blog-checks";
import { advanceIfReadyCore, bodyHash, CLEAR_APPROVAL, clearGateOverrideCore, gatesSatisfied, overrideGateCore, overrideHolds, returnToReviewAfterEdit, stopsPublishing } from "@/lib/blog-gates";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { linkMarkerForClaim, removeMarkerForClaim, webUrl } from "@/lib/blog-autoreview";
import { generateDraftCore } from "@/lib/blog-autopilot";
import { unwrapBlockParagraphs } from "@/lib/richtext";
import { stripExecutableHtml } from "@/lib/html-safety";
import { jobs } from "@/lib/jobs";
import { readMotifWeights, serializeMotifs } from "@/lib/motifs";
import { loadAssetGate } from "@/lib/blog-images";
import { loadEditorialContext } from "@/lib/blog-slop";
import { inboxReturn } from "@/lib/inbox-queue";
import { articleReturn, cantOverrideLine, openFromAddress } from "@/lib/articles-view";
import { notify } from "@/lib/notify";
import { autoTaskForAssets, autoTaskForReview } from "@/lib/auto-tasks";
import { cleanTitle } from "@/lib/list-marker";
import { noAnswerSays, PAUSED_SAYS, pressSays } from "@/lib/press-says";
import { daySet } from "@/lib/web-handoff";
import { handArticle } from "@/lib/web-handoff-data";
import { modelChoiceProblem } from "@/lib/llm";
import { formatInZone, getPostingTimeZone, parseZonedInput } from "@/lib/social/slots";

/**
 * Blog module (ported from Spark's article pipeline — slice 1).
 * Spark guardrails carried over: the AI never invents metrics/quotes; drafts
 * flag unverifiable claims with [NEEDS SOURCE]; publish requires walking the
 * review chain (drafting → draft_review → final_approval → published) — no
 * skipping straight to published.
 */

const STATUS_FLOW = ["drafting", "draft_review", "final_approval", "published"] as const;
type BlogStatus = (typeof STATUS_FLOW)[number];

function isStatus(s: string): s is BlogStatus {
  return (STATUS_FLOW as readonly string[]).includes(s);
}

/** The body as Save and autosave store it — see autosaveBlogBodyAction. */
function normaliseBody(body: string | null): string | null {
  return body ? stripExecutableHtml(unwrapBlockParagraphs(body)) || null : null;
}

export async function createBlogPostAction(formData: FormData) {
  const title = cleanTitle(String(formData.get("title") ?? ""), 300);
  if (!title) return;
  const { user, workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.create({
    data: {
      workspaceId: workspace.id,
      title,
      audience: String(formData.get("audience") ?? "").trim() || null,
      focusKeyword: String(formData.get("focusKeyword") ?? "").trim() || null,
      createdById: user.id,
    },
  });
  revalidatePath("/blog");
  // What they gave to write it from (lib/article-notes.ts). Notes that can't be kept don't cost them the article: the page says why.
  const typed = String(formData.get("notes") ?? "");
  if (typed.trim()) {
    const kept = await keepNotes(workspace.id, post.id, typed, user.id);
    if (!kept.ok) pressSays(`/blog/${post.id}`, "err", `The article is made, without the notes. ${kept.why}`);
  }
  if (formData.get("do") === "write") return draftNow(workspace.id, user.id, post.id);
  redirect(`/blog/${post.id}`);
}

/** The notes an article is written from: keep them, and write the draft from them when that button was pressed. */
export async function articleNotesAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const typed = String(formData.get("notes") ?? ""), at = `/blog/${encodeURIComponent(id)}`;
  // ⚠ Before anything is kept: an emptied box would take the saved notes away on the way to this refusal.
  if (formData.get("do") === "write" && !typed.trim()) pressSays(at, "err", "The box is empty, so there was nothing to write from. Put your notes in it, or press Generate draft to write without new ones.");
  const kept = await keepNotes(workspace.id, id, typed, user.id);
  if (!kept.ok) pressSays(at, "err", kept.why);
  revalidatePath(`/blog/${id}`);
  if (formData.get("do") === "write") {
    return draftNow(workspace.id, user.id, id);
  }
  const asking = kept.notes ? await db.blogFinding.count({ where: { workspaceId: workspace.id, postId: id, kind: "knowledge", status: "open" } }) : 0;
  pressSays(at, "ok", asking ? "The notes are saved. For the open questions, press Look in our pages and documents under Improve it: the notes are read first." : kept.notes ? "The notes are saved. The next draft is written from them." : "This article has no notes now.");
}

export async function updateBlogPostAction(formData: FormData) {
  // The group that was open when Save was pressed stays open (the article's page, 2026-12-09; lib/articles-view).
  const keepOpen = openFromAddress({ open: String(formData.get("open") ?? "") });
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post) return;

  const num = (v: FormDataEntryValue | null) => {
    const n = parseInt(String(v ?? ""), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const str = (v: FormDataEntryValue | null) => String(v ?? "").trim() || null;

  // Same normalisation as autosave — see autosaveBlogBodyAction.
  const rawBody = str(formData.get("body"));
  const newBody = rawBody ? stripExecutableHtml(unwrapBlockParagraphs(rawBody)) : null;
  const pick = (k: string, allowed: string[]) => {
    const v = str(formData.get(k));
    return v && allowed.includes(v) ? v : null;
  };
  const csvJson = (v: FormDataEntryValue | null) =>
    JSON.stringify(
      String(v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20),
    );
  const tierRaw = parseInt(String(formData.get("contentTier") ?? ""), 10);
  const tier = Number.isFinite(tierRaw) && tierRaw >= 1 && tierRaw <= 4 ? tierRaw : null;
  const secondaryRaw = str(formData.get("secondaryKeywords"));
  const secondary = secondaryRaw
    ? JSON.stringify(secondaryRaw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 8))
    : "[]";
  // Optional workspace Topic — validated so a stale or foreign id can't attach.
  const topicRaw = str(formData.get("topicId"));
  const topicId = topicRaw
    ? (await db.topic.findFirst({ where: { id: topicRaw, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  // The last line of defence for an article title: whatever route it took
  // to get here, list furniture never reaches a reader (audit A3).
  const title = cleanTitle(String(formData.get("title") ?? ""), 300) || post.title;
  const slug = str(formData.get("slug"));
  const metaTitle = str(formData.get("metaTitle"));
  const metaDescription = str(formData.get("metaDescription"));
  // What a reader would see change — an approved article goes back to review.
  // The stored body is compared normalised the same way, so saving an
  // untouched AI draft (stored before normalising) isn't mistaken for an edit.
  // The editor sends the hash of the body it loaded; a different stored body
  // means someone else wrote it meanwhile, and this save must not undo that.
  const base = String(formData.get("baseHash") ?? "");
  const bodyConflict = Boolean(base) && base !== bodyHash(post.body) && newBody !== normaliseBody(post.body);
  // Only a model that can write here (audit SET-01). A refused one keeps the
  // stored choice and the rest of the save goes through.
  const modelProblem = await modelChoiceProblem(str(formData.get("model")), workspace.id, post.model);
  const wordsChanged = (!bodyConflict && newBody !== normaliseBody(post.body)) || title !== post.title || slug !== post.slug ||
    metaTitle !== post.metaTitle || metaDescription !== post.metaDescription;
  await db.blogPost.update({
    where: { id: post.id },
    data: {
      title,
      slug,
      metaTitle,
      metaDescription,
      focusKeyword: str(formData.get("focusKeyword")),
      audience: str(formData.get("audience")),
      wordCountTarget: num(formData.get("wordCountTarget")),
      // FR-2: the motif blend replaces the old 4-option tone select.
      motifs: serializeMotifs(readMotifWeights(formData)),
      contentTier: tier,
      topicId,
      smeProfileId: str(formData.get("smeProfileId")), // blank = auto-match by topic
      readingLevel: pick("readingLevel", ["simple", "standard", "advanced"]),
      templateKey: str(formData.get("templateKey")),
      model: modelProblem ? post.model : str(formData.get("model")),
      secondaryKeywords: secondary,
      // FR-7 publish fidelity
      canonicalUrl: str(formData.get("canonicalUrl")),
      ogTitle: str(formData.get("ogTitle")),
      ogDescription: str(formData.get("ogDescription")),
      categories: csvJson(formData.get("categories")),
      tags: csvJson(formData.get("tags")),
      // The text only if it is still the one the editor opened (ART-03).
      ...(bodyConflict ? {} : { body: newBody }),
    },
  });
  if (bodyConflict) {
    // The newer text stays; theirs is kept where they can get it back.
    await snapshotVersion(post.id, CONFLICT_LABEL, newBody, user.id);
  } else if (newBody !== post.body) {
    await snapshotVersion(post.id, "saved", newBody, user.id);
  }
  const moved = wordsChanged ? await returnToReviewAfterEdit(workspace.id, post.id, "edit", user.id) : null;
  revalidatePath(`/blog/${post.id}`);
  revalidatePath("/blog");
  const savedAt = `/blog/${post.id}?${keepOpen ? `open=${keepOpen}&` : ""}`;
  if (bodyConflict) {
    redirect(`${savedAt}flashErr=${encodeURIComponent(`The article's text changed elsewhere while you were editing (the engine, Verify, or another tab). The newer text was kept; yours is under Versions as “your edit, kept”. Your other fields were saved.${modelProblem ? ` The model wasn't changed: ${modelProblem}` : ""}`)}`);
  }
  if (modelProblem) redirect(`${savedAt}flashErr=${encodeURIComponent(`Your other changes were saved; the model wasn't changed. ${modelProblem}`)}`);
  // Said, not silent (tracker #30): Save used to refresh the page and nothing else.
  // …and only what happened: an article still being drafted doesn't "go back", and a day that went with the approval is named.
  const tzOf = moved === "review" && post.scheduledAt ? await getPostingTimeZone(workspace.id) : null;
  const then = moved === "review" ? ` The wording changed, so it goes back through review.${tzOf ? ` That took off its day, ${formatInZone(post.scheduledAt!, tzOf)}: once it is approved, Going out offers it again.` : ""}`
    : moved === "refresh" ? " The wording changed, so this is a new version: the live page stays as it is until this one passes review and is published." : "";
  redirect(`${savedAt}flash=${encodeURIComponent(`${newBody !== post.body ? "Saved — the text is kept as a version under Versions." : "Saved."}${then}`)}`);
}

/** Move a post one step forward/backward along the review chain. */
export async function advanceBlogStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const dir = String(formData.get("dir")) === "back" ? -1 : 1;
  // Final approval → published is an approval act: ADMIN. Everything else: EDITOR.
  const { user, workspace, membership } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post || !isStatus(post.status)) return;

  const idx = STATUS_FLOW.indexOf(post.status);
  const next = STATUS_FLOW[idx + dir];
  if (!next) return;
  if (next === "published" && membership.role !== "ADMIN") pressSays(inboxReturn(formData.get("back")) ?? `/blog/${post.id}`, "err", "Only an admin can publish an article."); // human gate
  if (dir > 0 && (next === "final_approval" || next === "published")) {
    // Spark gate: checks must pass and citations must be verified to advance
    // into approval/publish. Server-enforced — the UI banner is advisory only.
    if (next === "published") {
      const { readArticleNow } = await import("@/lib/article-brand-read");
      if ((await readArticleNow(workspace.id, post.id)) === "read") post.brandCheck = (await db.blogPost.findUnique({ where: { id: post.id }, select: { brandCheck: true } }))?.brandCheck ?? null;
    }
    const unverified = await db.blogCitation.count({ where: { postId: post.id, verified: false } });
    const [assets, editorial] = await Promise.all([
      loadAssetGate(workspace.id, post.id),
      loadEditorialContext(workspace.id, post),
    ]);
    const checks = runBlogChecks(post, unverified, assets, editorial);
    // Publishing is held by what an override can't cover too (a marker in the
    // text): say it here, not "WordPress publish failed, check the connection".
    const stops = next === "published" ? stopsPublishing(post, checks) : [];
    if (stops.length) {
      redirect(`/blog/${post.id}?flashErr=${encodeURIComponent(
        `Not published. ${overrideHolds(post) ? cantOverrideLine(stops) : `It no longer passes: ${stops.map((c) => c.label).join("; ")}.`}`.slice(0, 300),
      )}`);
    }
    // An admin's "Advance anyway" override counts as passing (lib/blog-gates.ts).
    if (!gatesSatisfied(post, checks)) {
      // From the Inbox's queue (lib/inbox-queue.ts `inboxReturn`) the refusal is said, not silent.
      const held = inboxReturn(formData.get("back"), "err", "It no longer passes every required check, so it stayed where it was.");
      if (held) redirect(held);
      const failing = checks.filter((c) => c.required && !c.pass).map((c) => c.label);
      pressSays(`/blog/${post.id}`, "err", `It stayed where it was: ${failing.length === 1 ? "one required check doesn't pass" : `${failing.length} required checks don't pass`} (${failing.join("; ")}).`);
    }
  }

  // ⚠ With a WordPress connection, "publish" must MEAN publish. This action
  // used to flip the status and stop — the app said "published" while the
  // site got nothing (found by the user on the first real publish,
  // 2026-08-12). The bare status flip remains ONLY for installs with no WP
  // connection, where publishing genuinely happens elsewhere (HTML export).
  if (next === "published" && dir > 0) {
    const conn = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id } });
    // ⚠ No website: this flipped the article to published with no URL, told
    // everyone it "was published", and social posts followed with no link
    // (ART-12, live on CF). Publishing without WordPress is a person's act with
    // a live link: Download HTML, then Mark as published.
    if (!conn) {
      redirect(
        `/blog/${post.id}?flashErr=${encodeURIComponent(
          "No website is connected, so the app can't publish this itself. Download the HTML, add it to your site, then use Mark as published with its live link.",
        )}`,
      );
    }
    // A refresh of an article published by hand: it lives at its own link, so
    // publishing it to WordPress would make a second article (publishCore
    // refuses it too). It goes out the way it did.
    if (post.refreshStartedAt && !post.wpPostId) {
      redirect(
        `/blog/${post.id}?flashErr=${encodeURIComponent(
          `This article was published by hand${post.publishedUrl ? ` at ${post.publishedUrl}` : ""}, so its revision goes out the same way: Download the HTML, replace the page there, then Mark as published.`.slice(0, 300),
        )}`,
      );
    }
    // A WordPress draft hand-off: publish it THERE, and only call it published
    // once the site says it's live (ART-10).
    if (post.wpPostId && !post.refreshStartedAt) {
      const { publishWordPressDraftCore } = await import("@/lib/blog-autopilot");
      const r = await publishWordPressDraftCore(workspace.id, post.id);
      redirect(
        r.ok
          ? `/blog/${post.id}?flash=${encodeURIComponent(`Published on WordPress: ${r.link || "link pending"}`)}`
          : `/blog/${post.id}?flashErr=${encodeURIComponent(`Not published: ${r.reason}`.slice(0, 300))}`,
      );
    }
  }
  // A new article, or a refresh of a live one (publishCore updates it in place).
  if (next === "published" && dir > 0 && (!post.wpPostId || post.refreshStartedAt)) {
    const conn = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id } });
    if (conn) {
      const { publishCore } = await import("@/lib/blog-autopilot");
      let failure: string | null = null;
      let ok = false;
      try {
        ok = await publishCore(workspace.id, post.id);
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
      if (!ok) {
        // Status unchanged — the state stays true. Name the failure.
        redirect(
          `/blog/${post.id}?flashErr=${encodeURIComponent(
            `WordPress publish failed — the post was NOT marked published. ${failure ?? "Check the connection on Articles → Website."}`.slice(0, 300),
          )}`,
        );
      }
      // publishCore set status/publishedUrl/wpPostId (or left it at final
      // approval for a draft handoff) and wrote its own audit.
      const after = await db.blogPost.findUnique({ where: { id: post.id }, select: { status: true, publishedUrl: true } });
      redirect(
        `/blog/${post.id}?flash=${encodeURIComponent(
          after?.status === "published"
            ? `Published to WordPress: ${after.publishedUrl ?? "link pending"}`
            : "Handed off as a WordPress draft — publish it on the site when ready.",
        )}`,
      );
    }
  }

  await db.blogPost.update({
    where: { id: post.id },
    data: {
      status: next,
      publishedAt: next === "published" ? new Date() : null,
      // Back out of final approval: the publish date and any override were
      // part of approving it, so they go too (audit ART-21). Otherwise a date
      // set before Back published the article on the first sweep after it
      // was approved again.
      ...(dir < 0 && post.status === "final_approval" ? CLEAR_APPROVAL : {}),
    },
  });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: next === "published" ? "blog.published" : `blog.status_${next}`,
    entityType: "blog_post",
    entityId: post.id,
  });
  // Production auto-tasks: pipeline events become work items (rules on the
  // Tasks page). Review task when a draft parks at review; asset task when a
  // post reaches approval still missing its images.
  if (dir > 0 && next === "draft_review") {
    await autoTaskForReview(workspace.id, post);
  }
  if (dir > 0 && next === "final_approval") {
    const images = await db.blogImage.findMany({ where: { postId: post.id }, select: { role: true, status: true } });
    const ok = (role: string) => images.some((i) => i.role === role && i.status === "approved");
    if (!ok("featured") || !ok("og")) await autoTaskForAssets(workspace.id, post);
  }

  // FR-16: tell whoever has to act next. Never the person who just acted.
  if (next === "final_approval") {
    await notify({
      workspaceId: workspace.id,
      kind: "approval_needed",
      title: `"${post.title}" is waiting for final approval`,
      body: "Gates passed. Publishing is an admin act.",
      path: `/blog/${post.id}`,
      entityType: "blog_post",
      entityId: post.id,
      excludeUserId: user.id,
    });
  } else if (next === "draft_review" && dir > 0) {
    await notify({
      workspaceId: workspace.id,
      kind: "approval_needed",
      title: `"${post.title}" is ready for draft review`,
      path: `/blog/${post.id}`,
      entityType: "blog_post",
      entityId: post.id,
      userIds: post.reviewerId ? [post.reviewerId] : undefined,
      excludeUserId: user.id,
    });
  } else if (next === "published") {
    const { tellArticlePublished } = await import("@/lib/outgoing/send");
    await tellArticlePublished(workspace.id, post.id, false);
    await notify({
      workspaceId: workspace.id,
      kind: "published",
      title: `"${post.title}" was published`,
      path: `/blog/${post.id}`,
      entityType: "blog_post",
      entityId: post.id,
      excludeUserId: user.id,
    });
  }
  revalidatePath(`/blog/${post.id}`);
  revalidatePath("/blog");
  // "Move to final approval" pressed in the Inbox's queue comes back to the queue.
  if (dir > 0 && next === "final_approval") {
    const back = inboxReturn(formData.get("back"), "ok", "Moved to final approval.");
    if (back) redirect(back);
  }
}

export async function deleteBlogPostAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("ADMIN");
  await db.blogPost.deleteMany({ where: { id, workspaceId: workspace.id } });
  await closeArticleLinks(workspace.id, [id]);
  revalidatePath("/blog");
  redirect("/blog");
}

/**
 * AI draft: grounded in the workspace's active channel voice/audience when one
 * exists, plus the post's own audience/keyword targets. Truthfulness rules from
 * Spark ride in the system prompt.
 */
export async function generateBlogDraftAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  await draftNow(workspace.id, user.id, String(formData.get("id")));
}

/** Write the draft a person pressed for, and say on its page how it went. Ends in a redirect. */
async function draftNow(workspaceId: string, userId: string, id: string): Promise<void> {
  const workspace = { id: workspaceId }, user = { id: userId };
  const post = await db.blogPost.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { notes: { select: { postId: true } }, id: true, status: true, body: true, wpPostId: true, publishedUrl: true, scheduledAt: true, protectedFromRewrite: true },
  });
  if (!post) return;
  // ⚠ Regenerating an approved or live article used to rewrite it in place
  // (audit ART-21): a final-approval body changed under its approval and
  // published on the next sweep; a published one drifted from its live page.
  // Now the article is taken out of its approved state FIRST — before the
  // writer runs, so no sweep can publish a half-made body — and put back
  // exactly as it was if the writer doesn't answer.
  //   · final approval → back through review (the publish date and any
  //     override don't survive it);
  //   · live on WordPress → a refresh: the writer revises the live text and
  //     its publish updates the same post in place;
  //   · published by hand at a recorded link → a refresh too: it goes out
  //     the way it did (Download HTML, Mark as published at that link);
  //   · marked published with no link → refused: no page is known to update.
  // Before anything moves: with no AI key of its own a member's workspace can't rewrite it (lib/own-key.ts).
  const { ownKeyStop } = await import("@/lib/own-key");
  const noKey = await ownKeyStop(workspace.id);
  if (noKey) redirect(`/blog/${id}?flashErr=${encodeURIComponent(noKey)}`);
  if (await isGloballyPaused(workspace.id)) pressSays(`/blog/${id}`, "err", PAUSED_SAYS);
  if (post.protectedFromRewrite) pressSays(`/blog/${id}`, "err", "This article is protected from rewrites, so no draft was written. Turn the protection off first.");
  const restore: { status: string; scheduledAt?: Date | null; refreshStartedAt?: null } | null =
    post.status === "final_approval" ? { status: "final_approval", scheduledAt: post.scheduledAt }
      : post.status === "published" ? { status: "published", refreshStartedAt: null }
        : null;
  if (post.status === "published" && post.wpPostId == null && !post.publishedUrl) {
    redirect(`/blog/${id}?flashErr=${encodeURIComponent("This article was marked published without its live link, so a regenerated draft couldn't replace the live page. Edit it by hand here and on your site, or start a new article.")}`);
  }
  if (restore) {
    const moved = await db.blogPost.updateMany({
      where: { id, workspaceId: workspace.id, status: post.status },
      data: post.status === "published" ? { status: "drafting", refreshStartedAt: new Date() } : { status: "drafting", scheduledAt: null },
    });
    // It changed state just now — leave it to whoever moved it.
    if (!moved.count) pressSays(`/blog/${id}`, "err", "The article changed state a moment ago, so no draft was written. Look at it again first.");
  }
  // Guardrails (global pause, protect-from-rewrite), grounding, and citation
  // extraction live in the core — shared with the autopilot scheduler.
  const ok = await generateDraftCore(workspace.id, id, post.status === "published" ? { refreshOf: post.body, actorId: user.id } : { actorId: user.id });
  if (!ok) {
    if (restore) await db.blogPost.updateMany({ where: { id, workspaceId: workspace.id, status: "drafting" }, data: restore });
    revalidatePath(`/blog/${id}`);
    pressSays(`/blog/${id}`, "err", await noAnswerSays(workspace.id, `No draft was written${post.body ? ", and the article is as it was" : ""}.`));
  }
  if (restore) {
    // The new body isn't the one any override was given for; drop it outright.
    await db.blogPost.update({ where: { id }, data: { gateOverrideAt: null, gateOverrideById: null, gateOverrideReason: null, gateOverrideHash: null } });
    await writeAudit({
      workspaceId: workspace.id, actorId: user.id, entityType: "blog_post", entityId: id,
      action: post.status === "published" ? "blog.refresh_started" : "blog.returned_to_review",
      meta: { via: "regenerate" },
    });
  }
  // …and so is finishing: park at review (only from `drafting`), images, SEO
  // meta. In a job so the editor's button returns as soon as the prose exists.
  await jobs.enqueue("blog.finishdraft", { workspaceId: workspace.id, postId: id }, { refId: id, workspaceId: workspace.id });
  revalidatePath(`/blog/${id}`);
  pressSays(`/blog/${id}`, "ok", `The draft is written${post.notes ? " from your notes" : ""}. Its pictures and search texts follow by themselves in a few minutes.`);
}

/** An admin takes back their "Advance anyway" (ART-09). */
export async function clearGateOverrideAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { workspace, user } = await requireRole("ADMIN");
  const r = await clearGateOverrideCore(workspace.id, id, user.id);
  revalidatePath(`/blog/${id}`);
  revalidatePath("/inbox");
  revalidatePath("/publish");
  redirect(`/blog/${id}?open=review&flash=${encodeURIComponent(
    !r.cleared ? "There was no override to clear."
      : r.backToReview ? "Override cleared — the article is back at review until its checks pass."
        : "Override cleared — the checks decide from here.",
  )}`);
}

/** Debounced autosave from the editor — body only, no version churn. */
export async function autosaveBlogBodyAction(formData: FormData) {
  const id = String(formData.get("id"));
  // ⚠ Normalised on the way in. Chrome's list command returns
  // `<p><ul><li>…</li></ul></p>` — invalid HTML that every reader re-parses
  // differently, and this body is what publishCore sends to WordPress. Proven
  // by clicking the toolbar on production and reading the row back.
  // ⚠ And stripped of anything executable: this body is rendered back into
  // the editor as HTML, so an <img onerror=…> saved here ran as whoever opened
  // the article next (an admin, or the platform operator). lib/html-safety.ts.
  const body = stripExecutableHtml(unwrapBlockParagraphs(String(formData.get("body") ?? "")));
  const base = String(formData.get("baseHash") ?? "");
  const { workspace, user } = await requireRole("EDITOR");
  const before = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id }, select: { body: true } });
  if (!before) return { ok: false as const, reason: "gone" as const };
  // ⚠ The body the editor started from must still be the stored one (ART-03).
  // Auto-review links, applied findings and Inbox Verify rewrite the body
  // while a tab is open; the tab's next autosave used to put the old text
  // back — [NEEDS SOURCE] marker and all. Now it's refused, the person's text
  // is kept as a version, and the editor says so. The swap is conditional on
  // the body too, so two writers can't both pass the check.
  const current = bodyHash(before.body);
  if (base && base !== current) {
    const kept = await db.blogPostVersion.findFirst({ where: { postId: id, label: CONFLICT_LABEL, body }, select: { id: true } });
    if (!kept) await snapshotVersion(id, CONFLICT_LABEL, body || null, user.id);
    return { ok: false as const, reason: "conflict" as const, hash: current };
  }
  const saved = await db.blogPost.updateMany({
    where: { id, workspaceId: workspace.id, body: before.body },
    data: { body: body || null },
  });
  if (saved.count !== 1) return { ok: false as const, reason: "conflict" as const, hash: bodyHash((await db.blogPost.findUnique({ where: { id }, select: { body: true } }))?.body) };
  // Typing into an approved or live article is an edit like any other (ART-21).
  if ((body || null) !== normaliseBody(before.body)) await returnToReviewAfterEdit(workspace.id, id, "edit", user.id);
  return { ok: true as const, hash: bodyHash(body || null) };
}

/** The version label for an edit that met a newer body (ART-03). */
const CONFLICT_LABEL = "your edit, kept — the article changed elsewhere";

/** Keep the last 20 versions per post. */
async function snapshotVersion(postId: string, label: string, body: string | null, actorId: string | null) {
  const { snapshotBlogVersion } = await import("@/lib/blog-versions");
  await snapshotBlogVersion(postId, label, body, actorId);
}

export async function restoreBlogVersionAction(formData: FormData) {
  const versionId = String(formData.get("versionId"));
  const { workspace, user } = await requireRole("EDITOR");
  const version = await db.blogPostVersion.findFirst({
    where: { id: versionId, post: { workspaceId: workspace.id } },
    include: { post: { select: { id: true, body: true } } },
  });
  // From the compare page (E-ART-03) the answer comes back there, in words.
  const fromCompare = formData.get("back") === "versions";
  if (!version) {
    if (fromCompare) redirect(`/blog?err=${encodeURIComponent("That version isn't in this workspace any more.")}`);
    return;
  }
  await snapshotVersion(version.post.id, "before restore", version.post.body, user.id);
  await db.blogPost.update({ where: { id: version.post.id }, data: { body: version.body } });
  if (version.body !== version.post.body) await returnToReviewAfterEdit(workspace.id, version.post.id, "version restore", user.id);
  revalidatePath(`/blog/${version.post.id}`);
  revalidatePath(`/blog/${version.post.id}/versions`);
  if (fromCompare) redirect(`/blog/${version.post.id}/versions?ok=${encodeURIComponent(`Restored “${version.label}”. The text it replaced is kept as “before restore” — compared below.`)}`);
}

/**
 * Schedule (or unschedule) publishing. ADMIN act at final_approval — setting a
 * time is the human approval that lets the autopilot publish when it's due,
 * even in assisted mode. Gates still re-verify at the moment of publish.
 */
export async function scheduleBlogPostAction(formData: FormData) {
  const id = String(formData.get("id"));
  const when = String(formData.get("scheduledAt") ?? "").trim();
  const { user, workspace } = await requireRole("ADMIN");
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post) redirect("/publish");
  const back = `/blog/${post.id}?open=going#group-going`;
  if (post.status !== "final_approval") pressSays(back, "err", "Only an article at final approval can have a day: setting it is the approval to publish.");

  // Wall clock in the posting timezone: read as server UTC, 09:00 New York
  // published at 05:00 while the editor still showed 09:00 (ART-04).
  const tz = await getPostingTimeZone(workspace.id);
  const date = when ? parseZonedInput(when, tz) : null;
  if (when && !date) pressSays(back, "err", "That time couldn't be read. Pick a day and a time.");
  const hand = await handArticle(workspace.id, post);
  if (hand && date && date <= new Date()) pressSays(back, "err", `${formatInZone(date, tz)} has already passed. Pick a day ahead.`);
  await db.blogPost.update({ where: { id: post.id }, data: { scheduledAt: date } });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: date ? "blog.scheduled" : "blog.unscheduled",
    entityType: "blog_post",
    entityId: post.id,
    meta: date ? { scheduledAt: date.toISOString() } : {},
  });
  if (date) {
    await notify({
      workspaceId: workspace.id,
      kind: "scheduled",
      title: `"${post.title}" is scheduled for ${formatInZone(date, tz)} ${tz}`,
      body: daySet(hand),
      path: `/blog/${post.id}`,
      entityType: "blog_post",
      entityId: post.id,
      excludeUserId: user.id,
    });
  }
  revalidatePath(`/blog/${post.id}`);
  pressSays(back, "ok", date ? `Set for ${formatInZone(date, tz)} ${tz}. ${daySet(hand)}` : "Its day was taken off.");
}

// ---- Citations ---------------------------------------------------------------

export async function addCitationAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const claim = String(formData.get("claim") ?? "").trim();
  if (!claim) return;
  const { workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id } });
  if (!post) return;
  await db.blogCitation.create({ data: { postId, claim, sourceUrl: String(formData.get("sourceUrl") ?? "").trim() || null } });
  revalidatePath(`/blog/${postId}`);
}

/** Find a source: search the web for one claim and show what each page says about it. Chooses nothing. */
export async function findSourceAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const { findSourceForClaim } = await import("@/lib/find-source-run");
  const found = await findSourceForClaim(workspace.id, String(formData.get("id") ?? ""), user.id);
  if (found) revalidatePath(`/blog/${found.postId}`);
  revalidatePath("/inbox");
  // The result is drawn under the claim, so the Inbox only has to stay on it; a claim that is gone says so.
  const back = found ? inboxReturn(formData.get("back")) : inboxReturn(formData.get("back"), "err", "That claim isn't here any more: someone sourced or dropped it.");
  if (back) redirect(back);
}

export async function verifyCitationAction(formData: FormData) {
  const id = String(formData.get("id"));
  const sourceUrl = String(formData.get("sourceUrl") ?? "").trim();
  const { workspace, user } = await requireRole("EDITOR");
  const cit = await db.blogCitation.findFirst({
    where: { id, post: { workspaceId: workspace.id } },
  });
  if (!cit) return;
  // Verification requires a source URL — a claim can't be "verified" against nothing.
  // It is written into the article as a link, so only a web address is taken.
  const url = webUrl(sourceUrl || cit.sourceUrl || "");
  if (!url) {
    // From the Inbox's queue (lib/inbox-queue.ts `inboxReturn`) the refusal is said, not silent.
    const refused = inboxReturn(formData.get("back"), "err", "That is not a web address, so nothing was verified. Paste a link that starts with https://.");
    if (refused) redirect(refused);
    return;
  }
  await db.blogCitation.update({
    where: { id },
    data: { verified: true, sourceUrl: url },
  });
  // The marker becomes the link, as when auto-review sources a claim — the
  // required check counts markers, so a verified row alone held the article.
  const markerLinked = await linkMarkerForClaim(cit.postId, cit.claim, url);
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "blog.citation_verified",
    entityType: "blog_post",
    entityId: cit.postId,
    meta: { citationId: id, sourceUrl: url, via: "inbox", markerLinked },
  });
  // Verifying the claim that held the article moves it now, not next sweep.
  await advanceIfReadyCore(workspace.id, cit.postId, "verified a claim");
  revalidatePath(`/blog/${cit.postId}`);
  revalidatePath("/inbox");
  revalidatePath("/inbox");
  revalidatePath("/publish");
  const back = inboxReturn(formData.get("back"), "ok", markerLinked
    ? "Source attached. The sentence links to it in the article now."
    : "Source attached to the claim. Its sentence wasn't found in the article's text, so nothing there changed.");
  if (back) redirect(back);
}

/**
 * "Advance anyway" — an admin overrides the required checks on a held
 * article. Recorded on the post and in the audit log with the reason; the
 * article moves to final approval now, and the override carries through the
 * sweep's advance and publishing (lib/blog-gates.ts).
 */
export async function overrideGateAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const { workspace, user } = await requireRole("ADMIN");
  const result = await overrideGateCore(workspace.id, id, user.id, reason);
  if (!result) return;
  revalidatePath(`/blog/${id}`);
  revalidatePath("/inbox");
  revalidatePath("/inbox");
  revalidatePath("/publish");
  // …and what it can't cover is said now, not found out on the publish day.
  const what = `${result.failing.length ? ` Overrode: ${result.failing.join("; ")}.` : ""}${result.left.length ? ` It still won't publish. ${cantOverrideLine(result.left)}` : ""}`;
  const said = result.moved ? `Advanced to final approval on your say-so — recorded with your name.${what}` : result.final ? `Override recorded with your name.${result.left.length ? "" : " The article can go out now."}${what}` : `Override recorded, but the article is not at review, so nothing moved.${what}`;
  // The queue's own address when the form came from it (the next item, lib/inbox-queue.ts); the article's own page
  // when it came from the held notice there (lib/articles-view `articleReturn`, 2026-12-09); the Inbox otherwise.
  const fromInbox = inboxReturn(formData.get("back"), "ok", said);
  if (fromInbox) redirect(fromInbox);
  const fromArticle = articleReturn(formData.get("back"), id);
  if (fromArticle) redirect(`${fromArticle}${fromArticle.includes("?") ? "&" : "?"}flash=${encodeURIComponent(said)}`);
  redirect(`/inbox?flash=${encodeURIComponent(said)}`);
}

export async function deleteCitationAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const cit = await db.blogCitation.findFirst({ where: { id, post: { workspaceId: workspace.id } } });
  if (!cit) return;
  await db.blogCitation.delete({ where: { id } });
  // The marker is what the required check counts, and auto-review mints a
  // fresh row for any marker without one — so dropping the record alone
  // brought the claim straight back on the next sweep. Drop the marker too.
  const markerRemoved = await removeMarkerForClaim(cit.postId, cit.claim);
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "blog.citation_dropped",
    entityType: "blog_post",
    entityId: cit.postId,
    meta: { citationId: id, claim: cit.claim.slice(0, 200), fineClaims: [cit.claim.slice(-240)], markerRemoved },
  });
  // Dropping the claim that held the article moves it now, not next sweep.
  await advanceIfReadyCore(workspace.id, cit.postId, "dropped a claim");
  revalidatePath(`/blog/${cit.postId}`);
  revalidatePath("/inbox");
  revalidatePath("/inbox");
  revalidatePath("/publish");
  const back = inboxReturn(formData.get("back"), "ok", markerRemoved
    ? "Claim dropped: its marker and its record are gone. The sentence itself still stands in the article."
    : "Claim dropped. The sentence still stands in the article, as it was.");
  if (back) redirect(back);
}
