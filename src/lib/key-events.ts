import { db } from "@/lib/db";
import { setWorkspaceSetting } from "@/lib/settings";

/**
 * What the content earned (2026-12-17, Publisher roadmap step 1a): GA4's key events — a sign-up, a purchase, a form
 * sent, whatever the site marks — for each article and for the visits social posts and AI assistants sent.
 *
 * ⚠ A site that marks NO key events has nothing to count, and that is never a zero: the sync stores null and every
 * surface says the site marks none (`keyEventsReason`). Whether it marks any is read from GA4's Admin API on each
 * normal sync and kept here (`analytics:key_events`); when that read fails the numbers are stored as GA4 gives them.
 *
 * Counted on the LANDING page: an article's key events are the ones in sessions that began on it, and its share is
 * the sessions with a key event out of the sessions that began there. GA4 gives the share as `sessionKeyEventRate`.
 */

export const KEY_EVENTS_KEY = "analytics:key_events";

/** `names`: the events the property marks, [] = none; null = the read failed (`error` says why). */
export type KeyEventSetup = { at: string; names: string[] | null; error: string | null };

export async function readKeyEventSetup(workspaceId: string): Promise<KeyEventSetup | null> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: KEY_EVENTS_KEY } } });
  if (!row?.value) return null;
  try {
    const v = JSON.parse(row.value) as KeyEventSetup;
    return v && typeof v.at === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Ask GA4 which events the property marks and keep the answer. A failed read keeps the names last read. */
export async function refreshKeyEventSetup(workspaceId: string, list: () => Promise<string[] | null>): Promise<KeyEventSetup | null> {
  const at = new Date().toISOString();
  let next: KeyEventSetup | null;
  try {
    const names = await list();
    next = names === null ? null : { at, names: [...new Set(names)].sort(), error: null };
  } catch (e) {
    const prev = await readKeyEventSetup(workspaceId);
    next = { at, names: prev?.names ?? null, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
  await setWorkspaceSetting(workspaceId, KEY_EVENTS_KEY, next ? JSON.stringify(next) : "");
  return next;
}

/** The property is known to mark no key events — so there is nothing to count, and nothing may read as 0. */
export const marksNone = (s: KeyEventSetup | null | undefined) => !!s && Array.isArray(s.names) && s.names.length === 0;

/**
 * GA4 documents `sessionKeyEventRate` as "the percentage of sessions…" without saying whether the API sends 0.05 or
 * 5 for five per cent. Its other rates are fractions, so a fraction is assumed — unless any rate in the response is
 * over 1, which only a percentage can be. Returns what to multiply each rate by.
 */
export function rateScale(rates: number[]): number {
  return rates.some((r) => Number.isFinite(r) && r > 1) ? 0.01 : 1;
}

/** Sessions with a key event, from the sessions and GA4's rate for them (bounded, rounded). */
export function keySessionsOf(sessions: number, rate: number, scale: number): number {
  const r = Number.isFinite(rate) ? Math.min(1, Math.max(0, rate * scale)) : 0;
  return Math.round(Math.max(0, sessions) * r);
}

/** Read a metric GA4 sent as a string. */
export const metricNum = (v: string | undefined) => {
  const n = Number(v ?? "");
  return Number.isFinite(n) ? n : 0;
};

/** "3.1%" of the visits that began there had a key event; null when no visit began there. */
export function shareText(keySessions: number | null, landings: number | null): string | null {
  if (keySessions == null || !landings) return null;
  const pct = (keySessions / landings) * 100;
  return `${pct > 0 && pct < 0.1 ? "<0.1" : pct.toFixed(1)}%`;
}

/**
 * Why a key-event figure is a dash, in a person's words — the reason is always one of these, never a bare "—".
 * `measured` = some reading in the window had a key-event figure.
 */
export function keyEventsReason(input: { ga4: boolean; setup: KeyEventSetup | null; measured: boolean; wrong?: string | null }): string {
  if (!input.ga4) return "GA4 isn't connected";
  // The property's own set-up says nothing about a website it doesn't count.
  if (input.wrong && !input.measured) return `${input.wrong.replace(/\.$/, "")} (Settings → Analytics)`;
  if (marksNone(input.setup)) return "This site marks no key events in GA4";
  if (!input.measured) return "No GA4 readings in this period";
  return "";
}

/** One line for Settings → Analytics: what GA4 said about key events. */
export function keyEventSetupLine(s: KeyEventSetup | null): string {
  if (!s) return "Not read yet — the next sync asks GA4 which events this site marks as key events.";
  if (s.names === null) return `Couldn't ask GA4 which key events this site marks: ${s.error ?? "no answer"}. The numbers are kept as GA4 reports them.`;
  if (!s.names.length) return "This site marks no key events in GA4, so there are no results to count. Mark one in GA4 → Admin → Events (a sign-up, a form sent, a purchase), and the next sync counts it.";
  const shown = s.names.slice(0, 6).join(", ");
  return `GA4 counts ${shown}${s.names.length > 6 ? ` and ${s.names.length - 6} more` : ""}.${s.error ? ` (The last read failed: ${s.error}; these are from the one before.)` : ""}`;
}
