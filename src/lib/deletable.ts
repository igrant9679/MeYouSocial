import { contextName } from "@/lib/chat-attach";
import { db } from "@/lib/db";
import { OWN } from "@/lib/social/account-shares";
import type { Role } from "@prisma/client";
import { withdrawInvitationsFor } from "@/lib/invitations";
import { DELETABLE_POST_STATUSES } from "@/lib/social/post-lists";
import { nameFor } from "@/lib/social/media-view";
import { keepVideoFacts } from "@/lib/social/validate";
import { parseKeys } from "@/lib/client-pages";

/**
 * The registry of things a user is allowed to delete, and the ONLY place that
 * decides it.
 *
 * Why a registry instead of a delete action per surface: the app had focused
 * delete actions for ~20 leaf records (blog posts, keywords, slots…) and none
 * at all for the structural ones — channels, scripts, ideas, chats, projects,
 * tasks, assets, workspaces. Adding twenty more bespoke actions would have
 * meant twenty more places to get the tenant check wrong. Here every kind
 * declares its own scoping query, one action enforces it, and one button
 * renders it.
 *
 * ⚠ THE TENANT BOUNDARY LIVES IN `find` AND `remove`, AND BOTH TAKE THE
 * CALLER'S workspaceId. Never add a kind whose queries ignore it — that is the
 * whole multi-tenant guarantee, and a `deleteMany({ where: { id } })` without
 * it would let any admin delete another company's row by guessing an id.
 * `remove` re-filters rather than trusting that `find` already ran.
 */

export type DeletableKind =
  | "channel" | "idea" | "script" | "chat" | "thumbnail" | "contentProject"
  | "task" | "asset" | "wikiDoc" | "audienceSubmission" | "audienceAvatar"
  | "invitation" | "membership" | "zernioAccount" | "workspace" | "campaign"
  | "zernioComment" | "brandFact" | "brandDocument" | "socialIdea"
  | "specialDay" | "captionBatch" | "rssFeed" | "mediaItem" | "socialPost" | "topic" | "socialTemplate" | "chartNote" | "reportSchedule" | "clientPage" | "customerStory" | "chatContext";

export type DeletableTarget = { id: string; name: string };

export type Deletable = {
  /** Human noun, lowercase — used in confirmations: "Delete this channel?" */
  label: string;
  /** Minimum role. Anything that destroys other people's work is ADMIN. */
  role: Role;
  /**
   * Require the user to type the record's name before the delete is accepted.
   * Reserved for kinds that take a large amount of other data with them — a
   * misclick on a channel loses every script, idea and project under it.
   */
  typeToConfirm?: boolean;
  find(id: string, workspaceId: string): Promise<DeletableTarget | null>;
  /** What else disappears, for the confirmation copy. Cascades, mostly. */
  impact?(id: string, workspaceId: string): Promise<Array<[string, number]>>;
  /** May return the finished sentence for the flash, when "Deleted <label> “name”." would mislead. */
  remove(id: string, workspaceId: string, actorId: string): Promise<void | string>;
  /** `remove` writes its own audit row (a workspace's soft delete), so the action adds no `entity.deleted`. */
  auditsItself?: boolean;
  /** Where to send the user afterwards. Falls back to the referring page. */
  redirectTo?: (target: DeletableTarget) => string;
  revalidate: string[];
};

/** Drops zero counts so the confirmation lists only what actually exists. */
function nonZero(pairs: Array<[string, number]>): Array<[string, number]> {
  return pairs.filter(([, n]) => n > 0);
}

/**
 * `postId|commentId|accountId` → its parts.
 *
 * Split on the FIRST and LAST separator rather than `split("|")`: a comment id
 * is opaque and could in principle contain one, and losing the middle of it
 * would delete nothing (or, worse, something else).
 */
export function commentRef(postId: string, commentId: string, accountId: string): string {
  return `${postId}|${commentId}|${accountId}`;
}

function parseCommentRef(id: string): { postId: string; commentId: string; accountId: string } | null {
  const first = id.indexOf("|");
  const last = id.lastIndexOf("|");
  if (first < 1 || last <= first || last === id.length - 1) return null;
  return {
    postId: id.slice(0, first),
    commentId: id.slice(first + 1, last),
    accountId: id.slice(last + 1),
  };
}

