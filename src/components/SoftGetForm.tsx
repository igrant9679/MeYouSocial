"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * A GET form that changes the address without reloading the document, and
 * goes as soon as one of its selects changes. Its controls may sit anywhere
 * on the page, tied to it by `form="<id>"` — which is how a filter can share
 * one toolbar line with links and buttons that are not part of it.
 *
 * Empty fields are left out of the address, and so is a field holding its
 * default (`defaults`), so a filtered view's link stays short.
 *
 * `sync` is what the address says each named field holds now. ⚠ The fields
 * are uncontrolled and React never re-applies a changed `defaultValue`, so
 * without it a "Clear" link would leave the old words in the box; and giving
 * a field a `key` instead would remount it and drop the keyboard's place.
 */
export function SoftGetForm({ id, action, defaults, sync, children }: {
  id: string;
  action: string;
  defaults?: Record<string, string>;
  sync?: Record<string, string>;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);

  const go = useCallback(() => {
    const form = ref.current;
    if (!form) return;
    const q = new URLSearchParams();
    for (const [k, v] of new FormData(form)) {
      if (typeof v !== "string") continue;
      const value = v.trim();
      if (!value || defaults?.[k] === value) continue;
      q.set(k, value);
    }
    const qs = q.toString();
    router.push(qs ? `${action}?${qs}` : action, { scroll: false });
  }, [action, defaults, router]);

  useEffect(() => {
    const onChange = (e: Event) => {
      const t = e.target;
      if (t instanceof HTMLSelectElement && t.form === ref.current) go();
    };
    document.addEventListener("change", onChange);
    return () => document.removeEventListener("change", onChange);
  }, [go]);

  const held = JSON.stringify(sync ?? {});
  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    for (const [name, value] of Object.entries(JSON.parse(held) as Record<string, string>)) {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLSelectElement) {
        if (el.value !== value && [...el.options].some((o) => o.value === value)) el.value = value;
      } else if (el instanceof HTMLInputElement) {
        // Never under someone's typing.
        if (el.value !== value && document.activeElement !== el) el.value = value;
      }
    }
  }, [held]);

  return (
    <form ref={ref} id={id} method="get" action={action} hidden onSubmit={(e) => { e.preventDefault(); go(); }}>
      {children}
    </form>
  );
}
