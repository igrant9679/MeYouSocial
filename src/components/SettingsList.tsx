"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { NO_MATCH, SETTINGS_HOME, matchesSetting, searchSummary, type SettingKind, type SettingOption } from "@/lib/settings-list";

/**
 * The one list of settings on /setup (lib/settings-list.ts says what it owns). The server reads
 * every value and decides who may change what; this draws the rows, filters them as you type,
 * and opens one row at a time for a change. A change is a plain form posted to the action that
 * owns the setting, with `back=/setup`, the row and the value it had (`was`) — so nothing here
 * writes, and Undo is the same form with the old value.
 */

export type SettingEdit = {
  action: string;
  field: string;
  hidden: Record<string, string>;
  options?: SettingOption[];
  /** A number or text row's effect sentence. */
  effect?: string;
  unit?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  blank?: string;
  placeholder?: string;
  /** Asked for before a value that needs a typed word (full autonomy ON). */
  confirm?: { when: string; name: string; word: string };
  /** What the change will alter, shown once a different value is picked. */
  preview?: { title: string; lines: string[] };
  /** A sentence about how this row sits with the others (a step that is off, say). */
  hint?: string;
};

export type SettingRow = {
  id: string;
  group: string;
  kind: SettingKind;
  name: string;
  note: string;
  words: string;
  /** The stored value, what the form starts from and what Undo goes back to. */
  value: string;
  label: string;
  detail?: string;
  flag: boolean;
  changed: boolean;
  /** Open, for a page row this person can follow. */
  href: string | null;
  more: { text: string; href: string } | null;
  /** Said in place of Open or Change when this person can't use either. */
  closed?: string;
  edit: SettingEdit | null;
};

type Action = (formData: FormData) => void | Promise<void>;

/** A text box: the app gives inputs no border of their own. */
const FIELD = "min-h-11 text-sm px-2.5 rounded-lg border border-[var(--line-2)] bg-[var(--card)]";

export function SettingsList({
  groups,
  rows,
  actions,
  summary,
  initialOpen,
  openError,
  pause,
  banners,
  attention,
  footnote,
}: {
  groups: ReadonlyArray<{ id: string; title: string; note: string }>;
  rows: SettingRow[];
  actions: Record<string, Action>;
  summary: string;
  initialOpen: string | null;
  /** Why the last save of `initialOpen` was refused, said again inside the row. */
  openError: string | null;
  pause: ReactNode;
  banners: ReactNode;
  attention: ReactNode;
  footnote: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [draft, setDraft] = useState<string>(() => rows.find((r) => r.id === initialOpen)?.value ?? "");
  const [typed, setTyped] = useState("");
  const groupTitle = useMemo(() => new Map(groups.map((g) => [g.id, g.title])), [groups]);
  const shown = rows.filter((r) => matchesSetting({ ...r, valueLabel: r.label, group: groupTitle.get(r.group) }, q));
  const searching = q.trim() !== "";

  // A refused save comes back with its row open: bring the row into view.
  useEffect(() => {
    if (initialOpen) document.querySelector(`[data-setting="${CSS.escape(initialOpen)}"]`)?.scrollIntoView({ block: "center" });
  }, [initialOpen]);

  const toggle = (r: SettingRow) => {
    if (open === r.id) {
      setOpen(null);
      return;
    }
    setOpen(r.id);
    setDraft(r.value);
    setTyped("");
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
        <h1 className="font-mono text-2xl font-bold m-0">Settings</h1>
        <p className="text-sm text-[var(--mute)] m-0" aria-live="polite" data-settings-summary>
          {searching ? searchSummary(shown.length, q) : summary}
        </p>
        <span className="flex-1" />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(null);
          }}
          placeholder="Find a setting"
          aria-label="Find a setting"
          className={`${FIELD} w-full sm:w-64`}
          data-settings-search
        />
        {pause}
      </div>

      {banners}
      {!searching && attention}
      {shown.length === 0 && <p className="text-sm m-0 mb-3" data-settings-nomatch>{NO_MATCH}</p>}

      <div className="flex flex-col gap-3">
        {groups.map((g) => {
          const mine = shown.filter((r) => r.group === g.id);
          if (!mine.length) return null;
          return (
            <section key={g.id} aria-label={g.title} className="card !py-1.5" data-settings-group={g.id}>
              <div className="flex flex-wrap items-baseline gap-2 pt-2.5 pb-2">
                <h2 className="font-mono text-base font-bold m-0">{g.title}</h2>
                <span className="text-xs text-[var(--mute)]">{g.note}</span>
              </div>
              {mine.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  isOpen={open === r.id}
                  draft={open === r.id ? draft : r.value}
                  typed={typed}
                  onToggle={() => toggle(r)}
                  onDraft={setDraft}
                  onTyped={setTyped}
                  action={r.edit ? actions[r.edit.action] : undefined}
                  error={r.id === initialOpen && draft === r.value ? openError : null}
                />
              ))}
            </section>
          );
        })}
      </div>

      <p className="text-xs text-[var(--mute)] mt-3 mb-0">{footnote}</p>
    </div>
  );
}

