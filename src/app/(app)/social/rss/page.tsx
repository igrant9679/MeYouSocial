import Link from "next/link";
import { Pause, Play, Plus, RefreshCw, Rss } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { isFullyAutonomous } from "@/lib/autonomy";
import { listCategories } from "@/lib/social/categories";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { networkFor } from "@/lib/social/networks";
import { SubmitButton } from "@/components/SubmitButton";
import { DeleteButton } from "@/components/DeleteButton";
import { Banner } from "@/components/SocialPostCard";
import { readRssState, rssHref, rssFormOpen, feedState, rssControls, pickOpen } from "@/lib/social/more-tabs-view";
import { addFeedAction, checkFeedNowAction, toggleFeedAction, updateFeedAction } from "@/app/actions/social-rss";

// Social posts → RSS (Socialmonials parity, phase 4, 2026-10-17). Follow a feed; its new items become social ideas
// (each waits for a person) or drafts. Since 2026-12-11 (the owner's "Social posts' last four", after the mock-up on
// the third canvas) ONE screen: ONE Follow a feed (the form unfolds by itself while nothing is followed), the feeds as
// a list, and the feed pressed opened beside it with its buttons, settings and latest items. The view is the address
// (`open`, `add` — lib/social/more-tabs-view.ts); the actions come back to the feed they acted on (`rssBack`).

type SP = { ok?: string; err?: string; flash?: string; flashErr?: string; open?: string; add?: string };
const inputCls = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs min-h-9";
const lbl = "block text-2xs font-semibold text-[var(--mute)] mb-1";

