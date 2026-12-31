"use client";

import { useEffect, useState } from "react";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** Which field this is: a list of ticks shares one name, a set of radios is one field. */
const keyOf = (t: Field) => (t.type === "checkbox" ? `${t.name}=${t.value}` : t.name);
/** Does it hold anything but what the page came with? A field the page itself controls always counts once touched. */
function changed(t: Field): boolean {
  if (t instanceof HTMLSelectElement) return !t.selectedOptions[0]?.defaultSelected && !(t.selectedIndex === 0 && ![...t.options].some((o) => o.defaultSelected));
  if (t.type === "checkbox" || t.type === "radio") return (t as HTMLInputElement).checked !== (t as HTMLInputElement).defaultChecked;
  return t.value !== t.defaultValue;
}

/**
 * The browser's part of one article's page (2026-12-09, the "Article" mock-up). The page's ONE Save sits in its head,
 * outside the form it submits (`form="article-form"`), with the text's fields in the form and the settings beside it
 * joined to it the same way — so one Save still writes the text and every setting, as the old single form did.
 *
 * SaveBar says "Unsaved changes" once a field of that form is typed in (the text itself saves on its own after a pause,
 * so its input doesn't count), and as it submits writes which group is open into the form's `open` field, so the save
 * comes back with that group still open. A new `version` (the article's updatedAt) after a press clears both. ⚠ One without
 * a press is the text saving itself, or the page reloading: a setting typed in since is still unsaved, and it goes on saying so.
 * What is put back as it was (Discard it, or by hand) is no change: until 2026-12-31 the bar went on saying it was.
 */
export function SaveBar({ formId, version }: { formId: string; version: string }) {
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const dirty = edited.size > 0;
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [seen, setSeen] = useState(version);
  if (seen !== version) {
    setSeen(version);
    setSaving(false);
    if (sent) setEdited(new Set());
    setSent(false);
  }
  useEffect(() => {
    const onEdit = (e: Event) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement)) return;
      // ⚠ Not `t.form.id`: the form holds an input NAMED "id", which a form's named-field lookup returns instead.
      if (t.form?.getAttribute("id") !== formId || t.name === "body" || t.type === "hidden") return;
      const key = keyOf(t), now = changed(t);
      setEdited((was) => {
        if (was.has(key) === now) return was;
        const next = new Set(was);
        if (now) next.add(key); else next.delete(key);
        return next;
      });
      setSent(false);
    };
    const form = document.getElementById(formId);
    let stop: ReturnType<typeof setTimeout> | undefined;
    const onSubmit = () => {
      if (!(form instanceof HTMLFormElement)) return;
      const open = document.querySelector<HTMLDetailsElement>('details[name="article-group"][open]');
      const field = form.elements.namedItem("open");
      if (field instanceof HTMLInputElement) field.value = open?.dataset.group ?? "";
      setSaving(true);
      setSent(true);
      // A save that never comes back (an error page) mustn't leave the button saying Saving… for good.
      clearTimeout(stop);
      stop = setTimeout(() => setSaving(false), 30_000);
    };
    document.addEventListener("input", onEdit);
    document.addEventListener("change", onEdit);
    form?.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("input", onEdit);
      document.removeEventListener("change", onEdit);
      form?.removeEventListener("submit", onSubmit);
      clearTimeout(stop);
    };
  }, [formId]);
  return (
    <div className="flex items-center gap-2" data-save-bar={dirty ? "dirty" : "clean"}>
      <span className="text-xs" style={dirty ? { color: "var(--amber-on)", fontWeight: 600 } : { color: "var(--mute)" }} aria-live="polite">
        {saving ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}
      </span>
      <button type="submit" form={formId} className="btn primary" disabled={saving} data-save>
        {saving ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

/**
 * "Fix" beside a failing check, and the held notice's "Fix it": opens the group where that check is fixed and moves
 * to it — the first field there gets the focus. Without JavaScript it is a plain link to the same place
 * (`?open=<group>#group-<group>`), which opens it on the server.
 */
export function FixLink({ open, href, className, children }: { open: string; href: string; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className={className}
      data-fix={open}
      onClick={(e) => {
        const el = document.getElementById(open === "text" || open === "improve" || open === "preview" ? open : `group-${open}`);
        if (!el) return;
        e.preventDefault();
        if (el instanceof HTMLDetailsElement) el.open = true;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        if (open !== "text") el.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea")?.focus({ preventScroll: true });
      }}
    >
      {children}
    </a>
  );
}
