"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { clearNav, navSnapshot, noNavSnapshot, pendingOn, subscribeNav } from "@/lib/nav-pending";

/**
 * While a section's page is on the way, the page you're on stays and fades a little (`html[data-nav-pending]`,
 * globals.css), instead of a blank placeholder taking its place (2026-12-18, lib/nav-pending.ts). Draws nothing.
 */
export function NavPendingVeil() {
  const pathname = usePathname() ?? "";
  const pressed = useSyncExternalStore(subscribeNav, navSnapshot, noNavSnapshot);
  const pending = pendingOn(pressed, pathname);
  // Arrived (or went elsewhere): forget the press, so coming back to this path never finds it waiting.
  useEffect(() => {
    if (pressed && pressed.from !== pathname) clearNav();
  }, [pressed, pathname]);
  useEffect(() => {
    const root = document.documentElement;
    if (!pending) { root.removeAttribute("data-nav-pending"); return; }
    root.setAttribute("data-nav-pending", "");
    // A navigation that never lands (an error, a lost connection) never leaves the page faded.
    const t = setTimeout(clearNav, 15_000);
    return () => { clearTimeout(t); root.removeAttribute("data-nav-pending"); };
  }, [pending]);
  return null;
}