export default async function RssPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const controls = rssControls(editor);
  const sp = await searchParams;
  const view = readRssState(sp);
  const [feeds, topics, categories, autonomous, tz, accounts] = await Promise.all([
    db.rssFeed.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "asc" },
      // Newest by the feed's own date: a feed lists newest first, so insertion
      // order would show the oldest of a read first.
      include: { items: { orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 5, select: { id: true, title: true, link: true, socialIdeaId: true, postId: true, skipped: true, createdAt: true } }, _count: { select: { items: true } } },
    }),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listCategories(workspace.id),
    isFullyAutonomous(workspace.id),
    getPostingTimeZone(workspace.id),
    db.zernioAccount.findMany({ where: { workspaceId: workspace.id, status: "connected" }, orderBy: [{ platform: "asc" }, { displayName: "asc" }], select: { id: true, platform: true, displayName: true, username: true } }),
  ]);
  const accountName = new Map(accounts.map((a) => [a.id, `${a.displayName ?? a.username ?? a.platform} (${networkFor(a.platform)?.label ?? a.platform})`]));
  // The honest description of "drafts" depends on this workspace's autonomy.
  const draftsMeaning = autonomous
    ? "Draft posts — ⚠ full autonomy is on here, so the sweep queues them into free slots: they go out on their own."
    : "Draft posts — they wait in Drafts until someone queues them.";
  const formOpen = rssFormOpen(feeds.length, view.add, editor);
  const open = pickOpen(feeds, view.open);
  const seen = (f: (typeof feeds)[number]) =>
    `${f._count.items} item${f._count.items === 1 ? "" : "s"} seen · ${f.lastCheckedAt ? `checked ${formatInZone(f.lastCheckedAt, tz)}` : "not checked yet"}`;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">RSS</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {feeds.length
              ? `${feeds.length} feed${feeds.length === 1 ? "" : "s"} followed. New items arrive as social ideas or drafts, read about once an hour.`
              : "Follow a blog or news feed and its new items arrive here as social ideas or drafts, read about once an hour."}
          </p>
        </div>
        {editor && !formOpen && (
          <Link href={rssHref({ open: open?.id ?? null, add: true })} scroll={false} className="btn primary whitespace-nowrap" data-follow-open>
            <Plus className="w-4 h-4" /> Follow a feed
          </Link>
        )}
      </div>
      {sp.ok && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}
      {sp.flash && <Banner kind="ok" text={sp.flash} />}
      {sp.flashErr && <Banner kind="err" text={sp.flashErr} />}

      {formOpen && (
        <form action={addFeedAction} className="card mb-4 flex flex-wrap items-end gap-2" data-follow-form>
          <label className="text-xs flex-1 min-w-72"><span className={lbl}>Feed address</span><input name="url" required type="url" placeholder="https://example.org/feed" className={`${inputCls} w-full`} /></label>
          <label className="text-xs min-w-0 max-w-full"><span className={lbl}>New items become</span><ModeSelect draftsMeaning={draftsMeaning} value="ideas" /></label>
          {topics.length > 0 && (
            <label className="text-xs"><span className={lbl}>Topic</span>
              <select name="topicId" defaultValue="" className={inputCls}><option value="">none</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          )}
          <label className="text-xs"><span className={lbl}>Category</span>
            <select name="category" defaultValue="Industry News" className={inputCls}><option value="">none</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <FeedOptions accounts={accounts} accountName={accountName} />
          <div className="basis-full flex flex-wrap items-center gap-2">
            <SubmitButton className="btn primary" pendingText="Reading the feed…"><Rss className="w-4 h-4" /> Follow</SubmitButton>
            {feeds.length > 0 && <Link href={rssHref({ open: open?.id ?? null })} scroll={false} className="btn sm">Close</Link>}
            <span className="flex-[1_1_20rem] text-2xs text-[var(--mute)]">The first read brings in at most 5 items from the last week; older ones are marked seen, so a busy feed can&apos;t flood the board.</span>
          </div>
        </form>
      )}

      {feeds.length === 0 ? (
        <p className="text-xs m-0" data-no-feeds>No feeds followed yet. A feed is a blog&apos;s or news site&apos;s RSS address; most end in /feed, /rss or .xml.</p>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <section className="card !py-1.5 flex-[1_1_26rem] min-w-0" aria-label="Feeds" data-feeds>
            <ul className="m-0 p-0 list-none flex flex-col">
              {feeds.map((f) => {
                const on = open?.id === f.id;
                const st = feedState(f);
                return (
                  <li key={f.id} className="border-t border-[var(--line)] first:border-t-0" data-feed={f.id}>
                    <Link href={rssHref({ open: f.id })} scroll={false} aria-current={on ? "true" : undefined}
                      className="flex flex-col gap-1 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]" style={on ? { background: "var(--accent-soft)" } : undefined}>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold break-all">{f.title ?? f.url}</span>
                        <StateTag label={st.label} hue={st.hue} />
                      </span>
                      <span className="text-2xs text-[var(--mute)]">{seen(f)} · new items become {f.mode === "drafts" ? "drafts" : "social ideas"}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {open && (
            <section className="card flex-[1_1_28rem] min-w-0 flex flex-col gap-3 lg:sticky lg:under-strip" aria-label="The feed opened" data-feed-open={open.id} style={open.active ? undefined : { opacity: 0.85 }}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-base font-bold m-0 break-all flex-[1_1_12rem]">{open.title ?? open.url}</h2>
                {controls.includes("check") && (
                  <form action={checkFeedNowAction}><input type="hidden" name="id" value={open.id} /><SubmitButton className="btn sm" pendingText="Reading…" title="Read the feed now"><RefreshCw className="w-3 h-3" /> Check now</SubmitButton></form>
                )}
                {controls.includes("pause") && (
                  <form action={toggleFeedAction}><input type="hidden" name="id" value={open.id} /><SubmitButton className="btn sm" pendingText="…">{open.active ? <><Pause className="w-3 h-3" /> Pause</> : <><Play className="w-3 h-3" /> Resume</>}</SubmitButton></form>
                )}
                {controls.includes("delete") && <DeleteButton kind="rssFeed" id={open.id} name={open.title ?? open.url} returnTo="/social/rss" iconOnly />}
              </div>
              <p className="text-2xs text-[var(--mute)] m-0 break-all">
                {open.url} · {seen(open)}
                {open.lastError && <span style={{ color: "var(--rose-on)" }}> · last read failed: {open.lastError}</span>}
              </p>
              <FeedRules feed={open} accountName={accountName} />
              {controls.includes("settings") && (
                <form key={open.id} action={updateFeedAction} className="flex flex-wrap items-end gap-2 border-t border-[var(--line)] pt-3" data-feed-settings>
                  <input type="hidden" name="id" value={open.id} />
                  <label className="text-xs min-w-0 max-w-full"><span className={lbl}>New items become</span><ModeSelect draftsMeaning={draftsMeaning} value={open.mode} /></label>
                  {topics.length > 0 && (
                    <label className="text-xs"><span className={lbl}>Topic</span>
                      <select key={`topicId:${open.topicId ?? ""}`} name="topicId" defaultValue={open.topicId ?? ""} className={inputCls}><option value="">no topic</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                  )}
                  <label className="text-xs"><span className={lbl}>Category</span>
                    <select key={`category:${open.category ?? ""}`} name="category" defaultValue={open.category ?? ""} className={inputCls}><option value="">no category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                  <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
                  <FeedOptions feed={open} accounts={accounts} accountName={accountName} />
                </form>
              )}
              <div className="border-t border-[var(--line)] pt-2" data-feed-items>
                <h3 className="font-mono text-sm font-bold m-0 mb-1">Its latest items</h3>
                {open.items.length === 0 ? (
                  <p className="text-xs text-[var(--mute)] m-0">Nothing read from it yet.</p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col">
                    {open.items.map((it) => (
                      <li key={it.id} className="text-xs py-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="flex-[1_1_16rem] min-w-0 font-semibold">{it.link ? <a href={it.link} target="_blank" rel="noreferrer" className="hover:underline">{it.title}</a> : it.title}</span>
                        <span className="text-2xs text-[var(--mute)]">{it.socialIdeaId ? <Link href="/ideas?format=social" className="underline">an idea on the board</Link> : it.postId ? <Link href={`/social/${it.postId}/edit`} className="underline">a draft</Link> : it.skipped ? <span data-rss-skipped title="The feed's words skipped it — change them under Filters and defaults.">skipped — {it.skipped}</span> : <span title="Not every item is brought in: the first read takes at most 5 from the past week and each later read at most 10, so a busy feed can't flood the board. The rest are marked seen so they never arrive late.">seen, not brought in</span>}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function StateTag({ label, hue }: { label: string; hue: string }) {
  return (
    <span className="tag whitespace-nowrap" style={{ background: `var(--${hue}-soft, var(--zebra))`, color: `var(--${hue}-on, var(--mute))` }} data-feed-state>
      {label}
    </span>
  );
}

type FeedRulesInput = { mode: string; includeWords: string | null; excludeWords: string | null; useImage: boolean; accountIds: string };
const readIds = (json: string) => { try { const v = JSON.parse(json); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/** What this feed's words and defaults do, in one line — nothing when there are none. */
function FeedRules({ feed, accountName }: { feed: FeedRulesInput; accountName: Map<string, string> }) {
  const ids = readIds(feed.accountIds).filter((id) => accountName.has(id));
  const parts = [
    feed.includeWords ? `only items mentioning ${feed.includeWords}` : null,
    feed.excludeWords ? `never ${feed.excludeWords}` : null,
    feed.mode === "drafts" && feed.useImage ? "drafts take the article's picture" : null,
    feed.mode === "drafts" && ids.length ? `drafts go to ${ids.map((id) => accountName.get(id)).join(", ")}` : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <p className="text-2xs m-0" data-rss-rules>{parts.join(" · ")}</p>;
}

/** The filters and defaults fields (E-SOC-20), folded so the form stays short. */
function FeedOptions({ feed, accounts, accountName }: { feed?: FeedRulesInput; accounts: { id: string }[]; accountName: Map<string, string> }) {
  const chosen = new Set(feed ? readIds(feed.accountIds) : []);
  const open = !!feed && (!!feed.includeWords || !!feed.excludeWords || feed.useImage || chosen.size > 0);
  return (
    <details className="basis-full text-xs" open={open} data-rss-options>
      <summary className="cursor-pointer select-none font-semibold min-h-9 flex items-center">More: filters and defaults</summary>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-56"><span className={lbl}>Only items mentioning (commas between; blank = all)</span>
          <input name="includeWords" defaultValue={feed?.includeWords ?? ""} placeholder="e.g. hiring, remote work" className={`${inputCls} w-full`} /></label>
        <label className="flex-1 min-w-56"><span className={lbl}>Never items mentioning</span>
          <input name="excludeWords" defaultValue={feed?.excludeWords ?? ""} placeholder="e.g. sponsored, webinar" className={`${inputCls} w-full`} /></label>
        <span className="basis-full text-2xs text-[var(--mute)]">Whole words, in the title or summary. A &ldquo;never&rdquo; word always wins; skipped items are listed as skipped, with why.</span>
        <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-9"><input type="checkbox" name="useImage" defaultChecked={feed?.useImage ?? false} className="w-4 h-4" /> Drafts take the article&apos;s picture</label>
        <span className="text-2xs text-[var(--mute)]">The feed&apos;s own image, else the page&apos;s preview image — kept in Media. Drafts mode only.</span>
        {accounts.length > 0 ? (
          <fieldset className="basis-full m-0 p-0 border-0">
            <legend className="text-2xs font-semibold text-[var(--mute)] mb-1">Drafts go to (drafts mode only; a network that needs a picture is left off a draft without one)</legend>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {accounts.map((a) => (
                <label key={a.id} className="inline-flex items-center gap-1 cursor-pointer min-h-9"><input type="checkbox" name="accountIds" value={a.id} defaultChecked={chosen.has(a.id)} /> {accountName.get(a.id)}</label>
              ))}
            </div>
          </fieldset>
        ) : (
          <span className="basis-full text-2xs text-[var(--mute)]">No connected accounts — drafts have none chosen until you connect one.</span>
        )}
      </div>
    </details>
  );
}

function ModeSelect({ value, name = "mode", draftsMeaning }: { value: string; name?: string; draftsMeaning: string }) {
  return (
    <select name={name} defaultValue={value} className={`${inputCls} w-full`}>
      <option value="ideas">Social ideas on the board — each waits for a person</option>
      <option value="drafts">{draftsMeaning}</option>
    </select>
  );
}
