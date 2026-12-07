"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search, ChevronRight, ChevronDown, X } from "lucide-react";
import type { Role } from "@prisma/client";
import { HELP_CATEGORIES } from "@/lib/help";
import {
  answerHref, answersOf, askElsieText, helpHref, helpView, readHelpParams, MAX_QUERY, WHATS_NEW_TOPIC,
  type HelpParams,
} from "@/lib/help-search";
import { canFollow, whoCanFix } from "@/lib/role-links";
import { RoleLink } from "@/components/RoleLink";
import { SubmitButton } from "@/components/SubmitButton";
import { setGuideEnabledAction, startTourAction } from "@/app/actions/guide";

// Help's search, list, open answer and folds (the "Help" mock-up). The view lives in the address: typing replaces
// it, picking a topic or an answer adds a step, so Back closes the answer. lib/help-search.ts holds the rules.

const ANSWERS = answersOf(HELP_CATEGORIES);

const QUICK_START: Array<[string, string[]]> = [
  ["Setting the app up", ["Settings → Keys: paste a Claude or Gemini key", "Settings → Workspace: pick the default model (only models with a key are offered)", "Settings → Connections: social accounts and a mailbox", "Settings → Keys → Storage: Google Drive, not the server’s disk (the platform operator)"]],
  ["New creator", ["Ideas → Topics: add two or three Topics", "Channels: link your YouTube channel", "Approve the ideas you want on the Ideas board", "Press Write, then run the agent"]],
  ["Publishing regularly", ["Settings → Schedule: posting slots and time zone", "Social posts → Compose: write once, pick the accounts", "Add drafts to the queue: they take the next free slot", "Social posts → Sent: each network’s result"]],
  ["Agency or team lead", ["Settings → People: invite the team", "One workspace per client, so keys stay apart", "Each channel picks its own model and template", "Follow the work on the Production board"]],
];

const SHORTCUTS: Array<[string, string]> = [
  ["Ctrl + /", "Open Elsie, on any page"],
  ["Ctrl + K", "Search pages, your work and these answers"],
  ["/", "Search the answers, on this page"],
  ["Esc", "Close a window, or put the tour away"],
];

const BTN = "btn inline-flex items-center gap-1.5 min-h-11 no-underline";
const SMALL = "btn sm inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 no-underline";
const TAB = "inline-flex items-center min-h-11 px-3.5 border-b-[3px] text-sm no-underline";

type Tour = { id: string; label: string; blurb: string };

