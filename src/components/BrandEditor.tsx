"use client";

import Link from "next/link";
import { HeldNote } from "@/components/HeldNote";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { RichTextEditor } from "@/components/RichTextEditor";
import { KeptNotice } from "@/components/KeptNotice";
import { AiAssist } from "@/components/AiAssist";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { richTextToPlainText } from "@/lib/richtext";
import { IMAGE_STYLES } from "@/lib/social/image-styles";
import { FRAME_LAYOUTS } from "@/lib/social/frame";
import { factSource, type SiteFact } from "@/lib/site-fact";
import { saveBrandAction, type BrandSaveState } from "@/app/actions/brand-hub";
import {
  BRAND_GROUPS,
  FACT_LIMITS,
  brandChanges,
  draftProblems,
  endWithName,
  frameSampleHref,
  groupCards,
  groupForHash,
  hasNewDoc,
  pictureLine,
  readiness,
  saveLine,
  savePayload,
  writerBrief,
  type BrandDraft,
  type BrandFacts,
  type DocDraft,
  type FactDraft,
  type GroupCard,
  type GroupKey,
  type KeptRow,
  type ListKey,
} from "@/lib/brand-summary";

/**
 * Brand (2026-12-06, the owner's "Build Brand"). The page reads the rows; lib/brand-summary.ts holds every rule;
 * this keeps the draft and draws it: seven groups that open one at a time, ONE "Save changes" with the count of
 * what is unsaved, and two previews of what the draft comes to — the post picture's frame (typeset by the real
 * renderer) and the words the writer is given (the same builder the prompts use).
 *
 * Nothing is written until Save. Save posts only what changed (savePayload) to saveBrandAction; a refusal comes
 * back as state, so what was typed stays on screen. ⚠ Save dispatches the action itself rather than through
 * <form action>: React resets a form after its action returns, which would drop a chosen file after a refusal.
 * The <form> stays because AiAssist finds its fields through it. A group this person can't change shows its values without
 * inputs, and says who can.
 */

type Notice = { kind: "ok" | "warn" | "err"; text: string } | null;
type Kept = Omit<KeptRow, "href"> & { href: string | null };

const FIELD = "min-h-11 w-full text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]";
const LABEL = "flex flex-col gap-1 text-xs font-bold text-[var(--ink)] min-w-0";
const SMALL_BTN = "btn sm min-h-11 sm:min-h-9 inline-flex items-center gap-1.5";
const CHIP = "inline-flex items-center px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap";

const TONES = {
  ok: { background: "var(--green-soft)", color: "var(--green-on)" },
  gap: { background: "var(--amber-soft)", color: "var(--amber-on)" },
  err: { background: "var(--rose-soft)", color: "var(--rose-on)" },
} as const;

/** A browser can't keep a chosen file; words pasted for a document stay. */
const withoutFile = (d: BrandDraft): BrandDraft => (d.newDoc?.fileName ? { ...d, newDoc: d.newDoc.text ? { ...d.newDoc, fileName: null, fileBytes: 0 } : null } : d);

let seq = 0;
const newKey = () => `new-${Date.now().toString(36)}-${++seq}`;

