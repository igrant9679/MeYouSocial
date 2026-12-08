"use client";

import Link from "next/link";
import { useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { SoftGetForm } from "@/components/SoftGetForm";
import type { TypeChip } from "@/lib/social/post-list-view";

type Option = { value: string; label: string };

/**
 * The Queue · Sent · Drafts toolbar, one line (2026-12-08, after the mock-up): a search box, the tab's types as
 * buttons with their counts, ONE Filters button folding category, social profile and source, and the order. The
 * filters are a GET form (`SoftGetForm`), so the list follows a choice at once and a filtered list is a link; the
 * search goes on Enter. The type buttons are links that keep every other filter.
 */
export function PostListToolbar({
  action, chips, current, filtersOn, clearHref, categories, profiles, sources, order,
}: {
  action: string;
  chips: TypeChip[];
  current: { q: string; category: string; profile: string; source: string; sort: string; type: string };
  /** How many of category, profile and source are set. */
  filtersOn: number;
  /** Set when anything narrows the list: where Clear goes. */
  clearHref: string | null;
  categories: string[];
  profiles: Option[];
  sources: Option[];
  order: Option[];
}) {
  const [open, setOpen] = useState(false);
  const form = "post-filter";
  const sel = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs bg-[var(--bg)] min-w-44";

  return (
    <div className="mb-3" data-list-toolbar>
      <SoftGetForm id={form} action={action} sync={current}>
        {/* The type rides along, so choosing a category keeps the type button that's on. */}
        <input type="hidden" name="type" value={current.type} readOnly />
      </SoftGetForm>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 flex-1 min-w-48 max-w-sm border border-[var(--line-2)] rounded-lg px-2.5 py-1.5 bg-[var(--bg)]">
          <Search className="w-3.5 h-3.5 text-[var(--mute)]" aria-hidden />
          <span className="sr-only">Search posts</span>
          <input type="search" name="q" form={form} defaultValue={current.q} placeholder="Search posts" className="flex-1 min-w-0 text-xs border-0 outline-none bg-transparent" data-list-search />
        </label>
        <div role="group" aria-label="Type" className="flex flex-wrap items-center gap-1.5" data-type-chips>
          {chips.map((c) => (
            <Link
              key={c.value || "all"}
              href={c.href}
              scroll={false}
              aria-current={c.on ? "true" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${c.on ? "bg-[var(--accent-strong)] border-[var(--accent-strong)] text-white" : "border-[var(--line-2)] text-[var(--ink)] hover:bg-[var(--zebra)]"}`}
              data-type-chip={c.value || "all"}
            >
              {c.label}
              <span className="font-mono tabular-nums opacity-90">{c.count}</span>
            </Link>
          ))}
        </div>
        <button type="button" className="btn sm" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-filters-toggle>
          <SlidersHorizontal className="w-3.5 h-3.5" /> {filtersOn ? `Filters · ${filtersOn}` : "Filters"}
        </button>
        {clearHref && <Link href={clearHref} scroll={false} className="text-xs underline" data-list-clear>Clear</Link>}
        <span className="flex-1" />
        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--mute)]">
          Order
          <select name="sort" form={form} defaultValue={current.sort} className={sel.replace(" min-w-44", "")} data-list-order>
            {order.map((o) => <option key={o.value || "natural"} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>
      {/* ⚠ Hidden, never left out: the form reads every field it has, and a closed panel's selects dropped out of the address. */}
      <div className={`card mt-2 flex-wrap items-end gap-3 ${open ? "flex" : "!hidden"}`} data-filters-panel>
        <label className="flex flex-col gap-1 text-2xs font-semibold">
          Category
          <select name="category" form={form} defaultValue={current.category} className={sel}>
            <option value="">All</option>
            <option value="__none__">No category</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-2xs font-semibold">
          Social profile
          <select name="profile" form={form} defaultValue={current.profile} className={sel}>
            <option value="">All</option>
            {profiles.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-2xs font-semibold">
          Source
          <select name="source" form={form} defaultValue={current.source} className={sel}>
            <option value="">All</option>
            {sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <span className="flex-1 min-w-48 text-2xs text-[var(--mute)]">The list follows these at once, and its address keeps them, so a filtered list is a link.</span>
      </div>
    </div>
  );
}
