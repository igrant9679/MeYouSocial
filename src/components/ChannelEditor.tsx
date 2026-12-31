"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { KeptNotice } from "@/components/KeptNotice";
import { AiAssist } from "@/components/AiAssist";
import { CopyButton } from "@/components/CopyButton";
import { ModelChoiceNote, ModelOptions } from "@/components/ModelOptions";
import type { ModelChoice } from "@/lib/llm";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { saveChannelAction, type ChannelSaveState } from "@/app/actions/channel-page";
import { relinkYoutubeAction } from "@/app/actions/channel-extras";
import {
  AUDIENCE_SECTIONS,
  CHANNEL_LANGS,
  LIMITS,
  SECTION_LABEL,
  STYLES,
  THUMB_FIELDS,
  THUMB_LABEL,
  channelChanges,
  draftParts,
  draftProblems,
  groupCards,
  groupDef,
  groupForHash,
  langName,
  readiness,
  removedFacts,
  saveLine,
  savePayload,
  writerBrief,
  type ChannelDraft,
  type ChannelFacts,
  type Chip,
  type GroupCard,
  type GroupKey,
  type SectionKey,
} from "@/lib/channel-summary";

/**
 * One channel's page (2026-12-07, the owner's "Build Channels", from the "One channel" mock-up). The page reads
 * the rows; lib/channel-summary.ts holds every rule; this keeps the draft and draws it: seven groups that open one
 * at a time, ONE "Save changes" with the count of what is unsaved, and beside them, word for word, what the script
 * writer is told (systemForOutline, from the draft as it would be saved).
 *
 * Nothing is written until Save. Save posts only what changed (savePayload) to saveChannelAction; a refusal comes
 * back as state, so what was typed stays on screen. The <form> is there because AiAssist finds its fields through
 * it; Save dispatches the action itself (Brand's lesson: React resets a <form action> after it returns). A group
 * this person can't change shows its values without inputs, and says who can.
 *
 * Training, refining and borrowing a voice, redrafting the audience from YouTube and its photo stay on their own
 * pages (opened from their group): each writes at once and keeps what was there as a version you can restore.
 */

type Notice = { kind: "ok" | "err"; text: string } | null;
export type KeptRow = { id: string; name: string; value: string; cta: string; href: string };

const FIELD = "min-h-11 w-full text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)] font-normal";
const AREA = "w-full text-sm p-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)] text-[var(--ink)] font-normal leading-relaxed";
const LABEL = "flex flex-col gap-1 text-xs font-bold text-[var(--ink)] min-w-0";
const SMALL_BTN = "btn sm min-h-11 sm:min-h-9 inline-flex items-center gap-1.5";
const CHIP = "inline-flex items-center px-2 py-0.5 rounded-full text-micro font-bold whitespace-nowrap";

const TONES = {
  ok: { background: "var(--green-soft)", color: "var(--green-on)" },
  gap: { background: "var(--amber-soft)", color: "var(--amber-on)" },
  err: { background: "var(--rose-soft)", color: "var(--rose-on)" },
  mute: { background: "var(--zebra)", color: "var(--ink)" },
} as const;

let seq = 0;
const newKey = () => `new-${Date.now().toString(36)}-${++seq}`;

type SetDraft = React.Dispatch<React.SetStateAction<ChannelDraft>>;