export function BrandEditor({
  keepAs,
  workspaceName,
  saved,
  facts,
  tone,
  lookFrom,
  kept,
  admin,
  editor,
  notice,
  docAccept,
  docMaxBytes,
  children,
}: {
  /** Whose unsaved changes these are, for lib/use-kept-draft.ts. */
  keepAs: string;
  workspaceName: string;
  saved: BrandDraft;
  facts: BrandFacts;
  tone: string | null;
  /** The workspace whose picture style and frame this one uses (lib/settings-shares.ts). */
  lookFrom: string | null;
  kept: Kept[];
  admin: boolean;
  editor: boolean;
  notice: Notice;
  docAccept: string;
  docMaxBytes: number;
  /** What Elsie knows about the customers: a server-drawn panel, folded at the foot. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const customersRef = useRef<HTMLDetailsElement>(null);
  const [draft, setDraftRaw] = useState<BrandDraft>(saved);
  const [open, setOpen] = useState<GroupKey | null>("colours");
  const [hint, setHint] = useState<{ text: string; group: GroupKey | null } | null>(null);
  const [shownNotice, setShownNotice] = useState<Notice>(notice);
  const [look, setLook] = useLook(keepAs);
  const [state, formAction, pending] = useActionState<BrandSaveState, FormData>(saveBrandAction, { error: null, group: null, at: 0 });

  const changes = useMemo(() => brandChanges(saved, draft), [saved, draft]);
  const problems = useMemo(() => draftProblems(saved, draft, { maxDocBytes: docMaxBytes }), [saved, draft, docMaxBytes]);
  const cards = useMemo(() => groupCards(draft, saved, facts), [draft, saved, facts]);
  const ready = useMemo(() => readiness(cards), [cards]);
  const brief = useMemo(() => writerBrief(draft, tone), [draft, tone]);
  const payload = useMemo(() => JSON.stringify(savePayload(saved, draft)), [saved, draft]);
  const canChange = (g: GroupKey) => (BRAND_GROUPS.find((x) => x.key === g)!.admin ? admin : editor);

  // Unsaved changes stay when a link is pressed, and come back with the page. The description's editor keeps the text
  // it was mounted with, so a change made around it mounts it anew.
  const [seed, setSeed] = useState({ n: 0, from: saved });
  const putBack = (d: BrandDraft) => { setDraftRaw(d); setSeed((s) => ({ n: s.n + 1, from: d })); };
  const { kept: keptDraft, hide: hideKept } = useKeptDraft({ slot: `brand:${keepAs}`, saved, draft, dirty: changes.length > 0, pending, ok: notice !== null && notice.kind !== "err", restore: putBack, strip: withoutFile });

  // A link to /brand#… opens its group (the old section anchors included), or the customers' panel, and then
  // scrolls to it: an old anchor (#context) names no element, and opening a group moves the ones below it.
  useEffect(() => {
    const go = () => {
      const hash = window.location.hash;
      const g = groupForHash(hash);
      if (g) setOpen(g);
      if (hash === "#customers" && customersRef.current) customersRef.current.open = true;
      const target = g ? BRAND_GROUPS.find((x) => x.key === g)!.anchor : hash === "#customers" ? "customers" : null;
      if (target) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: "start" })));
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);

  // A refusal opens the group it is about (set while rendering, once per refusal). The next edit clears what was
  // said; pressing Save again says it again if it still holds.
  const [seenAt, setSeenAt] = useState(0);
  const [errCleared, setErrCleared] = useState(false);
  if (state.at !== seenAt) {
    setSeenAt(state.at);
    setErrCleared(false);
    if (state.group) setOpen(state.group);
  }
  const setDraft: SetDraft = useCallback((u) => {
    setDraftRaw(u);
    setHint(null);
    setErrCleared(true);
  }, []);

  // Leaving with unsaved changes asks first (a reload or a closed tab; a link inside the app doesn't, since what was typed stays: useKeptDraft).
  useEffect(() => {
    if (!changes.length || pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes.length, pending]);

  // The frame sample follows the draft, a moment after typing stops.
  const sampleNow = frameSampleHref(draft, saved);
  const [sample, setSample] = useState(sampleNow);
  useEffect(() => {
    if (sampleNow === sample) return;
    const t = setTimeout(() => setSample(sampleNow), 450);
    return () => clearTimeout(t);
  }, [sampleNow, sample]);

  const set = useCallback(<K extends keyof BrandDraft>(k: K, v: BrandDraft[K]) => setDraft((d) => ({ ...d, [k]: v })), [setDraft]);
  const toggle = (g: GroupKey) => {
    const next = open === g ? null : g;
    setOpen(next);
    const anchor = BRAND_GROUPS.find((x) => x.key === g)!.anchor;
    // The open group is in the address, so a reload or a shared link lands on it.
    window.history.replaceState(null, "", next ? `#${anchor}` : window.location.pathname + window.location.search);
  };
  const openGroup = (g: GroupKey) => {
    setOpen(g);
    const anchor = BRAND_GROUPS.find((x) => x.key === g)!.anchor;
    window.history.replaceState(null, "", `#${anchor}`);
    requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const trySave = () => {
    if (!changes.length) {
      setHint({ text: "There was nothing new to save.", group: null });
      return;
    }
    if (problems.length) {
      setHint({ text: problems[0].text, group: problems[0].group });
      openGroup(problems[0].group);
      return;
    }
    setHint(null);
    setShownNotice(null);
    const fd = new FormData(formRef.current ?? undefined);
    fd.set("payload", payload);
    if (!draft.newDoc?.fileName) fd.delete("docFile");
    startTransition(() => formAction(fd));
  };

  const dismiss = () => {
    setShownNotice(null);
    // The notice is one-time: the address loses it, and keeps the open group.
    router.replace(`/brand${window.location.hash}`, { scroll: false });
  };

  const error = state.at && state.error && !errCleared ? state.error : null;
  const message = hint?.text ?? error;

  return (
    <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="w-full flex flex-col gap-3.5" data-brand-page>

      <nav aria-label="Brand" className="flex flex-wrap items-stretch gap-0.5 border-b border-[var(--line-2)]">
        <span aria-current="page" className="inline-flex items-center min-h-11 px-3.5 border-b-[3px] border-[var(--accent)] font-bold text-sm">Brand</span>
        <Link href="/blog/brand" className="inline-flex items-center min-h-11 px-3.5 border-b-[3px] border-transparent font-semibold text-sm text-[var(--ink)] no-underline hover:border-[var(--line-2)]">
          Tone &amp; motifs
        </Link>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2.5 pb-1.5" data-brand-save>
          {editor ? (
            <>
              <span className="text-xs text-[var(--mute)]" aria-live="polite" title={changes.map((c) => c.text).join("\n") || undefined} data-save-line>
                {pending ? "Saving…" : saveLine(changes.length)}
              </span>
              <button type="button" onClick={trySave} disabled={pending} className="btn primary min-h-11 px-4 font-bold" data-brand-primary>
                {pending ? "Saving…" : "Save changes"}
              </button>
            </>
          ) : (
            <span className="text-xs text-[var(--mute)]">Admins and editors change Brand. You can read it all.</span>
          )}
        </div>
      </nav>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-page-head>
        <h1 className="font-mono text-2xl font-bold m-0">Brand</h1>
        <p className="m-0 text-sm text-[var(--mute)]">{endWithName("What the writing and the pictures draw on in ", workspaceName)}</p>
        <span className={CHIP} style={ready.complete ? TONES.ok : TONES.gap} data-brand-ready>{ready.line}</span>
      </div>

      {keptDraft && <KeptNotice {...keptDraft} onHide={hideKept} onDiscard={() => { putBack(saved); hideKept(); }} />}

      {message && (
        <div role="alert" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ ...(hint && !hint.group ? TONES.ok : TONES.err), borderColor: "currentColor" }} data-brand-error>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">{message}</span>
        </div>
      )}

      {shownNotice && (
        <div role="status" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ ...(shownNotice.kind === "ok" ? TONES.ok : shownNotice.kind === "warn" ? TONES.gap : TONES.err), borderColor: "currentColor" }} data-brand-notice={shownNotice.kind}>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">{shownNotice.text}</span>
          <button type="button" onClick={dismiss} className={SMALL_BTN}>Dismiss</button>
        </div>
      )}

      {ready.missing.length > 0 && (
        <div className="rounded-xl border px-3 py-2.5 flex flex-wrap items-center gap-2" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-brand-missing>
          <span className="text-sm font-bold" style={{ color: "var(--amber-on)" }}>Still missing</span>
          {ready.missing.map((m) => (
            <button key={m.key} type="button" onClick={() => openGroup(m.key)} className={SMALL_BTN}>{m.label}</button>
          ))}
          <span className="flex-1 basis-52 text-xs" style={{ color: "var(--amber-on)" }}>Until these are filled in, the writing describes the company in general terms.</span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-3.5">
        <div className="flex-[3_1_560px] min-w-0 flex flex-col gap-2.5">
          {cards.map((c) => (
            <Group key={c.key} card={c} open={open === c.key} onToggle={() => toggle(c.key)} canChange={canChange(c.key)} problem={hint?.group === c.key ? hint.text : state.group === c.key ? error : null}>
              {c.key === "colours" && <Colours draft={draft} set={set} can={admin} />}
              {c.key === "logo" && <Logo draft={draft} set={set} can={admin} facts={facts} />}
              {c.key === "images" && <Images draft={draft} set={set} can={admin} from={lookFrom} facts={facts} />}
              {c.key === "company" && <Company key={seed.n} draft={draft} saved={seed.from} set={set} setDraft={setDraft} can={editor} admin={admin} found={facts.foundWebsite} />}
              {(c.key === "diffs" || c.key === "products") && <Facts list={c.key} draft={draft} setDraft={setDraft} can={admin} />}
              {c.key === "diffs" && admin && <SiteFacts look={look} setLook={setLook} listed={draft.diffs} full={draft.diffs.length >= FACT_LIMITS.perList} onAdd={(f) => setDraft((d) => ({ ...d, diffs: [...d.diffs, { id: null, key: newKey(), subject: "", title: f.text, detail: factSource(f).slice(0, FACT_LIMITS.detail) }] }))} />}
              {c.key === "docs" && <Documents draft={draft} setDraft={setDraft} can={admin} fileRef={fileRef} accept={docAccept} maxBytes={docMaxBytes} />}
            </Group>
          ))}

          <section aria-labelledby="kept-title" className="card !py-3 flex flex-col" data-brand-kept>
            <h2 id="kept-title" className="font-mono text-base font-bold m-0 mb-1">Kept elsewhere, used here</h2>
            {kept.map((k) => (
              <div key={k.id} id={k.id === "topics" ? "topics" : undefined} className="flex flex-wrap items-center gap-2 py-2 border-t border-[var(--line)] scroll-mt-4" data-kept={k.id}>
                <span className="basis-44 grow-0 shrink-0 text-sm font-bold">{k.name}</span>
                <span className="flex-1 basis-48 text-sm min-w-0">{k.value}</span>
                {k.href ? (
                  <Link href={k.href} className={`${SMALL_BTN} no-underline`}>{k.cta}</Link>
                ) : (
                  <span className="text-2xs text-[var(--mute)]">An admin changes this</span>
                )}
              </div>
            ))}
          </section>

          {children && (
            <details ref={customersRef} className="card !py-0 group/fold" data-brand-customers>
              <summary className="flex flex-wrap items-center gap-2 min-h-[52px] py-2 cursor-pointer list-none select-none">
                <span className="font-mono text-base font-bold">What Elsie knows about your customers</span>
                <span className="flex-1 basis-48 text-xs text-[var(--mute)]">Read from your records each time the page opens. None of it is written by AI.</span>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open/fold:rotate-180" aria-hidden />
              </summary>
              <div className="pb-1">{children}</div>
            </details>
          )}
        </div>

        <aside aria-label="What it comes to" className="flex-[2_1_380px] min-w-0 flex flex-col gap-3">
          <section className="card flex flex-col gap-2.5" data-brand-picture>
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="font-mono text-base font-bold m-0">How a post picture looks</h2>
              <span className="text-xs text-[var(--mute)]" data-picture-line>{pictureLine(draft)}</span>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- a sample typeset per request, never cached */}
            <img src={sample} alt={`A sample post picture: ${pictureLine(draft).toLowerCase()}, on a stand-in picture`} width={960} height={540} className="w-full h-auto rounded-lg border border-[var(--line)] bg-[var(--zebra)]" data-frame-sample />
            <p className="m-0 text-xs text-[var(--mute)]">
              The picture itself is made for each post{draft.style === "mix" ? ", in a different style each time" : ""}. This sample shows your colour, logo, handle and frame
              around a stand-in. The logo is the one saved.
            </p>
          </section>

          <section className="card flex flex-col gap-2" data-brand-brief>
            <h2 className="font-mono text-base font-bold m-0">What the writer is told</h2>
            {brief.text ? (
              <pre className="m-0 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg p-3 text-xs leading-relaxed font-sans" style={{ background: "var(--panel)", color: "var(--ink)" }} tabIndex={0} aria-label="The words the article writer is given about the company" data-writer-text>
                {brief.text}
              </pre>
            ) : null}
            <p className="m-0 text-xs text-[var(--mute)]" data-writer-size>{brief.sizeLine}</p>
            {brief.notTold.length > 0 && (
              <div className="text-xs" data-writer-missing>
                <span className="font-bold">Not told yet:</span>
                <ul className="m-0 mt-1 pl-4 flex flex-col gap-0.5">
                  {brief.notTold.map((n) => <li key={n}>{n}</li>)}
                </ul>
              </div>
            )}
            <p className="m-0 text-xs text-[var(--mute)]">
              Word for word what the article writer is given about the company. Social posts, captions and the assist buttons get the same
              brand lines, with the company said in fewer words.
            </p>
          </section>

          <section className="card flex flex-col gap-1.5">
            <h2 className="font-mono text-base font-bold m-0">Where it is used</h2>
            <p className="m-0 text-sm">
              Every article, social post and post picture made in this workspace from the moment you save. Nothing already published
              changes.
            </p>
          </section>
        </aside>
      </div>
    </form>
  );
}