export function HelpClient({ role, initial, tours, tourOn }: { role: Role; initial: HelpParams; tours: Tour[]; tourOn: boolean }) {
  const [params, setParams] = useState<HelpParams>(initial);
  const [quick, setQuick] = useState(0);
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  const box = useRef<HTMLInputElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const view = useMemo(() => helpView(params, HELP_CATEGORIES, ANSWERS), [params]);
  const whatsNew = params.cat === WHATS_NEW_TOPIC;

  /** Show a view and put it in the address: "replace" while typing, "push" for a step Back should undo. */
  const go = (next: HelpParams, how: "push" | "replace" = "push") => {
    setParams(next);
    setCopied("");
    const href = helpHref(next);
    if (how === "push") window.history.pushState(null, "", href);
    else window.history.replaceState(null, "", href);
  };

  // Back and Forward: read the address again.
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== "/help") return;
      const sp = new URLSearchParams(window.location.search);
      setParams(readHelpParams({ q: sp.get("q"), cat: sp.get("cat"), a: sp.get("a") }, HELP_CATEGORIES, ANSWERS));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // The old page's #faq-… links open their answer.
  useEffect(() => {
    if (initial.a || !window.location.hash.startsWith("#faq-")) return;
    const found = readHelpParams({ hash: window.location.hash }, HELP_CATEGORIES, ANSWERS).a;
    if (found) {
      const next = { ...initial, a: found };
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the #hash reaches only the browser, after the first paint
      setParams(next);
      window.history.replaceState(null, "", helpHref(next));
    }
  }, [initial]);

  // "/" puts the cursor in the search, unless someone is already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      box.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // An answer opened below the list (a phone, a narrow window) is brought into view.
  const openId = view.open?.id ?? null;
  useEffect(() => {
    if (!openId || !pane.current) return;
    const top = pane.current.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight - 120) pane.current.scrollIntoView({ block: "start" });
  }, [openId]);

  const askElsie = () => window.dispatchEvent(new CustomEvent("assistant:draft", { detail: askElsieText(params, view.open) }));
  const open = (id: string) => go({ ...params, a: id });
  const copyLink = (id: string) => {
    const url = `${window.location.origin}${answerHref(id)}`;
    if (!navigator.clipboard) { setCopied("failed"); return; }
    navigator.clipboard.writeText(url).then(() => setCopied("done"), () => setCopied("failed"));
  };
  // The action first, Elsie after: her first step may open another page, and an action still in flight lands its
  // answer on THIS page and undid that (found checking it locally, 2026-12-07).
  const [starting, setStarting] = useState<string | null>(null);
  const takeTour = async (id: string) => {
    setStarting(id);
    await startTourAction(id).catch(() => null);
    setStarting(null);
    window.dispatchEvent(new CustomEvent("elsie:tour", { detail: id }));
  };
  const topicOf = (id: string) => HELP_CATEGORIES.find((c) => c.id === id);

  return (
    <div className="w-full flex flex-col gap-3.5" data-help-page>
      <nav aria-label="Help" className="flex flex-wrap items-stretch gap-0.5 border-b border-[var(--line-2)]">
        <a
          href="/help"
          aria-current={whatsNew ? undefined : "page"}
          onClick={(e) => { e.preventDefault(); go({ q: "", cat: null, a: null }); }}
          className={`${TAB} ${whatsNew ? "border-transparent font-semibold text-[var(--slate)]" : "border-[var(--accent)] font-bold text-[var(--ink)]"}`}
        >
          Help
        </a>
        <Link href="/help/guide" className={`${TAB} border-transparent font-semibold text-[var(--slate)]`}>Owner&apos;s guide</Link>
        <a
          href={`/help?cat=${WHATS_NEW_TOPIC}`}
          aria-current={whatsNew ? "page" : undefined}
          onClick={(e) => { e.preventDefault(); go({ q: "", cat: WHATS_NEW_TOPIC, a: null }); }}
          className={`${TAB} ${whatsNew ? "border-[var(--accent)] font-bold text-[var(--ink)]" : "border-transparent font-semibold text-[var(--slate)]"}`}
          data-help-tab="whats-new"
        >
          What&apos;s new
        </a>
        <span className="flex-1" />
        <div className="flex items-center pb-1.5">
          <button type="button" onClick={askElsie} className="btn primary min-h-11 px-4 font-bold" data-help-primary>Ask Elsie</button>
        </div>
      </nav>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-mono text-2xl font-bold m-0">{whatsNew ? "What's new" : "Help"}</h1>
        <p className="m-0 text-sm text-[var(--slate)]">
          {whatsNew
            ? "What changed in Publisher lately, newest first. The Inbox says when there is something you haven't seen."
            : `${view.total} answers about Publisher. Type what you want to do, or ask Elsie.`}
        </p>
      </div>

      <div role="search" className="card !py-2 flex flex-wrap items-center gap-2.5" data-help-search>
        <Search className="w-4 h-4 shrink-0 text-[var(--slate)]" aria-hidden />
        <input
          ref={box}
          type="search"
          aria-label="Search the answers"
          aria-keyshortcuts="/"
          value={params.q}
          onChange={(e) => go({ ...params, q: e.target.value.slice(0, MAX_QUERY) }, "replace")}
          placeholder="Search the answers, e.g. switch channel, approve a post, dark mode"
          className="flex-[1_1_16rem] min-w-0 min-h-11 bg-transparent border-0 focus:outline-none text-base"
        />
        <kbd className="px-1.5 py-px rounded-md bg-[var(--zebra)] text-[var(--slate)] text-2xs font-bold font-sans">/</kbd>
        <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--slate)]">
          In
          <select
            aria-label="Which topic"
            value={params.cat ?? "all"}
            onChange={(e) => go({ ...params, cat: e.target.value === "all" ? null : e.target.value })}
            className="min-h-11 px-2.5 border border-[var(--line-2)] rounded-lg bg-[var(--card)] text-[var(--ink)] text-sm min-w-[12rem]"
          >
            <option value="all">Every topic</option>
            {HELP_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        {params.q.trim() && <span className="text-xs font-bold text-[var(--slate)]" data-help-count>{view.countLine}</span>}
      </div>

      <div className="flex flex-wrap items-start gap-3.5">
        <section aria-label={view.browsing ? "Topics" : "Answers"} className="card !p-1.5 flex flex-col flex-[2_1_22rem] min-w-0" data-help-list>
          {view.browsing && (
            <>
              <h2 className="mx-2 mt-1.5 mb-1 text-sm font-bold text-[var(--slate)]">Browse by topic</h2>
              {view.topics.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => go({ ...params, cat: t.id })}
                  className="flex items-center gap-2.5 min-h-11 px-2.5 rounded-lg text-left text-sm font-semibold text-[var(--ink)] hover:bg-[var(--zebra)]"
                  data-help-topic={t.id}
                >
                  <span aria-hidden className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: t.color }} />
                  <span className="flex-1">{t.label}</span>
                  <span className="px-2 py-px rounded-full bg-[var(--zebra)] text-[var(--slate)] text-2xs font-bold">{t.n}</span>
                </button>
              ))}
            </>
          )}

          {!view.browsing && view.groups.map((g) => (
            <div key={g.id} className="flex flex-col">
              <h2 className="flex items-center gap-2 mx-2 mt-2.5 mb-1 text-sm font-bold text-[var(--slate)]">
                <span aria-hidden className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: g.color }} />
                {g.label}
              </h2>
              {g.answers.map((x) => {
                const on = view.open?.id === x.id;
                return (
                  <a
                    key={x.id}
                    href={helpHref({ ...params, a: x.id })}
                    aria-current={on ? "true" : undefined}
                    onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(x.id); }}
                    className={`flex items-center gap-2 min-h-11 px-2.5 py-1.5 rounded-lg text-left text-sm leading-snug text-[var(--ink)] no-underline ${on ? "font-bold bg-[var(--accent-soft)]" : "font-medium hover:bg-[var(--zebra)]"}`}
                    data-help-answer={x.id}
                  >
                    <span className="flex-1">{x.q}</span>
                    <ChevronRight className="w-4 h-4 shrink-0 text-[var(--slate)]" aria-hidden />
                  </a>
                );
              })}
            </div>
          ))}

          {!view.browsing && params.cat && !params.q.trim() && view.groups.length > 0 && (
            <div className="px-1.5 pt-2 pb-1">
              <button type="button" onClick={() => go({ ...params, cat: null })} className={SMALL}>All topics</button>
            </div>
          )}

          {view.noMatch && (
            <div className="flex flex-col gap-2 p-3" data-help-nomatch>
              <p className="m-0 text-sm font-semibold">{view.noMatchLine}</p>
              <p className="m-0 text-sm text-[var(--slate)]">Try a shorter word, or ask Elsie: she knows every answer here and can look at your workspace.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={askElsie} className={SMALL}>Ask Elsie instead</button>
                <button type="button" onClick={() => go({ q: "", cat: null, a: params.a })} className={SMALL}>Clear the search</button>
              </div>
            </div>
          )}
        </section>

        <div ref={pane} className="flex-[3_1_32rem] min-w-0 flex flex-col gap-3 scroll-mt-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          {view.open ? (
            <article aria-labelledby="help-answer-q" className="card flex flex-col gap-3" data-help-open={view.open.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-bold whitespace-nowrap bg-[var(--zebra)] text-[var(--slate)]">
                  <span aria-hidden className="w-2 h-2 mr-1.5 rounded-full" style={{ background: topicOf(view.open.topic)?.color }} />
                  {topicOf(view.open.topic)?.label}
                </span>
                <span className="flex-1" />
                <button type="button" onClick={() => copyLink(view.open!.id)} className={SMALL} aria-live="polite">
                  {copied === "done" ? "Link copied" : copied === "failed" ? "Couldn't copy: the address bar has it" : "Copy a link to it"}
                </button>
                <button type="button" onClick={() => go({ ...params, a: null })} className={SMALL} aria-label="Close this answer">
                  <X className="w-3.5 h-3.5" aria-hidden /> Close
                </button>
              </div>
              <h2 id="help-answer-q" className="m-0 text-lg font-bold leading-snug">{view.open.q}</h2>
              <div className="m-0 text-base leading-[1.65] text-[var(--ink)] max-w-[68ch] whitespace-pre-wrap">{inlineMarkdown(view.open.a)}</div>
              {view.open.links.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {/* A page this role can't open says who can, instead of bouncing to /forbidden (SHL-07). */}
                  {view.open.links.map((l) => canFollow(l.href, role) ? (
                    <Link key={l.href} href={l.href} className={BTN}>{l.label.replace(/\s*→\s*$/, "")}</Link>
                  ) : (
                    <span key={l.href} className="text-xs text-[var(--slate)] self-center">
                      {l.label.replace(/\s*→\s*$/, "")}: {whoCanFix(l.href).replace(/\.$/, "").toLowerCase()}
                    </span>
                  ))}
                </div>
              )}
              {view.open.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5" aria-label="Also found by">
                  {view.open.tags.map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-full bg-[var(--zebra)] text-[var(--slate)] text-2xs font-semibold">{t}</span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--line)]">
                <span className="text-sm text-[var(--slate)]">Not quite it?</span>
                <button type="button" onClick={askElsie} className={SMALL}>Ask Elsie about this</button>
              </div>
            </article>
          ) : (
            <section aria-labelledby="help-start" className="card flex flex-col gap-3" data-help-start>
              <h2 id="help-start" className="m-0 text-lg font-bold">Start here</h2>
              <p className="m-0 text-sm leading-relaxed">
                Publisher turns research into content, publishes it, and measures what happened, for one company or several.
                You don&apos;t have to use all of it: many people only ever use Social posts, or only Articles.
              </p>
              <ol className="m-0 pl-5 flex flex-col gap-1.5 text-sm leading-normal">
                <li><b>Set up:</b> an AI key so writing works, and the accounts you publish to. <span className="text-[var(--slate)]">Settings → Keys, Connections.</span></li>
                <li><b>Say what you&apos;re about:</b> Brand for the company, a Channel for video. <span className="text-[var(--slate)]">Brand, Channels.</span></li>
                <li><b>Find something worth saying:</b> Research finds what beat its own average; those become Ideas. <span className="text-[var(--slate)]">Research, Ideas.</span></li>
                <li><b>Make it:</b> articles, social posts or video scripts. <span className="text-[var(--slate)]">Articles, Social posts, Video.</span></li>
                <li><b>Publish it:</b> now, at a time you pick, or into a posting slot.</li>
                <li><b>See what happened.</b> <span className="text-[var(--slate)]">Measure.</span></li>
              </ol>
              <div className="flex flex-col gap-2 p-3 rounded-xl bg-[var(--zebra)]">
                <div role="group" aria-label="Quick start for" className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[var(--slate)]">Quick start for</span>
                  {QUICK_START.map(([label], i) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={quick === i}
                      onClick={() => setQuick(i)}
                      className="min-h-10 px-3 rounded-lg border-[1.5px] text-sm font-semibold text-[var(--ink)]"
                      style={quick === i ? { borderColor: "var(--accent)", background: "var(--accent-soft)" } : { borderColor: "var(--line-2)", background: "var(--card)" }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <ol className="m-0 pl-5 flex flex-col gap-1 text-sm leading-normal">
                  {QUICK_START[quick][1].map((s) => <li key={s}>{s}</li>)}
                </ol>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div className="border border-[var(--line)] rounded-lg px-3 py-2">
                  <div className="text-sm font-semibold mb-0.5">Hover anything you don&apos;t recognise</div>
                  <div className="text-xs text-[var(--slate)] leading-snug">Every rail entry explains itself on hover, and so does a control with a small ? beside it. Keyboard focus shows the same words.</div>
                </div>
                <div className="border border-[var(--line)] rounded-lg px-3 py-2">
                  <div className="text-sm font-semibold mb-0.5">If the writing looks fake, it probably is</div>
                  <div className="text-xs text-[var(--slate)] leading-snug">
                    With no working AI key the app writes placeholder text instead of failing. Keys belong to each workspace:{" "}
                    <RoleLink href="/admin/api-keys" role={role} className="underline">Settings → Keys</RoleLink>.
                  </div>
                </div>
              </div>
              <div><Link href="/help/guide" className={SMALL}>Read the owner&apos;s guide</Link></div>
            </section>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-3.5">
        <details className="card !p-0 flex-[1_1_26rem] min-w-0 group" data-help-fold="keys">
          <summary className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-h-12 px-3.5 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="text-sm font-bold">Keyboard shortcuts</span>
            <span className="text-xs text-[var(--slate)] flex-1">{SHORTCUTS.length} keys that work on every page</span>
            <ChevronDown className="w-4 h-4 text-[var(--slate)] transition group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="m-0 px-3.5 pb-2 list-none">
            {SHORTCUTS.map(([keys, does]) => (
              <li key={keys} className="flex items-center gap-3 min-h-10 border-t border-[var(--line)] text-sm">
                <kbd className="px-1.5 py-px rounded-md bg-[var(--zebra)] text-[var(--slate)] text-2xs font-bold font-sans whitespace-nowrap">{keys}</kbd>
                <span>{does}</span>
              </li>
            ))}
            <li className="pt-1.5 text-xs text-[var(--slate)] border-t border-[var(--line)]">On a Mac, ⌘ instead of Ctrl.</li>
          </ul>
        </details>
        {tours.length > 0 && (
          <details className="card !p-0 flex-[1_1_26rem] min-w-0 group" data-help-fold="tours">
            <summary className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-h-12 px-3.5 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <span className="text-sm font-bold">Tours Elsie can give</span>
              <span className="text-xs text-[var(--slate)] flex-1">{tours.length} short tour{tours.length === 1 ? "" : "s"}, about a minute each</span>
              <ChevronDown className="w-4 h-4 text-[var(--slate)] transition group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="m-0 px-3.5 pb-2 list-none">
              {tours.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2.5 min-h-12 py-1.5 border-t border-[var(--line)]">
                  <span className="flex-[1_1_15rem] flex flex-col gap-px">
                    <span className="text-sm font-bold">{t.label}</span>
                    <span className="text-xs text-[var(--slate)]">{t.blurb}</span>
                  </span>
                  {tourOn && (
                    <button type="button" onClick={() => void takeTour(t.id)} disabled={starting !== null} className={SMALL} data-help-tour={t.id}>
                      {starting === t.id ? "Starting…" : "Take it"}
                    </button>
                  )}
                </li>
              ))}
              {!tourOn && (
                <li className="flex flex-wrap items-center gap-2.5 py-2 border-t border-[var(--line)]">
                  <span className="flex-[1_1_15rem] text-xs text-[var(--slate)]">The guided tour is turned off, so none of these can start.</span>
                  <form action={setGuideEnabledAction}>
                    <input type="hidden" name="on" value="1" />
                    <SubmitButton className={SMALL} pendingText="Turning it on…">Turn the tour on</SubmitButton>
                  </form>
                </li>
              )}
            </ul>
          </details>
        )}
      </div>

      <p className="m-0 -mt-1 text-xs text-[var(--slate)]">
        Light or dark, and the size of everything on screen, are in <Link href="/settings#appearance" className="underline">your profile</Link>.
      </p>
    </div>
  );
}

/** **bold** and `code` in an answer, without a Markdown renderer for a few marks. */
function inlineMarkdown(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<b key={key++}>{m[1]}</b>);
    else if (m[2]) parts.push(<code key={key++} className="font-mono bg-[var(--zebra)] px-1 rounded">{m[2]}</code>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