export function ChannelEditor({
  saved,
  facts,
  choices,
  modelRuns,
  kept,
  admin,
  editor,
  notice,
  resume,
  children,
}: {
  saved: ChannelDraft;
  facts: ChannelFacts;
  choices: ModelChoice[];
  /** What the saved model choice resolves to here (ModelChoiceNote says when it differs). */
  modelRuns: string;
  kept: KeptRow[];
  admin: boolean;
  editor: boolean;
  notice: Notice;
  /** An unfinished channel (the wizard left half-way): where the wizard picks up. */
  resume: string | null;
  /** Deleting the channel: a server-drawn panel, at the foot, outside the form. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraftRaw] = useState<ChannelDraft>(saved);
  const [open, setOpen] = useState<GroupKey | null>(null);
  const [hint, setHint] = useState<{ text: string; group: GroupKey | null } | null>(null);
  const [shownNotice, setShownNotice] = useState<Notice>(notice);
  const [state, formAction, pending] = useActionState<ChannelSaveState, FormData>(saveChannelAction, { error: null, group: null, at: 0 });

  const changes = useMemo(() => channelChanges(saved, draft), [saved, draft]);
  const problems = useMemo(() => draftProblems(saved, draft), [saved, draft]);
  const cards = useMemo(() => groupCards(draft, facts), [draft, facts]);
  const ready = useMemo(() => readiness(draftParts(draft, facts)), [draft, facts]);
  const brief = useMemo(() => writerBrief(draft, facts), [draft, facts]);
  const payload = useMemo(() => JSON.stringify(savePayload(saved, draft)), [saved, draft]);
  const canChange = (g: GroupKey) => (groupDef(g).admin ? admin : editor);

  // Unsaved changes stay when a link is pressed, and come back with the page.
  const { kept: keptDraft, hide: hideKept } = useKeptDraft({ slot: `channel:${facts.channelId}`, saved, draft, dirty: changes.length > 0, pending, ok: notice?.kind === "ok", restore: setDraftRaw });

  // A link to /channels/<id>#… opens its group (the old tabs' names included: #memory, #settings…) and scrolls to
  // it. With no anchor, the first missing part opens, else nothing.
  useEffect(() => {
    const go = () => {
      const g = groupForHash(window.location.hash);
      if (!g) return;
      setOpen(g);
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(groupDef(g).anchor)?.scrollIntoView({ block: "start" })));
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

  const set = useCallback(<K extends keyof ChannelDraft>(k: K, v: ChannelDraft[K]) => setDraft((d) => ({ ...d, [k]: v })), [setDraft]);
  const toggle = (g: GroupKey) => {
    const next = open === g ? null : g;
    setOpen(next);
    // The open group is in the address, so a reload or a shared link lands on it.
    window.history.replaceState(null, "", next ? `#${groupDef(g).anchor}` : window.location.pathname + window.location.search);
  };
  const openGroup = (g: GroupKey) => {
    setOpen(g);
    const anchor = groupDef(g).anchor;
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
    const fd = new FormData();
    fd.set("channelId", facts.channelId);
    fd.set("payload", payload);
    startTransition(() => formAction(fd));
  };

  const dismiss = () => {
    setShownNotice(null);
    // The notice is one-time: the address loses it, and keeps the open group.
    router.replace(`/channels/${facts.channelId}${window.location.hash}`, { scroll: false });
  };

  const error = state.at && state.error && !errCleared ? state.error : null;
  const message = hint?.text ?? error;

  return (
    <div className="w-full flex flex-col gap-3.5" data-channel-page>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-page-head>
        <h1 className="font-mono text-2xl font-bold m-0 break-words min-w-0">{saved.name}</h1>
        <p className="m-0 text-sm text-[var(--mute)]">What its scripts draw on, saved once.</p>
        <span className={CHIP} style={ready.complete ? TONES.ok : TONES.gap} data-channel-ready>{ready.line}</span>
        <span className="flex-1" />
        {editor ? (
          <div className="flex flex-wrap items-center gap-2.5" data-channel-save>
            <span className="text-xs text-[var(--mute)]" aria-live="polite" title={changes.map((c) => c.text).join("\n") || undefined} data-save-line>
              {pending ? "Saving…" : saveLine(changes.length)}
            </span>
            <button type="button" onClick={trySave} disabled={pending} className="btn primary min-h-11 px-4 font-bold" data-channel-primary>
              {pending ? "Saving…" : "Save changes"}
            </button>
          </div>
        ) : (
          <span className="text-xs text-[var(--mute)]">Admins and editors change a channel. You can read it all.</span>
        )}
      </div>

      {resume && (
        <div className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ ...TONES.gap, borderColor: "currentColor" }} data-channel-unfinished>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">This channel is unfinished: the wizard stopped before its voice, audience and first ideas were made.</span>
          <Link href={resume} className={`${SMALL_BTN} no-underline`}>Resume the wizard</Link>
        </div>
      )}

      {keptDraft && <KeptNotice {...keptDraft} onHide={hideKept} onDiscard={() => { setDraft(saved); hideKept(); }} />}

      {message && (
        <div role="alert" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ ...(hint && !hint.group ? TONES.ok : TONES.err), borderColor: "currentColor" }} data-channel-error>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">{message}</span>
        </div>
      )}

      {shownNotice && (
        <div role="status" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ ...(shownNotice.kind === "ok" ? TONES.ok : TONES.err), borderColor: "currentColor" }} data-channel-notice={shownNotice.kind}>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">{shownNotice.text}</span>
          <button type="button" onClick={dismiss} className={SMALL_BTN}>Dismiss</button>
        </div>
      )}

      {ready.missing.length > 0 && (
        <div className="rounded-xl border px-3 py-2.5 flex flex-wrap items-center gap-2" style={{ background: "var(--amber-soft)", borderColor: "var(--amber)" }} data-channel-missing>
          <span className="text-sm font-bold" style={{ color: "var(--amber-on)" }}>Still missing</span>
          {ready.missing.map((m) => (
            <button key={m.key} type="button" onClick={() => openGroup(m.key)} className={SMALL_BTN}>{m.label}</button>
          ))}
          <span className="flex-1 basis-52 text-xs" style={{ color: "var(--amber-on)" }}>Until these are in place, scripts for this channel are written in general terms.</span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-3.5">
        <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="flex-[3_1_560px] min-w-0 flex flex-col gap-2.5" aria-label="What the channel's scripts draw on">
          {cards.map((c) => (
            <Group key={c.key} card={c} open={open === c.key} onToggle={() => toggle(c.key)} canChange={canChange(c.key)} problem={hint?.group === c.key ? hint.text : state.group === c.key ? error : null}>
              {c.key === "about" && <About draft={draft} set={set} can={editor} facts={facts} dirty={changes.length > 0} />}
              {c.key === "voice" && <Voice draft={draft} set={set} can={editor} facts={facts} />}
              {c.key === "audience" && <Audience draft={draft} setDraft={setDraft} can={editor} facts={facts} />}
              {c.key === "memory" && <Memory draft={draft} saved={saved} setDraft={setDraft} can={editor} facts={facts} />}
              {c.key === "defaults" && <Defaults draft={draft} set={set} can={editor} facts={facts} choices={choices} runs={draft.model === saved.model ? modelRuns : draft.model} />}
              {c.key === "thumbnails" && <Thumbnails draft={draft} setDraft={setDraft} can={editor} />}
              {c.key === "subs" && <Suggestions draft={draft} set={set} can={admin} facts={facts} />}
            </Group>
          ))}
        </form>

        <aside aria-label="What it comes to" className="flex-[2_1_380px] min-w-0 flex flex-col gap-3">
          <section className="card flex flex-col gap-2" data-channel-brief>
            <h2 className="font-mono text-base font-bold m-0">What the script writer is told</h2>
            <pre className="m-0 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg p-3 text-xs leading-relaxed font-sans" style={{ background: "var(--panel)", color: "var(--ink)" }} tabIndex={0} aria-label="The words the script writer is given about this channel" data-writer-text>
              {brief.text}
            </pre>
            <p className="m-0 text-xs text-[var(--mute)]" data-writer-size>{brief.sizeLine}</p>
            {brief.notTold.length > 0 && (
              <div className="text-xs" data-writer-missing>
                <span className="font-bold">Not told yet:</span>
                <ul className="m-0 mt-1 pl-4 flex flex-col gap-0.5">
                  {brief.notTold.map((n) => <li key={n}>{n}</li>)}
                </ul>
              </div>
            )}
            {brief.cutShort.length > 0 && (
              <div className="text-xs" data-writer-cut>
                <span className="font-bold">Cut short:</span>
                <ul className="m-0 mt-1 pl-4 flex flex-col gap-0.5">
                  {brief.cutShort.map((n) => <li key={n}>{n}</li>)}
                </ul>
              </div>
            )}
            <p className="m-0 text-xs text-[var(--mute)]">
              Word for word what the writer is given before it outlines a script for this channel. It follows what you type; it is used once you
              save. The steps after the outline get the name, the topic, the voice, the template and the memory again.
            </p>
          </section>

          <section aria-labelledby="kept-title" className="card !py-3 flex flex-col" data-channel-kept>
            <h2 id="kept-title" className="font-mono text-base font-bold m-0 mb-1">Made for this channel, kept elsewhere</h2>
            {kept.map((k) => (
              <div key={k.id} className="flex flex-wrap items-center gap-2 py-2 border-t border-[var(--line)]" data-kept={k.id}>
                <span className="basis-28 grow-0 shrink-0 text-sm font-bold">{k.name}</span>
                <span className="flex-1 basis-32 text-sm min-w-0">{k.value}</span>
                <Link href={k.href} className={`${SMALL_BTN} no-underline`}>{k.cta}</Link>
              </div>
            ))}
          </section>

          <section className="card flex flex-col gap-1.5">
            <h2 className="font-mono text-base font-bold m-0">Where it is used</h2>
            <p className="m-0 text-sm">
              Every script written for this channel from the moment you save: its outline, its draft and the rewrites after. Scripts already
              written don&apos;t change.
            </p>
          </section>
        </aside>
      </div>

      {children}
    </div>
  );
}

// ── A group ─────────────────────────────────────────────────────────────────

function ChipView({ chip }: { chip: Chip | null }) {
  if (!chip) return null;
  return <span className={CHIP} style={TONES[chip.tone]} data-group-state={chip.tone === "ok" ? "in-place" : chip.tone === "gap" ? "missing" : "off"}>{chip.text}</span>;
}

function Group({ card, open, onToggle, canChange, problem, children }: { card: GroupCard; open: boolean; onToggle: () => void; canChange: boolean; problem: string | null; children: ReactNode }) {
  const panel = `channel-${card.key}`;
  return (
    <section id={card.anchor} className="card !p-0 scroll-mt-4" data-channel-group={card.key}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle}
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 w-full min-h-[52px] px-3.5 py-2 text-left rounded-xl bg-transparent border-0 cursor-pointer text-[var(--ink)]">
        <span className="font-mono text-base font-bold">{card.title}</span>
        <span className="flex-1 basis-48 text-xs text-[var(--mute)] min-w-0 break-words" data-group-summary>{card.summary}</span>
        <ChipView chip={card.chip} />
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

type SetField = <K extends keyof ChannelDraft>(k: K, v: ChannelDraft[K]) => void;

function ReadOnly({ value, empty = "Blank" }: { value: string; empty?: string }) {
  return <span className="min-h-11 flex items-center text-sm font-normal break-words whitespace-pre-wrap">{value.trim() ? value : <span className="text-[var(--mute)]">{empty}</span>}</span>;
}

function Text({ label, name, value, onChange, can, placeholder, maxLength, mono, hint }: { label: string; name?: string; value: string; onChange: (v: string) => void; can: boolean; placeholder?: string; maxLength: number; mono?: boolean; hint?: string }) {
  return (
    <label className={`${LABEL} flex-1 basis-52`}>
      {label}
      {can ? (
        <input type="text" name={name} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} className={`${FIELD} ${mono ? "font-mono" : ""}`} />
      ) : (
        <ReadOnly value={value} empty={placeholder ? `Blank: ${placeholder}` : "Blank"} />
      )}
      {hint && <span className="text-2xs font-normal text-[var(--mute)]">{hint}</span>}
    </label>
  );
}

function Area({ label, name, value, onChange, can, placeholder, maxLength, rows = 3, hint }: { label: string; name: string; value: string; onChange: (v: string) => void; can: boolean; placeholder?: string; maxLength: number; rows?: number; hint?: ReactNode }) {
  return (
    <label className={LABEL}>
      {label}
      {can ? (
        <textarea name={name} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} rows={rows} className={AREA} />
      ) : (
        <ReadOnly value={value} />
      )}
      {hint && <span className="text-2xs font-normal text-[var(--mute)]">{hint}</span>}
    </label>
  );
}

// ── About the channel ───────────────────────────────────────────────────────

function About({ draft, set, can, facts, dirty }: { draft: ChannelDraft; set: SetField; can: boolean; facts: ChannelFacts; dirty: boolean }) {
  const [handle, setHandle] = useState("");
  const [linking, startLink] = useTransition();
  const known = STYLES.some((s) => s.value === draft.style);
  const relink = () => {
    const fd = new FormData();
    fd.set("channelId", facts.channelId);
    fd.set("handle", handle.trim());
    startLink(() => relinkYoutubeAction(fd));
  };
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Text label="Name" name="name" value={draft.name} onChange={(v) => set("name", v)} can={can} maxLength={LIMITS.name} />
        <label className={`${LABEL} flex-1 basis-52`}>
          Style
          {can ? (
            <select value={draft.style} onChange={(e) => set("style", e.target.value)} className={FIELD}>
              {!draft.style && <option value="">No style set</option>}
              {!known && draft.style && <option value={draft.style}>{draft.style} (saved earlier)</option>}
              {STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          ) : (
            <ReadOnly value={STYLES.find((s) => s.value === draft.style)?.label ?? draft.style} empty="No style set" />
          )}
        </label>
      </div>
      <Area label="What it is about" name="nicheDescription" value={draft.niche} onChange={(v) => set("niche", v)} can={can} maxLength={LIMITS.niche} rows={3}
        placeholder="e.g. Marketing for small businesses, one idea a minute: what to post, what to measure, what to skip." />
      {can && <AiAssist field="channel.nicheDescription" target="nicheDescription" channelId={facts.channelId} />}
      <Area label="What sets it apart" name="differentiation" value={draft.apart} onChange={(v) => set("apart", v)} can={can} maxLength={LIMITS.apart} rows={2}
        placeholder="e.g. Every video ends on one thing to do today, in under ten minutes."
        hint="Required: a channel without it counts as unfinished." />
      {can && <AiAssist field="channel.differentiation" target="differentiation" channelId={facts.channelId} />}

      <div className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2" data-channel-youtube>
        <span className="text-xs font-bold">YouTube</span>
        <p className="m-0 text-sm">
          {facts.linked ? <>Linked to <span className="font-mono">{facts.linked.handle ?? facts.linked.id}</span>. Its videos train the voice and the audience, and Intel compares against it.</>
            : <>Not linked to a YouTube channel, so the voice and the audience can only start from generic text.</>}
        </p>
        {can && (
          <div className="flex flex-wrap items-end gap-2">
            <label className={`${LABEL} flex-1 basis-52`}>
              {facts.linked ? "Link another YouTube channel" : "Link a YouTube channel"}
              <input type="text" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@handle" maxLength={200} className={`${FIELD} font-mono`} aria-describedby="relink-note" />
            </label>
            <button type="button" onClick={relink} disabled={linking || !handle.trim() || dirty} className={SMALL_BTN} data-channel-relink>
              {linking ? "Linking and retraining…" : "Link and retrain"}
            </button>
            <p id="relink-note" className="basis-full m-0 text-2xs text-[var(--mute)]">
              {dirty ? "Save or undo your changes first: linking reloads the page. " : ""}
              Linking takes the YouTube channel&apos;s own name and language, and retrains the voice and the audience from its videos at once. It isn&apos;t part of Save.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

// ── Voice ───────────────────────────────────────────────────────────────────

function Voice({ draft, set, can, facts }: { draft: ChannelDraft; set: SetField; can: boolean; facts: ChannelFacts }) {
  const profile = facts.profiles.find((p) => p.id === draft.voiceProfileId) ?? null;
  const voicePage = `/channels/${facts.channelId}/voice${profile ? `?profile=${profile.id}` : ""}`;
  if (!facts.profiles.length) {
    return (
      <p className="m-0 text-sm">
        This channel has no voice profile yet. One is made when the channel is set up, and a moment after it is linked to YouTube.{" "}
        <Link href={`/channels/${facts.channelId}/voice`} className="font-semibold">Open the voice page</Link>
      </p>
    );
  }
  const weak = profile && (profile.status === "untrained" || profile.status === "placeholder");
  return (
    <>
      <label className={LABEL}>
        The voice scripts use
        {can && facts.profiles.length > 1 ? (
          <select value={draft.voiceProfileId} onChange={(e) => set("voiceProfileId", e.target.value)} className={FIELD}>
            {!draft.voiceProfileId && <option value="">None chosen</option>}
            {facts.profiles.map((p) => <option key={p.id} value={p.id}>{p.label}{p.status === "untrained" || p.status === "placeholder" ? " (not trained)" : ""}</option>)}
          </select>
        ) : (
          <ReadOnly value={profile?.label ?? ""} empty="None chosen" />
        )}
      </label>
      {profile && (
        <>
          <p className="m-0 text-sm rounded-lg px-2.5 py-1.5" style={weak ? TONES.gap : TONES.mute} data-voice-status={profile.status}>{profile.line}</p>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold">How the profile describes the voice</span>
            <p className="m-0 text-sm whitespace-pre-wrap break-words max-h-48 overflow-auto rounded-lg p-2.5" style={{ background: "var(--panel)" }} tabIndex={0}>
              {profile.summary ? profile.summary : <span className="text-[var(--mute)]">It has no written summary: the writer is given its settings in plain words.</span>}
            </p>
            <span className="text-2xs text-[var(--mute)]">{profile.samples ? `${profile.samples} writing sample${profile.samples === 1 ? "" : "s"} on file.` : "No writing samples on file."}</span>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={voicePage} className={`${SMALL_BTN} no-underline`}>{weak ? "Train it" : "Train, refine or borrow a voice"}</Link>
        <span className="flex-1 basis-60 text-2xs text-[var(--mute)]">
          On the voice page: train it from this channel&apos;s videos or your writing samples, refine it in your own words, or borrow another creator&apos;s.
          Each keeps the voice before it as a version you can restore.
        </span>
      </div>
    </>
  );
}

// ── Audience ────────────────────────────────────────────────────────────────

function Audience({ draft, setDraft, can, facts }: { draft: ChannelDraft; setDraft: SetDraft; can: boolean; facts: ChannelFacts }) {
  const [newQ, setNewQ] = useState("");
  // Typing in a section makes it the person's own words: it stops being the generic placeholder (as it will be saved).
  const setSection = (k: SectionKey, v: string) => setDraft((d) => ({ ...d, sections: { ...d.sections, [k]: v }, placeholders: { ...d.placeholders, [k]: false } }));
  const setQ = (i: number, v: string) => setDraft((d) => ({ ...d, questions: d.questions.map((q, j) => (j === i ? v : q)) }));
  const removeQ = (i: number) => setDraft((d) => ({ ...d, questions: d.questions.filter((_, j) => j !== i) }));
  const addQ = () => {
    const t = newQ.trim();
    if (!t) return;
    setDraft((d) => ({ ...d, questions: [...d.questions, t.slice(0, LIMITS.question)] }));
    setNewQ("");
  };
  return (
    <>
      {AUDIENCE_SECTIONS.map((k) => (
        <div key={k} className="flex flex-col gap-1">
          <Area label={SECTION_LABEL[k]} name={`audience-${k}`} value={draft.sections[k]} onChange={(v) => setSection(k, v)} can={can} maxLength={LIMITS.section} rows={2}
            hint={draft.placeholders[k] && draft.sections[k].trim() ? <span style={{ color: "var(--amber-on)" }} data-audience-placeholder>Generic text, not drawn from this channel. Write your own, or redraft the audience from YouTube.</span> : undefined} />
          {can && <AiAssist field="audience.description" target={`audience-${k}`} channelId={facts.channelId} extra={{ "Which part of the audience this is": SECTION_LABEL[k] }} />}
        </div>
      ))}

      <div className="flex flex-col gap-1.5" data-audience-questions>
        <span className="text-xs font-bold">Questions they ask</span>
        <span className="text-2xs text-[var(--mute)]">The writer is given the first five, in this order.</span>
        {draft.questions.length === 0 && <span className="text-sm text-[var(--mute)]">None listed yet.</span>}
        {draft.questions.map((q, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-6 shrink-0 text-right text-xs font-bold tabular-nums" style={{ color: i < 5 ? "var(--ink)" : "var(--mute)" }}>{i + 1}</span>
            {can ? (
              <>
                <input type="text" value={q} onChange={(e) => setQ(i, e.target.value)} maxLength={LIMITS.question} aria-label={`Question ${i + 1}`} className={FIELD} />
                <button type="button" onClick={() => removeQ(i)} className={`${SMALL_BTN} shrink-0`} aria-label={`Remove question ${i + 1}`}><X className="w-3.5 h-3.5" aria-hidden /></button>
              </>
            ) : (
              <span className="text-sm">{q}</span>
            )}
          </div>
        ))}
        {can && (
          <div className="flex items-center gap-2">
            <span className="w-6 shrink-0" />
            <input type="text" value={newQ} onChange={(e) => setNewQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addQ(); } }}
              placeholder="Another question they ask" maxLength={LIMITS.question} aria-label="Another question they ask" className={FIELD} />
            <button type="button" onClick={addQ} disabled={!newQ.trim()} className={`${SMALL_BTN} shrink-0`}>Add</button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/channels/${facts.channelId}/audience`} className={`${SMALL_BTN} no-underline`}>Redraft from YouTube, photo and versions</Link>
        <span className="flex-1 basis-60 text-2xs text-[var(--mute)]">
          Redrafting reads the channel&apos;s latest YouTube data and writes at once; what was there is kept as a version you can restore. Saving here keeps one too.
        </span>
      </div>
    </>
  );
}

// ── Memory ──────────────────────────────────────────────────────────────────

function Memory({ draft, saved, setDraft, can, facts }: { draft: ChannelDraft; saved: ChannelDraft; setDraft: SetDraft; can: boolean; facts: ChannelFacts }) {
  const [body, setBody] = useState("");
  const forgotten = removedFacts(saved, draft);
  const remember = () => {
    const t = body.trim();
    if (!t) return;
    setDraft((d) => ({ ...d, facts: [...d.facts, { key: newKey(), id: null, body: t.slice(0, LIMITS.fact) }] }));
    setBody("");
  };
  const forget = (key: string) => setDraft((d) => ({ ...d, facts: d.facts.filter((f) => f.key !== key) }));
  const putBack = () => setDraft((d) => ({ ...d, facts: [...saved.facts.filter((f) => forgotten.some((x) => x.key === f.key)), ...d.facts] }));
  return (
    <>
      <p className="m-0 text-xs text-[var(--mute)]">Facts every script for this channel keeps to, so you never repeat them. The writer is told all of them, at every step.</p>
      {draft.facts.length === 0 && <span className="text-sm text-[var(--mute)]">Nothing remembered yet.</span>}
      <ul className="m-0 p-0 list-none flex flex-col">
        {draft.facts.map((f) => (
          <li key={f.key} className="flex items-start gap-2 py-2 border-t border-[var(--line)] first:border-t-0" data-memory-fact={f.id ? "saved" : "new"}>
            <span className="flex-1 min-w-0 text-sm whitespace-pre-wrap break-words">{f.body}</span>
            {!f.id && <span className={CHIP} style={TONES.gap}>Not saved yet</span>}
            {can && <button type="button" onClick={() => forget(f.key)} className={`${SMALL_BTN} shrink-0`}>{f.id ? "Forget" : "Remove"}</button>}
          </li>
        ))}
      </ul>
      {forgotten.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs rounded-lg px-2.5 py-1.5" style={TONES.gap} data-memory-forgotten>
          <span className="flex-1 basis-48">{forgotten.length === 1 ? "1 fact is" : `${forgotten.length} facts are`} forgotten when you save.</span>
          <button type="button" onClick={putBack} className={SMALL_BTN}>Put {forgotten.length === 1 ? "it" : "them"} back</button>
        </div>
      )}
      {can && (
        <div className="flex flex-col gap-1.5">
          <label className={LABEL}>
            Something to remember
            <textarea name="memoryNote" value={body} onChange={(e) => setBody(e.target.value.slice(0, LIMITS.fact))} rows={2} maxLength={LIMITS.fact} className={AREA}
              placeholder="e.g. Viewers are in the UK: use £ and UK spelling." />
            <span className="text-2xs font-normal text-[var(--mute)] tabular-nums">{body.length} / {LIMITS.fact}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={remember} disabled={!body.trim()} className={SMALL_BTN}>Remember this</button>
            <AiAssist field="memory.note" target="memoryNote" channelId={facts.channelId} label="Draft a note" />
          </div>
        </div>
      )}
    </>
  );
}

// ── Scripts start from ──────────────────────────────────────────────────────

function Defaults({ draft, set, can, facts, choices, runs }: { draft: ChannelDraft; set: SetField; can: boolean; facts: ChannelFacts; choices: ModelChoice[]; runs: string }) {
  const tpl = facts.templates.find((t) => t.id === draft.template);
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <label className={`${LABEL} flex-1 basis-52`}>
          Template
          {can ? (
            <select value={draft.template} onChange={(e) => set("template", e.target.value)} className={FIELD}>
              <option value="">No default (Flexible)</option>
              {!tpl && draft.template && <option value={draft.template}>A template that is gone</option>}
              {facts.templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>)}
            </select>
          ) : (
            <ReadOnly value={tpl ? `${tpl.name} (${tpl.kind})` : "No default (Flexible)"} />
          )}
        </label>
        <label className={`${LABEL} flex-1 basis-52`}>
          Language
          {can ? (
            <select value={draft.lang} onChange={(e) => set("lang", e.target.value)} className={FIELD}>
              {!(CHANNEL_LANGS as readonly string[]).includes(draft.lang) && <option value={draft.lang}>{langName(draft.lang)}</option>}
              {CHANNEL_LANGS.map((l) => <option key={l} value={l}>{langName(l)}</option>)}
            </select>
          ) : (
            <ReadOnly value={langName(draft.lang)} />
          )}
        </label>
      </div>
      <label className={LABEL}>
        Model that writes the scripts
        {can ? (
          <select value={draft.model} onChange={(e) => set("model", e.target.value)} className={FIELD}>
            <option value="">{facts.modelInherited}</option>
            <ModelOptions choices={choices} current={draft.model || null} detail />
          </select>
        ) : (
          <ReadOnly value={draft.model ? choices.find((m) => m.id === draft.model)?.label ?? draft.model : facts.modelInherited} />
        )}
      </label>
      <ModelChoiceNote choices={choices} current={draft.model || null} runs={runs} />
      <Text label="Narration voice (an ElevenLabs voice ID)" value={draft.narration} onChange={(v) => set("narration", v)} can={can} maxLength={40} mono
        placeholder="the default voice (Rachel)" hint="Blank uses the default voice. Copy the ID from the voice's page in ElevenLabs." />
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/channels/${facts.channelId}/templates`} className={`${SMALL_BTN} no-underline`}>Edit templates</Link>
        <span className="flex-1 basis-60 text-2xs text-[var(--mute)]">A new script starts from these; each script can change them for itself.</span>
      </div>
    </>
  );
}

// ── Thumbnails ──────────────────────────────────────────────────────────────

const THUMB_PLACEHOLDER: Record<(typeof THUMB_FIELDS)[number], string> = {
  palette: "e.g. #E5482F, off-white, charcoal",
  typography: "e.g. Bold sans, at most four words",
  facePosition: "e.g. Tight crop, eyes in the upper third",
  logoUrl: "https://…",
  styleNotes: "Anything else every thumbnail should keep to",
};

function Thumbnails({ draft, setDraft, can }: { draft: ChannelDraft; setDraft: SetDraft; can: boolean }) {
  const setT = (k: keyof ChannelDraft["thumb"], v: string) => setDraft((d) => ({ ...d, thumb: { ...d.thumb, [k]: v } }));
  return (
    <>
      <div className="flex flex-wrap gap-3">
        {(["palette", "typography"] as const).map((k) => (
          <Text key={k} label={THUMB_LABEL[k]} value={draft.thumb[k]} onChange={(v) => setT(k, v)} can={can} maxLength={LIMITS.short} placeholder={THUMB_PLACEHOLDER[k]} />
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {(["facePosition", "logoUrl"] as const).map((k) => (
          <Text key={k} label={THUMB_LABEL[k]} value={draft.thumb[k]} onChange={(v) => setT(k, v)} can={can} maxLength={LIMITS.short} placeholder={THUMB_PLACEHOLDER[k]} mono={k === "logoUrl"} />
        ))}
      </div>
      <Area label={THUMB_LABEL.styleNotes} name="thumbStyleNotes" value={draft.thumb.styleNotes} onChange={(v) => setT("styleNotes", v)} can={can} maxLength={LIMITS.styleNotes} rows={2} placeholder={THUMB_PLACEHOLDER.styleNotes} />
      <label className={`${LABEL} sm:max-w-60`}>
        {THUMB_LABEL.limit}
        {can ? (
          <input type="text" inputMode="numeric" value={draft.thumb.limit} onChange={(e) => setT("limit", e.target.value)} placeholder="No limit" maxLength={5} className={FIELD} />
        ) : (
          <ReadOnly value={draft.thumb.limit} empty="No limit" />
        )}
        <span className="text-2xs font-normal text-[var(--mute)]">Blank or 0 means no limit.</span>
      </label>
    </>
  );
}

// ── Suggestions from viewers ────────────────────────────────────────────────

function Suggestions({ draft, set, can, facts }: { draft: ChannelDraft; set: SetField; can: boolean; facts: ChannelFacts }) {
  const path = `/submit/${draft.slug.trim().toLowerCase() || facts.channelId}`;
  const url = `${facts.publicBase}${path}`;
  return (
    <>
      <p className="m-0 text-xs text-[var(--mute)]">A public form anyone can use to suggest a video. What comes in waits in the queue until you promote it to an idea.</p>
      {can ? (
        <label className="flex items-center gap-2 text-sm font-semibold min-h-11 cursor-pointer">
          <input type="checkbox" checked={draft.subsOpen} onChange={(e) => set("subsOpen", e.target.checked)} className="w-5 h-5" />
          Taking suggestions
        </label>
      ) : (
        <p className="m-0 text-sm font-semibold">{draft.subsOpen ? "Taking suggestions" : "Not taking suggestions"}</p>
      )}
      <label className={LABEL}>
        Address
        {can ? (
          <span className="flex items-center gap-1 font-mono text-sm font-normal min-w-0">/submit/
            <input type="text" value={draft.slug} onChange={(e) => set("slug", e.target.value)} placeholder={facts.channelId} maxLength={40} className={`${FIELD} font-mono flex-1 min-w-0`} aria-label="The form's address, after /submit/" />
          </span>
        ) : (
          <ReadOnly value={path} />
        )}
        <span className="text-2xs font-normal text-[var(--mute)]">Optional: 3 to 40 lowercase letters, digits and dashes. Blank uses the channel&apos;s id.</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <code className="flex-1 basis-60 min-w-0 truncate rounded px-2 py-1.5 text-xs font-mono" style={{ background: "var(--zebra)" }}>{url}</code>
        <CopyButton text={url} label="Copy the link" className={SMALL_BTN} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/channels/${facts.channelId}/submissions`} className={`${SMALL_BTN} no-underline`}>
          {facts.newSuggestions ? `Review ${facts.newSuggestions} new` : "Open the queue"}
        </Link>
        <span className="flex-1 basis-60 text-2xs text-[var(--mute)]">Each address can send five suggestions every ten minutes, and a hidden field turns away bots. New ones show in the bell, one notice per channel a day.</span>
      </div>
    </>
  );
}