// ── A group ─────────────────────────────────────────────────────────────────

function Group({ card, open, onToggle, canChange, problem, children }: { card: GroupCard; open: boolean; onToggle: () => void; canChange: boolean; problem: string | null; children: ReactNode }) {
  const panel = `brand-${card.key}`;
  return (
    <section id={card.anchor} className="card !p-0 scroll-mt-4" data-brand-group={card.key}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle}
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 w-full min-h-[52px] px-3.5 py-2 text-left rounded-xl bg-transparent border-0 cursor-pointer text-[var(--ink)]">
        <span className="font-mono text-base font-bold">{card.title}</span>
        <span className="flex-1 basis-48 text-xs text-[var(--mute)] min-w-0 break-words" data-group-summary>{card.summary}</span>
        <span className={CHIP} style={card.inPlace ? TONES.ok : TONES.gap} data-group-state={card.inPlace ? "in-place" : "missing"}>{card.inPlace ? "In place" : "Missing"}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-3 px-3.5 pb-3.5 pt-1">
          {problem && <p className="m-0 text-xs font-semibold rounded-lg px-2.5 py-1.5" style={TONES.err} data-group-problem>{problem}</p>}
          {children}
          {!canChange && <p className="m-0 text-xs text-[var(--mute)]" data-group-readonly>{card.admin ? "Only an admin can change this." : "Admins and editors can change this."}</p>}
        </div>
      )}
    </section>
  );
}

