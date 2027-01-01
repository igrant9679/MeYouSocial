"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { ALL_PREFIXES, CAME_BACK, judge, namesLine, oneEnding, readKey, readTyped, saysRefused, typedKey, WHO_KEY, withoutRefusal, type Typed } from "@/lib/typed-keep";

type Box = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const TEXT_TYPES = new Set(["text", "url", "number", "search", "tel", "email", "date", "time", "datetime-local"]);

const isBox = (t: unknown): t is Box =>
  t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && TEXT_TYPES.has(t.type));
/** What the server put in the box, with the line ends the box itself gives (`oneEnding`). */
const baseOf = (b: Box) => oneEnding(b instanceof HTMLSelectElement ? ([...b.options].find((o) => o.defaultSelected) ?? b.options[0])?.value ?? "" : b.defaultValue);
/** ⚠ The attribute, never `form.id`: a form can hold an input NAMED "id". */
const formOf = (b: Box) => b.form?.getAttribute("data-keep") || null;

function nameOf(b: Box): string {
  const said = b.getAttribute("aria-label");
  if (said) return said.slice(0, 60);
  const label = b.labels?.[0];
  const words = label ? document.createTreeWalker(label, NodeFilter.SHOW_TEXT) : null;
  for (let n = words?.nextNode(); n; n = words?.nextNode()) {
    const t = n.textContent?.trim();
    if (t && !n.parentElement?.closest("textarea, select, button")) return t.length > 60 ? `${t.slice(0, 57)}…` : t;
  }
  return b.getAttribute("placeholder")?.slice(0, 40) || "One of the boxes";
}

function setValue(b: Box, v: string, detail?: string) {
  const proto = b instanceof HTMLSelectElement ? HTMLSelectElement : b instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(b, v);
  // The page's own listeners hear it as typing: an article's "Unsaved changes", the live preview.
  b.dispatchEvent(new CustomEvent("input", { bubbles: true, detail }));
}

/** Words that are back inside something folded would be named at the top and seen nowhere. */
function unfold(b: Box) {
  for (let d = b.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
}

const store = {
  keys: () => { try { return Object.keys(sessionStorage); } catch { return []; } },
  get: (k: string) => { try { return readTyped(sessionStorage.getItem(k)); } catch { return null; } },
  set: (k: string, e: Typed) => { try { sessionStorage.setItem(k, JSON.stringify(e)); } catch { /* full, or a browser that keeps nothing */ } },
  drop: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* the same */ } },
};

/** The error page says so: a press that ended there went nowhere we know of (app/(app)/error.tsx). */
export const TYPED_FAILED = "mys:typed-failed";

/**
 * Keeps what is typed in every form that says `data-keep="<what>:<its id>"`, in this browser tab, until it is saved
 * (rules: lib/typed-keep.ts). One of these per page shell, BEFORE the page in the tree: `who` clears what the person
 * before left in this tab, and that has to come first. For boxes React does not control; one that keeps its own words
 * (an article's text) says `data-keep-own`.
 */
