import Link from "next/link";
import { requireRole } from "@/lib/acl";
import { SubmitButton } from "@/components/SubmitButton";
import { getPostingTimeZone, formatInZone } from "@/lib/social/slots";
import { EVENT_LABEL, HOOK_EVENTS, MAX_HOOKS, shownAddress, type HookEvent } from "@/lib/outgoing/events";
import { loadHooks, recentDeliveries, type Delivery } from "@/lib/outgoing/send";
import { addHookAction, newHookSecretAction, removeHookAction, saveHookAction, switchHookAction, testHookAction } from "@/app/actions/outgoing";

/**
 * Settings → Other tools (roadmap step 5, 2026-12-26): addresses that are told when an article or a post goes out or
 * fails — Zapier, Make, a client's own system. Admins only: the signing secret is shown to them on request.
 */

export const dynamic = "force-dynamic";

function Events({ picked }: { picked: readonly HookEvent[] }) {
  return (
    <fieldset className="flex flex-col gap-1.5 border-0 p-0 m-0">
      <legend className="text-xs font-semibold p-0 mb-1.5">What it is told</legend>
      {HOOK_EVENTS.map((e) => (
        <label key={e} className="flex items-start gap-2 text-xs">
          <input type="checkbox" name={`e_${e}`} defaultChecked={picked.includes(e)} className="mt-0.5" />
          <span>{EVENT_LABEL[e]} <span className="font-code text-2xs text-[var(--mute)]">{e}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

function Deliveries({ rows, tz }: { rows: Delivery[]; tz: string }) {
  if (!rows.length) return <p className="text-xs text-[var(--mute)] m-0">Nothing has been sent there yet, apart from tests.</p>;
  const word = { sent: "Sent", waiting: "Not through yet", failed: "Gave up" } as const;
  const tone = { sent: "var(--green-on)", waiting: "var(--amber-on)", failed: "var(--rose-on)" } as const;
  return (
    <ul className="list-none m-0 p-0 flex flex-col gap-1">
      {rows.map((d) => (
        <li key={d.id} className="text-xs flex flex-wrap gap-x-2">
          <span className="text-[var(--mute)]">{formatInZone(d.at, tz)}</span>
          <span className="font-code">{d.type}</span>
          <span className="font-semibold" style={{ color: tone[d.state] }}>{word[d.state]}</span>
          {d.note && d.state !== "sent" ? <span className="text-[var(--mute)] basis-full">{d.note}{d.nextTry ? ` Next try ${formatInZone(d.nextTry, tz)}.` : ""}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export default async function OtherToolsPage({ searchParams }: { searchParams: Promise<{ secret?: string }> }) {
  const { workspace } = await requireRole("ADMIN");
  const { secret } = await searchParams;
  const [hooks, tz] = await Promise.all([loadHooks(workspace.id), getPostingTimeZone(workspace.id)]);
  const recent = await recentDeliveries(workspace.id, hooks.map((h) => h.id));

  return (
    <div className="w-full max-w-3xl">
      <div className="mb-3" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Other tools</h1>
        <p className="text-xs text-[var(--mute)] mt-1 mb-0">
          Tell Zapier, Make or your own system when one of <b>{workspace.name}</b>&apos;s articles or posts goes out or fails.
          To let a program ask Publisher instead, use an <Link href="/admin/api-tokens" className="underline">API token</Link>.
        </p>
      </div>

      {hooks.map((h) => (
        <section key={h.id} className="card mb-4" id={h.id} data-hook={h.about.on ? "on" : "off"}>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="font-mono font-bold text-base m-0">{h.about.name}</h2>
            <span className="text-xs text-[var(--mute)]">{shownAddress(h.url)}{h.about.on ? "" : " · off"}</span>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <form action={testHookAction}><input type="hidden" name="id" value={h.id} /><SubmitButton className="btn sm" pendingText="Sending…">Send a test</SubmitButton></form>
            <form action={switchHookAction}><input type="hidden" name="id" value={h.id} /><SubmitButton className="btn sm" pendingText="Saving…">{h.about.on ? "Turn off" : "Turn on"}</SubmitButton></form>
            {secret === h.id ? null : <Link href={`/admin/other-tools?secret=${h.id}#${h.id}`} className="btn sm">Show the signing secret</Link>}
            <form action={removeHookAction}><input type="hidden" name="id" value={h.id} /><SubmitButton className="btn sm" pendingText="Removing…">Remove</SubmitButton></form>
          </div>
          {secret === h.id ? (
            <div className="mt-3" data-hook-secret="">
              <p className="text-xs m-0 mb-1.5">The signing secret. Give it only to the tool that checks the calls.</p>
              <code className="block text-xs break-all">{h.secret || "It can't be read any more. Make a new one."}</code>
              <div className="flex flex-wrap gap-2 mt-2">
                <form action={newHookSecretAction}><input type="hidden" name="id" value={h.id} /><SubmitButton className="btn sm" pendingText="Making…">Make a new secret</SubmitButton></form>
                <Link href={`/admin/other-tools#${h.id}`} className="btn sm">Hide it</Link>
              </div>
            </div>
          ) : null}
          <div className="mt-3 border-t border-[var(--line)] pt-3">
            <p className="text-xs font-semibold m-0 mb-1.5">Lately</p>
            <Deliveries rows={recent[h.id] ?? []} tz={tz} />
          </div>
          <details className="mt-3 border-t border-[var(--line)] pt-3">
            <summary className="text-xs font-semibold cursor-pointer">Change its name or what it is told</summary>
            <form action={saveHookAction} className="flex flex-col gap-3 mt-3 items-start">
              <input type="hidden" name="id" value={h.id} />
              <input type="text" name="name" required maxLength={60} defaultValue={h.about.name} className="text-xs w-full max-w-xs" aria-label="Name" />
              <Events picked={h.about.events} />
              <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
            </form>
          </details>
        </section>
      ))}

      {hooks.length < MAX_HOOKS ? (
        <section className="card mb-4" id="add">
          <h2 className="font-mono font-bold text-base m-0 mb-1">{hooks.length ? "Add another address" : "Add an address"}</h2>
          <p className="text-xs text-[var(--mute)] m-0 mb-3">
            In Zapier start a Zap with <b>Webhooks by Zapier → Catch Hook</b>; in Make, a scenario with <b>Webhooks → Custom webhook</b>. Copy the address it gives you.
          </p>
          <form action={addHookAction} className="flex flex-col gap-3 items-start" data-hook-add="">
            <label className="text-xs font-semibold w-full max-w-xs flex flex-col gap-1">Name<input type="text" name="name" required maxLength={60} placeholder="Zapier" className="text-xs font-normal" /></label>
            <label className="text-xs font-semibold w-full flex flex-col gap-1">Address<input type="url" name="url" required autoComplete="off" spellCheck={false} placeholder="https://hooks.zapier.com/…" className="text-xs font-normal font-code" /></label>
            <Events picked={HOOK_EVENTS} />
            <SubmitButton className="btn primary sm" pendingText="Adding…">Add and send a test</SubmitButton>
          </form>
        </section>
      ) : <p className="text-xs text-[var(--mute)]">A workspace can have {MAX_HOOKS} addresses. Remove one to add another.</p>}

      <details className="card mb-4">
        <summary className="font-mono font-bold text-sm cursor-pointer">For whoever builds the other end</summary>
        <div className="text-xs mt-2 flex flex-col gap-2">
          <p className="m-0">Each notice is a POST with a JSON body: <code>id</code>, <code>type</code>, <code>at</code>, <code>workspace</code> and <code>data</code>, which holds the article or the post, with its public link and, when it failed, the reason.</p>
          <p className="m-0">The header <code>X-MeYouSocial-Signature: t=…,v1=…</code> proves it came from Publisher: <code>v1</code> is the HMAC-SHA256, in hex, of <code>t</code>, a full stop and the body exactly as received, with the signing secret. Refuse one whose <code>t</code> is more than five minutes from your clock.</p>
          <p className="m-0">Answer with any 2xx status within 10 seconds. Otherwise Publisher tries again, six times over about two hours, then tells this workspace&apos;s admins. The <code>id</code> stays the same, so a repeat can be dropped. Answer 410 to stop them.</p>
          <p className="m-0">The same is written down for programs at <a href="/api/v1" className="underline">/api/v1</a>, with every address Publisher&apos;s API has.</p>
        </div>
      </details>
    </div>
  );
}