type SetField = <K extends keyof BrandDraft>(k: K, v: BrandDraft[K]) => void;
type SetDraft = React.Dispatch<React.SetStateAction<BrandDraft>>;

function Text({ label, value, onChange, can, placeholder, maxLength, mono, hint }: { label: string; value: string; onChange: (v: string) => void; can: boolean; placeholder?: string; maxLength: number; mono?: boolean; hint?: string }) {
  return (
    <label className={`${LABEL} flex-1 basis-52`}>
      {label}
      {can ? (
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} className={`${FIELD} ${mono ? "font-mono" : ""} font-normal`} />
      ) : (
        <span className="min-h-11 flex items-center text-sm font-normal break-words">{value || <span className="text-[var(--mute)]">{placeholder ? `Blank: ${placeholder}` : "Blank"}</span>}</span>
      )}
      {hint && <span className="text-2xs font-normal text-[var(--mute)]">{hint}</span>}
    </label>
  );
}

// ── Colours and type ──────────────────────────────────────────────────────────

// raw-colour: presets saved as the brand kit's hex (the frame and the prompts need hex, not a theme token).
const SWATCHES: Array<[string, string]> = [["#0D5A84", "Blue"], ["#B5371F", "Brick red"], ["#4F46E5", "Indigo"], ["#0F7A3D", "Green"], ["#1F2937", "Charcoal"]];

function Colour({ label, field, draft, set, can, swatches }: { label: string; field: "primaryColor" | "secondaryColor" | "accentColor"; draft: BrandDraft; set: SetField; can: boolean; swatches?: boolean }) {
  const v = draft[field].trim();
  const valid = /^#[0-9a-f]{6}$/i.test(v);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2.5">
      <span className="basis-32 shrink-0 text-xs font-bold">{label}</span>
      {can && swatches && SWATCHES.map(([c, name]) => {
        const on = v.toLowerCase() === c.toLowerCase();
        return (
          <button key={c} type="button" aria-label={name} aria-pressed={on} onClick={() => set(field, c)}
            className="w-11 h-11 rounded-full cursor-pointer border-[3px]" style={{ background: c, borderColor: on ? "var(--ink)" : "var(--card)", boxShadow: "0 0 0 1px var(--line-2)" }} />
        );
      })}
      <span className="w-11 h-11 rounded-lg border border-[var(--line-2)] shrink-0" style={{ background: valid ? v : "transparent" }} aria-hidden />
      {can ? (
        <input type="text" value={draft[field]} onChange={(e) => set(field, e.target.value)} placeholder="#RRGGBB" maxLength={7} aria-label={`${label}, as a hex code`}
          className={`${FIELD} !w-32 font-mono`} />
      ) : (
        <span className="font-mono text-sm">{v || "Not set"}</span>
      )}
    </div>
  );
}

