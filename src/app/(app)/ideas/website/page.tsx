import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { canEdit, requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { SitePosts } from "@/components/SitePosts";
import { PICKABLE } from "@/lib/social/account-shares";
import { LEAD_TO_KEY, reachLine, readLeadTo } from "@/lib/social/lead-to";
import { engineTargets } from "@/lib/social/picture-networks";
import { getSetting } from "@/lib/settings";
import { HOOK_MAX, PICK_MAX } from "@/lib/site-posts";
import { postsPace } from "@/lib/site-posts-run";

// Post ideas from the company's own pages (lib/site-posts.ts). Opening it asks no AI, and nothing is saved before Approve.
export default async function SiteIdeasPage() {
  const { workspace, membership, user } = await requireMembership();
  const editor = canEdit(membership.role);
  const [topics, pace, accounts, lead] = await Promise.all([
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    postsPace(workspace.id),
    db.zernioAccount.findMany({ where: { workspaceId: workspace.id, status: "connected", ...PICKABLE }, select: { platform: true } }).then((a) => engineTargets(a, true).map((x) => x.platform)),
    getSetting(LEAD_TO_KEY, workspace.id).then(readLeadTo),
  ]);
  return (
    <div data-site-posts-page>
      <div className="mb-3 flex flex-wrap items-center gap-2" data-page-head>
        <Link href="/ideas?format=social" className="btn sm"><ArrowLeft className="w-3.5 h-3.5" /> Ideas board</Link>
        <h1 className="font-mono font-bold text-xl leading-tight m-0">Posts from your website</h1>
      </div>
      {editor ? (
        <SitePosts limits={{ pages: PICK_MAX, hook: HOOK_MAX }} keepAs={`${workspace.id}:${user.id}`} topics={topics} pace={pace} reach={accounts.length ? reachLine(accounts, lead.on && lead.x).text.replace("carry it", "carry the link to the page") : ""} admin={membership.role === "ADMIN"} />
      ) : (
        <section className="card"><p className="m-0 text-sm">An editor can make post ideas from your website here.</p></section>
      )}
    </div>
  );
}