function Row({
  r,
  isOpen,
  draft,
  typed,
  onToggle,
  onDraft,
  onTyped,
  action,
  error,
}: {
  r: SettingRow;
  isOpen: boolean;
  draft: string;
  typed: string;
  onToggle: () => void;
  onDraft: (v: string) => void;
  onTyped: (v: string) => void;
  action: Action | undefined;
  error: string | null;
}) {
  const panelId = useId();
  const e = r.edit;
  const canChange = !!(e && action);
  return (
    <div className="flex flex-col gap-2.5 py-2.5 border-t border-[var(--line)]" data-setting={r.id}>
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_8rem] gap-x-4 gap-y-1.5 sm:items-center">
        <span className="min-w-0 flex flex-col">
          <span className="text-sm font-bold">{r.name}</span>
          <span className="text-xs text-[var(--mute)]">{r.note}</span>
        </span>
        <span className="min-w-0 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-semibold" data-setting-value>{r.label}</span>
          {r.changed && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-bold whitespace-nowrap" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} data-setting-changed>
              Changed just now
            </span>
          )}
          {r.flag && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-bold whitespace-nowrap" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-setting-flag>
              Needs attention
            </span>
          )}
          {r.detail && <span className="basis-full text-xs text-[var(--mute)]">{r.detail}</span>}
        </span>
        <span className="flex sm:justify-end">
          {r.kind === "page" ? (
            r.href ? (
              <Link href={r.href} className="btn sm" aria-label={`Open ${r.name}`}>Open</Link>
            ) : (
              <span className="text-2xs text-[var(--mute)] sm:text-right">{r.closed}</span>
            )
          ) : canChange ? (
            <button type="button" className="btn sm" aria-label={`${isOpen ? "Close" : "Change"} ${r.name}`} aria-expanded={isOpen} aria-controls={panelId} onClick={onToggle} data-setting-change>
              {isOpen ? "Close" : "Change"}
            </button>
          ) : r.closed ? (
            <span className="text-2xs text-[var(--mute)] sm:text-right">{r.closed}</span>
          ) : null}
        </span>
      </div>

      {isOpen && e && action && (
        <Panel id={panelId} r={r} e={e} action={action} draft={draft} typed={typed} onDraft={onDraft} onTyped={onTyped} onCancel={onToggle} error={error} />
      )}
    </div>
  );
}

