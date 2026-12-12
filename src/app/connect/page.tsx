import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plug, ShieldAlert } from "lucide-react";
import { allowAppAction, connectAsSomeoneElseAction } from "@/app/actions/connect-app";
import { SubmitButton } from "@/components/SubmitButton";
import { getCurrentUser, isPlatformOperator, requireUser } from "@/lib/acl";
import { AppRefused } from "@/lib/mcp/clients";
import { MCP_PATH } from "@/lib/mcp/connect";
import { CONNECT_PATH } from "@/lib/mcp/metadata";
import { backTo, CONNECTIONS_MAX, readAsk, whoAsks } from "@/lib/mcp/signin";
import { PRODUCT } from "@/lib/product";
import { getPublicUrl } from "@/lib/public-url";
import { hit } from "@/lib/rate-limit";
import { workspaceHold } from "@/lib/workspace-hold";

/**
 * /connect (2026-12-12, the owner's "Yes, build it"): an AI app sends a person here to be let in, and they choose the
 * workspace and whether it may write. The app's side is lib/mcp/signin.ts and /api/mcp/oauth; the yes is
 * `allowAppAction`.
 *
 * ⚠ Anyone can send someone here from an app they made up, with any name on it. So the page leads with the SITE the person
 * goes back to, which can't be faked, and says when Publisher doesn't know it. A known one can still be someone else's
 * ChatGPT, asking through a link they sent: hence "only if you started this there yourself". An app that can't be
 * checked is never sent anywhere.
 *
 * ⚠ OUTSIDE the `(app)` group, like /on-hold: that layout picks a workspace, and here that is the question.
 */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Connect an app · ${PRODUCT}`, robots: { index: false } };

function Card({ title, children, tone = "accent" }: { title: string; children: React.ReactNode; tone?: "accent" | "amber" }) {
  const Icon = tone === "amber" ? ShieldAlert : Plug;
  return (
    <main className="min-h-screen grid place-items-center p-4 sm:p-6">
      <div className="card w-full max-w-lg" data-connect-app>
        <div className="flex items-center gap-3 mb-3">
          <span className="w-11 h-11 rounded-2xl grid place-items-center shrink-0" style={{ background: `var(--${tone}-soft)`, color: `var(--${tone}-on)` }} aria-hidden>
            <Icon className="w-5 h-5" strokeWidth={2.25} />
          </span>
          <h1 className="font-mono font-bold text-xl leading-tight m-0 min-w-0 break-words">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}

const quiet = "text-sm text-[var(--mute)] leading-relaxed m-0";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { stopped, ...given } = await searchParams;
  // The request as the app wrote it: something said twice stays twice, and readAsk refuses it.
  const q = new URLSearchParams(Object.entries(given).flatMap(([k, v]) => (Array.isArray(v) ? v : [v ?? ""]).map((x) => [k, x] as [string, string])));
  const query = q.toString();
  if (query.length > 8000) return <Card title="This link is too long" tone="amber"><p className={quiet}>Start again from the app you came from.</p></Card>;
  if (!(await getCurrentUser())) redirect(`/signin?next=${encodeURIComponent(`${CONNECT_PATH}${query ? `?${query}` : ""}`)}`);
  const user = await requireUser();

  if (!q.has("client_id")) {
    return (
      <Card title="Connect an AI app">
        <p className={quiet}>ChatGPT, Claude and other AI apps open this page when you connect them to {PRODUCT}. Start in the app: the steps are in Settings → API tokens.</p>
        <div className="mt-4"><Link href="/admin/api-tokens" className="btn primary">See the steps</Link></div>
      </Card>
    );
  }
  if (!(await hit("appAsksPerUser", user.id)).ok) return <Card title="Too many tries in a row" tone="amber"><p className={quiet}>Wait a few minutes, then start again from the app.</p></Card>;

  const site = await getPublicUrl();
  let read: Awaited<ReturnType<typeof readAsk>>;
  try {
    read = await readAsk(q, `${site}${MCP_PATH}`);
  } catch (e) {
    if (!(e instanceof AppRefused)) throw e;
    return (
      <Card title="Publisher can't let this app in" tone="amber">
        <p className={quiet} data-app-refused>{e.message}</p>
        <p className={`${quiet} mt-2`}>Nothing was shared. You can close this page.</p>
      </Card>
    );
  }
  const { ask, problem } = read;
  const who = whoAsks(ask);
  const name = who.known ?? (who.local ? "an app on this computer" : who.host);
  const no = backTo(ask.redirectUri, site, problem ? { error: problem.code, error_description: problem.message, state: ask.state } : { error: "access_denied", error_description: "The person said no", state: ask.state });
  if (problem) {
    return (
      <Card title={`${who.known ?? who.says} asked for something Publisher can't do`} tone="amber">
        <p className={quiet}>{problem.message}. Nothing was shared.</p>
        <div className="mt-4"><a href={no} className="btn primary" data-back-to-app>Back to {who.known ?? who.says}</a></div>
      </Card>
    );
  }

  // Letting an app in is an admin's to do, like making a token. A workspace on hold is closed to everyone but the operator.
  const operator = isPlatformOperator(user.email);
  const mine = user.memberships.filter((m) => m.status === "active" && m.role === "ADMIN");
  const open = [];
  for (const m of mine) if (operator || !(await workspaceHold(m.workspaceId))) open.push(m.workspace);
  open.sort((a, b) => a.name.localeCompare(b.name));
  const notYou = (
    <form action={connectAsSomeoneElseAction} className="flex flex-wrap items-baseline gap-x-2 text-xs text-[var(--mute)] mb-3">
      <input type="hidden" name="q" value={query} />
      <span className="min-w-0 break-words">Signed in as <b>{user.email}</b></span>
      <SubmitButton className="underline bg-transparent border-0 p-0 text-xs text-[var(--accent-on)] cursor-pointer" pendingText="Signing out…">Use another account</SubmitButton>
    </form>
  );
  if (!open.length) {
    return (
      <Card title={`Connect ${name}?`} tone="amber">
        {notYou}
        <p className={quiet} data-no-workspace>{mine.length ? "The workspaces you are an admin of are on hold, so an app can't be connected to them." : "Only a workspace's admin can connect an AI app, and you aren't an admin of any. Ask one to connect it, or to make you an admin under Settings → People."}</p>
        <div className="mt-4"><a href={no} className="btn primary">Back to {who.known ?? who.says}</a></div>
      </Card>
    );
  }

  const choice = "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2.5 cursor-pointer has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--accent-soft)]";
  return (
    <Card title={`Connect ${name}?`}>
      {notYou}
      {(stopped === "pick" || stopped === "full") && <p className="text-sm rounded-lg px-3 py-2 m-0 mb-3" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }} role="alert">{stopped === "pick" ? "Pick the workspace first." : `That workspace has ${CONNECTIONS_MAX} AI apps signed in already. Sign one out under Settings → API tokens, then try again.`}</p>}
      <p className={quiet} data-who-asks>
        {who.known ? <>{who.known} wants to work in {PRODUCT} for you. You go back to <b className="text-[var(--ink)]">{who.host}</b>, its own site. Allow it only if you started this there yourself.</>
          : who.local ? <>It says it is <b className="text-[var(--ink)]">{who.says}</b>, running on the computer you are using now.</>
          : <>It calls itself <b className="text-[var(--ink)]">{who.says}</b>. You go back to <b className="text-[var(--ink)]">{who.host}</b>.</>}
      </p>
      {!who.known && (
        <p className="text-sm rounded-lg px-3 py-2 m-0 mt-3" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-unknown-app>
          {who.local ? "Allow it only if you are connecting it yourself, right now." : `Publisher doesn't know ${who.host}, and an app can call itself anything. Allow it only if you are connecting it yourself, right now, and you trust that site.`}
        </p>
      )}
      <form action={allowAppAction} className="flex flex-col gap-3 mt-4">
        <input type="hidden" name="q" value={query} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Workspace</span>
          {open.length === 1 ? (
            <><input type="hidden" name="workspaceId" value={open[0].id} /><span data-only-workspace>{open[0].name}</span></>
          ) : (
            <select name="workspaceId" required defaultValue="" className="w-full border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm">
              <option value="" disabled>Pick one…</option>
              {open.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <span className="text-xs text-[var(--mute)]">It can only see this one. To use another, connect it again.</span>
        </label>
        <fieldset className="flex flex-col gap-2 border-0 p-0 m-0 text-sm">
          <legend className="font-semibold p-0 mb-1">What it may do</legend>
          {!ask.readOnly && (
            <label className={choice}>
              <input type="radio" name="access" value="write" defaultChecked className="mt-1" />
              <span><b>Read and write.</b> Look things up, add ideas, and draft articles, posts and scripts.</span>
            </label>
          )}
          <label className={choice}>
            <input type="radio" name="access" value="read" defaultChecked={ask.readOnly} className="mt-1" />
            <span><b>Read only.</b> Look things up and change nothing.{ask.readOnly ? " This is all it asked for." : ""}</span>
          </label>
        </fieldset>
        <p className="text-xs text-[var(--mute)] leading-relaxed m-0">
          What it looks up is sent to it. What it makes waits for a person: it can&apos;t approve, publish, schedule, send, or change settings or people. It works as you, and you can sign it out any time under Settings → API tokens.
        </p>
        <div className="flex flex-wrap gap-2">
          <SubmitButton className="btn primary" pendingText="Connecting…">Allow</SubmitButton>
          <a href={no} className="btn" data-say-no>Don&apos;t allow</a>
        </div>
      </form>
    </Card>
  );
}