export const DELETABLE: Record<DeletableKind, Deletable> = {
  channel: {
    label: "channel",
    role: "ADMIN",
    typeToConfirm: true,
    async find(id, workspaceId) {
      const c = await db.channel.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } });
      return c;
    },
    async impact(id, workspaceId) {
      const scope = { channel: { id, workspaceId } };
      const [ideas, scripts, chats, thumbnails, projects, voices, assets, docs, research, competitors, submissions, memory, templates] = await Promise.all([
        db.idea.count({ where: scope }), db.script.count({ where: scope }), db.chat.count({ where: scope }),
        db.thumbnail.count({ where: scope }), db.contentProject.count({ where: scope }), db.voiceProfile.count({ where: scope }),
        db.asset.count({ where: scope }), db.wikiDoc.count({ where: scope }), db.researchSource.count({ where: scope }),
        db.competitor.count({ where: scope }), db.audienceSubmission.count({ where: scope }),
        db.channelMemoryEntry.count({ where: scope }), db.template.count({ where: { channelId: id } }),
      ]);
      return nonZero([
        ["ideas", ideas], ["scripts", scripts], ["chats", chats], ["thumbnails", thumbnails],
        ["production projects", projects], ["voice profiles", voices], ["assets", assets],
        ["wiki docs", docs], ["research sources", research], ["competitors", competitors],
        ["audience submissions", submissions], ["memory entries", memory], ["channel templates", templates],
      ]);
    },
    async remove(id, workspaceId) {
      const channel = await db.channel.findFirst({ where: { id, workspaceId }, select: { id: true } });
      if (!channel) return;
      // `Workspace.defaultChannelId` is a UNIQUE column with no cascade — leave
      // it pointing at a deleted row and the workspace is wedged. Clear first.
      await db.workspace.updateMany({ where: { id: workspaceId, defaultChannelId: id }, data: { defaultChannelId: null } });
      await db.channel.delete({ where: { id } });
    },
    redirectTo: () => "/admin/channels",
    revalidate: ["/admin/channels", "/channels", "/"],
  },

  // Something attached to a script's chat: every reply read it, and nothing could take a wrong one off (2026-12-31).
  // The file behind an upload is the channel's research, and stays.
  chatContext: {
    label: "attached item",
    role: "EDITOR",
    async find(id, workspaceId) {
      const c = await db.chatContext.findFirst({ where: { id, chat: { channel: { workspaceId } } }, select: { id: true, kind: true, ref: true, metadata: true } });
      return c ? { id: c.id, name: contextName(c) } : null;
    },
    async remove(id, workspaceId) {
      const c = await db.chatContext.findFirst({ where: { id, chat: { channel: { workspaceId } } }, select: { kind: true, ref: true, metadata: true } });
      await db.chatContext.deleteMany({ where: { id, chat: { channel: { workspaceId } } } });
      return `Taken off the chat: “${c ? contextName(c) : "the item"}”. The AI no longer reads it here.`;
    },
    revalidate: [],
  },

  // A workspace Topic (E-IDE-06). Deleting it takes the TAG off everything that
  // carried it — every relation is SetNull, and RssFeed.topicId (a plain
  // column) is cleared here — and deletes no content, so the button's
  // `warning` says that rather than an "Also deleted" list. ADMIN: it changes
  // how everyone's work is filed and what discovery looks for.
  topic: {
    label: "topic",
    role: "ADMIN",
    find: (id, workspaceId) => db.topic.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async remove(id, workspaceId) {
      await db.rssFeed.updateMany({ where: { workspaceId, topicId: id }, data: { topicId: null } });
      await db.topic.deleteMany({ where: { id, workspaceId } });
    },
    redirectTo: () => "/ideas/topics",
    revalidate: ["/ideas", "/ideas/topics", "/measure/topics", "/brand"],
  },

  // A social idea on the board (2026-09-21). Its drafted post, if any, is a
  // separate record with its own delete; SocialIdea.socialPostId is SetNull
  // from the other side, so deleting the idea never touches the queue.
  // Caption Studio (2026-10-17). A special day is a row on the calendar; a
  // batch is a generation awaiting review. Posts already made from a batch
  // are separate records with their own delete and are never touched here.
  specialDay: {
    label: "special day",
    role: "EDITOR",
    find: (id, workspaceId) => db.specialDay.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async remove(id, workspaceId) { await db.specialDay.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/social/captions"],
  },
  // Post templates (E-SOC-23): the template only — posts started from it and
  // the images it points at stay.
  socialTemplate: {
    label: "template",
    role: "EDITOR",
    find: (id, workspaceId) => db.socialTemplate.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async remove(id, workspaceId) { await db.socialTemplate.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/social/compose"],
  },
  // A note on the charts (E-MEA-04): one line of a person's, nothing hangs off it.
  chartNote: {
    label: "note",
    role: "EDITOR",
    find: (id, workspaceId) => db.chartNote.findFirst({ where: { id, workspaceId }, select: { id: true, text: true } })
      .then((r) => (r ? { id: r.id, name: r.text.length > 40 ? `${r.text.slice(0, 39)}…` : r.text } : null)),
    async remove(id, workspaceId) { await db.chartNote.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/measure", "/blog/report"],
  },
  // E-MEA-03: a report emailed on a schedule. ADMIN, like setting one up.
  // A client's page (2026-12-27): its address and everything open on it stop at once, and no schedule keeps their id.
  clientPage: {
    label: "client",
    role: "ADMIN",
    find: (id, workspaceId) => db.clientPage.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async remove(id, workspaceId) {
      const now = new Date();
      const schedules = await db.reportSchedule.findMany({ where: { workspaceId, clients: { contains: id } }, select: { id: true, clients: true, recipients: true } });
      await db.$transaction([
        db.shareLink.updateMany({ where: { workspaceId, clientId: id, revokedAt: null }, data: { revokedAt: now } }),
        ...schedules.map((s) => {
          const left = parseKeys(s.clients).filter((c) => c !== id);
          // Nobody left to send it to: paused and said so, rather than "not sent" every week.
          const empty = !left.length && !parseKeys(s.recipients).length;
          return db.reportSchedule.update({ where: { id: s.id }, data: { clients: JSON.stringify(left), ...(empty ? { enabled: false, lastResult: "Paused — the client it went to was removed." } : {}) } });
        }),
        db.clientPage.deleteMany({ where: { id, workspaceId } }),
      ]);
    },
    revalidate: ["/setup/clients", "/social/approvals", "/publish", "/reports"],
  },
  customerStory: {
    label: "customer story",
    role: "ADMIN",
    find: (id, workspaceId) => db.customerStory.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    // Its link stops opening with it. What an article or a post already quotes stays there: the page lists those.
    async remove(id, workspaceId) {
      await db.$transaction([
        // ⚠ Gone, not turned off: the link and the notice carry the customer's name.
        db.shareLink.deleteMany({ where: { workspaceId, kind: "customer-story", targetKey: id } }),
        db.notification.deleteMany({ where: { workspaceId, entityType: "customer_story", entityId: id } }),
        db.customerStory.deleteMany({ where: { id, workspaceId } }),
      ]);
    },
    revalidate: ["/brand/stories", "/brand", "/inbox"],
  },
  reportSchedule: {
    label: "report schedule",
    role: "ADMIN",
    find: (id, workspaceId) => db.reportSchedule.findFirst({ where: { id, workspaceId }, select: { id: true, reportKey: true, cadence: true } })
      .then((r) => (r ? { id: r.id, name: `${r.cadence} ${r.reportKey}` } : null)),
    async remove(id, workspaceId) { await db.reportSchedule.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/reports"],
  },
  // RSS (2026-10-17): unfollowing deletes the feed and its item log; the
  // ideas and drafts it already made stay where they are.
  rssFeed: {
    label: "feed",
    role: "EDITOR",
    find: (id, workspaceId) => db.rssFeed.findFirst({ where: { id, workspaceId }, select: { id: true, url: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title ?? r.url } : null)),
    async remove(id, workspaceId) { await db.rssFeed.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/social/rss"],
  },
  // A social post, while it has never reached anyone. The status filter is in
  // the delete itself, so a post that started sending after the page loaded
  // is refused too (SOC-20: sent posts used to go with one click).
  socialPost: {
    label: "post",
    role: "EDITOR",
    find: (id, workspaceId) => db.socialPost.findFirst({ where: { id, workspaceId }, select: { id: true, text: true } })
      .then((r) => (r ? { id: r.id, name: r.text.replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)" } : null)),
    async remove(id, workspaceId) {
      const r = await db.socialPost.deleteMany({ where: { id, workspaceId, status: { in: DELETABLE_POST_STATUSES } } });
      if (r.count === 0) {
        throw new Error("That post has gone out (or is going out now), so it stays as the record. Duplicate it to post it again.");
      }
    },
    redirectTo: () => "/social/drafts",
    revalidate: ["/social/drafts", "/social/queue", "/social/sent", "/social/calendar", "/social/approvals", "/social/performance"],
  },

  // Media library: the row only. The stored file stays, because posts that
  // used it must keep their image. A video's type and length stay with the file
  // (`keepVideoFacts`), or a post still waiting to go out would be refused as having no video.
  mediaItem: {
    label: "library image",
    role: "EDITOR",
    find: (id, workspaceId) => db.mediaItem.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    // Said by its name, never its storage address (a picture Compose uploaded is named `gdrive:…`: `nameFor`).
    async remove(id, workspaceId) {
      const row = await db.mediaItem.findFirst({ where: { id, workspaceId }, select: { key: true, name: true, contentType: true, durationSec: true } });
      if (row) await keepVideoFacts(workspaceId, row);
      await db.mediaItem.deleteMany({ where: { id, workspaceId } });
      const name = row ? nameFor(row) : null;
      return name ? `Deleted “${name}” from the library.` : "Deleted the picture from the library.";
    },
    revalidate: ["/social/media"],
  },
  captionBatch: {
    label: "caption batch",
    role: "EDITOR",
    find: (id, workspaceId) => db.captionBatch.findFirst({ where: { id, workspaceId }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async remove(id, workspaceId) { await db.captionBatch.deleteMany({ where: { id, workspaceId } }); },
    redirectTo: () => "/social/captions",
    revalidate: ["/social/captions"],
  },

  socialIdea: {
    label: "social idea",
    role: "EDITOR",
    find: (id, workspaceId) => db.socialIdea.findFirst({ where: { id, workspaceId }, select: { id: true, hook: true } })
      .then((r) => (r ? { id: r.id, name: r.hook.slice(0, 80) } : null)),
    async remove(id, workspaceId) { await db.socialIdea.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/ideas", "/ideas/topics"],
  },

  campaign: {
    label: "campaign",
    role: "ADMIN",
    find: (id, workspaceId) => db.campaign.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async impact(id, workspaceId) {
      // SocialPost.campaignId is SetNull — the posts survive, they just unlink.
      const posts = await db.socialPost.count({ where: { campaignId: id, workspaceId } });
      return nonZero([["posts (kept, unlinked)", posts]]);
    },
    async remove(id, workspaceId) { await db.campaign.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/social", "/setup/schedule"],
    // Back where campaigns are managed — with no page named, a delete landed on the home page (part cz).
    redirectTo: () => "/setup/schedule",
  },

  brandFact: {
    label: "brand fact",
    role: "ADMIN",
    find: (id, workspaceId) => db.brandFact.findFirst({ where: { id, workspaceId }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async remove(id, workspaceId) { await db.brandFact.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/brand", "/blog/brand"],
    redirectTo: () => "/brand",
  },

  brandDocument: {
    label: "brand document",
    role: "ADMIN",
    find: (id, workspaceId) => db.brandDocument.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    // ⚠ The row goes, the stored BYTES stay. StorageProvider has no delete()
    // (put/get/url only), and every other stored asset in this app behaves the
    // same way — blog images and workspace logos included. Deleting the row is
    // what stops the document reaching a prompt, which is what this button is
    // for; reclaiming the file is a storage-wide job, not this kind's business.
    async remove(id, workspaceId) { await db.brandDocument.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/brand", "/blog/brand"],
    redirectTo: () => "/brand",
  },

  idea: {
    label: "idea",
    role: "EDITOR",
    find: (id, workspaceId) => db.idea.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async remove(id, workspaceId) { await db.idea.deleteMany({ where: { id, channel: { workspaceId } } }); },
    revalidate: ["/ideas"],
  },

  script: {
    label: "script",
    role: "EDITOR",
    typeToConfirm: true,
    find: (id, workspaceId) => db.script.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async impact(id) {
      const [versions, projects] = await Promise.all([
        db.scriptVersion.count({ where: { scriptId: id } }),
        db.contentProject.count({ where: { scriptId: id } }),
      ]);
      // ContentProject.scriptId is nullable — projects survive, they just lose
      // the link. Say so rather than implying they get deleted.
      return nonZero([["saved versions", versions], ["linked projects (kept, unlinked)", projects]]);
    },
    async remove(id, workspaceId) { await db.script.deleteMany({ where: { id, channel: { workspaceId } } }); },
    redirectTo: () => "/scripts",
    revalidate: ["/scripts"],
  },

  chat: {
    label: "chat",
    role: "EDITOR",
    find: (id, workspaceId) => db.chat.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title ?? "chat" } : null)),
    async remove(id, workspaceId) { await db.chat.deleteMany({ where: { id, channel: { workspaceId } } }); },
    redirectTo: () => "/scripts",
    revalidate: ["/scripts"],
  },

  thumbnail: {
    label: "thumbnail",
    role: "EDITOR",
    find: (id, workspaceId) => db.thumbnail.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title ?? "thumbnail" } : null)),
    async remove(id, workspaceId) { await db.thumbnail.deleteMany({ where: { id, channel: { workspaceId } } }); },
    revalidate: ["/thumbnails"],
  },

  contentProject: {
    label: "project",
    role: "EDITOR",
    typeToConfirm: true,
    find: (id, workspaceId) => db.contentProject.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async impact(id) {
      const [tasks, derivatives, links] = await Promise.all([
        db.task.count({ where: { contentProjectId: id } }),
        db.contentProject.count({ where: { parentId: id } }),
        db.assetLink.count({ where: { contentProjectId: id } }),
      ]);
      // Task.contentProject is an OPTIONAL relation with no cascade, so Prisma
      // nulls the link rather than deleting the task. Say "kept" — claiming
      // tasks are destroyed when they survive is the kind of wrong that makes
      // people distrust every other line in this list.
      return nonZero([["tasks (kept, unlinked)", tasks], ["derivative projects", derivatives], ["asset links", links]]);
    },
    async remove(id, workspaceId) { await db.contentProject.deleteMany({ where: { id, channel: { workspaceId } } }); },
    redirectTo: () => "/production",
    revalidate: ["/production"],
  },

  task: {
    label: "task",
    role: "EDITOR",
    find: (id, workspaceId) => db.task.findFirst({ where: { id, workspaceId }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async remove(id, workspaceId) { await db.task.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/production"],
  },

  asset: {
    label: "asset",
    role: "EDITOR",
    // By owner, not by channel: an "All channels" asset has no channel and
    // used to be undeletable (audit SEC-17).
    find: (id, workspaceId) => db.asset.findFirst({ where: { id, workspaceId }, select: { id: true, name: true } }),
    async impact(id) {
      const links = await db.assetLink.count({ where: { assetId: id } });
      return nonZero([["links from projects", links]]);
    },
    async remove(id, workspaceId) { await db.asset.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/production"],
  },

  wikiDoc: {
    label: "wiki doc",
    role: "EDITOR",
    find: (id, workspaceId) => db.wikiDoc.findFirst({ where: { id, workspaceId }, select: { id: true, title: true } })
      .then((r) => (r ? { id: r.id, name: r.title } : null)),
    async remove(id, workspaceId) { await db.wikiDoc.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/production"],
  },

  audienceSubmission: {
    label: "submission",
    role: "EDITOR",
    find: (id, workspaceId) => db.audienceSubmission.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, topic: true } })
      .then((r) => (r ? { id: r.id, name: r.topic.slice(0, 60) } : null)),
    async remove(id, workspaceId) { await db.audienceSubmission.deleteMany({ where: { id, channel: { workspaceId } } }); },
    revalidate: ["/submissions"],
  },

  audienceAvatar: {
    label: "audience profile",
    role: "EDITOR",
    find: (id, workspaceId) => db.audienceAvatar.findFirst({ where: { id, channel: { workspaceId } }, select: { id: true, channelId: true } })
      .then((r) => (r ? { id: r.id, name: "audience profile" } : null)),
    async remove(id, workspaceId) {
      const { count } = await db.audienceAvatar.deleteMany({ where: { id, channel: { workspaceId } } });
      // Its versions (E-SET-07) go with it — a new avatar starts its own.
      if (count) await db.profileVersion.deleteMany({ where: { kind: "audience", profileId: id } });
    },
    revalidate: [],
  },

  invitation: {
    label: "invitation",
    role: "ADMIN",
    find: (id, workspaceId) => db.invitation.findFirst({ where: { id, workspaceId }, select: { id: true, email: true } })
      .then((r) => (r ? { id: r.id, name: r.email } : null)),
    async remove(id, workspaceId) { await db.invitation.deleteMany({ where: { id, workspaceId } }); },
    revalidate: ["/admin"],
  },

  membership: {
    label: "member",
    role: "ADMIN",
    find: (id, workspaceId) => db.membership.findFirst({ where: { id, workspaceId }, select: { id: true, user: { select: { email: true } } } })
      .then((r) => (r ? { id: r.id, name: r.user.email } : null)),
    async remove(id, workspaceId) {
      // ⚠ Never let a workspace end up with no admin — that locks everyone out
      // of its settings with no in-app way back.
      const row = await db.membership.findFirst({ where: { id, workspaceId }, select: { role: true, status: true, user: { select: { email: true } } } });
      if (!row) return;
      // Only an ACTIVE admin counts — a revoked admin row can always go.
      if (row.role === "ADMIN" && row.status === "active") {
        const admins = await db.membership.count({ where: { workspaceId, role: "ADMIN", status: "active" } });
        if (admins <= 1) throw new Error("This is the workspace's only admin — promote someone else first, or the workspace would be left with nobody who can administer it.");
      }
      await db.membership.deleteMany({ where: { id, workspaceId } });
      // Removing someone also withdraws invitations still waiting for them.
      await withdrawInvitationsFor(workspaceId, row.user.email);
    },
    revalidate: ["/admin"],
  },

  zernioAccount: {
    label: "connected account",
    role: "ADMIN",
    find: (id, workspaceId) => db.zernioAccount.findFirst({ where: { id, workspaceId }, select: { id: true, platform: true } })
      .then((r) => (r ? { id: r.id, name: r.platform } : null)),
    async remove(id, workspaceId, actorId) {
      const row = await db.zernioAccount.findFirst({ where: { id, workspaceId }, select: { accountId: true, sharedFromId: true, shareEndedAt: true } });
      if (!row) return;
      // Its shares end with it, and both sides hear: a lent account's pointer doesn't outlive the account.
      const { endSharesOfAccount, stopAccountShare } = await import("@/lib/social/account-shares");
      if (row.sharedFromId && !row.shareEndedAt) await stopAccountShare({ rowId: id, workspaceId, actorId });
      if (!row.sharedFromId) await endSharesOfAccount(workspaceId, row.accountId, actorId);
      await db.zernioAccount.deleteMany({ where: { id, workspaceId } });
    },
    revalidate: ["/admin/connections", "/social"],
  },

  /**
   * A comment on one of our posts, living on Facebook or LinkedIn rather than
   * in our database — the first kind here that isn't a Prisma row.
   *
   * It belongs in this registry all the same: the reason the registry exists
   * ("twenty more actions means twenty more places to get the tenant check
   * wrong") applies with more force to a remote resource, not less. Zernio
   * will happily delete any comment its API key can reach, and that key can
   * reach every workspace's accounts.
   *
   * ⚠ The tenant boundary is NOT a `where: { workspaceId }` here. It is the
   * ACCOUNT: a comment is ours to delete only if the account that owns it is
   * connected to the caller's workspace. Checked in `find` and again in
   * `remove`, because `remove` never trusts that `find` ran.
   *
   * ⚠ The id is a composite, `postId|commentId|accountId`, because the API
   * needs all three and this registry passes exactly one string. `|` is safe:
   * Facebook ids use `_`, LinkedIn's use `:` `,` `(` `)`.
   */
  zernioComment: {
    label: "comment",
    role: "ADMIN",
    async find(id, workspaceId) {
      const parts = parseCommentRef(id);
      if (!parts) return null;
      const { postId, commentId, accountId } = parts;
      // THE TENANT CHECK. Everything below is reachable by the shared API key.
      const account = await db.zernioAccount.findFirst({
        where: { workspaceId, accountId, status: "connected", ...OWN },
        select: { id: true },
      });
      if (!account) return null;

      const { listInboxComments } = await import("@/lib/zernio/inbox");
      const comments = await listInboxComments({ workspaceId, postId, accountId }).catch(() => []);
      const { sameComment } = await import("@/lib/zernio/v2-shapes");
      const c = comments.find((x) => sameComment(x.id, commentId));
      // The NETWORK decides what may be removed; we don't second-guess it.
      if (!c || !c.canDelete) return null;
      const text = c.message.trim().replace(/\s+/g, " ");
      return { id, name: text.length > 60 ? `${text.slice(0, 60)}…` : text || "(no text)" };
    },
    async remove(id, workspaceId) {
      const parts = parseCommentRef(id);
      if (!parts) throw new Error("That comment reference isn't valid.");
      const { postId, commentId, accountId } = parts;
      const account = await db.zernioAccount.findFirst({
        where: { workspaceId, accountId, status: "connected", ...OWN },
        select: { id: true },
      });
      if (!account) throw new Error("That account isn't connected to this workspace.");

      const { deleteInboxComment, listInboxComments } = await import("@/lib/zernio/inbox");
      const { sameComment } = await import("@/lib/zernio/v2-shapes");
      const c = (await listInboxComments({ workspaceId, postId, accountId }).catch(() => [])).find((x) => sameComment(x.id, commentId));
      await deleteInboxComment({ workspaceId, postId, commentId, accountId });
      // Gone from the post: its notice asks nobody any more.
      const by = c?.authorName ?? c?.authorUsername;
      if (by) await (await import("@/lib/social/message-notices-run")).markAnswered(workspaceId, postId, by);
      const { markInboxStale } = await import("@/lib/zernio/inbox-cache");
      await markInboxStale(workspaceId);
    },
    revalidate: ["/social/engage"],
  },

  workspace: {
    label: "workspace",
    role: "ADMIN",
    typeToConfirm: true,
    // The id IS the workspace, so "scoped to the caller's workspace" means the
    // caller must be an admin OF THE ONE THEY'RE DELETING — enforced by the
    // action resolving membership for this id before calling in.
    find: (id, workspaceId) => (id === workspaceId
      ? db.workspace.findUnique({ where: { id }, select: { id: true, name: true } })
      : Promise.resolve(null)),
    async impact(id) {
      const [channels, posts, members, settings, topics] = await Promise.all([
        db.channel.count({ where: { workspaceId: id } }),
        db.blogPost.count({ where: { workspaceId: id } }),
        db.membership.count({ where: { workspaceId: id } }),
        db.workspaceSetting.count({ where: { workspaceId: id } }),
        db.topic.count({ where: { workspaceId: id } }),
      ]);
      return nonZero([
        ["channels (and everything under them)", channels], ["blog posts", posts],
        ["members", members], ["saved API keys / settings", settings], ["topics", topics],
      ]);
    },
    // Soft (E-SEC-14): kept for RESTORE_DAYS — paused, hidden from its members,
    // restorable by the operator — then purged by the sweep.
    async remove(id, workspaceId, actorId) {
      if (id !== workspaceId) return;
      const { softDeleteWorkspace, tellOperator } = await import("@/lib/workspace-lifecycle");
      const { writeAudit } = await import("@/lib/governance");
      const { formatDay } = await import("@/lib/zoned-dates");
      const ws = await db.workspace.findUnique({ where: { id }, select: { name: true } });
      const done = await softDeleteWorkspace(id, actorId);
      if (!ws || !done) throw new Error("That workspace no longer exists.");
      await writeAudit({ workspaceId: id, actorId, action: "workspace.deleted", entityType: "workspace", entityId: id, meta: { name: ws.name, via: "settings", purgeAfter: done.purgeAfter.toISOString() } });
      const until = formatDay(done.purgeAfter);
      await tellOperator(`“${ws.name}” was deleted by one of its admins`, `It's kept until ${until}, when it's purged. Restore it on Settings → Workspaces until then.`);
      return `Deleted “${ws.name}”. It's kept until ${until} — the platform operator can restore it until then.`;
    },
    auditsItself: true,
    redirectTo: () => "/settings",
    revalidate: ["/settings", "/"],
  },
};

export function isDeletableKind(v: string): v is DeletableKind {
  return Object.prototype.hasOwnProperty.call(DELETABLE, v);
}

/**
 * Impact preview for the confirmation UI — what else goes when this goes.
 *
 * Deliberately NOT a server action: it would then be callable from any client
 * with any workspaceId, handing out row counts for other companies. Server
 * components call it directly with the workspace they already authenticated.
 * Returns [] rather than throwing, so a counting bug can never stop the delete
 * button rendering.
 */
export async function deletionImpact(kind: DeletableKind, id: string, workspaceId: string): Promise<Array<[string, number]>> {
  try {
    return (await DELETABLE[kind].impact?.(id, workspaceId)) ?? [];
  } catch {
    return [];
  }
}