function Colours({ draft, set, can }: { draft: BrandDraft; set: SetField; can: boolean }) {
  return (
    <>
      <Colour label="Primary colour" field="primaryColor" draft={draft} set={set} can={can} swatches />
      <Colour label="Second colour" field="secondaryColor" draft={draft} set={set} can={can} />
      <Colour label="Accent colour" field="accentColor" draft={draft} set={set} can={can} />
      <div className="flex flex-wrap gap-3">
        <Text label="Heading font" value={draft.headingFont} onChange={(v) => set("headingFont", v)} can={can} placeholder="e.g. IBM Plex Sans" maxLength={80} />
        <Text label="Body font" value={draft.bodyFont} onChange={(v) => set("bodyFont", v)} can={can} placeholder="e.g. Inter" maxLength={80} />
      </div>
      <p className="m-0 text-2xs text-[var(--mute)]">
        The colours go on the picture frame and article images. The fonts are named to the article image prompts; the frame is set in
        the server&apos;s own type.
      </p>
    </>
  );
}

// ── Logo and footer ───────────────────────────────────────────────────────────

function Logo({ draft, set, can, facts }: { draft: BrandDraft; set: SetField; can: boolean; facts: BrandFacts }) {
  return (
    <>
      <p className="m-0 text-xs">
        {facts.logoOnFile
          ? "A logo is on file. Pictures use the workspace logo uploaded in Settings first, then the address below."
          : "No logo of at least 40 pixels is on file, so the frame shows the company name instead."}{" "}
        <Link href="/admin/settings" className="underline">Upload the workspace logo in Settings</Link>
      </p>
      <div className="flex flex-wrap gap-3">
        <Text label="Logo address, for made content" value={draft.logoUrl} onChange={(v) => set("logoUrl", v)} can={can} placeholder="https://…" maxLength={500} />
        <Text label="Footer credit" value={draft.footerCredit} onChange={(v) => set("footerCredit", v)} can={can} placeholder="© Your Company" maxLength={300} hint="Added to the foot of published articles and branded videos." />
      </div>
    </>
  );
}

// ── Post images ───────────────────────────────────────────────────────────────

function Pick({ label, on, onPick, can, blurb }: { label: string; on: boolean; onPick: () => void; can: boolean; blurb?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} disabled={!can} title={blurb}
      className={`min-h-11 px-3.5 rounded-[10px] border-[1.5px] text-sm font-semibold cursor-pointer disabled:cursor-default ${on ? "" : "disabled:opacity-60"}`}
      style={{ borderColor: on ? "var(--accent)" : "var(--line-2)", background: on ? "var(--accent-soft)" : "var(--card)", color: "var(--ink)" }}>
      {label}
    </button>
  );
}

function Images({ draft, set, can, from, facts }: { draft: BrandDraft; set: SetField; can: boolean; from: string | null; facts: BrandFacts }) {
  const pick = can && !from;
  const styles = [...IMAGE_STYLES.map((s) => ({ id: s.id as string, label: s.label, blurb: s.blurb })), { id: "mix", label: "Mix", blurb: "A different style each time: the one used longest ago, so posts don't repeat." }];
  const frame = draft.frame;
  return (
    <>
      {from && <HeldNote from={from} admin={can} />}
      <div role="group" aria-label="Picture style" className="flex flex-wrap items-center gap-2">
        <span className="basis-32 shrink-0 text-xs font-bold">Picture style</span>
        {styles.map((s) => <Pick key={s.id} label={s.label} blurb={s.blurb} on={draft.style === s.id} onPick={() => pick && set("style", s.id)} can={pick} />)}
      </div>
      <div role="group" aria-label="Frame on the picture" className="flex flex-wrap items-center gap-2">
        <span className="basis-32 shrink-0 text-xs font-bold">Frame on the picture</span>
        {FRAME_LAYOUTS.map((l) => <Pick key={l.id} label={l.label} blurb={l.blurb} on={frame === l.id} onPick={() => pick && set("frame", l.id)} can={pick} />)}
      </div>
      {frame !== "off" && (
        <>
          <div className="flex flex-wrap gap-3">
            <Text label="Handle on the frame" value={draft.handle} onChange={(v) => set("handle", v)} can={can} placeholder={facts.foundHandle ?? "@yourhandle"} maxLength={60}
              hint={facts.foundHandle ? `Blank uses ${facts.foundHandle}, the handle your accounts share.` : "Blank uses the handle your connected accounts share."} />
          </div>
          <p className="m-0 text-2xs text-[var(--mute)]">{`The address on the frame is ${draft.website.trim() || facts.foundWebsite || "left out until Publisher knows your website"}. Change it under Company, Your website.`}</p>
          <label className="inline-flex items-center gap-2 text-xs min-h-11">
            <input type="checkbox" checked={draft.icons} onChange={(e) => pick && set("icons", e.target.checked)} disabled={!pick} className="w-5 h-5" />
            Show the icons of the connected networks
          </label>
        </>
      )}
      <p className="m-0 text-2xs text-[var(--mute)]">
        The AI never draws words. Publisher sets the headline, logo, handle and address on the frame itself, so they are never misspelled.
        In Compose, the AI image button can use another style for one picture.
      </p>
    </>
  );
}

// ── Company ───────────────────────────────────────────────────────────────────

