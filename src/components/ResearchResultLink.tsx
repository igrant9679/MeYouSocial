"use client";

import Link from "next/link";
import { useEffect } from "react";
import { SELECTED_PANE } from "@/lib/research-search";

// A row was pressed and the pane should be looked at once it shows that result.
// Module-level on purpose: the press and the render that follows it are two
// different components.
let wanted = false;

function showPane() {
  const el = document.getElementById(SELECTED_PANE);
  if (!el) return;
  const r = el.getBoundingClientRect();
  // Already on screen (side by side on a wide window, where the pane sticks): leave the page where it is.
  if (r.top < window.innerHeight * 0.7 && r.bottom > 96) return;
  el.scrollIntoView({ block: "start" });
}

/**
 * A row of Research's result list. It changes the address's `at` without
 * moving the page — and on a narrow screen, where the selected result sits
 * under the list, brings that pane into view once it has the result. Only a
 * press does that: a new search must leave a phone at the top of its results.
 */
export function ResearchResultLink({ href, current, className, style, children, ...rest }: {
  href: string;
  current: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
} & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? "true" : undefined}
      className={className}
      style={style}
      onClick={() => { if (current) showPane(); else wanted = true; }}
      {...rest}
    >
      {children}
    </Link>
  );
}

/** Rendered inside the pane with the selected result's key: after a row press lands, shows the pane. */
export function ShowSelected({ at }: { at: string }) {
  useEffect(() => {
    if (!wanted) return;
    wanted = false;
    showPane();
  }, [at]);
  return null;
}