export function TypedKeeper({ who, scope }: { who?: string; scope: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [back, setBack] = useState<{ on: string; boxes: { key: string; name: string }[]; clashes: { key: string; name: string; words: string }[] } | null>(null);
  const looking = useRef<() => void>(() => {});
  /** A press held while the old refusal leaves the address; called when it has. */
  const held = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!who) return;
    try {
      const before = sessionStorage.getItem(WHO_KEY);
      if (before && before !== who) for (const k of store.keys()) if (ALL_PREFIXES.some((p) => k.startsWith(p))) store.drop(k);
      sessionStorage.setItem(WHO_KEY, who);
    } catch { /* a browser that keeps nothing */ }
  }, [who]);

  useEffect(() => {
    const boxFor = (key: string): Box | null => {
      const at = readKey(key, scope);
      const form = at && document.querySelector(`form[data-keep="${CSS.escape(at.form)}"]`);
      const el = form instanceof HTMLFormElement ? form.elements.namedItem(at!.name) : null;
      return isBox(el) && !el.matches(":disabled") && !el.hasAttribute("data-keep-own") ? el : null;
    };
    const look = () => {
      const keys = store.keys().filter((k) => readKey(k, scope));
      const came: { key: string; name: string }[] = [], clashes: { key: string; name: string; words: string }[] = [];
      for (const key of keys) {
        const e = store.get(key), box = e && boxFor(key);
        if (!e || !box) continue;
        const refused = saysRefused(window.location.search) || !!box.form?.querySelector("[role=alert]");
        const what = judge(e, { base: baseOf(box), value: box.value, offered: box.hasAttribute("data-keep-offer") }, refused);
        if (what === "over") store.drop(key);
        else if (what === "back") { setValue(box, e.v, CAME_BACK); if (box.value === e.v) { came.push({ key, name: nameOf(box) }); unfold(box); } else { setValue(box, baseOf(box)); store.drop(key); } }
        else if (what === "clash") clashes.push({ key, name: nameOf(box), words: e.v });
      }
      // The line speaks of boxes on the page that hold unsaved words: saved, or another item opened, and it goes.
      // ⚠ After the loop, which forgets what was saved.
      setBack((b) => {
        if (!b) return b;
        const boxes = b.boxes.filter((x) => store.get(x.key) && boxFor(x.key)), clashes = b.clashes.filter((x) => boxFor(x.key));
        if (boxes.length === b.boxes.length && clashes.length === b.clashes.length) return b;
        return boxes.length || clashes.length ? { ...b, boxes, clashes } : null;
      });
      if (came.length || clashes.length) {
        const on = window.location.pathname;
        setBack((b) => (b?.on === on
          ? { on, boxes: [...b.boxes.filter((x) => !came.some((c) => c.key === x.key)), ...came], clashes: [...b.clashes.filter((x) => !clashes.some((c) => c.key === x.key && c.words === x.words)), ...clashes] }
          : { on, boxes: came, clashes }));
      }
    };
    looking.current = look;

    const onType = (ev: Event) => {
      const b = ev.target;
      if (!isBox(b) || !b.name || b.hasAttribute("data-keep-own")) return;
      const form = formOf(b);
      if (!form) return;
      const key = typedKey(scope, form, b.name), base = baseOf(b);
      if (b.value === base) store.drop(key); else store.set(key, { v: b.value, base });
    };
    const onSubmit = (ev: SubmitEvent) => {
      const el = ev.target instanceof HTMLFormElement ? ev.target : null, form = el?.getAttribute("data-keep");
      if (!el || !form) return;
      // The last press's refusal is still in the address, where it would answer for this one too. It goes first, and
      // the press follows: ⚠ changed while the press runs, Next throws the press's own answer away (press-pending.ts).
      if (held.current || saysRefused(window.location.search)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (held.current) return; // pressed twice: once is enough
        const by = ev.submitter, rest = withoutRefusal(window.location.search);
        const go = () => {
          if (held.current !== go) return;
          held.current = null;
          if (el.isConnected) el.requestSubmit(by?.isConnected ? by : null);
        };
        held.current = go;
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
        setTimeout(go, 1000); // the page never followed the address: press all the same
        return;
      }
      for (const k of store.keys()) if (readKey(k, scope)?.form === form) { const e = store.get(k); if (e) store.set(k, { ...e, sent: true }); }
    };
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(t); t = setTimeout(look, 120); };
    const onFailed = () => { for (const k of store.keys()) { const e = readKey(k, scope) && store.get(k); if (e?.sent) store.set(k, { v: e.v, base: e.base }); } };
    document.addEventListener("input", onType);
    document.addEventListener("change", onType);
    document.addEventListener("submit", onSubmit, true);
    // React empties a form once its action has answered.
    document.addEventListener("reset", soon, true);
    window.addEventListener(TYPED_FAILED, onFailed);
    // A group that opens, a panel that loads: its boxes come after the page did.
    const watch = new MutationObserver(soon);
    watch.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });
    soon();
    return () => {
      clearTimeout(t);
      watch.disconnect();
      document.removeEventListener("input", onType);
      document.removeEventListener("change", onType);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("reset", soon, true);
      window.removeEventListener(TYPED_FAILED, onFailed);
    };
  }, [scope]);

  // The page answered. Whatever was sent off and not refused is saved, wherever its box is now; what was refused is
  // words not saved from here on, since a page may take the refusal out of the address the next moment (FlashNotice).
  useEffect(() => {
    const refused = saysRefused(search);
    for (const k of store.keys()) {
      const e = readKey(k, scope) && store.get(k);
      if (!e || !e.sent) continue;
      if (refused) store.set(k, { v: e.v, base: e.base }); else store.drop(k);
    }
    if (!refused) held.current?.();
    const t = setTimeout(() => looking.current(), 120);
    return () => clearTimeout(t);
  }, [pathname, search, scope]);

  if (!back || back.on !== pathname) return null;
  const { boxes, clashes } = back;
  const clear = () => {
    for (const { key } of boxes) {
      const at = readKey(key, scope)!, form = document.querySelector(`form[data-keep="${CSS.escape(at.form)}"]`);
      const b = form instanceof HTMLFormElement ? form.elements.namedItem(at.name) : null;
      if (isBox(b)) setValue(b, baseOf(b));
      store.drop(key);
    }
    setBack(clashes.length ? { ...back, boxes: [] } : null);
  };
  /** Closing it is the answer to the words that were not put back; until then they come up again with the page. */
  const close = () => {
    for (const c of clashes) if (store.get(c.key)?.v === c.words) store.drop(c.key);
    setBack(null);
  };
  return (
    <div role="status" className="card mb-4 flex items-start gap-2 text-sm" style={{ background: "var(--blue-soft)", borderColor: "var(--blue)", color: "var(--blue-on)" }} data-typed-back>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        {boxes.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span>What you typed here earlier and didn&apos;t save is back: <b>{namesLine(boxes.map((b) => b.name))}</b>.</span>
            <button type="button" onClick={clear} className="btn sm">Discard it</button>
          </div>
        )}
        {clashes.map((c, i) => (
          <details key={`${c.key}${i}`}>
            <summary className="cursor-pointer">{`“${c.name}” was saved with something else since you typed in it, so your words were not put back. Show them`}</summary>
            <p className="m-0 mt-1 whitespace-pre-wrap break-words select-text text-[var(--ink)]">{c.words || "(you had emptied it)"}</p>
          </details>
        ))}
      </div>
      <button type="button" onClick={close} aria-label="Close this message" className="shrink-0 p-0.5 rounded hover:opacity-70"><X className="w-3.5 h-3.5" aria-hidden /></button>
    </div>
  );
}
