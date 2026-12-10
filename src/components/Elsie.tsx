"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Compass, X, ArrowRight, ArrowLeft, Check, Play } from "lucide-react";
import { clearGuidePositionAction, markGuideStepsDoneAction, resumeGuideAction, setGuideEnabledAction, snoozeGuideAction } from "@/app/actions/guide";

/**
 * Elsie's guided tour. ("L-S-I" said aloud is *el-ess-eye*.) Since 2026-11-16
 * Elsie is also the assistant (AssistantDock.tsx) — one name for both — so the
 * top-bar switch this renders is labelled "Tour", and her header button opens
 * the pane.
 *
 * Renders two things: the on/off button that lives in the top bar, and the
 * coach-mark overlay itself — a spotlight cut around the thing being explained,
 * an arrow, and a popup.
 *
 * ── Choices worth knowing ───────────────────────────────────────────────────
 * • Anchors are `data-elsie="…"` attributes, not CSS selectors. A selector like
 *   `.btn:nth-child(3)` breaks the first time someone reorders a toolbar, and
 *   breaks SILENTLY — the tour would just point at the wrong thing.
 * • The spotlight is one element with a huge `box-shadow` spread, rather than
 *   four divs forming a mask. It can't develop seams, and it animates as one.
 * • The overlay swallows clicks. A tour that lets you click through it lets you
 *   navigate away mid-step and strand the highlight; steps that want you to act
 *   carry an explicit "take me there" link instead.
 * • Steps whose anchor is missing are SKIPPED, not left pointing at nothing —
 *   a page can legitimately not render a control (no accounts, no permission).
 */

export type ElsieStep = {
  id: string;
  title: string;
  body: string;
  anchor?: string;
  route?: string;
  cta?: { label: string; href: string };
  kind: "setup" | "tour";
};

const TIP_WIDTH = 340;
const GAP = 14; // space between spotlight and popup
const PAD = 6; // spotlight padding around the target

type Placement = "top" | "bottom" | "left" | "right" | "center";
type Box = { top: number; left: number; width: number; height: number };

