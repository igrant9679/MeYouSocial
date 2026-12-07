import type { LeftRailItem } from "@/components/LeftRailNav";

/**
 * The rail, top to bottom — data only, so the help, the guide and the
 * assistant's app map can be built from it (lib/stage-copy.ts, E-SHL-12).
 * The layout filters it by role.
 */
// Each nav item carries its own brand color so the rail reads as a vibrant chip strip
// (mirrors the CreateUp_Mockups.html per-module accent palette).
//
// Grouped by WORKFLOW STAGE since 2026-08-10 (the flat 16-item rail was the
// user's #1 overwhelm complaint) — same hrefs, new order. The stages mirror
// Home's pipeline strip: Research → Create → Distribute → Measure, plus Setup.
// Home and Help stay ungrouped: the first thing and the lifeline both need to
// be visible without a click. Group membership notes:
//  - Chat sits in Research — it's the brainstorm surface, not a writing tool.
//  - Channels sits in Setup: /channels/[id]/ideas|scripts light up the Ideas/
//    Scripts entries (isNavActive's special case), so the day-to-day work
//    reached through a channel still lands in Research/Create.
// THE RAIL IS THE LOOP (One-Loop redesign, step 3, 2026-09-05): Inbox, then
// the seven stages in the order work moves, then Setup. The sixteen module
// pages did not go anywhere — each is a tab inside the stage that owns it
// (see StageHeader), at its unchanged URL. Setup is Admin-only (decision 4).
// NAMED BY FORMAT since 2026-11-19 (the owner's "Name by format"): Drafts,
// Publish and Distribute became Articles, Social posts and Video — see the
// note on STAGE_HREFS in lib/stages.ts. Video shows only with the studio.
export const RAIL: (LeftRailItem & { adminOnly?: boolean; editorOnly?: boolean; studioOnly?: boolean })[] = [
  { href: "/inbox",       label: "Inbox",       icon: "Inbox",         color: "var(--brand)", soft: "var(--brand-soft)" },
  // Editors and admins only: its API is EDITOR-gated, and a viewer's every
  // message failed with "Unexpected token '<'" (ENG-17).
  { href: "/assistant",   label: "Elsie",       icon: "Bot",           color: "var(--violet)", soft: "var(--violet-soft)", editorOnly: true },
  { href: "/research",    label: "Research",    icon: "Telescope",     color: "var(--blue)", soft: "var(--blue-soft)" },
  { href: "/ideas",       label: "Ideas",       icon: "Sparkles",      color: "var(--amber)", soft: "var(--amber-soft)" },
  { href: "/publish",     label: "Articles",    icon: "PenLine",       color: "var(--green)", soft: "var(--green-soft)" },
  // ⚠ "Review" left the rail on 2026-09-20 (audit B1.1). It was the Inbox card
  // for card — the same <NeedsYouGroups> over the same data — so the rail held
  // two entries to one screen. Its tabs went to the stages that own the work:
  // Audit to Articles (then Publish), Approvals to Social posts (via Publish, until 2026-11-18).
  { href: "/distribute",  label: "Social posts", icon: "Share2",       color: "var(--azure)", soft: "var(--blue-soft)" },
  { href: "/studio",      label: "Video",       icon: "Clapperboard",  color: "var(--sea)", soft: "var(--sea-soft)", studioOnly: true },
  { href: "/measure",     label: "Measure",     icon: "LineChart",     color: "var(--indigo)", soft: "var(--indigo-soft)" },
  { href: "/setup",       label: "Settings",    icon: "SlidersHorizontal", color: "var(--violet)", soft: "var(--violet-soft)", group: "Setup", adminOnly: true },
  { href: "/channels",    label: "Channels",    icon: "Layers",        color: "var(--purple)", soft: "var(--purple-soft)", group: "Setup", adminOnly: true },
  { href: "/brand",       label: "Brand",       icon: "Palette",       color: "var(--pink)", soft: "var(--pink-soft)", group: "Setup", adminOnly: true },
  // ⚠ "Publish Admin" left the rail on 2026-09-20 (audit B1.4). It was the
  // second settings surface — ten tabs beside Settings' four, with People in
  // both and "Connections" naming a different page in each. Its pages are
  // Settings tabs now, at the same /admin/* URLs.
  { href: "/help",        label: "Help",        icon: "HelpCircle",    color: "var(--cyan)", soft: "var(--cyan-soft)" },
];

/**
 * The rail one person sees: by role, and Video only while the studio is shown. The layout draws it, and Help's
 * tours (lib/guide/steps.ts offeredTours) read it, so a tour that points at the rail points at THIS rail.
 */
export function railFor(role: "ADMIN" | "EDITOR" | "VIEWER", studioShown: boolean) {
  const editorUp = role === "ADMIN" || role === "EDITOR";
  return RAIL.filter((n) => (!n.adminOnly || role === "ADMIN") && (!n.editorOnly || editorUp) && (!n.studioOnly || studioShown));
}
