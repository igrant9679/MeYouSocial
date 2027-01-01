import { db } from "@/lib/db";
import { OWN } from "@/lib/social/account-shares";
import { nothingToAnswer, replyFrom, replySystem, toCheck, TURNS, askedNow, type ReplyAsk, type ReplyKind, type Turn } from "@/lib/social/reply-draft";
import { sameComment } from "@/lib/zernio/v2-shapes";
import { cachedInboxList } from "@/lib/zernio/inbox-cache";
import { listCommentablePosts, listInboxComments, listInboxMessages, listInboxReviews, type InboxCommentablePost, type InboxReview } from "@/lib/zernio/inbox";

/** Read the thread, and what the company wrote down, for "Write a reply" (lib/social/reply-draft.ts). It writes and sends nothing. */

/** ⚠ The browser says which thread, never what stands in it: the thread is read here, from the network. */
export type ReplyInput = { kind: ReplyKind; id: string; accountId: string; commentId?: string; typed?: string; guidance?: string };
export type ReplyDraft = { ok: true; text: string; missing: string[]; check: string[] } | { ok: false; error: string };

const GONE = "That isn't in what the network sent. Press Refresh now at the top of Engage, then try again.";

async function threadOf(workspaceId: string, i: ReplyInput): Promise<Pick<ReplyAsk, "thread" | "post" | "rating"> | null> {
  if (i.kind === "dm") {
    const rows = await listInboxMessages({ workspaceId, conversationId: i.id, accountId: i.accountId, limit: 40 });
    return { thread: rows.filter((m) => !m.isDeleted).map((m) => ({ us: m.direction === "outgoing", who: m.senderName, text: m.message })) };
  }
  if (i.kind === "comment") {
    const [comments, posts] = await Promise.all([
      listInboxComments({ workspaceId, postId: i.id, accountId: i.accountId }),
      cachedInboxList<InboxCommentablePost>({ workspaceId, list: "posts", load: () => listCommentablePosts({ workspaceId, limit: 100 }) }).catch(() => null),
    ]);
    const c = comments.find((x) => i.commentId && sameComment(x.id, i.commentId));
    if (!c) return null;
    const thread: Turn[] = [{ us: false, who: c.authorName, text: c.message }, ...c.replies.map((r) => ({ us: r.authorIsOwner, who: r.authorName, text: r.message }))];
    return { thread, post: posts?.rows.find((p) => p.id === i.id)?.content ?? null };
  }
  const reviews = await cachedInboxList<InboxReview>({
    workspaceId, list: "reviews",
    load: async () => listInboxReviews({ workspaceId, profileId: (await db.workspace.findUnique({ where: { id: workspaceId }, select: { zernioProfileId: true } }))?.zernioProfileId, limit: 25 }),
  });
  const r = reviews.rows.find((x) => x.id === i.id);
  return r ? { thread: [{ us: false, who: r.reviewerName, text: r.text }], rating: r.rating } : null;
}

