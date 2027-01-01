import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DialNote } from "@/components/DialNote";
import { EnginePostsForm } from "@/components/EnginePostsForm";
import { requireRole } from "@/lib/acl";
import { brandAvatarUrl } from "@/lib/brand-avatar";
import { db } from "@/lib/db";
import { lastSettingChanges } from "@/lib/setting-history";
import { getSetting } from "@/lib/settings";
import { ABOUT_CHOICES, ABOUT_KEY, aboutLine, readAbout } from "@/lib/social/about-us";
import { aboutCard } from "@/lib/social/about-us-data";
import { PICKABLE } from "@/lib/social/account-shares";
import { exampleIdeas, offered } from "@/lib/social/example-post";
import { FULLER_KEY, FULLER_NETWORKS, fullerLine, readFuller } from "@/lib/social/fuller";
import { LEAD_TO_KEY, X_POST_PRICE, leadLine, reachLine, readLeadTo } from "@/lib/social/lead-to";
import { engineTargets } from "@/lib/social/picture-networks";
import { getPostingTimeZone } from "@/lib/social/slots";

export const metadata: Metadata = { title: "Automatic posts" };

/** Settings → Automation → Automatic posts (2027-01-01): what the engine's posts are about, where they lead and how long they are, with an example before anything is switched on. */
export default async function AutomaticPosts({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const { workspace } = await requireRole("ADMIN");
  const [about, lead, topics, accounts, fuller, tz, changes, { from, ideas }, avatarUrl, autogen] = await Promise.all([
    aboutCard(workspace.id),
    getSetting(LEAD_TO_KEY, workspace.id).then(readLeadTo),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.zernioAccount.findMany({ where: { workspaceId: workspace.id, status: "connected", ...PICKABLE }, select: { platform: true } }).then((a) => engineTargets(a, true).map((x) => x.platform)),
    getSetting(FULLER_KEY, workspace.id).then(readFuller),
    getPostingTimeZone(workspace.id),
    lastSettingChanges(workspace.id, [LEAD_TO_KEY, FULLER_KEY, ABOUT_KEY]).catch(() => new Map()),
    exampleIdeas(workspace.id),
    brandAvatarUrl(workspace.id).catch(() => null),
    getSetting("social:autogen", workspace.id).catch(() => ""),
  ]);
  const ids = topics.map((t) => t.id);
  // The history cuts a long value, and half a list of pages reads as none.
  const leadWas = (v: string | null) => { if (v?.endsWith("…")) return "other pages"; const l = leadLine(readLeadTo(v), ids); return l.charAt(0).toLowerCase() + l.slice(1); };
  return (
    <div>
      <Link href="/setup/automation" className="text-xs text-[var(--mute)] hover:text-[var(--accent-on)] inline-flex items-center gap-1 mb-2"><ArrowLeft className="w-3 h-3" /> Automation</Link>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-4" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Automatic posts</h1>
        <p className="text-xs text-[var(--mute)] m-0">What the posts the engine writes are like. See one before you switch anything on.{autogen === "true" ? "" : " The engine writes no posts here at the moment; a post you ask for with Draft now follows these choices too."}</p>
      </div>
      <EnginePostsForm
        key={JSON.stringify([about.about, lead, fuller])}
        about={{ choices: ABOUT_CHOICES.map((c) => ({ every: c.every, label: c.label })), every: about.about.every, also: about.about.also, given: about.given, seen: about.seen, share: about.share, compare: about.compare }}
        lead={{
          on: lead.on, x: lead.x, page: lead.page?.url ?? "", pageGone: Boolean(lead.page?.gone),
          topics: topics.map((t) => ({ id: t.id, name: t.name, url: lead.topics[t.id]?.url ?? "", gone: Boolean(lead.topics[t.id]?.gone) })),
          xAccount: accounts.includes("twitter"), prices: X_POST_PRICE, reach: { plain: reachLine(accounts, false), withX: reachLine(accounts, true) },
        }}
        fuller={{ on: fuller, networks: FULLER_NETWORKS.map((n) => ({ id: n, name: fullerLine([n]), connected: accounts.includes(n) })) }}
        ideas={offered(ideas)} from={from} brandName={workspace.name} avatarUrl={avatarUrl} keepAs={workspace.id} justSaved={saved === "1"}
        notes={{
          about: <DialNote change={changes.get(ABOUT_KEY)} timeZone={tz} fmt={(v) => aboutLine(readAbout(v))} />,
          lead: <DialNote change={changes.get(LEAD_TO_KEY)} timeZone={tz} fmt={leadWas} />,
          fuller: <DialNote change={changes.get(FULLER_KEY)} timeZone={tz} fmt={(v) => (readFuller(v).length ? fullerLine(readFuller(v)) : "the same text everywhere")} />,
        }}
      />
    </div>
  );
}