function Panel({
  id,
  r,
  e,
  action,
  draft,
  typed,
  onDraft,
  onTyped,
  onCancel,
  error,
}: {
  id: string;
  r: SettingRow;
  e: SettingEdit;
  action: Action;
  draft: string;
  typed: string;
  onDraft: (v: string) => void;
  onTyped: (v: string) => void;
  onCancel: () => void;
  error: string | null;
}) {
  const different = draft.trim() !== r.value.trim();
  const asking = !!(e.confirm && draft === e.confirm.when && r.value !== e.confirm.when);
  const confirmed = !asking || typed.trim().toUpperCase() === e.confirm?.word;
  const effect = r.kind !== "choice" ? e.effect ?? ""
    : different ? e.options?.find((o) => o.value === draft)?.effect ?? ""
    : "This is how it is set now. Pick another to see what it would do.";
  const zones = useZones(r.kind === "text" && e.field === "timezone");

  return (
    <form action={action} id={id} className="flex flex-col gap-2.5 p-3 rounded-lg bg-[var(--zebra)]" data-setting-panel={r.id}>
      <input type="hidden" name="back" value={SETTINGS_HOME} />
      <input type="hidden" name="row" value={r.id} />
      <input type="hidden" name="was" value={r.value} />
      {Object.entries(e.hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}

      {r.kind === "choice" && e.options && (
        <fieldset className="m-0 p-0 border-0 min-w-0">
          <legend className="sr-only">{r.name}</legend>
          <div className="flex flex-wrap gap-2">
            {e.options.map((o) => (
              <label
                key={o.value || "(blank)"}
                className="flex flex-col gap-0.5 flex-1 basis-44 min-h-11 px-3 py-2 rounded-lg border-2 border-[var(--line-2)] bg-[var(--card)] cursor-pointer has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--accent-soft)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent)]"
              >
                <input type="radio" name={e.field} value={o.value} checked={draft === o.value} onChange={() => onDraft(o.value)} className="sr-only" />
                <span className="text-sm font-bold">{o.label}</span>
                <span className="text-xs text-[var(--mute)]">{o.means}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {r.kind === "number" && (
        <label className="flex flex-wrap items-center gap-2 text-xs font-bold">
          {r.name}
          <input
            type="number"
            inputMode="numeric"
            name={e.field}
            min={e.min}
            max={e.max}
            step={1}
            value={draft}
            aria-label={r.name}
            required={!e.blank}
            placeholder={e.blank ?? ""}
            onChange={(ev) => onDraft(ev.target.value)}
            className={`${FIELD} w-28`}
          />
          <span className="text-xs font-medium text-[var(--mute)]">{e.unit}</span>
        </label>
      )}

      {r.kind === "text" && (
        <label className="flex flex-wrap items-center gap-2 text-xs font-bold">
          {r.name}
          <input
            type="text"
            name={e.field}
            value={draft}
            aria-label={r.name}
            required
            maxLength={e.maxLength}
            placeholder={e.placeholder}
            list={zones.length ? `${id}-zones` : undefined}
            autoComplete="off"
            onChange={(ev) => onDraft(ev.target.value)}
            className={`${FIELD} flex-1 basis-60 min-w-0`}
          />
          {zones.length > 0 && (
            <datalist id={`${id}-zones`}>
              {zones.map((z) => <option key={z} value={z} />)}
            </datalist>
          )}
        </label>
      )}

      {asking && e.confirm && (
        <label className="flex flex-wrap items-center gap-2 text-xs font-bold">
          Type {e.confirm.word} to confirm
          <input name={e.confirm.name} value={typed} onChange={(ev) => onTyped(ev.target.value)} autoComplete="off" className={`${FIELD} w-48`} data-setting-confirm />
        </label>
      )}

      {different && e.preview && e.preview.lines.length > 0 && (
        <div className="text-xs" data-setting-preview>
          <b>{e.preview.title}</b>
          <ul className="m-0 mt-1 pl-4">
            {e.preview.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      )}

      {error && <p className="m-0 text-xs font-semibold" style={{ color: "var(--rose-on)" }} role="alert" data-setting-error>{error}</p>}
      <p className="m-0 text-xs" aria-live="polite" data-setting-effect>{effect}</p>
      {e.hint && <p className="m-0 text-xs" style={{ color: "var(--amber-on)" }} data-setting-hint>{e.hint}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton className="btn primary" pendingText="Saving…" disabled={!different || !confirmed}>Save</SubmitButton>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <span className="flex-1" />
        {r.more && <Link href={r.more.href} className="text-xs font-semibold underline">{r.more.text}</Link>}
      </div>
    </form>
  );
}

/** The browser's time zones; none during the server's render, so the two renders agree. */
const NO_ZONES: string[] = [];
let zonesCache: string[] | null = null;
const browserZones = () => (zonesCache ??= (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? NO_ZONES);
const noSubscribe = () => () => {};

function useZones(want: boolean): string[] {
  const zones = useSyncExternalStore(noSubscribe, browserZones, () => NO_ZONES);
  return want ? zones : NO_ZONES;
}