function findAnchor(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-elsie="${CSS.escape(key)}"]`);
}

export type ElsieTrack = { id: string; label: string; blurb: string; steps: ElsieStep[] };

export function Elsie({
  steps: serverSteps,
  tracks: serverTracks = [],
  enabled,
  outstanding,
  snoozed,
  resumeAt = null,
}: {
  /** Already filtered server-side to what's relevant and not yet done. */
  steps: ElsieStep[];
  /**
   * The other tours, offered on the welcome card. Resolved server-side because
   * a track's membership depends on `needed` predicates that can't be sent to
   * the client.
   */
  tracks?: ElsieTrack[];
  enabled: boolean;
  /** Outstanding setup steps — badges the button. */
  outstanding: number;
  /** Dismissed earlier this session — she stays available but won't auto-open. */
  snoozed: boolean;
  /** Where "Not now" left the last tour (E-SHL-07): she starts there, and Resume opens there. */
  resumeAt?: { track: string | null; step: string } | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // "Not now" hides the overlay without switching Elsie off. Seeded from the
  // session snooze so a dismissal survives navigation — this component
  // re-mounts constantly, and local state alone reset on every page change.
  const [dismissed, setDismissed] = useState(snoozed);
  // Held still while she's open: Next marks a step done, the layout refreshes,
  // and the server's list drops that step — an index into a list shrinking
  // under it skipped the step after (found verifying E-SHL-07). While she's
  // closed she takes the server's newest lists, keeping her place by step id.
  const [held, setHeld] = useState({ steps: serverSteps, tracks: serverTracks });
  const listFor = (h: typeof held, track: string | null) =>
    track ? (h.tracks.find((t) => t.id === track)?.steps.filter((x) => x.id !== "welcome") ?? h.steps) : h.steps;
  // The tour and step "Not now" left (E-SHL-07): a chosen tour comes back as
  // that tour, and the index starts on that step if it's still to do.
  const resumeTrack = resumeAt?.track && held.tracks.some((t) => t.id === resumeAt.track) ? resumeAt.track : null;
  const [index, setIndex] = useState(() => Math.max(0, listFor(held, resumeTrack).findIndex((x) => x.id === resumeAt?.step)));
  /**
   * A tour picked from the welcome card. Null = the default run (outstanding
   * setup, then the short tour). Switching resets to the first step of it.
   */
  const [chosen, setChosen] = useState<string | null>(resumeTrack);
  if ((dismissed || !enabled) && (held.steps !== serverSteps || held.tracks !== serverTracks)) {
    const next = { steps: serverSteps, tracks: serverTracks };
    const at = listFor(held, chosen)[index]?.id;
    setHeld(next);
    setIndex(Math.max(0, listFor(next, chosen).findIndex((x) => x.id === at)));
  }
  const tracks = held.tracks;
  // Welcome is dropped from a chosen tour — it's the card you picked from.
  const steps = listFor(held, chosen);
  /**
   * Whether the CURRENT step was reached by the user pressing Next/Back.
   *
   * Gates navigation. Elsie used to `router.push` to a step's route whenever
   * its anchor was missing — including on auto-open, which meant opening any
   * page could yank you somewhere else entirely. Going to /ideas and landing on
   * /admin/connections is not a guide, it's a hijack. She may now only navigate
   * when you asked her to continue.
   */
  const userDriven = useRef(false);
  const [target, setTarget] = useState<Box | null>(null);
  const [placement, setPlacement] = useState<Placement>("bottom");
  const [tipPos, setTipPos] = useState<{ top: number; left: number; height: number } | null>(null);
  const [ready, setReady] = useState(false);
  const tipRef = useRef<HTMLDivElement>(null);
  /**
   * The step we already navigated for, and a nudge to look again after it. A
   * route that redirects (/social → /distribute, /admin → /setup/people) never
   * matched, so she pushed and waited for a URL that would never come, with no
   * popup on screen (SHL-08). Once sent there, she looks on whatever page the
   * navigation ended on.
   */
  const navigatedFor = useRef<string | null>(null);
  const [navTick, setNavTick] = useState(0);

  const step: ElsieStep | undefined = steps[index];
  const open = enabled && !dismissed && Boolean(step);

  /** Measure the anchor and place the popup around it. */
  const reposition = useCallback(() => {
    if (!step) return;
    if (!step.anchor) {
      setTarget(null);
      setPlacement("center");
      setReady(true);
      return;
    }
    const el = findAnchor(step.anchor);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const box: Box = { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
    setTarget(box);

    const tipH = tipRef.current?.offsetHeight ?? 190;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer below, then above, then the sides — whichever genuinely fits.
    let place: Placement = "bottom";
    if (box.top + box.height + GAP + tipH <= vh - 8) place = "bottom";
    else if (box.top - GAP - tipH >= 8) place = "top";
    else if (box.left + box.width + GAP + TIP_WIDTH <= vw - 8) place = "right";
    else if (box.left - GAP - TIP_WIDTH >= 8) place = "left";
    else place = "center";
    setPlacement(place);

    if (place === "center") {
      setTipPos(null);
      setReady(true);
      return;
    }
    let top: number;
    let left: number;
    if (place === "bottom" || place === "top") {
      top = place === "bottom" ? box.top + box.height + GAP : box.top - GAP - tipH;
      left = box.left + box.width / 2 - TIP_WIDTH / 2;
    } else {
      top = box.top + box.height / 2 - tipH / 2;
      left = place === "right" ? box.left + box.width + GAP : box.left - GAP - TIP_WIDTH;
    }
    // Keep it fully on screen — a popup half off the edge is worse than one
    // slightly off-centre from its target.
    left = Math.max(8, Math.min(left, vw - TIP_WIDTH - 8));
    top = Math.max(8, Math.min(top, vh - tipH - 8));
    setTipPos({ top, left, height: tipH });
    setReady(true);
  }, [step]);

  // Locate the current step's anchor, navigating and waiting if needed.
  useEffect(() => {
    if (!open || !step) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new step hides the popup until its anchor is found and measured
    setReady(false);
    let cancelled = false;

    if (!step.anchor) {
      reposition();
      return;
    }
    // Only ever navigate on an explicit Next/Back. On auto-open we stay put and
    // fall through: if the anchor isn't here, the step renders as a centred
    // card with its "take me there" link, which the reader chooses to follow.
    if (step.route && pathname !== step.route) {
      if (!userDriven.current) {
        setTarget(null);
        setPlacement("center");
        setReady(true);
        return;
      }
      if (navigatedFor.current !== step.id) {
        navigatedFor.current = step.id;
        router.push(step.route);
        // The effect re-runs when pathname changes. If it doesn't (the route
        // redirected back to this page), look again anyway shortly.
        const again = setTimeout(() => setNavTick((n) => n + 1), 1500);
        return () => clearTimeout(again);
      }
      // Already sent there and the URL ended elsewhere: look for the anchor here.
    }

    // Tell interested components to make this anchor visible BEFORE measuring.
    // The grouped left rail listens: a nav item inside a folded group is
    // display:none, whose rect is an all-zero box at the viewport corner — the
    // spotlight would point confidently at nothing. The rail expands the
    // owning group on this event, and the delayed re-measure below sees the
    // opened layout.
    window.dispatchEvent(new CustomEvent("elsie:reveal", { detail: step.anchor }));

    // The anchor may mount a frame or two after the route settles.
    const deadline = Date.now() + 2500;
    const tick = () => {
      if (cancelled) return;
      const el = findAnchor(step.anchor!);
      if (el) {
        // Instant, not smooth: a smooth scroll is still moving when we measure,
        // which puts the spotlight where the target *was*.
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
        // Measure NOW, then correct once layout has settled. Deliberately not
        // requestAnimationFrame: browsers suspend rAF in a hidden or background
        // tab, so anyone who switched tabs mid-tour would come back to a guide
        // stuck with no popup. setTimeout still fires (throttled) when hidden.
        reposition();
        setTimeout(() => { if (!cancelled) reposition(); }, 60);
        return;
      }
      if (Date.now() > deadline) {
        if (userDriven.current) {
          // Following the tour and this control genuinely isn't here — skip on
          // rather than point at nothing.
          setIndex((i) => (i + 1 < steps.length ? i + 1 : i));
        } else {
          // Auto-opened somewhere the anchor doesn't exist. Show the step as a
          // plain card; silently advancing would race through the tour behind
          // the reader's back.
          setTarget(null);
          setPlacement("center");
          setReady(true);
        }
        return;
      }
      setTimeout(tick, 80);
    };
    tick();
    return () => { cancelled = true; };
  }, [open, step, pathname, router, reposition, steps.length, navTick]);

  // Re-measure once the popup has its real height, and on scroll/resize.
  useLayoutEffect(() => {
    if (!open || !ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- measuring the rendered popup and placing it is this effect's job
    reposition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, index]);

  useEffect(() => {
    if (!open) return;
    const onMove = () => reposition();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, reposition]);

  const finish = useCallback(
    (completed: boolean) => {
      setDismissed(true);
      // Fire and forget: closing must feel instant, and a failed cookie write
      // only costs the reader seeing a step again.
      if (completed) {
        // Reached the end — record the lot so she doesn't start over.
        void markGuideStepsDoneAction(steps.map((s) => s.id));
        void clearGuidePositionAction();
      } else {
        // "Not now". Deliberately does NOT mark the current step done: you
        // dismissed it, you didn't complete it, so it should be waiting where
        // you left it. The snooze is what stops her reappearing — and it has to
        // be server-side, because this component remounts on every navigation.
        void snoozeGuideAction(steps[index] ? { track: chosen, step: steps[index].id } : undefined);
      }
    },
    [steps, index, chosen],
  );

  // Resume (E-SHL-07): back where "Not now" left her — the toggle beside it
  // turns her off, which is not the same thing.
  const resume = useCallback(() => {
    userDriven.current = true;
    setDismissed(false);
    void resumeGuideAction();
  }, []);
  // The phone drawer's "Open the guided tour" (E-SHL-10).
  useEffect(() => {
    window.addEventListener("elsie:open", resume);
    return () => window.removeEventListener("elsie:open", resume);
  }, [resume]);

  // Help → Tours Elsie can give → Take it (2026-12-07): that tour from its first step. Help also calls
  // startTourAction, which forgets the tour's steps, so a tour taken before comes back in the next lists: she
  // steps aside (closed, she takes the server's newest lists) and opens once the tour is in them. Given up
  // after a few seconds, so a stray request can't open her later by surprise.
  const wanted = useRef<{ track: string; until: number } | null>(null);
  const [wantTick, setWantTick] = useState(0);
  useEffect(() => {
    const onTour = (e: Event) => {
      const track = (e as CustomEvent<string>).detail;
      if (typeof track !== "string" || !track) return;
      wanted.current = { track, until: Date.now() + 8000 };
      setDismissed(true);
      setWantTick((n) => n + 1);
    };
    window.addEventListener("elsie:tour", onTour);
    return () => window.removeEventListener("elsie:tour", onTour);
  }, []);
  useEffect(() => {
    const want = wanted.current;
    if (!want || !enabled) return;
    if (Date.now() > want.until) { wanted.current = null; return; }
    const t = held.tracks.find((x) => x.id === want.track);
    if (!t || !t.steps.some((x) => x.id !== "welcome")) return; // not in these lists yet
    wanted.current = null;
    userDriven.current = true;
    setChosen(want.track);
    setIndex(0);
    setDismissed(false);
    void resumeGuideAction();
  }, [held, enabled, wantTick]);

  const next = useCallback(() => {
    userDriven.current = true;
    if (index + 1 >= steps.length) {
      finish(true);
      return;
    }
    void markGuideStepsDoneAction([steps[index].id]);
    setIndex((i) => i + 1);
  }, [index, steps, finish]);

  const back = useCallback(() => {
    userDriven.current = true;
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  // Esc closes; arrows step. Only while she's actually on screen — `open` is
  // true while she is still finding a step's anchor, and the arrows and Escape
  // were swallowed with nothing visible (SHL-08).
  useEffect(() => {
    if (!open || !ready) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
      else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); back(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, ready, next, back, finish]);

  useEffect(() => {
    if (open && ready) tipRef.current?.focus();
  }, [open, ready, index]);

  return (
    <>
      {/* The top-bar switch. A form, so it works before hydration too. */}
      <form action={setGuideEnabledAction} className="shrink-0 hidden md:block">
        <input type="hidden" name="on" value={enabled ? "0" : "1"} />
        <button
          type="submit"
          data-elsie="elsie-button"
          onClick={() => { setDismissed(false); userDriven.current = false; }}
          title={enabled ? "Turn Elsie's guided tour off" : "Turn Elsie's guided tour on — she'll walk you through the app"}
          aria-pressed={enabled}
          className="relative inline-flex items-center gap-1.5 h-11 px-2.5 rounded-xl text-sm font-semibold transition-colors hover:bg-[var(--zebra)]"
          style={enabled ? { background: "var(--accent-soft)", color: "var(--accent-on)" } : { color: "var(--mute)" }}
        >
          <Compass className="w-[19px] h-[19px]" strokeWidth={2.25} />
          <span className="hidden @5xl:inline">Tour</span>
          {outstanding > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full text-micro font-mono font-bold grid place-items-center"
              // --bg, not white: --amber-on is dark in light mode and light in dark mode (check-contrast).
              style={{ background: "var(--amber-on)", color: "var(--bg)" }}
              title={`${outstanding} setup step${outstanding === 1 ? "" : "s"} outstanding`}
            >
              {outstanding}
            </span>
          )}
        </button>
      </form>

      {enabled && dismissed && step && (
        <button
          type="button"
          onClick={resume}
          data-elsie-resume
          title={`Pick the tour up where you left it: “${step.title}”`}
          className="shrink-0 hidden md:inline-flex items-center gap-1 h-8 px-2 rounded-lg text-2xs font-semibold hover:bg-[var(--zebra)]"
          style={{ color: "var(--accent-on)" }}
        >
          {/* The words from 90 rem (2026-12-10): below that ▶ and the step say it, with the title above. */}
          <Play className="w-3.5 h-3.5" /> <span className="hidden @min-[90rem]:inline">Resume tour</span> <span className="font-mono text-micro text-[var(--mute)]">{index + 1}/{steps.length}</span>
        </button>
      )}

      {open && ready && (
        <div className="fixed inset-0 z-[100]" role="presentation">
          {/* Spotlight, or a plain scrim for anchorless steps. */}
          {target ? (
            <div
              aria-hidden
              className="absolute rounded-xl pointer-events-none transition-all duration-200 motion-reduce:transition-none"
              style={{
                top: target.top,
                left: target.left,
                width: target.width,
                height: target.height,
                boxShadow: "0 0 0 9999px rgba(10,12,16,0.62)",
                outline: "2px solid var(--accent)",
                outlineOffset: 2,
              }}
            />
          ) : (
            <div aria-hidden className="absolute inset-0" style={{ background: "rgba(10,12,16,0.62)" }} />
          )}

          {/* Click-swallowing layer, under the popup. */}
          <div className="absolute inset-0" onClick={() => finish(false)} aria-hidden />

          <div
            ref={tipRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="elsie-title"
            tabIndex={-1}
            className="absolute card shadow-2xl outline-none"
            style={
              tipPos
                ? { top: tipPos.top, left: tipPos.left, width: TIP_WIDTH, maxWidth: "calc((100vw - 16px) / var(--ui-zoom))" }
                : { top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: TIP_WIDTH, maxWidth: "calc((100vw - 16px) / var(--ui-zoom))" }
            }
          >
            {/* Arrow — a rotated square tucked under the popup edge. */}
            {tipPos && target && placement !== "center" && (
              <span
                aria-hidden
                className="absolute w-3 h-3 rotate-45"
                style={{
                  background: "var(--card)",
                  borderLeft: placement === "right" ? "1px solid var(--line)" : undefined,
                  borderTop: placement === "bottom" ? "1px solid var(--line)" : undefined,
                  borderRight: placement === "left" ? "1px solid var(--line)" : undefined,
                  borderBottom: placement === "top" ? "1px solid var(--line)" : undefined,
                  ...(placement === "bottom" || placement === "top"
                    ? {
                        left: Math.max(12, Math.min(target.left + target.width / 2 - tipPos.left - 6, TIP_WIDTH - 24)),
                        [placement === "bottom" ? "top" : "bottom"]: -6,
                      }
                    : {
                        top: Math.max(12, Math.min(target.top + target.height / 2 - tipPos.top - 6, tipPos.height - 24)),
                        [placement === "right" ? "left" : "right"]: -6,
                      }),
                }}
              />
            )}

            <div className="flex items-start gap-2 mb-1.5">
              <span
                className="w-7 h-7 rounded-lg grid place-items-center shrink-0"
                style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }}
                aria-hidden
              >
                <Compass className="w-4 h-4" strokeWidth={2.25} />
              </span>
              <h2 id="elsie-title" className="font-mono font-bold text-sm leading-snug flex-1 pt-1">
                {step!.title}
              </h2>
              <button
                type="button"
                onClick={() => finish(false)}
                className="text-[var(--mute)] hover:text-[var(--ink)] p-1 -m-1"
                aria-label="Close the guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-[var(--slate)] leading-relaxed mb-3">{step!.body}</p>

            {/* Tour picker — only on the greeting, and only before one is
                chosen. Offering it on every step would be a menu, not a tour.
                Welcome is dropped from the chosen list: you just read it. */}
            {step!.id === "welcome" && !chosen && tracks.length > 0 && (
              <div className="flex flex-col gap-1.5 mb-3">
                <span className="font-mono text-micro uppercase tracking-wider text-[var(--mute)]">Pick a tour</span>
                {tracks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (t.steps.filter((x) => x.id !== "welcome").length === 0) return;
                      setChosen(t.id);
                      setIndex(0);
                      userDriven.current = true;
                    }}
                    className="text-left rounded-lg border border-[var(--line-2)] px-2.5 py-1.5 hover:border-[var(--accent)] transition"
                  >
                    <span className="text-xs font-semibold block">{t.label}</span>
                    <span className="text-2xs text-[var(--mute)] block leading-snug">{t.blurb}</span>
                  </button>
                ))}
              </div>
            )}

            {step!.cta && (
              <a
                href={step!.cta.href}
                className="btn sm primary !inline-flex mb-3"
                onClick={() => void markGuideStepsDoneAction([step!.id])}
              >
                {step!.cta.label} <ArrowRight className="w-3.5 h-3.5" />
              </a>
            )}

            <div className="flex items-center gap-2 pt-2 border-t border-[var(--line)]">
              <span className="font-mono text-micro text-[var(--mute)]">
                {index + 1} / {steps.length}
                {step!.kind === "setup" && (
                  <span className="ml-1.5 px-1 py-0.5 rounded" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
                    setup
                  </span>
                )}
              </span>
              <span className="flex-1" />
              {index > 0 && (
                <button type="button" onClick={back} className="btn sm">
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
              )}
              <button type="button" onClick={next} className="btn sm primary">
                {index + 1 >= steps.length ? (<><Check className="w-3.5 h-3.5" /> Done</>) : (<>Next <ArrowRight className="w-3.5 h-3.5" /></>)}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