function Company({ draft, saved, set, setDraft, can, admin, found }: { draft: BrandDraft; saved: BrandDraft; set: SetField; setDraft: SetDraft; can: boolean; admin: boolean; found: string | null }) {
  const onHtml = useCallback((html: string) => setDraft((d) => ({ ...d, descriptionHtml: html, description: richTextToPlainText(html) })), [setDraft]);
  const site = draft.website.trim() || found;
  return (
    <>
      <div className="flex" data-your-website>
        <Text label="Your website" value={draft.website} onChange={(v) => set("website", v)} can={admin} placeholder={found ?? "www.example.com"} maxLength={200}
          hint={found ? `Blank uses ${found}, your connected site. Post pictures with a frame show it.` : "Publisher reads it to suggest the description below, find your figures and answer an article's questions. It changes nothing there. Post pictures with a frame show it."} />
      </div>
      <div className={LABEL}>
        <span>What the company does, for whom, and what makes it different</span>
        {/* WYSIWYG, the one editor for the description. AiAssist finds the plain field by name and writes into it;
            the editor adopts what it writes. The server re-derives the plain text from the sanitised HTML. */}
        <div className="font-normal">
          <RichTextEditor name="descriptionHtml" plainName="description" initialHtml={saved.descriptionHtml || null} initialText={saved.description}
            disabled={!can} minHeight={140} onChange={onHtml}
            placeholder="e.g. LSI Media is a digital agency helping nonprofits grow through content-led SEO…" />
        </div>
      </div>
      {can && <AiAssist field="workspace.description" target="description" siblings={{ industry: "Industry", audience: "Primary audience" }} extra={{ "Your website": draft.website }}
        label={site ? "Draft from your website" : "Draft with AI"} busyLabel={site ? "Reading your website…" : undefined} />}
      <div className="flex flex-wrap gap-3">
        <label className={`${LABEL} flex-1 basis-52`}>
          Industry
          {can ? <input type="text" name="industry" value={draft.industry} onChange={(e) => set("industry", e.target.value)} maxLength={200} className={`${FIELD} font-normal`} />
            : <span className="min-h-11 flex items-center text-sm font-normal">{draft.industry || "Blank"}</span>}
        </label>
        <label className={`${LABEL} flex-1 basis-52`}>
          Who it is for
          {can ? <input type="text" name="audience" value={draft.audience} onChange={(e) => set("audience", e.target.value)} maxLength={300} className={`${FIELD} font-normal`} />
            : <span className="min-h-11 flex items-center text-sm font-normal">{draft.audience || "Blank"}</span>}
        </label>
      </div>
    </>
  );
}

// ── What makes us different / Products and services ───────────────────────────

const LIST_COPY: Record<ListKey, { add: string; title: string; detail: string; subject?: string; note: string }> = {
  diffs: {
    add: "Another thing that makes us different",
    title: "One thing a competitor can't claim",
    detail: "The proof, if any: a number, a certification, a named method",
    note: "Used as the substance of any claim about the company. Nothing here is written by AI: an invented difference would be repeated as fact everywhere.",
  },
  products: {
    add: "A product or service, and what it does",
    subject: "Product or service",
    title: "What it does, in one line",
    detail: "Who it is for, what it replaces, any hard limit",
    note: "Copy may describe only these, and never promise what isn't listed.",
  },
};