export async function draftReply(workspaceId: string, i: ReplyInput): Promise<ReplyDraft> {
  const no = (error: string): ReplyDraft => ({ ok: false, error });
  // ⚠ The tenancy guard: one Zernio key can see several companies' accounts.
  const account = await db.zernioAccount.findFirst({ where: { workspaceId, accountId: i.accountId, status: "connected", ...OWN }, select: { platform: true } });
  if (!account) return no("That account isn't connected to this workspace.");
  const [{ isGloballyPaused }, { ownKeyStop }] = await Promise.all([import("@/lib/governance"), import("@/lib/own-key")]);
  if (await isGloballyPaused(workspaceId)) return no("Everything is paused in this workspace, so the AI writes nothing. You can still write the reply yourself.");
  const noKey = await ownKeyStop(workspaceId);
  if (noKey) return no(noKey);

  const read = await threadOf(workspaceId, i).catch((e) => { console.warn(`[reply-draft] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return undefined; });
  if (read === undefined) return no("The network didn't send this conversation just now. Try again in a minute.");
  if (!read) return no(GONE);
  const typed = (i.typed ?? "").trim().slice(0, 2000), guidance = (i.guidance ?? "").trim().slice(0, 500);
  const why = nothingToAnswer({ kind: i.kind, ...read, typed, guidance });
  if (why) return no(why);

  const [{ writtenDown }, { savedRepliesFor }, { companyFacts }, { excerptFor }, { quoteForPrompt }, { llm, resolveUsableModel }, { networkFor }, workspace, org, kit] = await Promise.all([
    import("@/lib/find-answers-run"), import("@/lib/inbox-team"), import("@/lib/unsourced"), import("@/lib/find-source"), import("@/lib/reach"), import("@/lib/llm"), import("@/lib/social/networks"),
    db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { industry: true, audience: true } }),
    db.brandKit.findUnique({ where: { workspaceId }, select: { toneGuardrails: true } }),
  ]);
  const thread = read.thread.filter((t) => t.text.trim()).slice(-TURNS);
  const asked = askedNow(thread) || typed || guidance;
  const [sources, saved, facts] = await Promise.all([writtenDown(workspaceId, asked), savedRepliesFor(workspaceId), companyFacts(workspaceId)]);
  const answers = saved.slice(0, 40).map((s) => `${s.name}: ${s.body}`).join("\n\n");
  // Everything the company itself wrote down. ⚠ Never a word of the other person's; nor what is typed in the boxes here,
  // since a price the AI made up, put in the box and improved, would vouch for itself.
  const ours = [facts, ...sources.map((s) => s.text), answers, read.post ?? "", ...read.thread.filter((t) => t.us).map((t) => t.text)].join("\n");

  const res = await llm.complete({
    purpose: "social.reply", model: await resolveUsableModel("", workspaceId, "social.reply"), workspaceId, temperature: 0.4, timeoutMs: 45_000, maxTokens: 3000,
    system: replySystem(i.kind),
    messages: [{ role: "user", content: [
      `The company: ${[workspace.name, org?.industry && `industry: ${org.industry}`, org?.audience && `it serves: ${org.audience}`].filter(Boolean).join("; ")}`,
      sources.length ? `The company's own material:\n${sources.map((s) => `--- ${s.label} ---\n${excerptFor(s.text, asked, 4000)}`).join("\n\n")}` : "The company has written nothing down here, so you know nothing about it but its name.",
      answers && `Answers the team keeps ready; use one when it fits:\n${excerptFor(answers, asked, 6000)}`,
      kit?.toneGuardrails?.trim() && `How the company wants to sound (hard rules):\n${kit.toneGuardrails.trim().slice(0, 1500)}`,
      read.post?.trim() && `Our post on ${networkFor(account.platform)?.label ?? account.platform}, which they commented on:\n${read.post.trim().slice(0, 1500)}`,
      typeof read.rating === "number" && `They gave ${read.rating} out of 5.`,
      `The ${i.kind === "dm" ? "conversation" : i.kind}, oldest first:\n${thread.map((t) => (t.us ? `We wrote: ${t.text.slice(0, 1000)}` : quoteForPrompt(`${t.who ?? "The person"} wrote`, t.text, 1500))).join("\n") || "(no words)"}`,
      typed && `A person here already typed this reply. Keep what it says and make it better:\n${typed}`,
      guidance && `What the person here wants the reply to say, within the rules above:\n${guidance}`,
    ].filter(Boolean).join("\n\n") }],
  }).catch((e) => { console.warn(`[reply-draft] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  // ⚠ The mock writes fluently: a made-up answer beside a Send button is worse than none.
  const draft = res && res.provider !== "mock" ? replyFrom(res.content ?? "") : null;
  if (!draft) return no("No AI model answered. Try again in a few minutes, or write the reply yourself.");
  return { ok: true, text: draft.text, missing: draft.missing, check: toCheck(draft.text, ours) };
}
