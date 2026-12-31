import Link from "next/link";
import { ExternalLink, Plus, Send, UserCheck, X } from "lucide-react";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { getPublicUrl } from "@/lib/public-url";
import { listReports } from "@/lib/report-defs";
import { APPROVAL_DAYS, clientToken } from "@/lib/share-links";
import { ANSWER_TEAM, clientsHref, isAnswer, itemLine, parseKeys, type WaitingItem } from "@/lib/client-pages";
import { tellsClient } from "@/lib/client-notices";
import { clientAnswers, clientItems, notSentYet } from "@/lib/client-pages-data";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { addClientAction, newClientLinkAction, saveClientAction, sendWaitingToClientAction, takeBackFromClientAction } from "@/app/actions/clients";
import { CopyButton } from "@/components/CopyButton";
import { DeleteButton } from "@/components/DeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * Settings → Clients (2026-12-27, the owner's "Start the one page for each client"): the people outside the workspace
 * who approve posts and articles or read reports. Each has ONE standing address (`/c/<token>`), listed on the left; the
 * one pressed opens beside it with its link, what waits for their answer, what could be sent, and what they may read.
 * It is an admin's page: the address hands all of that to whoever holds it. The rules are lib/client-pages.ts.
 */

const H = "font-mono text-sm font-bold m-0 mb-1.5";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ open?: string; add?: string }> }) {
  const { workspace } = await requireRole("ADMIN");
  const { open, add } = await searchParams;
  const now = new Date();
  const [clients, tz, origin, waiting] = await Promise.all([
    db.clientPage.findMany({ where: { workspaceId: workspace.id }, orderBy: { name: "asc" } }),
    getPostingTimeZone(workspace.id),
    getPublicUrl(),
    db.shareLink.groupBy({ by: ["clientId"], where: { workspaceId: workspace.id, clientId: { not: null }, revokedAt: null, expiresAt: { gt: now } }, _count: true }),
  ]);
  const cur = clients.find((c) => c.id === open) ?? clients[0] ?? null;
  const [here, answers, unsent, reports] = cur
    ? await Promise.all([clientItems(workspace.id, cur.id, now), clientAnswers(workspace.id, cur.id), notSentYet(workspace.id, now), listReports(workspace.id)])
    : [{ items: [], stuck: [] }, [], [], []];
  const countOf = new Map(waiting.map((w) => [w.clientId, w._count]));
  const fmt = (d: Date) => formatInZone(d, tz);
  const adding = !!add || clients.length === 0;
  const url = cur ? `${origin.replace(/\/+$/, "")}/c/${clientToken(cur.id, cur.linkNo)}` : "";
  const mayRead = parseKeys(cur?.reports);

  const row = (i: WaitingItem, note: string) => (
    <li key={i.linkId} className="flex flex-wrap items-center gap-2 py-2 border-t border-[var(--line)]" data-client-item={i.kind}>
      <div className="flex-1 min-w-48">
        <p className="text-sm m-0 break-words">{i.title}</p>
        <p className="text-2xs text-[var(--mute)] m-0">{itemLine(i, now, fmt)} · {note}</p>
      </div>
      <form action={takeBackFromClientAction}>
        <input type="hidden" name="id" value={cur!.id} />
        <input type="hidden" name="linkId" value={i.linkId} />
        <SubmitButton className="btn sm" pendingText="Taking it back…" aria-label={`Take back: ${i.title}`}>Take back</SubmitButton>
      </form>
    </li>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Clients</h1>
          <p className="text-xs text-[var(--mute)] m-0">People without an account who approve posts and articles, or read reports. Each has one page, at one link.</p>
        </div>
        {!adding && (
          <Link href={`${clientsHref(cur?.id)}${cur ? "&" : "?"}add=1`} scroll={false} className={`btn sm whitespace-nowrap ${unsent.length ? "" : "primary"}`} data-client-add-open>
            <Plus className="w-3.5 h-3.5" /> Add a client
          </Link>
        )}
      </div>

      {adding && (
        <form action={addClientAction} className="card mb-3 flex flex-wrap items-end gap-2 text-xs" data-client-add>
          <label className="flex flex-col gap-0.5 flex-1 min-w-48">
            <span className="text-[var(--mute)]">Name (they see it on their page)</span>
            <input name="name" required maxLength={80} placeholder="e.g. Acme" />
          </label>
          <label className="flex flex-col gap-0.5 flex-1 min-w-48">
            <span className="text-[var(--mute)]">Email (optional)</span>
            <input name="email" type="email" maxLength={200} placeholder="sam@example.com" />
          </label>
          <SubmitButton className="btn primary sm" pendingText="Adding…">Add client</SubmitButton>
          {clients.length > 0 && <Link href={clientsHref(cur?.id)} scroll={false} className="btn sm" aria-label="Close"><X className="w-3.5 h-3.5" /></Link>}
        </form>
      )}

      {!cur ? (
        <EmptyState
          tone="clear"
          icon={<UserCheck className="w-5 h-5" />}
          line="No clients yet."
          note="Add one and you get a link to send them. It opens a page in your colours and logo with everything you've sent for their approval and the reports you let them read. The link stays the same."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-3 items-start">
          <nav aria-label="Clients" className="card !p-0 min-w-0" data-client-list>
            <ul className="m-0 p-0 list-none">
              {clients.map((c, n) => {
                const on = c.id === cur.id;
                const w = countOf.get(c.id) ?? 0;
                return (
                  <li key={c.id} className={n ? "border-t border-[var(--line)]" : ""} style={on ? { background: "var(--accent-soft)", boxShadow: "inset 3px 0 0 var(--accent)" } : undefined}>
                    <Link href={clientsHref(c.id)} scroll={false} aria-current={on ? "true" : undefined} className="block px-3 py-2">
                      <span className="block text-sm font-semibold truncate">{c.name}</span>
                      <span className="block text-2xs text-[var(--mute)] truncate">{w ? `${w} waiting for their answer` : "nothing waiting"}{c.lastViewedAt ? ` · opened ${fmt(c.lastViewedAt)}` : " · not opened yet"}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <section aria-label={cur.name} className="card min-w-0 flex flex-col gap-4" data-client-open={cur.id}>
            <div>
              <h2 className="font-mono font-bold text-lg leading-snug m-0 break-words">{cur.name}</h2>
              <p className="text-2xs text-[var(--mute)] m-0 mt-0.5">{cur.views ? `Opened ${cur.views} ${cur.views === 1 ? "time" : "times"}${cur.lastViewedAt ? `, last ${fmt(cur.lastViewedAt)}` : ""}` : "Not opened yet"}</p>
            </div>

            <div id="link">
              <h3 className={H}>Their link</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <input readOnly value={url} className="flex-1 min-w-40 font-code text-2xs" aria-label="The link to send" data-client-url="" />
                <CopyButton text={url} label="Copy" />
                <a href={url} target="_blank" rel="noopener noreferrer" className="btn sm"><ExternalLink className="w-3.5 h-3.5" /> Open</a>
              </div>
              <p className="text-2xs text-[var(--mute)] mt-1 mb-0">Send it once: it stays the same and has no last day. Anyone who has it can read this page and answer.</p>
              <details className="mt-1 text-2xs">
                <summary className="cursor-pointer text-[var(--mute)]">It reached the wrong person?</summary>
                <form action={newClientLinkAction} className="mt-1.5 flex flex-wrap items-center gap-2" data-client-renew="">
                  <input type="hidden" name="id" value={cur.id} />
                  <span>A new link stops this one at once. What waits for them moves over.</span>
                  <SubmitButton className="btn sm" pendingText="Making…">Make a new link</SubmitButton>
                </form>
              </details>
            </div>

            <div data-client-waiting={here.items.length}>
              <h3 className={H}>Waiting for their answer ({here.items.length})</h3>
              {here.items.length ? <ul className="m-0 p-0 list-none">{here.items.map((i) => row(i, `until ${fmt(i.expiresAt)}`))}</ul> : <p className="text-xs text-[var(--mute)] m-0">Nothing. Send something below, or use Ask a client on a post or an article.</p>}
              {here.stuck.length > 0 && (
                <div className="mt-2 rounded-lg px-3 py-2 text-xs" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-client-stuck="">
                  <b>{here.stuck.length} not shown to them.</b> Whoever sent {here.stuck.length === 1 ? "it" : "them"} is no longer an admin here, and an answer acts in the sender&apos;s name. Take {here.stuck.length === 1 ? "it" : "them"} back, then send again.
                  <ul className="m-0 mt-1 p-0 list-none">{here.stuck.map((i) => row(i, "not shown"))}</ul>
                </div>
              )}
            </div>

            {unsent.length > 0 && (
              <form action={sendWaitingToClientAction} data-client-send={unsent.length}>
                <input type="hidden" name="id" value={cur.id} />
                <h3 className={H}>Waiting here, with no client yet ({unsent.length})</h3>
                <ul className="m-0 p-0 list-none max-h-72 overflow-y-auto">
                  {unsent.map((i) => (
                    <li key={i.id} className="border-t border-[var(--line)]">
                      <label className="flex items-start gap-2 py-2 cursor-pointer">
                        <input type="checkbox" name="pick" value={`${i.kind === "post-approval" ? "post" : "article"}:${i.id}`} className="mt-0.5 shrink-0" />
                        <span className="min-w-0">
                          <span className="block text-sm break-words">{i.title}</span>
                          <span className="block text-2xs text-[var(--mute)]">{itemLine(i, now, fmt)}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <label className="text-xs flex items-center gap-1.5">
                    They have
                    <select name="days" defaultValue="7" className="text-xs">{APPROVAL_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
                  </label>
                  <SubmitButton className="btn primary sm" pendingText="Sending…"><Send className="w-3.5 h-3.5" /> Put the ticked ones on their page</SubmitButton>
                </div>
                <p className="text-2xs text-[var(--mute)] mt-1 mb-0">Tick only what this client should see. {tellsClient(cur) ? "They get one email with their link a few minutes later." : "No email goes out: they see it when they open their link."} The engine won&apos;t publish an article while it waits for them.</p>
              </form>
            )}

            <form action={saveClientAction} className="flex flex-col gap-2 text-xs" key={`${cur.id}:${cur.updatedAt.getTime()}`} data-client-save="">
              <input type="hidden" name="id" value={cur.id} />
              <h3 className={`${H} !mb-0`}>Details and reports</h3>
              <div className="flex flex-wrap gap-2">
                <label className="flex flex-col gap-0.5 flex-1 min-w-48"><span className="text-[var(--mute)]">Name</span><input name="name" required maxLength={80} defaultValue={cur.name} /></label>
                <label className="flex flex-col gap-0.5 flex-1 min-w-48"><span className="text-[var(--mute)]">Email (for reports, and for word that something waits)</span><input name="email" type="email" maxLength={200} defaultValue={cur.email ?? ""} /></label>
              </div>
              <div data-client-notify={cur.notifySince ? "on" : "off"}>
                <label className="flex items-start gap-1.5"><input type="checkbox" name="notify" defaultChecked={!!cur.notifySince} className="mt-0.5 shrink-0" /><span>Email them when you send them something, and once more in the last day before it runs out</span></label>
                <p className="text-2xs text-[var(--mute)] m-0 mt-0.5 pl-5">It goes about five minutes after you send, with their link; several things sent together make one email. Only for what you send after you tick this.</p>
                {cur.notifyResult && cur.notifiedAt && <p className="text-2xs m-0 mt-0.5 pl-5" style={{ color: cur.notifyResult.includes("not delivered") ? "var(--amber-on)" : "var(--mute)" }} data-client-notice="">{cur.notifyResult} · {fmt(cur.notifiedAt)}</p>}
              </div>
              <fieldset>
                <legend className="text-[var(--mute)] mb-1">Reports they may read</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                  {reports.map((r) => (
                    <label key={r.key} className="flex items-center gap-1.5 min-w-0"><input type="checkbox" name="report" value={r.key} defaultChecked={mayRead.includes(r.key)} className="shrink-0" /><span className="truncate">{r.name}</span></label>
                  ))}
                </div>
              </fieldset>
              <p className="text-2xs text-[var(--mute)] m-0">To email one of these on a schedule, open the report and use Email this report on a schedule. Unticking a report here also stops its emails to them.</p>
              <div><SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton></div>
            </form>

            {answers.length > 0 && (
              <div data-client-answers={answers.length}>
                <h3 className={H}>What they answered</h3>
                <ul className="m-0 p-0 list-none">
                  {answers.map((a) => (
                    <li key={a.id} className="py-1.5 border-t border-[var(--line)] text-xs">
                      <span className="break-words">{a.answeredTitle ?? (a.kind === "article-approval" ? "An article" : "A post")}</span>
                      <span className="text-[var(--mute)]"> · {isAnswer(a.answer) ? ANSWER_TEAM[a.answer] : ""}{a.answeredAt ? ` ${fmt(a.answeredAt)}` : ""}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="border-t border-[var(--line)] pt-3">
              <DeleteButton kind="clientPage" id={cur.id} name={cur.name} label="Remove this client" verb="Remove" returnTo={clientsHref()} warning="Their link stops working and nothing more is emailed to them. What they answered stays in the audit log." />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