function Facts({ list, draft, setDraft, can }: { list: ListKey; draft: BrandDraft; setDraft: SetDraft; can: boolean }) {
  const rows = draft[list];
  const copy = LIST_COPY[list];
  const [editing, setEditing] = useState<string | null>(null);
  const [fresh, setFresh] = useState<FactDraft>({ id: null, key: "", subject: "", title: "", detail: "" });
  const update = (key: string, patch: Partial<FactDraft>) => setDraft((d) => ({ ...d, [list]: d[list].map((f) => (f.key === key ? { ...f, ...patch } : f)) }));
  const remove = (key: string) => setDraft((d) => ({ ...d, [list]: d[list].filter((f) => f.key !== key) }));
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const next = [...d[list]];
      const j = i + dir;
      if (j < 0 || j >= next.length) return d;
      [next[i], next[j]] = [next[j], next[i]];
      return { ...d, [list]: next };
    });
  const add = () => {
    if (!fresh.title.trim()) return;
    setDraft((d) => ({ ...d, [list]: [...d[list], { ...fresh, key: newKey() }] }));
    setFresh({ id: null, key: "", subject: "", title: "", detail: "" });
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };
  return (
    <>
      <p className="m-0 text-2xs text-[var(--mute)]">{copy.note}{rows.length > 1 ? " Order matters: when a prompt runs out of room the list is cut from the bottom." : ""}</p>
      {rows.length === 0 && <p className="m-0 text-xs italic text-[var(--mute)]">None yet, so the writing describes the company in general terms.</p>}
      <ol className="m-0 p-0 list-none flex flex-col gap-2">
        {rows.map((f, i) => (
          <li key={f.key} className="rounded-[10px] border border-[var(--line)] px-2.5 py-2 flex flex-col gap-2" data-fact={f.id ?? "new"}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 basis-60 text-sm min-w-0 break-words">
                {f.subject && <b>{f.subject}: </b>}
                {f.title || <span className="text-[var(--mute)]">No words yet</span>}
                {f.detail && <span className="text-[var(--mute)]"> — {f.detail}</span>}
                {!f.id && <span className="ml-1.5 text-2xs font-bold" style={{ color: "var(--amber-on)" }}>Not saved yet</span>}
              </span>
              {can && (
                <span className="flex items-center gap-1.5">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move “${f.title}” up`} className={`${SMALL_BTN} !px-2 disabled:opacity-40`}><ArrowUp className="w-3.5 h-3.5" aria-hidden /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move “${f.title}” down`} className={`${SMALL_BTN} !px-2 disabled:opacity-40`}><ArrowDown className="w-3.5 h-3.5" aria-hidden /></button>
                  <button type="button" onClick={() => setEditing(editing === f.key ? null : f.key)} aria-expanded={editing === f.key} className={SMALL_BTN}>{editing === f.key ? "Done" : "Edit"}</button>
                  <button type="button" onClick={() => remove(f.key)} className={SMALL_BTN}>Remove</button>
                </span>
              )}
            </div>
            {can && editing === f.key && (
              <div className="flex flex-wrap gap-2">
                {list === "products" && <input type="text" value={f.subject} onChange={(e) => update(f.key, { subject: e.target.value })} maxLength={FACT_LIMITS.subject} aria-label={copy.subject} placeholder={copy.subject} className={`${FIELD} flex-1 basis-40`} />}
                <input type="text" value={f.title} onChange={(e) => update(f.key, { title: e.target.value })} maxLength={FACT_LIMITS.title} aria-label={copy.title} placeholder={copy.title} className={`${FIELD} flex-[2_1_240px]`} />
                <input type="text" value={f.detail} onChange={(e) => update(f.key, { detail: e.target.value })} maxLength={FACT_LIMITS.detail} aria-label={copy.detail} placeholder={copy.detail} className={`${FIELD} flex-[2_1_240px]`} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {can && (
        <div className="flex flex-wrap gap-2" data-fact-add={list}>
          {list === "products" && <input type="text" value={fresh.subject} onChange={(e) => setFresh({ ...fresh, subject: e.target.value })} onKeyDown={onEnter} maxLength={FACT_LIMITS.subject} aria-label={copy.subject} placeholder={copy.subject} className={`${FIELD} flex-1 basis-40`} />}
          <input type="text" value={fresh.title} onChange={(e) => setFresh({ ...fresh, title: e.target.value })} onKeyDown={onEnter} maxLength={FACT_LIMITS.title} aria-label={list === "diffs" ? copy.add : copy.title} placeholder={list === "diffs" ? copy.add : copy.title} className={`${FIELD} flex-[2_1_240px]`} />
          <input type="text" value={fresh.detail} onChange={(e) => setFresh({ ...fresh, detail: e.target.value })} onKeyDown={onEnter} maxLength={FACT_LIMITS.detail} aria-label={copy.detail} placeholder={`${copy.detail} (optional)`} className={`${FIELD} flex-[2_1_240px]`} />
          <button type="button" onClick={add} disabled={!fresh.title.trim()} className="btn min-h-11 px-3.5 disabled:opacity-50">Add</button>
        </div>
      )}
    </>
  );
}

// ── What the company's website already says ───────────────────────────────────

type Look = { busy: boolean; line: string | null; ok: boolean; facts: SiteFact[]; added: number };
const NO_LOOK: Look = { busy: false, line: null, ok: true, facts: [], added: 0 };
type SetLook = (next: Look | ((was: Look) => Look)) => void;

// ⚠ Outside the component: a save draws the page anew, and the search somebody started just before or during it lost its answer.
const looks = new Map<string, Look>();
const watchers = new Set<() => void>();
function setLookOf(workspace: string, next: Look | ((was: Look) => Look)) {
  looks.set(workspace, typeof next === "function" ? next(looks.get(workspace) ?? NO_LOOK) : next);
  for (const w of watchers) w();
}
const watchLooks = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
function useLook(workspace: string): [Look, SetLook] {
  const look = useSyncExternalStore(watchLooks, () => looks.get(workspace) ?? NO_LOOK, () => NO_LOOK);
  // "2 added, press Save changes" belongs to the page it was said on.
  useEffect(() => setLookOf(workspace, (l) => (l.added ? { ...l, added: 0 } : l)), [workspace]);
  return [look, useCallback((next) => setLookOf(workspace, next), [workspace])];
}

/** Reads the website on a press and offers the figures on it in the site's own words. Each one is added by a person, then saved with the rest. */
function SiteFacts({ look, setLook, listed, full, onAdd }: { look: Look; setLook: SetLook; listed: FactDraft[]; full: boolean; onAdd: (f: SiteFact) => void }) {
  // One added and not saved yet is on the list above, whatever a second search brings.
  const offered = look.facts.filter((f) => !listed.some((d) => d.title === f.text));
  const run = async () => {
    setLook({ ...NO_LOOK, busy: true });
    try {
      const r = (await (await fetch("/api/brand/site-facts", { method: "POST" })).json()) as { ok: boolean; line: string; facts: SiteFact[] };
      setLook({ ...NO_LOOK, ok: r.ok, line: r.line, facts: r.facts });
    } catch {
      setLook({ ...NO_LOOK, ok: false, line: "The website couldn't be read just now. Try again in a few minutes." });
    }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3" data-site-facts>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={run} disabled={look.busy} className={`${SMALL_BTN} disabled:opacity-60`}>{look.busy ? "Reading your website…" : "Find figures on our website"}</button>
        <span className="flex-1 basis-60 text-xs text-[var(--mute)]" role="status">
          {look.busy ? "This can take a minute. You can keep editing." : look.line ?? "The writer may only use figures it was given. This looks for the ones your website already states."}
        </span>
      </div>
      {offered.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {offered.map((f) => (
            <li key={f.text} className="flex flex-wrap items-center gap-2 text-sm" data-site-fact>
              <span className="flex-1 basis-60 min-w-0 break-words">{f.text} <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-2xs">{f.page}</a></span>
              <button type="button" disabled={full} onClick={() => { onAdd(f); setLook((l) => ({ ...l, facts: l.facts.filter((x) => x !== f), added: l.added + 1 })); }} aria-label={`Add “${f.text}”`} className={`${SMALL_BTN} disabled:opacity-50`}>Add</button>
            </li>
          ))}
        </ul>
      )}
      {look.added > 0 && <p className="m-0 text-xs font-semibold" style={{ color: "var(--amber-on)" }}>{look.added} added to the list above. Press Save changes to keep {look.added === 1 ? "it" : "them"}.</p>}
    </div>
  );
}

// ── Documents ─────────────────────────────────────────────────────────────────

function docLine(d: DocDraft): string {
  if (d.state === "extracting") return "Being read now";
  if (d.state === "failed") return `Stored, but no text came out: ${d.error ?? "nothing could be read."}`;
  return `${d.chars.toLocaleString()} characters · ${d.uploaded ? "uploaded file" : "pasted text"}`;
}

function Documents({ draft, setDraft, can, fileRef, accept, maxBytes }: { draft: BrandDraft; setDraft: SetDraft; can: boolean; fileRef: React.RefObject<HTMLInputElement | null>; accept: string; maxBytes: number }) {
  const patch = (id: string, p: Partial<DocDraft>) => setDraft((d) => ({ ...d, docs: d.docs.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const nd = draft.newDoc ?? { name: "", fileName: null, fileBytes: 0, text: "" };
  const setNew = (p: Partial<typeof nd>) => setDraft((d) => ({ ...d, newDoc: { ...(d.newDoc ?? { name: "", fileName: null, fileBytes: 0, text: "" }), ...p } }));
  const clearFile = () => {
    if (fileRef.current) fileRef.current.value = "";
    setNew({ fileName: null, fileBytes: 0 });
  };
  return (
    <>
      <p className="m-0 text-2xs text-[var(--mute)]">
        A positioning deck, style guide or product one-pager. Only the text reaches the writer, as background, never as copy to reuse word
        for word. Long documents are cut so one can&apos;t crowd out the rest.
      </p>
      {draft.docs.length === 0 && <p className="m-0 text-xs italic text-[var(--mute)]">None added yet.</p>}
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {draft.docs.map((d) => (
          <li key={d.id} className="rounded-[10px] border border-[var(--line)] px-2.5 py-2 flex flex-wrap items-center gap-2" data-doc={d.id} style={d.remove ? { opacity: 0.6 } : undefined}>
            <span className="flex-1 basis-56 min-w-0">
              <span className={`block text-sm font-semibold break-words ${d.remove ? "line-through" : ""}`}>{d.name}</span>
              <span className="block text-xs" style={{ color: d.state === "failed" ? "var(--rose-on)" : "var(--mute)" }}>
                {d.remove ? "Removed when you save" : d.retry ? "Read again when you save" : docLine(d)}
              </span>
            </span>
            {d.remove ? (
              can && <button type="button" onClick={() => patch(d.id, { remove: false })} className={SMALL_BTN}>Undo</button>
            ) : (
              <>
                {d.state === "ready" && (
                  can ? (
                    <button type="button" aria-pressed={d.inUse} onClick={() => patch(d.id, { inUse: !d.inUse })} className={SMALL_BTN} title={d.inUse ? "Sent to the writer. Press to stop sending it." : "Kept, but not sent. Press to send it."}>
                      {d.inUse ? "In use" : "Not used"}
                    </button>
                  ) : (
                    <span className="text-xs font-bold">{d.inUse ? "In use" : "Not used"}</span>
                  )
                )}
                {can && d.state === "failed" && d.uploaded && (
                  <button type="button" aria-pressed={d.retry} onClick={() => patch(d.id, { retry: !d.retry })} className={SMALL_BTN}>{d.retry ? "Don't read again" : "Try again"}</button>
                )}
                {can && <button type="button" onClick={() => patch(d.id, { remove: true, retry: false })} className={SMALL_BTN}>Remove</button>}
              </>
            )}
          </li>
        ))}
      </ul>
      {can && (
        <fieldset className="m-0 min-w-0 rounded-[10px] px-3 py-2.5 flex flex-col gap-2 border-0" style={{ background: "var(--zebra)" }} data-doc-add>
          <legend className="text-xs font-bold p-0 mb-1 float-left w-full">Add a document {hasNewDoc(draft.newDoc) && <span className="text-2xs font-bold" style={{ color: "var(--amber-on)" }}>· added when you save</span>}</legend>
          <input type="text" value={nd.name} onChange={(e) => setNew({ name: e.target.value })} maxLength={200} aria-label="Name it (optional)" placeholder="Name it (optional; the file's name is used otherwise)" className={FIELD} />
          <label className="flex flex-col gap-1 text-xs">
            <span>Upload a file <span className="font-mono">({accept.split(",").join(", ")}, up to {Math.round(maxBytes / 1024 / 1024)}MB)</span></span>
            <span className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" name="docFile" accept={accept} className="text-xs flex-1 min-w-0"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  setNew(f ? { fileName: f.name, fileBytes: f.size, text: "" } : { fileName: null, fileBytes: 0 });
                }} />
              {nd.fileName && <button type="button" onClick={clearFile} className={SMALL_BTN}>Clear</button>}
            </span>
          </label>
          {!nd.fileName && (
            <label className="flex flex-col gap-1 text-xs">
              <span>…or paste the text: the reliable way for any format, and the only one for slides</span>
              <textarea value={nd.text} onChange={(e) => setNew({ text: e.target.value })} rows={3} maxLength={200_000} placeholder="Paste your positioning, boilerplate, style notes…" className="w-full text-sm px-2.5 py-2 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)]" />
            </label>
          )}
        </fieldset>
      )}
    </>
  );
}
